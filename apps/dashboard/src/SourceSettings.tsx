// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Sources (#161): the Streamer.bot password (write-only: only set / not set comes back)
// and which sources the core starts. Both apply live; the core reconnects without a restart.
// Below them, the HypeDesk Bridge action pack (#191).

import { Skeleton } from "@hypedesk/ui";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import { BridgePack } from "./BridgePack.tsx";

type Config = {
  secrets: { status: Record<string, "set" | "not set"> };
  startup?: { available: string[]; enabled: string[] };
};

export function SourceSettings({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t } = useTranslation();
  const [config, setConfig] = useState<Config | null>(null);
  const [password, setPassword] = useState("");
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const res = await http(`${base}/api/config`);
    if (res.ok) setConfig(await res.json());
  }, [base, http]);
  useEffect(() => void load().catch(() => setFailed(true)), [load]);

  const put = async (path: string, body: unknown) => {
    try {
      const res = await http(`${base}/api/${path}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      setFailed(!res.ok);
      await load();
      return res.ok;
    } catch {
      setFailed(true);
      return false;
    }
  };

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
    <section aria-labelledby="hd-sources-title">
      <h3 id="hd-sources-title">{t("sourceSettings.title")}</h3>
      <p className="hd-muted">{t("sourceSettings.subtitle")}</p>
      {!config && !failed && <Skeleton label={t("action.loading")} lines={2} />}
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
        <p className="hd-muted">
          <strong>{isSet ? t("sourceSettings.set") : t("sourceSettings.notSet")}</strong> ·{" "}
          {t("sourceSettings.passwordHint")}
        </p>
        <ActionButton type="submit" disabled={!password} onAction={savePassword} errorLabel={null}>
          {t("sourceSettings.save")}
        </ActionButton>
      </form>
      {failed && <p role="alert">{t("sourceSettings.error")}</p>}
      <h4>{t("bridgePack.title")}</h4>
      <BridgePack base={base} fetch={http} />
    </section>
  );
}
