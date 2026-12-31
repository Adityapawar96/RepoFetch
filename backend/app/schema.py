"""Database schema creation and multi-language repository/chunk storage helpers."""

from __future__ import annotations

import json
from pathlib import Path

from app.config import REPO_ROOT
from app.db import (
    ensure_pgvector_extension,
    get_connection,
    get_direct_connection,
    get_user_connection,
    run_user_queries,
)
from app.ingestion.parser import compute_chunk_hash

REPOS_DIR = REPO_ROOT / "repos"
MAX_CONTEXT_FILE_BYTES = 2 * 1024 * 1024  # 2 MB safety cap for reading source files

# Reduced from default 3072 via Matryoshka Representation Learning (MRL)
# to save 4x storage on Neon's free tier.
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
    index_started_by TEXT,
    heartbeat_at TIMESTAMPTZ,
    embed_done INTEGER NOT NULL DEFAULT 0,
    embed_total INTEGER NOT NULL DEFAULT 0,
    latest_commit_sha TEXT,
    latest_commit_checked_at TIMESTAMPTZ,
    ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe additive migrations for existing repos tables.
ALTER TABLE repos ADD COLUMN IF NOT EXISTS languages_json TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS skipped_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS skipped_summary_json TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS skipped_files_json TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS index_status TEXT NOT NULL DEFAULT 'ready';
ALTER TABLE repos ADD COLUMN IF NOT EXISTS index_message TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS index_started_by TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS embed_done INTEGER NOT NULL DEFAULT 0;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS embed_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS latest_commit_sha TEXT;
ALTER TABLE repos ADD COLUMN IF NOT EXISTS latest_commit_checked_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS repo_overviews (
    repo_id BIGINT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
    commit_sha TEXT NOT NULL,
    overview_json TEXT NOT NULL,
    model TEXT,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (repo_id, commit_sha)
);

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

-- Partial index speeds up exact cosine search on partially embedded repos (skips NULL rows).
CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_embedded
    ON code_chunks(repo_id)
    WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_file
    ON code_chunks(repo_id, file_path);

CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_hash
    ON code_chunks(repo_id, content_hash);

-- Drop HNSW index so pgvector performs exact cosine search within each repo_id
-- (an unfiltered HNSW graph scan can miss relevant rows when many repos are stored).
DROP INDEX IF EXISTS idx_code_chunks_embedding_hnsw;

-- GIN index enables fast full-text keyword search for hybrid retrieval.
CREATE INDEX IF NOT EXISTS idx_code_chunks_search_gin
    ON code_chunks USING gin (search_vector);

-- Per-user repository ownership links (shared repos/code_chunks cache reused across users).
CREATE TABLE IF NOT EXISTS user_repos (
    user_id TEXT NOT NULL,
    repo_id BIGINT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, repo_id)
);

CREATE INDEX IF NOT EXISTS idx_user_repos_user
    ON user_repos(user_id, added_at DESC);

-- Per-user persisted chat history scoped by (user_id, repo_id).
CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    repo_id BIGINT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    found BOOLEAN,
    model TEXT,
    citations_json TEXT,
    is_error BOOLEAN NOT NULL DEFAULT FALSE,
    follow_ups_json TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS follow_ups_json TEXT;

CREATE INDEX IF NOT EXISTS idx_chat_messages_user_repo
    ON chat_messages(user_id, repo_id, id);

-- Per-user daily quota counters to protect shared Gemini API quota.
CREATE TABLE IF NOT EXISTS daily_usage (
    user_id TEXT NOT NULL,
    usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
    repos_added INTEGER NOT NULL DEFAULT 0,
    questions_asked INTEGER NOT NULL DEFAULT 0,
    embeds_run INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, usage_date)
);

ALTER TABLE daily_usage ADD COLUMN IF NOT EXISTS embeds_run INTEGER NOT NULL DEFAULT 0;

-- Enable and FORCE Row-Level Security (applies even to table owner connections).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'repofetch_rls') THEN
        CREATE ROLE repofetch_rls NOLOGIN NOBYPASSRLS;
    END IF;
    EXECUTE format('GRANT repofetch_rls TO %I', current_user);
END
$$;

GRANT USAGE ON SCHEMA public TO repofetch_rls;
GRANT SELECT ON repos, code_chunks, repo_overviews TO repofetch_rls;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_repos, chat_messages, daily_usage TO repofetch_rls;
GRANT USAGE, SELECT ON SEQUENCE chat_messages_id_seq TO repofetch_rls;

ALTER TABLE user_repos ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_repos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_repos_owner ON user_repos;
CREATE POLICY user_repos_owner ON user_repos
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_messages_owner ON chat_messages;
CREATE POLICY chat_messages_owner ON chat_messages
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));

