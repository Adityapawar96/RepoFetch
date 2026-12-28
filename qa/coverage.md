# RepoFetch — Test Coverage Matrix

**Date:** 2026-12-28 · **Commit:** `05c5feb` · Every row reflects only tests actually executed (never marked Pass unless run).

## 1. Backend Code Coverage (`pytest --cov=app`, combined `qa/backend_audit` + `backend/tests`)

| Metric | Value |
| --- | --- |
| **Tests executed** | `125 passed, 1 skipped, 0 failed` (`5.08s`; symlink test skipped due to Windows privilege) |
| **Total statements** | `3,448` (`1,499` missed → **57%** covered) |

| Module | Stmts | Miss | Cover |
| --- | ---: | ---: | ---: |
| `backend/app/auth.py` | 43 | 2 | **95%** |
| `backend/app/documents/chunker.py` | 157 | 13 | **92%** |
| `backend/app/embedding_limiter.py` | 195 | 16 | **92%** |
| `backend/app/config.py` | 79 | 12 | **85%** |
| `backend/app/documents/validation.py` | 83 | 14 | **83%** |
| `backend/app/main.py` | 226 | 43 | **81%** |
| `backend/app/ingestion/file_rules.py` | 93 | 18 | **81%** |
| `backend/app/ingestion/git_loader.py` | 93 | 18 | **81%** |
| `backend/app/documents/router.py` | 176 | 36 | **80%** |
| `backend/app/ingestion/file_filter.py` | 81 | 18 | **78%** |
| `backend/app/rag.py` | 65 | 19 | **71%** |
| `backend/app/documents/rag.py` | 147 | 48 | **67%** |
| `backend/app/reranker.py` | 48 | 17 | **65%** |
| `backend/app/ingestion/parser.py` | 425 | 198 | **53%** |
| `backend/app/db.py` | 39 | 20 | **49%** |
| `backend/app/documents/extractor.py` | 290 | 158 | **46%** |
| `backend/app/embeddings.py` | 323 | 190 | **41%** |
| `backend/app/documents/search.py` | 96 | 59 | **39%** |
| `backend/app/schema.py` | 300 | 196 | **35%** |
| `backend/app/documents/storage.py` | 50 | 33 | **34%** |
| `backend/app/ingestion/pipeline.py` | 23 | 16 | **30%** |
| `backend/app/search.py` | 62 | 51 | **18%** |
| `backend/app/documents/schema.py` | 167 | 138 | **17%** |
| `backend/app/documents/worker.py` | 158 | 137 | **13%** |
| `backend/app/assign_legacy_repos.py` | 29 | 29 | **0%** |

*(Low coverage in `schema.py`, `documents/schema.py`, `search.py`, `documents/search.py`, and `documents/worker.py` is expected because no live PostgreSQL/`pgvector` staging instance is installed.)*

---

## 2. Case-by-Case Coverage Matrix

### Phase 1 — Functional, API & Integration
| Case | Status | Evidence |
| --- | --- | --- |
| All 27 FastAPI endpoints respond with expected codes (valid/invalid/missing/oversized/wrong type/404) | **Pass** | `test_api_and_functional.py`, `test_auth_and_authz.py` |
| Full repo lifecycle (ingest → embed → status → stop → reindex → chunks → search → ask → messages → delete) | **Pass** | `test_full_repo_lifecycle_and_validation` |
| Full documents lifecycle (upload → detail → page → image → file → ask → messages → delete) | **Pass** | `test_full_documents_lifecycle_and_validation` |
| Delete cascades blobs/pages (mocked store) & repo unlink isolation | **Pass** | `test_full_documents_lifecycle_and_validation`, `test_full_repo_lifecycle_and_validation` |
| Null `doc_id` citation scrubbing during document delete | **Fail** (M-6) | `test_delete_document_with_null_doc_id_citation_raises_typeerror` (`500 TypeError`) |
| Live PostgreSQL `ON DELETE CASCADE` & `FORCE RLS` execution | **Not tested** | No local `pgvector` Postgres / Docker installed; reviewed statically |
| Mid-job server restart recovery (stuck statuses) | **Fail** (H-7) | Static/code review: daemon threads & in-memory job maps drop on restart; no UI retry for stuck docs |

