// SPDX-License-Identifier: AGPL-3.0-only
// Stream info (#60): the title and category each platform has now, and one form that sets them on
// the checked platforms (through the Streamer.bot action pack for Twitch and Kick).
import { ErrorText, useStore } from "@hypedesk/ui";
import { defineWidget, type Store } from "@hypedesk/widget-sdk";
import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Loading } from "../../../../components/Loading.tsx";
import { StreamInfoApply } from "../../../../components/StreamInfoApply.tsx";
import { noStore, type StreamInfoState } from "../../../../lib/core-host.ts";
import { useCoreResource } from "../../../../lib/use-core-resource.ts";
import "./stream-info.css";

/** The core's live stream info (issue 517); the dashboard provides `CoreHost.streamInfo`. */
export const StreamInfoContext = createContext<Store<StreamInfoState | undefined>>(noStore);

function StreamInfo() {
  const { t } = useTranslation();
  const { data, failed, reload } = useCoreResource<StreamInfoState>("stream-info");
  // The core sends every change, so its last frame is never older than the read.
  const live = useStore(useContext(StreamInfoContext));
  const info = live ?? data;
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
      {failed && !live && <ErrorText>{t("streamInfo.loadError")}</ErrorText>}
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
