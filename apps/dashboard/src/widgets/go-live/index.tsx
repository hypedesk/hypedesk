// SPDX-License-Identifier: AGPL-3.0-only
// Go live on TikTok (#77): drives the core's Go Live flow (#76) through /api/golive. Hidden behind
// "Enable" (unofficial API warning). The stream key is fetched only for the clipboard copy panel
// and stays masked until "Show".
import { Skeleton } from "@hypedesk/ui";
import { defineWidget, type Message } from "@hypedesk/widget-sdk";
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton, CopyButton } from "../../action.tsx";
import { CoreError, coreError, errorText, messageText } from "../../messages.ts";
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
  ended?: { reason: "manual" | "stream_stopped"; restored: boolean; error?: Message };
}

const OTHER: Category = { id: "", name: "Other" };

async function api<T = void>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/golive${path}`, {
    method,
    ...(method === "GET" ? {} : { headers: { "content-type": "application/json" } }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await coreError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const mask = (s: string) => `${s.slice(0, 4)}…(${s.length} chars)`;
const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
};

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
  if (copy === undefined) return <Skeleton label={t("action.loading")} lines={2} />;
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
        <code id="hd-golive-server">{copy.server}</code>
        <CopyButton text={copy.server} target="hd-golive-server">
          {t("go-live.copyServer")}
        </CopyButton>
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
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="hd-golive-live">
      <p>
        <span className="hd-golive-badge">{t("go-live.live")}</span>{" "}
        <span className="hd-golive-time">{elapsed(now - session.startedAt)}</span>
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
    <div className="hd-modal-backdrop">
      <div
        className="hd-modal hd-golive-unavailable"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="hd-golive-unavailable-text"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault(); // handled: no other surface closes with it (issue 342)
          onCancel();
        }}
      >
        <p id="hd-golive-unavailable-text" className="hd-modal-body">
          {t("messages.golive.targetUnavailable", { target })}
        </p>
        <footer className="hd-modal-footer">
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
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function GoLive() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<unknown>(null);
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

  const refresh = useCallback(async () => {
    try {
      const s = await api<Status>("/status");
      setStatus(s);
      return s;
    } catch (e) {
      setError(e);
    }
  }, []);

  // First load pre-fills the form from the saved preset.
  useEffect(() => {
    void refresh().then((s) => {
      if (s?.preset) {
        setTitle(s.preset.title);
        setCategory(s.preset.category);
      }
    });
  }, [refresh]);

  // While live, follow the core (it ends the session when the stream stops).
  const live = !!status?.session;
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [live, refresh]);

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
  const alert = unavailable ? (
    <Unavailable
      target={targetLabel(sent)}
      busy={busy}
      onCopy={copyInstead}
      onCancel={() => setError(null)}
    />
  ) : (
    error != null && (
      <p role="alert" className="hd-golive-error">
        {errorText(t, error)}
      </p>
    )
  );

  if (!status)
    return (
      <div className="hd-golive">
        {error == null && <Skeleton label={t("action.loading")} />}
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
        <p className="hd-muted">
          {t(`go-live.ended.${status.ended.reason}`)}{" "}
          {status.ended.restored ? t("go-live.restored") : t("go-live.notRestored")}
          {status.ended.error ? ` ${messageText(t, status.ended.error)}` : ""}
        </p>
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
        <label>
          {t("go-live.title")}
          <input
            className="hd-input"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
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
        <label>
          {t("go-live.category")}
          <select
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
        </label>
        <label>
          {t("go-live.targetLabel")}
          <select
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
        </label>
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
