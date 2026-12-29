# RepoFetch — Animation Principles & UX Laws Report

Branch: `ui/polish` (fast-forwarded from `main` at `b30fb1f`, preserving Direction B — Instrument)  
Stack verified: `react@19.3.1`, `react-dom@19.3.1` (`ViewTransition` symbol confirmed exported).  
Libraries added: **None** (`motion/react` skipped per approval — pure CSS, `linear()`, React 19.3 `<ViewTransition>`, and guarded `document.startViewTransition()` only).

## Scope & Constraints Check
- Only `frontend/` and `qa/` changed — `backend/`, API contracts, auth, security headers, and CSP untouched.
- View transitions strictly `< 250ms`: `--rf-dur-cite: 220ms`, `--rf-dur-dialog: 220ms`.
- Discrete animations strictly `<= 400ms`: `--rf-dur-press: 100ms`, `--rf-dur-menu: 180ms`, `--rf-dur-panel/drawer: 250ms`, `--rf-dur-shake: 280ms`, `--rf-dur-pulse/celebrate: 380ms`.
- No View Transitions on frequent actions (typing, `Alt+1/2/3`, switching repos, polling): `<ViewTransition default="none">` wraps only repo/doc list rows during rare `startTransition` add/remove mutations.
- Rapid clicks are never lost: `runBadgeTransition` tracks `activeBadgeVt`, calls `skipTransition()`, clears stale `viewTransitionName` attributes, wraps `startViewTransition` in `try/catch`, and preserves `reqId` + `fetchSettled` guards.
- `prefers-reduced-motion: reduce` removes movement (`scale`, `translate`, shake, celebration pulse, gutter track slide, view transitions) while keeping clear state feedback (`color`, `background-color`, `border-color`, `opacity`).

## 12 Animation Principles

| Principle | Status | Component(s) | Exact Change | Test / Evidence |
|---|---|---|---|---|
| **Squash & stretch** | Applied | `styles.css`, all `.rf-pressable` / `.rf-pressable-chip` controls | Raised active press scale from `0.96` / `0.92` to `0.97` floor inside `@media (prefers-reduced-motion: no-preference)`. Never distorts text. | `08-motion-laws.spec.js` CSS rule check (`>= 0.97`) |
| **Anticipation** | Applied | `DocumentSidebar.jsx`, `styles.css` | Added `.rf-drop-zone[data-dragging="true"]` instant `scale: 0.99` + dashed emerald border on drag enter (zero added wait). Press feedback dips immediately on `:active`. | Visual + `styles.css` rule |
| **Staging** | Applied | `CodeViewer.jsx`, `styles.css` | Added recessed surface tokens `--rf-code-context` (light `#F7FAF8`, dark `#0E1311`) and dark-mode `.code-line-context .code-line-content { opacity: 0.88 }` while keeping line numbers at full contrast (`>= 5.4:1`). Cited lines sit on `--rf-cite-line` + 3px emerald bar. | `08-motion-laws.spec.js` bg contrast diff + axe-core WCAG 2.2 AA (`0` serious/critical in light & dark across 3 browsers); [light](ui-polish/motion-laws/staging-normal-1440-light.png), [dark](ui-polish/motion-laws/staging-normal-1440-dark.png) |
| **Pose to pose** | Applied | `button.jsx`, `Sidebar.jsx`, `DocumentSidebar.jsx`, `ChatPanel.jsx`, `DocumentChatPanel.jsx`, `AuthScreen.jsx`, `CodeViewer.jsx`, `DocumentViewer.jsx` | Explicit state attributes (`data-state="idle\|loading\|disabled\|selected\|paused\|error\|success\|active\|same-file"`, `aria-busy`, `aria-pressed`, `aria-invalid`, `role="alert"`) define transitions cleanly between states. | `08-motion-laws.spec.js` |
| **Follow through** | Applied | `CodeViewer.jsx`, `styles.css` | `.rf-gutter-track` slides via `linear(0, 0.45 18%, 0.96 50%, 1.005 74%, 1)` (`0.5%` overshoot, well under `2%`), preceded inline by `ease-out` fallback. | `08-motion-laws.spec.js` stop parse check (`max < 1.02`) |
| **Slow in, slow out** | Applied | `styles.css` | Shared easing tokens (`--rf-ease-ledger`, `--rf-ease-out`, `--rf-ease-exit`, `--rf-ease-standard`). `linear` reserved solely for continuous progress/spinner/shimmer. | `styles.css` audit + `08-motion-laws.spec.js` |
| **Arcs** | **Skipped** | `DocumentSidebar.jsx` | Native OS file drag-and-drop does not expose a persistent dragged DOM element, and uploads complete asynchronously after the server responds. Faking a curved row slide-in seconds after drop would feel disconnected rather than physically accurate; true cursor-to-row flight needs optimistic row creation plus a FLIP/spring physics layer. | Honestly skipped rather than faked |
| **Secondary action** | Applied | `Sidebar.jsx`, `DocumentSidebar.jsx` | Shows a crisp emerald `<Check className="rf-icon-swap" />` when indexing completes in `ingestStatus` and briefly (`[data-rf-doc-ready-check="true"]`, 1.8s state timer cleared on unmount) when a document transitions from active processing to `ready`. | `08-motion-laws.spec.js` doc transition check + repo ready banner check |
| **Snappy timing** | Applied | `styles.css` | `--rf-dur-press: 100ms`, `--rf-dur-menu: 180ms`, `--rf-dur-panel: 250ms`, `--rf-dur-drawer: 250ms`, `--rf-dur-cite: 220ms`, `--rf-dur-dialog: 220ms`, `--rf-dur-pulse: 380ms`, `--rf-dur-shake: 280ms`, `--rf-dur-celebrate: 380ms`. Nothing exceeds `400ms`. | `08-motion-laws.spec.js` token assertions |
| **Exaggeration** | Applied | `AuthScreen.jsx`, `Sidebar.jsx`, `DocumentSidebar.jsx`, `ChatPanel.jsx`, `DocumentChatPanel.jsx`, `CodeViewer.jsx`, `DocumentViewer.jsx`, `App.jsx` | One-shot horizontal shake (`±4px`, `280ms`, `iteration-count: 1`, disabled under reduced motion) on `role="alert"` errors (`errorSeq` key in `AuthScreen` re-triggers on repeat failures). One-shot emerald pulse (`380ms`, gated by `localStorage["rf-first-index-celebrated"]`) on first successful repo index only. | `08-motion-laws.spec.js` (`iter === "1"`, `animationName === "none"` under reduced motion, localStorage gate) |
| **Solid drawing** | Applied | `styles.css` | Verified all elevation shadows (`--rf-shadow-key`, `--rf-shadow-row-active`, `--rf-shadow-float`, `--rf-shadow-composer`, `--rf-shadow-card`) share one top-down light direction (`0px` X offset, positive Y). Zero decorative 3D or spinning. | `08-motion-laws.spec.js` shadow regex check |
| **Appeal** | Applied | All views | Kept Direction B (Instrument) calm tonal palette, Inter / JetBrains Mono / Noto Sans Devanagari fonts, `lucide-react` icons, and concise empty states. Zero mascots or confetti. | Screenshots inspected at 1440px & 390px |

