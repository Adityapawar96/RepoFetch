# RepoFetch — Detailed UI, UX, Accessibility & Performance QA Report

**Date:** 2026-12-28  
**Build tested:** Local production build (`frontend/dist`, commit `c5f9381`, served via `vite preview` at `http://127.0.0.1:4173`)  
**Mode:** Test & report only — **zero edits** to `frontend/src/` or `backend/`, zero production requests, zero Gemini quota used, zero real user data touched.  
**Harness:** Playwright `1.66.1` (`chromium-1260`, `firefox-1589`, `webkit-2413`), `@axe-core/playwright`, Lighthouse `12.8.2`, deterministic mock Neon Auth & FastAPI backend in [`helpers/mockBackend.js`](helpers/mockBackend.js).

---

## Executive Summary

| Metric | Result |
| --- | --- |
| **Bugs found** | **16** total (**1 Blocker**, **4 High**, **7 Medium**, **4 Low**) |
| **Horizontal overflow** | **0** across all 6 sizes (`1440x900`, `1280x720`, `1024x768`, `768x1024`, `390x844`, `360x800`) × `light`/`dark` × Chromium, Firefox & WebKit |
| **Cross-browser core flows** | Chromium: **all functional specs pass** (2 app bugs logged separately via explicit assertions); Firefox: **18/18 passed** (3 Chromium-only edge specs skipped); WebKit: **18/18 passed** (3 skipped) |
| **Lighthouse (auth landing shell)** | Desktop: **Perf 99 · A11y 100 · BP 96 · SEO 82** (`LCP 0.7s`, `CLS 0`, `TBT 0ms`) · Mobile: **Perf 93 · A11y 100 · BP 96 · SEO 82** (`LCP 2.6s`, `CLS 0`, `TBT 0ms`) |
| **WCAG 2.2 AA (axe-core)** | **Light desktop:** 3 serious rule groups (`color-contrast`, `label-content-name-mismatch`, `scrollable-region-focusable`) · **Dark desktop:** 2 serious (`label-content-name-mismatch`, `scrollable-region-focusable`; 0 contrast failures) · **Auth screen (light/dark):** 0 violations |
| **Bundle size (`frontend/dist/assets`)** | **3,533.1 KB** across 48 files (main `index-*.js` = **856.2 KB**; lazy Shiki grammars = rest, largest `cpp-*.js` **779.4 KB**) |

> **Note on console errors during mocked runs:** `matrix-audit.jsonl` logged `ERR_FAILED` / CORS notices solely for `fonts.googleapis.com` because `mockBackend.js` intentionally aborts external requests so zero external traffic occurs.

---

## Bugs (Sorted by Severity)

### Blocker

#### B-1. Adding a duplicate or shared cached repo permanently locks the sidebar in "Indexing" state
- **Location:** `frontend/src/App.jsx:602-615` (`handleIngestAndEmbed`)
- **Size / Theme / Browser:** All sizes, both themes, all browsers (reproduced on Chromium `1440x900`, light).
- **Steps:**
  1. Sign in with at least one repo indexed (e.g., `qa-org/demo-python-app`).
  2. Paste the same public GitHub URL (or any cached shared public repo URL returning `reused_shared_repo: true`) into the sidebar URL box.
  3. Click **Index repo**.
- **Expected:** Repo is linked from shared cache, `ingesting` resets to `false`, progress card disappears, and URL input / **Index repo** / **Re-index** / **Remove** stay usable.
- **Actual:** `handleIngestAndEmbed` returns `true` at line 614 **without calling `setIngesting(false)`**. The UI shows `"Added demo-python-app from shared cache (42 embeddings reused)."` inside an active purple spinner card titled **"Cloning"**, while the URL input, **Index repo** button, and every repo's **Re-index** / **Remove** buttons remain permanently disabled until a full page reload.
- **Screenshot:** [`screenshots/bug-blocker-reused-repo-stuck-indexing.png`](screenshots/bug-blocker-reused-repo-stuck-indexing.png)

---

### High

#### H-1. Out-of-order citation clicks overwrite the viewer with stale code (race condition)
- **Location:** `frontend/src/App.jsx:826-849` (`handleOpenCitation`) and `frontend/src/App.jsx:445-464` (`handleOpenDocPage`)
- **Size / Theme / Browser:** All sizes, both themes, all browsers (reproduced on Chromium `1440x900`, light).
- **Steps:**
  1. Click citation **1** when the backend responds slowly (~900 ms).
  2. Within 60 ms, click citation **2** which responds fast (~80 ms).
  3. Wait ~1.1 s for citation **1** to finish resolving.
