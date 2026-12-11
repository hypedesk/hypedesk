// SPDX-License-Identifier: AGPL-3.0-only
// The old OBS Browser Source URLs (#50, #59). The chat and alert overlays became the official Chat
// and Alert Box overlay widgets (#312): these URLs send OBS to the first instance of that widget,
// or show how to move, so existing scenes don't go blank without a word.
import { MOVED_CSP, movedPage } from "@hypedesk/overlays";
import { type Context, Hono } from "hono";

const WIDGET = { chat: "chat", alerts: "alert-box" } as const;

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
    return c.html(movedPage(overlay, url.search));
  };
  return new Hono().get("/chat", route("chat")).get("/alerts", route("alerts"));
};
