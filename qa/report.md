# RepoFetch — Full Test & Security Audit Report

**Date:** 2026-12-28  
**Commit audited:** `05c5feb` (`main`)  
**Mode:** Report first — **zero edits** to `backend/` or `frontend/` app code. All new tests, harnesses, CI config, and results live strictly in `qa/`.  
**Safety compliance:** All tests, attack payloads, and load tests ran locally against an isolated in-memory store with ephemeral Ed25519/ES256/RS256 test keys (`qa/backend_audit/conftest.py`) and mocked backend Playwright routes (`qa/helpers/mockBackend.js`). Zero production Neon/Render/Vercel/GitHub/Gemini traffic or secrets were accessed or printed.

---

## Release Verdict: **FIX FIRST**

Authentication enforcement (`401` on all 25 protected endpoints), per-user IDOR checks (`404` across all repo/document endpoints), URL validation against SSRF/command injection, and React XSS escaping all held up solidly. **However, do not ship publicly until the High-severity items below are fixed** — in particular a **browser-freezing ReDoS in citation parsing**, **missing JWT audience verification**, **unescaped XML prompt delimiters (plus unfiltered `found=false` text in Documents RAG)**, **cross-user stop/reindex disruption on shared repos**, **unbounded `/retry` & summary LLM amplification**, **missing security headers**, and **in-memory jobs leaving stuck UI states on restart**.

---

## Executive Summary

| Area | Result |
| --- | --- |
| **Backend tests (`pytest`)** | **125 passed, 1 skipped, 0 failed** (`5.08s`) — combined `qa/backend_audit` + `backend/tests` (excluding live `e2e_documents_test.py`) |
| **Backend line coverage** | **57%** (`1,949 / 3,448` statements; `auth.py` 95%, `chunker.py` 92%, `embedding_limiter.py` 92%, `validation.py` 83%, `main.py` 81%, `router.py` 80%) |
| **Static scanners** | `bandit`: 0 High, 6 Medium (all **manual FP**), 10 Low (6 real `B110`, 4 hardened `git_loader`) · `pip-audit`: **1 CVE** (`pillow==13.0.0`, unreachable) · `npm audit`: **0 vulns** (`260` deps) · Secret scan: **0 real secrets** in git history or `frontend/dist` |
| **Playwright (`06-security-xss-and-back-audit.spec.js`)** | **27/27 passed** across Chromium, Firefox, WebKit (`1440`, `768`, `390`, light & dark), incl. **mobile Back button LIFO stack** & XSS checks |
| **WCAG 2.2 AA (`axe-core`)** | **0 serious/critical** in dark mode, tablet, and mobile across all 3 browsers · **1 serious rule (10 nodes)** in `1440x900` **light mode** (`4.47:1` vs `4.5:1`) |
| **Lighthouse (`frontend/dist`)** | Desktop: **Perf 94 · A11y 100 · BP 96 · SEO 82** (`LCP 1.2s`, `CLS 0`, `TBT 0ms`) · Mobile: **Perf 87 · A11y 100 · BP 96 · SEO 82** (`LCP 3.5s`, `CLS 0`, `TBT 0ms`) |
| **Local Load Test (mocked Uvicorn)** | `1` user: `102.4 RPS`, p95 `3.48ms`, 0% err · `10` users: `195.5 RPS`, p95 `19.9ms`, 0% err · `50` users: `142.0 RPS`, p95 `21.37ms`, 0% err (`RSS 140.7→176.6 MB`) |
| **RAG Audit (offline)** | ProShop-v2 saved evals: `hybrid_rerank` `Hit@1=1.00`, `MRR=1.00`; Drishti-AI saved README metrics `Hit@3=1.00` · **85/420 (20.2%)** checked citations are **off by +1 line** |

---

## Findings by Severity

### High (7)

