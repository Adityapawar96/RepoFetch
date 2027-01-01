import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileCode2,
  PanelRightClose,
} from "lucide-react";
import GitHubMark from "@/components/GitHubMark";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { Skeleton } from "@/components/ui/skeleton";
import { safeGitHubUrl } from "@/lib/safeUrl";
import { cn } from "@/lib/utils";

function getBasename(filePath) {
  if (!filePath) return "";
  const parts = filePath.split("/");
  return parts[parts.length - 1] || filePath;
}

function splitFilePath(filePath) {
  if (!filePath) return { dir: "", base: "" };
  const parts = filePath.split("/");
  const base = parts.pop() || filePath;
  if (parts.length === 0) return { dir: "", base };
  const fullDir = parts.join("/");
  const shortDir = parts.length > 2 ? `${parts[0]}/…` : fullDir;
  return { dir: `${shortDir}/`, base };
}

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

const VIRTUALIZE_THRESHOLD = 250;
const VIRTUAL_LINE_HEIGHT = 20.16; // 12px * 1.68
const VIRTUAL_OVERSCAN = 40;
const PRE_PADDING_TOP = 12; // 0.75rem
const TOKEN_BLOCK_SIZE = 200;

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
  const [tokenMap, setTokenMap] = useState(null);
  const [gutterRect, setGutterRect] = useState(null);
  const [scrollWindow, setScrollWindow] = useState({ start: 0, end: 180 });
  const firstHighlightedRef = useRef(null);
  const lastHighlightedRef = useRef(null);
  const preRef = useRef(null);
  const containerRef = useRef(null);
  const highlightedBlocksRef = useRef(new Set());
  const tokenCacheKeyRef = useRef("");
  const scrollHlTimerRef = useRef(null);

  const displayContent = chunk?.context_content ?? chunk?.content ?? "";
  const displayStartLine = chunk?.context_start_line ?? chunk?.start_line ?? 1;
  const shikiTheme = isDark ? "github-dark-default" : "github-light-default";
  const rawLines = displayContent ? displayContent.split("\n") : [];
  const isVirtualized = rawLines.length > VIRTUALIZE_THRESHOLD;

  // Reset cache & scroll window cleanly when chunk/file/theme changes.
  useEffect(() => {
    const cacheKey = `${chunk?.id ?? ""}|${chunk?.file_path ?? ""}|${shikiTheme}|${rawLines.length}`;
    if (tokenCacheKeyRef.current !== cacheKey) {
      tokenCacheKeyRef.current = cacheKey;
      highlightedBlocksRef.current.clear();
      setTokenMap(null);
      if (isVirtualized && chunk) {
        const targetIdx = Math.max(0, (chunk.start_line ?? displayStartLine) - displayStartLine);
        const start = Math.max(0, targetIdx - 80);
        const end = Math.min(rawLines.length, targetIdx + 120);
        setScrollWindow({ start, end });
      } else {
        setScrollWindow({ start: 0, end: rawLines.length });
      }
    }
  }, [chunk?.id, chunk?.file_path, chunk?.start_line, displayStartLine, shikiTheme, rawLines.length, isVirtualized]);

  // Tokenize full file for small files (<= 250 lines) or aligned 200-line blocks on demand
  // (immediate for initial viewport, debounced during rapid scroll so frames stay smooth).
  useEffect(() => {
    let cancelled = false;
    const total = rawLines.length;
    if (!displayContent || total === 0) {
      setTokenMap(null);
      return undefined;
    }

    const firstBlock = isVirtualized ? Math.floor(scrollWindow.start / TOKEN_BLOCK_SIZE) : 0;
    const lastBlock = isVirtualized
      ? Math.floor(Math.max(0, scrollWindow.end - 1) / TOKEN_BLOCK_SIZE)
      : 0;
    const missingBlocks = [];
    for (let b = firstBlock; b <= lastBlock; b += 1) {
      if (!highlightedBlocksRef.current.has(b)) missingBlocks.push(b);
    }
    if (missingBlocks.length === 0) return undefined;

    const isInitialPass = highlightedBlocksRef.current.size === 0;
    const delayMs = isVirtualized && !isInitialPass ? 90 : 0;

    async function highlightMissing() {
      try {
        const highlighter = await getHighlighter();
        const targetLang = detectLanguage(chunk?.file_path, chunk?.language);
        const loadedLang = await ensureLanguage(highlighter, targetLang);
        if (cancelled) return;
        const updates = [];
        for (const b of missingBlocks) {
          if (highlightedBlocksRef.current.has(b)) continue;
          const bStart = isVirtualized ? b * TOKEN_BLOCK_SIZE : 0;
          const bEnd = isVirtualized ? Math.min(total, bStart + TOKEN_BLOCK_SIZE) : total;
          const sliceText = rawLines.slice(bStart, bEnd).join("\n");
          const result = highlighter.codeToTokens(sliceText, {
            lang: loadedLang,
            theme: shikiTheme,
          });
          highlightedBlocksRef.current.add(b);
          updates.push({ bStart, tokens: result.tokens });
        }
        if (!cancelled && updates.length > 0) {
          setTokenMap((prev) => {
            const next = prev ? new Map(prev) : new Map();
            for (const u of updates) {
              u.tokens.forEach((toks, offset) => {
                next.set(u.bStart + offset, toks);
              });
            }
            return next;
          });
        }
      } catch {
        // Fallback to plain unhighlighted lines if Shiki fails to load a grammar.
      }
    }

    if (scrollHlTimerRef.current) clearTimeout(scrollHlTimerRef.current);
    if (delayMs > 0) {
      scrollHlTimerRef.current = setTimeout(highlightMissing, delayMs);
    } else {
      highlightMissing();
    }
    return () => {
      cancelled = true;
      if (scrollHlTimerRef.current) {
        clearTimeout(scrollHlTimerRef.current);
        scrollHlTimerRef.current = null;
      }
    };
  }, [chunk?.id, chunk?.file_path, chunk?.language, displayContent, shikiTheme, isVirtualized, scrollWindow.start, scrollWindow.end]);

  // Track visible line window on scroll when virtualized.
  function handleScroll(e) {
    if (!isVirtualized) return;
    const el = e.currentTarget;
    const firstVisible = Math.floor(Math.max(0, el.scrollTop - PRE_PADDING_TOP) / VIRTUAL_LINE_HEIGHT);
    const visibleCount = Math.ceil((el.clientHeight || 600) / VIRTUAL_LINE_HEIGHT);
    const start = Math.max(0, firstVisible - VIRTUAL_OVERSCAN);
    const end = Math.min(rawLines.length, firstVisible + visibleCount + VIRTUAL_OVERSCAN);
    setScrollWindow((prev) =>
      Math.abs(prev.start - start) > 12 || Math.abs(prev.end - end) > 12 ? { start, end } : prev
    );
  }

  // Measure the sliding gutter track for ALL citation highlights (Direction B Instrument).
  useLayoutEffect(() => {
    if (!chunk) {
      setGutterRect(null);
      return undefined;
    }
    if (isVirtualized) {
      const startIdx = Math.max(0, (chunk.start_line ?? displayStartLine) - displayStartLine);
      const endIdx = Math.max(startIdx, (chunk.end_line ?? chunk.start_line ?? displayStartLine) - displayStartLine);
      setGutterRect({
        y: PRE_PADDING_TOP + startIdx * VIRTUAL_LINE_HEIGHT,
        h: Math.max(VIRTUAL_LINE_HEIGHT, (endIdx - startIdx + 1) * VIRTUAL_LINE_HEIGHT),
      });
      return undefined;
    }
    if (!firstHighlightedRef.current || !preRef.current) {
      setGutterRect(null);
      return undefined;
    }
    const measure = () => {
      const first = firstHighlightedRef.current;
      const last = lastHighlightedRef.current || first;
      if (!first || !last) return;
      const y = first.offsetTop;
      const h = Math.max(first.offsetHeight, last.offsetTop + last.offsetHeight - y);
      setGutterRect({ y, h });
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    return () => window.cancelAnimationFrame(raf);
  }, [chunk?.id, chunk?.file_path, chunk?.start_line, chunk?.end_line, displayStartLine, isVirtualized, tokenMap]);

  // Smoothly scroll to the cited lines when a chunk opens.
  useEffect(() => {
    if (!chunk) return;
    if (isVirtualized && containerRef.current) {
      const targetIdx = Math.max(0, (chunk.start_line ?? displayStartLine) - displayStartLine);
      const top = Math.max(0, PRE_PADDING_TOP + targetIdx * VIRTUAL_LINE_HEIGHT - containerRef.current.clientHeight / 2);
      containerRef.current.scrollTop = top;
      return;
    }
    if (firstHighlightedRef.current) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      firstHighlightedRef.current.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "center",
      });
    }
  }, [chunk?.id, displayStartLine, isVirtualized]);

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

  const safeBaseRepoUrl = safeGitHubUrl(repoUrl);
  const githubLineUrl =
    chunk && safeBaseRepoUrl
      ? safeGitHubUrl(`${safeBaseRepoUrl.replace(/\/+$/, "")}/blob/HEAD/${chunk.file_path}#L${chunk.start_line}-L${chunk.end_line}`)
      : null;
  const renderStart = isVirtualized ? Math.max(0, scrollWindow.start) : 0;
  const renderEnd = isVirtualized ? Math.min(rawLines.length, scrollWindow.end) : rawLines.length;
  const padTop = isVirtualized ? renderStart * VIRTUAL_LINE_HEIGHT : 0;
  const padBottom = isVirtualized ? Math.max(0, rawLines.length - renderEnd) * VIRTUAL_LINE_HEIGHT : 0;

  return (
    <aside
      className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-code)] text-[var(--rf-text)]"
      aria-label="Cited source code"
    >
      {/* Code Header — matches inset recessed pane */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-hairline)] bg-[var(--rf-code)] pl-4 pr-3">
        <div className="flex min-w-0 items-center gap-2">
          {citationNumber != null && (chunk || loading) ? (
            <span
              data-rf-code-badge="true"
              className="inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[var(--rf-radius-chip)] border border-[var(--rf-cite)] bg-[var(--rf-cite)] px-1.5 font-mono text-[12px] font-medium tabular-nums text-[var(--rf-on-cite)]"
            >
              {citationNumber}
            </span>
          ) : (
            <FileCode2
              className="h-4 w-4 shrink-0 text-[var(--rf-text-muted)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
          )}

          {chunk ? (() => {
            const { dir, base } = splitFilePath(chunk.file_path);
            return (
              <span
                className="flex min-w-0 items-baseline font-mono text-[12.5px] font-medium text-[var(--rf-text)]"
                title={`${chunk.file_path} (lines ${chunk.start_line}–${chunk.end_line})`}
              >
                <span className="truncate sm:hidden">{getBasename(chunk.file_path)}</span>
                {dir && (
                  <span className="hidden min-w-0 shrink truncate font-normal text-[var(--rf-text-muted)] sm:inline">
                    {dir}
                  </span>
                )}
                <span className="hidden max-w-full shrink-0 truncate sm:inline">
                  {base}
                </span>
              </span>
            );
          })() : loading ? (
            <Skeleton className="h-3.5 w-36" aria-hidden="true" />
          ) : (
            <span className="text-[14px] font-medium text-[var(--rf-text)]">
              Code viewer
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {chunk && githubLineUrl && (
            <a
              href={githubLineUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="View on GitHub"
              aria-label="Open cited lines on GitHub"
              className="rf-pressable inline-flex h-11 w-11 items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              <GitHubMark className="h-4 w-4" />
            </a>
          )}

          {chunk && (
            <button
              type="button"
              onClick={handleCopy}
              title={copied ? "Copied code" : "Copy code"}
              aria-label={copied ? "Copied code" : "Copy code"}
              className="rf-pressable inline-flex h-11 w-11 items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              {copied ? (
                <Check key="check" className="rf-icon-swap h-4 w-4 text-[var(--rf-primary)]" strokeWidth={2} />
              ) : (
                <Copy key="copy" className="rf-icon-swap h-4 w-4" strokeWidth={1.7} />
              )}
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Hide code panel"
              aria-label="Close source code panel"
              className="rf-pressable inline-flex h-11 w-11 items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              <PanelRightClose className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      {/* Body */}
      {loading ? (
        <div
          className="rf-fade-enter flex flex-col gap-2.5 p-4"
          role="status"
          aria-label="Loading source code"
        >
          <Skeleton className="mb-2 h-8 w-full rounded-[var(--rf-radius-btn)]" />
          {[68, 84, 52, 90, 44, 76, 60, 82, 50, 70].map((width, i) => (
            <div key={i} className="flex items-center gap-4">
              <Skeleton className="h-3 w-7 shrink-0" />
              <Skeleton className="h-3" style={{ width: `${width}%` }} />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-4">
          <div
            key={error}
            data-state="error"
            className="rf-error-shake flex items-start gap-2.5 rounded-[var(--rf-radius-btn)] border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-3 text-[14px] leading-relaxed text-[var(--rf-danger-text)]"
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
          <p className="text-[14px] font-medium text-[var(--rf-text)]">No file open</p>
          <p className="mt-1 max-w-[260px] text-[14px] leading-relaxed text-[var(--rf-text-subtle)]">
            Select any citation marker to inspect the highlighted lines.
          </p>
        </div>
      ) : (
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="rf-scroll shiki-container flex-1 overflow-auto scroll-pt-14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rf-primary)]"
          role="region"
          tabIndex={0}
          aria-label={`${chunk.file_path} lines ${chunk.start_line} to ${chunk.end_line}`}
        >
          {/* Direction B (Instrument): floating mono metadata pill bar */}
          {(chunk.symbol_name || chunk.chunk_type || chunk.file_path) && (
            <div className="sticky top-2 left-2.5 z-10 mt-2 flex w-[calc(100%-1.25rem)] items-center justify-between gap-2 rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] px-3 py-1.5 font-mono text-[12px] shadow-[var(--rf-shadow-row-active)]">
              <span className="min-w-0 truncate text-[var(--rf-text-muted)]" title={chunk.file_path}>
                {chunk.symbol_name ? (
                  <span className="font-medium text-[var(--rf-text)]">
                    {chunk.chunk_type ? `${chunk.chunk_type} · ` : ""}
                    {chunk.symbol_name}
                  </span>
                ) : (
                  chunk.file_path
                )}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--rf-text-muted)]">
                L{chunk.start_line}–L{chunk.end_line}
              </span>
            </div>
          )}

          {/* Full path hint on mobile where header shows basename (wraps cleanly at / boundaries) */}
          <div className="mt-2 border-y border-[var(--rf-hairline)] bg-[var(--rf-code-gutter)] px-3.5 py-1 font-mono text-[12px] text-[var(--rf-text-muted)] break-words sm:hidden">
            {chunk.file_path.split("/").map((seg, i) => (
              <span key={i}>
                {i > 0 && (
                  <>
                    /<wbr />
                  </>
                )}
                {seg}
              </span>
            ))}
          </div>

          <pre ref={preRef} className="shiki">
            {gutterRect && (
              <div
                aria-hidden="true"
                className="rf-gutter-track"
                style={{
                  transform: `translateY(${gutterRect.y}px)`,
                  height: `${gutterRect.h}px`,
                }}
              />
            )}
            <code
              style={
                isVirtualized
                  ? { paddingTop: `${padTop}px`, paddingBottom: `${padBottom}px` }
                  : undefined
              }
            >
              {rawLines.slice(renderStart, renderEnd).map((plainLine, offset) => {
                const index = renderStart + offset;
                const lineNumber = displayStartLine + index;
                const isHighlighted =
                  lineNumber >= chunk.start_line && lineNumber <= chunk.end_line;
                const isFirstHighlighted = lineNumber === chunk.start_line;
                const isLastHighlighted = lineNumber === chunk.end_line;
                const tokens = tokenMap?.get(index);

                return (
                  <div
                    key={`${chunk.file_path}-${lineNumber}`}
                    ref={
                      isFirstHighlighted
                        ? firstHighlightedRef
                        : isLastHighlighted
                        ? lastHighlightedRef
                        : undefined
                    }
                    style={isVirtualized ? { height: `${VIRTUAL_LINE_HEIGHT}px` } : undefined}
                    className={cn(
                      "code-line",
                      isHighlighted
                        ? "code-line-highlighted"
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
