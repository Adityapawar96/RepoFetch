// Deterministic mock backend + Neon Auth harness for zero-quota, zero-mutation QA.
import fs from "node:fs";
import path from "node:path";

// Tiny valid 1x1-scaled placeholder PNG (renders cleanly in DocumentViewer img tag)
const FAKE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAWklEQVR42u3PQQ0AMAzAsPKf+e04w2gQhK5V9wH3AgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIfAWX+gH9e4Y18QAAAABJRU5ErkJggg==",
  "base64"
);

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}

export const FAKE_TOKEN = `${b64url({ alg: "EdDSA", typ: "JWT" })}.${b64url({
  sub: "qa-test-user-001",
  email: "qa-tester@example.com",
  name: "QA Tester",
  exp: Math.floor(Date.now() / 1000) + 3600,
})}.qa-sig`;

export const QA_USER = {
  id: "qa-test-user-001",
  user_id: "qa-test-user-001",
  email: "qa-tester@example.com",
  name: "QA Tester",
  emailVerified: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

export function sampleRepos() {
  return [
    {
      repo_id: 101,
      owner: "qa-org",
      name: "demo-python-app",
      url: "https://github.com/qa-org/demo-python-app",
      commit_sha: "abc1234",
      file_count: 14,
      chunk_count: 42,
      languages: { python: 10, markdown: 2, json: 2 },
      skipped_count: 3,
      skipped_summary: { skipped_dir: 1, lock_file: 1, binary_or_media: 1 },
      skipped_files: [{ path: ".git/", reason: "skipped_dir" }],
      index_status: "ready",
      index_message: "Ready (42/42 chunks embedded).",
      embed_done: 42,
      embed_total: 42,
    },
    {
      repo_id: 102,
      owner: "very-long-organization-name-for-overflow-testing",
      name: "ultra-long-repository-name-to-verify-truncation-and-wrapping-behavior",
      url: "https://github.com/very-long-organization-name-for-overflow-testing/ultra-long-repository-name-to-verify-truncation-and-wrapping-behavior",
      commit_sha: "def5678",
      file_count: 64,
      chunk_count: 210,
      languages: { javascript: 40, jsx: 20, css: 4 },
      skipped_count: 5,
      skipped_summary: { skipped_dir: 2, lock_file: 3 },
      skipped_files: [],
      index_status: "ready",
      index_message: "Ready (210/210 chunks embedded).",
      embed_done: 210,
      embed_total: 210,
    },
  ];
}

export function sampleMessages101() {
  return [
    {
      id: "m-1",
      role: "user",
      text: "How is authentication verified?",
      created_at: "2026-12-28T10:00:00Z",
    },
    {
      id: "m-2",
      role: "assistant",
      found: true,
      model: "gemini-3.5-flash-lite",
      text:
        "Requests are authenticated using Bearer JWTs verified against Neon Auth JWKS [src/auth/verify_token_service.py:10-28].\n\n" +
        "- Extracts the `Authorization` header in `src/auth/verify_token_service.py` [src/auth/verify_token_service.py:10-28].\n" +
        "- Enforces per-user RLS scoping in `src/db/session.py` [src/db/session.py:5-19].\n" +
        "- Missing citations trigger a stale-code message [src/legacy/deleted_handler.py:1-12].",
      citations: [
        {
          chunk_id: 5001,
          file_path: "src/auth/verify_token_service.py",
          language: "python",
          symbol_name: "verify_bearer_token",
          chunk_type: "function",
          start_line: 10,
          end_line: 28,
          score: 0.94,
        },
        {
          chunk_id: 5002,
          file_path: "src/db/session.py",
          language: "python",
          symbol_name: "get_user_connection",
          chunk_type: "function",
          start_line: 5,
          end_line: 19,
          score: 0.87,
        },
        {
          chunk_id: 5999,
          file_path: "src/legacy/deleted_handler.py",
          language: "python",
          symbol_name: "old_auth",
          chunk_type: "function",
          start_line: 1,
          end_line: 12,
          score: 0.72,
        },
      ],
      created_at: "2026-12-28T10:00:02Z",
    },
  ];
}

export function sampleDocs() {
  return [
    {
      doc_id: 201,
      filename: "Typed_Guide.pdf",
      file_ext: "pdf",
      mime_type: "application/pdf",
      size_bytes: 184320,
      page_count: 3,
      status: "ready",
      status_message: "Ready (3 pages, 8 chunks).",
      ocr_done: 0,
      ocr_total: 0,
      embed_done: 8,
      embed_total: 8,
      warnings: [],
      error_message: "",
    },
    {
      doc_id: 202,
      filename: "मराठी_परिपत्रक.png",
      file_ext: "png",
      mime_type: "image/png",
      size_bytes: 49152,
      page_count: 1,
      status: "ready",
      status_message: "Ready (1 page, 2 chunks).",
      ocr_done: 1,
      ocr_total: 1,
      embed_done: 2,
      embed_total: 2,
      warnings: ["Page 1: Some parts were marked [unclear] — verify against the original page."],
      error_message: "",
    },
    {
      doc_id: 203,
      filename: "Failed_Scan.pdf",
      file_ext: "pdf",
      mime_type: "application/pdf",
      size_bytes: 512000,
      page_count: 12,
      status: "failed",
      status_message: "Gemini rate limit hit. Progress is saved — click Retry in a minute to resume.",
      ocr_done: 4,
      ocr_total: 12,
      embed_done: 0,
      embed_total: 0,
      warnings: [],
      error_message: "Gemini rate limit hit. Progress is saved — click Retry in a minute to resume.",
    },
  ];
}

export function sampleDocMessages() {
  return [
    {
      id: "dm-1",
      role: "user",
      text: "वाचनालयाची वेळ काय आहे आणि कोणत्या भागात अस्पष्ट मजकूर आहे?",
      doc_ids: [201, 202],
      created_at: "2026-12-28T10:10:00Z",
    },
    {
      id: "dm-2",
      role: "assistant",
      found: true,
      model: "gemini-3.5-flash-lite",
      text:
        "मुख्य माहिती खालीलप्रमाणे आहे:\n\n" +
        "- **वेळ:** सकाळी ०८:०० ते रात्री ०८:३० [मराठी_परिपत्रक.png, p. 1].\n" +
        "- **अस्पष्ट भाग:** स्वाक्षरी शेजारील तारीख [unclear] आहे [मराठी_परिपत्रक.png, p. 1].\n" +
        "- **होस्टेल गेट:** रात्री १०:३० वाजता बंद होते [Typed_Guide.pdf, p. 2].\n\n" +
        "| दस्तऐवज | विषय | पृष्ठ |\n" +
        "| --- | --- | --- |\n" +
        "| मराठी_परिपत्रक.png | वाचनालय वेळ | 1 |\n" +
        "| Typed_Guide.pdf | चेक-इन नियम | 2 |",
      citations: [
        { doc_id: 202, filename: "मराठी_परिपत्रक.png", page_number: 1, section_heading: "सार्वजनिक वाचनालय सूचना" },
        { doc_id: 201, filename: "Typed_Guide.pdf", page_number: 2, section_heading: "Hostel Gate Timing" },
      ],
      created_at: "2026-12-28T10:10:03Z",
    },
  ];
}

export function generateLargePythonCode(lines = 2000) {
  const out = ['"""Very large synthetic module for Shiki performance QA."""', ""];
  for (let i = 1; i <= lines; i += 1) {
    if (i % 40 === 0) {
      out.push(`def process_batch_${i}(records: list[dict], threshold: float = 0.75) -> dict:`);
      out.push(`    """Process batch ${i} with very long line: ${"x_long_identifier_name_".repeat(6)}."""`);
    } else {
      out.push(`    val_${i} = (${i} * 3 + 7) / max(1, threshold)  # line ${i} verification marker`);
    }
  }
  return out.join("\n");
}

export async function installMockBackend(page, options = {}) {
  const state = {
    signedIn: options.signedIn ?? true,
    repos: structuredClone(options.repos ?? sampleRepos()),
    messages: structuredClone(options.messages ?? { 101: sampleMessages101(), 102: [] }),
    documents: structuredClone(options.documents ?? sampleDocs()),
    docMessages: structuredClone(options.docMessages ?? sampleDocMessages()),
    usage: structuredClone(
      options.usage ?? {
        repos_added: 2,
        repos_limit: 5,
        questions_asked: 3,
        questions_limit: 30,
      }
    ),
    statusOverrides: options.statusOverrides ?? {},
    handlers: options.handlers ?? {},
    requests: [],
  };

  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();
    const isLocalApp =
      (url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
      url.port === "4173";

    if (isLocalApp) {
      return route.continue();
    }

    // Never hit Google Fonts or external hosts in mock QA except cleanly fulfilling
    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
      return route.abort();
    }

    const reqOrigin = req.headers()["origin"] || "http://127.0.0.1:4173";
    const reqAllowHeaders =
      req.headers()["access-control-request-headers"] || "Content-Type, Authorization";
    const corsHeaders = {
      "Access-Control-Allow-Origin": reqOrigin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": reqAllowHeaders,
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      Vary: "Origin",
    };

    if (method === "OPTIONS") {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }

    // ---- Mock Neon Auth endpoints ----
    if (pathname.endsWith("/get-session")) {
      state.requests.push({ method, pathname });
      if (!state.signedIn) {
        return route.fulfill({ status: 200, headers: corsHeaders, json: null });
      }
      return route.fulfill({
        status: 200,
        headers: corsHeaders,
        json: { session: { id: "qa-sess-1", userId: QA_USER.id }, user: QA_USER },
      });
    }
    if (pathname.endsWith("/token")) {
      if (!state.signedIn) {
        return route.fulfill({ status: 401, headers: corsHeaders, json: { error: "Unauthorized" } });
      }
      return route.fulfill({ status: 200, headers: corsHeaders, json: { token: FAKE_TOKEN } });
    }
    if (pathname.includes("/sign-in/email")) {
      const body = req.postDataJSON?.() || {};
      if (state.handlers.signIn) return state.handlers.signIn(route, body, state, corsHeaders);
      if (body.password === "wrong-pass") {
        return route.fulfill({
          status: 401,
          headers: corsHeaders,
          json: { message: "Invalid email or password." },
        });
      }
      state.signedIn = true;
      return route.fulfill({
        status: 200,
        headers: corsHeaders,
        json: { user: QA_USER, token: FAKE_TOKEN },
      });
    }
    if (pathname.includes("/sign-up/email")) {
      const body = req.postDataJSON?.() || {};
      if (state.handlers.signUp) return state.handlers.signUp(route, body, state, corsHeaders);
      state.signedIn = true;
      return route.fulfill({
        status: 200,
        headers: corsHeaders,
        json: { user: { ...QA_USER, email: body.email, name: body.name }, token: FAKE_TOKEN },
      });
    }
    if (pathname.includes("/sign-in/social")) {
      const body = req.postDataJSON?.() || {};
      return route.fulfill({
        status: 200,
        headers: corsHeaders,
        json: { error: { message: `OAuth (${body.provider}) mocked in QA mode — no external redirect.` } },
      });
    }
    if (pathname.includes("/sign-out")) {
      state.signedIn = false;
      return route.fulfill({ status: 200, headers: corsHeaders, json: { success: true } });
    }

    // ---- Mock RepoFetch FastAPI backend ----
    const isApiPath =
      pathname === "/me" ||
      pathname === "/repos" ||
      pathname.startsWith("/repos/") ||
      pathname === "/documents" ||
      pathname.startsWith("/documents/");
    if (
      (url.hostname === "127.0.0.1" && url.port === "8000") ||
      url.hostname.endsWith(".onrender.com") ||
      (isApiPath && !pathname.includes("/auth/"))
    ) {
      state.requests.push({ method, pathname });
      if (state.handlers.custom) {
        const handled = await state.handlers.custom(route, method, pathname, req, state, corsHeaders);
        if (handled) return;
      }

      if (!state.signedIn) {
        return route.fulfill({
          status: 401,
          headers: corsHeaders,
          json: { detail: "Session expired. Please sign in again." },
        });
      }

      if (pathname === "/me" && method === "GET") {
        return route.fulfill({
          status: 200,
          headers: corsHeaders,
          json: { user: QA_USER, usage: state.usage },
        });
      }
      if (pathname === "/repos" && method === "GET") {
        return route.fulfill({ status: 200, headers: corsHeaders, json: state.repos });
      }
      if (pathname === "/repos/ingest" && method === "POST") {
        const body = req.postDataJSON?.() || {};
        if (state.handlers.ingest) return state.handlers.ingest(route, body, state, corsHeaders);
        const match = (body.url || "").match(/^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
        if (!match) {
          return route.fulfill({
            status: 400,
            headers: corsHeaders,
            json: { detail: "Invalid URL. Please provide a public GitHub URL like https://github.com/owner/repo" },
          });
        }
        const dup = state.repos.find((r) => r.url === `https://github.com/${match[1]}/${match[2]}`);
        if (dup) {
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              ...dup,
              files_scanned: dup.file_count,
              files_indexed: dup.file_count,
              chunks_saved: dup.chunk_count,
              chunks_reused: dup.chunk_count,
              chunks_needing_embed: 0,
              reused_shared_repo: true,
            },
          });
        }
        if (state.usage.repos_added >= state.usage.repos_limit) {
          return route.fulfill({
            status: 429,
            headers: corsHeaders,
            json: { detail: `Daily repo limit reached (${state.usage.repos_limit}/day). Try again tomorrow.` },
          });
        }
        const newId = Math.max(100, ...state.repos.map((r) => r.repo_id)) + 1;
        const repo = {
          repo_id: newId,
          owner: match[1],
          name: match[2],
          url: `https://github.com/${match[1]}/${match[2]}`,
          commit_sha: "new1234",
          file_count: 12,
          chunk_count: 24,
          languages: { typescript: 8, markdown: 4 },
          skipped_count: 1,
          skipped_summary: { skipped_dir: 1 },
          skipped_files: [],
          index_status: "embedding",
          index_message: "Queued embedding (24 chunks remaining)...",
          embed_done: 0,
          embed_total: 24,
        };
        state.repos.unshift(repo);
        state.messages[newId] = [];
        state.usage.repos_added += 1;
        return route.fulfill({
          status: 200,
          headers: corsHeaders,
          json: {
            ...repo,
            files_scanned: 12,
            files_indexed: 12,
            chunks_saved: 24,
            chunks_reused: 0,
            chunks_needing_embed: 24,
            reused_shared_repo: false,
          },
        });
      }

      const repoAction = pathname.match(/^\/repos\/(\d+)(?:\/(.*))?$/);
      if (repoAction) {
        const repoId = Number(repoAction[1]);
        const sub = repoAction[2] || "";

        if (!sub && method === "DELETE") {
          state.repos = state.repos.filter((r) => r.repo_id !== repoId);
          delete state.messages[repoId];
          return route.fulfill({ status: 200, headers: corsHeaders, json: { removed: true, repo_id: repoId } });
        }
        if (sub === "embed" && method === "POST") {
          if (state.handlers.embed) return state.handlers.embed(route, repoId, state, corsHeaders);
          const repo = state.repos.find((r) => r.repo_id === repoId);
          if (repo) {
            repo.index_status = "ready";
            repo.embed_done = repo.chunk_count;
            repo.embed_total = repo.chunk_count;
            repo.index_message = `Ready (${repo.chunk_count}/${repo.chunk_count} chunks embedded).`;
          }
          return route.fulfill({
            status: 202,
            headers: corsHeaders,
            json: {
              repo_id: repoId,
              started: false,
              index_status: "ready",
              total_embedded: repo?.chunk_count || 24,
              total_chunks: repo?.chunk_count || 24,
            },
          });
        }
        if (sub === "embed/stop" && method === "POST") {
          const repo = state.repos.find((r) => r.repo_id === repoId);
          if (repo) {
            repo.index_status = "stopped";
            repo.index_message = `Stopped at ${repo.embed_done}/${repo.embed_total} chunks. Completed batches are saved — click Re-index to resume.`;
          }
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              repo_id: repoId,
              stopped: true,
              index_status: "stopped",
              index_message: repo?.index_message || "Stopped.",
              embed_done: repo?.embed_done || 0,
              embed_total: repo?.embed_total || 0,
            },
          });
        }
        if (sub === "reindex" && method === "POST") {
          if (state.handlers.reindex) return state.handlers.reindex(route, repoId, state, corsHeaders);
          const repo = state.repos.find((r) => r.repo_id === repoId);
          if (repo) {
            repo.index_status = "ready";
            repo.embed_done = repo.chunk_count;
            repo.embed_total = repo.chunk_count;
          }
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              repo_id: repoId,
              index_status: "ready",
              files_indexed: repo?.file_count || 10,
              chunks_reused: repo?.chunk_count || 20,
            },
          });
        }
        if (sub === "status" && method === "GET") {
          if (state.handlers.status) return state.handlers.status(route, repoId, state, corsHeaders);
          const ov = state.statusOverrides[repoId];
          if (ov) return route.fulfill({ status: 200, headers: corsHeaders, json: ov });
          const repo = state.repos.find((r) => r.repo_id === repoId);
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              repo_id: repoId,
              index_status: repo?.index_status || "ready",
              index_message: repo?.index_message || "Ready.",
              embed_done: repo?.embed_done || 0,
              embed_total: repo?.embed_total || 0,
              total_chunks: repo?.chunk_count || 0,
              total_embedded: repo?.embed_done || 0,
              cooldown_seconds: 0,
              reset_at: null,
            },
          });
        }
        if (sub === "messages" && method === "GET") {
          return route.fulfill({ status: 200, headers: corsHeaders, json: state.messages[repoId] || [] });
        }
        if (sub === "messages" && method === "DELETE") {
          state.messages[repoId] = [];
          return route.fulfill({ status: 200, headers: corsHeaders, json: { cleared: true, deleted_count: 2 } });
        }
        if (sub === "ask" && method === "POST") {
          const body = req.postDataJSON?.() || {};
          if (state.handlers.ask) return state.handlers.ask(route, repoId, body, state, corsHeaders);
          if (!(body.question || "").trim()) {
            return route.fulfill({ status: 400, headers: corsHeaders, json: { detail: "Question cannot be empty." } });
          }
          if ((body.question || "").length > 1000) {
            return route.fulfill({ status: 422, headers: corsHeaders, json: { detail: "Question exceeds 1000 characters." } });
          }
          if (state.usage.questions_asked >= state.usage.questions_limit) {
            return route.fulfill({
              status: 429,
              headers: corsHeaders,
              json: { detail: `Daily question limit reached (${state.usage.questions_limit}/day). Try again tomorrow.` },
            });
          }
          state.usage.questions_asked += 1;
          const isIdk = /stripe|billing|unrelated/i.test(body.question);
          const uMsg = { id: `u-${Date.now()}`, role: "user", text: body.question };
          const aMsg = {
            id: `a-${Date.now()}`,
            role: "assistant",
            found: !isIdk,
            model: "gemini-3.5-flash-lite",
            text: isIdk
              ? "I don't know — the indexed code does not contain any Stripe or billing implementation."
              : `Answer for repo ${repoId}: verified inside \`src/auth/verify_token_service.py\` [src/auth/verify_token_service.py:10-28].`,
            citations: isIdk ? [] : sampleMessages101()[1].citations.slice(0, 1),
          };
          state.messages[repoId] = [...(state.messages[repoId] || []), uMsg, aMsg];
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              ...aMsg,
              user_message: uMsg,
              assistant_message: aMsg,
              questions_used_today: state.usage.questions_asked,
              questions_limit: state.usage.questions_limit,
            },
          });
        }
        const chunkMatch = sub.match(/^chunks\/(\d+)$/);
        if (chunkMatch && method === "GET") {
          const cid = Number(chunkMatch[1]);
          if (state.handlers.chunk) return state.handlers.chunk(route, repoId, cid, state, corsHeaders);
          if (cid === 5999) {
            return route.fulfill({
              status: 404,
              headers: corsHeaders,
              json: { detail: "This code changed since the answer was given." },
            });
          }
          if (cid === 5002) {
            return route.fulfill({
              status: 200,
              headers: corsHeaders,
              json: {
                id: 5002,
                file_path: "src/db/session.py",
                language: "python",
                symbol_name: "get_user_connection",
                chunk_type: "function",
                start_line: 5,
                end_line: 19,
                context_start_line: 1,
                context_content:
                  "from contextlib import contextmanager\nimport psycopg\n\n@contextmanager\ndef get_user_connection(user_id: str):\n    if not user_id:\n        raise ValueError('user_id required')\n    conn = psycopg.connect(DATABASE_URL)\n    try:\n        with conn.cursor() as cur:\n            cur.execute('SET LOCAL ROLE repofetch_rls;')\n            cur.execute(\"SELECT set_config('app.user_id', %s, true);\", (user_id,))\n        yield conn\n        conn.commit()\n    finally:\n        conn.close()",
                content: "def get_user_connection(user_id: str): ...",
              },
            });
          }
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              id: cid,
              file_path: "src/auth/verify_token_service.py",
              language: "python",
              symbol_name: "verify_bearer_token",
              chunk_type: "function",
              start_line: 10,
              end_line: 28,
              context_start_line: 1,
              context_content: [
                "import jwt",
                "from fastapi import HTTPException",
                "",
                "JWKS_CLIENT = jwt.PyJWKClient('https://auth.example/.well-known/jwks.json')",
                "",
                "# Unbroken very long line test: " + "very_long_token_validation_segment_".repeat(5),
                "",
                "def extract_bearer(header: str) -> str:",
                "    return header.split(' ', 1)[1].strip()",
                "def verify_bearer_token(authorization: str) -> dict:",
                "    if not authorization or not authorization.startswith('Bearer '):",
                "        raise HTTPException(status_code=401, detail='Missing bearer token')",
                "    token = extract_bearer(authorization)",
                "    signing_key = JWKS_CLIENT.get_signing_key_from_jwt(token)",
                "    payload = jwt.decode(token, signing_key.key, algorithms=['EdDSA'])",
                "    user_id = payload.get('sub')",
                "    if not user_id:",
                "        raise HTTPException(status_code=401, detail='Invalid token subject')",
                "    return {'user_id': user_id, 'email': payload.get('email')}",
              ].join("\n"),
              content: "def verify_bearer_token(authorization: str) -> dict: ...",
            },
          });
        }
      }

      // ---- Documents API ----
      if (pathname === "/documents" && method === "GET") {
        return route.fulfill({
          status: 200,
          headers: corsHeaders,
          json: {
            documents: state.documents,
            limits: { max_mb: 10, max_pages: 100, max_docs: 10 },
          },
        });
      }
      if (pathname === "/documents/upload" && method === "POST") {
        if (state.handlers.uploadDoc) return state.handlers.uploadDoc(route, req, state, corsHeaders);
        const newDoc = {
          doc_id: 300 + state.documents.length,
          filename: "uploaded_notes.txt",
          file_ext: "txt",
          mime_type: "text/plain",
          size_bytes: 1024,
          page_count: 1,
          status: "ready",
          status_message: "Ready (1 page, 1 chunk).",
          ocr_done: 0,
          ocr_total: 0,
          embed_done: 1,
          embed_total: 1,
          warnings: [],
          error_message: "",
        };
        state.documents.unshift(newDoc);
        return route.fulfill({
          status: 200,
          headers: corsHeaders,
          json: { uploaded: [newDoc], errors: [] },
        });
      }
      if (pathname === "/documents/chat/messages" && method === "GET") {
        return route.fulfill({ status: 200, headers: corsHeaders, json: state.docMessages });
      }
      if (pathname === "/documents/chat/messages" && method === "DELETE") {
        state.docMessages = [];
        return route.fulfill({ status: 200, headers: corsHeaders, json: { cleared: true, deleted_count: 2 } });
      }
      if (pathname === "/documents/ask" && method === "POST") {
        const body = req.postDataJSON?.() || {};
        if (state.handlers.askDocs) return state.handlers.askDocs(route, body, state, corsHeaders);
        state.usage.questions_asked += 1;
        const uMsg = { id: `du-${Date.now()}`, role: "user", text: body.question, doc_ids: body.doc_ids || [201, 202] };
        const aMsg = {
          id: `da-${Date.now()}`,
          role: "assistant",
          found: true,
          model: "gemini-3.5-flash-lite",
          text: "Answer from selected documents [Typed_Guide.pdf, p. 2]. Note: [unclear] stamp detected.",
          citations: [{ doc_id: 201, filename: "Typed_Guide.pdf", page_number: 2, section_heading: "Rules" }],
        };
        state.docMessages.push(uMsg, aMsg);
        return route.fulfill({
          status: 200,
          headers: corsHeaders,
          json: {
            ...aMsg,
            user_message: uMsg,
            assistant_message: aMsg,
            questions_used_today: state.usage.questions_asked,
            questions_limit: state.usage.questions_limit,
          },
        });
      }
      const docAction = pathname.match(/^\/documents\/(\d+)(?:\/(.*))?$/);
      if (docAction) {
        const docId = Number(docAction[1]);
        const sub = docAction[2] || "";
        if (!sub && method === "DELETE") {
          state.documents = state.documents.filter((d) => d.doc_id !== docId);
          return route.fulfill({ status: 200, headers: corsHeaders, json: { deleted: true, doc_id: docId } });
        }
        if (sub === "retry" && method === "POST") {
          const d = state.documents.find((x) => x.doc_id === docId);
          if (d) {
            d.status = "ready";
            d.error_message = "";
            d.status_message = "Ready (resumed).";
          }
          return route.fulfill({ status: 200, headers: corsHeaders, json: d || {} });
        }
        const pageImgMatch = sub.match(/^pages\/(\d+)\/image$/);
        if (pageImgMatch && method === "GET") {
          return route.fulfill({ status: 200, headers: corsHeaders, contentType: "image/png", body: FAKE_PNG });
        }
        const pageMatch = sub.match(/^pages\/(\d+)$/);
        if (pageMatch && method === "GET") {
          const pnum = Number(pageMatch[1]);
          const doc = state.documents.find((d) => d.doc_id === docId) || sampleDocs()[0];
          const isMarathi = doc.doc_id === 202;
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            json: {
              doc_id: doc.doc_id,
              filename: doc.filename,
              file_ext: doc.file_ext,
              page_number: pnum,
              page_count: doc.page_count || 1,
              method: isMarathi ? "ocr" : "text",
              has_image: true,
              warnings: isMarathi
                ? ["Some parts were marked [unclear] — verify against the original page."]
                : [],
              extracted_text: isMarathi
                ? "## सार्वजनिक वाचनालय सूचना\n\nदिनांक: १५ एप्रिल २०२६\nवाचनालयाची नवीन वेळ: सकाळी ०८:०० ते रात्री ०८:३०.\nस्वाक्षरी: [unclear]\n\n| शुल्क प्रकार | रक्कम |\n| --- | --- |\n| सामान्य | रुपये ६०० |\n| विद्यार्थी | रुपये ३०० |"
                : `## Section ${pnum}\n\nThis is page ${pnum} of **${doc.filename}**. Contains clear policy text and Hindi sample: ग्राहक संख्या ४२.\n\n- Check-in opens at 09:00 AM\n- Quiet hours start at 11:00 PM`,
            },
          });
        }
      }

      return route.fulfill({ status: 404, headers: corsHeaders, json: { detail: `Unmocked: ${method} ${pathname}` } });
    }

    return route.abort();
  });

  return state;
}

export function saveShotPath(name) {
  const dir = path.resolve("screenshots");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${name}.png`);
}
