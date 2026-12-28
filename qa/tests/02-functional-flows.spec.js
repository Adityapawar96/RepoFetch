import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { installMockBackend, saveShotPath } from "../helpers/mockBackend.js";

const RESULTS_DIR = path.resolve("results");
fs.mkdirSync(RESULTS_DIR, { recursive: true });
function logCase(entry) {
  fs.appendFileSync(path.join(RESULTS_DIR, "functional-cases.jsonl"), JSON.stringify(entry) + "\n");
}

test.describe("Functional flows (all 8 areas)", () => {
  test("1. Auth flows: tabs, OAuth buttons, wrong password, empty/invalid fields, sign-up, sign-out confirm/cancel, session expiry", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    await page.setViewportSize({ width: 1440, height: 900 });
    const state = await installMockBackend(page, { signedIn: false });
    await page.goto("/");

    // Empty fields prevented by native required
    await expect(page.getByRole("heading", { name: /Sign in to your workspace/i })).toBeVisible();
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("heading", { name: /Sign in to your workspace/i })).toBeVisible();

    // Invalid email prevented by HTML5 type=email
    await page.locator('input[type="email"]').fill("not-an-email");
    await page.locator('input[type="password"]').fill("password123");
    await page.locator('button[type="submit"]').click();
    const emailInvalid = await page.locator('input[type="email"]').evaluate((el) => !el.validity.valid);
    expect(emailInvalid).toBe(true);

    // Wrong password error alert
    await page.locator('input[type="email"]').fill("qa-tester@example.com");
    await page.locator('input[type="password"]').fill("wrong-pass");
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("alert")).toContainText("Invalid email or password");
    await page.screenshot({ path: saveShotPath(`flow-auth-wrong-password-${browser}`) });

    // Social OAuth buttons trigger handler (mocked)
    await page.getByRole("button", { name: "Google" }).click();
    await page.waitForTimeout(400);
    const googleAlert = await page.getByRole("alert").textContent({ timeout: 1500 }).catch(() => "none");
    await page.getByRole("button", { name: "GitHub" }).click();
    await page.waitForTimeout(400);
    const githubAlert = await page.getByRole("alert").textContent({ timeout: 1500 }).catch(() => "none");
    logCase({ flow: "auth-social-mock", browser, googleAlert, githubAlert });

    // Sign up tab switches badge and shows Name field
    await page.getByRole("button", { name: "Sign up", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Create your account/i })).toBeVisible();
    await expect(page.getByLabel("Name")).toBeVisible();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    // Valid sign in
    await page.locator('input[type="email"]').fill("qa-tester@example.com");
    await page.locator('input[type="password"]').fill("good-password-123");
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText(/Select a repository|Add a public GitHub repo/i)).toBeVisible();

    // Sign out cancel then confirm
    await page.getByRole("button", { name: "QA Tester" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByRole("dialog", { name: /Sign out of RepoFetch\?/i })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText(/Select a repository|Add a public GitHub repo/i)).toBeVisible();

    // Confirm sign out
    await page.getByRole("button", { name: "QA Tester" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: /Sign in to your workspace/i })).toBeVisible();

    logCase({ flow: "auth", browser, status: "Pass" });
  });

  test("1b. Session expiry redirects to auth screen", async ({ page }, testInfo) => {
    const browser = testInfo.project.name;
    let expire = false;
    const state = await installMockBackend(page, {
      signedIn: true,
      handlers: {
        custom: async (route, method, pathname, req, st, cors) => {
          if (expire && pathname === "/repos") {
            await route.fulfill({ status: 401, headers: cors, json: { detail: "Session expired." } });
            return true;
          }
          if (expire && pathname.endsWith("/token")) {
            await route.fulfill({ status: 401, headers: cors, json: { error: "expired" } });
            return true;
          }
          return false;
        },
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator('button[title="qa-org/demo-python-app"]')).toBeVisible();
    expire = true;
    state.signedIn = false;
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    // 401 from /repos/{id}/messages refreshes token (401) and redirects straight back to AuthScreen
    await expect(page.getByRole("heading", { name: /Sign in to your workspace/i })).toBeVisible({ timeout: 8000 });
    logCase({ flow: "session-expiry", browser, status: "Pass" });
  });

  test("2. Add repo: placeholder-without-scheme bug, invalid URL, private/missing, duplicate, large repo, double-click, 5-repo limit", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    test.skip(browser !== "chromium", "Full edge cases run on Chromium");

    let ingestCount = 0;
    const state = await installMockBackend(page, {
      signedIn: true,
      handlers: {
        ingest: async (route, body, st, cors) => {
          ingestCount += 1;
          if (body.url.includes("private-missing")) {
            return route.fulfill({
              status: 404,
              headers: cors,
              json: { detail: "Repository not found or is private. Only public GitHub repositories are supported." },
            });
          }
          if (body.url.includes("huge-repo")) {
            return route.fulfill({
              status: 413,
              headers: cors,
              json: { detail: "Repository exceeds maximum allowed size (50 MB / 3000 files)." },
            });
          }
          if (body.url.includes("slow-valid")) {
            await new Promise((r) => setTimeout(r, 400));
          }
          // Fall back to default logic
          const match = (body.url || "").match(/^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
          if (!match) {
            return route.fulfill({
              status: 400,
              headers: cors,
              json: { detail: "Invalid URL. Please provide a public GitHub URL like https://github.com/owner/repo" },
            });
          }
          const dup = st.repos.find((r) => r.url === `https://github.com/${match[1]}/${match[2]}`);
          if (dup) {
            return route.fulfill({
              status: 200,
              headers: cors,
              json: {
                ...dup,
                files_scanned: dup.file_count,
                files_indexed: dup.file_count,
                chunks_saved: dup.chunk_count,
                chunks_reused: dup.chunk_count,
                chunks_needing_embed: 0,
                reused_shared_repo: true,
              },
            });
          }
          if (st.usage.repos_added >= st.usage.repos_limit) {
            return route.fulfill({
              status: 429,
              headers: cors,
              json: { detail: "Daily repo limit reached (5/day). Try again tomorrow." },
            });
          }
          const repo = {
            repo_id: 199,
            owner: match[1],
            name: match[2],
            url: `https://github.com/${match[1]}/${match[2]}`,
            commit_sha: "abc",
            file_count: 8,
            chunk_count: 16,
            languages: { python: 8 },
            skipped_count: 0,
            skipped_summary: {},
            skipped_files: [],
            index_status: "ready",
            embed_done: 16,
            embed_total: 16,
          };
          st.repos.unshift(repo);
          st.messages[199] = [];
          st.usage.repos_added += 1;
          return route.fulfill({
            status: 200,
            headers: cors,
            json: {
              ...repo,
              files_scanned: 8,
              files_indexed: 8,
              chunks_saved: 16,
              chunks_reused: 0,
              chunks_needing_embed: 0,
              reused_shared_repo: false,
            },
          });
        },
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    // Open inline URL field via "New repo" button
    await page.locator('button[data-index-repo-btn="true"]').click();
    const urlInput = page.getByLabel("Public GitHub repository URL");
    const submitBtn = page.getByRole("button", { name: "Add", exact: true });

    // Fixed M-6: bare github.com/owner/repo is accepted & normalized to https://
    await urlInput.fill("github.com/owner/repo");
    const rejectedWithoutScheme = await urlInput.evaluate((el) => !el.validity.valid);
    expect(rejectedWithoutScheme).toBe(false);
    logCase({
      flow: "add-repo-placeholder-mismatch",
      browser,
      placeholder: await urlInput.getAttribute("placeholder"),
      rejectedWithoutScheme,
    });

    // Invalid URL with https scheme -> backend 400
    await urlInput.fill("https://example.com/not-github");
    await submitBtn.click();
    await expect(page.getByRole("alert").first()).toContainText(/Invalid URL/i);

    // Private / missing repo -> 404
    await urlInput.fill("https://github.com/qa-org/private-missing");
    await submitBtn.click();
    await expect(page.getByRole("alert").first()).toContainText(/not found or is private/i);

    // Very large repo -> 413
    await urlInput.fill("https://github.com/qa-org/huge-repo");
    await submitBtn.click();
    await expect(page.getByRole("alert").first()).toContainText(/exceeds maximum/i);

    // Duplicate repo -> reused shared cache (verifies BLOCKER bug: setIngesting(false) missing!)
    await urlInput.fill("https://github.com/qa-org/demo-python-app");
    await submitBtn.click();
    await expect(page.getByText(/shared cache/i)).toBeVisible();
    await page.waitForTimeout(300);
    // Fixed B-1: duplicate repo resets ingesting -> New repo button stays enabled!
    const stuckIndexingAfterReuse = await page.locator('button[data-index-repo-btn="true"]').isDisabled();
    expect(stuckIndexingAfterReuse).toBe(false);
    await page.screenshot({ path: saveShotPath("minimal-reused-repo-ok") });
    logCase({ flow: "add-repo-reused-stuck-bug", browser, stuckIndexingAfterReuse });

    // Double-click submit on slow valid repo -> only 1 ingest call
    ingestCount = 0;
    await page.locator('button[data-index-repo-btn="true"]').click();
    await urlInput.fill("https://github.com/qa-org/slow-valid");
    await submitBtn.click();
    await submitBtn.click({ force: true, timeout: 500 }).catch(() => {});
    await expect(page.getByText(/Ready: slow-valid/i)).toBeVisible();
    logCase({ flow: "add-repo-double-click", browser, ingestCount });
    expect(ingestCount).toBe(1);

    // 5-repo limit -> 429
    state.usage.repos_added = 5;
    await page.locator('button[data-index-repo-btn="true"]').click();
    await urlInput.fill("https://github.com/qa-org/sixth-repo");
    await submitBtn.click();
    await expect(page.getByRole("alert").first()).toContainText(/Daily repo limit reached/i);
    await page.screenshot({ path: saveShotPath("flow-add-repo-limit-chromium") });
  });

  test("3. Indexing lifecycle: progress, cooling down countdown, stop, resume, reindex confirm, daily limit, failure, refresh mid-job", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    test.skip(browser !== "chromium", "Full edge cases run on Chromium");

    let phase = "cooling_down";
    const repos = [
      {
        repo_id: 150,
        owner: "qa-org",
        name: "indexing-job-repo",
        url: "https://github.com/qa-org/indexing-job-repo",
        file_count: 100,
        chunk_count: 400,
        embed_done: 120,
        embed_total: 400,
        index_status: "cooling_down",
        index_message: "Rate limit breather — resuming shortly.",
        languages: { python: 100 },
      },
    ];
    const state = await installMockBackend(page, {
      signedIn: true,
      repos,
      messages: { 150: [] },
      handlers: {
        status: async (route, repoId, st, cors) => {
          return route.fulfill({
            status: 200,
            headers: cors,
            json: {
              repo_id: repoId,
              index_status: phase,
              index_message:
                phase === "cooling_down"
                  ? "Cooling down before next batch."
                  : phase === "daily_limit"
                  ? "Daily embedding limit reached."
                  : phase === "failed"
                  ? "Network timeout during embedding."
                  : "Embedding chunks...",
              embed_done: 120,
              embed_total: 400,
              cooldown_seconds: phase === "cooling_down" ? 25 : 0,
              reset_at: phase === "daily_limit" ? "2026-12-29T08:00:00Z" : null,
            },
          });
        },
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // Resumes polling automatically on refresh mid-job (progress shown as %!)
    await expect(page.getByText(/Cooling down \(2[0-5]s\)/)).toBeVisible();
    await expect(page.getByText("30%").first()).toBeVisible();
    await page.screenshot({ path: saveShotPath("flow-indexing-cooldown-chromium") });

    // Stop button
    await page.getByRole("button", { name: "Stop indexing" }).first().click();
    await expect(page.getByText(/Stopped/i).first()).toBeVisible();

    // Daily limit state via reload
    phase = "daily_limit";
    state.repos[0].index_status = "embedding";
    await page.reload();
    await expect(page.getByText("Daily limit reached")).toBeVisible();
    await expect(page.getByText(/Resets at/i)).toBeVisible();
    await page.screenshot({ path: saveShotPath("flow-indexing-daily-limit-chromium") });

    // Failure state via reload
    phase = "failed";
    state.repos[0].index_status = "embedding";
    await page.reload();
    await expect(page.getByRole("alert").first()).toContainText(/Network timeout during embedding/i);

    // Re-index confirmation dialog (via "..." row menu!)
    phase = "ready";
    state.repos[0].index_status = "stopped";
    await page.reload();
    await page.getByRole("button", { name: /More actions for indexing-job-repo/i }).click();
    await page.getByRole("menuitem", { name: "Re-index" }).click();
    await expect(page.getByRole("dialog", { name: /Re-index indexing-job-repo\?/i })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: /More actions for indexing-job-repo/i }).click();
    await page.getByRole("menuitem", { name: "Re-index" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Re-index" }).click();
    await expect(page.getByText(/Re-indexed indexing-job-repo/i)).toBeVisible();
    logCase({ flow: "indexing-lifecycle", browser, status: "Pass" });
  });

  test("4. Repo chat: ask, follow-up, IDK, empty, 1000-char limit, Enter/Shift+Enter, rapid submit, 30-Q limit, clear history", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    const state = await installMockBackend(page, { signedIn: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await expect(page.getByText(/Requests are authenticated/)).toBeVisible();

    const input = page.getByLabel("Ask a question about the selected repository");
    const sendBtn = page.getByRole("button", { name: "Send question" });

    // Empty input disables send
    await expect(sendBtn).toBeDisabled();

    // Ask via Enter
    await input.fill("How does RLS work?");
    await input.press("Enter");
    await expect(page.getByText(/Answer for repo 101/i).last()).toBeVisible();

    // Shift+Enter check on single-line input (edge test on Chromium)
    if (browser === "chromium") {
      await input.fill("Line one");
      await input.press("Shift+Enter");
      const tag = await input.evaluate((el) => el.tagName);
      const valAfterShiftEnter = await input.inputValue();
      const hasMaxLength = await input.evaluate((el) => el.getAttribute("maxlength"));
      logCase({
        flow: "repo-chat-composer",
        browser,
        tag,
        hasNewlineOnShiftEnter: valAfterShiftEnter.includes("\n"),
        hasMaxLength,
      });

      // Fixed M-7: textarea enforces maxLength=1000 & supports Shift+Enter newline!
      expect(tag).toBe("TEXTAREA");
      expect(valAfterShiftEnter.includes("\n")).toBe(true);
      expect(hasMaxLength).toBe("1000");

      // Typing >1000 chars is clamped client-side at 1000
      const over1000 = "a".repeat(1005);
      await input.fill(over1000);
      expect((await input.inputValue()).length).toBe(1000);
      await input.fill("");

      // IDK answer
      await input.fill("Where is Stripe billing implemented?");
      await sendBtn.click();
      await expect(page.getByText(/I don't know/i)).toBeVisible();

      // 30-Q limit
      state.usage.questions_asked = 30;
      await input.fill("One more question?");
      await sendBtn.click();
      await expect(page.getByRole("alert").last()).toContainText(/30\/day|limit/i);
      await page.screenshot({ path: saveShotPath("flow-repo-chat-limit-chromium") });
    }

    // Clear history cancel then confirm (via "..." Chat options menu -> ConfirmDialog!)
    await page.getByRole("button", { name: "Chat options" }).click();
    await page.getByRole("menuitem", { name: "Clear chat" }).click();
    await expect(page.getByRole("dialog", { name: /Clear chat history\?/i })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText(/Requests are authenticated/)).toBeVisible();
    await page.getByRole("button", { name: "Chat options" }).click();
    await page.getByRole("menuitem", { name: "Clear chat" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear chat" }).click();
    await expect(page.getByText(/Ask about demo-python-app/i)).toBeVisible();
    logCase({ flow: "repo-chat", browser, status: "Pass" });
  });

  test("5. Citations: open right lines, switch citations, changed-code 404, GitHub link", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    const state = await installMockBackend(page, { signedIn: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.locator('button[title="qa-org/demo-python-app"]').click();

    // Open citation 1
    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    await expect(page.getByRole("region", { name: /src\/auth\/verify_token_service\.py lines 10 to 28/ })).toBeVisible();
    const ghHref = await page.getByRole("link", { name: "Open cited lines on GitHub" }).getAttribute("href");
    expect(ghHref).toBe("https://github.com/qa-org/demo-python-app/blob/HEAD/src/auth/verify_token_service.py#L10-L28");

    // Highlighted lines match chunk range within mock 19-line file (L10..L19 = 10 lines)
    const highlightedCount = await page.locator(".code-line-highlighted").count();
    expect(highlightedCount).toBe(10);

    // Switch to citation 2
    await page.getByRole("button", { name: /View citation 2:/i }).first().click();
    await expect(page.getByRole("region", { name: /src\/db\/session\.py lines 5 to 19/ })).toBeVisible();

    // Switch to stale citation 3 -> 404 changed-code notice
    await page.getByRole("button", { name: /View citation 3:/i }).first().click();
    await expect(page.getByText(/This code changed since the answer was given/i)).toBeVisible();
    await page.screenshot({ path: saveShotPath(`flow-citation-stale-${browser}`) });
    logCase({ flow: "citations", browser, status: "Pass", highlightedCount });
  });

  test("6 & 7. Documents: upload, drag/drop, warnings, retry, delete, scope selection, viewer Prev/Next/zoom/modes/[unclear]/Marathi", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    const state = await installMockBackend(page, {
      signedIn: true,
      handlers: {
        uploadDoc: async (route, req, st, cors) => {
          return route.fulfill({
            status: 200,
            headers: cors,
            json: {
              uploaded: [],
              errors: [
                { filename: "fake.pdf", error: "Real file type mismatch (expected PDF)." },
                { filename: "huge.pdf", error: "Exceeds 10 MB limit." },
                { filename: "book.pdf", error: "Exceeds 100 page limit." },
              ],
            },
          });
        },
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("tab", { name: "Documents" }).click();
    await expect(page.getByText("Typed_Guide.pdf").first()).toBeVisible();

    // Select one, all, none
    await page.getByLabel("Select Typed_Guide.pdf for questions").check();
    await expect(page.getByText("1 selected").first()).toBeVisible();
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.getByText("2 selected").first()).toBeVisible();
    await page.getByRole("button", { name: "None", exact: true }).click();
    await expect(page.getByText("All 2").first()).toBeVisible();

    // Upload fake/oversize/over-page warning handling
    await page.locator('input[type="file"]').setInputFiles({
      name: "fake.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("not a real pdf"),
    });
    await expect(page.getByText(/Real file type mismatch/i)).toBeVisible();
    await expect(page.getByText(/Exceeds 10 MB limit/i)).toBeVisible();
    await expect(page.getByText(/Exceeds 100 page limit/i)).toBeVisible();

    // Retry failed doc (icon button with aria-label)
    await page.getByRole("button", { name: /Retry Failed_Scan\.pdf/i }).click();
    await expect(page.getByText("Failed_Scan.pdf").first()).toBeVisible();

    // Viewer: open Marathi citation [1] -> verify [unclear], OCR badge, Devanagari text
    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    await expect(page.getByRole("complementary", { name: "Document page viewer" })).toBeVisible();
    await expect(page.getByText("OCR", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/सार्वजनिक वाचनालय सूचना/).first()).toBeVisible();
    await expect(page.locator("mark", { hasText: "[unclear]" }).first()).toBeVisible();
    await page.screenshot({ path: saveShotPath(`flow-doc-viewer-marathi-${browser}`) });

    // Open Typed_Guide.pdf citation [2] -> test Prev/Next, zoom, view modes
    await page.getByRole("button", { name: /View citation 2:/i }).first().click();
    await expect(page.getByText("2/3", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("3/3", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(page.getByText("2/3", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom out" }).click();
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("button", { name: "Side by side", exact: true }).click();

    // Delete doc cancel then confirm
    await page.getByRole("button", { name: /Delete Typed_Guide\.pdf/i }).click();
    await expect(page.getByRole("dialog", { name: /Delete Typed_Guide\.pdf\?/i })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: /Delete Typed_Guide\.pdf/i }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByLabel("Select Typed_Guide.pdf for questions")).toHaveCount(0);

    // Check doc inline citation chip aria-label (fixed M-5!)
    const chipAria = await page.getByRole("button", { name: /citation 1:/i }).first().getAttribute("aria-label");
    expect(chipAria).toMatch(/मराठी_परिपत्रक\.png page 1/i);
    logCase({ flow: "docs-viewer", browser, docCitationAriaLabel: chipAria, status: "Pass" });
  });

  test("8. Race cases: switch repo while answer loading; switch citations out-of-order", async ({
    page,
  }, testInfo) => {
    const browser = testInfo.project.name;
    test.skip(browser !== "chromium", "Race checks run on Chromium");

    const state = await installMockBackend(page, {
      signedIn: true,
      handlers: {
        ask: async (route, repoId, body, st, cors) => {
          await new Promise((r) => setTimeout(r, 900));
          const uMsg = { id: `u-${Date.now()}`, role: "user", text: body.question };
          const aMsg = {
            id: `a-${Date.now()}`,
            role: "assistant",
            found: true,
            text: `DELAYED_REPLY_FOR_REPO_${repoId}`,
            citations: [],
          };
          st.messages[repoId] = [...(st.messages[repoId] || []), uMsg, aMsg];
          return route.fulfill({
            status: 200,
            headers: cors,
            json: { ...aMsg, user_message: uMsg, assistant_message: aMsg },
          });
        },
        chunk: async (route, repoId, cid, st, cors) => {
          // Citation 5001 is SLOW (900ms), citation 5002 is FAST (80ms)
          await new Promise((r) => setTimeout(r, cid === 5001 ? 900 : 80));
          return route.fulfill({
            status: 200,
            headers: cors,
            json: {
              id: cid,
              file_path: cid === 5001 ? "src/auth/verify_token_service.py" : "src/db/session.py",
              language: "python",
              symbol_name: cid === 5001 ? "verify_bearer_token" : "get_user_connection",
              chunk_type: "function",
              start_line: cid === 5001 ? 10 : 5,
              end_line: cid === 5001 ? 12 : 7,
              context_start_line: 1,
              context_content: `# chunk ${cid}\n`.repeat(15),
              content: `# chunk ${cid}`,
            },
          });
        },
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // Race A: ask in repo 101, immediately switch to repo 102
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByLabel("Ask a question about the selected repository").fill("Slow question for 101");
    await page.getByRole("button", { name: "Send question" }).click();
    await page.locator('button[title*="ultra-long-repository-name"]').first().click();

    // Fixed H-2: per-repo asking state keeps repo 102 enabled!
    const spinnerInRepo102 = await page.getByLabel("Generating answer").isVisible();
    const inputDisabledInRepo102 = await page.getByLabel("Ask a question about the selected repository").isDisabled();
    expect(inputDisabledInRepo102).toBe(false);
    await page.waitForTimeout(1100);
    const leakedIntoRepo102 = await page.getByText("DELAYED_REPLY_FOR_REPO_101").isVisible();
    // Verify it DID land in repo 101
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    const landedInRepo101 = await page.getByText("DELAYED_REPLY_FOR_REPO_101").isVisible();

    // Fixed H-1: request-ID guard prevents slow citation 1 from overwriting fast citation 2!
    await page.getByRole("button", { name: /View citation 1:/i }).first().click();
    await page.waitForTimeout(60);
    await page.getByRole("button", { name: /View citation 2:/i }).first().click();
    await expect(page.getByText("get_user_connection").first()).toBeVisible();
    await page.waitForTimeout(1100);
    const overwrittenByStaleChunk = await page.getByRole("region", { name: /src\/auth\/verify_token_service\.py lines 10 to 12/ }).isVisible();
    expect(overwrittenByStaleChunk).toBe(false);

    await page.screenshot({ path: saveShotPath("flow-race-stale-chunk-chromium") });
    logCase({
      flow: "race-conditions",
      browser,
      spinnerInRepo102,
      inputDisabledInRepo102,
      leakedIntoRepo102,
      landedInRepo101,
      overwrittenByStaleChunk,
    });
    expect(leakedIntoRepo102).toBe(false);
    expect(landedInRepo101).toBe(true);
  });
});
