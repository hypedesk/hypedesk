// SPDX-License-Identifier: MIT
// The default "Neutral" theme (BRIEF §6). Overlay values: issue #35.
import type { Theme } from "./schema.ts";

export const neutral = {
  name: "Neutral",
  mode: "dark",
  tokens: {
    bg: { app: "#1B1C20", panel: "#24262B", panelHeader: "#2C2F35", hover: "#31343B" },
    border: { default: "#373A41" },
    text: { primary: "#E4E5E7", secondary: "#9DA1A9" },
    accent: "#60A5FA",
    danger: "#E5484D",
    warning: "#F5A524",
    success: "#3DD68C",
    platform: { twitch: "#9146FF", kick: "#53FC18", tiktok: "#FE2C55", youtube: "#FF0000" },
    font: { ui: "Inter", mono: "JetBrains Mono", scale: 1 },
    radius: { panel: 4, control: 3 },
    density: "compact",
    overlay: {
      bg: "#00000000",
      messageBg: "#1B1C20CC",
      text: "#E4E5E7",
      font: "Inter",
      fontSize: 20,
      radius: 4,
    },
  },
} satisfies Theme;
