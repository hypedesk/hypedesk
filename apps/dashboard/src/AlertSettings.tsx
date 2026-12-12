// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Overlays → Alerts (#346): the alert queue's settings (types per platform, duration,
// minimums). They live in the core, so every Alert queue widget and the OBS overlay share them.
import { PlatformIcon, Skeleton } from "@hypedesk/ui";
import { type AlertConfig, platformValues, streamEventTypeValues } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import { coreError } from "./messages.ts";
import "./alert-settings.css";

async function api<T = void>(method: "GET" | "PUT", body?: unknown): Promise<T> {
  const res = await fetch("/api/alerts/config", {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await coreError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function AlertSettings() {
  const { t } = useTranslation();
  /** undefined: loading; null: the core did not answer. */
  const [config, setConfig] = useState<AlertConfig | null>();
  useEffect(() => {
    api<AlertConfig>("GET").then(setConfig, () => setConfig(null));
  }, []);
  if (config === undefined) return <Skeleton label={t("action.loading")} lines={4} />;
  if (config === null)
    return (
      <p role="alert" className="hd-error">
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
      <ActionButton onAction={() => api("PUT", config)}>
        {t("alert-queue.settings.save")}
      </ActionButton>
    </div>
  );
}
