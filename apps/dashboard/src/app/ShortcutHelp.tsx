// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard shortcuts overlay (#68), opened with ? or Ctrl+/.
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDismiss } from "../components/dismiss.ts";
import type { Shortcut } from "./shortcuts.ts";

export function ShortcutHelp({
  shortcuts,
  onClose,
}: {
  shortcuts: readonly Shortcut[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const close = useRef<HTMLButtonElement>(null);
  // Over another surface (a widget's settings), Escape closes this one first.
  useDismiss(onClose);
  useEffect(() => close.current?.focus(), []);
  return (
    <div className="hd-modal-backdrop">
      <div
        className="hd-modal hd-shortcut-help"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hd-shortcuts-title"
      >
        <header className="hd-modal-header">
          <h2 id="hd-shortcuts-title">{t("shortcuts.title")}</h2>
          <button
            ref={close}
            type="button"
            className="hd-icon-button"
            aria-label={t("close")}
            onClick={onClose}
          >
            ×
          </button>
        </header>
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
      </div>
    </div>
  );
}
