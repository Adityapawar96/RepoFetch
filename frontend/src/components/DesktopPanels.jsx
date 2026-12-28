import { Fragment, useMemo } from "react";
import { BookOpen, Code2, FileText, FolderGit2, MessageSquare, PanelLeft } from "lucide-react";
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  useGroupRef,
} from "react-resizable-panels";
import { cn } from "@/lib/utils";

const REPO_PANELS = [
  { id: "sidebar", label: "Repositories", shortLabel: "Repos", Icon: PanelLeft, size: 22, min: "220px" },
  { id: "chat", label: "Chat", shortLabel: "Chat", Icon: MessageSquare, size: 46, min: "360px" },
  { id: "code", label: "Code", shortLabel: "Code", Icon: Code2, size: 32, min: "300px" },
];

const DOC_PANELS = [
  { id: "sidebar", label: "Documents", shortLabel: "Docs", Icon: PanelLeft, size: 24, min: "220px" },
  { id: "chat", label: "Chat", shortLabel: "Chat", Icon: MessageSquare, size: 42, min: "340px" },
  { id: "code", label: "Page viewer", shortLabel: "Viewer", Icon: BookOpen, size: 34, min: "320px" },
];

function computeResetLayout(visiblePanels) {
  const total = visiblePanels.reduce((sum, p) => sum + p.size, 0) || 100;
  const out = {};
  visiblePanels.forEach((p, idx) => {
    if (idx === visiblePanels.length - 1) {
      const used = Object.values(out).reduce((s, v) => s + v, 0);
      out[p.id] = Math.max(10, +(100 - used).toFixed(2));
    } else {
      out[p.id] = +((p.size / total) * 100).toFixed(2);
    }
  });
  return out;
}

function RailItem({ expanded, active, variant = "section", label, shortLabel, title, Icon, onClick, ariaLabel }) {
  if (expanded) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={ariaLabel || label}
        title={title || label}
        className={cn(
          "flex h-12 w-full cursor-pointer items-center gap-3 rounded-full px-4 text-left text-[14px] font-medium transition-[background-color,color,transform] duration-150 ease-[var(--rf-ease-spring)] active:scale-[0.98]",
          active
            ? variant === "section"
              ? "bg-[var(--rf-selected)] font-semibold text-[var(--rf-on-selected)]"
              : "bg-[var(--rf-surface-hover)] font-semibold text-[var(--rf-primary)]"
            : "text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)]"
        )}
      >
        <Icon className="h-5 w-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
        <span className="truncate">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={ariaLabel || label}
      title={title || label}
      className="group flex w-full cursor-pointer flex-col items-center gap-1 py-1 text-center focus-visible:outline-offset-0"
    >
      <span
        className={cn(
          "inline-flex h-8 w-14 items-center justify-center rounded-full transition-[background-color,color,width,transform] duration-150 ease-[var(--rf-ease-spring)] group-active:scale-95",
          active
            ? variant === "section"
              ? "bg-[var(--rf-selected)] text-[var(--rf-on-selected)]"
              : "bg-[var(--rf-surface-hover)] text-[var(--rf-primary)]"
            : "text-[var(--rf-text-muted)] group-hover:bg-[var(--rf-surface-hover)] group-hover:text-[var(--rf-text)]"
        )}
      >
        <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
      </span>
      <span
        className={cn(
          "text-[12px] leading-tight transition-colors",
          active ? "font-semibold text-[var(--rf-text)]" : "font-medium text-[var(--rf-text-muted)]"
        )}
      >
        {shortLabel || label}
      </span>
    </button>
  );
}

export default function DesktopPanels({
  show,
  onToggle,
  section = "repos",
  onSwitchSection = null,
  railExpanded = false,
  ...content
}) {
  const panels = section === "documents" ? DOC_PANELS : REPO_PANELS;
  const visible = useMemo(() => panels.filter((p) => show[p.id]), [panels, show]);
  const groupRef = useGroupRef();
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: section === "documents" ? "rf-layout-docs-m3-v1" : "rf-layout-m3-v1",
    panelIds: visible.map((p) => p.id),
    storage: localStorage,
  });

  function handleResetLayout() {
    groupRef.current?.setLayout?.(computeResetLayout(visible));
  }

  return (
    <div className="flex min-h-0 flex-1 bg-[var(--rf-ground)] pr-2 pb-2">
      {/* M3 Expressive Navigation Rail: 96px collapsed / 220px expanded */}
      <nav
        aria-label="Workspace sections and panels"
        className={cn(
          "flex shrink-0 flex-col gap-1.5 bg-[var(--rf-ground)] pt-2 pb-3 transition-[width] duration-200 ease-[var(--rf-ease-spring)]",
          railExpanded ? "w-[220px] px-3" : "w-[96px] items-center px-2"
        )}
      >
        {onSwitchSection && (
          <div className="flex w-full flex-col gap-1.5">
            <RailItem
              expanded={railExpanded}
              active={section === "repos"}
              variant="section"
              label="Repositories"
              shortLabel="Repos"
              ariaLabel={railExpanded ? "Repositories" : "Repos — Repositories section"}
              title="Repositories"
              Icon={FolderGit2}
              onClick={() => onSwitchSection("repos")}
            />
            <RailItem
              expanded={railExpanded}
              active={section === "documents"}
              variant="section"
              label="Documents"
              shortLabel="Docs"
              ariaLabel={railExpanded ? "Documents" : "Docs — Documents section"}
              title="Documents"
              Icon={FileText}
              onClick={() => onSwitchSection("documents")}
            />
            <div
              aria-hidden="true"
              className={cn(
                "my-2 h-px bg-[var(--rf-hairline)]",
                railExpanded ? "mx-3" : "mx-auto w-8"
              )}
            />
          </div>
        )}

        <div className="flex w-full flex-col gap-1.5">
          {railExpanded && (
            <div className="px-4 pb-0.5 text-[12px] font-semibold tracking-wide text-[var(--rf-text-subtle)]">
              Panels
            </div>
          )}
          {panels.map(({ id, label, shortLabel, Icon }, i) => (
            <RailItem
              key={id}
              expanded={railExpanded}
              active={show[id]}
              variant="panel"
              label={label}
              shortLabel={shortLabel}
              ariaLabel={`${railExpanded ? label : shortLabel}: ${show[id] ? "Hide" : "Show"} panel`}
              title={`${show[id] ? "Hide" : "Show"} ${label} (Alt+${i + 1})`}
              Icon={Icon}
              onClick={() => onToggle(id)}
            />
          ))}
        </div>
      </nav>

      {/* Rounded 16px surface panes separated by 12px pill handles */}
      <Group
        key={`${section}-${visible.map((p) => p.id).join("-")}`}
        groupRef={groupRef}
        className="min-h-0 min-w-0 flex-1"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
      >
        {visible.map((p, i) => (
          <Fragment key={p.id}>
            {i > 0 && (
              <Separator
                className="rf-separator"
                title="Drag to resize · Double-click to reset widths"
                onDoubleClick={handleResetLayout}
              />
            )}
            <Panel id={p.id} defaultSize={`${p.size}%`} minSize={p.min}>
              <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1 overflow-hidden rounded-[16px] bg-[var(--rf-surface)]">
                {content[p.id]}
              </div>
            </Panel>
          </Fragment>
        ))}
      </Group>
    </div>
  );
}
