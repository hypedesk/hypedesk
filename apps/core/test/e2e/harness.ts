// SPDX-License-Identifier: AGPL-3.0-only
// E2E harness (#134): the production core (main(), #211) with its dashboard build, wired to fake
// Streamer.bot and TikFinity sockets that replay recorded fixtures on demand. Playwright starts it
// as its webServer (playwright.config.ts); specs drive it over the control routes below.
//
//   POST /emit/:kind  { fixture, data? }  sends fixtures/<fixture> to every connected socket of
//                                         that kind, with `data` deep-merged into its `data`.
//   GET  /requests                        every request the core sent to the fake Streamer.bot.
//   GET  /ready                           200 once both sources are connected.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";
import { openDb, settings } from "../../src/db/index.ts";
import { main } from "../../src/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";
import { challengeResponse } from "../../src/sources/protocol-auth.ts";
import { ENABLED_KEY } from "../../src/sources/startup.ts";
import { BRIDGE_ACTION, createStreamerbotSource } from "../../src/sources/streamerbot/index.ts";
import { createTikfinitySource } from "../../src/sources/tikfinity/index.ts";

const CORE_PORT = Number(process.env.E2E_CORE_PORT ?? 4850);
const FAKE_PORT = Number(process.env.E2E_FAKE_PORT ?? 4851);

type Kind = "streamerbot" | "tikfinity";
const FIXTURES: Record<Kind, URL> = {
  streamerbot: new URL("../sources/streamerbot/fixtures/", import.meta.url),
  tikfinity: new URL("../sources/tikfinity/fixtures/", import.meta.url),
};

// biome-ignore lint/suspicious/noExplicitAny: fixtures and protocol frames are untyped JSON
type Json = any;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** Objects merge key by key; arrays and scalars in `patch` replace. */
const merge = (base: Json, patch: Json): Json =>
  isObject(base) && isObject(patch)
    ? Object.fromEntries(
        [...new Set([...Object.keys(base), ...Object.keys(patch)])].map((k) => [
          k,
          k in patch ? merge(base[k], patch[k]) : base[k],
        ]),
      )
    : patch === undefined
      ? base
      : patch;

const peers: Record<Kind, Set<WSContext>> = { streamerbot: new Set(), tikfinity: new Set() };
const requests: Json[] = [];

// Auth on, as the real setup requires it to send chat (BRIEF §8). Not a real secret.
const PASSWORD = "e2e-password";
const AUTH = { salt: "e2e-salt", challenge: "e2e-challenge" };

/** Just enough of the Streamer.bot WebSocket API for the source, with the bridge installed. */
function reply(ws: WSContext, m: Json) {
  const ok = (extra: object = {}) => ws.send(JSON.stringify({ id: m.id, status: "ok", ...extra }));
  switch (m.request) {
    case "Authenticate":
      return m.authentication === challengeResponse(PASSWORD, AUTH.salt, AUTH.challenge)
        ? ok()
        : ws.send(JSON.stringify({ id: m.id, status: "error", error: "Authentication failed" }));
    case "GetActions":
      return ok({ actions: [{ name: BRIDGE_ACTION, enabled: true }] });
    case "GetBroadcaster":
      return ok({
        platforms: { twitch: { broadcastUser: "streamer", broadcastUserName: "Streamer" } },
      });
    case "DoAction":
      ok();
      // The bridge action reports back with a General.Custom broadcast (bridge/HypeDeskBridge.cs).
      return ws.send(
        JSON.stringify({
          event: { source: "General", type: "Custom" },
          data: { hypedesk: "result", id: m.args?.hd_id, ok: true },
        }),
      );
    default:
      return ok();
  }
}

const fake = new Hono();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app: fake });
for (const kind of ["streamerbot", "tikfinity"] as const)
  fake.get(
    `/${kind}`,
    upgradeWebSocket(() => ({
      onOpen: (_e, ws) => {
        peers[kind].add(ws);
        if (kind === "streamerbot")
          ws.send(
            JSON.stringify({ request: "Hello", info: { version: "1.0.7" }, authentication: AUTH }),
          );
      },
      onMessage: (e, ws) => {
        if (kind !== "streamerbot") return;
        const m = JSON.parse(String(e.data));
        requests.push(m);
        reply(ws, m);
      },
      onClose: (_e, ws) => void peers[kind].delete(ws),
    })),
  );
fake.post("/emit/:kind", async (c) => {
  const kind = c.req.param("kind") as Kind;
  if (!(kind in FIXTURES)) return c.json({ error: "unknown_kind" }, 404);
  const { fixture, data } = await c.req.json();
  const frame = JSON.parse(readFileSync(new URL(basename(fixture), FIXTURES[kind]), "utf8"));
  frame.data = merge(frame.data, data);
  // Replayed fixtures happen now: TikFinity drops events created before the socket opened, and
  // the session replay (#153) leaves out old items.
  const now = new Date();
  if (kind === "tikfinity") frame.data.createTime = String(now.getTime());
  else {
    frame.timeStamp = now.toISOString();
    if (frame.data.meta?.createdAt) frame.data.meta.createdAt = now.toISOString();
    if (frame.data.createdAt) frame.data.createdAt = now.toISOString();
  }
  const raw = JSON.stringify(frame);
  for (const ws of peers[kind]) ws.send(raw);
  return c.json({ sent: peers[kind].size });
});
fake.get("/requests", (c) => c.json(requests));
// Playwright's webServer waits for this: both sources connected, Streamer.bot handshake done.
fake.get("/ready", (c) =>
  peers.tikfinity.size && requests.some((m) => m.request === "GetBroadcaster")
    ? c.text("ready")
    : c.text("starting", 503),
);

const fakeServer = serve({ fetch: fake.fetch, port: FAKE_PORT, hostname: "127.0.0.1" });
injectWebSocket(fakeServer);

// The production core (main()), with a throwaway data folder, an in-memory secret store instead of
// the OS keychain, and the two sources pointed at the fakes. The settings are seeded before main()
// opens the db, so its startup connects the sources instead of running auto-detection.
const dbPath = join(mkdtempSync(join(tmpdir(), "hypedesk-e2e-")), "hypedesk.db");
const seed = await openDb(dbPath);
await settings(seed).set("onboarding.done", true);
await settings(seed).set(ENABLED_KEY, ["twitch:streamerbot", "tiktok:tikfinity"]);
await seed.destroy();
const memory = new Map([["streamerbot.password", PASSWORD]]);
const core = await main({
  port: CORE_PORT,
  dbPath,
  secrets: new SecretStore({
    get: async (n) => memory.get(n) ?? null,
    set: async (n, v) => void memory.set(n, v),
    delete: async (n) => memory.delete(n),
  }),
  factories: {
    "twitch:streamerbot": {
      secret: "streamerbot.password",
      create: ({ secrets, capture }) =>
        createStreamerbotSource({
          platform: "twitch",
          url: `ws://127.0.0.1:${FAKE_PORT}/streamerbot`,
          secrets,
          capture,
          sendIntervalMs: 0,
        }),
    },
    "tiktok:tikfinity": {
      create: ({ capture }) =>
        createTikfinitySource({ url: `ws://127.0.0.1:${FAKE_PORT}/tikfinity`, capture }),
    },
  },
});
console.log(`E2E fakes on :${FAKE_PORT}`);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, async () => {
    await core.stop();
    fakeServer.close();
    process.exit(0);
  });
