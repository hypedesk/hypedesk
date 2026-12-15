// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Record session (#264): a debug switch that keeps every raw source frame in the captures
// folder, plus the top bar badge that stays visible while it is on, so nobody forgets it.
import { ErrorText, FormField, StatusDot } from "@hypedesk/ui";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyableCode, CopyButton } from "../../components/action.tsx";
import { sendJson } from "../../lib/messages.ts";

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
    const ok = await sendJson(`${base}/api/captures`, "PUT", { recording }, { fetch: http }).then(
      () => true,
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

export function RecordSessionSettings(props: Props) {
  const { t } = useTranslation();
  const { recording, dir, failed, set } = useRecording(props);
  return (
    <section>
      <FormField inline label={t("recordSession.toggle")} hint={t("recordSession.hint")}>
        {(a11y) => (
          <input
            {...a11y}
            type="checkbox"
            checked={recording}
            onChange={(e) => void set(e.target.checked)}
          />
        )}
      </FormField>
      <p role="note">
        <strong>{t("recordSession.warning")}</strong>
      </p>
      {dir && (
        <p className="hd-muted">
          {t("recordSession.folder")}{" "}
          <CopyableCode
            id="hd-record-dir"
            text={dir}
            aria-label={t("recordSession.copy")}
            title={t("recordSession.copy")}
          >
            {t("recordSession.copyShort")}
          </CopyableCode>
        </p>
      )}
      {failed && <ErrorText>{t("recordSession.error")}</ErrorText>}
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
        <StatusDot live />
        {t("recordSession.badge")}
      </span>
      {dir && (
        <CopyButton text={dir} aria-label={t("recordSession.copy")} title={t("recordSession.copy")}>
          {t("recordSession.copyShort")}
        </CopyButton>
      )}
    </span>
  );
}
