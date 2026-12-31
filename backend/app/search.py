"""Vector, keyword (Postgres FTS), and hybrid (RRF) search over code chunks."""

from concurrent.futures import ThreadPoolExecutor
import re

from app.db import get_connection
from app.embeddings import _to_vector_literal, embed_query

STOPWORDS = {
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
    "in", "on", "at", "of", "to", "for", "with", "by", "from", "as", "into",
    "and", "or", "if", "then", "else", "that", "this", "these", "those",
    "it", "its", "they", "them", "their", "you", "your", "we", "our",
    "how", "what", "where", "when", "why", "which", "who", "whom",
    "do", "does", "did", "done", "can", "could", "would", "should", "will",
    "has", "have", "had", "not", "no", "all", "any", "some", "about",
    "app", "code", "file", "files", "server", "frontend", "backend", "user", "users",
}

RRF_K = 10  # Sharper smoothing than 60 preserves top vector rank differences on smaller repos.
VECTOR_RRF_WEIGHT = 1.0
KEYWORD_RRF_WEIGHT = 0.15  # Enough to lift exact keyword matches without overriding #1 semantic hits.


def _build_or_tsquery(query: str) -> str:
    """Turn a natural-language question into a safe OR-joined Postgres tsquery string."""
    tokens = re.findall(r"[a-zA-Z0-9]+", query.lower())
    filtered = [t for t in tokens if len(t) >= 2 and t not in STOPWORDS]
    if not filtered:
        filtered = [t for t in tokens if len(t) >= 2]
    # Deduplicate while preserving order, cap at 12 terms.
    unique = list(dict.fromkeys(filtered))[:12]
    return " | ".join(unique)


def vector_search(
    repo_id: int,
    query: str,
    *,
    top_k: int = 5,
    query_vector: list[float] | None = None,
) -> list[dict]:
    """Return the top_k most semantically similar code chunks for a user question."""
    top_k = max(1, min(top_k, 30))
    vec = query_vector if query_vector is not None else embed_query(query)
    query_vec = _to_vector_literal(vec)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, file_path, language, symbol_name, chunk_type, start_line, end_line, content,
                       1 - (embedding <=> %s::vector) AS score
                FROM code_chunks
                WHERE repo_id = %s AND embedding IS NOT NULL
                ORDER BY embedding <=> %s::vector
                LIMIT %s;
                """,
                (query_vec, repo_id, query_vec, top_k),
            )
            rows = cur.fetchall()

            # Check repo existence / embedding count only when 0 hits come back (saves 2 RTTs on happy path).
            if not rows:
                cur.execute(
                    """
                    SELECT r.id,
                           EXISTS (
                               SELECT 1 FROM code_chunks c
                               WHERE c.repo_id = r.id AND c.embedding IS NOT NULL
                           )
                    FROM repos r
                    WHERE r.id = %s;
                    """,
                    (repo_id,),
                )
                meta = cur.fetchone()
                if meta is None:
                    raise ValueError(f"Repository with id {repo_id} not found.")
                if not meta[1]:
                    raise ValueError(
                        f"Repository {repo_id} has no embeddings yet. Call POST /repos/{repo_id}/embed first."
                    )

    return [
        {
            "id": row[0],
            "file_path": row[1],
            "language": row[2] or "javascript",
            "symbol_name": row[3],
            "chunk_type": row[4],
            "start_line": row[5],
            "end_line": row[6],
            "score": round(float(row[8]), 4),
            "content": row[7],
        }
        for row in rows
    ]


def keyword_search(repo_id: int, query: str, *, top_k: int = 20) -> list[dict]:
    """Full-text keyword search using Postgres tsvector + GIN + ts_rank_cd."""
    tsquery_str = _build_or_tsquery(query)
    if not tsquery_str:
        return []

    top_k = max(1, min(top_k, 30))
    with get_connection() as conn:
        with conn.cursor() as cur:
            # Normalization flag 32 divides rank by document length (prevents giant JSX screens
            # from dominating short focused backend functions like logoutUser or errorHandler).
            cur.execute(
                """
                SELECT id, file_path, language, symbol_name, chunk_type, start_line, end_line, content,
                       ts_rank_cd(search_vector, to_tsquery('simple'::regconfig, %s), 32) AS score
                FROM code_chunks
                WHERE repo_id = %s
                  AND search_vector @@ to_tsquery('simple'::regconfig, %s)
                ORDER BY score DESC
                LIMIT %s;
                """,
                (tsquery_str, repo_id, tsquery_str, top_k),
            )
            rows = cur.fetchall()

    return [
        {
            "id": row[0],
            "file_path": row[1],
            "language": row[2] or "javascript",
            "symbol_name": row[3],
            "chunk_type": row[4],
            "start_line": row[5],
            "end_line": row[6],
            "score": round(float(row[8]), 4),
            "content": row[7],
        }
        for row in rows
    ]


def hybrid_search(
    repo_id: int,
    query: str,
    *,
    top_k: int = 5,
    candidate_k: int = 20,
) -> list[dict]:
    """Combine vector search and keyword search using Reciprocal Rank Fusion (RRF).

    Overlaps keyword FTS with query embedding so the keyword DB scan adds ~0 ms.
    """
    with ThreadPoolExecutor(max_workers=2) as pool:
        embed_future = pool.submit(embed_query, query)
        kw_future = pool.submit(keyword_search, repo_id, query, top_k=candidate_k)
        query_vec = embed_future.result()
        kw_results = kw_future.result()

    vec_results = vector_search(repo_id, query, top_k=candidate_k, query_vector=query_vec)

    fused: dict[int, dict] = {}
    rrf_scores: dict[int, float] = {}

    for rank, item in enumerate(vec_results, start=1):
        cid = item["id"]
        fused[cid] = dict(item)
        fused[cid]["vector_score"] = item["score"]
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + (VECTOR_RRF_WEIGHT / (RRF_K + rank))

    for rank, item in enumerate(kw_results, start=1):
        cid = item["id"]
        if cid not in fused:
            fused[cid] = dict(item)
            fused[cid]["vector_score"] = 0.0
        fused[cid]["keyword_score"] = item["score"]
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + (KEYWORD_RRF_WEIGHT / (RRF_K + rank))

    ranked = sorted(fused.values(), key=lambda c: rrf_scores[c["id"]], reverse=True)
    results = []
    for item in ranked[:top_k]:
        item["rrf_score"] = round(rrf_scores[item["id"]], 5)
        item["score"] = item["rrf_score"]
        results.append(item)
    return results
