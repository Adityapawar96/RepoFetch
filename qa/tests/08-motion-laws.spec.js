import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installMockBackend, sampleRepos } from "../helpers/mockBackend.js";
import { normalizeRepoUrl } from "../../frontend/src/lib/normalizeRepoUrl.js";

const SAME_FILE_MSGS = [
  { id: "m-1", role: "user", text: "How is auth verified?" },
  {
    id: "m-2",
    role: "assistant",
    found: true,
    text:
      "Requests pass through the verifier [services/auth/verify.py:10-16][services/auth/verify.py:19-24].\n\n" +
      "- Checks bearer token [services/auth/verify.py:10-16].\n" +
      "- Opens RLS session [src/db/session.py:5-13].",
    citations: [
      { chunk_id: 6001, file_path: "services/auth/verify.py", language: "python", symbol_name: "extract_bearer", chunk_type: "function", start_line: 10, end_line: 16, score: 0.96 },
      { chunk_id: 6002, file_path: "services/auth/verify.py", language: "python", symbol_name: "verify_eddsa", chunk_type: "function", start_line: 19, end_line: 24, score: 0.91 },
      { chunk_id: 6003, file_path: "src/db/session.py", language: "python", symbol_name: "get_conn", chunk_type: "function", start_line: 5, end_line: 13, score: 0.87 },
    ],
  },
];

const SAMPLE_PY = [
  "import jwt",
  "from fastapi import HTTPException",
  "",
  "JWKS_CLIENT = jwt.PyJWKClient('https://auth.example/.well-known/jwks.json')",
  "",
  "def helper(x):",
  "    return x",
  "",
  "# Extract bearer token",
  "def extract_bearer(authorization: str) -> str:",
  "    if not authorization:",
  "        raise HTTPException(status_code=401)",
  "    return authorization.split(' ', 1)[1].strip()",
  "",
  "def mid():",
  "    return True",
  "",
  "# Verify EdDSA",
  "def verify_eddsa(token: str) -> dict:",
  "    key = JWKS_CLIENT.get_signing_key_from_jwt(token)",
  "    return jwt.decode(token, key.key, algorithms=['EdDSA'])",
].join("\n");

