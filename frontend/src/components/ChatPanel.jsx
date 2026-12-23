import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  FileCode2,
  Info,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  Terminal,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function getSampleQuestions(repo) {
  const langs = Object.keys(repo?.languages || {});
  if (langs.includes("python")) {
    return [
      "What are the main entry points and modules in this project?",
      "How is configuration or environment setup handled?",
      "What are the core classes and how do they interact?",
    ];
  }
  if (langs.includes("java") || langs.includes("kotlin")) {
    return [
      "What is the main entry point class and application structure?",
      "How are dependencies and builds configured?",
      "How are core errors or exceptions handled?",
    ];
  }
  if (langs.includes("cpp") || langs.includes("c")) {
    return [
      "Where is the main entry point and build configuration?",
      "What are the primary classes, structs, or data structures?",
      "How is core logic organized across source and header files?",
    ];
  }
  return [
    "How is this repository structured and what are the main entry points?",
    "How are configuration, dependencies, and environment variables handled?",
    "How is authentication, routing, or core request handling implemented?",
  ];
}

function getBaseFilename(filePath) {
  if (!filePath) return "";
  const parts = filePath.split("/");
  return parts[parts.length - 1] || filePath;
}

function findMatchingCitation(rawRef, citations, citationByRef) {
  const exact = citationByRef.get(rawRef);
  if (exact) return exact;

  const refMatch = rawRef.match(/^(.+):(\d+)-(\d+)$/);
  if (!refMatch) return null;
  const [, refPath, startStr, endStr] = refMatch;
  const refStart = Number(startStr);
  const refEnd = Number(endStr);

  let best = null;
  citations.forEach((c, idx) => {
    if (c.file_path !== refPath) return;
    if (c.start_line <= refStart && c.end_line >= refEnd) {
      best = { citation: c, number: idx + 1 };
    } else if (!best && c.start_line <= refEnd && c.end_line >= refStart) {
      best = { citation: c, number: idx + 1 };
    }
  });
  return best;
}

function isMatchingActiveFile(codeText, activeFilePath) {
  if (!codeText || !activeFilePath) return false;
  const cleaned = codeText.trim().replace(/^\.\//, "").replace(/:\d+(?:-\d+)?$/, "");
  if (!cleaned) return false;
  const activeClean = activeFilePath.trim().replace(/^\.\//, "");
  return cleaned === activeClean || cleaned === getBaseFilename(activeClean);
}

function renderInlineFormatting(text, keyPrefix, activeFilePath = null) {
  // Handle inline `code`, **bold**, and *italic* safely without dangerouslySetInnerHTML.
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g);
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      const codeText = tok.slice(1, -1);
      const isCurrentFile = isMatchingActiveFile(codeText, activeFilePath);
      return (
        <code
          key={key}
          title={isCurrentFile ? `Currently open file: ${activeFilePath}` : undefined}
          className={cn(
            "rounded border px-1.5 py-0.5 font-mono text-[12px] transition-colors duration-100",
            isCurrentFile
              ? "border-[var(--rf-cite-border-strong)] bg-[var(--rf-cite-bg-active)] font-semibold text-[var(--rf-cite)]"
              : "border-[var(--rf-hairline)] bg-[var(--rf-surface-elevated)] text-[var(--rf-text)]"
          )}
        >
          {codeText}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={key} className="font-semibold text-[var(--rf-text)]">
          {renderInlineFormatting(tok.slice(2, -2), `${key}-b`, activeFilePath)}
        </strong>
      );
    }
    if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      return (
        <em key={key} className="italic">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <span key={key}>{tok}</span>;
  });
}

