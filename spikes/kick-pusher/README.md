# Spike #5 — Kick chat via Pusher vs Streamer.bot

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#kick-chat-via-pusher-vs-streamerbot-5).

- `src/kick-pusher.ts`: `// UNOFFICIAL:` Kick Pusher client (plain WebSocket). Resolves the app key at runtime and the chatroom id from `kick.com/api/v2/channels/<slug>`, and reconnects with backoff.
- `src/compare.ts`: listens on Pusher and Streamer.bot at the same time and matches messages by id.

```sh
bun install
echo STREAMERBOT_PASSWORD=... > .env          # only needed for --send
bun src/compare.ts <kick-slug> 150 --send 60 --drop   # 60 test messages through Streamer.bot, one forced Pusher drop
bun src/compare.ts <kick-slug> 120                    # type in the Kick chat yourself
bun src/fixtures.ts                                   # recordings → fixtures/pusher (scrubbed)
```
