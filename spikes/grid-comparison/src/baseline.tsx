// SPDX-License-Identifier: AGPL-3.0-only
// Spike #8 — same widgets with no grid library, to measure each library's bundle delta.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Harness, WIDGETS, type Preset } from "./shared";

function App() {
  const [preset, setPreset] = useState<Preset>("desktop");
  const [edit, setEdit] = useState(false);
  return (
    <Harness name="baseline" preset={preset} setPreset={setPreset} edit={edit} setEdit={setEdit} json={() => null}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr 1fr", height: "100%" }}>
        {Object.entries(WIDGETS).map(([id, { C }]) => <C key={id} />)}
      </div>
    </Harness>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
