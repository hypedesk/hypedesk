// SPDX-License-Identifier: AGPL-3.0-only
// One overlay-widget instance as a compact row (#344): its name (click to rename), its URL with a
// copy button, and a "⋯" actions menu (Settings, Rename, Remove). The instance name is only in the
// accessible names, so the visible labels stay short.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionsMenu } from "./ActionsMenu.tsx";
import { ActionButton, CopyButton } from "./action.tsx";

export interface Instance {
  id: string;
  name: string;
  url: string;
}

export function InstanceRow({
  instance: i,
  onRename,
  onRemove,
  onEdit,
  editing,
}: {
  instance: Instance;
  onRename(name: string): Promise<unknown>;
  onRemove(): Promise<unknown>;
  onEdit(): void;
  editing: boolean;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(i.name);
  const save = useRef<HTMLButtonElement>(null);
  const urlId = `hd-widget-url-${i.id}`;
  const menuId = `hd-widget-menu-${i.id}`;

  const startRename = () => {
    setName(i.name);
    setRenaming(true);
  };
  return (
    <div className="hd-instance-row">
      {renaming ? (
        <span className="hd-instance-rename">
          <input
            className="hd-input"
            aria-label={t("overlayWidgets.instanceName")}
            value={name}
            maxLength={100}
            // biome-ignore lint/a11y/noAutofocus: rename starts from an explicit action.
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save.current?.click();
              if (e.key !== "Escape") return;
              e.preventDefault(); // cancels the rename, not the settings view
              setRenaming(false);
            }}
          />
          <ActionButton
            ref={save}
            disabled={!name.trim()}
            onAction={async () => {
              if (name.trim() !== i.name) await onRename(name.trim());
              setRenaming(false);
            }}
          >
            {t("overlayWidgets.save")}
          </ActionButton>
          <button type="button" className="hd-button" onClick={() => setRenaming(false)}>
            {t("overlayWidgets.install.cancel")}
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="hd-instance-name"
          title={t("overlayWidgets.renameHint")}
          onClick={startRename}
        >
          {i.name}
        </button>
      )}
      <code id={urlId} className="hd-instance-url" title={i.url}>
        {i.url}
      </code>
      <CopyButton
        text={i.url}
        target={urlId}
        className="hd-button hd-button-primary"
        aria-label={t("overlayWidgets.copyUrl", { name: i.name })}
      >
        <CopyIcon />
        {t("overlayWidgets.copyUrlShort")}
      </CopyButton>
      <ActionsMenu id={menuId} label={t("overlayWidgets.actions", { name: i.name })}>
        {(close) => (
          <>
            <button
              type="button"
              className="hd-menu-item"
              aria-label={t("overlayWidgets.settings", { name: i.name })}
              aria-pressed={editing}
              onClick={() => {
                close();
                onEdit();
              }}
            >
              {t("overlayWidgets.settingsShort")}
            </button>
            <button
              type="button"
              className="hd-menu-item"
              aria-label={t("overlayWidgets.renameInstance", { name: i.name })}
              onClick={() => {
                close();
                startRename();
              }}
            >
              {t("overlayWidgets.rename")}
            </button>
            <ActionButton
              className="hd-menu-item hd-danger"
              aria-label={t("overlayWidgets.removeInstance", { name: i.name })}
              confirm={t("overlayWidgets.removeInstanceConfirm", { name: i.name })}
              onAction={onRemove}
            >
              {t("overlayWidgets.removeShort")}
            </ActionButton>
          </>
        )}
      </ActionsMenu>
    </div>
  );
}

function CopyIcon() {
  return (
    <svg
      className="hd-copy-icon"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
    >
      <rect x="9" y="9" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
