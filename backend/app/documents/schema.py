"""Database schema and RLS-enforced CRUD helpers for private user Documents."""

from __future__ import annotations

import json

from app.db import get_direct_connection, get_user_connection, run_user_queries
from app.schema import EMBEDDING_DIM

DOCUMENTS_SCHEMA_SQL = f"""
CREATE TABLE IF NOT EXISTS documents (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    file_ext TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    page_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'uploading'
        CHECK (status IN ('uploading', 'reading', 'ocr', 'indexing', 'ready', 'failed')),
    status_message TEXT NOT NULL DEFAULT '',
    ocr_done INTEGER NOT NULL DEFAULT 0,
    ocr_total INTEGER NOT NULL DEFAULT 0,
    embed_done INTEGER NOT NULL DEFAULT 0,
    embed_total INTEGER NOT NULL DEFAULT 0,
    warnings_json TEXT NOT NULL DEFAULT '[]',
    error_message TEXT NOT NULL DEFAULT '',
    heartbeat_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE documents ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_documents_user_created
    ON documents(user_id, created_at DESC, id DESC);

-- Persistent private blob store (originals + rendered page PNGs).
CREATE TABLE IF NOT EXISTS document_blobs (
    id BIGSERIAL PRIMARY KEY,
    doc_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('original', 'page_image')),
    page_number INTEGER NOT NULL DEFAULT 0,
    content_type TEXT NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (doc_id, kind, page_number)
);

CREATE INDEX IF NOT EXISTS idx_document_blobs_lookup
    ON document_blobs(user_id, doc_id, kind, page_number);

-- Per-page extracted text, method ('text' | 'ocr'), warnings, and resume flag.
CREATE TABLE IF NOT EXISTS document_pages (
    id BIGSERIAL PRIMARY KEY,
    doc_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL,
    extracted_text TEXT NOT NULL DEFAULT '',
    method TEXT NOT NULL DEFAULT 'text' CHECK (method IN ('text', 'ocr')),
    warnings_json TEXT NOT NULL DEFAULT '[]',
    ocr_done BOOLEAN NOT NULL DEFAULT FALSE,
    has_image BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (doc_id, page_number)
);

CREATE INDEX IF NOT EXISTS idx_document_pages_doc
    ON document_pages(user_id, doc_id, page_number);

-- Document chunks with exact per-user/per-doc cosine scan (NO HNSW index!)
-- and Python-tokenized multilingual search_text for English/Hindi/Marathi FTS.
CREATE TABLE IF NOT EXISTS document_chunks (
    id BIGSERIAL PRIMARY KEY,
    doc_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    page_number INTEGER NOT NULL,
    section_heading TEXT NOT NULL DEFAULT '',
    chunk_type TEXT NOT NULL DEFAULT 'text' CHECK (chunk_type IN ('text', 'table')),
    content TEXT NOT NULL,
    search_text TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL,
    embedding vector({EMBEDDING_DIM}),
    embedding_model TEXT,
    search_vector tsvector
        GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce(search_text, ''))) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_chunks_user_doc
    ON document_chunks(user_id, doc_id, page_number);

CREATE INDEX IF NOT EXISTS idx_document_chunks_hash
    ON document_chunks(user_id, doc_id, content_hash);

CREATE INDEX IF NOT EXISTS idx_document_chunks_search_gin
    ON document_chunks USING gin (search_vector);

-- Ensure no approximate HNSW index exists on document_chunks.
DROP INDEX IF EXISTS idx_document_chunks_embedding_hnsw;

-- Per-user document chat history (separate from repo chat).
CREATE TABLE IF NOT EXISTS document_chat_messages (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    doc_ids_json TEXT NOT NULL DEFAULT '[]',
    found BOOLEAN,
    model TEXT,
    citations_json TEXT NOT NULL DEFAULT '[]',
    is_error BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_chat_user
    ON document_chat_messages(user_id, id DESC);

-- Grants & strict FORCE ROW LEVEL SECURITY for repofetch_rls (no shared data between users).
GRANT SELECT, INSERT, UPDATE, DELETE ON
    documents, document_blobs, document_pages, document_chunks, document_chat_messages
    TO repofetch_rls;
GRANT USAGE, SELECT ON SEQUENCE
    documents_id_seq,
    document_blobs_id_seq,
    document_pages_id_seq,
    document_chunks_id_seq,
    document_chat_messages_id_seq
    TO repofetch_rls;

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS documents_owner ON documents;
CREATE POLICY documents_owner ON documents
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));

ALTER TABLE document_blobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_blobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS document_blobs_owner ON document_blobs;
CREATE POLICY document_blobs_owner ON document_blobs
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));

ALTER TABLE document_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_pages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS document_pages_owner ON document_pages;
CREATE POLICY document_pages_owner ON document_pages
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));

ALTER TABLE document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chunks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS document_chunks_owner ON document_chunks;
CREATE POLICY document_chunks_owner ON document_chunks
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));

ALTER TABLE document_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chat_messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS document_chat_messages_owner ON document_chat_messages;
CREATE POLICY document_chat_messages_owner ON document_chat_messages
    USING (user_id = current_setting('app.user_id', true))
    WITH CHECK (user_id = current_setting('app.user_id', true));
"""


