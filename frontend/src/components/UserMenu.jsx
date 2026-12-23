import { useState } from "react";
import { ChevronUp, LogOut } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export default function UserMenu({ user, usage, onSignOut }) {
  const [open, setOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  if (!user) return null;

  const displayName = user.name || user.email?.split("@")[0] || "User";
  const initial = displayName.charAt(0).toUpperCase();
  const reposUsed = usage?.repos_added ?? 0;
  const reposLimit = usage?.repos_limit ?? 5;
  const qUsed = usage?.questions_asked ?? 0;
  const qLimit = usage?.questions_limit ?? 30;

  return (
    <div className="relative shrink-0 border-t border-[var(--rf-hairline)] bg-[var(--rf-code-gutter)] p-2.5">
      {open && (
        <div className="absolute right-2.5 bottom-full left-2.5 z-30 mb-1.5 space-y-2.5 rounded border border-[var(--rf-hairline-strong)] bg-[var(--rf-surface)] p-3 shadow-[var(--rf-shadow-card)]">
          <div className="border-b border-[var(--rf-hairline)] pb-2">
            <div className="truncate font-mono text-xs font-semibold text-[var(--rf-text)]">
              {displayName}
            </div>
            {user.email && (
              <div className="truncate font-mono text-xs text-[var(--rf-text-subtle)]">
                {user.email}
              </div>
            )}
          </div>

          <div className="space-y-2 font-mono text-xs">
            <div>
              <div className="mb-1 flex justify-between text-[var(--rf-text-muted)]">
                <span>Repos today</span>
                <span className="tabular-nums text-[var(--rf-text)]">
                  {reposUsed}/{reposLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (reposUsed / reposLimit) * 100)} />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[var(--rf-text-muted)]">
                <span>Questions today</span>
                <span className="tabular-nums text-[var(--rf-text)]">
                  {qUsed}/{qLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (qUsed / qLimit) * 100)} />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setConfirmSignOut(true);
            }}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] py-1.5 font-mono text-xs font-medium text-[var(--rf-danger-text)] transition-colors duration-100 cursor-pointer hover:border-[var(--rf-danger)]/40 hover:bg-[var(--rf-danger-bg)] lg:min-h-0"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.8} />
            <span>Sign out</span>
          </button>
        </div>
      )}

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded border border-transparent px-2 py-1.5 text-left transition-colors duration-100 cursor-pointer hover:border-[var(--rf-hairline)] hover:bg-[var(--rf-surface)] lg:min-h-0"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] font-mono text-xs font-semibold text-[var(--rf-primary)]">
            {initial}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-mono text-xs font-medium text-[var(--rf-text)]">
              {displayName}
            </span>
            <span className="block truncate font-mono text-xs tabular-nums text-[var(--rf-text-subtle)]">
              {qUsed}/{qLimit} Q · {reposUsed}/{reposLimit} repos
            </span>
          </span>
        </span>
        <ChevronUp
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[var(--rf-text-subtle)] transition-transform duration-150",
            !open && "rotate-180"
          )}
          strokeWidth={1.8}
        />
      </button>

      <ConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        title="Sign out of RepoFetch?"
        description="You will need to sign in again to access your private repositories and chat history."
        confirmLabel="Sign out"
        cancelLabel="Cancel"
        destructive
        onConfirm={onSignOut}
      />
    </div>
  );
}
