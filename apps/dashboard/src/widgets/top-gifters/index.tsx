// SPDX-License-Identifier: AGPL-3.0-only
// Top gifters (#48): who gave the most this session, one leaderboard per platform and unit
// (diamonds, bits, gifted subs, Kicks, gifted memberships, money per currency). Units and
// currencies are never added together.
import {
  defineWidget,
  type Platform,
  platformValues,
  type StreamEvent,
  type UnifiedUser,
  useStreamEvents,
  useViewerStats,
} from "@hypedesk/widget-sdk";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { service } from "../activity-feed/index.tsx";
import "./top-gifters.css";

// ponytail: fixed cap on kept events; aggregate as they arrive if long streams need more.
const MAX_EVENTS = 5000;

// Event types that count, in display order within a platform.
const COUNTED = [
  "tiktokGift",
  "cheer",
  "giftSub",
  "kicksGift",
  "giftMembership",
  "superChat",
  "donation",
] as const satisfies readonly StreamEvent["type"][];
type Counted = (typeof COUNTED)[number];
const MONEY = new Set<Counted>(["superChat", "donation"]);
const isCounted = (t: StreamEvent["type"]): t is Counted =>
  (COUNTED as readonly string[]).includes(t);

const settingsSchema = z.object({
  platforms: z
    .array(z.enum(platformValues))
    .meta({ title: "Platforms", description: "Only supporters on these platforms are ranked." }),
  limit: z.number().int().min(1).max(50).meta({
    title: "Rows per leaderboard",
    description: "How many supporters each leaderboard shows.",
  }),
});
type Settings = z.infer<typeof settingsSchema>;

export interface Row {
  user: UnifiedUser;
  total: number;
  /** Payment service of the latest donation (Ko-fi, StreamElements…). */
  service?: string;
}
export interface Leaderboard {
  /** `<platform>:<type>` plus `:<currency>` for money. */
  key: string;
  platform: Platform;
  type: Counted;
  currency?: string;
  rows: Row[];
}

/** Leaderboards of the session: events at or after `since` (the stream start), when known. */
export function leaderboards(events: StreamEvent[], s: Settings, since?: number): Leaderboard[] {
  const boards = new Map<string, Leaderboard & { byUser: Map<string, Row> }>();
  for (const e of events) {
    if (!isCounted(e.type) || !e.user || !s.platforms.includes(e.platform)) continue;
    if (since !== undefined && e.timestamp < since) continue;
    const currency = MONEY.has(e.type) ? (e.currency ?? "") : undefined;
    const key = [e.platform, e.type, currency].filter((p) => p !== undefined).join(":");
    let b = boards.get(key);
    if (!b) {
      b = { key, platform: e.platform, type: e.type, currency, rows: [], byUser: new Map() };
      boards.set(key, b);
    }
    const row = b.byUser.get(e.user.id) ?? { user: e.user, total: 0 };
    // Gifted subs/memberships without a count are one gift.
    row.total += e.amount ?? (MONEY.has(e.type) ? 0 : 1);
    row.user = e.user; // latest display name wins
    row.service = service(e);
    b.byUser.set(e.user.id, row);
  }
  const order = (b: Leaderboard) =>
    platformValues.indexOf(b.platform) * COUNTED.length + COUNTED.indexOf(b.type);
  return [...boards.values()]
    .sort((a, b) => order(a) - order(b) || (a.currency ?? "").localeCompare(b.currency ?? ""))
    .map(({ byUser, ...b }) => ({
      ...b,
      rows: [...byUser.values()].sort((x, y) => y.total - x.total).slice(0, s.limit),
    }));
}

function money(value: number, currency: string, lng: string): string {
  try {
    return new Intl.NumberFormat(lng, { style: "currency", currency }).format(value);
  } catch {
    // Not an ISO 4217 code: number plus the code as given.
    return `${new Intl.NumberFormat(lng).format(value)} ${currency}`.trim();
  }
}

function TopGifters({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const uid = useId();
  const [events, setEvents] = useState<StreamEvent[]>([]);
  useStreamEvents((e) => {
    if (isCounted(e.type)) setEvents((prev) => [...prev, e].slice(-MAX_EVENTS));
  });
  const starts = useViewerStats().flatMap((s) => (s.startedAt === undefined ? [] : [s.startedAt]));
  const since = starts.length ? Math.min(...starts) : undefined;
  const boards = leaderboards(events, settings, since);

  const value = (b: Leaderboard, total: number) =>
    b.currency !== undefined
      ? money(total, b.currency, i18n.language)
      : t(`top-gifters.units.${b.type}`, { count: total });

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard (WCAG 2.1.1).
    <section className="hd-top" aria-label={t("top-gifters.label")} tabIndex={0}>
      {boards.length === 0 ? (
        <p className="hd-muted hd-top-empty">{t("top-gifters.empty")}</p>
      ) : (
        boards.map((b) => {
          const id = `${uid}-${b.key}`;
          return (
            <div key={b.key} className="hd-top-board">
              <h3 id={id} className="hd-top-heading">
                {t(`top-gifters.headings.${b.type}`, {
                  platform: t(`platforms.${b.platform}`),
                  currency: b.currency,
                })}
              </h3>
              <ol aria-labelledby={id}>
                {b.rows.map((r, i) => (
                  <li key={r.user.id} className="hd-top-row">
                    <span className="hd-top-rank" aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className="hd-top-user">{r.user.displayName}</span>
                    <span className="hd-top-platform">
                      {r.service ?? t(`platforms.${b.platform}`)}
                    </span>
                    <span className="hd-top-value">{value(b, r.total)}</span>
                  </li>
                ))}
              </ol>
            </div>
          );
        })
      )}
    </section>
  );
}

export const topGifters = defineWidget<Settings>({
  id: "core.top-gifters",
  name: "Top gifters",
  description:
    "This session's top supporters: TikTok diamonds, bits, gifted subs, Kicks, gifted memberships, Super Chats and donations.",
  icon: "trophy",
  category: "events",
  minSize: { width: 200, height: 120 },
  settingsSchema,
  defaultSettings: { platforms: [...platformValues], limit: 5 },
  component: TopGifters,
});
