// SPDX-License-Identifier: AGPL-3.0-only
// One overlay-widget instance as a compact row (#344): its name (click to rename), its URL with a
// copy button, "Edit" (the full-screen editor, #409) and a "⋯" actions menu (Rename, Remove). The
// instance name is only in the accessible names, so the visible labels stay short.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionsMenu } from "../../components/ActionsMenu.tsx";
import { ActionButton, CopyableCode } from "../../components/action.tsx";
import { InlineRename } from "../../components/InlineRename.tsx";
import { CopyIcon } from "../../components/icons.tsx";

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
}: {
  instance: Instance;
  onRename(name: string): Promise<unknown>;
  onRemove(): Promise<unknown>;
  onEdit(): void;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const menuId = `hd-widget-menu-${i.id}`;

  const startRename = () => setRenaming(true);
  return (
    <div className="hd-instance-row">
      {renaming ? (
        <InlineRename
          className="hd-instance-rename"
          label={t("overlayWidgets.instanceName")}
          value={i.name}
          maxLength={100}
          buttons={{ save: t("overlayWidgets.save"), cancel: t("overlayWidgets.install.cancel") }}
          onSave={async (name) => {
            if (name.trim() !== i.name) await onRename(name.trim());
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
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
      <CopyableCode
        id={`hd-widget-url-${i.id}`}
        text={i.url}
        code={{ className: "hd-instance-url", title: i.url }}
        className="hd-button hd-button-primary"
        aria-label={t("overlayWidgets.copyUrl", { name: i.name })}
      >
        <CopyIcon />
        {t("overlayWidgets.copyUrlShort")}
      </CopyableCode>
      <button
        type="button"
        className="hd-button"
        aria-label={t("overlayWidgets.edit", { name: i.name })}
        onClick={onEdit}
      >
        {t("overlayWidgets.editShort")}
      </button>
      <ActionsMenu id={menuId} label={t("overlayWidgets.actions", { name: i.name })}>
        {(close) => (
          <>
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
