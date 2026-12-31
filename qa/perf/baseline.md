# RepoFetch Performance Baseline (Phase 1)

- **Baseline commit:** `6a4ae68` (`main`, measured in a clean detached worktree — zero code modifications)
- **Active branch:** `perf/speed` (contains already-uncommitted DB-pool / 1-RTT / frontend-cache edits from the prior turn; listed separately below for transparency)
- **Date / environment:** 2026-12-31, Windows local machine (Node `v24.15.0`, Python `3.14` venv, Chromium headless via Playwright, Neon Postgres remote region over WAN, Gemini `gemini-3.5-flash-lite`)
- **Methodology:** 5 runs per test (median and worst case / max; p50/p95 for load and frame tests). Cold vs warm reported separately. Zero DB writes or mutations performed; Gemini calls capped at 3 repo queries, 2 document queries, and 2 tiny synthetic OCR pages.
- **Note on WAN latency:** This local machine sits ~320–420 ms RTT from Neon Postgres and Neon Auth. On Render (when deployed in-region with Neon), per-RTT cost drops sharply, while TCP/TLS handshake, extra sequential calls, LLM calls, bundle/font load, and DOM/Shiki rendering remain real bottlenecks.

---

## 1. Starting Leads Verification

| Earlier Audit Lead | Measured on `6a4ae68` | Status |
| --- | --- | --- |
| Mobile LCP ~3.5 s | **3,436 ms median / 3,522 ms max** | **Confirmed** |
| Main bundle ~838 KB | Entry JS is **229.0 KB raw (71.6 KB gzip)** + entry CSS **77.7 KB raw (14.2 KB gzip)**; `WorkspaceApp` lazy chunk is **474.3 KB raw (146.6 KB gzip)** | **Outdated** (already code-split; total workspace + lazy chunks exceed 838 KB) |
| ~4 MB built assets incl. many fonts | **6,459.2 KB raw (1,912.0 KB gzip) across 258 files** (JS: 244 files / 6,228 KB raw; CSS: 77.7 KB; 10 `.woff2` fonts: 304.9 KB raw) | **Outdated** (larger due to lazy Shiki grammars & Mermaid; fonts are 304.9 KB) |

---

## 2. Frontend Baseline (`6a4ae68`, `vite preview` + Lighthouse 5×)

### Lighthouse (5 runs each)

| Form | Perf (med / min) | FCP (med / max) | LCP (med / max) | TBT (med / max) | CLS (med / max) | Speed Index (med / max) | Transfer | Reqs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Desktop** (1440×900) | **95 / 93** | 697 / 727 ms | **854 / 986 ms** | 155 / 179 ms | 0.0015 / 0.0015 | 1,225 / 1,335 ms | 354 KB | 19 |
| **Mobile** (390×844, 4× CPU) | **65 / 61** | 2,869 / 3,037 ms | **3,436 / 3,522 ms** | **1,090 / 1,214 ms** | 0.0035 / 0.0035 | 3,685 / 3,869 ms | 354 KB | 19 |

- **LCP element:** `<h1 data-reveal="shown" ... style="--rf-reveal-delay: 80ms;">` (text node delayed by reveal animation + font swap).
- **Render-blocking resources (mobile):**
  - `/theme-init.js` (376 B raw / 645 B transfer): **331 ms wasted** (blocking external `<script>` in `<head>`).
  - `/assets/index-u8dSKJnY.css` (77.7 KB raw / 14.5 KB transfer): **181 ms wasted**.
- **Unused JS (mobile):**
  - `AuthGate-Bhhxy3Sq.js`: 49.5 KB gzip (**29.5 KB unused**) — fetched & parsed 1,200 ms after landing paint (`@neon/auth` + `better-auth` + `zod`), driving the **1,090 ms mobile TBT** spike!
  - `index-C63HEMDv.js`: 71.6 KB gzip (**31.2 KB unused**).
- **Unused CSS:** `0 B` flagged.

