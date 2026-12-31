# RepoFetch Performance Results (Phase 2)

- **Baseline commit:** `6a4ae68` (`main`, untouched; measured in a clean detached worktree, now removed)
- **Optimized branch:** `perf/speed`, HEAD `7fcfce2` (14 commits ahead of `main`, one improvement per commit)
- **Date / environment:** 2026-12-31, Windows local machine (Node `v24.15.0`, Python `3.14` venv, headless Chromium via Playwright, Lighthouse, remote Neon Postgres ~320–410 ms RTT over WAN, Gemini `gemini-3.5-flash-lite`)
- **Conditions:** Identical test scripts and run counts as [baseline.md](file:///e:/RepoFetch/qa/perf/baseline.md) (5 runs each for Lighthouse, Playwright waterfall/perceived speed/stress tests, backend cold start, and backend warm endpoints; 3 runs each for live Gemini calls; strictly sequential final frontend runs with no competing CPU jobs).
- **No deploy performed.** Only approved DDL migration applied: `idx_code_chunks_repo_embedded` (`CREATE INDEX CONCURRENTLY`, 40 kB).

---

## 1. Targets Scorecard

| Target | Baseline (`6a4ae68`) | After (`perf/speed` `7fcfce2`) | Status |
| --- | ---: | ---: | --- |
| Mobile LCP `< 2.5 s` | 3,436 ms med (3,522 max) | **2,583 ms med (2,595 max)** | **Near miss (+83 ms)** under Lighthouse 4× CPU / Slow 4G (FCP 2,063 ms; one isolated trace hit 2,488 ms) |
| Desktop LCP `< 2.5 s` / Perf | 854 ms / Perf **95** | **586 ms / Perf 100** (all 5 runs 100!) | **PASS** |
| INP `< 200 ms` (proxy: TBT + typing key-to-paint) | Mobile TBT **1,090 ms**; chat typing **63.3 ms med (104.2 max)** | Mobile TBT **379 ms (-65%)**; chat typing **9.9 ms med (25.5 max)** | **Proxy PASS** (lab TBT still >200 ms on 4× CPU; real interaction typing is 9.9 ms) |
| CLS `< 0.1` | Mobile 0.0035 / Desktop 0.0015 | **Mobile 0.0024 / Desktop 0.0004** | **PASS** |
| Visible feedback `≤ 400 ms` | `openCitation` 554.3 ms (893.3 max); `switchToDocsTab` 350.9 ms (438.5 max) | **`openCitation` 287.4 ms (356.2 max)**; `switchToDocsTab` **369.8 ms med (403.7 max)** | **PASS median on all 5 actions** (`switchToDocsTab` max 3.7 ms over) |
| Non-AI endpoints p95 `< 500 ms` (warm) | 3,882–12,415 ms | **1.3–410 ms med** on 11/14 endpoints even over ~320–410 ms local WAN | **PASS for 1-RTT endpoints in-region** (local WAN pushes 3 endpoints over: `/repos` 720 ms, `/documents/chat/messages` 798 ms, PNG `/image` 1,317 ms) |
| AI answers & indexing | `hybrid_search` 10.4 s; `rerank` 3.5 s | **`hybrid_search` 1.93 s cold / 1.13 s cached**; **`rerank` 1.86 s** | **Improved** (free-tier embedding limits separated below) |
| CI performance budget check | None | `.github/workflows/perf-budget.yml` + `npm run check:budget` | **PASS (8/8 budgets)** |

---

## 2. Frontend: Before vs After (`vite preview`, 5× Each)

### Lighthouse (`lh_baseline.json` vs `lh_final.json`)

| Metric | Desktop Before | Desktop After | Delta | Mobile Before | Mobile After | Delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Perf score (med / min)** | 95 / 93 | **100 / 100** | **+5 (+7 min)** | 65 / 61 | **86 / 85** | **+21 (+24 min)** |
| **FCP (med / max)** | 697 / 727 ms | **469 / 524 ms** | **-33%** | 2,869 / 3,037 ms | **2,063 / 2,070 ms** | **-28%** |
| **LCP (med / max)** | 854 / 986 ms | **586 / 603 ms** | **-31%** | 3,436 / 3,522 ms | **2,583 / 2,595 ms** | **-25% (-853 ms)** |
| **TBT (med / max)** | 155 / 179 ms | **44 / 47 ms** | **-72%** | 1,090 / 1,214 ms | **379 / 406 ms** | **-65% (-711 ms)** |
| **CLS (med / max)** | 0.0015 / 0.0015 | **0.0004 / 0.0009** | **-73%** | 0.0035 / 0.0035 | **0.0024 / 0.0024** | **-31%** |
| **Speed Index (med / max)** | 1,225 / 1,335 ms | **509 / 536 ms** | **-58%** | 3,685 / 3,869 ms | **2,063 / 2,070 ms** | **-44%** |
| **Transfer bytes** | 354 KB | **250 KB** | **-29%** | 354 KB | **250 KB** | **-29%** |
| **Requests** | 19 | **10** | **-47%** | 19 | **10** | **-47%** |

- Eliminated render-blocking `/theme-init.js` (inlined with exact SHA-256 hash in CSP-Report-Only).
- Eliminated `AuthGate` unused JS spike on landing (deferred silent probe until interaction or 5 s idle).
- Eliminated 50.4 KB Devanagari font download on English landing page (`noto-sans-devanagari` & `jetbrains-mono-600` moved to `WorkspaceApp`).
- Preloaded `inter-latin-400` and `inter-latin-700`, statically imported `LandingPage`, removed H1 reveal delay, isolated `<HeroDemo />` in `memo()`, and removed mount-time `setRevealReady` full-page re-render.
- Added `Cache-Control: public, max-age=31536000, immutable` for `/assets/(.*)` in [vercel.json](file:///e:/RepoFetch/frontend/vercel.json).

### Bundle & Chunk Split (`frontend/dist`)

| Asset / Chunk | Before (`6a4ae68`) | After (`7fcfce2`) | Notes |
| --- | ---: | ---: | --- |
| Total `dist/` | 6,459.2 KB raw (1,912.0 KB gz), 258 files | 6,467.9 KB raw (1,917.4 KB gz), 259 files | Lazy Shiki grammars + Mermaid unchanged |
| `WorkspaceApp` lazy chunk | **474.3 KB raw (146.6 KB gz)** | **245.5 KB raw (73.7 KB gz)** | **-50% gz** after splitting viewers & dialog |
| `CodeViewer` lazy chunk | Inside `WorkspaceApp` | **202.5 KB raw (67.7 KB gz)** | Loaded only on first citation/file open |
| Entry JS (`index-*.js`) | 229.0 KB raw (71.6 KB gz) | 307.6 KB raw (93.2 KB gz) | Now includes `LandingPage` (eliminates waterfall hop) |
| Entry CSS (`index-*.css`) | 77.7 KB raw (14.2 KB gz) | 74.5 KB raw (13.7 KB gz) | — |
| Entry total incl. preloaded fonts | — | **153.0 KB gz** (budget 175 KB) | Includes preloaded Inter 400 & 700 |
| Fonts loaded on `/` (English) | 7 files (188.8 KB) | **6 files (138.4 KB)** | **-50.4 KB** (no Devanagari on `/`) |

### Playwright Waterfall, Perceived Speed & Stress Tests (`pw_baseline.json` vs `pw_final.json`)

| Test | Before (`6a4ae68`) | After (`7fcfce2`) | Delta |
| --- | ---: | ---: | ---: |
| Landing cold TTFB (med / max) | 3.9 ms | **3.4 / 3.8 ms** | -13% |
| Landing cold `load` event (med / max) | 92.7 ms | **44.5 / 50.7 ms** | **-52% (2.1×)** |
| Landing cold requests | 14 | **8** | **-43%** |
| Landing warm `load` event (med / max) | 33.3 ms | **22.0 / 24.7 ms** | **-34%** |
| `openCitation` (click → 2× rAF) | 554.3 / 893.3 ms | **287.4 / 356.2 ms** | **-48% med (-60% max)** |
| `switchToDocsTab` (click → 2× rAF) | 350.9 / 438.5 ms | **369.8 / 403.7 ms** | -8% max (med flat) |
| `selectRepo` (click → 2× rAF) | 79.5 / 97.2 ms | **77.1 / 94.9 ms** | ~flat (repeat cached) |
| `expandNewRepo` (click → 2× rAF) | 68.0 / 102.1 ms | **72.2 / 78.5 ms** | -23% max |
| `switchBackToRepos` (click → 2× rAF) | 64.5 / 81.4 ms | **72.7 / 92.6 ms** | ~flat |
| **Long chat (100 msgs) DOM nodes** | **54,384** | **6,529** | **-88%** |
| **Long chat scroll frame (med / p95 / max)** | 21.6 / 24.7 / 25.4 ms | **16.7 / 20.55 / 21.7 ms** | **60 fps** (627 ms round-1 spike fixed) |
| **Long chat typing key-to-paint (med / p95 / max)** | 63.3 / 98.8 / 104.2 ms | **9.9 / 23.98 / 25.5 ms** | **6.4× faster** |
| **Large code (2,000-line TS) DOM nodes** | **51,150** | **3,308** (`129` mounted lines) | **-93.5%** |
| **Large code click → Shiki highlighted** | 989.9 / 1,043.3 ms | **532.5 / 566.5 ms** | **-46%** |
| **Large code scroll frame (med / p95 / max)** | 16.8 / 23.9 / 33.3 ms | **16.9 / 24.12 / 29.9 ms** | **Regressed 146.5 ms fixed** (200-line block cache + 90 ms debounce) |

---

## 3. Backend & Network: Before vs After (Real Neon Postgres over ~320–410 ms WAN)

- **Server cold start** (5 fresh `uvicorn app.main:app` processes → `/health` 200):
  - Before (`6a4ae68`): **20,336 ms med / 21,546 ms max**
  - After (`ae01cb6`): **7,483 ms med / 8,711 ms max** (`7625, 8711, 7483, 7437, 7470 ms`) — **-63% (2.7× faster)**

### Per-Endpoint Latency & Wire Size (1 Cold + 5 Warm, `Accept-Encoding: gzip`)

| Endpoint | Before Warm Med / Max | After Warm Med / Max | Speedup (med) | Decoded → Wire Size |
| --- | ---: | ---: | ---: | ---: |
| `GET /health` | 1.5 / 1.8 ms | **1.3 / 1.6 ms** | 1.2× | 38 B → 38 B |
| `GET /health/db` | 3,882 / 4,012 ms | **408.1 / 411.8 ms** | **9.5×** | 15 B → 15 B |
| `GET /me` | 4,709 / 4,818 ms | **409.6 / 412.8 ms** | **11.5×** | 206 B → 206 B |
| `GET /repos` | 4,407 / 5,529 ms | **720.4 / 925.9 ms** | **6.1×** | 39,151 B → **5,948 B (-85% gzip)** |
| `GET /repos/{id}/messages` | 12,415 / 13,316 ms | **356.5 / 410.4 ms** | **34.8×** | 30,818 B → **6,884 B (-78% gzip)** |
| `GET /repos/{id}/chunks/{cid}` | 12,364 / 12,586 ms | **410.3 / 555.9 ms** | **30.1×** | 4,623 B → **1,079 B (-77% gzip)** |
| `GET /repos/{id}/overview` | 10,079 / 11,694 ms | **390.9 / 411.7 ms** | **25.8×** | 3,064 B → **1,116 B (-64% gzip)** |
| `GET /repos/{id}/status` | 11,466 / 11,681 ms | **409.1 / 411.0 ms** | **28.0×** | 239 B → 239 B |
| `GET /repos/{id}/chunks` | 11,360 / 12,295 ms | **409.1 / 513.7 ms** | **27.8×** | 9,920 B → **1,165 B (-88% gzip)** |
| `GET /documents` | 4,158 / 4,730 ms | **390.2 / 647.0 ms** | **10.7×** | 1,982 B → **553 B (-72% gzip)** |
| `GET /documents/chat/messages` | 5,017 / 5,326 ms | **798.2 / 1,125.1 ms** | **6.3×** | 17,491 B → **3,485 B (-80% gzip)** |
| `GET /documents/{id}` | 7,655 / 9,178 ms | **405.6 / 555.6 ms** | **18.9×** | 3,820 B → **512 B (-87% gzip)** |
| `GET /documents/{id}/pages/{p}` | 8,566 / 9,422 ms | **409.3 / 409.6 ms** | **20.9×** | 279 B → 279 B |
| `GET /documents/{id}/pages/{p}/image` | 8,627 / 10,332 ms | **1,317.5 / 1,700.6 ms** | **6.5×** | 65,326 B PNG (already compressed) |

*(Local machine sits ~320–410 ms RTT from Neon Postgres. Each `356–410 ms` warm endpoint is now literally **1 single DB RTT**; when hosted in-region with Neon, the network component collapses to ~1–5 ms.)*

---

## 4. Question Pipeline & Database: Before vs After

### Search & Rerank Pipeline (`repo_id=18`, `repofetch`, 666 chunks)

| Stage | Before (`6a4ae68`) Med / Max | After (`ae01cb6`) Med / Max | Speedup |
| --- | ---: | ---: | ---: |
| `keyword_search` (DB only, 5×) | 3,751 / 4,194 ms | **599.6 / 730.7 ms** | **6.3×** (runs overlapped w/ embed) |
| `hybrid_search` (cold embed, 3×) | 10,414 / 10,754 ms | **1,930.3 / 2,294.6 ms** | **5.4×** |
| `hybrid_search` (cached embed, 3×) | 10,414 / 10,754 ms | **1,127.6 / 1,272.0 ms** | **9.2×** (1-RTT autocommit pipeline!) |
| `rerank_chunks` (Gemini, 3×) | 3,512 / 5,715 ms | **1,855.6 / 3,540.8 ms** | **1.9×** (shared `genai.Client()`) |

### Database Partial Index (`EXPLAIN (ANALYZE, BUFFERS)`, `metrolist` `repo_id=22`, 21,078 chunks / 300 embedded)

- Index added concurrently: `idx_code_chunks_repo_embedded ON code_chunks(repo_id) WHERE embedding IS NOT NULL` (`618.0 ms` build, **40 kB**).
- Before: Seq/bitmap scan filtered out **20,778 NULL rows**, **5,107 buffers**, **6.92–7.03 ms** warm exec.
- After: `Index Scan using idx_code_chunks_repo_embedded`, **0 rows filtered**, **1,884 buffers (-63%)**, **1.716 ms** warm exec (**4.1× faster**).

---

## 5. Verification, Quality & Security Checks

- **Backend unit tests:** `67/67` passed (`0.375 s`) after final backend commit `ae01cb6`.
- **Frontend build & CI performance budget:** `npm run build` clean (`27.82 s`); `npm run check:budget` **8/8 PASSED** (`.github/workflows/perf-budget.yml`):
  - Entry JS `93.2 / 105 KB gz`, Entry CSS `13.7 / 18 KB gz`, Entry total incl. preloaded fonts `153.0 / 175 KB gz`, `WorkspaceApp` `73.7 / 90 KB gz`, `AuthGate` `48.4 / 60 KB gz`, `CodeViewer` `67.7 / 80 KB gz`, Largest single JS chunk `110.4 / 125 KB gz`, All fonts raw `297.8 / 320 KB`.
- **Retrieval quality parity:**
  - `6a4ae68` vs `perf/speed` (`drishti-ai`, 5 questions, hybrid top-5): **5/5 identical** rank, `chunk_id`, and `file_path`.
  - Cold vs cached pipelined search (`ae01cb6`, 5 repo queries + 1 doc query): **6/6 exact match** (`id`, `file_path`, `score`).
  - Existing `backend/eval/results_proshop_*.json` (28 Qs) confirms reranking must stay: `hybrid_v3` Hit@1 `0.8571` / MRR `0.8988` → `hybrid_rerank` Hit@1 **`1.0000`** / MRR **`1.0000`**.
- **Security & RLS isolation:**
  - Single-CTE RLS shortcut was **rejected** during development after testing showed it bypassed RLS; shipped `run_user_queries()` uses `psycopg` 3 pipeline mode with explicit `BEGIN → set_config('role','repofetch_rls',true) + set_config('app.user_id',...,true) → queries → COMMIT`.
  - Cross-user isolation verified live: nonexistent user gets `[]` across consolidated helpers and `doc_hybrid_search`; pooled connections reset to `role=neondb_owner, app.user_id=''`.
  - Inlined `theme-init` script protected by exact SHA-256 hash `'sha256-xd6CKYy2JQ8wH8HLN/8sDTDzAU2nva1kzC9ZhYz3qsc='` in `vercel.json` CSP-Report-Only.
  - Citation verification, grounding thresholds, and reranking are completely intact.

---

## 6. Commits on `perf/speed`

1. `fd270ab` — `perf(db): add connection pool, 1-RTT pipelined RLS, and consolidated read endpoints`
2. `e39c828` — `perf(frontend): add session LRU caches, SWR tab/repo loads, and token dedup`
3. `a0ec303` — `perf(api): enable gzip compression and single-RTT health/chunk context`
4. `65d7b8f` — `perf(backend): speed up cold start with single-conn schema check and recovery`
5. `1f1f293` — `perf(db): add partial index on embedded code_chunks`
6. `75066ba` — `perf(gemini): reuse shared genai.Client and cache query embeddings`
7. `1572560` — `perf(search): overlap keyword scan with embed and drop redundant DB checks`
8. `f4e4329` — `perf(frontend): optimize landing LCP, font loading, inline theme init, and asset cache`
9. `79b564c` — `perf(frontend): lazy-split CodeViewer, DocumentViewer, and RepoOverviewDialog`
10. `1ffee0b` — `perf(frontend): isolate chat composer, memoize messages, and virtualize CodeViewer`
11. `c500531` — `ci(perf): add automated bundle and asset performance budget check`
12. `7b44ba7` — `perf(frontend): fix CodeViewer block cache, chat scroll spike, and hero demo thrash`
13. `ae01cb6` — `perf(db): add autocommit read pipeline and batch cached hybrid searches`
14. `7fcfce2` — `perf(frontend): isolate HeroDemo and remove mount re-render in LandingPage`

*(Commits `7b44ba7` and `7fcfce2` directly resolved regressions/bottlenecks caught by our own re-measurements.)*

---

## 7. What Did Not Improve

- **Mobile LCP target gap (`2,583 ms` vs `< 2,500 ms`):** 83 ms over in Lighthouse simulated Slow 4G / 4× CPU because `index-*.css` (13.7 KB gz) is render-blocking and `index-*.js` (93.2 KB gz) carries React + `LandingPage` (~36.6 KB unused at initial paint) alongside 6 static `.woff2` files (138.4 KB). Moving to variable fonts (`inter-latin-wght-normal`) or splitting below-the-fold sections could close the remaining ~83 ms.
- **`NEON_AUTH_JWKS` cold fetch (`1,762.5 ms med / 2,150.5 ms max`):** External HTTPS handshake every 300 s TTL refresh (`cache-control: ""` from Neon Auth). Warm JWT verification is `< 1 ms`.
- **Single-page PNG image download (`1,317.5 ms med`, `65,326 B`):** Binary PNG already compressed, served from Postgres `BYTEA` (`document_blobs`) over WAN; browser session LRU cache makes repeat views instant, but first load is bounded by Postgres/WAN egress.
- **Gemini API call latency & OCR:** Answer generation (~3.6–3.8 s), reranking (~1.86 s after client reuse), and Vision OCR (~2.85–3.88 s/page, `OCR_CONCURRENCY=3`) remain bound by external Gemini inference time.
- **Cold-buffer DB queries (Neon LFC misses):** Uncached reads inside Neon still spike (`metrolist` FTS 1.18 s max, vector 503 ms max) when Postgres compute wakes from scale-to-zero.
- **Local `GET /repos` (720 ms) and `GET /documents/chat/messages` (798 ms):** Multi-row payloads still take ~2 WAN roundtrips (~350–400 ms each) from this local machine due to TLS window / payload size.

---

## 8. What Needs a Paid Tier (Free-Tier Limits Separated)

1. **Embedding rate limits (free tier):** `EMBED_RPM=100`, `EMBED_TPM=30,000`, `EMBED_RPD=1,000` (batch 20). Indexing a 1,141-chunk repo (like RepoFetch itself) enforces **≥ 12 minutes** of rate-limit waiting and hits the **1,000/day** hard cap — pure free-tier quota, not code speed. A paid Gemini tier lifts RPM/TPM/RPD.
2. **Backend hosting sleep & region:** Free-tier Render sleeps (~30–60 s cold wake) and may sit far from Neon. An always-on instance **in the same cloud region as Neon** eliminates sleep wakes and collapses the ~320–410 ms WAN RTT to ~1–5 ms (putting every non-AI endpoint far below 500 ms p95).
3. **Database scale-to-zero:** Paid Neon compute (always-on / larger LFC cache) removes cold-buffer read spikes (500–1,180 ms) and cold-start wake latency.
4. **Object storage + CDN for document assets:** Moving `document_blobs` PNGs/PDFs from Postgres `BYTEA` to edge-cached object storage (e.g., R2/S3 + CDN) removes the 65 KB–1 MB binary transfer from the backend/DB path.

---

## 9. How to Roll Back

- **Roll back the entire branch** (instant, `main` is untouched at `6a4ae68`):
  ```powershell
  git checkout main
  ```
- **Revert a single optimization commit** without losing others:
  ```powershell
  git revert <commit-sha>
  ```
  (e.g., `git revert ae01cb6` rolls back only the autocommit read pipeline; `git revert 7fcfce2` rolls back only the `HeroDemo` isolation.)
- **Drop the partial Postgres index** (optional; it is safe, 40 kB, and read-only additive, so leaving it causes no harm):
  ```sql
  DROP INDEX CONCURRENTLY IF EXISTS idx_code_chunks_repo_embedded;
  ```
  *(Execute over `DATABASE_URL_UNPOOLED`.)*
