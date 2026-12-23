// SPDX-License-Identifier: AGPL-3.0-only
// Alerts & overlays → Alerts (#346, #440): the alert queue's settings (types per platform, duration,
// minimums). They live in the core, so every Alert queue widget and the OBS overlay share them.
import { ErrorText, FormField, PlatformIcon } from "@hypedesk/ui";
import {
  type AlertConfig,
  type Platform,
  platformValues,
  type StreamEvent,
  streamEventTypeValues,
} from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Card } from "../../components/Card.tsx";
import { Loading } from "../../components/Loading.tsx";
import { sendJson } from "../../lib/messages.ts";
import "./overlays.css";

const api = <T = void>(method: "GET" | "PUT", body?: unknown) =>
  sendJson<T>("/api/alerts/config", method, body);

/** The events each platform's sources emit (the core's normalizers): no box for the rest (#527). */
const SENDS: Record<Platform, readonly StreamEvent["type"][]> = {
  twitch: ["follow", "sub", "resub", "giftSub", "cheer", "raid", "redemption"],
  kick: ["follow", "sub", "resub", "giftSub", "kicksGift"],
  tiktok: ["follow", "tiktokGift", "like", "share"],
  youtube: ["superChat", "membership", "giftMembership"],
  donations: ["donation"],
};

export function AlertSettings() {
  const { t } = useTranslation();
  /** undefined: loading; null: the core did not answer. */
  const [config, setConfig] = useState<AlertConfig | null>();
  useEffect(() => {
    api<AlertConfig>("GET").then(setConfig, () => setConfig(null));
  }, []);
  if (config === undefined) return <Loading lines={4} />;
  if (config === null) return <ErrorText>{t("alert-queue.settings.loadFailed")}</ErrorText>;
  const toggle = (p: (typeof platformValues)[number], type: string, on: boolean) =>
    setConfig({
      ...config,
      types: {
        ...config.types,
        [p]: streamEventTypeValues.filter((x) => (x === type ? on : config.types[p].includes(x))),
      },
    });
  const number = (key: keyof Omit<AlertConfig, "types">, label: string, scale = 1) => (
    <FormField label={label}>
      {(a11y) => (
        <input
          {...a11y}
          className="hd-input"
          type="number"
          min={0}
          value={config[key] / scale}
          onChange={(e) =>
            setConfig({ ...config, [key]: Math.round(Number(e.target.value) * scale) })
          }
        />
      )}
    </FormField>
  );
  return (
    <>
      <Card title={t("alert-queue.settings.typesTitle")} hint={t("alert-queue.settings.hint")}>
        <table className="hd-alerts-types">
          <thead>
            <tr>
              <th scope="col">{t("alert-queue.settings.type")}</th>
              {platformValues.map((p) => (
                <th key={p} scope="col">
                  <span className={`hd-platform hd-platform-${p}`}>
                    <PlatformIcon platform={p} label={t(`platforms.${p}`)} />
                  </span>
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
                      {SENDS[p].includes(type) && (
                        <input
                          type="checkbox"
                          aria-label={`${t(`platforms.${p}`)}: ${name}`}
                          checked={config.types[p].includes(type)}
                          onChange={(e) => toggle(p, type, e.target.checked)}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <Card title={t("alert-queue.settings.timingTitle")}>
        <div className="hd-alerts-numbers">
          {number("minDiamonds", t("alert-queue.settings.minDiamonds"))}
          {number("likeMilestone", t("alert-queue.settings.likeMilestone"))}
          {number("durationMs", t("alert-queue.settings.duration"), 1000)}
          {number("mergeMs", t("alert-queue.settings.merge"), 1000)}
        </div>
      </Card>
      <div className="hd-field-row">
        <ActionButton className="hd-button hd-button-primary" onAction={() => api("PUT", config)}>
          {t("alert-queue.settings.save")}
        </ActionButton>
      </div>
    </>
  );
}
