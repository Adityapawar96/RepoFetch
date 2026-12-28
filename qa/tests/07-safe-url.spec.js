import { expect, test } from "@playwright/test";
import { safeGitHubUrl } from "../../frontend/src/lib/safeUrl.js";

test.describe("M-9: safeGitHubUrl scheme and host validation", () => {
  test("accepts valid https://github.com URLs and rejects unsafe schemes, hosts, or creds", () => {
    expect(safeGitHubUrl("https://github.com/acme/demo")).toBe("https://github.com/acme/demo");
    expect(safeGitHubUrl("https://github.com/acme/demo/blob/HEAD/src/app.py#L1-L5")).toBe(
      "https://github.com/acme/demo/blob/HEAD/src/app.py#L1-L5"
    );

    const bad = [
      "",
      null,
      undefined,
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://github.com/acme/demo",
      "https://github.com.evil.com/acme/demo",
      "https://evil.com/github.com/acme/demo",
      "https://user:pass@github.com/acme/demo",
      "https://127.0.0.1/acme/demo",
      "ftp://github.com/acme/demo",
    ];
    for (const url of bad) {
      expect(safeGitHubUrl(url), `Expected rejection for ${String(url)}`).toBeNull();
    }
  });
});
