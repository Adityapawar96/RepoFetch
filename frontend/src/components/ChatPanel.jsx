import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Info,
  Menu,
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

function renderInlineCode(text, keyPrefix) {
  const segments = text.split(/(`[^`]+`)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
      return (
        <code
          key={`${keyPrefix}-code-${i}`}
          className="rounded border border-[#23272F] bg-[#15181C] px-1.5 py-0.5 font-mono text-[12px] text-[#ECEFF4]"
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${keyPrefix}-txt-${i}`}>{seg}</span>;
  });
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

function renderAnswerWithCitations(text, citations, onOpenCitation, activeChunkId) {
  if (!citations || citations.length === 0) {
    return renderInlineCode(text, "plain");
  }

  const citationByRef = new Map();
  citations.forEach((c, idx) => {
    const key = `${c.file_path}:${c.start_line}-${c.end_line}`;
    if (!citationByRef.has(key)) {
      citationByRef.set(key, { citation: c, number: idx + 1 });
    }
  });

  const parts = text.split(/(\[[^\[\]]+:\d+-\d+\])/g);
  return parts.map((part, idx) => {
    const match = part.match(/^\[([^\[\]]+:\d+-\d+)\]$/);
    if (!match) {
      return <span key={`p-${idx}`}>{renderInlineCode(part, `p-${idx}`)}</span>;
    }

    const entry = findMatchingCitation(match[1], citations, citationByRef);
    if (!entry) {
      return <span key={`u-${idx}`}>{part}</span>;
    }

    const { citation, number } = entry;
    const isActive = activeChunkId === citation.chunk_id;
    const nextPart = parts[idx + 1] || "";
    const flushRight = /^[.,;:!?\)]/.test(nextPart);

    return (
      <button
        key={`c-${idx}`}
        type="button"
        onClick={() => onOpenCitation(citation, number)}
        title={`${citation.file_path} (lines ${citation.start_line}–${citation.end_line})`}
        aria-label={`View citation ${number}: ${citation.file_path} lines ${citation.start_line} to ${citation.end_line}`}
        className={cn(
          "ml-1 inline-flex h-[18px] min-w-[18px] align-middle items-center justify-center rounded border px-1 font-mono text-[10.5px] font-semibold leading-none tabular-nums transition-[background-color,border-color,color,transform] duration-100 active:scale-95 cursor-pointer",
          flushRight ? "mr-0" : "mr-1",
          isActive
            ? "border-[rgba(34,211,238,0.45)] bg-[rgba(34,211,238,0.12)] text-[#22D3EE]"
            : "border-[#333944] bg-[#15181C] text-[#A4ACB9] hover:border-[rgba(34,211,238,0.35)] hover:text-[#22D3EE]"
        )}
      >
        {number}
      </button>
    );
  });
}

