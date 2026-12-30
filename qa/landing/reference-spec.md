# Reference Spec — `dorkly-frontend.vercel.app`

Captured on `2026-12-30` with Playwright (`Chromium`, `deviceScaleFactor: 1`) at `1440×900`, `768×1024`, and `390×844` on branch `feat/landing`.
Design language measurements only — no code, text, logo, or images are copied.

## Captured Artifacts
- **Videos:**
  - [desktop-1440.webm](file:///e:/RepoFetch/qa/landing/videos/desktop-1440.webm) (`3.48 MB` — load, slow full scroll, hovers, step/persona clicks, FAQ accordion)
  - [tablet-768.webm](file:///e:/RepoFetch/qa/landing/videos/tablet-768.webm) (`2.25 MB`)
  - [mobile-390.webm](file:///e:/RepoFetch/qa/landing/videos/mobile-390.webm) (`1.78 MB`)
- **Full-page & key screenshots:**
  - [desktop-1440-fullpage.png](file:///e:/RepoFetch/qa/landing/screenshots/desktop-1440-fullpage.png), [tablet-768-fullpage.png](file:///e:/RepoFetch/qa/landing/screenshots/tablet-768-fullpage.png), [mobile-390-fullpage.png](file:///e:/RepoFetch/qa/landing/screenshots/mobile-390-fullpage.png)
  - Section shots: `desktop-1440-00-hero.png` through `desktop-1440-08-y5099.png`, `desktop-1440-accordion-open.png`, `tablet-768-00-hero.png`, `mobile-390-00-hero.png`, `mobile-390-02-y1216.png`
- **Raw telemetry:** [reference-telemetry.json](file:///e:/RepoFetch/qa/landing/reference-telemetry.json)

---

## 1. Layout, Page Rhythm & Grid
- **Page height / horizontal overflow:**
  - `1440×900`: `5999px` tall, `overflow-x: false`
  - `768×1024`: `6322px` tall, `overflow-x: false`
  - `390×844`: `8993px` tall, `overflow-x: false`
- **Content container:** `max-width: 1160px`, horizontal padding `24px`.
- **Standard section vertical padding:** `88px 0` (Hero: `88px 24px 0`; Footer: `64px 0 32px`).
- **Band alternation (key visual signature):** Light (`#FAFAFA`) → **Full-bleed dark (`#111114`)** right under hero → Light → Light → Light → Light → Light → **Full-bleed dark (`#111114`)** metrics band → Light CTA → Light FAQ → **Full-bleed dark (`#111114`)** footer.
- **Measured desktop grids (`1440px`):**
  1. Hero demo card: `2` columns (`618px` demo / `300px` explanation panel inside a `1px` bordered `16px`-radius shell).
  2. Problem cards: `3` equal columns (`357px × 3`, `gap: 20px`).
  3. Feature row: `4` equal columns (`254px × 4`, `gap: 32px`, borderless).
  4. Evidence split: `2` equal columns (`524px × 2`, `gap: 64px`).
  5. Persona tab content: `2` equal columns (`528px × 2`, `gap: 56px`).
  6. Dark stats band: `3` equal columns (`357px × 3`, `gap: 20px`).
  7. Footer: `4` columns (brand tagline + 3 link columns) + bottom copyright hairline.
- **Mobile (`390px`):** Nav hides middle anchor links and keeps brand logo + `Sign up` + `Sign in` buttons side-by-side (no hamburger menu). Grids stack to `1` column; hero step strip stays 4-up pill bar.

---

## 2. Fonts & Type Scale (Computed at `1440px`)
Loaded fonts: **`Inter`** (`100 900`, normal) and **`JetBrains Mono`** (`100 800`, normal) — the exact same font families RepoFetch already self-hosts (plus RepoFetch's `Noto Sans Devanagari` fallback).

| Role | Font Family | Size | Weight | Line Height | Letter Spacing | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Eyebrow label | Inter | `12px` | `500` | `16px` (`1.33`) | `0.6px` (`0.05em`) | Uppercase, muted zinc `#71717A` |
| `h1` (Hero) | Inter | `58px` (mobile `42px` in class) | `700` | `61.48px` (`1.06`) | `-1.45px` (`-0.025em`) | Centered, tight 2-line display heading |
| `h2` (Sections) | Inter | `33px` | `700` | `49.5px` (`1.5` — visual line looks tighter due to single/two-line wraps) | `-0.825px` (`-0.025em`) | Bold tight tracking |
| `h3` (Card titles) | Inter | `16.5px` | `600` | `24.75px` (`1.5`) | `normal` | Short 3–5 word titles |
| Body / lead `<p>` | Inter | `15.5px`–`16px` | `400` | `23.25px`–`24px` | `normal` | `max-width: ~560–580px` centered |
| Card body copy | Inter | `14px` | `400` | `22.75px` (`1.625`) | `normal` | Crisp readability |
| Pill / button / nav | Inter | `13px`–`14.5px` | `500` | `~19.5px`–`21px` | `normal` | Tabular feel |
| Demo query bar | JetBrains Mono | *(not measured separately)* | `400` | — | — | Prompt/query text + `⌘K` badge |

---

## 3. Colors (Measured — RepoFetch Must Map to Graphite Emerald)
| Role | Reference Measured Value |
| --- | --- |
| Light page background | `#FAFAFA` (`rgb(250, 250, 250)`) |
| Primary light surface (cards) | `#FFFFFF` |
| Primary ink (light) | `#18181B` (`rgb(24, 24, 27)`) |
| Secondary body ink (light) | `#52525B` (`rgb(82, 82, 91)`) |
| Eyebrow / muted ink (light) | `#71717A` (`rgb(113, 113, 122)`) |
| Hairline border (light) | `#E4E4E7` / `#F0F0F0` |
| Sticky nav fill | `rgba(250, 250, 250, 0.85)` + `backdrop-filter: blur(4px)` + `1px solid #F0F0F0` |
| Dark contrast band bg | `#111114` (`rgb(17, 17, 20)`) |
| Dark card / pill surface | `#1B1B20` (`rgb(27, 27, 32)`) + `1px solid #2B2B32` |
| Dark band primary ink | `#F4F4F5` (`rgb(244, 244, 245)`) |
| Accent (NOT copied — RepoFetch uses Emerald!) | `#635BFF` (CTA/icons/checks), `#EDECFF` tint |
| Problem card 1 (warm amber) | `#FFF6EA` bg, `rgba(0,0,0,0.06)` chip, `#B45309` icon |
| Problem card 2 (cool teal/mint) | `#EAF7F5` bg, `rgba(0,0,0,0.06)` chip, `#0F766E` icon |
| Problem card 3 (soft neutral/lavender) | `#F1F0FF` bg, `rgba(0,0,0,0.06)` chip, `#5148E5` icon |
| Dark mode toggle | **None** on reference site (uses light + dark contrast bands only) |

---

## 4. Radii, Spacing & Shadows
- **Radii:**
  - Cards (hero demo, problem, evidence, dark stat): `16px`
  - Inner result list box: `12px`
  - Icon chips (inside problem/feature cards): `10px`
  - Primary CTA buttons: `8px` (nav) / `10px` (final CTA)
  - Pills, hero badge, step switcher, persona tabs, dark-band chips: `9999px`
- **Padding:** Problem & dark stat cards `28px`; evidence card `24px`; nav buttons `8px 16px` (`~36–38px` tall); final CTA `10px 22px` (`~42px` tall); step tabs `8px 18px`; dark band pills `10px 18px`.
- **Shadows (very quiet — border/tone driven):**
  - Hero demo shell & evidence card: `0 1px 3px rgba(24, 24, 27, 0.04)`
  - Active step pill: `0 1px 2px rgba(24, 24, 27, 0.06)`
  - Problem, feature, dark stat cards, footer: `none`

---

## 5. Animations & Transitions (Measured via `document.getAnimations()`)
- **No CSS `animation-timeline` scroll-driven rules found (`0`).** Animations are JS-triggered (WAAPI / Motion library style, `cubic-bezier(0.21, 0.47, 0.32, 0.98)`).
- **CSS `@keyframes` present:** `pulse` (`50% { opacity: 0.5 }`, `2000ms linear infinite` — used on the demo cursor & skeleton placeholders) and `spin`.
- **Headings are NOT split into words or characters:** `h1` and all `h2` elements had `childTagCount: 0`. Each heading animates as a whole block (preserving screen-reader readability).

| Element / Trigger | Properties | Duration | Easing | Delay / Stagger |
| --- | --- | --- | --- | --- |
| Hero badge (load) | WAAPI reveal *(exact transform/filter start not captured — see below)* | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `0ms` |
| Hero `h1` (load) | WAAPI reveal (whole element) | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `80ms` |
| Hero subtitle `<p>` (load) | WAAPI reveal | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `160ms` |
| Hero step strip + demo card (load) | WAAPI reveal | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `240ms` |
| Demo cursor blink (loop) | `opacity` (`pulse`) | `2000ms` | `linear` | infinite |
| Demo result rows/pills (on load/step) | WAAPI reveal | `200ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `0ms` |
| Step strip click (`Search`→`Verify`→...) | Button color/bg/border CSS transition + panel cross-fade `opacity` `1→0` | `150ms` | `ease-out` / `cubic-bezier(0.4, 0, 0.2, 1)` | `0ms` |
| Dark band pills (scroll enter) | WAAPI reveal | `300ms` | `ease-out` | `50ms` stagger (`0, 50, 100, 150, 200ms`) |
| Section heading blocks (scroll enter) | WAAPI reveal (`opacity 0→1`) | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `0ms` |
| Problem cards × 3 (scroll enter) | WAAPI reveal | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `80ms` stagger (`0, 80, 160ms`) |
| Feature items × 4 (scroll enter) | WAAPI reveal | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `60ms` stagger (`0, 60, 120, 180ms`) |
| Evidence split (scroll enter) | WAAPI reveal | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | Left `0ms`, right card `100ms` |
| Persona tab switch | Panel fade out `250ms` `ease-out`, bullets fade in `300ms` `cubic-bezier(0.25, 0.1, 0.35, 1)`, buttons CSS transition `150ms` | `150–300ms` | mixed above | `0ms` |
| Dark stat cards × 3 (scroll enter) | WAAPI reveal | `500ms` | `cubic-bezier(0.21, 0.47, 0.32, 0.98)` | `80ms` stagger (`0, 80, 160ms`) |
| FAQ accordion open/close | `opacity` (`0→1` / `1→0`) on `div.overflow-hidden` | `220ms` | `ease-in-out` | `0ms` |
| Sticky nav (top vs scrolled) | **No change measured** — same `rgba(250,250,250,0.85)`, `blur(4px)`, `1px solid #F0F0F0` at `y=0` and `y=150` | — | — | — |
| Card hover | **No transform/shadow change measured** | — | — | — |

### Could Not Measure
- **Exact initial `transform` / `filter` keyframe offsets of the hero `h1` entrance:** `earlyKfs` ran at `120ms`/`320ms` before client hydration (`at: 4420ms` in the first trace), so only duration (`500ms`), delay (`80ms`), easing (`cubic-bezier(0.21, 0.47, 0.32, 0.98)`), and DOM structure (`childTagCount: 0`) were captured directly.
- **Exact `motion` / JS bundle source code** (intentionally not decompiled/copied).
- **Nav transition on dark bands** or **demo typing cadence per character** (video captured; exact ms/char not programmatically sampled).
- **Mobile hamburger menu:** not present on the reference site (only `Sign up` and `Sign in` appear in the header at `390px`).
- **Dark theme colors on reference:** reference site has no light/dark toggle.

---

## 6. Key Differences vs. Prompt Table (Real Site Wins — Need Your Approval)
1. **Headline motion:** Real site reveals `<h1>` as a **single block** (`500ms`, `cubic-bezier(0.21, 0.47, 0.32, 0.98)`), NOT split word-by-word with blur.
   - *Recommendation:* Keep `<h1>` unsplit (better for screen readers and matches the real site); use crisp `translateY` + `opacity` + subtle light `blur(4px → 0)` on the whole block (disabled under `prefers-reduced-motion`).
2. **Hero CTAs:** Real site has **no buttons inside the hero** (only nav `Sign up`/`Sign in` + step strip + interactive split demo card).
   - *Proposal:* Add two clean buttons (`Get started` + `Sign in`) right under the hero subtitle as requested, OR omit them to match the reference strictly.
3. **`BUILT FOR` section (no marquee):** Real site uses a **full-bleed dark contrast band (`#111114`)** with two centered wrapping rows of rounded pill chips (`300ms ease-out`, `50ms` stagger) — **no scrolling marquee**.
   - *Recommendation:* Follow the real site (dark band + centered static pill chips for the 14 Tree-sitter languages + `PDF`, `DOCX`, `PNG`, `JPG`, `TXT`, `EN / HI / MR`). Much calmer and cleaner!
4. **Persona tabs accessibility & sliding indicator:** Real site uses plain `<button>` pills (solid dark active, outlined inactive) with no `role="tab"` and no sliding indicator.
   - *Recommendation:* Keep the crisp pill look, add proper `role="tablist"`/`role="tab"`, and optional CSS sliding indicator or instant smooth pill transition.
5. **Channels section (`Email, Telegram, Discord, Webhooks, REST API`):** Real site has it; **RepoFetch has no webhooks/alerts.**
   - *Recommendation:* **Skip** this band (only true claims!).
6. **Dark 3-card metrics band (`500+`, `24h`, `100%`):** Real site shows target stats; RepoFetch forbids invented counts/testimonials.
   - *Recommendation:* Replace with **3 verified technical facts from `README.md`**: `14` (Tree-sitter code languages), `3` (OCR scripts: English, Hindi, Marathi), `0` (lines of cloned code executed).
7. **Theme & Palette:** Real site is light-only with `#635BFF` purple accent and dark contrast bands. RepoFetch **must** keep **Graphite Emerald** (`#047857` light / `#34D399` dark) in **both Light and Dark themes** (in Dark mode, contrast bands step cleanly between `#0F1412` and `#0A0E0C` / `#171E1B` so nothing looks flat).
8. **Live demo pause control:** Real site loops a blinking cursor without a pause button. RepoFetch will add a real **Pause / Play** control and label the card **`Example`**.
9. **No `motion/react` needed:** Pure CSS (`@keyframes`, `@starting-style`, `transition`, `cubic-bezier(0.21, 0.47, 0.32, 0.98)`) + `IntersectionObserver` replicates every reveal, stagger, tab cross-fade, and accordion cleanly with **0 extra dependencies**.

---

## 7. Verified RepoFetch Facts (from `README.md` — Only True Claims)
- **Code languages (14 Tree-sitter parsers):** JavaScript, JSX, TypeScript, TSX, Python, Java, C, C++, Go, Rust, C#, Ruby, PHP, Kotlin (plus line-window fallback for configs/other languages & `.ipynb` cells).
- **Document formats:** PDF, DOCX, PNG, JPG, TXT (`10 MB`, `100 pages`, `10 docs` per user default).
- **Multilingual OCR & search:** English, Hindi, and Marathi (including mixed pages), `[unclear]` warnings, Devanagari-aware full-text search.
- **Safety & Privacy:** Public GitHub repos only (shallow clone, never executes cloned code, `MAX_REPO_SIZE_MB=200`, `MAX_REPO_FILES=5000`); private documents isolated per user with Postgres `FORCE ROW LEVEL SECURITY` and never shared across accounts.
- **Grounding:** Hybrid search + reranking, exact line/page citations verified server-side, `"I don't know"` fallback when sources don't support an answer.
- **Daily limits (configurable defaults):** `5` repos/day, `10` embeds/day, `30` questions/day.
- **Auth:** Email/Password, Google, and GitHub via Neon Auth (OAuth redirects must continue to work seamlessly).
