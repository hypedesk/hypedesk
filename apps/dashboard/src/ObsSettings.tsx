// SPDX-License-Identifier: AGPL-3.0-only
// Settings → OBS (#180): the obs-websocket password Go Live (#75) needs (write-only: only set / not
// set comes back), an optional URL (a setting, not a secret) and a connection test.
// Also lists the URLs OBS can load as a Browser Source or Custom Browser Dock, with copy buttons (#265).
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { copyText } from "./clipboard.ts";

type TestResult = "connected" | "wrong_password" | "unreachable";

/** OBS runs on the core's PC, so its URLs use loopback even when Settings is opened from a phone. */
const browserUrls = (base: string, lang: string) => {
  const host = `http://127.0.0.1:${new URL(base).port}`;
  return [
    ["overlay", `${host}/overlay/chat${lang === "en" ? "" : `?lang=${lang}`}`],
    ["dock", `${host}/?view=dock`],
  ] as const;
};

export function ObsSettings({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t, i18n } = useTranslation();
  const [isSet, setIsSet] = useState(false);
  const [password, setPassword] = useState("");
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<TestResult | "testing" | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<"copied" | "copyFailed" | null>(null);

  const copy = async (url: string, code: HTMLElement | null) => {
    if (await copyText(url)) return setCopied("copied");
    // No clipboard (non-secure LAN origin) or refused: select the URL so Ctrl+C works.
    if (code) getSelection()?.selectAllChildren(code);
    setCopied("copyFailed");
  };

  const load = useCallback(async () => {
    const [config, obs] = await Promise.all([
      http(`${base}/api/config`),
      http(`${base}/api/golive/obs`),
    ]);
    if (config.ok) setIsSet((await config.json()).secrets.status["obs.password"] === "set");
    if (obs.ok) setUrl((await obs.json()).url);
  }, [base, http]);
  useEffect(() => void load().catch(() => setFailed(true)), [load]);

  const call = async (method: string, path: string, body?: unknown) => {
    try {
      const res = await http(`${base}/api/${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      setFailed(!res.ok);
      await load();
      return res.ok;
    } catch {
      setFailed(true);
      return false;
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (password && (await call("PUT", "secrets/obs.password", { value: password })))
      setPassword("");
  };

  const saveUrl = (e: FormEvent) => {
    e.preventDefault();
    void call("PUT", "golive/obs", { url: url.trim() || null });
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
    <section aria-labelledby="hd-obs-title">
      <h3 id="hd-obs-title">{t("obsSettings.title")}</h3>
      <p className="hd-muted">{t("obsSettings.subtitle")}</p>
      <form onSubmit={savePassword}>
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
        <p className="hd-muted">
          <strong>{isSet ? t("obsSettings.set") : t("obsSettings.notSet")}</strong> ·{" "}
          {t("obsSettings.passwordHint")}
        </p>
        <button className="hd-button" type="submit" disabled={!password}>
          {t("obsSettings.savePassword")}
        </button>{" "}
        <button
          className="hd-button"
          type="button"
          disabled={!isSet}
          onClick={() => void call("DELETE", "secrets/obs.password")}
        >
          {t("obsSettings.clearPassword")}
        </button>
      </form>
      <form onSubmit={saveUrl}>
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
        <button className="hd-button" type="submit">
          {t("obsSettings.saveUrl")}
        </button>{" "}
        <button
          className="hd-button"
          type="button"
          disabled={result === "testing"}
          onClick={() => void test()}
        >
          {t("obsSettings.test")}
        </button>
      </form>
      <p role="status">{result && t(`obsSettings.result.${result}`)}</p>
      {failed && <p role="alert">{t("obsSettings.error")}</p>}
      <h4>{t("obsSettings.browser.title")}</h4>
      <p className="hd-muted">{t("obsSettings.browser.hint")}</p>
      <ul>
        {browserUrls(base, i18n.language).map(([key, url]) => (
          <li key={key}>
            {t(`obsSettings.browser.${key}`)}: <code>{url}</code>{" "}
            <button
              className="hd-button"
              type="button"
              onClick={(e) => void copy(url, e.currentTarget.previousElementSibling as HTMLElement)}
            >
              {t(`obsSettings.browser.copy.${key}`)}
            </button>
          </li>
        ))}
      </ul>
      {copied === "copied" && <p role="status">{t("obsSettings.browser.copied")}</p>}
      {copied === "copyFailed" && <p role="alert">{t("obsSettings.browser.copyFailed")}</p>}
    </section>
  );
}