ALTER TABLE daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_usage FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS daily_usage_owner ON daily_usage;
CREATE POLICY daily_usage_owner ON daily_usage
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));
"""


def _safe_json_loads(raw: str | None, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return default


_SCHEMA_READY_SQL = """
SELECT
    EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')
    AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'repofetch_rls')
    AND to_regclass('public.repos') IS NOT NULL
    AND to_regclass('public.repo_overviews') IS NOT NULL
    AND to_regclass('public.code_chunks') IS NOT NULL
    AND to_regclass('public.idx_code_chunks_repo_embedded') IS NOT NULL
    AND to_regclass('public.user_repos') IS NOT NULL
    AND to_regclass('public.chat_messages') IS NOT NULL
    AND to_regclass('public.daily_usage') IS NOT NULL
    AND to_regclass('public.documents') IS NOT NULL
    AND to_regclass('public.document_blobs') IS NOT NULL
    AND to_regclass('public.document_pages') IS NOT NULL
    AND to_regclass('public.document_chunks') IS NOT NULL
    AND to_regclass('public.document_chat_messages') IS NOT NULL
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'repos' AND column_name = 'latest_commit_checked_at')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'repos' AND column_name = 'index_started_by')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'repos' AND column_name = 'heartbeat_at')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'chat_messages' AND column_name = 'follow_ups_json')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'daily_usage' AND column_name = 'embeds_run')
    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'documents' AND column_name = 'heartbeat_at');
"""


def _apply_schema_on_connection(conn, *, force: bool = False) -> None:
    """Apply DDL only when schema objects/columns are missing (skips redundant startup DDL)."""
    from app.documents.schema import init_documents_schema

    with conn.cursor() as cur:
        if not force:
            cur.execute(_SCHEMA_READY_SQL)
            if bool(cur.fetchone()[0]):
                return
        cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
        cur.execute(SCHEMA_SQL)
    conn.commit()
    init_documents_schema(conn=conn)


def init_schema(*, conn=None, force: bool = False) -> None:
    """Create tables and apply safe additive migrations using a single direct connection."""
    if conn is not None:
        _apply_schema_on_connection(conn, force=force)
        return
    with get_direct_connection() as own_conn:
        _apply_schema_on_connection(own_conn, force=force)


_UNSET = object()
_ACTIVE_REPO_STATUSES = {"embedding", "cooling_down", "cloning", "parsing"}
_TERMINAL_REPO_STATUSES = {"ready", "stopped", "paused", "failed", "daily_limit"}


def update_repo_index_state(
    repo_id: int,
    *,
    status: str | None = None,
    message: str | None = None,
    embed_done: int | None = None,
    embed_total: int | None = None,
    started_by: str | None | object = _UNSET,
    conn=None,
) -> None:
    """Persist live indexing/embedding progress on the repos table for UI polling.

    When `conn` is provided, reuses the caller's DB connection and commits immediately.
    Pass `started_by=None` to explicitly clear the active job owner.
    """
    sets: list[str] = []
    params: list = []
    if status is not None:
        sets.append("index_status = %s")
        params.append(status)
        if status in _ACTIVE_REPO_STATUSES:
            sets.append("heartbeat_at = NOW()")
        elif status in _TERMINAL_REPO_STATUSES:
            sets.append("heartbeat_at = NULL")
    if message is not None:
        sets.append("index_message = %s")
        params.append(message)
    if embed_done is not None:
        sets.append("embed_done = %s")
        params.append(embed_done)
    if embed_total is not None:
        sets.append("embed_total = %s")
        params.append(embed_total)
    if started_by is not _UNSET:
        sets.append("index_started_by = %s")
        params.append(started_by)
    if not sets:
        return
    params.append(repo_id)
    sql = f"UPDATE repos SET {', '.join(sets)} WHERE id = %s;"
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(sql, params)
        conn.commit()
        return
    with get_connection() as own_conn:
        with own_conn.cursor() as cur:
            cur.execute(sql, params)
        own_conn.commit()


def touch_repo_heartbeat(repo_id: int) -> None:
    """Refresh `heartbeat_at` for an active repo job so other instances won't treat it as stale."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE repos
                SET heartbeat_at = NOW()
                WHERE id = %s AND index_status IN ('embedding', 'cooling_down', 'cloning', 'parsing');
                """,
                (repo_id,),
            )
        conn.commit()


def recover_stale_repo_jobs(stale_minutes: int = 15, *, conn=None) -> int:
    """Pause only repo jobs whose heartbeat is older than `stale_minutes` (safe across instances)."""
    mins = max(1, int(stale_minutes))
    sql = """
        UPDATE repos
        SET index_status = 'paused',
            index_message = 'Indexing paused after a server restart. Click Re-index to resume.',
            index_started_by = NULL,
            heartbeat_at = NULL
        WHERE index_status IN ('embedding', 'cooling_down', 'cloning', 'parsing')
          AND COALESCE(heartbeat_at, ingested_at) < NOW() - make_interval(mins => %s);
    """
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(sql, (mins,))
            recovered = cur.rowcount or 0
        conn.commit()
        return recovered
    with get_direct_connection() as own_conn:
        with own_conn.cursor() as cur:
            cur.execute(sql, (mins,))
            recovered = cur.rowcount or 0
        own_conn.commit()
    return recovered


def get_repo_index_started_by(repo_id: int) -> str | None:
    """Return the user_id that started the current indexing job, if any (internal only)."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT index_started_by FROM repos WHERE id = %s;",
                (repo_id,),
            )
            row = cur.fetchone()
    return row[0] if row else None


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
                    index_status, latest_commit_sha, latest_commit_checked_at, ingested_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'parsing', NULLIF(%s, ''), CASE WHEN %s <> '' THEN NOW() ELSE NULL END, NOW())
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
                    latest_commit_sha = EXCLUDED.latest_commit_sha,
                    latest_commit_checked_at = EXCLUDED.latest_commit_checked_at,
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
                    commit_sha or "",
                    commit_sha or "",
                ),
            )
            repo_id = cur.fetchone()[0]

            # Preserve existing row IDs AND embeddings for unchanged chunks so saved citations stay valid.
            cur.execute(
                """
                SELECT id, file_path, language, symbol_name, chunk_type, start_line, end_line,
                       content, content_hash, embedding::text, embedding_model
                FROM code_chunks
                WHERE repo_id = %s
                ORDER BY (embedding IS NOT NULL) DESC, id ASC;
                """,
                (repo_id,),
            )
            existing_by_hash: dict[str, list[tuple[int, bool]]] = {}
            cached_embeddings: dict[str, tuple[str, str | None]] = {}
            for row in cur.fetchall():
                (
                    r_id,
                    r_fp,
                    r_lang,
                    r_sym,
                    r_type,
                    r_start,
                    r_end,
                    r_content,
                    r_hash,
                    r_emb,
                    r_model,
                ) = row
                key = r_hash or compute_chunk_hash(
                    r_fp, r_lang or "javascript", r_sym, r_type, r_start, r_end, r_content
                )
                has_emb = bool(r_emb)
                existing_by_hash.setdefault(key, []).append((r_id, has_emb))
                if has_emb and key not in cached_embeddings:
                    cached_embeddings[key] = (r_emb, r_model)

            keep_ids: list[int] = []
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
                bucket = existing_by_hash.get(c_hash)
                if bucket:
                    kept_id, has_emb = bucket.pop(0)
                    keep_ids.append(kept_id)
                    if has_emb:
                        reused_count += 1
                    continue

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

            # Delete ONLY removed/changed rows so unchanged chunk_ids stay intact.
            if keep_ids:
                cur.execute(
                    "DELETE FROM code_chunks WHERE repo_id = %s AND id <> ALL(%s);",
                    (repo_id, keep_ids),
                )
            else:
                cur.execute("DELETE FROM code_chunks WHERE repo_id = %s;", (repo_id,))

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

            needing_embed = len(chunks) - reused_count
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
                    len(chunks),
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


