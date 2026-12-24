# RepoFetch — Chat with GitHub Repos & Private Documents

RepoFetch is a multi-user grounded RAG workspace with two separate sections:
1. **Repositories:** Paste a public GitHub URL and ask questions answered strictly from the repo, with exact file paths, line numbers, and a Shiki source viewer.
2. **Documents:** Upload private PDF, DOCX, PNG, JPG, and TXT files (English, Hindi, Marathi, or mixed) and ask questions answered strictly from the selected documents, with verified page citations and a side-by-side original-page vs extracted-text viewer.

Both workspaces feature an `"I don't know"` fallback when the sources don't support an answer, resizable desktop panels (Light default + Dark theme), and mobile slide-over sheets.

## Architecture

```text
GitHub URL ──► Safe Shallow Clone (per-repo lock, size/file caps, GIT_TERMINAL_PROMPT=0, no code execution)
           ──► File Filter (any language + configs + .ipynb cells; skips deps/builds/locks/secrets/.agents/>150 KB)
           ──► Tree-sitter AST Parser + Uncovered Top-Level Code Fallback (14 languages + line-window fallback)
           ──► Resumable Background Embedder (1 reused DB connection, shared RPM/TPM/RPD limiter, query reserve)
           ──► Neon PostgreSQL (pgvector exact per-repo cosine 768-dim + tsvector GIN FTS + FORCE RLS)

Documents  ──► Magic-Byte Upload Validator (PDF, DOCX, PNG, JPG, TXT; configurable size/page/doc limits)
           ──► Smart Page Extractor (text layer when usable; parallel Gemini Vision OCR when scanned/garbled)
           ──► Lazy On-Demand Page Previews (cached in RLS-protected Neon BYTEA `document_blobs` or optional S3)
           ──► Heading/Paragraph/Table Chunker (keeps tables intact, repeats header when split)
           ──► Multilingual Search (Devanagari-aware FTS + exact per-user/per-doc cosine + Gemini reranker)

Questions  ──► Hybrid Retrieval + Gemini Reranker ──► Grounded Structured Answer (gemini-3.5-flash-lite)
           ──► Server-Side Citation Verification ──► React UI (resizable panels, active highlight, mobile sheets)
```

## Features

### Repository Chat
- **Multi-language code indexing:** Tree-sitter parsers for JavaScript, JSX, TypeScript, TSX, Python, Java, C, C++, Go, Rust, C#, Ruby, PHP, and Kotlin; line-window fallback for configs/other languages; cells-only parsing for `.ipynb` notebooks; top-level uncovered code (routes, schemas, constants) indexed alongside functions/classes.
- **Skip list:** Single config in [`backend/app/ingestion/file_rules.py`](backend/app/ingestion/file_rules.py) skips `.git`, `node_modules`, `vendor`, `venv`, `dist`, `build`, `target`, `.next`, `__pycache__`, `coverage`, `.agents/`, lock files, minified bundles, source maps, auto-generated code, binary/media files, secrets (`.env.example` allowed), and oversized files.
- **Incremental re-indexing:** Preserves unchanged `code_chunks` row IDs and embeddings by `content_hash` so saved citations keep working. If a cited chunk changed/was removed, the viewer shows *"This code changed since the answer was given."*
- **Fast, resumable background embedding:**
  - `POST /repos/{id}/embed` and `POST /repos/{id}/reindex` run embedding in a resumable background job (returning `202 Accepted` on `/embed`), preventing two concurrent jobs for the same repo.
  - Reuses **one** persistent DB connection across batches, commits after every batch, and reconnects automatically if the connection drops.
  - **One shared rate limiter** ([`backend/app/embedding_limiter.py`](backend/app/embedding_limiter.py)) across all users, repos, docs, and queries — counts each text as 1 request, tracks estimated tokens (`TPM`), splits batches dynamically by token budget without modifying chunk text, and reserves `RPM`/`TPM`/`RPD` capacity strictly for interactive user chat questions.
  - Live status displays **`Embedding`**, **`Cooling down (Xs)`** with countdown timer, or **`Daily limit reached`** with reset time.

