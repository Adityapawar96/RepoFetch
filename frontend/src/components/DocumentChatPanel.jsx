import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  Check,
  Copy,
  Download,
  Menu,
  MoreHorizontal,
  PanelRight,
  Plus,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import UserMessage from "@/components/UserMessage";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  downloadMarkdown,
  exportDocumentChatMarkdown,
  getDocumentExportFilename,
} from "@/lib/exportChat";
import { formatCopyText } from "@/lib/formatCopyText";
import { MenuPopover } from "@/components/ui/menu-popover";
import { Spinner } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { PixelLoader } from "@/components/ui/xevrion-pixel-loader";
import { useBackToClose } from "@/lib/useBackToClose";
import { useDelayedVisible } from "@/lib/useDelayedVisible";
import { cn } from "@/lib/utils";

function renderDocInline(text, keyPrefix) {
  const tokens = (text || "").split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[unclear\])/gi);
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.toLowerCase() === "[unclear]") {
      return (
        <mark
          key={key}
          className="rounded-[5px] bg-[var(--rf-warning-bg)] px-1 font-mono text-[12px] font-medium text-[var(--rf-warning-text)]"
        >
          {tok}
        </mark>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      const inner = tok.slice(1, -1);
      if (inner.trim().toLowerCase() === "[unclear]") {
        return (
          <mark
            key={key}
            className="rounded-[5px] bg-[var(--rf-warning-bg)] px-1 font-mono text-[12px] font-medium not-italic text-[var(--rf-warning-text)]"
          >
            {inner.trim()}
          </mark>
        );
      }
      return (
        <code
          key={key}
          className="rounded-[var(--rf-radius-chip)] bg-[color-mix(in_srgb,var(--rf-text)_6%,transparent)] px-1.5 py-0.5 font-mono text-[0.86em] text-[var(--rf-text)]"
        >
          {inner}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={key} className="font-semibold text-[var(--rf-text)]">
          {renderDocInline(tok.slice(2, -2), `${key}-b`)}
        </strong>
      );
    }
    if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      return (
        <em key={key} className="italic">
          {renderDocInline(tok.slice(1, -1), `${key}-i`)}
        </em>
      );
    }
    return <span key={key}>{tok}</span>;
  });
}

function parseDocPageList(pageSpec) {
  // Supports: "17", "17-18", "17–18", "17, 18", "17-19, 22"
  const pages = [];
  const seen = new Set();
  for (const part of pageSpec.split(/\s*,\s*/)) {
    const range = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      const lo = Math.min(start, end);
      const hi = Math.min(Math.max(start, end), lo + 100);
      for (let p = lo; p <= hi; p += 1) {
        if (!seen.has(p)) {
          seen.add(p);
          pages.push(p);
        }
      }
    } else if (/^\d+$/.test(part.trim())) {
      const p = Number(part.trim());
      if (!seen.has(p)) {
        seen.add(p);
        pages.push(p);
      }
    }
  }
  return pages;
}

function normalizeDocName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

const DOC_SEG_RE = /^\s*([^;\[\]\n]+?),\s*(?:pp?\.?|pages?)\s*(\d+(?:\s*(?:[-–]|,)\s*\d+)*)\s*$/i;

function parseDocCitationSegments(bracketBody) {
  // Supports single `[File.pdf, p. 2]` and `;`-combined `[A.pdf, p. 1-2; B.jpg, p. 1]`.
  const parts = String(bracketBody || "").split(";");
  const segments = [];
  for (const part of parts) {
    const m = part.match(DOC_SEG_RE);
    if (!m) return null;
    segments.push(`${m[1].trim()}, p. ${m[2].trim()}`);
  }
  return segments.length > 0 ? segments : null;
}