#### H-1. Catastrophic ReDoS in citation regex freezes the browser main thread
- **Standard:** OWASP A04 / API4 · CWE-1333
- **Location:** `frontend/src/lib/citations.js:19` (`CITATION_TOKEN_RE`)
- **Reproduction (safe local script):** Call `resolveCitationTokens("[" + "a:1,".repeat(250) + "!", [])` (only ~1 KB, fits in one echoed question or answer).
- **Evidence:** Isolated Node test timed out (**>2,000 ms**) on 3 adversarial inputs: `nested_brackets`, `repeated_commas`, and `evil_backtrack_no_colon`. (`DocumentChatPanel.jsx` regex completed in `0.09–0.11 ms`.)
- **Impact:** A malicious README/code snippet echoed in an answer or crafted prompt can hang the user's browser tab (client-side DoS).
- **Suggested fix:** Replace `CITATION_TOKEN_RE` with a linear-time bracket scanner or a non-backtracking regex without nested quantifiers (`[^\[\],\s:]+` inside comma-separated groups), plus cap input length per match.

#### H-2. Missing JWT `aud` verification and overly broad algorithm allowlist
- **Standard:** OWASP A07 / API2 · CWE-347 / CWE-287
- **Location:** `backend/app/auth.py:60-65` (`verify_neon_jwt`)
- **Reproduction:** `qa/backend_audit/test_auth_and_authz.py::test_jwt_missing_audience_verification_is_accepted_finding` and `test_jwt_multi_algorithm_es256_and_rs256_accepted`.
- **Evidence:** Tokens carrying `aud="https://completely-different-service.example"` return **`200 OK`**. `ES256` and `RS256` are also accepted despite Neon Auth issuing `EdDSA`.
- **Impact:** If the auth issuer ever mints JWTs for multiple apps/audiences, tokens intended for another app could be replayed against RepoFetch. Accepting extra algorithms widens attack surface unnecessarily.
- **Suggested fix:** Pin `algorithms=["EdDSA"]` (or configure via env var), configure expected `audience` (Neon Auth project/origin audience) and remove `"verify_aud": False`.

#### H-3. Unescaped XML prompt delimiters + unfiltered `found=false` text in Documents RAG
- **Standard:** LLM01 Prompt Injection · CWE-94 / CWE-77
- **Location:** `backend/app/rag.py:53-56`, `backend/app/reranker.py:56-60`, `backend/app/documents/rag.py:83-88, 170-172, 290-298`, `backend/app/documents/search.py:184-188`
- **Reproduction:** `test_xml_context_delimiter_breakout_is_not_escaped` and `test_doc_rag_returns_unfiltered_model_text_when_found_false`.
- **Evidence:** Untrusted `file_path`, `symbol_name`, `filename`, `section_heading`, and `content` are interpolated raw into `<chunk>` / `<candidate>` / `<page>` tags; closing tags like `</code_context>` and `</document_context>` pass straight through. When `found=False`, `documents/rag.py:293` returns `parsed.answer` verbatim (verified with an injected phishing URL), whereas repo RAG safely forces `IDK_ANSWER`.
- **Impact:** Malicious repos/documents can escape passive-data tags to steer model outputs or insert arbitrary links/text even when refusing to answer.
- **Suggested fix:** XML-escape attributes (`html.escape(..., quote=True)`) and neutralize closing delimiter tags (or use randomized boundary markers / separate Gemini content parts). Force `_default_not_found_message(cleaned)` when `parsed.found` is `False` in `documents/rag.py`, and strip/validate unverified inline `[filename, p. N]` strings against `verified_citations`.

#### H-4. Cross-user disruption on shared public repositories (`/embed/stop` and `/reindex`)
- **Standard:** OWASP A01 / API1 / API4 · CWE-284 / CWE-400
- **Location:** `backend/app/main.py:224-256` (`reindex_repo`), `main.py:355-370` (`stop_embed_repo`)
- **Reproduction:** `test_shared_public_repo_allows_cross_user_stop_and_reindex_disruption`.
- **Evidence:** User B links an existing public repo started by User A (`reused_shared_repo: false`, free), then calls `POST /repos/{id}/embed/stop` (no quota check) -> returns `200 OK` and flips the shared repo to `index_status="stopped"` for User A too. Likewise, `/reindex` overwrites shared `code_chunks` and resets status.
- **Impact:** One user can repeatedly sabotage or cancel indexing for every other user sharing the same public repo, or trigger redundant clones.
- **Suggested fix:** Track job ownership (`started_by_user_id`) so only the initiator (or an admin) can stop a job, add a cooldown/rate limit to `/embed/stop` and `/reindex`, and avoid resetting `index_status` for already-ready repos until new chunks commit.

