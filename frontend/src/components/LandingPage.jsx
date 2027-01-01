import { lazy, memo, Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Code2,
  FileSearch,
  FolderGit2,
  Languages,
  Lock,
  Moon,
  Plus,
  Quote,
  SearchCheck,
  ShieldAlert,
  Sun,
} from "lucide-react";
import GitHubMark from "@/components/GitHubMark";
import { safeGitHubUrl } from "@/lib/safeUrl";
import { cn } from "@/lib/utils";

const REPO_URL = safeGitHubUrl("https://github.com/Adityapawar96/RepoFetch");

const DEMO_STEPS = [
  {
    id: "paste",
    label: "Paste",
    title: "Paste a public GitHub URL",
    body: "RepoFetch shallow-clones the default branch safely without running repo code, disabling symlinks and submodules.",
    typedText: "https://github.com/Adityapawar96/RepoFetch",
    badgeMeta: "github.com · public repo",
    repoName: "Adityapawar96/RepoFetch",
    checks: ["Shallow clone (--depth 1)", "Symlinks & submodules off", "No code executed"],
  },
  {
    id: "index",
    label: "Index",
    title: "Parse structure, keep top-level code",
    body: "14 Tree-sitter parsers plus a line-window fallback index functions, classes, routes, configs, and notebook cells.",
    typedText: "Parsing 42 files with Tree-sitter…",
    badgeMeta: "AST + line-window fallback",
    progressPct: 78,
    parsedItems: [
      { file: "backend/app/auth.py", symbol: "verify_bearer_token", tag: "python" },
      { file: "backend/app/main.py", symbol: "ask_repo", tag: "python" },
      { file: "backend/app/schema.py", symbol: "save_repo_chunks", tag: "python" },
      { file: "README.md", symbol: "Architecture", tag: "markdown" },
    ],
  },
  {
    id: "ask",
    label: "Ask",
    title: "Ask in plain language",
    body: "Hybrid vector + keyword search and reranking find relevant snippets. Unsupported questions get an honest \"I don't know\".",
    typedText: "Where is bearer token verification handled?",
    badgeMeta: "Hybrid search + rerank",
    answer:
      "Tokens are validated in verify_bearer_token, which fetches the JWKS signing key and checks issuer and audience claims.",
    followupHint: "Try asking: \"Does this repo include Stripe webhooks?\" → replies \"I don't know\".",
  },
  {
    id: "verify",
    label: "Verify",
    title: "Open the cited lines yourself",
    body: "Server checks confirm every citation points to a retrieved chunk. Click a chip to inspect the exact lines in context.",
    typedText: "backend/app/auth.py · L28-L31",
    badgeMeta: "backend/app/auth.py · L28-L31",
    answer: "Tokens are validated in verify_bearer_token using the EdDSA signing key.",
    codeLines: [
      { n: 28, text: "def verify_bearer_token(token: str) -> AuthUser:" },
      { n: 29, text: "    key = _get_signing_key(token)", hi: true },
      { n: 30, text: "    claims = jwt.decode(token, key, algorithms=['EdDSA'])", hi: true },
      { n: 31, text: "    return AuthUser(user_id=claims['sub'])" },
    ],
  },
];

const EVIDENCE_ITEMS = [
  {
    num: 1,
    file: "backend/app/auth.py",
    range: "L28-L35",
    symbol: "verify_bearer_token",
    lines: [
      { n: 28, text: "def verify_bearer_token(token: str) -> AuthUser:" },
      { n: 29, text: "    key = jwks.get_signing_key_from_jwt(token)" },
      { n: 30, text: "    return jwt.decode(token, key, algorithms=['EdDSA'])" },
    ],
  },
  {
    num: 2,
    file: "backend/app/schema.py",
    range: "L176-L181",
    symbol: "chat_messages_owner",
    lines: [
      { n: 176, text: "ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;" },
      { n: 177, text: "ALTER TABLE chat_messages FORCE ROW LEVEL SECURITY;" },
      { n: 178, text: "CREATE POLICY chat_messages_owner ON chat_messages" },
      { n: 179, text: "    USING (user_id = current_setting('app.user_id', true));" },
    ],
  },
];

const USE_CASES = [
  {
    id: "students",
    label: "Students",
    title: "Navigate coursework and bilingual notes",
    description:
      "Read scanned handouts, textbook tables, and English, Hindi, or Marathi documents alongside open-source project repos in one workspace.",
    bullets: [
      "Side-by-side original page image and extracted OCR text to spot [unclear] words",
      "Ask follow-ups in English, Hindi, or Marathi and inspect the exact cited page",
    ],
    examplePrompt: "या परिपत्रकातील वाचनालयाची वेळ काय आहे?",
    exampleMeta: "Example · Marathi PNG OCR + Devanagari keyword search",
    exampleResult: "Lists the library hours from the document text and links directly to page 1 for inspection.",
  },
  {
    id: "developers",
    label: "Developers",
    title: "Understand unfamiliar repositories faster",
    description:
      "Paste any public GitHub URL, generate a cached overview for the indexed commit, and trace routes, configs, and functions without running untrusted code.",
    bullets: [
      "14 Tree-sitter parsers plus top-level fallback for routes, schemas, and configs",
      "Incremental re-indexing preserves unchanged embeddings and citation IDs",
    ],
    examplePrompt: "Where are database tables initialized on startup?",
    exampleMeta: "Example · Code citation check against retrieved chunks",
    exampleResult: "Points straight to init_schema() inside FastAPI lifespan in backend/app/main.py.",
  },
  {
    id: "interviews",
    label: "Interview preparation",
    title: "Review real project code before walkthroughs",
    description:
      "Export cited Q&A sessions as Markdown linked to the exact indexed commit SHA so you can revise architecture choices and trade-offs quickly.",
    bullets: [
      "Client-side Markdown export links citations to GitHub blob lines at the indexed commit",
      "\"I don't know\" fallback discourages guessing details missing from the repo",
    ],
    examplePrompt: "Which endpoints enforce per-user ownership checks?",
    exampleMeta: "Example · Structured summary with clickable line chips",
    exampleResult: "Groups routes calling _require_user_repo with line ranges you can open on GitHub.",
  },
];

const FAQ_ITEMS = [
  {
    q: "What files and languages does RepoFetch read?",
    a: "For repositories, RepoFetch ships 14 Tree-sitter parsers (JavaScript, JSX, TypeScript, TSX, Python, Java, C, C++, Go, Rust, C#, Ruby, PHP, and Kotlin) plus a line-window fallback for configs, Markdown, and other text languages, and parses code cells from .ipynb notebooks. For documents, it accepts PDF, DOCX, PNG, JPG, and TXT in English, Hindi, and Marathi (2 scripts: Latin and Devanagari).",
  },
  {
    q: "Are answers guaranteed to be accurate?",
    a: "No. Server-side citation checks confirm that each citation points to a retrieved source chunk — not that the model's reasoning is guaranteed correct. RepoFetch falls back to \"I don't know\" when retrieved snippets don't pass relevance thresholds, and every citation opens the original lines or page so you can check it yourself.",
  },
  {
    q: "What are the usage and size limits?",
    a: "Configurable defaults are 5 repos per day, 10 embed runs per day, and 30 questions per day per user. Repositories are capped at 200 MB and 5,000 files; documents default to 10 MB, 100 pages, and 10 documents per user. Your active daily limits always appear inside the account menu once signed in.",
  },
  {
    q: "How are uploaded documents handled and kept private?",
    a: "Uploaded documents and their embeddings are strictly isolated between RepoFetch users via Postgres FORCE ROW LEVEL SECURITY and are never shared across accounts. Document text and OCR page images are sent to Google's Gemini API for OCR, embeddings, and answers. Because RepoFetch is configured for Gemini's free (unpaid) tier, Google may use and review submitted content to improve its products — do not upload sensitive, confidential, or personal files.",
  },
  {
    q: "Does RepoFetch support private GitHub repositories?",
    a: "No. RepoFetch only clones public https://github.com/<owner>/<repo> URLs using shallow clones (--depth 1) with symlinks and submodules disabled, per-repo locks, and GIT_TERMINAL_PROMPT=0. It never executes any code or install scripts from cloned repositories.",
  },
];