function findDocCitations(rawRef, citations) {
  // Supports:
  //  - "Filename.pdf, p. 2" / "page 2"
  //  - "Chapter 2 Intero Chat  GPT.pdf" matched against "Chapter 2 Intero Chat GPT.pdf" (whitespace-collapsed)
  //  - "Chapter 2.pdf, pp. 17-18" / "pp. 17–18" / "pages 17-18" / "pp. 17, 18"
  const m = rawRef.match(/^(.+?),\s*(?:pp?\.?|pages?)\s*(\d+(?:\s*(?:[-–]|,)\s*\d+)*)$/i);
  if (!m) return [];
  const targetName = normalizeDocName(m[1]);
  const pageNums = parseDocPageList(m[2]);
  if (pageNums.length === 0) return [];

  const matches = [];
  const seenIdx = new Set();

  for (const p of pageNums) {
    for (let i = 0; i < citations.length; i += 1) {
      if (seenIdx.has(i)) continue;
      const c = citations[i];
      if (normalizeDocName(c.filename) === targetName && Number(c.page_number) === p) {
        seenIdx.add(i);
        matches.push({ citation: c, number: i + 1 });
      }
    }
  }

  // Fallback: if exact page wasn't in citations array (e.g. capped full summary) but filename matches, return the first citation for that file.
  if (matches.length === 0) {
    for (let i = 0; i < citations.length; i += 1) {
      const c = citations[i];
      if (normalizeDocName(c.filename) === targetName) {
        matches.push({ citation: c, number: i + 1 });
        break;
      }
    }
  }

  return matches;
}

const DOC_BRACKET_SPLIT_RE = /(\[[^\[\]\n]+\])/g;

function renderWithDocCitations(text, citations, activeDocPage, onOpenCitation, keyPrefix, onPulse) {
  if (!citations || citations.length === 0) return renderDocInline(text, keyPrefix);

  const parts = (text || "").split(DOC_BRACKET_SPLIT_RE);
  // Merge consecutive non-citation text (including `[unclear]`) so inline `*italic*`/`**bold**` spans stay intact.
  const merged = [];
  for (const part of parts) {
    if (!part) continue;
    let matchedEntries = null;
    if (part.startsWith("[") && part.endsWith("]")) {
      const segments = parseDocCitationSegments(part.slice(1, -1));
      if (segments) {
        const entries = [];
        const seenKeys = new Set();
        for (const seg of segments) {
          for (const entry of findDocCitations(seg, citations)) {
            const dedupeKey = `${entry.citation.doc_id}:${entry.citation.page_number}`;
            if (!seenKeys.has(dedupeKey)) {
              seenKeys.add(dedupeKey);
              entries.push(entry);
            }
          }
        }
        if (entries.length > 0) {
          matchedEntries = entries;
        }
      }
    }
    if (matchedEntries) {
      merged.push({ type: "cite", entries: matchedEntries });
    } else if (merged.length > 0 && merged[merged.length - 1].type === "text") {
      merged[merged.length - 1].value += part;
    } else {
      merged.push({ type: "text", value: part });
    }
  }

  return merged.map((node, idx) => {
    if (node.type === "text") {
      return <span key={`${keyPrefix}-t-${idx}`}>{renderDocInline(node.value, `${keyPrefix}-t-${idx}`)}</span>;
    }

    const nextNode = merged[idx + 1];
    const followedByPunct =
      nextNode?.type === "text" && /^[.,;:!?)]/.test(nextNode.value);

    return (
      <span key={`${keyPrefix}-cg-${idx}`}>
        {node.entries.map(({ citation, number }, eIdx) => {
          const isActive =
            activeDocPage?.doc_id === citation.doc_id &&
            activeDocPage?.page_number === citation.page_number;
          const isLastInGroup = eIdx === node.entries.length - 1;

          return (
            <button
              key={`${keyPrefix}-c-${idx}-${eIdx}`}
              type="button"
              aria-pressed={isActive}
              data-state={isActive ? "active" : "idle"}
              aria-label={`${isActive ? "Currently viewing citation" : "View citation"} ${number}: ${citation.filename} page ${citation.page_number}`}
              onClick={(e) => {
                onPulse?.();
                onOpenCitation(citation, number, e.currentTarget);
              }}
              title={`${citation.filename}, page ${citation.page_number}`}
              className={cn(
                "rf-pressable rf-pressable-chip rf-keycap relative inline-flex h-[21px] min-w-[22px] align-middle items-center justify-center rounded-[var(--rf-radius-chip)] border px-1 font-mono text-[12px] font-medium leading-none tabular-nums cursor-pointer after:absolute after:-inset-3 after:content-[''] lg:after:-inset-x-[5px] lg:after:-inset-y-1.5",
                isLastInGroup && followedByPunct ? "ml-1.5 mr-0.5" : "mx-1.5",
                isActive
                  ? "border-[var(--rf-cite)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)]"
                  : "border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] text-[var(--rf-text)] hover:border-[var(--rf-cite)] hover:text-[var(--rf-cite)]"
              )}
            >
              {number}
            </button>
          );
        })}
      </span>
    );
  });
}