function makeChunkHandler(delays = {}) {
  return async (route, repoId, cid, _st, cors) => {
    const ms = delays[cid] || 0;
    if (ms > 0) await new Promise((r) => setTimeout(r, ms));
    if (cid === 6001 || cid === 6002) {
      return route.fulfill({
        status: 200,
        headers: cors,
        json: {
          id: cid,
          file_path: "services/auth/verify.py",
          language: "python",
          symbol_name: cid === 6001 ? "extract_bearer" : "verify_eddsa",
          chunk_type: "function",
          start_line: cid === 6001 ? 10 : 19,
          end_line: cid === 6001 ? 16 : 24,
          context_start_line: 1,
          context_content: SAMPLE_PY,
          content: SAMPLE_PY,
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
        context_content: "import psycopg\n\ndef get_conn(uid):\n    return psycopg.connect(uid)\n",
        content: "def get_conn(uid): return psycopg.connect(uid)",
      },
    });
  };
}

test.describe("Postel URL normalization (unit)", () => {
  test("normalizes messy GitHub URLs without altering non-GitHub hosts", () => {
    expect(normalizeRepoUrl("  https://github.com/owner/repo/  ")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("http://www.github.com/owner/repo.git")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("github.com / owner / repo /tree/main/src?tab=1#readme")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("https://github.com/owner/repo/blob/main/README.md")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("owner/repo")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("owner / repo.git")).toBe("https://github.com/owner/repo");
    expect(normalizeRepoUrl("https://gitlab.com/owner/repo")).toBe("https://gitlab.com/owner/repo");
    expect(normalizeRepoUrl("   ")).toBe("");
  });
});

test.describe("Animation principles & UX laws", () => {
  test("CSS timing tokens, ViewTransition limits, press scale, shadows, and linear() overshoot", async ({ page }) => {
    await installMockBackend(page, { signedIn: true });
    await page.goto("/", { waitUntil: "networkidle" });

    const tokens = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      const parseMs = (name) => parseFloat(cs.getPropertyValue(name).trim());
      return {
        press: parseMs("--rf-dur-press"),
        menu: parseMs("--rf-dur-menu"),
        dialog: parseMs("--rf-dur-dialog"),
        drawer: parseMs("--rf-dur-drawer"),
        panel: parseMs("--rf-dur-panel"),
        cite: parseMs("--rf-dur-cite"),
        pulse: parseMs("--rf-dur-pulse"),
        shake: parseMs("--rf-dur-shake"),
        celebrate: parseMs("--rf-dur-celebrate"),
        shadows: [
          cs.getPropertyValue("--rf-shadow-key"),
          cs.getPropertyValue("--rf-shadow-row-active"),
          cs.getPropertyValue("--rf-shadow-float"),
          cs.getPropertyValue("--rf-shadow-composer"),
          cs.getPropertyValue("--rf-shadow-card"),
        ],
      };
    });

    expect(tokens.press).toBeLessThanOrEqual(100);
    expect(tokens.menu).toBeLessThanOrEqual(180);
    expect(tokens.drawer).toBeLessThanOrEqual(250);
    expect(tokens.panel).toBeLessThanOrEqual(250);
    // View transitions must stay strictly under 250ms.
    expect(tokens.cite).toBeLessThan(250);
    expect(tokens.dialog).toBeLessThan(250);
    // Nothing over 400ms.
    expect(tokens.pulse).toBeLessThanOrEqual(400);
    expect(tokens.shake).toBeLessThanOrEqual(400);
    expect(tokens.celebrate).toBeLessThanOrEqual(400);
    // Solid drawing: single top-down light direction (0 X offset).
    for (const s of tokens.shadows) {
      expect(s.trim()).toMatch(/^(inset\s+)?0(px)?\s/);
    }

    // Verify squash/stretch floor >= 0.97 and linear() overshoot < 2% from stylesheet rules.
    const ruleChecks = await page.evaluate(() => {
      let pressScale = null;
      let chipScale = null;
      let linearTiming = "";
      function scan(rules) {
        for (const r of rules) {
          if (r.cssRules) scan(r.cssRules);
          const sel = r.selectorText || "";
          if (sel.includes(".rf-pressable:active") && r.style?.scale) pressScale = parseFloat(r.style.scale);
          if (sel.includes(".rf-pressable-chip:active") && r.style?.scale) chipScale = parseFloat(r.style.scale);
          if (sel.includes(".rf-gutter-track") && r.style?.transitionTimingFunction) {
            linearTiming = r.style.transitionTimingFunction;
          }
        }
      }
      for (const sheet of document.styleSheets) {
        try {
          scan(sheet.cssRules);
        } catch {}
      }
      return { pressScale, chipScale, linearTiming };
    });

    expect(ruleChecks.pressScale).toBeGreaterThanOrEqual(0.97);
    expect(ruleChecks.chipScale).toBeGreaterThanOrEqual(0.97);
    expect(ruleChecks.linearTiming).toContain("linear(");
    const inner = ruleChecks.linearTiming.match(/linear\(([^)]+)\)/)?.[1] || "";
    const stops = inner.split(",").map((part) => parseFloat(part.trim()));
    expect(stops.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...stops)).toBeLessThan(1.02);
  });

  test("Postel sends normalized URL from UI New repo input", async ({ page }) => {
    let seenUrl = null;
    await installMockBackend(page, {
      signedIn: true,
      handlers: {
        ingest: async (route, body, _st, cors) => {
          seenUrl = body.url;
          return route.fulfill({ status: 400, headers: cors, json: { detail: "Stop test after checking URL" } });
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('[data-index-repo-btn="true"]').click();
    await page.getByLabel("Public GitHub repository URL").first().fill("  www.github.com / qa-org / demo-app.git/tree/main?tab=readme  ");
    await page.getByRole("button", { name: "Add" }).click();
    await expect.poll(() => seenUrl).toBe("https://github.com/qa-org/demo-app");
  });

  test("Fitts hit areas >= 32px desktop (zero overlap) & >= 44px mobile + sidebar stability", async ({ page, browser }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: SAME_FILE_MSGS, 102: [] },
      handlers: { chunk: makeChunkHandler() },
    });
    await page.goto("/", { waitUntil: "networkidle" });

    // Check Repos vs Documents tab Y stability (Frequency of use).
    const reposTabBox = await page.getByRole("tab", { name: "Repos" }).boundingBox();
    await page.getByRole("tab", { name: "Documents" }).click();
    await page.locator('aside[aria-label="Documents"]').waitFor();
    const docsTabBox = await page.getByRole("tab", { name: "Repos" }).boundingBox();
    expect(Math.abs(docsTabBox.y - reposTabBox.y)).toBe(0);
    expect(Math.abs(docsTabBox.height - reposTabBox.height)).toBe(0);

    // Check collapse/expand button position stability.
    const collapseBtn = page.getByRole("button", { name: "Collapse sidebar" });
    const cBox1 = await collapseBtn.boundingBox();
    await collapseBtn.click();
    const expandBtn = page.getByRole("button", { name: "Expand sidebar" });
    const cBox2 = await expandBtn.boundingBox();
    expect(Math.abs(cBox2.x - cBox1.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(cBox2.y - cBox1.y)).toBeLessThanOrEqual(1);
    await expandBtn.click();

    await page.getByRole("tab", { name: "Repos" }).click();
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText(/Requests pass through the verifier/).waitFor();
    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    await page.getByText("extract_bearer").first().waitFor();

    // Check visible desktop buttons >= 32x32 (using ::after hit area for inline chips).
    const targetAudit = await page.evaluate(() => {
      const tooSmall = [];
      const overlaps = [];
      const chipRects = [];
      for (const el of document.querySelectorAll("button, a[href]")) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const after = getComputedStyle(el, "::after");
        let w = r.width;
        let h = r.height;
        let left = r.left;
        let right = r.right;
        let top = r.top;
        let bottom = r.bottom;
        if (el.classList.contains("rf-pressable-chip") && after.content && after.content !== "none") {
          const pl = parseFloat(after.left) || 0;
          const pr = parseFloat(after.right) || 0;
          const pt = parseFloat(after.top) || 0;
          const pb = parseFloat(after.bottom) || 0;
          left += pl;
          right -= pr;
          top += pt;
          bottom -= pb;
          w = right - left;
          h = bottom - top;
          if (el.getAttribute("aria-label")?.includes("citation")) {
            chipRects.push({ label: el.getAttribute("aria-label"), left, right, top, bottom });
          }
        }
        if (w < 31.5 || h < 31.5) {
          tooSmall.push({ text: el.getAttribute("aria-label") || el.textContent?.trim(), w: Math.round(w), h: Math.round(h) });
        }
      }
      // Check horizontal overlap between adjacent inline citation chips on the same line.
      for (let i = 0; i < chipRects.length; i += 1) {
        for (let j = i + 1; j < chipRects.length; j += 1) {
          const a = chipRects[i];
          const b = chipRects[j];
          const sameLine = Math.abs(a.top - b.top) < 12;
          if (sameLine && a.left < b.right - 0.5 && b.left < a.right - 0.5) {
            overlaps.push([a.label, b.label]);
          }
        }
      }
      return { tooSmall, overlaps };
    });

    expect(targetAudit.tooSmall).toEqual([]);
    expect(targetAudit.overlaps).toEqual([]);

    // Mobile 390px >= 44x44 check in a fresh mobile context (avoids WebKit resize crash).
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await installMockBackend(mobilePage, { signedIn: true });
    await mobilePage.goto("/", { waitUntil: "networkidle" });
    await mobilePage.getByRole("button", { name: "Open repositories sidebar" }).click();
    await mobilePage.getByRole("dialog").waitFor();
    const mobileSmall = await mobilePage.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('[role="dialog"] button, [role="dialog"] [role="tab"]')) {
        const s = getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) {
          bad.push({ label: el.getAttribute("aria-label") || el.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) });
        }
      }
      return bad;
    });
    await mobileCtx.close();
    expect(mobileSmall).toEqual([]);
  });

  test("rapid triple citation clicks never drop final selection", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: SAME_FILE_MSGS, 102: [] },
      // Force chunk 1 to settle LAST so stale-response racing would clobber citation 3.
      handlers: { chunk: makeChunkHandler({ 6001: 420, 6002: 200, 6003: 40 }) },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText(/Requests pass through the verifier/).waitFor();

    const c1 = page.getByRole("button", { name: /View citation 1:/i }).first();
    const c2 = page.getByRole("button", { name: /View citation 2:/i }).first();
    const c3 = page.getByRole("button", { name: /View citation 3:/i }).first();

    // Doherty: immediate feedback check on first click + rapid follow-up clicks.
    const t0 = Date.now();
    await c1.click();
    await expect(page.locator("aside[aria-label='Cited source code']")).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(400);

    await c2.click();
    await c3.click();

    // Wait longer than chunk 1 delay to prove stale chunk 1 never overrides chunk 3.
    await page.waitForTimeout(700);
    await expect(page.locator("aside[aria-label='Cited source code']")).toContainText("get_conn");
    await expect(page.locator("aside[aria-label='Cited source code']")).not.toContainText("extract_bearer");
    expect(errors).toEqual([]);

    const stuckNames = await page.evaluate(() =>
      [...document.querySelectorAll("[data-rf-code-badge], [data-rf-source-idx]")]
        .map((el) => el.style.viewTransitionName)
        .filter((v) => v && v !== "none")
    );
    expect(stuckNames).toEqual([]);
  });

  test("exaggeration, secondary action check, reduced motion, Miller groups, and staging axe-core", async ({ page }) => {
    // 1. Auth screen error shake runs once under normal motion.
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator("header").getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Email").fill("qa@example.com");
    await page.getByLabel("Password", { exact: true }).fill("wrong-pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
    const alert = page.locator('[role="alert"][data-state="error"]');
    await alert.waitFor();
    const shakeAnim = await alert.evaluate((el) => {
      const s = getComputedStyle(el);
      return { name: s.animationName, iter: s.animationIterationCount };
    });
    expect(shakeAnim.iter).toBe("1");

    // 2. Document indexing -> ready secondary action Check mark + Miller groups in UserMenu & IndexDetails.
    let docPolls = 0;
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await installMockBackend(page, {
      signedIn: true,
      documents: [
        {
          doc_id: 299,
          filename: "Live_Scan.pdf",
          file_ext: "pdf",
          mime_type: "application/pdf",
          size_bytes: 1000,
          page_count: 1,
          status: "indexing",
          embed_done: 1,
          embed_total: 2,
          warnings: [],
        },
      ],
      messages: { 101: SAME_FILE_MSGS, 102: [] },
      handlers: {
        chunk: makeChunkHandler(),
        custom: async (route, method, pathname, _req, st, cors) => {
          if (pathname === "/documents" && method === "GET") {
            docPolls += 1;
            if (docPolls >= 2) st.documents[0].status = "ready";
            await route.fulfill({ status: 200, headers: cors, json: { documents: st.documents, limits: { max_mb: 10, max_pages: 100, max_docs: 10 } } });
            return true;
          }
          return false;
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });

    // Miller groups in UserMenu.
    await page.locator('button[title="QA Tester menu"]').click();
    await expect(page.getByRole("region", { name: "Daily usage" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Appearance" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Account" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Miller groups in Index details dialog.
    await page.locator('button[title="qa-org/demo-python-app"]').hover();
    await page.getByRole("button", { name: "More actions for demo-python-app" }).click();
    await page.getByRole("menuitem", { name: "Index details" }).click();
    await expect(page.getByRole("region", { name: "Summary" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Languages" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Skipped files" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Secondary action check mark on doc ready transition.
    await page.getByRole("tab", { name: "Documents" }).click();
    await expect(page.locator("[data-rf-doc-ready-check='true']")).toBeVisible({ timeout: 5000 });

    // 3. Staging contrast & axe-core WCAG 2.2 AA in light and dark mode.
    await page.getByRole("tab", { name: "Repos" }).click();
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    await page.getByText("extract_bearer").first().waitFor();
    await page.waitForTimeout(300);

    for (const theme of ["light", "dark"]) {
      if (theme === "dark") {
        await page.locator('button[title="QA Tester menu"]').click();
        await page.getByRole("menuitem", { name: "Dark theme" }).click();
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      } else {
        await page.waitForTimeout(150);
      }
      const bgs = await page.evaluate(() => ({
        ctx: getComputedStyle(document.querySelector(".code-line-context")).backgroundColor,
        hi: getComputedStyle(document.querySelector(".code-line-highlighted")).backgroundColor,
      }));
      expect(bgs.ctx).not.toBe(bgs.hi);

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious, `Axe violations in ${theme}: ${JSON.stringify(serious.map((v) => v.id))}`).toEqual([]);
    }
  });

  test("first repo index celebrates once only and respects reduced motion", async ({ page, context }) => {
    await page.addInitScript(() => {
      try { localStorage.removeItem("rf-first-index-celebrated"); } catch {}
    });
    await installMockBackend(page, { signedIn: true, repos: sampleRepos().slice(0, 1) });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('[data-index-repo-btn="true"]').click();
    await page.getByLabel("Public GitHub repository URL").first().fill("owner/first-new-repo");
    await page.getByRole("button", { name: "Add" }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("rf-first-index-celebrated"))).toBe("true");
    await expect(page.locator("[data-state='success']")).toBeVisible();

    // Verify reduced motion suppresses movement while retaining state feedback.
    const reducedPage = await context.newPage();
    await reducedPage.emulateMedia({ reducedMotion: "reduce" });
    await reducedPage.addInitScript(() => {
      try { localStorage.removeItem("repofetch-has-session"); } catch {}
    });
    await installMockBackend(reducedPage, { signedIn: false });
    await reducedPage.goto("/", { waitUntil: "networkidle" });
    await reducedPage.locator("header").getByRole("button", { name: "Sign in" }).click();
    await reducedPage.getByLabel("Email").fill("qa@example.com");
    await reducedPage.getByLabel("Password", { exact: true }).fill("wrong-pass");
    await reducedPage.getByRole("button", { name: "Sign in", exact: true }).last().click();
    const reducedAlert = reducedPage.locator('[role="alert"][data-state="error"]');
    await reducedAlert.waitFor();
    const anim = await reducedAlert.evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe("none");
    await reducedPage.close();
  });

  test("UserMenu popover is never clipped at narrow sidebar width and mobile sheet stays interactive", async ({ page, browser }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      try {
        localStorage.setItem("rf-minimal-sidebar-chat", JSON.stringify({ sidebar: 15, chat: 85 }));
      } catch {}
    });
    await installMockBackend(page, { signedIn: true });
    await page.goto("/", { waitUntil: "networkidle" });

    // Force sidebar panel to its 220px minimum via localStorage/layout or direct style check.
    await page.locator('button[title="QA Tester menu"]').click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();

    const clipCheck = await page.evaluate(() => {
      const m = document.querySelector('[role="menu"]');
      const aside = document.querySelector('aside[aria-label="Repositories"]');
      const mr = m.getBoundingClientRect();
      const ar = aside.getBoundingClientRect();
      return {
        menuRight: mr.right,
        menuWidth: mr.width,
        asideRight: ar.right,
        asideScrollW: aside.scrollWidth,
        asideClientW: aside.clientWidth,
        inBody: m.parentElement === document.body,
        viewportW: window.innerWidth,
      };
    });

    expect(clipCheck.inBody).toBe(true);
    expect(clipCheck.menuRight).toBeLessThanOrEqual(clipCheck.viewportW);
    expect(clipCheck.asideScrollW).toBeLessThanOrEqual(clipCheck.asideClientW + 1);

    // Ensure menu items are actually visible and clickable even when overflowing past asideRight.
    await page.getByRole("menuitem", { name: "Dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);

    // Verify mobile sheet UserMenu stays interactive inside Radix Dialog.
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await installMockBackend(mobilePage, { signedIn: true });
    await mobilePage.goto("/", { waitUntil: "networkidle" });
    await mobilePage.getByRole("button", { name: "Open repositories sidebar" }).click();
    await mobilePage.getByRole("dialog").waitFor();
    await mobilePage.locator('button[title="QA Tester menu"]').click();
    await mobilePage.getByRole("menuitem", { name: "Dark theme" }).click();
    await expect(mobilePage.locator("html")).toHaveClass(/dark/);
    await mobileCtx.close();
  });

  test("changing cited file immediately shows skeleton instead of previous file", async ({ page }) => {
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: SAME_FILE_MSGS, 102: [] },
      handlers: { chunk: makeChunkHandler({ 6001: 0, 6003: 600 }) },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText(/Requests pass through the verifier/).waitFor();

    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    await page.getByText("extract_bearer").first().waitFor();

    // Switch to a different file (6003, delayed 600ms) and assert skeleton appears IMMEDIATELY (no previous file)
    // while the gliding citation badge target stays mounted with the new number.
    await page.getByRole("button", { name: /View citation 3:/i }).first().click();
    const viewer = page.locator("aside[aria-label='Cited source code']");
    await expect(viewer.getByRole("status", { name: "Loading source code" })).toBeVisible({ timeout: 250 });
    await expect(viewer.locator("[data-rf-code-badge='true']")).toHaveText("3");
    await expect(viewer).not.toContainText("extract_bearer");
    await expect(viewer).toContainText("get_conn", { timeout: 2000 });
  });

  test("hitting Enter shows PixelLoader and scrolls chat down to it", async ({ page }) => {
    const longHistory = Array.from({ length: 16 }, (_, idx) => ({
      id: `lh-${idx}`,
      role: idx % 2 === 0 ? "user" : "assistant",
      found: true,
      text: `Earlier message ${idx + 1}: ` + "Detailed repository context explanation. ".repeat(10),
      citations: [],
    }));
    let resolveAsk;
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: longHistory, 102: [] },
      handlers: {
        ask: async (route, _rid, _body, _st, cors) => {
          await new Promise((r) => { resolveAsk = r; });
          return route.fulfill({
            status: 200,
            headers: cors,
            json: {
              assistant_message: { id: "a-new", role: "assistant", found: true, text: "Done answering.", citations: [] },
              questions_used_today: 4,
              questions_limit: 30,
            },
          });
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText(/Earlier message 1:/).waitFor();

    // Scroll all the way to the top before submitting a new question.
    const scroller = page.locator("main div.overflow-y-auto").first();
    await scroller.evaluate((el) => { el.scrollTop = 0; });
    const startScroll = await scroller.evaluate((el) => el.scrollTop);
    expect(startScroll).toBe(0);

    const textarea = page.locator("main textarea");
    await textarea.fill("How does torch trigger work?");
    await textarea.press("Enter");

    const loader = page.locator("[data-rf-pixel-loader='true']");
    await expect(loader).toBeVisible();
    // Should render 9 pixel cells and no circular progressbar in the thinking row.
    await expect(loader.locator("[data-on]")).toHaveCount(9);
    await expect(page.locator("[aria-label='Generating answer'] progress")).toHaveCount(0);

    // Wait for smooth scroll to settle and verify the loader is visible in the viewport.
    await expect.poll(() =>
      scroller.evaluate((el) => el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 40)
    , { timeout: 3000 }).toBe(true);
    await expect(loader).toBeInViewport();

    resolveAsk?.();
    await expect(page.getByText("Done answering.")).toBeVisible();
  });
});
