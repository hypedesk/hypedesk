// SPDX-License-Identifier: AGPL-3.0-only
// OBS Browser Source pages (#50), served on the core's origin so they can reach /api/ws.
import { CHAT_CSP, chatPage } from "@hypedesk/overlays";
import { Hono } from "hono";

export const overlayRoutes = new Hono().get("/chat", (c) => {
  c.header("Content-Security-Policy", CHAT_CSP);
  return c.html(chatPage(new URL(c.req.url).search));
});
