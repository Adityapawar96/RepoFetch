import { lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  Menu,
  MoreHorizontal,
  Network,
  PanelRight,
  RefreshCw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import GitHubMark from "@/components/GitHubMark";
import UserMessage from "@/components/UserMessage";

const RepoOverviewDialog = lazy(() => import("@/components/RepoOverviewDialog"));
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { MenuPopover } from "@/components/ui/menu-popover";
import { Skeleton } from "@/components/ui/skeleton";
import { PixelLoader } from "@/components/ui/xevrion-pixel-loader";
import { resolveCitationTokens } from "@/lib/citations";
import {
  downloadMarkdown,
  exportRepoChatMarkdown,
  getRepoExportFilename,
} from "@/lib/exportChat";
import { formatCopyText } from "@/lib/formatCopyText";
import { normalizeRepoUrl } from "@/lib/normalizeRepoUrl";
import { safeGitHubUrl } from "@/lib/safeUrl";
import { useBackToClose } from "@/lib/useBackToClose";
import { useDelayedVisible } from "@/lib/useDelayedVisible";
import { cn } from "@/lib/utils";

const ENTRY_FILE_RE = /^(main|app|server|index|cli|wsgi|asgi)\.(py|js|jsx|ts|tsx|go|rs|java|kt|cpp|c)$|^MainActivity\.(kt|java)$/i;
const CONFIG_FILE_RE = /^(package\.json|pyproject\.toml|requirements\.txt|pom\.xml|build\.gradle(\.kts)?|Cargo\.toml|go\.mod|Dockerfile|docker-compose\.ya?ml|Makefile|CMakeLists\.txt)$/i;
const README_FILE_RE = /^readme(\.[a-z0-9]+)?$/i;

function getSampleQuestions(repo) {
  const sampleFiles = Array.isArray(repo?.sample_files) ? repo.sample_files : [];
  const derived = [];
  const used = new Set();

  const pushUnique = (q) => {
    const low = q.toLowerCase();
    if (!used.has(low) && derived.length < 3) {
      used.add(low);
      derived.push(q);
    }
  };

  if (sampleFiles.length > 0) {
    const entry = sampleFiles.find((fp) => ENTRY_FILE_RE.test(getBaseFilename(fp)));
    if (entry) {
      pushUnique(`How does ${getBaseFilename(entry)} start up and wire the core flow?`);
    }
    const config = sampleFiles.find((fp) => CONFIG_FILE_RE.test(getBaseFilename(fp)));
    if (config) {
      pushUnique(`What dependencies and scripts are defined in ${getBaseFilename(config)}?`);
    }
    const readme = sampleFiles.find((fp) => README_FILE_RE.test(getBaseFilename(fp)));
    if (readme) {
      pushUnique(`What is the main purpose and setup in ${getBaseFilename(readme)}?`);
    }
    for (const fp of sampleFiles) {
      if (derived.length >= 3) break;
      const base = getBaseFilename(fp);
      if (README_FILE_RE.test(base) || CONFIG_FILE_RE.test(base) || ENTRY_FILE_RE.test(base)) continue;
      if (base.startsWith(".")) continue;
      pushUnique(`What does ${base} handle?`);
    }
  }

  const langs = Object.keys(repo?.languages || {});
  const fallbacks = langs.includes("python")
    ? [
        "What are the main entry points and modules?",
        "How is configuration or environment setup handled?",
        "What are the core classes and how do they interact?",
      ]
    : langs.includes("java") || langs.includes("kotlin")
    ? [
        "What is the main entry point class and structure?",
        "How are dependencies and builds configured?",
        "How are errors or exceptions handled?",
      ]
    : langs.includes("cpp") || langs.includes("c")
    ? [
        "Where is the main entry point and build config?",
        "What are the primary classes or structs?",
        "How is core logic split across source and headers?",
      ]
    : [
        "How is this repository structured?",
        "How are configuration and dependencies handled?",
        "How is routing or core logic implemented?",
      ];

  for (const f of fallbacks) pushUnique(f);
  return derived.slice(0, 3);
}

function getBaseFilename(filePath) {
  if (!filePath) return "";
  const parts = filePath.split("/");
  return parts[parts.length - 1] || filePath;
}

function formatMiddlePath(filePath, maxLen = 48) {
  if (!filePath || filePath.length <= maxLen) return filePath;
  const parts = filePath.split("/");
  if (parts.length <= 2) return filePath;
  const file = parts[parts.length - 1];
  const first = parts[0];
  if (first.length + file.length + 5 >= maxLen) return `…/${file}`;
  return `${first}/…/${file}`;
}

function isMatchingActiveFile(codeText, activeFilePath) {
  if (!codeText || !activeFilePath) return false;
  const cleaned = codeText.trim().replace(/^\.\//, "").replace(/:\d+(?:-\d+)?$/, "");
  if (!cleaned) return false;
  const activeClean = activeFilePath.trim().replace(/^\.\//, "");
  return cleaned === activeClean || cleaned === getBaseFilename(activeClean);
}

function renderInlineFormatting(text, keyPrefix, activeFilePath = null) {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g);
  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      const codeText = tok.slice(1, -1);
      const isCurrentFile = isMatchingActiveFile(codeText, activeFilePath);
      return (
        <code
          key={key}
          title={isCurrentFile ? `Currently open: ${activeFilePath}` : undefined}
          className={cn(
            "rounded-[var(--rf-radius-chip)] px-1.5 py-0.5 font-mono text-[0.86em] transition-colors",
            isCurrentFile
              ? "bg-[var(--rf-cite-bg-active)] font-medium text-[var(--rf-text)] ring-1 ring-[var(--rf-cite-border)]"
              : "bg-[color-mix(in_srgb,var(--rf-text)_6%,transparent)] text-[var(--rf-text)]"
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

function renderCitationChip(citation, number, activeChunkId, activeFilePath, onOpenCitation, key, onPulse, tightRight = false) {
  const isActive = activeChunkId != null && activeChunkId === citation.chunk_id;
  const isSameFile = !isActive && activeFilePath && activeFilePath === citation.file_path;
  return (
    <button
      key={key}
      type="button"
      onClick={(e) => {
        onPulse?.(citation.chunk_id);
        onOpenCitation(citation, number, e.currentTarget);
      }}
      aria-pressed={isActive}
      data-state={isActive ? "active" : isSameFile ? "same-file" : "idle"}
      title={`${citation.file_path} (lines ${citation.start_line}–${citation.end_line})`}
      aria-label={`${isActive ? "Currently viewing citation" : "View citation"} ${number}: ${citation.file_path} lines ${citation.start_line} to ${citation.end_line}`}
      className={cn(
        "rf-pressable rf-pressable-chip rf-keycap relative inline-flex h-[21px] min-w-[22px] align-middle items-center justify-center rounded-[var(--rf-radius-chip)] border px-1 font-mono text-[12px] font-medium leading-none tabular-nums cursor-pointer after:absolute after:-inset-3 after:content-[''] lg:after:-inset-x-[5px] lg:after:-inset-y-1.5",
        tightRight ? "ml-1.5 mr-0.5" : "mx-1.5",
        isActive
          ? "border-[var(--rf-cite)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)]"
          : isSameFile
          ? "border-[var(--rf-cite-border)] bg-[var(--rf-cite-bg)] text-[var(--rf-cite)] hover:bg-[var(--rf-cite-bg-active)]"
          : "border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] text-[var(--rf-text)] hover:border-[var(--rf-cite)] hover:text-[var(--rf-cite)]"
      )}
    >
      {number}
    </button>
  );
}

function renderInlineWithCitations(text, citations, citationByRef, onOpenCitation, activeChunkId, activeFilePath, keyPrefix, onPulse) {
  if (!citations || citations.length === 0) {
    return renderInlineFormatting(text, keyPrefix, activeFilePath);
  }

  const parts = resolveCitationTokens(text, citations, citationByRef);
  return parts.map((part, idx) => {
    if (part.type === "text") {
      return (
        <span key={`${keyPrefix}-t-${idx}`}>
          {renderInlineFormatting(part.value, `${keyPrefix}-t-${idx}`, activeFilePath)}
        </span>
      );
    }

    const nextPart = parts[idx + 1];
    const followedByPunct =
      nextPart?.type === "text" && /^[.,;:!?)]/.test(nextPart.value);

    return (
      <span key={`${keyPrefix}-cg-${idx}`}>
        {part.items.map((item, rIdx) => {
          if (!item.entry) {
            return <span key={`${keyPrefix}-ur-${idx}-${rIdx}`}> [{item.ref}]</span>;
          }
          const isLastInGroup = rIdx === part.items.length - 1;
          return renderCitationChip(
            item.entry.citation,
            item.entry.number,
            activeChunkId,
            activeFilePath,
            onOpenCitation,
            `${keyPrefix}-c-${idx}-${rIdx}`,
            onPulse,
            isLastInGroup && followedByPunct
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
    if (!line.trim()) {
      i += 1;
      continue;
    }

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

    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      blocks.push({ type: "heading", content: headingMatch[2].trim() });
      i += 1;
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
      blocks.push({ type: "ul", items });
      continue;
    }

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

function StructuredAnswer({ text, citations, onOpenCitation, activeChunkId, activeFilePath, onPulse }) {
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
    <div className="space-y-4 text-[15.5px] leading-[1.65] text-[var(--rf-text)]">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          return (
            <h4 key={`h-${idx}`} className="pt-1 text-[16px] font-semibold text-[var(--rf-text)]">
              {renderInlineWithCitations(block.content, citations, citationByRef, onOpenCitation, activeChunkId, activeFilePath, `h-${idx}`, onPulse)}
            </h4>
          );
        }

        if (block.type === "code") {
          return (
            <pre
              key={`cb-${idx}`}
              className="rf-scroll overflow-x-auto rounded-[var(--rf-radius-card)] border border-[var(--rf-hairline)] bg-[var(--rf-code)] p-4 font-mono text-[13px] leading-relaxed text-[var(--rf-text)]"
            >
              <code>{block.content}</code>
            </pre>
          );
        }

        if (block.type === "ul") {
          return (
            <ul key={`ul-${idx}`} className="list-disc space-y-2 pl-5">
              {block.items.map((item, i) => (
                <li key={`li-${idx}-${i}`} className="break-words rounded-[4px] pl-1">
                  {renderInlineWithCitations(item, citations, citationByRef, onOpenCitation, activeChunkId, activeFilePath, `ul-${idx}-${i}`, onPulse)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol key={`ol-${idx}`} className="list-decimal space-y-2 pl-5">
              {block.items.map((item, i) => (
                <li key={`oli-${idx}-${i}`} className="break-words rounded-[4px] pl-1">
                  {renderInlineWithCitations(item, citations, citationByRef, onOpenCitation, activeChunkId, activeFilePath, `ol-${idx}-${i}`, onPulse)}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={`p-${idx}`} className="break-words">
            {renderInlineWithCitations(block.content, citations, citationByRef, onOpenCitation, activeChunkId, activeFilePath, `p-${idx}`, onPulse)}
          </p>
        );
      })}
    </div>
  );
}

const REPO_STAGE_LABELS = {
  searching: "Searching indexed code…",
  reranking: "Ranking relevant snippets…",
  writing: "Writing answer…",
};

const AssistantMessage = memo(function AssistantMessage({
  msg,
  activeChunkId,
  activeFilePath,
  onOpenCitation,
  followUps = [],
  followUpsDisabled = false,
  onAskFollowUp = null,
}) {
  const [copied, setCopied] = useState(false);
  const [pulseCount, setPulseCount] = useState(0);
  const isStreaming = Boolean(msg.streaming);

  const uniqueCitations = useMemo(() => {
    if (!msg.citations || msg.citations.length === 0) return [];
    return msg.citations.map((citation, idx) => ({ citation, number: idx + 1 }));
  }, [msg.citations]);

  async function handleCopyAnswer() {
    if (!msg.text) return;
    try {
      await navigator.clipboard.writeText(formatCopyText(msg.text, { kind: "repo" }));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  if (msg.isError) {
    return (
      <article
        data-state="error"
        className="rf-error-shake flex items-start gap-2.5 rounded-[var(--rf-radius-btn)] border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] px-4 py-3 text-[14px] leading-relaxed text-[var(--rf-danger-text)]"
        role="alert"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} aria-hidden="true" />
        <div className="min-w-0 flex-1 break-words">{msg.text}</div>
      </article>
    );
  }

  if (isStreaming && !msg.text) {
    const stageLabel = msg.stageLabel || REPO_STAGE_LABELS[msg.stage] || "Searching indexed code…";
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
          <StructuredAnswer
            text={msg.text}
            citations={msg.citations}
            onOpenCitation={onOpenCitation}
            activeChunkId={activeChunkId}
            activeFilePath={activeFilePath}
            onPulse={() => setPulseCount((n) => n + 1)}
          />
          {isStreaming && <span aria-hidden="true" className="rf-stream-caret mt-1" />}
        </div>
      )}

      {msg.stopped && (
        <p className="text-[12px] text-[var(--rf-text-muted)]">Stopped generating.</p>
      )}

      {/* Direction B (Instrument): tactile pill source strip */}
      {!isStreaming && uniqueCitations.length > 0 && (
        <div
          className="flex flex-wrap gap-2 pt-1.5"
          aria-label="Verified citations"
        >
          {uniqueCitations.map(({ citation, number }) => {
            const isSelected = activeChunkId != null && activeChunkId === citation.chunk_id;
            const scoreLabel = citation.score != null ? ` · ${Math.round(citation.score * 100)}% match` : "";
            return (
              <button
                key={citation.chunk_id}
                type="button"
                aria-pressed={isSelected}
                onClick={(e) => {
                  const badgeEl = e.currentTarget.querySelector("[data-rf-source-idx]") || e.currentTarget;
                  setPulseCount((n) => n + 1);
                  onOpenCitation(citation, number, badgeEl);
                }}
                title={`${citation.file_path} (${citation.start_line}–${citation.end_line})${scoreLabel}`}
                className={cn(
                  "rf-pressable rf-keycap inline-flex min-h-11 max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] border px-2.5 py-1 font-mono text-[12px] lg:min-h-[34px] lg:pr-2.5 lg:pl-1.5",
                  isSelected
                    ? "border-[var(--rf-cite)] bg-[var(--rf-cite-bg)] text-[var(--rf-text)]"
                    : "border-[var(--rf-hairline)] bg-[var(--rf-ground)] text-[var(--rf-text)] hover:border-[var(--rf-hairline-strong)]"
                )}
              >
                <span
                  data-rf-source-idx="true"
                  className={cn(
                    "inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[var(--rf-radius-chip)] border px-1 text-[12px] font-medium tabular-nums",
                    isSelected
                      ? "border-[var(--rf-cite)] bg-[var(--rf-cite)] text-[var(--rf-on-cite)]"
                      : "border-[var(--rf-hairline)] bg-[var(--rf-surface)] text-[var(--rf-text)]"
                  )}
                >
                  {number}
                </span>
                <span className="min-w-0 truncate text-[12px] text-[var(--rf-text)]">
                  <span className="sm:hidden">{getBaseFilename(citation.file_path)}</span>
                  <span className="hidden sm:inline">{formatMiddlePath(citation.file_path, 48)}</span>
                </span>
                <span className="shrink-0 text-[12px] tabular-nums text-[var(--rf-text-muted)]">
                  L{citation.start_line}–{citation.end_line}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Subtle icon-only action row (optically flush with prose left edge) */}
      {!isStreaming && (
      <div className="-ml-3 flex items-center gap-1 lg:-ml-2">
        <button
          type="button"
          onClick={handleCopyAnswer}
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

        {uniqueCitations.length > 0 && (
          <button
            type="button"
            onClick={(e) => onOpenCitation(uniqueCitations[0].citation, uniqueCitations[0].number, e.currentTarget)}
            title="Open code"
            aria-label="Open code"
            className="rf-pressable inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
          >
            <Code2 className="h-4 w-4" strokeWidth={1.7} />
          </button>
        )}
      </div>
      )}

      {!isStreaming && followUps.length > 0 && onAskFollowUp && (
        <div
          className="flex flex-wrap gap-2 pt-1"
          aria-label="Suggested follow-up questions"
        >
          {followUps.slice(0, 3).map((q) => (
            <button
              key={q}
              type="button"
              disabled={followUpsDisabled}
              onClick={() => onAskFollowUp(q)}
              className="rf-pressable min-h-11 cursor-pointer rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3 py-1.5 text-left text-[13px] text-[var(--rf-text)] hover:border-[var(--rf-primary-border)] hover:bg-[var(--rf-surface-hover)] disabled:cursor-not-allowed disabled:opacity-45 lg:min-h-8"
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </article>
  );
});

const RepoComposer = memo(function RepoComposer({
  selectedRepo,
  asking,
  stoppedNotice,
  restoredQuestion,
  onAsk,
  onStopAsking,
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
    if (!trimmed || !selectedRepo || asking) return;
    setQuestion("");
    await onAsk(trimmed);
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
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
      <div className="mx-auto flex max-w-[66ch] items-end gap-2 rounded-[var(--rf-radius-composer)] border border-[var(--rf-hairline)] bg-[var(--rf-surface)] py-2 pr-2 pl-4 shadow-[var(--rf-shadow-composer)] transition-[border-color] focus-within:border-[var(--rf-primary)]">
        <label htmlFor={inputId} className="sr-only">
          Ask a question about the selected repository
        </label>
        <textarea
          id={inputId}
          rows={1}
          maxLength={1000}
          placeholder={`Ask about ${selectedRepo.name}...`}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!selectedRepo || asking}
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
            disabled={!selectedRepo || asking || !question.trim()}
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

export default function ChatPanel({
  selectedRepo,
  hasRepos = false,
  messages,
  messagesLoading = false,
  onAsk,
  onStopAsking = null,
  restoredQuestion = null,
  stoppedNotice = "",
  onClearChat,
  onIngestAndEmbed,
  onReindexRepo = null,
  repoUpdate = null,
  ingesting = false,
  asking,
  usage = null,
  activeChunk = null,
  activeChunkId,
  onOpenCitation,
  onOpenSidebar,
  onToggleCodePanel,
  codePanelOpen = false,
  isDark = false,
  onUsageRefresh = null,
  connectionError = "",
  onRetryConnection = null,
  scrollPositionsRef = null,
  scrollToBottomTrigger = 0,
}) {
  const [emptyUrl, setEmptyUrl] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReindex, setConfirmReindex] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [dismissedUpdateKeys, setDismissedUpdateKeys] = useState({});

  useBackToClose(menuOpen, () => setMenuOpen(false));
  const menuRef = useRef(null);
  const emptyUrlId = useId();
  const scrollContainerRef = useRef(null);
  const endRef = useRef(null);
  const prevRepoIdRef = useRef(selectedRepo?.repo_id ?? null);
  const prevMsgCountRef = useRef(messages.length);
  const prevAskingRef = useRef(asking);
  const activeFilePath = activeChunk?.file_path || null;
  const showMessagesSkeleton = useDelayedVisible(messagesLoading, 300);
  const dailyLimitReached = Boolean(
    usage && usage.questions_limit > 0 && usage.questions_asked >= usage.questions_limit
  );
  const userActionDisabled = asking || dailyLimitReached;
  const userActionReason = dailyLimitReached
    ? `Daily question limit reached (${usage.questions_asked}/${usage.questions_limit})`
    : asking
    ? "Wait for the current answer"
    : "";

  useEffect(() => {
    setConfirmClear(false);
    setConfirmReindex(false);
    setOverviewOpen(false);
    setMenuOpen(false);
  }, [selectedRepo?.repo_id]);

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
    const repoId = selectedRepo?.repo_id;
    if (!el || !repoId || !scrollPositionsRef) return;
    const saved = scrollPositionsRef.current[repoId];
    if (typeof saved === "number") el.scrollTop = saved;
  }, [selectedRepo?.repo_id, messagesLoading, scrollPositionsRef]);

  // Scroll to bottom when switching from Documents -> Repos
  useEffect(() => {
    if (!scrollToBottomTrigger || messagesLoading) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [scrollToBottomTrigger, messagesLoading, selectedRepo?.repo_id]);

  const stickToBottomRef = useRef(true);
  const streamingMsg = messages.find((m) => m.streaming);
  const streamingTextLen = streamingMsg?.text?.length ?? 0;

  useEffect(() => {
    const repoId = selectedRepo?.repo_id ?? null;
    const sameRepo = repoId === prevRepoIdRef.current;
    const addedMessage = messages.length > prevMsgCountRef.current;
    const startedAsking = asking && !prevAskingRef.current;

    if (sameRepo && !messagesLoading && (addedMessage || startedAsking)) {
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
    prevRepoIdRef.current = repoId;
    prevMsgCountRef.current = messages.length;
    prevAskingRef.current = asking;
  }, [selectedRepo?.repo_id, messages.length, asking, messagesLoading]);

  // Keep viewport anchored to the bottom while streaming ONLY if the user hasn't scrolled up.
  useEffect(() => {
    if (!streamingTextLen || !stickToBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [streamingTextLen]);

  async function handleEmptyAdd(e) {
    e.preventDefault();
    const normalized = normalizeRepoUrl(emptyUrl);
    if (!normalized || ingesting || !onIngestAndEmbed) return;
    const ok = await onIngestAndEmbed(normalized);
    if (ok) setEmptyUrl("");
  }

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-surface)]">
      {/* Unified header seam matching CodeViewer */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-hairline)] pl-4 pr-3">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              aria-label="Open repositories sidebar"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:hidden"
            >
              <Menu className="h-4.5 w-4.5" strokeWidth={1.8} />
            </button>
          )}
          <h1
            className="truncate text-[15px] font-medium text-[var(--rf-text)]"
            title={selectedRepo ? `${selectedRepo.owner}/${selectedRepo.name}` : "RepoFetch"}
          >
            {selectedRepo ? selectedRepo.name : "RepoFetch"}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {selectedRepo && selectedRepo.index_status === "ready" && (
            <button
              type="button"
              onClick={() => setOverviewOpen(true)}
              aria-label="Repository overview"
              title="Repository overview"
              className="rf-pressable inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8"
            >
              <Network className="h-4 w-4 shrink-0" strokeWidth={1.8} />
              <span className="hidden sm:inline">Overview</span>
            </button>
          )}
          {selectedRepo && safeGitHubUrl(selectedRepo.url) && (
            <a
              href={safeGitHubUrl(selectedRepo.url)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open repository on GitHub"
              title={`Open ${selectedRepo.owner}/${selectedRepo.name} on GitHub`}
              className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              <GitHubMark className="h-4 w-4" />
            </a>
          )}

          {selectedRepo && messages.length > 0 && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Chat options"
                title="Chat options"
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
                    const md = exportRepoChatMarkdown(selectedRepo, messages);
                    downloadMarkdown(getRepoExportFilename(selectedRepo), md);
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

          {onToggleCodePanel && !codePanelOpen && (
            <button
              type="button"
              onClick={onToggleCodePanel}
              aria-label="Show code panel"
              title="Show code panel"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              <PanelRight className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      {/* New commits notice (never re-indexes automatically) */}
      {selectedRepo &&
        repoUpdate?.has_updates &&
        selectedRepo.index_status === "ready" &&
        !dismissedUpdateKeys[`${selectedRepo.repo_id}:${repoUpdate.latest_commit_sha}`] && (
          <div
            role="status"
            aria-live="polite"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rf-hairline)] bg-[var(--rf-ground)] px-4 py-2 text-[13px] text-[var(--rf-text)]"
          >
            <span className="min-w-0">
              New commits available on GitHub
              {repoUpdate.indexed_commit_sha && repoUpdate.latest_commit_sha ? (
                <span className="ml-1.5 font-mono text-[12px] text-[var(--rf-text-muted)]">
                  ({repoUpdate.indexed_commit_sha.slice(0, 7)} → {repoUpdate.latest_commit_sha.slice(0, 7)})
                </span>
              ) : null}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {onReindexRepo && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={ingesting}
                  onClick={() => setConfirmReindex(true)}
                  className="min-h-11 lg:min-h-7"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>Re-index</span>
                </Button>
              )}
              <button
                type="button"
                aria-label="Dismiss new commits notice"
                title="Dismiss"
                onClick={() =>
                  setDismissedUpdateKeys((prev) => ({
                    ...prev,
                    [`${selectedRepo.repo_id}:${repoUpdate.latest_commit_sha}`]: true,
                  }))
                }
                className="rf-pressable inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-7 lg:w-7"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            </div>
          </div>
        )}

      {/* Connection Retry Banner */}
      {connectionError && (
        <div
          key={connectionError}
          data-state="error"
          className="rf-error-shake mx-auto mb-2 flex w-full max-w-[720px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-[13px] text-[var(--rf-danger-text)]"
          role="alert"
        >
          <span className="flex items-center gap-2 rounded-[8px] bg-[var(--rf-danger-bg)] px-3 py-2">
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

      {/* Quiet centered conversation thread */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const repoId = selectedRepo?.repo_id;
          if (repoId && scrollPositionsRef) scrollPositionsRef.current[repoId] = el.scrollTop;
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="rf-scroll flex-1 overflow-y-auto px-5 py-6"
        aria-live="polite"
      >
        {!selectedRepo ? (
          <div className="mx-auto flex min-h-full max-w-[520px] flex-col items-center justify-center py-8 text-center">
            <h2 className="text-[24px] font-semibold tracking-tight text-[var(--rf-text)]">
              Add a public GitHub repo
            </h2>
            <p className="mt-2 max-w-[44ch] text-balance text-[15px] leading-relaxed text-[var(--rf-text-muted)]">
              {hasRepos
                ? "Paste a public GitHub URL below, or pick an existing repository from the sidebar."
                : "Paste a public GitHub URL below to index code, configs, and notebooks."}
            </p>

            {onIngestAndEmbed && (
              <form onSubmit={handleEmptyAdd} className="mt-6 flex w-full gap-2">
                <label htmlFor={emptyUrlId} className="sr-only">
                  Public GitHub repository URL
                </label>
                <Input
                  id={emptyUrlId}
                  name="repo-url"
                  type="text"
                  inputMode="url"
                  enterKeyHint="go"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="github.com/owner/repo"
                  value={emptyUrl}
                  onChange={(e) => setEmptyUrl(e.target.value)}
                  disabled={ingesting}
                  required
                  className="h-11 rounded-[var(--rf-radius-btn)] font-mono text-[13px] shadow-[var(--rf-shadow-composer)] lg:h-11"
                />
                <Button
                  type="submit"
                  disabled={ingesting || !emptyUrl.trim()}
                  loading={ingesting && Boolean(emptyUrl.trim())}
                  className="h-11 rounded-[var(--rf-radius-btn)] px-5 lg:h-11"
                >
                  Index
                </Button>
              </form>
            )}
          </div>
        ) : messagesLoading ? (
          showMessagesSkeleton ? (
            <div className="rf-fade-enter mx-auto flex max-w-[66ch] flex-col gap-4 py-4" role="status" aria-label="Loading chat history">
              <Skeleton className="ml-auto h-10 w-56 rounded-[var(--rf-radius-bubble)]" />
              <Skeleton className="h-4 w-[88%]" />
              <Skeleton className="h-4 w-[72%]" />
              <Skeleton className="h-4 w-[58%]" />
            </div>
          ) : null
        ) : messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-[600px] flex-col items-center justify-center py-8 text-center">
            <h2 className="text-[22px] font-semibold tracking-tight text-[var(--rf-text)]">
              Ask about {selectedRepo.name}
            </h2>
            <p className="mt-2 text-[15px] text-[var(--rf-text-muted)]">
              Answers cite exact lines from the indexed code.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {getSampleQuestions(selectedRepo).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onAsk(sample)}
                  disabled={asking}
                  className="rf-pressable min-h-11 cursor-pointer rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] px-3.5 py-2 text-[13px] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)] disabled:opacity-50 lg:min-h-9"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[66ch] flex-col gap-7 pb-4">
            {(() => {
              const lastAssistant = [...messages]
                .reverse()
                .find((m) => m.role === "assistant" && !m.isError);
              const lastAssistantId = lastAssistant?.id ?? null;
              return messages.map((msg) =>
                msg.role === "user" ? (
                  <UserMessage
                    key={msg.id}
                    msg={msg}
                    onAsk={onAsk}
                    disabled={userActionDisabled}
                    disabledReason={userActionReason}
                  />
                ) : (
                  <AssistantMessage
                    key={msg.id}
                    msg={msg}
                    activeChunkId={activeChunkId}
                    activeFilePath={activeFilePath}
                    onOpenCitation={onOpenCitation}
                    followUps={
                      msg.id === lastAssistantId && msg.found !== false && Array.isArray(msg.follow_ups)
                        ? msg.follow_ups
                        : []
                    }
                    followUpsDisabled={userActionDisabled}
                    onAskFollowUp={onAsk}
                  />
                )
              );
            })()}

            {asking && !streamingMsg && (
              <div
                className="rf-fade-enter flex items-center gap-3 py-1 text-[14px] text-[var(--rf-text-muted)]"
                aria-label="Generating answer"
              >
                <PixelLoader size={3} label="Searching indexed code" />
                <span>Searching indexed code…</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Floating Instrument composer with circular send button (isolated to avoid re-rendering chat on keystrokes) */}
      {selectedRepo && (
        <RepoComposer
          selectedRepo={selectedRepo}
          asking={asking}
          stoppedNotice={stoppedNotice}
          restoredQuestion={restoredQuestion}
          onAsk={onAsk}
          onStopAsking={onStopAsking}
        />
      )}

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear chat history?"
        description="This permanently removes all messages in this repository chat."
        confirmLabel="Clear chat"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => onClearChat?.()}
      />

      <ConfirmDialog
        open={confirmReindex}
        onOpenChange={setConfirmReindex}
        title={selectedRepo ? `Re-index ${selectedRepo.name}?` : "Re-index repository?"}
        description="This fetches the latest commit from GitHub, keeps unchanged embeddings, and counts toward your daily repo limit."
        confirmLabel="Re-index"
        cancelLabel="Cancel"
        onConfirm={() => selectedRepo && onReindexRepo?.(selectedRepo.repo_id)}
      />

      {overviewOpen && (
        <Suspense fallback={null}>
          <RepoOverviewDialog
            open={overviewOpen}
            onOpenChange={setOverviewOpen}
            repo={selectedRepo}
            isDark={isDark}
            dailyLimitReached={dailyLimitReached}
            onOpenCitation={onOpenCitation}
            onUsageRefresh={onUsageRefresh}
          />
        </Suspense>
      )}
    </main>
  );
}
