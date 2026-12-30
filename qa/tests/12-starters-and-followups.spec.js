import { expect, test } from "@playwright/test";
import { installMockBackend, sampleRepos } from "../helpers/mockBackend.js";

test.describe("Starter and follow-up questions", () => {
  test("empty chat renders 3 starter questions built from sample_files with no model call", async ({ page }) => {
    const repoWithFiles = {
      ...sampleRepos()[0],
      sample_files: ["backend/app/main.py", "package.json", "README.md", "src/auth.py"],
    };
    await installMockBackend(page, {
      signedIn: true,
      repos: [repoWithFiles],
      messages: { 101: [] },
    });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();

    await expect(page.getByRole("button", { name: /main\.py/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /package\.json/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /README\.md/i })).toBeVisible();
  });

  test("follow-up chips render below latest grounded answer, send on click, and disable at limit", async ({ page }) => {
    const sent = [];
    const msgs = [
      { id: "1", role: "user", text: "Where is auth?" },
      {
        id: "2",
        role: "assistant",
        found: true,
        text: "Auth is in `auth.py`.",
        citations: [],
        follow_ups: ["Old follow-up should not appear"],
      },
      { id: "3", role: "user", text: "How are tokens verified?" },
      {
        id: "4",
        role: "assistant",
        found: true,
        text: "Tokens use EdDSA.",
        citations: [],
        follow_ups: ["Where are JWKS keys cached?", "What happens on expired token?"],
      },
    ];
    await installMockBackend(page, {
      signedIn: true,
      messages: { 101: msgs, 102: [] },
      usage: { repos_added: 1, repos_limit: 5, questions_asked: 29, questions_limit: 30 },
      handlers: {
        ask: async (route, rid, body, st, cors) => {
          sent.push(body.question);
          const uMsg = { id: "5", role: "user", text: body.question, created_at: new Date().toISOString() };
          const aMsg = {
            id: "6",
            role: "assistant",
            found: true,
            text: "Cached in memory.",
            citations: [],
            follow_ups: ["When does cache refresh?"],
          };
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

    // Only latest assistant answer shows follow-up chips
    await expect(page.getByRole("button", { name: "Old follow-up should not appear" })).toHaveCount(0);
    const chip = page.getByRole("button", { name: "Where are JWKS keys cached?" });
    await expect(chip).toBeVisible();
    await chip.click();

    await expect.poll(() => sent).toEqual(["Where are JWKS keys cached?"]);
    await expect(page.getByText("Cached in memory.")).toBeVisible();

    // Now at 30/30 daily limit -> new follow-up chip is disabled
    await expect(page.getByRole("button", { name: "When does cache refresh?" })).toBeDisabled();
  });
});
