// SPDX-License-Identifier: MIT
// "High Contrast": WCAG AAA primary text, AA for everything else (BRIEF §6, #70).
import type { Theme } from "./schema.ts";

export const highContrast = {
  name: "High Contrast",
  mode: "dark",
  tokens: {
    bg: { app: "#000000", panel: "#0A0A0A", panelHeader: "#141414", hover: "#1F1F1F" },
    border: { default: "#8A8A8A" },
    text: { primary: "#FFFFFF", secondary: "#D4D4D4" },
    accent: "#4D9FFF",
    danger: "#FF6B6B",
    warning: "#FFC233",
    success: "#4ADE80",
    platform: { twitch: "#9146FF", kick: "#53FC18", tiktok: "#FE2C55", youtube: "#FF0000" },
    font: { ui: "Inter", mono: "JetBrains Mono", scale: 1 },
    radius: { panel: 4, control: 3 },
    density: "compact",
    overlay: {
      bg: "#00000000",
      messageBg: "#000000F2",
      text: "#FFFFFF",
      font: "Inter",
      fontSize: 22,
      radius: 4,
    },
  },
} satisfies Theme;
