# Spikes #7 + #9 — key libraries under Bun on Windows, and `bun build --compile`

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#bun-on-windows-and-bun-build---compile-7-9).

```sh
bun install
bun run check            # runs every library check under Bun and prints OK / SKIP / FAIL
bun run compile:checks   # same checks inside a compiled binary → dist/hypedesk-checks.exe
bun run compile:hello    # Hono hello world (HTTP + WS on 127.0.0.1:4848) → dist/hello.exe
bun run compile:cross    # hello world for Linux x64 and macOS arm64
```

- `src/checks.ts` — one check per library: `node:sqlite`, Drizzle (`node-sqlite` driver), Kysely over `node:sqlite`, Hono on `Bun.serve` and on `@hono/node-server`, `@streamerbot/client`, `pusher-js` against Kick's Pusher app, `tiktok-live-connector`.
- `TIKTOK_USER=<handle>` changes the account used by the TikTok `fetchIsLive` check.
- The Streamer.bot check needs Streamer.bot running with its WebSocket server on `127.0.0.1:8080`; otherwise it reports SKIP.
