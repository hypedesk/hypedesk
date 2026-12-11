# Building an overlay widget

Everything HypeDesk shows in OBS is an **overlay widget** (BRIEF §6): a folder with `widget.json`,
`widget.html`, `widget.css`, `widget.js`, `fields.json`, an optional `data.json` and an optional
`assets/` folder. The format, the field types, the runtime events and the `HypeDesk` object are
documented in [`packages/overlay-runtime/README.md`](../packages/overlay-runtime/README.md).

## Start from an official widget

The official widgets in [`widgets/`](../widgets) are MIT and written as references: plain browser
JavaScript, no build step. Copy one, change its `id`, and install the folder or a `.zip` of it.

| Widget | Shows | Good example of |
| --- | --- | --- |
| [`alert-box`](../widgets/alert-box) | The alert queue's current alert | Numbered variations as fields, media and sound, `{placeholders}` as text, `HypeDesk.resumeQueue()` |
| [`chat`](../widgets/chat) | Multichat | The replayed chat in `onWidgetLoad`, deletions, settings that change live |
| [`info-bar`](../widgets/info-bar) | Name, platforms, LIVE, game, a goal | Session data (`streamInfo`, `goals`) and `onSessionUpdate` |
| [`goals`](../widgets/goals) | Goals with progress | `hypedesk:goals` |

## Rules

- User text (names, messages, gift names) goes through `textContent` or text nodes, never
  `innerHTML`. Images from chat (emotes, badges, avatars) only from `https:` URLs.
- The background is transparent. Alpha comes from WebM VP9: OBS can't blend a page against the game.
- The page survives a core restart: the runtime reconnects by itself, `onWidgetLoad` fires once and
  `onSessionUpdate` follows a reconnect.
- Apply `hypedesk:settings` live instead of relying only on `{{field}}` placeholders, which are
  filled when the page loads.
- Use the theme's CSS variables with a fallback, e.g. `var(--color-overlay-text, #fff)`: the page
  gets the user's active theme before `widget.css`.
- Texts in English and Spanish at least: the page's `<html lang>` comes from the URL's `?lang=`.
- Bought media stays in the user's media library (`library:<path>`). Never commit it.

## Testing the official widgets

`apps/overlays/test/widgets/` runs each official widget in happy-dom with a fake `HypeDesk`
(`harness.ts`), and `e2e/widgets.spec.ts` runs them against the real widget origin in Chromium.
