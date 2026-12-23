// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Record session (#264): a debug switch that keeps every raw source frame in the captures
// folder, plus the top bar badge that stays visible while it is on, so nobody forgets it.
import { ErrorText, FormField, StatusDot } from "@hypedesk/ui";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CopyableCode, CopyButton } from "../../components/action.tsx";
import { Card } from "../../components/Card.tsx";
import { useCoreResource } from "../../lib/use-core-resource.ts";

// ponytail: the settings and the badge share state through a window event, so a second window (the
// OBS dock) only sees a change on its next load.
const EVENT = "hd-recording";

function useRecording() {
  const { data, failed, reload, mutate } = useCoreResource<{ recording: boolean; dir?: string }>(
    "captures",
  );
  useEffect(() => {
    const on = () => void reload().catch(() => {}); // `failed` shows it.
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [reload]);
  const set = async (recording: boolean) => {
    // Then every other mounted copy (settings, badge) reloads.
    if (await mutate("PUT", "captures", { recording })) window.dispatchEvent(new Event(EVENT));
  };
  return { recording: false, ...data, failed, set };
}

export function RecordSessionSettings() {
  const { t } = useTranslation();
  const { recording, dir, failed, set } = useRecording();
  return (
    <Card>
      <FormField inline label={t("recordSession.toggle")} hint={t("recordSession.hint")}>
        {(a11y) => (
          <input
            {...a11y}
            className="hd-switch"
            type="checkbox"
            checked={recording}
            onChange={(e) => void set(e.target.checked)}
          />
        )}
      </FormField>
      <p role="note">{t("recordSession.warning")}</p>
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
    </Card>
  );
}

export function RecordingBadge() {
  const { t } = useTranslation();
  const { recording, dir } = useRecording();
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
