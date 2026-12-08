// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Record session (#264): a debug switch that keeps every raw source frame in the captures
// folder, plus the top bar badge that stays visible while it is on, so nobody forgets it.
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "./action.tsx";

interface Props {
  base?: string;
  fetch?: typeof fetch;
}

// ponytail: the settings and the badge share state through a window event, so a second window (the
// OBS dock) only sees a change on its next load.
const EVENT = "hd-recording";

function useRecording({ base = location.origin, fetch: http = fetch }: Props) {
  const [state, setState] = useState<{ recording: boolean; dir?: string }>({ recording: false });
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await http(`${base}/api/captures`);
      if (!res.ok) throw new Error(String(res.status));
      setState(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [base, http]);
  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [load]);
  const set = async (recording: boolean) => {
    const ok = await http(`${base}/api/captures`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ recording }),
    }).then(
      (r) => r.ok,
      () => false,
    );
    setFailed(!ok);
    if (!ok) return;
    // Shown at once; then every mounted copy (settings, badge) reloads.
    setState((s) => ({ ...s, recording }));
    window.dispatchEvent(new Event(EVENT));
  };
  return { ...state, failed, set };
}

/** `target`: the id of the element showing the path, selected when the clipboard is missing. */
function CopyPath({ dir, target }: { dir: string; target?: string }) {
  const { t } = useTranslation();
  return (
    <CopyButton
      text={dir}
      target={target}
      aria-label={t("recordSession.copy")}
      title={t("recordSession.copy")}
    >
      {t("recordSession.copyShort")}
    </CopyButton>
  );
}

export function RecordSessionSettings(props: Props) {
  const { t } = useTranslation();
  const { recording, dir, failed, set } = useRecording(props);
  return (
    <section aria-labelledby="hd-record-title">
      <h3 id="hd-record-title">{t("recordSession.title")}</h3>
      <label className="hd-form-field">
        <span>
          <input type="checkbox" checked={recording} onChange={(e) => void set(e.target.checked)} />{" "}
          {t("recordSession.toggle")}
        </span>
      </label>
      <p className="hd-muted">{t("recordSession.hint")}</p>
      <p role="note">
        <strong>{t("recordSession.warning")}</strong>
      </p>
      {dir && (
        <p className="hd-muted">
          {t("recordSession.folder")} <code id="hd-record-dir">{dir}</code>{" "}
          <CopyPath dir={dir} target="hd-record-dir" />
        </p>
      )}
      {failed && <p role="alert">{t("recordSession.error")}</p>}
    </section>
  );
}

export function RecordingBadge(props: Props) {
  const { t } = useTranslation();
  const { recording, dir } = useRecording(props);
  if (!recording) return null;
  return (
    <span className="hd-stat">
      <span
        role="status"
        aria-label={t("recordSession.badge")}
        className="hd-stat-label"
        title={dir && `${t("recordSession.folder")} ${dir}`}
      >
        <span className="hd-dot hd-dot-live" />
        {t("recordSession.badge")}
      </span>
      {dir && <CopyPath dir={dir} />}
    </span>
  );
}
