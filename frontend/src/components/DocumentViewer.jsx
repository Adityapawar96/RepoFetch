import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileText,
  ZoomIn,
  ZoomOut,
  X,
} from "lucide-react";
import { fetchDocumentPageImageBlob } from "@/api.js";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function renderExtractedMarkdown(text) {
  const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      blocks.push({ type: "h", text: h[2] });
      i += 1;
      continue;
    }

    // Markdown table block
    if (
      /^\s*\|.+\|\s*$/.test(line) &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])
    ) {
      const splitRow = (r) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const header = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", header, rows });
      continue;
    }

    if (/^\s*[-*•]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\|.+\|\s*$/.test(lines[i])
    ) {
      pLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: "p", text: pLines.join("\n") });
  }

  function highlightUnclear(str, keyPrefix) {
    const parts = (str || "").split(/(\[unclear\])/gi);
    return parts.map((p, idx) =>
      p.toLowerCase() === "[unclear]" ? (
        <mark
          key={`${keyPrefix}-${idx}`}
          className="rounded border border-[var(--rf-warning)]/40 bg-[var(--rf-warning-bg)] px-1 font-mono text-xs font-semibold text-[var(--rf-warning-text)]"
        >
          {p}
        </mark>
      ) : (
        <span key={`${keyPrefix}-${idx}`}>{p}</span>
      )
    );
  }

  return (
    <div className="space-y-3 text-[14px] leading-relaxed text-[var(--rf-text)]">
      {blocks.map((b, idx) => {
        if (b.type === "h") {
          return (
            <h4 key={idx} className="pt-1 font-semibold text-[var(--rf-text)]">
              {highlightUnclear(b.text, `h-${idx}`)}
            </h4>
          );
        }
        if (b.type === "ul") {
          return (
            <ul key={idx} className="list-disc space-y-1 pl-5 text-[var(--rf-text-muted)]">
              {b.items.map((it, k) => (
                <li key={k}>{highlightUnclear(it, `ul-${idx}-${k}`)}</li>
              ))}
            </ul>
          );
        }
        if (b.type === "table") {
          return (
            <div key={idx} className="rf-scroll overflow-x-auto rounded border border-[var(--rf-hairline)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--rf-sidebar)] font-semibold text-[var(--rf-text)]">
                  <tr>
                    {b.header.map((cell, ci) => (
                      <th key={ci} className="border-b border-[var(--rf-hairline)] px-2.5 py-2">
                        {highlightUnclear(cell, `th-${idx}-${ci}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, ri) => (
                    <tr key={ri} className="border-b border-[var(--rf-hairline)] last:border-b-0">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-2.5 py-2 text-[var(--rf-text-muted)]">
                          {highlightUnclear(cell, `td-${idx}-${ri}-${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap break-words text-[var(--rf-text)]">
            {highlightUnclear(b.text, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

export default function DocumentViewer({
  page,
  loading = false,
  error = "",
  citationNumber = null,
  onNavigatePage,
  onClose,
}) {
  const [viewMode, setViewMode] = useState("split"); // "split" | "original" | "text"
  const [zoom, setZoom] = useState(1);
  const [imgUrl, setImgUrl] = useState("");
  const [imgLoading, setImgLoading] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";

    async function loadImage() {
      if (!page?.doc_id || !page?.page_number || !page?.has_image) {
        setImgUrl("");
        return;
      }
      setImgLoading(true);
      try {
        const blob = await fetchDocumentPageImageBlob(page.doc_id, page.page_number);
        objectUrl = URL.createObjectURL(blob);
        if (active) setImgUrl(objectUrl);
      } catch {
        if (active) setImgUrl("");
      } finally {
        if (active) setImgLoading(false);
      }
    }

    loadImage();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [page?.doc_id, page?.page_number, page?.has_image]);

  return (
    <aside
      className="anim-snap-3 @container flex h-full min-h-0 min-w-0 flex-col bg-[var(--rf-code)] text-[var(--rf-text)]"
      aria-label="Document page viewer"
    >
      {/* Header */}
      <header className="flex min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--rf-hairline)] bg-[var(--rf-code-gutter)] px-3 lg:h-[52px] lg:min-h-0 lg:px-4">
        <div className="flex min-w-0 items-center gap-2">
          {page && citationNumber != null ? (
            <span className="shrink-0 rounded border border-[var(--rf-cite-border)] bg-[var(--rf-cite-bg)] px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--rf-cite)]">
              {citationNumber}
            </span>
          ) : (
            <FileText className="h-4 w-4 shrink-0 text-[var(--rf-text-subtle)]" strokeWidth={1.8} />
          )}
          <span
            className="truncate font-mono text-xs font-semibold text-[var(--rf-text)]"
            title={page ? `${page.filename} — Page ${page.page_number}` : "Document viewer"}
          >
            {page ? page.filename : "Document viewer"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {page && page.page_count > 1 && (
            <div className="flex items-center gap-0.5 font-mono text-xs tabular-nums">
              <button
                type="button"
                disabled={page.page_number <= 1}
                onClick={() => onNavigatePage?.(page.doc_id, page.page_number - 1)}
                aria-label="Previous page"
                className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-elevated)] disabled:opacity-40 lg:h-7 lg:w-7"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1 text-[var(--rf-text-muted)]">
                {page.page_number}/{page.page_count}
              </span>
              <button
                type="button"
                disabled={page.page_number >= page.page_count}
                onClick={() => onNavigatePage?.(page.doc_id, page.page_number + 1)}
                aria-label="Next page"
                className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-elevated)] disabled:opacity-40 lg:h-7 lg:w-7"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close viewer"
              aria-label="Close document viewer"
              className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:h-7 lg:w-7"
            >
              <X className="h-4 w-4 lg:h-3.5 lg:w-3.5" strokeWidth={1.8} />
            </button>
          )}
        </div>
      </header>

      {/* Sub-toolbar: Method badge, View mode switcher, Zoom */}
      {page && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] px-3 py-2 font-mono text-xs">
          <div className="flex items-center gap-2">
            <span className="rounded border border-[var(--rf-cite-border)] bg-[var(--rf-cite-bg)] px-1.5 py-0.5 font-semibold text-[var(--rf-cite)]">
              Page {page.page_number}
            </span>
            <span
              className={cn(
                "rounded border px-1.5 py-0.5 font-semibold",
                page.method === "ocr"
                  ? "border-[var(--rf-warning)]/40 bg-[var(--rf-warning-bg)] text-[var(--rf-warning-text)]"
                  : "border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]"
              )}
            >
              {page.method === "ocr" ? "OCR" : "Text layer"}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {[
              { id: "split", label: "Side by side" },
              { id: "original", label: "Original" },
              { id: "text", label: "Text" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={cn(
                  "min-h-11 rounded border px-2 py-0.5 text-xs cursor-pointer lg:min-h-0",
                  viewMode === m.id
                    ? "border-[var(--rf-primary-border)] bg-[var(--rf-surface)] font-semibold text-[var(--rf-text)]"
                    : "border-transparent text-[var(--rf-text-subtle)] hover:text-[var(--rf-text)]"
                )}
              >
                {m.label}
              </button>
            ))}

            {viewMode !== "text" && (
              <div className="ml-1 flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))}
                  aria-label="Zoom out"
                  className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-elevated)] lg:h-6 lg:w-6"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(1)))}
                  aria-label="Zoom in"
                  className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-muted)] cursor-pointer hover:bg-[var(--rf-surface-elevated)] lg:h-6 lg:w-6"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Warnings Banner */}
      {page && page.warnings && page.warnings.length > 0 && (
        <div className="shrink-0 space-y-1 border-b border-[var(--rf-warning)]/35 bg-[var(--rf-warning-bg)] px-3 py-2 text-xs text-[var(--rf-warning-text)]">
          {page.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-warning)]" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Body */}
      {loading ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      ) : error ? (
        <div className="p-4">
          <div className="rounded border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-3 font-mono text-sm text-[var(--rf-danger-text)]" role="alert">
            {error}
          </div>
        </div>
      ) : !page ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <FileText className="mb-3 h-5 w-5 text-[var(--rf-text-subtle)]" strokeWidth={1.6} />
          <p className="font-mono text-sm font-medium text-[var(--rf-text)]">No page open</p>
          <p className="mt-1 max-w-[260px] text-sm leading-relaxed text-[var(--rf-text-subtle)]">
            Click a citation chip or View button to compare the original page against extracted text
          </p>
        </div>
      ) : (
        <div
          className={cn(
            "grid min-h-0 flex-1",
            viewMode === "split" ? "grid-cols-1 @[560px]:grid-cols-2" : "grid-cols-1"
          )}
        >
          {/* Original Page Pane */}
          {viewMode !== "text" && (
            <div
              className={cn(
                "rf-scroll min-h-0 overflow-auto bg-[var(--rf-ground)] p-3",
                viewMode === "split" && "border-b border-[var(--rf-hairline)] @[560px]:border-r @[560px]:border-b-0"
              )}
            >
              <div className="mb-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--rf-text-subtle)]">
                Original page
              </div>
              {imgLoading ? (
                <Skeleton className="h-64 w-full" />
              ) : imgUrl ? (
                <img
                  src={imgUrl}
                  alt={`${page.filename} page ${page.page_number}`}
                  style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: "none" }}
                  className="rounded border border-[var(--rf-hairline)] bg-white shadow-[var(--rf-shadow-card)]"
                />
              ) : (
                <div className="rounded border border-dashed border-[var(--rf-hairline-strong)] p-6 text-center text-xs text-[var(--rf-text-subtle)]">
                  Preview image unavailable for this page.
                </div>
              )}
            </div>
          )}

          {/* Extracted Text Pane */}
          {viewMode !== "original" && (
            <div className="rf-scroll min-h-0 overflow-auto bg-[var(--rf-surface)] p-4">
              <div className="mb-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--rf-text-subtle)]">
                Extracted text ({page.method === "ocr" ? "OCR" : "text layer"})
              </div>
              {page.extracted_text ? (
                renderExtractedMarkdown(page.extracted_text)
              ) : (
                <p className="text-sm italic text-[var(--rf-text-subtle)]">
                  No text extracted from this page.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