function BrandMark({ tone = "theme" }) {
  const isDarkSurface = tone === "dark";
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="5.5"
        fill={isDarkSurface ? "var(--rf-lp-dark-accent)" : "var(--rf-lp-accent)"}
      />
      <path
        d="M8.2 9.2L11 12L8.2 14.8M12.5 15H16"
        stroke={isDarkSurface ? "#0a0e0c" : "var(--rf-lp-on-accent)"}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = (e) => setReduced(e.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return reduced;
}

/**
 * Tactile movable card: outer slot stays stationary in layout so hover never
 * flickers, while the inner surface carries pointer-driven tilt, sheen, and
 * damped drag-with-spring-return (disabled under prefers-reduced-motion).
 */
function MovableCard({
  children,
  className = "",
  surfaceClassName = "",
  surfaceStyle,
  slotStyle,
  maxTilt = 4,
  maxDrag = 14,
  draggable = true,
  tone = "light",
  reducedMotion = false,
  ...slotProps
}) {
  const surfaceRef = useRef(null);
  const dragRef = useRef({
    active: false,
    dragging: false,
    pointerId: null,
    startX: 0,
    startY: 0,
  });
  const [isDragging, setIsDragging] = useState(false);

  const setVars = useCallback((vars) => {
    const el = surfaceRef.current;
    if (!el) return;
    for (const [k, v] of Object.entries(vars)) {
      el.style.setProperty(k, v);
    }
  }, []);

  const resetTransform = useCallback(() => {
    setVars({
      "--rf-drag-x": "0px",
      "--rf-drag-y": "0px",
      "--rf-tilt-x": "0deg",
      "--rf-tilt-y": "0deg",
      "--rf-card-scale": "1",
    });
  }, [setVars]);

  useEffect(() => {
    if (reducedMotion) resetTransform();
  }, [reducedMotion, resetTransform]);

  function handlePointerDown(e) {
    if (reducedMotion || !draggable || e.button !== 0) return;
    if (e.target.closest?.("button, a, input, textarea, [role='region'][tabindex='0'], [role='tab']")) {
      return;
    }
    dragRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
  }

  function handlePointerMove(e) {
    if (reducedMotion) return;
    const el = surfaceRef.current;
    if (!el) return;
    const d = dragRef.current;

    if (d.active && e.pointerId === d.pointerId) {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.dragging && Math.hypot(dx, dy) > 3) {
        d.dragging = true;
        setIsDragging(true);
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failures on synthetic events.
        }
      }
      if (d.dragging) {
        const clampedX = Math.max(-maxDrag, Math.min(maxDrag, dx * 0.45));
        const clampedY = Math.max(-maxDrag, Math.min(maxDrag, dy * 0.45));
        setVars({
          "--rf-drag-x": `${clampedX.toFixed(1)}px`,
          "--rf-drag-y": `${clampedY.toFixed(1)}px`,
          "--rf-tilt-x": `${(-clampedY * 0.14).toFixed(2)}deg`,
          "--rf-tilt-y": `${(clampedX * 0.14).toFixed(2)}deg`,
          "--rf-card-scale": "1.015",
        });
        return;
      }
    }

    if (e.pointerType !== "mouse") return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const tiltY = (px - 0.5) * 2 * maxTilt;
    const tiltX = (0.5 - py) * 2 * maxTilt;
    setVars({
      "--rf-tilt-x": `${tiltX.toFixed(2)}deg`,
      "--rf-tilt-y": `${tiltY.toFixed(2)}deg`,
      "--rf-sheen-x": `${(px * 100).toFixed(1)}%`,
      "--rf-sheen-y": `${(py * 100).toFixed(1)}%`,
    });
  }

  function finishDrag(e) {
    const d = dragRef.current;
    if (!d.active && !d.dragging) return;
    if (e?.pointerId != null && d.pointerId != null && e.pointerId !== d.pointerId) return;
    const el = surfaceRef.current;
    if (el && d.dragging && d.pointerId != null) {
      try {
        el.releasePointerCapture(d.pointerId);
      } catch {
        // Already released.
      }
    }
    dragRef.current = { active: false, dragging: false, pointerId: null, startX: 0, startY: 0 };
    setIsDragging(false);
    resetTransform();
  }

  function handlePointerLeave() {
    if (dragRef.current.dragging) return;
    resetTransform();
  }

  function handleKeyDown(e) {
    if (e.key === "Escape" && dragRef.current.dragging) {
      finishDrag();
    }
  }

  return (
    <div
      data-tone={tone}
      data-dragging={isDragging ? "true" : undefined}
      style={slotStyle}
      className={cn("rf-lp-card-slot", className)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={handlePointerLeave}
      onDoubleClick={() => {
        if (!reducedMotion) resetTransform();
      }}
      onKeyDown={handleKeyDown}
      {...slotProps}
    >
      <div
        ref={surfaceRef}
        data-draggable={!reducedMotion && draggable ? "true" : undefined}
        data-dragging={isDragging ? "true" : undefined}
        style={surfaceStyle}
        className={cn("rf-lp-card-surface", surfaceClassName)}
      >
        {children}
      </div>
    </div>
  );
}

const SCRAMBLE_UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const SCRAMBLE_LOWER = "abcdefghijklmnopqrstuvwxyz0123456789";
const SCRAMBLE_NARROW = "acefghijklnsuvxz0123456789";

function pickScrambleChar(originalChar, excludeA, excludeB) {
  const pool = /^[rt]$/.test(originalChar)
    ? SCRAMBLE_NARROW
    : originalChar >= "A" && originalChar <= "Z"
      ? SCRAMBLE_UPPER
      : SCRAMBLE_LOWER;
  let ch = pool[Math.floor(Math.random() * pool.length)];
  while (ch === excludeA || ch === excludeB) {
    ch = pool[Math.floor(Math.random() * pool.length)];
  }
  return ch;
}

/**
 * Interactive hero heading: hovering a single letter scrambles only that
 * letter through random letters/numbers and restores the original after 1s.
 * Accessible name always stays intact via .sr-only + aria-hidden visual layer.
 */
function ScrambleHeading({ text, className = "", reducedMotion = false }) {
  const [active, setActive] = useState(null); // { idx, char } | null
  const intervalRef = useRef(null);
  const timeoutRef = useRef(null);

  const clearTimers = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (reducedMotion) {
      clearTimers();
      setActive(null);
    }
  }, [reducedMotion, clearTimers]);

  function startScramble(idx, originalChar, e) {
    if (reducedMotion || e?.pointerType === "touch") return;
    clearTimers();
    const firstChar = pickScrambleChar(originalChar, originalChar, "");
    setActive({ idx, char: firstChar });
    intervalRef.current = setInterval(() => {
      setActive((prev) =>
        prev && prev.idx === idx
          ? { idx, char: pickScrambleChar(originalChar, originalChar, prev.char) }
          : prev
      );
    }, 95);
    timeoutRef.current = setTimeout(() => {
      clearTimers();
      setActive(null);
    }, 1000);
  }

  let charCursor = 0;
  const tokens = text.split(/(\s+)/);

  return (
    <h1 className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {tokens.map((token, tokenIdx) => {
          if (/^\s+$/.test(token)) {
            charCursor += token.length;
            return <span key={`ws-${tokenIdx}`}>{token}</span>;
          }
          const startIdx = charCursor;
          charCursor += token.length;
          return (
            <span key={`w-${tokenIdx}`} className="inline-block whitespace-nowrap">
              {Array.from(token).map((ch, localIdx) => {
                const idx = startIdx + localIdx;
                if (!/^[a-zA-Z]$/.test(ch)) {
                  return <span key={idx}>{ch}</span>;
                }
                const isActive = active?.idx === idx;
                return (
                  <span
                    key={idx}
                    data-scramble-letter={idx}
                    data-scramble-active={isActive ? "true" : undefined}
                    onPointerEnter={(e) => startScramble(idx, ch, e)}
                    className={
                      isActive
                        ? "inline-grid cursor-default items-baseline"
                        : "cursor-default"
                    }
                  >
                    {isActive ? (
                      <>
                        <span className="col-start-1 row-start-1 invisible select-none">
                          {ch}
                        </span>
                        <span className="pointer-events-none col-start-1 row-start-1 flex w-0 justify-center justify-self-center overflow-visible whitespace-nowrap text-[var(--rf-lp-accent-ink)]">
                          {active.char}
                        </span>
                      </>
                    ) : (
                      <span>{ch}</span>
                    )}
                  </span>
                );
              })}
            </span>
          );
        })}
      </span>
    </h1>
  );
}

