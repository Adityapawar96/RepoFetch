import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { installMockBackend, saveShotPath } from "../helpers/mockBackend.js";

const SIZES = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "360x800", width: 360, height: 800 },
];

const THEMES = ["light", "dark"];
const RESULTS_DIR = path.resolve("results");
fs.mkdirSync(RESULTS_DIR, { recursive: true });

function appendJsonLine(file, data) {
  fs.appendFileSync(path.join(RESULTS_DIR, file), JSON.stringify(data) + "\n");
}

async function setTheme(page, theme) {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("repofetch-theme", t);
      localStorage.removeItem("rf-section");
      localStorage.removeItem("rf-panels");
    } catch {}
  }, theme);
}

test.describe("Matrix: overflow, console errors, axe-core & mobile touch targets", () => {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      test(`repo-chat & empty-home @ ${size.name} (${theme})`, async ({ page }, testInfo) => {
        const browser = testInfo.project.name;
        const consoleErrors = [];
        page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
        page.on("console", (m) => {
          if (m.type() === "error") consoleErrors.push(m.text());
        });

        await setTheme(page, theme);
        await installMockBackend(page, { signedIn: true });
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto("/", { waitUntil: "domcontentloaded" });

        // Force exact theme class on html via repofetch-theme + reload or toggle in UserMenu
        const currentDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
        if ((theme === "dark") !== currentDark) {
          await page.evaluate((t) => {
            document.documentElement.classList.remove("light", "dark");
            document.documentElement.classList.add(t);
            document.documentElement.style.colorScheme = t;
            localStorage.setItem("repofetch-theme", t);
          }, theme);
        }
        await page.waitForTimeout(300);

        const actualTheme = await page.evaluate(() =>
          document.documentElement.classList.contains("dark") ? "dark" : "light"
        );

        // Wait for repos to load (minimal empty state heading)
        await expect(page.getByText(/Select a repository|Add a public GitHub repo/i)).toBeVisible();

        // Check horizontal overflow on empty home
        const overflowHome = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));

        // Select repo 101 so we audit populated chat + citations
        if (size.width >= 1024) {
          await page.locator('button[title="qa-org/demo-python-app"]').click();
        } else {
          await page.getByRole("button", { name: "Open repositories sidebar" }).click();
          await expect(page.getByRole("dialog")).toBeVisible();
          // Audit mobile sidebar touch targets BEFORE closing
          const sidebarTargets = await page.evaluate(() => {
            const dlg = document.querySelector('[role="dialog"]');
            if (!dlg) return [];
            const bad = [];
            for (const el of dlg.querySelectorAll("button, a, input, [role='button']")) {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              const style = getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
              if (el.type === "file" || el.classList.contains("sr-only")) continue;
              if (r.width < 44 || r.height < 44) {
                bad.push({
                  tag: el.tagName,
                  label: el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 40) || el.type,
                  w: Math.round(r.width),
                  h: Math.round(r.height),
                });
              }
            }
            return bad;
          });
          if (browser === "chromium" && size.name === "390x844" && theme === "light") {
            await page.screenshot({ path: saveShotPath(`matrix-repo-sidebar-${size.name}-${theme}-${browser}`) });
          }
          appendJsonLine("touch-targets.jsonl", {
            view: "repo-sidebar",
            size: size.name,
            theme: actualTheme,
            browser,
            bad: sidebarTargets,
          });
          await page.locator('button[title="qa-org/demo-python-app"]').click();
        }

        await expect(page.getByText(/Requests are authenticated/)).toBeVisible();
        await page.waitForTimeout(250);

        const overflowChat = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));

        // Open citation #1 to verify CodeViewer layout too
        const citeBtn = page.getByRole("button", { name: /View citation 1:/i }).first();
        if (await citeBtn.isVisible()) {
          await citeBtn.click();
          await expect(page.getByText("verify_bearer_token").first()).toBeVisible();
          await page.waitForTimeout(450);
        }

        // Capture representative screenshots
        const shouldSnap =
          (browser === "chromium" && ["1440x900", "390x844"].includes(size.name)) ||
          (["firefox", "webkit"].includes(browser) && ["1440x900", "390x844"].includes(size.name) && theme === "light");
        if (shouldSnap) {
          await page.screenshot({ path: saveShotPath(`matrix-repo-code-${size.name}-${actualTheme}-${browser}`) });
        }

        // Close mobile sheet if open so axe audits chat cleanly too
        if (size.width < 1024) {
          const closeBtn = page.getByRole("button", { name: "Close source code panel" });
          if (await closeBtn.isVisible()) {
            await closeBtn.click();
            await page.waitForTimeout(200);
          }
          if (browser === "chromium" && size.name === "390x844") {
            await page.screenshot({ path: saveShotPath(`after-chat-${size.name}-${actualTheme}`) });
          }
          // Check mobile chat touch targets
          const chatTargets = await page.evaluate(() => {
            const bad = [];
            for (const el of document.querySelectorAll("button, a, input[type='checkbox']")) {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              const style = getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
              // Include ::after expanded hit target if present
              const after = getComputedStyle(el, "::after");
              const hasAfterHit = after.content !== "none" && after.position === "absolute";
              if (hasAfterHit && r.width >= 20 && r.height >= 20) continue;
              if (r.width < 44 || r.height < 44) {
                bad.push({
                  tag: el.tagName,
                  label: el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 40) || "",
                  w: Math.round(r.width),
                  h: Math.round(r.height),
                });
              }
            }
            return bad;
          });
          appendJsonLine("touch-targets.jsonl", {
            view: "repo-chat",
            size: size.name,
            theme: actualTheme,
            browser,
            bad: chatTargets,
          });
        }

        // Run axe-core WCAG 2.2 AA check (Chromium on all combos, Firefox/WebKit on 1440 & 390 light)
        const runAxe =
          browser === "chromium" || (["1440x900", "390x844"].includes(size.name) && theme === "light");
        let axeViolations = [];
        if (runAxe) {
          const axe = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
          axeViolations = axe.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.slice(0, 5).map((n) => ({
              target: n.target,
              failureSummary: n.failureSummary?.slice(0, 220),
            })),
            count: v.nodes.length,
          }));
        }

        // Switch to Documents section via sidebar tab switch
        if (size.width >= 1024) {
          await page.getByRole("tab", { name: "Documents" }).click();
        } else {
          await page.getByRole("button", { name: "Open repositories sidebar" }).click();
          await expect(page.getByRole("dialog")).toBeVisible();
          await page.getByRole("tab", { name: "Documents" }).click();
          await page.keyboard.press("Escape");
        }
        await expect(page.getByText(/मुख्य माहिती खालीलप्रमाणे आहे/)).toBeVisible();
        await page.waitForTimeout(250);

        const overflowDocs = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));

        if (browser === "chromium" && ["1440x900", "390x844", "360x800", "768x1024"].includes(size.name)) {
          await page.screenshot({ path: saveShotPath(`matrix-docs-${size.name}-${actualTheme}-${browser}`) });
        }

        let axeDocs = [];
        // Ensure no chunk counts or model names leak anywhere on screen
        const visibleText = await page.locator("body").innerText();
        expect(visibleText).not.toMatch(/\b\d+\s+chunks\b/i);
        expect(visibleText).not.toContain("gemini-3.5-flash-lite");
        if (browser === "chromium" && ["1440x900", "390x844"].includes(size.name)) {
          const axe = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
          axeDocs = axe.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            count: v.nodes.length,
            sample: v.nodes[0]?.target,
          }));
        }

        // Check mobile doc-sidebar touch targets on 390x844 light Chromium
        if (browser === "chromium" && size.name === "390x844" && theme === "light") {
          await page.getByRole("button", { name: "Open documents sidebar" }).click();
          await expect(page.getByRole("dialog")).toBeVisible();
          const docTargets = await page.evaluate(() => {
            const dlg = document.querySelector('[role="dialog"]');
            if (!dlg) return [];
            const bad = [];
            for (const el of dlg.querySelectorAll("button, a, input")) {
              if (el.type === "file" || el.classList.contains("sr-only")) continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              if (r.width < 44 || r.height < 44) {
                bad.push({
                  tag: el.tagName,
                  label: el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 40) || el.type,
                  w: Math.round(r.width),
                  h: Math.round(r.height),
                });
              }
            }
            return bad;
          });
          await page.screenshot({ path: saveShotPath(`matrix-doc-sidebar-${size.name}-${actualTheme}-${browser}`) });
          appendJsonLine("touch-targets.jsonl", {
            view: "doc-sidebar",
            size: size.name,
            theme: actualTheme,
            browser,
            bad: docTargets,
          });
          await page.keyboard.press("Escape");
        }

        appendJsonLine("matrix-audit.jsonl", {
          browser,
          size: size.name,
          theme: actualTheme,
          overflowHome,
          overflowChat,
          overflowDocs,
          consoleErrors,
          axeRepoViolations: axeViolations,
          axeDocsViolations: axeDocs,
        });

        expect(overflowHome.scrollWidth, `home overflow @ ${size.name} ${actualTheme}`).toBeLessThanOrEqual(
          overflowHome.clientWidth + 1
        );
        expect(overflowChat.scrollWidth, `chat overflow @ ${size.name} ${actualTheme}`).toBeLessThanOrEqual(
          overflowChat.clientWidth + 1
        );
        expect(overflowDocs.scrollWidth, `docs overflow @ ${size.name} ${actualTheme}`).toBeLessThanOrEqual(
          overflowDocs.clientWidth + 1
        );
      });
    }
  }

  test("auth-screen @ 1440x900 & 390x844 (light/dark)", async ({ page }, testInfo) => {
    const browser = testInfo.project.name;
    for (const size of [{ name: "1440x900", width: 1440, height: 900 }, { name: "390x844", width: 390, height: 844 }]) {
      for (const theme of THEMES) {
        await setTheme(page, theme);
        await installMockBackend(page, { signedIn: false });
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await page.evaluate((t) => {
          const isDark = document.documentElement.classList.contains("dark");
          if ((t === "dark") !== isDark) {
            const btn = document.querySelector('button[aria-label*="Switch to"]');
            if (btn) btn.click();
          }
        }, theme);
        await page.waitForTimeout(200);
        await expect(page.getByRole("heading", { name: /Sign in to your workspace/i })).toBeVisible();

        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        const axe = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();

        await page.screenshot({ path: saveShotPath(`matrix-auth-${size.name}-${theme}-${browser}`) });
        appendJsonLine("matrix-audit.jsonl", {
          browser,
          view: "auth",
          size: size.name,
          theme,
          overflowHome: overflow,
          axeRepoViolations: axe.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            count: v.nodes.length,
            sample: v.nodes[0]?.target,
          })),
        });
        expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
      }
    }
  });
});
