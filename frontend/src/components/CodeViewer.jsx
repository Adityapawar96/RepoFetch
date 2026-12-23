import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Copy,
  FileCode2,
  X,
} from "lucide-react";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const LANG_LOADERS = {
  javascript: () => import("@shikijs/langs/javascript"),
  jsx: () => import("@shikijs/langs/jsx"),
  typescript: () => import("@shikijs/langs/typescript"),
  tsx: () => import("@shikijs/langs/tsx"),
  json: () => import("@shikijs/langs/json"),
  css: () => import("@shikijs/langs/css"),
  scss: () => import("@shikijs/langs/scss"),
  html: () => import("@shikijs/langs/html"),
  xml: () => import("@shikijs/langs/xml"),
  python: () => import("@shikijs/langs/python"),
  java: () => import("@shikijs/langs/java"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  c: () => import("@shikijs/langs/c"),
  cpp: () => import("@shikijs/langs/cpp"),
  csharp: () => import("@shikijs/langs/csharp"),
  go: () => import("@shikijs/langs/go"),
  rust: () => import("@shikijs/langs/rust"),
  ruby: () => import("@shikijs/langs/ruby"),
  php: () => import("@shikijs/langs/php"),
  swift: () => import("@shikijs/langs/swift"),
  dart: () => import("@shikijs/langs/dart"),
  scala: () => import("@shikijs/langs/scala"),
  yaml: () => import("@shikijs/langs/yaml"),
  toml: () => import("@shikijs/langs/toml"),
  ini: () => import("@shikijs/langs/ini"),
  sql: () => import("@shikijs/langs/sql"),
  bash: () => import("@shikijs/langs/bash"),
  powershell: () => import("@shikijs/langs/powershell"),
  dockerfile: () => import("@shikijs/langs/dockerfile"),
  makefile: () => import("@shikijs/langs/makefile"),
  cmake: () => import("@shikijs/langs/cmake"),
  markdown: () => import("@shikijs/langs/markdown"),
  graphql: () => import("@shikijs/langs/graphql"),
};

const loadedLangs = new Set();
let highlighterPromise = null;

function getHighlighter() {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [import("@shikijs/themes/github-dark-default")],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterPromise;
}

async function ensureLanguage(highlighter, lang) {
  if (lang === "text" || loadedLangs.has(lang)) return lang;
  const loader = LANG_LOADERS[lang];
  if (!loader) return "text";
  try {
    const mod = await loader();
    await highlighter.loadLanguage(mod.default || mod);
    loadedLangs.add(lang);
    return lang;
  } catch {
    return "text";
  }
}

function detectLanguage(filePath, declaredLanguage) {
  if (declaredLanguage) {
    const normalized = declaredLanguage.toLowerCase();
    if (normalized === "jupyter") return "python";
    if (normalized === "dotenv" || normalized === "pip") return "ini";
    if (normalized === "gradle") return "java";
    if (LANG_LOADERS[normalized]) return normalized;
  }
  if (!filePath) return "text";
  const lower = filePath.toLowerCase();
  const base = lower.split("/").pop() || "";
  if (base.startsWith("dockerfile")) return "dockerfile";
  if (base.startsWith("makefile")) return "makefile";
  if (base === "cmakelists.txt") return "cmake";
  const ext = base.includes(".") ? base.split(".").pop() : "";
  const map = {
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    jsx: "jsx",
    ts: "typescript",
    mts: "typescript",
    cts: "typescript",
    tsx: "tsx",
    json: "json",
    jsonc: "json",
    css: "css",
    scss: "scss",
    html: "html",
    htm: "html",
    xml: "xml",
    py: "python",
    ipynb: "python",
    java: "java",
    kt: "kotlin",
    kts: "kotlin",
    c: "c",
    h: "c",
    cpp: "cpp",
    cc: "cpp",
    cxx: "cpp",
    hpp: "cpp",
    cs: "csharp",
    go: "go",
    rs: "rust",
    rb: "ruby",
    php: "php",
    swift: "swift",
    dart: "dart",
    scala: "scala",
    yml: "yaml",
    yaml: "yaml",
    toml: "toml",
    ini: "ini",
    cfg: "ini",
    sql: "sql",
    sh: "bash",
    bash: "bash",
    zsh: "bash",
    ps1: "powershell",
    md: "markdown",
    mdx: "markdown",
    graphql: "graphql",
    gql: "graphql",
  };
  return map[ext] || "text";
}

export default function CodeViewer({
  chunk,
  loading,
  error,
  onClose,
  repoUrl,
  citationNumber,
}) {
  const [copied, setCopied] = useState(false);
  const [tokenLines, setTokenLines] = useState(null);
  const [highlighting, setHighlighting] = useState(false);
  const firstHighlightedRef = useRef(null);

  const displayContent = chunk?.context_content ?? chunk?.content ?? "";
  const displayStartLine = chunk?.context_start_line ?? chunk?.start_line ?? 1;

  useEffect(() => {
    let cancelled = false;

    async function highlight() {
      if (!displayContent) {
        setTokenLines(null);
        return;
      }

      setHighlighting(true);
      try {
        const highlighter = await getHighlighter();
        const targetLang = detectLanguage(chunk.file_path, chunk.language);
        const loadedLang = await ensureLanguage(highlighter, targetLang);
        const result = highlighter.codeToTokens(displayContent, {
          lang: loadedLang,
          theme: "github-dark-default",
        });
        if (!cancelled) {
          setTokenLines(result.tokens);
        }
      } catch {
        // Fallback to plain unhighlighted lines if Shiki fails to load a grammar.
        if (!cancelled) {
          setTokenLines(null);
        }
      } finally {
        if (!cancelled) {
          setHighlighting(false);
        }
      }
    }

    highlight();
    return () => {
      cancelled = true;
    };
  }, [chunk?.id, displayContent, chunk?.file_path]);

  // Smoothly scroll to the cited lines when a chunk finishes loading/highlighting.
  useEffect(() => {
    if (chunk && firstHighlightedRef.current) {
      firstHighlightedRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [chunk?.id, tokenLines]);

  async function handleCopy() {
    if (!chunk?.content) return;
    try {
      await navigator.clipboard.writeText(chunk.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const rawLines = displayContent ? displayContent.split("\n") : [];
  const githubLineUrl =
    chunk && repoUrl
      ? `${repoUrl}/blob/HEAD/${chunk.file_path}#L${chunk.start_line}-L${chunk.end_line}`
      : null;

  return (
    <aside
      className="flex h-full min-h-0 min-w-0 flex-col bg-[#0a0f1c] text-[#e6ebf5]"
      aria-label="Cited source code"
    >
      {/* Header */}
      <div className="flex h-16 shrink-0 items-center justify-between gap-2.5 border-b border-[#182238] px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {chunk && citationNumber != null ? (
            <Badge
              variant="citation"
              className="h-5 min-w-5 shrink-0 rounded-[5px] px-1 font-mono text-[11px]"
            >
              {citationNumber}
            </Badge>
          ) : (
            <FileCode2
              className="h-4 w-4 shrink-0 text-[#6f7f9e]"
              aria-hidden="true"
            />
          )}

          {chunk ? (
            <span
              className="truncate font-mono text-[13px] font-medium text-slate-100"
              title={`${chunk.file_path} (lines ${chunk.start_line}–${chunk.end_line})`}
            >
              {chunk.file_path}
            </span>
          ) : (
            <span className="text-sm font-medium text-[#8b98b2]">
              Source code
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {chunk && githubLineUrl && (
            <a
              href={githubLineUrl}
              target="_blank"
              rel="noreferrer"
              title="Open lines on GitHub"
              aria-label="Open cited lines on GitHub"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#222f47] bg-[#121a2d] text-slate-300 transition-colors hover:border-[#36476a] hover:bg-[#1a243d] hover:text-white"
            >
              <ArrowUpRight className="h-4 w-4" />
            </a>
          )}

          {chunk && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={handleCopy}
              title={copied ? "Copied code" : "Copy code"}
              aria-label={copied ? "Copied code" : "Copy code"}
              className="h-8 w-8 rounded-lg border-[#222f47] bg-[#121a2d] text-slate-300 hover:bg-[#1a243d] hover:text-white"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </Button>
          )}

          {onClose && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onClose}
              title="Close code panel"
              aria-label="Close source code panel"
              className="h-8 w-8 rounded-lg border-[#222f47] bg-[#121a2d] text-slate-300 hover:bg-[#1a243d] hover:text-white"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Body */}
      {loading ? (
        <div
          className="flex flex-col gap-3 p-5"
          role="status"
          aria-label="Loading source code"
        >
          {[68, 84, 52, 90, 44, 76, 60, 82, 50, 70].map((width, i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-3 w-7 shrink-0 bg-[#182238]" />
              <Skeleton
                className="h-3 bg-[#1a243d]"
                style={{ width: `${width}%` }}
              />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-4">
          <div
            className="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-200"
            role="alert"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-400"
              aria-hidden="true"
            />
            <span className="break-words">{error}</span>
          </div>
        </div>
      ) : !chunk ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-[#1f2b45] bg-[#111829] text-[#6f7f9e]">
            <FileCode2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-slate-300">No file selected</p>
          <p className="mt-1.5 max-w-[260px] text-xs leading-relaxed text-[#7c8ba6]">
            Click any numbered citation chip in an answer to view and highlight the exact lines here.
          </p>
        </div>
      ) : (
        <div
          className="rf-scroll shiki-container flex-1 overflow-auto"
          role="region"
          aria-label={`${chunk.file_path} lines ${chunk.start_line} to ${chunk.end_line}`}
        >
          {/* Subtle symbol metadata strip */}
          {(chunk.symbol_name || chunk.chunk_type) && (
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#141d30] bg-[#0a0f1c]/95 px-4 py-1.5 font-mono text-[11px] text-[#7c8ba6] backdrop-blur-sm">
              <span className="truncate">
                {chunk.chunk_type ? `${chunk.chunk_type}: ` : ""}
                <span className="text-slate-300">{chunk.symbol_name}</span>
              </span>
              <span className="shrink-0 tabular-nums text-[#fbbf24]/90">
                L{chunk.start_line}–L{chunk.end_line}
              </span>
            </div>
          )}

          <pre className={cn("shiki", highlighting && "opacity-70 transition-opacity")}>
            <code>
              {rawLines.map((plainLine, index) => {
                const lineNumber = displayStartLine + index;
                const isHighlighted =
                  lineNumber >= chunk.start_line && lineNumber <= chunk.end_line;
                const isFirstHighlighted = lineNumber === chunk.start_line;
                const tokens = tokenLines?.[index];

                return (
                  <div
                    key={lineNumber}
                    ref={isFirstHighlighted ? firstHighlightedRef : undefined}
                    className={cn(
                      "code-line",
                      isHighlighted && "code-line-highlighted"
                    )}
                  >
                    <span className="code-line-number" aria-hidden="true">
                      {lineNumber}
                    </span>
                    <span className="code-line-content">
                      {tokens && tokens.length > 0
                        ? tokens.map((token, tIdx) => (
                            <span
                              key={tIdx}
                              style={{
                                color: token.color,
                                fontStyle:
                                  token.fontStyle && (token.fontStyle & 1)
                                    ? "italic"
                                    : undefined,
                                fontWeight:
                                  token.fontStyle && (token.fontStyle & 2)
                                    ? 600
                                    : undefined,
                              }}
                            >
                              {token.content}
                            </span>
                          ))
                        : plainLine || " "}
                    </span>
                  </div>
                );
              })}
            </code>
          </pre>
        </div>
      )}
    </aside>
  );
}
