"""Generates and stores Gemini embeddings for code chunks and search queries.

Key design choices:
- Uses `gemini-embedding-001` (free tier) with `output_dimensionality=768` (MRL).
- Uses asymmetric task types: RETRIEVAL_DOCUMENT for code, RETRIEVAL_QUERY for questions.
- L2-normalizes 768-dim vectors as recommended by Google for truncated MRL embeddings.
- Commits after each batch AND updates repos.embed_done/embed_total so large repos
  show live progress in the UI and resume cleanly after rate limits or failures.
"""

from __future__ import annotations

import math
import re
import time
from collections.abc import Callable

from google import genai
from google.genai import types

from app.config import get_gemini_api_key
from app.db import get_connection
from app.schema import EMBEDDING_DIM, update_repo_index_state

EMBEDDING_MODEL = "gemini-embedding-001"
BATCH_SIZE = 20  # Small batches stay safely under free-tier RPM and TPM limits
MAX_EMBED_CHARS = 6000  # Safely under gemini-embedding-001's 2,048-token limit
MAX_RETRIES = 5
RETRY_DELAY_RE = re.compile(r"retry in\s+(\d+(?:\.\d+)?)s", re.IGNORECASE)


def _get_client() -> genai.Client:
    return genai.Client(api_key=get_gemini_api_key())


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        return vec
    return [v / norm for v in vec]


def _to_vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.7f}" for v in vec) + "]"


def _build_chunk_text(
    file_path: str,
    language: str,
    symbol_name: str,
    chunk_type: str,
    start_line: int,
    end_line: int,
    content: str,
) -> str:
    """Prefix each chunk with file/language/symbol metadata so filenames help retrieval."""
    header = (
        f"File: {file_path}\n"
        f"Language: {language}\n"
        f"Symbol: {symbol_name} ({chunk_type})\n"
        f"Lines: {start_line}-{end_line}\n\n"
    )
    budget = max(500, MAX_EMBED_CHARS - len(header))
    body = content[:budget]
    return header + body


def _parse_retry_wait(message: str, attempt: int) -> float:
    """Honor Gemini's suggested retry delay when present, otherwise use backoff."""
    match = RETRY_DELAY_RE.search(message)
    if match:
        return min(75.0, float(match.group(1)) + 3.0)
    return min(65.0, 15.0 * (attempt + 1))


def _embed_with_retry(
    client: genai.Client,
    contents: list[str],
    *,
    task_type: str,
) -> list[list[float]]:
    """Call Gemini embed_content, respecting free-tier 429 retry delays."""
    config = types.EmbedContentConfig(
        task_type=task_type,
        output_dimensionality=EMBEDDING_DIM,
    )

    for attempt in range(MAX_RETRIES + 1):
        try:
            response = client.models.embed_content(
                model=EMBEDDING_MODEL,
                contents=contents,
                config=config,
            )
            return [_l2_normalize(list(item.values)) for item in response.embeddings]
        except Exception as exc:
            raw_msg = str(exc)
            msg = raw_msg.lower()
            is_daily_quota = (
                "perday" in msg
                or "per day" in msg
                or "requests per day" in msg
                or bool(re.search(r"retry in\s+\d+h", msg))
            )
            is_retryable = not is_daily_quota and any(
                token in msg for token in ("429", "resource_exhausted", "quota", "503", "unavailable")
            )
            if not is_retryable or attempt == MAX_RETRIES:
                raise
            wait_seconds = _parse_retry_wait(raw_msg, attempt)
            print(
                f"[embeddings] Rate limit hit; waiting {wait_seconds:.1f}s before retry "
                f"{attempt + 1}/{MAX_RETRIES}..."
            )
            time.sleep(wait_seconds)

    raise RuntimeError("Embedding failed after maximum retries.")


def embed_query(query: str) -> list[float]:
    """Embed a user question using RETRIEVAL_QUERY task type."""
    cleaned = query.strip()
    if not cleaned:
        raise ValueError("Query cannot be empty.")

    client = _get_client()
    vectors = _embed_with_retry(client, [cleaned[:MAX_EMBED_CHARS]], task_type="RETRIEVAL_QUERY")
    return vectors[0]


