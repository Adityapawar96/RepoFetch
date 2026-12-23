"""Database schema creation and multi-language repository/chunk storage helpers."""

from __future__ import annotations

import json
from pathlib import Path

from app.config import REPO_ROOT
from app.db import ensure_pgvector_extension, get_connection, get_direct_connection
from app.ingestion.parser import compute_chunk_hash

REPOS_DIR = REPO_ROOT / "repos"
MAX_CONTEXT_FILE_BYTES = 2 * 1024 * 1024  # 2 MB safety cap for reading source files

# Reduced from default 3072 via Matryoshka Representation Learning (MRL)
# to save 4x storage and speed up HNSW indexing on Neon's free tier.
EMBEDDING_DIM = 768

SCHEMA_SQL = f"""
CREATE TABLE IF NOT EXISTS repos (
    id BIGSERIAL PRIMARY KEY,
    url TEXT UNIQUE NOT NULL,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    commit_sha TEXT,
    file_count INTEGER NOT NULL DEFAULT 0,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    languages_json TEXT,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    skipped_summary_json TEXT,
    skipped_files_json TEXT,
    index_status TEXT NOT NULL DEFAULT 'ready',
    index_message TEXT,
    embed_done INTEGER NOT NULL DEFAULT 0,
    embed_total INTEGER NOT NULL DEFAULT 0,
    ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe additive migrations for existing repos tables.
ALTER TABLE repos ADD COLUMN IF NOT EXISTS languages_json TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS skipped_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS skipped_summary_json TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS skipped_files_json TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS index_status TEXT NOT NULL DEFAULT 'ready';
ALTER TABLE repos ADD COLUMN IF NOT EXISTS index_message TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS embed_done INTEGER NOT NULL DEFAULT 0;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS embed_total INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS code_chunks (
    id BIGSERIAL PRIMARY KEY,
    repo_id BIGINT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'javascript',
    symbol_name TEXT NOT NULL,
    chunk_type TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    content TEXT NOT NULL,
    content_hash TEXT,
    embedding vector({EMBEDDING_DIM}),
    embedding_model TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe additive migrations for existing code_chunks tables.
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'javascript';
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS content_hash TEXT;
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS embedding vector({EMBEDDING_DIM});
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS embedding_model TEXT;

-- Generated Full-Text Search vector (uses 'simple' config so code identifiers aren't stemmed).
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS search_vector tsvector
    GENERATED ALWAYS AS (
        to_tsvector(
            'simple'::regconfig,
            regexp_replace(
                coalesce(file_path, '') || ' ' || coalesce(symbol_name, '') || ' ' || coalesce(content, ''),
                '[^a-zA-Z0-9]+',
                ' ',
                'g'
            )
        )
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_id
    ON code_chunks(repo_id);

CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_file
    ON code_chunks(repo_id, file_path);

CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_hash
    ON code_chunks(repo_id, content_hash);

-- HNSW index enables fast approximate cosine similarity search.
CREATE INDEX IF NOT EXISTS idx_code_chunks_embedding_hnsw
    ON code_chunks USING hnsw (embedding vector_cosine_ops);

-- GIN index enables fast full-text keyword search for hybrid retrieval.
CREATE INDEX IF NOT EXISTS idx_code_chunks_search_gin
    ON code_chunks USING gin (search_vector);
"""