- **Expected:** Viewer stays on citation **2** (`src/db/session.py`).
- **Actual:** Neither `handleOpenCitation` nor `handleOpenDocPage` tracks a request sequence ID or `AbortController`. In Chromium, `overwrittenByStaleChunk` evaluated to `true` — the late citation **1** response replaced `activeChunk` with `src/auth/verify_token_service.py`.
- **Evidence:** `results/functional-cases.jsonl` (`"overwrittenByStaleChunk": true`).

#### H-2. Asking a question in Repo A disables Repo B's chat composer
- **Location:** `frontend/src/App.jsx:68, 770-824` (`asking` global boolean)
- **Size / Theme / Browser:** All sizes, both themes, Chromium `1440x900`.
- **Steps:**
  1. Select Repo A (`demo-python-app`) and send a slow question (~900 ms).
  2. Immediately switch to Repo B (`ultra-long-repository-name-...`).
- **Expected:** Repo B's composer remains enabled and independent (while Repo A's answer lands safely in Repo A).
- **Actual:** The answer does **not** leak (`leakedIntoRepo102: false`, `landedInRepo101: true`), and the loading skeleton did not render in Repo B (`spinnerInRepo102: false`), **but** `asking` is a single global boolean, so Repo B's input and **Send** button are disabled (`inputDisabledInRepo102: true`) until Repo A's request completes.
- **Evidence:** `results/functional-cases.jsonl`.

#### H-3. Active indexing action buttons overlap the repository name on both mobile and desktop
- **Location:** `frontend/src/components/Sidebar.jsx:450, 503-559`
- **Size / Theme / Browser:** Mobile `390x844` / `360x800` **and** desktop `1440x900` (narrow sidebar), light & dark, Chromium.
- **Steps:**
  1. Have a repo with a long name in `embedding` status (so **Stop**, **Re-index**, and **Remove** all render simultaneously).
  2. Open the repositories sidebar on mobile (`390x844`) or view it on desktop (`1440x900`).
- **Expected:** Right padding reserves enough space for all 3 buttons so the truncated title never collides with them.
- **Actual:** On mobile, 3 × `44px` buttons (`132px`) exceed `pr-20` (`80px`) — `overlapCheck` measured `actionLeft: 170`, `titleRight: 230` (**60 px overlap**). On desktop, 3 × `24px` buttons (`72px`+) exceed `pr-14` (`56px`), placing the red Stop square directly over the truncated repo title.
- **Screenshots:** [`screenshots/edge-mobile-sidebar-indexing-overlap-chromium.png`](screenshots/edge-mobile-sidebar-indexing-overlap-chromium.png), [`screenshots/edge-desktop-duplicate-new-chromium.png`](screenshots/edge-desktop-duplicate-new-chromium.png)

#### H-4. Non-selected repos hide Re-index and Remove buttons on touch devices (no hover)
- **Location:** `frontend/src/components/Sidebar.jsx:504-509`
- **Size / Theme / Browser:** Mobile `390x844` & `360x800`, light & dark, Chromium.
- **Steps:**
  1. Open the Repositories sheet on mobile with 2 repos where the second repo is not selected.
  2. Look for **Re-index** or **Remove** on the non-selected repo.
- **Expected:** Action buttons are visible or reachable via an always-visible affordance on touch viewports (`< lg`).
- **Actual:** Non-selected rows apply `opacity-0 group-hover:opacity-100 focus-within:opacity-100` (`nonSelectedRemoveOpacity: "0"`). Touch users cannot see those actions without tapping to select the repo first.
- **Screenshot:** [`screenshots/edge-mobile-sidebar-indexing-overlap-chromium.png`](screenshots/edge-mobile-sidebar-indexing-overlap-chromium.png)

---

### Medium

