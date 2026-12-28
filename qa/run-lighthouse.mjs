import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import lighthouse from "lighthouse";
import { chromium } from "@playwright/test";

const OUT_DIR = path.resolve("results");
fs.mkdirSync(OUT_DIR, { recursive: true });

// Spawn vite preview of ../frontend/dist
const server = spawn(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["--prefix", "../frontend", "run", "preview", "--", "--host", "127.0.0.1", "--port", "4174", "--strictPort"],
  { stdio: "ignore", shell: process.platform === "win32" }
);

async function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

try {
  await waitForServer("http://127.0.0.1:4174");
  const chromePath = chromium.executablePath();
  const port = 9222;
  const chromeProc = spawn(
    chromePath,
    [
      `--remote-debugging-port=${port}`,
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--no-first-run",
    ],
    { stdio: "ignore" }
  );
  await waitForServer(`http://127.0.0.1:${port}/json/version`, 15_000);

  const summary = {};
  for (const form of ["desktop", "mobile"]) {
    const flags = {
      port,
      output: "json",
      onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
    };
    const config =
      form === "desktop"
        ? {
            extends: "lighthouse:default",
            settings: {
              formFactor: "desktop",
              screenEmulation: {
                mobile: false,
                width: 1440,
                height: 900,
                deviceScaleFactor: 1,
                disabled: false,
              },
              throttling: {
                rttMs: 40,
                throughputKbps: 10240,
                cpuSlowdownMultiplier: 1,
                requestLatencyMs: 0,
                downloadThroughputKbps: 0,
                uploadThroughputKbps: 0,
              },
            },
          }
        : {
            extends: "lighthouse:default",
            settings: {
              formFactor: "mobile",
              screenEmulation: {
                mobile: true,
                width: 390,
                height: 844,
                deviceScaleFactor: 2,
                disabled: false,
              },
            },
          };
    const runnerResult = await lighthouse("http://127.0.0.1:4174/", flags, config);
    const lhr = runnerResult.lhr;
    fs.writeFileSync(path.join(OUT_DIR, `lighthouse-${form}.json`), JSON.stringify(lhr, null, 2));
    summary[form] = {
      performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
      accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
      bestPractices: Math.round((lhr.categories["best-practices"]?.score ?? 0) * 100),
      seo: Math.round((lhr.categories.seo?.score ?? 0) * 100),
      lcp: lhr.audits["largest-contentful-paint"]?.displayValue,
      cls: lhr.audits["cumulative-layout-shift"]?.displayValue,
      tbt: lhr.audits["total-blocking-time"]?.displayValue,
      fcp: lhr.audits["first-contentful-paint"]?.displayValue,
      speedIndex: lhr.audits["speed-index"]?.displayValue,
    };
  }
  chromeProc.kill();
  fs.writeFileSync(path.join(OUT_DIR, "lighthouse-summary.json"), JSON.stringify(summary, null, 2));
  console.log("LIGHTHOUSE_SUMMARY:", JSON.stringify(summary, null, 2));
} finally {
  server.kill();
}
