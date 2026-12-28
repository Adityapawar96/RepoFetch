"""FastAPI entrypoint for RepoFetch (multi-user, Neon Auth JWT + RLS + quotas)."""

from collections import deque
from contextlib import asynccontextmanager
import logging
import threading
import time
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.auth import AuthUser, get_current_user
from app.config import (
    get_allowed_origins,
    get_max_embeds_per_day,
    get_max_questions_per_day,
    get_max_repos_per_day,
    get_stale_job_minutes,
)
from app.db import check_database
from app.documents.router import router as documents_router
from app.documents.schema import recover_stale_document_jobs
from app.embeddings import (
    embed_repo_chunks,
    get_repo_live_meta,
    start_repo_embed_job,
    stop_repo_embed_job,
)
from app.ingestion.git_loader import parse_github_url
from app.ingestion.pipeline import ingest_repository
from app.rag import answer_question
from app.reranker import rerank_chunks
from app.schema import (
    clear_chat_messages,
    consume_embed_quota,
    consume_question_quota,
    consume_repo_quota,
    get_chunk_by_id,
    get_daily_usage,
    get_repo_by_id,
    get_repo_by_url,
    get_repo_chunks,
    get_repo_index_started_by,
    get_repo_status,
    init_schema,
    link_user_repo,
    list_chat_messages,
    list_user_repos,
    recover_stale_repo_jobs,
    refund_question_quota,
    save_chat_message,
    unlink_user_repo,
    user_has_repo,
)
from app.search import hybrid_search, vector_search

@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database schema/migrations and recover stale jobs once at startup."""
    init_schema()
    stale_minutes = get_stale_job_minutes()
    recover_stale_repo_jobs(stale_minutes)
    recover_stale_document_jobs(stale_minutes)
    yield


app = FastAPI(
    title="RepoFetch API",
    description="Multi-user grounded Q&A over GitHub repositories with exact file and line citations.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Attach baseline HTTP security headers to every API response (CSP in Report-Only trial)."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault(
        "Content-Security-Policy-Report-Only",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    )
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    if proto == "https":
        response.headers.setdefault(
            "Strict-Transport-Security",
            "max-age=31536000; includeSubDomains",
        )
    return response


app.include_router(documents_router)


class _SlidingWindowRateLimiter:
    """Thread-safe per-user rolling-window rate limiter for job control endpoints."""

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


_STOP_LIMITER = _SlidingWindowRateLimiter(max_requests=6, window_seconds=60.0)
_REINDEX_LIMITER = _SlidingWindowRateLimiter(max_requests=3, window_seconds=60.0)
_ACTIVE_INDEX_STATUSES = {"embedding", "cooling_down", "cloning", "parsing"}
_logger = logging.getLogger(__name__)


def _safe_refund_question_quota(user_id: str, count: int = 1) -> None:
    if count <= 0:
        return
    try:
        refund_question_quota(user_id, count=count)
    except Exception as exc:
        _logger.warning("Could not refund question quota for user (%s).", type(exc).__name__)


class IngestRequest(BaseModel):
    url: str


class SearchRequest(BaseModel):
    query: str = Field(..., max_length=1000)
    top_k: int = Field(default=5, ge=1, le=25)
    mode: str = Field(default="hybrid", description="vector, hybrid, or hybrid_rerank")


class AskRequest(BaseModel):
    question: str = Field(..., max_length=1000)
    top_k: int = Field(default=5, ge=1, le=15)
    mode: str = Field(default="hybrid_rerank", description="vector, hybrid, or hybrid_rerank")


def _require_user_repo(user: AuthUser, repo_id: int) -> dict:
    """Verify the authenticated user owns/linked this repo; return 404 to avoid leaking IDs."""
    if not user_has_repo(user.user_id, repo_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found in your account.",
        )
    repo = get_repo_by_id(repo_id)
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found.",
        )
    return repo


@app.get("/health")
def health() -> dict[str, str]:
    """Simple public liveness check."""
    return {"status": "ok", "auth": "neon_auth_jwt"}


@app.get("/health/db")
def health_db() -> dict[str, str]:
    """Verify Neon PostgreSQL connectivity and pgvector."""
    try:
        return check_database()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Database check failed ({type(exc).__name__}). Check your terminal logs and .env.local.",
        ) from exc


@app.get("/me")
def get_me(user: AuthUser = Depends(get_current_user)) -> dict:
    """Return the authenticated user's profile and today's Gemini quota usage."""
    usage = get_daily_usage(user.user_id)
    return {
        "user_id": user.user_id,
        "email": user.email,
        "name": user.name,
        "usage": {
            "repos_added": usage["repos_added"],
            "repos_limit": get_max_repos_per_day(),
            "questions_asked": usage["questions_asked"],
            "questions_limit": get_max_questions_per_day(),
        },
    }


@app.get("/repos")
def get_repos(user: AuthUser = Depends(get_current_user)) -> list[dict]:
    """List only repositories belonging to the logged-in user."""
    try:
        return list_user_repos(user.user_id)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Could not list repos ({type(exc).__name__}).",
        ) from exc


@app.post("/repos/ingest")
def ingest_repo(
    payload: IngestRequest,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Add a public GitHub repo to the user's list, reusing shared embeddings if already cached."""
    try:
        canonical_url, owner, name = parse_github_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    # Reuse existing cached/owned repo — only mark reused_shared_repo=True when fully embedded.
    existing = get_repo_by_url(canonical_url)
    if existing is not None and existing["chunk_count"] > 0:
        owned = user_has_repo(user.user_id, existing["repo_id"])
        complete = existing["embed_done"] >= existing["chunk_count"]
        if owned or existing["embed_done"] > 0:
            if not owned:
                link_user_repo(user.user_id, existing["repo_id"])
            return {
                **existing,
                "files_scanned": existing["file_count"],
                "files_indexed": existing["file_count"],
                "chunks_saved": existing["chunk_count"],
                "chunks_reused": existing["embed_done"],
                "chunks_needing_embed": max(0, existing["chunk_count"] - existing["embed_done"]),
                "reused_shared_repo": complete,  # False makes the UI call /embed
            }

    # Otherwise enforce daily per-user repo indexing limit before cloning/embedding.
    limit = get_max_repos_per_day()
    allowed, _used = consume_repo_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily repo limit reached ({limit}/day). Try again tomorrow.",
        )

    try:
        result = ingest_repository(canonical_url)
        link_user_repo(user.user_id, result["repo_id"])
        result["reused_shared_repo"] = False
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Ingestion failed ({type(exc).__name__}). Check your terminal logs.",
        ) from exc


