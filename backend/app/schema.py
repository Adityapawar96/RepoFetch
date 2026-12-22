"""Database schema creation and Phase 2 repository/chunk storage helpers."""

from app.db import ensure_pgvector_extension, get_connection, get_direct_connection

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
    ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS code_chunks (
    id BIGSERIAL PRIMARY KEY,
    repo_id BIGINT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    symbol_name TEXT NOT NULL,
    chunk_type TEXT NOT NULL,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding vector({EMBEDDING_DIM}),
    embedding_model TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe migration for tables created in earlier phases.
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS embedding vector({EMBEDDING_DIM});
ALTER TABLE code_chunks ADD COLUMN IF NOT EXISTS embedding_model TEXT;

-- Phase 7: Generated Full-Text Search vector (uses 'simple' config so code identifiers aren't stemmed).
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

-- HNSW index enables fast approximate cosine similarity search.
CREATE INDEX IF NOT EXISTS idx_code_chunks_embedding_hnsw
    ON code_chunks USING hnsw (embedding vector_cosine_ops);

-- GIN index enables fast full-text keyword search for hybrid retrieval.
CREATE INDEX IF NOT EXISTS idx_code_chunks_search_gin
    ON code_chunks USING gin (search_vector);
"""


def init_schema() -> None:
    """Create tables and indexes using a direct (unpooled) connection."""
    ensure_pgvector_extension()
    with get_direct_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(SCHEMA_SQL)
        conn.commit()


def save_repo_chunks(
    *,
    url: str,
    owner: str,
    name: str,
    commit_sha: str,
    file_count: int,
    chunks: list[dict],
) -> dict:
    """Atomically upsert a repo and replace all of its stored code chunks."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO repos (url, owner, name, commit_sha, file_count, chunk_count, ingested_at)
                VALUES (%s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (url) DO UPDATE SET
                    owner = EXCLUDED.owner,
                    name = EXCLUDED.name,
                    commit_sha = EXCLUDED.commit_sha,
                    file_count = EXCLUDED.file_count,
                    chunk_count = EXCLUDED.chunk_count,
                    ingested_at = NOW()
                RETURNING id;
                """,
                (url, owner, name, commit_sha, file_count, len(chunks)),
            )
            repo_id = cur.fetchone()[0]

            # Replace old chunks so re-ingesting a repo never leaves stale lines behind.
            cur.execute("DELETE FROM code_chunks WHERE repo_id = %s;", (repo_id,))

            if chunks:
                cur.executemany(
                    """
                    INSERT INTO code_chunks
                        (repo_id, file_path, symbol_name, chunk_type, start_line, end_line, content)
                    VALUES (%s, %s, %s, %s, %s, %s, %s);
                    """,
                    [
                        (
                            repo_id,
                            c["file_path"],
                            c["symbol_name"],
                            c["chunk_type"],
                            c["start_line"],
                            c["end_line"],
                            c["content"],
                        )
                        for c in chunks
                    ],
                )
        conn.commit()

    return {
        "repo_id": repo_id,
        "url": url,
        "owner": owner,
        "name": name,
        "commit_sha": commit_sha,
        "files_scanned": file_count,
        "chunks_saved": len(chunks),
    }


def list_repos() -> list[dict]:
    """Return all ingested repositories ordered by most recent first."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, url, owner, name, commit_sha, file_count, chunk_count, ingested_at
                FROM repos
                ORDER BY ingested_at DESC;
                """
            )
            rows = cur.fetchall()

    return [
        {
            "repo_id": row[0],
            "url": row[1],
            "owner": row[2],
            "name": row[3],
            "commit_sha": row[4],
            "file_count": row[5],
            "chunk_count": row[6],
            "ingested_at": row[7].isoformat(),
        }
        for row in rows
    ]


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
        "id, file_path, symbol_name, chunk_type, start_line, end_line, content"
        if include_content
        else "id, file_path, symbol_name, chunk_type, start_line, end_line"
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
            "symbol_name": row[2],
            "chunk_type": row[3],
            "start_line": row[4],
            "end_line": row[5],
        }
        if include_content:
            item["content"] = row[6]
        results.append(item)
    return results


def get_chunk_by_id(repo_id: int, chunk_id: int) -> dict | None:
    """Fetch a single code chunk (used when a user clicks a citation in the UI)."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, repo_id, file_path, symbol_name, chunk_type, start_line, end_line, content
                FROM code_chunks
                WHERE repo_id = %s AND id = %s;
                """,
                (repo_id, chunk_id),
            )
            row = cur.fetchone()

    if row is None:
        return None

    return {
        "id": row[0],
        "repo_id": row[1],
        "file_path": row[2],
        "symbol_name": row[3],
        "chunk_type": row[4],
        "start_line": row[5],
        "end_line": row[6],
        "content": row[7],
    }


if __name__ == "__main__":
    init_schema()
    print("Schema initialized successfully.")
