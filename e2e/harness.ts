// SPDX-License-Identifier: AGPL-3.0-only
// E2E harness (#134): the production core (main(), #211) with its dashboard build, wired to fake
// Streamer.bot and TikFinity sockets that replay recorded fixtures on demand. Playwright starts it
// as its webServer (playwright.config.ts); specs drive it over the control routes below.
//
//   POST /emit/:kind  { fixture, data? }  sends fixtures/<fixture> to every connected socket of
//                                         that kind, with `data` deep-merged into its `data`.
//   GET  /requests                        every request the core sent to the fake Streamer.bot.
//   GET  /ready                           200 once both sources are connected.
//   PUT  /update/release { available,     a fresh updater; with `available`, the fake GitHub has
//          check? }                       a newer release. Starts without one, so specs that
//                                         don't test updates see no banner. `check: false` leaves
//                                         the fresh updater unchecked (Check for updates, #452);
//                                         `check: "start"` starts it like the app does, with a
//                                         GitHub that answers 2 s later (#455).
//   PUT  /update/signature { good }       whether the fake GitHub serves a valid installer .vsig.
//   GET  /update/launches                 every installer the updater started, with its args.
//   GET  /shutdowns                       how many times POST /api/shutdown reached the core.
//   WS   /obs                              a fake obs-websocket v5 without auth (#415): two scenes and
//                                         an SVG "screenshot" of each.
//   GET  /obs/requests                     the request types the core sent to the fake OBS.
import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { main } from "@hypedesk/core";
import {
  BRIDGE_ACTION,
  challengeResponse,
  createStreamerbotSource,
  createTikfinitySource,
  createUpdater,
  ENABLED_KEY,
  FIXTURES,
  openDb,
  releaseStatement,
  SecretStore,
  settings,
  updateRoutes,
} from "@hypedesk/core/testing";
import { Hono } from "hono";
import type { WSContext } from "hono/ws";

const CORE_PORT = Number(process.env.E2E_CORE_PORT ?? 4850);
const FAKE_PORT = Number(process.env.E2E_FAKE_PORT ?? 4851);

