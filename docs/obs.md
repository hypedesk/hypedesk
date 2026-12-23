# Using HypeDesk in OBS

[Español](obs.es.md)

HypeDesk gives OBS a **dock** (the dashboard inside OBS), **overlay widgets** (chat, alerts, info bar, goals) and **any single dashboard widget** (Browser Sources for your scene). All of them are served by the HypeDesk core, so **the core must be running** (open the HypeDesk app) before OBS can load them. If OBS starts first, right-click the source or dock and choose **Refresh** once HypeDesk is up.

You can copy the dock and overlay URLs from **Connections → OBS** (Browser sources) in HypeDesk, and a widget's URL from its settings (see below).

| Page         | URL                                   | Use in OBS          |
| ------------ | ------------------------------------- | ------------------- |
| Dock         | `http://127.0.0.1:4848/?view=dock`    | Custom Browser Dock |
| Overlay widget | `http://127.0.0.1:4849/w/<instance>/` | Browser Source |
| One widget   | `http://127.0.0.1:4848/?widget=<id>&transparent=1` | Browser Source |

## Add the dock

1. Docks → **Custom Browser Docks**.
2. Dock Name `HypeDesk`, URL `http://127.0.0.1:4848/?view=dock` → **Apply**.
3. Drag the dock where you want it. It needs about **400 × 600** to be comfortable; wider gives more room to the widgets.

## Overlay widgets: chat, alerts, info bar, goals

Everything HypeDesk puts on stream is an **overlay widget**, served from its own origin, `http://127.0.0.1:4849`. HypeDesk ships four official ones: **Chat**, **Alert Box**, **Info bar** and **Goals**. You can add each one several times as **instances**: each instance has its own name, settings and URL, for example "Alerts – horizontal" and "Alerts – vertical".

1. In HypeDesk, **Alerts & overlays** → **Overlay widgets**. Next to the widget, type a name and press **Add**. **Edit** opens its editor, where you change its settings.
2. **Copy URL of <name>**. It looks like `http://127.0.0.1:4849/w/<instance>/`. Add `?lang=es` for Spanish texts.
3. In your scene, **+** → **Browser** → paste the URL. Let the source cover the whole canvas and place the widget in HypeDesk: **Edit** opens its editor, where the **Layout** box (the alert box, the chat column, the bar, the goals) is dragged and resized over a preview. Instances made before the editor fill the source, so sources you sized in OBS keep their look. For a vertical canvas (Aitum Vertical), add another instance with media made for 9:16 and place it in the vertical scene.

Every instance shows the same alert at the same time, and settings changes show up live. The old `/overlay/chat` and `/overlay/alerts` URLs now send OBS to your first Chat or Alert Box instance, or explain how to move.

### Alert Box with a pack you bought

1. Copy the pack (WebM with alpha, MP3, fonts) into your **media library**, `%APPDATA%\HypeDesk\media\` (`~/.hypedesk/media/` on macOS and Linux), e.g. `media\Holographics\Follow.webm`. Never commit a pack you bought.
2. Add an Alert Box instance. Its settings have a **General** group (font, size, colors, the longest time an alert may hold the queue) and 18 alert variations, each named after what it reacts to.
3. A variation applies to an **event**, an optional **platform** and an **amount** range (bits, TikTok diamonds, viewers, months…; maximum 0 means none). The first enabled variation that matches wins, so put specific ones (TikTok gift 1000+) before general ones. By default, TikTok gifts come in three tiers: 1–99, 100–999 and 1000+ diamonds.
4. Per variation, pick a **video** (WebM with alpha; it plays to the end unless you set a duration), or an **image**, a **sound**, the **volume** (video and sound), two **text lines** with `{user}`, `{amount}`, `{giftName}`, `{message}`, `{recipient}` and `{reward}` (empty first line: the default text in the URL's language), a **font** (a family name, or a font file from the library), size, text position and the in/out animations.
5. Under **Test alerts**, press **Test <event> (<platform>)** to fire a test alert through the queue.

Selectors for Custom CSS: `#alert > .alert` (with `data-variation`, `data-type`, `data-platform`), `.media`, `.text`, `.line`, `.token-user` (and the other placeholders).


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

The Browser Source's **Custom CSS** box is applied on top of the overlay. Useful selectors in the Chat widget:

| Selector     | What it is                        |
| ------------ | --------------------------------- |
| `#chat`      | The message list (its Layout box) |
| `#chat > li` | One message                       |
| `.name`      | The sender's name                 |
| `.emote`     | An emote image                    |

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

- `canvas=v` only adds safe-zone margins to single dashboard widgets.
