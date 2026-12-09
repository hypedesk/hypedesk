// SPDX-License-Identifier: AGPL-3.0-only
// One widget instance on its own page, for an OBS Browser Source (#262): `/?widget=<instanceId>`.
// No chrome; the instance's settings come from the stored layouts and the colors from the active
// theme. Both follow changes made in the dashboard (the core's "changed" frames).
import { type AnyWidgetDefinition, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { CoreHost } from "./core-host.ts";
import { WidgetInstance } from "./Dashboard.tsx";
import { useLayouts } from "./Layouts.tsx";
import type { LayoutStore } from "./layouts-store.ts";
import type { ThemeController } from "./themes.ts";

export interface WidgetViewProps {
  instanceId: string;
  layouts: LayoutStore;
  registry: { get(id: string): AnyWidgetDefinition | undefined };
  host: CoreHost;
  themes: ThemeController;
}

export function WidgetView({ instanceId, layouts, registry, host, themes }: WidgetViewProps) {
  const { t } = useTranslation();
  const state = useLayouts(layouts);
  // Reloads fail only while the core is away; the next "changed" frame retries.
  useEffect(
    () =>
      host.onChanged((what) =>
        (what === "theme" ? themes.load() : layouts.load()).catch(() => undefined),
      ),
    [host, themes, layouts],
  );
  // No skeleton: it would show on stream. The page stays empty until the layouts load.
  if (!state.ready) return null;
  // The active layout first, so the URL keeps working after switching layouts.
  const layoutId = [state.active, ...Object.keys(state.layouts)].find(
    (id) => state.layouts[id]?.widgets[instanceId],
  );
  const layout = layoutId && state.layouts[layoutId];
  if (!layoutId || !layout) return <p className="hd-panel-message">{t("widgetView.missing")}</p>;
  return (
    <WidgetHostProvider host={host}>
      <div className="hd-widget-view">
        <WidgetInstance
          id={instanceId}
          layout={layout}
          registry={registry}
          onLayoutChange={(next) => layouts.save(layoutId, next)}
        />
      </div>
    </WidgetHostProvider>
  );
}
