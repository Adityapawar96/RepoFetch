# RepoFetch — Complete Test, Security, Quality & Risk Audit

**Date:** 2026-12-28  
**Repository:** `RepoFetch` (`main`, commit `05c5feb`)  
**Scope:** React 19 / Vite frontend, FastAPI backend, ingestion & upload pipelines, RAG / LLM layer, PostgreSQL + pgvector + RLS schema design, dependencies, supply chain, accessibility, mobile navigation, and local performance.  
**Mode:** Read-only audit — **zero edits** made to `backend/` or `frontend/` app code.  
**Safety compliance:** All tests, attack payloads, and load tests executed strictly locally against an isolated in-memory database fake with ephemeral Ed25519/ES256/RS256 test keys (`qa/backend_audit/conftest.py`) and deterministic mocked Playwright routes (`qa/helpers/mockBackend.js`). Zero production traffic, zero third-party attacks, zero paid API usage, and zero real secrets read or printed.

---

## 1. Release Verdict

> **Verdict: FIX FIRST**

The core security foundation is strong:
- All **25 protected endpoints** reject unauthenticated calls with `401`.
- All **repo and document endpoints** reject cross-user IDOR attempts (including mixed `doc_ids=[A, B]`) with `404`.
- All **20 malicious GitHub URL payloads** (SSRF, `file://`, SSH, command/flag injection, `..`, credentials, query/fragment) are blocked.
- React rendering blocks XSS payloads across repo names, file paths, code, markdown answers, and document text with **zero JWTs stored in `localStorage` or `sessionStorage`**.
- Mobile Back button LIFO closing (`useBackToClose`) works cleanly across **Chromium, Firefox, and WebKit**.
- `npm audit` reports **0 vulnerabilities** and secret scanning found **0 real secrets** in git history or the built bundle.

However, **7 High**, **11 Medium**, and **9 Low** findings remain — led by a browser-freezing ReDoS regex, missing JWT audience checks, unescaped XML prompt delimiters (plus unfiltered `found=false` responses in Documents RAG), cross-user disruption on shared repos, unbounded retry/summary LLM consumption, missing security headers, and in-memory jobs stalling after server restarts.

---

## 2. Executive Metrics Snapshot

| Check / Tool | Result | Key Details |
| --- | --- | --- |
| **Existing unit tests (`backend/tests`)** | **46 passed** | `0.355s` baseline before adding audit suite |
| **Combined `pytest` + audit suite** | **125 passed, 1 skipped, 0 failed** | `5.08s` (`qa/backend_audit` + `backend/tests`, excluding live `e2e_documents_test.py`) |
| **Backend line coverage** | **57%** | `1,949 / 3,448` statements covered (`1,499` missed — mostly live-DB modules) |
| **Bandit SAST (`backend/app`, 7,187 LOC)** | **0 High, 6 Medium (FP), 10 Low** | All 6 `B608` Medium confirmed false positives; 6 real Low `B110` |
| **`pip-audit` (`backend/requirements.txt`)** | **1 CVE** | `pillow==13.0.0` `CVE-2026-137940` (unreachable in RepoFetch; no fix published yet) |
| **`npm audit` (`frontend/`)** | **0 vulnerabilities** | `260` dependencies (`136` prod, `43` dev, `82` optional) |
| **Secret scan (39 commits + `frontend/dist`)** | **0 real secrets** | 1 placeholder hit in `9c31014` (`backend/.env.example`); 0 hits in `dist/` |
| **Playwright (`06-security-xss-and-back-audit.spec.js`)** | **27/27 passed** | Chromium, Firefox, WebKit × `1440`/`768`/`390` × light/dark (`52.2s`) |
| **axe-core WCAG 2.2 AA** | **1 serious rule (10 nodes)** | `1440x900` light mode only (`4.47:1` vs `4.5:1`); **0** violations in dark, tablet, mobile |
| **JS Citation ReDoS test** | **FAIL (3/4 timed out)** | `>2,000 ms` freeze on ~1 KB adversarial input in `citations.js` |
| **RAG Citation Line Bounds (`proshop-v2`)** | **85 / 420 off by +1** | 100% exactly `+1` line from trailing EOF newline (`split("\n")` vs `splitlines()`) |
| **Lighthouse (`frontend/dist`)** | **Desktop 94 · Mobile 87** | A11y `100`, BP `96`, SEO `82`, CLS `0`, TBT `0ms`, LCP `1.2s` / `3.5s` |
| **Local load test (mocked Uvicorn)** | **0% errors up to 50 users** | `102.4 / 195.5 / 142.0 RPS`, p95 `3.48 / 19.9 / 21.37 ms`, RSS `140.7→176.6 MB` |

---

## 3. Architecture, Data Stores & Trust Boundaries

