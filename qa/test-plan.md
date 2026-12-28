# RepoFetch — Full Test & Security Audit Plan

**Scope:** Local/isolated test environment only (zero production database calls, zero third-party attacks, zero real Gemini/GitHub/Neon quota consumed except noting what requires live staging).  
**Rule:** App code (`backend/`, `frontend/`) is **read-only** during this audit. All new test harnesses, scripts, and reports live under `qa/`.  
**Test identities:** Synthetic User A (`user-a-0001`) and User B (`user-b-0002`) signed with ephemeral local Ed25519/ES256/RS256 test JWKS keys.

---

## 1. Architecture, Data Stores & Trust Boundaries

| Layer | Components | Trust Boundary / Risk |
| --- | --- | --- |
| **Client (React 19 / Vite)** | `AuthScreen`, `Sidebar`, `DocumentSidebar`, `ChatPanel`, `DocumentChatPanel`, `CodeViewer`, `DocumentViewer`, `UserMenu`, `useBackToClose`, `api.js`, `lib/auth.js`, `lib/citations.js` | Untrusted server/repo/doc text rendered as Markdown, inline code, tables, citations, Shiki HTML tokens, and `<a href>` links. Browser token handling & security headers (`vercel.json`, `index.html`). |
| **Auth Boundary** | Neon Auth (Managed Better Auth) -> `Authorization: Bearer <JWT>` -> `app/auth.py:verify_neon_jwt` | External JWKS fetch, algorithm whitelist, issuer check, **missing `aud` verification**, expiry, `sub` claim extraction. |
| **API Layer (FastAPI)** | `app/main.py` (16 endpoints) + `app/documents/router.py` (11 endpoints) | Per-user ownership checks, input validation (`max_length`, bounds), CORS, error disclosure, daily quota enforcement, background job triggers. |
| **Ingestion & Storage Boundary** | `git_loader.py`, `file_rules.py`, `file_filter.py`, `parser.py`, `documents/validation.py`, `documents/extractor.py`, `documents/storage.py` | Untrusted public GitHub repos (URL validation, git args, symlinks, size/file limits, path traversal) & untrusted file uploads (magic bytes, polyglots, zip bombs, image decompression bombs, encrypted/corrupt PDFs, filenames). |
| **LLM / RAG Boundary** | `rag.py`, `reranker.py`, `embeddings.py`, `embedding_limiter.py`, `documents/rag.py`, `documents/search.py`, `documents/chunker.py` | Prompt injection via XML tag breakout in code/README/documents, fabricated citations, unanswerable abstention, Hindi/Marathi tokenization, summary cost amplification, shared rate limiter. |
| **Database (PostgreSQL + pgvector)** | Shared tables: `repos`, `code_chunks` (no RLS). RLS-enforced tables (`FORCE ROW LEVEL SECURITY` via `repofetch_rls`): `user_repos`, `chat_messages`, `daily_usage`, `documents`, `document_blobs`, `document_pages`, `document_chunks`, `document_chat_messages`. | Pooled (`neondb_owner` with `SET LOCAL ROLE repofetch_rls`) vs direct DDL connection. Cascade deletes, orphan cleanup, `app.user_id` scoping, non-atomic checks. |

---

## 2. Complete Endpoint Inventory (27 routes)

| # | Method & Path | Auth | Primary Risk |
| --- | --- | --- | --- |
| 1 | `GET /health` | Public | Low (info exposure) |
| 2 | `GET /health/db` | Public | Medium (DB/pgvector version & error leak) |
| 3 | `GET /me` | JWT | Low (missing `embeds_run` field) |
| 4 | `GET /repos` | JWT | High (cross-user isolation) |
| 5 | `POST /repos/ingest` | JWT | Critical (URL/clone safety, quota bypass, shared collision) |
| 6 | `DELETE /repos/{repo_id}` | JWT | High (IDOR, cascade/orphan behavior) |
| 7 | `POST /repos/{repo_id}/reindex` | JWT | High (IDOR, shared-repo cross-user overwrite, quota) |
| 8 | `GET /repos/{repo_id}/status` | JWT | Medium (IDOR) |
| 9 | `GET /repos/{repo_id}/chunks` | JWT | High (IDOR, `limit` bounds) |
| 10 | `GET /repos/{repo_id}/chunks/{chunk_id}` | JWT | High (IDOR, cross-repo `chunk_id`, disk path traversal) |
| 11 | `POST /repos/{repo_id}/embed` | JWT | High (IDOR, quota, duplicate job, 202 semantics) |
| 12 | `POST /repos/{repo_id}/embed/stop` | JWT | High (cross-user DoS on shared repos, no rate limit) |
| 13 | `POST /repos/{repo_id}/search` | JWT | High (IDOR, quota, empty/oversized query, mode validation) |
| 14 | `GET /repos/{repo_id}/messages` | JWT | High (IDOR, newest-200 ordering) |
| 15 | `DELETE /repos/{repo_id}/messages` | JWT | High (IDOR) |
| 16 | `POST /repos/{repo_id}/ask` | JWT | Critical (IDOR, quota, prompt injection, citation verification) |
| 17 | `GET /documents` | JWT | High (cross-user isolation) |
| 18 | `POST /documents/upload` | JWT | Critical (TOCTOU quota, zip/image bombs, polyglots, filename traversal) |
| 19 | `GET /documents/chat/messages` | JWT | High (cross-user isolation) |
| 20 | `DELETE /documents/chat/messages` | JWT | High (cross-user isolation) |
| 21 | `POST /documents/ask` | JWT | Critical (IDOR via `doc_ids`, summary amplification, prompt injection, citation accuracy) |
| 22 | `GET /documents/{doc_id}` | JWT | High (IDOR) |
| 23 | `POST /documents/{doc_id}/retry` | JWT | High (IDOR, unlimited retry abuse, ready-doc re-trigger) |
| 24 | `DELETE /documents/{doc_id}` | JWT | High (IDOR, cascade delete, citation scrubbing `TypeError` risk) |
| 25 | `GET /documents/{doc_id}/pages/{page_number}` | JWT | High (IDOR) |
| 26 | `GET /documents/{doc_id}/pages/{page_number}/image` | JWT | High (IDOR, lazy render DoS, cache headers) |
| 27 | `GET /documents/{doc_id}/file` | JWT | High (IDOR, `inline` disposition, MIME sniffing, filename header injection) |