def _safe_json(raw: str | None, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return default


def init_documents_schema(*, conn=None) -> None:
    """Create Documents tables, indexes, grants, and FORCE RLS policies."""
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(DOCUMENTS_SCHEMA_SQL)
        conn.commit()
        return
    with get_direct_connection() as own_conn:
        with own_conn.cursor() as cur:
            cur.execute(DOCUMENTS_SCHEMA_SQL)
        own_conn.commit()


def _row_to_doc(row: tuple) -> dict:
    heartbeat = row[16] if len(row) > 16 else None
    return {
        "doc_id": row[0],
        "filename": row[1],
        "file_ext": row[2],
        "mime_type": row[3],
        "size_bytes": row[4],
        "page_count": row[5] or 0,
        "status": row[6],
        "status_message": row[7] or "",
        "ocr_done": row[8] or 0,
        "ocr_total": row[9] or 0,
        "embed_done": row[10] or 0,
        "embed_total": row[11] or 0,
        "warnings": _safe_json(row[12], []),
        "error_message": row[13] or "",
        "created_at": row[14].isoformat(),
        "updated_at": row[15].isoformat(),
        "heartbeat_at": heartbeat.isoformat() if heartbeat is not None else None,
    }


def count_user_documents(user_id: str) -> int:
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM documents WHERE user_id = %s;", (user_id,))
            return int(cur.fetchone()[0])


def create_document(
    user_id: str,
    *,
    filename: str,
    file_ext: str,
    mime_type: str,
    size_bytes: int,
) -> dict:
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO documents (user_id, filename, file_ext, mime_type, size_bytes, status, status_message, heartbeat_at)
                VALUES (%s, %s, %s, %s, %s, 'uploading', 'Uploaded — queued for reading...', NOW())
                RETURNING id, filename, file_ext, mime_type, size_bytes, page_count,
                          status, status_message, ocr_done, ocr_total, embed_done, embed_total,
                          warnings_json, error_message, created_at, updated_at, heartbeat_at;
                """,
                (user_id, filename, file_ext, mime_type, size_bytes),
            )
            row = cur.fetchone()
    return _row_to_doc(row)


def create_document_if_under_limit(
    user_id: str,
    *,
    max_docs: int,
    filename: str,
    file_ext: str,
    mime_type: str,
    size_bytes: int,
) -> dict | None:
    """Atomically insert a document row only when this user has fewer than `max_docs` rows.

    Uses a per-user transaction advisory lock so concurrent uploads across workers/pods
    cannot race past the limit under READ COMMITTED.
    """
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(hashtext('repofetch_doc_limit:' || %s));", (user_id,))
            cur.execute(
                """
                INSERT INTO documents (user_id, filename, file_ext, mime_type, size_bytes, status, status_message, heartbeat_at)
                SELECT %s, %s, %s, %s, %s, 'uploading', 'Uploaded — queued for reading...', NOW()
                WHERE (SELECT COUNT(*) FROM documents WHERE user_id = %s) < %s
                RETURNING id, filename, file_ext, mime_type, size_bytes, page_count,
                          status, status_message, ocr_done, ocr_total, embed_done, embed_total,
                          warnings_json, error_message, created_at, updated_at, heartbeat_at;
                """,
                (user_id, filename, file_ext, mime_type, size_bytes, user_id, max_docs),
            )
            row = cur.fetchone()
    return _row_to_doc(row) if row is not None else None


def list_user_documents(user_id: str) -> list[dict]:
    sql = """
    SELECT id, filename, file_ext, mime_type, size_bytes, page_count,
           status, status_message, ocr_done, ocr_total, embed_done, embed_total,
           warnings_json, error_message, created_at, updated_at, heartbeat_at
    FROM documents
    WHERE user_id = %s
    ORDER BY created_at DESC, id DESC;
    """
    (rows,) = run_user_queries(user_id, [(sql, (user_id,))])
    return [_row_to_doc(r) for r in rows]


def get_user_document(user_id: str, doc_id: int) -> dict | None:
    sql = """
    SELECT id, filename, file_ext, mime_type, size_bytes, page_count,
           status, status_message, ocr_done, ocr_total, embed_done, embed_total,
           warnings_json, error_message, created_at, updated_at, heartbeat_at
    FROM documents
    WHERE user_id = %s AND id = %s;
    """
    (rows,) = run_user_queries(user_id, [(sql, (user_id, doc_id))])
    return _row_to_doc(rows[0]) if rows else None


def get_user_document_detail(user_id: str, doc_id: int) -> dict | None:
    """Fetch document metadata AND page list in one RLS-enforced RTT."""
    doc_sql = """
    SELECT id, filename, file_ext, mime_type, size_bytes, page_count,
           status, status_message, ocr_done, ocr_total, embed_done, embed_total,
           warnings_json, error_message, created_at, updated_at, heartbeat_at
    FROM documents
    WHERE user_id = %s AND id = %s;
    """
    pages_sql = """
    SELECT page_number, method, warnings_json, ocr_done, has_image
    FROM document_pages
    WHERE user_id = %s AND doc_id = %s
    ORDER BY page_number ASC;
    """
    doc_rows, page_rows = run_user_queries(
        user_id,
        [
            (doc_sql, (user_id, doc_id)),
            (pages_sql, (user_id, doc_id)),
        ],
    )
    if not doc_rows:
        return None
    pages = [
        {
            "page_number": r[0],
            "method": r[1],
            "warnings": _safe_json(r[2], []),
            "ocr_done": bool(r[3]),
            "has_image": bool(r[4]),
        }
        for r in page_rows
    ]
    return {**_row_to_doc(doc_rows[0]), "pages": pages}


def get_user_document_page(user_id: str, doc_id: int, page_number: int) -> tuple[bool, dict | None]:
    """Fetch document metadata AND extracted page text in one RLS-enforced RTT."""
    doc_sql = """
    SELECT filename, file_ext, page_count
    FROM documents
    WHERE user_id = %s AND id = %s;
    """
    page_sql = """
    SELECT page_number, method, warnings_json, ocr_done, has_image, extracted_text
    FROM document_pages
    WHERE user_id = %s AND doc_id = %s AND page_number = %s;
    """
    doc_rows, page_rows = run_user_queries(
        user_id,
        [
            (doc_sql, (user_id, doc_id)),
            (page_sql, (user_id, doc_id, page_number)),
        ],
    )
    if not doc_rows:
        return False, None
    if not page_rows:
        return True, None
    filename, file_ext, page_count = doc_rows[0]
    row = page_rows[0]
    return (
        True,
        {
            "doc_id": doc_id,
            "page_number": row[0],
            "method": row[1],
            "warnings": _safe_json(row[2], []),
            "ocr_done": bool(row[3]),
            "has_image": bool(row[4]),
            "extracted_text": row[5] or "",
            "filename": filename,
            "file_ext": file_ext,
            "page_count": page_count or 0,
        },
    )


def get_user_document_blob(
    user_id: str,
    doc_id: int,
    kind: str,
    page_number: int,
) -> tuple[bool, str | None, str | None, tuple[bytes, str] | None]:
    """Fetch document metadata AND a stored Postgres blob in one RLS-enforced RTT."""
    doc_sql = """
    SELECT filename, file_ext
    FROM documents
    WHERE user_id = %s AND id = %s;
    """
    blob_sql = """
    SELECT data, content_type
    FROM document_blobs
    WHERE user_id = %s AND doc_id = %s AND kind = %s AND page_number = %s;
    """
    doc_rows, blob_rows = run_user_queries(
        user_id,
        [
            (doc_sql, (user_id, doc_id)),
            (blob_sql, (user_id, doc_id, kind, page_number)),
        ],
    )
    if not doc_rows:
        return False, None, None, None
    filename, file_ext = doc_rows[0]
    blob = (bytes(blob_rows[0][0]), blob_rows[0][1]) if blob_rows else None
    return True, filename, file_ext, blob


def get_user_document_lazy_render_inputs(
    user_id: str,
    doc_id: int,
    page_number: int,
    *,
    include_original: bool = False,
) -> tuple[str | None, bytes | None]:
    """Fetch extracted text (and optionally original PDF bytes) in one RLS-enforced RTT."""
    queries: list[tuple[str, tuple]] = [
        (
            "SELECT extracted_text FROM document_pages WHERE user_id = %s AND doc_id = %s AND page_number = %s;",
            (user_id, doc_id, page_number),
        )
    ]
    if include_original:
        queries.append(
            (
                "SELECT data FROM document_blobs WHERE user_id = %s AND doc_id = %s AND kind = 'original' AND page_number = 0;",
                (user_id, doc_id),
            )
        )
    results = run_user_queries(user_id, queries)
    page_rows = results[0]
    text = (page_rows[0][0] or "") if page_rows else None
    orig_bytes = bytes(results[1][0][0]) if (include_original and results[1]) else None
    return text, orig_bytes


_ACTIVE_DOC_STATUSES = {"uploading", "reading", "ocr", "indexing"}
_TERMINAL_DOC_STATUSES = {"ready", "failed"}


def update_document_state(
    user_id: str,
    doc_id: int,
    *,
    status: str | None = None,
    status_message: str | None = None,
    page_count: int | None = None,
    ocr_done: int | None = None,
    ocr_total: int | None = None,
    embed_done: int | None = None,
    embed_total: int | None = None,
    warnings: list[str] | None = None,
    error_message: str | None = None,
) -> None:
    sets = ["updated_at = NOW()"]
    params: list = []
    if status is not None:
        sets.append("status = %s")
        params.append(status)
        if status in _ACTIVE_DOC_STATUSES:
            sets.append("heartbeat_at = NOW()")
        elif status in _TERMINAL_DOC_STATUSES:
            sets.append("heartbeat_at = NULL")
    if status_message is not None:
        sets.append("status_message = %s")
        params.append(status_message)
    if page_count is not None:
        sets.append("page_count = %s")
        params.append(page_count)
    if ocr_done is not None:
        sets.append("ocr_done = %s")
        params.append(ocr_done)
    if ocr_total is not None:
        sets.append("ocr_total = %s")
        params.append(ocr_total)
    if embed_done is not None:
        sets.append("embed_done = %s")
        params.append(embed_done)
    if embed_total is not None:
        sets.append("embed_total = %s")
        params.append(embed_total)
    if warnings is not None:
        sets.append("warnings_json = %s")
        params.append(json.dumps(warnings[:50]))
    if error_message is not None:
        sets.append("error_message = %s")
        params.append(error_message[:500])

    params.extend([user_id, doc_id])
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE documents SET {', '.join(sets)} WHERE user_id = %s AND id = %s;",
                params,
            )


def touch_document_heartbeat(user_id: str, doc_id: int) -> None:
    """Refresh `heartbeat_at` for an active document job so other instances won't kill it."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE documents
                SET heartbeat_at = NOW(), updated_at = NOW()
                WHERE user_id = %s AND id = %s
                  AND status IN ('uploading', 'reading', 'ocr', 'indexing');
                """,
                (user_id, doc_id),
            )


def recover_stale_document_jobs(stale_minutes: int = 15, *, conn=None) -> int:
    """Fail only document jobs whose heartbeat is older than `stale_minutes` (requires owner/BYPASSRLS)."""
    mins = max(1, int(stale_minutes))
    msg = "Processing paused after a server restart. Click Retry to resume."
    sql = """
        UPDATE documents
        SET status = 'failed',
            status_message = %s,
            error_message = %s,
            heartbeat_at = NULL,
            updated_at = NOW()
        WHERE status IN ('uploading', 'reading', 'ocr', 'indexing')
          AND COALESCE(heartbeat_at, updated_at) < NOW() - make_interval(mins => %s);
    """
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(sql, (msg, msg, mins))
            recovered = cur.rowcount or 0
        conn.commit()
        return recovered
    with get_direct_connection() as own_conn:
        with own_conn.cursor() as cur:
            cur.execute(sql, (msg, msg, mins))
            recovered = cur.rowcount or 0
        own_conn.commit()
    return recovered


def upsert_document_page(
    user_id: str,
    doc_id: int,
    *,
    page_number: int,
    extracted_text: str,
    method: str,
    warnings: list[str],
    ocr_done: bool,
    has_image: bool,
) -> None:
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO document_pages
                    (doc_id, user_id, page_number, extracted_text, method, warnings_json, ocr_done, has_image, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (doc_id, page_number) DO UPDATE SET
                    extracted_text = EXCLUDED.extracted_text,
                    method = EXCLUDED.method,
                    warnings_json = EXCLUDED.warnings_json,
                    ocr_done = EXCLUDED.ocr_done,
                    has_image = EXCLUDED.has_image,
                    updated_at = NOW();
                """,
                (doc_id, user_id, page_number, extracted_text, method, json.dumps(warnings), ocr_done, has_image),
            )


