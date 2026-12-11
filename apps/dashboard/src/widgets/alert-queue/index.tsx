// SPDX-License-Identifier: AGPL-3.0-only
// Alert queue (#59): the core's queue (now playing, up next, played) with pause, skip, clear and
// replay, plus the queue's settings, which live in the core so every widget and overlay share them.
// Media, sounds and texts per alert are the Alert Box overlay widget's fields (issue 312).
import { PlatformIcon, Skeleton } from "@hypedesk/ui";
import {
  type Alert,
  type AlertConfig,
  type AlertState,
  defineWidget,
  platformValues,
  type Store,
  streamEventTypeValues,
} from "@hypedesk/widget-sdk";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton } from "../../action.tsx";
import { coreError } from "../../messages.ts";
import { eventText } from "../activity-feed/index.tsx";
import "./alert-queue.css";

const none: Store<AlertState | undefined> = { get: () => undefined, subscribe: () => () => {} };
/** The core's queue state; the dashboard provides `CoreHost.alerts`. */
export const AlertsContext = createContext(none);

async function api<T = void>(path: string, method = "POST", body?: unknown): Promise<T> {
  return core<T>(`/api/alerts${path}`, method, body);
}

async function core<T = void>(path: string, method = "POST", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    ...(method === "GET" ? {} : { headers: { "content-type": "application/json" } }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await coreError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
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

function AlertSettings() {
  const { t } = useTranslation();
  /** undefined: loading; null: the core did not answer. */
  const [config, setConfig] = useState<AlertConfig | null>();
  useEffect(() => {
    api<AlertConfig>("/config", "GET").then(setConfig, () => setConfig(null));
  }, []);
  if (config === undefined) return <Skeleton label={t("action.loading")} lines={4} />;
  if (config === null)
    return (
      <p role="alert" className="hd-muted">
        {t("alert-queue.settings.loadFailed")}
      </p>
    );
  const toggle = (p: (typeof platformValues)[number], type: string, on: boolean) =>
    setConfig({
      ...config,
      types: {
        ...config.types,
        [p]: streamEventTypeValues.filter((x) => (x === type ? on : config.types[p].includes(x))),
      },
    });
  const number = (key: keyof Omit<AlertConfig, "types">, label: string, scale = 1) => (
    <label className="hd-form-field">
      {label}
      <input
        className="hd-input"
        type="number"
        min={0}
        value={config[key] / scale}
        onChange={(e) =>
          setConfig({ ...config, [key]: Math.round(Number(e.target.value) * scale) })
        }
      />
    </label>
  );
  return (
    <div className="hd-alerts-settings">
      <p className="hd-muted">{t("alert-queue.settings.hint")}</p>
      <table className="hd-alerts-types">
        <thead>
          <tr>
            <th scope="col">{t("alert-queue.settings.type")}</th>
            {platformValues.map((p) => (
              <th key={p} scope="col">
                <PlatformIcon platform={p} label={t(`platforms.${p}`)} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {streamEventTypeValues.map((type) => {
            const name = t(`activity-feed.settings.types.options.${type}`);
            return (
              <tr key={type}>
                <th scope="row">{name}</th>
                {platformValues.map((p) => (
                  <td key={p}>
                    <input
                      type="checkbox"
                      aria-label={`${t(`platforms.${p}`)}: ${name}`}
                      checked={config.types[p].includes(type)}
                      onChange={(e) => toggle(p, type, e.target.checked)}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {number("minDiamonds", t("alert-queue.settings.minDiamonds"))}
      {number("likeMilestone", t("alert-queue.settings.likeMilestone"))}
      {number("durationMs", t("alert-queue.settings.duration"), 1000)}
      {number("mergeMs", t("alert-queue.settings.merge"), 1000)}
      <ActionButton onAction={() => api("/config", "PUT", config)}>
        {t("alert-queue.settings.save")}
      </ActionButton>
    </div>
  );
}

function AlertQueue() {
  const { t } = useTranslation();
  const store = useContext(AlertsContext);
  const state = useSyncExternalStore(store.subscribe, store.get);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
      <details onToggle={(e) => setSettingsOpen(e.currentTarget.open)}>
        <summary>{t("alert-queue.settings.title")}</summary>
        {settingsOpen && <AlertSettings />}
      </details>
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
