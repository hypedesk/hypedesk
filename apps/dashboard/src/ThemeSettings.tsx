// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Appearance (#41): installed themes, import (drop, paste, URL) with live preview,
// and export of the active theme.
import { type Theme, toCssVariables, validateTheme } from "@hypedesk/theme-kit";
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import { activeTheme, type ThemeController, ThemeRequestError } from "./themes.ts";
import "./themes.css";

const MAX_BYTES = 256 * 1024;

type Problem = { message: string; errors?: string[] };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

export function ThemeSettings({ themes }: { themes: ThemeController }) {
  const { t } = useTranslation();
  const state = useSyncExternalStore(themes.subscribe, themes.get);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [urlOpen, setUrlOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [dragging, setDragging] = useState(false);
  const active = activeTheme(state);
  const shown = state.preview ?? active.theme;

  // Leaving the panel drops an unsaved preview.
  useEffect(() => () => themes.preview(null), [themes]);

  const fail = (error: unknown) =>
    setProblem({
      message:
        error instanceof ThemeRequestError
          ? t(`themes.errors.${error.code}`, {
              defaultValue: t("themes.errors.unknown", { code: error.code }),
              status: error.detail.status,
            })
          : t("themes.errors.unreachable"),
      errors: error instanceof ThemeRequestError ? error.detail.errors : undefined,
    });

  /** Previews `text`; `false` when it is not a theme (the problem alert says why). */
  const load = (text: string) => {
    themes.preview(null);
    const invalid = (problem: Problem) => {
      setProblem(problem);
      return false;
    };
    if (new Blob([text]).size > MAX_BYTES)
      return invalid({ message: t("themes.errors.too_large") });
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return invalid({ message: t("themes.errors.invalid_json") });
    }
    const result = validateTheme(data);
    if (!result.ok)
      return invalid({ message: t("themes.errors.invalid_theme"), errors: result.errors });
    setProblem(null);
    themes.preview(result.theme);
    return true;
  };

  // `false` from these ends the ActionButton in its error state; the problem alert has the text.
  const paste = async () => {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setProblem({ message: t("themes.errors.clipboard") });
      throw new Error("clipboard");
    }
    return load(text);
  };

  const urlForm = useRef<HTMLFormElement>(null);
  const fromUrl = async () => {
    // The button runs the action, so the browser's required/https check must be asked for.
    if (!urlForm.current?.reportValidity()) return false;
    try {
      if (!load(await themes.fetchUrl(url.trim()))) return false;
      setUrlOpen(false);
    } catch (error) {
      themes.preview(null);
      fail(error);
      throw error;
    }
  };

  // The problem alert shows the failure; the rethrow lets the ActionButton know.
  const run = (task: Promise<void>) =>
    task.then(
      () => setProblem(null),
      (error) => {
        fail(error);
        throw error;
      },
    );

  return (
    <section className="hd-themes" aria-labelledby="hd-themes-title">
      <div className="hd-themes-head">
        <div>
          <h3 id="hd-themes-title">{t("themes.title")}</h3>
          <p className="hd-muted">{t("themes.subtitle")}</p>
        </div>
        <button
          type="button"
          className="hd-button"
          onClick={() =>
            download(
              `theme-${active.id.replace(/^builtin:/, "")}.json`,
              `${JSON.stringify(active.theme, null, 2)}\n`,
            )
          }
        >
          {t("themes.export")}
        </button>
      </div>

      <ul className="hd-theme-grid">
        {state.themes.map((entry) => {
          const isActive = entry.id === state.active;
          const tags = [
            isActive && t("themes.active"),
            t(entry.official ? "themes.official" : "themes.imported"),
          ];
          return (
            <li key={entry.id}>
              <ActionButton
                className="hd-theme-card"
                // The pressed card is the feedback; errors show in the alert below.
                doneLabel={null}
                errorLabel={null}
                aria-pressed={isActive}
                onAction={async () => {
                  if (!isActive) await run(themes.activate(entry.id));
                }}
              >
                <span
                  className="hd-theme-swatch"
                  style={toCssVariables(entry.theme) as CSSProperties}
                  aria-hidden="true"
                >
                  <span className="hd-theme-swatch-side" />
                  <span className="hd-theme-swatch-main">
                    <span className="hd-theme-swatch-line" />
                    <span className="hd-theme-swatch-accent" />
                  </span>
                </span>
                <span className="hd-theme-card-name">{entry.theme.name}</span>
                <span className="hd-theme-card-tags">{tags.filter(Boolean).join(" · ")}</span>
              </ActionButton>
            </li>
          );
        })}
      </ul>

      {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target; Paste and From URL are the keyboard paths. */}
      <div
        className="hd-theme-import"
        data-dragging={dragging || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (!file) return;
          if (file.size > MAX_BYTES) return setProblem({ message: t("themes.errors.too_large") });
          file.text().then(load);
        }}
        onPaste={(e) => load(e.clipboardData.getData("text"))}
      >
        <div>
          <strong>{t("themes.importTitle")}</strong>
          <p className="hd-muted">{t("themes.importHint")}</p>
        </div>
        <ActionButton errorLabel={null} onAction={paste}>
          {t("themes.paste")}
        </ActionButton>
        <button
          type="button"
          className="hd-button"
          aria-expanded={urlOpen}
          onClick={() => setUrlOpen(!urlOpen)}
        >
          {t("themes.fromUrl")}
        </button>
      </div>

      {urlOpen && (
        <form
          ref={urlForm}
          className="hd-theme-url"
          onSubmit={(e) => {
            e.preventDefault(); // the submit button's onAction does the work
          }}
        >
          <input
            className="hd-input"
            type="url"
            required
            pattern="https://.*"
            placeholder="https://"
            aria-label={t("themes.urlLabel")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <ActionButton type="submit" errorLabel={null} onAction={fromUrl}>
            {t("themes.load")}
          </ActionButton>
        </form>
      )}

      {problem && (
        <div className="hd-theme-errors" role="alert">
          <strong>{problem.message}</strong>
          {problem.errors && (
            <ul>
              {problem.errors.map((e) => (
                <li key={e} className="hd-mono">
                  {e}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <figure className="hd-theme-json">
        <figcaption>
          <span>{state.preview ? t("themes.previewing", { name: shown.name }) : shown.name}</span>
          <span className="hd-theme-valid">{t("themes.valid")}</span>
          {state.preview && (
            <>
              <button type="button" className="hd-button" onClick={() => themes.preview(null)}>
                {t("themes.discard")}
              </button>
              <ActionButton
                className="hd-button hd-button-primary"
                errorLabel={null}
                onAction={() => run(themes.install(state.preview as Theme))}
              >
                {t("themes.apply")}
              </ActionButton>
            </>
          )}
        </figcaption>
        {/* Its own scroll box, so a keyboard user must be able to focus it (axe scrollable-region-focusable). */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region, see above */}
        <pre className="hd-mono" tabIndex={0}>
          {JSON.stringify(shown, null, 2)}
        </pre>
      </figure>
    </section>
  );
}
