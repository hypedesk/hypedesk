// SPDX-License-Identifier: AGPL-3.0-only
// The old OBS overlay URLs (/overlay/chat, /overlay/alerts) became overlay widgets (issue 312). When no
// instance of the widget that replaced them exists yet, the Browser Source shows how to move
// instead of going blank.
import { createI18n, overlayLanguage } from "./i18n.ts";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESC[c] ?? c);

/** No scripts, inline styles only. */
export const MOVED_CSP = "default-src 'none'; style-src 'unsafe-inline'";

export function movedPage(overlay: "chat" | "alerts", search: string): string {
  const lang = overlayLanguage(search);
  const { t } = createI18n(lang);
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${esc(t("moved.title"))}</title>
<style>
body { margin: 0; font: 600 24px/1.4 system-ui, sans-serif; }
/* System colors: readable without a theme. */
main { margin: 16px; padding: 16px 20px; max-width: 40em; color: CanvasText; background: Canvas; border-radius: 8px; }
h1 { margin: 0 0 8px; font-size: 1.2em; }
p { margin: 0; font-weight: 400; }
</style>
</head>
<body>
<main>
<h1>${esc(t("moved.title"))}</h1>
<p>${esc(t("moved.body", { widget: t(`moved.${overlay}`) }))}</p>
</main>
</body>
</html>
`;
}
