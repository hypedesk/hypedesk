// SPDX-License-Identifier: AGPL-3.0-only
// Global shortcuts (#232): keys that work while a game has focus. The core stores the combinations
// and runs the actions; the desktop app registers the keys with the OS. It polls `/sync` with what it
// could register, gets the wanted combinations back, and posts `/<action>` on a key press.
import { Hono } from "hono";
import { z } from "zod";
import { type Db, settings } from "../db/index.ts";
import { GLOBAL_SHORTCUTS_KEY } from "../db/keys.ts";
import { errorBody, parseBody } from "./http.ts";

/**
 * Two of Ctrl, Alt and Shift plus a key, or F13–F24 alone: a registered key stops reaching every other
 * program, so an everyday one (W, Ctrl+C) would break the game or copy and paste. The desktop app
 * parses the same text, and the dashboard writes it (features/settings/GlobalShortcuts.tsx).
 */
const Combo = z
  .string()
  .regex(
    /^(?:(?:Ctrl\+Alt|Ctrl\+Shift|Alt\+Shift|Ctrl\+Alt\+Shift)\+(?:[A-Z0-9]|Num[0-9]|F(?:[1-9]|1\d|2[0-4]))|F(?:1[3-9]|2[0-4]))$/,
  );
const Combos = z.strictObject({
  skipAlert: Combo.optional(),
  toggleAlerts: Combo.optional(),
  clipMarker: Combo.optional(),
});
const Keys = Combos.refine((k) => new Set(Object.values(k)).size === Object.values(k).length);
const Report = z.object({ registered: Combos, failed: Combos });

export type GlobalAction = keyof z.infer<typeof Combos>;

/** The desktop app reports every 3 s; after this long without one, it is not running. */
const APP_GONE_MS = 10_000;

export function globalShortcutRoutes(db: Db, actions: Record<GlobalAction, () => unknown>) {
  const store = settings(db);
  const load = async () => Keys.safeParse(await store.get(GLOBAL_SHORTCUTS_KEY)).data ?? {};
  let app: (z.infer<typeof Report> & { at: number }) | undefined;
  return new Hono()
    .get("/", async (c) => {
      const running = app && Date.now() - app.at < APP_GONE_MS;
      return c.json({
        keys: await load(),
        ...(running && { app: { registered: app?.registered, failed: app?.failed } }),
      });
    })
    .put("/", async (c) => {
      const p = await parseBody(c, Keys);
      if (p.error) return p.error;
      await store.set(GLOBAL_SHORTCUTS_KEY, p.data);
      return c.body(null, 204);
    })
    .post("/sync", async (c) => {
      const p = await parseBody(c, Report);
      if (p.error) return p.error;
      app = { ...p.data, at: Date.now() };
      return c.json({ keys: await load() });
    })
    .post("/:action", async (c) => {
      const id = c.req.param("action");
      if (!Object.hasOwn(actions, id)) return c.json(errorBody("unknown_action"), 404);
      await actions[id as GlobalAction]();
      return c.body(null, 204);
    });
}
