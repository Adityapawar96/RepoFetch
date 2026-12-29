import { ViewTransition, useEffect, useId, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  AlertCircle,
  Check,
  Clock,
  FileText,
  FolderGit2,
  Info,
  MoreHorizontal,
  PanelLeft,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import GitHubMark from "@/components/GitHubMark";
import UserMenu from "@/components/UserMenu";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { MenuPopover } from "@/components/ui/menu-popover";
import { Progress, Spinner } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { normalizeRepoUrl } from "@/lib/normalizeRepoUrl";
import { useBackToClose } from "@/lib/useBackToClose";
import { useDelayedVisible } from "@/lib/useDelayedVisible";
import { cn } from "@/lib/utils";

const STALE_MS = 15 * 60 * 1000;

function isRepoStalled(repo) {
  if (!["embedding", "cooling_down", "cloning", "parsing"].includes(repo.index_status)) return false;
  const raw = repo.heartbeat_at || repo.ingested_at;
  if (!raw) return false;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms > STALE_MS;
}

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

function getPercent(done, total, fallbackStatus = "") {
  if (total > 0) return Math.min(100, Math.round((done / total) * 100));
  if (fallbackStatus.includes("Step 1/2")) return 25;
  if (fallbackStatus.includes("Step 2/2")) return 60;
  return null;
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

function stripChunkCounts(text) {
  if (!text) return "";
  return text
    .replace(/\s*\(\d+\s*\/\s*\d+\s*chunks?[^)]*\)/gi, "")
    .replace(/\s*\d+\s*\/\s*\d+\s*chunks?\s*/gi, " ")
    .replace(/\s*\d+\s*chunks?\b/gi, "")
    .trim();
}

function IndexDetailsDialog({ repo, open, onOpenChange }) {
  useBackToClose(open, () => onOpenChange?.(false));
  if (!repo) return null;
  const languages = Object.entries(repo.languages || {});
  const skipSummary = Object.entries(repo.skipped_summary || {});
  const skippedFiles = repo.skipped_files || [];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="rf-sheet-overlay fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] dark:bg-black/55" />
        <DialogPrimitive.Content className="rf-dialog-pop fixed top-1/2 left-1/2 z-50 flex max-h-[80vh] w-[min(calc(100vw-2rem-env(safe-area-inset-left)-env(safe-area-inset-right)),460px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--rf-radius-dialog)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[var(--rf-shadow-float)] focus:outline-none">
          <div className="flex items-start justify-between gap-3 border-b border-[var(--rf-hairline)] px-5 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-[16px] font-semibold text-[var(--rf-text)]">
                Index details
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 break-all font-mono text-[12px] text-[var(--rf-text-muted)]">
                {repo.owner}/{repo.name}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Close index details"
              className="rf-pressable inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </DialogPrimitive.Close>
          </div>

          <div className="rf-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4 text-[14px]">
            <section className="space-y-2" aria-label="Summary">
              <h3 className="text-[12px] font-medium text-[var(--rf-text-muted)]">Summary</h3>
              <div className="flex items-center justify-between">
                <span className="text-[var(--rf-text-muted)]">Files indexed</span>
                <span className="font-medium tabular-nums text-[var(--rf-text)]">{repo.file_count}</span>
              </div>
            </section>

            {languages.length > 0 && (
              <section className="space-y-2" aria-label="Languages">
                <h3 className="text-[12px] font-medium text-[var(--rf-text-muted)]">Languages</h3>
                <div className="flex flex-wrap gap-1.5">
                  {languages.map(([lang, count]) => (
                    <span
                      key={lang}
                      className="rounded-[8px] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] px-2.5 py-1 text-[12px] tabular-nums text-[var(--rf-text)]"
                    >
                      {lang} · {count}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {(repo.skipped_count || 0) > 0 && (
              <section className="space-y-2" aria-label="Skipped files">
                <div className="flex items-center justify-between text-[12px]">
                  <h3 className="font-medium text-[var(--rf-text-muted)]">Skipped files</h3>
                  <span className="tabular-nums text-[var(--rf-text)]">{repo.skipped_count}</span>
                </div>
                {skipSummary.length > 0 && (
                  <div className="space-y-1 rounded-[8px] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] p-3 text-[12px]">
                    {skipSummary.map(([reason, count]) => (
                      <div key={reason} className="flex justify-between gap-2 text-[var(--rf-text-muted)]">
                        <span>{SKIP_REASON_LABELS[reason] || reason}</span>
                        <span className="tabular-nums text-[var(--rf-text)]">{count}</span>
                      </div>
                    ))}
                  </div>
                )}
                {skippedFiles.length > 0 && (
                  <ul className="rf-scroll max-h-40 space-y-1 overflow-y-auto rounded-[8px] border border-[var(--rf-hairline)] bg-[var(--rf-ground)] p-3 font-mono text-[12px]">
                    {skippedFiles.slice(0, 60).map((item, idx) => (
                      <li key={`${item.path}-${idx}`} className="flex items-center justify-between gap-2">
                        <span className="truncate text-[var(--rf-text)]" title={item.path}>
                          {item.path}
                        </span>
                        <span className="shrink-0 font-sans text-[var(--rf-text-muted)]">
                          {SKIP_REASON_LABELS[item.reason] || item.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {languages.length === 0 && !(repo.skipped_count > 0) && (
              <p className="text-[14px] text-[var(--rf-text-muted)]">No summary data available yet.</p>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function RepoRowMenu({ repo, ingesting, onDetails, onReindex, onRemove, open, onToggle, onClose }) {
  const menuRef = useRef(null);
  const triggerRef = useRef(null);

  useBackToClose(open, onClose);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose();
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, onClose]);

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${repo.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={cn(
          "inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] transition-opacity hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:h-8 lg:w-8",
          open ? "opacity-100" : "opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100"
        )}
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
      </button>

      <MenuPopover
        open={open}
        origin="top-right"
        className="absolute top-full right-0 z-40 mt-1 w-44"
      >
        <button
          type="button"
          role="menuitem"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            onDetails();
          }}
          className="rf-pressable flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] px-2.5 text-[13px] font-medium text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)] lg:min-h-8"
        >
          <Info className="h-4 w-4 text-[var(--rf-text-muted)]" strokeWidth={1.8} />
          <span>Index details</span>
        </button>
        <button
          type="button"
          role="menuitem"
          disabled={ingesting}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            onReindex();
          }}
          className="rf-pressable flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] px-2.5 text-[13px] font-medium text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)] disabled:opacity-45 lg:min-h-8"
        >
          <RefreshCw className="h-4 w-4 text-[var(--rf-text-muted)]" strokeWidth={1.8} />
          <span>Re-index</span>
        </button>
        <button
          type="button"
          role="menuitem"
          disabled={ingesting}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            onRemove();
          }}
          className="rf-pressable flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] px-2.5 text-[13px] font-medium text-[var(--rf-danger-text)] hover:bg-[var(--rf-danger-bg)] disabled:opacity-45 lg:min-h-8"
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.8} />
          <span>Delete</span>
        </button>
      </MenuPopover>
    </div>
  );
}

export default function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  onIngestAndEmbed,
  onReindexRepo,
  onStopEmbed = null,
  onRemoveRepo,
  ingesting,
  stoppingRepoId = null,
  ingestStatus,
  ingestError,
  onRetryLoad = null,
  embedProgress = null,
  celebratedRepoId = null,
  onCelebrationEnd = null,
  reposLoading = false,
  section = "repos",
  onSwitchSection,
  collapsed = false,
  onToggleCollapse,
  user = null,
  usage = null,
  onSignOut,
  isDark = false,
  onToggleTheme,
  onClose,
}) {
  const [urlOpen, setUrlOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [menuRepoId, setMenuRepoId] = useState(null);
  const [detailsRepo, setDetailsRepo] = useState(null);
  const [confirmRemoveRepo, setConfirmRemoveRepo] = useState(null);
  const [confirmReindexRepo, setConfirmReindexRepo] = useState(null);
  const urlInputRef = useRef(null);
  const urlInputId = useId();
  const showReposSkeleton = useDelayedVisible(reposLoading, 300);

  useBackToClose(urlOpen, () => {
    setUrlOpen(false);
    setUrl("");
  });

  useEffect(() => {
    if (urlOpen) requestAnimationFrame(() => urlInputRef.current?.focus());
  }, [urlOpen]);

  const progressPct = ingesting
    ? getPercent(embedProgress?.done || 0, embedProgress?.total || 0, ingestStatus || "")
    : null;

  async function handleSubmit(event) {
    event.preventDefault();
    const normalized = normalizeRepoUrl(url);
    if (!normalized || ingesting) return;
    const ok = await onIngestAndEmbed(normalized);
    if (ok) {
      setUrl("");
      setUrlOpen(false);
    }
  }

  // Collapsed 56px desktop rail
  if (collapsed && !onClose) {
    return (
      <aside
        className="flex h-full w-full flex-col items-center justify-between bg-[var(--rf-sidebar)] pb-2.5 text-[var(--rf-text)]"
        aria-label="Repositories"
      >
        <div className="flex flex-col items-center gap-2">
          {/* Exact same (x=12px, y=8px, 32x32) slot as expanded header */}
          <div className="flex h-12 w-full items-center justify-center">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            >
              <PanelLeft className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onToggleCollapse?.();
              onSwitchSection?.("repos");
              setUrlOpen(true);
            }}
            aria-label="New repo"
            title="New repo"
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)]"
          >
            <Plus className="h-4.5 w-4.5" strokeWidth={1.9} />
          </button>

          <div className="my-1 h-px w-6 bg-[var(--rf-hairline)]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onSwitchSection?.("repos")}
            aria-label="Repos"
            aria-pressed={section === "repos"}
            title="Repos"
            className={cn(
              "inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[8px]",
              section === "repos"
                ? "bg-[var(--rf-selected)] text-[var(--rf-text)] dark:bg-[var(--rf-surface-hover)] dark:ring-1 dark:ring-inset dark:ring-[var(--rf-hairline-strong)]"
                : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            )}
          >
            <FolderGit2 className="h-4.5 w-4.5" strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={() => onSwitchSection?.("documents")}
            aria-label="Documents"
            aria-pressed={section === "documents"}
            title="Documents"
            className={cn(
              "inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[8px]",
              section === "documents"
                ? "bg-[var(--rf-selected)] text-[var(--rf-text)] dark:bg-[var(--rf-surface-hover)] dark:ring-1 dark:ring-inset dark:ring-[var(--rf-hairline-strong)]"
                : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            )}
          >
            <FileText className="h-4.5 w-4.5" strokeWidth={1.8} />
          </button>
        </div>

        <UserMenu
          user={user}
          usage={usage}
          onSignOut={onSignOut}
          isDark={isDark}
          onToggleTheme={onToggleTheme}
          collapsed
        />
      </aside>
    );
  }

  return (
    <aside
      className="flex h-full min-w-0 flex-col bg-[var(--rf-sidebar)] text-[var(--rf-text)]"
      aria-label="Repositories"
    >
      {/* Top: Collapse button fixed at left (x=12px, y=8px, 32x32) + App name */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-2">
          {!onClose && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            >
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--rf-text)]">
            RepoFetch
          </span>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close sidebar">
            <X className="h-4 w-4" strokeWidth={1.8} />
          </Button>
        )}
      </header>

      {/* Primary action: New repo */}
      <div className="space-y-2 px-3 pb-2.5">
        <div>
          <button
            type="button"
            onClick={() => setUrlOpen((v) => !v)}
            data-index-repo-btn="true"
            disabled={ingesting}
            aria-expanded={urlOpen}
            className="rf-pressable rf-keycap flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline)] bg-[var(--rf-surface)] px-3 text-[14px] font-medium text-[var(--rf-text)] hover:border-[var(--rf-hairline-strong)] hover:bg-[var(--rf-surface-hover)] disabled:opacity-50 lg:min-h-9"
          >
            <Plus className="h-4 w-4 shrink-0 text-[var(--rf-text-muted)]" strokeWidth={1.9} aria-hidden="true" />
            <span>New repo</span>
          </button>

          <div className="rf-disclosure" data-open={urlOpen ? "true" : "false"} aria-hidden={!urlOpen}>
            <div className="rf-disclosure-inner">
              <form onSubmit={handleSubmit} className="space-y-1.5 pt-2">
                <label htmlFor={urlInputId} className="sr-only">
                  Public GitHub repository URL
                </label>
                <Input
                  ref={urlInputRef}
                  id={urlInputId}
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="github.com/owner/repo"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={ingesting || !urlOpen}
                  tabIndex={urlOpen ? 0 : -1}
                  required
                  className="font-mono text-[12px]"
                />
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    tabIndex={urlOpen ? 0 : -1}
                    onClick={() => {
                      setUrlOpen(false);
                      setUrl("");
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    loading={ingesting}
                    tabIndex={urlOpen ? 0 : -1}
                    disabled={ingesting || !url.trim()}
                  >
                    Add
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>

        {/* Two-option Repos / Documents switch (recessed Instrument track) */}
        {onSwitchSection && (
          <div
            role="tablist"
            aria-label="Workspace"
            className="grid grid-cols-2 gap-1 rounded-[var(--rf-radius-btn)] bg-[color-mix(in_srgb,var(--rf-text)_6%,transparent)] p-[3px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === "repos"}
              onClick={() => onSwitchSection("repos")}
              className={cn(
                "rf-pressable min-h-11 cursor-pointer rounded-[7px] text-[13px] font-medium lg:min-h-8",
                section === "repos"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-inset ring-[var(--rf-hairline)] dark:bg-[var(--rf-surface-hover)]"
                  : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
              )}
            >
              Repos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === "documents"}
              onClick={() => onSwitchSection("documents")}
              className={cn(
                "rf-pressable min-h-11 cursor-pointer rounded-[7px] text-[13px] font-medium lg:min-h-8",
                section === "documents"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-inset ring-[var(--rf-hairline)] dark:bg-[var(--rf-surface-hover)]"
                  : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
              )}
            >
              Documents
            </button>
          </div>
        )}
      </div>

      {/* Live indexing progress / cooling down / daily limit / errors */}
      {ingesting && (
        <div
          data-state={embedProgress?.status || "cloning"}
          className="rf-fade-enter mx-3 mb-2 space-y-2 rounded-[var(--rf-radius-btn)] border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] p-2.5 text-[12px]"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-2 font-medium text-[var(--rf-text)]">
            <span className="flex items-center gap-1.5 truncate">
              {embedProgress?.status === "cooling_down" ? (
                <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--rf-warning)]" strokeWidth={2} />
              ) : (
                <Spinner size={13} label="Indexing" />
              )}
              {embedProgress?.status === "cooling_down"
                ? `Cooling down${embedProgress.cooldownSeconds > 0 ? ` (${embedProgress.cooldownSeconds}s)` : ""}`
                : embedProgress?.status === "embedding" || embedProgress?.total > 0 || ingestStatus?.includes("Step 2/2")
                ? "Indexing"
                : "Cloning"}
            </span>
            {progressPct != null && (
              <span className="shrink-0 tabular-nums text-[var(--rf-text-muted)]">
                {progressPct}%
              </span>
            )}
          </div>
          <Progress value={progressPct ?? undefined} aria-label="Indexing progress" />
          {onStopEmbed && embedProgress?.repoId && (
            <button
              type="button"
              disabled={stoppingRepoId === embedProgress.repoId}
              onClick={() => onStopEmbed(embedProgress.repoId)}
              className="rf-pressable flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[var(--rf-radius-row)] border border-[var(--rf-hairline-strong)] bg-transparent text-[12px] font-medium text-[var(--rf-danger-text)] hover:border-[var(--rf-danger)] hover:bg-[var(--rf-danger-bg)] disabled:opacity-50 lg:min-h-8"
            >
              <Square className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
              <span>{stoppingRepoId === embedProgress.repoId ? "Stopping..." : "Stop indexing"}</span>
            </button>
          )}
        </div>
      )}

      {!ingesting && embedProgress?.status === "daily_limit" && (
        <div
          className="mx-3 mb-2 space-y-1 rounded-[8px] bg-[var(--rf-warning-bg)] p-2.5 text-[12px] leading-snug text-[var(--rf-warning-text)]"
          role="alert"
        >
          <div className="flex items-center justify-between gap-2 font-medium">
            <span>Daily limit reached</span>
            {embedProgress.total > 0 && (
              <span className="tabular-nums">
                {getPercent(embedProgress.done, embedProgress.total)}%
              </span>
            )}
          </div>
          <p>Resets at {formatResetTime(embedProgress.resetAt)}. Click Re-index after reset.</p>
        </div>
      )}

      {!ingesting && embedProgress?.status !== "daily_limit" && ingestStatus && (
        <div
          data-state={/^(ready|added|re-indexed)|\bready\b/i.test(ingestStatus) ? "success" : "idle"}
          className="rf-fade-enter mx-3 mb-2 flex items-start gap-1.5 rounded-[8px] bg-[var(--rf-surface)] px-2.5 py-2 text-[12px] leading-snug text-[var(--rf-text-muted)]"
          role="status"
          aria-live="polite"
        >
          {/^(ready|added|re-indexed)|\bready\b/i.test(ingestStatus) && (
            <Check
              className="rf-icon-swap mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-success)]"
              strokeWidth={2.2}
              aria-hidden="true"
            />
          )}
          <span className="min-w-0 break-words">{stripChunkCounts(ingestStatus)}</span>
        </div>
      )}

      {ingestError && (
        <div
          key={ingestError}
          data-state="error"
          className="rf-error-shake mx-3 mb-2 space-y-2 rounded-[8px] bg-[var(--rf-danger-bg)] p-2.5 text-[12px] leading-snug text-[var(--rf-danger-text)]"
          role="alert"
        >
          <div className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} />
            <span className="break-words">{ingestError}</span>
          </div>
          {onRetryLoad && (
            <Button variant="outline" size="sm" onClick={onRetryLoad} className="w-full">
              Retry
            </Button>
          )}
        </div>
      )}

      {/* Repository List */}
      <nav className="rf-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="Indexed repositories">
        {reposLoading ? (
          showReposSkeleton ? (
            <div className="rf-fade-enter space-y-1 px-1" role="status" aria-label="Loading repositories">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-11 w-full rounded-[var(--rf-radius-row)] lg:h-9" />
              ))}
            </div>
          ) : null
        ) : repos.length === 0 ? (
          <p className="px-3 py-6 text-center text-[13px] text-[var(--rf-text-muted)]">
            No repositories yet. Add a public GitHub URL to begin.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {repos.map((repo) => {
              const isSelected = repo.repo_id === selectedRepoId;
              const stalled = isRepoStalled(repo);
              const trackedInTopCard = ingesting && embedProgress?.repoId === repo.repo_id;
              const isActiveJob = ["embedding", "cooling_down", "cloning", "parsing"].includes(repo.index_status) && !stalled;
              const canResume = stalled || ["paused", "stopped", "failed"].includes(repo.index_status);
              const pct =
                repo.embed_total > 0 ? Math.min(100, Math.round(((repo.embed_done || 0) / repo.embed_total) * 100)) : 0;

              let attentionLine = null;
              let attentionTone = "text-[var(--rf-text-muted)]";
              if (trackedInTopCard) {
                // Status and Stop button already shown in the live card directly above; avoid duplicate noise.
                attentionLine = null;
              } else if (stalled) {
                attentionLine = `Stalled · ${pct}%`;
                attentionTone = "text-[var(--rf-danger-text)]";
              } else if (repo.index_status === "embedding" || repo.index_status === "parsing" || repo.index_status === "cloning") {
                attentionLine = `Indexing ${pct}%`;
              } else if (repo.index_status === "cooling_down") {
                attentionLine = `Cooling down · ${pct}%`;
                attentionTone = "text-[var(--rf-warning-text)]";
              } else if (repo.index_status === "daily_limit") {
                attentionLine = `Daily limit · ${pct}%`;
                attentionTone = "text-[var(--rf-warning-text)]";
              } else if (repo.index_status === "stopped") {
                attentionLine = `Stopped · ${pct}%`;
                attentionTone = "text-[var(--rf-warning-text)]";
              } else if (repo.index_status === "paused" || repo.index_status === "failed") {
                attentionLine = `Paused · ${pct}%`;
                attentionTone = "text-[var(--rf-danger-text)]";
              }

              const isCelebrating = celebratedRepoId === repo.repo_id;
              const rowState = isSelected
                ? "selected"
                : isActiveJob
                ? "loading"
                : canResume
                ? "paused"
                : "idle";

              return (
                <ViewTransition
                  key={repo.repo_id}
                  default="none"
                  enter="rf-list-enter"
                  exit="rf-list-exit"
                  update="rf-list-move"
                >
                  <li
                    data-state={rowState}
                    onAnimationEnd={(e) => {
                      if (isCelebrating && e.target === e.currentTarget) {
                        onCelebrationEnd?.();
                      }
                    }}
                    className={cn(
                      "group flex items-center gap-0.5 rounded-[var(--rf-radius-row)] pr-0.5 transition-colors",
                      isCelebrating && "rf-first-index-celebrate",
                      isSelected
                        ? "bg-[var(--rf-selected)] text-[var(--rf-on-selected)] shadow-[var(--rf-shadow-row-active)]"
                        : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
                    )}
                  >
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectRepo(repo.repo_id)}
                    title={`${repo.owner}/${repo.name}`}
                    className={cn(
                      "rf-pressable flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[var(--rf-radius-row)] px-2 text-left text-[14px]",
                      attentionLine ? "min-h-11 py-1.5" : "h-11 lg:h-9"
                    )}
                  >
                    <GitHubMark className="h-4 w-4 shrink-0 text-[var(--rf-text)]" />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate leading-tight", isSelected ? "font-medium" : "font-normal")}>
                        {repo.name}
                      </span>
                      {attentionLine && (
                        <span className={cn("block truncate text-[12px] leading-tight tabular-nums", attentionTone)}>
                          {attentionLine}
                        </span>
                      )}
                    </span>
                  </button>

                  {canResume && onReindexRepo && (
                    <button
                      type="button"
                      disabled={ingesting}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmReindexRepo(repo);
                      }}
                      title={`Resume ${repo.name}`}
                      aria-label={`Resume ${repo.name}`}
                      className="rf-pressable inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rf-radius-row)] text-[var(--rf-primary)] hover:bg-[var(--rf-surface-hover)] disabled:opacity-40 lg:h-8 lg:w-8"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  )}

                  {onStopEmbed && isActiveJob && !trackedInTopCard && (
                    <button
                      type="button"
                      disabled={stoppingRepoId === repo.repo_id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onStopEmbed(repo.repo_id);
                      }}
                      title={`Stop indexing ${repo.name}`}
                      aria-label={`Stop indexing ${repo.name}`}
                      className="rf-pressable inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--rf-radius-row)] text-[var(--rf-danger-text)] hover:bg-[var(--rf-danger-bg)] disabled:opacity-40 lg:h-8 lg:w-8"
                    >
                      <Square className="h-3 w-3 fill-current" strokeWidth={2} />
                    </button>
                  )}

                  <RepoRowMenu
                    repo={repo}
                    ingesting={ingesting}
                    open={menuRepoId === repo.repo_id}
                    onToggle={() => setMenuRepoId((id) => (id === repo.repo_id ? null : repo.repo_id))}
                    onClose={() => setMenuRepoId(null)}
                    onDetails={() => setDetailsRepo(repo)}
                    onReindex={() => setConfirmReindexRepo(repo)}
                    onRemove={() => setConfirmRemoveRepo(repo)}
                  />
                  </li>
                </ViewTransition>
              );
            })}
          </ul>
        )}
      </nav>

      {/* User Menu pinned at bottom */}
      <UserMenu
        user={user}
        usage={usage}
        onSignOut={onSignOut}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
      />

      <IndexDetailsDialog
        repo={detailsRepo}
        open={Boolean(detailsRepo)}
        onOpenChange={(open) => !open && setDetailsRepo(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmRemoveRepo)}
        onOpenChange={(open) => !open && setConfirmRemoveRepo(null)}
        title={`Delete ${confirmRemoveRepo?.name || "repository"}?`}
        description="This removes the repository from your list and permanently deletes your chat history for it."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          if (confirmRemoveRepo) onRemoveRepo?.(confirmRemoveRepo.repo_id);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmReindexRepo)}
        onOpenChange={(open) => !open && setConfirmReindexRepo(null)}
        title={`Re-index ${confirmReindexRepo?.name || "repository"}?`}
        description="This re-clones the repository, updates changed files, and uses 1 daily repo quota. Unchanged citations stay intact."
        confirmLabel="Re-index"
        cancelLabel="Cancel"
        onConfirm={() => {
          if (confirmReindexRepo) onReindexRepo?.(confirmReindexRepo.repo_id);
        }}
      />
    </aside>
  );
}
