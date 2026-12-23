// SPDX-License-Identifier: AGPL-3.0-only
// UI translations (#37): English is the default and the fallback; locales/en.json is the source of truth.
import { storage } from "@hypedesk/ui";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { z } from "zod";
import { en as zodEn, es as zodEs } from "zod/locales";
import en from "./locales/en.json";
import es from "./locales/es.json";

/** Each language is named in itself, so anyone can find theirs. */
export const languages = { en: "English", es: "Español" } as const;
export type Language = keyof typeof languages;

// ponytail: localStorage until settings persistence lands (#24).
const STORAGE_KEY = "hypedesk.language";

/** The stored choice, else the browser's (OS) language when it is Spanish, else English (#290). */
export const initialLanguage = (stored: string | null | undefined, browser?: string): Language => {
  if (stored && stored in languages) return stored as Language;
  return browser?.toLowerCase().split(/[-_]/)[0] === "es" ? "es" : "en";
};

export const i18n = i18next.createInstance();
i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
  lng: initialLanguage(storage.get(STORAGE_KEY), globalThis.navigator?.language),
  fallbackLng: "en",
  supportedLngs: Object.keys(languages),
  initAsync: false,
  // React escapes output itself.
  interpolation: { escapeValue: false },
});

const syncHtmlLang = (lng: string) => {
  if (typeof document !== "undefined") document.documentElement.lang = lng;
  // Settings validation messages (#39) come from zod; its config is global, like the UI language.
  z.config(lng === "es" ? zodEs() : zodEn());
};
syncHtmlLang(i18n.language);
i18n.on("languageChanged", syncHtmlLang);

export function setLanguage(lng: Language) {
  i18n.changeLanguage(lng);
  storage.set(STORAGE_KEY, lng);
}

/**
 * A widget's display name: built-in widgets are translated (`widgetNames.<id>`), others use their
 * own `name`. Never the id: an unknown widget is "Unknown widget".
 */
export const widgetName = (widgetId: string, name?: string) =>
  i18n.t(`widgetNames.${widgetId}`, { defaultValue: name ?? i18n.t("unknownWidgetTitle") });

/** The same for the catalog's description: translated when built in, else the widget's own (#525). */
export const widgetDescription = (widgetId: string, description = "") =>
  i18n.t(`widgetDescriptions.${widgetId}`, { defaultValue: description });
