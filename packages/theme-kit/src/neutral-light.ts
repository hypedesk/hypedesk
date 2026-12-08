// SPDX-License-Identifier: MIT
// "Neutral Light": Neutral's sober identity on light grays (BRIEF §6, #70).
import type { Theme } from "./schema.ts";

export const neutralLight = {
  name: "Neutral Light",
  mode: "light",
  tokens: {
    bg: { app: "#F3F4F6", panel: "#FFFFFF", panelHeader: "#E9EBEE", hover: "#E2E5E9" },
    border: { default: "#D4D7DC" },
    text: { primary: "#1B1C20", secondary: "#555A63" },
    accent: "#1D4ED8",
    danger: "#B42318",
    warning: "#8A4B00",
    success: "#157043",
    platform: { twitch: "#9146FF", kick: "#53FC18", tiktok: "#FE2C55", youtube: "#FF0000" },
    font: { ui: "Inter", mono: "JetBrains Mono", scale: 1 },
    radius: { panel: 4, control: 3 },
    density: "compact",
    overlay: {
      bg: "#00000000",
      messageBg: "#FFFFFFE6",
      text: "#1B1C20",
      font: "Inter",
      fontSize: 20,
      radius: 4,
    },
  },
} satisfies Theme;
