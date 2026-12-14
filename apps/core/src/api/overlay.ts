// SPDX-License-Identifier: AGPL-3.0-only
// The old OBS Browser Source URLs (#50, #59). The chat and alert overlays became the official Chat
// and Alert Box overlay widgets (#312): these URLs send OBS to the first instance of that widget,
// or show how to move, so existing scenes don't go blank without a word.
import { type Context, Hono } from "hono";

const WIDGET = { chat: "chat", alerts: "alert-box" } as const;

// The Browser Source picks the language in the URL: `?lang=es`.
const TEXT = {
  en: {
    title: "This overlay moved",
    body: (widget: string) =>
      `HypeDesk overlays are now overlay widgets. In HypeDesk, open Overlays, add the ${widget} widget and paste its URL into this Browser Source.`,
  },
  es: {
    title: "Este overlay se movió",
    body: (widget: string) =>
      `Los overlays de HypeDesk ahora son overlay widgets. En HypeDesk, abrí Overlays, agregá el widget ${widget} y pegá su URL en esta fuente de navegador.`,
  },
};
const NAME = { chat: "Chat", alerts: "Alert Box" };

/** No scripts, inline styles only. The strings are constants, so nothing needs escaping. */
const MOVED_CSP = "default-src 'none'; style-src 'unsafe-inline'";

const movedPage = (overlay: keyof typeof WIDGET, lang: string | null) => {
  const l = lang === "es" ? "es" : "en";
  const t = TEXT[l];
  return `<!doctype html>
<html lang="${l}">
<head>
<meta charset="utf-8">
<title>${t.title}</title>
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
<h1>${t.title}</h1>
<p>${t.body(NAME[overlay])}</p>
</main>
</body>
</html>
`;
};

/** `instanceUrl` gives the URL of the first instance of a widget, if there is one. */
export const overlayRoutes = (
  instanceUrl: (widgetId: string) => string | undefined = () => undefined,
) => {
  const route = (overlay: keyof typeof WIDGET) => (c: Context) => {
    const url = new URL(c.req.url);
    const target = instanceUrl(WIDGET[overlay]);
    const lang = url.searchParams.get("lang");
    if (target)
      return c.redirect(lang ? `${target}?lang=${encodeURIComponent(lang)}` : target, 302);
    c.header("Content-Security-Policy", MOVED_CSP);
    return c.html(movedPage(overlay, lang));
  };
  return new Hono().get("/chat", route("chat")).get("/alerts", route("alerts"));
};