def _safe_json_loads(raw: str | None, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return default


def init_schema() -> None:
    """Create tables and apply safe additive migrations using a direct connection."""
    ensure_pgvector_extension()
    with get_direct_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(SCHEMA_SQL)
        conn.commit()


def update_repo_index_state(
    repo_id: int,
    *,
    status: str | None = None,
    message: str | None = None,
    embed_done: int | None = None,
    embed_total: int | None = None,
) -> None:
    """Persist live indexing/embedding progress on the repos table for UI polling."""
    sets: list[str] = []
    params: list = []
    if status is not None:
        sets.append("index_status = %s")
        params.append(status)
    if message is not None:
        sets.append("index_message = %s")
        params.append(message)
    if embed_done is not None:
        sets.append("embed_done = %s")
        params.append(embed_done)
    if embed_total is not None:
        sets.append("embed_total = %s")
        params.append(embed_total)
    if not sets:
        return
    params.append(repo_id)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(f"UPDATE repos SET {', '.join(sets)} WHERE id = %s;", params)
        conn.commit()


def save_repo_chunks(
    *,
    url: str,
    owner: str,
    name: str,
    commit_sha: str,
    file_count: int,
    chunks: list[dict],
    languages: dict[str, int] | None = None,
    skipped_count: int = 0,
    skipped_summary: dict[str, int] | None = None,
    skipped_files: list[dict[str, str]] | None = None,
) -> dict:
    """Atomically upsert a repo and replace chunks while preserving unchanged embeddings."""
    lang_json = json.dumps(languages or {})
    skip_sum_json = json.dumps(skipped_summary or {})
    skip_files_json = json.dumps(skipped_files or [])

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO repos (
                    url, owner, name, commit_sha, file_count, chunk_count,
                    languages_json, skipped_count, skipped_summary_json, skipped_files_json,
                    index_status, ingested_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'parsing', NOW())
                ON CONFLICT (url) DO UPDATE SET
                    owner = EXCLUDED.owner,
                    name = EXCLUDED.name,
                    commit_sha = EXCLUDED.commit_sha,
                    file_count = EXCLUDED.file_count,
                    chunk_count = EXCLUDED.chunk_count,
                    languages_json = EXCLUDED.languages_json,
                    skipped_count = EXCLUDED.skipped_count,
                    skipped_summary_json = EXCLUDED.skipped_summary_json,
                    skipped_files_json = EXCLUDED.skipped_files_json,
                    index_status = 'parsing',
                    ingested_at = NOW()
                RETURNING id;
                """,
                (
                    url,
                    owner,
                    name,
                    commit_sha,
                    file_count,
                    len(chunks),
                    lang_json,
                    skipped_count,
                    skip_sum_json,
                    skip_files_json,
                ),
            )
            repo_id = cur.fetchone()[0]

            # Preserve embeddings for unchanged chunks so re-indexing skips redundant API calls.
            cur.execute(
                """
                SELECT file_path, language, symbol_name, chunk_type, start_line, end_line,
                       content, content_hash, embedding::text, embedding_model
                FROM code_chunks
                WHERE repo_id = %s AND embedding IS NOT NULL;
                """,
                (repo_id,),
            )
            cached_embeddings: dict[str, tuple[str, str | None]] = {}
            for row in cur.fetchall():
                r_fp, r_lang, r_sym, r_type, r_start, r_end, r_content, r_hash, r_emb, r_model = row
                key = r_hash or compute_chunk_hash(
                    r_fp, r_lang or "javascript", r_sym, r_type, r_start, r_end, r_content
                )
                if key not in cached_embeddings and r_emb:
                    cached_embeddings[key] = (r_emb, r_model)

            # Replace old chunks atomically while carrying over matching embeddings.
            cur.execute("DELETE FROM code_chunks WHERE repo_id = %s;", (repo_id,))

            reused_count = 0
            insert_rows: list[tuple] = []
            for c in chunks:
                lang = c.get("language") or "text"
                c_hash = c.get("content_hash") or compute_chunk_hash(
                    c["file_path"],
                    lang,
                    c["symbol_name"],
                    c["chunk_type"],
                    c["start_line"],
                    c["end_line"],
                    c["content"],
                )
                cached = cached_embeddings.get(c_hash)
                if cached is not None:
                    emb_text, emb_model = cached
                    reused_count += 1
                else:
                    emb_text, emb_model = None, None

                insert_rows.append(
                    (
                        repo_id,
                        c["file_path"],
                        lang,
                        c["symbol_name"],
                        c["chunk_type"],
                        c["start_line"],
                        c["end_line"],
                        c["content"],
                        c_hash,
                        emb_text,
                        emb_model,
                    )
                )

            if insert_rows:
                cur.executemany(
                    """
                    INSERT INTO code_chunks
                        (repo_id, file_path, language, symbol_name, chunk_type,
                         start_line, end_line, content, content_hash, embedding, embedding_model)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::vector, %s);
                    """,
                    insert_rows,
                )

            needing_embed = len(insert_rows) - reused_count
            cur.execute(
                """
                UPDATE repos
                SET embed_done = %s,
                    embed_total = %s,
                    index_status = %s
                WHERE id = %s;
                """,
                (
                    reused_count,
                    len(insert_rows),
                    "ready" if needing_embed == 0 else "embedding",
                    repo_id,
                ),
            )
        conn.commit()

    return {
        "repo_id": repo_id,
        "url": url,
        "owner": owner,
        "name": name,
        "commit_sha": commit_sha,
        "files_scanned": file_count,
        "files_indexed": file_count,
        "chunks_saved": len(chunks),
        "chunks_reused": reused_count,
        "chunks_needing_embed": len(chunks) - reused_count,
        "languages": languages or {},
        "skipped_count": skipped_count,
        "skipped_summary": skipped_summary or {},
        "skipped_files": skipped_files or [],
    }


def get_repo_by_id(repo_id: int) -> dict | None:
    """Fetch metadata for a single indexed repository."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, url, owner, name, commit_sha, file_count, chunk_count,
                       languages_json, skipped_count, skipped_summary_json, skipped_files_json,
                       index_status, index_message, embed_done, embed_total, ingested_at
                FROM repos
                WHERE id = %s;
                """,
                (repo_id,),
            )
            row = cur.fetchone()
    if row is None:
        return None
    return _row_to_repo(row)


def _row_to_repo(row: tuple) -> dict:
    return {
        "repo_id": row[0],
        "url": row[1],
        "owner": row[2],
        "name": row[3],
        "commit_sha": row[4],
        "file_count": row[5],
        "chunk_count": row[6],
        "languages": _safe_json_loads(row[7], {}),
        "skipped_count": row[8] or 0,
        "skipped_summary": _safe_json_loads(row[9], {}),
        "skipped_files": _safe_json_loads(row[10], []),
        "index_status": row[11] or "ready",
        "index_message": row[12] or "",
        "embed_done": row[13] or 0,
        "embed_total": row[14] or row[6] or 0,
        "ingested_at": row[15].isoformat(),
    }


def list_repos() -> list[dict]:
    """Return all ingested repositories ordered by most recent first."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, url, owner, name, commit_sha, file_count, chunk_count,
                       languages_json, skipped_count, skipped_summary_json, skipped_files_json,
                       index_status, index_message, embed_done, embed_total, ingested_at
                FROM repos
                ORDER BY ingested_at DESC;
                """
            )
            rows = cur.fetchall()

    return [_row_to_repo(row) for row in rows]


def get_repo_status(repo_id: int) -> dict | None:
    """Return lightweight live indexing/embedding status for UI progress polling."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.id, r.index_status, r.index_message, r.embed_done, r.embed_total,
                       COUNT(c.id), COUNT(c.embedding)
                FROM repos r
                LEFT JOIN code_chunks c ON c.repo_id = r.id
                WHERE r.id = %s
                GROUP BY r.id;
                """,
                (repo_id,),
            )
            row = cur.fetchone()
    if row is None:
        return None
    total_chunks = row[5] or 0
    total_embedded = row[6] or 0
    return {
        "repo_id": row[0],
        "index_status": row[1] or "ready",
        "index_message": row[2] or "",
        "embed_done": max(row[3] or 0, total_embedded),
        "embed_total": row[4] or total_chunks,
        "total_chunks": total_chunks,
        "total_embedded": total_embedded,
    }


def get_repo_chunks(
    repo_id: int,
    *,
    file_path: str | None = None,
    limit: int = 100,
    include_content: bool = False,
) -> list[dict]:
    """Fetch stored chunks for a repo (optionally filtered by file path)."""
    limit = max(1, min(limit, 500))
    columns = (
        "id, file_path, language, symbol_name, chunk_type, start_line, end_line, content"
        if include_content
        else "id, file_path, language, symbol_name, chunk_type, start_line, end_line"
    )

    params: list = [repo_id]
    where = "WHERE repo_id = %s"
    if file_path:
        where += " AND file_path = %s"
        params.append(file_path)
    params.append(limit)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT {columns}
                FROM code_chunks
                {where}
                ORDER BY file_path, start_line
                LIMIT %s;
                """,
                params,
            )
            rows = cur.fetchall()

    results = []
    for row in rows:
        item = {
            "id": row[0],
            "file_path": row[1],
            "language": row[2] or "javascript",
            "symbol_name": row[3],
            "chunk_type": row[4],
            "start_line": row[5],
            "end_line": row[6],
        }
        if include_content:
            item["content"] = row[7]
        results.append(item)
    return results


