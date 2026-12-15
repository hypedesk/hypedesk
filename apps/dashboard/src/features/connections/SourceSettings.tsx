// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Sources (#161): the Streamer.bot password (write-only: only set / not set comes back)
// and which sources the core starts. Both apply live; the core reconnects without a restart.
// The HypeDesk Bridge action pack (#191) has its own Settings page (#343).

import { ErrorText, FormField } from "@hypedesk/ui";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Loading } from "../../components/Loading.tsx";
import { sendJson } from "../../lib/messages.ts";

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
    if (!res.ok) throw new Error(`config: ${res.status}`);
    setConfig(await res.json());
  }, [base, http]);
  useEffect(() => void load().catch(() => setFailed(true)), [load]);

  const put = async (path: string, body: unknown) => {
    try {
      const ok = await sendJson(`${base}/api/${path}`, "PUT", body, { fetch: http }).then(
        () => true,
        () => false,
      );
      setFailed(!ok);
      await load();
      return ok;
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
    <section>
      <p className="hd-muted">{t("sourceSettings.subtitle")}</p>
      {!config && !failed && <Loading lines={2} />}
      {config?.startup?.available.map((id) => (
        <FormField
          inline
          key={id}
          label={t(`sourceSettings.ids.${id.replace(":", "_")}`, { defaultValue: id })}
        >
          {(a11y) => (
            <input
              {...a11y}
              type="checkbox"
              checked={config.startup?.enabled.includes(id) ?? false}
              onChange={(e) => toggle(id, e.target.checked)}
            />
          )}
        </FormField>
      ))}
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
        <p>
          <strong>{isSet ? t("sourceSettings.set") : t("sourceSettings.notSet")}</strong>
        </p>
        <ActionButton type="submit" disabled={!password} onAction={savePassword} errorLabel={null}>
          {t("sourceSettings.save")}
        </ActionButton>
      </form>
      {failed && <ErrorText>{t("sourceSettings.error")}</ErrorText>}
    </section>
  );
}
