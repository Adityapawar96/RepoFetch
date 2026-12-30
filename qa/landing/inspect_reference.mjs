import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "../node_modules/@playwright/test/index.mjs";

const TARGET_URL = "https://dorkly-frontend.vercel.app/";
const OUT_DIR = path.resolve(import.meta.dirname);
const SHOTS_DIR = path.join(OUT_DIR, "screenshots");
const VIDEOS_DIR = path.join(OUT_DIR, "videos");

await fs.mkdir(SHOTS_DIR, { recursive: true });
await fs.mkdir(VIDEOS_DIR, { recursive: true });

function summarizeAnimation(a) {
  const effect = a.effect;
  const timing = effect?.getComputedTiming ? effect.getComputedTiming() : {};
  const keyframes = effect?.getKeyframes ? effect.getKeyframes().slice(0, 6) : [];
  const target = effect?.target;
  const tag = target?.tagName?.toLowerCase() || "";
  const cls =
    typeof target?.className === "string"
      ? target.className.split(/\s+/).filter(Boolean).slice(0, 4).join(".")
      : "";
  const text = (target?.textContent || "").trim().replace(/\s+/g, " ").slice(0, 45);
  return {
    type: a.constructor?.name || "Animation",
    id: a.id || null,
    animationName: a.animationName || null,
    transitionProperty: a.transitionProperty || null,
    playState: a.playState,
    duration: timing.duration ?? null,
    delay: timing.delay ?? null,
    easing: timing.easing ?? null,
    iterations: timing.iterations ?? null,
    fill: timing.fill ?? null,
    target: `${tag}${cls ? "." + cls : ""}`,
    targetText: text,
    keyframes: keyframes.map((kf) => {
      const pick = {};
      for (const k of ["offset", "opacity", "transform", "filter", "clipPath", "backgroundColor", "borderColor", "width", "left", "height", "color", "easing"]) {
        if (kf[k] !== undefined) pick[k] = kf[k];
      }
      return pick;
    }),
  };
}

