// SPDX-License-Identifier: AGPL-3.0-only
// "Test alerts" for an overlay widget (#344): one select with every variation (type, platform and
// amount tier) instead of one button per variation. "Test live" goes through the core queue and
// shows on stream; in the overlay editor, "Test" fires into its preview only (#410).
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import type { alertTests } from "./OverlayFieldsForm.tsx";

type AlertTest = ReturnType<typeof alertTests>[number];

export function AlertTestPicker({
  id,
  tests,
  onTest,
  onTestLive,
}: {
  id: string;
  tests: AlertTest[];
  /** Into the editor's preview. Undefined: no preview here; null: the preview is not ready. */
  onTest?: ((test: AlertTest) => Promise<unknown>) | null;
  /** Through the alert queue, on stream. */
  onTestLive(test: AlertTest): Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState(0);
  const selectId = `hd-alert-test-${id}`;
  const hintId = `${selectId}-live`;
  const label = (test: AlertTest) =>
    t("overlayWidgets.test.option", {
      type: t(`activity-feed.settings.types.options.${test.type}`, { defaultValue: test.type }),
      platform: t(`activity-feed.settings.platforms.options.${test.platform}`, {
        defaultValue: test.platform,
      }),
    }) +
    (test.amount === undefined
      ? ""
      : ` · ${test.maxAmount ? `${test.amount}–${test.maxAmount}` : `${test.amount}+`}`);
  const current = tests[picked] ?? tests[0];
  return (
    <div className="hd-field-row hd-alert-test">
      <label htmlFor={selectId}>{t("overlayWidgets.test.pick")}</label>
      <select
        id={selectId}
        className="hd-input"
        value={Math.min(picked, tests.length - 1)}
        onChange={(e) => setPicked(Number(e.target.value))}
      >
        {tests.map((test, n) => (
          <option key={`${test.type}|${test.platform}|${test.amount ?? 0}`} value={n}>
            {label(test)}
          </option>
        ))}
      </select>
      {onTest !== undefined && (
        <ActionButton disabled={!current || !onTest} onAction={() => current && onTest?.(current)}>
          {t("overlayWidgets.test.button")}
        </ActionButton>
      )}
      <ActionButton
        disabled={!current}
        aria-describedby={hintId}
        onAction={() => current && onTestLive(current)}
      >
        {t("overlayWidgets.test.live")}
      </ActionButton>
      <p id={hintId} className="hd-muted hd-alert-test-hint">
        {t("overlayWidgets.test.liveHint")}
      </p>
    </div>
  );
}