def get_repo_overview(repo_id: int, commit_sha: str) -> dict | None:
    """Return cached repo overview for (repo_id, commit_sha), or None."""
    key_sha = (commit_sha or "unknown").strip().lower() or "unknown"
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT overview_json, model, generated_at
                FROM repo_overviews
                WHERE repo_id = %s AND commit_sha = %s;
                """,
                (repo_id, key_sha),
            )
            row = cur.fetchone()
    if row is None:
        return None
    data = _safe_json_loads(row[0], None)
    if not isinstance(data, dict):
        return None
    return {
        **data,
        "commit_sha": key_sha,
        "model": row[1] or data.get("model") or "",
        "generated_at": row[2].isoformat() if row[2] is not None else "",
    }


def save_repo_overview(repo_id: int, commit_sha: str, overview: dict, model: str) -> dict:
    """Persist a generated overview cached per (repo_id, commit_sha)."""
    key_sha = (commit_sha or "unknown").strip().lower() or "unknown"
    encoded = json.dumps(overview)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO repo_overviews (repo_id, commit_sha, overview_json, model, generated_at)
                VALUES (%s, %s, %s, %s, NOW())
                ON CONFLICT (repo_id, commit_sha) DO UPDATE SET
                    overview_json = EXCLUDED.overview_json,
                    model = EXCLUDED.model,
                    generated_at = NOW()
                RETURNING generated_at;
                """,
                (repo_id, key_sha, encoded, model),
            )
            row = cur.fetchone()
        conn.commit()
    return {
        **overview,
        "commit_sha": key_sha,
        "model": model,
        "generated_at": row[0].isoformat() if row and row[0] is not None else "",
    }


