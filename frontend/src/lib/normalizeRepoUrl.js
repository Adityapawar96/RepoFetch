/**
 * Postel's Law helper: normalize pasted public GitHub URLs on the frontend
 * before submitting to the strictly validated backend endpoint.
 *
 * Accepts:
 * - Leading/trailing whitespace and accidental spaces around "/" or "-"
 * - Missing scheme ("github.com/owner/repo", "www.github.com/owner/repo")
 * - "http://" upgraded to "https://"
 * - Trailing slashes and ".git" suffix
 * - Deep links ("/tree/main/src", "/blob/main/README.md", "/issues", "?tab=...", "#readme")
 * - Bare shorthand ("owner/repo")
 *
 * Non-GitHub URLs are returned trimmed so backend validation rejects them clearly.
 */
export function normalizeRepoUrl(raw) {
  if (typeof raw !== "string") return "";
  // Collapse whitespace around slashes and strip outer whitespace/zero-width chars.
  let cleaned = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .replace(/\s*\/\s*/g, "/");

  if (!cleaned) return "";

  // Reject inputs with remaining internal spaces unless they are clearly inside a deep link path/query.
  const withoutSchemeCheck = cleaned.replace(/^https?:\/\//i, "");
  if (!/^[^/\s]+\/[^/\s]+/.test(withoutSchemeCheck)) {
    return cleaned;
  }

  // Handle bare "owner/repo" (no dot in first segment, no scheme).
  if (
    !/^https?:\/\//i.test(cleaned) &&
    !/^(www\.)?github\.com(\/|$)/i.test(cleaned) &&
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+(?:[/?#].*)?$/.test(cleaned) &&
    !cleaned.split("/")[0].includes(".")
  ) {
    cleaned = `https://github.com/${cleaned}`;
  } else if (/^(www\.)?github\.com(\/|$)/i.test(cleaned)) {
    cleaned = `https://${cleaned.replace(/^www\./i, "")}`;
  }

  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return cleaned;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    return cleaned;
  }

  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 2) {
    return `https://github.com/${parts.join("/")}`;
  }

  const owner = parts[0];
  let repo = parts[1].replace(/\.git$/i, "");
  if (!repo) {
    return `https://github.com/${owner}`;
  }

  return `https://github.com/${owner}/${repo}`;
}
