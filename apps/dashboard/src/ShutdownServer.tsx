// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Shut down server (#244): any client (window, OBS dock, phone) can stop the headless
// core, after a confirmation, since every other client loses the connection with it.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";

interface Props {
  base?: string;
  fetch?: typeof fetch;
}

export function ShutdownServer({ base = location.origin, fetch: http = fetch }: Props) {
  const { t } = useTranslation();
  const [step, setStep] = useState<"idle" | "confirm" | "stopped">("idle");
  const shutdown = async () => {
    // X-HypeDesk: the core's CSRF check for this route.
    const res = await http(`${base}/api/shutdown`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hypedesk": "1" },
    });
    if (!res.ok) throw new Error(String(res.status));
    setStep("stopped");
  };
  return (
    <section aria-labelledby="hd-shutdown-title">
      <h3 id="hd-shutdown-title">{t("shutdown.title")}</h3>
      {step === "stopped" ? (
        <p role="status">{t("shutdown.stopped")}</p>
      ) : step === "confirm" ? (
        <>
          <p role="note">{t("shutdown.confirm")}</p>
          <div className="hd-form-actions">
            <button type="button" className="hd-button" onClick={() => setStep("idle")}>
              {t("cancel")}
            </button>
            <ActionButton className="hd-button hd-button-primary" onAction={shutdown}>
              {t("shutdown.confirmButton")}
            </ActionButton>
          </div>
        </>
      ) : (
        <>
          <p className="hd-muted">{t("shutdown.hint")}</p>
          <button type="button" className="hd-button" onClick={() => setStep("confirm")}>
            {t("shutdown.button")}
          </button>
        </>
      )}
    </section>
  );
}
