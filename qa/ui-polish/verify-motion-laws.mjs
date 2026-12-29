import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { installMockBackend, sampleRepos } from "../helpers/mockBackend.js";

const OUT_DIR = path.resolve("ui-polish/motion-laws");
const VID_DIR = path.resolve("ui-polish/motion-laws/recordings");
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(VID_DIR, { recursive: true });

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:4173";

const SAME_FILE_MSGS = [
  { id: "m-1", role: "user", text: "How is auth verified and where are tokens validated?" },
  {
    id: "m-2",
    role: "assistant",
    found: true,
    text:
      "Requests pass through the verifier service [services/auth/verify_token_service.py:10-16].\n\n" +
      "- Extracts the `Authorization` header [services/auth/verify_token_service.py:10-16].\n" +
      "- Validates EdDSA signature [services/auth/verify_token_service.py:19-24].\n" +
      "- Opens RLS database session [src/db/session.py:5-13].",
    citations: [
      { chunk_id: 6001, file_path: "services/auth/verify_token_service.py", language: "python", symbol_name: "extract_bearer", chunk_type: "function", start_line: 10, end_line: 16, score: 0.96 },
      { chunk_id: 6002, file_path: "services/auth/verify_token_service.py", language: "python", symbol_name: "verify_eddsa", chunk_type: "function", start_line: 19, end_line: 24, score: 0.92 },
      { chunk_id: 6003, file_path: "src/db/session.py", language: "python", symbol_name: "get_conn", chunk_type: "function", start_line: 5, end_line: 13, score: 0.88 },
    ],
  },
];

const LONG_PYTHON = [
  "import jwt",
  "from fastapi import HTTPException",
  "",
  "JWKS_CLIENT = jwt.PyJWKClient('https://auth.example/.well-known/jwks.json')",
  "",
  "# Extract bearer header",
  "def _split(header: str) -> str:",
  "    return header.split(' ', 1)[1].strip()",
  "",
  "def extract_bearer(authorization: str) -> str:",
  "    if not authorization:",
  "        raise HTTPException(status_code=401, detail='Missing header')",
  "    if not authorization.startswith('Bearer '):",
  "        raise HTTPException(status_code=401, detail='Invalid scheme')",
  "    token = _split(authorization)",
  "    return token",
  "",
  "# Verify cryptographic signature against JWKS",
  "def verify_eddsa(token: str) -> dict:",
  "    signing_key = JWKS_CLIENT.get_signing_key_from_jwt(token)",
  "    payload = jwt.decode(token, signing_key.key, algorithms=['EdDSA'])",
  "    if not payload.get('sub'):",
  "        raise HTTPException(status_code=401, detail='Missing subject')",
  "    return {'user_id': payload['sub']}",
].join("\n");

