"""Isolated local test harness for RepoFetch QA & security audit.

Strictly zero production connections:
- Uses ephemeral in-memory Ed25519/ES256/RS256 test keys for JWT verification.
- Uses an in-memory database fake wired into FastAPI route modules & helpers.
- Mocks Gemini & GitHub calls so zero third-party requests or API credits are used.
"""

from __future__ import annotations

import copy
import json
import os
import sys
import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any
from unittest.mock import patch

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Safe synthetic env vars BEFORE importing app modules (never reads real .env.local values).
os.environ["DATABASE_URL"] = "postgresql://audit_user:audit_pass@127.0.0.1:59999/repofetch_audit"
os.environ["DATABASE_URL_UNPOOLED"] = os.environ["DATABASE_URL"]
os.environ["NEON_AUTH_BASE_URL"] = "https://auth.audit.local/neondb/auth"
os.environ["NEON_AUTH_JWKS_URL"] = "https://auth.audit.local/neondb/auth/.well-known/jwks.json"
os.environ["GEMINI_API_KEY"] = "test-gemini-key-not-real"
os.environ["GEMINI_MODEL"] = "gemini-3.5-flash-lite"
os.environ["ALLOWED_ORIGINS"] = "http://localhost:5173,http://127.0.0.1:5173"
os.environ["MAX_REPOS_PER_DAY"] = "5"
os.environ["MAX_EMBEDS_PER_DAY"] = "10"
os.environ["MAX_QUESTIONS_PER_DAY"] = "30"
os.environ["MAX_DOC_MB"] = "10"
os.environ["MAX_DOC_PAGES"] = "100"
os.environ["MAX_DOCS_PER_USER"] = "10"
os.environ.pop("S3_BUCKET", None)

from app import auth as auth_mod  # noqa: E402
from app import main as main_mod  # noqa: E402
from app.documents import router as doc_router_mod  # noqa: E402
from app.documents import schema as doc_schema_mod  # noqa: E402
from app.documents import storage as doc_storage_mod  # noqa: E402
from app.documents import worker as doc_worker_mod  # noqa: E402
from app import embeddings as emb_mod  # noqa: E402
from app import schema as schema_mod  # noqa: E402


TEST_ISSUER = "https://auth.audit.local"
USER_A = {"sub": "user-a-0001", "email": "alice@audit.local", "name": "Alice Test"}
USER_B = {"sub": "user-b-0002", "email": "bob@audit.local", "name": "Bob Test"}


@dataclass
class KeyBundle:
    ed_priv: ed25519.Ed25519PrivateKey = field(default_factory=ed25519.Ed25519PrivateKey.generate)
    ed_other: ed25519.Ed25519PrivateKey = field(default_factory=ed25519.Ed25519PrivateKey.generate)
    ec_priv: ec.EllipticCurvePrivateKey = field(default_factory=lambda: ec.generate_private_key(ec.SECP256R1()))
    rsa_priv: rsa.RSAPrivateKey = field(default_factory=lambda: rsa.generate_private_key(65537, 2048))

    def make_token(
        self,
        user: dict[str, Any] = USER_A,
        *,
        alg: str = "EdDSA",
        key: Any = None,
        iss: str = TEST_ISSUER,
        aud: str | None = TEST_ISSUER,
        exp_offset: int = 3600,
        extra: dict[str, Any] | None = None,
        drop_claims: tuple[str, ...] = (),
        kid: str = "audit-ed-1",
    ) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {
            "sub": user["sub"],
            "email": user["email"],
            "name": user["name"],
            "iss": iss,
            "iat": now,
            "exp": now + exp_offset,
        }
        if aud is not None:
            claims["aud"] = aud
        if extra:
            claims.update(extra)
        for c in drop_claims:
            claims.pop(c, None)

        if alg == "none":
            import base64

            def b64(obj: dict) -> str:
                return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()

            return f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64(claims)}."

        use_key = key
        if use_key is None:
            if alg == "EdDSA":
                use_key = self.ed_priv
            elif alg == "ES256":
                use_key = self.ec_priv
            elif alg == "RS256":
                use_key = self.rsa_priv
            else:
                use_key = "symmetric-secret-for-confusion-test"

        return jwt.encode(claims, use_key, algorithm=alg, headers={"kid": kid})


