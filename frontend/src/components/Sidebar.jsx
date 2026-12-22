import { useId, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  FolderGit2,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function getProgressValue(status) {
  if (!status) return undefined;
  if (status.includes("Step 1/2")) return 35;
  if (status.includes("Step 2/2")) return 75;
  return undefined;
}

export default function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  onIngestAndEmbed,
  ingesting,
  ingestStatus,
  ingestError,
  reposLoading = false,
  onClose,
}) {
  const [url, setUrl] = useState("");
  const urlInputId = useId();
  const statusId = useId();
  const progressValue = ingesting ? getProgressValue(ingestStatus) : undefined;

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
      <form onSubmit={handleSubmit} className="flex flex-col gap-3 px-4 pb-5">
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
          className="mx-4 mb-4 rounded-xl border border-[#6366f1]/30 bg-[#6366f1]/10 p-3"
          role="status"
          aria-live="polite"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-[#c7d2fe]">
            <span id={statusId} className="flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
              {ingestStatus?.includes("Step 2/2") ? "Generating embeddings" : "Cloning & parsing"}
            </span>
            {progressValue != null && (
              <span className="font-mono text-[11px] tabular-nums text-[#a5b4fc]">
                {ingestStatus?.includes("Step 2/2") ? "2/2" : "1/2"}
              </span>
            )}
          </div>
          <Progress value={progressValue} aria-labelledby={statusId} />
          {ingestStatus && (
            <p className="mt-2 text-[11px] leading-relaxed text-[#a5b4fc]/90">
              {ingestStatus}
            </p>
          )}
        </div>
      )}

      {!ingesting && ingestStatus && (
        <div
          className="mx-4 mb-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs leading-relaxed text-emerald-200"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span className="break-words">{ingestStatus}</span>
        </div>
      )}

      {ingestError && (
        <div
          className="mx-4 mb-4 flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs leading-relaxed text-red-200"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
          <span className="break-words">{ingestError}</span>
        </div>
      )}

      {/* Repo List */}
      <nav
        className="rf-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-4"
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
              Paste a public GitHub URL above to index its .js and .jsx files.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1">
            {repos.map((repo) => {
              const isSelected = repo.repo_id === selectedRepoId;
              return (
                <li key={repo.repo_id}>
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectRepo(repo.repo_id)}
                    title={`${repo.owner}/${repo.name}`}
                    className={cn(
                      "group flex w-full flex-col items-start gap-1 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer",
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
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </aside>
  );
}