@app.delete("/repos/{repo_id}")
def remove_repo(
    repo_id: int,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Remove a repository ONLY from the logged-in user's list (and clear only their chats)."""
    removed = unlink_user_repo(user.user_id, repo_id)
    if not removed:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found in your account.",
        )
    return {"removed": True, "repo_id": repo_id}


@app.post("/repos/{repo_id}/reindex")
def reindex_repo(
    repo_id: int,
    user: Annotated[AuthUser, Depends(get_current_user)],
) -> dict:
    """Re-clone and incrementally re-index a repo belonging to the logged-in user."""
    repo = _require_user_repo(user, repo_id)
    meta = get_repo_live_meta(repo_id)
    active = bool(meta.get("job_active")) or repo.get("index_status") in _ACTIVE_INDEX_STATUSES
    if active:
        job_owner = meta.get("started_by") or get_repo_index_started_by(repo_id)
        if job_owner and job_owner != user.user_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Another user is currently indexing this repository. Please try again when it finishes.",
            )
    if not _REINDEX_LIMITER.allow(user.user_id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many re-index requests. Please wait a minute before trying again.",
        )
    limit = get_max_repos_per_day()
    allowed, _used = consume_repo_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily repo/reindex limit reached ({limit}/day). Try again tomorrow.",
        )
    try:
        ingest_result = ingest_repository(repo["url"], repo_id_hint=repo_id)
        job_result = start_repo_embed_job(repo_id, started_by_user_id=user.user_id)
        return {**ingest_result, **job_result}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        msg = str(exc)
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
            raise HTTPException(
                status_code=429,
                detail="Gemini free-tier rate limit reached. Progress is saved — wait ~1 minute and click re-index to resume.",
            ) from exc
        raise HTTPException(
            status_code=502,
            detail=f"Re-index failed ({type(exc).__name__}). Check your terminal logs.",
        ) from exc


@app.get("/repos/{repo_id}/status")
def repo_status(
    repo_id: int,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Return live indexing/embedding status (incl. cooldown seconds & reset time) for a user's repo."""
    _require_user_repo(user, repo_id)
    st = get_repo_status(repo_id)
    if st is None:
        raise HTTPException(status_code=404, detail="Repository not found.")
    meta = get_repo_live_meta(repo_id)
    st["job_active"] = meta["job_active"]
    st["cooldown_seconds"] = meta["cooldown_seconds"]
    if meta["reset_at"]:
        st["reset_at"] = meta["reset_at"]
    if meta["cooldown_seconds"] > 0 and st["index_status"] == "embedding":
        st["index_status"] = "cooling_down"
    return st


@app.get("/repos/{repo_id}/chunks")
def list_chunks(
    repo_id: int,
    file_path: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    include_content: bool = Query(default=False),
    user: AuthUser = Depends(get_current_user),
) -> list[dict]:
    """Inspect stored code chunks for a repo in the user's account."""
    _require_user_repo(user, repo_id)
    try:
        return get_repo_chunks(
            repo_id,
            file_path=file_path,
            limit=limit,
            include_content=include_content,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Could not fetch chunks ({type(exc).__name__}).",
        ) from exc


@app.get("/repos/{repo_id}/chunks/{chunk_id}")
def get_single_chunk(
    repo_id: int,
    chunk_id: int,
    context: int = Query(default=15, ge=0, le=100, description="Surrounding lines before/after chunk"),
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Fetch a single code chunk + surrounding context lines for a repo in the user's account."""
    _require_user_repo(user, repo_id)
    try:
        chunk = get_chunk_by_id(repo_id, chunk_id, context_lines=context)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Could not fetch chunk ({type(exc).__name__}).",
        ) from exc

    if chunk is None:
        raise HTTPException(
            status_code=404,
            detail="This code changed since the answer was given.",
        )
    return chunk


@app.post("/repos/{repo_id}/embed", status_code=status.HTTP_202_ACCEPTED)
def embed_repo(
    repo_id: int,
    user: Annotated[AuthUser, Depends(get_current_user)],
) -> dict:
    """Start a resumable background embedding job for unembedded chunks in the user's repo."""
    _require_user_repo(user, repo_id)
    limit = get_max_embeds_per_day()
    allowed, _used = consume_embed_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily embedding limit reached ({limit}/day). Try again tomorrow.",
        )
    try:
        return start_repo_embed_job(repo_id, started_by_user_id=user.user_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not start embedding job ({type(exc).__name__}).",
        ) from exc


