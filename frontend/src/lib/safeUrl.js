/**
 * Validates that an external link uses HTTPS, points strictly to github.com,
 * and carries no embedded userinfo credentials.
 */
export function safeGitHubUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname.toLowerCase() !== "github.com") return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.pathname || parsed.pathname === "/") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function isSafeHttpsGitHubUrl(raw) {
  return safeGitHubUrl(raw) !== null;
}
