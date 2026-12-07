# Spike #11: TikTok stream key through the Streamlabs API

Throwaway code, marked `// UNOFFICIAL:`. Findings go to [`docs/spikes.md`](../../docs/spikes.md) after the live test.

This spike is a clean-room implementation. The request shapes come from reading [Streamlabs Desktop](https://github.com/streamlabs/desktop) (GPL-3.0): `app/services/platforms/tiktok.ts` and `tiktok/api.ts`. No code was copied, and none was taken from *StreamLabsTikTokStreamKeyGenerator*.

## Endpoints (unofficial)

All requests go to `https://streamlabs.com/api/v5/slobs/tiktok` with `Authorization: Bearer <Streamlabs API token>`.

| Request | Use |
|---|---|
| `GET /info` | LIVE access status. `reason`: `-1` relog, `0` not approved, `1` approved, `2` approved (OBS). Also `can_be_live`, `user`, `application_status`, `audience_controls_info` |
| `GET /info?category=<text>` | Category search. Returns `categories[]` with `{ full_name, game_mask_id }` |
| `POST /stream/start` | Multipart form: `title`, `device_platform` (`win32`/`darwin`), `category` (`game_mask_id`, empty = Other), optional `audience_type` (`0` all, `1` mature). Returns `{ id, rtmp, key, chat_url?, broadcast_id?, region? }`. `422` means the account is banned from LIVE |
| `POST /stream/<id>/end` | Ends the session. Returns `{ success }` |

## Setup

Copy `.env.example` to `.env` (gitignored).

- **Token, "Load from PC":** log in to Streamlabs Desktop with TikTok, close it, then run `bun run token:pc -- --save`. It prints only the masked token. The token is the `auth.apiToken` of `PersistentStatefulService-UserService` in Streamlabs' Electron localStorage (`%APPDATA%\slobs-client\Local Storage\leveldb`).
- **Token, web login:** Streamlabs Desktop uses a PKCE login at `streamlabs.com/slobs/login?…&tiktok&origin=slobs`. Not covered by this spike.
- **`OBS_WS_PASSWORD`:** needed for the Aitum Vertical and main-output targets.

## Run

```sh
bun run info                       # access status of the linked TikTok account
bun run categories -- "just chat"  # find a game_mask_id
bun run golive                     # asks for title + category, then goes live
bun run golive -- --title "Test" --category <game_mask_id> [--target auto|aitum|main|clipboard] [--yes]
bun run end                        # only if a session was left open (recordings/session.json)
```

The spike is frozen. Its unit tests moved to `apps/core/test/golive/streamlabs/`, which covers the product implementation.

`golive` asks for the title and the category, like the reference tool. The category question searches as you type text; a number picks a result and `-` means *Other*. Your answer is saved in `recordings/golive.json` (gitignored) and offered as the default next time; `--title`/`--category` skip the questions. Then it opens a **real** TikTok LIVE session after a confirmation prompt. It pushes the server and key to the target: `auto` picks the Aitum Vertical output named "TikTok" (spike #13) and falls back to the clipboard. Then it waits: when that output stops streaming (or on Enter, Ctrl+C or a `recordings/stop` file) it ends the session and restores the target's original server and key. The key is only ever printed masked.
