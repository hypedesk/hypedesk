# @hypedesk/overlay-runtime

MIT. The public contract of HypeDesk **overlay widgets** (BRIEF §6 "Overlay widgets"): the
`widget.json` and `fields.json` schemas, the `data.json` resolution and the listener mapping. The
runtime script every widget page loads lands here too (#309).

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

| type                                        | value                                                      | extra                    |
| ------------------------------------------- | ---------------------------------------------------------- | ------------------------ |
| `text`, `button`                            | string (a button sends it as `widget-button`)              |                          |
| `checkbox`                                  | boolean                                                    |                          |
| `colorpicker`                               | `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()` |                          |
| `number`                                    | number                                                     | `min?`, `max?`, `step?`  |
| `slider`                                    | number                                                     | `min`, `max`, `step?`    |
| `dropdown`                                  | one key of `options`                                       | `options`: value → label |
| `image-input`, `video-input`, `sound-input` | media reference, or a list with `multiple: true`           | `multiple?`              |
| `googleFont`                                | font family name                                           |                          |
| `hidden`                                    | any JSON                                                   | `label` optional         |

Every field also has `label` and an optional `group` (section of the form). A **media reference** is
`""` (none), a path inside the widget folder (`assets/follow.webm`), `library:<path>` in the user's
media library, or an `https:` URL, with an extension of its kind (`MEDIA_TYPES`).

`resolveFieldData(fields, data)` builds `fieldData`: each value from `data.json` (or an instance's
settings) when it is valid for its field, otherwise the default, with the invalid ones reported.
Values of removed fields are dropped; buttons keep their own value.

## Listeners

`toListeners(frame)` turns a core frame into the `onEventReceived` listeners, the conventional one
first and then `hypedesk:*`. The listener names follow the convention authors know; the payloads are
ours.

| frame                                                     | listeners                              |
| --------------------------------------------------------- | -------------------------------------- |
| `follow`                                                  | `follower-latest` + `hypedesk:event`   |
| `sub`, `resub`, `membership`, `giftSub`, `giftMembership` | `subscriber-latest` + `hypedesk:event` |
| `cheer`                                                   | `cheer-latest` + `hypedesk:event`      |
| `donation`, `superChat`                                   | `tip-latest` + `hypedesk:event`        |
| `raid`                                                    | `raid-latest` + `hypedesk:event`       |
| `kicksGift`                                               | `kicks-latest` + `hypedesk:event`      |
| `tiktokGift`, `like`, `share`, `redemption`               | `hypedesk:event`                       |
| chat message                                              | `message` + `hypedesk:message`         |
| deletion (`scope: "message"` / `"user"`)                  | `delete-message` / `delete-messages`   |
| the alert queue's current alert                           | `hypedesk:alert`                       |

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