#### H-5. Unbounded `/documents/{id}/retry` abuse & multi-call summary cost amplification
- **Standard:** OWASP API4 / LLM10 Unbounded Consumption · CWE-770
- **Location:** `backend/app/documents/router.py:248-266`, `backend/app/documents/rag.py:124-228`
- **Reproduction:** `test_document_retry_has_no_rate_limit_and_reruns_ready_docs` and `test_doc_summary_truncates_citations_at_30_and_amplifies_calls`.
- **Evidence:**
  - 12 consecutive `POST /documents/{id}/retry` calls on an already-`ready` document all returned `200 OK` and spawned 12 background threads with zero quota checks.
  - Asking `"Summarize entire document"` on a 50-page synthetic doc triggered **≥3 Gemini calls** for only **1 daily question quota unit** (100-page PDFs trigger even more) and silently dropped citations beyond page 30 (`citations_out[:30]`) with `chunk_id: None`.
- **Impact:** Quota exhaustion / Gemini billing spikes and stuck-thread churn.
- **Suggested fix:** Reject `/retry` with `409` unless `status == "failed"` (or incomplete/stale), enforce a per-user retry cooldown/daily quota, and charge 1 quota unit per map-reduce batch (or cap total summary characters/pages per request).

#### H-6. Missing HTTP security headers on frontend and API
- **Standard:** OWASP A05 Security Misconfiguration · CWE-693
- **Location:** `frontend/vercel.json`, `frontend/index.html:8-21`, `backend/app/main.py`
- **Evidence:** `vercel.json` defines only SPA `rewrites` — no `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, or `Permissions-Policy`. FastAPI only adds `X-Content-Type-Options: nosniff` on two blob endpoints (`router.py:343, 368`).
- **Impact:** Higher blast radius from clickjacking, MIME sniffing, referrer leakage, or future XSS. Note that the inline theme script in `frontend/index.html:8-21` will require a CSP hash or external file to enable strict `script-src 'self'`.
- **Suggested fix:** Add a `headers` block to `frontend/vercel.json` and a FastAPI middleware adding `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, and a tightened CSP matching Vercel/Neon Auth/Render origins.

#### H-7. In-memory background jobs leave repos/documents permanently stuck after restart
- **Standard:** Reliability / Availability · CWE-404
- **Location:** `backend/app/embeddings.py:48-51`, `backend/app/documents/worker.py:43-44`, `backend/app/embedding_limiter.py:350`, `frontend/src/components/DocumentSidebar.jsx:377`
- **Evidence:** `_ACTIVE_REPO_JOBS`, `_CANCEL_EVENTS`, `_DOC_LOCKS`, and `SharedEmbeddingRateLimiter` live solely in Python process memory with `daemon=True` threads. A server crash/redeploy mid-job leaves DB statuses stuck in `embedding`/`parsing`/`uploading`/`reading`/`ocr`/`indexing`. On `DocumentSidebar.jsx:377`, the **Retry** button renders *only* when `doc.status === "failed"`, leaving stuck documents unrecoverable from the UI.
- **Impact:** Render free-tier restarts/sleeps can permanently stall user jobs and reset the shared rate limiter (causing immediate 429 bursts).
- **Suggested fix:** On FastAPI `lifespan` startup, mark stale in-progress rows (`updated_at < NOW() - interval '15 minutes'`) as `failed` / `paused` with a clear retry message, and show Retry on stalled documents (or add heartbeat timestamps).

