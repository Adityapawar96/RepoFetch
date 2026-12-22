# RepoFetch — Chat with a GitHub Repo

Paste a public GitHub repository URL, ask a question, and get a **grounded answer citing the exact file path and line numbers** — with a clickable side-by-side source code viewer and an `"I don't know"` fallback when the code doesn't support an answer.

## Architecture

```text
GitHub URL ──► Safe Shallow Clone (no code execution)
           ──► File Filter (.js/.jsx, skips node_modules/builds/vendor >120 KB/.env)
           ──► Tree-sitter AST Parser (functions, arrow fns, CommonJS, asyncHandler, hooks, classes)
           ──► Neon PostgreSQL (pgvector HNSW 768-dim + tsvector GIN full-text search)

User Question ──► Hybrid Retrieval (Vector cosine + Postgres FTS length-normed, RRF K=10)
              ──► Gemini Reranker (top 15 candidates scored 0–10)
              ──► Grounded Answer (gemini-3.5-flash-lite, structured JSON)
              ──► Server-Side Citation Verification (chunk IDs mapped back to DB metadata)
              ──► React Chat UI + Clickable Code Viewer (real line numbers)
```

## Retrieval Benchmark (`bradtraversy/proshop-v2`)

Evaluated on **30 questions** (28 answerable file-retrieval questions + 2 unanswerable `NONE` abstention questions) using [`backend/eval/run_eval.py`](backend/eval/run_eval.py):

| Experiment | Hit@1 | Hit@3 | Hit@5 | MRR | Notes |
|---|---:|---:|---:|---:|---|
| 1. Vector *(before parser fix)* | 60.7% (17/28) | 75.0% (21/28) | 85.7% (24/28) | 0.6935 | Dropped `asyncHandler(...)` & `schema.pre(...)` |
| 2. Vector *(after parser fix)* | 89.3% (25/28) | 92.9% (26/28) | 96.4% (27/28) | 0.9137 | **+28.6% Hit@1** from fixing AST parsing |
| 3. Hybrid *(naive `RRF_K=60`, 50/50)* | 39.3% (11/28) | 71.4% (20/28) | 85.7% (24/28) | 0.5482 | Unnormalized FTS biased toward large `.jsx` files |
| 4. Hybrid *(length norm `32`, `1.0`/`0.25`, `K=60`)* | 57.1% (16/28) | 82.1% (23/28) | 85.7% (24/28) | 0.6815 | Flat `K=60` let #10 vec + #1 kw beat #1 vec |
| 5. Hybrid *(length norm `32`, `1.0`/`0.15`, `K=10`)* | 85.7% (24/28) | 96.4% (27/28) | 96.4% (27/28) | 0.8988 | Lifted Hit@3 (`Q26`: #4 → #3) |
| **6. Hybrid + Gemini Reranker *(top 15)*** | **100.0% (28/28)** | **100.0% (28/28)** | **100.0% (28/28)** | **1.0000** | Fixed `Q19`, `Q26`, `Q27` to Rank #1 |

## Tech Stack (All Free Tier)
- **Frontend:** React 19 + Vite (deployed on **Vercel**)
- **Backend:** Python, FastAPI, `psycopg` v3, `google-genai` (deployed on **Render**)
- **Database:** PostgreSQL + `pgvector` + GIN FTS (hosted on **Neon**)
- **Code Parsing:** Tree-sitter (`tree-sitter`, `tree-sitter-javascript`) — extensible `LANGUAGE_CONFIG` registry
- **AI Models:** `gemini-embedding-001` (768-dim MRL, L2-normalized) + `gemini-3.5-flash-lite`

## Security Highlights
- Accepts only `https://github.com/<owner>/<repo>` URLs; clones with `subprocess.run(..., shell=False)` and `--depth 1`.
- Never executes any code from cloned repositories; disables symlinks/submodules and verifies paths stay inside `repos/`.
- Skips `.env*`, lock files, `node_modules`, build folders, and large (>120 KB) vendor JS bundles.
- Treats retrieved code strictly as untrusted `<code_context>` data to prevent prompt injection.
- Verifies all cited `chunk_id` values server-side against PostgreSQL — the LLM cannot invent file paths or line numbers.
- Secrets live in gitignored `.env.local` (never committed).

## Local Development

### 1. Environment Variables (`e:\RepoFetch\.env.local`)
See [`backend/.env.example`](backend/.env.example) and [`frontend/.env.example`](frontend/.env.example):
- `DATABASE_URL` (pooled Neon URL)
- `DATABASE_URL_UNPOOLED` (direct Neon URL for schema/index creation)
- `GEMINI_API_KEY` (Google AI Studio free tier)
- `GEMINI_MODEL` (optional, default `gemini-3.5-flash-lite`)
- `ALLOWED_ORIGINS` (optional, default `http://localhost:5173,http://127.0.0.1:5173`)

### 2. Backend
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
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

### 4. Run Evaluation
```powershell
cd backend
python -m eval.run_eval --repo-id 6 --questions eval/proshop_questions.json --mode hybrid_rerank --top-k 5 --delay 4.5 --out eval/results_proshop_rerank.json
```

## Free Deployment (Neon + Render + Vercel)
1. **Push this repo to GitHub** (verify `.env.local`, `.neon`, `venv/`, `node_modules/`, and `repos/` are ignored).
2. **Backend on Render:** New → **Web Service** (or Blueprint using [`render.yaml`](render.yaml)) → Root Directory: `backend` → Build: `pip install -r requirements.txt` → Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT` → add env vars (`PYTHON_VERSION=3.13.2`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `ALLOWED_ORIGINS=https://your-app.vercel.app`).
3. **Frontend on Vercel:** New Project → Root Directory: `frontend` → Framework: `Vite` → add env var `VITE_API_URL=https://your-api.onrender.com` → Deploy.
4. Copy your final Vercel URL back into Render's `ALLOWED_ORIGINS` and redeploy Render.