function renderCitationChip(citation, number, activeChunkId, activeFilePath, onOpenCitation, flushRight, key) {
  const isActive = activeChunkId != null && activeChunkId === citation.chunk_id;
  const isSameFile = !isActive && activeFilePath && activeFilePath === citation.file_path;
  return (
    <button
      key={key}
      type="button"
      onClick={() => onOpenCitation(citation, number)}
      aria-pressed={isActive}
      title={`${isActive ? "Currently viewing: " : ""}${citation.file_path} (lines ${citation.start_line}–${citation.end_line})`}
      aria-label={`${isActive ? "Currently viewing citation" : "View citation"} ${number}: ${citation.file_path} lines ${citation.start_line} to ${citation.end_line}`}
      className={cn(
        "relative ml-1 inline-flex h-[20px] min-w-[20px] align-middle items-center justify-center rounded border px-1 font-mono text-xs font-semibold leading-none tabular-nums transition-[background-color,border-color,color,transform,box-shadow] duration-100 active:scale-95 cursor-pointer after:absolute after:-inset-3 after:content-[''] lg:after:hidden",
        flushRight ? "mr-0" : "mr-1",
        isActive
          ? "border-[var(--rf-cite-border-strong)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)] shadow-[0_0_0_2px_var(--rf-cite-bg-active)]"
          : isSameFile
          ? "border-[var(--rf-cite-border)] bg-[var(--rf-cite-bg)] text-[var(--rf-cite)] hover:border-[var(--rf-cite-border-strong)]"
          : "border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] text-[var(--rf-text-muted)] hover:border-[var(--rf-cite-border-strong)] hover:bg-[var(--rf-cite-bg)] hover:text-[var(--rf-cite)]"
      )}
    >
      {number}
    </button>
  );
}

function renderInlineWithCitations(text, citations, citationByRef, onOpenCitation, activeChunkId, activeFilePath, keyPrefix) {
  if (!citations || citations.length === 0) {
    return renderInlineFormatting(text, keyPrefix, activeFilePath);
  }

  const parts = text.split(/(\[[^\[\]]+:\d+-\d+(?:\s*,\s*[^\[\]]+:\d+-\d+)*\])/g);
  return parts.map((part, idx) => {
    const match = part.match(/^\[([^\[\]]+:\d+-\d+(?:\s*,\s*[^\[\]]+:\d+-\d+)*)\]$/);
    if (!match) {
      return (
        <span key={`${keyPrefix}-p-${idx}`}>
          {renderInlineFormatting(part, `${keyPrefix}-p-${idx}`, activeFilePath)}
        </span>
      );
    }

    const refs = match[1].split(/\s*,\s*/).filter(Boolean);
    const nextPart = parts[idx + 1] || "";
    const flushRight = /^[.,;:!?\)]/.test(nextPart);

    const resolved = refs.map((ref) => ({
      ref,
      entry: findMatchingCitation(ref, citations, citationByRef),
    }));

    if (resolved.every((r) => !r.entry)) {
      return <span key={`${keyPrefix}-u-${idx}`}>{part}</span>;
    }

    return (
      <span key={`${keyPrefix}-cg-${idx}`}>
        {resolved.map((r, rIdx) => {
          const isLast = rIdx === resolved.length - 1;
          if (!r.entry) {
            return <span key={`${keyPrefix}-ur-${idx}-${rIdx}`}> [{r.ref}]</span>;
          }
          return renderCitationChip(
            r.entry.citation,
            r.entry.number,
            activeChunkId,
            activeFilePath,
            onOpenCitation,
            isLast ? flushRight : false,
            `${keyPrefix}-c-${idx}-${rIdx}`
          );
        })}
      </span>
    );
  });
}

function parseMarkdownBlocks(text) {
  const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block ```lang
    const fenceMatch = line.match(/^```(\w*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "";
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", lang, content: codeLines.join("\n") });
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        content: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // Unordered bullet list (- or * or •), tolerating blank lines between items
    if (/^\s*[-*•]\s+/.test(line)) {
      const items = [];
      while (i < lines.length) {
        if (/^\s*[-*•]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*•]\s+/, ""));
          i += 1;
        } else if (!lines[i].trim() && i + 1 < lines.length && /^\s*[-*•]\s+/.test(lines[i + 1])) {
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered numbered list (1. 2. ...), tolerating blank lines between items
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length) {
        if (/^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
          i += 1;
        } else if (!lines[i].trim() && i + 1 < lines.length && /^\s*\d+[.)]\s+/.test(lines[i + 1])) {
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: "p", content: paraLines.join(" ") });
  }

  return blocks;
}