class FakeJWKClient:
    def __init__(self, keys: KeyBundle) -> None:
        self._keys = keys

    def get_signing_key_from_jwt(self, token: str):
        header = jwt.get_unverified_header(token)
        alg = header.get("alg")
        if alg == "EdDSA":
            pub = self._keys.ed_priv.public_key()
        elif alg == "ES256":
            pub = self._keys.ec_priv.public_key()
        elif alg == "RS256":
            pub = self._keys.rsa_priv.public_key()
        else:
            pub = self._keys.ed_priv.public_key()
        return type("SigningKey", (), {"key": pub})()


class MemoryStore:
    """Thread-safe in-memory stand-in for RepoFetch Postgres tables (with strict user checks)."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.reset()

    def reset(self) -> None:
        with self.lock:
            self.repos: dict[int, dict] = {}
            self.repo_by_url: dict[str, int] = {}
            self.chunks: dict[int, dict] = {}
            self.user_repos: dict[str, set[int]] = {}
            self.repo_messages: dict[tuple[str, int], list[dict]] = {}
            self.usage: dict[str, dict[str, int]] = {}
            self.documents: dict[int, dict] = {}
            self.doc_blobs: dict[tuple[str, int, str, int], tuple[bytes, str]] = {}
            self.doc_pages: dict[tuple[str, int, int], dict] = {}
            self.doc_chunks: dict[int, dict] = {}
            self.doc_messages: dict[str, list[dict]] = {}
            self.next_repo_id = 1
            self.next_chunk_id = 1
            self.next_msg_id = 1
            self.next_doc_id = 1
            self.started_embed_jobs: list[int] = []
            self.stopped_embed_jobs: list[int] = []
            self.started_doc_jobs: list[tuple[str, int]] = []
            self.force_db_error: Exception | None = None

    def _maybe_fail(self) -> None:
        if self.force_db_error is not None:
            raise self.force_db_error

    def _now(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def seed_repo(
        self,
        owner_user_id: str,
        url: str,
        *,
        owner: str = "acme",
        name: str = "demo",
        chunk_count: int = 2,
        embed_done: int = 2,
        index_status: str = "ready",
    ) -> tuple[dict, list[dict]]:
        with self.lock:
            rid = self.next_repo_id
            self.next_repo_id += 1
            repo = {
                "repo_id": rid,
                "url": url,
                "owner": owner,
                "name": name,
                "commit_sha": "a" * 40,
                "file_count": 1,
                "chunk_count": chunk_count,
                "languages": {"python": 1},
                "skipped_count": 0,
                "skipped_summary": {},
                "skipped_files": [],
                "index_status": index_status,
                "index_message": "Ready" if index_status == "ready" else "Embedding",
                "embed_done": embed_done,
                "embed_total": chunk_count,
                "ingested_at": self._now(),
            }
            self.repos[rid] = repo
            self.repo_by_url[url] = rid
            self.user_repos.setdefault(owner_user_id, set()).add(rid)
            created_chunks = []
            for i in range(chunk_count):
                cid = self.next_chunk_id
                self.next_chunk_id += 1
                ch = {
                    "id": cid,
                    "repo_id": rid,
                    "file_path": f"src/mod_{i}.py",
                    "language": "python",
                    "symbol_name": f"fn_{i}",
                    "chunk_type": "function",
                    "start_line": 1 + i * 10,
                    "end_line": 8 + i * 10,
                    "content": f"def fn_{i}():\n    return '{owner_user_id}-secret-{i}'\n",
                    "context_start_line": 1 + i * 10,
                    "context_end_line": 8 + i * 10,
                    "context_content": f"def fn_{i}():\n    return '{owner_user_id}-secret-{i}'\n",
                    "has_embedding": i < embed_done,
                }
                self.chunks[cid] = ch
                created_chunks.append(ch)
            return copy.deepcopy(repo), copy.deepcopy(created_chunks)

    def seed_doc(
        self,
        owner_user_id: str,
        filename: str = "private.pdf",
        *,
        status: str = "ready",
        text: str = "Confidential salary info for test user.",
        file_ext: str = "pdf",
        mime_type: str = "application/pdf",
        raw_bytes: bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n",
    ) -> dict:
        with self.lock:
            did = self.next_doc_id
            self.next_doc_id += 1
            now = self._now()
            doc = {
                "doc_id": did,
                "user_id": owner_user_id,
                "filename": filename,
                "file_ext": file_ext,
                "mime_type": mime_type,
                "size_bytes": len(raw_bytes),
                "page_count": 1,
                "status": status,
                "status_message": "Ready",
                "ocr_done": 0,
                "ocr_total": 0,
                "embed_done": 1 if status == "ready" else 0,
                "embed_total": 1,
                "warnings": [],
                "error_message": "",
                "created_at": now,
                "updated_at": now,
            }
            self.documents[did] = doc
            self.doc_blobs[(owner_user_id, did, "original", 0)] = (raw_bytes, mime_type)
            self.doc_blobs[(owner_user_id, did, "page_image", 1)] = (b"\x89PNG\r\n\x1a\nFAKEPNG", "image/png")
            self.doc_pages[(owner_user_id, did, 1)] = {
                "doc_id": did,
                "page_number": 1,
                "method": "text",
                "warnings": [],
                "ocr_done": True,
                "has_image": True,
                "extracted_text": text,
            }
            out = {k: v for k, v in doc.items() if k != "user_id"}
            return copy.deepcopy(out)


class FakeBlobStorage:
    def __init__(self, store: MemoryStore) -> None:
        self.store = store

    def put_blob(self, user_id, doc_id, kind, page_number, content_type, data):
        with self.store.lock:
            self.store.doc_blobs[(user_id, doc_id, kind, page_number)] = (data, content_type)

    def get_blob(self, user_id, doc_id, kind, page_number):
        with self.store.lock:
            return self.store.doc_blobs.get((user_id, doc_id, kind, page_number))

    def delete_document_blobs(self, user_id, doc_id):
        with self.store.lock:
            keys = [k for k in self.store.doc_blobs if k[0] == user_id and k[1] == doc_id]
            for k in keys:
                del self.store.doc_blobs[k]


@pytest.fixture()
def keys() -> KeyBundle:
    return KeyBundle()


@pytest.fixture()
def store() -> MemoryStore:
    return MemoryStore()


@pytest.fixture()
def api(keys: KeyBundle, store: MemoryStore):
    """Return (TestClient, store, keys, auth_headers_fn) with all external I/O mocked locally."""
    jwk_client = FakeJWKClient(keys)
    blob_storage = FakeBlobStorage(store)

    def _u(uid: str) -> dict[str, int]:
        return store.usage.setdefault(uid, {"repos_added": 0, "questions_asked": 0, "embeds_run": 0})

    def consume_quota(uid: str, field_name: str, limit: int) -> tuple[bool, int]:
        with store.lock:
            store._maybe_fail()
            u = _u(uid)
            if u[field_name] >= limit:
                return False, u[field_name]
            u[field_name] += 1
            return True, u[field_name]

    def refund_quota(uid: str, field_name: str, count: int = 1) -> None:
        with store.lock:
            u = _u(uid)
            u[field_name] = max(0, u[field_name] - max(0, int(count)))

    def fake_ingest_repo(url: str, *, repo_id_hint: int | None = None, on_progress=None):
        with store.lock:
            store._maybe_fail()
            from app.ingestion.git_loader import parse_github_url

            canonical, owner, name = parse_github_url(url)
            if repo_id_hint is not None and repo_id_hint in store.repos:
                repo = store.repos[repo_id_hint]
                repo["index_status"] = "embedding"
                repo["embed_done"] = 1
                repo["embed_total"] = repo["chunk_count"]
                return {
                    **copy.deepcopy(repo),
                    "files_scanned": 1,
                    "files_indexed": 1,
                    "chunks_saved": repo["chunk_count"],
                    "chunks_reused": 1,
                    "chunks_needing_embed": max(0, repo["chunk_count"] - 1),
                }
            rid = store.next_repo_id
            store.next_repo_id += 1
            repo = {
                "repo_id": rid,
                "url": canonical,
                "owner": owner,
                "name": name,
                "commit_sha": "b" * 40,
                "file_count": 2,
                "chunk_count": 3,
                "languages": {"python": 2},
                "skipped_count": 0,
                "skipped_summary": {},
                "skipped_files": [],
                "index_status": "embedding",
                "index_message": "Parsed",
                "embed_done": 0,
                "embed_total": 3,
                "ingested_at": store._now(),
            }
            store.repos[rid] = repo
            store.repo_by_url[canonical] = rid
            return {
                **copy.deepcopy(repo),
                "files_scanned": 2,
                "files_indexed": 2,
                "chunks_saved": 3,
                "chunks_reused": 0,
                "chunks_needing_embed": 3,
            }

    def fake_start_embed(repo_id: int, *, started_by_user_id: str | None = None):
        with store.lock:
            store._maybe_fail()
            if repo_id not in store.repos:
                raise ValueError(f"Repository with id {repo_id} not found.")
            store.started_embed_jobs.append(repo_id)
            r = store.repos[repo_id]
            r["index_status"] = "embedding"
            r["index_started_by"] = started_by_user_id
            return {
                "repo_id": repo_id,
                "started": True,
                "index_status": "embedding",
                "index_message": "Queued",
                "embed_done": r["embed_done"],
                "embed_total": r["embed_total"],
                "total_embedded": r["embed_done"],
                "total_chunks": r["chunk_count"],
                "remaining_unembedded": max(0, r["chunk_count"] - r["embed_done"]),
                "cooldown_seconds": 0,
                "reset_at": None,
            }

    def fake_stop_embed(repo_id: int, *, requested_by_user_id: str | None = None):
        with store.lock:
            store._maybe_fail()
            if repo_id not in store.repos:
                raise ValueError(f"Repository with id {repo_id} not found.")
            r = store.repos[repo_id]
            owner = r.get("index_started_by")
            if owner and requested_by_user_id and owner != requested_by_user_id:
                raise PermissionError("Only the user who started this indexing job can stop it.")
            store.stopped_embed_jobs.append(repo_id)
            if repo_id in store.started_embed_jobs:
                store.started_embed_jobs.remove(repo_id)
            r["index_status"] = "stopped"
            r["index_started_by"] = None
            return {"repo_id": repo_id, "stopped": True, "index_status": "stopped", "index_message": "Stopped"}

    def fake_delete_doc_and_cits(uid: str, doc_id: int) -> bool:
        with store.lock:
            store._maybe_fail()
            d = store.documents.get(doc_id)
            if not d or d["user_id"] != uid:
                return False
            del store.documents[doc_id]
            for k in [k for k in store.doc_blobs if k[0] == uid and k[1] == doc_id]:
                del store.doc_blobs[k]
            for k in [k for k in store.doc_pages if k[0] == uid and k[1] == doc_id]:
                del store.doc_pages[k]
            # Mirror safe production behavior from documents/schema.py::delete_document_and_citations
            def _matches(val: object) -> bool:
                if val is None or isinstance(val, bool):
                    return False
                try:
                    return int(val) == doc_id
                except (TypeError, ValueError):
                    return False

            for msg in store.doc_messages.get(uid, []):
                cits = msg.get("citations", [])
                doc_ids = msg.get("doc_ids", [])
                msg["citations"] = [c for c in cits if not (isinstance(c, dict) and _matches(c.get("doc_id")))]
                msg["doc_ids"] = [x for x in doc_ids if not _matches(x)]
            return True

    def fake_create_doc_if_under_limit(uid: str, *, max_docs: int, **kw):
        with store.lock:
            store._maybe_fail()
            count = sum(1 for d in store.documents.values() if d["user_id"] == uid)
            if count >= max_docs:
                return None
            did = store.next_doc_id
            store.next_doc_id += 1
            doc = {
                "doc_id": did,
                "user_id": uid,
                "filename": kw["filename"],
                "file_ext": kw["file_ext"],
                "mime_type": kw["mime_type"],
                "size_bytes": kw["size_bytes"],
                "page_count": 0,
                "status": "uploading",
                "status_message": "Uploaded",
                "ocr_done": 0,
                "ocr_total": 0,
                "embed_done": 0,
                "embed_total": 0,
                "warnings": [],
                "error_message": "",
                "created_at": store._now(),
                "updated_at": store._now(),
                "heartbeat_at": store._now(),
            }
            store.documents[did] = doc
            return {k: v for k, v in doc.items() if k != "user_id"}

    patches = [
        patch.object(auth_mod, "_get_jwk_client", return_value=jwk_client),
        patch.object(main_mod, "init_schema", return_value=None),
        patch.object(main_mod, "recover_stale_repo_jobs", return_value=0),
        patch.object(main_mod, "recover_stale_document_jobs", return_value=0),
        patch.object(main_mod, "check_database", lambda: (store._maybe_fail(), {"status": "ok", "postgres_version": "PostgreSQL 17.2", "pgvector_version": "0.8.0"})[1]),
        patch.object(main_mod, "get_daily_usage", lambda uid: (store._maybe_fail(), {"repos_added": _u(uid)["repos_added"], "questions_asked": _u(uid)["questions_asked"], "embeds_run": _u(uid)["embeds_run"]})[1]),
        patch.object(main_mod, "list_user_repos", lambda uid: (store._maybe_fail(), [copy.deepcopy(store.repos[r]) for r in store.user_repos.get(uid, set()) if r in store.repos])[1]),
        patch.object(main_mod, "get_repo_by_url", lambda url: (store._maybe_fail(), copy.deepcopy(store.repos[store.repo_by_url[url]]) if url in store.repo_by_url else None)[1]),
        patch.object(main_mod, "get_repo_by_id", lambda rid: (store._maybe_fail(), copy.deepcopy(store.repos.get(rid)))[1]),
        patch.object(main_mod, "get_repo_index_started_by", lambda rid: store.repos[rid].get("index_started_by") if rid in store.repos else None),
        patch.object(main_mod, "user_has_repo", lambda uid, rid: (store._maybe_fail(), rid in store.user_repos.get(uid, set()))[1]),
        patch.object(main_mod, "link_user_repo", lambda uid, rid: (store._maybe_fail(), store.user_repos.setdefault(uid, set()).add(rid), True)[2]),
        patch.object(
            main_mod,
            "unlink_user_repo",
            lambda uid, rid: (
                store._maybe_fail(),
                store.repo_messages.pop((uid, rid), None),
                rid in store.user_repos.get(uid, set()) and (store.user_repos[uid].remove(rid) or True),
            )[2],
        ),
        patch.object(main_mod, "consume_repo_quota", lambda uid, lim: consume_quota(uid, "repos_added", lim)),
        patch.object(main_mod, "consume_embed_quota", lambda uid, lim: consume_quota(uid, "embeds_run", lim)),
        patch.object(main_mod, "consume_question_quota", lambda uid, lim: consume_quota(uid, "questions_asked", lim)),
        patch.object(main_mod, "refund_question_quota", lambda uid, count=1: refund_quota(uid, "questions_asked", count)),
        patch.object(doc_router_mod, "consume_question_quota", lambda uid, lim: consume_quota(uid, "questions_asked", lim)),
        patch.object(doc_router_mod, "refund_question_quota", lambda uid, count=1: refund_quota(uid, "questions_asked", count)),
        patch.object(doc_router_mod, "consume_embed_quota", lambda uid, lim: consume_quota(uid, "embeds_run", lim)),
        patch.object(main_mod, "ingest_repository", fake_ingest_repo),
        patch.object(main_mod, "start_repo_embed_job", fake_start_embed),
        patch.object(main_mod, "stop_repo_embed_job", fake_stop_embed),
        patch.object(main_mod, "get_repo_status", lambda rid: copy.deepcopy(store.repos.get(rid)) and {
            "repo_id": rid,
            "index_status": store.repos[rid]["index_status"],
            "index_message": store.repos[rid]["index_message"],
            "embed_done": store.repos[rid]["embed_done"],
            "embed_total": store.repos[rid]["embed_total"],
            "total_chunks": store.repos[rid]["chunk_count"],
            "total_embedded": store.repos[rid]["embed_done"],
            "cooldown_seconds": 0,
            "reset_at": None,
        }),
        patch.object(main_mod, "get_repo_live_meta", lambda rid: {
            "job_active": rid in store.started_embed_jobs,
            "cooldown_seconds": 0,
            "reset_at": None,
            "timings": None,
            "started_by": store.repos[rid].get("index_started_by") if rid in store.repos else None,
        }),
        patch.object(main_mod, "get_repo_chunks", lambda rid, file_path=None, limit=100, include_content=False: [
            {k: v for k, v in c.items() if k in ("id", "file_path", "language", "symbol_name", "chunk_type", "start_line", "end_line") or (include_content and k == "content")}
            for c in store.chunks.values()
            if c["repo_id"] == rid and (not file_path or c["file_path"] == file_path)
        ][:limit]),
        patch.object(main_mod, "get_chunk_by_id", lambda rid, cid, context_lines=15: copy.deepcopy(store.chunks[cid]) if cid in store.chunks and store.chunks[cid]["repo_id"] == rid else None),
        patch.object(main_mod, "list_chat_messages", lambda uid, rid: copy.deepcopy(store.repo_messages.get((uid, rid), []))),
        patch.object(main_mod, "clear_chat_messages", lambda uid, rid: len(store.repo_messages.pop((uid, rid), []))),
        patch.object(main_mod, "save_chat_message", lambda uid, rid, **kw: (
            msg := {"id": str(store.next_msg_id), "role": kw["role"], "text": kw["text"], "found": kw.get("found"), "model": kw.get("model"), "citations": kw.get("citations") or [], "isError": bool(kw.get("is_error", False)), "created_at": store._now()},
            setattr(store, "next_msg_id", store.next_msg_id + 1),
            store.repo_messages.setdefault((uid, rid), []).append(msg),
            copy.deepcopy(msg),
        )[-1]),
        patch.object(main_mod, "vector_search", lambda rid, q, top_k=5: [{"id": c["id"], "file_path": c["file_path"], "language": c["language"], "symbol_name": c["symbol_name"], "chunk_type": c["chunk_type"], "start_line": c["start_line"], "end_line": c["end_line"], "score": 0.9, "content": c["content"]} for c in store.chunks.values() if c["repo_id"] == rid][:top_k]),
        patch.object(main_mod, "hybrid_search", lambda rid, q, top_k=5, candidate_k=20: [{"id": c["id"], "file_path": c["file_path"], "language": c["language"], "symbol_name": c["symbol_name"], "chunk_type": c["chunk_type"], "start_line": c["start_line"], "end_line": c["end_line"], "score": 0.9, "vector_score": 0.9, "content": c["content"]} for c in store.chunks.values() if c["repo_id"] == rid][:top_k]),
        patch.object(main_mod, "rerank_chunks", lambda q, cands, top_k=5: cands[:top_k]),
        patch.object(main_mod, "answer_question", lambda rid, q, top_k=5, mode="hybrid_rerank": {"repo_id": rid, "question": q, "model": "gemini-3.5-flash-lite", "retrieval_mode": mode, "found": True, "answer": f"Mock answer for {q}", "citations": [], "retrieved_count": 1}),
        # Documents router patches
        patch.object(doc_router_mod, "get_blob_storage", return_value=blob_storage),
        patch.object(doc_router_mod, "list_user_documents", lambda uid: (store._maybe_fail(), [{k: v for k, v in d.items() if k != "user_id"} for d in store.documents.values() if d["user_id"] == uid])[1]),
        patch.object(doc_router_mod, "create_document_if_under_limit", fake_create_doc_if_under_limit),
        patch.object(doc_router_mod, "get_user_document", lambda uid, did: (store._maybe_fail(), {k: v for k, v in store.documents[did].items() if k != "user_id"} if (did in store.documents and store.documents[did]["user_id"] == uid) else None)[1]),
        patch.object(doc_router_mod, "update_document_state", lambda uid, did, **kw: store.documents[did].update({k: v for k, v in kw.items() if v is not None}) if did in store.documents and store.documents[did]["user_id"] == uid else None),
        patch.object(doc_router_mod, "list_document_pages", lambda uid, did, include_text=False: [copy.deepcopy(v) for (u, d, _), v in store.doc_pages.items() if u == uid and d == did]),
        patch.object(doc_router_mod, "get_document_page", lambda uid, did, pnum: copy.deepcopy(store.doc_pages.get((uid, did, pnum)))),
        patch.object(doc_router_mod, "delete_document_and_citations", fake_delete_doc_and_cits),
        patch.object(doc_router_mod, "list_document_chat_messages", lambda uid, limit=200: copy.deepcopy(store.doc_messages.get(uid, [])[-limit:])),
        patch.object(doc_router_mod, "clear_document_chat_messages", lambda uid: len(store.doc_messages.pop(uid, []))),
        patch.object(doc_router_mod, "save_document_chat_message", lambda uid, **kw: (
            msg := {"id": str(store.next_msg_id), "role": kw["role"], "text": kw["text"], "doc_ids": kw.get("doc_ids") or [], "found": kw.get("found"), "model": kw.get("model"), "citations": kw.get("citations") or [], "isError": bool(kw.get("is_error", False)), "created_at": store._now()},
            setattr(store, "next_msg_id", store.next_msg_id + 1),
            store.doc_messages.setdefault(uid, []).append(msg),
            copy.deepcopy(msg),
        )[-1]),
        patch.object(doc_router_mod, "start_document_processing_thread", lambda uid, did: store.started_doc_jobs.append((uid, did))),
        patch.object(doc_router_mod, "answer_document_question", lambda uid, doc_ids, q, history=None, top_k=6, mode="hybrid_rerank", consume_extra_call=None: {"found": True, "answer": f"Doc answer for {q}", "citations": [], "model": "gemini-3.5-flash-lite", "retrieval_mode": mode, "retrieved_count": len(doc_ids)}),
    ]

    main_mod._STOP_LIMITER.reset()
    main_mod._REINDEX_LIMITER.reset()
    doc_router_mod._DOC_RETRY_LIMITER.reset()
    for p in patches:
        p.start()
    try:
        with TestClient(main_mod.app, raise_server_exceptions=False) as client:
            def headers(user: dict[str, Any] = USER_A, **kw) -> dict[str, str]:
                return {"Authorization": f"Bearer {keys.make_token(user, **kw)}"}

            yield client, store, keys, headers
    finally:
        for p in reversed(patches):
            p.stop()
        main_mod._STOP_LIMITER.reset()
        main_mod._REINDEX_LIMITER.reset()
        doc_router_mod._DOC_RETRY_LIMITER.reset()
