// SPDX-License-Identifier: AGPL-3.0-only
// OBS Browser Source pages (#50, alerts #59), served on the core's origin so they can reach /api/ws.
import { ALERTS_CSP, alertsPage, CHAT_CSP, chatPage } from "@hypedesk/overlays";
import type { AssetPack } from "@hypedesk/shared";
import { neutral, type Theme } from "@hypedesk/theme-kit";
import { Hono } from "hono";

/**
 * `theme` gives the active theme (#262); without a database the overlays use Neutral. `pack` gives
 * the active asset pack (#281) for the alert overlay.
 */
export const overlayRoutes = (
  theme: () => Promise<Theme> = async () => neutral,
  pack: () => { id: string; pack: AssetPack } | undefined = () => undefined,
) =>
  new Hono()
    .get("/chat", async (c) => {
      c.header("Content-Security-Policy", CHAT_CSP);
      return c.html(chatPage(new URL(c.req.url).search, await theme()));
    })
    .get("/alerts", async (c) => {
      c.header("Content-Security-Policy", ALERTS_CSP);
      return c.html(alertsPage(new URL(c.req.url).search, await theme(), pack()));
    });
