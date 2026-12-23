// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Keyboard shortcuts → While you play (#232): keys that work while a game has focus. The
// desktop app registers them; this page picks the combinations and shows what the app could register.
import { ErrorText } from "@hypedesk/ui";
import { type KeyboardEvent, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../../components/Card.tsx";
import { useCoreResource } from "../../lib/use-core-resource.ts";

const ACTIONS = ["skipAlert", "toggleAlerts", "clipMarker"] as const;
type Action = (typeof ACTIONS)[number];
type Keys = Partial<Record<Action, string>>;
/** `app` is the desktop app's last report; absent while it is not running. */
type State = { keys: Keys; app?: { registered: Keys; failed: Keys } };

const POLL_MS = 2000;

/**
 * The combination of a key press as the core stores it, an error code, or undefined while only
 * modifiers are down. Letters follow the keyboard's layout, like the OS does.
 */
function comboOf(e: KeyboardEvent): { combo: string } | { error: "invalid" | "types" } | undefined {
  if (["Control", "Alt", "AltGraph", "Shift", "Meta"].includes(e.key)) return undefined;
  const typed = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1];
  const key =
    typed && /^[a-z]$/i.test(e.key)
      ? e.key.toUpperCase()
      : (typed ?? /^F\d+$/.exec(e.code)?.[0] ?? e.code.replace(/^Numpad(?=\d$)/, "Num"));
  // Ctrl+Alt is AltGr on many layouts: registering Ctrl+Alt+Q would take "@" from a Spanish keyboard.
  const altGr = e.ctrlKey && e.altKey && !e.shiftKey && e.key.length === 1;
  if (typed && altGr && e.key.toUpperCase() !== key) return { error: "types" };
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  const known = /^(?:[A-Z0-9]|Num\d|F(?:[1-9]|1\d|2[0-4]))$/.test(key);
  if (
    !known ||
    e.metaKey ||
    (mods.length < 2 && !(mods.length === 0 && /^F(?:1[3-9]|2)/.test(key)))
  )
    return { error: "invalid" };
  return { combo: [...mods, key].join("+") };
}

export function GlobalShortcuts() {
  const { t } = useTranslation();
  const { data, failed, reload, mutate } = useCoreResource<State>("global-shortcuts");
  const [listening, setListening] = useState<Action>();
  const [saving, setSaving] = useState<Action>();
  const [error, setError] = useState<{ action: Action; text: string }>();
  const reasonId = useId();
  useEffect(() => {
    // `failed` shows it.
    const id = setInterval(() => void reload().catch(() => {}), POLL_MS);
    return () => clearInterval(id);
  }, [reload]);

  const keys = data?.keys ?? {};
  const app = data?.app;
  const name = (a: Action) => t(`globalShortcuts.actions.${a}`);

  const save = async (action: Action, combo?: string) => {
    setListening(undefined);
    setError(undefined);
    setSaving(action);
    const { [action]: _, ...rest } = keys;
    const ok = await mutate("PUT", "global-shortcuts", combo ? { ...rest, [action]: combo } : rest);
    setSaving(undefined);
    if (!ok) setError({ action, text: t("globalShortcuts.saveFailed") });
  };

  const onKeyDown = (action: Action) => (e: KeyboardEvent) => {
    if (listening !== action) return;
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey) return; // Moves on; losing focus cancels.
    // The app's own shortcuts skip a key that was already handled.
    e.preventDefault();
    if (e.key === "Escape") return setListening(undefined);
    const pressed = comboOf(e);
    if (!pressed) return;
    if ("error" in pressed)
      return setError({ action, text: t(`globalShortcuts.${pressed.error}`) });
    const { combo } = pressed;
    const other = ACTIONS.find((a) => a !== action && keys[a] === combo);
    if (other)
      return setError({ action, text: t("globalShortcuts.used", { combo, action: name(other) }) });
    void save(action, combo);
  };

  const status = (a: Action) => {
    if (saving === a) return t("globalShortcuts.saving");
    if (!keys[a] || !app || app.failed[a] === keys[a]) return null;
    return t(app.registered[a] === keys[a] ? "globalShortcuts.active" : "globalShortcuts.applying");
  };

  return (
    <Card title={t("globalShortcuts.title")} hint={t("globalShortcuts.hint")}>
      {data && !app && (
        <p id={reasonId} role="note">
          {t("globalShortcuts.noApp")}
        </p>
      )}
      <ul className="hd-rows">
        {ACTIONS.map((a) => {
          const combo = keys[a];
          const taken = combo && app?.failed[a] === combo;
          return (
            <li key={a} className="hd-row">
              <div className="hd-row-main">
                <span>{name(a)}</span>
                {error?.action === a ? (
                  <ErrorText as="span">{error.text}</ErrorText>
                ) : (
                  taken && <ErrorText as="span">{t("globalShortcuts.taken", { combo })}</ErrorText>
                )}
              </div>
              <span role="status" className="hd-muted">
                {status(a)}
              </span>
              <button
                type="button"
                className="hd-button"
                disabled={!app || saving !== undefined}
                aria-describedby={app ? undefined : reasonId}
                aria-label={
                  listening === a
                    ? undefined
                    : t(combo ? "globalShortcuts.changeLabel" : "globalShortcuts.setLabel", {
                        action: name(a),
                        combo,
                      })
                }
                onClick={() => {
                  setError(undefined);
                  setListening(a);
                }}
                onKeyDown={onKeyDown(a)}
                onBlur={() => setListening((l) => (l === a ? undefined : l))}
              >
                {listening === a ? t("globalShortcuts.press") : (combo ?? t("globalShortcuts.set"))}
              </button>
              {combo && (
                <button
                  type="button"
                  className="hd-button"
                  disabled={saving !== undefined}
                  aria-label={t("globalShortcuts.clearLabel", { action: name(a) })}
                  onClick={() => void save(a)}
                >
                  {t("globalShortcuts.clear")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {app && <p className="hd-muted">{t("globalShortcuts.games")}</p>}
      {failed && !error && <ErrorText>{t("globalShortcuts.loadFailed")}</ErrorText>}
    </Card>
  );
}
