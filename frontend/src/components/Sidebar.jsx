import { useId, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FolderGit2,
  Loader2,
  Plus,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import UserMenu from "@/components/UserMenu";
import { cn } from "@/lib/utils";

const SKIP_REASON_LABELS = {
  skipped_dir: "ignored dirs",
  lock_file: "lockfiles",
  secret_file: "secrets/keys",
  minified_file: "minified",
  source_map: "source maps",
  auto_generated: "generated",
  binary_or_media: "binary/assets",
  too_large: "too large",
  unsupported_extension: "other ext",
  symlink: "symlinks",
  empty_file: "empty",
  unreadable: "unreadable",
  outside_repo: "outside repo",
};

function getProgressPercent(status, embedProgress) {
  if (embedProgress && embedProgress.total > 0) {
    return Math.min(100, Math.round((embedProgress.done / embedProgress.total) * 100));
  }
  if (!status) return undefined;
  if (status.includes("Step 1/2")) return 25;
  if (status.includes("Step 2/2")) return 60;
  return undefined;
}

function IndexingSummary({ repo }) {
  const [showSkipped, setShowSkipped] = useState(false);

  if (!repo) return null;
  const languages = Object.entries(repo.languages || {});
  const skipSummary = Object.entries(repo.skipped_summary || {});
  const skippedFiles = repo.skipped_files || [];
  const hasInfo = languages.length > 0 || (repo.skipped_count || 0) > 0;
  if (!hasInfo) return null;

  return (
    <section className="shrink-0 space-y-2.5 border-t border-[var(--rf-hairline)] bg-[var(--rf-code)]/80 p-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs uppercase tracking-wider text-[var(--rf-text-subtle)]">
          Index summary
        </span>
        <span className="font-mono text-xs font-semibold tabular-nums text-[var(--rf-primary)]">
          {repo.file_count} files
        </span>
      </div>

      {languages.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {languages.slice(0, 8).map(([lang, count], i) => (
            <span
              key={lang}
              className={cn(
                "rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-1.5 py-0.5 font-mono text-xs tabular-nums",
                i === 0 ? "text-[var(--rf-text)]" : "text-[var(--rf-text-muted)]"
              )}
            >
              {lang} {count}
            </span>
          ))}
          {languages.length > 8 && (
            <span className="px-1 py-0.5 font-mono text-xs tabular-nums text-[var(--rf-text-subtle)]">
              +{languages.length - 8}
            </span>
          )}
        </div>
      )}

      {(repo.skipped_count || 0) > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showSkipped}
            onClick={() => setShowSkipped((v) => !v)}
            className="flex min-h-11 w-full items-center justify-between rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--rf-text-muted)] transition-colors duration-100 cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)] lg:min-h-0"
          >
            <span className="flex items-center gap-1.5 tabular-nums">
              <span className="h-1.5 w-1.5 bg-[var(--rf-warning)]" aria-hidden="true" />
              Skipped {repo.skipped_count}
            </span>
            <span className="text-xs text-[var(--rf-text-subtle)]">
              {showSkipped ? "−" : "+"}
            </span>
          </button>

          {showSkipped && (
            <div className="mt-1.5 space-y-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-ground)] px-2.5 py-2 font-mono text-xs text-[var(--rf-text-subtle)]">
              <div className="space-y-1">
                {skipSummary.map(([reason, count]) => (
                  <div key={reason} className="flex justify-between gap-2">
                    <span>{SKIP_REASON_LABELS[reason] || reason}</span>
                    <span className="tabular-nums text-[var(--rf-text-muted)]">{count}</span>
                  </div>
                ))}
              </div>
              {skippedFiles.length > 0 && (
                <ul className="rf-scroll max-h-24 space-y-0.5 overflow-y-auto border-t border-[var(--rf-hairline)] pt-1.5 pr-1 text-xs">
                  {skippedFiles.slice(0, 40).map((item, idx) => (
                    <li
                      key={`${item.path}-${idx}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate" title={item.path}>
                        {item.path}
                      </span>
                      <span className="shrink-0 text-[var(--rf-text-subtle)]">
                        {SKIP_REASON_LABELS[item.reason] || item.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function formatResetTime(iso) {
  if (!iso) return "next daily reset";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "next daily reset";
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return time;
  const day = d.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${day}, ${time}`;
}

export default function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  onNewChat,
  onIngestAndEmbed,
  onReindexRepo,
  onStopEmbed = null,
  onRemoveRepo,
  ingesting,
  reindexingRepoId = null,
  stoppingRepoId = null,
  ingestStatus,
  ingestError,
  onRetryLoad = null,
  embedProgress = null,
  reposLoading = false,
  user = null,
  usage = null,
  onSignOut,
  onClose,
}) {
  const [url, setUrl] = useState("");
  const [confirmRemoveRepo, setConfirmRemoveRepo] = useState(null);
  const [confirmReindexRepo, setConfirmReindexRepo] = useState(null);
  const urlInputId = useId();
  const statusId = useId();
  const progressValue = ingesting ? getProgressPercent(ingestStatus, embedProgress) : undefined;
  const selectedRepo = repos.find((r) => r.repo_id === selectedRepoId) || null;

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || ingesting) return;
    const ok = await onIngestAndEmbed(trimmed);
    if (ok) setUrl("");
  }

  return (
    <aside
      className="anim-snap-1 flex h-full min-w-0 flex-col bg-[var(--rf-surface)] text-[var(--rf-text)]"
      aria-label="Repositories"
    >
      {/* Brand Header */}
      <header className="flex h-14 shrink-0 items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[16px] font-bold tracking-tight text-[var(--rf-text)]">
            Repositories
          </h1>
          {!reposLoading && (
            <span className="rounded-full bg-[var(--rf-surface-elevated)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--rf-text-muted)]">
              {repos.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {onNewChat && selectedRepoId && (
            <button
              type="button"
              onClick={onNewChat}
              className="cursor-pointer rounded-full bg-[var(--rf-selected)] px-3 py-1 text-xs font-semibold text-[var(--rf-on-selected)] transition-opacity hover:opacity-90"
              title="Start a new chat"
            >
              New
            </button>
          )}
          {onClose && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close sidebar"
            >
              <X className="h-4 w-4" strokeWidth={1.9} />
            </Button>
          )}
        </div>
      </header>

      {/* Public GitHub URL Input + Index Repo */}
      <form
        onSubmit={handleSubmit}
        className="space-y-2.5 px-3 pb-3"
      >
        <div className="relative">
          <label htmlFor={urlInputId} className="sr-only">
            Public GitHub repository URL
          </label>
          <Input
            id={urlInputId}
            type="url"
            placeholder="https://github.com/owner/repo"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
            disabled={ingesting}
            className="font-mono text-[12px]"
          />
        </div>
        <Button
          type="submit"
          disabled={ingesting}
          data-index-repo-btn="true"
          className="w-full"
        >
          {ingesting ? (
            <>
              <Loader2 className="spin-snap h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              <span>Indexing</span>
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              <span>Index repo</span>
            </>
          )}
        </Button>
      </form>

      {/* Live Indexing Progress / Status (Embedding, Cooling Down, or Daily Limit Reached) */}
      {ingesting && (
        <div
          className={cn(
            "mx-3 mt-3 space-y-2 rounded border p-2.5",
            embedProgress?.status === "cooling_down"
              ? "border-[var(--rf-warning)]/40 bg-[var(--rf-warning-bg)]"
              : "border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)]"
          )}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-2 font-mono text-xs font-medium text-[var(--rf-text)]">
            <span id={statusId} className="flex items-center gap-1.5 truncate">
              {embedProgress?.status === "cooling_down" ? (
                <Clock className="h-3 w-3 shrink-0 text-[var(--rf-warning)]" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Loader2 className="spin-snap h-3 w-3 shrink-0 text-[var(--rf-primary)]" strokeWidth={2} aria-hidden="true" />
              )}
              {embedProgress?.status === "cooling_down"
                ? `Cooling down${embedProgress.cooldownSeconds > 0 ? ` (${embedProgress.cooldownSeconds}s)` : ""}`
                : embedProgress?.status === "embedding" || embedProgress?.total > 0 || ingestStatus?.includes("Step 2/2")
                ? "Embedding"
                : "Cloning"}
            </span>
            {progressValue != null && (
              <span
                className={cn(
                  "shrink-0 tabular-nums",
                  embedProgress?.status === "cooling_down"
                    ? "text-[var(--rf-warning-text)]"
                    : "text-[var(--rf-primary)]"
                )}
              >
                {embedProgress?.total > 0
                  ? `${embedProgress.done}/${embedProgress.total}`
                  : `${progressValue}%`}
              </span>
            )}
          </div>
          <Progress value={progressValue} aria-labelledby={statusId} />
          <p className="font-mono text-xs leading-relaxed text-[var(--rf-text-muted)]">
            {embedProgress?.message || ingestStatus}
          </p>
          {onStopEmbed && embedProgress?.repoId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={stoppingRepoId === embedProgress.repoId}
              onClick={() => onStopEmbed(embedProgress.repoId)}
              className="w-full border-[var(--rf-danger)]/40 text-[var(--rf-danger-text)] hover:bg-[var(--rf-danger-bg)]"
            >
              <Square className="h-3 w-3 fill-current" strokeWidth={2} aria-hidden="true" />
              <span>{stoppingRepoId === embedProgress.repoId ? "Stopping..." : "Stop indexing"}</span>
            </Button>
          )}
        </div>
      )}

      {!ingesting && embedProgress?.status === "daily_limit" && (
        <div
          className="mx-3 mt-3 space-y-1.5 rounded border border-[var(--rf-warning)]/40 bg-[var(--rf-warning-bg)] p-2.5 font-mono text-xs leading-relaxed text-[var(--rf-warning-text)]"
          role="alert"
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--rf-warning)]" strokeWidth={2} aria-hidden="true" />
              <span>Daily limit reached</span>
            </span>
            {embedProgress.total > 0 && (
              <span className="tabular-nums">{embedProgress.done}/{embedProgress.total}</span>
            )}
          </div>
          <p>
            Resets at {formatResetTime(embedProgress.resetAt)}. Saved progress is safe — click Re-index after reset to resume.
          </p>
        </div>
      )}

      {!ingesting && embedProgress?.status !== "daily_limit" && ingestStatus && (
        <div
          className="mx-3 mt-3 flex items-start gap-2 rounded border border-[var(--rf-primary-border)] bg-[var(--rf-success-bg)] p-2.5 font-mono text-xs leading-relaxed text-[var(--rf-success-text)]"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-success)]" strokeWidth={1.8} aria-hidden="true" />
          <span className="break-words">{ingestStatus}</span>
        </div>
      )}

      {ingestError && (
        <div
          className="mx-3 mt-3 space-y-2 rounded border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-2.5 font-mono text-xs leading-relaxed text-[var(--rf-danger-text)]"
          role="alert"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} aria-hidden="true" />
            <span className="break-words">{ingestError}</span>
          </div>
          {onRetryLoad && (
            <Button
              variant="outline"
              size="sm"
              onClick={onRetryLoad}
              className="w-full"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Retry</span>
            </Button>
          )}
        </div>
      )}

      {/* Your Repos List */}
      <nav
        className="rf-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pt-3 pb-2"
        aria-label="Indexed repositories"
      >
        <div className="flex items-center justify-between px-2 pb-2">
          <h2 className="font-mono text-xs uppercase tracking-wider text-[var(--rf-text-subtle)]">
            Your repos
          </h2>
          <div className="flex items-center gap-1.5">
            {onNewChat && selectedRepoId && (
              <button
                type="button"
                onClick={onNewChat}
                className="rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-1.5 py-0.5 font-mono text-xs text-[var(--rf-text-muted)] cursor-pointer hover:border-[var(--rf-primary-border)] hover:text-[var(--rf-primary)]"
                title="Start a new chat"
              >
                New
              </button>
            )}
            {!reposLoading && (
              <span className="font-mono text-xs tabular-nums text-[var(--rf-text-subtle)]">
                [{repos.length}]
              </span>
            )}
          </div>
        </div>

        {reposLoading ? (
          <div className="space-y-1 px-1" role="status" aria-label="Loading repositories">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="flex flex-col gap-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-surface)]/60 px-2.5 py-2.5"
              >
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-2.5 w-1/2" />
              </div>
            ))}
          </div>
        ) : repos.length === 0 ? (
          <div className="mx-1 flex flex-col items-center rounded-[20px] bg-[var(--rf-surface-elevated)]/70 px-4 py-7 text-center">
            <span className="mb-2.5 inline-flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--rf-surface)] text-[var(--rf-text-muted)]">
              <FolderGit2 className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <p className="text-[14px] font-bold text-[var(--rf-text)]">No repositories</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--rf-text-muted)]">
              Paste a public GitHub URL above to index code, configs, and notebooks
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {repos.map((repo) => {
              const isSelected = repo.repo_id === selectedRepoId;
              const isReindexingThis = reindexingRepoId === repo.repo_id;
              return (
                <li key={repo.repo_id} className="group relative flex items-center">
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectRepo(repo.repo_id)}
                    title={`${repo.owner}/${repo.name}`}
                    className={cn(
                      "flex min-h-[60px] w-full cursor-pointer items-center gap-3 px-2 py-2 pr-20 text-left transition-[background-color,color,border-radius] duration-150 ease-[var(--rf-ease-spring)] lg:pr-14",
                      isSelected
                        ? "rounded-full bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
                        : "rounded-[20px] text-[var(--rf-text)] hover:bg-[var(--rf-surface-elevated)]"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex h-12 w-12 shrink-0 items-center justify-center transition-[border-radius,background-color,color] duration-150 ease-[var(--rf-ease-spring)]",
                        isSelected
                          ? "rounded-full bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                          : "rounded-[12px] bg-[var(--rf-surface-elevated)] text-[var(--rf-primary)] group-hover:bg-[var(--rf-surface-hover)]"
                      )}
                    >
                      <FolderGit2 className="h-5 w-5" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[14px] leading-snug",
                          isSelected ? "font-bold text-[var(--rf-on-selected)]" : "font-semibold text-[var(--rf-text)]"
                        )}
                      >
                        {repo.name}
                      </span>
                      <span
                        className={cn(
                          "block truncate text-xs tabular-nums",
                          repo.index_status === "daily_limit" || repo.index_status === "cooling_down" || repo.index_status === "stopped"
                            ? "text-[var(--rf-warning-text)]"
                            : repo.index_status === "failed"
                            ? "text-[var(--rf-danger-text)]"
                            : isSelected
                            ? "text-[var(--rf-on-selected)]/80"
                            : "text-[var(--rf-text-muted)]"
                        )}
                      >
                        {repo.index_status === "embedding"
                          ? `Embedding ${repo.embed_done || 0}/${repo.embed_total || repo.chunk_count}`
                          : repo.index_status === "cooling_down"
                          ? `Cooling down ${repo.embed_done || 0}/${repo.embed_total || repo.chunk_count}`
                          : repo.index_status === "daily_limit"
                          ? `Daily limit (${repo.embed_done || 0}/${repo.embed_total || repo.chunk_count})`
                          : repo.index_status === "stopped"
                          ? `Stopped (${repo.embed_done || 0}/${repo.embed_total || repo.chunk_count})`
                          : repo.index_status === "failed"
                          ? `Paused (${repo.embed_done || 0}/${repo.embed_total || repo.chunk_count})`
                          : `${repo.file_count} files · ${repo.chunk_count} chunks`}
                      </span>
                    </span>
                  </button>

                  <div
                    className={cn(
                      "absolute right-1 flex items-center gap-0.5 transition-opacity duration-100 lg:right-1.5",
                      isSelected || isReindexingThis || ["embedding", "cooling_down", "parsing"].includes(repo.index_status)
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                    )}
                  >
                    {onStopEmbed && ["embedding", "cooling_down", "parsing"].includes(repo.index_status) && (
                      <button
                        type="button"
                        disabled={stoppingRepoId === repo.repo_id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onStopEmbed(repo.repo_id);
                        }}
                        title={`Stop indexing ${repo.name}`}
                        aria-label={`Stop indexing ${repo.name}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-danger-text)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-danger-bg)] disabled:pointer-events-none disabled:opacity-40 lg:h-6 lg:w-6"
                      >
                        <Square className="h-3 w-3 fill-current" strokeWidth={2} />
                      </button>
                    )}
                    {onReindexRepo && (
                      <button
                        type="button"
                        disabled={ingesting}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmReindexRepo(repo);
                        }}
                        title={`Re-index ${repo.name}`}
                        aria-label={`Re-index ${repo.name}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-subtle)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-primary)] disabled:pointer-events-none disabled:opacity-40 lg:h-6 lg:w-6"
                      >
                        <RefreshCw
                          className={cn("h-3.5 w-3.5", isReindexingThis && "spin-snap text-[var(--rf-primary)]")}
                          strokeWidth={1.8}
                        />
                      </button>
                    )}
                    {onRemoveRepo && (
                      <button
                        type="button"
                        disabled={ingesting}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmRemoveRepo(repo);
                        }}
                        title={`Remove ${repo.name} from your list`}
                        aria-label={`Remove ${repo.name} from your list`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded text-[var(--rf-text-subtle)] transition-[background-color,color,transform] duration-100 active:scale-95 cursor-pointer hover:bg-[var(--rf-danger-bg)] hover:text-[var(--rf-danger-text)] disabled:pointer-events-none disabled:opacity-40 lg:h-6 lg:w-6"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Compact Index Summary */}
      <IndexingSummary repo={selectedRepo} />

      {/* User Menu & Daily Quota */}
      <UserMenu user={user} usage={usage} onSignOut={onSignOut} />

      {/* Confirmation dialog for removing a repo */}
      <ConfirmDialog
        open={Boolean(confirmRemoveRepo)}
        onOpenChange={(open) => !open && setConfirmRemoveRepo(null)}
        title={`Remove ${confirmRemoveRepo?.name || "repository"}?`}
        description="This removes the repository from your list and permanently deletes your chat history for it."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          if (confirmRemoveRepo) onRemoveRepo?.(confirmRemoveRepo.repo_id);
        }}
      />

      {/* Confirmation dialog for re-indexing a repo */}
      <ConfirmDialog
        open={Boolean(confirmReindexRepo)}
        onOpenChange={(open) => !open && setConfirmReindexRepo(null)}
        title={`Re-index ${confirmReindexRepo?.name || "repository"}?`}
        description="This re-clones the repository, embeds any changed chunks, and uses 1 daily repo quota. Unchanged citations stay intact."
        confirmLabel="Re-index"
        cancelLabel="Cancel"
        onConfirm={() => {
          if (confirmReindexRepo) onReindexRepo?.(confirmReindexRepo.repo_id);
        }}
      />
    </aside>
  );
}