| Layer | Components | Trust Boundary & Risk Profile |
| --- | --- | --- |
| **Frontend (React 19 / Vite)** | `AuthScreen`, `Sidebar`, `DocumentSidebar`, `ChatPanel`, `DocumentChatPanel`, `CodeViewer`, `DocumentViewer`, `UserMenu`, `useBackToClose`, `api.js`, `lib/auth.js`, `lib/citations.js` | Renders untrusted repo names, paths, code, Markdown answers, links, and OCR text. Manages token cache in memory, theme in `localStorage`, and security headers via `vercel.json` / `index.html`. |
| **Auth Boundary** | Neon Auth (Managed Better Auth) → `Authorization: Bearer <JWT>` → `backend/app/auth.py` | JWKS signature validation, `iss`, `exp`, `sub`, algorithm allowlist, and (currently disabled) `aud` check. |
| **API Layer (FastAPI)** | `main.py` (16 endpoints) + `documents/router.py` (11 endpoints) | Ownership enforcement, Pydantic validation, CORS, rate/quota checks, error handling, background job spawning. |
| **Ingestion & Uploads** | `git_loader.py`, `file_rules.py`, `file_filter.py`, `parser.py`, `documents/validation.py`, `documents/extractor.py`, `documents/storage.py` | Untrusted public GitHub repos (URL regex, `git clone`, symlinks, size/file caps, traversal) and untrusted uploads (magic bytes, polyglots, zip/image bombs, encrypted/corrupt PDFs, filenames). |
| **RAG & LLM Boundary** | `rag.py`, `reranker.py`, `embeddings.py`, `embedding_limiter.py`, `documents/rag.py`, `documents/search.py`, `documents/chunker.py` | Prompt construction, XML tag delimiters, citation verification, multilingual tokenization (EN/HI/MR), summary map-reduce, shared RPM/TPM/RPD limiter. |
| **Database (PostgreSQL + pgvector)** | Shared (no RLS): `repos`, `code_chunks`. User-scoped (`FORCE ROW LEVEL SECURITY` via `repofetch_rls`): `user_repos`, `chat_messages`, `daily_usage`, `documents`, `document_blobs`, `document_pages`, `document_chunks`, `document_chat_messages`. | Pooled app queries (`SET LOCAL ROLE repofetch_rls` + `app.user_id`) vs direct DDL connection. Shared repo metadata bypasses RLS and depends on `_require_user_repo()`. |

### Complete Endpoint Map (27 Routes)

| # | Endpoint | Auth | Notes |
| ---: | --- | --- | --- |
| 1 | `GET /health` | Public | Simple liveness check |
| 2 | `GET /health/db` | Public | Leaks Postgres/pgvector version & `RuntimeError` text (M-8) |
| 3 | `GET /me` | JWT | Profile + daily usage (omits `embeds_run`, L-4) |
| 4 | `GET /repos` | JWT | Lists user's linked repos |
| 5 | `POST /repos/ingest` | JWT | `IngestRequest.url` lacks `max_length` (L-2); shared reuse skips quota |
| 6 | `DELETE /repos/{repo_id}` | JWT | Unlinks user & deletes user chat; leaves orphan repo/folder (L-3) |
| 7 | `POST /repos/{repo_id}/reindex` | JWT | Shared repo cross-user overwrite risk (H-4) |
| 8 | `GET /repos/{repo_id}/status` | JWT | Live status, cooldown countdown, reset time |
| 9 | `GET /repos/{repo_id}/chunks` | JWT | `limit` 1..500, optional `file_path` & `include_content` |
| 10 | `GET /repos/{repo_id}/chunks/{chunk_id}` | JWT | `context` 0..100; traversal-safe disk read |
| 11 | `POST /repos/{repo_id}/embed` | JWT | `202 Accepted`; background embed job |
| 12 | `POST /repos/{repo_id}/embed/stop` | JWT | Cross-user stop disruption on shared repos, no rate limit (H-4) |
| 13 | `POST /repos/{repo_id}/search` | JWT | `query` ≤1000, `top_k` 1..25, empty check before quota |
| 14 | `GET /repos/{repo_id}/messages` | JWT | Newest 200 rows ordered ASC |
| 15 | `DELETE /repos/{repo_id}/messages` | JWT | Clears only caller's repo chat |
| 16 | `POST /repos/{repo_id}/ask` | JWT | `question` ≤1000; quota not refunded on 5xx/timeout (M-11) |
| 17 | `GET /documents` | JWT | Lists caller's docs + limits |
| 18 | `POST /documents/upload` | JWT | Sync I/O in `async def`, multi-worker TOCTOU, no file-count cap (M-3) |
| 19 | `GET /documents/chat/messages` | JWT | Caller's doc chat history |
| 20 | `DELETE /documents/chat/messages` | JWT | Clears caller's doc chat history |
| 21 | `POST /documents/ask` | JWT | Summary amplification (H-5); unfiltered `found=false` text (H-3) |
| 22 | `GET /documents/{doc_id}` | JWT | Doc detail + pages metadata |
| 23 | `POST /documents/{doc_id}/retry` | JWT | Unlimited retries; re-runs `ready` docs (H-5) |
| 24 | `DELETE /documents/{doc_id}` | JWT | Crashes on `doc_id: None` in `citations_json` (M-6) |
| 25 | `GET /documents/{doc_id}/pages/{page_number}` | JWT | Page metadata + extracted text |
| 26 | `GET /documents/{doc_id}/pages/{page_number}/image` | JWT | Lazy PNG render, `nosniff`, `private` cache |
| 27 | `GET /documents/{doc_id}/file` | JWT | Serves `inline` instead of `attachment` (M-7) |

