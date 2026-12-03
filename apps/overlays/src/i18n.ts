// SPDX-License-Identifier: AGPL-3.0-only
// Overlay translations (#37). An OBS Browser Source picks its language in the URL: `?lang=es`.
import i18next from "i18next";
import en from "./locales/en.json";
import es from "./locales/es.json";

const resources = { en: { translation: en }, es: { translation: es } };
export type Language = keyof typeof resources;

export const overlayLanguage = (search: string): Language => {
  const lang = new URLSearchParams(search).get("lang");
  return lang && lang in resources ? (lang as Language) : "en";
};

export function createI18n(lng: Language) {
  const i18n = i18next.createInstance();
  i18n.init({
    resources,
    lng,
    fallbackLng: "en",
    supportedLngs: Object.keys(resources),
    initAsync: false,
    // Escaping is the renderer's job (React escapes its output).
    interpolation: { escapeValue: false },
  });
  return i18n;
}