const HeroDemo = memo(function HeroDemo({ reducedMotion }) {
  const demoId = useId();
  const stepListRef = useRef(null);
  const stepTabRefs = useRef([]);
  const startupTimerRef = useRef(null);
  const [stepIdx, setStepIdx] = useState(3); // Static finished Verify state initially; auto-cycles after settle if motion allowed
  const [stepDir, setStepDir] = useState(1);
  const [typedLen, setTypedLen] = useState(DEMO_STEPS[3].typedText.length);
  const [demoPhase, setDemoPhase] = useState("done"); // typing | answering | done
  const [hasStepped, setHasStepped] = useState(false);
  const [stepIndicator, setStepIndicator] = useState({ x: 0, y: 0, w: 0, h: 0, ready: false });

  const syncStepIndicator = useCallback(() => {
    const activeEl = stepTabRefs.current[stepIdx];
    if (!activeEl || !stepListRef.current) return;
    setStepIndicator({
      x: activeEl.offsetLeft,
      y: activeEl.offsetTop,
      w: activeEl.offsetWidth,
      h: activeEl.offsetHeight,
      ready: true,
    });
  }, [stepIdx]);

  useLayoutEffect(() => {
    syncStepIndicator();
  }, [syncStepIndicator]);

  useEffect(() => {
    const listEl = stepListRef.current;
    window.addEventListener("resize", syncStepIndicator);
    let ro = null;
    if (listEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncStepIndicator);
      ro.observe(listEl);
    }
    document.fonts?.ready?.then(syncStepIndicator).catch(() => {});
    return () => {
      window.removeEventListener("resize", syncStepIndicator);
      ro?.disconnect();
    };
  }, [syncStepIndicator]);

  useEffect(() => {
    if (reducedMotion) {
      setDemoPhase("done");
      setTypedLen(DEMO_STEPS[stepIdx].typedText.length);
      return undefined;
    }

    const current = DEMO_STEPS[stepIdx];
    const fullLen = current.typedText.length;

    if (demoPhase === "typing") {
      if (typedLen < fullLen) {
        const t = setTimeout(() => setTypedLen((n) => Math.min(fullLen, n + 2)), 35);
        return () => clearTimeout(t);
      }
      const t = setTimeout(() => setDemoPhase("answering"), 160);
      return () => clearTimeout(t);
    }

    if (demoPhase === "answering") {
      const t = setTimeout(() => setDemoPhase("done"), 420);
      return () => clearTimeout(t);
    }

    const t = setTimeout(() => {
      const next = (stepIdx + 1) % DEMO_STEPS.length;
      setHasStepped(true);
      setStepDir(next > stepIdx || (stepIdx === DEMO_STEPS.length - 1 && next === 0) ? 1 : -1);
      setStepIdx(next);
      setTypedLen(0);
      setDemoPhase("typing");
    }, 3000);
    return () => clearTimeout(t);
  }, [demoPhase, reducedMotion, stepIdx, typedLen]);

  // Keep the complete Verify state painted initially so mobile LCP/TBT stay crisp;
  // begin the auto-cycling typing demo after initial settle (cancelled immediately on user interaction).
  useEffect(() => {
    if (reducedMotion) return undefined;
    startupTimerRef.current = setTimeout(() => {
      startupTimerRef.current = null;
      setHasStepped(true);
      setStepDir(1);
      setStepIdx(0);
      setTypedLen(0);
      setDemoPhase("typing");
    }, 2500);
    return () => {
      if (startupTimerRef.current) {
        clearTimeout(startupTimerRef.current);
        startupTimerRef.current = null;
      }
    };
  }, [reducedMotion]);

  function selectDemoStep(idx, moveFocus = false) {
    if (startupTimerRef.current) {
      clearTimeout(startupTimerRef.current);
      startupTimerRef.current = null;
    }
    setHasStepped(true);
    setStepDir(idx >= stepIdx ? 1 : -1);
    setStepIdx(idx);
    if (reducedMotion) {
      setTypedLen(DEMO_STEPS[idx].typedText.length);
      setDemoPhase("done");
    } else {
      setTypedLen(0);
      setDemoPhase("typing");
    }
    if (moveFocus) {
      stepTabRefs.current[idx]?.focus();
    }
  }

  function handleStepKeyDown(e, idx) {
    let nextIdx = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % DEMO_STEPS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + DEMO_STEPS.length) % DEMO_STEPS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = DEMO_STEPS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    selectDemoStep(nextIdx, true);
  }

  const activeStep = DEMO_STEPS[stepIdx];
  const visibleTypedText =
    reducedMotion || demoPhase !== "typing"
      ? activeStep.typedText
      : activeStep.typedText.slice(0, typedLen);
  const showDetail = reducedMotion || demoPhase === "answering" || demoPhase === "done";
  const showHighlight = reducedMotion || demoPhase === "done";
  const isTyping = !reducedMotion && demoPhase === "typing";
  const panelAnimClass = hasStepped
    ? stepDir >= 0
      ? "rf-lp-dir-forward"
      : "rf-lp-dir-back"
    : "";
  const activeTabId = `${demoId}-tab-${activeStep.id}`;
  const panelId = `${demoId}-panel`;

  return (
    <div
      data-reveal="shown"
      style={{ "--rf-reveal-delay": "240ms" }}
      className="mt-10 flex flex-col items-center gap-3 sm:mt-12"
    >
      <div
        ref={stepListRef}
        role="tablist"
        aria-label="Workflow steps"
        className="relative inline-flex rounded-full border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] p-1"
      >
        {stepIndicator.ready && (
          <span
            aria-hidden="true"
            style={{
              transform: `translate(${stepIndicator.x}px, ${stepIndicator.y}px)`,
              width: `${stepIndicator.w}px`,
              height: `${stepIndicator.h}px`,
            }}
            className="rf-lp-tab-indicator pointer-events-none absolute top-0 left-0 rounded-full bg-[var(--rf-lp-tab-active-bg)] shadow-[var(--rf-lp-shadow-tab)] ring-1 ring-inset ring-[var(--rf-lp-tab-active-ring)] transition-[transform,width,height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
        )}
        {DEMO_STEPS.map((step, idx) => {
          const selected = idx === stepIdx;
          return (
            <button
              key={step.id}
              ref={(el) => {
                stepTabRefs.current[idx] = el;
              }}
              id={`${demoId}-tab-${step.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectDemoStep(idx)}
              onKeyDown={(e) => handleStepKeyDown(e, idx)}
              className={cn(
                "rf-pressable relative z-10 min-h-11 cursor-pointer rounded-full px-3.5 text-[13.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] sm:min-h-9 sm:px-4.5",
                selected
                  ? "text-[var(--rf-lp-ink)]"
                  : "text-[var(--rf-lp-muted)] hover:text-[var(--rf-lp-ink)]",
                selected && !stepIndicator.ready && "bg-[var(--rf-lp-tab-active-bg)] shadow-[var(--rf-lp-shadow-tab)] ring-1 ring-inset ring-[var(--rf-lp-tab-active-ring)]"
              )}
            >
              {step.label}
            </button>
          );
        })}
      </div>

      {/* Interactive split Demo Card — fixed pane height prevents layout jumps across steps */}
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        data-rf-demo-card="true"
        className="rf-lp-demo-settle mt-2 w-full max-w-[940px] overflow-hidden rounded-t-[16px] border border-b-0 border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] text-left shadow-[var(--rf-lp-shadow-card)]"
      >
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_240px] lg:grid-cols-[minmax(0,1.95fr)_minmax(240px,1fr)]">
          <div className="flex h-[344px] flex-col gap-3 overflow-hidden border-b border-[var(--rf-lp-border)] p-4 sm:h-[296px] sm:gap-3.5 sm:p-5 md:border-r md:border-b-0 lg:p-6">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--rf-lp-accent-soft)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--rf-lp-accent-ink)]">
                Example
              </span>
              <span className="truncate font-mono text-[12px] text-[var(--rf-lp-muted)]">
                {activeStep.badgeMeta}
              </span>
            </div>

            {/* Step-specific input / status bar */}
            <div className="flex h-[44px] shrink-0 items-center gap-2 overflow-hidden rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] px-3.5 font-mono text-[12.5px] text-[var(--rf-lp-ink)] sm:text-[13px]">
              {activeStep.id === "paste" ? (
                <GitHubMark className="h-4 w-4 shrink-0 text-[var(--rf-lp-ink)]" />
              ) : activeStep.id === "index" ? (
                <Code2 className="h-4 w-4 shrink-0 text-[var(--rf-lp-accent-ink)]" strokeWidth={1.9} aria-hidden="true" />
              ) : (
                <SearchCheck className="h-4 w-4 shrink-0 text-[var(--rf-lp-accent-ink)]" strokeWidth={1.9} aria-hidden="true" />
              )}
              <span className="min-w-0 truncate">
                {visibleTypedText}
                <span
                  data-paused={reducedMotion ? "true" : "false"}
                  aria-hidden="true"
                  className="rf-lp-caret ml-0.5 inline-block h-4 w-[2px] align-middle bg-[var(--rf-lp-accent-ink)]"
                />
              </span>
            </div>

            {/* Step-specific body inside fixed remaining height */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {activeStep.id === "paste" && (
                <div className={cn("space-y-2.5", panelAnimClass)}>
                  <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)]/70 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[13px] font-medium text-[var(--rf-lp-ink)]">
                        {activeStep.repoName}
                      </p>
                      <p className="text-[12px] text-[var(--rf-lp-muted)]">
                        {isTyping ? "Checking public GitHub URL…" : "Ready to shallow-clone default branch"}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-[8px] px-2.5 py-1 text-[12px] font-medium transition-colors duration-200",
                        isTyping
                          ? "border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] text-[var(--rf-lp-muted)]"
                          : "bg-[var(--rf-lp-accent)] text-[var(--rf-lp-on-accent)]"
                      )}
                    >
                      Index repo
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {activeStep.checks.map((chk) => (
                      <span
                        key={chk}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] px-2.5 py-1 text-[12px] text-[var(--rf-lp-muted)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--rf-lp-accent-ink)]" strokeWidth={2} aria-hidden="true" />
                        <span>{chk}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {showDetail && activeStep.id === "index" && (
                <div className={cn("space-y-2.5", panelAnimClass)}>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12px] text-[var(--rf-lp-muted)]">
                      <span>Indexing AST chunks &amp; embeddings</span>
                      <span className="tabular-nums font-medium text-[var(--rf-lp-ink)]">
                        {activeStep.progressPct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--rf-lp-surface-soft)]">
                      <div
                        style={{
                          "--rf-fill-target": activeStep.progressPct / 100,
                          transform: `scaleX(${activeStep.progressPct / 100})`,
                        }}
                        className="rf-lp-fill-bar h-full w-full rounded-full bg-[var(--rf-lp-accent)]"
                      />
                    </div>
                  </div>
                  <ul className="space-y-1.5 font-mono text-[12px]">
                    {activeStep.parsedItems.slice(0, 3).map((item) => (
                      <li
                        key={item.file}
                        className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)]/70 px-3 py-1.5"
                      >
                        <span className="truncate text-[var(--rf-lp-ink)]">
                          {item.file} <span className="text-[var(--rf-lp-muted)]">· {item.symbol}</span>
                        </span>
                        <span className="shrink-0 text-[12px] text-[var(--rf-lp-accent-ink)]">
                          {item.tag}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {showDetail && activeStep.id === "ask" && (
                <div className={cn("space-y-3", panelAnimClass)}>
                  <div className="rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)]/70 p-3.5">
                    <p className="text-[14px] leading-relaxed text-[var(--rf-lp-ink)]">
                      {activeStep.answer}
                      <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-[var(--rf-radius-chip)] bg-[var(--rf-lp-accent)] px-1.5 align-middle font-mono text-[12px] leading-none font-medium tabular-nums text-[var(--rf-lp-on-accent)]">
                        1
                      </span>
                    </p>
                  </div>
                  <p className="text-[12.5px] leading-relaxed text-[var(--rf-lp-muted)]">
                    {activeStep.followupHint}
                  </p>
                </div>
              )}

              {showDetail && activeStep.id === "verify" && (
                <div className={cn("space-y-2.5", panelAnimClass)}>
                  <p className="text-[13.5px] leading-snug text-[var(--rf-lp-ink)]">
                    <span className="whitespace-nowrap">Tokens are validated in</span>{" "}
                    <span className="font-mono text-[12.5px]">verify_bearer_token</span> using the EdDSA signing{" "}
                    <span className="whitespace-nowrap">
                      key.
                      <span
                        className={cn(
                          "ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-[var(--rf-radius-chip)] px-1.5 align-middle font-mono text-[12px] leading-none font-medium tabular-nums",
                          showHighlight
                            ? "bg-[var(--rf-lp-accent)] text-[var(--rf-lp-on-accent)]"
                            : "border border-[var(--rf-lp-border-strong)] bg-[var(--rf-lp-surface)] text-[var(--rf-lp-ink)] shadow-[var(--rf-shadow-key)]"
                        )}
                      >
                        1
                      </span>
                    </span>
                  </p>
                  <div
                    role="region"
                    tabIndex={0}
                    aria-label="Example code snippet"
                    className="overflow-x-auto rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] font-mono text-[12px] leading-snug focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
                  >
                    <div className="w-max min-w-full p-2.5">
                      {activeStep.codeLines.map((line, i) => {
                        const isHi = showHighlight && Boolean(line.hi);
                        const prevHi = showHighlight && Boolean(activeStep.codeLines[i - 1]?.hi);
                        const nextHi = showHighlight && Boolean(activeStep.codeLines[i + 1]?.hi);
                        const radiusClass = isHi
                          ? !prevHi && !nextHi
                            ? "rounded-[4px]"
                            : !prevHi
                              ? "rounded-t-[4px]"
                              : !nextHi
                                ? "rounded-b-[4px]"
                                : "rounded-none"
                          : "";
                        return (
                          <div
                            key={line.n}
                            className={cn(
                              "flex gap-2.5 px-2 py-0.5 whitespace-pre sm:gap-3",
                              radiusClass,
                              isHi
                                ? "bg-[color-mix(in_srgb,var(--rf-lp-accent)_14%,transparent)] text-[var(--rf-lp-ink)]"
                                : "text-[var(--rf-lp-muted)]"
                            )}
                          >
                            <span className="w-5 shrink-0 select-none text-right tabular-nums text-[var(--rf-lp-muted)] sm:w-6">
                              {line.n}
                            </span>
                            <span>{line.text}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div
            key={activeStep.id}
            className={cn(
              "flex h-[168px] flex-col justify-center bg-[var(--rf-lp-surface-soft)]/50 p-5 md:h-[296px] lg:p-6",
              panelAnimClass
            )}
          >
            <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--rf-lp-muted)]">
              Step {stepIdx + 1} of 4
            </span>
            <h2 className="mt-2 text-[19px] leading-[1.25] font-semibold tracking-[-0.02em] text-[var(--rf-lp-ink)] sm:text-[20px]">
              {activeStep.title}
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--rf-lp-muted)]">
              {activeStep.body}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
});

const LazyStickerFlood = lazy(() => import("@/components/ui/sticker-flood"));

function LazyStackStage({ headingId }) {
  const stageRef = useRef(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || shouldLoad) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoad(true);
          io.disconnect();
        }
      },
      { rootMargin: "160px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shouldLoad]);

  return (
    <div
      ref={stageRef}
      className="relative h-[46svh] min-h-[340px] w-full overflow-hidden sm:h-[60svh]"
    >
      {/* Heading sits behind the transparent WebGL2 canvas so pouring/bouncing stickers pass over it */}
      <div
        data-reveal="shown"
        className="pointer-events-none absolute inset-x-0 top-9 z-0 flex flex-col items-center px-4 text-center sm:top-[76px]"
      >
        <h2
          id={headingId}
          style={{ color: "var(--rf-lp-dark-ink)" }}
          className="max-w-[920px] text-balance text-[clamp(2.4rem,7vw,5.25rem)] leading-[1] font-bold tracking-[-0.035em]"
        >
          Speaks your stack.
        </h2>
      </div>

      {shouldLoad ? (
        <Suspense fallback={<div className="h-full w-full" aria-hidden="true" />}>
          <LazyStickerFlood className="relative z-10 h-full w-full" />
        </Suspense>
      ) : (
        <div className="relative z-10 h-full w-full" aria-hidden="true" />
      )}
    </div>
  );
}

export default function LandingPage({ isDark = false, onToggleTheme, onOpenAuth }) {
  const reducedMotion = usePrefersReducedMotion();
  const rootRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);

  // Evidence interactive card state (with directional snippet slide)
  const [activeEvidenceIdx, setActiveEvidenceIdx] = useState(0);
  const [evidenceDir, setEvidenceDir] = useState(1);
  const [evidenceHasSwitched, setEvidenceHasSwitched] = useState(false);

  // Persona tabs + sliding indicator (x, y, w, h for wrapped mobile rows)
  const [activeCaseIdx, setActiveCaseIdx] = useState(0);
  const [caseDir, setCaseDir] = useState(1);
  const [caseHasSwitched, setCaseHasSwitched] = useState(false);
  const tabListRef = useRef(null);
  const tabRefs = useRef([]);
  const [indicator, setIndicator] = useState({ x: 0, y: 0, w: 0, h: 0, ready: false });

  // FAQ accordion
  const [openFaqIdx, setOpenFaqIdx] = useState(0);
  const baseId = useId();

  // Sticky nav background & border on scroll
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Safe progressive-enhancement reveal: mutate dataset directly without triggering a full-page React re-render,
  // and batch all geometry reads before writes to avoid forced layout thrashing.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reducedMotion || typeof IntersectionObserver === "undefined") {
      if (root) root.dataset.revealReady = "false";
      return undefined;
    }

    const targets = Array.from(root.querySelectorAll("[data-reveal]"));
    if (targets.length === 0) return undefined;

    const vh = window.innerHeight || 900;
    const states = targets.map((el) => (el.getBoundingClientRect().top < vh * 0.96 ? "shown" : "hidden"));
    targets.forEach((el, i) => {
      el.dataset.reveal = states[i];
    });
    root.dataset.revealReady = "true";

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.dataset.reveal = "shown";
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -32px 0px" }
    );

    targets.forEach((el) => {
      if (el.dataset.reveal === "hidden") observer.observe(el);
    });

    // Safety fallback: ensure nothing remains hidden if scrolling jumps or observer stalls.
    const safety = setTimeout(() => {
      const hidden = targets.filter((el) => el.dataset.reveal === "hidden");
      const visible = hidden.map((el) => el.getBoundingClientRect().top < vh * 1.15);
      hidden.forEach((el, i) => {
        if (visible[i]) el.dataset.reveal = "shown";
      });
    }, 1500);

    return () => {
      clearTimeout(safety);
      observer.disconnect();
    };
  }, [reducedMotion]);

  // Update sliding indicator position (both X & Y so wrapped mobile tabs stay aligned).
  const syncIndicator = useCallback(() => {
    const activeEl = tabRefs.current[activeCaseIdx];
    const listEl = tabListRef.current;
    if (!activeEl || !listEl) return;
    setIndicator({
      x: activeEl.offsetLeft,
      y: activeEl.offsetTop,
      w: activeEl.offsetWidth,
      h: activeEl.offsetHeight,
      ready: true,
    });
  }, [activeCaseIdx]);

  useLayoutEffect(() => {
    syncIndicator();
  }, [syncIndicator]);

  useEffect(() => {
    const listEl = tabListRef.current;
    window.addEventListener("resize", syncIndicator);
    let ro = null;
    if (listEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(syncIndicator);
      ro.observe(listEl);
    }
    document.fonts?.ready?.then(syncIndicator).catch(() => {});
    return () => {
      window.removeEventListener("resize", syncIndicator);
      ro?.disconnect();
    };
  }, [syncIndicator]);

  function handleNavClick(e, targetId) {
    e.preventDefault();
    if (targetId === "top") {
      window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      return;
    }
    const el = document.getElementById(targetId);
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    try {
      window.history.replaceState(null, "", `#${targetId}`);
    } catch {
      // Ignore history restriction.
    }
  }

  function selectEvidence(idx) {
    if (idx === activeEvidenceIdx) return;
    setEvidenceDir(idx > activeEvidenceIdx ? 1 : -1);
    setEvidenceHasSwitched(true);
    setActiveEvidenceIdx(idx);
  }

  function selectCase(idx) {
    if (idx === activeCaseIdx) return;
    setCaseDir(idx > activeCaseIdx ? 1 : -1);
    setCaseHasSwitched(true);
    setActiveCaseIdx(idx);
  }

  function handleTabKeyDown(e, idx) {
    let nextIdx = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % USE_CASES.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + USE_CASES.length) % USE_CASES.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = USE_CASES.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    selectCase(nextIdx);
    tabRefs.current[nextIdx]?.focus();
  }

  const activeEvidence = EVIDENCE_ITEMS[activeEvidenceIdx];
  const activeCase = USE_CASES[activeCaseIdx];

  return (
    <div
      ref={rootRef}
      data-reveal-ready="false"
      className="rf-landing-shell"
    >
      {/* Skip link for keyboard accessibility */}
      <a
        href="#rf-lp-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-[8px] focus:bg-[var(--rf-lp-accent)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-[var(--rf-lp-on-accent)]"
      >
        Skip to main content
      </a>

      {/* Sticky Top Navigation (fits logo + theme toggle + 2 CTAs on one row at 360px) */}
      <header
        data-scrolled={scrolled ? "true" : "false"}
        className="rf-lp-nav sticky top-0 z-40 w-full"
      >
        <div className="mx-auto flex h-[64px] max-w-[1160px] items-center justify-between gap-2 px-3 sm:h-[72px] sm:px-6">
          <a
            href="#top"
            onClick={(e) => handleNavClick(e, "top")}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[8px] pr-1 text-[15px] font-semibold tracking-tight text-[var(--rf-lp-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] sm:gap-2 sm:text-[16px]"
          >
            <BrandMark />
            <span>RepoFetch</span>
          </a>

          <nav aria-label="Primary" className="hidden items-center gap-6 md:flex">
            <a
              href="#how-it-works"
              onClick={(e) => handleNavClick(e, "how-it-works")}
              className="rounded-[6px] py-1 text-[14px] font-medium text-[var(--rf-lp-muted)] transition-colors hover:text-[var(--rf-lp-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
            >
              How it works
            </a>
            <a
              href="#features"
              onClick={(e) => handleNavClick(e, "features")}
              className="rounded-[6px] py-1 text-[14px] font-medium text-[var(--rf-lp-muted)] transition-colors hover:text-[var(--rf-lp-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
            >
              Features
            </a>
            <a
              href="#faq"
              onClick={(e) => handleNavClick(e, "faq")}
              className="rounded-[6px] py-1 text-[14px] font-medium text-[var(--rf-lp-muted)] transition-colors hover:text-[var(--rf-lp-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
            >
              FAQ
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                title={isDark ? "Switch to light theme" : "Switch to dark theme"}
                aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
                className="rf-pressable rf-keycap relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] text-[var(--rf-lp-ink)] transition-colors hover:border-[var(--rf-lp-border-strong)] hover:bg-[var(--rf-lp-surface-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] after:absolute after:-inset-1 after:content-[''] sm:after:inset-0"
              >
                {isDark ? (
                  <Sun className="h-4 w-4" strokeWidth={1.8} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.8} />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAuth?.("signin")}
              className="rf-pressable rf-keycap relative inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] px-2.5 text-[13px] font-medium whitespace-nowrap text-[var(--rf-lp-ink)] transition-colors hover:border-[var(--rf-lp-border-strong)] hover:bg-[var(--rf-lp-surface-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] sm:px-3.5 sm:after:inset-0"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth?.("signup")}
              className="rf-pressable relative inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--rf-lp-accent)] px-2.5 text-[13px] font-medium whitespace-nowrap text-[var(--rf-lp-on-accent)] transition-colors hover:bg-[var(--rf-lp-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] sm:px-4 sm:after:inset-0"
            >
              Get started
            </button>
          </div>
        </div>
        <span aria-hidden="true" className="rf-lp-scroll-progress" />
      </header>

      <main id="rf-lp-main">
        {/* HERO */}
        <section id="top" className="mx-auto max-w-[1160px] px-4 pt-12 pb-0 text-center sm:px-6 sm:pt-20">
          <ScrambleHeading
            text="Ask your code. Check the source."
            reducedMotion={reducedMotion}
            className="mx-auto max-w-[780px] text-balance text-[40px] leading-[1.06] font-bold tracking-[-0.028em] text-[var(--rf-lp-ink)] sm:text-[58px]"
          />

          <p
            data-reveal="shown"
            style={{ "--rf-reveal-delay": "120ms" }}
            className="mx-auto mt-5 max-w-[580px] text-balance text-[15.5px] leading-[1.55] text-[var(--rf-lp-muted)] sm:text-[17px]"
          >
            Ask questions across public GitHub repositories and uploaded documents, then open the exact retrieved lines or page yourself.
          </p>

          <div
            data-reveal="shown"
            style={{ "--rf-reveal-delay": "180ms" }}
            className="mt-7 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              onClick={() => onOpenAuth?.("signup")}
              className="rf-pressable inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--rf-lp-accent)] px-5 text-[14.5px] font-medium text-[var(--rf-lp-on-accent)] transition-colors hover:bg-[var(--rf-lp-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
            >
              <span>Get started</span>
              <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth?.("signin")}
              className="rf-pressable rf-keycap inline-flex min-h-11 cursor-pointer items-center rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] px-5 text-[14.5px] font-medium text-[var(--rf-lp-ink)] transition-colors hover:border-[var(--rf-lp-border-strong)] hover:bg-[var(--rf-lp-surface-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
            >
              Sign in
            </button>
          </div>

          {/* Step strip (Paste, Index, Ask, Verify) */}
          <HeroDemo reducedMotion={reducedMotion} />
        </section>

        {/* BUILT FOR — Full-bleed edge-to-edge interactive StickerFlood band with heading behind stickers */}
        <section
          aria-labelledby={`${baseId}-built-for`}
          style={{ backgroundColor: "var(--rf-lp-dark-bg)", color: "var(--rf-lp-dark-ink)" }}
          className="w-full"
        >
          <LazyStackStage headingId={`${baseId}-built-for`} />
        </section>

        {/* PROBLEMS (3 tonal pastel cards) */}
        <section id="how-it-works" className="mx-auto max-w-[1160px] scroll-mt-16 px-4 py-20 sm:scroll-mt-[72px] sm:px-6 sm:py-[88px]">
          <div data-reveal="shown" className="mx-auto mb-10 max-w-[560px] text-center sm:mb-12">
            <h2 className="text-balance text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] text-[var(--rf-lp-ink)] sm:text-[34px]">
              The problems we kept running into.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {[
              {
                Icon: FolderGit2,
                bg: "var(--rf-lp-card-amber)",
                ink: "var(--rf-lp-card-amber-ink)",
                title: "Unfamiliar codebases",
                body: "Opening dozens of tabs just to trace where a route, config, or auth check actually lives.",
              },
              {
                Icon: Quote,
                bg: "var(--rf-lp-card-mint)",
                ink: "var(--rf-lp-card-mint-ink)",
                title: "Answers without sources",
                body: "Confident-sounding AI summaries that leave you guessing which file or line they came from.",
              },
              {
                Icon: FileSearch,
                bg: "var(--rf-lp-card-slate)",
                ink: "var(--rf-lp-card-slate-ink)",
                title: "Searching long documents",
                body: "Digging through scanned PDFs, tables, or mixed English, Hindi, and Marathi pages by hand.",
              },
            ].map(({ Icon, bg, ink, title, body }, i) => (
              <MovableCard
                key={title}
                data-reveal="shown"
                slotStyle={{ "--rf-reveal-delay": `${i * 80}ms` }}
                surfaceStyle={{ backgroundColor: bg }}
                surfaceClassName="rounded-[16px] border border-[var(--rf-lp-card-border)] p-7 shadow-[var(--rf-lp-shadow-card)]"
                maxTilt={5}
                maxDrag={14}
                reducedMotion={reducedMotion}
              >
                <div
                  style={{ color: ink, backgroundColor: "color-mix(in srgb, currentColor 11%, transparent)" }}
                  className="rf-lp-card-icon mb-5 inline-flex h-10 w-10 items-center justify-center rounded-[10px]"
                >
                  <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                </div>
                <h3 className="text-[16.5px] font-semibold text-[var(--rf-lp-ink)]">{title}</h3>
                <p className="mt-2 text-[14px] leading-[1.6] text-[var(--rf-lp-muted)]">{body}</p>
              </MovableCard>
            ))}
          </div>
        </section>

        {/* WHY REPOFETCH (4 borderless feature columns) */}
        <section
          id="features"
          className="scroll-mt-16 border-t border-[var(--rf-lp-border)] py-20 sm:scroll-mt-[72px] sm:py-[88px]"
        >
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6">
            <div data-reveal="shown" className="mx-auto mb-10 max-w-[560px] text-center sm:mb-12">
              <h2 className="text-balance text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] text-[var(--rf-lp-ink)] sm:text-[34px]">
                Less digging. Clearer sources.
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  Icon: Code2,
                  title: "Exact line citations",
                  body: "Every citation chip points to retrieved code lines or a document page so you can inspect the source directly.",
                },
                {
                  Icon: ShieldAlert,
                  title: "Says \"I don't know\"",
                  body: "When retrieved snippets don't clear the relevance bar, RepoFetch refuses instead of fabricating an answer.",
                },
                {
                  Icon: Languages,
                  title: "Hindi & Marathi docs",
                  body: "Vision OCR and Devanagari-aware keyword search cover English, Hindi, and Marathi across 2 scripts.",
                },
                {
                  Icon: Lock,
                  title: "Isolated per user",
                  body: "Postgres FORCE RLS isolates documents between users. Text and page images are sent to Google's Gemini API.",
                },
              ].map(({ Icon, title, body }, i) => (
                <div
                  key={title}
                  data-reveal="shown"
                  style={{ "--rf-reveal-delay": `${i * 60}ms` }}
                  className="rf-lp-feature-item text-left"
                >
                  <div className="rf-lp-feature-icon mb-4 inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-[var(--rf-lp-accent-soft)] text-[var(--rf-lp-accent-ink)]">
                    <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                  </div>
                  <h3 className="text-[16px] font-semibold text-[var(--rf-lp-ink)]">{title}</h3>
                  <p className="mt-2 text-[14px] leading-[1.6] text-[var(--rf-lp-muted)]">{body}</p>
                </div>
              ))}
            </div>

            <div className="mx-auto mt-10 flex max-w-[820px] items-start gap-2.5 rounded-[12px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] px-4 py-3 text-[13px] leading-[1.55] text-[var(--rf-lp-muted)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-lp-accent-ink)]" strokeWidth={1.8} aria-hidden="true" />
              <p className="text-balance">
                <strong className="font-semibold text-[var(--rf-lp-ink)]">Gemini API processing notice:</strong>{" "}
                On Gemini&apos;s free (unpaid) tier, Google may use and review submitted content to improve its products. Do not upload sensitive, confidential, or personal files.
              </p>
            </div>
          </div>
        </section>

        {/* EVIDENCE CARD (split section) */}
        <section className="border-t border-[var(--rf-lp-border)] py-20 sm:py-[88px]">
          <div className="mx-auto grid max-w-[1160px] grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
            <div data-reveal="shown">
              <h2 className="text-balance text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] text-[var(--rf-lp-ink)] sm:text-[34px]">
                Every citation links back to retrieved lines.
              </h2>
              <p className="mt-4 text-[15.5px] leading-[1.6] text-[var(--rf-lp-muted)]">
                Server checks confirm each citation points to a chunk actually retrieved for your question — not that the answer is guaranteed error-free. Click any citation chip to inspect the surrounding code yourself.
              </p>
              <ul className="mt-6 space-y-3 text-[14.5px] text-[var(--rf-lp-ink)]">
                {[
                  "Open surrounding context lines in the Shiki source viewer",
                  "Unchanged chunks keep their citation IDs on re-index",
                  "Stale citations warn you when code changed since the answer",
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-lp-accent-ink)]" strokeWidth={2} aria-hidden="true" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div
              data-active-idx={activeEvidenceIdx}
              className="rf-lp-evidence-deck relative"
            >
              <div aria-hidden="true" className="rf-lp-evidence-peek" />
              <MovableCard
                data-reveal="shown"
                slotStyle={{ "--rf-reveal-delay": "100ms" }}
                surfaceClassName="rounded-[16px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] p-5 shadow-[var(--rf-lp-shadow-card)] sm:p-6"
                maxTilt={3}
                maxDrag={20}
                reducedMotion={reducedMotion}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--rf-lp-accent-soft)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--rf-lp-accent-ink)]">
                    Example
                  </span>
                  <span className="font-mono text-[12px] text-[var(--rf-lp-muted)]">
                    {activeEvidence.file} · {activeEvidence.range}
                  </span>
                </div>

                <p className="text-[14.5px] leading-relaxed text-[var(--rf-lp-ink)]">
                  Tokens are checked via EdDSA JWKS verification{" "}
                  <button
                    type="button"
                    onClick={() => selectEvidence(0)}
                    aria-pressed={activeEvidenceIdx === 0}
                    title="Inspect backend/app/auth.py L28-L35"
                    className={cn(
                      "rf-pressable relative mx-0.5 inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-[var(--rf-radius-chip)] px-1.5 align-middle font-mono text-[12px] leading-none font-medium tabular-nums after:absolute after:-inset-[10px] after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] lg:after:inset-0",
                      activeEvidenceIdx === 0
                        ? "bg-[var(--rf-lp-accent)] text-[var(--rf-lp-on-accent)]"
                        : "border border-[var(--rf-lp-border-strong)] bg-[var(--rf-lp-surface)] text-[var(--rf-lp-ink)] shadow-[var(--rf-shadow-key)] hover:bg-[var(--rf-lp-surface-soft)]"
                    )}
                  >
                    1
                  </button>{" "}
                  and user chats are isolated with Postgres FORCE{" "}
                  <span className="whitespace-nowrap">
                    RLS{" "}
                    <button
                      type="button"
                      onClick={() => selectEvidence(1)}
                      aria-pressed={activeEvidenceIdx === 1}
                      title="Inspect backend/app/schema.py L176-L181"
                      className={cn(
                        "rf-pressable relative ml-0.5 inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-[var(--rf-radius-chip)] px-1.5 align-middle font-mono text-[12px] leading-none font-medium tabular-nums after:absolute after:-inset-[10px] after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] lg:after:inset-0",
                        activeEvidenceIdx === 1
                          ? "bg-[var(--rf-lp-accent)] text-[var(--rf-lp-on-accent)]"
                          : "border border-[var(--rf-lp-border-strong)] bg-[var(--rf-lp-surface)] text-[var(--rf-lp-ink)] shadow-[var(--rf-shadow-key)] hover:bg-[var(--rf-lp-surface-soft)]"
                      )}
                    >
                      2
                    </button>
                    .
                  </span>
                </p>

                <div
                  role="region"
                  tabIndex={0}
                  aria-label="Cited code snippet"
                  className="mt-4 overflow-x-auto rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] font-mono text-[12px] leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
                >
                  <div
                    key={activeEvidence.num}
                    className={cn(
                      "w-max min-w-full p-3",
                      evidenceHasSwitched &&
                        (evidenceDir >= 0 ? "rf-lp-dir-forward" : "rf-lp-dir-back")
                    )}
                  >
                    <div className="mb-2 border-b border-[var(--rf-lp-border)] pb-1.5 text-[12px] text-[var(--rf-lp-muted)]">
                      {activeEvidence.symbol}
                    </div>
                    <div
                      data-rf-evidence-highlight="true"
                      className="rounded-[6px] bg-[color-mix(in_srgb,var(--rf-lp-accent)_11%,transparent)] py-1"
                    >
                      {activeEvidence.lines.map((l) => (
                        <div
                          key={`${activeEvidence.num}-${l.n}`}
                          className="flex gap-3 px-2 py-0.5 whitespace-pre text-[var(--rf-lp-ink)]"
                        >
                          <span className="w-7 shrink-0 select-none text-right tabular-nums text-[var(--rf-lp-muted)]">
                            {l.n}
                          </span>
                          <span>{l.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </MovableCard>
            </div>
          </div>
        </section>

        {/* USE CASES TABS (with arrow keys + CSS sliding indicator) */}
        <section className="border-t border-[var(--rf-lp-border)] py-20 sm:py-[88px]">
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6">
            <div data-reveal="shown" className="mx-auto mb-9 max-w-[560px] text-center sm:mb-10">
              <h2 className="text-balance text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] text-[var(--rf-lp-ink)] sm:text-[34px]">
                Built for how you read and learn.
              </h2>
            </div>

            <div className="mb-10 flex justify-center">
              <div
                ref={tabListRef}
                role="tablist"
                aria-label="RepoFetch use cases"
                className="relative inline-flex max-w-full flex-wrap justify-center gap-1 rounded-[20px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] p-1 sm:rounded-full"
              >
                {indicator.ready && (
                  <span
                    aria-hidden="true"
                    data-rf-tab-indicator="true"
                    style={{
                      transform: `translate(${indicator.x}px, ${indicator.y}px)`,
                      width: `${indicator.w}px`,
                      height: `${indicator.h}px`,
                    }}
                    className="rf-lp-tab-indicator pointer-events-none absolute top-0 left-0 rounded-full bg-[var(--rf-lp-ink)] shadow-[0_1px_2px_rgba(0,0,0,0.12)] transition-[transform,width,height] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                  />
                )}
                {USE_CASES.map((uc, idx) => {
                  const selected = idx === activeCaseIdx;
                  return (
                    <button
                      key={uc.id}
                      ref={(el) => {
                        tabRefs.current[idx] = el;
                      }}
                      id={`${baseId}-tab-${uc.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls={`${baseId}-panel-${uc.id}`}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => selectCase(idx)}
                      onKeyDown={(e) => handleTabKeyDown(e, idx)}
                      className={cn(
                        "relative z-10 min-h-11 cursor-pointer rounded-full px-3.5 text-[13.5px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)] sm:min-h-9 sm:px-4",
                        selected
                          ? "text-[var(--rf-lp-bg)]"
                          : "text-[var(--rf-lp-muted)] hover:text-[var(--rf-lp-ink)]"
                      )}
                    >
                      {uc.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              key={activeCase.id}
              id={`${baseId}-panel-${activeCase.id}`}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${activeCase.id}`}
              className={cn(
                "grid grid-cols-1 items-center gap-10 md:grid-cols-2 md:gap-14",
                caseHasSwitched
                  ? caseDir >= 0
                    ? "rf-lp-dir-forward"
                    : "rf-lp-dir-back"
                  : ""
              )}
            >
              <div>
                <h3 className="text-[22px] leading-[1.25] font-semibold tracking-[-0.02em] text-[var(--rf-lp-ink)]">
                  {activeCase.title}
                </h3>
                <p className="mt-3 text-[15px] leading-[1.6] text-[var(--rf-lp-muted)]">
                  {activeCase.description}
                </p>
                <ul className="mt-5 max-w-[46ch] space-y-2.5 text-[14.5px] text-pretty text-[var(--rf-lp-ink)]">
                  {activeCase.bullets.map((b) => {
                    const parts = b.split(/(\[unclear\])/g);
                    return (
                      <li key={b} className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-lp-accent-ink)]" strokeWidth={2} aria-hidden="true" />
                        <span>
                          {parts.map((part, idx) =>
                            part === "[unclear]" ? (
                              <code
                                key={idx}
                                className="rounded-[4px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] px-1 py-0.5 font-mono text-[12.5px] whitespace-nowrap text-[var(--rf-lp-ink)]"
                              >
                                [unclear]
                              </code>
                            ) : (
                              <span key={idx}>{part}</span>
                            )
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <MovableCard
                surfaceClassName="rounded-[16px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface-soft)] p-6 shadow-[var(--rf-lp-shadow-card)]"
                maxTilt={3.5}
                maxDrag={12}
                reducedMotion={reducedMotion}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full bg-[var(--rf-lp-accent-soft)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--rf-lp-accent-ink)]">
                    Example
                  </span>
                  <span className="font-mono text-[12px] text-[var(--rf-lp-muted)]">
                    {activeCase.exampleMeta.replace(/^Example\s*·\s*/i, "")}
                  </span>
                </div>
                <p className="mt-3 rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] px-3.5 py-2.5 text-[14px] font-medium text-[var(--rf-lp-ink)]">
                  {activeCase.examplePrompt}
                </p>
                <p className="mt-3 text-[14px] leading-relaxed text-[var(--rf-lp-muted)]">
                  {activeCase.exampleResult}
                </p>
              </MovableCard>
            </div>
          </div>
        </section>

        {/* DARK 3-FACT BAND (strictly verified README facts, #34D399 on dark!) */}
        <section
          style={{ backgroundColor: "var(--rf-lp-dark-bg)", color: "var(--rf-lp-dark-ink)" }}
          className="w-full py-20 sm:py-[88px]"
        >
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6">
            <div data-reveal="shown" className="mx-auto mb-10 max-w-[560px] text-center sm:mb-12">
              <h2
                style={{ color: "var(--rf-lp-dark-ink)" }}
                className="text-balance text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] sm:text-[34px]"
              >
                Grounded architecture, no hype.
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {[
                {
                  value: "14",
                  label: "Tree-sitter parsers (including JSX and TSX), plus line-window fallback for configs and notebooks.",
                },
                {
                  value: "3",
                  label: "OCR languages (English, Hindi, Marathi) in 2 scripts (Latin and Devanagari).",
                },
                {
                  value: "0",
                  label: "Lines of cloned repository code executed during ingestion or Q&A.",
                },
              ].map((stat, i) => (
                <MovableCard
                  key={stat.value}
                  data-reveal="shown"
                  tone="dark"
                  slotStyle={{ "--rf-reveal-delay": `${i * 80}ms` }}
                  surfaceStyle={{
                    backgroundColor: "var(--rf-lp-dark-card)",
                    borderColor: "var(--rf-lp-dark-border)",
                  }}
                  surfaceClassName="rounded-[16px] border p-7 shadow-[var(--rf-lp-shadow-card)]"
                  maxTilt={4}
                  maxDrag={10}
                  reducedMotion={reducedMotion}
                >
                  <div
                    style={{ color: "var(--rf-lp-dark-accent)" }}
                    className="text-[36px] leading-none font-semibold tracking-[-0.03em] tabular-nums"
                  >
                    {stat.value}
                  </div>
                  <p
                    style={{ color: "var(--rf-lp-dark-muted)" }}
                    className="mt-3 text-[14px] leading-relaxed"
                  >
                    {stat.label}
                  </p>
                </MovableCard>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="mx-auto max-w-[1160px] px-4 py-20 text-center sm:px-6 sm:py-[88px]">
          <div data-reveal="shown" className="mx-auto max-w-[560px]">
            <h2 className="text-balance text-[28px] leading-[1.16] font-semibold tracking-[-0.025em] text-[var(--rf-lp-ink)] sm:text-[36px]">
              Paste a repo. Start asking.
            </h2>
            <p className="mx-auto mt-3 max-w-[460px] text-balance text-[15.5px] leading-[1.6] text-[var(--rf-lp-muted)]">
              Sign in with email, Google, or GitHub. Free-tier daily limits apply per account.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth?.("signup")}
                className="rf-pressable inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] bg-[var(--rf-lp-accent)] px-5 text-[14.5px] font-medium text-[var(--rf-lp-on-accent)] transition-colors hover:bg-[var(--rf-lp-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
              >
                <span>Get started</span>
                <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth?.("signin")}
                className="rf-pressable rf-keycap inline-flex min-h-11 cursor-pointer items-center rounded-[10px] border border-[var(--rf-lp-border)] bg-[var(--rf-lp-surface)] px-5 text-[14.5px] font-medium text-[var(--rf-lp-ink)] transition-colors hover:border-[var(--rf-lp-border-strong)] hover:bg-[var(--rf-lp-surface-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
              >
                Sign in
              </button>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-16 border-t border-[var(--rf-lp-border)] py-20 sm:scroll-mt-[72px] sm:py-[88px]">
          <div className="mx-auto max-w-[740px] px-4 sm:px-6">
            <div data-reveal="shown" className="mb-10 text-center">
              <h2 className="text-balance text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] text-[var(--rf-lp-ink)] sm:text-[34px]">
                Frequently asked questions
              </h2>
            </div>

            <div className="border-t border-[var(--rf-lp-border)]">
              {FAQ_ITEMS.map((item, idx) => {
                const open = openFaqIdx === idx;
                const panelId = `${baseId}-faq-${idx}`;
                return (
                  <div key={item.q} className="border-b border-[var(--rf-lp-border)]">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={panelId}
                      onClick={() => setOpenFaqIdx(open ? -1 : idx)}
                      className="group flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 py-4 text-left text-[15.5px] font-semibold text-[var(--rf-lp-ink)] transition-colors hover:text-[var(--rf-lp-accent-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-accent)]"
                    >
                      <span>{item.q}</span>
                      <Plus
                        className={cn(
                          "h-4.5 w-4.5 shrink-0 text-[var(--rf-lp-muted)] transition-transform duration-200 group-hover:text-[var(--rf-lp-accent-ink)]",
                          open && "rotate-45 text-[var(--rf-lp-ink)]"
                        )}
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    </button>
                    <div
                      id={panelId}
                      role="region"
                      aria-hidden={!open}
                      data-open={open ? "true" : "false"}
                      className="rf-lp-accordion-panel"
                    >
                      <div className="rf-lp-accordion-inner">
                        <p className="max-w-[64ch] pb-5 text-[14.5px] leading-[1.65] text-[var(--rf-lp-muted)]">
                          {item.a}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer (full-bleed dark band) */}
      <footer
        style={{ backgroundColor: "var(--rf-lp-dark-bg)", color: "var(--rf-lp-dark-ink)" }}
        className="w-full pt-16 pb-8"
      >
        <div className="mx-auto max-w-[1160px] px-4 sm:px-6">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 font-semibold">
                <BrandMark tone="dark" />
                <span>RepoFetch</span>
              </div>
              <p
                style={{ color: "var(--rf-lp-dark-muted)" }}
                className="max-w-[260px] text-[13.5px] leading-relaxed"
              >
                Ask questions over public GitHub repos and uploaded documents, and inspect the retrieved lines or page yourself.
              </p>
            </div>

            <div>
              <p
                style={{ color: "var(--rf-lp-dark-muted)" }}
                className="mb-2 text-[13px] font-medium sm:mb-3"
              >
                Product
              </p>
              <ul className="space-y-0.5 text-[14px] sm:space-y-2">
                <li>
                  <a
                    href="#how-it-works"
                    onClick={(e) => handleNavClick(e, "how-it-works")}
                    className="inline-flex min-h-11 items-center rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                    style={{ color: "var(--rf-lp-dark-ink)" }}
                  >
                    How it works
                  </a>
                </li>
                <li>
                  <a
                    href="#features"
                    onClick={(e) => handleNavClick(e, "features")}
                    className="inline-flex min-h-11 items-center rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                    style={{ color: "var(--rf-lp-dark-ink)" }}
                  >
                    Features
                  </a>
                </li>
                <li>
                  <a
                    href="#faq"
                    onClick={(e) => handleNavClick(e, "faq")}
                    className="inline-flex min-h-11 items-center rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                    style={{ color: "var(--rf-lp-dark-ink)" }}
                  >
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <p
                style={{ color: "var(--rf-lp-dark-muted)" }}
                className="mb-2 text-[13px] font-medium sm:mb-3"
              >
                Account
              </p>
              <ul className="space-y-0.5 text-[14px] sm:space-y-2">
                <li>
                  <button
                    type="button"
                    onClick={() => onOpenAuth?.("signin")}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                    style={{ color: "var(--rf-lp-dark-ink)" }}
                  >
                    Sign in
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onOpenAuth?.("signup")}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                    style={{ color: "var(--rf-lp-dark-ink)" }}
                  >
                    Get started
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <p
                style={{ color: "var(--rf-lp-dark-muted)" }}
                className="mb-2 text-[13px] font-medium sm:mb-3"
              >
                Links
              </p>
              <ul className="space-y-0.5 text-[14px] sm:space-y-2">
                {REPO_URL && (
                  <li>
                    <a
                      href={REPO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                      style={{ color: "var(--rf-lp-dark-ink)" }}
                    >
                      <GitHubMark className="h-4 w-4" />
                      <span>GitHub</span>
                    </a>
                  </li>
                )}
                <li>
                  <a
                    href={REPO_URL ? `${REPO_URL}/issues` : "#faq"}
                    target={REPO_URL ? "_blank" : undefined}
                    rel={REPO_URL ? "noopener noreferrer" : undefined}
                    className="inline-flex min-h-11 items-center rounded-[4px] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-lp-dark-accent)] sm:min-h-0"
                    style={{ color: "var(--rf-lp-dark-ink)" }}
                  >
                    Contact &amp; issues
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div
            style={{ borderColor: "var(--rf-lp-dark-border)", color: "var(--rf-lp-dark-muted)" }}
            className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t pt-6 text-[12.5px]"
          >
            <span>© {new Date().getFullYear()} RepoFetch</span>
            <span>Documents are processed by Google&apos;s Gemini API (don&apos;t upload sensitive files).</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
