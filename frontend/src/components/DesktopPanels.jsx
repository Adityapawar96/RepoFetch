import { Fragment, useMemo } from "react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";

/**
 * Calm single-sidebar desktop layout:
 * - Slim collapsible sidebar (260px default, resizable 220-320px, or 56px collapsed rail)
 * - Quiet full-height chat area
 * - Optional right code/document viewer (stays closed until opened)
 */
export default function DesktopPanels({
  sidebarCollapsed = false,
  showViewer = false,
  section = "repos",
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
    id: `rf-minimal-${section}-${layoutIds.join("-")}`,
    panelIds: layoutIds,
    storage: localStorage,
  });

  if (sidebarCollapsed) {
    return (
      <div className="flex h-full min-h-0 w-full bg-[var(--rf-ground)]">
        <div className="h-full w-[56px] shrink-0 border-r border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]">
          {sidebar}
        </div>
        <Group
          key={`collapsed-${section}-${showViewer}`}
          className="min-h-0 min-w-0 flex-1"
          defaultLayout={defaultLayout}
          onLayoutChanged={onLayoutChanged}
        >
          <Panel id="chat" defaultSize={showViewer ? "58%" : "100%"} minSize="380px">
            <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1">{chat}</div>
          </Panel>
          {showViewer && (
            <Fragment>
              <Separator className="rf-separator" title="Drag to resize viewer" />
              <Panel id="viewer" defaultSize="42%" minSize="320px">
                <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1">{viewer}</div>
              </Panel>
            </Fragment>
          )}
        </Group>
      </div>
    );
  }

  return (
    <Group
      key={`expanded-${section}-${showViewer}`}
      className="h-full min-h-0 w-full bg-[var(--rf-ground)]"
      defaultLayout={defaultLayout}
      onLayoutChanged={onLayoutChanged}
    >
      <Panel id="sidebar" defaultSize="260px" minSize="220px" maxSize="320px">
        <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1 border-r border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]">
          {sidebar}
        </div>
      </Panel>
      <Separator className="rf-separator" title="Drag to resize sidebar" />
      <Panel id="chat" defaultSize={showViewer ? "52%" : "82%"} minSize="360px">
        <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1">{chat}</div>
      </Panel>
      {showViewer && (
        <Fragment>
          <Separator className="rf-separator" title="Drag to resize viewer" />
          <Panel id="viewer" defaultSize="38%" minSize="320px">
            <div className="grid h-full min-h-0 grid-cols-1 grid-rows-1">{viewer}</div>
          </Panel>
        </Fragment>
      )}
    </Group>
  );
}