#### M-1. WCAG 2.2 AA `color-contrast` failures in Light theme (selected repo subtitle + Shiki code context)
- **Location:** `frontend/src/components/Sidebar.jsx:484` (`text-[var(--rf-on-selected)]/80`) and `frontend/src/components/CodeViewer.jsx:58` (`github-light-default` theme)
- **Size / Theme / Browser:** `1440x900`, `1280x720`, `1024x768`, **light theme**, Chromium & Firefox (0 contrast failures in Dark theme).
- **Expected:** Normal text (`12px`) achieves ≥ **4.5:1** contrast.
- **Actual (axe-core, `serious`, 7 nodes):**
  - Selected repo subtitle (`#6a6378` on `#e8def8`): **4.42:1**
  - Shiki `github-light-default` context lines on `#fdf7ff`: `#d74854` keywords/errors (**4.02:1**), `#777e88` comments (**3.88:1**)
- **Screenshot:** [`screenshots/matrix-repo-code-1440x900-light-chromium.png`](screenshots/matrix-repo-code-1440x900-light-chromium.png)

#### M-2. WCAG 2.2 AA `label-content-name-mismatch` on 5 desktop controls
- **Location:** `frontend/src/components/TopBar.jsx:87, 121` and `frontend/src/components/DesktopPanels.jsx:45, 67, 132-176`
- **Size / Theme / Browser:** `1440x900`, `1280x720`, `1024x768`, both light & dark, Chromium & Firefox.
- **Expected:** Each button's accessible name contains its visible text so voice-control users (e.g., Dragon, Voice Control) can activate it by sight.
- **Actual (axe-core, `serious`, 5 nodes):**
  - TopBar search pill: visible `"Search repos & documents..."` vs `aria-label="Search loaded repositories and documents"`
  - TopBar account trigger: visible `"QA Tester"` vs `aria-label="Account menu for QA Tester"`
  - Collapsed rail: visible `"Repos"` / `"Docs"` vs `aria-label="Repositories"` / `"Documents"` / `"Hide Repositories"`

#### M-3. Code viewer scroll region is not keyboard focusable (`scrollable-region-focusable`)
- **Location:** `frontend/src/components/CodeViewer.jsx:352-356` (`.shiki-container`)
- **Size / Theme / Browser:** `1440x900`, `1280x720`, `1024x768`, light & dark, Chromium & Firefox.
- **Expected:** Keyboard-only users can focus the code container and scroll vertically/horizontally with arrow keys.
- **Actual (axe-core, `serious`):** `.shiki-container` has `overflow: auto` with no focusable descendants and no `tabIndex={0}`.

#### M-4. Mobile touch targets below 44×44 px in Documents sidebar
- **Location:** `frontend/src/components/DocumentSidebar.jsx:214-220` (`All`/`None` button) and `297-304` (selection checkbox)
- **Size / Theme / Browser:** `390x844`, light, Chromium.
- **Expected:** Interactive controls on mobile meet ≥ **44×44 px**.
- **Actual:** `All` / `None` button measures **`34×20 px`**, and each document selection checkbox measures **`18×18 px`** (no expanded hit target label/wrapper).
- **Evidence:** `results/touch-targets.jsonl` (note: buttons reported as `44×44` in raw float rounding passed visually and are excluded here).

#### M-5. Inline document citation chips have no descriptive `aria-label`
- **Location:** `frontend/src/components/DocumentChatPanel.jsx:95-109`
- **Size / Theme / Browser:** All sizes, both themes, all browsers.
- **Expected:** Match repo citation chips (`ChatPanel.jsx:138`) by announcing filename and page (e.g., `"View citation 1: मराठी_परिपत्रक.png page 1"`).
- **Actual:** `docCitationAriaLabel` is `null` — screen readers announce only `"1"` or `"2"`.

#### M-6. Repo URL placeholder omits `https://`, while `type="url"` rejects it
- **Location:** `frontend/src/components/Sidebar.jsx:242-251`
- **Size / Theme / Browser:** All sizes, both themes, Chromium.
- **Steps:** Type the exact placeholder string `github.com/owner/repo` and submit.
- **Expected:** Either the input accepts bare `github.com/owner/repo` (normalizing `https://`) or the placeholder shows `https://github.com/owner/repo`.
- **Actual:** Browser native validation blocks submission (`rejectedWithoutScheme: true`).

#### M-7. Chat composer rejects `Shift+Enter` newlines and has no client-side `maxLength={1000}`
- **Location:** `frontend/src/components/ChatPanel.jsx:1038-1049` and `frontend/src/components/DocumentChatPanel.jsx:530-543`
- **Size / Theme / Browser:** All sizes, both themes, Chromium.
- **Expected:** `textarea` supporting `Shift+Enter` newlines and `maxLength={1000}` (with optional counter near the limit) matching backend validation.
- **Actual:** Single-line `<input type="text">` (`hasNewlineOnShiftEnter: false`, `hasMaxLength: null`). Users can type >1,000 characters, click Send, and receive a server HTTP 422 error instead of being guided before submitting.

