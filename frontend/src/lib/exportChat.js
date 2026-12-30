import { resolveCitationTokens } from "./citations.js";
import { safeGitHubUrl } from "./safeUrl.js";

const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

function encodePathSegments(filePath) {
  return String(filePath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/**
 * Build a validated HTTPS GitHub blob URL pinned to the indexed commit SHA.
 * Returns null if the repo URL is not a valid https://github.com/<owner>/<repo> URL.
 */
export function buildGitHubCitationUrl(repoUrl, commitSha, filePath, startLine, endLine) {
  const base = safeGitHubUrl(repoUrl);
  if (!base || !filePath) return null;
  const trimmedBase = base.replace(/\.git\/?$/i, "").replace(/\/+$/, "");
  const encodedPath = encodePathSegments(filePath);
  if (!encodedPath) return null;
  const ref = COMMIT_SHA_RE.test(String(commitSha || "").trim())
    ? String(commitSha).trim().toLowerCase()
    : "HEAD";
  const start = Number(startLine);
  const end = Number(endLine);
  let anchor = "";
  if (Number.isInteger(start) && start >= 1) {
    anchor = Number.isInteger(end) && end > start ? `#L${start}-L${end}` : `#L${start}`;
  }
  return safeGitHubUrl(`${trimmedBase}/blob/${ref}/${encodedPath}${anchor}`);
}

function formatLineLabel(filePath, startLine, endLine) {
  const start = Number(startLine);
  const end = Number(endLine);
  if (!Number.isInteger(start) || start < 1) return filePath;
  if (Number.isInteger(end) && end > start) return `${filePath}:L${start}-L${end}`;
  return `${filePath}:L${start}`;
}

function replaceRepoCitationsWithLinks(text, citations, repoUrl, commitSha) {
  if (!citations || citations.length === 0) return String(text || "");
  const parts = resolveCitationTokens(text, citations);
  let out = "";
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.type === "text") {
      out += part.value;
      continue;
    }
    const links = part.items.map((item) => {
      if (!item.entry) return `[${item.ref}]`;
      const c = item.entry.citation;
      const label = formatLineLabel(c.file_path, c.start_line, c.end_line);
      const url = buildGitHubCitationUrl(repoUrl, commitSha, c.file_path, c.start_line, c.end_line);
      return url ? `[${label}](${url})` : `\`${label}\``;
    });
    out += links.join(" ");
  }
  return out;
}

function sanitizeExportFilename(raw, fallback = "repofetch-chat") {
  const cleaned = String(raw || fallback)
    .toLowerCase()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
  return `${cleaned || fallback}.md`;
}

function formatExportTimestamp(now = new Date()) {
  const iso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  return iso.replace("T", " ").slice(0, 16) + " UTC";
}

export function exportRepoChatMarkdown(repo, messages = [], { now = new Date() } = {}) {
  const repoTitle =
    repo?.owner && repo?.name ? `${repo.owner}/${repo.name}` : repo?.name || "Repository";
  const safeRepo = safeGitHubUrl(repo?.url);
  const rawSha = String(repo?.commit_sha || "").trim();
  const validSha = COMMIT_SHA_RE.test(rawSha) ? rawSha.toLowerCase() : "";

  const lines = [`# ${repoTitle} — RepoFetch Chat`, ""];
  if (safeRepo) lines.push(`- **Repository:** [${repoTitle}](${safeRepo})`);
  if (validSha) {
    lines.push(`- **Indexed commit:** \`${validSha}\``);
  } else {
    lines.push("- **Indexed commit:** unavailable (links point to `HEAD`)");
  }
  lines.push(`- **Exported:** ${formatExportTimestamp(now)}`);
  lines.push("");

  for (const msg of messages || []) {
    lines.push("---", "");
    if (msg.role === "user") {
      lines.push("## Question", "", String(msg.text || "").trim(), "");
      continue;
    }

    if (msg.isError) {
      lines.push("## Error", "", `> ${String(msg.text || "").trim().replace(/\n/g, "\n> ")}`, "");
      continue;
    }

    const citations = Array.isArray(msg.citations) ? msg.citations : [];
    const body = replaceRepoCitationsWithLinks(msg.text, citations, safeRepo, validSha).trim();
    lines.push("## Answer", "", body, "");

    if (citations.length > 0) {
      lines.push("### Citations", "");
      citations.forEach((c, idx) => {
        const label = formatLineLabel(c.file_path, c.start_line, c.end_line);
        const url = buildGitHubCitationUrl(safeRepo, validSha, c.file_path, c.start_line, c.end_line);
        lines.push(url ? `- [${idx + 1}] [${label}](${url})` : `- [${idx + 1}] \`${label}\``);
      });
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function exportDocumentChatMarkdown(messages = [], { scopeLabel = "All documents", now = new Date() } = {}) {
  const lines = [
    "# RepoFetch — Document Chat",
    "",
    `- **Scope:** ${scopeLabel}`,
    `- **Exported:** ${formatExportTimestamp(now)}`,
    "",
  ];

  for (const msg of messages || []) {
    lines.push("---", "");
    if (msg.role === "user") {
      lines.push("## Question", "", String(msg.text || "").trim(), "");
      continue;
    }

    if (msg.isError) {
      lines.push("## Error", "", `> ${String(msg.text || "").trim().replace(/\n/g, "\n> ")}`, "");
      continue;
    }

    const citations = Array.isArray(msg.citations) ? msg.citations : [];
    lines.push("## Answer", "", String(msg.text || "").trim(), "");

    if (citations.length > 0) {
      lines.push("### Citations", "");
      citations.forEach((c, idx) => {
        const name = String(c.filename || "Document").trim();
        const page = Number(c.page_number);
        const pageText = Number.isInteger(page) && page >= 1 ? `p. ${page}` : "page ?";
        lines.push(`- [${idx + 1}] ${name}, ${pageText}`);
      });
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function getRepoExportFilename(repo) {
  return sanitizeExportFilename(repo?.name ? `${repo.name}-chat` : "repofetch-chat");
}

export function getDocumentExportFilename() {
  return sanitizeExportFilename("documents-chat");
}

export function downloadMarkdown(filename, markdown) {
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
