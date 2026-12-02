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

## Scrubbing

`scripts/fixtures/scrub.ts` replaces, across every input payload:

- user ids, logins and names (any object with `id`/`userId` and a login-like field) with `100001` / `user1` / `User1`, also inside text, URLs and channel emote names. The same login on two platforms keeps one alias;
- channel emote ids (emotes whose name contains a login);
- avatar URLs with `https://example.invalid/avatar.png`;
- chat text (`text`, `message`, `comment`, `content`, `msgBody`): letters and digits become `x`, keeping the length, emote names and user aliases.

It then checks that no original value survives and writes nothing if one does. Still read each fixture before committing it: a field the script does not know about can carry personal data.
