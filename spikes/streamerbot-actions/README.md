# Spike #3 — Streamer.bot: send messages and moderate

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#streamerbot-send-and-moderate-3).

Setup in Streamer.bot (1.0.x):

1. **Servers/Clients → WebSocket Server**: enable **Authentication**, set a password, restart the server. Put it in `.env` (`cp .env.example .env`; `.env` is gitignored).
2. Import the "HypeDesk Bridge" action pack, a single C# sub-action. It now lives in the core (#191): `apps/core/src/sources/streamerbot/bridge/` (source and generator), served at `GET /api/streamerbot/bridge` and `/api/streamerbot/bridge.sb`, and offered in onboarding and Settings → Sources.

```sh
bun install
bun src/run.ts send            # SendMessage (WebSocket request) to Twitch + Kick, measures the echo
bun src/run.ts reply           # reply via the HypeDesk Bridge action
bun src/run.ts self            # delete our own test message; timeout on the broadcaster (must be refused)
bun src/run.ts delete <p>      # delete the next message from TEST_TARGET_<P> (a second account you own)
bun src/run.ts mod <p>         # timeout → untimeout → ban → unban TEST_TARGET_<P>
```

All test messages start with `[HypeDesk test]`. Never point `TEST_TARGET_*` at a real viewer.