---

### Low

#### L-1. `SearchOverlay` (`Ctrl+K`) does not return focus to trigger on `Escape`
- **Location:** `frontend/src/components/SearchOverlay.jsx:97-105`
- **Size / Theme / Browser:** Desktop `1440x900`, light, Chromium.
- **Actual:** `focusReturnedToSearch: false` after opening with `Ctrl+K` from the TopBar Search pill and pressing `Escape` (Radix returns focus only when opened via `DialogTrigger`, not controlled `open` state). By contrast, TopBar account menu **did** return focus (`focusReturnedToAcct: true`).

#### L-2. Duplicate `"New"` button and duplicate repo count badge inside `Sidebar`
- **Location:** `frontend/src/components/Sidebar.jsx:203-219` and `396-412`
- **Size / Theme / Browser:** All sizes when a repo is selected, light & dark.
- **Actual:** Header shows `Repositories` + pill `2` + pill `New`; subheader directly below repeats `YOUR REPOS` + sharp boxed `New` + `[2]` (`newBtnCount: 2`).
- **Screenshot:** [`screenshots/matrix-repo-code-1440x900-light-chromium.png`](screenshots/matrix-repo-code-1440x900-light-chromium.png)

#### L-3. Mobile header truncates `"Documents"` into `"Docume..."` due to duplicate section switcher
- **Location:** `frontend/src/components/DocumentChatPanel.jsx:339-356` and `frontend/src/App.jsx:1080-1132`
- **Size / Theme / Browser:** Mobile `390x844` & `360x800`, light & dark, Chromium.
- **Actual:** Both the header (`Repos` / `Docs` pill) and bottom navigation bar (`Repos` / `Docs` / `Search`) switch sections on mobile, crowding the header so `"Documents"` truncates to `"Docume..."`.
- **Screenshot:** [`screenshots/matrix-docs-390x844-dark-chromium.png`](screenshots/matrix-docs-390x844-dark-chromium.png)

#### L-4. Minor M3 Expressive inconsistency & sub-12 px `<kbd>` hint
- **Location:** `TopBar.jsx:92` (`Ctrl+K` `<kbd>` renders at **`11px`**); residual sharp `rounded border font-mono` styles remain inside `ChatPanel.jsx` (`ul`/`ol`, inline `code`, `Viewing` strip, model badge, sample cards), `DocumentChatPanel.jsx` (inline citation chips, `ul`/`ol`, table, `Copy answer`, model badge, upload error/warning boxes), `DocumentSidebar.jsx` (`View`/`Retry`/`Delete`), and `Sidebar.jsx` (status/progress cards, `Index summary`).
- **Screenshot:** [`screenshots/matrix-docs-1440x900-light-chromium.png`](screenshots/matrix-docs-1440x900-light-chromium.png)

---

## Coverage Table

