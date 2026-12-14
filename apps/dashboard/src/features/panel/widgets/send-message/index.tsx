// SPDX-License-Identifier: AGPL-3.0-only
// Send message (#46): one message to the checked platforms, through the WidgetHost `sendMessage`
// action. The sources rate-limit sends themselves; this widget only shows what is still waiting.
import {
  defineWidget,
  type Platform,
  platformValues,
  useSourceStatus,
  useWidgetActions,
} from "@hypedesk/widget-sdk";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { errorText, messageText } from "../../../../lib/messages.ts";
import "./send-message.css";

// Twitch and Kick cap chat messages at 500 characters.
const MAX_LENGTH = 500;
// Donations have no chat to send to.
const CHAT_PLATFORMS = platformValues.filter((p) => p !== "donations");

let nextId = 0;

interface Failure {
  id: number;
  platform: Platform;
  text: string;
  reason: string;
}

function SendMessage() {
  const { t } = useTranslation();
  const uid = useId();
  const sources = useSourceStatus();
  const { sendMessage } = useWidgetActions();
  const [text, setText] = useState("");
  // Stored as the platforms unchecked by hand, so a platform that can send starts checked.
  const [unchecked, setUnchecked] = useState<ReadonlySet<Platform>>(new Set());
  const [queued, setQueued] = useState<Partial<Record<Platform, number>>>({});
  const [failures, setFailures] = useState<Failure[]>([]);

  const platforms = CHAT_PLATFORMS.flatMap((platform) => {
    const own = sources.filter((s) => s.platform === platform);
    if (!own.length) return [];
    const canSend = own.some((s) => s.capabilities.sendMessage);
    const why = own.find((s) => s.unsupported?.sendMessage)?.unsupported?.sendMessage;
    const reason = canSend ? undefined : why ? messageText(t, why) : t("send-message.cannotSend");
    return [{ platform, canSend, reason }];
  });
  const targets = platforms
    .filter((p) => p.canSend && !unchecked.has(p.platform))
    .map((p) => p.platform);
  const message = text.trim();

  const toggle = (platform: Platform) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(platform)) next.add(platform);
      return next;
    });

  const count = (platform: Platform, delta: number) =>
    setQueued((q) => ({ ...q, [platform]: (q[platform] ?? 0) + delta }));

  const reasonOf = (error: unknown, platform: Platform) => {
    const code = error instanceof Error ? error.message : String(error);
    return t(`send-message.errors.${code}`, {
      defaultValue: errorText(t, error),
      platform: t(`platforms.${platform}`),
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!message || !targets.length) return;
    setText("");
    setFailures([]);
    for (const platform of targets) {
      count(platform, 1);
      sendMessage({ platform, text: message })
        .catch((error) =>
          setFailures((f) => [
            ...f,
            { id: ++nextId, platform, text: message, reason: reasonOf(error, platform) },
          ]),
        )
        .finally(() => count(platform, -1));
    }
  };

  const waiting = CHAT_PLATFORMS.filter((p) => queued[p]).map((p) =>
    t("send-message.queued", { platform: t(`platforms.${p}`), n: queued[p] }),
  );

  return (
    <form className="hd-send" onSubmit={submit}>
      <div className="hd-send-top">
        {platforms.length ? (
          <fieldset className="hd-send-targets">
            <legend>{t("send-message.sendTo")}</legend>
            {platforms.map(({ platform, canSend, reason }) => (
              // The reason is a tooltip on the label (disabled inputs get no hover in some
              // browsers) and the checkbox's description; a permanent line cost ~30 px (issue 348).
              <label key={platform} className={`hd-send-target hd-send-${platform}`} title={reason}>
                <input
                  type="checkbox"
                  checked={canSend && !unchecked.has(platform)}
                  disabled={!canSend}
                  title={reason}
                  aria-describedby={reason ? `${uid}-${platform}` : undefined}
                  onChange={() => toggle(platform)}
                />
                {t(`platforms.${platform}`)}
                {reason && (
                  <span id={`${uid}-${platform}`} hidden>
                    {reason}
                  </span>
                )}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="hd-muted hd-send-targets">{t("send-message.noPlatforms")}</p>
        )}
        <p role="status" className="hd-muted hd-send-status">
          {waiting.join(" · ")}
        </p>
        {failures.length > 0 && (
          <div role="alert" className="hd-send-errors">
            <ul>
              {failures.map((f) => (
                <li key={f.id}>
                  {t("send-message.failed", {
                    platform: t(`platforms.${f.platform}`),
                    text: f.text,
                    reason: f.reason,
                  })}
                </li>
              ))}
            </ul>
            <button type="button" className="hd-button" onClick={() => setFailures([])}>
              {t("send-message.dismiss")}
            </button>
          </div>
        )}
      </div>
      <div className="hd-send-row">
        <input
          className="hd-input"
          aria-label={t("send-message.message")}
          placeholder={t("send-message.placeholder")}
          maxLength={MAX_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className="hd-button hd-button-primary"
          disabled={!message || !targets.length}
        >
          {t("send-message.send")}
        </button>
      </div>
    </form>
  );
}

export const sendMessage = defineWidget({
  id: "core.send-message",
  name: "Send message",
  description: "Send one chat message to the platforms you pick.",
  icon: "send",
  category: "chat",
  minSize: { width: 240, height: 96 },
  // Targets are picked in the panel itself; nothing to store.
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: SendMessage,
});
