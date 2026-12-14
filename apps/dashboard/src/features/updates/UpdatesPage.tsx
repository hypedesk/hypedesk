// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Advanced → About / Updates (#452): the running version, when the core last checked and
// why that failed, Check for updates (POST /api/update/check), and the update itself, installed from
// here (the banner, inline). The dock and the phone have no banner: a dot on Settings in the rail or
// bottom bar (useUpdateAvailable) leads here.

import { Skeleton } from "@hypedesk/ui";
import type { Message } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { messageText } from "../../lib/messages.ts";
import { UpdateBanner } from "./UpdateBanner.tsx";
import { useUpdates } from "./update-state.tsx";

const RELEASES = "https://github.com/hypedesk/hypedesk/releases";

/** Whether the core offers an update (the dot on Settings). */
export function useUpdateAvailable(): boolean {
  const status = useUpdates().state?.status;
  return status === "available" || status === "error";
}

export function UpdatesPage() {
  const { t, i18n } = useTranslation();
  const [version, setVersion] = useState<string>();
  /** undefined while loading; null without an updater (dev, macOS: /api/update is 404). */
  const { state: report, down, check: checkNow, base, http } = useUpdates();
  const [failure, setFailure] = useState<Message>();

  useEffect(() => {
    http(`${base}/api/health`)
      .then((res) => res.json() as Promise<{ version?: string }>)
      .then((h) => setVersion(h.version))
      // The update state below names the version too; without either the line just stays out.
      .catch(() => undefined);
  }, [base, http]);

  const check = async () => {
    setFailure(undefined);
    const next = await checkNow().catch(() => {
      setFailure({ code: "update.checkFailed" });
      throw new Error("update.checkFailed");
    });
    if (next?.checkError) throw new Error(next.checkError.code);
  };

  const running = version ?? report?.current;
  const error =
    failure ?? report?.checkError ?? (down ? { code: "update.checkFailed" } : undefined);
  return (
    <div className="hd-updates">
      {running && (
        <p>
          <strong>{t("update.running", { version: running })}</strong>
        </p>
      )}
      {report === undefined && !error ? (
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
          <UpdateBanner inline />
        </>
      )}
      <a href={RELEASES} target="_blank" rel="noreferrer">
        {t("update.releases")}
      </a>
    </div>
  );
}
