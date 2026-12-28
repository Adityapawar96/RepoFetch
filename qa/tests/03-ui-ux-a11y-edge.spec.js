import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { installMockBackend, saveShotPath } from "../helpers/mockBackend.js";

const RESULTS_DIR = path.resolve("results");
fs.mkdirSync(RESULTS_DIR, { recursive: true });
function logEdge(entry) {
  fs.appendFileSync(path.join(RESULTS_DIR, "edge-checks.jsonl"), JSON.stringify(entry) + "\n");
}

test.describe("UI/UX, keyboard, focus, zoom, reduced-motion, slow-3G, offline & walkthrough", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Edge & CDP tests run on Chromium");
  });

  test("Sidebar collapse/expand (56px rail), theme toggle inside UserMenu, Escape focus return & Index details modal", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockBackend(page, { signedIn: true });
    await page.goto("/");
    await expect(page.getByText(/Select a repository/i)).toBeVisible();

    // Collapse/expand sidebar and assert toggle button stays at the EXACT same (x, y) position!
    const collapseBtn = page.getByRole("button", { name: "Collapse sidebar" });
    const leftBefore = await collapseBtn.boundingBox();
    await collapseBtn.click();
    const expandBtn = page.getByRole("button", { name: "Expand sidebar" });
    await expect(expandBtn).toBeVisible();
    const leftAfter = await expandBtn.boundingBox();
    expect(Math.abs(leftBefore.x - leftAfter.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(leftBefore.y - leftAfter.y)).toBeLessThanOrEqual(1);

    await page.reload();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();

    // Right viewer toggle button stays at the EXACT same (x, y) position when opened/closed!
    const rightOpenBtn = page.getByRole("button", { name: "Show code panel" });
    const rightBefore = await rightOpenBtn.boundingBox();
    await rightOpenBtn.click();
    const rightCloseBtn = page.getByRole("button", { name: "Close source code panel" });
    await expect(rightCloseBtn).toBeVisible();
    const rightAfter = await rightCloseBtn.boundingBox();
    expect(Math.abs(rightBefore.x - rightAfter.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(rightBefore.y - rightAfter.y)).toBeLessThanOrEqual(1);
    await rightCloseBtn.click();

    // Theme toggle moved inside UserMenu + first name only + Esc returns focus
    const acctBtn = page.locator('button[title="QA Tester menu"]');
    await acctBtn.focus();
    await acctBtn.click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.getByRole("menuitem", { name: /Dark theme/i }).click();
    const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    expect(isDark).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    const focusReturnedToAcct = await acctBtn.evaluate((el) => document.activeElement === el);
    expect(focusReturnedToAcct).toBe(true);
    logEdge({ check: "usermenu-theme-and-esc-focus", isDark, focusReturnedToAcct });

    // Index details modal inside repo "..." menu
    await page.getByRole("button", { name: /More actions for demo-python-app/i }).click();
    await page.getByRole("menuitem", { name: "Index details" }).click();
    await expect(page.getByRole("dialog", { name: "Index details" })).toBeVisible();
    await expect(page.getByText(/python · 10/)).toBeVisible();
    await expect(page.getByText(/Skipped files/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("200% zoom equivalent (720x450 CSS viewport) & reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 720, height: 450 });
    await installMockBackend(page, { signedIn: true });
    await page.goto("/");
    await expect(page.getByText(/Select a repository/i)).toBeVisible();
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    const animDuration = await page.evaluate(() => {
      const el = document.querySelector(".anim-snap-2") || document.body;
      return getComputedStyle(el).animationDuration;
    });
    await page.screenshot({ path: saveShotPath("edge-zoom-200-reduced-motion-chromium") });
    logEdge({ check: "zoom-200-and-reduced-motion", overflow, animDuration });
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  });

  test("Slow 3G & Offline / backend unreachable error banner with Retry", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockBackend(page, {
      signedIn: true,
      handlers: {
        custom: async (route, method, pathname, req, st, cors) => {
          if (pathname === "/repos") {
            await route.abort("failed");
            return true;
          }
          return false;
        },
      },
    });
    await page.goto("/");
    await expect(page.getByRole("alert").first()).toContainText(/Server is waking up|Could not reach/i);
    await expect(page.getByRole("button", { name: "Retry" }).first()).toBeVisible();
    await page.screenshot({ path: saveShotPath("edge-offline-retry-chromium") });
    logEdge({ check: "offline-retry-banner", status: "Pass" });

    // Slow 3G loading skeleton check via CDP
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: (400 * 1024) / 8,
      uploadThroughput: (400 * 1024) / 8,
      latency: 400,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.unrouteAll();
    await installMockBackend(page, {
      signedIn: true,
      handlers: {
        custom: async (route, method, pathname, req, st, cors) => {
          if (pathname === "/repos") {
            await new Promise((r) => setTimeout(r, 800));
            await route.fulfill({ status: 200, headers: cors, json: st.repos });
            return true;
          }
          return false;
        },
      },
    });
    await page.goto("/");
    await expect(page.getByRole("status", { name: "Loading repositories" })).toBeVisible();
    await page.screenshot({ path: saveShotPath("edge-slow3g-skeleton-chromium") });
    await expect(page.locator('button[title="qa-org/demo-python-app"]')).toBeVisible();
    logEdge({ check: "slow3g-skeleton", status: "Pass" });
  });

  test("Sidebar visual check: long names & indexing buttons overlap on mobile + duplicate controls check", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMockBackend(page, {
      signedIn: true,
      repos: [
        {
          repo_id: 201,
          owner: "very-long-owner",
          name: "extremely-long-repository-name-with-active-indexing",
          url: "https://github.com/very-long-owner/extremely-long-repository-name-with-active-indexing",
          file_count: 50,
          chunk_count: 200,
          embed_done: 50,
          embed_total: 200,
          index_status: "embedding",
          languages: { python: 50 },
        },
        {
          repo_id: 202,
          owner: "qa-org",
          name: "second-non-selected-repo",
          url: "https://github.com/qa-org/second-non-selected-repo",
          file_count: 10,
          chunk_count: 20,
          embed_done: 20,
          embed_total: 20,
          index_status: "ready",
          languages: { javascript: 10 },
        },
      ],
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Open repositories sidebar" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: saveShotPath("edge-mobile-sidebar-indexing-overlap-chromium") });

    // Check mobile non-selected repo "..." menu visibility (no hover!)
    const nonSelectedMenuOpacity = await page
      .getByRole("button", { name: /More actions for second-non-selected-repo/i })
      .evaluate((el) => getComputedStyle(el).opacity);
    // Check overlap between Stop button and repo title on mobile
    const overlapCheck = await page.evaluate(() => {
      const stopBtn = document.querySelector('button[aria-label*="Stop indexing"]');
      const repoBtn = stopBtn?.closest("li")?.querySelector("button[title*='extremely-long']");
      const titleSpan = repoBtn?.querySelector("span.truncate");
      if (!stopBtn || !titleSpan) return null;
      const a = stopBtn.getBoundingClientRect();
      const b = titleSpan.getBoundingClientRect();
      return { actionLeft: Math.round(a.left), titleRight: Math.round(b.right), overlaps: a.left < b.right };
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('button[title="qa-org/second-non-selected-repo"]').click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: saveShotPath("edge-desktop-minimal-indexing-chromium") });

    const tinyFonts = await page.evaluate(() => {
      const hits = [];
      for (const el of document.querySelectorAll("*")) {
        if (el.children.length > 0) continue;
        const txt = (el.textContent || "").trim();
        if (!txt) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 12) hits.push({ text: txt.slice(0, 30), fontSize: fs, tag: el.tagName });
      }
      return hits;
    });

    expect(overlapCheck?.overlaps).toBe(false);
    expect(nonSelectedMenuOpacity).toBe("1");
    expect(tinyFonts.length).toBe(0);
    logEdge({
      check: "sidebar-visual-and-type",
      nonSelectedMenuOpacity,
      overlapCheck,
      tinyFonts,
    });
  });

  test("First-time user walkthrough (empty centered URL field -> add repo -> ask -> open citation)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockBackend(page, { signedIn: true, repos: [], messages: {} });
    let clicks = 0;
    await page.goto("/");
    await expect(page.getByText("Add a public GitHub repo")).toBeVisible();
    await page.screenshot({ path: saveShotPath("walkthrough-1-empty-home") });

    await page.locator("main").getByLabel("Public GitHub repository URL").fill("https://github.com/qa-org/my-first-repo");
    clicks += 1;
    await page.locator("main").getByRole("button", { name: "Index", exact: true }).click();
    clicks += 1;
    await expect(page.getByText(/Ask about my-first-repo/i)).toBeVisible();
    await page.screenshot({ path: saveShotPath("walkthrough-2-repo-ready") });

    await page.getByLabel("Ask a question about the selected repository").fill("How is auth verified?");
    clicks += 1;
    await page.getByRole("button", { name: "Send question" }).click();
    clicks += 1;
    await expect(page.getByRole("button", { name: /View citation 1:/i }).first()).toBeVisible();
    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    clicks += 1;
    await expect(page.getByRole("complementary", { name: "Cited source code" })).toBeVisible();
    await page.screenshot({ path: saveShotPath("walkthrough-3-citation-open") });
    logEdge({ check: "first-time-walkthrough", clicks });
  });
});