function AssistantMessage({ msg, activeChunkId, onOpenCitation }) {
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
        className="flex items-start gap-2.5 rounded border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[#FCA5A5]"
        role="alert"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" strokeWidth={1.8} aria-hidden="true" />
        <div className="min-w-0 flex-1 break-words">{msg.text}</div>
      </article>
    );
  }

  return (
    <article className="space-y-4">
      <div className="flex items-center gap-2 border-b border-[#23272F] pb-1.5">
        <span className="h-2 w-2 bg-[#10B981]" aria-hidden="true" />
        <span className="font-mono text-[11.5px] font-semibold uppercase tracking-wider text-[#ECEFF4]">
          Answer
        </span>
        {uniqueCitations.length > 0 && (
          <span className="font-mono text-[11px] text-[#8B94A3] tabular-nums">
            · {uniqueCitations.length} verified citation{uniqueCitations.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      <div
        className={cn(
          "text-[13.5px] leading-relaxed text-[#ECEFF4]/95 whitespace-pre-wrap break-words",
          msg.found === false &&
            "flex items-start gap-2.5 rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3.5 py-2.5 text-[#FDE68A]"
        )}
      >
        {msg.found === false && (
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" strokeWidth={1.8} aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          {renderAnswerWithCitations(msg.text, msg.citations, onOpenCitation, activeChunkId)}
        </div>
      </div>

      {/* Clickable Citation Cards */}
      {uniqueCitations.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Verified citations">
          {uniqueCitations.map(({ citation, number }) => {
            const isSelected = activeChunkId === citation.chunk_id;
            return (
              <button
                key={citation.chunk_id}
                type="button"
                onClick={() => onOpenCitation(citation, number)}
                title={`${citation.file_path} (${citation.symbol_name}) — ${Math.round(citation.score * 100)}% match`}
                className={cn(
                  "rounded border p-2.5 text-left transition-[background-color,border-color,transform] duration-100 active:scale-[0.99] cursor-pointer",
                  isSelected
                    ? "border-[rgba(34,211,238,0.40)] bg-[#1C2026] shadow-[0_1px_0_0_rgba(255,255,255,0.03),0_8px_24px_-8px_rgba(0,0,0,0.6)]"
                    : "border-[#23272F] bg-[#15181C] hover:border-[#333944] hover:bg-[#1C2026]"
                )}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11.5px] font-semibold">
                    <span
                      className={cn(
                        "rounded border px-1.5 py-0.5 text-[10px] leading-none tabular-nums",
                        isSelected
                          ? "border-[rgba(34,211,238,0.35)] bg-[rgba(34,211,238,0.10)] text-[#22D3EE]"
                          : "border-[#333944] bg-[#101215] text-[#A4ACB9]"
                      )}
                    >
                      {number}
                    </span>
                    <span
                      className={cn(
                        "truncate",
                        isSelected ? "text-[#ECEFF4]" : "text-[#A4ACB9]"
                      )}
                    >
                      {getBaseFilename(citation.file_path)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-[10.5px] tabular-nums",
                      isSelected ? "text-[#22D3EE]" : "text-[#8B94A3]"
                    )}
                  >
                    L{citation.start_line}–{citation.end_line}
                  </span>
                </div>
                <div
                  className={cn(
                    "truncate font-mono text-[11px]",
                    isSelected ? "text-[#A4ACB9]" : "text-[#8B94A3]"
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
      <div className="flex items-center justify-between gap-2 border-t border-[#23272F] pt-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyAnswer}
            title={copied ? "Copied answer" : "Copy answer"}
            aria-label={copied ? "Copied answer" : "Copy answer"}
            className="inline-flex items-center gap-1.5 rounded border border-[#23272F] bg-[#15181C] px-2 py-1 font-mono text-[11px] text-[#A4ACB9] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[#1C2026] hover:text-[#ECEFF4]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[#10B981]" strokeWidth={2} />
            ) : (
              <Copy className="h-3 w-3" strokeWidth={1.8} />
            )}
            <span>{copied ? "Copied" : "Copy answer"}</span>
          </button>

          {uniqueCitations.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onOpenCitation(uniqueCitations[0].citation, uniqueCitations[0].number)
              }
              className="inline-flex items-center gap-1.5 rounded border border-[#23272F] bg-[#15181C] px-2 py-1 font-mono text-[11px] text-[#A4ACB9] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[#1C2026] hover:text-[#ECEFF4]"
            >
              <Code2 className="h-3 w-3" strokeWidth={1.8} />
              <span>Open code</span>
            </button>
          )}
        </div>

        {msg.model && (
          <span className="rounded border border-[#23272F] bg-[#101215] px-2 py-0.5 font-mono text-[10.5px] text-[#8B94A3]">
            {msg.model}
          </span>
        )}
      </div>
    </article>
  );
}

export default function ChatPanel({
  selectedRepo,
  messages,
  messagesLoading = false,
  onAsk,
  onClearChat,
  asking,
  activeChunkId,
  onOpenCitation,
  onOpenSidebar,
  onToggleCodePanel,
  codePanelOpen = false,
  hasActiveChunk = false,
}) {
  const [question, setQuestion] = useState("");
  const inputId = useId();
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, asking]);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || !selectedRepo || asking) return;
    setQuestion("");
    await onAsk(trimmed);
  }

  return (
    <main className="anim-snap-2 flex h-full min-h-0 min-w-0 flex-col bg-[#0B0C0E]">
      {/* Active Repo Header */}
      <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[#23272F] bg-[#101215]/60 px-4 lg:px-5">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onOpenSidebar}
              aria-label="Open repositories sidebar"
              className="lg:hidden"
            >
              <Menu className="h-3.5 w-3.5" strokeWidth={1.8} />
            </Button>
          )}
          <span className="hidden font-mono text-[11px] text-[#10B981] sm:inline">
            repo://
          </span>
          <h2
            className="truncate font-mono text-[14px] font-semibold text-[#ECEFF4]"
            title={
              selectedRepo
                ? `${selectedRepo.owner}/${selectedRepo.name}`
                : "Select a repository"
            }
          >
            {selectedRepo ? selectedRepo.name : "RepoFetch"}
          </h2>
          {selectedRepo && (
            <span className="hidden rounded border border-[#23272F] bg-[#15181C] px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-[#8B94A3] sm:inline">
              {selectedRepo.chunk_count} chunks
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {selectedRepo && messages.length > 0 && onClearChat && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onClearChat}
              title="Clear chat history"
              aria-label="Clear chat history"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
            </Button>
          )}

          {onToggleCodePanel && (
            <Button
              variant="outline"
              size="sm"
              onClick={onToggleCodePanel}
              aria-label={codePanelOpen ? "Hide code panel" : "Show code panel"}
              className={cn(
                hasActiveChunk && !codePanelOpen && "border-[rgba(34,211,238,0.4)] text-[#22D3EE]",
                codePanelOpen && "lg:hidden"
              )}
            >
              <Code2 className="h-3.5 w-3.5" strokeWidth={1.8} />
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
              className="inline-flex h-7 items-center gap-1.5 rounded border border-[#23272F] bg-[#15181C] px-2.5 font-mono text-[11.5px] text-[#A4ACB9] transition-[background-color,border-color,color,transform] duration-100 active:scale-[0.98] hover:border-[#333944] hover:bg-[#1C2026] hover:text-[#ECEFF4]"
            >
              <span>GitHub</span>
              <ArrowUpRight className="h-3 w-3 text-[#10B981]" strokeWidth={2} />
            </a>
          )}
        </div>
      </header>

      {/* Conversation Thread */}
      <div
        className="rf-scroll flex-1 overflow-y-auto px-4 py-5 lg:px-6"
        aria-live="polite"
      >
        {!selectedRepo ? (
          <div className="mx-auto flex h-full max-w-lg flex-col items-center justify-center py-8 text-center">
            <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded border border-[#10B981]/35 bg-[rgba(16,185,129,0.10)] text-[#10B981]">
              <Terminal className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <h3 className="font-mono text-base font-semibold text-[#ECEFF4]">
              Welcome to RepoFetch
            </h3>
            <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#A4ACB9]">
              Your workspace is private and empty. Index any public GitHub repository to ask grounded questions with exact line citations.
            </p>
            <div className="mt-6 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-3">
              {[
                { step: "01", title: "Paste a URL", desc: "Public GitHub repo in any language" },
                { step: "02", title: "Ask anything", desc: "Answers come only from indexed code" },
                { step: "03", title: "Inspect lines", desc: "Click cyan chips to open the source" },
              ].map((item) => (
                <div
                  key={item.step}
                  className="rounded border border-[#23272F] bg-[#101215] p-3"
                >
                  <div className="font-mono text-[10.5px] font-semibold text-[#10B981]">
                    {item.step}
                  </div>
                  <div className="mt-1 font-mono text-[12px] font-medium text-[#ECEFF4]">
                    {item.title}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-[#8B94A3]">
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
            <h3 className="font-mono text-base font-semibold text-[#ECEFF4]">
              <span className="text-[#10B981]">$</span> query {selectedRepo.name}
            </h3>
            <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[#A4ACB9]">
              Every answer cites exact lines from indexed code. Select any cyan badge to inspect the highlighted source.
            </p>

            <div className="mt-6 grid w-full gap-2">
              {getSampleQuestions(selectedRepo).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onAsk(sample)}
                  disabled={asking}
                  className="group flex items-center justify-between gap-3 rounded border border-[#23272F] bg-[#15181C] px-3.5 py-2.5 text-left font-mono text-[12px] text-[#A4ACB9] transition-[background-color,border-color,color,transform] duration-100 active:scale-[0.99] cursor-pointer hover:border-[#10B981]/45 hover:bg-[#1C2026] hover:text-[#ECEFF4] disabled:opacity-50"
                >
                  <span className="truncate sm:whitespace-normal">
                    <span className="mr-2 text-[#10B981]">&gt;</span>
                    {sample}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#8B94A3] transition-colors duration-100 group-hover:text-[#10B981]" strokeWidth={1.8} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-5 pb-2">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded border border-[#333944] bg-[#1C2026] px-3.5 py-2.5 text-[13.5px] text-[#ECEFF4] shadow-[0_1px_0_0_rgba(255,255,255,0.03),0_8px_24px_-8px_rgba(0,0,0,0.6)] break-words">
                    <span className="mr-2 font-mono text-[11px] text-[#10B981]">&gt;</span>
                    {msg.text}
                  </div>
                </div>
              ) : (
                <AssistantMessage
                  key={msg.id}
                  msg={msg}
                  activeChunkId={activeChunkId}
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
                <p className="font-mono text-[11px] text-[#10B981]">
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
        className="shrink-0 border-t border-[#23272F] bg-[#101215]/50 p-3.5"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded border border-[#333944] bg-[#08090B] px-3 py-1.5 transition-[border-color] duration-100 focus-within:border-[#10B981]">
          <span
            aria-hidden="true"
            className="select-none font-mono text-[12px] text-[#10B981]"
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
            className="h-7 min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-[#ECEFF4] placeholder:text-[#8B94A3] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <kbd className="hidden rounded border border-[#23272F] bg-[#15181C] px-1.5 py-0.5 font-mono text-[10px] text-[#8B94A3] sm:inline">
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
