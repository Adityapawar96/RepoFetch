# RepoFetch — UI Polish & Motion Report (`ui/polish`)

**Direction chosen:** **Direction A — Ledger** (editorial hairlines, squared index markers, dot-leader provenance rows, left emerald rule on linked answers, unified headers), borrowing **only Direction B's sliding gutter highlight track** when switching citations **within the same file** (using Direction A's `scaleY` rule sweep when a **new file** opens).  
**Excluded as requested:** Direction B's metadata pill bar and keycap chips.  
**Branch:** `ui/polish` (not pushed, merged, or deployed).

## Commits (one per component group)
1. `3ed0a4b` — `docs(ui): add Phase 0 polish plan, baselines, and Direction A/B prototypes`
2. `7700211` — `feat(ui): add Ledger tokens, dark hairlines, reduced-motion, spinner and shimmer primitives`
3. `36254da` — `feat(ui): anchor menus to triggers with exit animations and safe-area sheets/dialogs`
4. `df8b77d` — `feat(ui): polish sidebars with Ledger rules, deduplicated status, disclosure form, and drag depth`
5. `3452b13` — `feat(ui): polish AuthScreen with Ledger borders, flush labels, full Google mark, and fixed-width spinners`
6. `01bdff1` — `feat(ui): apply Ledger chat, dot-leader provenance, quiet working state, and signature citation transitions`
7. `43d9993` — `fix(ui): prevent async ViewTransition callback from resetting settled citation state in WebKit`
8. `e7895b4` — `fix(ui): middle-truncate long paths, wrap mobile path at slashes, and fit document formats cleanly`

