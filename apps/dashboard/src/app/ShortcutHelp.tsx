// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard shortcuts overlay (#68), opened with ? or Ctrl+/.
import { Modal } from "@hypedesk/ui";
import { useTranslation } from "react-i18next";
import type { Shortcut } from "./shortcuts.ts";

export function ShortcutHelp({
  shortcuts,
  onClose,
}: {
  shortcuts: readonly Shortcut[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Over another surface (a widget's settings), Escape closes this one first.
  return (
    <Modal
      className="hd-shortcut-help"
      title={t("shortcuts.title")}
      onClose={onClose}
      closeLabel={t("close")}
    >
      <dl className="hd-modal-body hd-shortcut-list">
        {shortcuts.map((s) => (
          <div key={s.id}>
            <dt>{t(`shortcuts.actions.${s.id}`)}</dt>
            <dd>
              {(s.label ? [s.label] : s.keys).map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="hd-muted hd-shortcut-hint">{t("shortcuts.hint")}</p>
    </Modal>
  );
}
