// SPDX-License-Identifier: AGPL-3.0-only
// The HypeDesk Bridge action pack (#191, BRIEF §5 onboarding step 3): copy the import string or
// download the .sb, the 3 import steps, and whether Streamer.bot has it. "Check again" re-reads it
// (POST /api/streamerbot/bridge/check); the capabilities update without a restart.
import type { Message } from "@hypedesk/widget-sdk";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, CopyButton } from "./action.tsx";
import { messageText } from "./messages.ts";

type Check = { installed: boolean; status: Message };

export function BridgePack({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t } = useTranslation();
  const [check, setCheck] = useState<Check | null>(null);
  const [failed, setFailed] = useState(false);
  // Shared by the check on mount and "Check again", so two checks never overlap.
  const [checking, setChecking] = useState(false);

  const recheck = useCallback(async () => {
    setChecking(true);
    try {
      const res = await http(`${base}/api/streamerbot/bridge/check`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setCheck(await res.json());
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    } finally {
      setChecking(false);
    }
  }, [base, http]);
  useEffect(() => void recheck(), [recheck]);

  // The string is long and not on screen, so a failed copy points to the download instead.
  const importString = async () => {
    const res = await http(`${base}/api/streamerbot/bridge`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  };

  return (
    <div>
      <p>{t("bridgePack.intro")}</p>
      <div className="hd-onb-inline">
        <CopyButton text={importString} errorLabel={t("bridgePack.errors.copy")}>
          {t("bridgePack.copy")}
        </CopyButton>
        <a
          className="hd-button"
          href={`${base}/api/streamerbot/bridge.sb`}
          download="HypeDeskBridge.sb"
        >
          {t("bridgePack.download")}
        </a>
      </div>
      <ol>
        <li>{t("bridgePack.steps.get")}</li>
        <li>{t("bridgePack.steps.import")}</li>
        <li>{t("bridgePack.steps.check")}</li>
      </ol>
      <div className="hd-onb-inline">
        <p role="status" aria-live="polite">
          {/* A failed first check shows only the alert below, not "Checking…" (#337). */}
          {(check || !failed) && (
            <>
              <span className={`hd-dot hd-dot-${check?.installed ? "connected" : "off"}`} />{" "}
              {check ? messageText(t, check.status) : t("bridgePack.checking")}
            </>
          )}
        </p>
        {/* The status line above is the result. */}
        <ActionButton onAction={recheck} disabled={checking} doneLabel={null} errorLabel={null}>
          {t("bridgePack.checkAgain")}
        </ActionButton>
      </div>
      {failed && (
        <p role="alert" className="hd-error">
          {t("bridgePack.errors.check")}
        </p>
      )}
    </div>
  );
}