---

### Medium (11)

| ID | Finding | Location | Evidence & Fix |
| --- | --- | --- | --- |
| **M-1** | **DOCX zip bomb & large-image RAM risk** (no uncompressed ZIP size/ratio check; relies on Pillow default 178 MP cap) | `documents/validation.py:41-49`, `extractor.py:169, 281` | `test_docx_zip_bomb_has_no_uncompressed_size_check`: <50 KB DOCX expanding to 5 MB passes validation. **Fix:** Sum `ZipInfo.file_size` (cap e.g. 50 MB / ratio 50×) and set `Image.MAX_IMAGE_PIXELS` (e.g. 25–40 MP) safely for 512 MB RAM. |
| **M-2** | **Encrypted & corrupt PDFs pass upload, crash late, leak raw error** | `documents/validation.py:79-80`, `extractor.py:414-421`, `worker.py:375` | `test_encrypted_and_corrupt_pdfs_pass_upload_and_fail_late`: PyMuPDF raises `ValueError("document closed or encrypted")` because `doc.is_encrypted` is unchecked; `worker.py` forwards `ValueError` verbatim. **Fix:** Reject corrupt/encrypted PDFs cleanly during upload with user-friendly messages. |
| **M-3** | **Sync DB/file I/O inside `async def upload_documents` + non-atomic `max_docs` cap** | `documents/router.py:62-128` | Blocks asyncio event loop on single worker (why `TestClient` serialized 12 uploads at 10 docs); under multi-worker/multi-pod deployments, `count_user_documents` + `create_document` is a TOCTOU race and multipart file count is uncapped. **Fix:** Make handler `def` (threadpool) or async DB, cap files per request, and enforce `max_docs` atomically in SQL (`INSERT ... SELECT ... WHERE (SELECT COUNT(*)...) < limit`). |
| **M-4** | **Citation line numbers off by +1 on trailing-newline files** | `backend/app/ingestion/parser.py:905` | `audit_rag_eval.py`: **85 / 420 (20.2%)** checked citations in `proshop-v2` saved evals had `end_line == file_lines + 1` (100% exactly +1) due to `split("\n")` vs `splitlines()`. **Fix:** Strip trailing empty line after EOF `\n` (or use `splitlines()`), aligning with `_read_disk_context` and GitHub `#L` links. |
| **M-5** | **`MAX_REPO_BYTES` excludes `.git/` size and runs post-clone** | `ingestion/git_loader.py:45-74, 167-171` | `test_enforce_repo_limits_ignores_git_directory`: a 2 MB `.git` packfile passed a 1 MB cap. **Fix:** Include `.git` in byte accounting and check repo size via GitHub API / `git clone` quota before filling disk. |
| **M-6** | **`delete_document_and_citations` crashes (`500`) on `doc_id: None`** | `documents/schema.py:570-571` | `test_delete_document_with_null_doc_id_citation_raises_typeerror`: `int(c.get("doc_id", -1))` raises `TypeError` and rolls back deletion; also scans all user chat rows without filtering. **Fix:** Guard `isinstance(val, int)` / `try/except`, filter rows in SQL (`citations_json LIKE ...`). |
| **M-7** | **Untrusted uploads served `Content-Disposition: inline`** | `documents/router.py:360-366` | Verified in `test_full_documents_lifecycle_and_validation` (HTML/JS uploads classify as `txt` and PDF+HTML polyglots pass magic bytes). Mitigated partially by `nosniff`, **Fix:** Switch `/file` to `attachment` (keep inline only for verified server-rendered PNG page previews). |
| **M-8** | **Info leaks on `/health/db` and `RuntimeError` handlers + public `/docs`** | `main.py:112-123, 201, 245, 347, 410, 482`, `router.py:221` | `/health/db` exposes exact Postgres & pgvector versions and raw `RuntimeError` text (`DATABASE_URL is missing...`); `/ask` leaks `GEMINI_API_KEY is missing...` — verified in pytest. **Fix:** Return generic error details in prod, gate `/health/db` version info, disable `/docs`/`/redoc` when `ENV=prod`. |
| **M-9** | **No frontend URL-scheme guard on `<a href>` repo links** | `ChatPanel.jsx:579`, `CodeViewer.jsx:284` | Safe today because backend enforces `https://github.com/...`, **but** if an API payload is ever compromised, `javascript:` URLs render directly. **Fix:** Add an `isSafeHttpsGitHubUrl()` helper before rendering `href`. |
| **M-10** | **WCAG 2.2 AA color contrast regression in Graphite Emerald Light** | `frontend/src/styles.css:364` | Confirmed on **Chromium, Firefox, AND WebKit** (`1440x900` light): **10 nodes** of `.code-line-highlighted .code-line-number` measure **`4.47:1`** (`#047857` on `#deebe7`, 12px normal) vs required **`4.5:1`**. **Fix:** Darken highlighted line-number text to `#065F46` (`--rf-primary-hover`). |
| **M-11** | **Failed LLM calls still burn daily question quota** | `main.py:453-494`, `documents/router.py:182-233` | Verified in `test_fault_injection_db_down_and_gemini_errors_no_raw_stack_traces`: `RuntimeError`, `TimeoutError`, and `429` leave `questions_asked` incremented and persist error messages into chat history. **Fix:** Refund quota on server-side `5xx`/timeout errors (not client validation errors). |

