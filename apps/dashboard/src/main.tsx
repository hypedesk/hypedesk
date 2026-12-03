// SPDX-License-Identifier: AGPL-3.0-only
import { neutral, toCss } from "@hypedesk/theme-kit";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createCoreHost } from "./core-host.ts";
import { createLayoutStore } from "./layouts-store.ts";
import { gaming } from "./presets.ts";
import "./fonts.ts";
import "./app.css";

const theme = document.createElement("style");
theme.textContent = toCss(neutral);
document.head.append(theme);

// The core serves the dashboard (and Vite proxies /api in dev), so the core is this origin.
const host = createCoreHost({ base: location.origin });

const layouts = createLayoutStore({ preset: gaming, base: location.origin });
void layouts.load();

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <App host={host} layouts={layouts} coreAddress={location.host} themeName={neutral.name} />,
  );