---

## 4. Full Risk Register & Findings (27 Total)

### High Severity (7)

#### H-1 — Catastrophic ReDoS in citation parser freezes the browser tab
- **Taxonomy:** OWASP A04 / API4 · CWE-1333
- **Location:** `frontend/src/lib/citations.js:19` (`CITATION_TOKEN_RE`)
- **Reproduction:** `resolveCitationTokens("[" + "a:1,".repeat(250) + "!", [])` (~1 KB string).
- **Evidence:** Node isolated timing test timed out at **>2,000 ms** on 3 inputs: `nested_brackets`, `repeated_commas`, and `evil_backtrack_no_colon`. (`long_path_unclosed`: `0.36 ms`; `DocumentChatPanel.jsx` regexes: `0.09–0.11 ms`.)
- **Impact:** Echoing a crafted snippet from a repo or prompt can freeze the user's browser tab.
- **Fix:** Replace `CITATION_TOKEN_RE` with a linear-time bracket scanner or eliminate nested quantifiers; bound max scanned token length.

#### H-2 — Missing JWT `aud` verification and broad algorithm allowlist
- **Taxonomy:** OWASP A07 / API2 · CWE-347 / CWE-287
- **Location:** `backend/app/auth.py:60-65`
- **Reproduction:** `test_jwt_missing_audience_verification_is_accepted_finding` and `test_jwt_multi_algorithm_es256_and_rs256_accepted`.
- **Evidence:** Tokens with `aud: "https://completely-different-service.example"` return **`200 OK`**. `ES256` and `RS256` are accepted alongside Neon Auth's `EdDSA`.
- **Impact:** Tokens issued for a sibling service under the same issuer could be accepted by RepoFetch.
- **Fix:** Pin `algorithms=["EdDSA"]` and validate expected `audience` (remove `"verify_aud": False`).

#### H-3 — Unescaped XML prompt delimiters & unfiltered `found=false` text in Documents RAG
- **Taxonomy:** OWASP LLM01 Prompt Injection · CWE-94 / CWE-77
- **Location:** `backend/app/rag.py:53-56`, `backend/app/reranker.py:56-60`, `backend/app/documents/rag.py:83-88, 170-172, 290-298`, `backend/app/documents/search.py:184-188`
- **Reproduction:** `test_xml_context_delimiter_breakout_is_not_escaped` and `test_doc_rag_returns_unfiltered_model_text_when_found_false`.
- **Evidence:** Untrusted paths, symbols, filenames, headings, and text are interpolated verbatim into `<chunk>`, `<candidate>`, and `<page>` tags; `</code_context>` and `</document_context>` survive unescaped. On `found=False`, `documents/rag.py:293` returns `parsed.answer` verbatim (verified with an injected phishing URL), unlike repo RAG which forces `IDK_ANSWER`.
- **Impact:** Malicious repos/documents can escape passive-data tags, steer answers, or emit phishing text during refusal.
- **Fix:** XML-escape attributes (`html.escape(..., quote=True)`), neutralize closing tags (or use randomized delimiters / separate content parts), force `_default_not_found_message(cleaned)` on `found=False` in `documents/rag.py`, and verify inline `[filename, p. N]` refs against `verified_citations`.

#### H-4 — Cross-user disruption on shared public repositories
- **Taxonomy:** OWASP A01 / API1 / API4 · CWE-284 / CWE-400
- **Location:** `backend/app/main.py:224-256` (`reindex_repo`), `backend/app/main.py:355-370` (`stop_embed_repo`)
- **Reproduction:** `test_shared_public_repo_allows_cross_user_stop_and_reindex_disruption`.
- **Evidence:** User B links User A's half-embedded public repo (free, no quota) and calls `POST /repos/{id}/embed/stop` (no quota/rate limit) → `200 OK`, flipping shared `index_status` to `"stopped"` for User A too. `/reindex` similarly overwrites shared `code_chunks` and resets status.
- **Impact:** Any user can cancel or disrupt indexing for every other user sharing that repo.
- **Fix:** Track `started_by_user_id` per job so only the starter can stop it, rate-limit `/embed/stop`, and avoid setting `ready` repos to non-ready until new chunks commit.

#### H-5 — Unbounded `/documents/{id}/retry` & multi-call summary amplification
- **Taxonomy:** OWASP API4 / LLM10 Unbounded Consumption · CWE-770
- **Location:** `backend/app/documents/router.py:248-266`, `backend/app/documents/rag.py:124-228`
- **Reproduction:** `test_document_retry_has_no_rate_limit_and_reruns_ready_docs` and `test_doc_summary_truncates_citations_at_30_and_amplifies_calls`.
- **Evidence:** 12 consecutive `/retry` calls on an already-`ready` doc returned `200 OK` and spawned 12 background threads. Asking `"Summarize entire document"` on a 50-page doc ran **≥3 Gemini calls** for **1 question quota unit** and silently dropped citations beyond page 30 (`citations_out[:30]`) with `chunk_id: None`.
- **Impact:** Gemini quota exhaustion, billing spikes, and background thread churn.
- **Fix:** Return `409` on `/retry` unless status is `failed`/incomplete, add per-user retry quota/cooldown, and meter/cap map-reduce summary calls.

