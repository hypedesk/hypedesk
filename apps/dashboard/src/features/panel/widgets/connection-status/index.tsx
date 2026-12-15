// SPDX-License-Identifier: AGPL-3.0-only
// Connection status (#47): every source with its state, readable detail, manual reconnect and the
// reason for each disabled capability. Rows as the "Connections" panel of docs/mockups/claude-design/Main.png.
import { EmptyState, ErrorText, StatusDot } from "@hypedesk/ui";
import {
  defineWidget,
  type SourceState,
  useSourceStatus,
  useWidgetActions,
} from "@hypedesk/widget-sdk";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton } from "../../../../components/action.tsx";
import { errorText, messageText } from "../../../../lib/messages.ts";
import { NavigateContext } from "../../../../lib/routes.ts";
import "./connection-status.css";

function SourceRow({ source: s }: { source: SourceState }) {
  const { t } = useTranslation();
  const { reconnect } = useWidgetActions();
  const [failure, setFailure] = useState<string | null>(null);
  const name = t("connections.name", {
    platform: t(`platforms.${s.platform}`),
    kind: t(`sourceKinds.${s.kind}`),
  });
  const unsupported = Object.entries(s.unsupported ?? {});

  const onReconnect = async () => {
    setFailure(null);
    try {
      await reconnect(s.id);
    } catch (error) {
      setFailure(errorText(t, error));
      throw error;
    }
  };

  return (
    <li className="hd-connection" aria-label={name}>
      <div className="hd-connection-row">
        <StatusDot status={s.status} />
        <span className="hd-connection-name">{t(`platforms.${s.platform}`)}</span>
        <span className="hd-muted">
          {t(`sourceKinds.${s.kind}`)} · {t(`connectionStatus.${s.status}`)}
        </span>
        <ActionButton
          className="hd-icon-button hd-connection-reconnect"
          errorLabel={null}
          aria-label={t("connections.reconnect", { name })}
          title={t("connections.reconnect", { name })}
          onAction={onReconnect}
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
        </ActionButton>
      </div>
      {s.detail && <p className="hd-connection-detail hd-muted">{messageText(t, s.detail)}</p>}
      {failure && (
        <ErrorText className="hd-connection-detail">
          {t("connections.reconnectFailed", { message: failure })}
        </ErrorText>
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
  const navigate = useContext(NavigateContext);
  // Setup is offered while something is missing or down: it lives in Connections → Sources (issue 441).
  const down = sources.length === 0 || sources.some((s) => s.status !== "connected");
  const setup = navigate && down && (
    <button
      type="button"
      className="hd-connections-setup"
      onClick={() => navigate({ section: "connections", page: "sources" })}
    >
      {t("connections.setup")}
      <span aria-hidden="true"> →</span>
    </button>
  );
  return (
    <div className="hd-connections-widget">
      {sources.length === 0 ? (
        <EmptyState className="hd-panel-message">{t("connections.empty")}</EmptyState>
      ) : (
        <ul className="hd-connections" aria-label={t("connections.sources")}>
          {sources.map((s) => (
            <SourceRow key={s.id} source={s} />
          ))}
        </ul>
      )}
      {setup}
    </div>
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
