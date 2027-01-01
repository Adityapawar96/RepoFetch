/*
 * Adapted from StickerFlood (21st.dev) to JavaScript with local Devicon SVGs.
 *
 * Devicon icons (javascript, typescript, python, c, cplusplus, csharp, go,
 * rust, ruby, php, kotlin) are licensed under MIT:
 *   Copyright (c) 2015 konpa — https://github.com/devicons/devicon
 *   See frontend/THIRD_PARTY_NOTICES.md for the full license text.
 *
 * Java uses a plain text sticker instead of the Oracle coffee cup logo.
 * All logos remain trademarks of their respective owners; RepoFetch is not
 * affiliated with or endorsed by them.
 */

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import javascriptSvg from "devicon/icons/javascript/javascript-original.svg?raw";
import typescriptSvg from "devicon/icons/typescript/typescript-original.svg?raw";
import pythonSvg from "devicon/icons/python/python-original.svg?raw";
import cSvg from "devicon/icons/c/c-original.svg?raw";
import cplusplusSvg from "devicon/icons/cplusplus/cplusplus-original.svg?raw";
import csharpSvg from "devicon/icons/csharp/csharp-original.svg?raw";
import goSvg from "devicon/icons/go/go-original.svg?raw";
import rustSvg from "devicon/icons/rust/rust-original.svg?raw";
import rubySvg from "devicon/icons/ruby/ruby-original.svg?raw";
import phpSvg from "devicon/icons/php/php-original.svg?raw";
import kotlinSvg from "devicon/icons/kotlin/kotlin-original.svg?raw";

function nestSvg(raw) {
  const cleaned = raw
    .replace(/<\?xml[^>]*\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  return cleaned.replace(/<svg\b([^>]*)>/i, (_match, attrs) => {
    const stripped = attrs
      .replace(/\s+(?:x|y|width|height|preserveAspectRatio)=["'][^"']*["']/gi, "")
      .trim();
    return `<svg ${stripped} x="8" y="8" width="84" height="84" preserveAspectRatio="xMidYMid meet">`;
  });
}

export const STICKER_LABELS = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  java: "Java",
  c: "C",
  cplusplus: "C++",
  csharp: "C#",
  go: "Go",
  rust: "Rust",
  ruby: "Ruby",
  php: "PHP",
  kotlin: "Kotlin",
};

export const art = {
  javascript: nestSvg(javascriptSvg),
  typescript: nestSvg(typescriptSvg),
  python: nestSvg(pythonSvg),
  java: `<rect x="8" y="20" width="84" height="60" rx="16" fill="#1e2421" stroke="#3b4a43" stroke-width="2.5"/><text x="50" y="50" dy="0.35em" text-anchor="middle" font-family="Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="29" font-weight="800" letter-spacing="-0.03em" fill="#f4f4f5">Java</text>`,
  c: nestSvg(cSvg),
  cplusplus: nestSvg(cplusplusSvg),
  csharp: nestSvg(csharpSvg),
  go: nestSvg(goSvg),
  rust: nestSvg(rustSvg),
  ruby: nestSvg(rubySvg),
  php: nestSvg(phpSvg),
  kotlin: nestSvg(kotlinSvg),
};

export const stickerNames = Object.keys(art);

const stickerCache = new Map();

/**
 * One sticker cut out with a white border and soft shadow as an SVG data URL.
 * `lift` controls shadow distance (1 floats, 0.5 is stuck down).
 * `px` sets the rasterization target size for sharp high-DPI rendering.
 */
export function sticker(name, lift = 1, px = 256) {
  const key = `${name}:${lift}:${px}`;
  const cached = stickerCache.get(key);
  if (cached) return cached;
  const body = art[name];
  if (!body) return "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 128 128" width="${px}" height="${px}"><defs><filter id="rf-sticker-cut" x="-30%" y="-30%" width="160%" height="160%"><feMorphology in="SourceAlpha" operator="dilate" radius="5.5" result="edge"/><feFlood flood-color="#ffffff" result="white"/><feComposite in="white" in2="edge" operator="in" result="border"/><feGaussianBlur in="edge" stdDeviation="${3.5 * lift}" result="blurred"/><feOffset in="blurred" dy="${4 * lift}" result="offset"/><feFlood flood-color="#000000" flood-opacity="${0.45 * lift}" result="black"/><feComposite in="black" in2="offset" operator="in" result="shadow"/><feMerge><feMergeNode in="shadow"/><feMergeNode in="border"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g filter="url(#rf-sticker-cut)">${body}</g></svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  stickerCache.set(key, url);
  return url;
}