def save_extracted_pages_batch(
    user_id: str,
    doc_id: int,
    pages: list[dict],
    blobs: list[tuple[int, str, bytes]] | None = None,
    *,
    page_count: int,
    ocr_total: int,
    warnings: list[str],
) -> None:
    """Persist all initial document pages, optional Postgres page PNGs, and counters in ONE connection."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            if blobs:
                cur.executemany(
                    """
                    INSERT INTO document_blobs (doc_id, user_id, kind, page_number, content_type, data)
                    VALUES (%s, %s, 'page_image', %s, %s, %s)
                    ON CONFLICT (doc_id, kind, page_number) DO UPDATE SET
                        content_type = EXCLUDED.content_type,
                        data = EXCLUDED.data,
                        created_at = NOW();
                    """,
                    [(doc_id, user_id, pnum, ctype, raw) for pnum, ctype, raw in blobs],
                )
            if pages:
                cur.executemany(
                    """
                    INSERT INTO document_pages
                        (doc_id, user_id, page_number, extracted_text, method, warnings_json, ocr_done, has_image, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (doc_id, page_number) DO UPDATE SET
                        extracted_text = EXCLUDED.extracted_text,
                        method = EXCLUDED.method,
                        warnings_json = EXCLUDED.warnings_json,
                        ocr_done = EXCLUDED.ocr_done,
                        has_image = EXCLUDED.has_image,
                        updated_at = NOW();
                    """,
                    [
                        (
                            doc_id,
                            user_id,
                            p["page_number"],
                            p["extracted_text"],
                            p["method"],
                            json.dumps(p["warnings"]),
                            p["ocr_done"],
                            p["has_image"],
                        )
                        for p in pages
                    ],
                )
            cur.execute(
                """
                UPDATE documents
                SET page_count = %s,
                    ocr_done = 0,
                    ocr_total = %s,
                    warnings_json = %s,
                    updated_at = NOW()
                WHERE user_id = %s AND id = %s;
                """,
                (page_count, ocr_total, json.dumps(warnings[:50]), user_id, doc_id),
            )


def list_document_pages(user_id: str, doc_id: int, *, include_text: bool = False) -> list[dict]:
    cols = (
        "page_number, method, warnings_json, ocr_done, has_image, extracted_text"
        if include_text
        else "page_number, method, warnings_json, ocr_done, has_image"
    )
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT {cols}
                FROM document_pages
                WHERE user_id = %s AND doc_id = %s
                ORDER BY page_number ASC;
                """,
                (user_id, doc_id),
            )
            rows = cur.fetchall()
    out = []
    for r in rows:
        item = {
            "page_number": r[0],
            "method": r[1],
            "warnings": _safe_json(r[2], []),
            "ocr_done": bool(r[3]),
            "has_image": bool(r[4]),
        }
        if include_text:
            item["extracted_text"] = r[5] or ""
        out.append(item)
    return out


