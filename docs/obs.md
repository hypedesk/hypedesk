# Using HypeDesk in OBS

[Español](obs.es.md)

HypeDesk gives OBS a **dock** (the dashboard inside OBS), a **chat overlay** and **any single widget** (Browser Sources for your scene). All of them are served by the HypeDesk core, so **the core must be running** (open the HypeDesk app) before OBS can load them. If OBS starts first, right-click the source or dock and choose **Refresh** once HypeDesk is up.

You can copy the dock and overlay URLs from **Settings → OBS → Browser sources** in HypeDesk, and a widget's URL from its settings (see below).

| Page         | URL                                   | Use in OBS          |
| ------------ | ------------------------------------- | ------------------- |
| Dock         | `http://127.0.0.1:4848/?view=dock`    | Custom Browser Dock |
| Chat overlay | `http://127.0.0.1:4848/overlay/chat`  | Browser Source      |
| Alert overlay | `http://127.0.0.1:4848/overlay/alerts` | Browser Source     |
| One widget   | `http://127.0.0.1:4848/?widget=<id>&transparent=1` | Browser Source |

## Add the dock

1. Docks → **Custom Browser Docks**.
2. Dock Name `HypeDesk`, URL `http://127.0.0.1:4848/?view=dock` → **Apply**.
3. Drag the dock where you want it. It needs about **400 × 600** to be comfortable; wider gives more room to the widgets.

## Add the chat overlay

1. In your scene, **+** → **Browser** → name it `HypeDesk chat`.
2. URL `http://127.0.0.1:4848/overlay/chat`.
3. Recommended size: **400 × 600** for a side column, or **1080 × 1920** in a vertical (9:16) canvas. Messages stack from the bottom.
4. Leave the background transparent. OBS's default Custom CSS (`body { background-color: rgba(0, 0, 0, 0); ... }`) is fine.

Options in the URL:

- `?platforms=twitch,kick`: show only some platforms (`twitch`, `kick`, `youtube`, `tiktok`).
- `?lang=es`: Spanish UI text.
- `?canvas=v`: the source is on a vertical (9:16) canvas, e.g. Aitum Vertical. Messages keep clear of the platform's buttons on the right and at the bottom.
- Combine them with `&`: `/overlay/chat?platforms=tiktok&lang=es`.

The overlay uses the theme that is active in HypeDesk, and reloads itself when you change it.

## Add the alert overlay

The alert overlay shows on-stream alerts (follows, subs, gifts, bits, raids, TikTok gifts, like milestones, Super Chats, donations…) one at a time, as text. The **Alert queue** widget controls it: pause, skip, replay, clear, and **Alert settings** (which alerts each platform sends, the minimum TikTok gift in diamonds, the like milestone, how long an alert stays on screen and the gift-bomb merge window).

1. In your scene, **+** → **Browser** → name it `HypeDesk alerts`, URL `http://127.0.0.1:4848/overlay/alerts`. Size: **1920 × 1080** (it centers the alert).
2. On an Aitum Vertical (9:16) canvas add a second source with `http://127.0.0.1:4848/overlay/alerts?canvas=v`, **1080 × 1920**. It keeps the alert clear of TikTok's top bar, side buttons, comments and gift bar.

Both sources show the same alert at the same time. Options: `platforms=tiktok` (only those platforms' alerts), `lang=es`, `canvas=v`. Selectors for Custom CSS: `#alert`, `#alert > .card` (with `data-platform` and `data-type`), `.title`, `.message`.

### Media from an asset pack

To show a stream pack you own (WebM with alpha, images, sounds, fonts) instead of text, put the pack in its own folder in `%APPDATA%\HypeDesk\assets\<pack>\` (`~/.hypedesk/assets/<pack>/` on macOS and Linux) with a `pack.json` ([schema](../schemas/pack.schema.json), example in [`packs/example`](../packs/example/pack.json)). Then, in **Alert settings** → **Asset pack**, pick it, press **Use pack**, and press **16:9** or **9:16** next to a template to send a test alert to that canvas. A minimal `pack.json`:

```json
{
  "name": "My pack",
  "alerts": [
    { "type": "follow", "media": "follow.webm", "lines": [{ "text": "{user} followed!" }] },
    { "type": "tiktokGift", "minAmount": 100, "media": "big.webm", "sound": "big.mp3",
      "lines": [{ "text": "{user} sent {amount} × {giftName}" }], "vertical": { "width": 60 } }
  ]
}
```

Alerts without a matching template stay text. Never commit a pack you bought. Selectors: `#alert > .pack` (with `data-type`), `.lines`, `.line`.

## Add a single widget

Any dashboard widget can be a Browser Source on its own, with its settings and the active theme.

1. In HypeDesk, **Edit layout** → the widget's **⚙** (settings).
2. Under **In OBS**, click **Copy URL for OBS** (or **Copy URL for a vertical canvas** for Aitum Vertical).
3. In your scene, **+** → **Browser** → paste the URL. Pick the size you want; the widget fills it.

The URL looks like `http://127.0.0.1:4848/?widget=chat-1&transparent=1`. Options:

- `transparent=1`: no background behind the widget (leave it out for the theme's background).
- `canvas=v`: vertical (9:16) canvas; the widget keeps clear of the right and bottom edges. Add the same widget twice, once per canvas, to show it on both.
- `lang=es`: Spanish UI text (the copy buttons add it when HypeDesk is in Spanish).

Change the widget's settings in HypeDesk, not in OBS: the source shows them and the theme live, but never saves anything itself. Removing the widget from every layout breaks its URL: the source then says so.

## Custom CSS tips

The Browser Source's **Custom CSS** box is applied on top of the overlay. Useful selectors:

| Selector       | What it is                       |
| -------------- | -------------------------------- |
| `#chat`        | The message list (full height)   |
| `#chat > li`   | One message                      |
| `.name`        | The sender's name                |
| `.emote`       | An emote image                   |

Examples:

```css
/* Bigger text */
#chat { font-size: 24px; }
/* No message boxes, just text with a shadow */
#chat > li { background: none; border-left: none; text-shadow: 0 1px 3px #000; }
/* Newest messages at the top */
#chat { flex-direction: column-reverse; justify-content: flex-end; }
```

## Current limits

Being honest about what is not there yet:

- `canvas=v` only adds safe-zone margins: there is no separate layout per canvas yet.
- There are **no alert or goal overlays** yet. Only chat.
