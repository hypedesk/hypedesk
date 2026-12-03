// SPDX-License-Identifier: AGPL-3.0-only
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createCoreHost } from "./core-host.ts";
import { createLayoutStore } from "./layouts-store.ts";
import { gaming } from "./presets.ts";
import { createThemes } from "./themes.ts";
import "./fonts.ts";
import "./app.css";

// The core serves the dashboard (and Vite proxies /api in dev), so the core is this origin.
const host = createCoreHost({ base: location.origin });

const layouts = createLayoutStore({ preset: gaming, base: location.origin });
void layouts.load();

const style = document.createElement("style");
document.head.append(style);
const themes = createThemes({ base: location.origin, apply: (css) => (style.textContent = css) });
void themes.load().catch(() => {});

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <App host={host} layouts={layouts} coreAddress={location.host} themes={themes} />,
  );
