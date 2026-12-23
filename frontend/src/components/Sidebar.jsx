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
  secret_file: "Secrets and keys",
  minified_file: "Minified files",
  source_map: "Source maps",
  auto_generated: "Auto-generated",
  binary_or_media: "Binary and media",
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
    <div className="shrink-0 border-t border-white/[0.08] px-4 py-3 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="font-medium text-[#a3a9b8]">Index summary</span>
        <span className="font-mono tabular-nums text-[#7a8296]">
          {repo.file_count} files
        </span>
      </div>

      {languages.length > 0 && (
        <div className="flex flex-wrap gap-1 pb-2">
          {languages.slice(0, 8).map(([lang, count]) => (
            <span
              key={lang}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#151e33] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#a3a9b8]"
            >
              <span className="text-[#eef0f5]">{lang}</span>
              <span>{count}</span>
            </span>
          ))}
          {languages.length > 8 && (
            <span className="px-1 py-0.5 font-mono text-[11px] tabular-nums text-[#7a8296]">
              +{languages.length - 8}
            </span>
          )}
        </div>
      )}

      {(repo.skipped_count || 0) > 0 && (
        <div className="border-t border-white/[0.06] pt-2">
          <button
            type="button"
            onClick={() => setShowSkipped((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-md py-1 text-left text-xs text-[#a3a9b8] transition-colors duration-150 cursor-pointer hover:text-[#eef0f5]"
          >
            <span className="flex items-center gap-2">
              {showSkipped ? (
                <ChevronDown className="h-4 w-4 text-[#7a8296]" strokeWidth={1.5} />
              ) : (
                <ChevronRight className="h-4 w-4 text-[#7a8296]" strokeWidth={1.5} />
              )}
              <span>Skipped</span>
            </span>
            <span className="font-mono tabular-nums text-[#7a8296]">
              {repo.skipped_count}
            </span>
          </button>

          {showSkipped && (
            <div className="mt-2 flex flex-col gap-2">
              <div className="flex flex-wrap gap-1">
                {skipSummary.map(([reason, count]) => (
                  <span
                    key={reason}
                    className="rounded-md bg-white/[0.04] px-2 py-0.5 text-[11px] tabular-nums text-[#a3a9b8]"
                  >
                    {SKIP_REASON_LABELS[reason] || reason}: {count}
                  </span>
                ))}
              </div>
              {skippedFiles.length > 0 && (
                <ul className="rf-scroll max-h-24 space-y-1 overflow-y-auto pr-1 font-mono text-[11px] text-[#7a8296]">
                  {skippedFiles.slice(0, 40).map((item, idx) => (
                    <li
                      key={`${item.path}-${idx}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate" title={item.path}>
                        {item.path}
                      </span>
                      <span className="shrink-0 text-[#7a8296]">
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
      className="flex h-full min-w-0 flex-col bg-[#121a2d] text-[#eef0f5]"
      aria-label="Repositories"
    >
      {/* Brand Header */}
      <div className="flex h-16 shrink-0 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <Code2
            className="h-5 w-5 text-[#fbbf24]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h1 className="text-[17px] font-semibold leading-none text-[#eef0f5]">
            RepoFetch
          </h1>
        </div>
        {onClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        )}
      </div>

      {/* Add Repo Form */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-2 px-4 pb-6">
        <label
          htmlFor={urlInputId}
          className="text-[13px] font-normal text-[#a3a9b8]"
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
        />
        <Button type="submit" disabled={ingesting} className="mt-1 w-full">
          {ingesting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
              Indexing
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Index repo
            </>
          )}
        </Button>
      </form>

      {/* Indexing Progress / Status */}
      {ingesting && (
        <div
          className="mx-4 mb-4 rounded-xl border border-[#6366f1]/25 bg-[#6366f1]/10 p-3"
          role="status"
          aria-live="polite"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-[#eef0f5]">
            <span id={statusId} className="flex items-center gap-2 truncate">
              <Loader2 className="h-4 w-4 animate-spin shrink-0 text-[#a5b4fc]" strokeWidth={1.5} aria-hidden="true" />
              {embedProgress?.total > 0
                ? "Embedding chunks"
                : ingestStatus?.includes("Step 2/2")
                ? "Generating embeddings"
                : "Cloning and parsing"}
            </span>
            {progressValue != null && (
              <span className="shrink-0 font-mono text-xs tabular-nums text-[#a3a9b8]">
                {embedProgress?.total > 0
                  ? `${embedProgress.done}/${embedProgress.total}`
                  : `${progressValue}%`}
              </span>
            )}
          </div>
          <Progress value={progressValue} aria-labelledby={statusId} />
          <p className="mt-2 text-xs leading-relaxed text-[#a3a9b8]">
            {embedProgress?.message || ingestStatus}
          </p>
        </div>
      )}

      {!ingesting && ingestStatus && (
        <div
          className="mx-4 mb-4 flex items-start gap-2 rounded-xl border border-[#4cc38a]/25 bg-[#4cc38a]/10 p-3 text-xs leading-relaxed text-[#d7f3e5]"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4cc38a]" strokeWidth={1.5} aria-hidden="true" />
          <span className="break-words">{ingestStatus}</span>
        </div>
      )}

      {ingestError && (
        <div
          className="mx-4 mb-4 flex items-start gap-2 rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 p-3 text-xs leading-relaxed text-[#f5c2c4]"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5484d]" strokeWidth={1.5} aria-hidden="true" />
          <span className="break-words">{ingestError}</span>
        </div>
      )}

      {/* Repo List */}
      <nav
        className="rf-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3"
        aria-label="Indexed repositories"
      >
        <h2 className="px-2 pb-2 text-[13px] font-medium text-[#a3a9b8]">
          Your repos
        </h2>

        {reposLoading ? (
          <div className="flex flex-col gap-1 px-1" role="status" aria-label="Loading repositories">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="flex flex-col gap-2 rounded-lg bg-[#151e33]/60 px-3 py-3"
              >
                <Skeleton className="h-3.5 w-3/4 bg-white/[0.08]" />
                <Skeleton className="h-2.5 w-1/2 bg-white/[0.05]" />
              </div>
            ))}
          </div>
        ) : repos.length === 0 ? (
          <div className="mx-1 flex flex-col items-center rounded-xl border border-dashed border-white/[0.1] bg-[#0e1424]/50 px-4 py-6 text-center">
            <FolderGit2 className="mb-2 h-5 w-5 text-[#7a8296]" strokeWidth={1.5} aria-hidden="true" />
            <p className="text-[13px] font-medium text-[#eef0f5]">No repositories yet</p>
            <p className="mt-1 text-xs leading-relaxed text-[#7a8296]">
              Paste a public GitHub URL above to index code, configs, and notebooks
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
                      "flex w-full items-start gap-2 rounded-lg border px-2 py-2.5 pr-9 text-left transition-[background-color,border-color,color] duration-150 cursor-pointer",
                      isSelected
                        ? "border-white/[0.1] bg-[#1c2742] text-[#eef0f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                        : "border-transparent text-[#a3a9b8] hover:bg-white/[0.04] hover:text-[#eef0f5]"
                    )}
                  >
                    {/* Fixed indicator column keeps all repo names vertically aligned */}
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                      {isSelected && (
                        <Check
                          className="h-4 w-4 text-[#4cc38a]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium leading-5">
                        {repo.name}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#7a8296]">
                        {repo.file_count} files, {repo.chunk_count} chunks
                      </span>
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
                      title="Re-index repository"
                      aria-label={`Re-index ${repo.name}`}
                      className={cn(
                        "absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[#7a8296] transition-[opacity,background-color,color] duration-150 cursor-pointer hover:bg-white/[0.08] hover:text-[#eef0f5] disabled:pointer-events-none disabled:opacity-40",
                        isSelected || isReindexingThis
                          ? "opacity-100"
                          : "opacity-0 group-hover/item:opacity-100 focus:opacity-100"
                      )}
                    >
                      <RefreshCw
                        className={cn("h-4 w-4", isReindexingThis && "animate-spin text-[#a5b4fc]")}
                        strokeWidth={1.5}
                      />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Active Repo Indexing Summary */}
      <IndexingSummary repo={selectedRepo} />
    </aside>
  );
}
