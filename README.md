# RepoFetch — Chat with a GitHub Repo

Paste a public GitHub repository URL, ask a question, and get a **structured, grounded answer citing exact file paths and line numbers** — with a resizable side-by-side source code viewer (Light default + Dark theme) and an `"I don't know"` fallback when the code doesn't support an answer.

## Architecture

```text
GitHub URL ──► Safe Shallow Clone (per-repo lock, size/file caps, GIT_TERMINAL_PROMPT=0, no code execution)
           ──► File Filter (any language + configs + .ipynb cells only; skips deps/builds/locks/secrets/>150 KB)
           ──► Tree-sitter AST Parser + Uncovered Top-Level Code Fallback (14 languages + line-window fallback)
           ──► Neon PostgreSQL (pgvector exact per-repo cosine search 768-dim + tsvector GIN FTS + RLS)

User Question ──► Hybrid Retrieval (Vector cosine + Postgres FTS length-normed, RRF K=10)
              ──► Gemini Reranker (top 15 candidates scored 0–10)
              ──► Grounded Answer (gemini-3.5-flash-lite, structured Markdown + JSON)
              ──► Server-Side Citation Verification (chunk IDs preserved across re-indexes)
              ──► React UI (resizable panels, active-file highlight strip, mobile slide-over sheets)
```

## Features
- **Multi-language code indexing:** Tree-sitter parsers for JavaScript, JSX, TypeScript, TSX, Python, Java, C, C++, Go, Rust, C#, Ruby, PHP, and Kotlin; line-window fallback for configs/other languages; cells-only parsing for `.ipynb` notebooks; top-level uncovered code (routes, schemas, constants) indexed alongside functions/classes.
- **Incremental re-indexing:** Preserves unchanged `code_chunks` row IDs and embeddings by `content_hash` so saved citations keep working. If a cited chunk was removed/changed, the viewer shows *"This code changed since the answer was given."*
- **Multi-user Auth & Privacy:** Neon Auth (Managed Better Auth) with Email/Password, Google, and GitHub sign-in. Per-user Postgres Row-Level Security (`FORCE ROW LEVEL SECURITY` via `repofetch_rls`) keeps repos, chats, and daily quotas isolated. Public repos reuse shared cached embeddings across users.
- **Daily quota protection:** Enforced on `/repos/ingest`, `/repos/{id}/reindex`, `/repos/{id}/embed`, `/repos/{id}/search`, and `/repos/{id}/ask`, with empty-input checks before charging quota and `max_length=1000` bounds.
- **UI & Accessibility:** Resizable desktop panels (`react-resizable-panels`) with toggle rail (`Alt+1`/`2`/`3`), code panel closed until a citation is clicked, Light default + Dark theme toggle with matching Shiki themes (`github-light-default` / `github-dark-default`), pinned `Viewing` file bar + solid active citation chips/cards, clear-chat confirmation, `>=12px` labels / `>=14px` body text, and `>=44px` mobile touch targets.

## Evaluation (`Drishti-AI`, post Fixes 1–8)
A held-out **24-question benchmark** (22 answerable questions across Kotlin, Java, Python, JavaScript, XML, and Markdown + 2 `NONE` abstention questions) lives in [`backend/eval/drishti_questions.json`](backend/eval/drishti_questions.json).

> **Pending run:** Live evaluation scores will be added here after Gemini's free-tier daily embedding quota resets (the 1,000 requests/day `gemini-embedding-001` quota was exhausted immediately after re-indexing `Drishti-AI` from 439 to 563 chunks). Older pre-fix `proshop-v2` scores have been removed so this README only reports results from the current code.

Run all three modes once quota resets:
```powershell
cd backend
.\venv\Scripts\python.exe -u -m eval.run_eval --repo-id 15 --questions eval/drishti_questions.json --mode vector --top-k 5 --delay 5.0 --out eval/results_drishti_vector.json
.\venv\Scripts\python.exe -u -m eval.run_eval --repo-id 15 --questions eval/drishti_questions.json --mode hybrid --top-k 5 --delay 5.0 --out eval/results_drishti_hybrid.json
.\venv\Scripts\python.exe -u -m eval.run_eval --repo-id 15 --questions eval/drishti_questions.json --mode hybrid_rerank --top-k 5 --delay 6.0 --out eval/results_drishti_rerank.json
```

## Tech Stack (Free Tier)
- **Frontend:** React 19, Vite, Tailwind CSS v4, shadcn/ui, `react-resizable-panels`, Shiki (deployed on **Vercel**)
- **Backend:** Python, FastAPI (schema initialized once in `lifespan`), `psycopg` v3, `PyJWT[crypto]`, `google-genai` (deployed on **Render**)
- **Database & Auth:** PostgreSQL + `pgvector` (exact per-repo cosine scan; no HNSW index) + GIN FTS + Neon Auth (hosted on **Neon**)
- **Dependencies:** Pinned in [`backend/requirements.txt`](backend/requirements.txt) and locked in [`frontend/package-lock.json`](frontend/package-lock.json)
- **AI Models:** `gemini-embedding-001` (768-dim MRL, L2-normalized) + `gemini-3.5-flash-lite`

## Security Highlights
- Accepts only `https://github.com/<owner>/<repo>` URLs; clones with `subprocess.run(..., shell=False)`, `--depth 1`, `GIT_TERMINAL_PROMPT=0`, per-repo locks, and size/file-count caps (`MAX_REPO_SIZE_MB=200`, `MAX_REPO_FILES=5000`).
- Never executes any code from cloned repositories; disables symlinks/submodules and verifies paths stay strictly inside `repos/`.
- Read-only `/health/db` endpoint (no `CREATE EXTENSION` or DDL at request time).
- Treats retrieved code strictly as untrusted `<code_context>` data to resist prompt injection and verifies every cited `chunk_id` server-side against PostgreSQL.
- Secrets live in gitignored `.env.local` (never committed).

## Local Development

### 1. Environment Variables (`.env.local`)
See [`backend/.env.example`](backend/.env.example) and [`frontend/.env.example`](frontend/.env.example):
- `DATABASE_URL` / `DATABASE_URL_UNPOOLED`
- `NEON_AUTH_BASE_URL` / `NEON_AUTH_JWKS_URL`
- `GEMINI_API_KEY` (Google AI Studio free tier)
- `GEMINI_MODEL` (optional, default `gemini-3.5-flash-lite`)
- `MAX_REPOS_PER_DAY` (default `5`), `MAX_EMBEDS_PER_DAY` (default `10`), `MAX_QUESTIONS_PER_DAY` (default `30`)
- `MAX_REPO_SIZE_MB` (default `200`), `MAX_REPO_FILES` (default `5000`)
- `ALLOWED_ORIGINS` (default `http://localhost:5173,http://127.0.0.1:5173`)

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
