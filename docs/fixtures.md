# Source fixtures

Normalizers are tested against **recorded** upstream payloads, not against upstream docs, which proved inaccurate (spike #2, BRIEF §4).

## Layout

```
packages/<source>/test/
  fixtures/
    <Name>.json              one raw upstream payload, scrubbed
    __snapshots__/<Name>.json  the unified items it normalizes to (written by Vitest)
  <source>.test.ts
```

`<Name>` identifies the payload type. Streamer.bot: `<event.source>.<event.type>` (`Twitch.ChatMessage.json`). TikFinity: `<event>`. A source that lives in the core keeps them in `apps/core/test/sources/<source>/fixtures/` (Streamer.bot). Payloads not yet recorded live are built from the docs and marked `"_synthetic": true` until a recording replaces them (#92).

## Test

```ts
import { testFixtures } from "@hypedesk/shared/testing";

describe("streamerbot", () => testFixtures(fileURLToPath(new URL("./fixtures", import.meta.url)), normalize));
```

One test per fixture. Every output item must validate against the zod schemas (`ChatMessage`, `StreamEvent`, `MessageDeletion`, `ViewerStats`) and match its snapshot. A dropped payload (Streamer.bot `FirstWord`) snapshots as `[]`. After an intended change, run `bunx vitest run -u` and review the snapshot diff.

## Record

1. In debug mode a source attaches the upstream payload to what it emits with `withRaw(debug, item, payload)` from `@hypedesk/shared`.
2. Recordings are JSONL, one raw payload per line, under a `recordings/` folder. `recordings/` is gitignored: it holds personal data.
3. Scrub and pick one payload per name (the largest):

   ```sh
   bun scripts/fixtures/scrub.ts --out packages/<source>/test/fixtures --key event.source,event.type recordings/*.jsonl
   ```

   `.json` files with a single payload are accepted too.

## Captures

Events we only know from the docs can't be produced on demand (Streamer.bot's Test Trigger doesn't broadcast over the WebSocket, #92). So the core keeps the first real one itself (#206): when a Streamer.bot or TikFinity event has no mapper, or maps without its actor or amount, the raw frame is appended to `captures/<source>-<date>.jsonl` in the data folder (`~/.hypedesk`, `%APPDATA%\HypeDesk` on Windows), once per event per run, and the core logs a `capture.saved` line naming the file (never the payload).

- Local only: nothing is sent anywhere. Files stop growing at 5 MB and the last 5 per source are kept.
- TikFinity stickers (`emote`) and chats with emotes are captured even though they map, because their fixtures are still synthetic (#263). Remove them from `unverified()` in `apps/core/src/sources/tikfinity/normalize.ts` once real fixtures replace them (#270). The synthetic fixtures are an explicit exception to the recorded-fixtures rule (AGENTS.md workflow rule 3).
- On by default. Switch it off with `PUT /api/captures {"enabled": false}` (settings key `captures.enabled`).

A capture holds personal data, exactly like a recording. To turn it into a fixture:

1. Copy the file into a `recordings/` folder (gitignored).
2. Scrub it like any recording:

   ```sh
   bun scripts/fixtures/scrub.ts --out apps/core/test/sources/streamerbot/fixtures --key event.source,event.type recordings/twitch-streamerbot-*.jsonl
   ```

3. Read the result, replace the synthetic fixture of the same name (drop `"_synthetic": true`, and the `*.eventsub.json` / `*.webhook.json` variants once a real payload settles the shape), fix the mapper if needed, run `bunx vitest run -u` and review the snapshot diff.

## Session recordings

To debug a real live end to end (#264), switch on **Settings → Advanced → Record session (debug)** (`PUT /api/captures {"recording": true}`, settings key `captures.session`, off by default). While it is on, every raw frame of every source is appended, as soon as it is parsed and before any filtering (replays, duplicates and unmapped events included), to `captures/<source>-session-<start>.jsonl` in the same folder, one file per recording start named after the local time it started (`2026-12-08-201530`). The first-of-a-kind captures keep working next to it. Each file stops growing at about 100 MB, and the last 5 session files per source are kept. The top bar shows **Recording** with the folder path while it is on.

While recording, the YouTube Streamer.bot connection subscribes to every YouTube event (`YOUTUBE_ALL`), not just the mapped ones; switching the recording reconnects it. If Streamer.bot refuses that list (an older version that misses a name), the core logs it and subscribes to the mapped ones. Only frames HypeDesk receives are recorded, never what it sends: the Streamer.bot password only travels as its challenge-response hash, and no source sends back a token or stream key.

A session file holds the chat messages and names of real people. It stays on the PC where it was recorded; share it only if you choose to. To turn it into fixtures:

1. Copy the file into a `recordings/` folder (gitignored).
2. Scrub it, one fixture per event name (the largest payload of each):

   ```sh
   # Streamer.bot (YouTube, Twitch, Kick, donations)
   bun scripts/fixtures/scrub.ts --out apps/core/test/sources/streamerbot/fixtures --key event.source,event.type recordings/youtube-streamerbot-session-*.jsonl
   # TikFinity
   bun scripts/fixtures/scrub.ts --out apps/core/test/sources/tikfinity/fixtures --key event recordings/tiktok-tikfinity-session-*.jsonl
   ```

3. Read every fixture before committing it, then continue as with a capture (step 3 above). To replay a whole session instead of single payloads, keep the scrubbed file in `recordings/` only: never commit a full session.

## Scrubbing

`scripts/fixtures/scrub.ts` replaces, across every input payload:

- user ids, logins and names (any object with `id`/`userId` and a login-like field) with `100001` / `user1` / `User1`, also inside text, URLs and channel emote names. The same login on two platforms keeps one alias;
- channel emote ids (emotes whose name contains a login);
- avatar URLs with `https://example.invalid/avatar.png`;
- chat text (`text`, `message`, `comment`, `content`, `msgBody`): letters and digits become `x`, keeping the length, emote names and user aliases.

It then checks that no original value survives and writes nothing if one does. Still read each fixture before committing it: a field the script does not know about can carry personal data.