type Kind = "streamerbot" | "tikfinity";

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
// The fake OBS (#415). Scenes come bottom-up, like obs-websocket's GetSceneList.
const obsRequests: string[] = [];
const OBS_SCENES = ["BRB", "Gameplay"];
const sceneSvg = (name: string) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><defs><linearGradient id="g"><stop offset="0" stop-color="#1d3557"/><stop offset="1" stop-color="#e76f51"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#g)"/><text x="960" y="560" font-size="160" fill="#fff" text-anchor="middle" font-family="sans-serif">${name}</text></svg>`,
  ).toString("base64")}`;
fake.get(
  "/obs",
  upgradeWebSocket(() => ({
    onOpen: (_e, ws) => ws.send(JSON.stringify({ op: 0, d: { rpcVersion: 1 } })),
    onMessage: (e, ws) => {
      const { op, d } = JSON.parse(String(e.data));
      if (op === 1) return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
      if (op !== 6) return;
      obsRequests.push(d.requestType);
      const scene = d.requestData?.sourceName;
      const responseData =
        d.requestType === "GetSceneList"
          ? { scenes: OBS_SCENES.map((sceneName, sceneIndex) => ({ sceneIndex, sceneName })) }
          : d.requestType === "GetSourceScreenshot" && OBS_SCENES.includes(scene)
            ? { imageData: sceneSvg(scene) }
            : undefined;
      ws.send(
        JSON.stringify({
          op: 7,
          d: {
            requestType: d.requestType,
            requestId: d.requestId,
            requestStatus: responseData
              ? { result: true, code: 100 }
              : { result: false, code: 600, comment: "Not found" },
            responseData,
          },
        }),
      );
    },
  })),
);
fake.get("/obs/requests", (c) => c.json(obsRequests));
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

// A fake GitHub for the in-app updater (#274): one newer release whose installer streams slowly
// (so the dashboard sees download progress) and whose `.vsig` is made with a throwaway key, or with
// another key while `good` is false. `launch` and `stop` only record, so the core keeps running.
const RELEASE = "0.2.0";
const INSTALLER = new Uint8Array(1024 * 1024).fill(0x4d);
const CHUNKS = 5;
const updateKey = generateKeyPairSync("ed25519");
const signWith = (key: KeyObject) =>
  sign(null, releaseStatement(RELEASE, INSTALLER), key).toString("base64");
const signatures = {
  good: signWith(updateKey.privateKey),
  bad: signWith(generateKeyPairSync("ed25519").privateKey),
};
let goodSignature = true;
let available = false;
let githubDelay = 0;
const launches: { file: string; args: string[] }[] = [];
const download = `https://github.com/hypedesk/hypedesk/releases/download/v${RELEASE}/HypeDesk-Setup-${RELEASE}.exe`;
const github = async (url: string | URL | Request) => {
  const u = String(url instanceof Request ? url.url : url);
  if (u.startsWith("https://api.github.com/")) {
    await new Promise((r) => setTimeout(r, githubDelay));
    return Response.json(
      available
        ? [
            {
              tag_name: `v${RELEASE}`,
              draft: false,
              html_url: `https://github.com/hypedesk/hypedesk/releases/tag/v${RELEASE}`,
              body: "- E2E release",
              assets: [
                {
                  name: `HypeDesk-Setup-${RELEASE}.exe`,
                  browser_download_url: download,
                  size: INSTALLER.length,
                },
                {
                  name: `HypeDesk-Setup-${RELEASE}.exe.vsig`,
                  browser_download_url: `${download}.vsig`,
                  size: 88,
                },
              ],
            },
          ]
        : [],
    );
  }
  if (u === `${download}.vsig`) return new Response(signatures[goodSignature ? "good" : "bad"]);
  if (u === download) {
    const size = INSTALLER.length / CHUNKS;
    let i = 0;
    return new Response(
      new ReadableStream({
        async pull(c) {
          await new Promise((r) => setTimeout(r, 800));
          c.enqueue(INSTALLER.slice(i * size, ++i * size));
          if (i === CHUNKS) c.close();
        },
      }),
    );
  }
  return new Response("Not Found", { status: 404 });
};
// A fresh updater per PUT /update/release, so a spec never inherits one stuck mid-install (the
// stubbed `stop` leaves the core running). The core mounts the delegate below once.
const newUpdater = () =>
  createUpdater({
    current: "0.1.0",
    publicKey: updateKey.publicKey.export({ type: "spki", format: "pem" }).toString(),
    fetch: github as typeof fetch,
    write: async (name) => join(tmpdir(), name),
    launch: (file, args) => void launches.push({ file, args }),
    stop: () => {},
  });
let updater = newUpdater();
// The update routes read no body or header: the path, query and method are enough.
const update = new Hono().all("*", (c) =>
  updateRoutes(updater).request(
    (c.req.path.replace(/^\/api\/update/, "") || "/") + new URL(c.req.url).search,
    {
      method: c.req.method,
    },
  ),
);
fake.put("/update/release", async (c) => {
  const body = await c.req.json();
  available = body.available;
  goodSignature = true;
  launches.length = 0;
  updater = newUpdater();
  githubDelay = body.check === "start" ? 2000 : 0;
  if (body.check === "start") updater.start();
  else if (body.check !== false) await updater.check();
  return c.json(updater.state());
});
fake.put("/update/signature", async (c) => {
  goodSignature = (await c.req.json()).good;
  return c.json({ good: goodSignature });
});
fake.get("/update/launches", (c) => c.json(launches));

// Every spec shares the core: a shutdown request (#244) is counted, not obeyed.
let shutdowns = 0;
fake.get("/shutdowns", (c) => c.json(shutdowns));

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
  onShutdown: () => void shutdowns++,
  port: CORE_PORT,
  // Any free port: a HypeDesk running on this machine keeps 4849.
  widgetPort: 0,
  dbPath,
  secrets: new SecretStore({
    get: async (n) => memory.get(n) ?? null,
    set: async (n, v) => void memory.set(n, v),
    delete: async (n) => memory.delete(n),
  }),
  update,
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
