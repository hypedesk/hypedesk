# Spike #4 — TikFinity Desktop as the TikTok source

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#tikfinity-tiktok-events-4).

```sh
bun install
bun run record                       # records TikFinity's local WebSocket (ws://127.0.0.1:21213) → recordings/ (gitignored)
bun run record:direct <user> [secs]  # records REAL events from any public TikTok LIVE via tiktok-live-connector (no login)
bun run fixtures                     # recordings → fixtures/tikfinity/ and fixtures/tiktok-direct/ (scrubbed, leak self-check)
bun run normalize                    # maps fixtures/tikfinity and fixtures/tiktok-direct to the unified model and prints the gaps (-v for output)
bun src/compare.ts recordings/<tikfinity>.jsonl recordings/direct-<…>.jsonl   # #94: same LIVE recorded by both, matched by msgId (counts + lag only)
```

TikFinity only emits TikTok events while the connected account (the developer's own; it can't be changed to another user) is live.