### Phase 2 — Security (OWASP Top 10 / API Top 10 / LLM Top 10)
| Case | Status | Evidence |
| --- | --- | --- |
| Unauthenticated requests rejected (`401`) on all 25 protected endpoints | **Pass** | `test_unauthenticated_rejected_on_all_protected_endpoints` |
| JWT attacks: missing scheme, Basic, empty, malformed, expired, wrong sig, wrong `iss`, `alg=none`, HS256 confusion, missing/blank `sub`, missing `exp`/`iss` | **Pass** | `test_jwt_attacks_rejected` |
| JWT `aud` claim verification & narrow `algorithms` | **Fail** (H-2) | `verify_aud: False` accepts wrong audience; ES256/RS256 accepted |
| Cross-user IDOR on all repo, chunk, message, document, page, image, file, and mixed `doc_ids` endpoints | **Pass** | `test_idor_user_a_cannot_access_user_b_repos`, `..._documents` (`404`) |
| Cross-user disruption on shared public repo (`/embed/stop`, `/reindex`) | **Fail** (H-4) | `test_shared_public_repo_allows_cross_user_stop_and_reindex_disruption` |
| Malicious GitHub URLs (20 payloads: `file://`, SSH, SSRF, flags, `..`, query/fragment, creds) | **Pass** | `test_malicious_github_urls_rejected` |
| Path traversal in `_read_disk_context` & filename sanitization | **Pass** | `test_read_disk_context_blocks_path_traversal`, `test_upload_validation_blocks_fake_mime_and_traversal_names` |
| Symlink escape skipping | **Not tested** | Windows OS refused unprivileged symlink creation (`SKIPPED`) |
| `.git/` excluded from `MAX_REPO_BYTES` & post-clone limit enforcement | **Fail** (M-5) | `test_enforce_repo_limits_ignores_git_directory` |
| Secret file skipping (`.env`, `id_rsa`, `.pem`, `.agents/`) & `.env.example` allowed | **Pass** | `test_file_filter_skips_secrets_and_allows_env_example` |
| Fake MIME types & disguised ZIP rejected | **Pass** | `test_upload_validation_blocks_fake_mime_and_traversal_names` |
| DOCX zip bomb uncompressed-size cap | **Fail** (M-1) | `test_docx_zip_bomb_has_no_uncompressed_size_check` |
| Encrypted / corrupt PDF handling at upload | **Fail** (M-2) | `test_encrypted_and_corrupt_pdfs_pass_upload_and_fail_late` |
| Prompt XML tag escaping (`<chunk>`, `<page>`, `<candidate>`) | **Fail** (H-3) | `test_xml_context_delimiter_breakout_is_not_escaped` |
| Repo RAG strips hallucinated `chunk_id`s & forces `IDK_ANSWER` | **Pass** | `test_repo_rag_strips_hallucinated_chunk_ids_and_forces_idk_on_false` |
| Doc RAG forces safe fallback when `found=False` | **Fail** (H-3) | `test_doc_rag_returns_unfiltered_model_text_when_found_false` |
| Live LLM prompt injection resistance against real Gemini | **Not tested** | Avoided third-party paid/live LLM calls in audit pass |
| Parallel repo quota enforcement (atomic) & per-user quota isolation | **Pass** | `test_parallel_repo_quota_enforced_atomically`, `test_user_a_quota_isolated_from_user_b` |
| Parallel upload `max_docs` atomicity (multi-worker TOCTOU) & async loop blocking | **Fail** (M-3) | Single-worker serialized at 10; SQL check itself is non-atomic |
| Document `/retry` rate/status gate & summary amplification | **Fail** (H-5) | 12/12 retries spawned on `ready` doc; ≥3 LLM calls per summary |
| Citation regex ReDoS (`frontend/src/lib/citations.js`) | **Fail** (H-1) | 3/4 adversarial payloads timed out `>2,000 ms` |
| XSS in repo names, paths, code, markdown, docs & JWT storage | **Pass** | `06-security-xss-and-back-audit.spec.js` (Chromium/Firefox/WebKit) |
| Frontend `href` scheme guard on repo URLs | **Fail** (M-9) | `ChatPanel.jsx:579`, `CodeViewer.jsx:284` lack scheme check |
| Security headers (`vercel.json` / FastAPI) & error/version leaks (`/health/db`) | **Fail** (H-6, M-8) | Missing CSP/HSTS/XFO/Referrer-Policy; version & `RuntimeError` leaks |
| CORS rejects unlisted origins | **Pass** | `test_cors_rejects_unlisted_origin` |
| `npm audit` (frontend, 260 deps) | **Pass** | `0` vulnerabilities |
| `pip-audit` (backend `requirements.txt`) | **Fail** (L-6) | `1` CVE in `pillow==13.0.0` (not reachable; no upstream fix yet) |
| `bandit` SAST | **Pass** (triaged) | `0` High; 6 Medium `B608` false positives; 6 real Low `B110` |
| `semgrep` & `gitleaks` | **Not tested** | Binaries not installed; used `bandit` + custom git/dist secret regex scan (0 real secrets) |

