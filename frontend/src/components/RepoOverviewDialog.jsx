import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertCircle, Folder, Play, RefreshCw, X } from "lucide-react";
import { generateRepoOverview, getRepoOverview } from "@/api";
import MermaidDiagram from "@/components/MermaidDiagram";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PixelLoader } from "@/components/ui/xevrion-pixel-loader";
import { useBackToClose } from "@/lib/useBackToClose";

function CitationList({ citations, onPick }) {
  if (!Array.isArray(citations) || citations.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {citations.map((c, idx) => (
        <button
          key={`${c.chunk_id}-${idx}`}
          type="button"
          onClick={() => onPick(c, idx + 1)}
          title={`${c.file_path} (lines ${c.start_line}–${c.end_line})`}
          className="rf-pressable inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-[var(--rf-radius-chip)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-ground)] px-2 py-0.5 font-mono text-[12px] text-[var(--rf-text-muted)] hover:border-[var(--rf-cite)] hover:text-[var(--rf-cite)] lg:min-h-6"
        >
          <span className="truncate">
            {c.file_path}:{c.start_line}-{c.end_line}
          </span>
        </button>
      ))}
    </div>
  );
}

export default function RepoOverviewDialog({
  open,
  onOpenChange,
  repo,
  isDark = false,
  dailyLimitReached = false,
  onOpenCitation,
  onUsageRefresh,
}) {
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [overview, setOverview] = useState(null);
  const [cached, setCached] = useState(false);

  useBackToClose(open, () => onOpenChange?.(false));

  const repoId = repo?.repo_id ?? null;
  const commitSha = repo?.commit_sha || "";
  const shortSha = commitSha ? commitSha.slice(0, 7) : "HEAD";

  useEffect(() => {
    if (!open || !repoId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    setOverview(null);
    setCached(false);
    getRepoOverview(repoId)
      .then((res) => {
        if (cancelled) return;
        setCached(Boolean(res?.cached));
        setOverview(res?.overview || null);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load repository overview.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, repoId, commitSha]);

  async function handleGenerate() {
    if (!repoId || generating) return;
    setGenerating(true);
    setError("");
    try {
      const res = await generateRepoOverview(repoId);
      setCached(Boolean(res?.cached));
      setOverview(res?.overview || null);
      onUsageRefresh?.();
    } catch (err) {
      setError(err.message || "Could not generate repository overview.");
    } finally {
      setGenerating(false);
    }
  }

  function handlePickCitation(citation, number) {
    onOpenChange?.(false);
    onOpenCitation?.(citation, number);
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="rf-sheet-overlay fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] dark:bg-black/55" />
        <DialogPrimitive.Content className="rf-dialog-pop fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[min(calc(100vw-1.5rem),760px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--rf-radius-dialog)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[var(--rf-shadow-float)] focus:outline-none">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--rf-hairline)] px-5 py-3.5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-[16px] font-semibold text-[var(--rf-text)]">
                {repo?.name ? `${repo.name} overview` : "Repository overview"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 flex items-center gap-2 text-[12px] text-[var(--rf-text-muted)]">
                <span className="font-mono">commit {shortSha}</span>
                {overview && <span>· {cached ? "Cached" : "Generated just now"}</span>}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                aria-label="Close overview"
                className="rf-pressable inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
              >
                <X className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </DialogPrimitive.Close>
          </div>

          <div className="rf-scroll flex-1 space-y-6 overflow-y-auto px-5 py-5">
            {loading ? (
              <div className="space-y-3" role="status" aria-label="Loading cached overview">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-40 w-full" />
              </div>
            ) : generating ? (
              <div className="flex items-center gap-3 py-10 text-[14px] text-[var(--rf-text-muted)]">
                <PixelLoader size={3} label="Generating repository overview" />
                <span>Analyzing indexed files and generating cited overview…</span>
              </div>
            ) : error ? (
              <div className="space-y-3">
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--rf-radius-btn)] border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-3 text-[14px] text-[var(--rf-danger-text)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} />
                  <span>{error}</span>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={handleGenerate} disabled={dailyLimitReached}>
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>Retry</span>
                </Button>
              </div>
            ) : !overview ? (
              <div className="flex flex-col items-start gap-3 py-4">
                <p className="max-w-[56ch] text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                  Generate a cited overview for commit <span className="font-mono text-[var(--rf-text)]">{shortSha}</span> with
                  repository purpose, key folders, entry points, and a sanitized architecture diagram.
                  Uses 1 daily question; cached views for this commit are free.
                </p>
                <Button
                  type="button"
                  onClick={handleGenerate}
                  disabled={dailyLimitReached}
                  className="min-h-11 lg:min-h-9"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>{dailyLimitReached ? "Daily question limit reached" : "Generate overview"}</span>
                </Button>
              </div>
            ) : (
              <>
                <section aria-labelledby="rf-ov-purpose">
                  <h3 id="rf-ov-purpose" className="text-[13px] font-semibold text-[var(--rf-text)]">
                    Purpose
                  </h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--rf-text)]">
                    {overview.purpose}
                  </p>
                  <CitationList citations={overview.purpose_citations} onPick={handlePickCitation} />
                </section>

                {overview.mermaid_diagram && (
                  <section aria-labelledby="rf-ov-diagram">
                    <h3 id="rf-ov-diagram" className="mb-2 text-[13px] font-semibold text-[var(--rf-text)]">
                      Architecture
                    </h3>
                    <MermaidDiagram source={overview.mermaid_diagram} isDark={isDark} />
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[12px] text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]">
                        View diagram source
                      </summary>
                      <pre className="rf-scroll mt-1.5 overflow-x-auto rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] p-3 font-mono text-[12px] text-[var(--rf-text)]">
                        <code>{overview.mermaid_diagram}</code>
                      </pre>
                    </details>
                  </section>
                )}

                {Array.isArray(overview.key_folders) && overview.key_folders.length > 0 && (
                  <section aria-labelledby="rf-ov-folders">
                    <h3 id="rf-ov-folders" className="mb-2 text-[13px] font-semibold text-[var(--rf-text)]">
                      Key folders
                    </h3>
                    <ul className="space-y-3">
                      {overview.key_folders.map((folder, idx) => (
                        <li
                          key={`${folder.path}-${idx}`}
                          className="rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-ground)]/50 p-3"
                        >
                          <div className="flex items-center gap-2 font-mono text-[13px] font-medium text-[var(--rf-text)]">
                            <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--rf-text-muted)]" strokeWidth={1.8} />
                            <span className="truncate">{folder.path}</span>
                          </div>
                          <p className="mt-1 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                            {folder.summary}
                          </p>
                          <CitationList citations={folder.citations} onPick={handlePickCitation} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {Array.isArray(overview.entry_points) && overview.entry_points.length > 0 && (
                  <section aria-labelledby="rf-ov-entries">
                    <h3 id="rf-ov-entries" className="mb-2 text-[13px] font-semibold text-[var(--rf-text)]">
                      Entry points
                    </h3>
                    <ul className="space-y-3">
                      {overview.entry_points.map((ep, idx) => (
                        <li
                          key={`${ep.file_path}-${idx}`}
                          className="rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-ground)]/50 p-3"
                        >
                          <div className="font-mono text-[13px] font-medium text-[var(--rf-text)]">
                            {ep.file_path}
                            {ep.symbol_name ? (
                              <span className="font-normal text-[var(--rf-text-muted)]"> · {ep.symbol_name}</span>
                            ) : null}
                          </div>
                          <p className="mt-1 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
                            {ep.summary}
                          </p>
                          <CitationList citations={ep.citations} onPick={handlePickCitation} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