def get_overview_representative_chunks(repo_id: int, max_chunks: int = 18) -> list[dict]:
    """Select README, entry-point/config, and shallow-first chunks across distinct files."""
    limit = max(1, min(int(max_chunks), 30))
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH per_file AS (
                    SELECT DISTINCT ON (file_path)
                        id, file_path, language, symbol_name, chunk_type, start_line, end_line, content
                    FROM code_chunks
                    WHERE repo_id = %s
                    ORDER BY file_path ASC, start_line ASC, id ASC
                )
                SELECT id, file_path, language, symbol_name, chunk_type, start_line, end_line, content
                FROM per_file
                ORDER BY
                    CASE
                        WHEN lower(file_path) ~ '(^|/)readme(\\.[a-z0-9]+)?$' THEN 0
                        WHEN lower(file_path) ~ '(^|/)(package\\.json|pyproject\\.toml|cargo\\.toml|go\\.mod|pom\\.xml|build\\.gradle(\\.kts)?|dockerfile)$' THEN 1
                        WHEN lower(file_path) ~ '(^|/)(main|app|server|index|cli|wsgi|asgi)\\.(py|js|jsx|ts|tsx|go|rs|java|kt)$' THEN 2
                        ELSE 3
                    END ASC,
                    array_length(string_to_array(file_path, '/'), 1) ASC,
                    file_path ASC
                LIMIT %s;
                """,
                (repo_id, limit),
            )
            rows = cur.fetchall()
    return [
        {
            "id": int(r[0]),
            "file_path": r[1],
            "language": r[2] or "text",
            "symbol_name": r[3] or "",
            "chunk_type": r[4] or "chunk",
            "start_line": int(r[5]),
            "end_line": int(r[6]),
            "content": r[7] or "",
        }
        for r in rows
    ]


def get_repo_by_id(repo_id: int) -> dict | None:
    """Fetch metadata for a single indexed repository."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, url, owner, name, commit_sha, file_count, chunk_count,
                       languages_json, skipped_count, skipped_summary_json, skipped_files_json,
                       index_status, index_message, embed_done, embed_total, ingested_at,
                       heartbeat_at, ARRAY[]::TEXT[] AS sample_files,
                       latest_commit_sha, latest_commit_checked_at
                FROM repos
                WHERE id = %s;
                """,
                (repo_id,),
            )
            row = cur.fetchone()
    if row is None:
        return None
    return _row_to_repo(row)


def update_repo_latest_commit(repo_id: int, latest_sha: str) -> str:
    """Persist the latest checked default-branch commit SHA and return its ISO timestamp."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE repos
                SET latest_commit_sha = %s,
                    latest_commit_checked_at = NOW()
                WHERE id = %s
                RETURNING latest_commit_checked_at;
                """,
                (latest_sha.lower(), repo_id),
            )
            row = cur.fetchone()
        conn.commit()
    return row[0].isoformat() if row and row[0] is not None else ""


def _row_to_repo(row: tuple) -> dict:
    heartbeat = row[16] if len(row) > 16 else None
    sample_files = row[17] if len(row) > 17 and row[17] else []
    latest_sha = row[18] if len(row) > 18 else None
    latest_checked_at = row[19] if len(row) > 19 else None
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
        "heartbeat_at": heartbeat.isoformat() if heartbeat is not None else None,
        "sample_files": list(sample_files),
        "latest_commit_sha": latest_sha or None,
        "latest_commit_checked_at": (
            latest_checked_at.isoformat() if latest_checked_at is not None else None
        ),
    }


def get_repo_by_url(url: str) -> dict | None:
    """Look up a shared cached repository by its canonical GitHub URL."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, url, owner, name, commit_sha, file_count, chunk_count,
                       languages_json, skipped_count, skipped_summary_json, skipped_files_json,
                       index_status, index_message, embed_done, embed_total, ingested_at,
                       heartbeat_at, ARRAY[]::TEXT[] AS sample_files,
                       latest_commit_sha, latest_commit_checked_at
                FROM repos
                WHERE url = %s;
                """,
                (url,),
            )
            row = cur.fetchone()
    if row is None:
        return None
    return _row_to_repo(row)


def user_has_repo(user_id: str, repo_id: int) -> bool:
    """Return True if the authenticated user has linked this repository in user_repos (RLS-scoped)."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT 1 FROM user_repos WHERE user_id = %s AND repo_id = %s;",
                (user_id, repo_id),
            )
            return cur.fetchone() is not None


def link_user_repo(user_id: str, repo_id: int) -> bool:
    """Link a shared repository to a user's list. Returns True if newly added."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO user_repos (user_id, repo_id)
                VALUES (%s, %s)
                ON CONFLICT (user_id, repo_id) DO NOTHING
                RETURNING repo_id;
                """,
                (user_id, repo_id),
            )
            return cur.fetchone() is not None


