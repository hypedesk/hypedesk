// SPDX-License-Identifier: AGPL-3.0-only
// Shared display formatters that follow the UI language.
import type { SourceState } from "@hypedesk/widget-sdk";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/** HH:mm, 24-hour, in the UI language (chat and user card timestamps). */
export function useTimeFormat(): Intl.DateTimeFormat {
  const { i18n } = useTranslation();
  return useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [i18n.language],
  );
}

/** A number with one decimal, e.g. "59.9", or "59,9" in Spanish. */
export const oneDecimal = (n: number, lng: string) =>
  new Intl.NumberFormat(lng, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);

/** A source's platform, kind and status, translated. */
export function useSourceLabel() {
  const { t } = useTranslation();
  return (s: Pick<SourceState, "platform" | "kind" | "status">) => ({
    platform: t(`platforms.${s.platform}`),
    kind: t(`sourceKinds.${s.kind}`),
    status: t(`connectionStatus.${s.status}`),
  });
}