### Bundle Breakdown by Asset Type & Largest Chunks (`frontend/dist`)

| Extension / Chunk | Files | Raw KB | Gzip KB | Notes |
| --- | ---: | ---: | ---: | --- |
| `.js` total | 244 | 6,228.2 | 1,636.8 | Mostly lazy Shiki grammars + Mermaid |
| `.woff2` fonts (10 files) | 10 | 304.9 | 304.3 | Inter 400–700 (95 KB), JetBrains Mono 400–600 (62 KB), Noto Sans Devanagari 400–600 (147 KB) |
| `.css` (`index-*.css`) | 1 | 77.7 | 14.2 | Entry stylesheet |
| `.png` / `.html` / `.svg` | 3 | 3.4 | 2.6 | Favicon, apple-touch-icon, `index.html` |
| **Total `dist/`** | **258** | **6,459.2** | **1,912.0** | — |
| `cpp-*.js` (Shiki lazy) | 1 | 798.1 | 55.7 | Largest single chunk (only loaded for C/C++) |
| `WorkspaceApp-*.js` (lazy) | 1 | 474.3 | 146.6 | Bundles Chat, Docs, CodeViewer + Shiki core + Dialogs together |
| `index-*.js` (mermaid chunk) | 1 | 304.5 | 113.0 | Lazy Mermaid core |
| `index-*.js` (entry) | 1 | 229.0 | 71.6 | React + router-less App shell |
| `typescript/jsx/tsx/js-*.js` | 4 | 709.2 | 65.7 | Lazy Shiki grammars (~171–181 KB raw each) |
| `AuthGate-*.js` (lazy) | 1 | 163.7 | 49.5 | `@neon/auth` + `better-auth` + `zod` (fires at 1.2 s on landing!) |
| `LandingPage-*.js` (lazy) | 1 | 49.0 | 12.0 | Lazy-loaded even though it's the `/` LCP screen |

### Fonts Loaded on Landing Page (English Visitor)

| Font | Transfer Size | Why Loaded |
| --- | ---: | --- |
| `inter-latin-400/500/600/700` (4 files) | 96.5 KB | Used on landing (static weights instead of variable font) |
| `jetbrains-mono-latin-400/500` (2 files) | 41.9 KB | Used in landing code demo |
| `noto-sans-devanagari-500` (1 file) | **50.4 KB** | Triggered on English landing page by Devanagari character sample |
| **Total fonts on landing** | **188.8 KB** | **No `<link rel="preload">` hints; download starts at t = 373–429 ms** |

---

## 3. Network, Waterfall, Compression & Caching (`6a4ae68`)

### Landing Waterfall (Playwright, 5× Cold vs Warm on `vite preview`)

- **Cold navigation:** DNS **0 ms** (localhost), TTFB **3.9 ms** med, load event **92.7 ms** med, **14 resources**.
  - **Hop 1 (`t = 11.6 ms`):** `/theme-init.js` (blocking), `index.js` (71.9 KB gz), `index.css` (14.5 KB gz).
  - **Hop 2 (`t = 49.7 ms`):** `LandingPage.js` (12.3 KB gz) + `GitHubMark`, `safeUrl`, `utils` discovered only after entry JS executes.
  - **Hop 3 (`t = 373–429 ms`):** 6 Latin fonts + 50.4 KB Devanagari font discovered only after `LandingPage` renders.
- **Warm reload (`vite preview`):** load event **33.3 ms** med, **0 of 14 resources cached** (`Cache-Control: no-cache` on preview server).
- **Production `frontend/vercel.json`:** No explicit `Cache-Control: public, max-age=31536000, immutable` rule for `/assets/(.*)`.
- **Authenticated Workspace Boot (Playwright):**
  1. `GET /neondb/auth/get-session` (`t = 0 ms`)
  2. `GET /neondb/auth/token` (`t = +622 ms`, sequential after session resolves; **1** call on boot, not duplicated)
  3. `GET /me` (`t = +629 ms`, parallel)
  4. `GET /repos` (`t = +633 ms`, parallel)