def get_document_page(user_id: str, doc_id: int, page_number: int) -> dict | None:
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT page_number, method, warnings_json, ocr_done, has_image, extracted_text
                FROM document_pages
                WHERE user_id = %s AND doc_id = %s AND page_number = %s;
                """,
                (user_id, doc_id, page_number),
            )
            row = cur.fetchone()
    if row is None:
        return None
    return {
        "doc_id": doc_id,
        "page_number": row[0],
        "method": row[1],
        "warnings": _safe_json(row[2], []),
        "ocr_done": bool(row[3]),
        "has_image": bool(row[4]),
        "extracted_text": row[5] or "",
    }


def save_document_chunks_incremental(user_id: str, doc_id: int, chunks: list[dict]) -> tuple[int, int]:
    """Keep unchanged chunks/embeddings by content_hash, delete stale ones, insert new ones.

    Returns (reused_embedded_count, total_chunks).
    """
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, content_hash, embedding IS NOT NULL
                FROM document_chunks
                WHERE user_id = %s AND doc_id = %s
                ORDER BY (embedding IS NOT NULL) DESC, id ASC;
                """,
                (user_id, doc_id),
            )
            existing_by_hash: dict[str, list[tuple[int, bool]]] = {}
            for cid, c_hash, has_emb in cur.fetchall():
                existing_by_hash.setdefault(c_hash, []).append((cid, bool(has_emb)))

            keep_ids: list[int] = []
            reused_embedded = 0
            insert_rows: list[tuple] = []
            for c in chunks:
                bucket = existing_by_hash.get(c["content_hash"])
                if bucket:
                    kept_id, has_emb = bucket.pop(0)
                    keep_ids.append(kept_id)
                    if has_emb:
                        reused_embedded += 1
                    continue
                insert_rows.append(
                    (
                        doc_id,
                        user_id,
                        c["page_number"],
                        c["section_heading"],
                        c["chunk_type"],
                        c["content"],
                        c["search_text"],
                        c["content_hash"],
                    )
                )

            if keep_ids:
                cur.execute(
                    "DELETE FROM document_chunks WHERE user_id = %s AND doc_id = %s AND id <> ALL(%s);",
                    (user_id, doc_id, keep_ids),
                )
            else:
                cur.execute(
                    "DELETE FROM document_chunks WHERE user_id = %s AND doc_id = %s;",
                    (user_id, doc_id),
                )

            if insert_rows:
                cur.executemany(
                    """
                    INSERT INTO document_chunks
                        (doc_id, user_id, page_number, section_heading, chunk_type, content, search_text, content_hash)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s);
                    """,
                    insert_rows,
                )

    return reused_embedded, len(chunks)