def unlink_user_repo(user_id: str, repo_id: int) -> bool:
    """Remove a repo ONLY from this user's list and delete ONLY their chat messages for it."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM chat_messages WHERE user_id = %s AND repo_id = %s;",
                (user_id, repo_id),
            )
            cur.execute(
                "DELETE FROM user_repos WHERE user_id = %s AND repo_id = %s RETURNING repo_id;",
                (user_id, repo_id),
            )
            return cur.fetchone() is not None


def cleanup_orphan_repos(*, dry_run: bool = True) -> dict:
    """Inspect (or, only with `dry_run=False`, remove) repos with zero `user_repos` links.

    Always defaults to `dry_run=True` so no shared repo row, chunk, or clone folder is
    deleted without explicit operator approval.
    """
    import shutil

    with get_direct_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.id, r.url, r.owner, r.name, r.chunk_count
                FROM repos r
                LEFT JOIN user_repos ur ON ur.repo_id = r.id
                WHERE ur.repo_id IS NULL
                ORDER BY r.id;
                """
            )
            orphan_rows = cur.fetchall()

            orphans = [
                {
                    "repo_id": r[0],
                    "url": r[1],
                    "owner": r[2],
                    "name": r[3],
                    "chunk_count": r[4],
                }
                for r in orphan_rows
            ]

            disk_candidates: list[str] = []
            resolved_root = REPOS_DIR.resolve()
            for item in orphans:
                candidate = (REPOS_DIR / f"{item['owner']}__{item['name']}").resolve()
                if candidate != resolved_root and candidate.is_relative_to(resolved_root) and candidate.exists():
                    disk_candidates.append(str(candidate))

            deleted_ids: list[int] = []
            deleted_dirs: list[str] = []
            if not dry_run and orphans:
                orphan_ids = [item["repo_id"] for item in orphans]
                cur.execute(
                    """
                    DELETE FROM repos r
                    WHERE r.id = ANY(%s)
                      AND NOT EXISTS (SELECT 1 FROM user_repos ur WHERE ur.repo_id = r.id)
                    RETURNING r.id;
                    """,
                    (orphan_ids,),
                )
                deleted_ids = [row[0] for row in cur.fetchall()]
                conn.commit()
                for dir_path in disk_candidates:
                    target = Path(dir_path).resolve()
                    if target != resolved_root and target.is_relative_to(resolved_root) and target.exists():
                        shutil.rmtree(target)
                        deleted_dirs.append(dir_path)

    return {
        "dry_run": dry_run,
        "orphan_repos": orphans,
        "disk_candidates": disk_candidates,
        "deleted_repo_ids": deleted_ids,
        "deleted_dirs": deleted_dirs,
    }


_LIST_USER_REPOS_SQL = """
SELECT r.id, r.url, r.owner, r.name, r.commit_sha, r.file_count, r.chunk_count,
       r.languages_json, r.skipped_count, r.skipped_summary_json, r.skipped_files_json,
       r.index_status, r.index_message, r.embed_done, r.embed_total, ur.added_at,
       r.heartbeat_at,
       COALESCE(sf.sample_files, ARRAY[]::TEXT[]) AS sample_files,
       r.latest_commit_sha,
       r.latest_commit_checked_at
FROM user_repos ur
JOIN repos r ON r.id = ur.repo_id
LEFT JOIN LATERAL (
    SELECT ARRAY(
        SELECT c.file_path
        FROM code_chunks c
        WHERE c.repo_id = r.id
        GROUP BY c.file_path
        ORDER BY array_length(string_to_array(c.file_path, '/'), 1) ASC, c.file_path ASC
        LIMIT 40
    ) AS sample_files
) sf ON TRUE
WHERE ur.user_id = %s
ORDER BY ur.added_at DESC, r.id DESC;
"""


def list_user_repos(user_id: str) -> list[dict]:
    """Return ONLY repositories linked to the authenticated user (RLS-enforced, 1 RTT)."""
    (rows,) = run_user_queries(user_id, [(_LIST_USER_REPOS_SQL, (user_id,))])
    return [_row_to_repo(row) for row in rows]


def get_user_repo(user_id: str, repo_id: int) -> dict | None:
    """Verify ownership AND return repository metadata in one RLS-enforced RTT."""
    sql = """
    SELECT r.id, r.url, r.owner, r.name, r.commit_sha, r.file_count, r.chunk_count,
           r.languages_json, r.skipped_count, r.skipped_summary_json, r.skipped_files_json,
           r.index_status, r.index_message, r.embed_done, r.embed_total, r.ingested_at,
           r.heartbeat_at, ARRAY[]::TEXT[] AS sample_files,
           r.latest_commit_sha, r.latest_commit_checked_at
    FROM user_repos ur
    JOIN repos r ON r.id = ur.repo_id
    WHERE ur.user_id = %s AND ur.repo_id = %s;
    """
    (rows,) = run_user_queries(user_id, [(sql, (user_id, repo_id))])
    return _row_to_repo(rows[0]) if rows else None


def get_daily_usage(user_id: str) -> dict:
    """Return today's repo, question, and embed counts for a user (RLS-scoped, 1 RTT)."""
    sql = """
    SELECT repos_added, questions_asked, embeds_run
    FROM daily_usage
    WHERE user_id = %s AND usage_date = CURRENT_DATE;
    """
    (rows,) = run_user_queries(user_id, [(sql, (user_id,))])
    row = rows[0] if rows else None
    return {
        "repos_added": row[0] if row else 0,
        "questions_asked": row[1] if row else 0,
        "embeds_run": row[2] if row and len(row) > 2 else 0,
    }


