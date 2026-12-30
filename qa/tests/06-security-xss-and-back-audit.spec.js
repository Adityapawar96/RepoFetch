import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installMockBackend, sampleRepos, sampleMessages101 } from "../helpers/mockBackend.js";

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "mobile-390", width: 390, height: 844 },
];

const THEMES = ["light", "dark"];

async function applyTheme(page, theme) {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("repofetch-theme", t);
    } catch {}
  }, theme);
}

test.describe("Security, XSS, Mobile Back Button & WCAG 2.2 AA Audit", () => {
  test("XSS payloads in repo names, paths, code, markdown, and documents never execute", async ({
    page,
  }) => {
    const xssPayload = `<img src=x onerror="window.__xss=true"><script>window.__xss=true</script>`;
    const jsHrefPayload = `[click me](javascript:window.__xss=true)`;
    await page.addInitScript(() => {
      window.__xss = false;
    });

    const repos = [
      {
        ...sampleRepos()[0],
        repo_id: 201,
        owner: `evil-${xssPayload}`,
        name: `repo-${xssPayload}`,
        url: `javascript:window.__xss=true`,
      },
    ];
    const msgs = {
      201: [
        { id: "x1", role: "user", text: `test ${xssPayload}` },
        {
          id: "x2",
          role: "assistant",
          found: true,
          text: `### Heading ${xssPayload}\n\n- Item ${xssPayload} ${jsHrefPayload}\n\n\`\`\`js\n${xssPayload}\n\`\`\`\n\nSee [${xssPayload}.py:1-5].`,
          citations: [
            {
              chunk_id: 9001,
              file_path: `${xssPayload}.py`,
              language: "python",
              symbol_name: xssPayload,
              chunk_type: "function",
              start_line: 1,
              end_line: 5,
              score: 0.9,
            },
          ],
        },
      ],
    };
    const docs = [
      {
        doc_id: 301,
        filename: `${xssPayload}.txt`,
        file_ext: "txt",
        mime_type: "text/plain",
        size_bytes: 64,
        page_count: 1,
        status: "ready",
        status_message: "Ready",
        ocr_done: 0,
        ocr_total: 0,
        embed_done: 1,
        embed_total: 1,
        warnings: [],
        error_message: "",
        created_at: "2026-12-28T10:00:00Z",
        updated_at: "2026-12-28T10:00:00Z",
      },
    ];
    const docMsgs = [
      { id: "dx1", role: "user", text: `doc ${xssPayload}` },
      { id: "dx2", role: "assistant", found: true, text: `Answer ${xssPayload} [unclear]`, citations: [] },
    ];

    await installMockBackend(page, {
      signedIn: true,
      repos,
      messages: msgs,
      documents: docs,
      docMessages: docMsgs,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // Select XSS repo & open its citation
    await page.locator(`button[title*="repo-"]`).first().click();
    await expect(page.getByText(/Heading/)).toBeVisible();
    await page.getByRole("button", { name: /View citation 1/i }).first().click();

    // Switch to Documents and inspect XSS doc messages
    await page.getByRole("tab", { name: "Documents" }).click();
    await expect(page.getByText(/Answer/)).toBeVisible();

    const audit = await page.evaluate(() => ({
      xssExecuted: Boolean(window.__xss),
      injectedImgs: document.querySelectorAll('img[src="x"]').length,
      scriptTagsInRoot: document.querySelectorAll("#root script").length,
      localStorageKeys: Object.keys(localStorage),
      sessionStorageKeys: Object.keys(sessionStorage),
      hasJwtInStorage: [...Object.values(localStorage), ...Object.values(sessionStorage)].some((v) =>
        /^eyJ[A-Za-z0-9_-]+\.eyJ/.test(String(v))
      ),
    }));

    expect(audit.xssExecuted).toBe(false);
    expect(audit.injectedImgs).toBe(0);
    expect(audit.scriptTagsInRoot).toBe(0);
    expect(audit.hasJwtInStorage).toBe(false);

    // Note: Check javascript: href if backend ever returned an unvalidated URL!
    await page.getByRole("tab", { name: "Repos" }).click();
    await page.locator(`button[title*="repo-"]`).first().click();
    const badHrefs = await page.evaluate(() =>
      Array.from(document.querySelectorAll("a[href]"))
        .map((a) => a.getAttribute("href"))
        .filter((h) => h && /^\s*javascript:/i.test(h))
    );
    // Log finding honestly for the report without hiding it
    test.info().annotations.push({
      type: "finding-js-href",
      description: `Unsanitized javascript: hrefs rendered when API returns javascript: URL: ${badHrefs.length}`,
    });
  });

  test("Mobile back button closes overlays in LIFO order without exiting app (390x844)", async ({
    page,
  }) => {
    await installMockBackend(page, {
      signedIn: true,
      repos: sampleRepos(),
      messages: { 101: sampleMessages101() },
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const initialUrl = page.url();

    // 1. Open left sidebar -> Back closes sidebar
    await page.getByRole("button", { name: /Open repositories sidebar/i }).click();
    const sidebarSheet = page.getByRole("dialog", { name: /Repositories/i });
    await expect(sidebarSheet).toBeVisible();
    await page.goBack();
    await expect(sidebarSheet).toBeHidden();
    expect(page.url()).toBe(initialUrl);

    // 2. Open sidebar -> Open UserMenu -> Back closes UserMenu first -> Back closes sidebar
    await page.getByRole("button", { name: /Open repositories sidebar/i }).click();
    await expect(sidebarSheet).toBeVisible();
    await sidebarSheet.getByTitle(/QA Tester menu/i).click();
    const userMenu = sidebarSheet.getByRole("menu");
    await expect(userMenu).toBeVisible();
    await page.goBack();
    await expect(userMenu).toBeHidden();
    await expect(sidebarSheet).toBeVisible();
    await page.goBack();
    await expect(sidebarSheet).toBeHidden();
    expect(page.url()).toBe(initialUrl);

    // 3. Open sidebar -> Open UserMenu -> Sign out (ConfirmDialog) -> Back closes ConfirmDialog -> Back closes sidebar
    await page.getByRole("button", { name: /Open repositories sidebar/i }).click();
    await sidebarSheet.getByTitle(/QA Tester menu/i).click();
    await sidebarSheet.getByRole("menuitem", { name: /Sign out/i }).click();
    const confirmDialog = page.getByRole("dialog", { name: /Sign out of RepoFetch\?/i });
    await expect(confirmDialog).toBeVisible();
    await page.goBack();
    await expect(confirmDialog).toBeHidden();
    await expect(sidebarSheet).toBeVisible();
    await page.goBack();
    await expect(sidebarSheet).toBeHidden();
    expect(page.url()).toBe(initialUrl);

    // 4. Select repo -> open citation viewer sheet -> Back closes viewer sheet
    await page.getByRole("button", { name: /Open repositories sidebar/i }).click();
    await sidebarSheet.locator('button[title="qa-org/demo-python-app"]').click();
    await expect(sidebarSheet).toBeHidden();
    await page.getByRole("button", { name: /View citation 1/i }).first().click();
    const viewerSheet = page.getByRole("dialog", { name: /Cited source code/i });
    await expect(viewerSheet).toBeVisible();
    await page.goBack();
    await expect(viewerSheet).toBeHidden();
    expect(page.url()).toBe(initialUrl);
  });

  test("Loading, empty, and error states render clearly", async ({ page }) => {
    await installMockBackend(page, {
      signedIn: true,
      repos: [],
      documents: [],
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByText(/No repositories yet/i)).toBeVisible();
    await page.getByRole("tab", { name: "Documents" }).click();
    await expect(page.getByText(/Drop or upload files above/i)).toBeVisible();
  });

  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`Matrix overflow + axe-core WCAG 2.2 AA (${vp.name}, ${theme})`, async ({ page }) => {
        await applyTheme(page, theme);
        await installMockBackend(page, {
          signedIn: true,
          repos: sampleRepos(),
          messages: { 101: sampleMessages101() },
        });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/");
        await expect(page.getByRole("heading", { name: "Add a public GitHub repo" })).toBeVisible();

        // Check overflow on initial Add Repo view
        const overflow1 = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow1).toBe(false);

        const axeAdd = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();

        // Open a repo chat view (desktop direct click, mobile via sheet)
        if (vp.width >= 1024) {
          await page.locator('button[title="qa-org/demo-python-app"]').click();
        } else {
          await page.getByRole("button", { name: /Open repositories sidebar/i }).click();
          await page.locator('button[title="qa-org/demo-python-app"]').click();
        }
        await expect(page.getByText(/Requests are authenticated/i)).toBeVisible();

        const overflow2 = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow2).toBe(false);

        // Open code viewer on desktop and wait for Shiki highlight to settle before contrast check
        if (vp.width >= 1024) {
          await page.getByRole("button", { name: /View citation 1/i }).first().click();
          await expect(page.getByText(/verify_token_service\.py/).first()).toBeVisible();
          await expect(page.locator(".code-line-highlighted .code-line-number").first()).toBeVisible();
          await expect.poll(() =>
            page.locator(".shiki-container pre.shiki").evaluate((el) => getComputedStyle(el).opacity)
          ).toBe("1");
        }

        const axeChat = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();

        const serious = [...axeAdd.violations, ...axeChat.violations]
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help }));

        if (serious.length > 0) {
          test.info().annotations.push({
            type: "axe-violations",
            description: JSON.stringify(serious),
          });
        }
        // Record for report and assert zero serious/critical WCAG 2.2 AA violations (M-10)
        console.log(`AXE ${vp.name} ${theme}:`, JSON.stringify(serious));
        expect(serious, `Axe violations on ${vp.name} ${theme}`).toEqual([]);
      });
    }
  }
});
