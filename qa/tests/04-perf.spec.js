import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { generateLargePythonCode, installMockBackend, saveShotPath } from "../helpers/mockBackend.js";

const RESULTS_DIR = path.resolve("results");
fs.mkdirSync(RESULTS_DIR, { recursive: true });

test("Performance: 200-message chat, 2000-line Shiki file, interaction timing & bundle size", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Perf benchmark runs on Chromium");

  // Build 200 messages (100 Q&A pairs)
  const msgs200 = [];
  for (let i = 1; i <= 100; i += 1) {
    msgs200.push({ id: `u-${i}`, role: "user", text: `Question ${i}: explain module batch ${i}?` });
    msgs200.push({
      id: `a-${i}`,
      role: "assistant",
      found: true,
      model: "gemini-3.5-flash-lite",
      text: `Answer ${i}:\n\n- Handler lives in \`src/auth/verify_token_service.py\` [src/auth/verify_token_service.py:10-28].\n- Uses parameterized queries for isolation.`,
      citations: [
        {
          chunk_id: 5001,
          file_path: "src/auth/verify_token_service.py",
          language: "python",
          symbol_name: "verify_bearer_token",
          chunk_type: "function",
          start_line: 10,
          end_line: 28,
          score: 0.91,
        },
      ],
    });
  }

  const bigCode = generateLargePythonCode(2000);
  await installMockBackend(page, {
    signedIn: true,
    messages: { 101: msgs200, 102: [] },
    handlers: {
      chunk: async (route, repoId, cid, st, cors) =>
        route.fulfill({
          status: 200,
          headers: cors,
          json: {
            id: cid,
            file_path: "src/huge_pipeline.py",
            language: "python",
            symbol_name: "process_batch_1000",
            chunk_type: "function",
            start_line: 1000,
            end_line: 1030,
            context_start_line: 1,
            context_content: bigCode,
            content: "def process_batch_1000(): pass",
          },
        }),
    },
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  // Time rendering 200 messages
  const t0 = Date.now();
  await page.locator('button[title="qa-org/demo-python-app"]').click();
  await expect(page.getByText("Question 100: explain module batch 100?")).toBeVisible();
  const render200Ms = Date.now() - t0;
  const domNodes200 = await page.evaluate(() => document.querySelectorAll("*").length);

  // Measure interaction latency opening 2,000-line Python file in Shiki
  const t1 = Date.now();
  await page.getByRole("button", { name: /View citation 1:/i }).last().click();
  await expect(page.getByLabel(/src\/huge_pipeline\.py lines 1000 to 1030/)).toBeVisible();
  // Wait until Shiki token spans appear
  await page.waitForSelector(".code-line-content span[style]", { timeout: 15_000 });
  const shiki2000Ms = Date.now() - t1;
  const lineCountRendered = await page.locator(".code-line").count();

  // Measure INP-like event duration via typing + panel toggle
  const inpProbe = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const durations = [];
        try {
          const obs = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) durations.push(entry.duration);
          });
          obs.observe({ type: "event", buffered: false, durationThreshold: 16 });
        } catch {}
        setTimeout(() => resolve({ maxEventMs: durations.length ? Math.max(...durations) : 0 }), 350);
      })
  );

  // Toggle panel to measure layout responsiveness
  const t2 = Date.now();
  await page.keyboard.press("Alt+1");
  await page.waitForTimeout(100);
  await page.keyboard.press("Alt+1");
  const togglePanelMs = Date.now() - t2;

  await page.screenshot({ path: saveShotPath("perf-200msg-2000line-chromium") });

  // Measure dist bundle sizes
  const assetsDir = path.resolve("../frontend/dist/assets");
  let assets = [];
  if (fs.existsSync(assetsDir)) {
    assets = fs
      .readdirSync(assetsDir)
      .map((name) => ({ name, bytes: fs.statSync(path.join(assetsDir, name)).size }))
      .sort((a, b) => b.bytes - a.bytes);
  }
  const totalBytes = assets.reduce((s, a) => s + a.bytes, 0);
  const summary = {
    render200Ms,
    domNodes200,
    shiki2000Ms,
    lineCountRendered,
    togglePanelMs,
    inpProbe,
    bundle: {
      totalKB: +(totalBytes / 1024).toFixed(1),
      topAssets: assets.slice(0, 12).map((a) => ({ name: a.name, kb: +(a.bytes / 1024).toFixed(1) })),
      fileCount: assets.length,
    },
  };
  fs.writeFileSync(path.join(RESULTS_DIR, "perf-summary.json"), JSON.stringify(summary, null, 2));
  console.log("PERF_SUMMARY:", JSON.stringify(summary, null, 2));
  expect(lineCountRendered).toBeGreaterThanOrEqual(2000);
});
