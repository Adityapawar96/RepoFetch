import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Info,
  Menu,
  Sparkles,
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
          className="rounded-md bg-[#182238] px-1.5 py-0.5 font-mono text-[0.86em] text-[#e2e8f0]"
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${keyPrefix}-txt-${i}`}>{seg}</span>;
  });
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

    const entry = citationByRef.get(match[1]);
    if (!entry) {
      return <span key={`u-${idx}`}>{part}</span>;
    }

    const { citation, number } = entry;
    const isActive = activeChunkId === citation.chunk_id;

    return (
      <button
        key={`c-${idx}`}
        type="button"
        onClick={() => onOpenCitation(citation, number)}
        title={`${citation.file_path} (lines ${citation.start_line}–${citation.end_line})`}
        aria-label={`View citation ${number}: ${citation.file_path} lines ${citation.start_line} to ${citation.end_line}`}
        className={cn(
          "mx-0.5 inline-flex h-[1.25rem] min-w-[1.25rem] -translate-y-[1px] items-center justify-center rounded-[5px] bg-[#fbbf24] px-1 font-mono text-[11px] font-bold leading-none text-[#111827] tabular-nums transition-transform cursor-pointer hover:scale-105 hover:bg-[#fcd34d] active:scale-95",
          isActive && "ring-2 ring-[#fbbf24]/50 ring-offset-2 ring-offset-[#0e1424]"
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
        className="flex items-start gap-3 rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3.5 text-sm leading-relaxed text-red-200"
        role="alert"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
        <div className="min-w-0 flex-1 break-words">{msg.text}</div>
      </article>
    );
  }

  return (
    <article className="flex flex-col gap-4">
      <div
        className={cn(
          "text-[15px] leading-[1.75] text-[#e6ebf5] whitespace-pre-wrap break-words",
          msg.found === false &&
            "flex items-start gap-3 rounded-2xl border border-[#fbbf24]/30 bg-[#fbbf24]/10 px-4 py-3.5 text-amber-100"
        )}
      >
        {msg.found === false && (
          <Info className="mt-1 h-4 w-4 shrink-0 text-[#fbbf24]" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          {renderAnswerWithCitations(msg.text, msg.citations, onOpenCitation, activeChunkId)}
        </div>
      </div>

      {/* Citation cards row */}
      {uniqueCitations.length > 0 && (
        <div className="flex flex-wrap gap-2.5" aria-label="Verified citations">
          {uniqueCitations.map(({ citation, number }) => {
            const isSelected = activeChunkId === citation.chunk_id;
            return (
              <button
                key={citation.chunk_id}
                type="button"
                onClick={() => onOpenCitation(citation, number)}
                title={`${citation.file_path} (${citation.symbol_name}) — ${Math.round(citation.score * 100)}% match`}
                className={cn(
                  "inline-flex items-center gap-2.5 rounded-xl border px-3 py-2 text-[13px] transition-colors cursor-pointer",
                  isSelected
                    ? "border-[#fbbf24] bg-[#fbbf24]/[0.08] text-white"
                    : "border-[#26324b] bg-[#141c31] text-slate-200 hover:border-[#3b4b6e] hover:bg-[#1a243d]"
                )}
              >
                <Badge
                  variant="citation"
                  className="h-5 min-w-5 rounded-[5px] px-1 font-mono text-[11px]"
                >
                  {number}
                </Badge>
                <span className="font-normal">
                  <span className="font-medium text-white">
                    {getBaseFilename(citation.file_path)}
                  </span>
                  <span className="text-[#9aa8c3]">
                    , lines {citation.start_line}–{citation.end_line}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Utility actions & model tag */}
      <div className="flex items-center gap-2 pt-0.5">
        <Button
          variant="outline"
          size="icon-sm"
          onClick={handleCopyAnswer}
          title={copied ? "Copied answer" : "Copy answer"}
          aria-label={copied ? "Copied answer" : "Copy answer"}
          className="h-8 w-8 rounded-lg border-[#222f47] bg-[#121a2d] text-[#8b98b2] hover:bg-[#1a243d] hover:text-white"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>

        {uniqueCitations.length > 0 && (
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() =>
              onOpenCitation(uniqueCitations[0].citation, uniqueCitations[0].number)
            }
            title="Open first citation in code panel"
            aria-label="Open first citation in code panel"
            className="h-8 w-8 rounded-lg border-[#222f47] bg-[#121a2d] text-[#8b98b2] hover:bg-[#1a243d] hover:text-white"
          >
            <Code2 className="h-3.5 w-3.5" />
          </Button>
        )}

        {msg.model && (
          <span className="ml-1 font-mono text-xs text-[#6f7f9e]">{msg.model}</span>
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
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 px-4 lg:px-7">
        <div className="flex min-w-0 items-center gap-2.5">
          {onOpenSidebar && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onOpenSidebar}
              aria-label="Open repositories sidebar"
              className="lg:hidden border-[#26324b] bg-[#141c31] text-slate-200"
            >
              <Menu className="h-4 w-4" />
            </Button>
          )}
          <h2
            className="truncate text-[16px] font-semibold tracking-tight text-white"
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
                "h-9 w-9 rounded-xl border-[#26324b] bg-[#141c31] text-slate-300 hover:bg-[#1a243d] hover:text-white",
                hasActiveChunk && !codePanelOpen && "border-[#fbbf24]/60 text-[#fbbf24]",
                codePanelOpen && "lg:hidden"
              )}
            >
              <Code2 className="h-4 w-4" />
            </Button>
          )}

          {selectedRepo && (
            <a
              href={selectedRepo.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open repository on GitHub"
              title={`Open ${selectedRepo.owner}/${selectedRepo.name} on GitHub`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#26324b] bg-[#141c31] text-slate-300 transition-colors hover:border-[#36476a] hover:bg-[#1a243d] hover:text-white"
            >
              <ArrowUpRight className="h-4 w-4" />
            </a>
          )}
        </div>
      </header>

      {/* Scrollable Messages Area */}
      <div
        className="rf-scroll flex-1 overflow-y-auto px-4 pt-4 pb-6 lg:px-7"
        aria-live="polite"
      >
        {!selectedRepo ? (
          <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
            <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#fbbf24]/25 bg-[#fbbf24]/10 text-[#fbbf24]">
              <Code2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="text-lg font-semibold text-white">
              Chat with any GitHub repo
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#8b98b2]">
              Pick an indexed repository from the sidebar or paste a public GitHub URL to start asking questions with exact line citations.
            </p>
            {onOpenSidebar && (
              <Button
                className="mt-5 lg:hidden"
                onClick={onOpenSidebar}
              >
                Open repositories
              </Button>
            )}
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center py-8 text-center">
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-[#6366f1]/30 bg-[#6366f1]/10 text-[#a5b4fc]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="text-lg font-semibold text-white">
              Ask anything about {selectedRepo.name}
            </h3>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#8b98b2]">
              Answers are grounded only in indexed code. Click any numbered citation chip to inspect the exact lines.
            </p>

            <div className="mt-6 grid w-full gap-2.5">
              {getSampleQuestions(selectedRepo).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onAsk(sample)}
                  disabled={asking}
                  className="group flex items-center justify-between gap-3 rounded-xl border border-[#222f47] bg-[#121a2d] px-4 py-3 text-left text-sm text-slate-200 transition-colors cursor-pointer hover:border-[#6366f1]/50 hover:bg-[#17213a] disabled:opacity-50"
                >
                  <span>{sample}</span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[#6f7f9e] transition-colors group-hover:text-[#a5b4fc]" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-7 pb-2">
            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#6366f1] px-4 py-2.5 text-[14.5px] font-medium leading-snug text-white shadow-sm shadow-[#6366f1]/20 break-words">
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
                <div className="flex items-center gap-2 text-xs text-[#8b98b2]">
                  <span className="h-2 w-2 rounded-full bg-[#6366f1] animate-pulse" />
                  Searching code and writing a grounded answer...
                </div>
                <div className="flex flex-col gap-2.5">
                  <Skeleton className="h-3.5 w-[92%]" />
                  <Skeleton className="h-3.5 w-[80%]" />
                  <Skeleton className="h-3.5 w-[64%]" />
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
        className="shrink-0 px-4 pt-2 pb-5 lg:px-7"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-2xl border border-[#26324b] bg-[#121a2d] py-1.5 pr-1.5 pl-4 transition-colors focus-within:border-[#6366f1]">
          <label htmlFor={inputId} className="sr-only">
            Ask a question about the selected repository
          </label>
          <input
            id={inputId}
            type="text"
            placeholder={
              selectedRepo
                ? "Ask about this repo..."
                : "Select a repository first..."
            }
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={!selectedRepo || asking}
            required
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-slate-100 placeholder:text-[#6f7f9e] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!selectedRepo || asking || !question.trim()}
            aria-label="Send question"
            className="h-10 w-10 rounded-xl bg-[#6366f1] text-white shadow-sm shadow-[#6366f1]/25 hover:bg-[#5558e6]"
          >
            <ArrowUpRight className="h-[18px] w-[18px]" />
          </Button>
        </div>
      </form>
    </main>
  );
}
