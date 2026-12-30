import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installMockBackend } from "../helpers/mockBackend.js";

test.describe("Landing page & auth routing", () => {
  test("signed-out sees landing page, Sign in / Get started open AuthScreen, signed-in goes straight to app", async ({ page }) => {
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    await expect(page.getByRole("heading", { level: 1, name: "Ask your code. Check the source." })).toBeVisible();
    await expect(page.getByText(/Example/).first()).toBeVisible();

    // No Pause/Play button per user feedback.
    await expect(page.getByRole("button", { name: /Pause example animation|Resume example animation/i })).toHaveCount(0);

    // Verify truthful copy guardrails (no banned claims).
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/\bSee the proof\b/i);
    expect(bodyText).not.toMatch(/\bverified answers\b/i);
    expect(bodyText).not.toMatch(/\b14 languages\b/i);
    expect(bodyText).not.toMatch(/\b3 OCR scripts\b/i);
    expect(bodyText).toMatch(/14 Tree-sitter parsers/i);
    expect(bodyText).toMatch(/3 languages in 2 scripts/i);
    expect(bodyText).toMatch(/Google's Gemini API/i);

    // Open Sign in mode, go back, open Get started (Sign up mode).
    await page.locator("header").getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to your workspace" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Ask your code. Check the source." })).toBeVisible();

    await page.locator("header").getByRole("button", { name: "Get started" }).click();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();

    // Signed-in visitor bypasses landing page completely.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await installMockBackend(page, { signedIn: true });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Add a public GitHub repo" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Ask your code. Check the source." })).toHaveCount(0);
  });

  test("demo steps match Paste/Index/Ask/Verify content with zero height fluctuation", async ({ page }) => {
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const stepsTablist = page.getByRole("tablist", { name: "Workflow steps" });
    const card = page.locator("[data-rf-demo-card='true']");
    const heights = [];

    for (const { label, expectText } of [
      { label: "Paste", expectText: "Paste a public GitHub URL" },
      { label: "Index", expectText: "Parse structure, keep top-level code" },
      { label: "Ask", expectText: "Ask in plain language" },
      { label: "Verify", expectText: "Open the cited lines yourself" },
    ]) {
      await stepsTablist.getByRole("tab", { name: label }).click();
      await expect(card.getByText(expectText)).toBeVisible();
      const h = (await card.boundingBox()).height;
      heights.push(h);
      await page.waitForTimeout(350);
      heights.push((await card.boundingBox()).height);
    }

    const spread = Math.max(...heights) - Math.min(...heights);
    expect(spread).toBeLessThanOrEqual(1);

    // Distinct visual content per step (Paste shows URL preview, Index shows progress bar, Verify shows code snippet).
    await stepsTablist.getByRole("tab", { name: "Paste" }).click();
    await expect(card.getByText("Index repo")).toBeVisible({ timeout: 5000 });
    await stepsTablist.getByRole("tab", { name: "Index" }).click();
    await expect(card.getByText("78%")).toBeVisible({ timeout: 5000 });
    await stepsTablist.getByRole("tab", { name: "Verify" }).click();
    await expect(card.getByRole("region", { name: "Example code snippet" })).toBeVisible({ timeout: 5000 });
  });

  test("360px header fits cleanly and mobile Use Cases tab indicator tracks wrapped rows without overlap", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const metrics = await page.evaluate(() => {
      const header = document.querySelector("header");
      const hRect = header.getBoundingClientRect();
      const items = Array.from(header.querySelectorAll("a, button")).filter((el) => {
        const s = getComputedStyle(el);
        return s.display !== "none" && s.visibility !== "hidden" && el.getBoundingClientRect().width > 0;
      });
      const rects = items.map((el) => {
        const r = el.getBoundingClientRect();
        return { label: el.getAttribute("aria-label") || el.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
      const overlaps = [];
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i];
          const b = rects[j];
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) {
            overlaps.push([a.label, b.label]);
          }
        }
      }
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        headerOverflow: rects.some((r) => r.right > hRect.right + 1 || r.left < hRect.left - 1),
        overlaps,
        count: rects.length,
      };
    });

    expect(metrics.scrollW).toBeLessThanOrEqual(metrics.innerW + 1);
    expect(metrics.headerOverflow).toBe(false);
    expect(metrics.overlaps).toEqual([]);
    expect(metrics.count).toBe(4);

    // Check wrapped Use Cases tab indicator aligns precisely on every tab at 360px.
    const tablist = page.getByRole("tablist", { name: "RepoFetch use cases" });
    await tablist.scrollIntoViewIfNeeded();
    for (const label of ["Students", "Developers", "Interview preparation"]) {
      const tab = tablist.getByRole("tab", { name: label });
      await tab.click();
      await page.waitForTimeout(260);
      const tabBox = await tab.boundingBox();
      const indBox = await page.locator("[data-rf-tab-indicator='true']").boundingBox();
      expect(Math.abs(indBox.x - tabBox.x)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(indBox.y - tabBox.y)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(indBox.width - tabBox.width)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(indBox.height - tabBox.height)).toBeLessThanOrEqual(1.5);
    }
  });

  test("nav links smooth-scroll to sections and reduced motion renders static finished demo", async ({ page, context }) => {
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    // Clicking FAQ scrolls smoothly down instead of remaining at top.
    await page.locator("header nav").getByRole("link", { name: "FAQ" }).click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1500);
    await expect(page).toHaveURL(/#faq$/);

    // Reduced motion renders static Verify state with all sections visible and caret paused.
    const rmPage = await context.newPage();
    await rmPage.emulateMedia({ reducedMotion: "reduce" });
    await installMockBackend(rmPage, { signedIn: false });
    await rmPage.goto("/", { waitUntil: "networkidle" });
    await expect(rmPage.getByRole("region", { name: "Example code snippet" })).toBeVisible();
    const caretAnim = await rmPage.locator(".rf-lp-caret").evaluate((el) => ({
      paused: el.dataset.paused,
      animationName: getComputedStyle(el).animationName,
    }));
    expect(caretAnim.paused).toBe("true");
    expect(caretAnim.animationName).toBe("none");
    const hiddenCount = await rmPage.evaluate(() =>
      Array.from(document.querySelectorAll("[data-reveal]")).filter((el) => Number(getComputedStyle(el).opacity) < 1).length
    );
    expect(hiddenCount).toBe(0);
    await rmPage.close();
  });

  test("Persona tabs support arrow keys, evidence switches snippet, FAQ expands, and axe passes (light & dark)", async ({ page }) => {
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const tablist = page.getByRole("tablist", { name: "RepoFetch use cases" });
    const studentsTab = tablist.getByRole("tab", { name: "Students" });
    await studentsTab.scrollIntoViewIfNeeded();
    await studentsTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(tablist.getByRole("tab", { name: "Developers" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Understand unfamiliar repositories faster")).toBeVisible();
    await page.keyboard.press("End");
    await expect(tablist.getByRole("tab", { name: "Interview preparation" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(studentsTab).toHaveAttribute("aria-selected", "true");

    const evBtn2 = page.locator("section").filter({ hasText: "Every citation links back to retrieved lines" }).getByRole("button", { name: "2" });
    await evBtn2.scrollIntoViewIfNeeded();
    await evBtn2.click();
    await expect(page.getByText("chat_messages_owner").first()).toBeVisible();

    const faqPrivacy = page.getByRole("button", { name: /How are uploaded documents handled/i });
    await faqPrivacy.scrollIntoViewIfNeeded();
    await faqPrivacy.click();
    await expect(page.locator("#faq").getByText(/free \(unpaid\) tier/i)).toBeVisible();

    for (const theme of ["light", "dark"]) {
      if (theme === "dark") {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.getByRole("button", { name: /Switch to dark theme/i }).click();
        await page.waitForTimeout(250);
      }
      await page.evaluate(() => {
        document.querySelectorAll("[data-reveal]").forEach((el) => {
          el.dataset.reveal = "shown";
        });
      });
      await page.waitForTimeout(900);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious, `Axe violations in ${theme}: ${JSON.stringify(serious.map((v) => v.id))}`).toEqual([]);
    }
  });

  test("Mobile evidence card keeps citation chips compact and highlights full scrollable line width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const section = page.locator("section").filter({ hasText: "Every citation links back to retrieved lines" });
    await section.scrollIntoViewIfNeeded();
    const chip1 = section.getByRole("button", { name: "1" });
    const chip2 = section.getByRole("button", { name: "2" });
    const b1 = await chip1.boundingBox();
    const b2 = await chip2.boundingBox();
    expect(b1.height).toBeLessThanOrEqual(26);
    expect(b2.height).toBeLessThanOrEqual(26);

    const snippet = section.getByRole("region", { name: "Cited code snippet" });
    await snippet.screenshot({ path: "landing/screenshots/mobile-evidence-card-left.png" });
    const card = chip1.locator("xpath=ancestor::div[@data-reveal][1]");
    await card.screenshot({ path: "landing/screenshots/mobile-evidence-fixed.png" });

    const metrics = await snippet.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      const hi = el.querySelector('[data-rf-evidence-highlight="true"]');
      const lines = Array.from(hi.children);
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        hiWidth: hi.getBoundingClientRect().width,
        hiRight: hi.getBoundingClientRect().right,
        elRight: el.getBoundingClientRect().right,
        lineRadii: lines.map((l) => getComputedStyle(l).borderRadius),
      };
    });
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
    // Highlight covers full scrollable inner width (minus 24px container padding + 2px border slack).
    expect(metrics.hiWidth).toBeGreaterThanOrEqual(metrics.scrollWidth - 26);
    expect(metrics.hiRight).toBeGreaterThanOrEqual(metrics.elRight - 14);
    expect(metrics.lineRadii.every((r) => r === "0px")).toBe(true);
    await snippet.screenshot({ path: "landing/screenshots/mobile-evidence-scrolled.png" });
  });
});