## 7 UX Laws

| Law | Status | Component(s) | Exact Change | Test / Evidence |
|---|---|---|---|---|
| **Fitts** | Applied | `Sidebar.jsx`, `DocumentSidebar.jsx`, `DocumentViewer.jsx`, `ChatPanel.jsx`, `DocumentChatPanel.jsx`, `AuthScreen.jsx` | Upgraded all 16 desktop `lg:h-7`/`lg:w-7`/`lg:min-h-7` buttons to `lg:h-8`/`lg:w-8`/`lg:min-h-8` (`32×32px`). Upgraded mobile tabs, Stop indexing, and Auth mode tabs to `min-h-11` (`44px`). Inline citation chips now expand to `32×33px` on desktop (`min-w-[22px] mx-1.5 lg:after:-inset-x-[5px] lg:after:-inset-y-1.5`) with **0px horizontal overlap** against adjacent chips. | `08-motion-laws.spec.js` (3/3 browsers: Chromium, Firefox, WebKit; note: on mobile `390px`, `after:-inset-3` gives `46×45px` hit boxes, though stacked lines can sit within 25.6px line height) |
| **Hick** | Applied | `Sidebar.jsx`, `DocumentSidebar.jsx`, `ChatPanel.jsx`, `DocumentChatPanel.jsx` | Preserved one primary action per view (`New repo` / `Upload` / `Send`). Rare actions (`Index details`, `Re-index`, `Delete`, `Clear chat`) stay inside `...` menus. | Audited & preserved |
| **Miller** | Applied | `UserMenu.jsx`, `Sidebar.jsx`, `DocumentSidebar.jsx` | Grouped `UserMenu` into labelled `Daily usage`, `Appearance`, and `Account` `<section>` regions; grouped `IndexDetailsDialog` into `Summary`, `Languages`, and `Skipped files`; labelled document selection header `Files · …`. | `08-motion-laws.spec.js` region assertions + [screenshot](ui-polish/motion-laws/user-menu-miller-1440-light.png) |
| **Doherty** | Applied | `App.jsx`, `ChatPanel.jsx`, `DocumentChatPanel.jsx` | Press feedback is immediate (`100ms` CSS `:active`). Citation clicks open the viewer pane and highlight state synchronously (`< 400ms`), even under delayed chunk fetches. | `08-motion-laws.spec.js` (`Date.now() - t0 < 400ms`) + INP `maxEvent <= 48ms` |
| **Postel** | Applied | `frontend/src/lib/normalizeRepoUrl.js` (new), `Sidebar.jsx`, `ChatPanel.jsx` | Frontend normalizes outer/internal spaces around `/`, zero-width chars, `http://`, `www.`, missing scheme, trailing slashes, `.git`, `/tree/...`, `/blob/...`, `?query`, `#hash`, and bare `owner/repo` shorthand. Non-GitHub URLs pass through trimmed so strict backend validation rejects them clearly. | `08-motion-laws.spec.js` unit + UI `/repos/ingest` payload assertion |
| **Jakob** | Applied | App shell, `MenuPopover`, `ConfirmDialog`, `ChatPanel`, `DocumentChatPanel` | Preserved standard conventions: sidebar left, composer bottom, `Enter` submits (`Shift+Enter` newline), `Esc` closes menus/dialogs, mobile Back button closes sheets LIFO. | `06-security-xss-and-back-audit.spec.js` passed |
| **Frequency of use** | Applied | `Sidebar.jsx`, `DocumentSidebar.jsx` | `Repos`/`Documents` tab bar stays at identical `y` and `height` (`0px` diff) across sections; Collapse/Expand sidebar toggle stays fixed within `<= 1px` `(x, y)`. No View Transitions on frequent actions. | `08-motion-laws.spec.js` pixel-diff checks (3/3 browsers) |

