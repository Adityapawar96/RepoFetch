import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Info,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function renderDocInline(text, keyPrefix) {
  const tokens = (text || "").split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[unclear\])/gi);
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.toLowerCase() === "[unclear]") {
      return (
        <mark
          key={key}
          className="rounded border border-[var(--rf-warning)]/40 bg-[var(--rf-warning-bg)] px-1 font-mono text-xs font-semibold text-[var(--rf-warning-text)]"
        >
          {tok}
        </mark>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={key}
          className="rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface-elevated)] px-1.5 py-0.5 font-mono text-xs text-[var(--rf-text)]"
        >
          {tok.slice(1, -1)}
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
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <span key={key}>{tok}</span>;
  });
}

function findDocCitation(rawRef, citations) {
  // Expected format: "Filename.pdf, p. 2" or "Filename.pdf, page 2"
  const m = rawRef.match(/^(.+?),\s*(?:p\.?|page)\s*(\d+)$/i);
  if (!m) return null;
  const targetName = m[1].trim().toLowerCase();
  const targetPage = Number(m[2]);

  for (let i = 0; i < citations.length; i += 1) {
    const c = citations[i];
    if (
      (c.filename || "").trim().toLowerCase() === targetName &&
      Number(c.page_number) === targetPage
    ) {
      return { citation: c, number: i + 1 };
    }
  }
  return null;
}

function renderWithDocCitations(text, citations, activeDocPage, onOpenCitation, keyPrefix) {
  if (!citations || citations.length === 0) {
    return renderDocInline(text, keyPrefix);
  }
  const parts = (text || "").split(/(\[[^\[\]]+,\s*(?:p\.?|page)\s*\d+\])/gi);
  return parts.map((part, idx) => {
    const m = part.match(/^\[([^\[\]]+,\s*(?:p\.?|page)\s*\d+)\]$/i);
    if (!m) return <span key={`${keyPrefix}-t-${idx}`}>{renderDocInline(part, `${keyPrefix}-t-${idx}`)}</span>;
    const entry = findDocCitation(m[1], citations);
    if (!entry) return <span key={`${keyPrefix}-u-${idx}`}>{part}</span>;
    const { citation, number } = entry;
    const isActive =
      activeDocPage?.doc_id === citation.doc_id &&
      activeDocPage?.page_number === citation.page_number;

    return (
      <button
        key={`${keyPrefix}-c-${idx}`}
        type="button"
        aria-pressed={isActive}
        onClick={() => onOpenCitation(citation, number)}
        title={`${citation.filename}, page ${citation.page_number}`}
        className={cn(
          "relative ml-1 mr-1 inline-flex h-[20px] min-w-[20px] align-middle items-center justify-center rounded border px-1 font-mono text-xs font-semibold leading-none tabular-nums cursor-pointer after:absolute after:-inset-3 after:content-[''] lg:after:hidden",
          isActive
            ? "border-[var(--rf-cite-border-strong)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)] shadow-[0_0_0_2px_var(--rf-cite-bg-active)]"
            : "border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] text-[var(--rf-text-muted)] hover:border-[var(--rf-cite-border-strong)] hover:text-[var(--rf-cite)]"
        )}
      >
        {number}
      </button>
    );
  });
}

