import { useEffect, useRef, useState } from "react";
import { LogOut, Moon, MoreHorizontal, Sun } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { useBackToClose } from "@/lib/useBackToClose";
import { cn } from "@/lib/utils";

/**
 * Quiet user menu pinned to the bottom of the sidebar (both desktop and mobile).
 * Holds theme toggle, daily usage quota, and confirmed sign-out.
 */
export default function UserMenu({
  user,
  usage,
  onSignOut,
  isDark = false,
  onToggleTheme,
  collapsed = false,
}) {
  const [open, setOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useBackToClose(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  if (!user) return null;

  const displayName = user.name || user.email?.split("@")[0] || "User";
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;
  const initial = firstName.charAt(0).toUpperCase();
  const reposUsed = usage?.repos_added ?? 0;
  const reposLimit = usage?.repos_limit ?? 5;
  const qUsed = usage?.questions_asked ?? 0;
  const qLimit = usage?.questions_limit ?? 30;

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative shrink-0 border-t border-[var(--rf-hairline)] p-2",
        collapsed && "flex justify-center"
      )}
    >
      {open && (
        <div
          role="menu"
          className={cn(
            "rf-dialog-pop absolute bottom-full z-50 mb-2 w-64 space-y-3 rounded-[16px] border border-[var(--rf-hairline)] bg-[var(--rf-surface)] p-4 text-[var(--rf-text)] shadow-[var(--rf-shadow-float)]",
            collapsed ? "left-0" : "right-2 left-2 w-auto min-w-[232px]"
          )}
        >
          <div className="border-b border-[var(--rf-hairline)] pb-2.5">
            <div className="truncate text-[14px] font-semibold text-[var(--rf-text)]">
              {displayName}
            </div>
            {user.email && (
              <div className="mt-0.5 truncate text-[12px] text-[var(--rf-text-muted)]">
                {user.email}
              </div>
            )}
          </div>

          <div className="space-y-2.5 text-[12px]">
            <div>
              <div className="mb-1 flex justify-between text-[var(--rf-text-muted)]">
                <span>Repos today</span>
                <span className="font-medium tabular-nums text-[var(--rf-text)]">
                  {reposUsed}/{reposLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (reposUsed / reposLimit) * 100)} />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[var(--rf-text-muted)]">
                <span>Questions today</span>
                <span className="font-medium tabular-nums text-[var(--rf-text)]">
                  {qUsed}/{qLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (qUsed / qLimit) * 100)} />
            </div>
          </div>

          <div className="space-y-1 border-t border-[var(--rf-hairline)] pt-2">
            {onToggleTheme && (
              <button
                type="button"
                role="menuitem"
                onClick={() => onToggleTheme()}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 text-[13px] font-medium text-[var(--rf-text)] transition-colors hover:bg-[var(--rf-surface-hover)] lg:min-h-9"
              >
                <span className="flex items-center gap-2">
                  {isDark ? (
                    <Sun className="h-4 w-4 text-[var(--rf-text-muted)]" strokeWidth={1.8} />
                  ) : (
                    <Moon className="h-4 w-4 text-[var(--rf-text-muted)]" strokeWidth={1.8} />
                  )}
                  <span>{isDark ? "Light theme" : "Dark theme"}</span>
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setConfirmSignOut(true);
              }}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-[13px] font-medium text-[var(--rf-danger-text)] transition-colors hover:bg-[var(--rf-danger-bg)] lg:min-h-9"
            >
              <LogOut className="h-4 w-4" strokeWidth={1.8} />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}

      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        title={`${displayName} menu`}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex cursor-pointer items-center rounded-[8px] text-left transition-colors hover:bg-[var(--rf-surface-hover)]",
          collapsed
            ? "h-10 w-10 justify-center"
            : "min-h-11 w-full justify-between gap-2.5 px-2 py-1.5 lg:min-h-10"
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--rf-selected)] text-[12px] font-semibold text-[var(--rf-text)]"
          >
            {initial}
          </span>
          {!collapsed && (
            <span className="truncate text-[14px] font-medium text-[var(--rf-text)]">
              {firstName}
            </span>
          )}
        </span>
        {!collapsed && (
          <MoreHorizontal className="h-4 w-4 shrink-0 text-[var(--rf-text-muted)]" strokeWidth={1.8} aria-hidden="true" />
        )}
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
