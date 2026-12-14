# @hypedesk/overlay-runtime

MIT. The public contract of HypeDesk **overlay widgets** (BRIEF §6 "Overlay widgets"): the
`widget.json` and `fields.json` schemas, the `data.json` resolution, the listener mapping, and the
runtime script every widget page loads (#309).

## `widget.json`

`id` (lowercase slug, also the folder name), `name`, `author`, `version` (semver), `license` (a
note, e.g. what a bought pack allows), optional `description`, and `permissions.network` (default
`false`). Schema: [`schemas/widget.schema.json`](../../schemas/widget.schema.json).

There are no canvases: a widget is added several times as **instances**, each with its own name,
settings and URL (e.g. "Alerts – horizontal" and "Alerts – vertical"), and the user sizes the
browser source in OBS (#312, #313).

## `fields.json` and `data.json`

An object of fields by name. A name is usable as a `{{name}}` placeholder
(`[A-Za-z_][A-Za-z0-9_]*`); names starting with `widget` are reserved, and the only one defined is
`widgetDuration` (seconds the widget holds the alert queue). Schema:
[`schemas/fields.schema.json`](../../schemas/fields.schema.json).

| type                                                      | value                                                      | extra                            |
| --------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------- |
| `text`, `button`                                          | string (a button sends it as `widget-button`)              |                                  |
| `checkbox`                                                | boolean                                                    |                                  |
| `colorpicker`                                             | `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()` |                                  |
| `number`                                                  | number                                                     | `min?`, `max?`, `step?`          |
| `slider`                                                  | number                                                     | `min`, `max`, `step?`            |
| `dropdown`                                                | one key of `options`                                       | `options`: value → label         |
| `image-input`, `video-input`, `sound-input`, `font-input` | media reference, or a list with `multiple: true`           | `multiple?`                      |
| `googleFont`                                              | font family name                                           |                                  |
| `hidden`                                                  | any JSON                                                   | `label` optional                 |
| `rect`                                                    | `{ x, y, width, height, anchor? }` in percent (0–100)      | `resize?`, `lockAspect?`, `min?` |

Every field also has `label` and an optional `group` (section of the form). A **media reference** is
`""` (none), a path inside the widget folder (`assets/follow.webm`), `library:<path>` in the user's
media library, or an `https:` URL, with an extension of its kind (`MEDIA_TYPES`).

A **`rect`** is a box in the widget's viewport, from its top-left corner, in percent: `anchor` (one
of `RECT_ANCHORS`: `top-left`, `top-center`, … `bottom-right`) says where the content sits when it is
smaller than the box. `resize` (`both`, `width`, `height` or `none`; default `both`) and
`lockAspect` limit what the editor's handles change; `min` is `{ width?, height? }` in percent. A
saved box is clamped into the viewport and up to `min` (`clampValue`); a default that is not inside
it is an error. See [docs/widgets.md](../../docs/widgets.md#position-and-size-rect).

`resolveFieldData(fields, data)` builds `fieldData`: each value from `data.json` (or an instance's
settings) when it is valid for its field (after `clampValue`), otherwise the default, with the
invalid ones reported. Values of removed fields are dropped; buttons keep their own value.

## Listeners

`toListeners(frame)` turns a core frame into the `onEventReceived` listeners, the conventional one
first and then `hypedesk:*`. The listener names follow the convention authors know; the payloads are
ours.

| frame                                                     | listeners                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `follow`                                                  | `follower-latest` + `hypedesk:event`                                         |
| `sub`, `resub`, `membership`, `giftSub`, `giftMembership` | `subscriber-latest` + `hypedesk:event`                                       |
| `cheer`                                                   | `cheer-latest` + `hypedesk:event`                                            |
| `donation`, `superChat`                                   | `tip-latest` + `hypedesk:event`                                              |
| `raid`                                                    | `raid-latest` + `hypedesk:event`                                             |
| `kicksGift`                                               | `kicks-latest` + `hypedesk:event`                                            |
| `tiktokGift`, `like`, `share`, `redemption`               | `hypedesk:event`                                                             |
| chat message                                              | `message` + `hypedesk:message`                                               |
| deletion (`scope: "message"` / `"user"`)                  | `delete-message` / `delete-messages`                                         |
| the alert queue's current alert                           | `hypedesk:alert`                                                             |
| `skip` frame (dashboard skipped the current alert)        | `event:skip`                                                                 |
| `button` frame (a `button` field pressed)                 | `widget-button` `{ field, value }`                                           |
| `kvstore` frame                                           | `kvstore:update` `{ data: { key, value } }`                                  |
| `goals`, `streamInfo`, `settings` frames                  | `hypedesk:goals`, `hypedesk:streamInfo`, `hypedesk:settings` `{ fieldData }` |

Payloads (`detail.event`):

- `follower-latest`, `raid-latest`: `{ platform, name, amount? }`. `name` is the display name, `""`
  when anonymous; for a raid `amount` is the viewers.
- `subscriber-latest`: `{ platform, name, amount?, message?, gifted, bulkGifted, sender? }`.
  `amount` is the months, or the gift count. A single gift names the recipient in `name` and the
  gifter in `sender`; a community gift (`bulkGifted`) names the gifter.
- `cheer-latest` (bits), `tip-latest` (money), `kicks-latest` (Kicks):
  `{ platform, name, amount, message?, currency?, giftName? }`.
- `message`: `{ data: { msgId, userId, nick, displayName, displayColor?, platform, text, time,
  badges: [{ type, url?, description }], emotes: [{ name, url }] } }`. Render `text` with
  `textContent`; `hypedesk:message` has the fragments for emotes.
- `delete-message`: `{ msgId }`; `delete-messages`: `{ userId }`.
- `hypedesk:event`, `hypedesk:message`, `hypedesk:alert`: the full `StreamEvent`, `ChatMessage` and
  `Alert` of the event model ([`schemas/`](../../schemas/)).

## Runtime (`/runtime.js`)

`RUNTIME_SCRIPT` is `src/browser.ts` bundled by `bun run gen:schemas`; the widget origin (#308)
serves it at `/runtime.js`. The page loads it before `widget.js`, with the instance in a
`<script id="hypedesk-init" type="application/json">{"instance":{…}}</script>` block (otherwise the
id comes from the `/w/<instanceId>/` path).

It opens the instance's read-only socket (`/w/<instanceId>/ws`) and reconnects with backoff (0.5 s
doubling to 10 s) when the core restarts, except on close code `4404` (instance deleted). In the
overlay editor the page URL carries `?preview=<token>` (a preview session, #410): the runtime passes
it to the socket, which then gets the stream data but no queue alerts, only the editor's "Test"
alerts (`play` 0), and `resumeQueue()` sends nothing. The editor's unsaved changes reach only that
page (#411): as `hypedesk:settings`, or as a reload with the draft filled in when a changed field is
used in a `{{field}}` placeholder. Window events:

- `onWidgetLoad` once, after the replay: `{ fieldData, channel, session, recents, messages, currency, instance }`.
  There is no `canvas`: each instance has its own URL and the user sizes it in OBS (#312, #313).
- `onEventReceived`: `{ listener, event }` (table above). Replayed frames never dispatch listeners.
- `onSessionUpdate`: `{ session }`, after each live event, viewer count, goals or stream info change,
  and after a reconnect (with `hypedesk:settings` first if the settings changed meanwhile).

`session` is built in the page from the replay and live frames: `totals` (follows, subs, bits, likes,
diamonds, gifts, donations, kicks, raids, shares; all platforms summed), `top` (top supporter by
bits, diamonds, donations, kicks and gifted subs), `viewers` per platform, `goals` and `streamInfo`.
`recents` are the last 25 events, newest first. `messages` are the last 50 chat messages still on screen (deletions applied), oldest first, so a chat widget can fill itself after a reload.

The `HypeDesk` global:

- `store.get(key)` / `store.set(key, value)`: the per-user key-value store (JSON values up to 64 KB,
  keys `[A-Za-z0-9_.-]{1,64}`); a write reaches every widget as `kvstore:update`.
- `resumeQueue()`: releases this instance's hold on the current alert. An instance whose
  `widgetDuration` field is above 0 holds each `hypedesk:alert` up to that many seconds; the core
  queue moves on after every holding instance resumed.
- `sanitize(text)`: HTML-escaped, without control characters. Prefer `textContent`.
- `getOverlayStatus()`: `{ connected, instance }`.

Types for authors: `/// <reference types="@hypedesk/overlay-runtime/global" />` types `HypeDesk` and
the three window events. The wire contract with the server is `src/protocol.ts` (`ServerFrame`,
`RUNTIME_PATHS`).