### Private Documents Chatbot
- **Supported uploads:** PDF, DOCX, PNG, JPG, and TXT with drag-and-drop and multi-file upload. Backend verifies real file types via magic bytes (rejects disguised binaries and fake ZIPs). Configurable limits default to `10 MB`, `100 pages`, and `10 documents` per user.
- **Smart extraction & multilingual OCR:** Decides page-by-page whether the PDF text layer is usable; skips OCR on airtight empty / short pure-text pages with zero images, vector drawings, or Form XObjects. Scanned pages, phone photos, and garbled pages run verbatim **Gemini Vision OCR** (up to 3 pages in parallel) preserving headings, lists, and Markdown tables across **English, Hindi, Marathi, and mixed pages**, marking unreadable regions as `[unclear]`.
- **Lazy preview caching:** Clean text pages in PDF, DOCX, and TXT render preview PNGs on demand when opened in the viewer and cache them for instant repeat loads (OCR pages render immediately at `DOC_OCR_DPI`).
- **Structure-aware chunking & multilingual search:** Chunks by heading/paragraph with overlap, keeps tables intact where possible (repeating header + separator row if split), and uses Python Unicode Devanagari tokenization (`[\w\u0900-\u097F]+`) into `to_tsvector('simple', search_text)` so Hindi and Marathi keyword search works alongside exact per-user/per-doc cosine search (no HNSW index) and Gemini reranking.
- **Grounded answers & summarization:** Strictly uses retrieved text (refuses cleanly when missing), verifies every `[filename, p. N]` citation server-side, handles follow-up questions using chat history, replies in the language of the question, and covers **all pages** via map-reduce for summary requests.
- **Side-by-side viewer:** Clicking a citation opens that exact page with the original page image beside the extracted text (zoom, Prev/Next, `Side by side`/`Original`/`Text` modes, `OCR`/`Text layer` badge, warnings banner, amber `[unclear]` highlights). Select one, several, or all documents for questions.
- **Strict privacy:** Documents and embeddings are **never** shared between users (`FORCE ROW LEVEL SECURITY` via `repofetch_rls` across all 5 `document*` tables). Originals and previews persist across Render redeploys in `document_blobs` BYTEA (optional S3-compatible upgrade via `S3_BUCKET`). Deleting a document removes its file, previews, pages, chunks, embeddings, and chat citations referencing it. Document text and OCR output are never logged, and the upload screen warns *"Don't upload sensitive documents."*

### Auth, Quotas & UI
- **Multi-user Auth & RLS:** Neon Auth (Managed Better Auth) with Email/Password, Google, and GitHub sign-in. Per-user Postgres RLS keeps repos, documents, chats, and daily quotas strictly isolated. Public repos reuse shared cached embeddings across users; private documents never share anything.
- **Daily quota protection:** Enforced on `/repos/ingest`, `/repos/{id}/reindex`, `/repos/{id}/embed`, `/repos/{id}/search`, `/repos/{id}/ask`, and `/documents/ask` with empty-input checks before charging quota and `max_length=1000` bounds.
- **UI & Accessibility:** Resizable desktop panels (`react-resizable-panels`) with left rail switcher (**Repos** / **Documents**) and panel toggles (`Alt+1`/`2`/`3`), viewer closed until a citation is clicked, Light default + Dark theme toggle (`github-light-default` / `github-dark-default`), active-file highlight strip, confirmation dialogs for destructive actions, `>=12px` labels / `>=14px` reading text, and `>=44px` mobile touch targets.

## Evaluation (`Drishti-AI`, `repo_id = 15`, 22 answerable questions)
Measured on the held-out benchmark [`backend/eval/drishti_questions.json`](backend/eval/drishti_questions.json) (22 answerable questions across Kotlin, Java, Python, JavaScript, XML, and Markdown + 2 `NONE` abstention questions):

| Mode | Before (`Hit@1 / Hit@3 / Hit@5 / MRR`) | After (`Hit@1 / Hit@3 / Hit@5 / MRR`) | Delta |
| --- | --- | --- | --- |
| `vector` | `0.8182 / 1.0000 / 1.0000 / 0.9091` | `0.8182 / 1.0000 / 1.0000 / 0.9091` | `0.0000` |
| `hybrid` | `0.8182 / 1.0000 / 1.0000 / 0.9015` | `0.8182 / 1.0000 / 1.0000 / 0.9015` | `0.0000` |

