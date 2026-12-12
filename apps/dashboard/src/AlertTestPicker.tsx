// SPDX-License-Identifier: AGPL-3.0-only
// "Test alerts" for an overlay widget (#344): one select with every variation (type, platform and
// amount tier) and a single Test button, instead of one button per variation.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import type { alertTests } from "./WidgetFieldsForm.tsx";

type AlertTest = ReturnType<typeof alertTests>[number];

export function AlertTestPicker({
  id,
  tests,
  onTest,
}: {
  id: string;
  tests: AlertTest[];
  onTest(test: AlertTest): Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState(0);
  const selectId = `hd-alert-test-${id}`;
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
      <ActionButton disabled={!current} onAction={() => current && onTest(current)}>
        {t("overlayWidgets.test.button")}
      </ActionButton>
    </div>
  );
}
