import { expect, test } from "@playwright/test";
import { installMockBackend, sampleRepos } from "../helpers/mockBackend.js";

test.describe("Repo overview (cited, cached, lazy-loaded Mermaid)", () => {
  test("generates cited overview, renders sanitized Mermaid SVG, and opens citation", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const repo = {
      ...sampleRepos()[0],
      commit_sha: "abc1234567890",
    };
    let generatedCount = 0;

    await installMockBackend(page, {
      signedIn: true,
      repos: [repo],
      messages: { 101: [] },
    });

    await page.route("**/repos/101/updates*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ has_updates: false, cached: true, error: null }),
      });
    });

    await page.route("**/repos/101/overview", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({ repo_id: 101, commit_sha: "abc1234567890", cached: false, overview: null }),
        });
        return;
      }
      generatedCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({
          repo_id: 101,
          commit_sha: "abc1234567890",
          cached: false,
          overview: {
            purpose: "Handles token authentication and session queries.",
            purpose_citations: [
              {
                chunk_id: 5001,
                file_path: "src/auth/verify_token_service.py",
                symbol_name: "verify_bearer_token",
                start_line: 10,
                end_line: 28,
              },
            ],
            key_folders: [
              {
                path: "src/auth",
                summary: "Bearer token verification helpers.",
                citations: [
                  {
                    chunk_id: 5001,
                    file_path: "src/auth/verify_token_service.py",
                    symbol_name: "verify_bearer_token",
                    start_line: 10,
                    end_line: 28,
                  },
                ],
              },
            ],
            entry_points: [
              {
                file_path: "src/auth/verify_token_service.py",
                symbol_name: "verify_bearer_token",
                summary: "Validates incoming tokens.",
                citations: [
                  {
                    chunk_id: 5001,
                    file_path: "src/auth/verify_token_service.py",
                    symbol_name: "verify_bearer_token",
                    start_line: 10,
                    end_line: 28,
                  },
                ],
              },
            ],
            mermaid_diagram: "flowchart LR\n  A[Client] --> B[Auth Service]\n  B --> C[Database]",
            model: "gemini-3.5-flash-lite",
          },
        }),
      });
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByRole("button", { name: "Repository overview" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Uses 1 daily question/i)).toBeVisible();

    await dialog.getByRole("button", { name: "Generate overview" }).click();
    await expect.poll(() => generatedCount).toBe(1);
    await expect(dialog.getByText("Handles token authentication and session queries.")).toBeVisible();
    await expect(dialog.getByText("src/auth", { exact: true })).toBeVisible();

    const svg = dialog.locator('svg[role="img"]');
    await expect(svg).toBeVisible({ timeout: 10000 });
    expect(await svg.locator("script, foreignObject").count()).toBe(0);

    // Clicking a citation closes overview and opens the code panel.
    await dialog.getByRole("button", { name: /verify_token_service\.py:10-28/ }).first().click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("region", { name: /verify_token_service\.py/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("cached overview opens without POST and renders cleanly in dark mode on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let postCalls = 0;
    const repo = { ...sampleRepos()[0], commit_sha: "abc1234567890" };
    await installMockBackend(page, {
      signedIn: true,
      repos: [repo],
      messages: { 101: [] },
    });
    await page.route("**/repos/101/updates*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ has_updates: false, cached: true, error: null }),
      });
    });
    await page.route("**/repos/101/overview", async (route) => {
      if (route.request().method() === "POST") {
        postCalls += 1;
        await route.abort();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({
          repo_id: 101,
          commit_sha: "abc1234567890",
          cached: true,
          overview: {
            purpose: "Cached repo summary.",
            purpose_citations: [],
            key_folders: [],
            entry_points: [],
            mermaid_diagram: "flowchart TD\n  A[Start] --> B[End]",
            model: "gemini-3.5-flash-lite",
          },
        }),
      });
    });

    await page.addInitScript(() => localStorage.setItem("rf-theme", "dark"));
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Open repositories sidebar" }).click();
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByRole("button", { name: "Repository overview" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Cached repo summary.")).toBeVisible();
    await expect(dialog.locator('svg[role="img"]')).toBeVisible({ timeout: 10000 });
    expect(postCalls).toBe(0);
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
  });
});
