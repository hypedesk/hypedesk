// SPDX-License-Identifier: AGPL-3.0-only
// Go live on TikTok (#77): drives the core's Go Live flow (#76) through /api/golive. Hidden behind
// "Enable" (unofficial API warning). The stream key is fetched only for the clipboard copy panel
// and stays masked until "Show".
import { FormField, Modal, useNow } from "@hypedesk/ui";
import { defineWidget, type Message } from "@hypedesk/widget-sdk";
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton, CopyableCode, CopyButton } from "../../../../components/action.tsx";
import { Loading } from "../../../../components/Loading.tsx";
import { CoreError, errorText, messageText, sendJson } from "../../../../lib/messages.ts";
import { hms } from "../../../../lib/viewer-metrics.ts";
import "./go-live.css";

interface Category {
  id: string;
  name: string;
}
interface Target {
  id: string;
  label: string;
}
interface Status {
  enabled: boolean;
  access?: { access: string; detail?: Message; user?: string };
  targets?: Target[];
  lastTarget?: string | null;
  preset?: { title: string; category: Category };
  session?: { target: Target; startedAt: number; streaming?: boolean } | null;
  orphan?: boolean;
  ended?: {
    reason: "manual" | "stream_stopped" | "interrupted";
    restored: boolean;
    restorePending?: boolean;
    error?: Message;
  };
}

const OTHER: Category = { id: "", name: "Other" };

const api = <T = void>(path: string, method = "GET", body?: unknown) =>
  sendJson<T>(`/api/golive${path}`, method, body);

const mask = (s: string) => `${s.slice(0, 4)}…(${s.length} chars)`;

function CopyPanel() {
  const { t } = useTranslation();
  /** undefined: loading; null: the core did not answer. */
  const [copy, setCopy] = useState<{ server: string; key: string } | null>();
  const [shown, setShown] = useState(false);
  const fetchCopy = useCallback(
    () =>
      api<{ server: string; key: string }>("/copy").then(setCopy, (e) => {
        setCopy(null);
        throw e;
      }),
    [],
  );
  // The alert below shows a failure.
  useEffect(() => void fetchCopy().catch(() => {}), [fetchCopy]);
  if (copy === undefined) return <Loading lines={2} />;
  if (!copy)
    return (
      <p role="alert">
        {t("action.failed")}{" "}
        <ActionButton onAction={fetchCopy} errorLabel={null}>
          {t("go-live.retry")}
        </ActionButton>
      </p>
    );
  return (
    <dl className="hd-golive-copy">
      <dt>{t("go-live.server")}</dt>
      <dd>
        <CopyableCode id="hd-golive-server" text={copy.server}>
          {t("go-live.copyServer")}
        </CopyableCode>
      </dd>
      <dt>{t("go-live.key")}</dt>
      <dd>
        <code id="hd-golive-key">{shown ? copy.key : mask(copy.key)}</code>
        <button type="button" className="hd-button" onClick={() => setShown((v) => !v)}>
          {shown ? t("go-live.hide") : t("go-live.show")}
        </button>
        {/* Masked, the key is not selectable text: select it only once it is shown. */}
        <CopyButton text={copy.key} target={shown ? "hd-golive-key" : undefined}>
          {t("go-live.copyKey")}
        </CopyButton>
      </dd>
    </dl>
  );
}

function Live({ session }: { session: NonNullable<Status["session"]> }) {
  const { t } = useTranslation();
  const now = useNow();
  return (
    <div className="hd-golive-live">
      <p>
        <span className="hd-golive-badge">{t("go-live.live")}</span>{" "}
        <span className="hd-golive-time">{hms(now - session.startedAt)}</span>
      </p>
      <p className="hd-muted">{t("go-live.target", { target: session.target.label })}</p>
      {session.streaming !== true && (
        <p>{t("go-live.startHint", { target: session.target.label })}</p>
      )}
      {session.target.id === "clipboard" && <CopyPanel />}
    </div>
  );
}

/**
 * Asks what to do when the chosen target is not there (OBS closed, Aitum not loaded). Modal: the
 * rest of the app is inert until it is answered, so the choice cannot change underneath it. Portaled
 * to <body> because grid items are transformed (position: fixed would stay inside the widget).
 */