### External Auth Network (`NEON_AUTH_JWKS`, 5× fresh TLS sockets)

| DNS (med / max) | TCP (med / max) | TLS (med / max) | TTFB (med / max) | Download (med / max) | Total (med / max) | Size / Headers |
| ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 74.6 / 145.2 ms | 341.4 / 367.5 ms | 419.3 / 439.6 ms | 913.1 / 1,323.0 ms | 0.06 / 0.10 ms | **1,762.5 / 2,150.5 ms** | 149 B, `cache-control: ""`, `encoding: none` |

*(Cached in-process by `PyJWKClient(lifespan=300)` after first fetch, so warm JWT verify is <1 ms; cold start / every 5 min refresh pays ~1.8 s.)*

### FastAPI Compression

- **`content-encoding: none`** on **every** API endpoint (`GZipMiddleware` is not installed):
  - `GET /repos`: **39,151 B** uncompressed
  - `GET /repos/{id}/messages`: **30,818 B** uncompressed
  - `GET /documents/chat/messages`: **17,491 B** uncompressed
  - `GET /repos/{id}/chunks`: **9,920 B** uncompressed

---

## 4. Backend Baseline (`6a4ae68` vs Uncommitted Working Tree)

- **Server cold start (`uvicorn app.main:app` → `GET /health` 200, 5 fresh processes):**
  - Runs: `21,546`, `19,913`, `21,366`, `19,015`, `20,336 ms`
  - **Median: 20,336 ms (20.3 s) | Worst: 21,546 ms (21.5 s)**
  - Cause: `lifespan()` runs `ensure_pgvector_extension()`, `init_schema()`, `init_documents_schema()`, `recover_stale_repo_jobs()`, and `recover_stale_document_jobs()` over **4 sequential unpooled direct DDL connections** before Uvicorn serves `/health`.
