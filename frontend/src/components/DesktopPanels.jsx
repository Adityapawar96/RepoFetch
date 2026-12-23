import { Fragment } from "react";
import { Code2, FileText, FolderGit2, MessageSquare, PanelLeft } from "lucide-react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";

const REPO_PANELS = [
  { id: "sidebar", label: "Repositories", Icon: PanelLeft, size: "11%", min: "110px" },
  { id: "chat", label: "Chat", Icon: MessageSquare, size: "54%", min: "360px" },
  { id: "code", label: "Code", Icon: Code2, size: "35%", min: "320px" },
];

const DOC_PANELS = [
  { id: "sidebar", label: "Documents", Icon: PanelLeft, size: "20%", min: "220px" },
  { id: "chat", label: "Chat", Icon: MessageSquare, size: "42%", min: "340px" },
  { id: "code", label: "Page viewer", Icon: Code2, size: "38%", min: "340px" },
];

export default function DesktopPanels({
  show,
  onToggle,
  section = "repos",
  onSwitchSection = null,
  ...content
}) {
  const panels = section === "documents" ? DOC_PANELS : REPO_PANELS;
  const visible = panels.filter((p) => show[p.id]);
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: section === "documents" ? "rf-layout-docs-v1" : "rf-layout-v2",
    panelIds: visible.map((p) => p.id),
    storage: localStorage,
  });

  return (
    <div className="flex h-full">
      <nav
        aria-label="Workspace sections and panels"
        className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] pt-3"
      >
        {onSwitchSection && (
          <>
            <button
              type="button"
              onClick={() => onSwitchSection("repos")}
              aria-pressed={section === "repos"}
              aria-label="Repositories section"
              title="Repositories"
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-md transition-colors ${
                section === "repos"
                  ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                  : "text-[var(--rf-text-subtle)] hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)]"
              }`}
            >
              <FolderGit2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSwitchSection("documents")}
              aria-pressed={section === "documents"}
              aria-label="Documents section"
              title="Documents"
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-md transition-colors ${
                section === "documents"
                  ? "bg-[var(--rf-primary)] text-[var(--rf-on-primary)]"
                  : "text-[var(--rf-text-subtle)] hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)]"
              }`}
            >
              <FileText className="h-4 w-4" />
            </button>
            <span className="my-1 h-px w-6 bg-[var(--rf-hairline-strong)]" aria-hidden="true" />
          </>
        )}

        {panels.map(({ id, label, Icon }, i) => (
          <button
            key={id}
            type="button"
            onClick={() => onToggle(id)}
            aria-pressed={show[id]}
            aria-label={`${show[id] ? "Hide" : "Show"} ${label}`}
            title={`${show[id] ? "Hide" : "Show"} ${label} (Alt+${i + 1})`}
            className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-md transition-colors ${
              show[id]
                ? "bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]"
                : "text-[var(--rf-text-subtle)] hover:bg-[var(--rf-surface-elevated)] hover:text-[var(--rf-text)]"
            }`}
          >
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </nav>
      <Group
        key={visible.map((p) => p.id).join("-")}
        className="min-w-0 flex-1"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
      >
        {visible.map((p, i) => (
          <Fragment key={p.id}>
            {i > 0 && (
              <Separator className="w-1 bg-[var(--rf-hairline)] transition-colors hover:bg-[var(--rf-primary)] focus-visible:bg-[var(--rf-primary)] focus-visible:outline-none data-[separator=active]:bg-[var(--rf-primary)]" />
            )}
            <Panel id={p.id} defaultSize={p.size} minSize={p.min}>
              <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1">{content[p.id]}</div>
            </Panel>
          </Fragment>
        ))}
      </Group>
    </div>
  );
}