#### H-6 — Missing HTTP security headers on frontend and API
- **Taxonomy:** OWASP A05 Security Misconfiguration · CWE-693
- **Location:** `frontend/vercel.json`, `frontend/index.html:8-21`, `backend/app/main.py`
- **Evidence:** `vercel.json` has only SPA rewrites — missing `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`. FastAPI only sets `X-Content-Type-Options: nosniff` on the two blob endpoints. Inline theme script in `index.html:8-21` blocks strict `script-src 'self'` CSP unless hashed/externalized.
- **Impact:** Increases clickjacking, MIME-sniffing, referrer leakage, and post-XSS blast radius.
- **Fix:** Add a `headers` block in `vercel.json` and a FastAPI security-headers middleware.

#### H-7 — In-memory background jobs stall permanently after server restart
- **Taxonomy:** Reliability / Availability · CWE-404
- **Location:** `backend/app/embeddings.py:48-51`, `backend/app/documents/worker.py:43-44`, `backend/app/embedding_limiter.py:350`, `frontend/src/components/DocumentSidebar.jsx:377`
- **Evidence:** `_ACTIVE_REPO_JOBS`, `_CANCEL_EVENTS`, `_DOC_LOCKS`, and `SharedEmbeddingRateLimiter` live only in RAM with `daemon=True` threads. A crash/deploy mid-job leaves DB rows stuck in `embedding`/`parsing`/`uploading`/`reading`/`ocr`/`indexing`. `DocumentSidebar.jsx:377` shows Retry *only* when `doc.status === "failed"`.
- **Impact:** Render free-tier restarts leave documents permanently stuck with no UI recovery button and reset rate-limiter state.
- **Fix:** Reap stale in-progress rows during FastAPI `lifespan` startup (mark `failed`/`paused` with retry prompt), add heartbeat timestamps, and expose Retry on stalled documents.

---

### Medium Severity (11)

| ID | Risk & Location | Evidence | Recommended Fix |
| --- | --- | --- | --- |
| **M-1** | **DOCX zip bomb & large-image RAM risk** (`validation.py:41-49`, `extractor.py:169, 281`) | <50 KB DOCX expanding to 5 MB passes `validate_upload`; Pillow uses default 178 MP cap (OOM risk on 512 MB Render). | Sum `ZipInfo.file_size` (cap ~50 MB / 50× ratio) and lower `Image.MAX_IMAGE_PIXELS` (25–40 MP). |
| **M-2** | **Encrypted & corrupt PDFs pass upload, crash late** (`validation.py:79-80`, `extractor.py:414-421`, `worker.py:375`) | PyMuPDF raises `ValueError("document closed or encrypted")` because `doc.is_encrypted` is unchecked; raw message forwarded to user. | Reject corrupt/encrypted PDFs cleanly during upload with friendly error text. |
| **M-3** | **Sync I/O in `async def upload_documents` + non-atomic `max_docs`** (`router.py:62-128`) | Blocks single Uvicorn event loop (why `TestClient` serialized 12 uploads at 10); multi-worker deployments have a TOCTOU race and no file-count cap per request. | Convert to `def` (threadpool) or async DB, cap files/request, enforce `max_docs` atomically in SQL. |
| **M-4** | **Citation line numbers off by +1 on trailing-newline files** (`parser.py:905`) | **85 / 420 (20.2%)** checked `proshop-v2` citations had `end_line == file_lines + 1` (100% exactly `+1`) from `split("\n")` vs `splitlines()`. | Strip trailing empty element after EOF `\n` (align with `_read_disk_context` & GitHub `#L`). |
| **M-5** | **`MAX_REPO_BYTES` excludes `.git/` & runs post-clone** (`git_loader.py:45-74, 167-171`) | 2 MB `.git/objects/pack-*.pack` passed a 1 MB limit; huge clones fill disk before rejection. | Include `.git/` size and pre-check repo size before cloning where possible. |
| **M-6** | **`delete_document_and_citations` crashes (`500`) on `doc_id: None`** (`documents/schema.py:570-571`) | `int(None)` raises `TypeError` and rolls back deletion; also fetches all user chat rows unfiltered. | Guard non-int values and filter candidate rows in SQL. |
| **M-7** | **Untrusted uploads served `Content-Disposition: inline`** (`router.py:360-366`) | HTML/JS uploads classify as `txt` and PDF+HTML polyglots pass magic bytes. Mitigated partially by `nosniff`. | Use `attachment` for `/file` downloads (keep `inline` only for server-rendered PNG previews). |
| **M-8** | **Info leaks (`/health/db`, `RuntimeError`) & public `/docs`** (`main.py:112-123, 201, 245, 347, 410, 482`, `router.py:221`) | `/health/db` exposes Postgres/pgvector versions & `DATABASE_URL is missing...`; `/ask` leaks `GEMINI_API_KEY is missing...`. | Return generic error details in prod, restrict `/health/db` version info, disable `/docs` in prod. |
| **M-9** | **No frontend URL-scheme guard on `<a href>` repo links** (`ChatPanel.jsx:579`, `CodeViewer.jsx:284`) | Backend strictly enforces `https://github.com/...` today, but frontend renders `href` without validating scheme. | Guard with `isSafeHttpsGitHubUrl()`. |
| **M-10** | **WCAG 2.2 AA contrast failure in Graphite Emerald Light** (`styles.css:364`) | Confirmed on Chromium, Firefox & WebKit (`1440x900` light): **10 nodes** of `.code-line-highlighted .code-line-number` measure **`4.47:1`** (`#047857` on `#deebe7`, 12px) vs required `4.5:1`. | Change light-mode highlighted line-number color to `#065F46` (`--rf-primary-hover`). |
| **M-11** | **Failed LLM calls still burn daily question quota** (`main.py:453-494`, `router.py:182-233`) | `RuntimeError`, `TimeoutError`, and `429` leave `questions_asked` incremented and persist error entries in chat. | Refund quota on server-side `5xx`/timeout failures. |