### Phase 3 — RAG Quality
| Case | Status | Evidence |
| --- | --- | --- |
| Saved `proshop-v2` & `drishti` retrieval metrics audited | **Pass** | `qa/results/rag-audit.json` (`hybrid_rerank` Hit@1 `1.00`, MRR `1.00`) |
| Citation line bounds against local `proshop-v2` clone (`420` citations) | **Fail** (M-4) | `85/420` off by exactly `+1` line (`split("\n")` trailing EOF newline) |
| Offline EN/HI/MR chunking, Devanagari tsquery & summary detection | **Pass** | `audit_rag_eval.py` (`token_overlap_match: true` for all 3 languages) |
| Live RAG answer faithfulness & unanswerable refusal scoring | **Not tested** | Mocked/offline only; `run_eval.py` skips `NONE` items |

### Phase 4 — UI, UX & Accessibility
| Case | Status | Evidence |
| --- | --- | --- |
| Cross-browser overflow (`1440x900`, `768x1024`, `390x844` × light/dark × Chromium/Firefox/WebKit) | **Pass** | `06-security-xss-and-back-audit.spec.js` (`27/27 passed`) |
| Mobile Back button LIFO close stack (`ConfirmDialog` → `UserMenu` → `Sidebar` → `CodeViewer`) | **Pass** | Passed on Chromium, Firefox, and WebKit |
| Empty, loading & error states rendered | **Pass** | `06-security-xss-and-back-audit.spec.js` |
| WCAG 2.2 AA (`axe-core`) dark mode, tablet & mobile (all 3 browsers) | **Pass** | `0` serious/critical violations |
| WCAG 2.2 AA (`axe-core`) `1440x900` light mode with CodeViewer open | **Fail** (M-10) | `10` `.code-line-highlighted .code-line-number` nodes at `4.47:1` |

### Phase 5 — Performance & Reliability
| Case | Status | Evidence |
| --- | --- | --- |
| Local mocked Uvicorn load test (`1`, `10`, `50` concurrent users) | **Pass** | `0%` errors, p95 `3.48 / 19.9 / 21.37 ms`, RSS `140.7→176.6 MB` |
| Lighthouse on `frontend/dist` production build | **Pass** | Desktop `94/100/96/82` (`LCP 1.2s`), Mobile `87/100/96/82` (`LCP 3.5s`, `CLS 0`) |
| Fault injection: DB down, Gemini 429/500/timeout (no tracebacks) | **Pass** | `test_fault_injection_db_down_and_gemini_errors_no_raw_stack_traces` |
| Fault injection: quota refund on server-side LLM failure | **Fail** (M-11) | Quota remains incremented after `RuntimeError`/`TimeoutError`/`429` |
| Fault injection: live Neon disconnect & Render restart mid-job | **Not tested** | No local Postgres/staging server |