| Area | Test case | Status | Notes |
| --- | --- | --- | --- |
| **Auth** | Empty & invalid email validation | **Pass** | Chromium, Firefox, WebKit |
| **Auth** | Wrong password error alert | **Pass** | All 3 browsers |
| **Auth** | Sign up tab & Name field | **Pass** | All 3 browsers |
| **Auth** | Valid email/password sign in | **Pass** | All 3 browsers |
| **Auth** | Google & GitHub OAuth button click | **Pass** (mock) | Trigger verified; **real external OAuth redirect Not tested** (zero external/production calls rule) |
| **Auth** | Session expiry → redirect to AuthScreen | **Pass** | All 3 browsers (`401` on `/repos/{id}/messages` redirects cleanly) |
| **Auth** | Sign out Cancel & Confirm | **Pass** | All 3 browsers |
| **Add repo** | Bare `github.com/owner/repo` placeholder | **Fail** | See **M-6** |
| **Add repo** | Invalid URL (non-GitHub, 400) | **Pass** | Chromium |
| **Add repo** | Private / missing repo (404) | **Pass** | Chromium |
| **Add repo** | Very large repo (413) | **Pass** | Chromium |
| **Add repo** | Duplicate / shared cached repo | **Fail** | See **B-1** (stays stuck on `"Indexing"`) |
| **Add repo** | Double-click submit guard | **Pass** | Exactly `1` ingest call sent (Chromium) |
| **Add repo** | 5-repo daily limit (429) | **Pass** | Chromium |
| **Indexing** | Progress bar + Cooling down countdown | **Pass** | Live countdown verified (`25s` → ticks down) |
| **Indexing** | Stop indexing button | **Pass** | Stops job & shows saved chunk count |
| **Indexing** | Resume / Re-index confirm & cancel | **Pass** | Cancel keeps state; Confirm restarts |
| **Indexing** | Daily limit reached banner + reset time | **Pass** | Shown with saved chunk count & reset time |
| **Indexing** | Failure alert + Retry/resume hint | **Pass** | Chromium |
| **Indexing** | Page refresh mid-job resumes polling | **Pass** | Automatically detects active status on load |
| **Repo chat** | Ask & follow-up | **Pass** | All 3 browsers |
| **Repo chat** | "I don't know" warning card | **Pass** | Chromium |
| **Repo chat** | Empty input disables Send | **Pass** | All 3 browsers |
| **Repo chat** | 1,000-char client limit | **Fail** | See **M-7** (fails server-side with 422) |
| **Repo chat** | `Enter` sends; `Shift+Enter` newline | **Fail** | `Enter` Pass; `Shift+Enter` **Fail** (**M-7**) |
| **Repo chat** | Rapid resubmits | **Pass** | `asking` disables Send while in flight |
| **Repo chat** | 30-question daily limit (429) | **Pass** | Error alert rendered |
| **Repo chat** | Clear history confirm & cancel | **Pass** | All 3 browsers |
| **Citations** | Opens viewer at exact lines (`10` lines highlighted in 19-line mock) | **Pass** | All 3 browsers |
| **Citations** | Switch citations | **Pass** | All 3 browsers (normal timing) |
| **Citations** | Changed-code 404 notice | **Pass** | `"This code changed since the answer was given."` |
| **Citations** | GitHub line-range link `href` | **Pass** | `#L10-L28` exact match |
| **Documents** | Multi-file / file-type / fake / >10 MB / >100 p warnings | **Pass** | All 3 warning rows rendered cleanly (mocked upload response); **real drag-and-drop OS file drop & real 10-doc backend cap Not tested** |
| **Documents** | Retry failed doc | **Pass** | All 3 browsers |
| **Documents** | Delete doc confirm & cancel | **Pass** | All 3 browsers |
| **Doc chat/viewer** | Select one / All / None scope | **Pass** | Updates header scope chip accurately |
| **Doc chat/viewer** | Inline page citations (no bottom grid) | **Pass** | Chips open right page; **missing `aria-label` (M-5)** |
| **Doc chat/viewer** | Prev/Next, Zoom in/out, Side-by-side / Original / Text modes | **Pass** | All 3 browsers |
| **Doc chat/viewer** | `[unclear]` highlights, OCR badge, Hindi & Marathi text | **Pass** | Crisp Devanagari rendering + amber `[unclear]` mark |
| **Race cases** | Delayed answer doesn't leak to other repo | **Pass** | Landed in Repo 101, not Repo 102 |
| **Race cases** | Other repo composer usable during load | **Fail** | See **H-2** |
| **Race cases** | Fast citation not overwritten by slow one | **Fail** | See **H-1** |
| **UI / Panels** | Zero horizontal overflow (6 sizes × 2 themes × 3 browsers) | **Pass** | `scrollWidth === clientWidth` everywhere |
| **UI / Panels** | Long repo name + active indexing buttons | **Fail** | See **H-3** |
| **UI / Panels** | `Alt+1/2/3`, panel hide/restore, reload persistence, double-click reset | **Pass** | Chromium |
| **UI / Panels** | Mobile non-selected repo actions | **Fail** | See **H-4** |
| **A11y** | Text contrast (4.5:1) | **Fail** (Light) / **Pass** (Dark) | See **M-1** |
| **A11y** | Accessible name contains visible text | **Fail** | See **M-2** |
| **A11y** | Scrollable code region keyboard access | **Fail** | See **M-3** |
| **A11y** | Mobile touch targets ≥ 44 px | **Fail** (Docs sidebar) | See **M-4** |
| **A11y** | `200% zoom` (`720x450`) & `prefers-reduced-motion` | **Pass** | `720/720` overflow, `animationDuration: "0s"` |
| **Network** | Slow 3G loading skeletons | **Pass** | CDP 400 kbps / 400 ms RTT |
| **Network** | Backend unreachable / wake-up Retry banner | **Pass** | `"Server is waking up, please retry."` + **Retry** |
| **Perf** | Lighthouse (Desktop & Mobile) | **Pass** | Tested unauthenticated shell only (see below) |
| **Perf** | 200-message chat + 2,000-line Shiki file | **Pass** | Measured below |
| **Live backend** | Real Gemini E2E pass / real OAuth redirect / production host | **Not tested** | Intentionally excluded to protect quota, real user data & production |

