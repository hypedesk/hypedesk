// SPDX-License-Identifier: AGPL-3.0-only
// Connections → Sources (#161): which sources the core starts, with their live status (#515), and the
// Streamer.bot password (write-only: only set / not set comes back). Both apply live; the core
// reconnects without a restart. The HypeDesk Bridge action pack (#191) has its own page (#343).

import { ErrorText, FormField, PlatformIcon, StatusDot } from "@hypedesk/ui";
import type { Platform, SourceState } from "@hypedesk/widget-sdk";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Card, SecretBadge } from "../../components/Card.tsx";
import { Loading } from "../../components/Loading.tsx";
import { messageText } from "../../lib/messages.ts";
import { useCoreResource } from "../../lib/use-core-resource.ts";

type Config = {
  secrets: { status: Record<string, "set" | "not set"> };
  startup?: { available: string[]; enabled: string[] };
};

export function SourceSettings({ sources = [] }: { sources?: readonly SourceState[] }) {
  const { t } = useTranslation();
  const { data: config, failed, mutate } = useCoreResource<Config>("config");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const uid = useId();

  const savePassword = async () => {
    const ok = await mutate("PUT", "secrets/streamerbot.password", { value: password });
    if (ok) setPassword("");
    return ok;
  };

  // The whole list is sent, so a second switch waits for the first one's answer (#515).
  const toggle = async (id: string, on: boolean) => {
    const enabled = config?.startup?.enabled ?? [];
    setSaving(true);
    await mutate("PUT", "config/startup", {
      enabled: on ? [...enabled, id] : enabled.filter((x) => x !== id),
    });
    setSaving(false);
  };

  const row = (id: string) => {
    const [platform, kind] = id.split(":") as [Platform, string];
    const on = config?.startup?.enabled.includes(id) ?? false;
    const live = on ? sources.find((s) => s.id === id) : undefined;
    return (
      <li key={id} className="hd-row">
        <span className={`hd-platform hd-platform-${platform}`} aria-hidden="true">
          <PlatformIcon platform={platform} label="" />
        </span>
        <label className="hd-row-main" htmlFor={`${uid}-${id}`}>
          <span>{t(`platforms.${platform}`)}</span>{" "}
          <span className="hd-muted">
            {t("sourceSettings.via", { kind: t(`sourceKinds.${kind}`, { defaultValue: kind }) })}
          </span>
        </label>
        {live && (
          <span className="hd-state" title={live.detail && messageText(t, live.detail)}>
            <StatusDot status={live.status} />
            <span>{t(`connectionStatus.${live.status}`)}</span>
          </span>
        )}
        <input
          id={`${uid}-${id}`}
          className="hd-switch"
          type="checkbox"
          disabled={saving}
          checked={on}
          onChange={(e) => void toggle(id, e.target.checked)}
        />
      </li>
    );
  };

  const isSet = config?.secrets.status["streamerbot.password"] === "set";
  return (
    <>
      <Card title={t("sourceSettings.platforms")} hint={t("sourceSettings.subtitle")}>
        {!config && !failed && <Loading lines={2} />}
        {config?.startup && <ul className="hd-rows">{config.startup.available.map(row)}</ul>}
      </Card>
      <Card
        title="Streamer.bot"
        aside={
          <SecretBadge set={isSet}>
            {isSet ? t("sourceSettings.set") : t("sourceSettings.notSet")}
          </SecretBadge>
        }
      >
        <form onSubmit={(e: FormEvent) => e.preventDefault()}>
          <FormField label={t("sourceSettings.password")} hint={t("sourceSettings.passwordHint")}>
            {(a11y) => (
              <input
                {...a11y}
                className="hd-input"
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </FormField>
          <div className="hd-field-row">
            <ActionButton
              type="submit"
              className="hd-button hd-button-primary"
              disabled={!password}
              onAction={savePassword}
              errorLabel={null}
            >
              {t("sourceSettings.save")}
            </ActionButton>
          </div>
        </form>
      </Card>
      {failed && <ErrorText>{t("sourceSettings.error")}</ErrorText>}
    </>
  );
}
