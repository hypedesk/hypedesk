// SPDX-License-Identifier: AGPL-3.0-only
// App chrome (#133): status bar (sources, core address, theme). Data comes from the same host hooks
// widgets use.
import { type Message, type Store, useSourceStatus } from "@hypedesk/widget-sdk";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { ContextName } from "../features/panel/layouts/layout.ts";

export interface StatusBarProps {
  context: ContextName;
  coreAddress: string;
  themeName: string;
  coreConnected: Store<boolean>;
  /** A failing (or just recovered) layout save (#209), from the layout store. */
  saveMessage?: Message;
  /** Opens (or focuses) the Connection status panel (#200). */
  onOpenConnections(): void;
}

export function StatusBar(props: StatusBarProps) {
  const { t } = useTranslation();
  const sources = useSourceStatus();
  const online = useSyncExternalStore(props.coreConnected.subscribe, props.coreConnected.get);
  const compact = props.context !== "desktop";
  const connected = sources.filter((s) => s.status === "connected").length;

  return (
    <footer className="hd-statusbar">
      {online ? (
        sources.map((s) => {
          const label = t("sourceState", {
            platform: t(`platforms.${s.platform}`),
            kind: t(`sourceKinds.${s.kind}`),
            status: t(`connectionStatus.${s.status}`),
          });
          return (
            <button
              key={s.id}
              type="button"
              className="hd-source"
              title={label}
              aria-label={t("sourceDetails", { source: label })}
              onClick={props.onOpenConnections}
            >
              <span className={`hd-dot hd-dot-${s.status}`} />
              {!compact && label}
            </button>
          );
        })
      ) : (
        <span className="hd-source">
          <span className="hd-dot hd-dot-error" />
          {t("coreOffline")}
        </span>
      )}
      {props.saveMessage && (
        <span className="hd-source" role="status">
          <span
            className={`hd-dot hd-dot-${props.saveMessage.code === "layoutSave.recovered" ? "connected" : "error"}`}
          />
          {t(props.saveMessage.code, props.saveMessage.params ?? {})}
        </span>
      )}
      {compact && online && sources.length > 0 && (
        <span
          className="hd-mono"
          title={t("sourcesSummary.title", { connected, total: sources.length })}
        >
          {t("sourcesSummary.short", { connected, total: sources.length })}
        </span>
      )}
      <div className="hd-spacer" />
      {!compact && (
        <>
          <span className="hd-mono">{t("coreAddress", { address: props.coreAddress })}</span>
          <span>{t("themeName", { name: props.themeName })}</span>
        </>
      )}
    </footer>
  );
}
