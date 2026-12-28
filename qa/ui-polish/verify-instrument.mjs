import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { installMockBackend, sampleRepos } from "../helpers/mockBackend.js";

const OUT_DIR = path.resolve("ui-polish/instrument");
const VID_DIR = path.resolve("ui-polish/instrument/recordings");
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(VID_DIR, { recursive: true });

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:4173";

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(t);
    document.documentElement.style.colorScheme = t;
    try { localStorage.setItem("repofetch-theme", t); } catch {}
  }, theme);
  await page.waitForTimeout(180);
}

const SAME_FILE_MSGS = [
  { id: "m-1", role: "user", text: "How is auth verified and where are tokens validated?" },
  {
    id: "m-2",
    role: "assistant",
    found: true,
    text:
      "Requests pass through the authentication middleware and verifier service [services/platform/identity/authentication/middleware/verify_token_service.py:10-16].\n\n" +
      "- Extracts the `Authorization` header and checks prefix [services/platform/identity/authentication/middleware/verify_token_service.py:10-16].\n" +
      "- Validates the EdDSA signature and `sub` claim [services/platform/identity/authentication/middleware/verify_token_service.py:19-24].\n" +
      "- Opens a scoped RLS database session [src/db/session.py:5-13].",
    citations: [
      { chunk_id: 6001, file_path: "services/platform/identity/authentication/middleware/verify_token_service.py", language: "python", symbol_name: "extract_and_check_bearer", chunk_type: "function", start_line: 10, end_line: 16, score: 0.96 },
      { chunk_id: 6002, file_path: "services/platform/identity/authentication/middleware/verify_token_service.py", language: "python", symbol_name: "verify_eddsa_payload", chunk_type: "function", start_line: 19, end_line: 24, score: 0.92 },
      { chunk_id: 6003, file_path: "src/db/session.py", language: "python", symbol_name: "get_user_connection", chunk_type: "function", start_line: 5, end_line: 13, score: 0.88 },
    ],
  },
];

const LONG_PYTHON = [
  "import jwt",
  "from fastapi import HTTPException",
  "",
  "JWKS_CLIENT = jwt.PyJWKClient('https://auth.example/.well-known/jwks.json')",
  "",
  "# Extremely long comment: " + "very_long_segment_".repeat(8),
  "",
  "def extract_bearer(header: str) -> str:",
  "    return header.split(' ', 1)[1].strip()",
  "def extract_and_check_bearer(authorization: str) -> str:",
  "    if not authorization:",
  "        raise HTTPException(status_code=401, detail='Missing header')",
  "    if not authorization.startswith('Bearer '):",
  "        raise HTTPException(status_code=401, detail='Invalid scheme')",
  "    token = extract_bearer(authorization)",
  "    return token",
  "",
  "# Verify cryptographic signature against JWKS",
  "def verify_eddsa_payload(token: str) -> dict:",
  "    signing_key = JWKS_CLIENT.get_signing_key_from_jwt(token)",
  "    payload = jwt.decode(token, signing_key.key, algorithms=['EdDSA'])",
  "    if not payload.get('sub'):",
  "        raise HTTPException(status_code=401, detail='Missing subject')",
  "    return {'user_id': payload['sub']}",
].join("\n");

function chunkHandler() {
  return async (route, repoId, cid, st, cors) => {
    if (cid === 6001 || cid === 6002) {
      return route.fulfill({
        status: 200,
        headers: cors,
        json: {
          id: cid,
          file_path: "services/platform/identity/authentication/middleware/verify_token_service.py",
          language: "python",
          symbol_name: cid === 6001 ? "extract_and_check_bearer" : "verify_eddsa_payload",
          chunk_type: "function",
          start_line: cid === 6001 ? 10 : 19,
          end_line: cid === 6001 ? 16 : 24,
          context_start_line: 1,
          context_content: LONG_PYTHON,
          content: LONG_PYTHON,
        },
      });
    }
    return route.fulfill({
      status: 200,
      headers: cors,
      json: {
        id: cid,
        file_path: "src/db/session.py",
        language: "python",
        symbol_name: "get_user_connection",
        chunk_type: "function",
        start_line: 5,
        end_line: 13,
        context_start_line: 1,
        context_content: "from contextlib import contextmanager\nimport psycopg\n\n@contextmanager\ndef get_user_connection(user_id: str):\n    if not user_id:\n        raise ValueError('user_id required')\n    conn = psycopg.connect(DATABASE_URL)\n    with conn.cursor() as cur:\n        cur.execute('SET LOCAL ROLE repofetch_rls;')\n        cur.execute(\"SELECT set_config('app.user_id', %s, true);\", (user_id,))\n    yield conn\n    conn.commit()",
        content: "def get_user_connection(): ...",
      },
    });
  };
}

