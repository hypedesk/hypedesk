// SPDX-License-Identifier: MIT
// Example widget: total viewers across the platforms chosen in its settings.
import { createElement } from "react";
import { z } from "zod";
import { defineWidget, platformValues, useViewerStats, type WidgetProps } from "../src/index.ts";

const settingsSchema = z.object({
  platforms: z.array(z.enum(platformValues)).describe("Platforms to add up"),
  label: z.string().max(40),
});

function ViewerCount({ settings }: WidgetProps<z.infer<typeof settingsSchema>>) {
  const total = useViewerStats()
    .filter((s) => settings.platforms.includes(s.platform))
    .reduce((sum, s) => sum + s.viewers, 0);
  return createElement("output", null, `${settings.label}: ${total}`);
}

export const viewerCount = defineWidget({
  id: "example.viewer-count",
  name: "Viewer count",
  description: "Total viewers across the selected platforms.",
  icon: "eye",
  category: "metrics",
  settingsSchema,
  defaultSettings: { platforms: [...platformValues], label: "Viewers" },
  component: ViewerCount,
});