function chunkHandler() {
  return async (route, _repoId, cid, _st, cors) => {
    if (cid === 6001 || cid === 6002) {
      return route.fulfill({
        status: 200,
        headers: cors,
        json: {
          id: cid,
          file_path: "services/auth/verify_token_service.py",
          language: "python",
          symbol_name: cid === 6001 ? "extract_bearer" : "verify_eddsa",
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
        symbol_name: "get_conn",
        chunk_type: "function",
        start_line: 5,
        end_line: 13,
        context_start_line: 1,
        context_content: "import psycopg\n\ndef get_conn(user_id):\n    conn = psycopg.connect(DATABASE_URL)\n    with conn.cursor() as cur:\n        cur.execute('SET LOCAL ROLE repofetch_rls;')\n    return conn\n",
        content: "def get_conn(user_id): ...",
      },
    });
  };
}

async function runScenario(browser, { width, height, reducedMotion, label }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    reducedMotion,
    recordVideo: { dir: VID_DIR, size: { width: Math.min(width, 1280), height: Math.min(height, 844) } },
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const cspErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
    if (/content security policy|csp/i.test(m.text())) cspErrors.push(m.text());
  });

  await page.addInitScript(() => {
    try {
      localStorage.setItem("repofetch-theme", "light");
      localStorage.removeItem("rf-panels");
      localStorage.removeItem("rf-section");
      localStorage.removeItem("rf-first-index-celebrated");
    } catch {}
  });
  await installMockBackend(page, {
    signedIn: true,
    repos: sampleRepos().slice(0, 1),
    messages: { 101: SAME_FILE_MSGS },
    handlers: { chunk: chunkHandler() },
  });
  await page.goto(BASE_URL, { waitUntil: "networkidle" });

  await page.evaluate(() => {
    window.__perf = { cls: 0, maxEvent: 0, loafCount: 0 };
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.maxEvent = Math.max(window.__perf.maxEvent, e.duration); }).observe({ type: "event", buffered: false, durationThreshold: 16 }); } catch {}
    try { new PerformanceObserver((l) => { window.__perf.loafCount += l.getEntries().length; }).observe({ type: "long-animation-frame", buffered: true }); } catch {}
  });

  const isMobile = width < 1024;
  if (isMobile) {
    await page.getByRole("button", { name: "Open repositories sidebar" }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(260);
  }
  await page.locator('button[title="qa-org/demo-python-app"]').click();
  await page.getByText(/Requests pass through the verifier/).waitFor();
  await page.waitForTimeout(220);

  await page.getByRole("button", { name: /View citation 1:/i }).first().click();
  await page.getByText("extract_bearer").first().waitFor();
  await page.waitForTimeout(320);
  if (label === "normal-1440" || label === "normal-390") {
    await page.screenshot({ path: path.join(OUT_DIR, `staging-${label}-light.png`) });
  }

  if (!isMobile) {
    await page.getByRole("button", { name: /View citation 2:/i }).first().click();
    await page.getByText("verify_eddsa").first().waitFor();
    await page.waitForTimeout(280);

    await page.locator('button[title="QA Tester menu"]').click();
    await page.getByRole("menu").waitFor();
    await page.waitForTimeout(220);
    if (label === "normal-1440") {
      await page.screenshot({ path: path.join(OUT_DIR, "user-menu-miller-1440-light.png") });
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Dark staging screenshot (toggle via UI so Shiki loads dark syntax theme)
    if (label === "normal-1440") {
      await page.locator('button[title="QA Tester menu"]').click();
      await page.getByRole("menuitem", { name: "Dark theme" }).click();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(OUT_DIR, "staging-normal-1440-dark.png") });
      await page.locator('button[title="QA Tester menu"]').click();
      await page.getByRole("menuitem", { name: "Light theme" }).click();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    }

    // Trigger Postel + first-index celebration
    await page.locator('[data-index-repo-btn="true"]').click();
    await page.getByLabel("Public GitHub repository URL").first().fill("owner/first-celebration-repo");
    await page.getByRole("button", { name: "Add" }).click();
    await page.waitForTimeout(450);
  } else {
    // Close mobile sheet and show tab switch parity
    await page.getByRole("button", { name: "Close source code panel" }).click();
    await page.waitForTimeout(240);
  }

  const perf = await page.evaluate(() => window.__perf);
  const vid = page.video();
  await ctx.close();
  const dest = path.join(VID_DIR, `${label}.webm`);
  if (vid) fs.renameSync(await vid.path(), dest);
  return { label, width, height, reducedMotion, perf, consoleErrors, cspErrors, video: dest };
}

async function run() {
  const browser = await chromium.launch();
  try {
    const results = [];
    results.push(await runScenario(browser, { width: 1440, height: 900, reducedMotion: "no-preference", label: "normal-1440" }));
    results.push(await runScenario(browser, { width: 1440, height: 900, reducedMotion: "reduce", label: "reduced-1440" }));
    results.push(await runScenario(browser, { width: 390, height: 844, reducedMotion: "no-preference", label: "normal-390" }));
    results.push(await runScenario(browser, { width: 390, height: 844, reducedMotion: "reduce", label: "reduced-390" }));

    fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(results, null, 2));
    console.log("MOTION_LAWS_REPORT:", JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => { console.error(err); process.exit(1); });
