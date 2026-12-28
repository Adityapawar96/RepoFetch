# RepoFetch Audit Remediation Summary (`fix/audit`)

**Branch:** `fix/audit` (baseline commit `05c5feb`; audit artifacts commit `c659bd0`)  
**Total findings tracked:** **27** (`H-1`–`H-7`, `M-1`–`M-11`, `L-1`–`L-9`)  
**Pushed / deployed:** **Merged & pushed to `origin/main`** (set `ENV=production` on Render dashboard to activate M-8 production mode).

---

## Final Verification Results

| Check | Result | Notes |
| --- | --- | --- |
| **Backend `pytest`** | **141 passed, 1 skipped, 0 failed** (`4.44s`) | Combined `qa/backend_audit` + `backend/tests` (excluding live `e2e_documents_test.py`). 1 warning: expected `DecompressionBombWarning` inside M-1 pixel-bomb test. |
| **Frontend build (`npm --prefix frontend run build`)** | **Passed** (`4.83s`) | `dist`: `49` files, `3,662.3 KB` total (down from `90` files, `4,248.7 KB`); `10` `.woff2` files (`297.8 KB`); CSS `47.85 kB` / `9.10 kB` gzip (down from `110.67 kB` / `41.01 kB` gzip). `dist/theme-init.js` present; zero inline `<script>` in `dist/index.html`. |
| **Playwright (Chromium, Firefox, WebKit)** | **39 passed, 0 failed** (`59.9s`) | `05-citations-parser.spec.js`, `06-security-xss-and-back-audit.spec.js`, `07-safe-url.spec.js`. **0 serious/critical WCAG 2.2 AA violations** across all 18 browser × viewport × theme combinations. |
| **`npm --prefix frontend audit`** | **0 vulnerabilities** | After removing 2 unused `@fontsource-variable/geist*` packages (`189` packages audited). |
| **`pip-audit -r backend/requirements.txt`** | **1 CVE (unreachable, no fix)** | `pillow==13.0.0` (`CVE-2026-137940`). `pip index versions pillow` confirms `13.0.0` is the latest release on PyPI. |
| **`bandit -q -r backend/app`** | **0 High, 6 Medium, 6 Low** | All 6 Medium are previously triaged `B608` FPs (hardcoded SQL fragments, `%s` placeholders). `B110` dropped `6 → 2` (0 in `embeddings.py`; remaining 2: `documents/router.py:142` temp-file close and `documents/worker.py:67` heartbeat ping). Remaining 4 Low are hardened `git_loader.py` subprocess calls (`B404`/`B603`/`B607`). |
| **Live PostgreSQL + `pgvector` RLS & cascade deletes** | **Passed** | Verified on disposable Neon branch `audit-rls-verify` (`br-frosty-sea-bkycsol6`, PG 18): `init_schema()`, `FORCE RLS` across all 8 user-scoped tables, cascade deletes + `doc_id: null` (`M-6`), 12-thread `pg_advisory_xact_lock` atomic `max_docs=10` (`M-3`), quota consume + refund (`M-11`), and stale-only recovery leaving live heartbeats untouched (`H-7`). |
| **Live Neon Auth JWT (`H-2`)** | **Passed** | Throwaway user on `audit-rls-verify`: `alg=EdDSA`, `iss === origin` (`False` for `/neondb/auth`), `aud === origin` (`False` for `/neondb/auth`), `has sub/exp=True`, `verify_neon_jwt` **PASSED**. |

---

## Status of All 27 Findings

### Phase 1 — Security

