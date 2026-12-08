// SPDX-License-Identifier: AGPL-3.0-only
// Whether a moderation action is available on a platform: shared by the user card (#45) and the
// keyboard shortcuts (#68).
import type { Capabilities, Platform, SourceState } from "@hypedesk/widget-sdk";
import type { TFunction } from "i18next";
import { messageText } from "./messages.ts";

export type Moderation = "deleteMessage" | "timeout" | "ban";

/** Why `cap` is off on `platform`, or undefined when a connected source there can do it. */
export function moderationBlock(
  t: TFunction,
  sources: readonly SourceState[],
  platform: Platform,
  cap: Moderation,
): string | undefined {
  const own = sources.filter((s) => s.platform === platform && s.status === "connected");
  if (own.some((s) => s.capabilities[cap as keyof Capabilities])) return undefined;
  const why = own.find((s) => s.unsupported?.[cap])?.unsupported?.[cap];
  return why ? messageText(t, why) : t("user-card.unsupported");
}
