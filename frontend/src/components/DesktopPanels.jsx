import { Fragment } from "react";
import { Code2, MessageSquare, PanelLeft } from "lucide-react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";

const PANELS = [
  { id: "sidebar", label: "Repositories", Icon: PanelLeft, size: "11%", min: "110px" },
  { id: "chat", label: "Chat", Icon: MessageSquare, size: "54%", min: "360px" },
  { id: "code", label: "Code", Icon: Code2, size: "35%", min: "320px" },
];

export default function DesktopPanels({ show, onToggle, ...content }) {
  const visible = PANELS.filter((p) => show[p.id]);
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "rf-layout-v2",
    panelIds: visible.map((p) => p.id),
    storage: localStorage,
  });

  return (
    <div className="flex h-full">
      <nav
        aria-label="Panels"
        className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] pt-3"
      >
        {PANELS.map(({ id, label, Icon }, i) => (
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
