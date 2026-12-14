// SPDX-License-Identifier: AGPL-3.0-only
// User card (#45): the chatter last clicked in the chat, with moderation through the WidgetHost
// actions. Layout follows the User panel of docs/mockups/claude-design/Main.png.
import { Avatar } from "@hypedesk/ui";
import { defineWidget, useSourceStatus, useWidgetActions } from "@hypedesk/widget-sdk";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useShallow } from "zustand/react/shallow";
import { ActionButton } from "../../../../components/action.tsx";
import { errorText } from "../../../../lib/messages.ts";
import { type Moderation, moderationBlock } from "../../../../lib/moderation.ts";
import { fragments } from "../chat/Chat.tsx";
import {
  type ChatUser,
  selectRecentMessages,
  selectSelectedUser,
  useChatFeed,
  useChatStore,
} from "../chat/store.ts";
import "./user-card.css";

// Common timeout lengths, in seconds.
const DURATIONS = [60, 300, 600, 3600, 86_400, 604_800];
const UNITS = [
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
] as const;
const ROLES = ["broadcaster", "mod", "vip", "subscriber"] as const;

// English fallbacks; the settings form shows the `user-card.settings.*` translations (PR 147 convention).
export const userCardSettings = z.object({
  recentMessages: z.number().int().min(1).max(200).meta({
    title: "Recent messages",
    description: "How many of the user's latest messages to show.",
  }),
});
export type UserCardSettings = z.infer<typeof userCardSettings>;

function UserCard({ settings }: { settings: UserCardSettings }) {
  useChatFeed();
  const { t } = useTranslation();
  const user = useChatStore(selectSelectedUser);
  // The tour's moderation stop (#49) points here, with or without a user selected.
  if (!user)
    return (
      <div className="hd-user-empty" data-coachmark="moderation">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
        </svg>
        <p className="hd-muted">{t("user-card.empty")}</p>
      </div>
    );
  return <Card key={`${user.platform}:${user.id}`} user={user} limit={settings.recentMessages} />;
}

function Card({ user, limit }: { user: ChatUser; limit: number }) {
  const { t, i18n } = useTranslation();
  const actions = useWidgetActions();
  const sources = useSourceStatus();
  const recent = useChatStore(useShallow(selectRecentMessages(user, limit)));
  const total = useChatStore(
    (s) => s.messages.filter((m) => m.platform === user.platform && m.user.id === user.id).length,
  );
  const [seconds, setSeconds] = useState(600);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();

  // Why each moderation action is off, or undefined when a connected source can do it.
  const reason = (cap: Moderation) => moderationBlock(t, sources, user.platform, cap);
  const off = {
    deleteMessage: reason("deleteMessage"),
    timeout: reason("timeout"),
    ban: reason("ban"),
  };
  // Rejects after showing the error, so the ActionButton also ends in its error state.
  const run = async (p: Promise<void>) => {
    setError(undefined);
    try {
      await p;
    } catch (e) {
      setError(errorText(t, e));
      throw e;
    }
  };
  const guard = (cap: Moderation, button: ReactNode) => (
    <span className="hd-user-action" title={off[cap]}>
      {button}
    </span>
  );

  const duration = (s: number) => {
    const [unit, size] = UNITS.find(([, size]) => s % size === 0) ?? ["second", 1];
    return new Intl.NumberFormat(i18n.language, {
      style: "unit",
      unit,
      unitDisplay: "short",
    }).format(s / size);
  };
  const time = new Intl.DateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const roles = ROLES.filter((r) => user.roles[r]).map((r) => t(`user-card.roles.${r}`));
  const reasons = [...new Set(Object.values(off).filter(Boolean))];

  return (
    <div className="hd-user" data-coachmark="moderation">
      <header className="hd-user-head">
        <Avatar className="hd-user-avatar" src={user.avatarUrl} name={user.displayName} />
        <div className="hd-user-who">
          <h3>{user.displayName}</h3>
          <p className="hd-muted">{[t(`platforms.${user.platform}`), ...roles].join(" · ")}</p>
          {user.badges.length > 0 && (
            <p className="hd-user-badges">
              {user.badges.map((b) =>
                b.imageUrl ? (
                  <img key={b.id} src={b.imageUrl} alt={b.label} title={b.label} />
                ) : (
                  <span key={b.id} className="hd-badge">
                    {b.label}
                  </span>
                ),
              )}
            </p>
          )}
        </div>
      </header>
      <p className="hd-user-count">{t("user-card.messageCount", { count: total })}</p>

      <div className="hd-user-actions">
        <select
          className="hd-input"
          aria-label={t("user-card.duration")}
          value={seconds}
          disabled={!!off.timeout}
          onChange={(e) => setSeconds(Number(e.target.value))}
        >
          {DURATIONS.map((s) => (
            <option key={s} value={s}>
              {duration(s)}
            </option>
          ))}
        </select>
        {guard(
          "timeout",
          <ActionButton
            errorLabel={null}
            disabled={!!off.timeout}
            onAction={() =>
              run(actions.timeout({ platform: user.platform, userId: user.id, seconds }))
            }
          >
            {t("user-card.timeout")}
          </ActionButton>,
        )}
        {confirming ? (
          <>
            <ActionButton
              className="hd-button hd-user-danger"
              errorLabel={null}
              onAction={async () => {
                try {
                  await run(actions.ban({ platform: user.platform, userId: user.id }));
                } finally {
                  setConfirming(false);
                }
              }}
            >
              {t("user-card.confirmBan")}
            </ActionButton>
            <button type="button" className="hd-button" onClick={() => setConfirming(false)}>
              {t("cancel")}
            </button>
          </>
        ) : (
          guard(
            "ban",
            <button
              type="button"
              className="hd-button hd-user-danger"
              disabled={!!off.ban}
              onClick={() => setConfirming(true)}
            >
              {t("user-card.ban")}
            </button>,
          )
        )}
      </div>
      {/* Disabled buttons show no tooltip on touch or keyboard: the reasons stay visible too. */}
      {reasons.map((r) => (
        <p key={r} className="hd-muted hd-user-reason">
          {(["timeout", "ban", "deleteMessage"] as const)
            .filter((cap) => off[cap] === r)
            .map((cap) => t(`user-card.actions.${cap}`))
            .join(", ")}
          : {r}
        </p>
      ))}
      {error && (
        <p role="alert" className="hd-error">
          {error}
        </p>
      )}

      <h4 className="hd-user-heading">{t("user-card.recent")}</h4>
      <ul className="hd-user-messages" aria-label={t("user-card.recent")}>
        {recent.map((m) => (
          <li key={m.id} className={m.deleted ? "hd-user-deleted" : undefined}>
            <time className="hd-muted" dateTime={new Date(m.timestamp).toISOString()}>
              {time.format(m.timestamp)}
            </time>
            <q>{fragments(m)}</q>
            {guard(
              "deleteMessage",
              <ActionButton
                className="hd-button hd-user-delete"
                errorLabel={null}
                doneLabel={null}
                aria-label={t("user-card.deleteMessage")}
                disabled={!!off.deleteMessage || m.deleted}
                onAction={() => run(actions.deleteMessage(m.id))}
              >
                ×
              </ActionButton>,
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const userCard = defineWidget<UserCardSettings>({
  id: "core.user-card",
  name: "User card",
  description: "The chatter you click: info, recent messages and moderation.",
  icon: "user",
  category: "chat",
  minSize: { width: 240, height: 160 },
  settingsSchema: userCardSettings,
  defaultSettings: { recentMessages: 20 },
  component: UserCard,
});