def consume_repo_quota(user_id: str, limit: int) -> tuple[bool, int]:
    """Atomically increment today's repo count if under limit. Returns (allowed, used)."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO daily_usage (user_id, usage_date, repos_added, questions_asked)
                VALUES (%s, CURRENT_DATE, 1, 0)
                ON CONFLICT (user_id, usage_date) DO UPDATE
                  SET repos_added = daily_usage.repos_added + 1
                  WHERE daily_usage.repos_added < %s
                RETURNING repos_added;
                """,
                (user_id, limit),
            )
            row = cur.fetchone()
            if row is not None:
                return True, row[0]
            cur.execute(
                "SELECT repos_added FROM daily_usage WHERE user_id = %s AND usage_date = CURRENT_DATE;",
                (user_id,),
            )
            current = cur.fetchone()
            return False, (current[0] if current else limit)


def consume_embed_quota(user_id: str, limit: int) -> tuple[bool, int]:
    """Atomically increment today's embed count if under limit. Returns (allowed, used)."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO daily_usage (user_id, usage_date, repos_added, questions_asked, embeds_run)
                VALUES (%s, CURRENT_DATE, 0, 0, 1)
                ON CONFLICT (user_id, usage_date) DO UPDATE
                  SET embeds_run = daily_usage.embeds_run + 1
                  WHERE daily_usage.embeds_run < %s
                RETURNING embeds_run;
                """,
                (user_id, limit),
            )
            row = cur.fetchone()
            if row is not None:
                return True, row[0]
            cur.execute(
                "SELECT embeds_run FROM daily_usage WHERE user_id = %s AND usage_date = CURRENT_DATE;",
                (user_id,),
            )
            current = cur.fetchone()
            return False, (current[0] if current else limit)


def consume_question_quota(user_id: str, limit: int) -> tuple[bool, int]:
    """Atomically increment today's question count if under limit. Returns (allowed, used)."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO daily_usage (user_id, usage_date, repos_added, questions_asked)
                VALUES (%s, CURRENT_DATE, 0, 1)
                ON CONFLICT (user_id, usage_date) DO UPDATE
                  SET questions_asked = daily_usage.questions_asked + 1
                  WHERE daily_usage.questions_asked < %s
                RETURNING questions_asked;
                """,
                (user_id, limit),
            )
            row = cur.fetchone()
            if row is not None:
                return True, row[0]
            cur.execute(
                "SELECT questions_asked FROM daily_usage WHERE user_id = %s AND usage_date = CURRENT_DATE;",
                (user_id,),
            )
            current = cur.fetchone()
            return False, (current[0] if current else limit)


def refund_question_quota(user_id: str, count: int = 1) -> None:
    """Refund `count` daily question quota units after a server error or timeout (RLS-scoped)."""
    amount = max(0, int(count))
    if amount == 0:
        return
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE daily_usage
                SET questions_asked = GREATEST(0, questions_asked - %s)
                WHERE user_id = %s AND usage_date = CURRENT_DATE;
                """,
                (amount, user_id),
            )


_LIST_CHAT_MESSAGES_SQL = """
                SELECT id, role, text, found, model, citations_json, is_error, created_at, follow_ups_json
                FROM (
                    SELECT id, role, text, found, model, citations_json, is_error, created_at, follow_ups_json
                    FROM chat_messages
                    WHERE user_id = %s AND repo_id = %s
                    ORDER BY id DESC
                    LIMIT %s
                ) recent
                ORDER BY id ASC;
                """


def _rows_to_chat_messages(rows: list[tuple]) -> list[dict]:
    return [
        {
            "id": str(row[0]),
            "role": row[1],
            "text": row[2],
            "found": row[3],
            "model": row[4],
            "citations": _safe_json_loads(row[5], []),
            "isError": bool(row[6]),
            "created_at": row[7].isoformat(),
            "follow_ups": _safe_json_loads(row[8], []) if len(row) > 8 else [],
        }
        for row in rows
    ]


def get_user_repo_messages(user_id: str, repo_id: int, *, limit: int = 200) -> list[dict] | None:
    """Verify repo ownership AND fetch newest chat messages in a single RLS-enforced RTT."""
    limit = max(1, min(limit, 500))
    owner_rows, msg_rows = run_user_queries(
        user_id,
        [
            ("SELECT 1 FROM user_repos WHERE user_id = %s AND repo_id = %s;", (user_id, repo_id)),
            (_LIST_CHAT_MESSAGES_SQL, (user_id, repo_id, limit)),
        ],
    )
    if not owner_rows:
        return None
    return _rows_to_chat_messages(msg_rows)


def list_chat_messages(user_id: str, repo_id: int, *, limit: int = 200) -> list[dict]:
    """Return persisted chat messages for one (user_id, repo_id) pair (RLS-enforced)."""
    limit = max(1, min(limit, 500))
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(_LIST_CHAT_MESSAGES_SQL, (user_id, repo_id, limit))
            rows = cur.fetchall()
    return _rows_to_chat_messages(rows)


def save_chat_message(
    user_id: str,
    repo_id: int,
    *,
    role: str,
    text: str,
    found: bool | None = None,
    model: str | None = None,
    citations: list[dict] | None = None,
    is_error: bool = False,
    follow_ups: list[str] | None = None,
) -> dict:
    """Persist one chat message for (user_id, repo_id) (RLS-enforced)."""
    citations_json = json.dumps(citations or [])
    clean_follow_ups = list(follow_ups or [])
    follow_ups_json = json.dumps(clean_follow_ups)
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO chat_messages
                    (user_id, repo_id, role, text, found, model, citations_json, is_error, follow_ups_json)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id, created_at;
                """,
                (user_id, repo_id, role, text, found, model, citations_json, is_error, follow_ups_json),
            )
            msg_id, created_at = cur.fetchone()
    return {
        "id": str(msg_id),
        "role": role,
        "text": text,
        "found": found,
        "model": model,
        "citations": citations or [],
        "isError": is_error,
        "follow_ups": clean_follow_ups,
        "created_at": created_at.isoformat(),
    }