---

## Performance Results

### Lighthouse (Production Build — Unauthenticated Auth Shell)

| Metric | Desktop (`1440x900`) | Mobile (`390x844`, 2x) |
| --- | ---: | ---: |
| Performance | **99** | **93** |
| Accessibility | **100** | **100** |
| Best Practices | **96** | **96** |
| SEO | **82** | **82** |
| LCP / FCP | **0.7 s / 0.7 s** | **2.6 s / 2.6 s** |
| CLS | **0** | **0** |
| TBT | **0 ms** | **0 ms** |
| Speed Index | **0.9 s** | **2.6 s** |

*Deductions:* Best Practices (`errors-in-console` from unauthenticated Neon Auth probe, `valid-source-maps`), SEO (`meta-description` missing, `robots.txt` returns SPA HTML).

### Heavy Workload Benchmark (Chromium `1440x900`, [`results/perf-summary.json`](results/perf-summary.json))

| Benchmark | Measured | Notes |
| --- | ---: | --- |
| Render 200-message chat (100 Q&A pairs) | **346 ms** | **5,325 DOM nodes** (no virtualization yet) |
| Open + Shiki-highlight 2,052-line Python file | **2,946 ms** | Renders cleanly; smooth scroll took time to reach L1000 |
| Toggle panel (`Alt+1` hide + restore) | **1,246 ms** | Includes 100 ms wait + full tree remount of 200 msgs |
| INP event observer (`durationThreshold: 16ms`) | **0 ms flagged** | No slow input frames captured during idle probe |
| Total dist assets | **3,533.1 KB** | 48 files; `index-*.js` **856.2 KB**, `cpp-*.js` **779.4 KB** (lazy), `typescript-*.js` **176.8 KB** (lazy) |

---

## UX Review

### First-Time User Walkthrough (Empty workspace → Add repo → Ask → Verify citation)
**Click/input count: 5 actions** (`fill URL` → `Index repo` → `fill question` → `Send` → `click citation [1]`).  
- **What worked well:** The dotted curved arrow from card `01 Paste a URL` straight to **Index repo** makes the first action unmistakable ([`screenshots/walkthrough-1-empty-home.png`](screenshots/walkthrough-1-empty-home.png)).
- **Points of confusion:**
  1. Placeholder `github.com/owner/repo` gets rejected unless the user manually adds `https://` (**M-6**).
  2. Collapsed navigation rail displays **`Repos`** twice (section + panel) and **`Docs`** twice (section + panel) with different behaviors.
  3. Clicking **Index repo** on an already-cached repo locks the sidebar permanently on `"Cloning"` (**B-1**).

### Nielsen's 10 Heuristics (1–5)