---

### Low (9)

- **L-1. Case-sensitive URL vs case-insensitive disk/lock collision** (`git_loader.py:34-36, 124`): `Owner/Repo` and `owner/repo` create separate DB rows while sharing one folder and lock on Windows/macOS. Normalize URLs/keys consistently.
- **L-2. `IngestRequest.url` lacks `max_length`** (`main.py:74-75`): add `Field(..., max_length=300)`.
- **L-3. Orphan shared repos & disk folders never garbage-collected** (`schema.py:529-541`): `unlink_user_repo` retains `repos`, `code_chunks`, and `repos/` clones when 0 users link them (adds storage buildup and privacy lag if a repo later goes private).
- **L-4. `get_daily_usage` omits `embeds_run`** (`schema.py:564-580`): tracked in DB but invisible in `/me`.
- **L-5. Six silent `try/except/pass` blocks in `embeddings.py`** (lines `182, 389, 481, 510, 529, 666`, Bandit `B110`): add structured warning logging.
- **L-6. Supply chain hygiene (`pillow==13.0.0`)**: `pip-audit` reported `CVE-2026-137940` / `GHSA-rr9w-vmjp-9cg9` (integer overflow in `ImageMath` on mode-`I` TIFF; **not reachable** in RepoFetch — TIFF is rejected by `validation.py` and `ImageMath` is never called; no upstream fix version published yet). `npm audit` reported **0 vulnerabilities**. Unused `@fontsource-variable/geist*` packages remain in `frontend/package.json`.
- **L-7. RAG eval script blind spots (`backend/eval/run_eval.py:68-70`)**: skips `NONE`/unanswerable questions after counting them and does not verify citation faithfulness or line bounds.
- **L-8. Hardcoded Marathi fallback for Hindi queries** (`documents/rag.py:114`) & summary citations capped at `30` with `chunk_id: None`.
- **L-9. Mobile Lighthouse LCP regressed to `3.5s` (Perf `87`)** on `frontend/dist` (`4,248.7 KB` across 90 files; main JS `837.7 KB`) after adding self-hosted `@fontsource` weights. Preload primary Latin subsets or trim unused weights.

---

## Verified Clean / False Positives Triaged

