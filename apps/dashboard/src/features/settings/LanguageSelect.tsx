// SPDX-License-Identifier: AGPL-3.0-only
// The UI language picker (#37), shared by Settings and the first step of the onboarding wizard.
import { FormField } from "@hypedesk/ui";
import { useTranslation } from "react-i18next";
import { type Language, languages, setLanguage } from "../../lib/i18n.ts";

export function LanguageSelect() {
  const { t, i18n } = useTranslation();
  return (
    <FormField label={t("language")}>
      {(a11y) => (
        <select
          {...a11y}
          className="hd-input"
          value={i18n.resolvedLanguage}
          onChange={(e) => setLanguage(e.target.value as Language)}
        >
          {Object.entries(languages).map(([code, name]) => (
            <option key={code} value={code} lang={code}>
              {name}
            </option>
          ))}
        </select>
      )}
    </FormField>
  );
}