## Verification Summary

### Production Build (`npm --prefix frontend run build`)
- `dist/assets/index-Db-_dI4l.js`: **`875.76 kB` (`270.87 kB` gzip)** — `+1.91 kB` gzip vs Direction B (`268.96 kB`); `0 KB` animation library added.
- `dist/assets/index-DBEnq56d.css`: **`60.82 kB` (`11.31 kB` gzip)** — zero CSS warnings.

### Playwright Cross-Browser Suite (Chromium, Firefox, WebKit)
- `qa/tests/08-motion-laws.spec.js`: **21/21 passed** across Chromium, Firefox, and WebKit (18 passed in the initial dark-toggle fix run; updated fresh mobile context Fitts test passed 3/3 across all 3 browsers — avoids WebKit's in-page desktop-to-mobile resize crash).
- `qa/tests/04-perf.spec.js`, `05-citations-parser.spec.js`, `06-security-xss-and-back-audit.spec.js`, `07-safe-url.spec.js`: **47/48 passed, 2 skipped** in full batch; the 1 WebKit `mobile-390 light` axe `aria-hidden-focus` flake (Radix Sheet exit race) passed immediately on re-run (`AXE mobile-390 light: []`).
- Accessibility: **`0` serious/critical axe-core WCAG 2.2 AA violations** in both light and dark modes across Chromium, Firefox, and WebKit.
- Note on test fix during verification: initial `08-motion-laws` dark-mode check toggled `html.dark` directly without flipping React `isDark` state, causing Shiki light tokens on dark bg; switched the test and recorder to use the real `UserMenu → Dark theme` button so Shiki loads `github-dark-default`.

### Recordings & Performance Metrics (`qa/ui-polish/verify-motion-laws.mjs`)
| Scenario | Viewport | Reduced motion | CLS | Max event (INP proxy) | LoAF count | Console / CSP errors | Video |
|---|---|---|---:|---:|---:|---:|---|
| `normal-1440` | 1440×900 | `no-preference` | `0.0010` | `48ms` | `1` | `0 / 0` | [normal-1440.webm](ui-polish/motion-laws/recordings/normal-1440.webm) |
| `reduced-1440` | 1440×900 | `reduce` | `0.0010` | `32ms` | `2` | `0 / 0` | [reduced-1440.webm](ui-polish/motion-laws/recordings/reduced-1440.webm) |
| `normal-390` | 390×844 | `no-preference` | `0.0023` | `32ms` | `1` | `0 / 0` | [normal-390.webm](ui-polish/motion-laws/recordings/normal-390.webm) |
| `reduced-390` | 390×844 | `reduce` | `0.0023` | `40ms` | `0` | `0 / 0` | [reduced-390.webm](ui-polish/motion-laws/recordings/reduced-390.webm) |

All targets met: `CLS < 0.1` (`0.0010–0.0023`), `INP < 200ms` (`32–48ms`), `0` console errors, `0` CSP errors.

## Screenshots
- [staging-normal-1440-light.png](ui-polish/motion-laws/staging-normal-1440-light.png)
- [staging-normal-1440-dark.png](ui-polish/motion-laws/staging-normal-1440-dark.png)
- [staging-normal-390-light.png](ui-polish/motion-laws/staging-normal-390-light.png)
- [user-menu-miller-1440-light.png](ui-polish/motion-laws/user-menu-miller-1440-light.png)
- Raw JSON metrics: [report.json](ui-polish/motion-laws/report.json)
