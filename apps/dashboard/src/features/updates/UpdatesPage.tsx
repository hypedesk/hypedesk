// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Advanced → About / Updates (#452): the running version, when the core last checked and
// why that failed, Check for updates (POST /api/update/check), and the update itself, installed from
// here (the banner, inline). The dock and the phone have no banner: a dot on Settings in the rail or
// bottom bar (useUpdateAvailable) leads here.

import { ErrorText } from "@hypedesk/ui";
import type { Message } from "@hypedesk/widget-sdk";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Card } from "../../components/Card.tsx";
import { Loading } from "../../components/Loading.tsx";
import { messageText } from "../../lib/messages.ts";
import { useCoreResource } from "../../lib/use-core-resource.ts";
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
  // The update state below names the version too; without either the line just stays out.
  const version = useCoreResource<{ version?: string }>("health").data?.version;
  /** undefined while loading; null without an updater (dev, macOS: /api/update is 404). */
  const { state: report, down, check: checkNow } = useUpdates();
  const [failure, setFailure] = useState<Message>();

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
    <Card>
      <div className="hd-updates">
        {running && (
          <p>
            <strong className="hd-updates-version">
              {t("update.running", { version: running })}
            </strong>
          </p>
        )}
        {report === undefined && !error ? (
          <Loading />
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
              <ErrorText>{messageText(t, error)}</ErrorText>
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
    </Card>
  );
}