---

### Low Severity (9)

| ID | Risk & Location | Details & Fix |
| --- | --- | --- |
| **L-1** | **Case-sensitive URL vs disk/lock collision** (`git_loader.py:34-36, 124`) | `Owner/Repo` vs `owner/repo` creates separate DB rows sharing one folder/lock on Windows/macOS. Normalize casing consistently. |
| **L-2** | **`IngestRequest.url` lacks `max_length`** (`main.py:74-75`) | Add `Field(..., max_length=300)`. |
| **L-3** | **Orphan shared repos & clones never cleaned** (`schema.py:529-541`) | `unlink_user_repo` leaves `repos`, `code_chunks`, and `repos/` clones when 0 users link them (storage + privacy lag if repo goes private). Add orphan GC. |
| **L-4** | **`get_daily_usage` omits `embeds_run`** (`schema.py:564-580`) | Tracked in DB but omitted from `/me`. |
| **L-5** | **6 silent `try/except/pass` blocks** (`embeddings.py:182, 389, 481, 510, 529, 666`) | Flagged by Bandit `B110`. Add warning-level logging (no secrets/content). |
| **L-6** | **Supply chain hygiene (`pillow==13.0.0`)** | `pip-audit` reported `CVE-2026-137940` / `GHSA-rr9w-vmjp-9cg9` (`ImageMath` `DIV_I`/`MOD_I` overflow on mode-`I` TIFF; **not reachable** — TIFF rejected & `ImageMath` unused; no upstream fix yet). Unused `@fontsource-variable/geist*` remains in `frontend/package.json`. |
| **L-7** | **RAG eval blind spots** (`backend/eval/run_eval.py:68-70`) | Skips `NONE`/unanswerable questions after counting them; does not verify citation faithfulness or line bounds. |
| **L-8** | **Marathi fallback for Hindi queries & 30-citation summary cap** (`documents/rag.py:114, 224`) | `_default_not_found_message` emits Marathi for any Devanagari input; summary drops citations past page 30 and sets `chunk_id: None`. |
| **L-9** | **Mobile Lighthouse LCP `3.5s` (Perf `87`)** | Up from `2.6s` / Perf `93` after adding self-hosted `@fontsource` weights (`4,248.7 KB` across 90 files; main `index-*.js` `837.7 KB`). Trim unused font subsets/weights or preload primary Latin woff2. |

---

## 5. Detailed Checkup Results

### 5.1 Backend Line Coverage (`pytest --cov=app`, combined `qa/backend_audit` + `backend/tests`)

`125 passed, 1 skipped, 0 failed` (`5.08s`) — **57% total (`1,949 / 3,448` statements)**

| Module | Stmts | Miss | Cover |
| --- | ---: | ---: | ---: |
| `auth.py` | 43 | 2 | **95%** |
| `documents/chunker.py` | 157 | 13 | **92%** |
| `embedding_limiter.py` | 195 | 16 | **92%** |
| `config.py` | 79 | 12 | **85%** |
| `documents/validation.py` | 83 | 14 | **83%** |
| `main.py` | 226 | 43 | **81%** |
| `ingestion/file_rules.py` | 93 | 18 | **81%** |
| `ingestion/git_loader.py` | 93 | 18 | **81%** |
| `documents/router.py` | 176 | 36 | **80%** |
| `ingestion/file_filter.py` | 81 | 18 | **78%** |
| `rag.py` | 65 | 19 | **71%** |
| `documents/rag.py` | 147 | 48 | **67%** |
| `reranker.py` | 48 | 17 | **65%** |
| `ingestion/parser.py` | 425 | 198 | **53%** |
| `db.py` | 39 | 20 | **49%** |
| `documents/extractor.py` | 290 | 158 | **46%** |
| `embeddings.py` | 323 | 190 | **41%** |
| `documents/search.py` | 96 | 59 | **39%** |
| `schema.py` | 300 | 196 | **35%** |
| `documents/storage.py` | 50 | 33 | **34%** |
| `ingestion/pipeline.py` | 23 | 16 | **30%** |
| `search.py` | 62 | 51 | **18%** |
| `documents/schema.py` | 167 | 138 | **17%** |
| `documents/worker.py` | 158 | 137 | **13%** |
| `assign_legacy_repos.py` | 29 | 29 | **0%** |

*(DB-query and worker modules show lower unit coverage because no local `pgvector` PostgreSQL instance is installed and production Neon was excluded.)*

