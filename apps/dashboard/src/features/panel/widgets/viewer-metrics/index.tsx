// SPDX-License-Identifier: AGPL-3.0-only
// Viewer metrics (#44): viewers per platform, their total and live uptime, from ViewerStats.
// Styled as the top bar stats of docs/mockups/claude-design/Main.png, for layouts (dock, mobile)
// where the top bar is compact.
import { defineWidget } from "@hypedesk/widget-sdk";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ViewerStats } from "../../../../components/ViewerStats.tsx";
import "./viewer-metrics.css";

function ViewerMetrics() {
  const { t } = useTranslation();
  return (
    <section className="hd-metrics" aria-label={t("viewer-metrics.label")}>
      <ViewerStats />
    </section>
  );
}

export const viewerMetrics = defineWidget({
  id: "core.viewer-metrics",
  name: "Viewer metrics",
  description: "Viewers per platform, their total and live uptime.",
  icon: "chart",
  category: "metrics",
  minSize: { width: 160, height: 60 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: ViewerMetrics,
});
