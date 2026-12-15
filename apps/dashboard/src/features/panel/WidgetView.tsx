// SPDX-License-Identifier: AGPL-3.0-only
// One widget instance on its own page, for an OBS Browser Source (#262): `/?widget=<instanceId>`.
// No chrome; the instance's settings come from the stored layouts and the colors from the active
// theme. Read-only: settings are edited in the dashboard, and this page follows the core's
// "changed" frames. Actions that go to the core (e.g. sending chat) still work.
import { type AnyWidgetDefinition, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CoreHost } from "../../lib/core-host.ts";
import type { ThemeController } from "../../lib/themes.ts";
import { WidgetInstance } from "./Dashboard.tsx";
import type { Layout } from "./layouts/layout.ts";
import { AlertsContext } from "./widgets/alert-queue/index.tsx";
import { GoalsContext } from "./widgets/goals/index.tsx";
import { PollsContext } from "./widgets/polls/index.tsx";

export interface WidgetViewProps {
  instanceId: string;
  /** The core's origin. */
  base: string;
  fetch?: typeof fetch;
  registry: { get(id: string): AnyWidgetDefinition | undefined };
  host: CoreHost;
  themes: ThemeController;
  /** Trailing debounce for layout changes: a drag in the dashboard writes many times. */
  debounceMs?: number;
}

type Found = { id: string; layout: Layout } | "missing" | null;

const readOnly = () => {};

export function WidgetView({
  instanceId,
  base,
  fetch: http = fetch,
  registry,
  host,
  themes,
  debounceMs = 500,
}: WidgetViewProps) {
  const { t } = useTranslation();
  const [found, setFound] = useState<Found>(null);

  useEffect(() => {
    // Each load bumps `seq`; a response from an older load is dropped.
    let seq = 0;
    let current: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const get = async (path: string) => {
      const res = await http(`${base}/api/layouts${path}`);
      return res.ok ? res.json() : null;
    };
    const layoutOf = (id: string): Promise<Layout | null> => get(`/${encodeURIComponent(id)}`);

    /** Finds the instance: the active layout first, so the URL survives switching layouts. */
    const locate = async () => {
      const mine = ++seq;
      const list = (await get("")) as { active: string | null; layouts: { id: string }[] } | null;
      const ids = new Set([list?.active, ...(list?.layouts ?? []).map((l) => l.id)]);
      for (const id of ids) {
        if (!id) continue;
        const layout = await layoutOf(id);
        if (mine !== seq) return;
        if (layout?.widgets[instanceId]) {
          current = id;
          return setFound({ id, layout });
        }
      }
      if (mine !== seq) return;
      current = undefined;
      setFound("missing");
    };
    /** Refetches only the layout that holds the instance; looks again if it is no longer there. */
    const refresh = async () => {
      if (!current) return locate();
      const mine = ++seq;
      const id = current;
      const layout = await layoutOf(id);
      if (mine !== seq) return;
      if (layout?.widgets[instanceId]) setFound({ id, layout });
      else await locate();
    };
    // Failures happen only while the core is away; the reconnect reloads.
    const run = (load: () => Promise<void>) => void load().catch(() => undefined);
    const reloadAll = () => {
      run(locate);
      run(themes.load);
    };

    let open = host.connected.get();
    if (open) run(locate);
    // Frames sent while the socket was down are lost: reload theme and layout on every (re)connect.
    const offConnected = host.connected.subscribe(() => {
      const now = host.connected.get();
      if (now && !open) reloadAll();
      open = now;
    });
    const offChanged = host.onChanged((change) => {
      if (change.what === "theme") return run(themes.load);
      if (current && change.id !== current) return;
      clearTimeout(timer);
      timer = setTimeout(() => run(refresh), debounceMs);
    });
    return () => {
      seq++;
      clearTimeout(timer);
      offConnected();
      offChanged();
    };
  }, [base, http, host, themes, instanceId, debounceMs]);

  // No skeleton: it would show on stream. The page stays empty until the layout loads.
  if (!found) return null;
  if (found === "missing") return <p className="hd-panel-message">{t("widgetView.missing")}</p>;
  return (
    <WidgetHostProvider host={host}>
      <AlertsContext value={host.alerts}>
        <GoalsContext value={host.goals}>
          <PollsContext value={host.polls}>
            <div className="hd-widget-view">
              <WidgetInstance
                id={instanceId}
                layout={found.layout}
                registry={registry}
                onLayoutChange={readOnly}
              />
            </div>
          </PollsContext>
        </GoalsContext>
      </AlertsContext>
    </WidgetHostProvider>
  );
}