### 5.2 Static Scanners, Supply Chain & Secret Triage
- **Bandit `B608` (6 Medium):** All **false positives** — every interpolated SQL fragment (`sets`, `cols`, `columns`, `where`, `filter_sql`, `EMBEDDING_DIM`) is constructed strictly from hardcoded literals/constants; all user inputs use `%s` parameterization.
- **Bandit `B404`/`B603`/`B607` (`git_loader.py`):** Properly hardened (`shell=False`, `--`, `core.symlinks=false`, `protocol.file.allow=never`, `GIT_TERMINAL_PROMPT=0`, strict URL regex). Using `shutil.which("git")` resolves `B607`.
- **Bandit `B110` (6 Low):** Genuine silent exception swallowing in `embeddings.py` (logged as L-5).
- **`npm audit` (`frontend/`):** `0` vulnerabilities (`260` dependencies).
- **`pip-audit` (`backend/requirements.txt`):** `1` CVE (`pillow==13.0.0`, `CVE-2026-137940`, unreachable — logged as L-6).
- **Secret scan (39 commits + `frontend/dist`):** 1 regex match in commit `9c31014` (`backend/.env.example` placeholder `postgresql://USER:PASSWORD@...`). **0 real secrets** in git history; **0 hits** in `frontend/dist`. Tracked `.env*` files are only `.env.example` templates.

### 5.3 RAG Quality & Citation Verification (Offline / Saved Artifacts)

| Benchmark / File | Mode | Questions | Hit@1 | Hit@3 | Hit@5 | MRR |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `proshop-v2` (`results_proshop_vector.json`, baseline) | `vector` | 28 | 0.6071 | 0.7500 | 0.8571 | 0.6935 |
| `proshop-v2` (`results_proshop_hybrid.json`, baseline) | `hybrid` | 28 | 0.3929 | 0.7143 | 0.8571 | 0.5482 |
| `proshop-v2` (`results_proshop_after_vector.json`) | `vector` | 28 | 0.8571 | 0.9286 | 0.9643 | 0.8940 |
| `proshop-v2` (`results_proshop_after_hybrid.json`) | `hybrid` | 28 | 0.7857 | 0.9286 | 0.9643 | 0.8583 |
| `proshop-v2` (`results_proshop_rerank.json`) | `hybrid_rerank` | 28 | **1.0000** | **1.0000** | **1.0000** | **1.0000** |
| `Drishti-AI` (README reported, `repo_id=15`) | `vector` | 22 (+2 `NONE`) | 0.8182 | 1.0000 | 1.0000 | 0.9091 |
| `Drishti-AI` (README reported, `repo_id=15`) | `hybrid` | 22 (+2 `NONE`) | 0.8182 | 1.0000 | 1.0000 | 0.9015 |

- **Citation line bounds check against local `proshop-v2` clone:** `420` citations checked → **`85` out-of-bounds (20.2%)**, all **100% off by exactly `+1` line** (M-4).
- **Offline multilingual document check (EN / HI / MR):** All 3 languages chunked cleanly, preserved Devanagari tokens in `search_text` and `build_multilingual_or_tsquery()`, stripped SQL operator chars (`'`, `;`, `&`, `!`, `*`, `--`), and matched `is_summary_request()` accurately (`en/hi/mr = true`, negative = `false`).

### 5.4 Playwright Cross-Browser, XSS, Mobile Back & WCAG 2.2 AA
- **Matrix:** Chromium, Firefox, WebKit × `1440x900`, `768x1024`, `390x844` × `light`/`dark` → **27/27 passed** (`52.2s`), **0 horizontal overflow**.
- **XSS & Token Storage:** `<img onerror>`, `<script>`, and `javascript:` payloads never executed (`window.__xss === false`, `0` injected `<img>`/`<script>` tags, `0` JWTs in `localStorage`/`sessionStorage`).
- **Mobile Back button (`390x844`, LIFO):** Passed on all 3 browsers: Sidebar close, `UserMenu → Sidebar`, `ConfirmDialog → UserMenu/Sidebar`, and Citation Viewer sheet close all keep the user inside the app.
- **axe-core WCAG 2.2 AA:** `0` serious/critical violations on dark mode, `768px`, and `390px` across all 3 browsers. **`1440x900` light mode** flagged `10` `.code-line-highlighted .code-line-number` nodes at **`4.47:1`** (`#047857` on `#deebe7`, 12px) on all 3 browsers (M-10).

### 5.5 Local Performance, Load Test & Lighthouse
- **Local mocked Uvicorn load test** (`/health`, `/me`, `/repos`, `/repos/{id}/messages`, `/documents`; zero DB/Gemini RTT):
  - `1` user (25 reqs): **102.4 RPS**, `0%` errors, p50 `2.1 ms`, p95 `3.48 ms`, max `24.63 ms`, RSS `140.7 → 141.2 MB`
  - `10` users (150 reqs): **195.5 RPS**, `0%` errors, p50 `13.9 ms`, p95 `19.9 ms`, max `21.66 ms`, RSS `141.2 → 150.3 MB`
  - `50` users (400 reqs): **142.0 RPS**, `0%` errors, p50 `5.09 ms`, p95 `21.37 ms`, max `64.03 ms`, RSS `150.3 → 176.6 MB`
