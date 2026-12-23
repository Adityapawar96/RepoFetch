import { useState } from "react";
import { ChevronUp, LogOut } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export default function UserMenu({ user, usage, onSignOut }) {
  const [open, setOpen] = useState(false);

  if (!user) return null;

  const displayName = user.name || user.email?.split("@")[0] || "User";
  const initial = displayName.charAt(0).toUpperCase();
  const reposUsed = usage?.repos_added ?? 0;
  const reposLimit = usage?.repos_limit ?? 5;
  const qUsed = usage?.questions_asked ?? 0;
  const qLimit = usage?.questions_limit ?? 30;

  return (
    <div className="relative shrink-0 border-t border-[#23272F] bg-[#0C0D10] p-2.5">
      {open && (
        <div className="absolute right-2.5 bottom-full left-2.5 z-30 mb-1.5 space-y-2.5 rounded border border-[#333944] bg-[#15181C] p-3 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.85)]">
          <div className="border-b border-[#23272F] pb-2">
            <div className="truncate font-mono text-[12px] font-semibold text-[#ECEFF4]">
              {displayName}
            </div>
            {user.email && (
              <div className="truncate font-mono text-[10.5px] text-[#8B94A3]">
                {user.email}
              </div>
            )}
          </div>

          <div className="space-y-2 font-mono text-[10.5px]">
            <div>
              <div className="mb-1 flex justify-between text-[#A4ACB9]">
                <span>Repos today</span>
                <span className="tabular-nums text-[#ECEFF4]">
                  {reposUsed}/{reposLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (reposUsed / reposLimit) * 100)} />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[#A4ACB9]">
                <span>Questions today</span>
                <span className="tabular-nums text-[#ECEFF4]">
                  {qUsed}/{qLimit}
                </span>
              </div>
              <Progress value={Math.min(100, (qUsed / qLimit) * 100)} />
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center justify-center gap-1.5 rounded border border-[#23272F] bg-[#101215] py-1.5 font-mono text-[11px] font-medium text-[#FCA5A5] transition-colors duration-100 cursor-pointer hover:border-[#EF4444]/40 hover:bg-[#EF4444]/10"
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
        className="flex w-full items-center justify-between gap-2 rounded border border-transparent px-2 py-1.5 text-left transition-colors duration-100 cursor-pointer hover:border-[#23272F] hover:bg-[#15181C]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#10B981]/35 bg-[rgba(16,185,129,0.12)] font-mono text-[11px] font-semibold text-[#10B981]">
            {initial}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-mono text-[12px] font-medium text-[#ECEFF4]">
              {displayName}
            </span>
            <span className="block truncate font-mono text-[10px] tabular-nums text-[#8B94A3]">
              {qUsed}/{qLimit} Q · {reposUsed}/{reposLimit} repos
            </span>
          </span>
        </span>
        <ChevronUp
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[#8B94A3] transition-transform duration-150",
            !open && "rotate-180"
          )}
          strokeWidth={1.8}
        />
      </button>
    </div>
  );
}
