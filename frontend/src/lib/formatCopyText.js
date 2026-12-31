import { tokenizeCitations } from "./citations.js";

const DOC_PAGE_REF_RE = /^[^;\[\]\n]+?,\s*(?:pp?\.?|pages?)\s*\d+(?:\s*(?:[-–]|,)\s*\d+)*$/i;

function isDocCitationBody(body) {
  const parts = String(body || "").split(";");
  return parts.length > 0 && parts.every((part) => DOC_PAGE_REF_RE.test(part.trim()));
}

function stripDocCitationsLinear(line) {
  let out = "";
  let i = 0;
  const len = line.length;

  while (i < len) {
    const openIdx = line.indexOf("[", i);
    if (openIdx === -1) {
      out += line.slice(i);
      break;
    }

    out += line.slice(i, openIdx);
    const scanLimit = Math.min(len, openIdx + 512);
    let closeIdx = -1;
    for (let j = openIdx + 1; j < scanLimit; j += 1) {
      const ch = line[j];
      if (ch === "]") {
        closeIdx = j;
        break;
      }
      if (ch === "[" || ch === "\n") {
        break;
      }
    }

    if (closeIdx !== -1) {
      const body = line.slice(openIdx + 1, closeIdx);
      if (isDocCitationBody(body)) {
        i = closeIdx + 1;
        continue;
      }
      out += line.slice(openIdx, closeIdx + 1);
      i = closeIdx + 1;
      continue;
    }

    // Unclosed doc citation at end of line/sentence (e.g. `[Guide.pdf, pp. 17-18`).
    const rest = line.slice(openIdx + 1, scanLimit);
    const nextBracket = rest.indexOf("[");
    const candidate = nextBracket === -1 ? rest : rest.slice(0, nextBracket);
    const trimmedCandidate = candidate.replace(/[.,;!?)]+$/, "");
    if (isDocCitationBody(trimmedCandidate)) {
      const trailingPunct = candidate.slice(trimmedCandidate.length);
      out += trailingPunct;
      i = openIdx + 1 + candidate.length;
      continue;
    }

    out += "[";
    i = openIdx + 1;
  }

  return out;
}

function stripRepoCitationsLinear(line) {
  const tokens = tokenizeCitations(line);
  let out = "";
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].type === "text") {
      out += tokens[i].value;
    }
  }
  return out;
}

function stripInlineMarkdown(line) {
  // Unwrap inline code spans first while protecting `*` inside code (e.g. `a * b`).
  const segments = line.split(/(`[^`]+`)/g);
  const cleaned = segments.map((seg) => {
    if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
      return seg.slice(1, -1);
    }
    let s = seg;
    // Strip markdown bold/emphasis markers outside inline code (including stray ** or ****).
    s = s.replace(/\*{2,}/g, "");
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,;:!?)]|$)/g, "$1$2");
    s = s.replace(/__([^_\n]+)__/g, "$1");
    return s;
  });
  return cleaned.join("");
}

function tidyLineSpacing(line) {
  return line
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .trimEnd();
}

/**
 * Formats an assistant answer for clipboard copy by removing raw citation
 * tokens and markdown formatting noise (`**`, `*`, `###`, backticks) while
 * keeping fenced code blocks intact.
 */
export function formatCopyText(text, { kind = "repo" } = {}) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCodeBlock = false;
  let blankRun = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (/^```/.test(line.trim())) {
      inCodeBlock = !inCodeBlock;
      blankRun = 0;
      continue;
    }

    if (inCodeBlock) {
      out.push(line);
      blankRun = 0;
      continue;
    }

    if (!line.trim()) {
      blankRun += 1;
      if (blankRun === 1 && out.length > 0) out.push("");
      continue;
    }

    blankRun = 0;
    let next = line;

    // Normalize headings and bullet markers before removing inline emphasis.
    next = next.replace(/^(\s*)#{1,6}\s+/, "$1");
    next = next.replace(/^(\s*)[*•]\s+/, "$1- ");

    // Remove raw citation tokens.
    next =
      kind === "doc"
        ? stripDocCitationsLinear(next)
        : stripRepoCitationsLinear(next);

    // Strip markdown bold/italic/backticks cleanly.
    next = stripInlineMarkdown(next);
    next = tidyLineSpacing(next);

    // Drop bullets/lines that become empty after removing a citation.
    if (/^\s*-\s*$/.test(next)) continue;

    out.push(next);
  }

  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}
