import { Fragment, useMemo } from "react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";

/**
 * Direction B (Instrument) inset tonal pane layout:
 * - Recessed rail chrome (`--rf-sidebar`) framing rounded 14px chat and viewer panes
 * - 8px transparent resize gaps with quiet vertical pill handle on hover/drag
 */
export default function DesktopPanels({
  sidebarCollapsed = false,
  showViewer = false,
  sidebar,
  chat,
  viewer,
}) {
  const layoutIds = useMemo(() => {
    if (sidebarCollapsed) {
      return showViewer ? ["chat", "viewer"] : ["chat"];
    }
    return showViewer ? ["sidebar", "chat", "viewer"] : ["sidebar", "chat"];
  }, [sidebarCollapsed, showViewer]);

  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: `rf-minimal-${layoutIds.join("-")}`,
    panelIds: layoutIds,
    storage: localStorage,
  });

  const paneShell =
    "grid h-full min-h-0 grid-cols-1 grid-rows-1 overflow-hidden rounded-[var(--rf-radius-card)] border border-[var(--rf-hairline)] bg-[var(--rf-surface)]";
  const viewerShell =
    "grid h-full min-h-0 grid-cols-1 grid-rows-1 overflow-hidden rounded-[var(--rf-radius-card)] border border-[var(--rf-hairline)] bg-[var(--rf-code)]";

  if (sidebarCollapsed) {
    return (
      <div className="flex h-full min-h-0 w-full bg-[var(--rf-sidebar)] p-2 pl-0">
        <div className="h-full w-[56px] shrink-0 bg-[var(--rf-sidebar)]">
          {sidebar}
        </div>
        <Group
          key={`collapsed-${showViewer}`}
          className="min-h-0 min-w-0 flex-1"
          defaultLayout={defaultLayout}
          onLayoutChanged={onLayoutChanged}
        >
          <Panel id="chat" defaultSize={showViewer ? "58%" : "100%"} minSize="380px">
            <div className={paneShell}>{chat}</div>
          </Panel>
          {showViewer && (
            <Fragment>
              <Separator className="rf-separator" title="Drag to resize viewer" />
              <Panel id="viewer" defaultSize="42%" minSize="320px">
                <div className={viewerShell}>{viewer}</div>
              </Panel>
            </Fragment>
          )}
        </Group>
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 w-full bg-[var(--rf-sidebar)] p-2 pl-0">
      <Group
        key={`expanded-${showViewer}`}
        className="h-full min-h-0 w-full"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
      >
        <Panel id="sidebar" defaultSize="256px" minSize="220px" maxSize="320px">
          <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1 bg-[var(--rf-sidebar)]">
            {sidebar}
          </div>
        </Panel>
        <Separator className="rf-separator" title="Drag to resize sidebar" />
        <Panel id="chat" defaultSize={showViewer ? "52%" : "82%"} minSize="360px">
          <div className={paneShell}>{chat}</div>
        </Panel>
        {showViewer && (
          <Fragment>
            <Separator className="rf-separator" title="Drag to resize viewer" />
            <Panel id="viewer" defaultSize="38%" minSize="320px">
              <div className={viewerShell}>{viewer}</div>
            </Panel>
          </Fragment>
        )}
      </Group>
    </div>
  );
}
