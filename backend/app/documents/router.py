"""FastAPI router for private per-user Documents upload, OCR status, viewer, and Q&A."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timedelta, timezone
import json
import logging
import threading
import time
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.auth import AuthUser, get_current_user
from app.config import (
    get_max_doc_bytes,
    get_max_doc_pages,
    get_max_doc_upload_files,
    get_max_docs_per_user,
    get_max_embeds_per_day,
    get_max_questions_per_day,
    get_stale_job_minutes,
    public_error_detail,
)
from app.documents.extractor import render_single_pdf_page_png, render_text_preview_png
from app.documents.rag import answer_document_question, stream_answer_document_question
from app.embedding_limiter import EmbeddingDailyLimitError
from app.documents.schema import (
    clear_document_chat_messages,
    create_document_if_under_limit,
    delete_document_and_citations,
    delete_document_assistant_reply_after,
    get_user_document,
    get_user_document_blob,
    get_user_document_detail,
    get_user_document_lazy_render_inputs,
    get_user_document_page,
    list_document_chat_messages,
    list_user_documents,
    save_document_chat_message,
    update_document_state,
)
from app.documents.storage import PostgresBlobStorage, get_blob_storage
from app.documents.validation import validate_upload
from app.documents.worker import start_document_processing_thread
from app.schema import consume_embed_quota, consume_question_quota, refund_question_quota

router = APIRouter(prefix="/documents", tags=["documents"])
_logger = logging.getLogger(__name__)


def _safe_refund_question_quota(user_id: str, count: int = 1) -> None:
    if count <= 0:
        return
    try:
        refund_question_quota(user_id, count=count)
    except Exception as exc:
        _logger.warning("Could not refund document question quota (%s).", type(exc).__name__)

_ACTIVE_DOC_STATUSES = {"uploading", "reading", "ocr", "indexing"}


class _RetryRateLimiter:
    """Thread-safe per-user rolling-window limiter for document retries."""

    def __init__(self, max_requests: int, window_seconds: float) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        cutoff = now - self._window_seconds
        with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self._max_requests:
                return False
            bucket.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


_DOC_RETRY_LIMITER = _RetryRateLimiter(max_requests=5, window_seconds=60.0)


def _is_doc_stalled(doc: dict) -> bool:
    if doc.get("status") not in _ACTIVE_DOC_STATUSES:
        return False
    raw_ts = doc.get("heartbeat_at") or doc.get("updated_at")
    if not raw_ts:
        return False
    try:
        ts = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
    except ValueError:
        return False
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=get_stale_job_minutes())
    return ts < cutoff


class DocumentAskRequest(BaseModel):
    question: str = Field(..., max_length=1000)
    doc_ids: list[int] | None = None
    top_k: int = Field(default=6, ge=1, le=12)
    mode: str = Field(default="hybrid_rerank", description="vector, hybrid, or hybrid_rerank")
    replace_after_id: int | None = Field(default=None, ge=1)


def _strip_doc_reply_after(history: list[dict], after_id: int | None) -> list[dict]:
    if after_id is None or not history:
        return history
    target = str(after_id)
    out = []
    skip_next_assistant = False
    for msg in history:
        if skip_next_assistant and msg.get("role") == "assistant":
            skip_next_assistant = False
            continue
        skip_next_assistant = str(msg.get("id")) == target
        out.append(msg)
    return out


@router.get("")
def get_documents(user: AuthUser = Depends(get_current_user)) -> dict:
    """List ONLY the logged-in user's documents along with configured upload limits."""
    docs = list_user_documents(user.user_id)
    max_bytes = get_max_doc_bytes()
    return {
        "documents": docs,
        "limits": {
            "max_mb": max(1, max_bytes // (1024 * 1024)),
            "max_pages": get_max_doc_pages(),
            "max_docs": get_max_docs_per_user(),
        },
    }


@router.post("/upload")
def upload_documents(
    files: Annotated[list[UploadFile], File(...)],
    user: Annotated[AuthUser, Depends(get_current_user)],
) -> dict:
    """Upload one or more documents (PDF, DOCX, PNG, JPG, TXT) off the event loop with atomic limits."""
    if not files:
        raise HTTPException(status_code=400, detail="No files uploaded.")

    max_upload_files = get_max_doc_upload_files()
    if len(files) > max_upload_files:
        for f in files:
            try:
                f.file.close()
            except Exception:
                pass
        raise HTTPException(
            status_code=400,
            detail=f"Too many files in one request (maximum {max_upload_files} files at a time).",
        )

    max_bytes = get_max_doc_bytes()
    max_docs = get_max_docs_per_user()
    storage = get_blob_storage()

    uploaded: list[dict] = []
    errors: list[dict] = []

    for f in files:
        display_name = (f.filename or "document").strip()
        try:
            # Read at most max_bytes + 1 so oversized uploads cannot exhaust server memory.
            data = f.file.read(max_bytes + 1)
            meta = validate_upload(display_name, data, max_bytes=max_bytes)
        except ValueError as exc:
            errors.append({"filename": display_name, "error": str(exc)})
            continue
        finally:
            f.file.close()

        doc = create_document_if_under_limit(
            user.user_id,
            max_docs=max_docs,
            filename=meta.filename,
            file_ext=meta.file_ext,
            mime_type=meta.mime_type,
            size_bytes=meta.size_bytes,
        )
        if doc is None:
            errors.append(
                {
                    "filename": meta.filename,
                    "error": f"Document limit reached ({max_docs} documents per user). Delete one to upload more.",
                }
            )
            continue

        try:
            storage.put_blob(
                user.user_id,
                doc["doc_id"],
                "original",
                0,
                meta.mime_type,
                data,
            )
        except Exception:
            delete_document_and_citations(user.user_id, doc["doc_id"])
            errors.append({"filename": meta.filename, "error": "Could not store uploaded file. Please retry."})
            continue

        start_document_processing_thread(user.user_id, doc["doc_id"])
        uploaded.append(doc)

    if not uploaded and errors:
        raise HTTPException(status_code=400, detail=errors[0]["error"])

    return {"uploaded": uploaded, "errors": errors}


@router.get("/chat/messages")
def get_doc_messages(user: AuthUser = Depends(get_current_user)) -> list[dict]:
    """Fetch the logged-in user's private Documents chat history."""
    return list_document_chat_messages(user.user_id)


@router.delete("/chat/messages")
def delete_doc_messages(user: AuthUser = Depends(get_current_user)) -> dict:
    """Clear only the logged-in user's Documents chat history."""
    deleted = clear_document_chat_messages(user.user_id)
    return {"cleared": True, "deleted_count": deleted}


@router.post("/ask")
def ask_documents(
    payload: DocumentAskRequest,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Answer a question strictly from the user's selected documents with verified page citations."""
    cleaned = payload.question.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    if payload.mode not in {"vector", "hybrid", "hybrid_rerank"}:
        raise HTTPException(status_code=400, detail="Unsupported mode. Choose: vector, hybrid, hybrid_rerank.")

    user_docs = list_user_documents(user.user_id)
    owned_ready = {d["doc_id"]: d for d in user_docs if d["status"] == "ready"}

    if payload.doc_ids is not None and len(payload.doc_ids) > 0:
        owned_all = {d["doc_id"]: d for d in user_docs}
        for did in payload.doc_ids:
            if did not in owned_all:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Document not found in your account.",
                )
        target_ids = [did for did in dict.fromkeys(payload.doc_ids) if did in owned_ready]
        if not target_ids:
            raise HTTPException(
                status_code=400,
                detail="Selected document(s) are still processing or failed. Wait until status is Ready.",
            )
    else:
        target_ids = list(owned_ready.keys())
        if not target_ids:
            raise HTTPException(
                status_code=400,
                detail="Upload and wait for at least one document to finish indexing first.",
            )

    limit = get_max_questions_per_day()
    allowed, used = consume_question_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily question limit reached ({limit}/day). Try again tomorrow.",
        )

    history = _strip_doc_reply_after(
        list_document_chat_messages(user.user_id, limit=12),
        payload.replace_after_id,
    )
    user_msg = save_document_chat_message(user.user_id, role="user", text=cleaned, doc_ids=target_ids)
    used_now = used
    consumed_units = 1
    refunded = False

    def _consume_extra_summary_call() -> bool:
        nonlocal used_now, consumed_units
        ok, new_used = consume_question_quota(user.user_id, limit)
        if ok:
            used_now = new_used
            consumed_units += 1
        return ok

    try:
        data = answer_document_question(
            user.user_id,
            target_ids,
            cleaned,
            history=history,
            top_k=payload.top_k,
            mode=payload.mode,
            consume_extra_call=_consume_extra_summary_call,
        )
        bot_msg = save_document_chat_message(
            user.user_id,
            role="assistant",
            text=data["answer"],
            doc_ids=target_ids,
            found=data["found"],
            model=data["model"],
            citations=data.get("citations") or [],
        )
        replaced_message_id = None
        if payload.replace_after_id is not None:
            replaced_message_id = delete_document_assistant_reply_after(
                user.user_id, payload.replace_after_id
            )
        return {
            **data,
            "doc_ids": target_ids,
            "user_message": user_msg,
            "assistant_message": bot_msg,
            "replaced_message_id": replaced_message_id,
            "questions_used_today": used_now,
            "questions_limit": limit,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except EmbeddingDailyLimitError as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, consumed_units)
        save_document_chat_message(
            user.user_id,
            role="assistant",
            text=str(exc),
            doc_ids=target_ids,
            is_error=True,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, consumed_units)
        logging.getLogger("repofetch").error(
            "Document ask RuntimeError (%s): %s", type(exc).__name__, exc
        )
        raise HTTPException(
            status_code=500,
            detail=public_error_detail(str(exc), "Document answer failed due to a server error."),
        ) from exc
    except Exception as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, consumed_units)
        save_document_chat_message(
            user.user_id,
            role="assistant",
            text=public_error_detail(
                f"Document answer failed ({type(exc).__name__}).",
                "Document answer failed. Please retry.",
            ),
            doc_ids=target_ids,
            is_error=True,
        )
        raise HTTPException(
            status_code=502,
            detail=public_error_detail(
                f"Document answer failed ({type(exc).__name__}).",
                "Document answer failed. Please retry.",
            ),
        ) from exc


