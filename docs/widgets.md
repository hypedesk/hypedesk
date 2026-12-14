# Building an overlay widget

Everything HypeDesk shows in OBS is an **overlay widget** (BRIEF §6): a folder with `widget.json`,
`widget.html`, `widget.css`, `widget.js`, `fields.json`, an optional `data.json` and an optional
`assets/` folder. The format, the field types, the runtime events and the `HypeDesk` object are
documented in [`packages/overlay-runtime/README.md`](../packages/overlay-runtime/README.md).

## Start from an official widget

The official widgets in [`widgets/`](../widgets) are MIT and written as references: plain browser
JavaScript, no build step. Copy one, change its `id`, and install the folder or a `.zip` of it from
**Alerts & overlays → Overlay widgets** in HypeDesk.

| Widget | Shows | Good example of |
| --- | --- | --- |
| [`alert-box`](../widgets/alert-box) | The alert queue's current alert | Numbered variations as fields, media and sound, `{placeholders}` as text, `HypeDesk.resumeQueue()`, a `rect` with an anchor |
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

## Position and size (`rect`)

A `rect` field is a box in the widget's viewport (the browser source, which covers the whole OBS
canvas). Declare one for anything the user should place: an alert box, a chat column, a bar.

```json
{
  "box": {
    "type": "rect",
    "label": "Alert box",
    "group": "Layout",
    "value": { "x": 30, "y": 10, "width": 40, "height": 50, "anchor": "bottom-center" },
    "lockAspect": true,
    "min": { "width": 10, "height": 10 }
  }
}
```

- `x`, `y`, `width` and `height` are percent (0–100) of the viewport, from its top-left corner. The
  box always fits: a saved value is clamped into the viewport and up to `min`.
- `anchor` (optional) is one of nine points, `top-left`, `top-center`, `top-right`, `center-left`,
  `center`, `center-right`, `bottom-left`, `bottom-center`, `bottom-right`: where the content sits
  when it is smaller than the box. Leave it out of the default and the user gets no anchor picker.
- `resize` (`both` by default, `width`, `height` or `none`) and `lockAspect` limit what the user can
  change; `min` is `{ width?, height? }` in percent.

In the overlay editor the user drags and resizes the box over the preview; the settings form shows it
as numbers and an anchor picker. Every `rect` field gets its own box there, named by its `label`. The
handles follow the declaration: `resize: "width"` gives left and right handles only, `"height"` top
and bottom, `"none"` none (the box still moves), and `lockAspect` gives corner handles that keep the
ratio. Edges snap to the canvas edges and center; the arrow keys move the box by 1 % (Shift: 10 %).
The editor draws the box from the value alone, so it lines up with your element only if the element
uses the value as-is: position it like the example below. Use the parts as placeholders, or
`fieldData.box` (the object) in `widget.js` and on `hypedesk:settings`:

```css
#box {
  position: absolute;
  left: {{box.x}}%;
  top: {{box.y}}%;
  width: {{box.width}}%;
  height: {{box.height}}%;
  display: flex;
}
/* The anchor, e.g. as a data attribute: <div id="box" data-anchor="{{box.anchor}}"> */
#box[data-anchor^="top"] { align-items: flex-start; }
#box[data-anchor^="center"] { align-items: center; }
#box[data-anchor^="bottom"] { align-items: flex-end; }
#box[data-anchor$="left"] { justify-content: flex-start; }
#box[data-anchor$="center"] { justify-content: center; }
#box[data-anchor$="right"] { justify-content: flex-end; }
```

```js
const place = (box) =>
  Object.assign(document.getElementById("box").style, {
    left: `${box.x}%`,
    top: `${box.y}%`,
    width: `${box.width}%`,
    height: `${box.height}%`,
  });
```

## Testing the official widgets

`apps/overlays/test/widgets/` runs each official widget in happy-dom with a fake `HypeDesk`
(`harness.ts`), and `e2e/widgets.spec.ts` runs them against the real widget origin in Chromium.
