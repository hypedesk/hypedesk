// SPDX-License-Identifier: AGPL-3.0-only
// In-app update banner (#227): "Version X available — Install / Later". The core only serves
// /api/update in the installed Windows build, so anywhere else (dev, macOS) this renders nothing.
// Install: the core downloads and verifies the installer, starts it and stops; the page waits for
// the new core to answer and reloads.
import type { Message } from "@hypedesk/widget-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { messageText } from "./messages.ts";

type UpdateState =
  | { status: "none" }
  | { status: "available" | "downloading"; version: string; notesUrl: string }
  | { status: "error"; version: string; notesUrl: string; error: Message };

const RECHECK_MS = 30 * 60 * 1000;
// Module-level so it is stable: `poll` depends on it.
const reloadPage = () => location.reload();

export function UpdateBanner({
  base = location.origin,
  fetch: http = fetch,
  reload = reloadPage,
  pollMs = 2000,
}: {
  base?: string;
  fetch?: typeof fetch;
  reload?: () => void;
  /** How often to poll while an install runs. */
  pollMs?: number;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<UpdateState | null>(null);
  const [hidden, setHidden] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const restartingRef = useRef(false);
  const installing = restarting || state?.status === "downloading";

  const poll = useCallback(async () => {
    try {
      const res = await http(`${base}/api/update`);
      if (restartingRef.current) return reload();
      setState(res.ok ? await res.json() : null);
    } catch {
      // While installing, a core that stops answering is the installer at work.
      setState((s) => {
        if (s?.status === "downloading") {
          restartingRef.current = true;
          setRestarting(true);
        }
        return s;
      });
    }
  }, [base, http, reload]);

  useEffect(() => void poll(), [poll]);
  useEffect(() => {
    const id = setInterval(() => void poll(), installing ? pollMs : RECHECK_MS);
    return () => clearInterval(id);
  }, [poll, installing, pollMs]);

  const install = async () => {
    if (!state || state.status === "none") return;
    setState({ status: "downloading", version: state.version, notesUrl: state.notesUrl });
    const res = await http(`${base}/api/update/install`, { method: "POST" }).catch(() => null);
    if (!res?.ok) void poll();
  };

  if (!state || state.status === "none" || (hidden && !installing)) return null;
  const { version } = state;
  return (
    <div className="hd-update">
      <span role="status">
        {restarting
          ? t("update.installing")
          : installing
            ? t("update.downloading", { version })
            : t("update.available", { version })}
      </span>
      {state.status === "error" && (
        <span role="alert" className="hd-error">
          {messageText(t, state.error)}
        </span>
      )}
      {!installing && (
        <>
          <a href={state.notesUrl} target="_blank" rel="noreferrer">
            {t("update.notes")}
          </a>
          <button
            type="button"
            className="hd-button hd-button-primary"
            onClick={() => void install()}
          >
            {t("update.install")}
          </button>
          <button type="button" className="hd-button" onClick={() => setHidden(true)}>
            {t("update.later")}
          </button>
        </>
      )}
    </div>
  );
}