| # | Heuristic | Score | Evidence |
| --- | --- | :---: | --- |
| 1 | Visibility of system status | **4/5** | Live `Embedding`, `Cooling down (Xs)`, `Daily limit reached`, `Viewing` strip, OCR badges. Minus 1 for **B-1** stuck `"Cloning"` card. |
| 2 | Match between system and real world | **4/5** | Plain English status messages & Marathi/Hindi support. Minus 1 for `"$ query repo"` / `λ function:` developer jargon in chat/viewer and placeholder missing `https://`. |
| 3 | User control and freedom | **4/5** | Every destructive action (remove repo, re-index, clear repo/doc chat, delete doc, sign out) has Cancel & Confirm; Stop button halts large indexing jobs. Minus 1 for **L-1** (`Ctrl+K` Esc focus) and **B-1** requiring reload. |
| 4 | Consistency and standards | **3/5** | Cohesive M3 Expressive shell/rail/dialogs, but residual sharp `rounded border font-mono` boxes remain in chat/viewer/docs, duplicate `"New"` buttons (**L-2**), duplicate mobile section switcher (**L-3**). |
| 5 | Error prevention | **3/5** | Empty-submit disabled & confirmation dialogs protect against mistakes. Minus 2 for missing `maxLength={1000}` (**M-7**), placeholder/URL validation mismatch (**M-6**), and **H-2** locking unrelated repo chat. |
| 6 | Recognition rather than recall | **4/5** | Sample prompts, inline + card citations, `All`/`None` doc toggles, side-by-side OCR verification. Minus 1 for **H-4** hidden mobile row actions and duplicate `"Repos"`/`"Docs"` rail labels. |
| 7 | Flexibility and efficiency of use | **4/5** | `Ctrl/Cmd+K`, `Alt+1/2/3`, drag-resize with double-click reset, shared cache reuse. Minus 1 for missing `Shift+Enter` multiline composer. |
| 8 | Aesthetic and minimalist design | **4/5** | Calm M3 Expressive light & dark tonal hierarchy, clean spacing, generous pane rounding. Minus 1 for duplicate header/subheader chrome (`New`, `[2]`, mobile `Repos`/`Docs`) and **H-3** Stop overlap. |
| 9 | Help users recognize, diagnose, recover from errors | **4/5** | `"Server is waking up, please retry."` + Retry button, stale-code 404 message, OCR `[unclear]` warnings, quota reset times. |
| 10 | Help and documentation | **3/5** | Good onboarding cards and privacy notice (`"Don't upload sensitive documents."`), no inline character limit hint or keyboard shortcut legend. |

---

## UX Suggestions (Ranked by Impact & Effort — Separate from Bugs)

1. **High impact · Low effort:** Disambiguate collapsed rail labels (e.g., use `"Sidebar"` / `"Repos"` or group Panels visually below a titled divider) so users don't see two `"Repos"` or two `"Docs"` buttons.
2. **High impact · Low effort:** Remove the duplicate mobile `Repos`/`Docs` pill from `ChatPanel` and `DocumentChatPanel` headers so `"Documents"` never truncates to `"Docume..."` on `360–390px`.
3. **High impact · Medium effort:** Use `scrollIntoView({ behavior: "auto", block: "center" })` in `CodeViewer` when files exceed ~200 lines so jumping to line 1,000 feels instant.
4. **Medium impact · Low effort:** Add a subtle character counter (`920/1000`) when nearing the 1,000-character limit and replace `rounded border font-mono` residuals with M3 Expressive tonal cards/pills.
5. **Medium impact · Medium effort:** Virtualize chats above ~80 messages (or window older messages) and add `<meta name="description">` + `public/robots.txt` to lift Lighthouse SEO from 82 to 100.

---

## How to Rerun

```powershell
cd qa
npm test              # Runs full Chromium, Firefox & WebKit suites against ../frontend/dist
npm run test:chromium # Chromium only
npm run lighthouse    # Desktop & Mobile Lighthouse audits against ../frontend/dist
```

---

## Top 5 Fixes Recommended (Awaiting Your Approval)

1. **Fix B-1 (`App.jsx:602-615`):** Call `setIngesting(false)` in the `reused_shared_repo` branch so adding a duplicate/cached repo never locks the sidebar permanently.
2. **Fix H-1 (`App.jsx:445-464, 826-849`):** Add request-ID guards (or `AbortController`) to `handleOpenCitation` and `handleOpenDocPage` so slow prior requests never overwrite newer selections.
3. **Fix H-3 & H-4 (`Sidebar.jsx:450, 503-559`):** Reserve proper right padding (or move row actions into a compact menu/second line when indexing) and keep row actions visible on touch devices (`opacity-100 lg:opacity-0 lg:group-hover:opacity-100`).
4. **Fix H-2 (`App.jsx:68, 770-824`):** Track `askingByRepo` per `repoId` instead of a global `asking` boolean so Repo B remains usable while Repo A is generating.
5. **Fix M-1, M-2, M-3, M-4, M-5 (WCAG 2.2 AA polish):** Raise selected-repo subtitle & light-theme Shiki contrast ≥ 4.5:1, align `aria-label` with visible text, add `tabIndex={0}` on `.shiki-container`, expand mobile touch targets for `All`/`None` and doc checkboxes to ≥ 44 px, and add descriptive `aria-label` to inline doc citation chips.
