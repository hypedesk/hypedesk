// SPDX-License-Identifier: AGPL-3.0-only
// Activity feed (#43): follows, subs, gifts, bits, raids, TikTok gifts/likes/shares, Kicks, Super
// Chats, memberships, donations and channel point redemptions (issue 203) from every source in one list, newest first.
import { FeedList, formatMoney } from "@hypedesk/ui";
import {
  defineWidget,
  platformValues,
  type StreamEvent,
  streamEventTypeValues,
  useStreamEvents,
} from "@hypedesk/widget-sdk";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import "./activity-feed.css";

// ponytail: fixed history; make it a setting if someone needs a longer one.
const MAX_EVENTS = 200;

const minimum = (title: string, description: string) =>
  z.number().min(0).meta({ title, description });

const settingsSchema = z.object({
  types: z
    .array(z.enum(streamEventTypeValues))
    .meta({ title: "Event types", description: "Only these events are shown." }),
  platforms: z
    .array(z.enum(platformValues))
    .meta({ title: "Platforms", description: "Only events from these platforms are shown." }),
  minBits: minimum("Minimum bits", "Hide cheers with fewer bits."),
  minDiamonds: minimum("Minimum diamonds", "Hide TikTok gifts worth fewer diamonds."),
  minKicks: minimum("Minimum Kicks", "Hide Kicks gifts with fewer Kicks."),
  minMoney: minimum(
    "Minimum money",
    "Hide Super Chats and donations below this amount, in their own currency.",
  ),
});
type Settings = z.infer<typeof settingsSchema>;

// The unit each minimum applies to; other types have no minimum.
const MINIMUM = {
  cheer: "minBits",
  tiktokGift: "minDiamonds",
  kicksGift: "minKicks",
  superChat: "minMoney",
  donation: "minMoney",
} as const satisfies Partial<Record<StreamEvent["type"], keyof Settings>>;

/** The newest MAX_EVENTS shown and, apart, hidden ones (issue 517): many likes must not push a gift out. */
function trim(events: StreamEvent[], s: Settings): StreamEvent[] {
  // Only now and then: it runs per event.
  if (events.length <= 3 * MAX_EVENTS) return events;
  let [shown, hidden] = [0, 0];
  return events.filter((e) => (shows(e, s) ? shown++ : hidden++) < MAX_EVENTS);
}

export function shows(e: StreamEvent, s: Settings): boolean {
  const min = MINIMUM[e.type as keyof typeof MINIMUM];
  // ponytail: money minimums ignore the currency (5 USD and 5 EUR both pass 5); convert if mixed
  // currencies turn out to matter.
  return (
    s.types.includes(e.type) &&
    s.platforms.includes(e.platform) &&
    (e.amount ?? 0) >= (min ? s[min] : 0)
  );
}

// The right column is what an event is worth, always with its unit (issue 525). Counts such as a raid's
// viewers are already in the text.
const VALUE = new Set<StreamEvent["type"]>(["cheer", "tiktokGift", "kicksGift"]);
const MONEY = new Set<StreamEvent["type"]>(["superChat", "donation"]);

// Donation services' display names by id (brand names, not translated).
const SERVICES: Record<string, string> = {
  streamelements: "StreamElements",
  streamlabs: "Streamlabs",
  kofi: "Ko-fi",
  tipeeestream: "TipeeeStream",
  donordrive: "DonorDrive",
  fourthwall: "Fourthwall",
  pallygg: "Pally.gg",
};

// StreamEvent.service (BRIEF §4, v15): the payment service behind a donation.
export function service({ service: id }: StreamEvent): string | undefined {
  return id ? (SERVICES[id.toLowerCase()] ?? id) : undefined;
}

function amount(t: TFunction, e: StreamEvent, lng: string): string {
  if (e.amount === undefined) return "";
  if (VALUE.has(e.type)) return t(`top-gifters.units.${e.type}`, { count: e.amount });
  if (!MONEY.has(e.type)) return "";
  return e.currency
    ? formatMoney(e.amount, e.currency, lng)
    : new Intl.NumberFormat(lng).format(e.amount);
}

/** What happened, without the user: "Gifted 5 subs: message". Shared with the alert queue (#59). */
export function eventText(t: TFunction, e: StreamEvent): string {
  const key =
    e.type === "resub" && !e.amount
      ? "sub"
      : e.type === "giftSub" && e.recipient
        ? "giftSubTo"
        : e.type;
  const line = t(`activity-feed.events.${key}`, {
    count: e.amount ?? 1,
    gift: e.giftName ?? t("activity-feed.aGift"),
    reward: e.reward?.title ?? t("activity-feed.aReward"),
    recipient: e.recipient?.displayName,
  });
  return e.message ? t("activity-feed.withMessage", { text: line, message: e.message }) : line;
}

function ActivityFeed({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const [events, setEvents] = useState<StreamEvent[]>([]);
  useStreamEvents((e) => setEvents((prev) => trim([e, ...prev], settings)));
  // Filtered on render, so a settings change applies to what is already in the feed.
  const shown = events.filter((e) => shows(e, settings)).slice(0, MAX_EVENTS);

  const text = (e: StreamEvent) => eventText(t, e);

  return (
    <FeedList
      className="hd-activity"
      role="log"
      label={t("activity-feed.label")}
      empty={shown.length === 0 && t("activity-feed.empty")}
    >
      <ul>
        {shown.map((e) => (
          <li key={e.id} className={`hd-activity-row hd-activity-${e.platform}`}>
            <div className="hd-activity-body">
              <div>
                <span className="hd-activity-user">
                  {e.user?.displayName ?? t("activity-feed.anonymous")}
                </span>{" "}
                <span className="hd-activity-platform">
                  {service(e) ?? t(`platforms.${e.platform}`)}
                </span>
              </div>
              <div className="hd-activity-text">{text(e)}</div>
            </div>
            <span
              className={MONEY.has(e.type) ? "hd-activity-amount hd-money" : "hd-activity-amount"}
            >
              {amount(t, e, i18n.language)}
            </span>
          </li>
        ))}
      </ul>
    </FeedList>
  );
}

export const activityFeed = defineWidget<Settings>({
  id: "core.activity-feed",
  name: "Activity feed",
  description:
    "Follows, subs, gifts, bits, raids, TikTok gifts, Kicks, Super Chats, memberships, donations and channel point redemptions in one list.",
  icon: "activity",
  category: "events",
  minSize: { width: 220, height: 160 },
  settingsSchema,
  defaultSettings: {
    types: [...streamEventTypeValues],
    platforms: [...platformValues],
    minBits: 0,
    minDiamonds: 0,
    minKicks: 0,
    minMoney: 0,
  },
  component: ActivityFeed,
});