def clear_chat_messages(user_id: str, repo_id: int) -> int:
    """Delete ONLY this user's chat history for the specified repo."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM chat_messages WHERE user_id = %s AND repo_id = %s;",
                (user_id, repo_id),
            )
            return cur.rowcount


def delete_assistant_reply_after(user_id: str, repo_id: int, after_message_id: int) -> str | None:
    """Delete only the immediate next assistant reply after a user's question (RLS-enforced)."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM chat_messages
                WHERE id = (
                    SELECT id FROM chat_messages
                    WHERE user_id = %s AND repo_id = %s AND id > %s
                    ORDER BY id ASC
                    LIMIT 1
                )
                  AND role = 'assistant'
                  AND user_id = %s AND repo_id = %s
                RETURNING id;
                """,
                (user_id, repo_id, after_message_id, user_id, repo_id),
            )
            row = cur.fetchone()
    return str(row[0]) if row else None


def list_repos() -> list[dict]:
    """Return all ingested repositories ordered by most recent first."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, url, owner, name, commit_sha, file_count, chunk_count,
                       languages_json, skipped_count, skipped_summary_json, skipped_files_json,
                       index_status, index_message, embed_done, embed_total, ingested_at,
                       heartbeat_at
                FROM repos
                ORDER BY ingested_at DESC;
                """
            )
            rows = cur.fetchall()

    return [_row_to_repo(row) for row in rows]


def get_user_repo_overview(user_id: str, repo_id: int) -> tuple[bool, str | None, dict | None]:
    """Verify ownership AND return cached overview for current commit in one RLS-enforced RTT."""
    sql = """
    SELECT r.commit_sha, o.overview_json, o.model, o.generated_at
    FROM user_repos ur
    JOIN repos r ON r.id = ur.repo_id
    LEFT JOIN repo_overviews o
      ON o.repo_id = r.id
     AND o.commit_sha = COALESCE(NULLIF(lower(btrim(r.commit_sha)), ''), 'unknown')
    WHERE ur.user_id = %s AND ur.repo_id = %s;
    """
    (rows,) = run_user_queries(user_id, [(sql, (user_id, repo_id))])
    if not rows:
        return False, None, None
    raw_sha, overview_json, model, generated_at = rows[0]
    key_sha = (raw_sha or "unknown").strip().lower() or "unknown"
    data = _safe_json_loads(overview_json, None) if overview_json else None
    if not isinstance(data, dict):
        return True, key_sha, None
    return (
        True,
        key_sha,
        {
            **data,
            "commit_sha": key_sha,
            "model": model or data.get("model") or "",
            "generated_at": generated_at.isoformat() if generated_at is not None else "",
        },
    )


def get_user_repo_status(user_id: str, repo_id: int) -> dict | None:
    """Verify ownership AND return live indexing/embedding status in one RLS-enforced RTT."""
    status_sql = """
    SELECT r.id, r.index_status, r.index_message, r.embed_done, r.embed_total,
           COUNT(c.id), COUNT(c.embedding), r.heartbeat_at
    FROM repos r
    LEFT JOIN code_chunks c ON c.repo_id = r.id
    WHERE r.id = %s
    GROUP BY r.id;
    """
    owner_rows, status_rows = run_user_queries(
        user_id,
        [
            ("SELECT 1 FROM user_repos WHERE user_id = %s AND repo_id = %s;", (user_id, repo_id)),
            (status_sql, (repo_id,)),
        ],
    )
    if not owner_rows or not status_rows:
        return None
    row = status_rows[0]
    total_chunks = row[5] or 0
    total_embedded = row[6] or 0
    heartbeat = row[7] if len(row) > 7 else None
    return {
        "repo_id": row[0],
        "index_status": row[1] or "ready",
        "index_message": row[2] or "",
        "embed_done": max(row[3] or 0, total_embedded),
        "embed_total": row[4] or total_chunks,
        "total_chunks": total_chunks,
        "total_embedded": total_embedded,
        "heartbeat_at": heartbeat.isoformat() if heartbeat is not None else None,
        "cooldown_seconds": 0,
        "reset_at": None,
    }


def get_repo_status(repo_id: int) -> dict | None:
    """Return lightweight live indexing/embedding status for UI progress polling."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT r.id, r.index_status, r.index_message, r.embed_done, r.embed_total,
                       COUNT(c.id), COUNT(c.embedding), r.heartbeat_at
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
    heartbeat = row[7] if len(row) > 7 else None
    return {
        "repo_id": row[0],
        "index_status": row[1] or "ready",
        "index_message": row[2] or "",
        "embed_done": max(row[3] or 0, total_embedded),
        "embed_total": row[4] or total_chunks,
        "total_chunks": total_chunks,
        "total_embedded": total_embedded,
        "heartbeat_at": heartbeat.isoformat() if heartbeat is not None else None,
        "cooldown_seconds": 0,
        "reset_at": None,
    }