function DocumentStructuredAnswer({ text, citations, activeDocPage, onOpenCitation }) {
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
      if (
        /^\s*\|.+\|\s*$/.test(line) &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])
      ) {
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
    <div className="space-y-3 text-[14px] leading-relaxed text-[var(--rf-text)]">
      {blocks.map((b, idx) => {
        if (b.type === "h") {
          return (
            <h4 key={idx} className="pt-1 text-[14px] font-semibold text-[var(--rf-text)]">
              {renderWithDocCitations(b.content, citations, activeDocPage, onOpenCitation, `dh-${idx}`)}
            </h4>
          );
        }
        if (b.type === "table") {
          return (
            <div key={idx} className="rf-scroll overflow-x-auto rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--rf-sidebar)] font-semibold text-[var(--rf-text)]">
                  <tr>
                    {b.header.map((cell, ci) => (
                      <th key={ci} className="border-b border-[var(--rf-hairline)] px-2.5 py-2">
                        {renderWithDocCitations(cell, citations, activeDocPage, onOpenCitation, `dth-${idx}-${ci}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, ri) => (
                    <tr key={ri} className="border-b border-[var(--rf-hairline)] last:border-b-0">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-2.5 py-2 text-[var(--rf-text-muted)]">
                          {renderWithDocCitations(cell, citations, activeDocPage, onOpenCitation, `dtd-${idx}-${ri}-${ci}`)}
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
            <ul key={idx} className="space-y-2 rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/60 p-3">
              {b.items.map((item, k) => (
                <li key={k} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                  <span aria-hidden="true" className="mt-2.5 h-1.5 w-1.5 shrink-0 bg-[var(--rf-primary)]" />
                  <span className="min-w-0 flex-1 break-words">
                    {renderWithDocCitations(item, citations, activeDocPage, onOpenCitation, `dul-${idx}-${k}`)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        if (b.type === "ol") {
          return (
            <ol key={idx} className="space-y-2 rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/60 p-3">
              {b.items.map((item, k) => (
                <li key={k} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                  <span className="mt-0.5 shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--rf-cite)]">
                    {String(k + 1).padStart(2, "0")}.
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {renderWithDocCitations(item, citations, activeDocPage, onOpenCitation, `dol-${idx}-${k}`)}
                  </span>
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx} className="break-words">
            {renderWithDocCitations(b.content, citations, activeDocPage, onOpenCitation, `dp-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

export default function DocumentChatPanel({
  documents = [],
  selectedDocIds = [],
  messages = [],
  messagesLoading = false,
  asking = false,
  activeDocPage = null,
  activeCitationNumber = null,
  onAsk,
  onClearChat,
  onOpenCitation,
  onOpenSidebar,
  onToggleViewer,
  viewerOpen = false,
  isDark = false,
  onToggleTheme,
  onSwitchToRepos,
  scrollPositionsRef = null,
}) {
  const [question, setQuestion] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const inputId = useId();
  const scrollContainerRef = useRef(null);
  const endRef = useRef(null);
  const prevLenRef = useRef(messages.length);
  const prevAskingRef = useRef(asking);

  const readyDocs = documents.filter((d) => d.status === "ready");
  const activeScopeCount =
    selectedDocIds.length > 0
      ? selectedDocIds.filter((id) => readyDocs.some((d) => d.doc_id === id)).length
      : readyDocs.length;

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !scrollPositionsRef) return;
    const saved = scrollPositionsRef.current.__docs__;
    if (typeof saved === "number") el.scrollTop = saved;
  }, [messagesLoading, scrollPositionsRef]);

  useEffect(() => {
    if (!messagesLoading && (messages.length > prevLenRef.current || (asking && !prevAskingRef.current))) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
    prevLenRef.current = messages.length;
    prevAskingRef.current = asking;
  }, [messages.length, asking, messagesLoading]);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || activeScopeCount === 0 || asking) return;
    setQuestion("");
    await onAsk?.(trimmed);
  }

  const samples = [
    "Summarise this document",
    "What are the main dates, numbers, or table values?",
    "या दस्तऐवजातील मुख्य माहिती थोडक्यात सांगा",
  ];

  return (
    <main className="anim-snap-2 flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-ground)]">
      {/* Header */}
      <header className="flex min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/70 px-3 lg:h-[52px] lg:min-h-0 lg:px-5">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar && (
            <Button variant="outline" size="icon-sm" onClick={onOpenSidebar} aria-label="Open documents sidebar" className="lg:hidden">
              <Menu className="h-4 w-4" strokeWidth={1.8} />
            </Button>
          )}
          <h2 className="truncate font-mono text-[14px] font-semibold text-[var(--rf-text)]">
            Documents
          </h2>
          <span className="hidden rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-1.5 py-0.5 font-mono text-xs tabular-nums text-[var(--rf-text-subtle)] sm:inline">
            {activeScopeCount === 0
              ? "No ready docs"
              : selectedDocIds.length > 0
              ? `${activeScopeCount} selected`
              : `All ${activeScopeCount} docs`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onSwitchToRepos && (
            <Button variant="outline" size="sm" onClick={onSwitchToRepos} className="lg:hidden">
              Repos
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
              {isDark ? <Sun className="h-4 w-4 lg:h-3.5 lg:w-3.5" /> : <Moon className="h-4 w-4 lg:h-3.5 lg:w-3.5" />}
            </Button>
          )}
          {messages.length > 0 && onClearChat && !confirmClear && (
            <Button variant="outline" size="icon-sm" onClick={() => setConfirmClear(true)} title="Clear document chat" aria-label="Clear document chat">
              <Trash2 className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
            </Button>
          )}
          {onToggleViewer && (
            <Button
              variant="outline"
              size="sm"
              onClick={onToggleViewer}
              className={cn(
                "min-w-11 lg:min-w-0",
                activeDocPage && !viewerOpen && "border-[var(--rf-cite-border)] text-[var(--rf-cite)]",
                viewerOpen && "lg:hidden"
              )}
            >
              <FileText className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
              <span className="hidden sm:inline">Page</span>
            </Button>
          )}
        </div>
      </header>

      {/* Clear Chat Confirmation Bar */}
      {confirmClear && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-4 py-2 font-mono text-xs text-[var(--rf-danger-text)]"
          role="alertdialog"
        >
          <span>Clear all document chat messages?</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmClear(false)}>Cancel</Button>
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

      {/* Active Page Strip */}
      {activeDocPage && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-cite-border)] bg-[var(--rf-cite-bg-active)] px-4 py-1.5 font-mono text-xs lg:px-5">
          <div className="flex min-w-0 items-center gap-2">
            {activeCitationNumber != null && (
              <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-[var(--rf-cite)] px-1 text-xs font-semibold leading-none tabular-nums text-[var(--rf-on-cite)]">
                {activeCitationNumber}
              </span>
            )}
            <span className="shrink-0 font-semibold text-[var(--rf-cite)]">Viewing</span>
            <span className="truncate font-medium text-[var(--rf-text)]">{activeDocPage.filename}</span>
          </div>
          <span className="shrink-0 font-semibold tabular-nums text-[var(--rf-cite)]">
            p. {activeDocPage.page_number}
          </span>
        </div>
      )}

      {/* Conversation Thread */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          if (scrollPositionsRef) scrollPositionsRef.current.__docs__ = e.currentTarget.scrollTop;
        }}
        className="rf-scroll @container flex-1 overflow-y-auto px-4 py-5 lg:px-6"
        aria-live="polite"
      >
        {messagesLoading ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 py-4">
            <Skeleton className="ml-auto h-9 w-56" />
            <Skeleton className="h-3.5 w-[85%]" />
            <Skeleton className="h-3.5 w-[65%]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center py-8 text-center">
            <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded border border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]">
              <FileText className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <h3 className="font-mono text-base font-semibold text-[var(--rf-text)]">
              Ask your private documents
            </h3>
            <p className="mt-2 max-w-md text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
              Upload PDFs, scans, phone photos, DOCX, or TXT files. Answers are grounded strictly in your selected documents with clickable page citations (English, Hindi &amp; Marathi).
            </p>
            {activeScopeCount > 0 ? (
              <div className="mt-6 grid w-full gap-2">
                {samples.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={asking}
                    onClick={() => onAsk?.(s)}
                    className="flex min-h-11 items-center justify-between gap-2 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3.5 py-2.5 text-left font-mono text-xs text-[var(--rf-text-muted)] cursor-pointer hover:border-[var(--rf-primary-border)] hover:text-[var(--rf-text)]"
                  >
                    <span>&gt; {s}</span>
                  </button>
                ))}
              </div>
            ) : (
              onOpenSidebar && (
                <Button className="mt-6 lg:hidden" onClick={onOpenSidebar}>
                  Upload documents
                </Button>
              )
            )}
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
              ) : msg.isError ? (
                <article
                  key={msg.id}
                  className="flex items-start gap-2.5 rounded border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-3.5 py-2.5 font-mono text-xs text-[var(--rf-danger-text)]"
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

            {asking && (
              <div className="space-y-2.5 py-1" role="status">
                <p className="font-mono text-xs text-[var(--rf-primary)]">
                  &gt; reading selected documents...
                </p>
                <Skeleton className="h-3 w-[88%]" />
                <Skeleton className="h-3 w-[70%]" />
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="shrink-0 border-t border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/60 p-3.5">
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3 py-1.5 focus-within:border-[var(--rf-primary)]">
          <label htmlFor={inputId} className="sr-only">
            Ask a question about your selected documents
          </label>
          <input
            id={inputId}
            type="text"
            placeholder={
              activeScopeCount > 0
                ? "Ask in English, Hindi, or Marathi..."
                : "Upload & wait for a document first"
            }
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={activeScopeCount === 0 || asking}
            required
            className="min-h-11 min-w-0 flex-1 bg-transparent font-mono text-[14px] text-[var(--rf-text)] placeholder:text-[var(--rf-text-subtle)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 lg:h-7 lg:min-h-0"
          />
          <Button type="submit" size="sm" disabled={activeScopeCount === 0 || asking || !question.trim()}>
            Send
          </Button>
        </div>
      </form>
    </main>
  );
}

function DocumentAssistantMessage({ msg, activeDocPage, onOpenCitation }) {
  const [copied, setCopied] = useState(false);
  const citations = msg.citations || [];

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(msg.text || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <article className="space-y-4">
      <div className="flex items-center gap-2 border-b border-[var(--rf-hairline)] pb-1.5">
        <span className="h-2 w-2 bg-[var(--rf-primary)]" aria-hidden="true" />
        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--rf-text)]">
          Answer
        </span>
        {citations.length > 0 && (
          <span className="font-mono text-xs tabular-nums text-[var(--rf-text-subtle)]">
            · {citations.length} page citation{citations.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {msg.found === false ? (
        <div className="flex items-start gap-2.5 rounded border border-[var(--rf-warning)]/30 bg-[var(--rf-warning-bg)] px-3.5 py-2.5 text-[14px] text-[var(--rf-warning-text)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-warning)]" />
          <div className="min-w-0 flex-1 break-words">{msg.text}</div>
        </div>
      ) : (
        <DocumentStructuredAnswer
          text={msg.text}
          citations={citations}
          activeDocPage={activeDocPage}
          onOpenCitation={onOpenCitation}
        />
      )}

      {citations.length > 0 && (
        <div className="grid grid-cols-1 gap-2 @[600px]:grid-cols-2" aria-label="Document page citations">
          {citations.map((c, idx) => {
            const num = idx + 1;
            const isSelected =
              activeDocPage?.doc_id === c.doc_id &&
              activeDocPage?.page_number === c.page_number;
            return (
              <button
                key={`${c.doc_id}-${c.page_number}-${idx}`}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onOpenCitation(c, num)}
                className={cn(
                  "min-h-11 rounded border border-l-[3px] p-2.5 text-left transition-colors cursor-pointer",
                  isSelected
                    ? "border-[var(--rf-cite-border-strong)] border-l-[var(--rf-cite-bar)] bg-[var(--rf-cite-bg-active)]"
                    : "border-[var(--rf-hairline)] border-l-transparent bg-[var(--rf-surface)] hover:border-[var(--rf-hairline-strong)]"
                )}
              >
                <div className="flex items-center justify-between gap-2 font-mono text-xs font-semibold">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded border px-1.5 py-0.5 text-xs leading-none tabular-nums",
                        isSelected
                          ? "border-[var(--rf-cite-border-strong)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)]"
                          : "border-[var(--rf-hairline-strong)] bg-[var(--rf-sidebar)] text-[var(--rf-text-muted)]"
                      )}
                    >
                      {num}
                    </span>
                    <span className="truncate text-[var(--rf-text)]">{c.filename}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--rf-cite)]">
                    {isSelected ? "Viewing · " : ""}p. {c.page_number}
                  </span>
                </div>
                {c.section_heading && (
                  <div className="mt-1 truncate font-mono text-xs text-[var(--rf-text-subtle)]">
                    {c.section_heading}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-[var(--rf-hairline)] pt-2">
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-11 items-center gap-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3 py-1 font-mono text-xs text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:min-h-0 lg:px-2"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[var(--rf-primary)]" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Copied" : "Copy answer"}</span>
        </button>
        {msg.model && (
          <span className="rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] px-2 py-0.5 font-mono text-xs text-[var(--rf-text-subtle)]">
            {msg.model}
          </span>
        )}
      </div>
    </article>
  );
}
