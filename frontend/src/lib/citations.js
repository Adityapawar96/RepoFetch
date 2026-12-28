/**
 * Linear-time citation tokenizer & matcher (ReDoS-safe) handling:
 *  - Complete refs:      [src/Foo.java:7-14], [src/Foo.java:7-14, src/Bar.py:2-9], [src/Foo.java:7]
 *  - Unclosed refs:      [src/Foo.java:7-14 (missing closing ']')
 *  - Streaming partials: [src/Foo.java:7- or [src/Foo.java: at the end of a message
 *
 * Uses a single-pass O(n) scanner with no nested quantifiers so adversarial inputs
 * cannot backtrack or freeze the main thread.
 */

const MAX_CITATION_SCAN = 1024;
const UNCLOSED_BOUNDARY_CHARS = new Set([" ", "\t", ".", ",", ";", ":", "!", "?", ")", "]"]);

function isAllDigits(str) {
  if (!str) return false;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

export function parseCitationRef(rawRef) {
  const cleaned = String(rawRef || "").trim();
  if (!cleaned || cleaned.includes("[") || cleaned.includes("]") || cleaned.includes("\n")) {
    return null;
  }

  const colonIdx = cleaned.lastIndexOf(":");
  if (colonIdx <= 0 || cleaned.indexOf(":") !== colonIdx) {
    return null;
  }

  const filePath = cleaned.slice(0, colonIdx).trim();
  const rangePart = cleaned.slice(colonIdx + 1);
  if (!filePath || !rangePart) return null;

  const dashIdx = rangePart.indexOf("-");
  if (dashIdx === -1) {
    if (!isAllDigits(rangePart)) return null;
    const line = Number(rangePart);
    return Number.isFinite(line) ? { filePath, start: line, end: line, partial: false } : null;
  }

  if (rangePart.indexOf("-", dashIdx + 1) !== -1) return null;
  const startStr = rangePart.slice(0, dashIdx);
  const endStr = rangePart.slice(dashIdx + 1);
  if (!isAllDigits(startStr)) return null;
  if (endStr !== "" && !isAllDigits(endStr)) return null;

  const start = Number(startStr);
  const end = endStr === "" ? start : Number(endStr);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { filePath, start, end, partial: endStr === "" };
}

function parseRefList(body) {
  const parts = body.split(",");
  const refs = [];
  for (let i = 0; i < parts.length; i += 1) {
    const trimmed = parts[i].trim();
    if (!trimmed || !parseCitationRef(trimmed)) return null;
    refs.push(trimmed);
  }
  return refs.length > 0 ? refs : null;
}

function isStreamingPartialRef(body) {
  const cleaned = body.trim();
  if (!cleaned || cleaned.includes("\n") || cleaned.includes("[") || cleaned.includes("]")) {
    return false;
  }
  const slashIdx = cleaned.indexOf("/");
  const colonIdx = cleaned.lastIndexOf(":");
  if (slashIdx === -1 || colonIdx <= slashIdx) return false;
  const afterColon = cleaned.slice(colonIdx + 1);
  for (let i = 0; i < afterColon.length; i += 1) {
    const ch = afterColon[i];
    if (ch !== "-" && (ch < "0" || ch > "9")) return false;
  }
  return afterColon === "" || afterColon.endsWith("-");
}

/**
 * Consume the longest valid comma-separated citation ref prefix from an unclosed `[` span.
 * Returns { refs, consumed } or null.
 */
function parseUnclosedPrefix(span) {
  let cursor = 0;
  const refs = [];

  while (cursor < span.length) {
    // Allow whitespace after a comma separator.
    let segStart = cursor;
    while (segStart < span.length && span[segStart] === " ") segStart += 1;

    const colonIdx = span.indexOf(":", segStart);
    if (colonIdx <= segStart) break;
    // Reject if a comma appeared before the colon (not a valid path:line segment).
    const commaBeforeColon = span.indexOf(",", segStart);
    if (commaBeforeColon !== -1 && commaBeforeColon < colonIdx) break;

    let pos = colonIdx + 1;
    while (pos < span.length && span[pos] >= "0" && span[pos] <= "9") pos += 1;
    if (pos === colonIdx + 1) break; // Must have at least one digit after ':'.

    if (pos < span.length && span[pos] === "-") {
      pos += 1;
      while (pos < span.length && span[pos] >= "0" && span[pos] <= "9") pos += 1;
    }

    const candidate = span.slice(segStart, pos).trim();
    if (!parseCitationRef(candidate)) break;

    // Look ahead for either ", <next ref>" or a valid unclosed boundary (space/punctuation/EOF).
    const nextChar = pos < span.length ? span[pos] : "";
    if (nextChar === ",") {
      refs.push(candidate);
      cursor = pos + 1;
      continue;
    }
    if (nextChar === "" || UNCLOSED_BOUNDARY_CHARS.has(nextChar)) {
      refs.push(candidate);
      return { refs, consumed: pos };
    }
    break;
  }

  // Trailing comma case (e.g. "[a.py:1-2, "): return valid refs parsed before the trailing comma.
  if (refs.length > 0) {
    let end = cursor;
    while (end > 0 && (span[end - 1] === " " || span[end - 1] === ",")) end -= 1;
    return { refs, consumed: end };
  }
  return null;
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
  const len = input.length;
  let textStart = 0;
  let i = 0;

  const flushText = (endIdx) => {
    if (endIdx > textStart) {
      tokens.push({ type: "text", value: input.slice(textStart, endIdx) });
    }
  };

  while (i < len) {
    const openIdx = input.indexOf("[", i);
    if (openIdx === -1) break;

    const scanLimit = Math.min(len, openIdx + 1 + MAX_CITATION_SCAN);
    let j = openIdx + 1;
    let foundClose = false;
    let hitNestedOrNewline = false;

    while (j < scanLimit) {
      const ch = input[j];
      if (ch === "]") {
        foundClose = true;
        break;
      }
      if (ch === "[" || ch === "\n") {
        hitNestedOrNewline = true;
        break;
      }
      j += 1;
    }

    if (foundClose) {
      const body = input.slice(openIdx + 1, j);
      const refs = parseRefList(body);
      if (refs) {
        flushText(openIdx);
        tokens.push({
          type: "citation_group",
          raw: input.slice(openIdx, j + 1),
          refs,
          unclosed: false,
          streaming: false,
        });
        i = j + 1;
        textStart = i;
        continue;
      }
      i = j + 1;
      continue;
    }

    if (hitNestedOrNewline) {
      const span = input.slice(openIdx + 1, j);
      const unclosed = parseUnclosedPrefix(span);
      if (unclosed) {
        flushText(openIdx);
        tokens.push({
          type: "citation_group",
          raw: input.slice(openIdx, openIdx + 1 + unclosed.consumed),
          refs: unclosed.refs,
          unclosed: true,
          streaming: false,
        });
        i = openIdx + 1 + unclosed.consumed;
        textStart = i;
        continue;
      }
      i = j;
      continue;
    }

    // Reached scanLimit or end-of-string without ']', '[', or '\n'.
    const span = input.slice(openIdx + 1, j);
    if (j === len && isStreamingPartialRef(span)) {
      flushText(openIdx);
      tokens.push({
        type: "citation_group",
        raw: input.slice(openIdx, j),
        refs: [span.trim()],
        unclosed: true,
        streaming: true,
      });
      i = j;
      textStart = i;
      continue;
    }

    const unclosed = parseUnclosedPrefix(span);
    if (unclosed) {
      flushText(openIdx);
      tokens.push({
        type: "citation_group",
        raw: input.slice(openIdx, openIdx + 1 + unclosed.consumed),
        refs: unclosed.refs,
        unclosed: true,
        streaming: false,
      });
      i = openIdx + 1 + unclosed.consumed;
      textStart = i;
      continue;
    }

    // Advance past the scanned window so adversarial unclosed strings stay strictly O(n).
    i = j;
  }

  flushText(len);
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

    // Streaming partial like `[src/App.java:7-` matching a known citation path: emit its chip.
    if (tok.streaming) {
      const partialPath = tok.refs[0]?.split(":")[0]?.trim() || "";
      const known = partialPath
        ? citations.findIndex((c) => {
            const p = (c.file_path || "").trim();
            return p === partialPath || p.endsWith(`/${partialPath}`) || partialPath.endsWith(`/${p}`);
          })
        : -1;
      if (known >= 0) {
        const number = known + 1;
        const prev = resolved[resolved.length - 1];
        if (!(prev && prev.type === "chips" && prev.items.some((p) => p.entry && p.entry.number === number))) {
          resolved.push({
            type: "chips",
            items: [{ ref: tok.refs[0], entry: { citation: citations[known], number } }],
          });
        }
      } else {
        resolved.push({ type: "text", value: tok.raw });
      }
      continue;
    }

    if (entries.every((e) => !e.entry)) {
      resolved.push({ type: "text", value: tok.raw });
      continue;
    }

    // Deduplicate identical consecutive chip numbers (e.g. unclosed duplicate beside complete chip).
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
