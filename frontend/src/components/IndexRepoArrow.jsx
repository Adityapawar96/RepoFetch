import { useEffect, useState } from "react";

/**
 * Draws a crisp curved dotted arrow from the "01 Paste a URL" card in New Chat
 * directly to the "Index repo" button in the left sidebar on desktop viewports.
 * Tracks the button and card live on every pixel while sliding the resizable sidebar.
 */
export default function IndexRepoArrow({ active = false }) {
  const [coords, setCoords] = useState(null);

  useEffect(() => {
    if (!active) {
      setCoords(null);
      return;
    }

    let rafId = null;
    let observedBtn = null;
    let observedCard = null;
    let panelObserver = null;
    let domObserver = null;

    function updateObservedTargets(btn, card) {
      if (btn === observedBtn && card === observedCard) return;
      observedBtn = btn;
      observedCard = card;

      panelObserver?.disconnect();
      if (typeof ResizeObserver === "undefined") return;

      panelObserver = new ResizeObserver(scheduleMeasure);
      const targets = new Set([document.body]);
      if (btn) {
        targets.add(btn);
        const aside = btn.closest("aside");
        if (aside) targets.add(aside);
        const leftPanel = btn.closest("[data-panel]");
        if (leftPanel) targets.add(leftPanel);
      }
      if (card) {
        targets.add(card);
        const main = card.closest("main");
        if (main) targets.add(main);
        const centerPanel = card.closest("[data-panel]");
        if (centerPanel) targets.add(centerPanel);
      }
      targets.forEach((el) => panelObserver.observe(el));
    }

    function measure() {
      const btn = document.querySelector('[data-index-repo-btn="true"]');
      const card = document.querySelector('[data-index-card-anchor="true"]');
      updateObservedTargets(btn, card);

      if (!btn || !card) {
        setCoords(null);
        return;
      }

      const b = btn.getBoundingClientRect();
      const c = card.getBoundingClientRect();

      // Hide cleanly when sidebar is collapsed/offscreen or card sits to the left of the button.
      if (b.width < 20 || b.height < 10 || c.width < 20 || c.left <= b.right + 16) {
        setCoords(null);
        return;
      }

      // Start at the top-left of "01 Paste a URL"; end just past the right edge of "Index repo".
      const x1 = c.left + Math.min(36, c.width * 0.28);
      const y1 = c.top - 4;
      const x2 = b.right + 8;
      const y2 = b.top + b.height / 2;

      const dx = x1 - x2;
      const cx1 = x1 - Math.max(40, dx * 0.14);
      const cy1 = Math.min(y1 - 90, y2 + (y1 - y2) * 0.15);
      const cx2 = x2 + Math.max(70, dx * 0.42);
      const cy2 = y2;

      setCoords((prev) => {
        if (
          prev &&
          Math.abs(prev.x1 - x1) < 0.5 &&
          Math.abs(prev.y1 - y1) < 0.5 &&
          Math.abs(prev.x2 - x2) < 0.5 &&
          Math.abs(prev.y2 - y2) < 0.5
        ) {
          return prev;
        }
        return { x1, y1, x2, y2, cx1, cy1, cx2, cy2 };
      });
    }

    function scheduleMeasure() {
      if (rafId != null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measure);
    }

    function handlePointerMove(e) {
      // Only re-measure during active drag (e.g. sliding the resizable panel divider).
      if (e.buttons === 1) {
        scheduleMeasure();
      }
    }

    scheduleMeasure();
    const settleTimer = setTimeout(scheduleMeasure, 240);

    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, true);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", scheduleMeasure, { passive: true });

    if (typeof MutationObserver !== "undefined") {
      domObserver = new MutationObserver(scheduleMeasure);
      domObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "data-panel-size"],
      });
    }

    return () => {
      if (rafId != null) cancelAnimationFrame(rafId);
      clearTimeout(settleTimer);
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, true);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", scheduleMeasure);
      panelObserver?.disconnect();
      domObserver?.disconnect();
    };
  }, [active]);

  if (!active || !coords) return null;

  const { x1, y1, x2, y2, cx1, cy1, cx2, cy2 } = coords;
  const pathD = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 hidden h-full w-full lg:block"
      overflow="visible"
    >
      <defs>
        <marker
          id="rf-index-arrowhead"
          viewBox="0 0 12 12"
          refX="9"
          refY="6"
          markerWidth="9"
          markerHeight="9"
          orient="auto"
        >
          <path
            d="M 2 1.8 L 9.5 6 L 2 10.2"
            fill="none"
            stroke="var(--rf-primary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Soft halo under dotted line for depth in both Light and Dark themes */}
      <path
        d={pathD}
        fill="none"
        stroke="var(--rf-primary)"
        strokeOpacity="0.14"
        strokeWidth="6"
        strokeLinecap="round"
      />

      {/* Crisp animated dotted curve pointing to "Index repo" */}
      <path
        d={pathD}
        fill="none"
        stroke="var(--rf-primary)"
        strokeOpacity="0.88"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="6 7"
        markerEnd="url(#rf-index-arrowhead)"
        className="rf-dotted-arrow"
      />

      {/* Anchor ring on the "01 Paste a URL" card */}
      <circle
        cx={x1}
        cy={y1}
        r="6"
        fill="var(--rf-primary-muted)"
        stroke="var(--rf-primary)"
        strokeOpacity="0.45"
        strokeWidth="1.5"
      />
      <circle cx={x1} cy={y1} r="2.8" fill="var(--rf-primary)" />
    </svg>
  );
}
