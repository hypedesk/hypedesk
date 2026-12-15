// SPDX-License-Identifier: AGPL-3.0-only
// Connections → OBS (#180, #441): the obs-websocket password Go Live (#75) needs (write-only: only set / not
// set comes back), an optional URL (a setting, not a secret) and a connection test.
// Also lists the URLs OBS can load as a Browser Source or Custom Browser Dock, with copy buttons (#265),
// and, for the widget settings panel, one widget instance's URLs (#262).

import { ErrorText, FormField } from "@hypedesk/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, CopyableCode, CopyButton } from "../../components/action.tsx";
import { Loading } from "../../components/Loading.tsx";
import { useCoreApi } from "../../lib/core-api.tsx";
import { sendJson } from "../../lib/messages.ts";
import { useCoreResource } from "../../lib/use-core-resource.ts";

type TestResult = "connected" | "wrong_password" | "unreachable";

/** OBS runs on the core's PC, so its URLs use loopback even when Settings is opened from a phone. */
const obsHost = (base: string) => `http://127.0.0.1:${new URL(base).port}`;

// The chat and alert overlays are overlay widget instances now (#313): their URLs are listed below.
const browserUrls = (base: string) => [["dock", `${obsHost(base)}/?view=dock`]] as const;

/** One widget instance as a transparent Browser Source, on the main and the vertical canvas (#262). */
export function WidgetObsUrls({ instanceId }: { instanceId: string }) {
  const { t, i18n } = useTranslation();
  const { base } = useCoreApi();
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

export function ObsSettings() {
  const { t } = useTranslation();
  const { base, fetch: http } = useCoreApi();
  const config = useCoreResource<{ secrets: { status: Record<string, string> } }>("config");
  const obs = useCoreResource<{ url: string }>("golive/obs");
  const isSet = config.data?.secrets.status["obs.password"] === "set";
  const [password, setPassword] = useState("");
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<TestResult | "testing" | null>(null);
  /** Whether the last read or write failed; each reload (after every action) updates it. */
  const failed = config.failed || obs.failed;
  const loaded = (config.data && obs.data) || failed;
  useEffect(() => {
    if (obs.data) setUrl(obs.data.url);
  }, [obs.data]);

  // Every action reloads both.
  const call = async (method: string, path: string, body?: unknown) => {
    const ok = await config.mutate(method, path, body);
    return obs.reload().then(
      () => ok,
      () => false,
    );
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
      const body = url.trim() ? { url: url.trim() } : {};
      const res = await sendJson<{ result: TestResult }>(
        `${base}/api/golive/obs/test`,
        "POST",
        body,
        {
          fetch: http,
        },
      );
      setResult(res.result);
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
            <FormField label={t("obsSettings.password")} hint={t("obsSettings.passwordHint")}>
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
              <strong>{isSet ? t("obsSettings.set") : t("obsSettings.notSet")}</strong>
            </p>
            <div className="hd-field-row">
              <ActionButton
                type="submit"
                disabled={!password}
                onAction={savePassword}
                errorLabel={null}
              >
                {t("obsSettings.savePassword")}
              </ActionButton>
              <ActionButton
                disabled={!isSet}
                onAction={() => call("DELETE", "secrets/obs.password")}
                errorLabel={null}
              >
                {t("obsSettings.clearPassword")}
              </ActionButton>
            </div>
          </form>
          <form onSubmit={noSubmit}>
            <FormField label={t("obsSettings.url")} hint={t("obsSettings.urlHint")}>
              {(a11y) => (
                <input
                  {...a11y}
                  className="hd-input"
                  type="text"
                  inputMode="url"
                  placeholder="ws://127.0.0.1:4455"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              )}
            </FormField>
            <div className="hd-field-row">
              <ActionButton
                type="submit"
                onAction={() => call("PUT", "golive/obs", { url: url.trim() || null })}
                errorLabel={null}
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
        <Loading />
      )}
      <p role="status">{result && t(`obsSettings.result.${result}`)}</p>
      {failed && <ErrorText>{t("obsSettings.error")}</ErrorText>}
    </section>
  );
}

/** The URLs OBS can load as a Browser Source or Custom Browser Dock (#265). */
export function ObsBrowserSources() {
  const { t } = useTranslation();
  const { base } = useCoreApi();
  return (
    <section aria-labelledby="hd-obs-browser-title">
      <h2 id="hd-obs-browser-title">{t("obsSettings.browser.title")}</h2>
      <p className="hd-muted">{t("obsSettings.browser.hint")}</p>
      <ul>
        {browserUrls(base).map(([key, url]) => (
          <li key={key}>
            {t(`obsSettings.browser.${key}`)}:{" "}
            <CopyableCode id={`hd-obs-url-${key}`} text={url}>
              {t(`obsSettings.browser.copy.${key}`)}
            </CopyableCode>
          </li>
        ))}
      </ul>
    </section>
  );
}
