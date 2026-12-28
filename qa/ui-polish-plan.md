# RepoFetch — Phase 0 UI Polish & Motion Plan

**Branch:** `ui/polish` (clean, forked from `main` at `b3581bc`).  
**Scope:** Presentation code in `frontend/` only (`backend/`, API calls, auth, data flow, routes, security headers, and CSP remain untouched). No push, merge, or deploy without approval.  
**Status:** Phase 0 complete — **waiting for your direction choice (Direction A vs Direction B)** before editing any file in `frontend/`.

---

## 1. Verified Stack Versions & Baselines

### Installed frontend versions (`frontend/package.json` + lockfile)
| Package | Installed | Notes |
|---|---|---|
| `react` / `react-dom` | `19.3.1` | Supports native `<ViewTransition>` + `startTransition` (no upgrade needed) |
| `tailwindcss` / `@tailwindcss/vite` | `4.3.5` | Supports `@theme`, CSS custom properties, `@custom-variant` |
| `vite` / `@vitejs/plugin-react` | `6.4.6` / `4.7.0` | Current build toolchain |
| `@radix-ui/react-dialog` | `1.3.6` | Used by `Sheet`, `ConfirmDialog`, `IndexDetailsDialog` |
| `react-resizable-panels` | `4.28.0` | Used by `DesktopPanels` |
| `lucide-react` | `1.95.0` | UI icons (`GitHubMark` uses unmodified `simple-icons` path) |
| `shiki` | `4.8.2` | JS regex engine highlighting in `CodeViewer` |
| `@fontsource/*` | Inter `6.0.1`, JetBrains Mono `6.0.1`, Noto Sans Devanagari `6.0.0` | 10 self-hosted `.woff2` files (`297.8 KB` total) |
| `motion` | Not installed | Only add (`LazyMotion` + `domAnimation`, `~5–6 KB` gzip) if gesture/spring physics are needed |

### Build & bundle baseline (`npm --prefix frontend run build`, `5.14s`)
- Total `dist/`: `49` files, `3,662.3 KB` (includes lazy-loaded Shiki grammars)
- Main JS `index-CTJDDu9z.js`: **`861.25 kB`** (**`266.11 kB` gzip**) — budget allows **`< 40 KB`** added gzipped JS
- Main CSS `index-BtzYeTp7.css`: **`47.85 kB`** (**`9.10 kB` gzip**)
- Self-hosted fonts: `10` `.woff2` files (`297.8 KB`, Latin + Devanagari only)

### Test & performance baselines (zero `frontend/` edits)
- **Playwright (`04`, `05`, `06`, `07` across Chromium, Firefox, WebKit):** **`40 passed, 2 skipped`** (`57.5s`). `0` serious/critical axe-core WCAG 2.2 AA violations across all 18 browser × viewport × theme combos.
- **`04-perf.spec.js` (Chromium):**
  - 200-message render: `1,635 ms` (`3,607` DOM nodes)
  - 2,000-line Shiki open: `2,729 ms` (`2,052` lines rendered)
  - Panel toggle (`Alt+1` ×2): `181 ms`
  - `inpProbe.maxEventMs`: `0 ms` (probe window; full INP traces will be captured post-implementation on interactive flows)
- **Lighthouse (production build `frontend/dist`):**

| Metric | Mobile | Desktop | Target |
|---|---:|---:|---|
| Performance | **84** | **95** | Improve or hold |
| Accessibility | **100** | **100** | Hold **100** |
| Best Practices | **96** | **96** | Hold |
| SEO | **82** | **82** | Hold |
| FCP | `2.6 s` | `0.5 s` | — |
| LCP | `3.5 s` | `0.8 s` | — |
| CLS | **`0`** | **`0`** | `< 0.1` |
| TBT | `0 ms` | `0 ms` | — |
| Total Weight | `342 KiB` | `342 KiB` | — |
| Max Potential FID | `50 ms` | `20 ms` | INP `< 200 ms` |

---

## 2. Research Sources

