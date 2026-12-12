// SPDX-License-Identifier: AGPL-3.0-only
// Alert queue (#59): the core's queue (now playing, up next, played) with pause, skip, clear and
// replay. The queue's settings are a Settings page (Overlays → Alerts, issue 346); the widget links there.
// Media, sounds and texts per alert are the Alert Box overlay widget's fields (issue 312).
import { PlatformIcon, Skeleton } from "@hypedesk/ui";
import { type Alert, type AlertState, defineWidget, type Store } from "@hypedesk/widget-sdk";
import { createContext, useContext, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton } from "../../action.tsx";
import { coreError } from "../../messages.ts";
import { OpenSettingsContext } from "../../SettingsView.tsx";
import { eventText } from "../activity-feed/index.tsx";
import "./alert-queue.css";

const none: Store<AlertState | undefined> = { get: () => undefined, subscribe: () => () => {} };
/** The core's queue state; the dashboard provides `CoreHost.alerts`. */
export const AlertsContext = createContext(none);

async function api(path: string) {
  const res = await fetch(`/api/alerts${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
  });
  if (!res.ok) throw await coreError(res);
}

function AlertLine({ alert: { event: e } }: { alert: Alert }) {
  const { t } = useTranslation();
  return (
    <span className="hd-alerts-line">
      <PlatformIcon platform={e.platform} label={t(`platforms.${e.platform}`)} />
      {e.type !== "like" && (
        <span className="hd-alerts-user">
          {e.user?.displayName ?? t("activity-feed.anonymous")}
        </span>
      )}
      <span>
        {e.type === "like"
          ? t("alert-queue.likeMilestone", { count: e.amount ?? 0 })
          : eventText(t, e)}
      </span>
    </span>
  );
}

function AlertQueue() {
  const { t } = useTranslation();
  const store = useContext(AlertsContext);
  const state = useSyncExternalStore(store.subscribe, store.get);
  const openSettings = useContext(OpenSettingsContext);
  if (!state) return <Skeleton label={t("action.loading")} />;
  const upcoming = t("alert-queue.upcoming", { count: state.queue.length });
  return (
    <div className="hd-alerts">
      <section className="hd-alerts-now" aria-label={t("alert-queue.now")}>
        <h3>{t("alert-queue.now")}</h3>
        {state.current ? (
          <AlertLine alert={state.current.alert} />
        ) : (
          <p className="hd-muted">
            {state.paused ? t("alert-queue.paused") : t("alert-queue.idle")}
          </p>
        )}
      </section>
      <div className="hd-alerts-controls">
        {state.paused ? (
          <ActionButton onAction={() => api("/resume")}>{t("alert-queue.resume")}</ActionButton>
        ) : (
          <ActionButton onAction={() => api("/pause")}>{t("alert-queue.pause")}</ActionButton>
        )}
        <ActionButton onAction={() => api("/skip")} disabled={!state.current}>
          {t("alert-queue.skip")}
        </ActionButton>
        <ActionButton onAction={() => api("/clear")} disabled={!state.queue.length}>
          {t("alert-queue.clear")}
        </ActionButton>
      </div>
      <section aria-label={upcoming}>
        <h3>{upcoming}</h3>
        <ol className="hd-alerts-list">
          {state.queue.map((a) => (
            <li key={a.id}>
              <AlertLine alert={a} />
            </li>
          ))}
        </ol>
      </section>
      <section aria-label={t("alert-queue.history")}>
        <h3>{t("alert-queue.history")}</h3>
        {state.history.length === 0 && <p className="hd-muted">{t("alert-queue.noHistory")}</p>}
        <ul className="hd-alerts-list">
          {state.history.map((a) => (
            <li key={a.id}>
              <AlertLine alert={a} />
              <ActionButton onAction={() => api(`/replay/${encodeURIComponent(a.id)}`)}>
                {t("alert-queue.replay")}
              </ActionButton>
            </li>
          ))}
        </ul>
      </section>
      {openSettings && (
        <button
          type="button"
          className="hd-alerts-settings-link"
          onClick={() => openSettings("alerts")}
        >
          {t("alert-queue.settings.title")}
          <span aria-hidden="true"> →</span>
        </button>
      )}
    </div>
  );
}

export const alertQueue = defineWidget({
  id: "core.alert-queue",
  name: "Alert queue",
  description:
    "On-stream alerts one at a time, with pause, skip, replay and an OBS overlay at /overlay/alerts.",
  icon: "bell",
  category: "events",
  minSize: { width: 240, height: 200 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: AlertQueue,
});
