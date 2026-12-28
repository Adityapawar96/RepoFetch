"""Resumable background processor for uploaded documents: read -> OCR (page x of y) -> chunk -> embed.

Privacy:
- Never logs document text, OCR output, or user content.
"""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor, as_completed

from app.config import (
    get_embed_max_batch_texts,
    get_embed_max_batch_tokens,
    get_gemini_api_key,
    get_max_doc_pages,
)
from app.db import get_user_connection
from app.documents.chunker import chunk_document_page
from app.documents.extractor import (
    inspect_and_extract_pages,
    is_daily_quota_error,
    ocr_image_with_gemini,
)
from app.documents.schema import (
    get_user_document,
    list_document_pages,
    save_document_chunks_incremental,
    save_extracted_pages_batch,
    touch_document_heartbeat,
    update_document_state,
    upsert_document_page,
)
from app.documents.storage import PostgresBlobStorage, get_blob_storage
from app.embedding_limiter import EmbeddingDailyLimitError, split_into_token_batches
from app.embeddings import EMBEDDING_MODEL, _embed_with_retry, _to_vector_literal

from google import genai

DOC_EMBED_BATCH_SIZE = 20
MAX_DOC_EMBED_CHARS = 6000
OCR_CONCURRENCY = 3

HEARTBEAT_INTERVAL_SECONDS = 60.0
_DOC_LOCKS_GUARD = threading.Lock()
_DOC_LOCKS: dict[int, threading.Lock] = {}


class _HeartbeatThread:
    """Periodically refreshes `documents.heartbeat_at` while a job is active."""

    def __init__(self, user_id: str, doc_id: int, interval: float = HEARTBEAT_INTERVAL_SECONDS) -> None:
        self._user_id = user_id
        self._doc_id = doc_id
        self._interval = interval
        self._stop = threading.Event()
        self._thread = threading.Thread(
            target=self._run,
            daemon=True,
            name=f"doc-heartbeat-{doc_id}",
        )

    def _run(self) -> None:
        while not self._stop.wait(self._interval):
            try:
                touch_document_heartbeat(self._user_id, self._doc_id)
            except Exception:
                pass

    def __enter__(self) -> _HeartbeatThread:
        self._thread.start()
        return self

    def __exit__(self, *_args) -> None:
        self._stop.set()
        self._thread.join(timeout=1.0)


def _get_doc_lock(doc_id: int) -> threading.Lock:
    with _DOC_LOCKS_GUARD:
        lock = _DOC_LOCKS.get(doc_id)
        if lock is None:
            lock = threading.Lock()
            _DOC_LOCKS[doc_id] = lock
        return lock


def _build_doc_chunk_embed_text(filename: str, page_number: int, section: str, content: str) -> str:
    header = f"Document: {filename}\nPage: {page_number}\nSection: {section or 'General'}\n\n"
    budget = max(500, MAX_DOC_EMBED_CHARS - len(header))
    return header + content[:budget]