- **React `<ViewTransition>` & `startTransition`:** [react.dev — ViewTransition](https://react.dev/reference/react/ViewTransition) (ships in React 19.3+, pairs with `startTransition`, graceful fallback when browser lacks `document.startViewTransition`).
- **Motion for React:** [motion.dev — LazyMotion & bundle reduction](https://motion.dev/docs/react-reduce-bundle-size) (`LazyMotion` + `domAnimation` + `m.*` drops initial bundle from ~33–34 KB to ~5–6 KB gzip; only needed if CSS/View Transitions cannot handle the interaction).
- **CSS platform APIs (MDN & Baseline):**
  - `@starting-style`: Baseline since `2024-08-06` (entry transitions from `display: none`).
  - `transition-behavior: allow-discrete`: note Firefox bug 1882408 (parses without transitioning `display`; discrete exits need `[data-closing]` fallback or existing Radix unmount timing).
  - `linear()` easing: Baseline since `2023-12-11` (inline only, precede with `ease-out` fallback).
  - `document.startViewTransition` & `view-transition-class`: Baseline since `2025-10-14` (Chrome 125+, Firefox 144+, Safari 18.2+; progressive enhancement).
- **Accessibility & timing:**
  - WCAG 2.2 SC 2.3.3 (Animation from Interactions), SC 2.2.2 (Pause, Stop, Hide), SC 2.3.1 (Three Flashes).
  - Nielsen Norman Group response-time limits (`< 1s`: no loader / avoid flashes; `1–10s`: keep user informed; `> 10s`: determinate progress + stage + cancel).
- **Design-system motion references:** Material 3 Expressive springs, IBM Carbon (Productive vs Expressive — RepoFetch uses Productive timing), GitHub Primer duration tokens (`micro` 100ms, `short` 200ms, `medium` 300ms).
- **Modern Web Guidance guides reviewed:** `motion`, `animate-element-entry-exit`, `physics-based-easing`, `skeleton`, `progress`, `spinner`, `natural-interactions`, `same-document-transitions`, `group-element-transitions`.

---

## 3. Full Audit of Current UI & Motion Problems

Before screenshots captured in [qa/ui-polish/before/](file:///e:/RepoFetch/qa/ui-polish/before/) at `1440×900` and `390×844` (light & dark).

### A. System, Tokens & Reduced Motion
1. **Destructive global reduced-motion rule** — [styles.css](file:///e:/RepoFetch/frontend/src/styles.css#L450-L463) sets `* { transition-duration: 0.01ms !important; }`, stops `.spin-snap` completely instead of slowing it, and omits `::view-transition-*` suppression. Should opt into motion via `@media (prefers-reduced-motion: no-preference)`, keep clear state feedback, and slow active spinners/indeterminate bars.
2. **Incomplete motion token scale** — [styles.css](file:///e:/RepoFetch/frontend/src/styles.css#L47-L49) defines only `--rf-dur-fast: 140ms`, `--rf-dur-mid: 180ms`, and one easing curve. Components scatter raw `duration-150` ([button.jsx](file:///e:/RepoFetch/frontend/src/components/ui/button.jsx#L6), [input.jsx](file:///e:/RepoFetch/frontend/src/components/ui/input.jsx#L9)). Need explicit tokens for press (`110–140ms`), menu (`160–200ms`), panel/drawer (`220–280ms`), entry ease-out, faster exit, and inline `linear()` spring.
3. **Dead CSS classes & missing tokens** — [CodeViewer.jsx](file:///e:/RepoFetch/frontend/src/components/CodeViewer.jsx#L404) applies `sweep-active` which is **undefined** in `styles.css`; [DocumentViewer.jsx](file:///e:/RepoFetch/frontend/src/components/DocumentViewer.jsx#L382) references undefined `var(--rf-shadow-card)`.
4. **Broken indeterminate progress animation** — [styles.css](file:///e:/RepoFetch/frontend/src/styles.css#L401-L403) defines `--progress-bar-animation` on `progress.rf-progress:indeterminate` **without applying `animation:`** to the bar pseudo-elements. During cloning (no percentage yet), the bar appears frozen.
5. **Focus ring coverage** — [styles.css](file:///e:/RepoFetch/frontend/src/styles.css#L181) covers `button, input, textarea, a` but omits `select, summary, [tabindex]`.

### B. Screen-by-Screen Findings (with screenshots)
- **Auth screen** ([auth-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/auth-1440-light.png), [AuthScreen.jsx](file:///e:/RepoFetch/frontend/src/components/AuthScreen.jsx))
  - Error banner uses `rounded-[20px]` (line 203), inconsistent with the rest of the `8px/12px/16px` radius system.
  - `Email` / `Password` / `Name` labels have `pl-2`, slightly misaligned with the crisp left edge of input boxes.
  - `GoogleIcon` (line 12–15) renders only a single red arc (`#EA4335`) instead of a clean full mark.
  - Active `Sign in / Sign up` tab blends into the card in light mode (no subtle surface border/shadow).
  - Fixed theme toggle button lacks `env(safe-area-inset-*)` offset on notched phones.
- **Empty home & indexing state** ([home-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/home-1440-light.png), [sidebar-indexing-390-light.png](file:///e:/RepoFetch/qa/ui-polish/before/sidebar-indexing-390-light.png))
  - Heading subtitle wraps with orphan word `"sidebar."` — apply `text-wrap: balance` / `pretty`.
  - When a repo is `cooling_down`, status appears **twice** (top status card AND row subtitle) and a small maroon stop square sits floating beside the truncated name.
  - Empty home `Index` button reads `Indexing...` and looks disabled even when no URL is typed in that field (should keep clear cue of which job is running).
  - Full-width pink `Stop indexing` box feels loud against the calm Graphite Emerald palette — calmer tonal outline or compact inline control keeps visual calm.
- **Repo chat + Code viewer** ([repo-code-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/repo-code-1440-light.png), [repo-code-1440-dark.png](file:///e:/RepoFetch/qa/ui-polish/before/repo-code-1440-dark.png), [repo-code-390-light.png](file:///e:/RepoFetch/qa/ui-polish/before/repo-code-390-light.png))
  - **Missing signature moment:** Clicking a citation chip snaps the code panel open with zero visual connection between the answer reference and the cited lines.
  - **Header seam mismatch:** `ChatPanel` header has no bottom border while `CodeViewer` header has `border-b`, creating a half-line seam at the panel divider.
  - **Mobile path truncation:** On 390px, `src/auth/verify_tok...` clips the filename; show basename cleanly with full path in `title` / sub-strip.
  - **Shiki dimming flash:** [CodeViewer.jsx](file:///e:/RepoFetch/frontend/src/components/CodeViewer.jsx#L388) fades `<pre>` to `opacity-70` during highlighting (caused contrast drop in Firefox during earlier audit).
  - **Error box styling:** [CodeViewer.jsx](file:///e:/RepoFetch/frontend/src/components/CodeViewer.jsx#L347) and [DocumentViewer.jsx](file:///e:/RepoFetch/frontend/src/components/DocumentViewer.jsx#L345) use default `rounded` (`4px`) and `font-mono` for human-readable error prose.
- **Answer "working" state & skeletons** ([repo-asking-skeleton-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/repo-asking-skeleton-1440-light.png))
  - Fake grey skeleton bars appear immediately (`0ms` delay) while waiting for an answer — visually mimics fake content lines instead of an honest, quiet "working" state.
  - All loading skeletons (`Sidebar`, `DocumentSidebar`, `ChatPanel`, `DocumentChatPanel`, `CodeViewer`, `DocumentViewer`, `App` session splash) mount with `0ms` delay, causing flashes on `< 1s` loads.
  - `DocumentSidebar` and `DocumentChatPanel` skeletons lack `role="status"` / `aria-label` (present in repo equivalents).
  - [skeleton.jsx](file:///e:/RepoFetch/frontend/src/components/ui/skeleton.jsx) uses generic Tailwind `animate-pulse` instead of token-derived shimmer guarded by `prefers-reduced-motion: no-preference` + `forced-colors` support.
- **Menus, dialogs & sheets** ([user-menu-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/user-menu-1440-light.png), [confirm-dialog-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/confirm-dialog-1440-light.png))
  - **Wrong menu origin:** `UserMenu` opens upward (`bottom-full`) yet uses `.rf-dialog-pop`, which animates **downward** (`translateY(-4px)`) instead of scaling up from the bottom-left trigger corner. `RepoRowMenu` and chat `"..."` menus also lack `transform-origin: top right`.
  - **Missing exit animations:** `ConfirmDialog`, `IndexDetailsDialog`, and all three dropdown menus pop out instantly with no exit transition.
  - **Mobile touch target bug:** `IndexDetailsDialog` close button ([Sidebar.jsx](file:///e:/RepoFetch/frontend/src/components/Sidebar.jsx#L106)) is `h-8 w-8` (`32px`) even on mobile (`< 44px`).
  - **Safe-area insets:** `SheetContent`, composers, and `AuthScreen` theme button lack `env(safe-area-inset-*)` padding. `index.html` lacks `viewport-fit=cover` (optional small HTML polish if you approve).
- **Documents & Viewer** ([docs-viewer-1440-light.png](file:///e:/RepoFetch/qa/ui-polish/before/docs-viewer-1440-light.png))
  - `ORIGINAL PAGE` / `EXTRACTED TEXT (OCR)` use loud uppercase tracked mono labels (`uppercase tracking-wider`) inconsistent with the calm minimal aesthetic.
  - Header `Documents All 2` lacks a subtle separator (`Documents · All 2`).
  - Drag-and-drop in `DocumentSidebar` flickers because `onDragLeave` fires on child nodes (needs drag-enter depth counter).
  - Limit summary wraps `"3/10"` awkwardly onto a second line; `DocumentViewer` zoom buttons use `4px` radius (`rounded`) instead of `rounded-[8px]`.
  - Original page preview sits on raw white with no subtle mat frame.
- **Interaction polish**
  - Buttons (`ui/button.jsx`) lack subtle press detent (`scale: 0.97` / `active:scale`) and fixed-width inline loading state.
  - Inline code/repo copy feedback snaps instantly between `Copy` and `Check` icons without a gentle opacity/scale swap.
  - Sidebar collapse (`260px` ↔ `56px`) mounts/unmounts abruptly via conditional branch in `DesktopPanels.jsx`.
  - Repo/document list add & remove happen abruptly with no layout transition.

---

## 4. Motion Table

| Element | Trigger | Mechanism | Properties | Duration Token | Easing Token | Exit | Reduced Motion |
|---|---|---|---|---|---|---|---|
| Buttons, citation chips, source pills | Pointer press | CSS `:active` | `scale` (`0.97` / `0.94`) | `--rf-dur-press` (`120ms`) | `--rf-ease-out` | Same, snappy | No scale; keep color/border change |
| Hover / focus-visible | Pointer / keyboard | CSS transitions | `background-color`, `border-color`, `color`, `outline` | `--rf-dur-fast` (`140ms`) | `--rf-ease-standard` | Same | Instant color swap |
| Menus (`UserMenu`, `RepoRowMenu`, chat `...`) | Click / Esc / outside | CSS `@starting-style` + `transform-origin` matching trigger | `opacity`, `scale` (`0.96→1`), `translate` (`4px` toward trigger) | `--rf-dur-menu` (`180ms`) | `--rf-ease-out` (`linear()` optional in Dir B) | `120ms` fade+scale (`[data-closing]` fallback for Firefox) | Fade only (`120ms`), no move/scale |
| `ConfirmDialog` & `IndexDetailsDialog` | Open / close | CSS animation on Radix `data-state="open|closed"` | `opacity`, `scale` (`0.97→1`) | `--rf-dur-dialog` (`220ms`) | `--rf-ease-out` | `150ms` faster ease-in | Fade only, no scale |
| Mobile `Sheet` (sidebar / viewer) | Open / close / Back | CSS transform (`data-state`) | `translateX`, overlay `opacity` | `--rf-dur-drawer` (`250ms`) | `--rf-ease-out` | `180ms` faster | Fade only, no slide |
| Inline `"New repo"` form & banners | Toggle / mount | CSS `grid-template-rows` (`0fr→1fr`) + `opacity` | `grid-template-rows`, `opacity` | `--rf-dur-menu` (`180ms`) | `--rf-ease-out` | Reverse `140ms` | Instant show/hide |
| Tab switch (`Repos` / `Documents`, `Sign in` / `Sign up`) | Click | CSS / `<ViewTransition>` sliding pill or underline | `transform`, `opacity` | `--rf-dur-menu` (`180ms`) | `--rf-ease-out` | Same | Instant switch |
| Sidebar collapse (`260px` ↔ `56px`) | Click button | CSS width/grid transition (skip animation on `Alt+1/2/3` shortcuts) | `opacity`, `transform` | `--rf-dur-panel` (`240ms`) | `--rf-ease-out` | Symmetric | Instant switch |
| List add / remove (repos & docs) | Add / delete | React `<ViewTransition>` + `view-transition-class` | Snapshot position, `opacity`, subtle `translateY` | `--rf-dur-panel` (`220ms`) | `--rf-ease-out` | `150ms` fade | Disabled (`animation: none`) |
| **Signature:** Citation click → Code / Doc viewer | Click inline chip or source row | React `<ViewTransition>` shared badge name + CSS rule sweep (Dir A) or sliding gutter track (Dir B) | Shared badge morph, `scaleY` bar / `translateY` track, subtle answer-line pulse once | `280ms` | Dir A: `cubic-bezier(0.16,1,0.3,1)` · Dir B: `linear()` spring-damped | Static settle (zero looping) | Instant jump + clear active border/background |
| Copy button icon swap | Click Copy | CSS opacity/scale swap | `opacity`, `scale` | `--rf-dur-press` (`120ms`) | `--rf-ease-out` | Reverse | Instant swap |
| Theme toggle | Click | Instant synchronized swap (existing `theme-switching`) | Instant flip — zero contrast lag | `0ms` | — | — | Instant |
| Keyboard shortcuts (`Alt+1/2/3`, `Enter`, `Esc`) | Keypress | **No decorative animation** | Instant state flip | `0ms` | — | — | Instant |

**Bundle impact:** Both pure-CSS + React 19.3 `<ViewTransition>` directions add **`~0–2 KB` gzipped JS** (no new runtime dependency required, far under the `40 KB` cap!). `motion` (`LazyMotion` + `domAnimation`, `~5–6 KB` gzip) is only needed if you explicitly ask for swipe-to-dismiss spring drag gestures on mobile sheets.

---

## 5. Loading & Progress Upgrade Plan (Existing Components Only)

- **`ui/skeleton.jsx`** — Replace `animate-pulse` with a subtle token-derived shimmer (`color-mix(in oklab, ...)`), `@media (prefers-reduced-motion: no-preference)` opt-in, `@media (forced-colors: active)` border fallback, and add a small delayed-mount wrapper (`useDelayedVisible(active, 1000)` / CSS `animation-delay: 300–1000ms` so `< 1s` loads never flash skeletons!). Add missing `role="status"` + `aria-label` in `DocumentSidebar` and `DocumentChatPanel`.
- **`ui/progress.jsx`** — Fix the broken `:indeterminate` rule so cloning/reading states visibly animate using RTL-safe `translate` + `cqi`. Add a native `<progress>` **ring/spinner variant** using `conic-gradient()` + `background-clip: border-area` with Firefox `mask-image` fallback, `forced-colors` support, and slowed `6s` rotation under `prefers-reduced-motion: reduce`.
- **Buttons** — Fixed min-width when loading so labels don't jitter width, inline native `<progress>` spinner, disabled state preventing double-submit.
- **Indexing & Uploads** — Keep real percentage + stage (`Cloning`, `Indexing`, `Cooling down (Xs)`, `OCR`, `Daily limit`), deduplicate sidebar status messaging, and clearly show cancel/stop where supported (`> 10s` operations include short plain-English stage text).
- **Answers ("working" state)** — Replace the 3 fake skeleton lines during `asking` with one quiet, honest inline line (small slow spinner + `"Searching indexed code…"` / `"Reading selected documents…"` — zero fake streaming or multi-stage timers).

---

## 6. Two Visual Directions (Interactive Prototypes)

Both directions keep **Graphite Emerald**, **Inter**, **JetBrains Mono**, **Noto Sans Devanagari**, and the minimal single-sidebar layout — neither looks like a Claude clone or generic AI template. Open the HTML files directly in your browser and **click `[1]` or `[2]`** (and toggle light/dark) to compare the motion feel!

### Direction A — **Ledger** *(Recommended)*
- **Prototype:** [direction-a.html](file:///e:/RepoFetch/qa/ui-polish/prototypes/direction-a.html) · Screenshots: [light](file:///e:/RepoFetch/qa/ui-polish/prototypes/direction-a-light.png) · [dark](file:///e:/RepoFetch/qa/ui-polish/prototypes/direction-a-dark.png)
- **Character:** Editorial monograph / annotated technical ledger. Flat paper-and-ink clarity, `1px` hairlines across unified headers, subtle left emerald index rule on cited answers, generous `66ch` measure.
- **Citations:** Squared ink-bordered index markers (`3px` radius, tabular monospace) + clean **dot-leader provenance rows** (`src/auth/verify_token_service.py ········ L10–17`).
- **Signature moment:** Clicking `[1]` or `[2]` pulses the originating answer bullet once, morphs the badge into the viewer header via `<ViewTransition>`, and sweeps a crisp `3px` emerald rule down the exact cited lines (`scaleY`), then settles silently.
- **Motion feel:** Paper-settled `cubic-bezier(0.16, 1, 0.3, 1)` deceleration, zero bounce, `0 KB` extra JS.
- **Why recommended:** RepoFetch's core value is *verifiable reading* (code & Marathi/Hindi/English docs). Ledger feels unmistakable, quiet during long reading sessions, aligns best with the existing flat hairline architecture (lower CSS churn), and keeps the code viewer visually authoritative.

### Direction B — **Instrument**
- **Prototype:** [direction-b.html](file:///e:/RepoFetch/qa/ui-polish/prototypes/direction-b.html) · Screenshots: [light](file:///e:/RepoFetch/qa/ui-polish/prototypes/direction-b-light.png) · [dark](file:///e:/RepoFetch/qa/ui-polish/prototypes/direction-b-dark.png)
- **Character:** Calibrated engineering workbench. Inset rounded panes (`14px` radius) floating over recessed tonal `#EEF2F0` / `#0A0E0C` chrome, mono metadata pill bar, tactile keycap depth.
- **Citations:** Recessed keycap badges (`6px` radius + subtle bottom lip shadow) + compact tonal source pills below answers.
- **Signature moment:** Tactile `0.92` press detent → spring-damped badge flight into the viewer header → **sliding vertical gutter highlight track** gliding smoothly between line ranges when switching citations.
- **Motion feel:** Subtle `linear()` spring-damped settle (`1.005` micro-detent, no cartoonish bounce), `0 KB` extra JS (optional `~5–6 KB` `motion/react` `LazyMotion` only if swipe gestures are desired).

---

## 7. Implementation Sequence (After You Choose)

One commit per component group on `ui/polish`:
1. **Tokens, motion primitives & reduced-motion system** (`styles.css`, `ui/skeleton.jsx`, `ui/progress.jsx`, `ui/button.jsx`, `ui/input.jsx`, optional `viewport-fit=cover` in `index.html`)
2. **Overlays, dialogs & menus** (`ui/sheet.jsx`, `ui/confirm-dialog.jsx`, `UserMenu.jsx`, `RepoRowMenu`, chat `...` menus — trigger origins, exit transitions, mobile 44px targets, safe areas)
3. **App shell & sidebars** (`DesktopPanels.jsx`, `Sidebar.jsx`, `DocumentSidebar.jsx` — smooth collapse, deduplicated indexing bar, drag depth fix, `<ViewTransition>` list add/remove)
4. **Auth screen** (`AuthScreen.jsx` — flush labels, radius consistency, tab indicator, safe-area theme toggle)
5. **Chat & signature citation moment** (`ChatPanel.jsx`, `DocumentChatPanel.jsx`, `CodeViewer.jsx`, `DocumentViewer.jsx` — quiet working state, unified headers, `<ViewTransition>` citation-to-viewer connection, Shiki opacity fix, mobile filename readability, calm document labels)
6. **Verification & report** (`npm run build`, Playwright Chromium/Firefox/WebKit, axe-core, keyboard & reduced-motion checks, CLS/INP/LoAF traces, added gzipped JS `< 40 KB`, before/after screenshots & short recordings at `1440` and `390`, light & dark, final summary)

---

## Decision Needed

1. **Which direction should we build:** **Direction A (Ledger)** *(recommended)* or **Direction B (Instrument)**? (Or a mix — e.g. Ledger's flat editorial citations + Instrument's sliding gutter track.)
2. **Optional `motion` package:** Keep pure CSS + React 19.3 `<ViewTransition>` (**~0 KB added JS**) *(recommended)*, or also install `motion` (`LazyMotion`, `~5–6 KB` gzip) for swipe gestures on mobile sheets?
3. **Safe-area viewport:** OK to add `viewport-fit=cover` to `frontend/index.html` for notched mobile safe areas?