def _format_doc_sse(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.post("/ask/stream")
def ask_documents_stream(
    payload: DocumentAskRequest,
    user: AuthUser = Depends(get_current_user),
):
    """Stream a grounded document answer via SSE while preserving full page-citation verification."""
    cleaned = payload.question.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    if payload.mode not in {"vector", "hybrid", "hybrid_rerank"}:
        raise HTTPException(status_code=400, detail="Unsupported mode. Choose: vector, hybrid, hybrid_rerank.")

    user_docs = list_user_documents(user.user_id)
    owned_ready = {d["doc_id"]: d for d in user_docs if d["status"] == "ready"}

    if payload.doc_ids is not None and len(payload.doc_ids) > 0:
        owned_all = {d["doc_id"]: d for d in user_docs}
        for did in payload.doc_ids:
            if did not in owned_all:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Document not found in your account.",
                )
        target_ids = [did for did in dict.fromkeys(payload.doc_ids) if did in owned_ready]
        if not target_ids:
            raise HTTPException(
                status_code=400,
                detail="Selected document(s) are still processing or failed. Wait until status is Ready.",
            )
    else:
        target_ids = list(owned_ready.keys())
        if not target_ids:
            raise HTTPException(
                status_code=400,
                detail="Upload and wait for at least one document to finish indexing first.",
            )

    limit = get_max_questions_per_day()
    allowed, used = consume_question_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily question limit reached ({limit}/day). Try again tomorrow.",
        )

    history = _strip_doc_reply_after(
        list_document_chat_messages(user.user_id, limit=12),
        payload.replace_after_id,
    )
    user_msg = save_document_chat_message(user.user_id, role="user", text=cleaned, doc_ids=target_ids)
    stop_event = threading.Event()

    def _event_stream():
        used_now = used
        consumed_units = 1
        refunded = False

        def _consume_extra_summary_call() -> bool:
            nonlocal used_now, consumed_units
            ok, new_used = consume_question_quota(user.user_id, limit)
            if ok:
                used_now = new_used
                consumed_units += 1
            return ok

        try:
            yield _format_doc_sse("user_message", {"user_message": user_msg})
            for evt in stream_answer_document_question(
                user.user_id,
                target_ids,
                cleaned,
                history=history,
                top_k=payload.top_k,
                mode=payload.mode,
                consume_extra_call=_consume_extra_summary_call,
                should_stop=stop_event.is_set,
            ):
                etype = evt["event"]
                if etype == "status":
                    out = {"stage": evt["stage"]}
                    if evt.get("label"):
                        out["label"] = evt["label"]
                    yield _format_doc_sse("status", out)
                elif etype == "delta":
                    yield _format_doc_sse("delta", {"text": evt["text"]})
                elif etype == "result":
                    data = evt["data"]
                    bot_msg = save_document_chat_message(
                        user.user_id,
                        role="assistant",
                        text=data["answer"],
                        doc_ids=target_ids,
                        found=data["found"],
                        model=data["model"],
                        citations=data.get("citations") or [],
                    )
                    replaced_message_id = None
                    if payload.replace_after_id is not None:
                        replaced_message_id = delete_document_assistant_reply_after(
                            user.user_id, payload.replace_after_id
                        )
                    yield _format_doc_sse(
                        "final",
                        {
                            **data,
                            "doc_ids": target_ids,
                            "user_message": user_msg,
                            "assistant_message": bot_msg,
                            "replaced_message_id": replaced_message_id,
                            "questions_used_today": used_now,
                            "questions_limit": limit,
                        },
                    )
        except GeneratorExit:
            stop_event.set()
            raise
        except EmbeddingDailyLimitError as exc:
            if not refunded:
                refunded = True
                _safe_refund_question_quota(user.user_id, consumed_units)
            save_document_chat_message(
                user.user_id,
                role="assistant",
                text=str(exc),
                doc_ids=target_ids,
                is_error=True,
            )
            yield _format_doc_sse("error", {"detail": str(exc), "status": 429})
        except Exception as exc:
            if not refunded:
                refunded = True
                _safe_refund_question_quota(user.user_id, consumed_units)
            detail = public_error_detail(
                f"Document answer failed ({type(exc).__name__}).",
                "Document answer failed. Please retry.",
            )
            logging.getLogger("repofetch").error(
                "Document ask stream failed (%s).", type(exc).__name__
            )
            save_document_chat_message(
                user.user_id,
                role="assistant",
                text=detail,
                doc_ids=target_ids,
                is_error=True,
            )
            yield _format_doc_sse("error", {"detail": detail, "status": 502})

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{doc_id}")
def get_document_detail(
    doc_id: int,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    detail = get_user_document_detail(user.user_id, doc_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Document not found in your account.")
    return detail


@router.post("/{doc_id}/retry")
def retry_document(
    doc_id: int,
    user: Annotated[AuthUser, Depends(get_current_user)],
) -> dict:
    """Resume processing ONLY a failed or stalled document, subject to per-user rate and daily limits."""
    doc = get_user_document(user.user_id, doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found in your account.")
    if doc["status"] != "failed" and not _is_doc_stalled(doc):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only failed or stalled documents can be retried.",
        )
    if not _DOC_RETRY_LIMITER.allow(user.user_id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many retry requests. Please wait a minute before trying again.",
        )
    limit = get_max_embeds_per_day()
    allowed, _used = consume_embed_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily embedding/retry limit reached ({limit}/day). Try again tomorrow.",
        )

    update_document_state(
        user.user_id,
        doc_id,
        status="reading" if doc["page_count"] == 0 else "ocr" if doc["ocr_done"] < doc["ocr_total"] else "indexing",
        status_message="Resuming processing...",
        error_message="",
    )
    start_document_processing_thread(user.user_id, doc_id)
    return get_user_document(user.user_id, doc_id)


@router.delete("/{doc_id}")
def delete_document(
    doc_id: int,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Delete the document, its stored file/images, pages, chunks, embeddings, and chat citations."""
    # Delete external S3 blobs if using S3 backend; Postgres blobs cascade automatically.
    doc = get_user_document(user.user_id, doc_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found in your account.")
    get_blob_storage().delete_document_blobs(user.user_id, doc_id)
    deleted = delete_document_and_citations(user.user_id, doc_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Document not found in your account.")
    return {"deleted": True, "doc_id": doc_id}


@router.get("/{doc_id}/pages/{page_number}")
def get_doc_page(
    doc_id: int,
    page_number: int,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    doc_exists, page = get_user_document_page(user.user_id, doc_id, page_number)
    if not doc_exists:
        raise HTTPException(status_code=404, detail="Document not found in your account.")
    if page is None:
        raise HTTPException(status_code=404, detail="Page not found.")
    return page


@router.get("/{doc_id}/pages/{page_number}/image")
def get_doc_page_image(
    doc_id: int,
    page_number: int,
    user: AuthUser = Depends(get_current_user),
) -> Response:
    storage = get_blob_storage()
    is_pg = isinstance(storage, PostgresBlobStorage)
    if is_pg:
        doc_exists, _filename, file_ext, blob = get_user_document_blob(
            user.user_id, doc_id, "page_image", page_number
        )
        if not doc_exists:
            raise HTTPException(status_code=404, detail="Document not found in your account.")
    else:
        doc = get_user_document(user.user_id, doc_id)
        if doc is None:
            raise HTTPException(status_code=404, detail="Document not found in your account.")
        file_ext = doc["file_ext"]
        blob = storage.get_blob(user.user_id, doc_id, "page_image", page_number)

    if blob is None:
        # Lazy-render clean text pages on first view and cache them for instant repeat opens.
        if is_pg:
            extracted_text, orig_bytes = get_user_document_lazy_render_inputs(
                user.user_id,
                doc_id,
                page_number,
                include_original=(file_ext == "pdf"),
            )
            if extracted_text is None:
                raise HTTPException(status_code=404, detail="Page not found.")
        else:
            _exists, page = get_user_document_page(user.user_id, doc_id, page_number)
            if page is None:
                raise HTTPException(status_code=404, detail="Page not found.")
            extracted_text = page["extracted_text"]
            orig = storage.get_blob(user.user_id, doc_id, "original", 0) if file_ext == "pdf" else None
            orig_bytes = orig[0] if orig is not None else None

        rendered: bytes | None = None
        if file_ext == "pdf":
            if orig_bytes is not None:
                try:
                    rendered = render_single_pdf_page_png(orig_bytes, page_number)
                except ValueError:
                    rendered = None
        elif file_ext in ("docx", "txt"):
            rendered = render_text_preview_png(f"Page {page_number}", extracted_text)
        if not rendered:
            raise HTTPException(status_code=404, detail="Page preview image not available.")
        storage.put_blob(user.user_id, doc_id, "page_image", page_number, "image/png", rendered)
        data, content_type = rendered, "image/png"
    else:
        data, content_type = blob
    return Response(
        content=data,
        media_type=content_type,
        headers={
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{doc_id}/file")
def download_doc_original(
    doc_id: int,
    user: AuthUser = Depends(get_current_user),
) -> Response:
    storage = get_blob_storage()
    if isinstance(storage, PostgresBlobStorage):
        doc_exists, filename, file_ext, blob = get_user_document_blob(
            user.user_id, doc_id, "original", 0
        )
        if not doc_exists:
            raise HTTPException(status_code=404, detail="Document not found in your account.")
        doc_filename = filename or f"document.{file_ext}"
        doc_ext = file_ext or "bin"
    else:
        doc = get_user_document(user.user_id, doc_id)
        if doc is None:
            raise HTTPException(status_code=404, detail="Document not found in your account.")
        doc_filename = doc["filename"]
        doc_ext = doc["file_ext"]
        blob = storage.get_blob(user.user_id, doc_id, "original", 0)
    if blob is None:
        raise HTTPException(status_code=404, detail="Original file not available.")
    data, content_type = blob
    ascii_name = "".join(ch if 32 <= ord(ch) < 127 and ch not in '"\\;\r\n' else "_" for ch in doc_filename) or f"document.{doc_ext}"
    utf8_name = quote(doc_filename, safe="")
    return Response(
        content=data,
        media_type=content_type,
        headers={
            "Content-Disposition": f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{utf8_name}',
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
        },
    )
