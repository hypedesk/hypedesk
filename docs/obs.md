# Using HypeDesk in OBS

[Español](obs.es.md)

HypeDesk gives OBS two pages: a **dock** (the dashboard inside OBS) and a **chat overlay** (a Browser Source for your scene). Both are served by the HypeDesk core, so **the core must be running** (open the HypeDesk app) before OBS can load them. If OBS starts first, right-click the source or dock and choose **Refresh** once HypeDesk is up.

You can copy both URLs from **Settings → OBS → Browser sources** in HypeDesk.

| Page         | URL                                   | Use in OBS          |
| ------------ | ------------------------------------- | ------------------- |
| Dock         | `http://127.0.0.1:4848/?view=dock`    | Custom Browser Dock |
| Chat overlay | `http://127.0.0.1:4848/overlay/chat`  | Browser Source      |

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
- Combine them with `&`: `/overlay/chat?platforms=tiktok&lang=es`.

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

- The chat overlay uses a **fixed theme**. Your dashboard theme is not applied to it; use Custom CSS for now.
- There are **no per-widget URLs** yet: you can't put a single dashboard widget in OBS on its own (tracked in #262).
- There are **no alert or goal overlays** yet. Only chat.
