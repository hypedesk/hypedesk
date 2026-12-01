# Spike #3 — Streamer.bot: send messages and moderate

Throwaway code. Findings: [`docs/spikes.md`](../../docs/spikes.md#streamerbot-send-and-moderate-3).

Setup in Streamer.bot (1.0.x):

1. **Servers/Clients → WebSocket Server**: enable **Authentication**, set a password, restart the server. Put it in `.env` (`cp .env.example .env`; `.env` is gitignored).
2. Import `action/HypeDeskBridge.generated.sb`: **Import** → drop the file → Import. This creates the "HypeDesk Bridge" action, a single C# sub-action.

```sh
bun install
bun src/run.ts send            # SendMessage (WebSocket request) to Twitch + Kick, measures the echo
bun src/run.ts reply           # reply via the HypeDesk Bridge action
bun src/run.ts self            # delete our own test message; timeout on the broadcaster (must be refused)
bun src/run.ts delete <p>      # delete the next message from TEST_TARGET_<P> (a second account you own)
bun src/run.ts mod <p>         # timeout → untimeout → ban → unban TEST_TARGET_<P>
bun src/pack.ts --check        # rebuild the import string from action/HypeDeskBridge.cs, compare with a real export
```

All test messages start with `[HypeDesk test]`. Never point `TEST_TARGET_*` at a real viewer.
