// SPDX-License-Identifier: AGPL-3.0-only
import { PlatformIcon } from "@hypedesk/ui";
import { type ChatMessage, useSourceStatus, type WidgetProps } from "@hypedesk/widget-sdk";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatSettings } from "./index.ts";
import { type ChatRow, selectMessages, useChatFeed, useChatStore } from "./store.ts";
import "./chat.css";

// Within this distance of the bottom the list follows new messages.
const STICK_PX = 32;

export function Chat({ settings }: WidgetProps<ChatSettings>) {
  useChatFeed();
  const { t, i18n } = useTranslation();
  const all = useChatStore(selectMessages);
  const select = useChatStore((s) => s.selectMessage);
  const selectedId = useChatStore((s) => s.selectedMessage?.id);
  const { platforms, deletedMessages, highlightMentions, mentionNames } = settings;

  // Settings arrive as new objects on every dashboard render: key the memos on their contents.
  const platformKey = platforms.join();
  const messages = useMemo(() => {
    const shown = new Set(platformKey.split(","));
    return all.filter((m) => shown.has(m.platform) && !(m.deleted && deletedMessages === "hide"));
  }, [all, platformKey, deletedMessages]);
  // The connected accounts are "you"; `mentionNames` adds more (or stands in when none is known).
  const accounts = useSourceStatus().flatMap((src) => (src.account ? [src.account.login] : []));
  const namesKey = highlightMentions ? [...accounts, ...mentionNames].join("\n").toLowerCase() : "";
  const names = useMemo(() => new Set(namesKey.split("\n").filter(Boolean)), [namesKey]);
  const time = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [i18n.language],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const [behind, setBehind] = useState(false);
  const list = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 28,
    getItemKey: (i) => (messages[i] as ChatMessage).id,
    overscan: 8,
    // Stays at the newest message while the user is at the bottom; scrolling up pauses it.
    anchorTo: "end",
    initialOffset: (v) => v.getTotalSize(),
    followOnAppend: true,
    scrollEndThreshold: STICK_PX,
  });
  const toLatest = () => list.scrollToIndex(messages.length - 1, { align: "end" });

  const label = t("widgetNames.core.chat");
  return (
    <div className="hd-chat">
      <div
        ref={scroller}
        className="hd-chat-scroll"
        role="log"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus so the keyboard can scroll it (WCAG 2.1.1).
        tabIndex={0}
        onScroll={() => setBehind(!list.isAtEnd())}
      >
        {messages.length === 0 ? (
          <p className="hd-chat-empty">{t("chat.empty")}</p>
        ) : (
          <div className="hd-chat-inner" style={{ height: list.getTotalSize() }}>
            {list.getVirtualItems().map((row) => {
              const m = messages[row.index] as ChatRow;
              const mention =
                names.size > 0 &&
                m.fragments.some((f) => f.type === "mention" && names.has(f.login));
              const first = settings.highlightFirstMessage && m.isFirstMessage;
              const classes = ["hd-chat-row"];
              if (mention) classes.push("hd-chat-mention");
              if (first) classes.push("hd-chat-first");
              if (m.deleted) classes.push("hd-chat-deleted");
              if (m.event) classes.push("hd-chat-event");
              if (m.id === selectedId) classes.push("hd-chat-selected");
              return (
                <article
                  key={row.key}
                  ref={list.measureElement}
                  data-index={row.index}
                  data-platform={m.platform}
                  className={classes.join(" ")}
                  style={{ transform: `translateY(${row.start}px)` }}
                  aria-posinset={row.index + 1}
                  aria-setsize={messages.length}
                >
                  {settings.showTimestamps && (
                    <time className="hd-chat-time" dateTime={new Date(m.timestamp).toISOString()}>
                      {time.format(m.timestamp)}
                    </time>
                  )}
                  <PlatformIcon
                    className="hd-chat-tag"
                    platform={m.platform}
                    label={t(`platforms.${m.platform}`)}
                  />
                  <div className="hd-chat-body">
                    {m.replyTo && (
                      <div className="hd-chat-reply">
                        {t("chat.replyingTo", { login: m.replyTo.login, text: m.replyTo.text })}
                      </div>
                    )}
                    {settings.showBadges &&
                      m.user.badges.map((b) =>
                        b.imageUrl ? (
                          <img
                            key={b.id}
                            className="hd-chat-ubadge"
                            src={b.imageUrl}
                            alt={b.label}
                            title={b.label}
                          />
                        ) : (
                          <span key={b.id} className="hd-chat-ubadge hd-chat-ubadge-text">
                            {b.label}
                          </span>
                        ),
                      )}
                    <button
                      type="button"
                      className="hd-chat-name"
                      aria-pressed={m.id === selectedId}
                      onClick={() => select(m)}
                    >
                      {m.user.displayName}
                    </button>
                    {first && <span className="hd-chat-badge">{t("chat.firstMessage")}</span>}{" "}
                    {m.event && (
                      <span className="hd-chat-note">
                        {t(`chat.events.${m.event.type}`, {
                          count: m.event.amount ?? 1,
                          reward: m.event.reward?.title ?? "",
                        })}{" "}
                      </span>
                    )}
                    <span className="hd-chat-text">{fragments(m)}</span>
                    {m.deleted && <span className="hd-chat-note"> {t("chat.deleted")}</span>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
      {behind && (
        <button type="button" className="hd-button hd-chat-jump" onClick={toLatest}>
          {t("chat.jumpToLatest")}
        </button>
      )}
    </div>
  );
}

const fragments = (m: ChatMessage) =>
  m.fragments.length === 0
    ? m.text
    : m.fragments.map((f, i) => {
        // Fragments never reorder, so the index is a stable key.
        const key = i;
        if (f.type === "emote")
          return (
            <img
              key={key}
              className="hd-chat-emote"
              src={f.imageUrl}
              alt={f.name}
              title={f.name}
              loading="lazy"
            />
          );
        if (f.type === "mention")
          return (
            <span key={key} className="hd-chat-at">
              @{f.login}
            </span>
          );
        return f.text;
      });