function Unavailable({
  target,
  busy,
  onCopy,
  onCancel,
}: {
  target: string;
  busy: boolean;
  onCopy: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const copy = useRef<HTMLButtonElement>(null);
  // Layout effect: the app is inert and the focus moved before the modal is painted, so nothing
  // underneath can be clicked in between (and tests see the modal state as soon as it renders).
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    root?.setAttribute("inert", "");
    copy.current?.focus();
    return () => root?.removeAttribute("inert");
  }, []);
  return createPortal(
    <Modal
      className="hd-golive-unavailable"
      role="alertdialog"
      aria-labelledby="hd-golive-unavailable-text"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="hd-button" onClick={onCancel}>
            {t("go-live.cancel")}
          </button>
          <ActionButton
            ref={copy}
            className="hd-button hd-button-primary"
            disabled={busy}
            onAction={onCopy}
            errorLabel={null}
          >
            {t("go-live.copyInstead")}
          </ActionButton>
        </>
      }
    >
      <p id="hd-golive-unavailable-text" className="hd-modal-body">
        {t("messages.golive.targetUnavailable", { target })}
      </p>
    </Modal>,
    document.body,
  );
}

function GoLive() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Why the last status read failed; the next one that works clears it (issue 517). */
  const [statusError, setStatusError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>(OTHER);
  const [results, setResults] = useState<Category[]>([]);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [noResults, setNoResults] = useState(false);
  const [save, setSave] = useState(false);
  /** null: not touched yet, so the last target (or automatic) is shown. "": automatic. */
  const [target, setTarget] = useState<string | null>(null);
  /** The target of the last start request, named by the "not available" question. */
  const [sent, setSent] = useState("");

  const prefilled = useRef(false);
  const refresh = useCallback(async () => {
    try {
      const s = await api<Status>("/status");
      setStatus(s);
      setStatusError(null);
      // The first load that works pre-fills the form from the saved preset.
      if (!prefilled.current && s.preset) {
        setTitle(s.preset.title);
        setCategory(s.preset.category);
      }
      prefilled.current = true;
    } catch (e) {
      setStatusError(e);
    }
  }, []);

  useEffect(() => void refresh(), [refresh]);

  // While live, follow the core (it ends the session when the stream stops), and after it until the
  // target has its settings back (issue 514). A failed read is tried again, the first one included
  // (issue 517).
  const follow = !!status?.session || !!status?.ended?.restorePending || statusError !== null;
  useEffect(() => {
    if (!follow) return;
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [follow, refresh]);

  // Rethrows so the ActionButton that called it ends in its error state; the alert below shows it.
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e);
      throw e;
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  // Select the first result so a search visibly does something; 0 results gets a hint (issue 198).
  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      const found = await api<Category[]>(`/categories?q=${encodeURIComponent(query.trim())}`);
      setResults(found);
      setNoResults(found.length === 0);
      if (found[0]) setCategory(found[0]);
    } catch (e) {
      setError(e);
    } finally {
      setSearching(false);
    }
  };

  const start = (chosen: string) => {
    setSent(chosen);
    return run(() =>
      api("/start", "POST", {
        title: title.trim(),
        category,
        save,
        ...(chosen ? { target: chosen } : {}),
      }),
    );
  };
  const last = status?.targets?.some((o) => o.id === status.lastTarget) ? status.lastTarget : "";
  const chosenTarget = target ?? last ?? "";
  const targetLabel = (id: string) =>
    t(`go-live.targets.${id}`, {
      defaultValue: status?.targets?.find((o) => o.id === id)?.label ?? id,
    });
  // The Go live button runs the start; Enter in the form still clicks it.
  const submit = (e: FormEvent) => e.preventDefault();
  const copyInstead = () => {
    setTarget("clipboard");
    return start("clipboard");
  };

  // The chosen target is checked only on Go live (OBS may open after HypeDesk): when it is not
  // there, ask instead of blocking the button.
  const unavailable = error instanceof CoreError && error.code === "golive.targetUnavailable";
  const shown = error ?? statusError;
  const alert = unavailable ? (
    <Unavailable
      target={targetLabel(sent)}
      busy={busy}
      onCopy={copyInstead}
      onCancel={() => setError(null)}
    />
  ) : (
    shown != null && (
      <p role="alert" className="hd-golive-error">
        {errorText(t, shown)}
      </p>
    )
  );

  if (!status)
    return (
      <div className="hd-golive">
        {shown == null && <Loading />}
        {alert}
      </div>
    );

  if (!status.enabled)
    return (
      <div className="hd-golive">
        <p className="hd-golive-warning">{t("go-live.warning")}</p>
        <ActionButton
          className="hd-button hd-button-primary"
          disabled={busy}
          onAction={() => run(() => api("/enable", "POST"))}
          errorLabel={null}
        >
          {t("go-live.enable")}
        </ActionButton>
        {alert}
      </div>
    );

  const end = (
    <ActionButton
      className="hd-button hd-golive-end"
      disabled={busy}
      onAction={() => run(() => api("/end", "POST"))}
      errorLabel={null}
    >
      {t("go-live.end")}
    </ActionButton>
  );

  if (status.session)
    return (
      <div className="hd-golive">
        <Live session={status.session} />
        {end}
        {alert}
      </div>
    );

  const access = status.access?.access ?? "error";
  const options = [OTHER, ...[category, ...results].filter((c) => c.id)].filter(
    (c, i, all) => all.findIndex((o) => o.id === c.id) === i,
  );
  const targets = status.targets ?? [];

  return (
    <div className="hd-golive">
      {status.orphan && (
        <div className="hd-golive-orphan">
          <p>{t("go-live.orphan")}</p>
          {end}
        </div>
      )}
      {status.ended && (
        <p className="hd-muted" role="status">
          {t(`go-live.ended.${status.ended.reason}`)}{" "}
          {status.ended.restorePending
            ? t("go-live.restorePending")
            : t(status.ended.restored ? "go-live.restored" : "go-live.notRestored")}
          {status.ended.error ? ` ${messageText(t, status.ended.error)}` : ""}
        </p>
      )}
      {status.ended?.restorePending && (
        <ActionButton
          disabled={busy}
          confirm={t("go-live.discardRestoreConfirm")}
          onAction={() => run(() => api("/restore/discard", "POST"))}
          errorLabel={null}
        >
          {t("go-live.discardRestore")}
        </ActionButton>
      )}
      <p className={`hd-golive-access hd-golive-access-${access}`}>
        {t(`go-live.access.${access}`, {
          defaultValue: status.access?.detail ? messageText(t, status.access.detail) : access,
        })}
        {status.access?.user ? ` · ${status.access.user}` : ""}
        {access === "error" && status.access?.detail
          ? ` · ${messageText(t, status.access.detail)}`
          : ""}
      </p>
      {access !== "approved" && (
        <ActionButton
          disabled={busy}
          onAction={() => run(() => api("/token/load-from-pc", "POST"))}
          errorLabel={null}
        >
          {t("go-live.loadToken")}
        </ActionButton>
      )}
      <form className="hd-golive-form" onSubmit={submit}>
        <FormField label={t("go-live.title")}>
          {(a11y) => (
            <input
              {...a11y}
              className="hd-input"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </FormField>
        <div className="hd-golive-search">
          <input
            type="search"
            className="hd-input"
            aria-label={t("go-live.searchCategories")}
            placeholder={t("go-live.searchCategories")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !searching) {
                e.preventDefault();
                void search();
              }
            }}
          />
          {/* The results are the feedback; search shows its own error. */}
          <ActionButton disabled={searching} onAction={search} doneLabel={null} errorLabel={null}>
            {t("go-live.search")}
          </ActionButton>
        </div>
        {noResults && <p className="hd-muted">{t("go-live.noCategories")}</p>}
        <FormField label={t("go-live.category")}>
          {(a11y) => (
            <select
              {...a11y}
              className="hd-input"
              value={category.id}
              onChange={(e) => setCategory(options.find((c) => c.id === e.target.value) ?? OTHER)}
            >
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id ? c.name : t("go-live.other")}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField label={t("go-live.targetLabel")}>
          {(a11y) => (
            <select
              {...a11y}
              className="hd-input"
              value={chosenTarget}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">{t("go-live.targetAuto")}</option>
              {targets.map((o) => (
                <option key={o.id} value={o.id}>
                  {targetLabel(o.id)}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <label className="hd-golive-save">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          {t("go-live.save")}
        </label>
        <ActionButton
          type="submit"
          className="hd-button hd-button-primary"
          disabled={busy || access !== "approved" || !title.trim() || status.orphan}
          onAction={() => start(chosenTarget)}
          errorLabel={null}
        >
          {t("go-live.goLive")}
        </ActionButton>
      </form>
      {alert}
      <ActionButton
        className="hd-golive-disable"
        disabled={busy}
        onAction={() => run(() => api("/disable", "POST"))}
        errorLabel={null}
      >
        {t("go-live.disable")}
      </ActionButton>
    </div>
  );
}

export const goLive = defineWidget({
  id: "core.go-live",
  name: "Go live on TikTok",
  description: "Start a TikTok LIVE with a title and category, and end it when the stream stops.",
  icon: "radio",
  category: "stream",
  minSize: { width: 240, height: 200 },
  // Everything lives in the core (preset in SQLite); nothing per panel.
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: GoLive,
});
