import { expect, test } from "@playwright/test";
import { installMockBackend } from "../helpers/mockBackend.js";

async function instrumentReveal(page) {
  await page.addInitScript(() => {
    window.__vt = {
      calls: 0,
      animCalls: [],
      sawThemeSwitchClass: false,
      errors: [],
    };
    const origStart = document.startViewTransition?.bind(document);
    if (origStart) {
      document.startViewTransition = function patchedStart(cb) {
        window.__vt.calls += 1;
        if (document.documentElement.classList.contains("theme-switch")) {
          window.__vt.sawThemeSwitchClass = true;
        }
        return origStart(cb);
      };
    }
    const origAnimate = Element.prototype.animate;
    Element.prototype.animate = function patchedAnimate(keyframes, options) {
      if (options?.pseudoElement === "::view-transition-new(root)") {
        window.__vt.animCalls.push({
          keyframes,
          duration: options.duration,
          easing: options.easing,
          pseudoElement: options.pseudoElement,
        });
      }
      return origAnimate.call(this, keyframes, options);
    };
    window.addEventListener("error", (e) => window.__vt.errors.push(e.message));
  });
}

test.describe("Circular theme reveal", () => {
  test("mouse click on AuthScreen triggers circular reveal from click point and persists", async ({ page }) => {
    await instrumentReveal(page);
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const btn = page.getByRole("button", { name: /Switch to dark theme/i });
    const box = await btn.boundingBox();
    const clickX = Math.round(box.x + box.width * 0.75);
    const clickY = Math.round(box.y + box.height * 0.25);

    await page.mouse.click(clickX, clickY);
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");

    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switch"))).toBe(false);

    const state = await page.evaluate(() => window.__vt);
    expect(state.errors).toEqual([]);
    const hasVt = await page.evaluate(() => typeof document.startViewTransition === "function");
    if (hasVt) {
      expect(state.calls).toBe(1);
      expect(state.sawThemeSwitchClass).toBe(true);
      await expect.poll(() => page.evaluate(() => window.__vt.animCalls.length)).toBe(1);
      const anim = await page.evaluate(() => window.__vt.animCalls[0]);
      expect(anim.duration).toBe(400);
      expect(anim.easing).toBe("ease-in-out");
      expect(anim.keyframes.clipPath[0]).toMatch(new RegExp(`^circle\\(0 at ${clickX}px ${clickY}px\\)$`));
    }
  });

  test("touch tap toggles theme cleanly with circular reveal", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await ctx.newPage();
    await instrumentReveal(page);
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const btn = page.getByRole("button", { name: /Switch to dark theme/i });
    await btn.tap();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switch"))).toBe(false);

    const state = await page.evaluate(() => window.__vt);
    expect(state.errors).toEqual([]);
    await ctx.close();
  });

  test("keyboard Enter and Space use button center as reveal origin", async ({ page }) => {
    await instrumentReveal(page);
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const btn = page.getByRole("button", { name: /Switch to dark theme/i });
    const box = await btn.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await btn.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switch"))).toBe(false);

    const hasVt = await page.evaluate(() => typeof document.startViewTransition === "function");
    if (hasVt) {
      await expect.poll(() => page.evaluate(() => window.__vt.animCalls.length)).toBe(1);
      const clip0 = await page.evaluate(() => window.__vt.animCalls[0].keyframes.clipPath[0]);
      const m = clip0.match(/^circle\(0 at ([\d.]+)px ([\d.]+)px\)$/);
      expect(m).not.toBeNull();
      expect(Math.abs(parseFloat(m[1]) - cx)).toBeLessThanOrEqual(2);
      expect(Math.abs(parseFloat(m[2]) - cy)).toBeLessThanOrEqual(2);
    }

    // Space toggles back to light
    await page.keyboard.press("Space");
    await expect(page.locator("html")).toHaveClass(/light/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("light");
  });

  test("reduced motion skips view transition and switches immediately", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await instrumentReveal(page);
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    await page.getByRole("button", { name: /Switch to dark theme/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");

    const state = await page.evaluate(() => window.__vt);
    expect(state.calls).toBe(0);
    expect(state.animCalls).toHaveLength(0);
    expect(state.sawThemeSwitchClass).toBe(false);
    expect(state.errors).toEqual([]);
    await ctx.close();
  });

  test("rapid triple taps land on exact final theme with clean class state", async ({ page }) => {
    await instrumentReveal(page);
    await installMockBackend(page, { signedIn: false });
    await page.goto("/", { waitUntil: "networkidle" });

    const btn = page.locator('button[aria-label*="Switch to"]');
    await btn.click();
    await page.waitForTimeout(30);
    await btn.click();
    await page.waitForTimeout(30);
    await btn.click();

    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switch"))).toBe(false);
    expect(await page.evaluate(() => window.__vt.errors)).toEqual([]);
  });

  test("toggle inside UserMenu works with circular reveal on desktop and mobile sheet", async ({ page, browser }) => {
    await instrumentReveal(page);
    await installMockBackend(page, { signedIn: true });
    await page.goto("/", { waitUntil: "networkidle" });

    await page.locator('button[title="QA Tester menu"]').click();
    const darkItem = page.getByRole("menuitem", { name: "Dark theme" });
    const box = await darkItem.boundingBox();
    const clickX = Math.round(box.x + box.width * 0.6);
    const clickY = Math.round(box.y + box.height * 0.5);

    await page.mouse.click(clickX, clickY);
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("theme-switch"))).toBe(false);

    const hasVt = await page.evaluate(() => typeof document.startViewTransition === "function");
    if (hasVt) {
      await expect.poll(() => page.evaluate(() => window.__vt.animCalls.length)).toBe(1);
      const clip0 = await page.evaluate(() => window.__vt.animCalls[0].keyframes.clipPath[0]);
      expect(clip0).toMatch(new RegExp(`^circle\\(0 at ${clickX}px ${clickY}px\\)$`));
    }

    // Mobile sheet UserMenu toggle
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const mobilePage = await mobileCtx.newPage();
    await instrumentReveal(mobilePage);
    await installMockBackend(mobilePage, { signedIn: true });
    await mobilePage.goto("/", { waitUntil: "networkidle" });
    await mobilePage.getByRole("button", { name: "Open repositories sidebar" }).click();
    await mobilePage.getByRole("dialog").waitFor();
    await mobilePage.locator('button[title="QA Tester menu"]').tap();
    await mobilePage.getByRole("menuitem", { name: "Dark theme" }).tap();
    await expect(mobilePage.locator("html")).toHaveClass(/dark/);
    expect(await mobilePage.evaluate(() => localStorage.getItem("repofetch-theme"))).toBe("dark");
    await expect.poll(() => mobilePage.evaluate(() => document.documentElement.classList.contains("theme-switch"))).toBe(false);
    expect(await mobilePage.evaluate(() => window.__vt.errors)).toEqual([]);
    await mobileCtx.close();
  });
});