- **Bandit `B608` (6 Medium findings):** Confirmed **false positives** — all interpolated SQL fragments (`sets`, `cols`, `columns`, `where`, `filter_sql`, `EMBEDDING_DIM`) come strictly from hardcoded literals/constants; all user inputs use `%s` placeholders.
- **Bandit `B404`/`B603`/`B607` (`git_loader.py`):** Hardened with `shell=False`, `--`, `protocol.file.allow=never`, `core.symlinks=false`, `GIT_TERMINAL_PROMPT=0`, and strict URL regex. Consider `shutil.which("git")` for `B607` cleanliness.
- **Git history & bundle secret scan:** 1 regex hit in commit `9c31014` (`backend/.env.example` placeholder `postgresql://USER:PASSWORD@...`). **0 real secrets** in git history; **0 hits** in `frontend/dist`; `.env.local` is gitignored.
- **Token storage & XSS:** Zero JWTs in `localStorage`/`sessionStorage`; zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or injected `<img>`/`<script>` DOM nodes under adversarial payloads across Chromium, Firefox, and WebKit.
- **CORS:** Unlisted origins receive no `Access-Control-Allow-Origin` header; `allow_credentials=False`.
- **Mobile back button (`useBackToClose.js`):** Passed LIFO close tests (`ConfirmDialog` → `UserMenu` → `Sidebar` → `CodeViewer`) on Chromium, Firefox, and WebKit without exiting the app.
- **SQL tsquery safety:** Devanagari & English tokenization strips all quotes/operators (`'`, `;`, `&`, `!`, `*`, `--`).

---

## What Could Not Be Tested (and Why)

1. **Live PostgreSQL `FORCE ROW LEVEL SECURITY` / PgBouncer / Cascade execution:** No Docker or `pgvector`-enabled local PostgreSQL instance is installed (PostgreSQL 18 folder exists without `postgres.exe`/`vector` extension). Production Neon must not be touched by audit tests. Policies/grants were reviewed statically in `schema.py` and `documents/schema.py` (all 8 user-scoped tables enforce `ENABLE` + `FORCE ROW LEVEL SECURITY` via `repofetch_rls`).
2. **Live Gemini LLM jailbreak resistance, live OCR quality, and live citation faithfulness:** Only offline unit/eval artifacts, delimiter formatting, and mock-LLM paths were tested to avoid consuming paid API quota or attacking third-party services.
3. **k6 / Locust / multi-pod race testing against real Postgres:** Executed a local Python load harness against mocked Uvicorn (`1/10/50` users). End-to-end DB latency and multi-worker `max_docs` TOCTOU should be re-verified on a dedicated staging Postgres instance.
4. **Semgrep & gitleaks binaries:** Not installed on this machine; substituted with `bandit`, `pip-audit`, `npm audit`, and custom regex scanning across all 39 commits and `frontend/dist`.

---

## Top 5 Fixes (Awaiting Approval Before Editing App Code)

1. **Fix `CITATION_TOKEN_RE` ReDoS in `frontend/src/lib/citations.js`** (High — trivial 1-file fix eliminating instant browser tab freeze).
2. **Harden JWT verification in `backend/app/auth.py`** (High — pin `algorithms=["EdDSA"]` and enforce expected `aud` verification).
3. **Escape XML prompt delimiters & lock down `found=false` + inline citation verification in RAG** (`rag.py`, `reranker.py`, `documents/rag.py`, `documents/search.py`) (High).
4. **Gate `/documents/{id}/retry`, cap/meter map-reduce summaries, and restrict `/repos/{id}/embed/stop` to job starter + add startup stale-job recovery** (`router.py`, `main.py`, `embeddings.py`, `worker.py`, `DocumentSidebar.jsx`) (High).
5. **Add HTTP security headers (`frontend/vercel.json`, FastAPI middleware), fix `+1` trailing-newline citation bounds (`parser.py:905`), and darken light-mode highlighted line numbers to `#065F46` (`styles.css:364`)** (High + Medium quick wins).

> **CI & Rerunnable Tests:** See [`qa/coverage.md`](coverage.md), [`qa/test-plan.md`](test-plan.md), [`qa/backend_audit/`](backend_audit/), [`qa/tests/06-security-xss-and-back-audit.spec.js`](tests/06-security-xss-and-back-audit.spec.js), and secret-free [`qa/ci.yml`](ci.yml).