def _is_matching_doc_id(raw: object, target_doc_id: int) -> bool:
    if raw is None or isinstance(raw, bool):
        return False
    try:
        return int(raw) == target_doc_id
    except (TypeError, ValueError):
        return False


def delete_document_and_citations(user_id: str, doc_id: int) -> bool:
    """Atomically remove the document, its blobs/pages/chunks/embeddings, AND citations referencing it."""
    pattern = f"%{doc_id}%"
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            # Verify ownership & remove doc (CASCADE removes document_blobs, document_pages, document_chunks).
            cur.execute(
                "DELETE FROM documents WHERE user_id = %s AND id = %s RETURNING id;",
                (user_id, doc_id),
            )
            if cur.fetchone() is None:
                return False

            # Filter candidate chat rows in SQL first, then match integer doc_id safely in Python.
            cur.execute(
                """
                SELECT id, citations_json, doc_ids_json
                FROM document_chat_messages
                WHERE user_id = %s
                  AND (citations_json LIKE %s OR doc_ids_json LIKE %s);
                """,
                (user_id, pattern, pattern),
            )
            for msg_id, cit_raw, doc_ids_raw in cur.fetchall():
                cits = _safe_json(cit_raw, [])
                doc_ids = _safe_json(doc_ids_raw, [])
                new_cits = [
                    c for c in cits
                    if not (isinstance(c, dict) and _is_matching_doc_id(c.get("doc_id"), doc_id))
                ]
                new_doc_ids = [d for d in doc_ids if not _is_matching_doc_id(d, doc_id)]
                if len(new_cits) != len(cits) or len(new_doc_ids) != len(doc_ids):
                    cur.execute(
                        """
                        UPDATE document_chat_messages
                        SET citations_json = %s, doc_ids_json = %s
                        WHERE user_id = %s AND id = %s;
                        """,
                        (json.dumps(new_cits), json.dumps(new_doc_ids), user_id, msg_id),
                    )
    return True