@app.post("/repos/{repo_id}/embed/stop")
def stop_embed_repo(
    repo_id: int,
    user: Annotated[AuthUser, Depends(get_current_user)],
) -> dict:
    """Stop an active background embedding job started by this user (keeps saved batches)."""
    _require_user_repo(user, repo_id)
    if not _STOP_LIMITER.allow(user.user_id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many stop requests. Please wait a minute before trying again.",
        )
    try:
        return stop_repo_embed_job(repo_id, requested_by_user_id=user.user_id)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not stop embedding job ({type(exc).__name__}).",
        ) from exc


@app.post("/repos/{repo_id}/search")
def search_repo(
    repo_id: int,
    payload: SearchRequest,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Search code chunks for a repo in the user's account."""
    _require_user_repo(user, repo_id)
    cleaned = payload.query.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Query cannot be empty.")
    if payload.mode not in {"vector", "hybrid", "hybrid_rerank"}:
        raise HTTPException(
            status_code=400,
            detail="Unsupported mode. Choose: vector, hybrid, hybrid_rerank.",
        )

    limit = get_max_questions_per_day()
    allowed, _used = consume_question_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily question/search limit reached ({limit}/day). Try again tomorrow.",
        )

    refunded = False
    try:
        if payload.mode == "vector":
            results = vector_search(repo_id, cleaned, top_k=payload.top_k)
        elif payload.mode == "hybrid":
            results = hybrid_search(repo_id, cleaned, top_k=payload.top_k, candidate_k=20)
        else:
            candidates = hybrid_search(repo_id, cleaned, top_k=15, candidate_k=25)
            results = rerank_chunks(cleaned, candidates, top_k=payload.top_k)
        return {"repo_id": repo_id, "query": cleaned, "mode": payload.mode, "results": results}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, 1)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, 1)
        raise HTTPException(
            status_code=502,
            detail=f"Search failed ({type(exc).__name__}).",
        ) from exc


@app.get("/repos/{repo_id}/messages")
def get_messages(
    repo_id: int,
    user: AuthUser = Depends(get_current_user),
) -> list[dict]:
    """Fetch the logged-in user's persisted chat history for a repo."""
    _require_user_repo(user, repo_id)
    return list_chat_messages(user.user_id, repo_id)


@app.delete("/repos/{repo_id}/messages")
def delete_messages(
    repo_id: int,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Clear only the logged-in user's chat history for a repo."""
    _require_user_repo(user, repo_id)
    deleted = clear_chat_messages(user.user_id, repo_id)
    return {"cleared": True, "deleted_count": deleted}


@app.post("/repos/{repo_id}/ask")
def ask_repo(
    repo_id: int,
    payload: AskRequest,
    user: AuthUser = Depends(get_current_user),
) -> dict:
    """Answer a question using ONLY retrieved code, persist per-user chat, and enforce daily quota."""
    _require_user_repo(user, repo_id)

    cleaned = payload.question.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    limit = get_max_questions_per_day()
    allowed, used = consume_question_quota(user.user_id, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily question limit reached ({limit}/day). Try again tomorrow.",
        )

    user_msg = save_chat_message(user.user_id, repo_id, role="user", text=cleaned)
    refunded = False
    try:
        data = answer_question(repo_id, cleaned, top_k=payload.top_k, mode=payload.mode)
        bot_msg = save_chat_message(
            user.user_id,
            repo_id,
            role="assistant",
            text=data["answer"],
            found=data["found"],
            model=data["model"],
            citations=data.get("citations") or [],
        )
        return {
            **data,
            "user_message": user_msg,
            "assistant_message": bot_msg,
            "questions_used_today": used,
            "questions_limit": limit,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, 1)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        if not refunded:
            refunded = True
            _safe_refund_question_quota(user.user_id, 1)
        save_chat_message(
            user.user_id,
            repo_id,
            role="assistant",
            text=f"Answer generation failed ({type(exc).__name__}).",
            is_error=True,
        )
        raise HTTPException(
            status_code=502,
            detail=f"Answer generation failed ({type(exc).__name__}). Check GEMINI_API_KEY and terminal logs.",
        ) from exc
