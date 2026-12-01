// SPDX-License-Identifier: AGPL-3.0-only
// Spike #7 — runtime checks for the key libraries. Each check returns a short detail string or throws.
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

export type Check = { name: string; run: () => Promise<string> };

const withTimeout = <T>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout after ${ms} ms: ${what}`)), ms))]);

async function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
    s.on("error", rej);
  });
}

async function wsEcho(url: string): Promise<string> {
  return withTimeout(
    new Promise<string>((res, rej) => {
      const ws = new WebSocket(url);
      ws.onopen = () => ws.send("ping");
      ws.onmessage = (e) => {
        res(String(e.data));
        ws.close();
      };
      ws.onerror = () => rej(new Error("ws error"));
    }),
    3000,
    "ws echo",
  );
}

// --- node:sqlite -----------------------------------------------------------
const sqlite: Check = {
  name: "node:sqlite (DatabaseSync, file db)",
  async run() {
    const dir = mkdtempSync(join(tmpdir(), "hd-sqlite-"));
    try {
      const db = new DatabaseSync(join(dir, "t.db"));
      db.exec("PRAGMA journal_mode = WAL; CREATE TABLE ev (id INTEGER PRIMARY KEY, kind TEXT, payload TEXT)");
      const ins = db.prepare("INSERT INTO ev (kind, payload) VALUES (?, ?)");
      for (let i = 0; i < 1000; i++) ins.run("chat", JSON.stringify({ i }));
      const row = db.prepare("SELECT count(*) AS n, json_extract(max(payload), '$.i') AS m FROM ev").get() as { n: number; m: number };
      const mode = (db.prepare("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode;
      db.close();
      return `1000 inserts ok, count=${row.n}, json_extract ok, journal=${mode}`;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};

// --- Drizzle (1.0 rc has a node:sqlite driver; 0.45 stable does not) --------
const drizzle: Check = {
  name: "drizzle-orm 1.0.0-rc.6 (node-sqlite driver)",
  async run() {
    const { drizzle } = await import("drizzle-rc/node-sqlite");
    const { sqliteTable, integer, text } = await import("drizzle-rc/sqlite-core");
    const { eq } = await import("drizzle-rc");
    const db = drizzle(":memory:");
    db.$client.exec("CREATE TABLE layouts (id INTEGER PRIMARY KEY, name TEXT NOT NULL)");
    const layouts = sqliteTable("layouts", { id: integer("id").primaryKey(), name: text("name").notNull() });
    await db.insert(layouts).values([{ name: "Gaming" }, { name: "Mod" }]);
    const rows = await db.select().from(layouts).where(eq(layouts.name, "Mod"));
    return `insert+select ok → ${JSON.stringify(rows)}`;
  },
};

// --- Kysely with a tiny node:sqlite adapter ---------------------------------
const kysely: Check = {
  name: "kysely 0.29.9 (SqliteDialect over node:sqlite)",
  async run() {
    const { Kysely, SqliteDialect } = await import("kysely");
    const raw = new DatabaseSync(":memory:");
    // Kysely expects a better-sqlite3-like API: prepare() → { reader, all, run, iterate }.
    const adapter = {
      close: () => raw.close(),
      prepare(sql: string) {
        const st = raw.prepare(sql);
        const reader = st.columns().length > 0;
        return {
          reader,
          all: (p: unknown[]) => st.all(...(p as never[])),
          run: (p: unknown[]) => st.run(...(p as never[])),
          iterate: (p: unknown[]) => st.iterate(...(p as never[])),
        };
      },
    };
    const db = new Kysely<{ notes: { id: number; body: string } }>({ dialect: new SqliteDialect({ database: adapter as never }) });
    await db.schema.createTable("notes").addColumn("id", "integer", (c) => c.primaryKey()).addColumn("body", "text").execute();
    await db.insertInto("notes").values({ id: 1, body: "hello" }).execute();
    const rows = await db.selectFrom("notes").selectAll().execute();
    await db.destroy();
    return `create+insert+select ok → ${JSON.stringify(rows)} (needs a ~15-line adapter)`;
  },
};

// --- Hono: Bun.serve adapter ------------------------------------------------
const honoBun: Check = {
  name: "hono 4.13 on Bun.serve (HTTP + WS via hono/bun)",
  async run() {
    if (typeof Bun === "undefined") throw new Error("not running on Bun");
    const { Hono } = await import("hono");
    const { upgradeWebSocket, websocket } = await import("hono/bun");
    const app = new Hono();
    app.get("/", (c) => c.json({ ok: true }));
    app.get("/ws", upgradeWebSocket(() => ({ onMessage: (e, ws) => ws.send(`echo:${e.data}`) })));
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch, websocket });
    try {
      const http = await (await fetch(`http://127.0.0.1:${server.port}/`)).json();
      const echo = await wsEcho(`ws://127.0.0.1:${server.port}/ws`);
      return `GET / → ${JSON.stringify(http)}, WS → ${echo}`;
    } finally {
      server.stop(true);
    }
  },
};

