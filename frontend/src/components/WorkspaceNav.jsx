import { useEffect, useRef } from "react";
import { FileText, FolderGit2 } from "lucide-react";
import { cn } from "@/lib/utils";

// Sidebar and DocumentSidebar swap mount on section change, so carry keyboard
// tab focus across the remount.
let pendingFocusId = null;

const ITEMS = [
  {
    id: "repos",
    label: "Repos",
    Icon: FolderGit2,
    iconColor: "text-[var(--rf-nav-repo)]",
    iconBg: "bg-[var(--rf-nav-repo-bg)]",
  },
  {
    id: "documents",
    label: "Documents",
    Icon: FileText,
    iconColor: "text-[var(--rf-nav-doc)]",
    iconBg: "bg-[var(--rf-nav-doc-bg)]",
  },
];

/**
 * Vertical workspace switcher (Repos = red, Documents = blue).
 * Shared by Sidebar and DocumentSidebar so position and sizing stay locked.
 */
export default function WorkspaceNav({ section, onSwitchSection, collapsed = false }) {
  const tabRefs = useRef([]);

  useEffect(() => {
    if (!pendingFocusId || pendingFocusId !== section) return;
    const idx = ITEMS.findIndex((item) => item.id === pendingFocusId);
    const el = tabRefs.current[idx];
    if (el && el.getClientRects().length > 0) {
      el.focus();
      pendingFocusId = null;
    }
  }, [section, collapsed]);

  if (!onSwitchSection) return null;

  function handleKeyDown(e, idx) {
    let nextIdx = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") nextIdx = (idx + 1) % ITEMS.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") nextIdx = (idx - 1 + ITEMS.length) % ITEMS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = ITEMS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextId = ITEMS[nextIdx].id;
    if (nextId === section) {
      tabRefs.current[nextIdx]?.focus();
      return;
    }
    pendingFocusId = nextId;
    onSwitchSection(nextId);
  }

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-1.5" role="tablist" aria-orientation="vertical" aria-label="Workspace">
        {ITEMS.map(({ id, label, Icon, iconColor, iconBg }, idx) => {
          const active = section === id;
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              aria-label={label}
              title={label}
              onClick={() => onSwitchSection(id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={cn(
                "rf-pressable inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[var(--rf-radius-row)] transition-colors",
                active
                  ? cn(iconBg, "shadow-[var(--rf-shadow-row-active)] ring-1 ring-inset ring-[var(--rf-hairline-strong)]")
                  : "hover:bg-[var(--rf-surface-hover)]"
              )}
            >
              <Icon className={cn("h-[18px] w-[18px]", iconColor)} strokeWidth={1.9} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-orientation="vertical"
      aria-label="Workspace"
      className="flex flex-col gap-0.5"
    >
      {ITEMS.map(({ id, label, Icon, iconColor, iconBg }, idx) => {
        const active = section === id;
        return (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-active={active ? "true" : undefined}
            onClick={() => onSwitchSection(id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "rf-pressable flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[var(--rf-radius-row)] px-2 text-left text-[14px] transition-colors lg:min-h-9",
              active
                ? "bg-[var(--rf-selected)] font-medium text-[var(--rf-on-selected)] shadow-[var(--rf-shadow-row-active)]"
                : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
            )}
          >
            <span
              className={cn(
                "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px]",
                iconBg
              )}
            >
              <Icon className={cn("h-3.5 w-3.5", iconColor)} strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
