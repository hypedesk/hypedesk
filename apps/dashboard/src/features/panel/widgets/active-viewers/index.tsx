// SPDX-License-Identifier: AGPL-3.0-only
// Active viewers (#63): who was active in chat or events this session, most recent first.
// Built from what is already on the bus; a user drops out after a few idle minutes.
import { FeedList, PlatformIcon, useNow } from "@hypedesk/ui";
import {
  defineWidget,
  platformValues,
  type UnifiedUser,
  useChatMessages,
  useStreamEvents,
  useViewerStats,
  type WidgetProps,
} from "@hypedesk/widget-sdk";
import { useEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { streamStart } from "../../../../lib/viewer-metrics.ts";
import { UserBadges } from "../chat/Chat.tsx";
import { useChatStore } from "../chat/store.ts";
import "./active-viewers.css";

// ponytail: fixed cap on tracked users, least recently seen forgotten first; raise it or move
// tracking to the core if huge streams need the full session.
const MAX_USERS = 2000;
const MIN = 60_000;
const TICK_MS = 15_000;
// Every message moves its author to the top, which costs 20 ms with 500 rows: a long list is drawn
// at most once per second, a short one at once (issue 517).
const LONG_LIST = 50;
const LONG_LIST_MS = 1000;

const settingsSchema = z.object({
  platforms: z
    .array(z.enum(platformValues))
    .meta({ title: "Platforms", description: "Only users on these platforms are listed." }),
  minutes: z.number().int().min(1).max(120).meta({
    title: "Idle minutes",
    description: "A user drops out after this many minutes without activity.",
  }),
});
type Settings = z.infer<typeof settingsSchema>;

export interface Viewer {
  user: UnifiedUser;
  /** Chat messages this session. */
  messages: number;
  /** Timestamp of the latest message or event. */
  lastSeen: number;
}

/** Records one activity of `user` in `viewers` (keyed per platform user), keeping at most `max`. */
export function track(
  viewers: Map<string, Viewer>,
  a: { user: UnifiedUser; timestamp: number; message: boolean },
  max: number,
) {
  const key = `${a.user.platform}:${a.user.id}`;
  const v = viewers.get(key) ?? { user: a.user, messages: 0, lastSeen: a.timestamp };
  // Re-insert so Map order is least recently seen first.
  viewers.delete(key);
  viewers.set(key, {
    user: a.user, // latest name and badges win
    messages: v.messages + (a.message ? 1 : 0),
    lastSeen: Math.max(v.lastSeen, a.timestamp),
  });
  for (const k of viewers.keys()) {
    if (viewers.size <= max) break;
    viewers.delete(k);
  }
}

/** Users seen within the idle window before `now`, on the chosen platforms, newest first. */
export function activeViewers(viewers: Iterable<Viewer>, s: Settings, now: number): Viewer[] {
  return [...viewers]
    .filter((v) => s.platforms.includes(v.user.platform) && now - v.lastSeen <= s.minutes * MIN)
    .sort((a, b) => b.lastSeen - a.lastSeen);
}

function ActiveViewers({ settings }: WidgetProps<Settings>) {
  const { t, i18n } = useTranslation();
  const viewers = useRef(new Map<string, Viewer>()).current;
  const [, render] = useReducer((n: number) => n + 1, 0);
  const since = streamStart(useViewerStats());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const seen = (user: UnifiedUser | undefined, timestamp: number, message: boolean) => {
    if (!user || (since !== undefined && timestamp < since)) return;
    track(viewers, { user, timestamp, message }, MAX_USERS);
    if (viewers.size <= LONG_LIST) return render();
    timer.current ??= setTimeout(() => {
      timer.current = undefined;
      render();
    }, LONG_LIST_MS);
  };
  useChatMessages((m) => seen(m.user, m.timestamp, true));
  useStreamEvents((e) => seen(e.user, e.timestamp, false));

  // A new session drops everyone seen before it.
  useEffect(() => {
    if (since === undefined) return;
    for (const [k, v] of viewers) if (v.lastSeen < since) viewers.delete(k);
    render();
  }, [since, viewers]);
  // Refresh "last seen" and drop idle users.
  useNow(TICK_MS);

  const now = Date.now();
  const rows = activeViewers(viewers.values(), settings, now);
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: "always" });
  const ago = (ts: number) => {
    const m = Math.floor((now - ts) / MIN);
    return m < 1 ? t("active-viewers.justNow") : rtf.format(-m, "minute");
  };
  const select = useChatStore((s) => s.select);

  return (
    <FeedList
      className="hd-active"
      label={t("active-viewers.label")}
      header={
        <h3 className="hd-active-count">{t("active-viewers.count", { count: rows.length })}</h3>
      }
      empty={rows.length === 0 && t("active-viewers.empty")}
    >
      <ul>
        {rows.map((v) => (
          <li key={`${v.user.platform}:${v.user.id}`} className="hd-active-row">
            <PlatformIcon platform={v.user.platform} label={t(`platforms.${v.user.platform}`)} />
            <span className="hd-active-user">
              <UserBadges user={v.user} />
              <button type="button" className="hd-active-name" onClick={() => select(v.user)}>
                {v.user.displayName}
              </button>
            </span>
            <span className="hd-active-meta">
              {t("active-viewers.messages", { count: v.messages })}
            </span>
            <span className="hd-active-meta">
              <time dateTime={new Date(v.lastSeen).toISOString()}>{ago(v.lastSeen)}</time>
            </span>
          </li>
        ))}
      </ul>
    </FeedList>
  );
}

export const activeViewersWidget = defineWidget<Settings>({
  id: "core.active-viewers",
  name: "Active viewers",
  description: "Who is active in chat and events this session, most recent first.",
  icon: "users",
  category: "chat",
  minSize: { width: 200, height: 120 },
  settingsSchema,
  defaultSettings: { platforms: [...platformValues], minutes: 10 },
  component: ActiveViewers,
});
