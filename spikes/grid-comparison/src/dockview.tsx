// SPDX-License-Identifier: AGPL-3.0-only
// Spike #8 — dockview-react 8.11 prototype.
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { DockviewReact, themeDark, type DockviewApi, type IDockviewPanelProps } from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { Harness, WIDGETS, type Preset } from "./shared";

const components = Object.fromEntries(
  Object.entries(WIDGETS).map(([id, { C }]) => [id, (_: IDockviewPanelProps) => <C />]),
);

// Map the Neutral tokens onto dockview's CSS variables.
const theme = { ...themeDark, name: "neutral", className: "dockview-theme-dark dv-neutral" };
const themeCss = `.dv-neutral {
  --dv-background-color: var(--bg-app); --dv-group-view-background-color: var(--bg-panel);
  --dv-tabs-and-actions-container-background-color: var(--bg-header);
  --dv-activegroup-visiblepanel-tab-background-color: var(--bg-panel);
  --dv-inactivegroup-visiblepanel-tab-background-color: var(--bg-panel);
  --dv-activegroup-hiddenpanel-tab-background-color: var(--bg-header);
  --dv-inactivegroup-hiddenpanel-tab-background-color: var(--bg-header);
  --dv-separator-border: var(--border); --dv-paneview-header-border-color: var(--border);
  --dv-active-sash-color: var(--accent); --dv-drag-over-background-color: rgba(59,130,246,.15);
  --dv-tabs-and-actions-container-font-size: 12px; --dv-tabs-and-actions-container-height: 26px;
}`;

function build(api: DockviewApi, preset: Preset) {
  api.clear();
  if (preset === "desktop") {
    api.addPanel({ id: "chat", component: "chat", title: "Chat" });
    api.addPanel({ id: "status", component: "status", title: "Connections", position: { referencePanel: "chat", direction: "left" } });
    api.addPanel({ id: "metrics", component: "metrics", title: "Viewers", position: { referencePanel: "status", direction: "below" } });
    api.addPanel({ id: "feed", component: "feed", title: "Activity", position: { referencePanel: "chat", direction: "right" } });
  } else {
    // narrow: one column, chat tabbed with activity
    api.addPanel({ id: "status", component: "status", title: "Connections" });
    api.addPanel({ id: "chat", component: "chat", title: "Chat", position: { referencePanel: "status", direction: "below" } });
    api.addPanel({ id: "feed", component: "feed", title: "Activity", position: { referencePanel: "chat", direction: "within" } });
    api.addPanel({ id: "metrics", component: "metrics", title: "Viewers", position: { referencePanel: "chat", direction: "below" } });
    api.getPanel("chat")?.api.setActive();
  }
}

function App() {
  const [preset, setPresetState] = useState<Preset>("desktop");
  const [edit, setEdit] = useState(false);
  const api = useRef<DockviewApi | null>(null);
  // dockview has no breakpoints: keep one serialized layout per preset and swap.
  const saved = useRef<Partial<Record<Preset, unknown>>>({});
  const setPreset = (p: Preset) => {
    const a = api.current!;
    saved.current[preset] = a.toJSON();
    setPresetState(p);
    const s = saved.current[p];
    s ? a.fromJSON(s as never) : build(a, p);
  };
  const extra = (
    <>
      <button onClick={() => { const p = api.current?.activePanel; p && api.current!.addFloatingGroup(p); }}>float active</button>
      <button onClick={() => { const p = api.current?.activePanel; p && api.current!.addPopoutGroup(p); }}>pop out active</button>
    </>
  );
  return (
    <Harness name="dockview-react 8.11.0" preset={preset} setPreset={setPreset} edit={edit} setEdit={setEdit}
      json={() => api.current?.toJSON()} extra={extra}>
      <style>{themeCss}</style>
      <div style={{ height: "100%" }}>
        <DockviewReact
          theme={theme}
          components={components}
          disableDnd={!edit}
          onReady={(e) => { api.current = e.api; build(e.api, "desktop"); }}
        />
      </div>
    </Harness>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
