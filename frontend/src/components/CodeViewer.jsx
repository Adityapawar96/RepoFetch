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
      themes: [
        import("@shikijs/themes/github-light-default"),
        import("@shikijs/themes/github-dark-default"),
      ],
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

const LIGHT_TOKEN_CONTRAST_MAP = {
  "#6e7781": "#57606a",
  "#6a737d": "#57606a",
  "#8b949e": "#57606a",
  "#cf222e": "#a40e26",
  "#d73a49": "#a40e26",
};

function ensureTokenContrast(color, isDark) {
  if (!color || isDark) return color;
  return LIGHT_TOKEN_CONTRAST_MAP[color.toLowerCase()] || color;
}

export default function CodeViewer({
  chunk,
  loading,
  error,
  onClose,
  repoUrl,
  citationNumber,
  isDark = false,
}) {
  const [copied, setCopied] = useState(false);
  const [tokenLines, setTokenLines] = useState(null);
  const [highlighting, setHighlighting] = useState(false);
  const firstHighlightedRef = useRef(null);

  const displayContent = chunk?.context_content ?? chunk?.content ?? "";
  const displayStartLine = chunk?.context_start_line ?? chunk?.start_line ?? 1;
  const shikiTheme = isDark ? "github-dark-default" : "github-light-default";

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
          theme: shikiTheme,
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
  }, [chunk?.id, displayContent, chunk?.file_path, shikiTheme]);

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
      className="anim-snap-3 flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-surface)] text-[var(--rf-text)]"
      aria-label="Cited source code"
    >
      {/* Code Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2.5 border-b border-[var(--rf-hairline)]/60 bg-[var(--rf-surface)] px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {chunk && citationNumber != null ? (
            <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[var(--rf-cite)] px-2 font-mono text-xs font-semibold tabular-nums text-[var(--rf-on-cite)]">
              {citationNumber}
            </span>
          ) : (
            <FileCode2
              className="h-4.5 w-4.5 shrink-0 text-[var(--rf-text-muted)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          )}

          {chunk ? (
            <span
              className="truncate font-mono text-[13px] font-medium text-[var(--rf-text)]"
              title={`${chunk.file_path} (lines ${chunk.start_line}–${chunk.end_line})`}
            >
              {chunk.file_path}
            </span>
          ) : (
            <span className="text-[14px] font-bold text-[var(--rf-text)]">
              Code viewer
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {chunk && githubLineUrl && (
            <a
              href={githubLineUrl}
              target="_blank"
              rel="noreferrer"
              title="View on GitHub"
              aria-label="Open cited lines on GitHub"
              className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] transition-[background-color,color,transform] duration-100 active:scale-95 hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-primary)] lg:h-7 lg:w-7"
            >
              <ArrowUpRight className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
            </a>
          )}

          {chunk && (
            <button
              type="button"
              onClick={handleCopy}
              title={copied ? "Copied code" : "Copy code"}
              aria-label={copied ? "Copied code" : "Copy code"}
              className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-primary)] lg:h-7 lg:w-7"
            >
              {copied ? (
                <Check className="h-4 w-4 text-[var(--rf-primary)] lg:h-3.5 lg:w-3.5" strokeWidth={2} />
              ) : (
                <Copy className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
              )}
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close panel"
              aria-label="Close source code panel"
              className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:h-7 lg:w-7"
            >
              <X className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      {/* Body */}
      {loading ? (
        <div
          className="flex flex-col gap-2.5 p-4"
          role="status"
          aria-label="Loading source code"
        >
          {[68, 84, 52, 90, 44, 76, 60, 82, 50, 70].map((width, i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-3 w-7 shrink-0" />
              <Skeleton
                className="h-3"
                style={{ width: `${width}%` }}
              />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-4">
          <div
            className="flex items-start gap-2 rounded border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-3 font-mono text-sm leading-relaxed text-[var(--rf-danger-text)]"
            role="alert"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="break-words">{error}</span>
          </div>
        </div>
      ) : !chunk ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <FileCode2 className="mb-3 h-5 w-5 text-[var(--rf-text-subtle)]" strokeWidth={1.6} aria-hidden="true" />
          <p className="font-mono text-sm font-medium text-[var(--rf-text)]">No file open</p>
          <p className="mt-1 max-w-[260px] text-sm leading-relaxed text-[var(--rf-text-subtle)]">
            Select any citation badge to inspect the highlighted lines
          </p>
        </div>
      ) : (
        <div
          className="rf-scroll shiki-container flex-1 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rf-primary)]"
          role="region"
          tabIndex={0}
          aria-label={`${chunk.file_path} lines ${chunk.start_line} to ${chunk.end_line}`}
        >
          {/* Symbol Strip */}
          {(chunk.symbol_name || chunk.chunk_type) && (
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[var(--rf-hairline)]/60 bg-[var(--rf-surface-elevated)] px-4 py-2 font-mono text-xs">
              <div className="flex min-w-0 items-center gap-2 text-[var(--rf-text-muted)]">
                <span className="shrink-0 text-[var(--rf-primary)]">λ</span>
                <span className="truncate font-medium text-[var(--rf-text)]">
                  {chunk.chunk_type ? `${chunk.chunk_type}: ` : ""}
                  {chunk.symbol_name}
                </span>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--rf-cite-bg)] px-2.5 py-0.5 font-semibold tabular-nums text-[var(--rf-cite)]">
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
                    key={`${chunk.id}-${lineNumber}`}
                    ref={isFirstHighlighted ? firstHighlightedRef : undefined}
                    className={cn(
                      "code-line",
                      isHighlighted
                        ? "code-line-highlighted sweep-active"
                        : "code-line-context"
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
                                color: ensureTokenContrast(token.color, isDark),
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