- **`async def` blocking audit:** Only `lifespan` and `add_security_headers` are `async def` (all API routes are sync `def` in AnyIO's threadpool). However, `lifespan()` runs blocking psycopg DDL directly on the event loop before startup completes.
- **Per-endpoint timings (local FastAPI → real Neon Postgres, read-only, 1 cold + 5 warm runs):**

| Endpoint | `6a4ae68` Cold | `6a4ae68` Warm Med / Max | Uncommitted `perf/speed` WT Warm Med / Max | Payload |
| --- | ---: | ---: | ---: | ---: |
| `GET /health` | 3.0 ms | 1.5 / 1.8 ms | 3.7 / 4.8 ms | 38 B |
| `GET /health/db` | 3,612 ms | **3,882 / 4,012 ms** | **1,339 / 1,434 ms** (2 SELECTs + COMMIT) | 15 B |
| `GET /me` | 4,187 ms | **4,709 / 4,818 ms** | 391 / 775 ms | 206 B |
| `GET /repos` | 4,912 ms | **4,407 / 5,529 ms** | **719 / 819 ms** (uncompressed 39 KB) | 39,151 B |
| `GET /repos/{id}/messages` | 10,641 ms | **12,415 / 13,316 ms** | **714 / 918 ms** (uncompressed 31 KB) | 30,818 B |
| `GET /repos/{id}/chunks/{cid}` | 10,812 ms | **12,364 / 12,586 ms** | **1,455 / 2,052 ms** (2nd RTT neighbor fallback) | 4,623 B |
| `GET /repos/{id}/overview` | 9,668 ms | **10,079 / 11,694 ms** | 410 / 664 ms | 3,064 B |
| `GET /repos/{id}/status` | 11,517 ms | **11,466 / 11,681 ms** | 359 / 379 ms | 239 B |
| `GET /repos/{id}/chunks` | 10,072 ms | **11,360 / 12,295 ms** | 349 / 410 ms | 9,920 B |
| `GET /documents` | 3,930 ms | **4,158 / 4,730 ms** | 410 / 435 ms | 1,982 B |
| `GET /documents/chat/messages` | 5,178 ms | **5,017 / 5,326 ms** | **721 / 814 ms** (uncompressed 17 KB) | 17,491 B |
| `GET /documents/{id}` | 9,020 ms | **7,655 / 9,178 ms** | 354 / 413 ms | 3,820 B |
| `GET /documents/{id}/pages/{p}` | 7,541 ms | **8,566 / 9,422 ms** | 385 / 1,105 ms | 279 B |
| `GET /documents/{id}/pages/{p}/image` | 9,658 ms | **8,627 / 10,332 ms** | **1,448 / 1,537 ms** (65 KB PNG transfer) | 65,326 B |

*(Note: Running all 84 sequential GETs on unmodified `6a4ae68` timed out past 600 s; the table above was collected across 3 parallel endpoint groups. Uncommitted WT completed all 84 calls in 67 s.)*

### Mocked Local Load Test (`6a4ae68`, FastAPI overhead only — no DB/LLM)

| Concurrent Users | Requests | RPS | Errors | p50 | p95 | Max | RSS Before → After |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 25 | 114.9 | 0 | 2.17 ms | 2.98 ms | 14.56 ms | 132.5 → 133.7 MB |
| 10 | 150 | 209.9 | 0 | 13.45 ms | 16.97 ms | 40.64 ms | 133.7 → 142.1 MB |
| 50 | 400 | 138.0 | 0 | 8.05 ms | 26.74 ms | 59.19 ms | 142.1 → 169.1 MB |

FastAPI itself easily clears p95 < 27 ms at 50 concurrent users. Real-world concurrency saturation comes strictly from blocking AnyIO's default 40-thread pool on slow unpooled Neon connections.

---

## 5. Question Pipeline Breakdown (`6a4ae68`, Real Timing)

Repo target: `repo_id=18` (`repofetch`, 666 chunks). Model: `gemini-3.5-flash-lite`.

| Stage | Repo Med / Max | Doc Med / Max | Runs | Notes |
| --- | ---: | ---: | ---: | --- |
| Auth (JWKS cold / warm) | 1,762 ms / <1 ms | same | 5 | Cached 300 s |
| Query embedding (`embed_query`) | **1,753 / 1,760 ms** | (inside vector) | 3 | Gemini API; creates fresh `genai.Client()` |
| `hybrid_search` (incl. embed) | **10,414 / 10,754 ms** | — | 3 | ~8.7 s is sequential unpooled DB vector (3 queries!) + keyword |
| `vector_search` (incl. embed) | — | **6,433 / 6,433 ms** | 2 | Unpooled DB + embed |
| `keyword_search` (DB only) | **3,751 / 4,194 ms** | **4,284 / 4,926 ms** | 5 | Separate unpooled DB connection |
| Reranking (Gemini LLM call) | **3,512 / 5,715 ms** | **4,967 / 4,967 ms** | 3 / 2 | Separate `genai.Client()`; **improves `proshop` Hit@1 0.857 → 1.000** |
| Answer generation (Gemini LLM) | **3,601 / 8,288 ms** | **3,802 / 3,802 ms** | 3 / 2 | Separate `genai.Client()` |
| Citation verification (Python) | 0.24 / 0.71 ms | 1.05 / 1.05 ms | 3 / 2 | Negligible |
| Single RLS DB call (est. for save) | **3,607 / 4,163 ms** | same | 5 | Times 4–5 calls per `POST /ask` (~15–18 s wasted!) |

- **Estimated end-to-end `POST /repos/{id}/ask` on `6a4ae68`:** **~38–46 s** (**~26 s** pure unpooled DB roundtrips, **~9–16 s** Gemini API calls).
- **Existing retrieval quality baseline (`backend/eval/results_proshop_*.json`, 28 questions):**
  - `vector_v2`: Hit@1 `0.8929`, Hit@3 `0.9286`, Hit@5 `0.9643`, MRR `0.9137`
  - `hybrid_v3`: Hit@1 `0.8571`, Hit@3 `0.9643`, Hit@5 `0.9643`, MRR `0.8988`
  - `hybrid_rerank`: Hit@1 **`1.0000`**, Hit@3 **`1.0000`**, Hit@5 **`1.0000`**, MRR **`1.0000`**
- **Code inspection finding:** **9 separate `genai.Client(api_key=...)` calls** across `embeddings.py`, `overview.py`, `rag.py`, `reranker.py`, `extractor.py`, `documents/rag.py` (×2), `documents/search.py`, and `documents/worker.py` (fresh HTTP client/TLS setup on every single call).

---

## 6. Indexing & Uploads Breakdown (`6a4ae68`, Local Only — 0 DB Writes)

Target repo: `e:\RepoFetch` (**163 files, 1,141 chunks**).

| Stage | Median | Max | Notes |
| --- | ---: | ---: | --- |
| Local shallow `git clone --depth 1` | 3,811 ms | 3,982 ms | Real GitHub clone adds network time |
| `scan_repository` | 443 ms | 3,866 ms | Cold FS cache hit 3.9 s on run #1 |
| `tree_sitter_parse` (163 files) | 860 ms | 872 ms | CPU-bound, ~5.3 ms/file |
| Synthetic 5-page PDF extract | 11.3 ms | 27.8 ms | Text-layer PDF (no OCR) |
| Synthetic DOCX extract | 53.1 ms | 58.5 ms | — |
| Synthetic TXT extract | 0.18 ms | 0.34 ms | — |
| Chunk 5 pages | 0.39 ms | 0.46 ms | — |
| **Gemini Vision OCR (per page)** | **2,850–3,876 ms** | 3,876 ms | 2 real calls on synthetic PNG; runs with `OCR_CONCURRENCY=3` |
| **Free-tier embedding limit wait** | **≥ 12 min** for 1,141 chunks | **Blocked at 1,000/day** | `EMBED_RPM=100`, `EMBED_TPM=30,000`, `EMBED_RPD=1,000`, batch 20 texts — pure free-tier cap |

---

## 7. Database Audit (`EXPLAIN (ANALYZE, BUFFERS)`, 5× Warm Runs)

### Table & Index Sizes

- `code_chunks`: **72 MB** (23,326 live rows, 951 dead), `idx_code_chunks_search_gin` **12 MB**, `idx_code_chunks_repo_hash` **3.3 MB**, `code_chunks_pkey` **584 KB**, `idx_code_chunks_repo_file` **552 KB**, `idx_code_chunks_repo_id` **248 KB**
- `document_blobs`: **11 MB** (38 rows; `page_image` avg 184 KB, `original` avg 944 KB)
- `document_chunks`: **1.9 MB** (142 rows), `idx_document_chunks_search_gin` **592 KB**
- `repos`: 120 KB (7 rows, 28,620 `seq_scan` — tiny, expected for 7 rows)

### Query Execution Times (inside Postgres)

| Query | Exec Med | Exec Max (cold buffer) | Shared Hits | Top Node / Issue |
| --- | ---: | ---: | ---: | --- |
| `list_user_repos` (7 repos incl. `metrolist`) | 5.60 ms | 5.80 ms | 1,096 | `Incremental Sort` + `LATERAL` sample files |
| `vector_scan` (`metrolist`, 21,078 chunks, 300 embedded) | 7.03 ms | **502.62 ms** | 5,107 | **Filters out 20,778 NULL-embedding rows!** |
| `count_embeddings` (`metrolist`) | 7.82 ms | 7.86 ms | 3,305 | Runs on every `vector_search()` unnecessarily |
| `vector_scan` (`cropscan`, 527 chunks) | 2.88 ms | 127.07 ms | 3,343 | Cold LFC miss |
| `fts_scan` (`metrolist`) | **38.84 ms** | **1,183.29 ms** | **28,377** | `ts_rank_cd` reads heap/TOAST across many matches |
| `fts_scan` (`cropscan`) | 1.19 ms | 20.76 ms | 838 | OK |
| `get_repo_status` (`metrolist`) | 10.05 ms | 10.14 ms | 3,310 | Counts all rows in `code_chunks` |
| `get_overview_chunks` (`metrolist`) | **37.44 ms** | 39.65 ms | 5,120 | Full `DISTINCT ON (file_path)` sort |
| `doc_vector_scan` / `doc_fts_scan` | 0.52 / 0.47 ms | 17.4 / 14.5 ms | 444 / 391 | Fast (small dataset) |

---

## 8. Perceived Speed, Rerenders & Stress Tests (`6a4ae68`, Playwright 5×)

### Click → First Visible Painted Feedback (2× `requestAnimationFrame`, local mock)

| Action | Median | Max | Target (≤ 400 ms) |
| --- | ---: | ---: | --- |
| `openCitation` (code viewer open) | **554.3 ms** | **893.3 ms** | **FAIL** |
| `switchToDocsTab` | 350.9 ms | **438.5 ms** | **FAIL (worst case)** |
| `selectRepo` | 79.5 ms | 97.2 ms | Pass |
| `expandNewRepo` | 68.0 ms | 102.1 ms | Pass |
| `switchBackToRepos` | 64.5 ms | 81.4 ms | Pass |

*(On real remote DB before pooling, `selectRepo` waited ~12.4 s and `openCitation` waited ~12.4 s for network paint.)*

### Stress Tests & Rerenders

- **Long chat (100 messages + open code viewer):**
  - **54,384 total DOM nodes**
  - Scroll frame time: **21.6 ms med / 24.7 ms p95 / 25.4 ms max** (drops below 60 fps = 16.6 ms)
  - Typing key-to-paint latency: **63.3 ms med / 98.8 ms p95 / 104.2 ms max**
  - Cause: **`0` `React.memo` components** in `ChatPanel.jsx` and `DocumentChatPanel.jsx`, and `question` composer state lives directly in the parent panel — every keystroke re-renders all 100 messages!
- **Large code file (2,000-line TypeScript in Shiki `CodeViewer`):**
  - **51,150 DOM nodes** inside `CodeViewer` alone (~25 token `<span>`s per line)
  - Click → Shiki highlighted: **989.9 ms med / 1,035.7 ms p95 / 1,043.3 ms max** (desktop CPU, 0 ms API!)
  - Scroll frame time: **16.8 ms med / 23.9 ms p95 / 33.3 ms max**

---

## 9. Ranked Bottlenecks & Proposed Phase 2 Plan

| # | Delay / Bottleneck | Measured Cost | Root Cause | Expected Gain | Effort | Risk | Status |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | Unpooled DB connections + multi-RTT RLS + multi-conn endpoints | **4.2–12.4 s** per GET; **~26 s** wasted per `/ask` | `psycopg.connect()` per call; 4 RTTs in `get_user_connection`; 2–5 conns per endpoint | **6–30× faster** (340–720 ms local; <50 ms in-region) | Medium | Low (RLS verified) | Already in uncommitted WT — awaiting approval to commit |
| 2 | Mobile LCP **3.44 s** & TBT **1,090 ms** | LCP **3.44 s**, TBT **1.09 s** | Blocking `/theme-init.js` (331 ms), lazy `LandingPage` hop, 1.2 s `AuthGate` probe spiking main thread, 189 KB fonts w/ no preload incl. 50 KB Devanagari on English page, `80 ms` H1 reveal delay | Mobile LCP **<2.0–2.3 s**, TBT **<200 ms**, Perf **90+** | Medium | Low | Planned |
| 3 | Uncompressed API + missing asset `Cache-Control` | `39 KB` `/repos`, `31 KB` `/messages`, `no-cache` | No `GZipMiddleware` in FastAPI; no immutable `/assets/*` header in `vercel.json` | **80–90% smaller API JSON**, `/repos` ~719→~350 ms; 0 ms repeat asset loads | Low | Very low | Planned |
| 4 | Cold server startup **20.3 s** | **20.3 s med / 21.5 s max** | 4 sequential unpooled DDL/recovery connections in `lifespan` before serving `/health` | Cut to **~3–5 s** (single direct conn + skip redundant DDL or run lightweight check first) | Low–Med | Low (keep schema safe) | Planned |
| 5 | `POST /ask` sequential DB + duplicate `embed_query` + uncached `genai.Client` | `hybrid_search` **10.4 s**, `rerank` **3.5 s**, `gen` **3.6 s**, 9 new `genai.Client()` | Unpooled vector+keyword run sequentially, `COUNT(embedding)` on every scan, new HTTP client per Gemini call, no query-embed cache | Cut DB portion **~26 s → ~1.5 s**; overlap keyword search with `embed_query`; reuse Gemini client (**~200–500 ms** saved/call); cache identical query embeddings | Medium | Low–Med (eval w/ `backend/eval/`) | Planned |
| 6 | Large code file (**51,150 DOM nodes, 990 ms** highlight) & `openCitation` **554 ms** | `openCitation` **554 ms med / 893 ms max**; CodeViewer **990 ms** | Shiki tokenizes all 2,000 lines into 51k `<span>`s eagerly; no windowing/virtualization | Render plain lines immediately (<50 ms), tokenize viewport/chunks incrementally or virtualize lines; **<150 ms** open, **<3,000** DOM nodes | Medium | Low | Planned |
| 7 | Long chat (**54k DOM nodes**, typing **63–104 ms**) | Scroll **21.6 ms**, keystroke **63–104 ms** | `question` state inside `ChatPanel`/`DocumentChatPanel` re-renders unmemoized message list; all 100 messages rendered | Extract composer + `React.memo` messages + `content-visibility: auto` (or windowing) → typing **<16 ms**, smooth 60 fps | Low–Med | Low | Planned |
| 8 | Partial index & query cleanup (`metrolist` vector/neighbor/health) | `vector_scan` removes **20,778** NULL rows; `chunks/{cid}` **1,455 ms**; `health/db` **1,339 ms** | No partial index `WHERE embedding IS NOT NULL`; neighbor context runs 2nd DB conn; `health/db` runs 2 SELECTs | `chunks/{cid}` **1,455 → ~350 ms**; `health/db` **1,339 → ~350 ms**; faster partial-repo vector scans (schema index requires your approval!) | Low | Low (index needs migration approval) | Planned (ask before DDL) |
| 9 | Split `WorkspaceApp` chunk (`474 KB` raw / `147 KB` gz) | Single 474 KB chunk | `CodeViewer` + Shiki core + `DocumentViewer` + `RepoOverviewDialog` statically imported in `WorkspaceApp` | Faster workspace TTI; lazy-load `CodeViewer` & `DocumentViewer` on first open | Low–Med | Low | Planned |
| 10 | Frontend caching (chunk/doc page/image LRU + SWR + token dedup) | Repeat opens **0 ms** instead of 0.4–12 s | Re-fetched on every switch; revoked blob URLs | Instant repeat tab/repo/citation/page opens | Low | Low | Already in uncommitted WT — awaiting approval to commit |

---

## Approvals Requested Before Phase 2

1. **Uncommitted changes already on `perf/speed`:** Confirm whether to commit the existing DB-pool / 1-RTT / frontend-cache changes as the first clean commits on `perf/speed` (or revert and re-apply).
2. **Schema index (#8):** Adding a partial index `CREATE INDEX IF NOT EXISTS idx_code_chunks_repo_embedded ON code_chunks(repo_id) WHERE embedding IS NOT NULL;` requires DDL — please approve before I touch schema migrations.
3. **Priority order:** Confirm you want me to proceed in order #1 → #2 → #3 → #4 → #5 → #6 → #7 → #8/#9, verifying each commit with tests, build, `backend/eval/`, and identical re-benchmarks, and adding a CI performance budget check at the end.

**Waiting for your approval before making any Phase 2 changes or commits.**
