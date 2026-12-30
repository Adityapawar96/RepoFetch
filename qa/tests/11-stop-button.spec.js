import { expect, test } from "@playwright/test";
import { installMockBackend, sampleDocMessages, sampleMessages101 } from "../helpers/mockBackend.js";

test.describe("Stop button while answering (AbortController)", () => {
  test("repo chat Stop aborts fetch, restores question, shows honest notice, and avoids error bubble", async ({ page }) => {
    let sawAbort = false;
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: sampleMessages101(), 102: [] },
      handlers: {
        ask: async (route) => {
          route.request().failure();
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 5000);
            page.on("requestfailed", (req) => {
              if (req.url().endsWith("/ask")) {
                sawAbort = true;
                clearTimeout(timer);
                resolve();
              }
            });
          });
          await route.abort("aborted").catch(() => {});
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText("How is authentication verified?").waitFor();

    const textarea = page.locator("main textarea");
    await textarea.fill("Explain the JWT signing flow");
    await textarea.press("Enter");

    const stopBtn = page.getByRole("button", { name: "Stop generating" });
    await expect(stopBtn).toBeVisible();
    await expect(page.getByRole("button", { name: "Send question" })).toHaveCount(0);

    // Keyboard activation works too
    await stopBtn.focus();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("button", { name: "Send question" })).toBeVisible();
    await expect(textarea).toHaveValue("Explain the JWT signing flow");
    await expect(page.getByRole("status").filter({ hasText: /may still finish and count/i })).toBeVisible();
    // No red error card appended
    await expect(page.locator("[role='alert']")).toHaveCount(0);
    await expect.poll(() => sawAbort).toBe(true);
    // Original thread remains intact
    await expect(page.locator(".rf-msg-group")).toHaveCount(1);
  });

  test("document chat Stop works on mobile with >= 44px touch target", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await ctx.newPage();
    await installMockBackend(page, {
      signedIn: true,
      docMessages: sampleDocMessages(),
      handlers: {
        askDocs: async (route) => {
          await new Promise((r) => setTimeout(r, 4000));
          await route.abort("aborted").catch(() => {});
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Open repositories sidebar" }).tap();
    await page.getByRole("tab", { name: "Documents" }).tap();
    await page.getByRole("button", { name: "Close documents sidebar" }).tap();
    await page.getByText(/वाचनालयाची वेळ/).waitFor();

    const textarea = page.locator("main textarea");
    await textarea.fill("Check timing rules");
    await page.getByRole("button", { name: "Send question" }).tap();

    const stopBtn = page.getByRole("button", { name: "Stop generating" });
    await expect(stopBtn).toBeVisible();
    const box = await stopBtn.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(43.5);
    expect(box.height).toBeGreaterThanOrEqual(43.5);

    await stopBtn.tap();
    await expect(textarea).toHaveValue("Check timing rules");
    await expect(page.getByRole("status").filter({ hasText: /may still finish and count/i })).toBeVisible();
    await expect(page.locator("[role='alert']")).toHaveCount(0);
    await ctx.close();
  });
});
