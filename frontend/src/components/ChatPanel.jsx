import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Info,
  Menu,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
          className="rounded-md bg-[#151e33] px-1.5 py-0.5 font-mono text-[0.875em] text-[#eef0f5]"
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

  // Match verified citation from the same file whose line range contains or overlaps the inline ref.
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
          "ml-1 inline-flex h-5 min-w-5 align-middle items-center justify-center rounded bg-[#fbbf24] px-1 font-mono text-xs font-semibold leading-none text-[#111827] tabular-nums transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] cursor-pointer hover:bg-[#fcd34d]",
          flushRight ? "mr-0" : "mr-1",
          isActive && "ring-2 ring-[#fbbf24]/45 ring-offset-2 ring-offset-[#0e1424]"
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
        className="flex items-start gap-3 rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 px-4 py-3 text-sm leading-relaxed text-[#f5c2c4]"
        role="alert"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5484d]" strokeWidth={1.5} aria-hidden="true" />
        <div className="min-w-0 flex-1 break-words">{msg.text}</div>
      </article>
    );
  }

  return (
    <article className="flex flex-col gap-4">
      <div
        className={cn(
          "text-[15px] leading-7 text-[#eef0f5] whitespace-pre-wrap break-words",
          msg.found === false &&
            "flex items-start gap-3 rounded-xl border border-[#fbbf24]/25 bg-[#fbbf24]/10 px-4 py-3 text-[#fde68a]"
        )}
      >
        {msg.found === false && (
          <Info className="mt-1 h-4 w-4 shrink-0 text-[#fbbf24]" strokeWidth={1.5} aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          {renderAnswerWithCitations(msg.text, msg.citations, onOpenCitation, activeChunkId)}
        </div>
      </div>

      {/* Citation cards row */}
      {uniqueCitations.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Verified citations">
          {uniqueCitations.map(({ citation, number }) => {
            const isSelected = activeChunkId === citation.chunk_id;
            return (
              <button
                key={citation.chunk_id}
                type="button"
                onClick={() => onOpenCitation(citation, number)}
                title={`${citation.file_path} (${citation.symbol_name}) — ${Math.round(citation.score * 100)}% match`}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[13px] transition-[background-color,border-color,color] duration-150 cursor-pointer",
                  isSelected
                    ? "border-[#fbbf24] bg-[#fbbf24]/[0.08] text-[#eef0f5]"
                    : "border-white/[0.08] bg-[#121a2d] text-[#a3a9b8] hover:border-white/[0.16] hover:bg-[#151e33] hover:text-[#eef0f5]"
                )}
              >
                <Badge
                  variant="citation"
                  className="h-5 min-w-5 rounded px-1 font-mono text-xs"
                >
                  {number}
                </Badge>
                <span className="tabular-nums">
                  <span className="font-medium text-[#eef0f5]">
                    {getBaseFilename(citation.file_path)}
                  </span>
                  <span className="text-[#a3a9b8]">
                    , lines {citation.start_line}–{citation.end_line}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Utility actions and model tag */}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          onClick={handleCopyAnswer}
          title={copied ? "Copied answer" : "Copy answer"}
          aria-label={copied ? "Copied answer" : "Copy answer"}
        >
          {copied ? (
            <Check className="h-4 w-4 text-[#4cc38a]" strokeWidth={1.5} />
          ) : (
            <Copy className="h-4 w-4" strokeWidth={1.5} />
          )}
        </Button>

        {uniqueCitations.length > 0 && (
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() =>
              onOpenCitation(uniqueCitations[0].citation, uniqueCitations[0].number)
            }
            title="Open first citation"
            aria-label="Open first citation in code panel"
          >
            <Code2 className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        )}

        {msg.model && (
          <span className="ml-2 font-mono text-xs text-[#7a8296]">{msg.model}</span>
        )}
      </div>
    </article>
  );
}

export default function ChatPanel({
  selectedRepo,
  messages,
  onAsk,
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
    <main className="flex h-full min-h-0 min-w-0 flex-col bg-[#0e1424]">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 px-4 lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onOpenSidebar}
              aria-label="Open repositories sidebar"
              className="lg:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          )}
          <h2
            className="truncate text-base font-medium text-[#eef0f5]"
            title={
              selectedRepo
                ? `${selectedRepo.owner}/${selectedRepo.name}`
                : "Select a repository"
            }
          >
            {selectedRepo ? selectedRepo.name : "RepoFetch"}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {onToggleCodePanel && (
            <Button
              variant="outline"
              size="icon"
              onClick={onToggleCodePanel}
              aria-label={codePanelOpen ? "Hide code panel" : "Show code panel"}
              title={codePanelOpen ? "Hide code panel" : "Show code panel"}
              className={cn(
                hasActiveChunk && !codePanelOpen && "border-[#fbbf24]/50 text-[#fbbf24]",
                codePanelOpen && "lg:hidden"
              )}
            >
              <Code2 className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          )}

          {selectedRepo && (
            <a
              href={selectedRepo.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open repository on GitHub"
              title={`Open ${selectedRepo.owner}/${selectedRepo.name} on GitHub`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#151e33] text-[#a3a9b8] transition-[background-color,border-color,color] duration-150 hover:border-white/[0.16] hover:bg-[#1c2742] hover:text-[#eef0f5]"
            >
              <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
            </a>
          )}
        </div>
      </header>

      {/* Scrollable Messages Area */}
      <div
        className="rf-scroll flex-1 overflow-y-auto px-4 pt-4 pb-6 lg:px-8"
        aria-live="polite"
      >
        {!selectedRepo ? (
          <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
            <Code2 className="mb-4 h-6 w-6 text-[#fbbf24]" strokeWidth={1.5} aria-hidden="true" />
            <h3 className="text-lg font-medium text-[#eef0f5]">
              Ask questions about any GitHub repo
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#a3a9b8]">
              Pick an indexed repository from the sidebar or paste a public GitHub URL to read grounded answers with exact line citations.
            </p>
            {onOpenSidebar && (
              <Button className="mt-6 lg:hidden" onClick={onOpenSidebar}>
                Open repositories
              </Button>
            )}
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center py-8 text-center">
            <h3 className="text-lg font-medium text-[#eef0f5]">
              Ask about {selectedRepo.name}
            </h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#a3a9b8]">
              Every answer cites exact lines from indexed code. Select a citation chip to open it in the code panel.
            </p>

            <div className="mt-6 grid w-full gap-2">
              {getSampleQuestions(selectedRepo).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onAsk(sample)}
                  disabled={asking}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#121a2d] px-4 py-3 text-left text-sm text-[#a3a9b8] transition-[background-color,border-color,color] duration-150 cursor-pointer hover:border-white/[0.16] hover:bg-[#151e33] hover:text-[#eef0f5] disabled:opacity-50"
                >
                  <span>{sample}</span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[#7a8296] transition-colors duration-150 group-hover:text-[#eef0f5]" strokeWidth={1.5} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 pb-2">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#6366f1] px-4 py-2.5 text-sm font-medium leading-6 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] break-words">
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
                className="flex flex-col gap-3 py-1"
                role="status"
                aria-label="Generating answer"
              >
                <p className="text-xs text-[#7a8296]">Searching indexed code</p>
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-3.5 w-[92%] bg-white/[0.06]" />
                  <Skeleton className="h-3.5 w-[80%] bg-white/[0.06]" />
                  <Skeleton className="h-3.5 w-[64%] bg-white/[0.06]" />
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Bottom Composer — exact nested radius (16 outer - 8 padding = 8 inner) */}
      <form onSubmit={handleSubmit} className="shrink-0 px-4 pt-2 pb-6 lg:px-8">
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#121a2d] p-2 pl-4 transition-[border-color] duration-150 focus-within:border-[#6366f1]">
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
            className="h-9 min-w-0 flex-1 bg-transparent text-sm text-[#eef0f5] placeholder:text-[#7a8296] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!selectedRepo || asking || !question.trim()}
            aria-label="Send question"
            className="h-9 w-9 rounded-lg"
          >
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </div>
      </form>
    </main>
  );
}
