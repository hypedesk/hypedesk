// SPDX-License-Identifier: AGPL-3.0-only
// Connection status (#47): every source with its state, readable detail, manual reconnect and the
// reason for each disabled capability. Rows as the "Connections" panel of docs/mockups/claude-design/Main.png.
import {
  defineWidget,
  type SourceState,
  useSourceStatus,
  useWidgetActions,
} from "@hypedesk/widget-sdk";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { errorText, messageText } from "../../messages.ts";
import "./connection-status.css";

function SourceRow({ source: s }: { source: SourceState }) {
  const { t } = useTranslation();
  const { reconnect } = useWidgetActions();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const name = t("connections.name", {
    platform: t(`platforms.${s.platform}`),
    kind: t(`sourceKinds.${s.kind}`),
  });
  const unsupported = Object.entries(s.unsupported ?? {});

  const onReconnect = async () => {
    setPending(true);
    setFailure(null);
    try {
      await reconnect(s.id);
    } catch (error) {
      setFailure(errorText(t, error));
    } finally {
      setPending(false);
    }
  };

  return (
    <li className="hd-connection" aria-label={name}>
      <div className="hd-connection-row">
        <span className={`hd-dot hd-dot-${s.status}`} />
        <span className="hd-connection-name">{t(`platforms.${s.platform}`)}</span>
        <span className="hd-muted">
          {t(`sourceKinds.${s.kind}`)} · {t(`connectionStatus.${s.status}`)}
        </span>
        <button
          type="button"
          className="hd-icon-button hd-connection-reconnect"
          aria-label={t("connections.reconnect", { name })}
          title={t("connections.reconnect", { name })}
          disabled={pending}
          onClick={onReconnect}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 11-2.6-6.4L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
        </button>
      </div>
      {s.detail && <p className="hd-connection-detail hd-muted">{messageText(t, s.detail)}</p>}
      {failure && (
        <p className="hd-connection-detail hd-error" role="alert">
          {t("connections.reconnectFailed", { message: failure })}
        </p>
      )}
      {unsupported.length > 0 && (
        <details className="hd-connection-detail">
          <summary className="hd-muted">
            {t("connections.unavailable", { count: unsupported.length })}
          </summary>
          <ul>
            {unsupported.map(([cap, reason]) => (
              <li key={cap}>
                {t(`connections.capabilities.${cap}`)}: {messageText(t, reason)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function ConnectionStatus() {
  const { t } = useTranslation();
  const sources = useSourceStatus();
  if (sources.length === 0) return <p className="hd-panel-message">{t("connections.empty")}</p>;
  return (
    <ul className="hd-connections" aria-label={t("connections.sources")}>
      {sources.map((s) => (
        <SourceRow key={s.id} source={s} />
      ))}
    </ul>
  );
}

export const connectionStatus = defineWidget({
  id: "core.connection-status",
  name: "Connection status",
  description: "State of every source, with manual reconnect.",
  icon: "plug",
  category: "utility",
  minSize: { width: 200, height: 80 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: ConnectionStatus,
});
