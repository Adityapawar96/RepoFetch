/**
 * Citation tokenizer & matcher handling:
 *  - Complete refs:     [src/Foo.java:7-14], [src/Foo.java:7-14, src/Bar.py:2-9], [src/Foo.java:7]
 *  - Unclosed refs:     [src/Foo.java:7-14 (missing closing ']')
 *  - Streaming partials: [src/Foo.java:7- or [src/Foo.java: at the end of a message
 *
 * Returns an array of tokens:
 *  - { type: "text", value: string }
 *  - { type: "citation_group", raw: string, refs: string[], unclosed: boolean }
 */

const CITATION_REF_RE = /^([^\[\]\s:]+(?:\s+[^\[\]\s:]+)*?):(\d+)(?:-(\d*))?$/;

// Matches:
//   1) Complete bracketed citation group: [path:start-end, path2:line]
//   2) Unclosed bracketed citation group: [path:start-end (stops before newline, punctuation, space, or next '[')
//   3) Streaming trailing partial ref at end of string: [path:7- or [path:
const CITATION_TOKEN_RE =
  /\[([^\[\]\n]+?:\d+(?:-\d*)?(?:\s*,\s*[^\[\]\n]+?:\d+(?:-\d*)?)*)\]|\[([^\[\]\n]+?:\d+(?:-\d*)?(?:\s*,\s*[^\[\]\n]+?:\d+(?:-\d*)?)*)(?=\s|[.,;:!?\)\]]|\[|$)|\[([^\[\]\n]*\/[^\[\]\n]*:[\d-]*)$/g;

export function parseCitationRef(rawRef) {
  const m = rawRef.trim().match(CITATION_REF_RE);
  if (!m) return null;
  const filePath = m[1].trim();
  const start = Number(m[2]);
  const end = m[3] ? Number(m[3]) : start;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { filePath, start, end, partial: m[3] === "" };
}

export function findMatchingCitation(rawRef, citations = [], citationByRef = null) {
  const cleaned = rawRef.trim();
  if (citationByRef) {
    const exact = citationByRef.get(cleaned);
    if (exact) return exact;
  }

  const parsed = parseCitationRef(cleaned);
  if (!parsed) return null;

  let best = null;
  citations.forEach((c, idx) => {
    const cPath = (c.file_path || "").trim();
    const matchesPath =
      cPath === parsed.filePath ||
      cPath.endsWith(`/${parsed.filePath}`) ||
      parsed.filePath.endsWith(`/${cPath}`);
    if (!matchesPath) return;

    if (c.start_line <= parsed.start && c.end_line >= parsed.end) {
      best = { citation: c, number: idx + 1 };
    } else if (!best && c.start_line <= parsed.end && c.end_line >= parsed.start) {
      best = { citation: c, number: idx + 1 };
    } else if (!best && parsed.partial && c.start_line <= parsed.start && c.end_line >= parsed.start) {
      best = { citation: c, number: idx + 1 };
    }
  });
  return best;
}

export function tokenizeCitations(text = "") {
  const input = String(text || "");
  const tokens = [];
  let lastIndex = 0;

  CITATION_TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = CITATION_TOKEN_RE.exec(input)) !== null) {
    const startIdx = match.index;
    if (startIdx > lastIndex) {
      tokens.push({ type: "text", value: input.slice(lastIndex, startIdx) });
    }

    const completeBody = match[1];
    const unclosedBody = match[2];
    const partialBody = match[3];
    const body = completeBody ?? unclosedBody ?? partialBody ?? "";
    const isUnclosed = completeBody == null;

    if (partialBody != null && completeBody == null && unclosedBody == null) {
      tokens.push({
        type: "citation_group",
        raw: match[0],
        refs: [partialBody.trim()],
        unclosed: true,
        streaming: true,
      });
    } else {
      const refs = body
        .split(/\s*,\s*/)
        .map((r) => r.trim())
        .filter(Boolean);
      tokens.push({
        type: "citation_group",
        raw: match[0],
        refs,
        unclosed: isUnclosed,
        streaming: false,
      });
    }
    lastIndex = CITATION_TOKEN_RE.lastIndex;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: "text", value: input.slice(lastIndex) });
  }
  return tokens;
}

/**
 * Strips dangling raw citation text when it resolves to an already-rendered chip
 * or is a streaming partial matching a known file path.
 */
export function resolveCitationTokens(text, citations = [], citationByRef = null) {
  const rawTokens = tokenizeCitations(text);
  const resolved = [];

  for (let i = 0; i < rawTokens.length; i += 1) {
    const tok = rawTokens[i];
    if (tok.type === "text") {
      resolved.push(tok);
      continue;
    }

    const entries = tok.refs.map((ref) => ({
      ref,
      entry: findMatchingCitation(ref, citations, citationByRef),
    }));

    // Streaming partial like `[src/App.java:7-` matching a known citation path: hide raw fragment or emit its chip.
    if (tok.streaming) {
      const partialPath = tok.refs[0]?.split(":")[0]?.trim() || "";
      const known = partialPath
        ? citations.findIndex((c) => {
            const p = (c.file_path || "").trim();
            return p === partialPath || p.endsWith(`/${partialPath}`) || partialPath.endsWith(`/${p}`);
          })
        : -1;
      if (known >= 0) {
        resolved.push({
          type: "chips",
          items: [{ ref: tok.refs[0], entry: { citation: citations[known], number: known + 1 } }],
        });
      } else {
        // Leave literal if unrelated to any citation
        resolved.push({ type: "text", value: tok.raw });
      }
      continue;
    }

    if (entries.every((e) => !e.entry)) {
      resolved.push({ type: "text", value: tok.raw });
      continue;
    }

    // Deduplicate identical consecutive chip numbers (e.g. unclosed duplicate beside complete chip)
    const prev = resolved[resolved.length - 1];
    const filtered = entries.filter((item) => {
      if (!item.entry) return !tok.unclosed;
      if (
        prev &&
        prev.type === "chips" &&
        prev.items.some((p) => p.entry && p.entry.number === item.entry.number)
      ) {
        return false;
      }
      return true;
    });

    if (filtered.length > 0) {
      resolved.push({ type: "chips", items: filtered });
    }
  }

  return resolved;
}