def process_document(user_id: str, doc_id: int) -> dict:
    """Process (or resume) a user's document end-to-end safely.

    Resumes automatically from already-saved OCR pages and already-embedded chunks.
    """
    lock = _get_doc_lock(doc_id)
    if not lock.acquire(blocking=False):
        return {"doc_id": doc_id, "status": "busy"}

    try:
      with _HeartbeatThread(user_id, doc_id):
        doc = get_user_document(user_id, doc_id)
        if doc is None:
            return {"doc_id": doc_id, "status": "deleted"}

        storage = get_blob_storage()
        existing_pages = {p["page_number"]: p for p in list_document_pages(user_id, doc_id, include_text=True)}
        all_warnings: list[str] = list(doc.get("warnings") or [])

        # Step 1: Reading & text-layer inspection (skip if pages were already prepared).
        if not existing_pages:
            update_document_state(
                user_id,
                doc_id,
                status="reading",
                status_message="Reading document and checking text layer...",
                error_message="",
            )
            orig = storage.get_blob(user_id, doc_id, "original", 0)
            if orig is None:
                raise RuntimeError("Original document file is missing from storage.")
            raw_bytes, _orig_mime = orig

            extracted = inspect_and_extract_pages(
                raw_bytes,
                doc["file_ext"],
                max_pages=get_max_doc_pages(),
            )
            page_count = len(extracted)
            ocr_total = sum(1 for p in extracted if p.needs_ocr)

            page_rows: list[dict] = []
            pg_blobs: list[tuple[int, str, bytes]] = []
            is_pg_storage = isinstance(storage, PostgresBlobStorage)
            for p in extracted:
                if p.image_bytes:
                    if is_pg_storage:
                        pg_blobs.append((p.page_number, p.image_mime, p.image_bytes))
                    else:
                        storage.put_blob(
                            user_id,
                            doc_id,
                            "page_image",
                            p.page_number,
                            p.image_mime,
                            p.image_bytes,
                        )
                page_rows.append(
                    {
                        "page_number": p.page_number,
                        "extracted_text": p.text,
                        "method": "ocr" if p.needs_ocr else "text",
                        "warnings": p.warnings,
                        "ocr_done": not p.needs_ocr,
                        "has_image": bool(p.image_bytes or p.has_preview),
                    }
                )
                for w in p.warnings:
                    tagged = f"Page {p.page_number}: {w}"
                    if tagged not in all_warnings:
                        all_warnings.append(tagged)

            save_extracted_pages_batch(
                user_id,
                doc_id,
                page_rows,
                pg_blobs if is_pg_storage else None,
                page_count=page_count,
                ocr_total=ocr_total,
                warnings=all_warnings,
            )
            existing_pages = {p["page_number"]: p for p in list_document_pages(user_id, doc_id, include_text=True)}

        # Step 2: OCR pending pages in small parallel batches (exact same model/prompt; saves every page immediately).
        pending_ocr = [
            p for p in sorted(existing_pages.values(), key=lambda x: x["page_number"])
            if p["method"] == "ocr" and not p["ocr_done"]
        ]
        total_ocr_pages = sum(1 for p in existing_pages.values() if p["method"] == "ocr")
        done_ocr_pages = total_ocr_pages - len(pending_ocr)

        if pending_ocr:
            update_document_state(
                user_id,
                doc_id,
                status="ocr",
                status_message=f"OCR (page {done_ocr_pages + 1} of {total_ocr_pages})...",
                ocr_done=done_ocr_pages,
                ocr_total=total_ocr_pages,
            )
            stop_event = threading.Event()
            progress_lock = threading.Lock()

            def _run_one_ocr(page_row: dict):
                if stop_event.is_set():
                    return None
                pnum = page_row["page_number"]
                img_blob = storage.get_blob(user_id, doc_id, "page_image", pnum)
                if img_blob is None:
                    raise RuntimeError(f"Page {pnum} image missing for OCR.")
                img_bytes, img_mime = img_blob
                ocr_text, ocr_warnings = ocr_image_with_gemini(img_bytes, img_mime)
                return page_row, ocr_text, ocr_warnings

            first_error: Exception | None = None
            workers = max(1, min(OCR_CONCURRENCY, len(pending_ocr)))
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(_run_one_ocr, p) for p in pending_ocr]
                for fut in as_completed(futures):
                    try:
                        res = fut.result()
                    except Exception as exc:
                        if first_error is None:
                            first_error = exc
                        if is_daily_quota_error(str(exc)):
                            stop_event.set()
                        continue
                    if res is None:
                        continue
                    page_row, ocr_text, ocr_warnings = res
                    page_num = page_row["page_number"]
                    merged_warnings = list(dict.fromkeys([*(page_row.get("warnings") or []), *ocr_warnings]))
                    upsert_document_page(
                        user_id,
                        doc_id,
                        page_number=page_num,
                        extracted_text=ocr_text,
                        method="ocr",
                        warnings=merged_warnings,
                        ocr_done=True,
                        has_image=True,
                    )
                    with progress_lock:
                        for w in ocr_warnings:
                            tagged = f"Page {page_num}: {w}"
                            if tagged not in all_warnings:
                                all_warnings.append(tagged)
                        done_ocr_pages += 1
                        update_document_state(
                            user_id,
                            doc_id,
                            status="ocr" if done_ocr_pages < total_ocr_pages else "indexing",
                            status_message=f"OCR ({done_ocr_pages} of {total_ocr_pages} done)...",
                            ocr_done=done_ocr_pages,
                            ocr_total=total_ocr_pages,
                            warnings=all_warnings,
                        )

            if first_error is not None:
                raise first_error

        # Step 3: Structure-aware chunking across all pages.
        final_pages = list_document_pages(user_id, doc_id, include_text=True)
        update_document_state(
            user_id,
            doc_id,
            status="indexing",
            status_message="Chunking headings, paragraphs, and tables...",
        )

        all_chunks: list[dict] = []
        running_section = ""
        for p in final_pages:
            page_chunks, running_section = chunk_document_page(
                doc_id=doc_id,
                filename=doc["filename"],
                page_number=p["page_number"],
                page_text=p["extracted_text"],
                initial_section=running_section,
            )
            all_chunks.extend(page_chunks)

        reused_embedded, total_chunks = save_document_chunks_incremental(user_id, doc_id, all_chunks)

        # Step 4: Batch embedding (resumable: only embeds WHERE embedding IS NULL).
        with get_user_connection(user_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id, page_number, section_heading, content
                    FROM document_chunks
                    WHERE user_id = %s AND doc_id = %s AND embedding IS NULL
                    ORDER BY id ASC;
                    """,
                    (user_id, doc_id),
                )
                to_embed = cur.fetchall()

        done_embed = reused_embedded
        update_document_state(
            user_id,
            doc_id,
            status="indexing",
            status_message=f"Indexing ({done_embed}/{total_chunks} chunks embedded)...",
            embed_done=done_embed,
            embed_total=total_chunks,
        )

        if to_embed:
            client = genai.Client(api_key=get_gemini_api_key())
            all_texts = [
                _build_doc_chunk_embed_text(doc["filename"], row[1], row[2], row[3])
                for row in to_embed
            ]
            batch_groups = split_into_token_batches(
                all_texts,
                max_texts=min(DOC_EMBED_BATCH_SIZE, get_embed_max_batch_texts()),
                max_tokens=get_embed_max_batch_tokens(),
            )

            def _on_doc_wait(wait_s: int, reason: str) -> None:
                if reason == "rate_limit":
                    update_document_state(
                        user_id,
                        doc_id,
                        status="indexing",
                        status_message=f"Cooling down ({wait_s}s) — {done_embed}/{total_chunks} chunks embedded...",
                        embed_done=done_embed,
                        embed_total=total_chunks,
                    )

            for idx_group in batch_groups:
                batch = [to_embed[i] for i in idx_group]
                texts = [all_texts[i] for i in idx_group]
                vectors = _embed_with_retry(
                    client,
                    texts,
                    task_type="RETRIEVAL_DOCUMENT",
                    priority="background",
                    on_wait=_on_doc_wait,
                )

                done_embed += len(batch)
                with get_user_connection(user_id) as conn:
                    with conn.cursor() as cur:
                        cur.executemany(
                            """
                            UPDATE document_chunks
                            SET embedding = %s::vector, embedding_model = %s
                            WHERE user_id = %s AND id = %s;
                            """,
                            [
                                (_to_vector_literal(vec), EMBEDDING_MODEL, user_id, row[0])
                                for row, vec in zip(batch, vectors)
                            ],
                        )
                        cur.execute(
                            """
                            UPDATE documents
                            SET status = 'indexing',
                                status_message = %s,
                                embed_done = %s,
                                embed_total = %s,
                                heartbeat_at = NOW(),
                                updated_at = NOW()
                            WHERE user_id = %s AND id = %s;
                            """,
                            (
                                f"Indexing ({done_embed}/{total_chunks} chunks embedded)...",
                                done_embed,
                                total_chunks,
                                user_id,
                                doc_id,
                            ),
                        )

        final_msg = (
            f"Ready ({len(final_pages)} page{'s' if len(final_pages) != 1 else ''}, {total_chunks} chunks)."
            if total_chunks > 0
            else "Ready (no readable text found)."
        )
        update_document_state(
            user_id,
            doc_id,
            status="ready",
            status_message=final_msg,
            page_count=len(final_pages),
            ocr_done=total_ocr_pages,
            ocr_total=total_ocr_pages,
            embed_done=done_embed,
            embed_total=total_chunks,
            warnings=all_warnings,
            error_message="",
        )
        return {"doc_id": doc_id, "status": "ready", "pages": len(final_pages), "chunks": total_chunks}

    except EmbeddingDailyLimitError as exc:
        friendly = f"Daily embedding limit reached. Extracted pages and OCR text are saved — resets at {exc.reset_at}."
        update_document_state(
            user_id,
            doc_id,
            status="failed",
            status_message=friendly,
            error_message=friendly,
        )
        return {"doc_id": doc_id, "status": "failed", "error": friendly}
    except Exception as exc:
        msg = str(exc)
        if is_daily_quota_error(msg):
            friendly = "Gemini daily quota reached. Extracted pages and OCR text are saved — click Retry after the daily reset to resume."
        elif "429" in msg or "RESOURCE_EXHAUSTED" in msg:
            friendly = "Gemini rate limit hit. Progress is saved — click Retry in a minute to resume."
        else:
            safe_prefixes = (
                "Password-protected PDFs",
                "This PDF ",
                "PDF has ",
                "Image resolution",
                "DOCX ",
                "Page ",
            )
            friendly = (
                msg[:260]
                if isinstance(exc, ValueError) and msg.startswith(safe_prefixes)
                else f"Processing failed ({type(exc).__name__}). Click Retry to resume."
            )
        update_document_state(
            user_id,
            doc_id,
            status="failed",
            status_message=friendly,
            error_message=friendly,
        )
        return {"doc_id": doc_id, "status": "failed", "error": friendly}
    finally:
        lock.release()


def start_document_processing_thread(user_id: str, doc_id: int) -> None:
    """Launch background document processing in a daemon thread (safe for Windows & Linux)."""
    t = threading.Thread(
        target=process_document,
        args=(user_id, doc_id),
        daemon=True,
        name=f"doc-proc-{doc_id}",
    )
    t.start()
