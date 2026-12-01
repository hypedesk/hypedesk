# Spike #2 — Streamer.bot: receive chat and events (Twitch, Kick, YouTube)

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#streamerbot-receive-chat-and-events-2).

Needs Streamer.bot running with **Servers/Clients → WebSocket Server** started on `127.0.0.1:8080`.

```sh
bun install
bun run info        # Streamer.bot version, connected platforms, event catalog
bun run record      # records every streaming event to recordings/*.jsonl (gitignored: personal data). Ctrl+C prints counts
bun run fixtures    # recordings → fixtures/recorded/<Source>.<Type>.json, scrubbed (ids, logins, names, avatars, channel emotes)
bun src/synthetic.ts  # fixtures/synthetic/: events not recorded yet, built from the docs' JSON Schemas ("_synthetic": true)
bun run normalize   # maps every fixture to the unified model (BRIEF §4) and prints the gaps; -v prints the output
```

Leave `bun run record` running during a live stream to capture real subs, cheers, raids, gifts and Kicks; then run `bun run fixtures` and delete the matching synthetic files.
