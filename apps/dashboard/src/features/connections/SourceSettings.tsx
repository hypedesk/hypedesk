// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Sources (#161): the Streamer.bot password (write-only: only set / not set comes back)
// and which sources the core starts. Both apply live; the core reconnects without a restart.
// The HypeDesk Bridge action pack (#191) has its own Settings page (#343).

import { ErrorText } from "@hypedesk/ui";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Loading } from "../../components/Loading.tsx";
import { useCoreResource } from "../../lib/use-core-resource.ts";

type Config = {
  secrets: { status: Record<string, "set" | "not set"> };
  startup?: { available: string[]; enabled: string[] };
};

export function SourceSettings() {
  const { t } = useTranslation();
  const { data: config, failed, mutate } = useCoreResource<Config>("config");
  const [password, setPassword] = useState("");

  const put = (path: string, body: unknown) => mutate("PUT", path, body);

  const savePassword = async () => {
    const ok = await put("secrets/streamerbot.password", { value: password });
    if (ok) setPassword("");
    return ok;
  };

  const toggle = (id: string, on: boolean) => {
    const enabled = config?.startup?.enabled ?? [];
    void put("config/startup", {
      enabled: on ? [...enabled, id] : enabled.filter((x) => x !== id),
    });
  };

  const isSet = config?.secrets.status["streamerbot.password"] === "set";
  return (
    <section>
      <p className="hd-muted">{t("sourceSettings.subtitle")}</p>
      {!config && !failed && <Loading lines={2} />}
      {config?.startup?.available.map((id) => (
        <label key={id} className="hd-form-field">
          <span>
            <input
              type="checkbox"
              checked={config.startup?.enabled.includes(id) ?? false}
              onChange={(e) => toggle(id, e.target.checked)}
            />{" "}
            {t(`sourceSettings.ids.${id.replace(":", "_")}`, { defaultValue: id })}
          </span>
        </label>
      ))}
      <form onSubmit={(e: FormEvent) => e.preventDefault()}>
        <label className="hd-form-field">
          {t("sourceSettings.password")}
          <input
            className="hd-input"
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <p>
          <strong>{isSet ? t("sourceSettings.set") : t("sourceSettings.notSet")}</strong>
        </p>
        <p className="hd-muted">{t("sourceSettings.passwordHint")}</p>
        <ActionButton type="submit" disabled={!password} onAction={savePassword} errorLabel={null}>
          {t("sourceSettings.save")}
        </ActionButton>
      </form>
      {failed && <ErrorText>{t("sourceSettings.error")}</ErrorText>}
    </section>
  );
}