- **Lighthouse (`frontend/dist`, auth shell):**
  - **Desktop:** Perf `94` · A11y `100` · Best Practices `96` · SEO `82` (`FCP 0.5s`, `LCP 1.2s`, `SI 2.0s`, `TBT 0ms`, `CLS 0`)
  - **Mobile:** Perf `87` · A11y `100` · Best Practices `96` · SEO `82` (`FCP 2.6s`, `LCP 3.5s`, `SI 2.6s`, `TBT 0ms`, `CLS 0`)
- **Bundle size (`frontend/dist/assets`):** `4,248.7 KB` across `90` files (main `index-B8b_A65s.js` `837.7 KB`; lazy Shiki `cpp-BtalUl2C.js` `779.4 KB`).

---

## 6. Complete Case-by-Case Coverage Matrix

| Phase | Case | Status |
| --- | --- | --- |
| P1 | All 27 endpoints (valid/invalid/missing/oversized/wrong type/404) | **Pass** |
| P1 | Full repo lifecycle & full documents lifecycle | **Pass** |
| P1 | Cascade deletes (mocked store) & repo unlink isolation | **Pass** |
| P1 | Null `doc_id` citation scrubbing on document delete | **Fail** (M-6) |
| P1 | Live PostgreSQL `ON DELETE CASCADE` & `FORCE RLS` execution | **Not tested** |
| P1 | Mid-job server restart recovery | **Fail** (H-7) |
| P2 | Unauthenticated rejected (`401`) on all 25 protected endpoints | **Pass** |
| P2 | JWT attacks (missing/Basic/empty/malformed/expired/sig/`iss`/`alg=none`/HS256/`sub`/`exp`) | **Pass** |
| P2 | JWT `aud` verification & narrow algorithm allowlist | **Fail** (H-2) |
| P2 | Cross-user IDOR on all repo, chunk, doc, page, image, file & mixed `doc_ids` endpoints | **Pass** |
| P2 | Cross-user shared-repo `/embed/stop` & `/reindex` isolation | **Fail** (H-4) |
| P2 | 20 malicious GitHub URLs rejected | **Pass** |
| P2 | `_read_disk_context` traversal & filename sanitization | **Pass** |
| P2 | Symlink escape skipping | **Not tested** (Windows privilege skip) |
| P2 | `.git/` byte limit enforcement & pre-clone cap | **Fail** (M-5) |
| P2 | Secret skipping (`.env`, `id_rsa`, `.pem`, `.agents/`) & `.env.example` allowed | **Pass** |
| P2 | Fake MIME types & disguised ZIP rejected | **Pass** |
| P2 | DOCX zip bomb uncompressed-size check | **Fail** (M-1) |
| P2 | Encrypted & corrupt PDF upload rejection | **Fail** (M-2) |
| P2 | XML prompt delimiter escaping | **Fail** (H-3) |
| P2 | Repo RAG hallucinated `chunk_id` stripping & forced `IDK_ANSWER` | **Pass** |
| P2 | Doc RAG forced fallback when `found=False` | **Fail** (H-3) |
| P2 | Live Gemini prompt injection resistance | **Not tested** |
| P2 | Atomic parallel repo quota & per-user quota isolation | **Pass** |
| P2 | Parallel upload `max_docs` SQL atomicity & non-blocking I/O | **Fail** (M-3) |
| P2 | Doc `/retry` rate/status gate & summary amplification | **Fail** (H-5) |
| P2 | Citation regex ReDoS (`citations.js`) | **Fail** (H-1) |
| P2 | XSS & token storage audit across 3 browsers | **Pass** |
| P2 | Frontend `href` scheme guard | **Fail** (M-9) |
| P2 | Security headers & error/version disclosure | **Fail** (H-6, M-8) |
| P2 | CORS rejects unlisted origins | **Pass** |
| P2 | `npm audit` (260 deps) | **Pass** |
| P2 | `pip-audit` (`requirements.txt`) | **Fail** (L-6, unreachable CVE) |
| P2 | `bandit` SAST (triaged) | **Pass** (6 Low `B110`) |
| P2 | `semgrep` & `gitleaks` | **Not tested** (binaries absent; substituted) |
| P3 | Saved `proshop-v2` & `drishti` retrieval metrics audited | **Pass** |
| P3 | Citation line bounds (`420` checked) | **Fail** (M-4: `85` off by `+1`) |
| P3 | Offline EN/HI/MR chunking, Devanagari tsquery & summary detection | **Pass** |
| P3 | Live RAG faithfulness & unanswerable refusal scoring | **Not tested** |
| P4 | Overflow matrix (`1440`/`768`/`390` × light/dark × 3 browsers) | **Pass** |
| P4 | Mobile Back button LIFO close stack (3 browsers) | **Pass** |
| P4 | Loading, empty & error states | **Pass** |
| P4 | WCAG 2.2 AA (`axe-core`) dark/tablet/mobile (3 browsers) | **Pass** |
| P4 | WCAG 2.2 AA (`axe-core`) `1440x900` light w/ CodeViewer | **Fail** (M-10) |
| P5 | Local load test (`1`, `10`, `50` users) | **Pass** |
| P5 | Lighthouse (`frontend/dist`, desktop & mobile) | **Pass** |
| P5 | Fault injection: DB down, Gemini 429/500/timeout (no tracebacks) | **Pass** |
| P5 | Quota refund on server-side LLM failure | **Fail** (M-11) |
| P5 | Live Neon disconnect & Render restart mid-job | **Not tested** |

