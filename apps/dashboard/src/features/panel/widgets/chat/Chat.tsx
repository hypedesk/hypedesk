// SPDX-License-Identifier: AGPL-3.0-only
import { EmptyState, PlatformIcon } from "@hypedesk/ui";
import { type ChatMessage, useSourceStatus, type WidgetProps } from "@hypedesk/widget-sdk";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  createElement,
  type KeyboardEvent,
  type MouseEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { ChatSettings } from "./index.ts";
import { type ChatRow, selectMessages, useChatFeed, useChatStore } from "./store.ts";
import "./chat.css";

/** A user's platform badges: the image when there is one, else the label (issue 217). */
export function UserBadges({ user }: { user: ChatMessage["user"] }) {
  return user.badges.map((b) =>
    b.imageUrl ? (
      <img key={b.id} className="hd-chat-ubadge" src={b.imageUrl} alt={b.label} title={b.label} />
    ) : (
      <span key={b.id} className="hd-chat-ubadge hd-chat-ubadge-text">
        {b.label}
      </span>
    ),
  );
}

// Within this distance of the bottom the list follows new messages.
const STICK_PX = 32;

// Dockview moves a panel (a stack, a split, a tab shown again) by re-inserting its element, and
// the browser resets a re-inserted element's scroll to the top without a scroll event or, when
// the size stays the same, a resize. The list kept its old range below an empty viewport (issue 386).
// A custom element's `connectedCallback` is the one signal that every re-insertion sends. It runs
// before dockview has sized the new group, so the write waits for the next frame (still before
// paint): written at once, it was clamped to the half-built group's height.
const REATTACH = "hd-chat-reattach";
class Reattach extends HTMLElement {
  onReattach?: () => void;
  #mounted = false;
  connectedCallback() {
    if (this.#mounted) requestAnimationFrame(() => this.onReattach?.());
    this.#mounted = true;
  }
}
if (!customElements.get(REATTACH)) customElements.define(REATTACH, Reattach);

export function Chat({ settings }: WidgetProps<ChatSettings>) {
  useChatFeed();
  const { t, i18n } = useTranslation();
  const all = useChatStore(selectMessages);
  const select = useChatStore((s) => s.selectMessage);
  const focusMessage = useChatStore((s) => s.focusMessage);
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
    // After the virtualizer has read the scroll: React's onScroll runs before it and saw the
    // previous offset, so the button showed at the bottom.
    onChange: (v) => setBehind(!v.isAtEnd()),
  });
  const toLatest = () => list.scrollToIndex(messages.length - 1, { align: "end" });
  // Put the element back where the list still is, written directly: the list's own commands
  // skip it, since by its count it is already there. At the bottom it stays at the bottom of
  // the new group, whatever its height; scrolled up it keeps its place. `behind` is from before
  // the move: the list measures the new group by now.
  const reanchor = () => {
    const el = scroller.current;
    if (el) el.scrollTop = behind ? (list.scrollOffset ?? 0) : el.scrollHeight;
  };

  // Roving tabindex (issue 341): the log is one Tab stop. It is the selected message while it is
  // rendered, else the newest rendered one. Arrows move the selection; Enter opens the user card.
  const items = list.getVirtualItems();
  const rendered = items.some((row) => messages[row.index]?.id === selectedId);
  const tabStop = rendered ? selectedId : messages[items.at(-1)?.index ?? -1]?.id;
  // The row to focus once the virtualizer has rendered it.
  const focusNext = useRef<string>(undefined);
  useLayoutEffect(() => {
    const id = focusNext.current;
    const row = id && scroller.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    if (!row) return;
    focusNext.current = undefined;
    row.focus();
  });
  const rowOf = (e: { target: EventTarget }) =>
    messages[Number((e.target as HTMLElement).closest<HTMLElement>(".hd-chat-row")?.dataset.index)];
  const onKeyDown = (e: KeyboardEvent) => {
    const m = rowOf(e);
    if (!m) return;
    if (e.key === "Enter") return select(m);
    const at = messages.indexOf(m);
    const to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: messages.length - 1 }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const next = messages[Math.max(0, Math.min(messages.length - 1, to))] as ChatRow;
    focusMessage(next);
    focusNext.current = next.id;
    list.scrollToIndex(messages.indexOf(next));
  };
  const onClick = (e: MouseEvent) => {
    const m = rowOf(e);
    if (m) select(m);
  };

  const label = t("widgetNames.core.chat");
  return (
    <div className="hd-chat">
      {createElement(REATTACH, {
        hidden: true,
        ref: (el: Reattach | null) => {
          if (el) el.onReattach = reanchor;
        },
      })}
      <div
        ref={scroller}
        className="hd-chat-scroll"
        role="log"
        aria-label={label}
        onKeyDown={onKeyDown}
        onClick={onClick}
      >
        {messages.length === 0 ? (
          <EmptyState className="hd-chat-empty">{t("chat.empty")}</EmptyState>
        ) : (
          <div className="hd-chat-inner" style={{ height: list.getTotalSize() }}>
            {items.map((row) => {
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
                  data-id={m.id}
                  data-platform={m.platform}
                  tabIndex={m.id === tabStop ? 0 : -1}
                  aria-current={m.id === selectedId || undefined}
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
                    {settings.showBadges && <UserBadges user={m.user} />}
                    <span className="hd-chat-name">{m.user.displayName}</span>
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

/** A message as text, emotes and mentions (the chat and the user card). */
export const fragments = (m: ChatMessage) =>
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
