import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "../node_modules/@playwright/test/index.mjs";
import { installMockBackend } from "../helpers/mockBackend.js";

const OUT_DIR = path.resolve(import.meta.dirname);
const SHOTS_DIR = path.join(OUT_DIR, "screenshots");
const VIDEOS_DIR = path.join(OUT_DIR, "videos");
await fs.mkdir(SHOTS_DIR, { recursive: true });
await fs.mkdir(VIDEOS_DIR, { recursive: true });

async function capture(browser, { name, width, height, theme = "light", fullScroll = true }) {
  const tmpDir = path.join(VIDEOS_DIR, `tmp-${name}`);
  await fs.mkdir(tmpDir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width, height },
    recordVideo: { dir: tmpDir, size: { width, height } },
  });
  const page = await ctx.newPage();
  await installMockBackend(page, { signedIn: false });
  if (theme === "dark") {
    await page.addInitScript(() => localStorage.setItem("repofetch-theme", "dark"));
  }
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-hero.png`) });

  if (fullScroll) {
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = Math.round(height * 0.72); y < total; y += Math.round(height * 0.72)) {
      await page.evaluate((pos) => window.scrollTo({ top: pos, behavior: "instant" }), Math.min(y, Math.max(0, total - height)));
      await page.waitForTimeout(450);
    }
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-fullpage.png`), fullPage: true });
  }

  const video = page.video();
  await ctx.close();
  if (video) {
    const src = await video.path();
    await fs.rename(src, path.join(VIDEOS_DIR, `${name}.webm`));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

const browser = await chromium.launch({ headless: true });
try {
  await capture(browser, { name: "repofetch-1440-light", width: 1440, height: 900, theme: "light", fullScroll: true });
  await capture(browser, { name: "repofetch-1440-dark", width: 1440, height: 900, theme: "dark", fullScroll: true });
  await capture(browser, { name: "repofetch-360-light", width: 360, height: 800, theme: "light", fullScroll: false });
  await capture(browser, { name: "repofetch-390-light", width: 390, height: 844, theme: "light", fullScroll: true });
  console.log("CAPTURED_OK");
} finally {
  await browser.close();
}
