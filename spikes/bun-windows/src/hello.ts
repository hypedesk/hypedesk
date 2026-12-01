// SPDX-License-Identifier: AGPL-3.0-only
// Spike #9 — Hono "hello world" for `bun build --compile`. HTTP on / and a WS echo on /ws, port 4848 (or PORT).
import { Hono } from "hono";
import { upgradeWebSocket, websocket } from "hono/bun";

const started = performance.now();
const app = new Hono();
app.get("/", (c) => c.json({ hello: "HypeDesk", pid: process.pid, rssMB: +(process.memoryUsage().rss / 1048576).toFixed(1) }));
app.get("/ws", upgradeWebSocket(() => ({ onMessage: (e, ws) => ws.send(`echo:${e.data}`) })));

const port = Number(process.env.PORT ?? 4848);
const server = Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch, websocket });
console.log(`listening on http://127.0.0.1:${server.port} (ready in ${(performance.now() - started).toFixed(1)} ms since module start)`);