def embed_repo_chunks(
    repo_id: int,
    *,
    force: bool = False,
    on_progress: Callable[[int, int, str], None] | None = None,
) -> dict:
    """Embed unembedded chunks (resumable after failure) with batch progress tracking."""
    client = _get_client()

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM repos WHERE id = %s;", (repo_id,))
            if cur.fetchone() is None:
                raise ValueError(f"Repository with id {repo_id} not found.")

            cur.execute(
                "SELECT COUNT(*), COUNT(embedding) FROM code_chunks WHERE repo_id = %s;",
                (repo_id,),
            )
            total_chunks, already_embedded = cur.fetchone()

            filter_sql = "" if force else "AND embedding IS NULL"
            cur.execute(
                f"""
                SELECT id, file_path, language, symbol_name, chunk_type, start_line, end_line, content
                FROM code_chunks
                WHERE repo_id = %s {filter_sql}
                ORDER BY id;
                """,
                (repo_id,),
            )
            rows = cur.fetchall()

    base_done = 0 if force else already_embedded
    update_repo_index_state(
        repo_id,
        status="embedding" if rows else "ready",
        message=(
            f"Embedding {len(rows)} chunks ({base_done}/{total_chunks} already cached)..."
            if rows
            else "All chunks are already embedded."
        ),
        embed_done=base_done,
        embed_total=total_chunks,
    )

    embedded_count = 0
    try:
        for start in range(0, len(rows), BATCH_SIZE):
            batch = rows[start : start + BATCH_SIZE]
            texts = [
                _build_chunk_text(
                    row[1], row[2] or "text", row[3], row[4], row[5], row[6], row[7]
                )
                for row in batch
            ]
            vectors = _embed_with_retry(client, texts, task_type="RETRIEVAL_DOCUMENT")

            # Save each batch immediately so progress isn't lost if a rate limit interrupts later.
            with get_connection() as conn:
                with conn.cursor() as cur:
                    cur.executemany(
                        """
                        UPDATE code_chunks
                        SET embedding = %s::vector, embedding_model = %s
                        WHERE id = %s;
                        """,
                        [
                            (_to_vector_literal(vec), EMBEDDING_MODEL, row[0])
                            for row, vec in zip(batch, vectors)
                        ],
                    )
                conn.commit()

            embedded_count += len(batch)
            done_so_far = min(total_chunks, base_done + embedded_count)
            msg = f"Embedded {done_so_far}/{total_chunks} chunks..."
            update_repo_index_state(
                repo_id,
                status="embedding",
                message=msg,
                embed_done=done_so_far,
                embed_total=total_chunks,
            )
            if on_progress:
                on_progress(done_so_far, total_chunks, msg)
            print(f"[embeddings] Saved {done_so_far}/{total_chunks} chunks")
    except Exception as exc:
        update_repo_index_state(
            repo_id,
            status="failed",
            message=f"Paused at {base_done + embedded_count}/{total_chunks} chunks: {type(exc).__name__}. Click re-index to resume.",
            embed_done=base_done + embedded_count,
            embed_total=total_chunks,
        )
        raise

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT COUNT(*), COUNT(embedding)
                FROM code_chunks
                WHERE repo_id = %s;
                """,
                (repo_id,),
            )
            total_chunks, total_embedded = cur.fetchone()

    update_repo_index_state(
        repo_id,
        status="ready",
        message=f"Ready ({total_embedded}/{total_chunks} chunks embedded).",
        embed_done=total_embedded,
        embed_total=total_chunks,
    )

    return {
        "repo_id": repo_id,
        "model": EMBEDDING_MODEL,
        "dimensions": EMBEDDING_DIM,
        "embedded_now": embedded_count,
        "total_embedded": total_embedded,
        "total_chunks": total_chunks,
        "remaining_unembedded": total_chunks - total_embedded,
    }