def get_user_repo_chunks(
    user_id: str,
    repo_id: int,
    *,
    file_path: str | None = None,
    limit: int = 100,
    include_content: bool = False,
) -> list[dict] | None:
    """Verify ownership AND fetch stored chunks in one RLS-enforced RTT."""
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
    sql = f"""
    SELECT {columns}
    FROM code_chunks
    {where}
    ORDER BY file_path, start_line
    LIMIT %s;
    """
    owner_rows, rows = run_user_queries(
        user_id,
        [
            ("SELECT 1 FROM user_repos WHERE user_id = %s AND repo_id = %s;", (user_id, repo_id)),
            (sql, tuple(params)),
        ],
    )
    if not owner_rows:
        return None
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


def _merge_neighbor_rows(
    neighbors: list[tuple[int, int, str]],
    start_line: int,
    end_line: int,
    content: str,
    context_lines: int,
) -> tuple[int, int, str]:
    """Merge contiguous stored neighbor chunks around [start_line, end_line] in memory."""
    if context_lines <= 0:
        return start_line, end_line, content

    window_start = max(1, start_line - context_lines)
    window_end = end_line + context_lines

    line_map: dict[int, str] = {}
    for n_start, _n_end, n_content in neighbors:
        if not n_content:
            continue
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

    return ctx_start, ctx_end, "\n".join(line_map[num] for num in range(ctx_start, ctx_end + 1))


def get_user_chunk_by_id(
    user_id: str,
    repo_id: int,
    chunk_id: int,
    *,
    context_lines: int = 15,
) -> tuple[bool, dict | None]:
    """Verify ownership AND fetch a cited chunk + neighbor context in a single RLS-enforced RTT."""
    context_lines = max(0, min(context_lines, 100))
    chunk_sql = """
    WITH target AS (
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
        WHERE c.repo_id = %s AND c.id = %s
    )
    SELECT
        t.id,
        t.repo_id,
        t.file_path,
        t.language,
        t.symbol_name,
        t.chunk_type,
        t.start_line,
        t.end_line,
        t.content,
        t.owner,
        t.name,
        n.start_line,
        n.end_line,
        n.content
    FROM target t
    LEFT JOIN code_chunks n
      ON n.repo_id = t.repo_id
     AND n.file_path = t.file_path
     AND COALESCE(t.language, '') <> 'jupyter'
     AND %s > 0
     AND n.end_line >= GREATEST(1, t.start_line - %s)
     AND n.start_line <= t.end_line + %s
    ORDER BY n.start_line, n.id
    LIMIT 60;
    """
    owner_rows, chunk_rows = run_user_queries(
        user_id,
        [
            ("SELECT 1 FROM user_repos WHERE user_id = %s AND repo_id = %s;", (user_id, repo_id)),
            (chunk_sql, (repo_id, chunk_id, context_lines, context_lines, context_lines)),
        ],
    )
    if not owner_rows:
        return False, None
    if not chunk_rows:
        return True, None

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
        _n_start,
        _n_end,
        _n_content,
    ) = chunk_rows[0]

    if language == "jupyter":
        ctx_start, ctx_end, ctx_content = start_line, end_line, content
    else:
        disk_ctx = _read_disk_context(owner, name, file_path, start_line, end_line, context_lines)
        if disk_ctx is not None:
            ctx_start, ctx_end, ctx_content = disk_ctx
        else:
            neighbors = [
                (r[11], r[12], r[13])
                for r in chunk_rows
                if r[11] is not None and r[13] is not None
            ]
            ctx_start, ctx_end, ctx_content = _merge_neighbor_rows(
                neighbors,
                start_line,
                end_line,
                content,
                context_lines,
            )

    return (
        True,
        {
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
        },
    )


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
