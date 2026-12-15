// SPDX-License-Identifier: AGPL-3.0-only
// Platform chips in the chat's panel header (Main.png): quick toggles for the `platforms` setting.
import { StatusDot } from "@hypedesk/ui";
import {
  type Platform,
  platformValues,
  useSourceStatus,
  type WidgetProps,
} from "@hypedesk/widget-sdk";
import { useTranslation } from "react-i18next";
import { ToggleChip } from "../../../../components/ToggleChip.tsx";
import type { ChatSettings } from "./index.ts";

export function ChatHeader({ settings, setSettings }: WidgetProps<ChatSettings>) {
  const { t } = useTranslation();
  const sources = useSourceStatus();
  // Platforms with a chat source; donations only arrive as events.
  const shown = platformValues.filter(
    (p) => p !== "donations" && sources.some((s) => s.platform === p),
  );
  const toggle = (p: Platform) => {
    const on = !settings.platforms.includes(p);
    setSettings({
      platforms: platformValues.filter((x) => (x === p ? on : settings.platforms.includes(x))),
    });
  };
  if (shown.length === 0) return null;
  return (
    <fieldset className="hd-chat-chips" aria-label={t("chat.settings.platforms.title")}>
      {shown.map((p) => (
        <ToggleChip
          key={p}
          className="hd-chat-chip"
          aria-label={t(`platforms.${p}`)}
          pressed={settings.platforms.includes(p)}
          onClick={() => toggle(p)}
        >
          <StatusDot platform={p} />
          {t(`chat.tags.${p}`)}
        </ToggleChip>
      ))}
    </fieldset>
  );
}
