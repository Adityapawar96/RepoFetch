import { useEffect, useId, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";

const FORBIDDEN_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "animate",
  "animatetransform",
  "set",
]);

function sanitizeSvgToElement(svgMarkup) {
  if (!svgMarkup || typeof svgMarkup !== "string") return null;
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") return null;

  const elements = Array.from(root.querySelectorAll("*"));
  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    if (FORBIDDEN_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      const name = attr.name.toLowerCase();
      const val = String(attr.value || "");
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if ((name === "href" || name === "xlink:href") && !val.trim().startsWith("#")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === "style" && /(url\s*\(|javascript:|expression\s*\()/i.test(val)) {
        el.removeAttribute(attr.name);
      }
    }
  }

  // Also strip dangerous root attributes.
  for (const attr of Array.from(root.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith("on")) root.removeAttribute(attr.name);
  }
  root.setAttribute("role", "img");
  root.setAttribute("aria-label", "Repository architecture flowchart");
  root.style.maxWidth = "100%";
  root.style.height = "auto";
  return root;
}

/**
 * Lazy-loads Mermaid only when mounted so zero diagram bytes enter the initial bundle.
 * Uses strict security mode, disables HTML labels, and sanitizes the output SVG via DOMParser
 * before attaching with importNode (never uses dangerouslySetInnerHTML).
 */
export default function MermaidDiagram({ source, isDark = false }) {
  const hostRef = useRef(null);
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    const cleanSource = String(source || "").trim();
    if (!cleanSource) {
      setStatus("empty");
      return undefined;
    }

    let cancelled = false;
    setStatus("loading");

    (async () => {
      try {
        const mod = await import("mermaid");
        const mermaid = mod.default || mod;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: isDark ? "dark" : "default",
          flowchart: { htmlLabels: false, curve: "basis" },
        });
        const renderId = `rf-mmd-${reactId}-${Date.now()}`;
        const { svg } = await mermaid.render(renderId, cleanSource);
        if (cancelled) return;
        const safeSvg = sanitizeSvgToElement(svg);
        if (!safeSvg || !hostRef.current) {
          setStatus("fallback");
          return;
        }
        hostRef.current.replaceChildren(document.importNode(safeSvg, true));
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("fallback");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [source, isDark, reactId]);

  if (status === "empty") return null;

  return (
    <div className="space-y-2">
      {status === "loading" && (
        <div className="space-y-2 py-2" role="status" aria-label="Rendering architecture diagram">
          <Skeleton className="h-36 w-full rounded-[var(--rf-radius-btn)]" />
        </div>
      )}
      <div
        ref={hostRef}
        className={
          status === "ready"
            ? "rf-scroll overflow-x-auto rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] p-3"
            : "hidden"
        }
      />
      {status === "fallback" && (
        <pre className="rf-scroll overflow-x-auto rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] p-3 font-mono text-[12px] leading-relaxed text-[var(--rf-text)]">
          <code>{source}</code>
        </pre>
      )}
    </div>
  );
}