| ID | Status | Commit | Test(s) | Evidence |
| --- | --- | --- | --- | --- |
| **H-1** | **Fixed** | `bffef3a` | `qa/tests/05-citations-parser.spec.js` | Replaced backtracking `CITATION_TOKEN_RE` in `frontend/src/lib/citations.js` with O(n) single-pass scanner (`MAX_CITATION_SCAN = 1024`). All 6 10 KB adversarial inputs finished in **`5–7 ms`** across Chromium/Firefox/WebKit (down from `>2,000 ms`). |
| **H-2** | **Fixed** | `085c38f` | `qa/backend_audit/test_auth_and_authz.py` (`test_jwt_missing_or_wrong_audience_rejected`, `test_jwt_only_eddsa_algorithm_accepted`) | Pinned `algorithms=["EdDSA"]`, enforced `issuer` and `audience` as `NEON_AUTH_BASE_URL` origin, required `["sub", "exp", "iss", "aud"]` in `backend/app/auth.py`. *(Verify one real staging Neon Auth JWT's `aud` claim before prod deploy.)* |
| **H-3** | **Fixed** | `441e46f` | `qa/backend_audit/test_rag_prompt_and_faults.py` | Added `backend/app/prompt_safety.py`: random per-request XML boundary tags, attribute-only escaping (code/doc body untouched), fixed refusal when `found=False`, and stripping of unverified inline citations across repo and document RAG/search/rerank. |
| **H-4** | **Fixed** | `04c1654` | `qa/backend_audit/test_auth_and_authz.py` (`test_shared_public_repo_only_job_starter_can_stop_and_stop_is_rate_limited`, `test_reindex_rate_limit_and_keeps_old_chunks_on_clone_failure`, `test_real_stop_repo_embed_job_rejects_non_owner`) | Tracked internal `repos.index_started_by` (never exposed in API JSON); non-owners get `403` on `/embed/stop` and `409` on `/reindex` (checked before quota); rate-limited `/embed/stop` (`6/min`) and `/reindex` (`3/min`); stopped `pipeline.py` from overwriting `index_status` on re-index before `save_repo_chunks` commits. |
| **H-6** | **Fixed** | `6771383` | `qa/backend_audit/test_security_headers.py` | Externalized inline theme script to `frontend/public/theme-init.js` (zero inline `<script>` in `dist/index.html`); added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, and **`Content-Security-Policy-Report-Only`** to `frontend/vercel.json` and FastAPI middleware (HSTS on HTTPS). |

### Phase 2 — Reliability & Abuse

| ID | Status | Commit | Test(s) | Evidence |
| --- | --- | --- | --- | --- |
| **H-5** | **Fixed** | `7e34a83` | `qa/backend_audit/test_api_and_functional.py::test_document_retry_rejects_ready_docs_and_rate_limits`, `test_rag_prompt_and_faults.py::test_doc_summary_caps_batches_meters_calls_and_reports_partial` | `/documents/{id}/retry` allows only `failed` or stalled docs (`409` otherwise), rate-limited `5/min` + daily `embeds_run` quota. Summary map batches capped by `MAX_SUMMARY_BATCHES` (default `3`), every extra map/reduce call metered via `consume_extra_call`, and **Partial summary** notice prepended when capped or stopped by quota. |
| **H-7** | **Fixed** | `133b0f5` | `qa/backend_audit/test_stale_jobs_and_heartbeats.py`, `backend/tests/test_fix7_db_setup.py` | Added `heartbeat_at TIMESTAMPTZ` to `repos` and `documents`, updated on state/batch writes plus 60s `_HeartbeatThread` pings; `lifespan` recovers only rows past `STALE_JOB_MINUTES` (`15`). Added stalled detection + **Retry**/**Resume** buttons in `DocumentSidebar.jsx` and `Sidebar.jsx`. |
| **M-3** | **Fixed** | `0ae5693` | `qa/backend_audit/test_api_and_functional.py::test_parallel_document_upload_is_non_blocking_capped_and_atomic` | Switched `upload_documents` to sync `def` (threadpool), capped files per request via `MAX_DOC_UPLOAD_FILES` (`10`), added `create_document_if_under_limit` using `pg_advisory_xact_lock` + conditional `INSERT ... SELECT`. *(Live multi-pod Postgres race test marked **Not tested**.)* |
| **M-11** | **Fixed** | `eb64262` | `qa/backend_audit/test_rag_prompt_and_faults.py::test_fault_injection_db_down_and_gemini_errors_no_raw_stack_traces` | Added RLS-scoped `refund_question_quota(user_id, count)` with exact-once guards on `RuntimeError`/timeout/5xx (never on client `ValueError`/`400`) in `/repos/{id}/search`, `/repos/{id}/ask`, and `/documents/ask` (refunds exact `consumed_units` including extra summary calls). |

### Phase 3 — Remaining Medium

| ID | Status | Commit | Test(s) | Evidence |
| --- | --- | --- | --- | --- |
| **M-1** | **Fixed** | `4d816a2` | `qa/backend_audit/test_ingestion_and_uploads.py::test_docx_zip_bomb_and_ratio_rejected`, `test_oversized_image_pixel_bomb_rejected` | DOCX archive capped at `50 MB` expanded, `50×` ratio, `2,000` entries; Pillow `Image.MAX_IMAGE_PIXELS = 25_000_000` + explicit header pixel check before decoding. |
| **M-2** | **Fixed** | `c0aba4b` | `qa/backend_audit/test_ingestion_and_uploads.py::test_encrypted_and_corrupt_pdfs_rejected_at_upload` | `_validate_pdf_structure` rejects corrupt, zero-page, and encrypted/password-protected PDFs at upload time with clear messages; matching guards in `extractor.py`; `worker.py` only forwards safe validation prefixes. |
| **M-4** | **Fixed** | `efc1f2e` | `qa/backend_audit/test_ingestion_and_uploads.py::test_parser_trailing_newline_does_not_add_extra_line` | Dropped single trailing EOF empty element after `split("\n")` in `backend/app/ingestion/parser.py`, fixing the `+1` line offset on trailing-newline files. *(Existing stored chunks need incremental re-index — see plan below.)* |
| **M-5** | **Fixed** | `eff95ce` | `qa/backend_audit/test_ingestion_and_uploads.py::test_enforce_repo_limits_counts_git_directory_and_preflights`, `backend/tests/test_fix8_git_loader_safety.py` | Counted `.git/` bytes toward `MAX_REPO_BYTES` (working-tree-only `MAX_REPO_FILES`); added GitHub API size preflight check and in-flight `Popen` byte monitoring with immediate kill/cleanup. |
| **M-6** | **Fixed** | `093572c` | `qa/backend_audit/test_api_and_functional.py::test_delete_document_handles_null_doc_id_and_filters_in_sql` | Added `_is_matching_doc_id` guard (survives `null`, `bool`, non-numeric values) and SQL `LIKE %s` pre-filtering in `delete_document_and_citations`. |
| **M-7** | **Fixed** | `f6fed49` | `qa/backend_audit/test_api_and_functional.py::test_full_documents_lifecycle_and_validation` | Changed `GET /documents/{doc_id}/file` `Content-Disposition` to `attachment`. Confirmed `DocumentViewer.jsx` uses only `/pages/{n}/image` (kept inline). |
| **M-8** | **Fixed** | `fd65795` | `qa/backend_audit/test_api_and_functional.py::test_health_and_db_endpoints`, `test_rag_prompt_and_faults.py::test_prod_hides_runtime_error_details_and_disables_docs` | Added `is_production()` / `public_error_detail()` and `create_app()`; `/docs`, `/redoc`, `/openapi.json` return `404` when `ENV=prod`/`production`; `/health/db` returns `{"status": "ok"}` (no DB/pgvector versions); generic error details in production. |
| **M-9** | **Fixed** | `ee0c3b8` | `qa/tests/07-safe-url.spec.js` | Added `safeGitHubUrl` (`https:`, `github.com`, no creds, non-root path) in `frontend/src/lib/safeUrl.js`; wired into `ChatPanel.jsx` and `CodeViewer.jsx` with `rel="noopener noreferrer"`. |
| **M-10** | **Fixed** | `8bb40ea` | `qa/tests/06-security-xss-and-back-audit.spec.js` | Darkened `.code-line-highlighted .code-line-number` to `var(--rf-primary-hover)` (`#065F46` light / `#4EDBA8` dark) and asserted `expect(serious).toEqual([])` after Shiki opacity settles. Passed **0 violations** on Chromium, Firefox, and WebKit (`1440`/`768`/`390` × light/dark). |

### Phase 4 — Low

| ID | Status | Commit | Test(s) | Evidence |
| --- | --- | --- | --- | --- |
| **L-1** | **Fixed** *(code)* | `a937395` | `qa/backend_audit/test_ingestion_and_uploads.py::test_git_loader_normalizes_url_case_and_shares_lock` | Normalized `owner`, `name`, and `canonical_url` to lowercase in `git_loader.py`. Added read-only `backend/scripts/audit_repo_hygiene.py`. *(DB/disk migration pending user approval — see dry run below.)* |
| **L-2** | **Fixed** | `54fda22` | `qa/backend_audit/test_ingestion_and_uploads.py::test_ingest_url_enforces_max_length` | Added `Field(..., max_length=300)` to `IngestRequest.url`. |
| **L-3** | **Fixed** *(helper)* | `d8401bb` | `qa/backend_audit/test_api_and_functional.py::test_orphan_repo_cleanup_defaults_to_dry_run` | Added `cleanup_orphan_repos(*, dry_run=True)` in `backend/app/schema.py` (never runs automatically in `unlink_user_repo`; uses atomic `NOT EXISTS` in SQL). *(Cleanup pending user approval — see dry run below.)* |
| **L-4** | **Fixed** | `dcfd1d0` | `qa/backend_audit/test_api_and_functional.py::test_full_repo_lifecycle_and_validation` | Added `embeds_run` to `get_daily_usage` and exposed `embeds_run` / `embeds_limit` in `/me`. |
| **L-5** | **Partly fixed** | `3141710` | `backend/tests/test_embedding_speedups.py`, `bandit` | Replaced all 7 silent `try/except/pass` blocks in `backend/app/embeddings.py` with structured `_logger.warning(...)` (`0` `B110` in `embeddings.py`). Two minor `B110` blocks remain in `documents/router.py:142` and `documents/worker.py:67`. |
| **L-6** | **Partly fixed** | `c3ff8c6` | `npm audit`, `pip index versions pillow`, `pip-audit` | Removed unused `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` (`0` npm vulns). Confirmed `pillow==13.0.0` is the latest release on PyPI; unreachable `CVE-2026-137940` has no upstream fix yet. |
| **L-7** | **Fixed** | `0f0c2ed` | `qa/backend_audit/test_rag_prompt_and_faults.py::test_eval_script_checks_unanswerable_and_line_bounds` | Added `--check-unanswerable` (`refusal_accuracy`) and `--repo-path` (`checked_citations`, `out_of_bounds_citations`, `line_bounds_ok`) to `backend/eval/run_eval.py`. |
| **L-8** | **Fixed** | `86d1cf1` | `qa/backend_audit/test_rag_prompt_and_faults.py::test_hindi_vs_marathi_fallback_and_summary_citation_metadata` | Distinguished Hindi vs Marathi not-found messages in `backend/app/documents/rag.py`; added `citations_total` and `citations_truncated` to summary responses. |
| **L-9** | **Fixed** | `34bb01e` | `npm --prefix frontend run build` | Switched `frontend/src/main.jsx` to Latin + Devanagari `@fontsource` subsets only (`90 → 49` dist files, `4,248.7 → 3,662.3 KB`, CSS gzip `41.01 → 9.10 KB`). *(Lighthouse mobile LCP not re-run in this pass.)* |

---

## New Optional Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENV` | *(unset / dev)* | Set to `production` (or `prod`) on Render to disable `/docs`, `/redoc`, `/openapi.json` and return generic error messages (M-8). |
| `MAX_SUMMARY_BATCHES` | `3` | Maximum map batches per full-document summary request (H-5). |
| `STALE_JOB_MINUTES` | `15` | Heartbeat age before startup recovery marks in-progress jobs paused/failed (H-7). |
| `MAX_DOC_UPLOAD_FILES` | `10` | Maximum files accepted per multipart `/documents/upload` request (M-3). |

---

## Additive Database Migrations (run automatically in `init_schema()` at startup)

All migrations are idempotent and non-destructive:
1. `ALTER TABLE repos ADD COLUMN IF NOT EXISTS index_started_by TEXT;` (H-4)
2. `ALTER TABLE repos ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;` (H-7)
3. `ALTER TABLE documents ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;` (H-7)

---

## Dry-Run Findings & Migration Plans (Awaiting Approval Before Touching Data)

### L-1 & L-3 Local Dry Run (`python backend/scripts/audit_repo_hygiene.py`)
- Local `E:\RepoFetch\repos` folders found (**8**): `Adityapawar96__Drishti-AI`, `bradtraversy__proshop-v2`, `expressjs__express`, `jarro2783__cxxopts`, `justdjango__django-ecommerce`, `lassiecoder__E-CommerceWebsite`, `pallets__itsdangerous`, `stleary__JSON-java`.
- Mixed-case folders (**3**, L-1): `Adityapawar96__Drishti-AI`, `lassiecoder__E-CommerceWebsite`, `stleary__JSON-java`.
- Case collisions (**0**).
- Database rows were **not** queried or modified (run `python backend/scripts/audit_repo_hygiene.py --check-db` against staging/approved DB first to list any `LOWER(url)` duplicates or 0-user orphan rows).

### Execution Log (Approved 2026-12-28)
- **Neon prod additive schema (`init_schema()`):** Applied cleanly (`repos.index_started_by`, `repos.heartbeat_at`, `documents.heartbeat_at`).
- **`L-1` (case normalization):** `--check-db` confirmed `0` duplicate `LOWER(url)` groups. Updated **6** mixed-case DB rows (`15`, `17`, `18`, `19`, `22`, `23`) to lowercase (`url`, `owner`, `name`) and renamed `Adityapawar96__Drishti-AI` → `adityapawar96__drishti-ai`.
- **`L-3` (orphan cleanup):** `--check-db` confirmed `0` orphan DB rows. Removed all **7** unreferenced local disk folders from `E:\RepoFetch\repos` (`bradtraversy__proshop-v2`, `expressjs__express`, `jarro2783__cxxopts`, `justdjango__django-ecommerce`, `lassiecoder__E-CommerceWebsite`, `pallets__itsdangerous`, `stleary__JSON-java`).
- **`M-4` re-index attempt on `repo 15` (`adityapawar96/drishti-ai`):** GitHub API compressed size is `101.9 MB`, so `.git/` + working tree exceeded `MAX_REPO_SIZE_MB=200`. `M-5` safely aborted & cleaned up the clone, and `H-4` preserved `repo 15` untouched (`563/563`, `ready`). Re-index `repo 15` later with a temporary `MAX_REPO_SIZE_MB=300` (if desired) to clear its `56/563` EOF `+1` line offsets.
- **Disposable staging branch left for deletion approval:** `audit-rls-verify` (`br-frosty-sea-bkycsol6`) on project `frosty-rice-41450596`. Confirm to delete it.

### Plans
- **M-4 (stored line numbers):** Do **not** blindly subtract 1 in SQL (`content_hash` includes `end_line`). After deploying the M-4 fix, trigger incremental `POST /repos/{id}/reindex` one repo at a time; unchanged non-EOF chunks keep their IDs and embeddings, while EOF chunks update cleanly.
- **L-1 (duplicate mixed-case repos):** After running `--check-db`, merge duplicate `LOWER(url)` rows in a transaction by keeping the lowest/most-complete `repo_id`, repointing `user_repos` (`ON CONFLICT DO NOTHING`) and `chat_messages`, deleting the duplicate row, and renaming matching mixed-case folders on disk to lowercase.
- **L-3 (orphan repos & disk folders):** Review `cleanup_orphan_repos(dry_run=True)` output first; only after explicit approval, run `cleanup_orphan_repos(dry_run=False)` and delete confirmed orphan local `repos/` folders.

---

## Deploy Order & Rollback Steps

### Deploy Order (once approved)
1. **Staging check first:**
   - Capture one real Neon Auth JWT and confirm its `aud` claim equals the `NEON_AUTH_BASE_URL` origin (H-2).
   - Run `pytest` RLS/cascade checks against a disposable Postgres + `pgvector` DB.
2. **Backend (Render):**
   - Set `ENV=production` (and any optional overrides above).
   - Deploy `fix/audit` backend — `lifespan` runs additive `init_schema()` migrations automatically and recovers only stale jobs.
3. **Frontend (Vercel):**
   - Deploy `fix/audit` frontend (`frontend/vercel.json` serves `Content-Security-Policy-Report-Only`, security headers, and `/theme-init.js`).
4. **Post-deploy monitoring:**
   - Watch browser DevTools for any CSP Report-Only violations (Neon Auth, Shiki, document page `blob:` previews) before promoting CSP from `-Report-Only` to enforcing `Content-Security-Policy`.
   - Gradually re-index saved repos for M-4 line counts.

### Rollback Steps
- **Frontend:** Redeploy previous Vercel deployment (or revert `fix/audit` merge); no client storage schema changes were made.
- **Backend:** Redeploy previous Render image/commit. All 3 new DB columns (`repos.index_started_by`, `repos.heartbeat_at`, `documents.heartbeat_at`) are nullable and additive, so older code ignores them safely without requiring destructive `DROP COLUMN` rollbacks.
- **CSP:** Remove or revert `Content-Security-Policy-Report-Only` in `frontend/vercel.json` (while in Report-Only mode it cannot block app functionality).
