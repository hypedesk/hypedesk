# Spike #12 — push RTMP URL + key into OBS (main output)

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#obs-set-the-main-outputs-stream-key-12).

OBS → Tools → WebSocket Server Settings: enable the server with authentication, then put the password in `.env` (`OBS_WS_PASSWORD=`; gitignored).

```sh
bun src/main-output.ts   # set a test rtmp_custom server/key, read it back, restore the original. Never prints a key; refuses while streaming
```

`src/obs.ts` is a minimal obs-websocket v5 client (plain WebSocket + node:crypto).

## Spike #13 — Aitum Vertical TikTok output

```sh
bun src/aitum-vertical.ts 120   # set a test server/key on the "TikTok" output of Aitum Vertical, wait 120 s for a UI check, restore
```

The original values are read from `%APPDATA%\obs-studio\plugin_config\vertical-canvas\config.json` (no read request exists).
