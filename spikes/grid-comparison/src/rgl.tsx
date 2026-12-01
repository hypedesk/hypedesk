// SPDX-License-Identifier: AGPL-3.0-only
// Spike #8 — react-grid-layout v2 prototype.
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Responsive, useContainerWidth, type ResponsiveLayouts } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { Harness, WIDGETS, type Preset } from "./shared";

// Width-only breakpoints: desktop >= 600 px gets 12 cols, anything narrower 4 cols.
// Note: OBS dock (~350) and mobile (<500) overlap by width, see docs/spikes.md.
const initial: ResponsiveLayouts = {
  desktop: [
    { i: "status", x: 0, y: 0, w: 3, h: 4 },
    { i: "metrics", x: 0, y: 4, w: 3, h: 5 },
    { i: "chat", x: 3, y: 0, w: 6, h: 14, minW: 2, minH: 4 },
    { i: "feed", x: 9, y: 0, w: 3, h: 14 },
  ],
  narrow: [
    { i: "status", x: 0, y: 0, w: 4, h: 3 },
    { i: "chat", x: 0, y: 3, w: 4, h: 12 },
    { i: "feed", x: 0, y: 15, w: 4, h: 6 },
    { i: "metrics", x: 0, y: 21, w: 4, h: 4 },
  ],
};

function App() {
  const [preset, setPreset] = useState<Preset>("desktop");
  const [edit, setEdit] = useState(false);
  const [layouts, setLayouts] = useState(initial);
  const { width, containerRef, mounted } = useContainerWidth();
  const bp = useRef("desktop");
  return (
    <Harness name="react-grid-layout 2.3.0" preset={preset} setPreset={setPreset} edit={edit} setEdit={setEdit}
      json={() => ({ breakpoint: bp.current, layouts })}>
      <div ref={containerRef}>
        {mounted && (
          <Responsive
            width={width}
            layouts={layouts}
            breakpoints={{ desktop: 600, narrow: 0 }}
            cols={{ desktop: 12, narrow: 4 }}
            rowHeight={24}
            margin={[4, 4]}
            containerPadding={[4, 4]}
            dragConfig={{ enabled: edit, handle: ".w-head" }}
            resizeConfig={{ enabled: edit, handles: ["se", "e", "s"] }}
            onBreakpointChange={(b) => (bp.current = b)}
            onLayoutChange={(_, all) => setLayouts(all)}
          >
            {Object.entries(WIDGETS).map(([id, { title, C }]) => (
              <div key={id} style={{ display: "flex", flexDirection: "column", border: "1px solid var(--border)", borderRadius: 4, overflow: "hidden" }}>
                <div className="w-head" style={{ padding: "3px 6px", background: "var(--bg-header)", cursor: edit ? "move" : "default", userSelect: "none" }}>
                  {title}
                </div>
                <div style={{ flex: 1, minHeight: 0 }}><C /></div>
              </div>
            ))}
          </Responsive>
        )}
      </div>
    </Harness>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
