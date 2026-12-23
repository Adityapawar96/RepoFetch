"""Resumable background processor for uploaded documents: read -> OCR (page x of y) -> chunk -> embed.

Privacy:
- Never logs document text, OCR output, or user content.
"""

from __future__ import annotations

import threading

from app.config import get_gemini_api_key, get_max_doc_pages
from app.db import get_user_connection
from app.documents.chunker import chunk_document_page
from app.documents.extractor import inspect_and_extract_pages, ocr_image_with_gemini
from app.documents.schema import (
    get_user_document,
    list_document_pages,
    save_document_chunks_incremental,
    update_document_state,
    upsert_document_page,
)
from app.documents.storage import get_blob_storage
from app.embeddings import EMBEDDING_MODEL, _embed_with_retry, _to_vector_literal

from google import genai

DOC_EMBED_BATCH_SIZE = 20
MAX_DOC_EMBED_CHARS = 6000

_DOC_LOCKS_GUARD = threading.Lock()
_DOC_LOCKS: dict[int, threading.Lock] = {}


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

            for p in extracted:
                if p.image_bytes:
                    storage.put_blob(
                        user_id,
                        doc_id,
                        "page_image",
                        p.page_number,
                        p.image_mime,
                        p.image_bytes,
                    )
                upsert_document_page(
                    user_id,
                    doc_id,
                    page_number=p.page_number,
                    extracted_text=p.text,
                    method="ocr" if p.needs_ocr else "text",
                    warnings=p.warnings,
                    ocr_done=not p.needs_ocr,
                    has_image=bool(p.image_bytes),
                )
                for w in p.warnings:
                    tagged = f"Page {p.page_number}: {w}"
                    if tagged not in all_warnings:
                        all_warnings.append(tagged)

            update_document_state(
                user_id,
                doc_id,
                page_count=page_count,
                ocr_done=0,
                ocr_total=ocr_total,
                warnings=all_warnings,
            )
            existing_pages = {p["page_number"]: p for p in list_document_pages(user_id, doc_id, include_text=True)}

        # Step 2: OCR pending pages one-by-one (resumable: skips ocr_done=True pages).
        pending_ocr = [
            p for p in sorted(existing_pages.values(), key=lambda x: x["page_number"])
            if p["method"] == "ocr" and not p["ocr_done"]
        ]
        total_ocr_pages = sum(1 for p in existing_pages.values() if p["method"] == "ocr")
        done_ocr_pages = total_ocr_pages - len(pending_ocr)

        for p in pending_ocr:
            page_num = p["page_number"]
            update_document_state(
                user_id,
                doc_id,
                status="ocr",
                status_message=f"OCR (page {done_ocr_pages + 1} of {total_ocr_pages})...",
                ocr_done=done_ocr_pages,
                ocr_total=total_ocr_pages,
            )
            img_blob = storage.get_blob(user_id, doc_id, "page_image", page_num)
            if img_blob is None:
                # Fallback: image missing (e.g. partial failure), re-read original PDF if needed.
                raise RuntimeError(f"Page {page_num} image missing for OCR.")
            img_bytes, img_mime = img_blob
            ocr_text, ocr_warnings = ocr_image_with_gemini(img_bytes, img_mime)

            merged_warnings = list(dict.fromkeys([*(p.get("warnings") or []), *ocr_warnings]))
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
            for w in ocr_warnings:
                tagged = f"Page {page_num}: {w}"
                if tagged not in all_warnings:
                    all_warnings.append(tagged)

            done_ocr_pages += 1
            update_document_state(
                user_id,
                doc_id,
                status="ocr" if done_ocr_pages < total_ocr_pages else "indexing",
                status_message=f"OCR (page {done_ocr_pages} of {total_ocr_pages}) done.",
                ocr_done=done_ocr_pages,
                ocr_total=total_ocr_pages,
                warnings=all_warnings,
            )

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
            for start in range(0, len(to_embed), DOC_EMBED_BATCH_SIZE):
                batch = to_embed[start : start + DOC_EMBED_BATCH_SIZE]
                texts = [
                    _build_doc_chunk_embed_text(doc["filename"], row[1], row[2], row[3])
                    for row in batch
                ]
                vectors = _embed_with_retry(client, texts, task_type="RETRIEVAL_DOCUMENT")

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
                done_embed += len(batch)
                update_document_state(
                    user_id,
                    doc_id,
                    status="indexing",
                    status_message=f"Indexing ({done_embed}/{total_chunks} chunks embedded)...",
                    embed_done=done_embed,
                    embed_total=total_chunks,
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

    except Exception as exc:
        msg = str(exc)
        friendly = (
            "Gemini rate limit hit. Progress is saved — click Retry in a minute to resume."
            if ("429" in msg or "RESOURCE_EXHAUSTED" in msg)
            else (msg[:260] if isinstance(exc, ValueError) else f"Processing failed ({type(exc).__name__}). Click Retry to resume.")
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
