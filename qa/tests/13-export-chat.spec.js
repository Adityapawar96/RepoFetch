import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import {
  buildGitHubCitationUrl,
  exportDocumentChatMarkdown,
  exportRepoChatMarkdown,
} from "../../frontend/src/lib/exportChat.js";
import { installMockBackend } from "../helpers/mockBackend.js";

test.describe("Export chat as Markdown (client side)", () => {
  test("unit: repo Markdown pins citations to indexed commit SHA and rejects unsafe URLs", () => {
    expect(
      buildGitHubCitationUrl(
        "https://github.com/acme/demo",
        "abcdef1234567890",
        "src/my file.py",
        10,
        25
      )
    ).toBe("https://github.com/acme/demo/blob/abcdef1234567890/src/my%20file.py#L10-L25");

    expect(
      buildGitHubCitationUrl("javascript:alert(1)", "abcdef1234", "src/a.py", 1, 2)
    ).toBeNull();

    const md = exportRepoChatMarkdown(
      {
        owner: "acme",
        name: "demo",
        url: "https://github.com/acme/demo",
        commit_sha: "ABCDEF1234567890",
      },
      [
        { id: 1, role: "user", text: "Where is login handled?" },
        {
          id: 2,
          role: "assistant",
          text: "Login lives in `auth.py` [src/auth.py:12-30].",
          citations: [
            { chunk_id: 9, file_path: "src/auth.py", start_line: 12, end_line: 30 },
          ],
        },
        { id: 3, role: "assistant", text: "Temporary failure", isError: true },
      ],
      { now: new Date("2026-12-30T10:00:00Z") }
    );

    expect(md).toContain("# acme/demo — RepoFetch Chat");
    expect(md).toContain("`abcdef1234567890`");
    expect(md).toContain(
      "[src/auth.py:L12-L30](https://github.com/acme/demo/blob/abcdef1234567890/src/auth.py#L12-L30)"
    );
    expect(md).toContain("### Citations");
    expect(md).toContain("> Temporary failure");

    const fallbackMd = exportRepoChatMarkdown(
      { name: "local", url: "https://evil.example/x/y", commit_sha: "not-a-sha" },
      [{ id: 1, role: "assistant", text: "Answer [a.py:1-2]", citations: [{ chunk_id: 1, file_path: "a.py", start_line: 1, end_line: 2 }] }]
    );
    expect(fallbackMd).toContain("unavailable");
    expect(fallbackMd).not.toContain("evil.example");
    expect(fallbackMd).toContain("`a.py:L1-L2`");
  });

  test("unit: document Markdown includes file names and page citations", () => {
    const md = exportDocumentChatMarkdown(
      [
        { id: 1, role: "user", text: "Key dates?" },
        {
          id: 2,
          role: "assistant",
          text: "The deadline is May 5 [Handbook.pdf, p. 4].",
          citations: [{ doc_id: 3, filename: "Handbook.pdf", page_number: 4 }],
        },
      ],
      { scopeLabel: "1 selected", now: new Date("2026-12-30T10:00:00Z") }
    );

    expect(md).toContain("# RepoFetch — Document Chat");
    expect(md).toContain("**Scope:** 1 selected");
    expect(md).toContain("- [1] Handbook.pdf, p. 4");
  });

  test("UI: downloads Markdown export in repo and document chats", async ({ page }) => {
    await installMockBackend(page, {
      signedIn: true,
      repos: [
        {
          repo_id: 1,
          owner: "acme",
          name: "alpha",
          url: "https://github.com/acme/alpha",
          commit_sha: "1234567890abcdef1234567890abcdef12345678",
          file_count: 10,
          chunk_count: 40,
          embed_done: 40,
          embed_total: 40,
          index_status: "ready",
          languages: { python: 10 },
          sample_files: ["main.py"],
        },
      ],
      messages: {
        1: [
          { id: 10, role: "user", text: "How does startup work?" },
          {
            id: 11,
            role: "assistant",
            text: "Startup runs in `main.py` [src/main.py:1-20].",
            found: true,
            citations: [{ chunk_id: 7, file_path: "src/main.py", start_line: 1, end_line: 20 }],
          },
        ],
      },
      documents: [
        { doc_id: 2, filename: "Spec.pdf", status: "ready", page_count: 5 },
      ],
      docMessages: [
        { id: 20, role: "user", text: "Summarize section 1" },
        {
          id: 21,
          role: "assistant",
          text: "It covers setup [Spec.pdf, p. 2].",
          citations: [{ doc_id: 2, filename: "Spec.pdf", page_number: 2 }],
        },
      ],
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator('button[title="acme/alpha"]').click();
    await page.getByRole("button", { name: "Chat options" }).click();
    const [repoDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: "Export Markdown" }).click(),
    ]);
    expect(repoDownload.suggestedFilename()).toBe("alpha-chat.md");
    const repoMd = await fs.readFile(await repoDownload.path(), "utf8");
    expect(repoMd).toContain(
      "https://github.com/acme/alpha/blob/1234567890abcdef1234567890abcdef12345678/src/main.py#L1-L20"
    );

    await page.getByRole("tab", { name: "Documents" }).click().catch(async () => {
      await page.getByRole("button", { name: "Documents" }).first().click();
    });
    await page.getByRole("button", { name: "Document chat options" }).click();
    const [docDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: "Export Markdown" }).click(),
    ]);
    expect(docDownload.suggestedFilename()).toBe("documents-chat.md");
    const docMd = await fs.readFile(await docDownload.path(), "utf8");
    expect(docMd).toContain("- [1] Spec.pdf, p. 2");
  });
});