function DocumentStructuredAnswer({ text, citations, activeDocPage, onOpenCitation, onPulse }) {
  const blocks = useMemo(() => {
    const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i += 1;
        continue;
      }
      const h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        out.push({ type: "h", content: h[2].trim() });
        i += 1;
        continue;
      }
      if (/^\s*\|.+\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])) {
        const splitRow = (r) =>
          r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
        const header = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
          rows.push(splitRow(lines[i]));
          i += 1;
        }
        out.push({ type: "table", header, rows });
        continue;
      }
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
        out.push({ type: "ul", items });
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
          i += 1;
        }
        out.push({ type: "ol", items });
        continue;
      }
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^#{1,4}\s+/.test(lines[i]) &&
        !/^\s*[-*•]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !/^\s*\|.+\|\s*$/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i += 1;
      }
      out.push({ type: "p", content: pLines.join(" ") });
    }
    return out;
  }, [text]);

  return (
    <div className="space-y-4 text-[15.5px] leading-[1.65] text-[var(--rf-text)]">
      {blocks.map((b, idx) => {
        if (b.type === "h") {
          return (
            <h4 key={idx} className="pt-1 text-[16px] font-semibold text-[var(--rf-text)]">
              {renderWithDocCitations(b.content, citations, activeDocPage, onOpenCitation, `dh-${idx}`, onPulse)}
            </h4>
          );
        }
        if (b.type === "table") {
          return (
            <div key={idx} className="rf-scroll overflow-x-auto rounded-[var(--rf-radius-card)] border border-[var(--rf-hairline)]">
              <table className="w-full border-collapse text-left text-[14px]">
                <thead className="bg-[var(--rf-surface-elevated)] font-medium text-[var(--rf-text)]">
                  <tr>
                    {b.header.map((cell, ci) => (
                      <th key={ci} className="border-b border-[var(--rf-hairline)] px-3 py-2">
                        {renderWithDocCitations(cell, citations, activeDocPage, onOpenCitation, `dth-${idx}-${ci}`, onPulse)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, ri) => (
                    <tr key={ri} className="border-b border-[var(--rf-hairline)] last:border-b-0">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-2 text-[var(--rf-text-muted)]">
                          {renderWithDocCitations(cell, citations, activeDocPage, onOpenCitation, `dtd-${idx}-${ri}-${ci}`, onPulse)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (b.type === "ul") {
          return (
            <ul key={idx} className="list-disc space-y-2 pl-5">
              {b.items.map((item, k) => (
                <li key={k} className="break-words pl-1">
                  {renderWithDocCitations(item, citations, activeDocPage, onOpenCitation, `dul-${idx}-${k}`, onPulse)}
                </li>
              ))}
            </ul>
          );
        }
        if (b.type === "ol") {
          return (
            <ol key={idx} className="list-decimal space-y-2 pl-5">
              {b.items.map((item, k) => (
                <li key={k} className="break-words pl-1">
                  {renderWithDocCitations(item, citations, activeDocPage, onOpenCitation, `dol-${idx}-${k}`, onPulse)}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx} className="break-words">
            {renderWithDocCitations(b.content, citations, activeDocPage, onOpenCitation, `dp-${idx}`, onPulse)}
          </p>
        );
      })}
    </div>
  );
}

const DOC_STAGE_LABELS = {
  searching: "Reading selected documents…",
  reranking: "Ranking relevant passages…",
  summarizing: "Summarizing pages…",
  writing: "Writing answer…",
};

const DocumentAssistantMessage = memo(function DocumentAssistantMessage({ msg, activeDocPage, onOpenCitation }) {
  const [copied, setCopied] = useState(false);
  const [pulseCount, setPulseCount] = useState(0);
  const citations = msg.citations || [];
  const isStreaming = Boolean(msg.streaming);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formatCopyText(msg.text || "", { kind: "doc" }));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  if (isStreaming && !msg.text) {
    const stageLabel = msg.stageLabel || DOC_STAGE_LABELS[msg.stage] || "Reading selected documents…";
    return (
      <article
        className="rf-fade-enter flex items-center gap-3 py-1 text-[14px] text-[var(--rf-text-muted)]"
        aria-label={stageLabel}
      >
        <PixelLoader size={3} label={stageLabel} />
        <span>{stageLabel}</span>
      </article>
    );
  }

  return (
    <article
      className={cn("rf-chat-msg space-y-3", pulseCount > 0 && "rf-answer-pulse rounded-[var(--rf-radius-row)]")}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && pulseCount > 0) setPulseCount(0);
      }}
    >
      {msg.found === false ? (
        <p className="text-[15.5px] leading-[1.65] text-[var(--rf-text-muted)]">{msg.text}</p>
      ) : (
        <div className="relative">
          <DocumentStructuredAnswer
            text={msg.text}
            citations={citations}
            activeDocPage={activeDocPage}
            onOpenCitation={onOpenCitation}
            onPulse={() => setPulseCount((n) => n + 1)}
          />
          {isStreaming && <span aria-hidden="true" className="rf-stream-caret mt-1" />}
        </div>
      )}

      {msg.stopped && (
        <p className="text-[12px] text-[var(--rf-text-muted)]">Stopped generating.</p>
      )}

      {!isStreaming && (
      <div className="-ml-3 flex items-center gap-1 lg:-ml-2">
        <button
          type="button"
          onClick={handleCopy}
          title={copied ? "Copied" : "Copy answer"}
          aria-label={copied ? "Copied answer" : "Copy answer"}
          className="rf-pressable inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
        >
          {copied ? (
            <Check key="check" className="rf-icon-swap h-4 w-4 text-[var(--rf-primary)]" strokeWidth={2} />
          ) : (
            <Copy key="copy" className="rf-icon-swap h-4 w-4" strokeWidth={1.7} />
          )}
        </button>
      </div>
      )}
    </article>
  );
});

const DocComposer = memo(function DocComposer({
  activeScopeCount,
  asking,
  uploading,
  stoppedNotice,
  restoredQuestion,
  onAsk,
  onStopAsking,
  onUploadFiles,
  attachInputRef,
}) {
  const [question, setQuestion] = useState("");
  const inputId = useId();

  useEffect(() => {
    if (restoredQuestion?.seq && restoredQuestion.text) {
      setQuestion((prev) => (prev.trim() ? prev : restoredQuestion.text));
    }
  }, [restoredQuestion?.seq, restoredQuestion?.text]);

  async function submitQuestion() {
    const trimmed = question.trim();
    if (!trimmed || activeScopeCount === 0 || asking) return;
    setQuestion("");
    await onAsk?.(trimmed);
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitQuestion();
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submitQuestion();
      }}
      className="rf-pb-safe shrink-0 px-4 pt-2"
    >
      {stoppedNotice && (
        <p
          role="status"
          aria-live="polite"
          className="mx-auto mb-2 max-w-[66ch] rounded-[var(--rf-radius-row)] border border-[var(--rf-warning)]/35 bg-[var(--rf-warning-bg)] px-3 py-1.5 text-[12px] text-[var(--rf-warning-text)]"
        >
          {stoppedNotice}
        </p>
      )}
      <div className="mx-auto flex max-w-[66ch] items-end gap-2 rounded-[var(--rf-radius-composer)] border border-[var(--rf-hairline)] bg-[var(--rf-surface)] py-2 pr-2 pl-2 shadow-[var(--rf-shadow-composer)] transition-[border-color] focus-within:border-[var(--rf-primary)]">
        {onUploadFiles && (
          <>
            <input
              ref={attachInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.png,.jpg,.jpeg,.txt"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const arr = Array.from(e.target.files || []);
                if (arr.length > 0) onUploadFiles(arr);
                if (attachInputRef.current) attachInputRef.current.value = "";
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => attachInputRef.current?.click()}
              aria-label="Add documents"
              title="Add documents"
              className="rf-pressable inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] disabled:opacity-40 lg:h-8 lg:w-8"
            >
              {uploading ? (
                <Spinner size={14} label="Uploading" />
              ) : (
                <Plus className="h-4.5 w-4.5" strokeWidth={1.9} />
              )}
            </button>
          </>
        )}
        <label htmlFor={inputId} className="sr-only">
          Ask a question about your selected documents
        </label>
        <textarea
          id={inputId}
          rows={1}
          maxLength={1000}
          placeholder={activeScopeCount > 0 ? "Ask in English, Hindi, or Marathi..." : "Upload a document first"}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={activeScopeCount === 0 || asking}
          required
          className="rf-scroll rf-composer-input min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[15px] leading-snug text-[var(--rf-text)] placeholder:text-[var(--rf-text-muted)] focus:outline-none disabled:opacity-50 lg:min-h-8 lg:py-1.5"
        />
        {question.length >= 800 && (
          <span className="shrink-0 self-center text-[12px] tabular-nums text-[var(--rf-text-muted)]" aria-live="polite">
            {question.length}/1000
          </span>
        )}
        {asking && onStopAsking ? (
          <button
            type="button"
            onClick={onStopAsking}
            aria-label="Stop generating"
            title="Stop generating"
            className="rf-pressable rf-pressable-chip inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface-hover)] text-[var(--rf-text)] hover:border-[var(--rf-danger)] hover:bg-[var(--rf-danger-bg)] hover:text-[var(--rf-danger-text)] lg:h-8 lg:w-8"
          >
            <Square className="h-3 w-3 fill-current" strokeWidth={2} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={activeScopeCount === 0 || asking || !question.trim()}
            aria-label="Send question"
            title="Send"
            className="rf-pressable rf-pressable-chip inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--rf-primary)] text-[var(--rf-on-primary)] hover:bg-[var(--rf-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40 lg:h-8 lg:w-8"
          >
            <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
          </button>
        )}
      </div>
    </form>
  );
});

export default function DocumentChatPanel({
  documents = [],
  selectedDocIds = [],
  messages = [],
  messagesLoading = false,
  asking = false,
  usage = null,
  activeDocPage = null,
  onAsk,
  onStopAsking = null,
  restoredQuestion = null,
  stoppedNotice = "",
  onClearChat,
  onOpenCitation,
  onOpenSidebar,
  onToggleViewer,
  onUploadFiles = null,
  uploading = false,
  viewerOpen = false,
  scrollPositionsRef = null,
  scrollToBottomTrigger = 0,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useBackToClose(menuOpen, () => setMenuOpen(false));
  const menuRef = useRef(null);
  const attachInputRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const endRef = useRef(null);
  const prevLenRef = useRef(messages.length);
  const prevAskingRef = useRef(asking);
  const showMessagesSkeleton = useDelayedVisible(messagesLoading, 300);

  const readyDocs = documents.filter((d) => d.status === "ready");
  const activeScopeCount =
    selectedDocIds.length > 0
      ? selectedDocIds.filter((id) => readyDocs.some((d) => d.doc_id === id)).length
      : readyDocs.length;
  const dailyLimitReached = Boolean(
    usage && usage.questions_limit > 0 && usage.questions_asked >= usage.questions_limit
  );
  const userActionDisabled = asking || dailyLimitReached || activeScopeCount === 0;
  const userActionReason = dailyLimitReached
    ? `Daily question limit reached (${usage.questions_asked}/${usage.questions_limit})`
    : activeScopeCount === 0
    ? "Select or upload a ready document first"
    : asking
    ? "Wait for the current answer"
    : "";

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !scrollPositionsRef) return;
    const saved = scrollPositionsRef.current.__docs__;
    if (typeof saved === "number") el.scrollTop = saved;
  }, [messagesLoading, scrollPositionsRef]);

  // Scroll to bottom when switching from Repos -> Documents
  useEffect(() => {
    if (!scrollToBottomTrigger || messagesLoading) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [scrollToBottomTrigger, messagesLoading]);

  const stickToBottomRef = useRef(true);
  const streamingMsg = messages.find((m) => m.streaming);
  const streamingTextLen = streamingMsg?.text?.length ?? 0;

  useEffect(() => {
    if (!messagesLoading && (messages.length > prevLenRef.current || (asking && !prevAskingRef.current))) {
      stickToBottomRef.current = true;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const scrollEl = scrollContainerRef.current;
      requestAnimationFrame(() => {
        if (scrollEl) {
          scrollEl.scrollTo({
            top: scrollEl.scrollHeight,
            behavior: reduce ? "auto" : "smooth",
          });
        } else {
          endRef.current?.scrollIntoView({
            behavior: reduce ? "auto" : "smooth",
            block: "end",
          });
        }
      });
    }
    prevLenRef.current = messages.length;
    prevAskingRef.current = asking;
  }, [messages.length, asking, messagesLoading]);

  useEffect(() => {
    if (!streamingTextLen || !stickToBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [streamingTextLen]);

  const samples = [
    "Summarise this document",
    "What are the main dates, numbers, or tables?",
    "या दस्तऐवजातील मुख्य माहिती थोडक्यात सांगा",
  ];

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-surface)]">
      {/* Unified header seam matching DocumentViewer */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-hairline)] pl-4 pr-3">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label="Open documents sidebar"
              className="rf-pressable inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:hidden"
            >
              <Menu className="h-4.5 w-4.5" strokeWidth={1.8} />
            </button>
          )}
          <h1 className="truncate text-[15px] font-medium text-[var(--rf-text)]">Documents</h1>
          {activeScopeCount > 0 && (
            <span className="hidden text-[13px] tabular-nums text-[var(--rf-text-muted)] sm:inline">
              · {selectedDocIds.length > 0 ? `${activeScopeCount} selected` : `All ${activeScopeCount}`}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Document chat options"
                title="Options"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
              >
                <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
              </button>

              <MenuPopover
                open={menuOpen}
                origin="top-right"
                className="absolute top-full right-0 z-40 mt-1 w-44"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    const scopeLabel =
                      selectedDocIds.length > 0
                        ? `${activeScopeCount} selected`
                        : `All ${activeScopeCount}`;
                    const md = exportDocumentChatMarkdown(messages, { scopeLabel });
                    downloadMarkdown(getDocumentExportFilename(), md);
                  }}
                  className="rf-pressable flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] px-2.5 text-[13px] font-medium text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)] lg:min-h-8"
                >
                  <Download className="h-4 w-4 text-[var(--rf-text-muted)]" strokeWidth={1.8} />
                  <span>Export Markdown</span>
                </button>
                {onClearChat && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmClear(true);
                    }}
                    className="rf-pressable flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] px-2.5 text-[13px] font-medium text-[var(--rf-danger-text)] hover:bg-[var(--rf-danger-bg)] lg:min-h-8"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                    <span>Clear chat</span>
                  </button>
                )}
              </MenuPopover>
            </div>
          )}

          {onToggleViewer && !viewerOpen && (
            <button
              type="button"
              onClick={onToggleViewer}
              aria-label="Show page viewer"
              title="Show page viewer"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              <PanelRight className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      {/* Thread */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (scrollPositionsRef) scrollPositionsRef.current.__docs__ = el.scrollTop;
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="rf-scroll flex-1 overflow-y-auto px-5 py-6"
        aria-live="polite"
      >
        {messagesLoading ? (
          showMessagesSkeleton ? (
            <div className="rf-fade-enter mx-auto flex max-w-[66ch] flex-col gap-4 py-4" role="status" aria-label="Loading document chat">
              <Skeleton className="ml-auto h-10 w-56 rounded-[var(--rf-radius-bubble)]" />
              <Skeleton className="h-4 w-[85%]" />
              <Skeleton className="h-4 w-[65%]" />
            </div>
          ) : null
        ) : messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-[600px] flex-col items-center justify-center py-8 text-center">
            <h2 className="text-[22px] font-semibold tracking-tight text-[var(--rf-text)]">
              Ask your documents
            </h2>
            <p className="mt-2 max-w-[44ch] text-balance text-[15px] text-[var(--rf-text-muted)]">
              Grounded answers in English, Hindi, or Marathi with clickable page citations.
            </p>
            {activeScopeCount > 0 ? (
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {samples.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={asking}
                    onClick={() => onAsk?.(s)}
                    className="rf-pressable min-h-11 cursor-pointer rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3.5 py-2 text-[13px] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)] disabled:opacity-50 lg:min-h-9"
                  >
                    {s}
                  </button>
                ))}
              </div>
            ) : (
              onUploadFiles && (
                <Button
                  variant="outline"
                  disabled={uploading}
                  loading={uploading}
                  onClick={() => attachInputRef.current?.click()}
                  className="mt-6"
                >
                  <Upload className="h-4 w-4" strokeWidth={1.8} />
                  <span>Upload documents</span>
                </Button>
              )
            )}
          </div>
        ) : (
          <div className="mx-auto flex max-w-[66ch] flex-col gap-7 pb-4">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <UserMessage
                  key={msg.id}
                  msg={msg}
                  onAsk={onAsk}
                  disabled={userActionDisabled}
                  disabledReason={userActionReason}
                />
              ) : msg.isError ? (
                <article
                  key={msg.id}
                  data-state="error"
                  className="rf-error-shake flex items-start gap-2.5 rounded-[var(--rf-radius-btn)] border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-4 py-3 text-[14px] text-[var(--rf-danger-text)]"
                  role="alert"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]" />
                  <span>{msg.text}</span>
                </article>
              ) : (
                <DocumentAssistantMessage
                  key={msg.id}
                  msg={msg}
                  activeDocPage={activeDocPage}
                  onOpenCitation={onOpenCitation}
                />
              )
            )}

            {asking && !streamingMsg && (
              <div
                className="rf-fade-enter flex items-center gap-3 py-1 text-[14px] text-[var(--rf-text-muted)]"
                aria-label="Generating answer"
              >
                <PixelLoader size={3} label="Reading selected documents" />
                <span>Reading selected documents…</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Composer with + upload icon on the left (isolated to avoid re-rendering chat on keystrokes) */}
      <DocComposer
        activeScopeCount={activeScopeCount}
        asking={asking}
        uploading={uploading}
        stoppedNotice={stoppedNotice}
        restoredQuestion={restoredQuestion}
        onAsk={onAsk}
        onStopAsking={onStopAsking}
        onUploadFiles={onUploadFiles}
        attachInputRef={attachInputRef}
      />

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear document chat?"
        description="This permanently removes all messages in your document chat."
        confirmLabel="Clear chat"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => onClearChat?.()}
      />
    </main>
  );
}
