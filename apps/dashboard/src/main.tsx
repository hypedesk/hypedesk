// SPDX-License-Identifier: AGPL-3.0-only
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { gaming } from "./features/panel/layouts/presets.ts";
import { createLayoutStore } from "./features/panel/layouts/store.ts";
import { registry } from "./features/panel/registry.ts";
import { WidgetView } from "./features/panel/WidgetView.tsx";
import { StreamInfoContext } from "./features/panel/widgets/stream-info/index.tsx";
import { UpdateProvider } from "./features/updates/update-state.tsx";
import { createCoreHost } from "./lib/core-host.ts";
import { i18n, languages } from "./lib/i18n.ts";
import { createThemes } from "./lib/themes.ts";
import "./lib/fonts.ts";
import "@hypedesk/ui/ui.css";
import "./components/base.css";
import "./app/shell.css";

// The core serves the dashboard (and Vite proxies /api in dev), so the core is this origin.
const host = createCoreHost({ base: location.origin });

const style = document.createElement("style");
document.head.append(style);
const themes = createThemes({ base: location.origin, apply: (css) => (style.textContent = css) });
void themes.load().catch(() => {});

const layouts = createLayoutStore({ preset: gaming, base: location.origin });

// `/?widget=<instanceId>` is one widget as an OBS Browser Source (#262), with optional
// `transparent=1`, `canvas=h|v` and `lang` (OBS keeps its own storage, so the language is in the URL).
const params = new URLSearchParams(location.search);
const widget = params.get("widget");
if (widget) {
  const html = document.documentElement;
  html.dataset.canvas = params.get("canvas") === "v" ? "v" : "h";
  if (params.get("transparent") === "1") html.dataset.transparent = "";
  const lang = params.get("lang");
  if (lang && Object.hasOwn(languages, lang)) void i18n.changeLanguage(lang);
  // Read-only (#262): the widget page loads its own layout and never writes through the store.
} else void layouts.load();

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StreamInfoContext value={host.streamInfo}>
      {widget ? (
        <WidgetView
          instanceId={widget}
          base={location.origin}
          registry={registry}
          host={host}
          themes={themes}
        />
      ) : (
        <UpdateProvider>
          <App host={host} layouts={layouts} coreAddress={location.host} themes={themes} />
        </UpdateProvider>
      )}
    </StreamInfoContext>,
  );
