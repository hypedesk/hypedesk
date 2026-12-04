// SPDX-License-Identifier: AGPL-3.0-only
// Activity feed (#43): follows, subs, gifts, bits, raids, TikTok gifts/likes/shares, Kicks, Super
// Chats, memberships and donations from every source in one list, newest first.
import {
  defineWidget,
  platformValues,
  type StreamEvent,
  streamEventTypeValues,
  useStreamEvents,
} from "@hypedesk/widget-sdk";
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

// Types whose amount goes in the right column (the others carry months or nothing useful there).
const AMOUNT = new Set<StreamEvent["type"]>([
  "cheer",
  "raid",
  "giftSub",
  "tiktokGift",
  "like",
  "kicksGift",
  "superChat",
  "donation",
  "giftMembership",
]);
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

// TODO: drop the cast once StreamEvent.service (BRIEF v15, pull request 144) is generated. Until
// then Streamer.bot donations carry the service as the donor's only badge.
export function service(e: StreamEvent): string | undefined {
  const id = (e as { service?: string }).service;
  if (id) return SERVICES[id.toLowerCase()] ?? id;
  return e.platform === "donations" ? e.user?.badges[0]?.label : undefined;
}

function amount(e: StreamEvent, lng: string): string {
  if (e.amount === undefined || !AMOUNT.has(e.type)) return "";
  if (MONEY.has(e.type) && e.currency) {
    try {
      return new Intl.NumberFormat(lng, { style: "currency", currency: e.currency }).format(
        e.amount,
      );
    } catch {
      // Not an ISO 4217 code: number plus the code as given.
      return `${new Intl.NumberFormat(lng).format(e.amount)} ${e.currency}`;
    }
  }
  return new Intl.NumberFormat(lng).format(e.amount);
}

function ActivityFeed({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const [events, setEvents] = useState<StreamEvent[]>([]);
  useStreamEvents((e) => setEvents((prev) => [e, ...prev].slice(0, MAX_EVENTS)));
  // Filtered on render, so a settings change applies to what is already in the feed.
  const shown = events.filter((e) => shows(e, settings));

  const text = (e: StreamEvent) => {
    const key =
      e.type === "resub" && !e.amount
        ? "sub"
        : e.type === "giftSub" && e.recipient
          ? "giftSubTo"
          : e.type;
    const line = t(`activity-feed.events.${key}`, {
      count: e.amount ?? 1,
      gift: e.giftName ?? t("activity-feed.aGift"),
      recipient: e.recipient?.displayName,
    });
    return e.message ? t("activity-feed.withMessage", { text: line, message: e.message }) : line;
  };

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable log must be reachable by keyboard (WCAG 2.1.1).
    <div className="hd-activity" role="log" aria-label={t("activity-feed.label")} tabIndex={0}>
      {shown.length === 0 ? (
        <p className="hd-muted hd-activity-empty">{t("activity-feed.empty")}</p>
      ) : (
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
                {amount(e, i18n.language)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const activityFeed = defineWidget<Settings>({
  id: "core.activity-feed",
  name: "Activity feed",
  description:
    "Follows, subs, gifts, bits, raids, TikTok gifts, Kicks, Super Chats, memberships and donations in one list.",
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
