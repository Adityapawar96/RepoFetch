import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { installMockBackend } from "../helpers/mockBackend.js";

const OUT_DIR = path.resolve("ui-polish/before");
fs.mkdirSync(OUT_DIR, { recursive: true });

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:4173";

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(t);
    document.documentElement.style.colorScheme = t;
    try {
      localStorage.setItem("repofetch-theme", t);
    } catch {}
  }, theme);
  await page.waitForTimeout(180);
}

async function run() {
  const browser = await chromium.launch();
  try {
    const viewports = [
      { name: "1440", width: 1440, height: 900 },
      { name: "390", width: 390, height: 844 },
    ];
    const themes = ["light", "dark"];

    for (const vp of viewports) {
      for (const theme of themes) {
        // 1. Auth screen
        {
          const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
          const page = await ctx.newPage();
          await page.addInitScript((t) => {
            try { localStorage.setItem("repofetch-theme", t); } catch {}
          }, theme);
          await installMockBackend(page, { signedIn: false });
          await page.goto(BASE_URL, { waitUntil: "networkidle" });
          await setTheme(page, theme);
          await page.getByRole("heading", { name: /Sign in to your workspace/i }).waitFor();
          await page.screenshot({ path: path.join(OUT_DIR, `auth-${vp.name}-${theme}.png`) });
          await ctx.close();
        }

        // 2. Signed-in screens: Add Repo empty home, Repo Chat + Code Viewer, Indexing state, Confirm Dialog, Documents + Viewer
        {
          const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
          const page = await ctx.newPage();
          await page.addInitScript((t) => {
            try {
              localStorage.setItem("repofetch-theme", t);
              localStorage.removeItem("rf-panels");
              localStorage.removeItem("rf-section");
            } catch {}
          }, theme);
          await installMockBackend(page, {
            signedIn: true,
            repos: [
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
                index_message: "Ready.",
                embed_done: 42,
                embed_total: 42,
              },
              {
                repo_id: 102,
                owner: "adityapawar96",
                name: "long-monorepo-service-indexer-example",
                url: "https://github.com/adityapawar96/long-monorepo-service-indexer-example",
                commit_sha: "def5678",
                file_count: 64,
                chunk_count: 210,
                languages: { javascript: 40, jsx: 20, css: 4 },
                skipped_count: 5,
                skipped_summary: { skipped_dir: 2, lock_file: 3 },
                skipped_files: [],
                index_status: "cooling_down",
                index_message: "Cooling down.",
                embed_done: 126,
                embed_total: 210,
              },
            ],
          });
          await page.goto(BASE_URL, { waitUntil: "networkidle" });
          await setTheme(page, theme);
          await page.getByRole("heading", { name: /Add a public GitHub repo/i }).waitFor();
          await page.screenshot({ path: path.join(OUT_DIR, `home-${vp.name}-${theme}.png`) });

          // Open sidebar on mobile for sidebar shot, or select repo
          if (vp.width < 1024) {
            await page.getByRole("button", { name: "Open repositories sidebar" }).click();
            await page.getByRole("dialog").waitFor();
            await page.waitForTimeout(260);
            await page.screenshot({ path: path.join(OUT_DIR, `sidebar-indexing-${vp.name}-${theme}.png`) });
            await page.locator('button[title="qa-org/demo-python-app"]').click();
          } else {
            await page.locator('button[title="qa-org/demo-python-app"]').click();
          }
          await page.getByText(/Requests are authenticated/).waitFor();
          await page.waitForTimeout(200);
          await page.screenshot({ path: path.join(OUT_DIR, `repo-chat-${vp.name}-${theme}.png`) });

          // Open citation #1 -> CodeViewer
          await page.getByRole("button", { name: /View citation 1:/i }).first().click();
          await page.getByText("verify_bearer_token").first().waitFor();
          await page.waitForTimeout(500);
          await page.screenshot({ path: path.join(OUT_DIR, `repo-code-${vp.name}-${theme}.png`) });

          if (vp.width < 1024) {
            await page.getByRole("button", { name: "Close source code panel" }).click();
            await page.waitForTimeout(250);
          }

          // Open UserMenu (desktop 1440 only to inspect origin/popover)
          if (vp.width >= 1024) {
            await page.locator('button[title="QA Tester menu"]').click();
            await page.getByRole("menu").waitFor();
            await page.waitForTimeout(220);
            await page.screenshot({ path: path.join(OUT_DIR, `user-menu-${vp.name}-${theme}.png`) });
            await page.getByRole("menuitem", { name: /Sign out/i }).click();
            await page.getByRole("dialog").waitFor();
            await page.waitForTimeout(220);
            await page.screenshot({ path: path.join(OUT_DIR, `confirm-dialog-${vp.name}-${theme}.png`) });
            await page.keyboard.press("Escape");
            await page.waitForTimeout(180);
          }

          // Switch to Documents
          if (vp.width >= 1024) {
            await page.getByRole("tab", { name: "Documents" }).click();
          } else {
            await page.getByRole("button", { name: "Open repositories sidebar" }).click();
            await page.getByRole("dialog").waitFor();
            await page.getByRole("tab", { name: "Documents" }).click();
            await page.waitForTimeout(200);
            await page.keyboard.press("Escape");
          }
          await page.getByText(/मुख्य माहिती खालीलप्रमाणे आहे/).waitFor();
          await page.waitForTimeout(220);
          await page.screenshot({ path: path.join(OUT_DIR, `docs-chat-${vp.name}-${theme}.png`) });

          // Open Document citation -> DocumentViewer
          await page.getByRole("button", { name: /View citation 1:/i }).first().click();
          await page.getByText("Original page", { exact: true }).waitFor();
          await page.waitForTimeout(350);
          await page.screenshot({ path: path.join(OUT_DIR, `docs-viewer-${vp.name}-${theme}.png`) });

          await ctx.close();
        }
      }
    }

    // 3. Loading skeleton snapshot (1440 light only)
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await installMockBackend(page, {
        signedIn: true,
        handlers: {
          ask: async () => new Promise(() => {}), // hold asking state forever
        },
      });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('button[title="qa-org/demo-python-app"]').click();
      await page.getByText(/Requests are authenticated/).waitFor();
      await page.locator("textarea").fill("Explain token validation");
      await page.getByRole("button", { name: "Send question" }).click();
      await page.getByRole("status", { name: "Generating answer" }).waitFor();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT_DIR, `repo-asking-skeleton-1440-light.png`) });
      await ctx.close();
    }

    console.log("Captured before screenshots in", OUT_DIR);
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
