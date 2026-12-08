// SPDX-License-Identifier: AGPL-3.0-only
// The HypeDesk Bridge action pack (#191, BRIEF §5 onboarding step 3): copy the import string or
// download the .sb, the 3 import steps, and whether Streamer.bot has it. "Check again" re-reads it
// (POST /api/streamerbot/bridge/check); the capabilities update without a restart.
import type { Message } from "@hypedesk/widget-sdk";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { copyText } from "./clipboard.ts";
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
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState<"check" | "copy" | null>(null);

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
      setFailed(null);
    } catch {
      setFailed("check");
    }
    setChecking(false);
  }, [base, http]);
  useEffect(() => void recheck(), [recheck]);

  const copy = async () => {
    try {
      const res = await http(`${base}/api/streamerbot/bridge`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!(await copyText(await res.text()))) throw new Error("clipboard");
      setCopied(true);
    } catch {
      setFailed("copy");
    }
  };

  return (
    <div>
      <p>{t("bridgePack.intro")}</p>
      <div className="hd-onb-inline">
        <button type="button" className="hd-button" onClick={() => void copy()}>
          {copied ? t("bridgePack.copied") : t("bridgePack.copy")}
        </button>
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
          <span className={`hd-dot hd-dot-${check?.installed ? "connected" : "off"}`} />{" "}
          {check ? messageText(t, check.status) : t("bridgePack.checking")}
        </p>
        <button
          type="button"
          className="hd-button"
          onClick={() => void recheck()}
          disabled={checking}
        >
          {t("bridgePack.checkAgain")}
        </button>
      </div>
      {failed && <p role="alert">{t(`bridgePack.errors.${failed}`)}</p>}
    </div>
  );
}
