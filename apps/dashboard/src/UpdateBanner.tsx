// SPDX-License-Identifier: AGPL-3.0-only
// In-app update banner (#227, #257): "Version X available — Install / Later". Install opens a dialog
// with the release notes and the four steps; after "Install now" the same dialog shows the progress
// (the core downloads and verifies the installer, starts it and stops; the page waits for the new
// core to answer and reloads). The core only serves /api/update in the installed Windows build, so
// anywhere else (dev, macOS) this renders nothing.
import type { Message } from "@hypedesk/widget-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import { CoreError, coreError, messageText } from "./messages.ts";

interface Offer {
  current: string;
  version: string;
  notesUrl: string;
  notes: string;
  size: number;
}
/** A setup that stopped before installing (#291): the core reads the marker setup leaves. */
interface Failed {
  failed?: { version: string; at: string; error: Message };
}
type UpdateState = Failed &
  (
    | { status: "none"; current: string }
    | ({ status: "available" } & Offer)
    | ({
        status: "downloading";
        step: "download" | "verify" | "launch";
        received: number;
        total: number;
      } & Offer)
    | ({ status: "error"; error: Message } & Offer)
  );

/** How often the dashboard re-reads the core's update state. It is local and never reaches
 *  GitHub, so a check the core finishes after this page loaded (at startup, hourly, or Check for
 *  updates in another view) shows within seconds (#455). */
export const RECHECK_MS = 5000;
/** Dispatched on window after Check for updates (#452): every reader re-reads the state now. */
export const UPDATE_CHECKED = "hypedesk:update-checked";
// Module-level so it is stable: `poll` depends on it.
const reloadPage = () => location.reload();

// ponytail: localStorage like the language (i18n.ts); a blocked store just skips the notice.
const UPDATED_KEY = "hypedesk.updatedTo";
const readUpdated = () => {
  try {
    return localStorage.getItem(UPDATED_KEY);
  } catch {
    return null;
  }
};
const writeUpdated = (version: string | null) => {
  try {
    if (version) localStorage.setItem(UPDATED_KEY, version);
    else localStorage.removeItem(UPDATED_KEY);
  } catch {
    // Blocked storage: no notice after the restart.
  }
};

