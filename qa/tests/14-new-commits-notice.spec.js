import { expect, test } from "@playwright/test";
import { installMockBackend, sampleRepos } from "../helpers/mockBackend.js";

test.describe("New-commits notice", () => {
  test("shows notice when newer commits exist, never auto-reindexes, confirms Re-index, and dismisses", async ({ page }) => {
    let reindexCalls = 0;
    const repo = {
      ...sampleRepos()[0],
      commit_sha: "1111111111111111111111111111111111111111",
    };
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
        body: JSON.stringify({
          repo_id: 101,
          indexed_commit_sha: "1111111111111111111111111111111111111111",
          latest_commit_sha: "2222222222222222222222222222222222222222",
          has_updates: true,
          checked_at: "2026-12-30T10:00:00Z",
          cached: true,
          error: null,
        }),
      });
    });

    await page.route("**/repos/101/reindex", async (route) => {
      reindexCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({
          ...repo,
          commit_sha: "2222222222222222222222222222222222222222",
          index_status: "ready",
          files_scanned: 10,
          files_indexed: 10,
          chunks_reused: 30,
        }),
      });
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();

    await expect(page.getByText(/New commits available on GitHub/i)).toBeVisible();
    await expect(page.getByText(/1111111 → 2222222/)).toBeVisible();
    expect(reindexCalls).toBe(0);

    // Dismissing hides notice without triggering re-index
    await page.getByRole("button", { name: "Dismiss new commits notice" }).click();
    await expect(page.getByText(/New commits available on GitHub/i)).toHaveCount(0);
    expect(reindexCalls).toBe(0);

    // Reloading shows it again and Re-index asks for confirmation first
    await page.reload({ waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await expect(page.getByText(/New commits available on GitHub/i)).toBeVisible();
    await page.getByRole("button", { name: "Re-index", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(reindexCalls).toBe(0);
    await dialog.getByRole("button", { name: "Re-index" }).click();
    await expect.poll(() => reindexCalls).toBe(1);
  });

  test("stays hidden when repo is already up to date", async ({ page }) => {
    await installMockBackend(page, {
      signedIn: true,
      repos: [sampleRepos()[0]],
      messages: { 101: [] },
    });
    await page.route("**/repos/101/updates*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({
          repo_id: 101,
          indexed_commit_sha: "abc1234",
          latest_commit_sha: "abc1234",
          has_updates: false,
          checked_at: "2026-12-30T10:00:00Z",
          cached: true,
          error: null,
        }),
      });
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.waitForTimeout(300);
    await expect(page.getByText(/New commits available on GitHub/i)).toHaveCount(0);
  });
});