const VERT = `#version 300 es
in vec2 aCorner;
in vec4 aItem;
in float aScale;
uniform vec2 uView;
uniform float uHalf;
uniform vec2 uGrid;
out vec2 vUv;
void main() {
  float c = cos(aItem.z), s = sin(aItem.z);
  vec2 p = aCorner * uHalf * aScale;
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec2 at = aItem.xy + p;
  float col = mod(aItem.w, uGrid.x);
  float row = floor(aItem.w / uGrid.x);
  vUv = (vec2(col, row) + aCorner * 0.5 + 0.5) / uGrid;
  gl_Position = vec4(at.x / uView.x * 2.0 - 1.0, 1.0 - at.y / uView.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uAtlas;
out vec4 o;
void main() { o = texture(uAtlas, vUv); }`;

const STEP = 1 / 120;
const G = 5200 * STEP * STEP;
const K = 0.04;
const KN = 0.12;
const PULL = 0.6;
const VISC = 0.12;
const POUR = 0.7;
const FRESH = 0.35 / STEP;
const GROW = 0.6 / STEP;
const HOLD = 4;
const LINES = 4;
const FAN = 0.42;
const SPOUT_V = 420;
const LEAVE = 0.2 / STEP;

function decodeImageSafe(img) {
  return new Promise((resolve) => {
    if (img.complete && img.naturalWidth > 0) {
      resolve();
      return;
    }
    const done = () => {
      img.onload = null;
      img.onerror = null;
      resolve();
    };
    if (typeof img.decode === "function") {
      img.decode().then(done).catch(() => {
        if (img.complete) done();
        else {
          img.onload = done;
          img.onerror = done;
        }
      });
    } else {
      img.onload = done;
      img.onerror = done;
    }
  });
}