async function runViewport(browser, { name, width, height, fullAudit = false }) {
  const tmpVideoDir = path.join(VIDEOS_DIR, `tmp-${name}`);
  await fs.mkdir(tmpVideoDir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width, height },
    recordVideo: { dir: tmpVideoDir, size: { width, height } },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const report = {
    viewport: { width, height },
    url: TARGET_URL,
    loadedOk: false,
    title: "",
    fonts: [],
    scrollHeight: 0,
    horizontalOverflow: false,
    loadAnimations: [],
    cssVariables: {},
    keyframesCss: [],
    stylesheets: [],
    scripts: [],
    sections: [],
    typography: {},
    headerStates: {},
    scrollAnimations: [],
    interactions: [],
    headingRevealStructure: [],
    notes: [],
  };

  // Capture early animations as soon as DOM parses
  await page.addInitScript(() => {
    window.__earlyAnims = [];
    const snap = () => {
      try {
        for (const a of document.getAnimations({ subtree: true })) {
          const t = a.effect?.getComputedTiming?.() || {};
          const tgt = a.effect?.target;
          window.__earlyAnims.push({
            at: Math.round(performance.now()),
            type: a.constructor?.name || "Anim",
            name: a.animationName || a.transitionProperty || null,
            dur: t.duration,
            delay: t.delay,
            easing: t.easing,
            target: tgt ? `${tgt.tagName.toLowerCase()} ${String(tgt.className || "").slice(0, 60)}` : "",
            text: (tgt?.textContent || "").trim().slice(0, 40),
          });
        }
      } catch {}
    };
    window.addEventListener("DOMContentLoaded", () => {
      snap();
      setTimeout(snap, 100);
      setTimeout(snap, 350);
      setTimeout(snap, 800);
      setTimeout(snap, 1500);
    });
  });

  const resp = await page.goto(TARGET_URL, { waitUntil: "networkidle", timeout: 45000 }).catch(async (err) => {
    report.notes.push(`networkidle timeout/error: ${err.message}`);
    return await page.goto(TARGET_URL, { waitUntil: "load", timeout: 45000 });
  });
  report.status = resp?.status() ?? null;
  report.title = await page.title();

  await page.evaluate(async () => {
    try {
      await document.fonts.ready;
    } catch {}
  });
  // Capture early load video moment
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-00-hero.png`), fullPage: false });

  report.loadedOk = true;
  report.loadAnimations = await page.evaluate(() => ({
    early: (window.__earlyAnims || []).slice(0, 120),
    activeNow: document.getAnimations({ subtree: true }).slice(0, 60).map((a) => {
      const t = a.effect?.getComputedTiming?.() || {};
      const tgt = a.effect?.target;
      return {
        type: a.constructor?.name || "Anim",
        name: a.animationName || a.transitionProperty || null,
        playState: a.playState,
        dur: t.duration,
        delay: t.delay,
        easing: t.easing,
        iterations: t.iterations,
        target: tgt ? `${tgt.tagName.toLowerCase()}.${String(tgt.className || "").split(/\s+/).slice(0, 3).join(".")}` : "",
        text: (tgt?.textContent || "").trim().slice(0, 40),
      };
    }),
  }));

  // Capture initial header state (scrollY = 0)
  const getHeaderStyle = async () =>
    page.evaluate(() => {
      const h = document.querySelector("header, nav");
      if (!h) return null;
      const cs = getComputedStyle(h);
      return {
        tag: h.tagName.toLowerCase(),
        position: cs.position,
        height: cs.height,
        backgroundColor: cs.backgroundColor,
        borderBottom: `${cs.borderBottomWidth} ${cs.borderBottomStyle} ${cs.borderBottomColor}`,
        backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || "none",
        boxShadow: cs.boxShadow,
        padding: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
        maxWidth: cs.maxWidth,
        transition: cs.transition,
      };
    });
  report.headerStates.top = await getHeaderStyle();

  // Extract fonts, variables, keyframes, computed styles & section structure
  if (fullAudit) {
    const styleData = await page.evaluate(() => {
      const fonts = Array.from(document.fonts)
        .filter((f) => f.status === "loaded")
        .map((f) => ({ family: f.family, weight: f.weight, style: f.style }));
      const uniqueFonts = Array.from(new Map(fonts.map((f) => [`${f.family}|${f.weight}|${f.style}`, f])).values());

      const stylesheets = Array.from(document.styleSheets).map((s) => ({
        href: s.href || "inline",
        rulesCount: (() => {
          try { return s.cssRules.length; } catch { return -1; }
        })(),
      }));
      const scripts = Array.from(document.scripts)
        .map((s) => s.src)
        .filter(Boolean);

      const cssVariables = {};
      const rootCs = getComputedStyle(document.documentElement);
      const keyframesCss = [];
      const transitionSamples = new Set();

      const scanRules = (rules) => {
        for (const r of rules) {
          if (r.cssRules && r.type !== CSSRule.KEYFRAMES_RULE) {
            scanRules(r.cssRules);
          }
          if (r.type === CSSRule.KEYFRAMES_RULE) {
            keyframesCss.push({
              name: r.name,
              css: r.cssText.slice(0, 600),
            });
          } else if (r.selectorText && (r.selectorText === ":root" || r.selectorText === "html" || r.selectorText === ".dark" || r.selectorText.includes("[data-theme"))) {
            for (const prop of r.style) {
              if (prop.startsWith("--")) {
                cssVariables[`${r.selectorText}::${prop}`] = r.style.getPropertyValue(prop).trim();
              }
            }
          }
          if (r.style?.transition && r.style.transition !== "none" && transitionSamples.size < 40) {
            transitionSamples.add(`${r.selectorText}: ${r.style.transition}`);
          }
        }
      };

      for (const sheet of document.styleSheets) {
        try {
          scanRules(sheet.cssRules);
        } catch {}
      }

      // Capture computed root custom vars referenced frequently
      const bodyCs = getComputedStyle(document.body);
      const sampleEl = (el) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60),
          className: String(el.className || "").slice(0, 100),
          width: Math.round(r.width),
          height: Math.round(r.height),
          fontFamily: cs.fontFamily,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          lineHeight: cs.lineHeight,
          letterSpacing: cs.letterSpacing,
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          backgroundImage: cs.backgroundImage !== "none" ? cs.backgroundImage.slice(0, 180) : "none",
          border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
          borderRadius: cs.borderRadius,
          boxShadow: cs.boxShadow,
          padding: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
          gap: cs.gap,
          maxWidth: cs.maxWidth,
          display: cs.display,
          gridTemplateColumns: cs.gridTemplateColumns,
          transition: cs.transition,
          filter: cs.filter,
          backdropFilter: cs.backdropFilter,
        };
      };

      const typography = {
        body: sampleEl(document.body),
        h1: Array.from(document.querySelectorAll("h1")).slice(0, 3).map(sampleEl),
        h2: Array.from(document.querySelectorAll("h2")).slice(0, 8).map(sampleEl),
        h3: Array.from(document.querySelectorAll("h3")).slice(0, 8).map(sampleEl),
        p: Array.from(document.querySelectorAll("p")).slice(0, 6).map(sampleEl),
        buttons: Array.from(document.querySelectorAll("button, a[role='button'], header a")).slice(0, 12).map(sampleEl),
        cards: Array.from(document.querySelectorAll("[class*='card'], article, [class*='rounded-2xl'], [class*='rounded-3xl']")).slice(0, 10).map(sampleEl),
        footer: sampleEl(document.querySelector("footer")),
      };

      // Inspect heading DOM splitting for word/char reveal
      const headingRevealStructure = Array.from(document.querySelectorAll("h1, h2")).slice(0, 8).map((h) => ({
        tag: h.tagName.toLowerCase(),
        text: (h.textContent || "").trim().replace(/\s+/g, " ").slice(0, 70),
        childTagCount: h.querySelectorAll("span, div").length,
        innerHTMLSample: h.innerHTML.slice(0, 320),
        ariaLabel: h.getAttribute("aria-label"),
      }));

      // Detect CSS color variables directly on root computed style
      const rootVarsSample = {};
      for (const k of Object.keys(cssVariables)) {
        rootVarsSample[k] = cssVariables[k];
      }

      return {
        fonts: uniqueFonts,
        stylesheets,
        scripts,
        cssVariables: rootVarsSample,
        keyframesCss: keyframesCss.slice(0, 40),
        transitionSamples: Array.from(transitionSamples),
        typography,
        headingRevealStructure,
        bodyBg: bodyCs.backgroundColor,
        bodyColor: bodyCs.color,
        htmlClass: document.documentElement.className,
        htmlDataTheme: document.documentElement.getAttribute("data-theme"),
      };
    });
    Object.assign(report, styleData);
  }

  // Slow full scroll top -> bottom, capturing section screenshots and active animations
  const totalHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  report.scrollHeight = totalHeight;
  report.horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );

  // Measure section boundaries
  report.sections = await page.evaluate(() =>
    Array.from(document.querySelectorAll("section, main > div, footer")).slice(0, 20).map((el, idx) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const heading = el.querySelector("h1, h2, h3");
      return {
        idx,
        tag: el.tagName.toLowerCase(),
        id: el.id || null,
        top: Math.round(r.top + window.scrollY),
        height: Math.round(r.height),
        heading: heading ? (heading.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60) : "",
        bg: cs.backgroundColor,
        padding: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
      };
    })
  );

  const step = Math.round(height * 0.72);
  let shotIdx = 1;
  for (let y = step; y < totalHeight + step && shotIdx <= 18; y += step) {
    const targetY = Math.min(y, Math.max(0, totalHeight - height));
    await page.evaluate((pos) => window.scrollTo({ top: pos, behavior: "instant" }), targetY);
    await page.waitForTimeout(220);
    const activeAnims = await page.evaluate(() =>
      document.getAnimations({ subtree: true }).map((a) => {
        const t = a.effect?.getComputedTiming?.() || {};
        const tgt = a.effect?.target;
        return {
          type: a.constructor?.name || "Anim",
          name: a.animationName || a.transitionProperty || null,
          dur: t.duration,
          delay: t.delay,
          easing: t.easing,
          playState: a.playState,
          target: tgt ? `${tgt.tagName.toLowerCase()}.${String(tgt.className || "").split(/\s+/).slice(0, 3).join(".")}` : "",
          text: (tgt?.textContent || "").trim().slice(0, 35),
        };
      })
    );
    if (activeAnims.length > 0) {
      report.scrollAnimations.push({ scrollY: targetY, count: activeAnims.length, anims: activeAnims.slice(0, 15) });
    }
    await page.waitForTimeout(650);
    if (fullAudit || shotIdx <= 6) {
      await page.screenshot({
        path: path.join(SHOTS_DIR, `${name}-${String(shotIdx).padStart(2, "0")}-y${targetY}.png`),
        fullPage: false,
      });
    }
    shotIdx += 1;
    if (targetY >= totalHeight - height) break;
  }

  // Scrolled header style
  report.headerStates.scrolled = await getHeaderStyle();

  // Record interactive states (hovers, tabs, accordions, menus) on desktop & mobile menu on 390
  const recordInteraction = async (label, fn) => {
    try {
      const before = await fn();
      await page.waitForTimeout(180);
      const anims = await page.evaluate(() =>
        document.getAnimations({ subtree: true }).slice(0, 12).map((a) => {
          const t = a.effect?.getComputedTiming?.() || {};
          const tgt = a.effect?.target;
          return {
            type: a.constructor?.name || "Anim",
            name: a.animationName || a.transitionProperty || null,
            dur: t.duration,
            delay: t.delay,
            easing: t.easing,
            target: tgt ? `${tgt.tagName.toLowerCase()}.${String(tgt.className || "").split(/\s+/).slice(0, 3).join(".")}` : "",
          };
        })
      );
      await page.waitForTimeout(350);
      report.interactions.push({ label, before: before ?? null, anims });
    } catch (err) {
      report.interactions.push({ label, error: err.message });
    }
  };

  if (fullAudit) {
    // Scroll back to top and hover nav links + CTA buttons
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(300);

    await recordInteraction("hover-primary-cta", async () => {
      const btn = page.locator("a, button").filter({ hasText: /get started|start|try|sign up|create/i }).first();
      if (await btn.count()) {
        await btn.hover();
        return await btn.textContent();
      }
      return "none";
    });

    await recordInteraction("hover-nav-link", async () => {
      const link = page.locator("header a, nav a").first();
      if (await link.count()) {
        await link.hover();
        return await link.textContent();
      }
      return "none";
    });

    // Click any role=tab buttons
    const tabs = page.locator('[role="tab"]');
    const tabCount = await tabs.count();
    for (let i = 0; i < Math.min(tabCount, 4); i++) {
      await recordInteraction(`tab-${i}`, async () => {
        await tabs.nth(i).scrollIntoViewIfNeeded();
        await tabs.nth(i).click();
        return await tabs.nth(i).textContent();
      });
    }
    if (tabCount > 0) {
      await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-tabs-active.png`) });
    }

    // Click FAQ / accordion buttons (`aria-expanded`)
    const accordions = page.locator('button[aria-expanded], summary');
    const accCount = await accordions.count();
    report.notes.push(`Found ${tabCount} [role=tab] and ${accCount} [aria-expanded]/summary controls.`);
    for (let i = 0; i < Math.min(accCount, 3); i++) {
      const el = accordions.nth(i);
      const visible = await el.isVisible().catch(() => false);
      if (!visible) continue;
      await recordInteraction(`accordion-${i}`, async () => {
        await el.scrollIntoViewIfNeeded();
        const label = (await el.textContent())?.trim().slice(0, 50);
        await el.click();
        return label;
      });
    }
    if (accCount > 0) {
      await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-accordion-open.png`) });
    }

    // Also try hovering cards
    await recordInteraction("hover-card", async () => {
      const card = page.locator("section article, [class*='rounded-2xl']").first();
      if (await card.count()) {
        await card.scrollIntoViewIfNeeded();
        await card.hover();
        return (await card.textContent())?.trim().slice(0, 40);
      }
      return "none";
    });

    // Check dark/light toggle if present
    const themeToggle = page.locator('button[aria-label*="theme" i], button[aria-label*="dark" i], button[aria-label*="mode" i]').first();
    if (await themeToggle.count()) {
      await recordInteraction("theme-toggle", async () => {
        await themeToggle.scrollIntoViewIfNeeded();
        await themeToggle.click();
        return document.documentElement?.className || "clicked";
      }).catch(() => {});
      await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-theme-toggled.png`) });
    }

    // Capture full-page screenshot for overall visual review
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-fullpage.png`), fullPage: true });
  } else if (name === "mobile-390") {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(300);
    // Open mobile menu button if present
    const menuBtn = page.locator('header button[aria-label*="menu" i], header button[aria-expanded]').first();
    if (await menuBtn.count()) {
      await recordInteraction("mobile-menu-open", async () => {
        await menuBtn.click();
        return await menuBtn.getAttribute("aria-label");
      });
      await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-menu-open.png`) });
    }
  }

  // Also grab full-page at 768 and 390
  if (!fullAudit) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-fullpage.png`), fullPage: true });
  }

  const video = page.video();
  await context.close();
  if (video) {
    const src = await video.path();
    const dst = path.join(VIDEOS_DIR, `${name}.webm`);
    await fs.rename(src, dst);
    await fs.rm(tmpVideoDir, { recursive: true, force: true });
    report.video = `videos/${name}.webm`;
  }
  return report;
}

const browser = await chromium.launch({ headless: true });
try {
  const results = {};
  results.desktop1440 = await runViewport(browser, { name: "desktop-1440", width: 1440, height: 900, fullAudit: true });
  results.tablet768 = await runViewport(browser, { name: "tablet-768", width: 768, height: 1024, fullAudit: false });
  results.mobile390 = await runViewport(browser, { name: "mobile-390", width: 390, height: 844, fullAudit: false });
  await fs.writeFile(path.join(OUT_DIR, "reference-telemetry.json"), JSON.stringify(results, null, 2), "utf8");
  console.log("DONE", Object.keys(results));
} finally {
  await browser.close();
}
