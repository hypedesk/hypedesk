// SPDX-License-Identifier: AGPL-3.0-only
// Stream info (#60): the title and category each platform has now, and one form that sets them on
// the checked platforms (through the Streamer.bot action pack for Twitch and Kick).
import { ErrorText } from "@hypedesk/ui";
import { defineWidget } from "@hypedesk/widget-sdk";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Loading } from "../../../../components/Loading.tsx";
import { StreamInfoApply } from "../../../../components/StreamInfoApply.tsx";
import { useCoreResource } from "../../../../lib/use-core-resource.ts";
import "./stream-info.css";

type Info = { platforms: Record<string, { category?: string; title?: string } | undefined> };

function StreamInfo() {
  const { t } = useTranslation();
  const { data: info, failed, reload } = useCoreResource<Info>("stream-info");
  const known = Object.entries(info?.platforms ?? {}).filter(([, v]) => v?.category || v?.title);

  return (
    <div className="hd-stream-info">
      {info ? (
        known.length ? (
          <ul className="hd-stream-info-now">
            {known.map(([p, v]) => (
              <li key={p}>
                <strong>{t(`platforms.${p}`)}</strong> {v?.category ?? "—"} · {v?.title ?? "—"}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hd-muted">{t("streamInfoApply.nothingYet")}</p>
        )
      ) : failed ? null : (
        <Loading lines={2} />
      )}
      {failed && <ErrorText>{t("streamInfo.loadError")}</ErrorText>}
      {/* `failed` shows a failed reload. */}
      <StreamInfoApply onApplied={() => void reload().catch(() => {})} />
    </div>
  );
}

export const streamInfo = defineWidget({
  id: "core.stream-info",
  name: "Stream info",
  description: "See and change the title and category on every platform at once.",
  icon: "info",
  category: "stream",
  minSize: { width: 260, height: 200 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: StreamInfo,
});
