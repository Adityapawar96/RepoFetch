import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// Optional preview context:
// null: normal app use (always plays while visible)
// false: paused preview at rest
// true: active hovered/focused preview
const PreviewPlayContext = createContext(null);

function usePreviewPlay() {
  return useContext(PreviewPlayContext);
}

// Each pattern is a list of frames; a frame is the set of lit cell indexes.
// Frames only turn pixels ON; turning off fades slowly to leave a short trail.
function buildPattern(pattern, n) {
  const cells = Array.from({ length: n * n }, (_, i) => i);
  const at = (r, c) => r * n + c;

  if (pattern === "spiral") {
    const order = [];
    let top = 0;
    let left = 0;
    let bottom = n - 1;
    let right = n - 1;
    while (top <= bottom && left <= right) {
      for (let c = left; c <= right; c += 1) order.push(at(top, c));
      for (let r = top + 1; r <= bottom; r += 1) order.push(at(r, right));
      if (top < bottom) {
        for (let c = right - 1; c >= left; c -= 1) order.push(at(bottom, c));
      }
      if (left < right) {
        for (let r = bottom - 1; r > top; r -= 1) order.push(at(r, left));
      }
      top += 1;
      left += 1;
      bottom -= 1;
      right -= 1;
    }
    const there = order.map((cell) => [cell]);
    return [...there, ...there.slice(1, -1).reverse()];
  }

  if (pattern === "snake") {
    const order = cells.map((i) => {
      const r = Math.floor(i / n);
      const c = i % n;
      return at(r, r % 2 ? n - 1 - c : c);
    });
    return order.map((cell, i) => (i ? [order[i - 1], cell] : [cell]));
  }

  if (pattern === "pulse") {
    const mid = (n - 1) / 2;
    const ring = (i) =>
      Math.floor(Math.max(Math.abs(Math.floor(i / n) - mid), Math.abs((i % n) - mid)));
    const rings = Math.floor(mid) + 1;
    const frames = [];
    for (let k = 0; k < rings; k += 1) {
      frames.push(cells.filter((i) => ring(i) === k));
    }
    return [...frames, []];
  }

  const even = cells.filter((i) => (Math.floor(i / n) + (i % n)) % 2 === 0);
  const odd = cells.filter((i) => (Math.floor(i / n) + (i % n)) % 2 === 1);
  return [even, odd, even, odd];
}

const CHECKS = {
  3: [3, 7, 5, 2],
  4: [8, 13, 10, 7],
};

const STEP = 110;
const PATTERN_MS = 1800;

export function PixelLoader({
  size = 3,
  patterns = ["spiral", "snake", "pulse", "checker"],
  done = false,
  shape = "square",
  label = "Loading",
  doneLabel = "Done",
  paused = false,
  className,
  pixelClassName,
}) {
  const grid = useRef(null);
  const key = patterns.join();
  const sequence = useMemo(
    () => key.split(",").map((p) => buildPattern(p, size)),
    [key, size]
  );

  useEffect(() => {
    const el = grid.current;
    if (!el) return undefined;
    const pixels = Array.from(el.children);
    const light = (lit) => {
      pixels.forEach((p, i) => {
        p.dataset.on = String(lit.has(i));
      });
    };

    if (done) {
      const check = CHECKS[size] || CHECKS[3];
      pixels.forEach((p, i) => {
        const order = check.indexOf(i);
        p.style.transitionDelay = order < 0 ? "0ms" : `${120 + order * 55}ms`;
      });
      light(new Set(check));
      return undefined;
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pixels.forEach((p, i) => {
      p.style.transitionDelay = `${(Math.floor(i / size) + (i % size)) * 18}ms`;
    });

    let pattern = 0;
    let frame = 0;
    let elapsed = 0;
    let timer;
    const tick = () => {
      const frames = sequence[pattern];
      light(new Set(frames[frame % frames.length]));
      frame += 1;
      elapsed += STEP;
      if (elapsed >= PATTERN_MS && frame % frames.length === 0) {
        pattern = (pattern + 1) % sequence.length;
        frame = 0;
        elapsed = 0;
      }
    };

    if (paused) {
      frame = Math.floor(sequence[0].length / 3);
      tick();
      return undefined;
    }

    const start = () => {
      if (timer) return;
      tick();
      timer = setInterval(tick, reduce ? STEP * 4 : STEP);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };

    let visible = false;
    const sync = () => (visible && !document.hidden ? start() : stop());
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      stop();
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [done, sequence, size, paused]);

  const cell = size === 3 ? 6 : 4.5;
  const gap = size === 3 ? 2 : 1.5;

  return (
    <span
      role="status"
      data-rf-pixel-loader="true"
      className={cn("relative inline-flex shrink-0 items-center", className)}
    >
      <span
        ref={grid}
        aria-hidden="true"
        className="grid"
        style={{
          gridTemplateColumns: `repeat(${size}, ${cell}px)`,
          gridAutoRows: `${cell}px`,
          gap: `${gap}px`,
        }}
      >
        {Array.from({ length: size * size }, (_, i) => (
          <span
            key={i}
            data-on="false"
            className={cn(
              "bg-[var(--rf-primary)]",
              shape === "round" ? "rounded-full" : "rounded-[1px]",
              "scale-[0.8] opacity-[0.12] transition-[opacity,scale] duration-[360ms] ease-out",
              "data-[on=true]:scale-100 data-[on=true]:opacity-100 data-[on=true]:duration-[90ms]",
              "motion-reduce:scale-100",
              pixelClassName
            )}
          />
        ))}
      </span>
      <span className="sr-only">{done ? doneLabel : label}</span>
    </span>
  );
}

export default function PixelLoaderDemo() {
  const [done, setDone] = useState(false);
  const play = usePreviewPlay();
  const paused = play === false;

  useEffect(() => {
    if (!play) return undefined;
    let timer;
    const cycle = (next) => {
      setDone(next);
      timer = setTimeout(() => cycle(!next), next ? 1800 : 2200);
    };
    timer = setTimeout(() => cycle(true), 700);
    return () => {
      clearTimeout(timer);
      setDone(false);
    };
  }, [play]);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex items-center gap-8">
        <PixelLoader done={done} paused={paused} />
        <PixelLoader done={done} paused={paused} size={4} patterns={["snake", "pulse", "spiral"]} />
        <PixelLoader done={done} paused={paused} shape="round" patterns={["pulse", "checker", "spiral"]} />
      </div>
      <button
        type="button"
        onClick={() => setDone((d) => !d)}
        className="h-8 rounded-full px-3 text-sm text-[var(--rf-text-muted)] transition-[scale,color,background-color] duration-150 ease-out hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rf-primary)] active:scale-[0.97]"
      >
        {done ? "Load again" : "Finish"}
      </button>
    </div>
  );
}
