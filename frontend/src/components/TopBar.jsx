import { useEffect, useRef, useState } from "react";
import { LogOut, Moon, PanelLeft, PanelLeftClose, Search, Sun, Terminal } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/**
 * 48px M3 Expressive desktop top bar:
 * - Left: rail toggle + RepoFetch brand mark
 * - Center: search pill (max 420px) opening Ctrl/Cmd+K overlay
 * - Right: theme toggle + compact user menu popover
 */
export default function TopBar({
  railExpanded = false,
  onToggleRail,
  onOpenSearch,
  isDark = false,
  onToggleTheme,
  user = null,
  usage = null,
  onSignOut,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const displayName = user?.name || user?.email?.split("@")[0] || "User";
  const initial = displayName.charAt(0).toUpperCase();
  const reposUsed = usage?.repos_added ?? 0;
  const reposLimit = usage?.repos_limit ?? 5;
  const qUsed = usage?.questions_asked ?? 0;
  const qLimit = usage?.questions_limit ?? 30;
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-4 bg-[var(--rf-ground)] px-3 select-none">
      {/* Left: Rail toggle + RepoFetch brand */}
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        {onToggleRail && (
          <button
            type="button"
            onClick={onToggleRail}
            aria-label={railExpanded ? "Collapse navigation rail" : "Expand navigation rail"}
            aria-expanded={railExpanded}
            title={railExpanded ? "Collapse rail" : "Expand rail"}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--rf-text-muted)] transition-[background-color,color,border-radius,transform] duration-150 ease-[var(--rf-ease-spring)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] active:scale-95 active:rounded-[12px]"
          >
            {railExpanded ? (
              <PanelLeftClose className="h-[18px] w-[18px]" strokeWidth={1.9} />
            ) : (
              <PanelLeft className="h-[18px] w-[18px]" strokeWidth={1.9} />
            )}
          </button>
        )}
        <div className="flex items-center gap-2 pr-1">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-[var(--rf-selected)] text-[var(--rf-on-selected)]">
            <Terminal className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
          </span>
          <span className="text-[15px] font-bold tracking-tight text-[var(--rf-text)]">
            RepoFetch
          </span>
        </div>
      </div>

      {/* Center: Search pill (max 420px) */}
      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search loaded repositories and documents"
        className="flex h-9 w-full max-w-[420px] min-w-0 cursor-pointer items-center gap-2.5 rounded-full bg-[var(--rf-surface-elevated)] px-4 text-left text-[13px] text-[var(--rf-text-muted)] transition-[background-color,color,transform] duration-150 ease-[var(--rf-ease-spring)] hover:bg-[var(--rf-surface-hover)] active:scale-[0.99]"
      >
        <Search className="h-4 w-4 shrink-0 text-[var(--rf-text-muted)]" strokeWidth={1.9} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Search repos &amp; documents...</span>
        <kbd className="hidden shrink-0 rounded-full bg-[var(--rf-surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--rf-text-muted)] sm:inline">
          {isMac ? "⌘K" : "Ctrl+K"}
        </kbd>
      </button>

      {/* Right: Theme toggle + User menu */}
      <div className="flex shrink-0 items-center gap-1.5">
        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? "Switch to light theme" : "Switch to dark theme"}
            aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--rf-text-muted)] transition-[background-color,color,border-radius,transform] duration-150 ease-[var(--rf-ease-spring)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] active:scale-95 active:rounded-[12px]"
          >
            {isDark ? (
              <Sun className="h-[18px] w-[18px]" strokeWidth={1.9} />
            ) : (
              <Moon className="h-[18px] w-[18px]" strokeWidth={1.9} />
            )}
          </button>
        )}

        {user && (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-label={`Account menu for ${displayName}`}
              className={cn(
                "flex h-9 cursor-pointer items-center gap-2 rounded-full pl-1 pr-3 text-[13px] font-medium transition-[background-color,color,transform] duration-150 ease-[var(--rf-ease-spring)] active:scale-95",
                menuOpen
                  ? "bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
                  : "bg-[var(--rf-surface-elevated)] text-[var(--rf-text)] hover:bg-[var(--rf-surface-hover)]"
              )}
            >
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--rf-primary)] text-xs font-bold text-[var(--rf-on-primary)]">
                {initial}
              </span>
              <span className="hidden max-w-[120px] truncate xl:inline">{displayName}</span>
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="rf-dialog-pop absolute top-full right-0 z-50 mt-2 w-72 space-y-3 rounded-[28px] bg-[var(--rf-surface-elevated)] p-5 text-[var(--rf-text)] shadow-[var(--rf-shadow-float)]"
              >
                <div className="border-b border-[var(--rf-hairline)] pb-3">
                  <div className="truncate text-[14px] font-bold text-[var(--rf-text)]">
                    {displayName}
                  </div>
                  {user.email && (
                    <div className="mt-0.5 truncate text-xs text-[var(--rf-text-muted)]">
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
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmSignOut(true);
                  }}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--rf-danger-bg)] text-[13px] font-semibold text-[var(--rf-danger-text)] transition-[opacity,border-radius,transform] duration-150 hover:opacity-90 active:scale-[0.98] active:rounded-[14px]"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.9} />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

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
    </header>
  );
}