const STEPS = ["download", "verify", "install", "restart"] as const;
const STEP_OF = { download: 0, verify: 1, launch: 2 } as const;
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export function UpdateBanner({
  base = location.origin,
  fetch: http = fetch,
  reload = reloadPage,
  pollMs = 2000,
  inline = false,
}: {
  base?: string;
  fetch?: typeof fetch;
  reload?: () => void;
  /** How often to poll while an install runs. */
  pollMs?: number;
  /** On the Updates page (#452): the offer stays, so no Later. */
  inline?: boolean;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<UpdateState | null>(null);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [updatedTo, setUpdatedTo] = useState<string | null>(null);
  // Why the last Install request failed. The core's state wins: shown only while it says
  // "available", and re-checked every pollMs until it is cleared.
  const [failure, setFailure] = useState<Message | null>(null);
  const restartingRef = useRef(false);
  const target = useRef("");
  const installing = restarting || state?.status === "downloading";
  const current = state?.current;
  const status = state?.status;

  const poll = useCallback(async () => {
    try {
      const res = await http(`${base}/api/update`);
      if (restartingRef.current) {
        writeUpdated(target.current);
        return reload();
      }
      setState(res.ok ? await res.json() : null);
    } catch {
      // While installing, a core that stops answering is the installer at work.
      setState((s) => {
        if (s?.status === "downloading") {
          target.current = s.version;
          restartingRef.current = true;
          setRestarting(true);
        }
        return s;
      });
    }
  }, [base, http, reload]);

  useEffect(() => void poll(), [poll]);
  useEffect(() => {
    const again = () => void poll();
    addEventListener(UPDATE_CHECKED, again);
    return () => removeEventListener(UPDATE_CHECKED, again);
  }, [poll]);
  useEffect(() => {
    const id = setInterval(() => void poll(), installing || failure ? pollMs : RECHECK_MS);
    return () => clearInterval(id);
  }, [poll, installing, failure, pollMs]);
  useEffect(() => {
    if (status !== "available") setFailure(null);
  }, [status]);

  // A failed install reopens the dialog so the reason is seen.
  useEffect(() => {
    if (status === "error") setOpen(true);
  }, [status]);

  // Right after the restart: confirm the version that is now running.
  useEffect(() => {
    if (!current) return;
    const stored = readUpdated();
    if (stored === null) return;
    writeUpdated(null);
    if (stored === current) setUpdatedTo(current);
  }, [current]);

  const install = async () => {
    if (!state || state.status === "none") return;
    const { version, notesUrl, notes, size } = state;
    const before = state;
    setFailure(null);
    setState({
      status: "downloading",
      step: "download",
      received: 0,
      total: size,
      current: state.current,
      version,
      notesUrl,
      notes,
      size,
    });
    // The core refuses non-JSON writes (415 json_required, #274).
    const res = await http(`${base}/api/update/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).catch(() => null);
    if (res?.ok) return;
    // Never silent, but the core decides (another tab may have started the install): undo the
    // optimistic step, re-read the core, and the reason shows only if it is still "available".
    const error = res ? await coreError(res) : new CoreError("update.downloadFailed");
    setState(before);
    await poll();
    setFailure({ code: error.code, ...(error.params && { params: error.params }) });
    return false;
  };

  const dismiss = async () => {
    const res = await http(`${base}/api/update/dismiss`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!res.ok) throw await coreError(res);
    await poll();
  };

  const failedNotice = state?.failed && (
    <div className="hd-update hd-update-error">
      <span role="alert">{messageText(t, state.failed.error)}</span>
      <ActionButton className="hd-button" onAction={dismiss}>
        {t("update.dismiss")}
      </ActionButton>
    </div>
  );

  const updatedNotice = updatedTo && (
    <div className="hd-update" role="status">
      <span>{t("update.updated", { version: updatedTo })}</span>
      <a
        href={`https://github.com/hypedesk/hypedesk/releases/tag/v${updatedTo}`}
        target="_blank"
        rel="noreferrer"
      >
        {t("update.notes")}
      </a>
      <button type="button" className="hd-button" onClick={() => setUpdatedTo(null)}>
        {t("close")}
      </button>
    </div>
  );
  const notice =
    failedNotice || updatedNotice ? (
      <>
        {failedNotice}
        {updatedNotice}
      </>
    ) : null;

  if (!state || state.status === "none" || (hidden && !installing && state.status !== "error"))
    return notice || null;

  const { version } = state;
  const error =
    state.status === "error" ? state.error : state.status === "available" ? failure : null;
  const stepIndex = restarting ? 3 : state.status === "downloading" ? STEP_OF[state.step] : -1;
  const received = state.status === "downloading" ? state.received : 0;
  const total = state.status === "downloading" ? state.total : 0;
  const progress = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
  const detail =
    stepIndex === 0 && total > 0
      ? `${progress}%`
      : t(`update.steps.${STEPS[Math.max(stepIndex, 0)]}`);

  return (
    <>
      {notice}
      <section className="hd-update" aria-label={t("update.banner")}>
        <span role="status">
          {installing ? (
            t("update.updating", { detail })
          ) : (
            <Trans
              i18nKey="update.available"
              values={{ version }}
              components={{ strong: <strong /> }}
            />
          )}
        </span>
        {installing ? (
          <button type="button" className="hd-button" onClick={() => setOpen(true)}>
            {t("update.details")}
          </button>
        ) : (
          <>
            <a href={state.notesUrl} target="_blank" rel="noreferrer">
              {t("update.notes")}
            </a>
            <span className="hd-update-actions">
              <button
                type="button"
                className="hd-button hd-button-primary"
                onClick={() => setOpen(true)}
              >
                {t("update.install")}
              </button>
              {!inline && (
                <button type="button" className="hd-button" onClick={() => setHidden(true)}>
                  {t("update.later")}
                </button>
              )}
            </span>
          </>
        )}
      </section>
      {open && (
        <div className="hd-modal-backdrop">
          <div
            className="hd-modal hd-update-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hd-update-title"
          >
            <header className="hd-modal-header">
              <h2 id="hd-update-title">{t("update.title", { version })}</h2>
            </header>
            <div className="hd-modal-body">
              {installing ? (
                <ol className="hd-update-steps">
                  {STEPS.map((s, i) => (
                    <li
                      key={s}
                      aria-current={i === stepIndex ? "step" : undefined}
                      data-done={i < stepIndex}
                    >
                      <strong>
                        {i < stepIndex ? "✓ " : ""}
                        {i + 1}. {t(`update.steps.${s}`)}
                      </strong>
                      {i === stepIndex && (
                        <div role="status">
                          {s === "download" ? (
                            <>
                              {total > 0 && (
                                <progress max={total} value={received}>
                                  {progress}%
                                </progress>
                              )}{" "}
                              {total > 0
                                ? t("update.megabytes", {
                                    received: mb(received),
                                    total: mb(total),
                                  })
                                : t("update.megabytesOnly", { received: mb(received) })}
                            </>
                          ) : (
                            t(`update.stepHint.${s}`)
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <>
                  {state.notes && (
                    <section>
                      <h3>{t("update.whatsNew")}</h3>
                      <div className="hd-update-notes">{state.notes}</div>
                    </section>
                  )}
                  <a href={state.notesUrl} target="_blank" rel="noreferrer">
                    {t("update.fullNotes")}
                  </a>
                  <ol>
                    {STEPS.map((s) => (
                      <li key={s}>
                        {t(`update.steps.${s}`)}: {t(`update.stepHint.${s}`)}
                      </li>
                    ))}
                  </ol>
                  {error && (
                    <p role="alert" className="hd-error">
                      {messageText(t, error)}
                    </p>
                  )}
                </>
              )}
            </div>
            <footer className="hd-modal-footer">
              {installing ? (
                <button type="button" className="hd-button" onClick={() => setOpen(false)}>
                  {t("update.hide")}
                </button>
              ) : (
                <>
                  {/* Progress and failures show in this dialog (the core's state), so no error label. */}
                  <ActionButton
                    className="hd-button hd-button-primary"
                    errorLabel={null}
                    onAction={install}
                  >
                    {error ? t("update.retry") : t("update.installNow")}
                  </ActionButton>
                  <button type="button" className="hd-button" onClick={() => setOpen(false)}>
                    {error ? t("close") : t("update.notNow")}
                  </button>
                </>
              )}
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
