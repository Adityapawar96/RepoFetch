import { useState } from "react";
import { ChevronUp, LogOut } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/**
 * Compact user menu shown inside mobile sidebar sheets (desktop uses TopBar account popover).
 */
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
    <div className="relative shrink-0 border-t border-[var(--rf-hairline)]/60 p-2.5 lg:hidden">
      {open && (
        <div className="rf-dialog-pop absolute right-2.5 bottom-full left-2.5 z-30 mb-2 space-y-3 rounded-[28px] bg-[var(--rf-surface-elevated)] p-5 shadow-[var(--rf-shadow-float)]">
          <div className="border-b border-[var(--rf-hairline)] pb-2.5">
            <div className="truncate text-[14px] font-bold text-[var(--rf-text)]">
              {displayName}
            </div>
            {user.email && (
              <div className="truncate text-xs text-[var(--rf-text-muted)]">
                {user.email}
              </div>
            )}
          </div>

          <div className="space-y-2.5 text-xs">
            <div>
              <div className="mb-1 flex justify-between text-[var(--rf-text-muted)]">
                <span>Repos today</span>
                <span className="font-semibold tabular-nums text-[var(--rf-text)]">
                  {reposUsed}/{reposLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (reposUsed / reposLimit) * 100)} />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[var(--rf-text-muted)]">
                <span>Questions today</span>
                <span className="font-semibold tabular-nums text-[var(--rf-text)]">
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
            className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--rf-danger-bg)] text-[13px] font-semibold text-[var(--rf-danger-text)] transition-opacity hover:opacity-90"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.9} />
            <span>Sign out</span>
          </button>
        </div>
      )}

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-2.5 rounded-full px-2.5 py-1.5 text-left transition-colors duration-150 hover:bg-[var(--rf-surface-hover)]"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--rf-primary)] text-xs font-bold text-[var(--rf-on-primary)]">
            {initial}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold text-[var(--rf-text)]">
              {displayName}
            </span>
            <span className="block truncate text-xs tabular-nums text-[var(--rf-text-muted)]">
              {qUsed}/{qLimit} Q · {reposUsed}/{reposLimit} repos
            </span>
          </span>
        </span>
        <ChevronUp
          className={cn(
            "h-4 w-4 shrink-0 text-[var(--rf-text-muted)] transition-transform duration-150",
            !open && "rotate-180"
          )}
          strokeWidth={1.9}
        />
      </button>

      <ConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        title="Sign out of RepoFetch?"
        description="You will need to sign in again to access your private repositories, documents, and chat history."
        confirmLabel="Sign out"
        cancelLabel="Cancel"
        destructive
        onConfirm={onSignOut}
      />
    </div>
  );
}