// --- Hono: Node adapter (@hono/node-server + @hono/node-ws) running on Bun ---
const honoNode: Check = {
  name: "hono on @hono/node-server + @hono/node-ws (Node adapter, run by Bun)",
  async run() {
    const { Hono } = await import("hono");
    const { serve } = await import("@hono/node-server");
    const { createNodeWebSocket } = await import("@hono/node-ws");
    const app = new Hono();
    const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
    app.get("/", (c) => c.json({ ok: true }));
    app.get("/ws", upgradeWebSocket(() => ({ onMessage: (e, ws) => ws.send(`echo:${e.data}`) })));
    const port = await freePort();
    const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
    injectWebSocket(server);
    try {
      await new Promise((r) => setTimeout(r, 100));
      const http = await (await fetch(`http://127.0.0.1:${port}/`)).json();
      const echo = await wsEcho(`ws://127.0.0.1:${port}/ws`);
      return `GET / → ${JSON.stringify(http)}, WS → ${echo}`;
    } finally {
      await new Promise((r) => server.close(() => r(null)));
    }
  },
};

// --- @streamerbot/client ----------------------------------------------------
const streamerbot: Check = {
  name: "@streamerbot/client 2.0.2 (ws://127.0.0.1:8080)",
  async run() {
    const { StreamerbotClient } = await import("@streamerbot/client");
    const client = new StreamerbotClient({ host: "127.0.0.1", port: 8080, autoReconnect: false, immediate: false, logLevel: "none" } as never);
    try {
      await withTimeout(client.connect(3000), 4000, "connect");
    } catch (e) {
      return `SKIP:loaded and constructed; Streamer.bot not reachable (${(e as Error).message || e})`;
    }
    try {
      const info = await client.getInfo();
      return `connected, getInfo → ${JSON.stringify((info as { info?: unknown }).info ?? info).slice(0, 160)}`;
    } finally {
      await client.disconnect().catch(() => {});
    }
  },
};

// --- Kick Pusher (pusher-js) ------------------------------------------------
// UNOFFICIAL: Kick's public Pusher app key, as used by the kick.com web client. It rotates; the old key
// 32cbd69e4b950bf97679 now returns 4001. Source: https://github.com/RealityRipple/kick-appid/blob/trunk/app.json
// (scraped from kick.com every 3 h). Spike #5 validates chat on top of this.
const KICK_PUSHER_KEY = "34bf7a0ff419a2a775b9";
const KICK_PUSHER_CLUSTER = "us2";
const kickPusher: Check = {
  name: "pusher-js 8.6.0 (Kick Pusher app, connect only)",
  async run() {
    const Pusher = (await import("pusher-js")).default;
    const p = new Pusher(KICK_PUSHER_KEY, { cluster: KICK_PUSHER_CLUSTER, enabledTransports: ["ws", "wss"] });
    try {
      const socketId = await withTimeout(
        new Promise<string>((res, rej) => {
          p.connection.bind("connected", () => res(p.connection.socket_id));
          p.connection.bind("error", (e: unknown) => rej(new Error(JSON.stringify(e).slice(0, 200))));
        }),
        8000,
        "pusher connect",
      );
      return `connected to Pusher, socket_id=${socketId}`;
    } finally {
      p.disconnect();
    }
  },
};

// --- tiktok-live-connector --------------------------------------------------
const tiktok: Check = {
  name: "tiktok-live-connector 2.5.0 (construct + fetchIsLive)",
  async run() {
    const { TikTokLiveConnection } = await import("tiktok-live-connector");
    const user = process.env.TIKTOK_USER ?? "tiktok";
    // 2.5.0 types mark options as optional, but the constructor reads options.* without a default → pass {}.
    const conn = new TikTokLiveConnection(user, {});
    try {
      const live = await withTimeout(conn.fetchIsLive(), 15000, "fetchIsLive");
      return `fetchIsLive(@${user}) → ${live}`;
    } catch (e) {
      // Network/anti-bot responses still prove the library loaded and ran its HTTP stack under this runtime.
      return `SKIP:loaded and constructed; fetchIsLive(@${user}) failed: ${(e as Error).message?.slice(0, 160)}`;
    }
  },
};

export const checks: Check[] = [sqlite, drizzle, kysely, honoBun, honoNode, streamerbot, kickPusher, tiktok];