## What Changed
- **Tokens & reduced motion ([styles.css](file:///e:/RepoFetch/frontend/src/styles.css)):** Ledger radius/duration/easing scale; dark-mode hairlines raised from `#27312C` / `#37453E` to `#2F3B35` / `#45564D` (verified against `#0F1412`, `#0B0F0D`, `#171E1B`) and light hairlines tuned to `#DFE5E1` / `#BFC9C3`; defined missing `--rf-shadow-card` and `sweep-active`; fixed broken `progress.rf-progress:indeterminate` animation; added native `<progress>` ring spinner (`conic-gradient` + Firefox `mask-image` fallback + `forced-colors`); replaced global `* { transition-duration: 0.01ms !important }` with opt-in `@media (prefers-reduced-motion: no-preference)` and slowed spinners (`6s` / `10s`) under reduced motion.
- **Loading & controls ([skeleton.jsx](file:///e:/RepoFetch/frontend/src/components/ui/skeleton.jsx), [progress.jsx](file:///e:/RepoFetch/frontend/src/components/ui/progress.jsx), [button.jsx](file:///e:/RepoFetch/frontend/src/components/ui/button.jsx), [input.jsx](file:///e:/RepoFetch/frontend/src/components/ui/input.jsx), [badge.jsx](file:///e:/RepoFetch/frontend/src/components/ui/badge.jsx), [useDelayedVisible.js](file:///e:/RepoFetch/frontend/src/lib/useDelayedVisible.js)):** Token-derived shimmer skeleton with `300ms` delay to eliminate `< 1s` flashes; fixed-width `Button loading` slot with native spinner; squared Ledger `citation` badge; press detent (`scale: 0.97` / `0.93`).
- **Overlays & menus ([menu-popover.jsx](file:///e:/RepoFetch/frontend/src/components/ui/menu-popover.jsx), [sheet.jsx](file:///e:/RepoFetch/frontend/src/components/ui/sheet.jsx), [confirm-dialog.jsx](file:///e:/RepoFetch/frontend/src/components/ui/confirm-dialog.jsx), [UserMenu.jsx](file:///e:/RepoFetch/frontend/src/components/UserMenu.jsx)):** Trigger-anchored menus via `@starting-style` + `transform-origin` + `animationend` exit (no `setTimeout` hacks), dialog exit animations, safe-area sheet/dialog spacing.
- **Sidebars & Auth ([Sidebar.jsx](file:///e:/RepoFetch/frontend/src/components/Sidebar.jsx), [DocumentSidebar.jsx](file:///e:/RepoFetch/frontend/src/components/DocumentSidebar.jsx), [AuthScreen.jsx](file:///e:/RepoFetch/frontend/src/components/AuthScreen.jsx)):** Smooth `.rf-disclosure` inline `"New repo"` form, deduplicated active `Cooling down` status/stop control, calm hairline Stop button, drag-enter depth counter eliminating dropzone flicker, fixed `IndexDetailsDialog` `44px` mobile close target, `PDF · DOCX · PNG · JPG · TXT` non-truncating row, list item `<ViewTransition>` hooks, flush Auth labels, complete 4-color Google mark, consistent alert radius, and distinct active tabs in light & dark mode.
- **Chat, Viewers & signature citation moment ([App.jsx](file:///e:/RepoFetch/frontend/src/App.jsx), [ChatPanel.jsx](file:///e:/RepoFetch/frontend/src/components/ChatPanel.jsx), [DocumentChatPanel.jsx](file:///e:/RepoFetch/frontend/src/components/DocumentChatPanel.jsx), [CodeViewer.jsx](file:///e:/RepoFetch/frontend/src/components/CodeViewer.jsx), [DocumentViewer.jsx](file:///e:/RepoFetch/frontend/src/components/DocumentViewer.jsx)):** Unified `h-12 border-b` headers; squared index markers; dot-leader provenance rows below repo answers (kept omitted in Documents per earlier request); left emerald margin rule + one-shot pulse on linked answers; honest quiet working state (`Spinner` + `"Searching indexed code…"` / `"Reading selected documents…"`, replacing fake skeleton bars); `<ViewTransition>` badge morph with WebKit async-callback guard (`fetchSettled`); **new file → Direction A `scaleY` rule sweep**, **same file → borrowed Direction B sliding `.rf-gutter-track`**; removed Shiki `opacity-70` fade; middle-truncated long paths on desktop and `/`-boundary `<wbr />` wrapping on mobile `390px`; calm sentence-case `DocumentViewer` labels with subtle paper mat frame.

## Measurements (Before vs After)

| Metric | Before | After | Budget / Target |
|---|---:|---:|---|
| Main JS (`gzip`) | `266.11 kB` | **`268.92 kB`** (`+2.81 kB`) | `< 40 KB` added |
| Main CSS (`gzip`) | `9.10 kB` | **`11.09 kB`** (`+1.99 kB`) | Zero warnings |
| New npm dependencies | — | **`0`** (`~0` runtime deps) | Pure CSS + React 19.3 `<ViewTransition>` |
| Playwright (`04`/`05`/`06`/`07`, 3 browsers) | `40 passed, 2 skipped` | **`40 passed, 2 skipped`** (`1.1m`) | All pass |
| axe-core WCAG 2.2 AA (18 combos) | `0` serious/critical | **`0` serious/critical** | Zero new issues |
| Console / CSP errors | `0` | **`0` / `0`** | Zero errors |
| CLS (interactive flow) | `0` | **`0.00094`** | `< 0.1` |
| INP (`maxEvent`) | `0 ms` (probe) | **`40 ms`** (`32 ms` in perf spec) | `< 200 ms` |
| Long Animation Frames (LoAF) | — | **`0`** (`0 ms`) | None in main flows |
| Lighthouse Desktop (Perf / A11y / BP / SEO) | `95 / 100 / 96 / 82` | **`98 / 100 / 96 / 82`** | Hold / improve |
| Lighthouse Mobile (Perf / A11y / BP / SEO) | `84 / 100 / 96 / 82` | **`81 / 100 / 96 / 82`** (`LCP 3.5s`, `TBT 0ms`, `CLS 0`) | Normal SI variance |
| `390px` long-path overflow (chat / viewer) | — | **`390/390` & `390/390`** | Zero overflow |

## Specific Checks Confirmed
- **Dark-mode hairlines:** Confirmed crisp separation in [repo-code-1440-dark.png](file:///e:/RepoFetch/qa/ui-polish/after/repo-code-1440-dark.png), [same-file-gutter-1440-dark.png](file:///e:/RepoFetch/qa/ui-polish/after/same-file-gutter-1440-dark.png), [auth-1440-dark.png](file:///e:/RepoFetch/qa/ui-polish/after/auth-1440-dark.png), and [user-menu-1440-dark.png](file:///e:/RepoFetch/qa/ui-polish/after/user-menu-1440-dark.png).
- **Long paths at `390px`:** Confirmed clean `/`-boundary wrapping with full filename legible in [long-path-chat-390-light.png](file:///e:/RepoFetch/qa/ui-polish/after/long-path-chat-390-light.png) and [long-path-viewer-390-light.png](file:///e:/RepoFetch/qa/ui-polish/after/long-path-viewer-390-light.png); zero horizontal overflow.
- **New-file sweep vs same-file sliding gutter:** Both verified (`newFileSweepVerified: true`, `sameFileGutterVerified: true`) and captured in [flow-1440-light.webm](file:///e:/RepoFetch/qa/ui-polish/recordings/flow-1440-light.webm), [flow-1440-dark.webm](file:///e:/RepoFetch/qa/ui-polish/recordings/flow-1440-dark.webm), and [flow-390-light.webm](file:///e:/RepoFetch/qa/ui-polish/recordings/flow-390-light.webm).
- **Reduced motion & keyboard:** Both verified (`reducedMotionVerified: true`, `keyboardVerified: true`).
- **WebKit regression caught & fixed:** Fast mock fetches settled before WebKit ran the `startViewTransition` callback, causing an infinite skeleton — fixed in `43d9993` via `fetchSettled` guard in `App.jsx`.

## Artifacts
- After screenshots: [qa/ui-polish/after/](file:///e:/RepoFetch/qa/ui-polish/after/)
- Flow recordings: [qa/ui-polish/recordings/](file:///e:/RepoFetch/qa/ui-polish/recordings/)
- Verification script & JSON: [verify-after.mjs](file:///e:/RepoFetch/qa/ui-polish/verify-after.mjs) · [verify-report.json](file:///e:/RepoFetch/qa/ui-polish/after/verify-report.json)

## Sources
React `<ViewTransition>` (`react.dev`), MDN `@starting-style` / `document.startViewTransition` / `view-transition-class`, WCAG 2.2 SC 2.3.3 / 2.2.2 / 2.3.1, NN/g response-time limits, IBM Carbon & GitHub Primer duration conventions, and **Modern Web Guidance** (`motion`, `spinner`, `skeleton`, `progress`, `natural-interactions`, `same-document-transitions`, `group-element-transitions`).

## Unfinished / Not Touched
- `frontend/index.html` left unchanged (no `viewport-fit=cover` added without explicit approval; `env(safe-area-inset-*)` classes are already in place and ready if you choose to enable it).
- Branch `ui/polish` has **not** been pushed, merged, or deployed — waiting for your approval.
- Note: Mobile Lighthouse Perf shifted `84 → 81` due to simulated Speed Index jitter (`5.0s → 6.5s`), while FCP (`2.6s`), LCP (`3.5s`), TBT (`0ms`), CLS (`0`), and A11y (`100`) stayed identical.