def list_document_chat_messages(user_id: str, *, limit: int = 200) -> list[dict]:
    """Return newest document chat messages ordered oldest-to-newest (RLS-enforced, 1 RTT)."""
    limit = max(1, min(limit, 500))
    sql = """
    SELECT id, role, text, doc_ids_json, found, model, citations_json, is_error, created_at
    FROM (
        SELECT id, role, text, doc_ids_json, found, model, citations_json, is_error, created_at
        FROM document_chat_messages
        WHERE user_id = %s
        ORDER BY id DESC
        LIMIT %s
    ) recent
    ORDER BY id ASC;
    """
    (rows,) = run_user_queries(user_id, [(sql, (user_id, limit))])
    return [
        {
            "id": str(r[0]),
            "role": r[1],
            "text": r[2],
            "doc_ids": _safe_json(r[3], []),
            "found": r[4],
            "model": r[5],
            "citations": _safe_json(r[6], []),
            "isError": bool(r[7]),
            "created_at": r[8].isoformat(),
        }
        for r in rows
    ]


def save_document_chat_message(
    user_id: str,
    *,
    role: str,
    text: str,
    doc_ids: list[int] | None = None,
    found: bool | None = None,
    model: str | None = None,
    citations: list[dict] | None = None,
    is_error: bool = False,
) -> dict:
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO document_chat_messages
                    (user_id, role, text, doc_ids_json, found, model, citations_json, is_error)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id, created_at;
                """,
                (
                    user_id,
                    role,
                    text,
                    json.dumps(doc_ids or []),
                    found,
                    model,
                    json.dumps(citations or []),
                    is_error,
                ),
            )
            msg_id, created_at = cur.fetchone()
    return {
        "id": str(msg_id),
        "role": role,
        "text": text,
        "doc_ids": doc_ids or [],
        "found": found,
        "model": model,
        "citations": citations or [],
        "isError": is_error,
        "created_at": created_at.isoformat(),
    }


def clear_document_chat_messages(user_id: str) -> int:
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM document_chat_messages WHERE user_id = %s;", (user_id,))
            return cur.rowcount


def delete_document_assistant_reply_after(user_id: str, after_message_id: int) -> str | None:
    """Delete only the immediate next assistant reply after a user's document question (RLS-enforced)."""
    with get_user_connection(user_id) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM document_chat_messages
                WHERE id = (
                    SELECT id FROM document_chat_messages
                    WHERE user_id = %s AND id > %s
                    ORDER BY id ASC
                    LIMIT 1
                )
                  AND role = 'assistant'
                  AND user_id = %s
                RETURNING id;
                """,
                (user_id, after_message_id, user_id),
            )
            row = cur.fetchone()
    return str(row[0]) if row else None
