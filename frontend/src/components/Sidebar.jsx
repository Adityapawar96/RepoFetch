import { useId, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  FolderGit2,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const SKIP_REASON_LABELS = {
  skipped_dir: "Ignored folders",
  lock_file: "Lock files",
  secret_file: "Secrets / keys",
  minified_file: "Minified files",
  source_map: "Source maps",
  auto_generated: "Auto-generated",
  binary_or_media: "Binary / media",
  too_large: "Too large",
  unsupported_extension: "Other extensions",
  symlink: "Symlinks",
  empty_file: "Empty files",
  unreadable: "Unreadable",
  outside_repo: "Outside repo",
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
    <div className="mx-3 mb-3 rounded-xl border border-[#222f47] bg-[#0e1526]/80 p-3 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 text-[11px] font-medium text-slate-300">
        <span>Indexing summary</span>
        <span className="tabular-nums text-[#8b98b2]">
          {repo.file_count} indexed
        </span>
      </div>

      {languages.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pb-2">
          {languages.slice(0, 8).map(([lang, count]) => (
            <span
              key={lang}
              className="inline-flex items-center gap-1 rounded-md border border-[#26324b] bg-[#141c31] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-200"
            >
              <span>{lang}</span>
              <span className="text-[#7c8ba6]">{count}</span>
            </span>
          ))}
          {languages.length > 8 && (
            <span className="px-1 py-0.5 font-mono text-[10.5px] text-[#7c8ba6]">
              +{languages.length - 8} more
            </span>
          )}
        </div>
      )}

      {(repo.skipped_count || 0) > 0 && (
        <div className="border-t border-[#1e293b] pt-2">
          <button
            type="button"
            onClick={() => setShowSkipped((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left text-[11px] text-[#8b98b2] transition-colors cursor-pointer hover:text-slate-200"
          >
            <span className="flex items-center gap-1">
              {showSkipped ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Skipped items
            </span>
            <span className="tabular-nums">{repo.skipped_count}</span>
          </button>

          {showSkipped && (
            <div className="mt-2 flex flex-col gap-2">
              <div className="flex flex-wrap gap-1">
                {skipSummary.map(([reason, count]) => (
                  <span
                    key={reason}
                    className="rounded bg-[#182238] px-1.5 py-0.5 text-[10px] text-[#9aa8c3]"
                  >
                    {SKIP_REASON_LABELS[reason] || reason}: {count}
                  </span>
                ))}
              </div>
              {skippedFiles.length > 0 && (
                <ul className="rf-scroll max-h-28 space-y-1 overflow-y-auto pr-1 font-mono text-[10px] text-[#7c8ba6]">
                  {skippedFiles.slice(0, 40).map((item, idx) => (
                    <li
                      key={`${item.path}-${idx}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate" title={item.path}>
                        {item.path}
                      </span>
                      <span className="shrink-0 text-[#5e6e8a]">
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
    </div>
  );
}

export default function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  onIngestAndEmbed,
  onReindexRepo,
  ingesting,
  reindexingRepoId = null,
  ingestStatus,
  ingestError,
  embedProgress = null,
  reposLoading = false,
  onClose,
}) {
  const [url, setUrl] = useState("");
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
      className="flex h-full min-w-0 flex-col bg-[#121a2d] text-[#e6ebf5]"
      aria-label="Repositories"
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 pt-5 pb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#fbbf24]/10 text-[#fbbf24]">
            <Code2 className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden="true" />
          </span>
          <h1 className="text-[19px] font-semibold tracking-tight text-white">
            RepoFetch
          </h1>
        </div>
        {onClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close sidebar"
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Add Repo Form */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-3 px-4 pb-4">
        <label
          htmlFor={urlInputId}
          className="text-[13px] font-normal text-[#9aa8c3]"
        >
          Add a public GitHub repo
        </label>
        <Input
          id={urlInputId}
          type="url"
          placeholder="https://github.com/owner/repo"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
          disabled={ingesting}
          className="h-11 rounded-xl border-[#26324b] bg-[#0e1526] text-sm placeholder:text-[#5e6e8a]"
        />
        <Button
          type="submit"
          disabled={ingesting}
          className="h-10 w-full rounded-xl bg-[#6366f1] text-sm font-medium text-white shadow-sm shadow-[#6366f1]/20 hover:bg-[#5558e6]"
        >
          {ingesting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Indexing repo...
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Index repo
            </>
          )}
        </Button>
      </form>

      {/* Indexing Progress / Status */}
      {ingesting && (
        <div
          className="mx-4 mb-3 rounded-xl border border-[#6366f1]/30 bg-[#6366f1]/10 p-3"
          role="status"
          aria-live="polite"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-[#c7d2fe]">
            <span id={statusId} className="flex items-center gap-1.5 truncate">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
              {embedProgress?.total > 0
                ? "Embedding chunks"
                : ingestStatus?.includes("Step 2/2")
                ? "Generating embeddings"
                : "Cloning & parsing"}
            </span>
            {progressValue != null && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#a5b4fc]">
                {embedProgress?.total > 0
                  ? `${embedProgress.done}/${embedProgress.total}`
                  : `${progressValue}%`}
              </span>
            )}
          </div>
          <Progress value={progressValue} aria-labelledby={statusId} />
          <p className="mt-2 text-[11px] leading-relaxed text-[#a5b4fc]/90">
            {embedProgress?.message || ingestStatus}
          </p>
        </div>
      )}

      {!ingesting && ingestStatus && (
        <div
          className="mx-4 mb-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs leading-relaxed text-emerald-200"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span className="break-words">{ingestStatus}</span>
        </div>
      )}

      {ingestError && (
        <div
          className="mx-4 mb-3 flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs leading-relaxed text-red-200"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
          <span className="break-words">{ingestError}</span>
        </div>
      )}

      {/* Repo List */}
      <nav
        className="rf-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3"
        aria-label="Indexed repositories"
      >
        <h2 className="px-2 pb-2.5 text-[13px] font-semibold text-[#e6ebf5]">
          Your repos
        </h2>

        {reposLoading ? (
          <div className="flex flex-col gap-2 px-1" role="status" aria-label="Loading repositories">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="flex flex-col gap-2 rounded-xl bg-[#182238]/60 px-3 py-3"
              >
                <Skeleton className="h-3.5 w-3/4 bg-[#24324f]" />
                <Skeleton className="h-2.5 w-1/2 bg-[#1f2b45]" />
              </div>
            ))}
          </div>
        ) : repos.length === 0 ? (
          <div className="mx-1 flex flex-col items-center rounded-xl border border-dashed border-[#26324b] bg-[#0e1526]/50 px-4 py-6 text-center">
            <FolderGit2 className="mb-2 h-6 w-6 text-[#5e6e8a]" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-300">No repositories yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#7c8ba6]">
              Paste any public GitHub URL above to index source code, config files, and notebooks.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1">
            {repos.map((repo) => {
              const isSelected = repo.repo_id === selectedRepoId;
              const isReindexingThis = reindexingRepoId === repo.repo_id;
              return (
                <li key={repo.repo_id} className="group/item relative flex items-center">
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectRepo(repo.repo_id)}
                    title={`${repo.owner}/${repo.name}`}
                    className={cn(
                      "flex w-full flex-col items-start gap-1 rounded-xl px-3 py-2.5 pr-9 text-left transition-colors cursor-pointer",
                      isSelected
                        ? "border border-[#2b3a55] bg-[#1e2942] text-white"
                        : "border border-transparent text-[#c8d2e5] hover:bg-[#19233a] hover:text-white"
                    )}
                  >
                    <span className="flex w-full items-center gap-2 text-[13.5px] font-medium leading-snug">
                      {isSelected && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                          strokeWidth={2.5}
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{repo.name}</span>
                    </span>
                    <span
                      className={cn(
                        "text-[11.5px] tabular-nums",
                        isSelected ? "pl-5 text-[#9aa8c3]" : "text-[#7c8ba6]"
                      )}
                    >
                      {repo.file_count} files, {repo.chunk_count} chunks
                    </span>
                  </button>

                  {onReindexRepo && (
                    <button
                      type="button"
                      disabled={ingesting}
                      onClick={(e) => {
                        e.stopPropagation();
                        onReindexRepo(repo.repo_id);
                      }}
                      title="Re-index repository (reuses unchanged embeddings)"
                      aria-label={`Re-index ${repo.name}`}
                      className={cn(
                        "absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#7c8ba6] transition-opacity cursor-pointer hover:bg-[#26324b] hover:text-white disabled:pointer-events-none disabled:opacity-40",
                        isSelected || isReindexingThis
                          ? "opacity-100"
                          : "opacity-0 group-hover/item:opacity-100 focus:opacity-100"
                      )}
                    >
                      <RefreshCw
                        className={cn("h-3.5 w-3.5", isReindexingThis && "animate-spin text-[#a5b4fc]")}
                      />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Active Repo Indexing Summary (languages found + skipped reasons) */}
      <IndexingSummary repo={selectedRepo} />
    </aside>
  );
}