---

## 7. What Could Not Be Tested (and Why)

1. **Live PostgreSQL `FORCE ROW LEVEL SECURITY` / PgBouncer / cascade execution:** No Docker or `pgvector`-enabled local PostgreSQL instance is installed (PostgreSQL 18 directory lacks `postgres.exe` and `vector`). Production Neon must not be attacked or load-tested.
2. **Live Gemini LLM jailbreaks, live OCR accuracy, and live citation faithfulness:** Avoided paid API traffic and third-party requests; verified offline artifacts, delimiter construction, and mocked LLM responses instead.
3. **Multi-pod race testing against a real DB / k6 or Locust:** `k6` and `locust` are not installed; ran a local Python threaded harness against mocked Uvicorn (`1/10/50` users).
4. **Semgrep & gitleaks:** Binaries not installed; substituted with `bandit`, `pip-audit`, `npm audit`, and custom git-history/`dist` secret regex scans.
5. **Unprivileged symlink test:** Windows OS denied `os.symlink` without elevated privilege (`SKIPPED`).

---

## 8. Prioritized Remediation Roadmap

### Top 5 Fixes (Do First Before Public Launch)
1. **Fix ReDoS in `frontend/src/lib/citations.js:19`** (H-1) — linear-time scanner or non-backtracking regex eliminating `>2s` browser freeze.
2. **Harden JWT verification in `backend/app/auth.py:60-65`** (H-2) — pin `algorithms=["EdDSA"]` and enforce expected `aud`.
3. **Escape XML prompt delimiters & lock down `found=false` + inline citations** (H-3) — `rag.py`, `reranker.py`, `documents/rag.py`, `documents/search.py`.
4. **Fix abuse & stuck-job reliability** (H-4, H-5, H-7) — restrict `/embed/stop` to job starter, gate/quota `/documents/{id}/retry`, meter/cap map-reduce summaries, and reap stale jobs on startup (plus show Retry on stuck docs).
5. **Add HTTP security headers + two 1-line quick wins** (H-6, M-4, M-10) — headers in `frontend/vercel.json` & FastAPI middleware, strip trailing EOF empty line in `parser.py:905`, and darken light-mode highlighted line numbers to `#065F46` in `styles.css:364`.

### Next Pass (Medium Hardening)
- DOCX uncompressed-size check & `Image.MAX_IMAGE_PIXELS` cap (M-1); reject corrupt/encrypted PDFs at upload (M-2).
- Convert `upload_documents` to `def` or async DB, cap files/request, and enforce `max_docs` atomically in SQL (M-3).
- Count `.git/` in `MAX_REPO_BYTES` (M-5); fix `doc_id: None` guard in `delete_document_and_citations` (M-6).
- Switch `/documents/{id}/file` to `Content-Disposition: attachment` (M-7); hide version/env details in prod errors & `/docs` (M-8).
- Add `isSafeHttpsGitHubUrl()` on frontend links (M-9); refund question quota on `5xx`/timeout (M-11).

### Follow-Up Polish (Low)
- Normalize repo URL casing on lock/disk (L-1), bound `IngestRequest.url` length (L-2), add orphan repo GC (L-3), expose `embeds_run` in `/me` (L-4), replace `B110` silent passes with warning logs (L-5), track Pillow fix & prune unused `@fontsource-variable/geist*` (L-6), upgrade `run_eval.py` to test `NONE` & line bounds (L-7), detect Hindi vs Marathi fallback text (L-8), and trim font subsets to improve mobile LCP (L-9).

---

## 9. How to Re-Run Locally (Zero Secrets Needed)

```powershell
# 1. Backend unit + API/security audit + coverage (install pytest, pytest-cov, bandit, pip-audit in a dev env/scratch path)
$env:PYTHONPATH = "E:\RepoFetch\backend"
pytest qa/backend_audit backend/tests --ignore=backend/tests/e2e_documents_test.py -q --cov=app --cov-report=term

# 2. Static scanners
bandit -r backend/app -ll
pip-audit -r backend/requirements.txt
npm --prefix frontend audit

# 3. Offline RAG & citation line-bounds audit
python qa/backend_audit/audit_rag_eval.py

# 4. Local mocked load test (1, 10, 50 users)
python qa/backend_audit/load_test.py

# 5. Playwright cross-browser XSS, mobile Back button & WCAG 2.2 AA
npm --prefix frontend run build
npm --prefix qa exec playwright test tests/05-citations-parser.spec.js tests/06-security-xss-and-back-audit.spec.js

# 6. Lighthouse on local production build
node qa/run-lighthouse.mjs
```

A ready-to-use secret-free GitHub Actions workflow is saved at [`qa/ci.yml`](ci.yml) (copy to `.github/workflows/qa.yml` to enable automatically on pushes and PRs).