async function run() {
  const browser = await chromium.launch();
  const report = {
    consoleErrors: [],
    cspErrors: [],
    gutterTrackOnNewFile: false,
    gutterTrackOnSameFile: false,
    overflow390LongPath: null,
    reducedMotionVerified: false,
    metrics: {},
  };

  try {
    for (const theme of ["light", "dark"]) {
      // Auth
      {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();
        await page.addInitScript((t) => { try { localStorage.setItem("repofetch-theme", t); } catch {} }, theme);
        await installMockBackend(page, { signedIn: false });
        await page.goto(BASE_URL, { waitUntil: "networkidle" });
        await setTheme(page, theme);
        await page.getByRole("heading", { name: /Sign in to your workspace/i }).waitFor();
        await page.screenshot({ path: path.join(OUT_DIR, `auth-1440-${theme}.png`) });
        await ctx.close();
      }

      // Desktop full flow + video + metrics
      {
        const ctx = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          recordVideo: { dir: VID_DIR, size: { width: 1280, height: 800 } },
        });
        const page = await ctx.newPage();
        page.on("console", (m) => {
          if (m.type() === "error") report.consoleErrors.push(m.text());
          if (/content security policy|csp/i.test(m.text())) report.cspErrors.push(m.text());
        });
        await page.addInitScript((t) => {
          try { localStorage.setItem("repofetch-theme", t); localStorage.removeItem("rf-panels"); localStorage.removeItem("rf-section"); } catch {}
        }, theme);
        await installMockBackend(page, {
          signedIn: true,
          repos: [
            sampleRepos()[0],
            { ...sampleRepos()[1], name: "long-monorepo-service-indexer-example", index_status: "cooling_down", embed_done: 126, embed_total: 210 },
          ],
          messages: { 101: SAME_FILE_MSGS, 102: [] },
          handlers: { chunk: chunkHandler() },
        });
        await page.goto(BASE_URL, { waitUntil: "networkidle" });
        await setTheme(page, theme);

        await page.evaluate(() => {
          window.__perf = { cls: 0, maxEvent: 0, loafCount: 0, maxLoaf: 0 };
          try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
          try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.maxEvent = Math.max(window.__perf.maxEvent, e.duration); }).observe({ type: "event", buffered: false, durationThreshold: 16 }); } catch {}
          try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__perf.loafCount += 1; window.__perf.maxLoaf = Math.max(window.__perf.maxLoaf, e.duration); } }).observe({ type: "long-animation-frame", buffered: true }); } catch {}
        });

        await page.getByRole("heading", { name: /Add a public GitHub repo/i }).waitFor();
        await page.screenshot({ path: path.join(OUT_DIR, `home-1440-${theme}.png`) });

        await page.locator('button[title="qa-org/demo-python-app"]').click();
        await page.getByText(/authentication middleware/).waitFor();
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(OUT_DIR, `repo-chat-1440-${theme}.png`) });

        await page.getByRole("button", { name: /View citation 1:/i }).first().click();
        await page.getByText("extract_and_check_bearer").first().waitFor();
        await page.waitForTimeout(450);
        if ((await page.locator(".rf-gutter-track").count()) > 0) report.gutterTrackOnNewFile = true;
        await page.screenshot({ path: path.join(OUT_DIR, `repo-code-1440-${theme}.png`) });

        await page.getByRole("button", { name: /View citation 2:/i }).first().click();
        await page.getByText("verify_eddsa_payload").first().waitFor();
        await page.waitForTimeout(450);
        if ((await page.locator(".rf-gutter-track").count()) > 0) report.gutterTrackOnSameFile = true;
        await page.screenshot({ path: path.join(OUT_DIR, `same-file-gutter-1440-${theme}.png`) });

        await page.locator('button[title="QA Tester menu"]').click();
        await page.getByRole("menu").waitFor();
        await page.waitForTimeout(280);
        await page.screenshot({ path: path.join(OUT_DIR, `user-menu-1440-${theme}.png`) });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);

        await page.getByRole("tab", { name: "Documents" }).click();
        await page.getByText(/मुख्य माहिती खालीलप्रमाणे आहे/).waitFor();
        await page.getByRole("button", { name: /View citation 1:/i }).first().click();
        await page.getByText("Original page", { exact: true }).waitFor();
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(OUT_DIR, `docs-viewer-1440-${theme}.png`) });

        if (theme === "light") report.metrics = await page.evaluate(() => window.__perf);

        const vid = page.video();
        await ctx.close();
        if (vid) fs.renameSync(await vid.path(), path.join(VID_DIR, `instrument-1440-${theme}.webm`));
      }
    }

    // Mobile 390px long paths (light & dark)
    for (const theme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.addInitScript((t) => { try { localStorage.setItem("repofetch-theme", t); } catch {} }, theme);
      await installMockBackend(page, {
        signedIn: true,
        messages: { 101: SAME_FILE_MSGS, 102: [] },
        handlers: { chunk: chunkHandler() },
      });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await setTheme(page, theme);
      await page.getByRole("button", { name: "Open repositories sidebar" }).click();
      await page.getByRole("dialog").waitFor();
      await page.locator('button[title="qa-org/demo-python-app"]').click();
      await page.getByText(/authentication middleware/).waitFor();
      await page.waitForTimeout(220);
      const chatOverflow = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      await page.screenshot({ path: path.join(OUT_DIR, `mobile-chat-390-${theme}.png`) });

      await page.getByRole("button", { name: /View citation 1:/i }).first().click();
      await page.getByText("extract_and_check_bearer").first().waitFor();
      await page.waitForTimeout(420);
      const viewerOverflow = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      await page.screenshot({ path: path.join(OUT_DIR, `mobile-viewer-390-${theme}.png`) });
      if (theme === "light") report.overflow390LongPath = { chatOverflow, viewerOverflow };
      await ctx.close();
    }

    // Reduced motion check
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await installMockBackend(page, { signedIn: true, messages: { 101: SAME_FILE_MSGS, 102: [] }, handlers: { chunk: chunkHandler() } });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('button[title="qa-org/demo-python-app"]').click();
      await page.getByRole("button", { name: /View citation 1:/i }).first().click();
      await page.getByText("extract_and_check_bearer").first().waitFor();
      const dur = await page.evaluate(() => {
        const track = document.querySelector(".rf-gutter-track");
        return track ? getComputedStyle(track).transitionDuration : "0s";
      });
      report.reducedMotionVerified = dur === "0s";
      await ctx.close();
    }

    fs.writeFileSync(path.join(OUT_DIR, "verify-report.json"), JSON.stringify(report, null, 2));
    console.log("INSTRUMENT_REPORT:", JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
