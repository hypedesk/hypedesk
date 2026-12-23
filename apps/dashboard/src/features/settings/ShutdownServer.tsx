// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Shut down server (#244): any client (window, OBS dock, phone) can stop the headless
// core, after a confirmation, since every other client loses the connection with it.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Card } from "../../components/Card.tsx";
import { useCoreApi } from "../../lib/core-api.tsx";
import { sendJson } from "../../lib/messages.ts";

export function ShutdownServer() {
  const { t } = useTranslation();
  const { base, fetch: http } = useCoreApi();
  const [step, setStep] = useState<"idle" | "confirm" | "stopped">("idle");
  const shutdown = async () => {
    // X-HypeDesk: the core's CSRF check for this route.
    await sendJson(`${base}/api/shutdown`, "POST", undefined, {
      fetch: http,
      headers: { "x-hypedesk": "1" },
    });
    setStep("stopped");
  };
  return (
    <Card>
      {step === "stopped" ? (
        <p role="status">{t("shutdown.stopped")}</p>
      ) : step === "confirm" ? (
        <>
          <p role="note">{t("shutdown.confirm")}</p>
          <div className="hd-form-actions">
            <button type="button" className="hd-button" onClick={() => setStep("idle")}>
              {t("cancel")}
            </button>
            <ActionButton className="hd-button hd-button-danger" onAction={shutdown}>
              {t("shutdown.confirmButton")}
            </ActionButton>
          </div>
        </>
      ) : (
        <>
          <p className="hd-muted">{t("shutdown.hint")}</p>
          <button
            type="button"
            className="hd-button hd-button-danger"
            onClick={() => setStep("confirm")}
          >
            {t("shutdown.button")}
          </button>
        </>
      )}
    </Card>
  );
}