---

## 3. Risk-Ranked Execution Plan

### P0 — Critical Security & Data Isolation (Phase 2)
1. **Authorization (IDOR & tenant isolation):** User A calls every `/repos/*` and `/documents/*` endpoint with User B's `repo_id`, `chunk_id`, `doc_id`, `page_number`, `doc_ids` array (including mixed `[A_doc, B_doc]`), plus checks shared-repo `/embed/stop` & `/reindex` cross-user impact. Verify static RLS policies & `SET LOCAL ROLE repofetch_rls` coverage in `schema.py` and `documents/schema.py`.
2. **Authentication (JWT bypass):** Missing header, wrong scheme, empty/whitespace token, malformed JWT, expired `exp`, wrong Ed25519 signature, wrong `iss`, missing `sub`/`exp`/`iss`, `alg=none`, HS256 confusion, wrong `aud` (expected gap check!).
3. **Upload & Ingestion Attacks:** Fake MIME types, polyglots (PDF+HTML, PNG+ZIP, HTML-as-TXT), DOCX zip bomb (high compression ratio), oversized image dimensions (decompression bomb), encrypted & corrupt PDFs, traversal filenames (`../../evil.pdf`, null bytes, RTL/CRLF/quote injection), malicious GitHub URLs (`file://`, SSH, flag injection, non-GitHub hosts, `..`, oversized URL), symlinks escaping clone dir, `_read_disk_context` traversal, `.git` size limit bypass.
4. **Prompt Injection & Citation Integrity:** XML breakout (`</code_context>`, `</document_context>`, `</page>`, attribute injection in filename/symbol), injected instructions in README/code/docs, hallucinated `chunk_id` stripping, hallucinated inline `[file, p. N]` citations, `found=false` override check.

### P1 — Functional, API, Integration & Abuse (Phases 1 & 2)
5. Full `pytest` suite across all 27 endpoints (valid, invalid, missing, oversized, wrong type, 404, 409/429/502) with `pytest-cov` line coverage.
6. Parallel quota bypass / race tests on `/repos/ingest`, `/repos/{id}/ask`, `/documents/upload` (TOCTOU `count_user_documents`), `/documents/ask` summary amplification, `/documents/{id}/retry` unlimited loop.
7. State & recovery tests: delete cascades, `doc_id: None` in `citations_json`, mid-job crash/restart leaving stuck statuses in DB, existing 46-test unittest baseline.
8. Static scanners & supply chain: `npm audit`, `pip-audit`, `bandit`, git history secret scan (custom regex + `gitleaks` if available), `frontend/dist` bundle secret scan, `vercel.json` & API security headers, CORS check, ReDoS timing on citation regexes.

### P2 — RAG Quality (Phase 3)
9. Audit saved eval outputs in `backend/eval/` (`proshop_questions.json` vector/hybrid/rerank, `drishti_questions.json`), measure retrieval Hit@1/3/5 & MRR, verify citation line-number bounds against local cloned repos where available, test `run_eval.py` gaps (unanswerable handling, citation faithfulness), and test English/Hindi/Marathi document chunking/search tokenization.

### P3 — UI, UX, Accessibility & Mobile Back Button (Phase 4)
10. Playwright tests on Chromium, Firefox, and WebKit at `1440x900`, `768x1024`, and `390x844`, in Light and Dark themes: loading/empty/error states, XSS payloads in repo name/file path/code/markdown/links/doc text, **new mobile Back button LIFO stack** (`useBackToClose`), keyboard navigation, focus traps, touch targets, and `axe-core` WCAG 2.2 AA scan.

### P4 — Performance, Load, Lighthouse & Fault Injection (Phase 5)
11. Local load test (Python async/threaded harness at 1, 10, and 50 concurrent local users against a local mocked Uvicorn instance — zero production traffic!) measuring p50/p95 latency, error rate, and RSS memory.
12. Lighthouse on local `frontend/dist` production build (desktop + mobile).
13. Fault injection: DB down (`OperationalError`), Gemini 429/500/timeout, lost network, server restart mid-job — verify no raw stack traces, no stuck UI, no data corruption.

### Explicitly Out of Scope / Environment Constraints
- **Production Neon DB / Neon Auth / Render / Vercel / GitHub / Gemini:** Never attacked or load-tested.
- **Live PostgreSQL RLS & PgBouncer execution:** Assessed statically unless a local PostgreSQL with `pgvector` is available (no Docker installed).
- **Live LLM behavioral jailbreak testing:** Code paths, delimiters, schema validation, and mock-LLM responses are tested locally; live Gemini jailbreak robustness is flagged for a small staging-only pass.