def _read_disk_context(
    owner: str,
    name: str,
    file_path: str,
    start_line: int,
    end_line: int,
    context_lines: int,
) -> tuple[int, int, str] | None:
    """Safely read surrounding context lines from the cloned repo on disk, if present."""
    if not owner or not name or not file_path or context_lines <= 0:
        return None
    if owner in {".", ".."} or name in {".", ".."} or "/" in owner or "\\" in owner:
        return None

    try:
        repos_root = REPOS_DIR.resolve()
        repo_dir = (repos_root / f"{owner}__{name}").resolve()
        if repo_dir == repos_root or not repo_dir.is_relative_to(repos_root):
            return None

        target = (repo_dir / file_path).resolve()
        if target == repo_dir or not target.is_relative_to(repo_dir):
            return None
        if not target.is_file() or target.stat().st_size > MAX_CONTEXT_FILE_BYTES:
            return None

        lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
        if not lines:
            return None

        ctx_start = max(1, start_line - context_lines)
        ctx_end = min(len(lines), end_line + context_lines)
        if ctx_start > ctx_end:
            return None

        return ctx_start, ctx_end, "\n".join(lines[ctx_start - 1 : ctx_end])
    except OSError:
        return None


def _build_neighbor_context(
    conn,
    repo_id: int,
    file_path: str,
    start_line: int,
    end_line: int,
    content: str,
    context_lines: int,
) -> tuple[int, int, str]:
    """Fallback when the cloned file isn't on disk: merge contiguous nearby stored chunks."""
    if context_lines <= 0:
        return start_line, end_line, content

    window_start = max(1, start_line - context_lines)
    window_end = end_line + context_lines

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT start_line, end_line, content
            FROM code_chunks
            WHERE repo_id = %s
              AND file_path = %s
              AND end_line >= %s
              AND start_line <= %s
            ORDER BY start_line, id;
            """,
            (repo_id, file_path, window_start, window_end),
        )
        neighbors = cur.fetchall()

    line_map: dict[int, str] = {}
    for n_start, _n_end, n_content in neighbors:
        for offset, line in enumerate(n_content.split("\n")):
            line_no = n_start + offset
            if window_start <= line_no <= window_end and line_no not in line_map:
                line_map[line_no] = line

    for offset, line in enumerate(content.split("\n")):
        line_map[start_line + offset] = line

    if not line_map:
        return start_line, end_line, content

    ctx_start = start_line
    while ctx_start > window_start and (ctx_start - 1) in line_map:
        ctx_start -= 1

    ctx_end = end_line
    while ctx_end < window_end and (ctx_end + 1) in line_map:
        ctx_end += 1

    merged = [line_map[num] for num in range(ctx_start, ctx_end + 1)]
    return ctx_start, ctx_end, "\n".join(merged)


def get_chunk_by_id(repo_id: int, chunk_id: int, *, context_lines: int = 15) -> dict | None:
    """Fetch a single code chunk plus surrounding context lines (for clickable citations)."""
    context_lines = max(0, min(context_lines, 100))

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    c.id,
                    c.repo_id,
                    c.file_path,
                    c.language,
                    c.symbol_name,
                    c.chunk_type,
                    c.start_line,
                    c.end_line,
                    c.content,
                    r.owner,
                    r.name
                FROM code_chunks c
                JOIN repos r ON r.id = c.repo_id
                WHERE c.repo_id = %s AND c.id = %s;
                """,
                (repo_id, chunk_id),
            )
            row = cur.fetchone()

        if row is None:
            return None

        (
            c_id,
            c_repo_id,
            file_path,
            language,
            symbol_name,
            chunk_type,
            start_line,
            end_line,
            content,
            owner,
            name,
        ) = row

        # Notebooks store extracted cell source (not raw JSON), so show clean cell content directly.
        if language == "jupyter":
            ctx_start, ctx_end, ctx_content = start_line, end_line, content
        else:
            disk_ctx = _read_disk_context(owner, name, file_path, start_line, end_line, context_lines)
            if disk_ctx is not None:
                ctx_start, ctx_end, ctx_content = disk_ctx
            else:
                ctx_start, ctx_end, ctx_content = _build_neighbor_context(
                    conn,
                    c_repo_id,
                    file_path,
                    start_line,
                    end_line,
                    content,
                    context_lines,
                )

    return {
        "id": c_id,
        "repo_id": c_repo_id,
        "file_path": file_path,
        "language": language or "javascript",
        "symbol_name": symbol_name,
        "chunk_type": chunk_type,
        "start_line": start_line,
        "end_line": end_line,
        "content": content,
        "context_start_line": ctx_start,
        "context_end_line": ctx_end,
        "context_content": ctx_content,
    }


if __name__ == "__main__":
    init_schema()
    print("Schema initialized successfully.")
