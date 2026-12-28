import { test, expect } from "@playwright/test";
import { resolveCitationTokens } from "../../frontend/src/lib/citations.js";
import { formatCopyText } from "../../frontend/src/lib/formatCopyText.js";
import { installMockBackend, saveShotPath } from "../helpers/mockBackend.js";

const SAMPLE_CITATIONS = [
  {
    chunk_id: 1,
    file_path: "Basic_App/BasicAppActivity.java",
    language: "java",
    symbol_name: "onCreate",
    chunk_type: "method",
    start_line: 7,
    end_line: 14,
    score: 0.92,
  },
  {
    chunk_id: 2,
    file_path: "src/auth/verify_token_service.py",
    language: "python",
    symbol_name: "verify_bearer_token",
    chunk_type: "function",
    start_line: 10,
    end_line: 28,
    score: 0.88,
  },
];

test.describe("Citation parser: complete, unclosed & streaming forms", () => {
  test("unit: handles complete, unclosed, duplicate-beside-chip & streaming partials", () => {
    // 1. Complete ref
    const complete = resolveCitationTokens(
      "Initialized in [Basic_App/BasicAppActivity.java:7-14].",
      SAMPLE_CITATIONS
    );
    expect(complete.filter((t) => t.type === "chips")).toHaveLength(1);
    expect(complete.some((t) => t.type === "text" && t.value.includes("BasicAppActivity"))).toBe(false);

    // 2. Unclosed ref (missing closing ']')
    const unclosed = resolveCitationTokens(
      "Initialized in [Basic_App/BasicAppActivity.java:7-14 and continues.",
      SAMPLE_CITATIONS
    );
    expect(unclosed.filter((t) => t.type === "chips")).toHaveLength(1);
    expect(unclosed.some((t) => t.type === "text" && t.value.includes("[Basic_App"))).toBe(false);

    // 3. Unclosed ref at end of string
    const unclosedEnd = resolveCitationTokens(
      "See [Basic_App/BasicAppActivity.java:7-14",
      SAMPLE_CITATIONS
    );
    expect(unclosedEnd.filter((t) => t.type === "chips")).toHaveLength(1);
    expect(unclosedEnd.some((t) => t.type === "text" && t.value.includes("[Basic_App"))).toBe(false);

    // 4. Streaming partial line range (`:7-`)
    const streaming = resolveCitationTokens(
      "See [Basic_App/BasicAppActivity.java:7-",
      SAMPLE_CITATIONS
    );
    expect(streaming.filter((t) => t.type === "chips")).toHaveLength(1);
    expect(streaming.some((t) => t.type === "text" && t.value.includes("[Basic_App"))).toBe(false);

    // 5. Unclosed duplicate beside complete chip should NOT leak raw text or duplicate chip
    const dup = resolveCitationTokens(
      "Handled here [Basic_App/BasicAppActivity.java:7-14][Basic_App/BasicAppActivity.java:7-14",
      SAMPLE_CITATIONS
    );
    expect(dup.filter((t) => t.type === "chips")).toHaveLength(1);
    expect(dup.some((t) => t.type === "text" && t.value.includes("BasicAppActivity"))).toBe(false);

    // 6. Unclosed multi-ref group
    const multi = resolveCitationTokens(
      "Both [Basic_App/BasicAppActivity.java:7-14, src/auth/verify_token_service.py:10-28.",
      SAMPLE_CITATIONS
    );
    const chipItems = multi.filter((t) => t.type === "chips").flatMap((t) => t.items);
    expect(chipItems.map((i) => i.entry.number)).toEqual([1, 2]);
    expect(multi.some((t) => t.type === "text" && t.value.includes("[Basic_App"))).toBe(false);
  });

  test("unit (H-1): 10 KB adversarial inputs parse in linear time (<100 ms)", () => {
    const adversarial = [
      "[" + "a:1,".repeat(2600) + "a:1",
      "[" + "a.py:1-2, ".repeat(1100) + "x",
      "[" + "a:1,".repeat(2600) + "!",
      "[" + "dir/".repeat(2600) + "file.py:10-20",
      "[".repeat(5000) + "a.py:1-2" + "]".repeat(5000),
      "prefix " + "a:1, ".repeat(2000) + "[Basic_App/BasicAppActivity.java:7-14]",
    ];

    for (const input of adversarial) {
      expect(input.length).toBeGreaterThanOrEqual(10_000);
      const t0 = performance.now();
      const tokens = resolveCitationTokens(input, SAMPLE_CITATIONS);
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(100);
      expect(Array.isArray(tokens)).toBe(true);
    }
  });

  test("UI: renders unclosed raw citation [Basic_App/BasicAppActivity.java:7-14 as clean number chip", async ({
    page,
  }) => {
    await installMockBackend(page, {
      signedIn: true,
      messages: {
        101: [
          { id: "u-c1", role: "user", text: "Where is onCreate defined?" },
          {
            id: "a-c1",
            role: "assistant",
            found: true,
            text:
              "Activity boots inside `onCreate` [Basic_App/BasicAppActivity.java:7-14 and sets up auth [src/auth/verify_token_service.py:10-28].\n\n" +
              "- Streaming form: [Basic_App/BasicAppActivity.java:7-",
            citations: SAMPLE_CITATIONS,
          },
        ],
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await expect(page.getByText(/Activity boots inside/)).toBeVisible();

    const bodyText = await page.locator("main").innerText();
    expect(bodyText).not.toContain("[Basic_App/BasicAppActivity.java:7-14");
    expect(bodyText).not.toContain("[Basic_App/BasicAppActivity.java:7-");
    expect(bodyText).not.toContain("[src/auth/verify_token_service.py:10-28]");
    // Verify clean numbered chips are clickable
    await expect(page.getByRole("button", { name: /View citation 1: Basic_App\/BasicAppActivity\.java/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /View citation 2: src\/auth\/verify_token_service\.py/i }).first()).toBeVisible();
    await page.screenshot({ path: saveShotPath("minimal-citation-unclosed-fixed") });
  });

  test("unit: formatCopyText strips markdown stars, headings, and repo/doc citations", () => {
    const repoInput =
      "### Overview\n\n" +
      "Requests use **Bearer JWTs** **** verified against Neon Auth [src/auth/verify_token_service.py:10-28].\n\n" +
      "* Extracts `Authorization` header [Basic_App/BasicAppActivity.java:7-14\n" +
      "* Computes `x * y` safely [src/math.py:1-5].\n\n" +
      "```python\n# Keep comments and math\ntotal = a * b\n```";

    const repoOut = formatCopyText(repoInput, { kind: "repo" });
    expect(repoOut).not.toContain("**");
    expect(repoOut).not.toContain("###");
    expect(repoOut).not.toContain("[src/auth/verify_token_service.py:10-28]");
    expect(repoOut).not.toContain("[Basic_App/BasicAppActivity.java:7-14");
    expect(repoOut).not.toContain("[src/math.py:1-5]");
    expect(repoOut).toContain("Requests use Bearer JWTs verified against Neon Auth.");
    expect(repoOut).toContain("- Extracts Authorization header");
    expect(repoOut).toContain("- Computes x * y safely.");
    expect(repoOut).toContain("total = a * b");
    expect(repoOut).toContain("# Keep comments and math");

    const docInput =
      "## मुख्य माहिती\n" +
      "* **वेळ:** सकाळी ०८:०० ते रात्री ०८:३० [मराठी_परिपत्रक.png, p. 1].\n" +
      "* संदर्भ [Chapter 2 Intero Chat GPT.pdf, pp. 17-18].\n" +
      "* Unclosed [Guide.pdf, p. 4";

    const docOut = formatCopyText(docInput, { kind: "doc" });
    expect(docOut).not.toContain("**");
    expect(docOut).not.toContain("##");
    expect(docOut).not.toContain("[मराठी_परिपत्रक.png, p. 1]");
    expect(docOut).not.toContain("Chapter 2 Intero Chat GPT.pdf");
    expect(docOut).not.toContain("Guide.pdf");
    expect(docOut).toContain("- वेळ: सकाळी ०८:०० ते रात्री ०८:३०.");
    expect(docOut).toContain("- संदर्भ.");
    expect(docOut).toContain("- Unclosed");
  });

  test("UI: Copy answer writes clean plain text without ** or citations", async ({ page }) => {
    await page.addInitScript(() => {
      window.__copiedText = "";
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__copiedText = text;
          },
        },
      });
    });

    await installMockBackend(page, {
      signedIn: true,
      messages: {
        101: [
          { id: "u-cp", role: "user", text: "How does auth work?" },
          {
            id: "a-cp",
            role: "assistant",
            found: true,
            text: "**Auth flow** checks JWTs [src/auth/verify_token_service.py:10-28].\n\n* Uses `EdDSA` **** [src/auth/verify_token_service.py:10-28].",
            citations: SAMPLE_CITATIONS,
          },
        ],
      },
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.locator('button[title="qa-org/demo-python-app"]').click();
    await page.getByRole("button", { name: "Copy answer" }).click();
    await expect.poll(() => page.evaluate(() => window.__copiedText)).toBe(
      "Auth flow checks JWTs.\n\n- Uses EdDSA."
    );
  });
});
