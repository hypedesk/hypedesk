// SPDX-License-Identifier: AGPL-3.0-only
// Connections → OBS (#180, #441): the obs-websocket password Go Live (#75) needs (write-only: only set / not
// set comes back), an optional URL (a setting, not a secret) and a connection test.
// Also lists the URLs OBS can load as a Browser Source or Custom Browser Dock, with copy buttons (#265),
// and, for the widget settings panel, one widget instance's URLs (#262).

import { Skeleton } from "@hypedesk/ui";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, CopyButton } from "./action.tsx";

type TestResult = "connected" | "wrong_password" | "unreachable";

/** OBS runs on the core's PC, so its URLs use loopback even when Settings is opened from a phone. */
const obsHost = (base: string) => `http://127.0.0.1:${new URL(base).port}`;

// The chat and alert overlays are overlay widget instances now (#313): their URLs are listed below.
const browserUrls = (base: string) => [["dock", `${obsHost(base)}/?view=dock`]] as const;

/** One widget instance as a transparent Browser Source, on the main and the vertical canvas (#262). */
export function WidgetObsUrls({
  instanceId,
  base = location.origin,
}: {
  instanceId: string;
  base?: string;
}) {
  const { t, i18n } = useTranslation();
  const params = new URLSearchParams({ widget: instanceId, transparent: "1" });
  if (i18n.language !== "en") params.set("lang", i18n.language);
  const url = `${obsHost(base)}/?${params}`;
  const vertical = `${url}&canvas=v`;
  return (
    <section aria-labelledby="hd-widget-obs-title">
      <h3 id="hd-widget-obs-title">{t("obsSettings.widget.title")}</h3>
      <p className="hd-muted">{t("obsSettings.widget.hint")}</p>
      <p>
        <code id="hd-widget-obs-url">{url}</code>
      </p>
      <CopyButton text={url} target="hd-widget-obs-url">
        {t("obsSettings.widget.copy")}
      </CopyButton>{" "}
      <CopyButton text={vertical}>{t("obsSettings.widget.copyVertical")}</CopyButton>
    </section>
  );
}

export function ObsSettings({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t } = useTranslation();
  const [isSet, setIsSet] = useState(false);
  const [password, setPassword] = useState("");
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<TestResult | "testing" | null>(null);
  /** Whether the last read from the core failed; each reload (after every action) updates it. */
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [config, obs] = await Promise.all([
        http(`${base}/api/config`),
        http(`${base}/api/golive/obs`),
      ]);
      if (!config.ok || !obs.ok) throw new Error(`HTTP ${config.status}/${obs.status}`);
      setIsSet((await config.json()).secrets.status["obs.password"] === "set");
      setUrl((await obs.json()).url);
      setFailed(false);
    } catch (error) {
      setFailed(true);
      throw error;
    } finally {
      setLoaded(true);
    }
  }, [base, http]);
  // The alert below shows a failure.
  useEffect(() => void load().catch(() => {}), [load]);

  const call = async (method: string, path: string, body?: unknown) => {
    try {
      const res = await http(`${base}/api/${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      await load();
      return res.ok;
    } catch {
      return false;
    }
  };

  // The buttons run the actions (ActionButton shows pending, done or the error); Enter still submits.
  const noSubmit = (e: FormEvent) => e.preventDefault();
  const savePassword = async () => {
    const ok = await call("PUT", "secrets/obs.password", { value: password });
    if (ok) setPassword("");
    return ok;
  };

  const test = async () => {
    setResult("testing");
    try {
      const res = await http(`${base}/api/golive/obs/test`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(url.trim() ? { url: url.trim() } : {}),
      });
      setResult(res.ok ? (await res.json()).result : "unreachable");
    } catch {
      setResult("unreachable");
    }
  };

  return (
    <section>
      <p className="hd-muted">{t("obsSettings.subtitle")}</p>
      {loaded ? (
        <>
          <form onSubmit={noSubmit}>
            <label className="hd-form-field">
              {t("obsSettings.password")}
              <input
                className="hd-input"
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <p>
              <strong>{isSet ? t("obsSettings.set") : t("obsSettings.notSet")}</strong>
            </p>
            <p className="hd-muted">{t("obsSettings.passwordHint")}</p>
            <div className="hd-field-row">
              <ActionButton
                type="submit"
                disabled={!password}
                onAction={savePassword}
                errorLabel={t("obsSettings.error")}
              >
                {t("obsSettings.savePassword")}
              </ActionButton>
              <ActionButton
                disabled={!isSet}
                onAction={() => call("DELETE", "secrets/obs.password")}
                errorLabel={t("obsSettings.error")}
              >
                {t("obsSettings.clearPassword")}
              </ActionButton>
            </div>
          </form>
          <form onSubmit={noSubmit}>
            <label className="hd-form-field">
              {t("obsSettings.url")}
              <input
                className="hd-input"
                type="text"
                inputMode="url"
                placeholder="ws://127.0.0.1:4455"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <p className="hd-muted">{t("obsSettings.urlHint")}</p>
            <div className="hd-field-row">
              <ActionButton
                type="submit"
                onAction={() => call("PUT", "golive/obs", { url: url.trim() || null })}
                errorLabel={t("obsSettings.error")}
              >
                {t("obsSettings.saveUrl")}
              </ActionButton>
              {/* The result below is the feedback; it never throws. */}
              <ActionButton onAction={test} doneLabel={null}>
                {t("obsSettings.test")}
              </ActionButton>
            </div>
          </form>
        </>
      ) : (
        <Skeleton label={t("action.loading")} />
      )}
      <p role="status">{result && t(`obsSettings.result.${result}`)}</p>
      {failed && (
        <p role="alert" className="hd-error">
          {t("obsSettings.error")}
        </p>
      )}
    </section>
  );
}

/** The URLs OBS can load as a Browser Source or Custom Browser Dock (#265). */
export function ObsBrowserSources({ base = location.origin }: { base?: string }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="hd-obs-browser-title">
      <h2 id="hd-obs-browser-title">{t("obsSettings.browser.title")}</h2>
      <p className="hd-muted">{t("obsSettings.browser.hint")}</p>
      <ul>
        {browserUrls(base).map(([key, url]) => (
          <li key={key}>
            {t(`obsSettings.browser.${key}`)}: <code id={`hd-obs-url-${key}`}>{url}</code>{" "}
            <CopyButton text={url} target={`hd-obs-url-${key}`}>
              {t(`obsSettings.browser.copy.${key}`)}
            </CopyButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