function StructuredAnswer({ text, citations, onOpenCitation, activeChunkId, activeFilePath }) {
  const citationByRef = useMemo(() => {
    const map = new Map();
    (citations || []).forEach((c, idx) => {
      const key = `${c.file_path}:${c.start_line}-${c.end_line}`;
      if (!map.has(key)) {
        map.set(key, { citation: c, number: idx + 1 });
      }
    });
    return map;
  }, [citations]);

  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);

  return (
    <div className="space-y-3 text-[14px] leading-relaxed text-[var(--rf-text)]">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          return (
            <h4
              key={`h-${idx}`}
              className="pt-1 font-sans text-[14px] font-semibold text-[var(--rf-text)]"
            >
              {renderInlineWithCitations(
                block.content,
                citations,
                citationByRef,
                onOpenCitation,
                activeChunkId,
                activeFilePath,
                `h-${idx}`
              )}
            </h4>
          );
        }

        if (block.type === "code") {
          return (
            <pre
              key={`cb-${idx}`}
              className="rf-scroll overflow-x-auto rounded border border-[var(--rf-hairline)] bg-[var(--rf-code)] p-3 font-mono text-xs leading-relaxed text-[var(--rf-text)]"
            >
              <code>{block.content}</code>
            </pre>
          );
        }

        if (block.type === "ul") {
          return (
            <ul key={`ul-${idx}`} className="space-y-2 rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/60 p-3">
              {block.items.map((item, i) => (
                <li key={`li-${idx}-${i}`} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                  <span
                    aria-hidden="true"
                    className="mt-2.5 h-1.5 w-1.5 shrink-0 bg-[var(--rf-primary)]"
                  />
                  <span className="min-w-0 flex-1 break-words">
                    {renderInlineWithCitations(
                      item,
                      citations,
                      citationByRef,
                      onOpenCitation,
                      activeChunkId,
                      activeFilePath,
                      `ul-${idx}-${i}`
                    )}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol key={`ol-${idx}`} className="space-y-2 rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/60 p-3">
              {block.items.map((item, i) => (
                <li key={`oli-${idx}-${i}`} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                  <span className="mt-0.5 shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--rf-cite)]">
                    {String(i + 1).padStart(2, "0")}.
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {renderInlineWithCitations(
                      item,
                      citations,
                      citationByRef,
                      onOpenCitation,
                      activeChunkId,
                      activeFilePath,
                      `ol-${idx}-${i}`
                    )}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={`p-${idx}`} className="break-words">
            {renderInlineWithCitations(
              block.content,
              citations,
              citationByRef,
              onOpenCitation,
              activeChunkId,
              activeFilePath,
              `p-${idx}`
            )}
          </p>
        );
      })}
    </div>
  );
}

function AssistantMessage({ msg, activeChunkId, activeFilePath, onOpenCitation }) {
  const [copied, setCopied] = useState(false);

  const uniqueCitations = useMemo(() => {
    if (!msg.citations || msg.citations.length === 0) return [];
    return msg.citations.map((citation, idx) => ({ citation, number: idx + 1 }));
  }, [msg.citations]);

  async function handleCopyAnswer() {
    if (!msg.text) return;
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  if (msg.isError) {
    return (
      <article
        className="flex items-start gap-2.5 rounded border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[var(--rf-danger-text)]"
        role="alert"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} aria-hidden="true" />
        <div className="min-w-0 flex-1 break-words">{msg.text}</div>
      </article>
    );
  }

  return (
    <article className="space-y-4">
      <div className="flex items-center gap-2 border-b border-[var(--rf-hairline)] pb-1.5">
        <span className="h-2 w-2 bg-[var(--rf-primary)]" aria-hidden="true" />
        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--rf-text)]">
          Answer
        </span>
        {uniqueCitations.length > 0 && (
          <span className="font-mono text-xs tabular-nums text-[var(--rf-text-subtle)]">
            · {uniqueCitations.length} verified citation{uniqueCitations.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {msg.found === false ? (
        <div className="flex items-start gap-2.5 rounded border border-[var(--rf-warning)]/30 bg-[var(--rf-warning-bg)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--rf-warning-text)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-warning)]" strokeWidth={1.8} aria-hidden="true" />
          <div className="min-w-0 flex-1 break-words">{msg.text}</div>
        </div>
      ) : (
        <StructuredAnswer
          text={msg.text}
          citations={msg.citations}
          onOpenCitation={onOpenCitation}
          activeChunkId={activeChunkId}
          activeFilePath={activeFilePath}
        />
      )}

      {/* Clickable Citation Cards */}
      {uniqueCitations.length > 0 && (
        <div className="grid grid-cols-1 gap-2 @[600px]:grid-cols-2" aria-label="Verified citations">
          {uniqueCitations.map(({ citation, number }) => {
            const isSelected = activeChunkId != null && activeChunkId === citation.chunk_id;
            const isSameFile =
              !isSelected && activeFilePath && activeFilePath === citation.file_path;
            return (
              <button
                key={citation.chunk_id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onOpenCitation(citation, number)}
                title={`${isSelected ? "Currently viewing: " : ""}${citation.file_path} (${citation.symbol_name}) — ${Math.round(citation.score * 100)}% match`}
                className={cn(
                  "min-h-11 rounded border border-l-[3px] p-2.5 text-left transition-[background-color,border-color,transform,box-shadow] duration-100 active:scale-[0.99] cursor-pointer",
                  isSelected
                    ? "border-[var(--rf-cite-border-strong)] border-l-[var(--rf-cite-bar)] bg-[var(--rf-cite-bg-active)] shadow-[var(--rf-shadow-card)]"
                    : isSameFile
                    ? "border-[var(--rf-cite-border)] border-l-[var(--rf-cite-border)] bg-[var(--rf-cite-bg)] hover:border-[var(--rf-cite-border-strong)]"
                    : "border-[var(--rf-hairline)] border-l-transparent bg-[var(--rf-surface)] hover:border-[var(--rf-hairline-strong)] hover:bg-[var(--rf-surface-elevated)]"
                )}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-xs font-semibold">
                    <span
                      className={cn(
                        "rounded border px-1.5 py-0.5 text-xs leading-none tabular-nums",
                        isSelected
                          ? "border-[var(--rf-cite-border-strong)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)]"
                          : isSameFile
                          ? "border-[var(--rf-cite-border)] bg-[var(--rf-surface)] text-[var(--rf-cite)]"
                          : "border-[var(--rf-hairline-strong)] bg-[var(--rf-sidebar)] text-[var(--rf-text-muted)]"
                      )}
                    >
                      {number}
                    </span>
                    <span
                      className={cn(
                        "truncate",
                        isSelected
                          ? "text-[var(--rf-text)]"
                          : isSameFile
                          ? "text-[var(--rf-cite)]"
                          : "text-[var(--rf-text-muted)]"
                      )}
                    >
                      {getBaseFilename(citation.file_path)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums">
                    {isSelected && (
                      <span className="rounded bg-[var(--rf-cite)] px-1.5 py-0.5 text-xs font-semibold leading-none text-[var(--rf-on-cite)]">
                        Viewing
                      </span>
                    )}
                    {isSameFile && (
                      <span className="text-xs font-semibold leading-none text-[var(--rf-cite)]">
                        Same file
                      </span>
                    )}
                    <span
                      className={cn(
                        isSelected || isSameFile
                          ? "font-semibold text-[var(--rf-cite)]"
                          : "text-[var(--rf-text-subtle)]"
                      )}
                    >
                      L{citation.start_line}–{citation.end_line}
                    </span>
                  </span>
                </div>
                <div
                  className={cn(
                    "truncate font-mono text-xs",
                    isSelected
                      ? "font-medium text-[var(--rf-text)]"
                      : isSameFile
                      ? "text-[var(--rf-cite)]/90"
                      : "text-[var(--rf-text-subtle)]"
                  )}
                >
                  {citation.file_path}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Action Row */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--rf-hairline)] pt-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyAnswer}
            title={copied ? "Copied answer" : "Copy answer"}
            aria-label={copied ? "Copied answer" : "Copy answer"}
            className="inline-flex min-h-11 items-center gap-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3 py-1 font-mono text-xs text-[var(--rf-text-muted)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:min-h-0 lg:px-2"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[var(--rf-primary)]" strokeWidth={2} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
            )}
            <span>{copied ? "Copied" : "Copy answer"}</span>
          </button>

          {uniqueCitations.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onOpenCitation(uniqueCitations[0].citation, uniqueCitations[0].number)
              }
              className="inline-flex min-h-11 items-center gap-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3 py-1 font-mono text-xs text-[var(--rf-text-muted)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:min-h-0 lg:px-2"
            >
              <Code2 className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Open code</span>
            </button>
          )}
        </div>

        {msg.model && (
          <span className="rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] px-2 py-0.5 font-mono text-xs text-[var(--rf-text-subtle)]">
            {msg.model}
          </span>
        )}
      </div>
    </article>
  );
}

export default function ChatPanel({
  selectedRepo,
  hasRepos = false,
  messages,
  messagesLoading = false,
  onAsk,
  onClearChat,
  asking,
  activeChunk = null,
  activeChunkId,
  activeCitationNumber = null,
  onOpenCitation,
  onOpenSidebar,
  onToggleCodePanel,
  codePanelOpen = false,
  hasActiveChunk = false,
  isDark = false,
  onToggleTheme,
  connectionError = "",
  onRetryConnection = null,
  scrollPositionsRef = null,
  onSwitchToDocs = null,
}) {
  const [question, setQuestion] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const inputId = useId();
  const scrollContainerRef = useRef(null);
  const endRef = useRef(null);
  const prevRepoIdRef = useRef(selectedRepo?.repo_id ?? null);
  const prevMsgCountRef = useRef(messages.length);
  const prevAskingRef = useRef(asking);
  const activeFilePath = activeChunk?.file_path || null;

  useEffect(() => {
    setConfirmClear(false);
  }, [selectedRepo?.repo_id]);

  // Restore scroll position when toggling sidebar/code remounts the chat panel.
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    const repoId = selectedRepo?.repo_id;
    if (!el || !repoId || !scrollPositionsRef) return;
    const saved = scrollPositionsRef.current[repoId];
    if (typeof saved === "number") {
      el.scrollTop = saved;
    }
  }, [selectedRepo?.repo_id, messagesLoading, scrollPositionsRef]);

  // Only auto-scroll when the user sends a message or a new reply arrives (never on panel toggle or mount).
  useEffect(() => {
    const repoId = selectedRepo?.repo_id ?? null;
    const sameRepo = repoId === prevRepoIdRef.current;
    const addedMessage = messages.length > prevMsgCountRef.current;
    const startedAsking = asking && !prevAskingRef.current;

    if (sameRepo && !messagesLoading && (addedMessage || startedAsking)) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }

    prevRepoIdRef.current = repoId;
    prevMsgCountRef.current = messages.length;
    prevAskingRef.current = asking;
  }, [selectedRepo?.repo_id, messages.length, asking, messagesLoading]);

  function handleThreadScroll(e) {
    const repoId = selectedRepo?.repo_id;
    if (repoId && scrollPositionsRef) {
      scrollPositionsRef.current[repoId] = e.currentTarget.scrollTop;
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || !selectedRepo || asking) return;
    setQuestion("");
    await onAsk(trimmed);
  }

  return (
    <main className="anim-snap-2 flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-ground)]">
      {/* Active Repo Header */}
      <header className="flex min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/70 px-3 lg:h-[52px] lg:min-h-0 lg:gap-3 lg:px-5">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onOpenSidebar}
              aria-label="Open repositories sidebar"
              className="lg:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.8} />
            </Button>
          )}
          <h2
            className="truncate font-mono text-[14px] font-semibold text-[var(--rf-text)]"
            title={
              selectedRepo
                ? `${selectedRepo.owner}/${selectedRepo.name}`
                : "Select a repository"
            }
          >
            {selectedRepo ? selectedRepo.name : "RepoFetch"}
          </h2>
          {selectedRepo && (
            <span className="hidden rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-1.5 py-0.5 font-mono text-xs tabular-nums text-[var(--rf-text-subtle)] sm:inline">
              {selectedRepo.chunk_count} chunks
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {onSwitchToDocs && (
            <Button
              variant="outline"
              size="sm"
              onClick={onSwitchToDocs}
              className="lg:hidden"
            >
              Docs
            </Button>
          )}
          {onToggleTheme && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onToggleTheme}
              title={isDark ? "Switch to light theme" : "Switch to dark theme"}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            >
              {isDark ? (
                <Sun className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
              ) : (
                <Moon className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
              )}
            </Button>
          )}

          {selectedRepo && messages.length > 0 && onClearChat && !confirmClear && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => setConfirmClear(true)}
              title="Clear chat history"
              aria-label="Clear chat history"
            >
              <Trash2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
            </Button>
          )}

          {onToggleCodePanel && (
            <Button
              variant="outline"
              size="sm"
              onClick={onToggleCodePanel}
              aria-label={codePanelOpen ? "Hide code panel" : "Show code panel"}
              className={cn(
                "min-w-11 lg:min-w-0",
                hasActiveChunk && !codePanelOpen && "border-[var(--rf-cite-border)] text-[var(--rf-cite)]",
                codePanelOpen && "lg:hidden"
              )}
            >
              <Code2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
              <span className="hidden sm:inline">Code</span>
            </Button>
          )}

          {selectedRepo && (
            <a
              href={selectedRepo.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open repository on GitHub"
              title={`Open ${selectedRepo.owner}/${selectedRepo.name} on GitHub`}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3 font-mono text-xs text-[var(--rf-text-muted)] transition-[background-color,border-color,color,transform] duration-100 active:scale-[0.98] hover:border-[var(--rf-hairline-strong)] hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:h-7 lg:min-h-0 lg:min-w-0 lg:px-2.5"
            >
              <span className="hidden sm:inline">GitHub</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--rf-primary)]" strokeWidth={2} />
            </a>
          )}
        </div>
      </header>

      {/* Clear Chat Confirmation Bar */}
      {confirmClear && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-4 py-2 font-mono text-xs text-[var(--rf-danger-text)] lg:px-5"
          role="alertdialog"
          aria-label="Confirm clearing chat history"
        >
          <span>Clear all messages in this chat?</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmClear(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setConfirmClear(false);
                onClearChat?.();
              }}
            >
              Clear chat
            </Button>
          </div>
        </div>
      )}

      {/* Active File Indicator Strip */}
      {activeChunk && (
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-cite-border)] bg-[var(--rf-cite-bg-active)] px-4 py-1.5 font-mono text-xs lg:px-5"
          role="status"
          aria-live="polite"
        >
          <div className="flex min-w-0 items-center gap-2">
            {activeCitationNumber != null ? (
              <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-[var(--rf-cite)] px-1 text-xs font-semibold leading-none tabular-nums text-[var(--rf-on-cite)]">
                {activeCitationNumber}
              </span>
            ) : (
              <FileCode2
                className="h-3.5 w-3.5 shrink-0 text-[var(--rf-cite)]"
                strokeWidth={2}
                aria-hidden="true"
              />
            )}
            <span className="shrink-0 font-semibold text-[var(--rf-cite)]">
              Viewing
            </span>
            <span
              className="truncate font-medium text-[var(--rf-text)]"
              title={activeChunk.file_path}
            >
              {activeChunk.file_path}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="tabular-nums font-semibold text-[var(--rf-cite)]">
              L{activeChunk.start_line}–L{activeChunk.end_line}
            </span>
            {onToggleCodePanel && !codePanelOpen && (
              <button
                type="button"
                onClick={onToggleCodePanel}
                className="min-h-11 rounded border border-[var(--rf-cite-border-strong)] bg-[var(--rf-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--rf-cite)] cursor-pointer hover:bg-[var(--rf-cite)] hover:text-[var(--rf-on-cite)] lg:min-h-0 lg:px-1.5"
              >
                Show
              </button>
            )}
          </div>
        </div>
      )}

      {/* Backend Connection / Wake-up Retry Banner */}
      {connectionError && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-4 py-2 font-mono text-xs text-[var(--rf-danger-text)] lg:px-5"
          role="alert"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} />
            <span>{connectionError}</span>
          </span>
          {onRetryConnection && (
            <Button variant="outline" size="sm" onClick={onRetryConnection}>
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Retry</span>
            </Button>
          )}
        </div>
      )}

      {/* Conversation Thread */}
      <div
        ref={scrollContainerRef}
        onScroll={handleThreadScroll}
        className="rf-scroll @container flex-1 overflow-y-auto px-4 py-5 lg:px-6"
        aria-live="polite"
      >
        {!selectedRepo ? (
          <div className="mx-auto flex h-full max-w-lg flex-col items-center justify-center py-8 text-center">
            <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded border border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]">
              <Terminal className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <h3 className="font-mono text-base font-semibold text-[var(--rf-text)]">
              {hasRepos ? "Start a new chat" : "Welcome to RepoFetch"}
            </h3>
            <p className="mt-2 max-w-md text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
              {hasRepos
                ? "Select a repository from the sidebar to continue, or paste a public GitHub URL to index a new one."
                : "Your workspace is private and empty. Index any public GitHub repository to ask grounded questions with exact line citations."}
            </p>
            <div className="mt-6 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-3">
              {[
                { step: "01", title: "Paste a URL", desc: "Public GitHub repo in any language" },
                { step: "02", title: "Ask anything", desc: "Structured answers from indexed code" },
                { step: "03", title: "Inspect lines", desc: "Click citation chips to open the source" },
              ].map((item) => (
                <div
                  key={item.step}
                  data-index-card-anchor={item.step === "01" ? "true" : undefined}
                  className={cn(
                    "rounded border bg-[var(--rf-surface)] p-3 shadow-[var(--rf-shadow-card)]",
                    item.step === "01"
                      ? "border-[var(--rf-primary-border)]"
                      : "border-[var(--rf-hairline)]"
                  )}
                >
                  <div className="font-mono text-xs font-semibold text-[var(--rf-primary)]">
                    {item.step}
                  </div>
                  <div className="mt-1 font-mono text-xs font-medium text-[var(--rf-text)]">
                    {item.title}
                  </div>
                  <div className="mt-0.5 text-xs leading-relaxed text-[var(--rf-text-subtle)]">
                    {item.desc}
                  </div>
                </div>
              ))}
            </div>
            {onOpenSidebar && (
              <Button className="mt-6 lg:hidden" onClick={onOpenSidebar}>
                Add your first repo
              </Button>
            )}
          </div>
        ) : messagesLoading ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 py-4" role="status" aria-label="Loading chat history">
            <Skeleton className="ml-auto h-9 w-56" />
            <Skeleton className="h-3.5 w-[88%]" />
            <Skeleton className="h-3.5 w-[72%]" />
            <Skeleton className="h-3.5 w-[60%]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center py-8 text-center">
            <h3 className="font-mono text-base font-semibold text-[var(--rf-text)]">
              <span className="text-[var(--rf-primary)]">$</span> query {selectedRepo.name}
            </h3>
            <p className="mt-2 max-w-md text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
              Answers are structured with clear bullets and cite exact lines from indexed code.
            </p>

            <div className="mt-6 grid w-full gap-2">
              {getSampleQuestions(selectedRepo).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onAsk(sample)}
                  disabled={asking}
                  className="group flex min-h-11 items-center justify-between gap-3 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3.5 py-2.5 text-left font-mono text-xs text-[var(--rf-text-muted)] transition-[background-color,border-color,color,transform] duration-100 active:scale-[0.99] cursor-pointer hover:border-[var(--rf-primary-border)] hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] disabled:opacity-50"
                >
                  <span className="truncate sm:whitespace-normal">
                    <span className="mr-2 text-[var(--rf-primary)]">&gt;</span>
                    {sample}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--rf-text-subtle)] transition-colors duration-100 group-hover:text-[var(--rf-primary)]" strokeWidth={1.8} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-5 pb-2">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3.5 py-2.5 text-[14px] text-[var(--rf-text)] shadow-[var(--rf-shadow-card)] break-words">
                    <span className="mr-2 font-mono text-xs text-[var(--rf-primary)]">&gt;</span>
                    {msg.text}
                  </div>
                </div>
              ) : (
                <AssistantMessage
                  key={msg.id}
                  msg={msg}
                  activeChunkId={activeChunkId}
                  activeFilePath={activeFilePath}
                  onOpenCitation={onOpenCitation}
                />
              )
            )}

            {asking && (
              <div
                className="space-y-2.5 py-1"
                role="status"
                aria-label="Generating answer"
              >
                <p className="font-mono text-xs text-[var(--rf-primary)]">
                  &gt; searching indexed chunks...
                </p>
                <div className="space-y-2">
                  <Skeleton className="h-3 w-[90%]" />
                  <Skeleton className="h-3 w-[76%]" />
                  <Skeleton className="h-3 w-[58%]" />
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Bottom Composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/60 p-3.5"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3 py-1.5 transition-[border-color] duration-100 focus-within:border-[var(--rf-primary)]">
          <span
            aria-hidden="true"
            className="select-none font-mono text-[12px] text-[var(--rf-primary)]"
          >
            &gt;_
          </span>
          <label htmlFor={inputId} className="sr-only">
            Ask a question about the selected repository
          </label>
          <input
            id={inputId}
            type="text"
            placeholder={
              selectedRepo ? "Ask about this repo" : "Select a repository first"
            }
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={!selectedRepo || asking}
            required
            className="min-h-11 min-w-0 flex-1 bg-transparent font-mono text-[14px] text-[var(--rf-text)] placeholder:text-[var(--rf-text-subtle)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 lg:h-7 lg:min-h-0"
          />
          <kbd className="hidden rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] px-1.5 py-0.5 font-mono text-xs text-[var(--rf-text-subtle)] sm:inline">
            ↵
          </kbd>
          <Button
            type="submit"
            size="sm"
            disabled={!selectedRepo || asking || !question.trim()}
            aria-label="Send question"
            className="px-2.5"
          >
            Send
          </Button>
        </div>
      </form>
    </main>
  );
}
