import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installMockBackend, sampleDocMessages, sampleMessages101 } from "../helpers/mockBackend.js";

test.describe("User message actions (ChatPanel & DocumentChatPanel)", () => {
  test("hover/focus reveals row with zero layout shift; timestamp only when created_at exists", async ({ page }) => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    const msgs = [
      { id: "u-ts", role: "user", text: "With timestamp", created_at: fiveMinAgo },
      { id: "a-ts", role: "assistant", found: true, text: "Reply 1.", citations: [] },
      { id: "u-nots", role: "user", text: "Without timestamp" },
      { id: "a-nots", role: "assistant", found: true, text: "Reply 2.", citations: [] },
    ];
    await installMockBackend(page, { signedIn: true, messages: { 101: msgs, 102: [] } });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText("With timestamp").waitFor();

    const groups = page.locator(".rf-msg-group");
    const firstGroup = groups.nth(0);
    const secondGroup = groups.nth(1);
    const firstActions = firstGroup.locator(".rf-msg-actions");

    // Timestamp shown only on the message with created_at
    await expect(firstActions.locator("time")).toBeVisible();
    await expect(firstActions.locator("time")).toContainText(/5/);
    await expect(secondGroup.locator("time")).toHaveCount(0);

    // Zero layout shift: height before hover === height after hover
    const beforeBox = await firstGroup.boundingBox();
    const beforeOpacity = await firstActions.evaluate((el) => getComputedStyle(el).opacity);
    expect(beforeOpacity).toBe("0");

    await firstGroup.hover();
    await expect.poll(() => firstActions.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    const afterBox = await firstGroup.boundingBox();
    expect(Math.abs(afterBox.height - beforeBox.height)).toBeLessThanOrEqual(0.5);

    // Axe WCAG check with row visible
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  });

  test("Copy writes exact text, shows checkmark for 1.5s, and surfaces error on failure", async ({ page }) => {
    await page.addInitScript(() => {
      window.__clipText = null;
      window.__clipFail = false;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            if (window.__clipFail) throw new Error("Denied");
            window.__clipText = text;
          },
        },
      });
    });
    const exactQ = "Line 1 with **stars**\nLine 2?";
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: [{ id: "u-1", role: "user", text: exactQ, created_at: new Date().toISOString() }], 102: [] },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText(/Line 1 with/).waitFor();

    const group = page.locator(".rf-msg-group").first();
    await group.hover();
    await group.getByRole("button", { name: "Copy question" }).click();

    await expect.poll(() => page.evaluate(() => window.__clipText)).toBe(exactQ);
    await expect(group.getByRole("button", { name: "Copied question" })).toBeVisible();
    // Reverts after ~1.5s
    await expect(group.getByRole("button", { name: "Copy question" })).toBeVisible({ timeout: 3000 });

    // Failure case
    await page.evaluate(() => { window.__clipFail = true; });
    await group.getByRole("button", { name: "Copy question" }).click();
    await expect(group.getByRole("alert")).toContainText("Copy failed");
  });

  test("Retry resends in repo chat, keeps old messages, blocks double-clicks, and disables during load", async ({ page }) => {
    let askCalls = 0;
    let releaseAsk;
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: sampleMessages101(), 102: [] },
      handlers: {
        ask: async (route, rid, body, st, cors) => {
          askCalls += 1;
          await new Promise((r) => { releaseAsk = r; });
          const uMsg = { id: `u-${Date.now()}`, role: "user", text: body.question, created_at: new Date().toISOString() };
          const aMsg = { id: `a-${Date.now()}`, role: "assistant", found: true, text: "Retried answer.", citations: [] };
          st.messages[rid].push(uMsg, aMsg);
          return route.fulfill({
            status: 200,
            headers: cors,
            json: { ...aMsg, user_message: uMsg, assistant_message: aMsg, questions_used_today: 4, questions_limit: 30 },
          });
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText("How is authentication verified?").waitFor();

    const firstGroup = page.locator(".rf-msg-group").first();
    await firstGroup.hover();
    const retryBtn = firstGroup.getByRole("button", { name: "Retry question" });
    await retryBtn.dblclick();

    // Wait for loading state; buttons disable and only 1 POST sent
    await expect(retryBtn).toBeDisabled();
    await expect(firstGroup.getByRole("button", { name: "Edit question" })).toBeDisabled();
    await expect.poll(() => askCalls).toBe(1);

    releaseAsk?.();
    await expect(page.getByText("Retried answer.")).toBeVisible();
    // Both original and retried user bubbles stay in thread
    await expect(page.locator(".rf-msg-group")).toHaveCount(2);
  });

  test("Edit handles Shift+Enter, Escape cancel, 1000-char limit, Enter send, and daily-limit disable", async ({ page }) => {
    const sent = [];
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: sampleMessages101(), 102: [] },
      usage: { repos_added: 1, repos_limit: 5, questions_asked: 29, questions_limit: 30 },
      handlers: {
        ask: async (route, rid, body, st, cors) => {
          sent.push(body.question);
          const uMsg = { id: `u-e-${sent.length}`, role: "user", text: body.question, created_at: new Date().toISOString() };
          const aMsg = { id: `a-e-${sent.length}`, role: "assistant", found: true, text: "Edited answer.", citations: [] };
          st.messages[rid].push(uMsg, aMsg);
          return route.fulfill({
            status: 200,
            headers: cors,
            json: { ...aMsg, user_message: uMsg, assistant_message: aMsg, questions_used_today: 30, questions_limit: 30 },
          });
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText("How is authentication verified?").waitFor();

    const firstGroup = page.locator(".rf-msg-group").first();
    await firstGroup.hover();
    const editBtn = firstGroup.getByRole("button", { name: "Edit question" });
    await editBtn.click();

    const editor = firstGroup.getByRole("textbox", { name: "Edit question" });
    await expect(editor).toBeFocused();
    await expect(editor).toHaveAttribute("maxlength", "1000");

    // Esc cancels and returns focus to Edit button
    await editor.press("Escape");
    await expect(editor).toHaveCount(0);
    await expect(editBtn).toBeFocused();

    // Open again, verify Shift+Enter adds a newline, Enter sends
    await editBtn.click();
    const editor2 = firstGroup.getByRole("textbox", { name: "Edit question" });
    await editor2.fill("a".repeat(805));
    await expect(firstGroup).toContainText("805/1000");
    await editor2.fill("Edited line 1");
    await editor2.press("Shift+Enter");
    await editor2.type("Edited line 2");
    await expect(editor2).toHaveValue("Edited line 1\nEdited line 2");
    await editor2.press("Enter");

    await expect.poll(() => sent).toEqual(["Edited line 1\nEdited line 2"]);
    await expect(page.getByText("Edited answer.")).toBeVisible();
    // Original question remains AND new edited question is appended
    await expect(page.locator(".rf-msg-group")).toHaveCount(2);

    // Now at 30/30 daily limit -> Retry and Edit disabled
    await firstGroup.hover();
    await expect(firstGroup.getByRole("button", { name: "Retry question" })).toBeDisabled();
    await expect(firstGroup.getByRole("button", { name: "Edit question" })).toBeDisabled();
  });

  test("Document chat Retry uses currently selected documents", async ({ page }) => {
    let seenDocIds = null;
    await installMockBackend(page, {
      signedIn: true,
      docMessages: sampleDocMessages(),
      handlers: {
        askDocs: async (route, body, st, cors) => {
          seenDocIds = body.doc_ids;
          const uMsg = { id: "du-new", role: "user", text: body.question, created_at: new Date().toISOString() };
          const aMsg = { id: "da-new", role: "assistant", found: true, text: "Doc retry done.", citations: [] };
          st.docMessages.push(uMsg, aMsg);
          return route.fulfill({
            status: 200,
            headers: cors,
            json: { ...aMsg, user_message: uMsg, assistant_message: aMsg, questions_used_today: 4, questions_limit: 30 },
          });
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Documents" }).click();
    await page.getByText(/वाचनालयाची वेळ/).waitFor();

    // Select only Typed_Guide.pdf (doc_id 201)
    await page.getByRole("checkbox", { name: /Select Typed_Guide\.pdf/i }).check();

    const firstGroup = page.locator(".rf-msg-group").first();
    await firstGroup.hover();
    await firstGroup.getByRole("button", { name: "Retry question" }).click();

    await expect.poll(() => seenDocIds).toEqual([201]);
    await expect(page.getByText("Doc retry done.")).toBeVisible();
    await expect(page.locator(".rf-msg-group")).toHaveCount(2);
  });

  test("touch screen always displays action row with >= 44px targets", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await installMockBackend(page, { signedIn: true, messages: { 101: sampleMessages101(), 102: [] } });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Open repositories sidebar" }).click();
    await page.locator('button[title="qa-org/demo-python-app"]').tap();
    await page.getByText("How is authentication verified?").waitFor();

    const row = page.locator(".rf-msg-actions").first();
    await expect(row).toHaveCSS("opacity", "1");
    const small = await row.evaluate((el) =>
      [...el.querySelectorAll("button")]
        .map((b) => {
          const r = b.getBoundingClientRect();
          return { label: b.getAttribute("aria-label"), w: r.width, h: r.height };
        })
        .filter((x) => x.w < 43.5 || x.h < 43.5)
    );
    expect(small).toEqual([]);
    await ctx.close();
  });

  test("Retry and Edit pass replace_after_id and erase previous answer on success only", async ({ page }) => {
    const seen = [];
    let shouldFail = true;
    await installMockBackend(page, {
      signedIn: true,
      messages: {
        101: [
          { id: "10", role: "user", text: "Original Q", created_at: new Date().toISOString() },
          { id: "11", role: "assistant", found: true, text: "OLD ANSWER TEXT", citations: [] },
        ],
        102: [],
      },
      handlers: {
        ask: async (route, rid, body, st, cors) => {
          seen.push(body);
          if (shouldFail) {
            shouldFail = false;
            return route.fulfill({ status: 500, headers: cors, json: { detail: "Temporary error" } });
          }
          const uMsg = { id: "12", role: "user", text: body.question, created_at: new Date().toISOString() };
          const aMsg = { id: "13", role: "assistant", found: true, text: "NEW ANSWER TEXT", citations: [] };
          st.messages[rid] = [st.messages[rid][0], uMsg, aMsg];
          return route.fulfill({
            status: 200,
            headers: cors,
            json: {
              ...aMsg,
              user_message: uMsg,
              assistant_message: aMsg,
              replaced_message_id: "11",
              questions_used_today: 5,
              questions_limit: 30,
            },
          });
        },
      },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByText("OLD ANSWER TEXT").waitFor();

    // First Retry fails -> old answer must stay intact.
    const firstGroup = page.locator(".rf-msg-group").first();
    await firstGroup.hover();
    await firstGroup.getByRole("button", { name: "Retry question" }).click();
    await expect(page.getByText("Temporary error")).toBeVisible();
    await expect(page.getByText("OLD ANSWER TEXT")).toBeVisible();
    expect(seen[0].replace_after_id).toBe(10);

    // Second attempt succeeds -> old answer is erased and new answer appears.
    await firstGroup.hover();
    await firstGroup.getByRole("button", { name: "Edit question" }).click();
    const editor = firstGroup.getByRole("textbox", { name: "Edit question" });
    await editor.fill("Edited Q");
    await editor.press("Enter");

    await expect(page.getByText("NEW ANSWER TEXT")).toBeVisible();
    await expect(page.getByText("OLD ANSWER TEXT")).toHaveCount(0);
    expect(seen[1].replace_after_id).toBe(10);
  });
});
