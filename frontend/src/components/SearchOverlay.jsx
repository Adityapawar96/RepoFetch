import { useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { FileText, FolderGit2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Floating Ctrl/Cmd+K search overlay filtering ONLY already-loaded repositories and documents.
 * Styled after M3 Expressive floating search: max 640px, radius 28px, dimmed backdrop, keyboard nav.
 */
export default function SearchOverlay({
  open,
  onOpenChange,
  repos = [],
  documents = [],
  onSelectRepo,
  onSelectDocument,
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const lastFocusedRef = useRef(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return undefined;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const target = lastFocusedRef.current;
      if (target && typeof target.focus === "function" && target.isConnected) {
        requestAnimationFrame(() => target.focus());
      }
    }
    const onFocusIn = (e) => {
      if (e.target instanceof HTMLElement && e.target !== document.body) {
        lastFocusedRef.current = e.target;
      }
    };
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      lastFocusedRef.current = document.activeElement;
    }
    document.addEventListener("focusin", onFocusIn, true);
    return () => document.removeEventListener("focusin", onFocusIn, true);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const repoItems = (repos || [])
      .filter((r) => {
        if (!q) return true;
        return `${r.owner || ""}/${r.name || ""}`.toLowerCase().includes(q);
      })
      .map((r) => ({
        kind: "repo",
        id: `repo-${r.repo_id}`,
        title: r.name,
        subtitle: `${r.owner} · ${r.file_count} files, ${r.chunk_count} chunks`,
        data: r,
      }));

    const docItems = (documents || [])
      .filter((d) => {
        if (!q) return true;
        return (d.filename || "").toLowerCase().includes(q);
      })
      .map((d) => ({
        kind: "document",
        id: `doc-${d.doc_id}`,
        title: d.filename,
        subtitle: `${(d.file_ext || "").toUpperCase()} · ${d.page_count || 0} pages · ${d.status}`,
        data: d,
      }));

    return [...repoItems, ...docItems];
  }, [query, repos, documents]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function selectItem(item) {
    if (!item) return;
    onOpenChange(false);
    if (item.kind === "repo") {
      onSelectRepo?.(item.data.repo_id);
    } else {
      onSelectDocument?.(item.data);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length ? (prev - 1 + results.length) % results.length : 0
      );
    } else if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      selectItem(results[activeIndex]);
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="rf-sheet-overlay fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          onKeyDown={handleKeyDown}
          onCloseAutoFocus={(e) => {
            if (lastFocusedRef.current && typeof lastFocusedRef.current.focus === "function") {
              e.preventDefault();
              lastFocusedRef.current.focus();
            }
          }}
          aria-describedby={undefined}
          className="rf-dialog-pop fixed top-[12vh] left-1/2 z-50 flex max-h-[72vh] w-[min(92vw,640px)] -translate-x-1/2 flex-col overflow-hidden rounded-[28px] bg-[var(--rf-surface-elevated)] text-[var(--rf-text)] shadow-[var(--rf-shadow-float)] focus:outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            Search loaded repositories and documents
          </DialogPrimitive.Title>

          {/* Search input row */}
          <div className="flex h-14 shrink-0 items-center gap-3 border-b border-[var(--rf-hairline)] px-5">
            <Search className="h-5 w-5 shrink-0 text-[var(--rf-text-muted)]" strokeWidth={1.9} aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search repos & documents..."
              aria-label="Filter loaded repositories and documents"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--rf-text)] placeholder:text-[var(--rf-text-muted)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--rf-text-muted)] transition-colors hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
              >
                <X className="h-4 w-4" strokeWidth={1.9} />
              </button>
            )}
            <DialogPrimitive.Close
              aria-label="Close search"
              className="inline-flex h-8 cursor-pointer items-center rounded-full bg-[var(--rf-surface)] px-2.5 font-mono text-xs font-medium text-[var(--rf-text-muted)] transition-colors hover:text-[var(--rf-text)]"
            >
              Esc
            </DialogPrimitive.Close>
          </div>

          {/* Filtered results */}
          <div
            ref={listRef}
            role="listbox"
            aria-label="Search results"
            className="rf-scroll min-h-0 flex-1 overflow-y-auto p-2.5"
          >
            {results.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-[14px] font-semibold text-[var(--rf-text)]">
                  No matching items loaded
                </p>
                <p className="mt-1 text-xs text-[var(--rf-text-muted)]">
                  Search filters only repositories and documents currently in your workspace.
                </p>
              </div>
            ) : (
              <ul className="space-y-1">
                {results.map((item, idx) => {
                  const selected = idx === activeIndex;
                  const Icon = item.kind === "repo" ? FolderGit2 : FileText;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        role="option"
                        data-idx={idx}
                        aria-selected={selected}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => selectItem(item)}
                        className={cn(
                          "flex min-h-[56px] w-full cursor-pointer items-center gap-3 rounded-full px-3 py-2 text-left transition-[background-color,color] duration-150",
                          selected
                            ? "bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
                            : "text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)]"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-flex h-10 w-10 shrink-0 items-center justify-center transition-[border-radius,background-color] duration-150",
                            selected
                              ? "rounded-full bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                              : "rounded-[12px] bg-[var(--rf-surface)] text-[var(--rf-primary)]"
                          )}
                        >
                          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-semibold">
                            {item.title}
                          </span>
                          <span
                            className={cn(
                              "block truncate text-xs",
                              selected ? "text-[var(--rf-on-selected)]" : "text-[var(--rf-text-muted)]"
                            )}
                          >
                            {item.subtitle}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
                            selected
                              ? "bg-[var(--rf-surface)]/70 text-[var(--rf-on-selected)]"
                              : "bg-[var(--rf-surface)] text-[var(--rf-text-muted)]"
                          )}
                        >
                          {item.kind === "repo" ? "Repo" : "Doc"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
