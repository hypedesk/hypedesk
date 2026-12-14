// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Advanced → About / Updates (#452): the running version, when the core last checked and
// why that failed, Check for updates (POST /api/update/check), and the update itself, installed from
// here (the banner, inline). The dock and the phone have no banner: a dot on Settings in the rail or
// bottom bar (useUpdateAvailable) leads here.

import { Skeleton } from "@hypedesk/ui";
import type { Message } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import { messageText } from "./messages.ts";
import { RECHECK_MS, UPDATE_CHECKED, UpdateBanner } from "./UpdateBanner.tsx";

const RELEASES = "https://github.com/hypedesk/hypedesk/releases";

/** What GET /api/update and POST /api/update/check answer, as far as this page reads it. */
interface Report {
  status: "none" | "available" | "downloading" | "error";
  current: string;
  checkedAt?: number;
  checkError?: Message;
}

/** Whether the core offers an update: polled, and re-read after Check for updates. */
export function useUpdateAvailable(base = location.origin, http: typeof fetch = fetch): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const read = () =>
      http(`${base}/api/update`)
        .then(async (res) => (res.ok ? ((await res.json()) as Report).status : "none"))
        .then((status) => setAvailable(status === "available" || status === "error"))
        // Background poll: the dot just keeps its last value until the core answers again.
        .catch(() => undefined);
    void read();
    const id = setInterval(read, RECHECK_MS);
    addEventListener(UPDATE_CHECKED, read);
    return () => {
      clearInterval(id);
      removeEventListener(UPDATE_CHECKED, read);
    };
  }, [base, http]);
  return available;
}

export function UpdatesPage({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t, i18n } = useTranslation();
  const [version, setVersion] = useState<string>();
  /** undefined while loading; null without an updater (dev, macOS: /api/update is 404). */
  const [report, setReport] = useState<Report | null>();
  const [failure, setFailure] = useState<Message>();

  useEffect(() => {
    http(`${base}/api/health`)
      .then((res) => res.json() as Promise<{ version?: string }>)
      .then((h) => setVersion(h.version))
      // The update state below names the version too; without either the line just stays out.
      .catch(() => undefined);
    const read = () =>
      http(`${base}/api/update`)
        .then(async (res) => setReport(res.ok ? ((await res.json()) as Report) : null))
        .catch(() => setFailure({ code: "update.checkFailed" }));
    void read();
    // A check the core finishes later (at startup, hourly) shows here too (#455).
    const id = setInterval(read, RECHECK_MS);
    return () => clearInterval(id);
  }, [base, http]);

  const check = async () => {
    setFailure(undefined);
    // The core refuses non-JSON writes (415 json_required, #274).
    const res = await http(`${base}/api/update/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).catch(() => null);
    if (!res?.ok) {
      setFailure({ code: "update.checkFailed" });
      throw new Error("update.checkFailed");
    }
    const next = (await res.json()) as Report;
    setReport(next);
    // The banner and the dot re-read the state now, not at their next poll.
    dispatchEvent(new Event(UPDATE_CHECKED));
    if (next.checkError) throw new Error(next.checkError.code);
  };

  const running = version ?? report?.current;
  const error = failure ?? report?.checkError;
  return (
    <div className="hd-updates">
      {running && (
        <p>
          <strong>{t("update.running", { version: running })}</strong>
        </p>
      )}
      {report === undefined && !failure ? (
        <Skeleton label={t("action.loading")} />
      ) : report === null ? (
        <p className="hd-muted">{t("update.unsupported")}</p>
      ) : (
        <>
          <p className="hd-muted">
            {report?.checkedAt
              ? t("update.lastChecked", {
                  when: new Date(report.checkedAt).toLocaleString(i18n.language),
                })
              : t("update.neverChecked")}
          </p>
          {error ? (
            <p role="alert" className="hd-error">
              {messageText(t, error)}
            </p>
          ) : (
            report?.status === "none" &&
            report.checkedAt && <p role="status">{t("update.upToDate")}</p>
          )}
          <div>
            {/* A failed check shows in the alert above, so no error label. */}
            <ActionButton errorLabel={null} onAction={check}>
              {t("update.check")}
            </ActionButton>
          </div>
          <UpdateBanner base={base} fetch={http} inline />
        </>
      )}
      <a href={RELEASES} target="_blank" rel="noreferrer">
        {t("update.releases")}
      </a>
    </div>
  );
}
