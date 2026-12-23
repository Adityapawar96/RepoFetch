"""FastAPI entrypoint for RepoFetch."""

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.config import get_allowed_origins
from app.db import check_database
from app.embeddings import embed_repo_chunks
from app.ingestion.pipeline import ingest_repository
from app.rag import answer_question
from app.reranker import rerank_chunks
from app.schema import (
    get_chunk_by_id,
    get_repo_by_id,
    get_repo_chunks,
    get_repo_status,
    list_repos,
)
from app.search import hybrid_search, vector_search

app = FastAPI(
    title="RepoFetch API",
    description="Chat with a GitHub repository with exact file and line citations.",
    version="0.7.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)


class IngestRequest(BaseModel):
    url: str


class SearchRequest(BaseModel):
    query: str
    top_k: int = Field(default=5, ge=1, le=25)
    mode: str = Field(default="hybrid", description="vector, hybrid, or hybrid_rerank")


class AskRequest(BaseModel):
    question: str
    top_k: int = Field(default=5, ge=1, le=15)
    mode: str = Field(default="hybrid_rerank", description="vector, hybrid, or hybrid_rerank")


@app.get("/health")
def health() -> dict[str, str]:
    """Simple liveness check to verify the FastAPI server is running."""
    return {"status": "ok", "phase": "7"}


@app.get("/health/db")
def health_db() -> dict[str, str]:
    """Verify Neon PostgreSQL connectivity and ensure pgvector is enabled."""
    try:
        return check_database()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Database check failed ({type(exc).__name__}). Check your terminal logs and .env.local.",
        ) from exc


@app.post("/repos/ingest")
def ingest_repo(payload: IngestRequest) -> dict:
    """Clone a public GitHub repo (any language), parse with Tree-sitter, and save chunks."""
    try:
        return ingest_repository(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Ingestion failed ({type(exc).__name__}). Check your terminal logs.",
        ) from exc


@app.post("/repos/{repo_id}/reindex")
def reindex_repo(repo_id: int) -> dict:
    """Re-clone and incrementally re-index a saved repo (reusing embeddings for unchanged chunks)."""
    repo = get_repo_by_id(repo_id)
    if repo is None:
        raise HTTPException(status_code=404, detail=f"Repository {repo_id} not found.")

    try:
        ingest_result = ingest_repository(repo["url"], repo_id_hint=repo_id)
        embed_result = embed_repo_chunks(repo_id, force=False)
        return {**ingest_result, **embed_result}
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
def repo_status(repo_id: int) -> dict:
    """Lightweight status endpoint for live UI progress bars during indexing/embedding."""
    status = get_repo_status(repo_id)
    if status is None:
        raise HTTPException(status_code=404, detail=f"Repository {repo_id} not found.")
    return status


@app.get("/repos")
def get_repos() -> list[dict]:
    """List all ingested repositories."""
    try:
        return list_repos()
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Could not list repos ({type(exc).__name__}). Make sure you ingested a repo or initialized the schema.",
        ) from exc


@app.get("/repos/{repo_id}/chunks")
def list_chunks(
    repo_id: int,
    file_path: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    include_content: bool = Query(default=False),
) -> list[dict]:
    """Inspect stored code chunks (file path, symbol, type, line numbers)."""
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
            detail=f"Could not fetch chunks ({type(exc).__name__}). Check your terminal logs.",
        ) from exc


@app.get("/repos/{repo_id}/chunks/{chunk_id}")
def get_single_chunk(
    repo_id: int,
    chunk_id: int,
    context: int = Query(default=15, ge=0, le=100, description="Surrounding lines before/after chunk"),
) -> dict:
    """Fetch a single code chunk with surrounding context lines (for clickable citations)."""
    try:
        chunk = get_chunk_by_id(repo_id, chunk_id, context_lines=context)
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Could not fetch chunk ({type(exc).__name__}). Check your terminal logs.",
        ) from exc

    if chunk is None:
        raise HTTPException(status_code=404, detail=f"Chunk {chunk_id} not found in repo {repo_id}.")
    return chunk


@app.post("/repos/{repo_id}/embed")
def embed_repo(
    repo_id: int,
    force: bool = Query(default=False, description="Re-embed all chunks even if already embedded"),
) -> dict:
    """Generate and save Gemini vector embeddings for a repo's code chunks."""
    try:
        return embed_repo_chunks(repo_id, force=force)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        msg = str(exc)
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
            raise HTTPException(
                status_code=429,
                detail="Gemini free-tier rate limit reached during embedding. Completed batches are saved — wait ~1 minute and click Embed again to resume.",
            ) from exc
        raise HTTPException(
            status_code=502,
            detail=f"Embedding failed ({type(exc).__name__}). Check GEMINI_API_KEY and free-tier rate limits in your terminal.",
        ) from exc


@app.post("/repos/{repo_id}/search")
def search_repo(repo_id: int, payload: SearchRequest) -> dict:
    """Search a repo's code chunks using vector, hybrid (RRF), or hybrid_rerank mode."""
    try:
        if payload.mode == "vector":
            results = vector_search(repo_id, payload.query, top_k=payload.top_k)
        elif payload.mode == "hybrid":
            results = hybrid_search(repo_id, payload.query, top_k=payload.top_k, candidate_k=20)
        elif payload.mode == "hybrid_rerank":
            candidates = hybrid_search(repo_id, payload.query, top_k=15, candidate_k=25)
            results = rerank_chunks(payload.query, candidates, top_k=payload.top_k)
        else:
            raise ValueError("Unsupported mode. Choose: vector, hybrid, hybrid_rerank.")
        return {"repo_id": repo_id, "query": payload.query, "mode": payload.mode, "results": results}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Search failed ({type(exc).__name__}). Check GEMINI_API_KEY and terminal logs.",
        ) from exc


@app.post("/repos/{repo_id}/ask")
def ask_repo(repo_id: int, payload: AskRequest) -> dict:
    """Answer a question about a repo using ONLY retrieved code, with verified citations."""
    try:
        return answer_question(repo_id, payload.question, top_k=payload.top_k, mode=payload.mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Answer generation failed ({type(exc).__name__}). Check GEMINI_API_KEY and terminal logs.",
        ) from exc
