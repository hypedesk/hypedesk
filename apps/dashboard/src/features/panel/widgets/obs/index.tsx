// SPDX-License-Identifier: AGPL-3.0-only
// OBS (#62): the core's OBS connection (/api/obs), polled every few seconds. Scene list with the
// current one, click to switch; stream/record status; stats; clip markers with an optional note.
import { ErrorText, StatusDot } from "@hypedesk/ui";
import { type ConnectionStatus, defineWidget, type Message } from "@hypedesk/widget-sdk";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton } from "../../../../components/action.tsx";
import { ReconnectIcon } from "../../../../components/icons.tsx";
import { Loading } from "../../../../components/Loading.tsx";
import { oneDecimal } from "../../../../lib/format.ts";
import { errorText, messageText, sendJson } from "../../../../lib/messages.ts";
import "./obs.css";

interface ObsState {
  status: ConnectionStatus;
  detail?: Message;
  scenes?: string[];
  currentScene?: string;
  streaming?: boolean;
  recording?: boolean;
  stats?: {
    cpu: number;
    fps: number;
    renderSkipped: number;
    renderTotal: number;
    encodingSkipped: number;
    encodingTotal: number;
    dropped: number;
    droppedTotal: number;
    bitrateKbps?: number;
  };
  markers: { id: string; at: number; note?: string; timecode?: string; chapter: boolean }[];
}

const POLL_MS = 2000;

const api = <T = void>(path: string, method = "GET", body?: unknown) =>
  sendJson<T>(`/api/obs${path}`, method, body);

/** "n (x.x %)" of a frame counter. */
const frames = (n: number, total: number, lng: string) =>
  `${n} (${oneDecimal(total ? (n / total) * 100 : 0, lng)} %)`;

function Obs() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<ObsState>();
  /** The last failed read or action, shown in the alert. */
  const [failure, setFailure] = useState<unknown>(null);
  const [note, setNote] = useState("");

  // Whether `failure` came from polling: a good poll clears that one, never an action's (issue 513).
  const polled = useRef(false);
  const refresh = useCallback(
    () =>
      api<ObsState>("").then(
        (s) => {
          setState(s);
          if (polled.current) {
            polled.current = false;
            setFailure(null);
          }
        },
        (e) => {
          polled.current = true;
          setFailure(e);
        },
      ),
    [],
  );
  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  // Rethrows so the ActionButton ends in its error state; the alert says why.
  const act = async (run: () => Promise<unknown>) => {
    polled.current = false;
    setFailure(null);
    try {
      await run();
    } catch (e) {
      setFailure(e);
      throw e;
    } finally {
      await refresh();
    }
  };

  if (!state)
    return failure ? (
      <ErrorText className="hd-obs-alert">{errorText(t, failure)}</ErrorText>
    ) : (
      <Loading lines={4} />
    );

  const connected = state.status === "connected";
  const s = state.stats;
  const addMarker = () =>
    act(async () => {
      await api("/markers", "POST", note.trim() ? { note: note.trim() } : {});
      setNote("");
    });
  const time = (at: number) => new Date(at).toLocaleTimeString(i18n.language);

  return (
    <section className="hd-obs" aria-label={t("obs.label")}>
      <div className="hd-obs-head">
        <StatusDot status={state.status} />
        <span className="hd-obs-name">OBS</span>
        <span className="hd-muted">{t(`connectionStatus.${state.status}`)}</span>
        {connected && (
          <>
            <span className={state.streaming ? "hd-obs-on" : "hd-muted"}>
              {t(state.streaming ? "obs.streaming" : "obs.notStreaming")}
            </span>
            <span className={state.recording ? "hd-obs-on" : "hd-muted"}>
              {t(state.recording ? "obs.recording" : "obs.notRecording")}
            </span>
          </>
        )}
        <ActionButton
          className="hd-icon-button hd-obs-reconnect"
          errorLabel={null}
          aria-label={t("obs.reconnect")}
          title={t("obs.reconnect")}
          onAction={() => act(() => api("/reconnect", "POST"))}
        >
          <ReconnectIcon />
        </ActionButton>
      </div>

      {!connected && (
        // Principle 7: say why the scene and stats controls are missing.
        <p className="hd-muted">
          {state.detail ? messageText(t, state.detail) : t("obs.notConnected")}
        </p>
      )}

      {connected && state.scenes && (
        <ul className="hd-obs-scenes" aria-label={t("obs.scenes")}>
          {state.scenes.map((name) => (
            <li key={name}>
              <ActionButton
                className={
                  name === state.currentScene ? "hd-button hd-button-primary" : "hd-button"
                }
                aria-pressed={name === state.currentScene}
                errorLabel={null}
                doneLabel={name}
                onAction={() => act(() => api("/scene", "POST", { scene: name }))}
              >
                {name}
              </ActionButton>
            </li>
          ))}
        </ul>
      )}

      {connected && s && (
        <ul className="hd-obs-stats" aria-label={t("obs.stats")}>
          <li>
            <span className="hd-muted">{t("obs.cpu")}</span>{" "}
            <span>{`${oneDecimal(s.cpu, i18n.language)} %`}</span>
          </li>
          <li>
            <span className="hd-muted">{t("obs.fps")}</span>{" "}
            <span>{oneDecimal(s.fps, i18n.language)}</span>
          </li>
          <li>
            <span className="hd-muted">{t("obs.dropped")}</span>{" "}
            <span>{frames(s.dropped, s.droppedTotal, i18n.language)}</span>
          </li>
          <li>
            <span className="hd-muted">{t("obs.skippedEncoding")}</span>{" "}
            <span>{frames(s.encodingSkipped, s.encodingTotal, i18n.language)}</span>
          </li>
          <li>
            <span className="hd-muted">{t("obs.skippedRendering")}</span>{" "}
            <span>{frames(s.renderSkipped, s.renderTotal, i18n.language)}</span>
          </li>
          <li>
            <span className="hd-muted">{t("obs.bitrate")}</span>{" "}
            <span>{s.bitrateKbps === undefined ? "–" : `${s.bitrateKbps} kb/s`}</span>
          </li>
        </ul>
      )}

      {/* Enter in the note clicks the submit button, which runs the action. */}
      <form className="hd-obs-marker" onSubmit={(e: FormEvent) => e.preventDefault()}>
        <input
          className="hd-input"
          aria-label={t("obs.markerNote")}
          placeholder={t("obs.markerNotePlaceholder")}
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <ActionButton type="submit" errorLabel={null} onAction={addMarker}>
          {t("obs.addMarker")}
        </ActionButton>
      </form>

      {failure != null && <ErrorText className="hd-obs-alert">{errorText(t, failure)}</ErrorText>}

      {state.markers.length > 0 && (
        <ul className="hd-obs-markers" aria-label={t("obs.markers")}>
          {state.markers.toReversed().map((m) => (
            <li key={m.id}>
              <time className="hd-mono" dateTime={new Date(m.at).toISOString()}>
                {time(m.at)}
              </time>
              {m.timecode && (
                <span className="hd-mono hd-muted">{t("obs.timecode", { tc: m.timecode })}</span>
              )}
              {m.note && <span>{m.note}</span>}
              {m.chapter && <span className="hd-obs-on">{t("obs.chapter")}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export const obs = defineWidget({
  id: "core.obs",
  name: "OBS",
  description: "OBS scenes, stream and record status, stats and clip markers.",
  icon: "video",
  category: "utility",
  minSize: { width: 240, height: 120 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: Obs,
});