- **Query vector parity (5 live queries via shared limiter):** cosine similarity `[1.0, 1.0, 1.0, 1.0, 1.0]` (model `gemini-embedding-001`, 768-dim L2-normalized, `RETRIEVAL_QUERY` / `RETRIEVAL_DOCUMENT`, and chunk text unchanged).
- **DB write stage benchmark (3 batches of 20 chunks on Neon):** `19,357 ms` (6 fresh TLS connections) → **`3,703 ms`** (1 reused connection, committed per batch) — **`5.23× faster`**.

*(Documents pipeline was separately verified across typed PDF, scanned PDF, tilted EN+HI phone photo, HarfBuzz-shaped Marathi PNG, image table PDF, and DOCX — 3/3 Marathi Q&As answered in Marathi with verified citations, 3/3 unanswerable abstentions, full-doc summary covering all pages, cross-user RLS with 0 leaked rows, and cascade delete + citation scrubbing.)*

## Tech Stack (Free Tier)
- **Frontend:** React 19, Vite, Tailwind CSS v4, shadcn/ui, `react-resizable-panels`, Shiki (deployed on **Vercel**)
- **Backend:** Python, FastAPI (schema initialized once in `lifespan`), `psycopg` v3, `PyJWT[crypto]`, `google-genai`, `pymupdf`, `python-docx`, `Pillow` (deployed on **Render**)
- **Database & Auth:** PostgreSQL + `pgvector` (exact per-repo / per-doc cosine scan; no HNSW index) + GIN FTS + Neon Auth (hosted on **Neon**)
- **Dependencies:** Pinned in [`backend/requirements.txt`](backend/requirements.txt) and locked in [`frontend/package-lock.json`](frontend/package-lock.json)
- **AI Models:** `gemini-embedding-001` (768-dim MRL, L2-normalized) + `gemini-3.5-flash-lite`

## Security Highlights
- Accepts only `https://github.com/<owner>/<repo>` URLs; clones with `subprocess.run(..., shell=False)`, `--depth 1`, `GIT_TERMINAL_PROMPT=0`, per-repo locks, and size/file-count caps (`MAX_REPO_SIZE_MB=200`, `MAX_REPO_FILES=5000`).
- Never executes code from cloned repositories; disables symlinks/submodules and verifies paths stay strictly inside `repos/`.
- Magic-byte file validation on document uploads, `X-Content-Type-Options: nosniff`, and RFC 5987 UTF-8 `Content-Disposition` headers for downloads.
- Treats retrieved code and document text strictly as untrusted passive data to resist prompt injection; verifies all citations server-side.
- Read-only `/health/db` endpoint (no DDL at request time). Secrets live in gitignored `.env.local` (never committed).

## Local Development

### 1. Environment Variables (`.env.local`)
See [`backend/.env.example`](backend/.env.example) and [`frontend/.env.example`](frontend/.env.example):
- **Core:** `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `ALLOWED_ORIGINS`
- **Shared embedding limiter:** `EMBED_RPM_LIMIT` (`100`), `EMBED_TPM_LIMIT` (`30000`), `EMBED_RPD_LIMIT` (`1000`), `EMBED_QUERY_RESERVE_RPM` (`10`), `EMBED_QUERY_RESERVE_TPM` (`3000`), `EMBED_QUERY_RESERVE_RPD` (`50`), `EMBED_MAX_BATCH_TEXTS` (`20`), `EMBED_MAX_BATCH_TOKENS` (`12000`)
- **Per-user daily quotas:** `MAX_REPOS_PER_DAY` (`5`), `MAX_EMBEDS_PER_DAY` (`10`), `MAX_QUESTIONS_PER_DAY` (`30`)
- **Repo & Document limits:** `MAX_REPO_SIZE_MB` (`200`), `MAX_REPO_FILES` (`5000`), `MAX_DOC_MB` (`10`), `MAX_DOC_PAGES` (`100`), `MAX_DOCS_PER_USER` (`10`), `DOC_OCR_DPI` (`150`)
- **Optional S3 storage for Documents:** `S3_BUCKET`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`

### 2. Backend & Tests
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m unittest discover -s tests -v
uvicorn app.main:app --reload
```
API docs: `http://127.0.0.1:8000/docs`

### 3. Frontend
```powershell
cd frontend
npm install
npm run dev
```
UI: `http://localhost:5173`