function StaticStickerGrid({ list, className = "" }) {
  return (
    <div
      data-sticker-fallback="true"
      className={`relative flex h-full w-full items-end justify-center overflow-hidden px-4 pb-5 pt-[112px] sm:px-6 sm:pb-6 sm:pt-[164px] ${className}`}
    >
      <ul
        aria-label="Supported programming language stickers"
        className="grid w-full max-w-[820px] grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3"
      >
        {list.map((name) => {
          const label = STICKER_LABELS[name] || name;
          return (
            <li
              key={name}
              style={{
                backgroundColor: "var(--rf-lp-dark-card)",
                borderColor: "var(--rf-lp-dark-border)",
              }}
              className="flex flex-col items-center justify-center gap-1 rounded-[14px] border px-2 py-2 sm:gap-1.5 sm:px-3 sm:py-3"
            >
              <img
                src={sticker(name, 0.7, 160)}
                alt=""
                width={52}
                height={52}
                loading="lazy"
                decoding="async"
                className="h-9 w-9 object-contain sm:h-12 sm:w-12"
              />
              <span
                style={{ color: "var(--rf-lp-dark-ink)" }}
                className="text-[12px] font-medium sm:text-[12.5px]"
              >
                {label}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Interactive particle-fluid sticker pile powered by WebGL2 double density relaxation.
 * Falls back to a static accessible sticker grid when WebGL2 is unavailable or lost,
 * renders a still pre-pooled pile under prefers-reduced-motion, allows vertical page
 * scrolling via touch-pan-y, and stops animation automatically off screen.
 */
export function StickerFlood({
  stickers = stickerNames,
  fill = 0.38,
  size = 0.11,
  className = "",
}) {
  const boxRef = useRef(null);
  const canvasRef = useRef(null);
  const namesKey = stickers.filter((n) => Object.hasOwn(art, n)).join(",");
  const list = namesKey ? namesKey.split(",") : [];

  const [mode, setMode] = useState("webgl"); // "webgl" | "lost" | "unsupported"
  const isUnsupported = mode === "unsupported";
  const [glEpoch, setGlEpoch] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const host = boxRef.current;
    const el = canvasRef.current;
    if (!host || !el || !namesKey || isUnsupported) return undefined;

    let gl = null;
    try {
      gl = el.getContext("webgl2", {
        premultipliedAlpha: true,
        alpha: true,
        antialias: false,
      });
    } catch {
      gl = null;
    }

    if (!gl || gl.isContextLost()) {
      setMode("unsupported");
      return undefined;
    }

    const activeList = namesKey.split(",");
    const labelText = activeList.map((n) => STICKER_LABELS[n] || n).join(", ");
    el.setAttribute(
      "aria-label",
      reducedMotion
        ? `Programming language stickers: ${labelText}`
        : `Interactive pile of programming language stickers: ${labelText}`
    );

    let disposed = false;
    let contextLost = false;
    let raf = 0;
    let resizeTimer = 0;

    const onContextLost = (e) => {
      e.preventDefault();
      contextLost = true;
      running = false;
      holding = false;
      pointer.on = false;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      setMode("lost");
    };

    const onContextRestored = () => {
      contextLost = false;
      setMode("webgl");
      setGlEpoch((n) => n + 1);
    };

    el.addEventListener("webglcontextlost", onContextLost);
    el.addEventListener("webglcontextrestored", onContextRestored);

    const compile = (type, src) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    const prog = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !prog) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (prog) gl.deleteProgram(prog);
      el.removeEventListener("webglcontextlost", onContextLost);
      el.removeEventListener("webglcontextrestored", onContextRestored);
      setMode("unsupported");
      return undefined;
    }

    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, "aCorner");
    gl.bindAttribLocation(prog, 1, "aItem");
    gl.bindAttribLocation(prog, 2, "aScale");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      el.removeEventListener("webglcontextlost", onContextLost);
      el.removeEventListener("webglcontextrestored", onContextRestored);
      setMode("unsupported");
      return undefined;
    }

    const u = {
      uView: gl.getUniformLocation(prog, "uView"),
      uHalf: gl.getUniformLocation(prog, "uHalf"),
      uGrid: gl.getUniformLocation(prog, "uGrid"),
      uAtlas: gl.getUniformLocation(prog, "uAtlas"),
    };

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const itemBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, itemBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
    gl.vertexAttribDivisor(2, 1);

    const atlas = gl.createTexture();
    const gridCols = Math.max(1, Math.ceil(Math.sqrt(activeList.length)));
    const gridRows = Math.max(1, Math.ceil(activeList.length / gridCols));
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
    const maxCellByTex = Math.max(64, Math.floor(maxTex / Math.max(gridCols, gridRows)));
    const svgPx = Math.min(256, maxCellByTex);

    const images = activeList.map((name) => {
      const img = new Image();
      img.decoding = "async";
      img.src = sticker(name, 0.7, svgPx);
      return img;
    });

    let imagesDecoded = false;
    let ready = false;
    let atlasCellPx = 0;

    let W = 0;
    let H = 0;
    let dpr = 1;
    let half = 24;
    let gap = 40;
    let lo = 20;
    let h = 96;
    let rest = 1;
    let n = 0;
    let x = new Float32Array(0);
    let y = new Float32Array(0);
    let vx = new Float32Array(0);
    let vy = new Float32Array(0);
    let xp = new Float32Array(0);
    let yp = new Float32Array(0);
    let ang = new Float32Array(0);
    let spin = new Float32Array(0);
    let kind = new Float32Array(0);
    let crowd = new Float32Array(0);
    let age = new Float32Array(0);
    let leaving = new Float32Array(0);
    let laneOf = new Float32Array(0);
    let bx = new Float32Array(0);
    let by = new Float32Array(0);
    let draw = new Float32Array(0);
    let poured = 0;
    let pouring = false;
    let cols = 1;
    let rows = 1;
    let count = new Int32Array(0);
    let start = new Int32Array(0);
    let sorted = new Int32Array(0);
    let home = new Int32Array(0);
    const nb = new Int32Array(256);
    const nw = new Float32Array(256);
    const nx = new Float32Array(256);
    const ny = new Float32Array(256);
    const nd = new Float32Array(256);

    const pointer = { x: -9999, y: -9999, lx: -9999, ly: -9999, on: false };
    let holding = false;
    let held = 0;
    let pace = 0;
    let running = false;
    let visible = false;
    let then = 0;
    let carry = 0;
    let calm = 0;
    let lastMove = 0;

    const paintAtlas = () => {
      if (disposed || contextLost || gl.isContextLost() || !imagesDecoded) return;
      const desired = Math.min(
        256,
        maxCellByTex,
        Math.max(128, Math.ceil(half * 2 * dpr * 1.5))
      );
      if (ready && desired <= atlasCellPx) return;
      atlasCellPx = desired;

      const c = document.createElement("canvas");
      c.width = atlasCellPx * gridCols;
      c.height = atlasCellPx * gridRows;
      const g = c.getContext("2d");
      if (!g) return;
      images.forEach((img, i) => {
        if (img.complete && img.naturalWidth > 0) {
          g.drawImage(
            img,
            (i % gridCols) * atlasCellPx,
            Math.floor(i / gridCols) * atlasCellPx,
            atlasCellPx,
            atlasCellPx
          );
        }
      });

      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ready = true;
    };

    const layout = () => {
      if (disposed || contextLost || gl.isContextLost()) return;
      W = Math.max(1, host.clientWidth);
      H = Math.max(1, host.clientHeight);
      dpr = Math.min(3, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(W * dpr));
      el.height = Math.max(1, Math.round(H * dpr));

      const sz = Math.max(38, Math.min(W, H) * size);
      half = sz * 0.62;
      gap = sz * 0.86;
      lo = sz * 0.5;
      h = gap * 2.4;

      rest = 0;
      for (let a = -4; a <= 4; a++) {
        for (let b = -4; b <= 4; b++) {
          const q = Math.hypot((a + (b % 2) * 0.5) * gap, b * gap * 0.866) / h;
          if (q > 0 && q < 1) rest += (1 - q) ** 2;
        }
      }

      const maxCount = activeList.length * 16;
      n = Math.min(
        600,
        maxCount,
        Math.max(activeList.length, Math.floor((W * H * fill) / (gap * gap * 0.866)))
      );
      cols = Math.max(1, Math.ceil(W / h) + 1);
      rows = Math.max(1, Math.ceil(H / h) + 1);
      count = new Int32Array(cols * rows);
      start = new Int32Array(cols * rows + 1);
      sorted = new Int32Array(n);
      home = new Int32Array(n);
      x = new Float32Array(n);
      y = new Float32Array(n);
      vx = new Float32Array(n);
      vy = new Float32Array(n);
      xp = new Float32Array(n);
      yp = new Float32Array(n);
      ang = new Float32Array(n);
      spin = new Float32Array(n);
      kind = new Float32Array(n);
      crowd = new Float32Array(n);
      age = new Float32Array(n).fill(1e6);
      leaving = new Float32Array(n);
      laneOf = new Float32Array(n);
      bx = new Float32Array(n);
      by = new Float32Array(n);
      draw = new Float32Array(n * 5);

      for (let i = 0; i < n; i++) {
        ang[i] = reducedMotion
          ? (((i * 37) % 100) / 100 - 0.5) * 0.55
          : Math.random() * Math.PI * 2;
        kind[i] = i % activeList.length;
      }

      if (reducedMotion) {
        const usableW = Math.max(gap, W - lo * 2);
        const per = Math.max(1, Math.floor(usableW / gap));
        const rowH = gap * 0.866;
        for (let i = 0; i < n; i++) {
          const row = Math.floor(i / per);
          const col = i % per;
          const rowCount = Math.min(per, n - row * per);
          const rowWidth = (rowCount - 1) * gap;
          const startX = (W - rowWidth) * 0.5 + (row % 2 === 1 ? gap * 0.18 : -gap * 0.18);
          x[i] = xp[i] = Math.min(W - lo, Math.max(lo, startX + col * gap));
          y[i] = yp[i] = Math.max(lo, H - lo - row * rowH);
          vx[i] = vy[i] = 0;
        }
        poured = n;
      } else {
        poured = 0;
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, itemBuf);
      gl.bufferData(gl.ARRAY_BUFFER, draw.byteLength, gl.DYNAMIC_DRAW);
      if (imagesDecoded) paintAtlas();
    };

    const pourSome = () => {
      const each = Math.max(1, Math.round(n / (POUR / STEP)));
      for (let k = 0; k < each && poured < n; k++) {
        const i = poured++;
        x[i] = xp[i] = W / 2 + (Math.random() - 0.5) * gap * 0.3;
        y[i] = yp[i] = H * 0.65 + (Math.random() - 0.5) * gap * 0.3;
        vx[i] = vy[i] = 0;
        age[i] = 0;
      }
    };

    const holdPour = () => {
      held++;
      for (let lane = 0; lane < LINES; lane++) {
        const every = Math.max(HOLD, Math.round(LINES / STEP / (n * 0.25)));
        if ((held + lane * 3) % every) continue;
        let pick = -1;
        let low = -1;
        for (let t = 0; t < 40; t++) {
          const i = (Math.random() * n) | 0;
          if (leaving[i] > 0 || age[i] < GROW) continue;
          if (y[i] > low) {
            low = y[i];
            pick = i;
          }
        }
        if (pick >= 0) {
          leaving[pick] = LEAVE;
          laneOf[pick] = ((lane - (LINES - 1) / 2) / ((LINES - 1) / 2)) * FAN;
        }
      }
    };

    const reach = () =>
      Math.min(W, H) * (0.01 + 0.13 * Math.min(1, pace / 70)) + gap * 0.4;

    const step = () => {
      const vmax = 4000 * STEP;
      if (pouring && poured < n) pourSome();
      const m0 = poured;
      for (let i = 0; i < m0; i++) age[i]++;
      if (holding && poured === n) holdPour();

      for (let i = 0; i < m0; i++) {
        if (leaving[i] > 0 && --leaving[i] <= 0) {
          leaving[i] = 0;
          const a = laneOf[i] + (Math.random() - 0.5) * 0.04;
          x[i] = xp[i] = pointer.x;
          y[i] = yp[i] = pointer.y;
          vx[i] = Math.sin(a) * SPOUT_V * STEP;
          vy[i] = Math.cos(a) * SPOUT_V * STEP;
          age[i] = 0;
        }
      }

      for (let i = 0; i < m0; i++) {
        const slow = Math.abs(vx[i]) + Math.abs(vy[i]);
        const keep = slow < 0.6 && crowd[i] > rest * 0.85 ? 0.8 : 0.999;
        vx[i] *= keep;
        vy[i] = vy[i] * keep + G;
        const v = Math.hypot(vx[i], vy[i]);
        if (v > vmax) {
          vx[i] *= vmax / v;
          vy[i] *= vmax / v;
        }
        xp[i] = x[i];
        yp[i] = y[i];
        x[i] += vx[i];
        y[i] += vy[i];
      }

      count.fill(0);
      for (let i = 0; i < m0; i++) {
        const c =
          Math.min(cols - 1, Math.max(0, (x[i] / h) | 0)) +
          Math.min(rows - 1, Math.max(0, (y[i] / h) | 0)) * cols;
        home[i] = c;
        count[c]++;
      }
      start[0] = 0;
      for (let c = 0; c < cols * rows; c++) start[c + 1] = start[c] + count[c];
      count.fill(0);
      for (let i = 0; i < m0; i++) sorted[start[home[i]] + count[home[i]]++] = i;

      const h2 = h * h;
      const touch = gap * 0.8;
      const scale = 0.5 * h * (13 / gap);
      const cap = gap * 0.2;
      for (let i = 0; i < m0; i++) {
        const cx = home[i] % cols;
        const cy = (home[i] / cols) | 0;
        let rho = 0;
        let rhoN = 0;
        let m = 0;
        for (let yy = cy - 1; yy <= cy + 1; yy++) {
          if (yy < 0 || yy >= rows) continue;
          for (let xx = cx - 1; xx <= cx + 1; xx++) {
            if (xx < 0 || xx >= cols) continue;
            const c = xx + yy * cols;
            for (let a = start[c]; a < start[c + 1]; a++) {
              const j = sorted[a];
              if (j === i) continue;
              const dx = x[j] - x[i];
              const dy = y[j] - y[i];
              const q2 = (dx * dx + dy * dy) / h2;
              if (q2 >= 1 || q2 < 1e-9) continue;
              const q = Math.sqrt(q2);
              const w = 1 - q;
              rho += w * w;
              rhoN += w * w * w;
              if (m < 256) {
                const d = q * h;
                nb[m] = j;
                nw[m] = w;
                nx[m] = dx / d;
                ny[m] = dy / d;
                nd[m] = d;
                m++;
              }
            }
          }
        }
        crowd[i] = rho;
        const P = (rho > rest ? K : K * PULL) * (rho - rest);
        const PN = KN * rhoN;
        let sx = 0;
        let sy = 0;
        for (let k = 0; k < m; k++) {
          const w = nw[k];
          let D = (P * w + PN * w * w) * scale;
          if (nd[k] < touch) D += (touch - nd[k]) * 0.25;
          const j0 = nb[k];
          const soft = Math.min(age[i], age[j0]) / FRESH;
          if (soft < 1) {
            D *= soft * soft;
            if (D < 0) D = 0;
          }
          if (D > cap) D = cap;
          else if (D < -cap) D = -cap;
          const j = nb[k];
          const jy = ny[k] * D;
          x[j] += nx[k] * D;
          y[j] += age[j] < FRESH && jy < 0 ? 0 : jy;
          sx -= nx[k] * D;
          sy -= ny[k] * D;
        }
        if (age[i] < FRESH && sy < 0) sy = 0;
        const st = Math.hypot(sx, sy);
        if (st > gap * 0.5) {
          sx *= (gap * 0.5) / st;
          sy *= (gap * 0.5) / st;
        }
        x[i] += sx;
        y[i] += sy;
      }

      const pr = reach();
      const sxp = pointer.x - pointer.lx;
      const syp = pointer.y - pointer.ly;
      const sl = sxp * sxp + syp * syp;
      for (let i = 0; i < m0; i++) {
        if (pointer.on && !holding && age[i] > FRESH) {
          const t =
            sl > 0
              ? Math.min(
                  1,
                  Math.max(0, ((x[i] - pointer.lx) * sxp + (y[i] - pointer.ly) * syp) / sl)
                )
              : 1;
          const px = pointer.lx + sxp * t;
          const py = pointer.ly + syp * t;
          const dx = x[i] - px;
          const dy = y[i] - py;
          const d = Math.hypot(dx, dy) || 1e-3;
          if (d < pr) {
            x[i] = px + (dx / d) * pr;
            y[i] = py + (dy / d) * pr;
          }
        }
        if (x[i] < lo) x[i] = lo;
        else if (x[i] > W - lo) x[i] = W - lo;
        if (y[i] < lo) y[i] = lo;
        else if (y[i] > H - lo) y[i] = H - lo;
        vx[i] = x[i] - xp[i];
        vy[i] = y[i] - yp[i];
        const sp = Math.hypot(vx[i], vy[i]);
        if (sp > vmax) {
          vx[i] *= vmax / sp;
          vy[i] *= vmax / sp;
        }
        spin[i] += (vx[i] * 0.02 - spin[i]) * 0.1;
        ang[i] += spin[i];
      }

      for (let i = 0; i < m0; i++) {
        const cx = home[i] % cols;
        const cy = (home[i] / cols) | 0;
        let ax = 0;
        let ay = 0;
        let wt = 0;
        for (let yy = cy - 1; yy <= cy + 1; yy++) {
          if (yy < 0 || yy >= rows) continue;
          for (let xx = cx - 1; xx <= cx + 1; xx++) {
            if (xx < 0 || xx >= cols) continue;
            const c = xx + yy * cols;
            for (let a = start[c]; a < start[c + 1]; a++) {
              const j = sorted[a];
              if (j === i) continue;
              const q = Math.hypot(x[j] - x[i], y[j] - y[i]) / h;
              if (q >= 1) continue;
              const w = 1 - q;
              ax += vx[j] * w;
              ay += vy[j] * w;
              wt += w;
            }
          }
        }
        if (wt > 0 && age[i] > FRESH) {
          bx[i] = vx[i] + (ax / wt - vx[i]) * VISC;
          by[i] = vy[i] + (ay / wt - vy[i]) * VISC;
        } else {
          bx[i] = vx[i];
          by[i] = vy[i];
        }
      }
      for (let i = 0; i < m0; i++) {
        vx[i] = bx[i];
        vy[i] = by[i];
      }
    };

    const show = () => {
      if (disposed || contextLost || gl.isContextLost()) return;
      gl.viewport(0, 0, el.width, el.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!ready || !poured) return;

      for (let i = 0; i < poured; i++) {
        const t = Math.min(1, age[i] / GROW);
        const grow = 0.5 + 0.5 * t * t * (3 - 2 * t);
        const speed = Math.hypot(vx[i], vy[i]) / STEP;
        const swell = reducedMotion ? 1 : 1 + Math.min(0.75, speed / 2000);
        draw[i * 5] = x[i] * dpr;
        draw[i * 5 + 1] = y[i] * dpr;
        draw[i * 5 + 2] = ang[i];
        draw[i * 5 + 3] = kind[i];
        draw[i * 5 + 4] = grow * swell * (leaving[i] > 0 ? leaving[i] / LEAVE : 1);
      }

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, itemBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, draw, 0, poured * 5);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.uniform1i(u.uAtlas, 0);
      gl.uniform2f(u.uView, el.width, el.height);
      gl.uniform1f(u.uHalf, half * dpr);
      gl.uniform2f(u.uGrid, gridCols, gridRows);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, poured);
    };

    const stopLoop = () => {
      running = false;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const frame = (now) => {
      raf = 0;
      if (disposed || contextLost || reducedMotion || !visible || document.hidden) {
        running = false;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - then) / 1000));
      then = now;
      carry += dt;
      const total = Math.max(1, Math.min(4, Math.round(carry / STEP)));
      pace += (Math.hypot(pointer.x - pointer.lx, pointer.y - pointer.ly) - pace) * 0.35;
      const fromX = pointer.lx;
      const fromY = pointer.ly;
      const toX = pointer.x;
      const toY = pointer.y;
      let steps = 0;
      while (carry >= STEP && steps < 4) {
        pointer.lx = fromX + ((toX - fromX) * steps) / total;
        pointer.ly = fromY + ((toY - fromY) * steps) / total;
        pointer.x = fromX + ((toX - fromX) * (steps + 1)) / total;
        pointer.y = fromY + ((toY - fromY) * (steps + 1)) / total;
        step();
        carry -= STEP;
        steps++;
      }
      if (steps === 4) carry = 0;
      pointer.x = pointer.lx = toX;
      pointer.y = pointer.ly = toY;
      show();

      let fast = 0;
      for (let i = 0; i < poured; i += 3) {
        fast = Math.max(fast, Math.abs(vx[i]) + Math.abs(vy[i]));
      }
      calm = fast < 0.3 && poured === n ? calm + dt : 0;
      if (!visible || (calm > 1 && now - lastMove > 1500 && !holding)) {
        running = false;
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    const wake = () => {
      if (running || reducedMotion || !visible || document.hidden || disposed || contextLost || !ready) {
        return;
      }
      running = true;
      calm = 0;
      then = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e) => {
      if (reducedMotion || !visible || contextLost) return;
      const b = host.getBoundingClientRect();
      const px = e.clientX - b.left;
      const py = e.clientY - b.top;
      if (!pointer.on) {
        pointer.lx = px;
        pointer.ly = py;
      }
      pointer.x = px;
      pointer.y = py;
      pointer.on = true;
      lastMove = performance.now();
      wake();
    };

    const onDown = (e) => {
      if (reducedMotion || !visible || contextLost) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      onMove(e);
      holding = true;
      wake();
    };

    const onLeave = () => {
      pointer.on = false;
      holding = false;
    };

    const onUp = (e) => {
      holding = false;
      if (e.pointerType === "touch") onLeave();
    };

    const onCancel = () => {
      onLeave();
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
        onLeave();
      } else if (visible && !reducedMotion && ready) {
        wake();
      }
    };

    if (!reducedMotion) {
      host.addEventListener("pointermove", onMove);
      host.addEventListener("pointerdown", onDown);
      host.addEventListener("pointerleave", onLeave);
      host.addEventListener("pointerup", onUp);
      host.addEventListener("pointercancel", onCancel);
    }
    document.addEventListener("visibilitychange", onVisibility);

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (!visible) {
          stopLoop();
          onLeave();
          return;
        }
        if (reducedMotion) {
          show();
          return;
        }
        if (!pouring && ready && !document.hidden) {
          pouring = true;
          lastMove = performance.now();
        }
        wake();
      },
      { threshold: 0.2 }
    );
    io.observe(host);

    let firstResize = true;
    const ro = new ResizeObserver(() => {
      if (firstResize) {
        firstResize = false;
        return;
      }
      const nextW = host.clientWidth;
      const nextH = host.clientHeight;
      if (Math.abs(nextW - W) <= 4 && Math.abs(nextH - H) <= 4) return;
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (disposed || contextLost) return;
        const wasPoured = poured > 0;
        layout();
        if (reducedMotion) {
          show();
        } else {
          if (wasPoured && pouring) poured = 0;
          show();
          wake();
        }
      }, 150);
    });
    ro.observe(host);

    layout();
    show();

    Promise.all(images.map(decodeImageSafe)).then(() => {
      if (disposed || contextLost) return;
      imagesDecoded = true;
      paintAtlas();
      show();
      if (visible && !reducedMotion && !document.hidden) {
        pouring = true;
        lastMove = performance.now();
        wake();
      }
    });

    return () => {
      disposed = true;
      stopLoop();
      clearTimeout(resizeTimer);
      io.disconnect();
      ro.disconnect();
      if (!reducedMotion) {
        host.removeEventListener("pointermove", onMove);
        host.removeEventListener("pointerdown", onDown);
        host.removeEventListener("pointerleave", onLeave);
        host.removeEventListener("pointerup", onUp);
        host.removeEventListener("pointercancel", onCancel);
      }
      document.removeEventListener("visibilitychange", onVisibility);
      el.removeEventListener("webglcontextlost", onContextLost);
      el.removeEventListener("webglcontextrestored", onContextRestored);
      images.forEach((img) => {
        img.onload = null;
        img.onerror = null;
      });
      if (!gl.isContextLost()) {
        gl.deleteTexture(atlas);
        gl.deleteBuffer(corners);
        gl.deleteBuffer(itemBuf);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      }
    };
  }, [namesKey, fill, size, reducedMotion, glEpoch, isUnsupported]);

  const labelText = list.map((n) => STICKER_LABELS[n] || n).join(", ");
  const canvasAriaLabel = reducedMotion
    ? `Programming language stickers: ${labelText}`
    : `Interactive pile of programming language stickers: ${labelText}`;

  return (
    <div
      ref={boxRef}
      data-sticker-flood="true"
      data-reduced-motion={reducedMotion ? "true" : "false"}
      data-sticker-mode={mode}
      className={cn(
        "relative h-[60svh] w-full touch-pan-y overflow-hidden select-none",
        className
      )}
    >
      {mode !== "unsupported" && (
        <canvas
          ref={canvasRef}
          role={mode === "webgl" ? "img" : undefined}
          aria-hidden={mode !== "webgl" ? true : undefined}
          aria-label={mode === "webgl" ? canvasAriaLabel : undefined}
          className={`absolute inset-0 size-full ${mode === "webgl" ? "" : "pointer-events-none invisible"}`}
        />
      )}
      {mode !== "webgl" && <StaticStickerGrid list={list} />}
    </div>
  );
}

export default StickerFlood;
