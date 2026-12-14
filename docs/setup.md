# Setting up HypeDesk from scratch

[Español](setup.es.md)

This guide takes a Windows PC with nothing installed to a working HypeDesk: chat and events from Twitch, Kick, YouTube and TikTok in one dashboard. Do only the parts for the platforms you stream on.

| You stream on                     | You need                                   |
| --------------------------------- | ------------------------------------------ |
| Twitch, Kick, YouTube, donations  | [Streamer.bot](#1-streamerbot)             |
| TikTok                            | [TikFinity Desktop](#2-tikfinity-desktop)  |
| Any of them, in OBS               | [OBS Studio](#4-obs-dock-and-overlay) (optional) |

Everything runs on the same PC as HypeDesk. Menu names below are those of Streamer.bot 1.x and TikFinity Desktop at the time of writing; if a label moved, look for the same words nearby.

## 1. Streamer.bot

Streamer.bot connects to Twitch, Kick and YouTube for HypeDesk and gives it the chat and events.

### Install

1. Download Streamer.bot from [streamer.bot/download](https://streamer.bot/download). It is a `.zip`, not an installer.
2. Unzip it into a folder you own, for example `C:\Tools\Streamer.bot`. Avoid `Program Files` (it needs to write next to itself) and avoid OneDrive/Desktop sync folders.
3. Run `Streamer.bot.exe`. If Windows asks for the .NET runtime, accept and install it.

### Connect your accounts

In the **Platforms** tab, for each platform you stream on:

- **Twitch:** Platforms → Twitch → Accounts → **Connect** next to *Broadcaster*, and log in with your channel's account in the browser window that opens. The *Bot* account is optional.
- **Kick:** Platforms → Kick → Accounts → **Connect** next to *Broadcaster*.
- **YouTube:** Platforms → YouTube → Accounts → **Connect** next to *Broadcaster*. YouTube chat only exists while you have a live (or scheduled) broadcast.

Each account shows as connected (with your name and avatar) when it worked.

**Donations (optional):** in **Integrations**, connect StreamElements, Streamlabs, Ko-fi or whichever you use. Their donations then show up in HypeDesk too.

### Turn on the WebSocket server

HypeDesk talks to Streamer.bot through its local WebSocket server.

1. Go to **Servers/Clients → WebSocket Server**.
2. Leave **Address** as `127.0.0.1` and **Port** as `8080`.
3. Tick **Auto Start**, so it starts every time you open Streamer.bot.
4. Tick **Authentication** and set a **password**. Without it HypeDesk can read chat but refuses to send messages. Write the password down: HypeDesk asks for it.
5. Click **Start Server**. The status turns to *Started* / *Listening*.

Keep Streamer.bot open while you stream. To have it start with Windows, put a shortcut to `Streamer.bot.exe` in `shell:startup` (Win+R → `shell:startup`).

## 2. TikFinity Desktop

HypeDesk reads TikTok LIVE through TikFinity Desktop. It is read-only: TikTok has no moderation API and TikFinity can't send chat.

1. Download **TikFinity Desktop** from [tikfinity.zerody.one](https://tikfinity.zerody.one) and install it.
2. Open it and **log in with your TikTok account** (the one you go live with). TikFinity can only connect to your own LIVE.
3. Nothing else to configure: while TikFinity Desktop is open it serves events on `127.0.0.1:21213`, and HypeDesk finds it there.

Events (chat, gifts, likes, follows, shares, viewers) only arrive while you are LIVE on TikTok. Before that, HypeDesk shows TikFinity as found but quiet.

## 3. HypeDesk

1. Get HypeDesk (see [Quick start](../README.md#quick-start)) and start **HypeDesk** from the Start menu. The build is not code-signed yet: if SmartScreen says "Windows protected your PC", click **More info → Run anyway**.
2. HypeDesk opens its setup wizard. On the first step, pick your **language**.
3. **Platforms:** tick the platforms you stream on.
4. **Sources:** HypeDesk scans this PC.
   - **Streamer.bot · Found · password required:** type the WebSocket password from step 1 and click **Save password**. It is stored in the Windows Credential Manager, never in a file.
   - **HypeDesk Bridge:** click **Copy import string**. In Streamer.bot, click **Import** in the top bar, paste it and click **Import**. Back in HypeDesk click **Check again**. This turns on reply, delete, timeout and ban for Twitch and Kick. Repeat it after HypeDesk updates.
   - **TikFinity Desktop · Found:** nothing to do.
   - **Not found:** the app isn't running or its server is off. Fix it with the steps above and click **Scan again**.
5. Pick a starting layout, the widgets, their arrangement and a theme, then **Open my dashboard**.

You can change all of this later in **Connections → Sources** (on the left rail), or run the wizard again from **Settings → General → Initial setup** (Settings sits at the bottom of the rail).

## 4. OBS dock and overlay

Optional, with [OBS Studio](https://obsproject.com):

- **Dock:** Docks → Custom Browser Docks → name `HypeDesk`, URL `http://127.0.0.1:4848/?view=dock` → Apply.
- **Chat overlay:** add a Browser Source with URL `http://127.0.0.1:4848/overlay/chat`. Add `?platforms=twitch,kick` to show only some platforms, or `?lang=es` for Spanish.

More on sizes, Custom CSS and current limits: **[Using HypeDesk in OBS](obs.md)**.

## Checklist before going live

- [ ] Streamer.bot open, accounts connected, WebSocket server *Started*.
- [ ] TikFinity Desktop open and logged in (if you stream on TikTok).
- [ ] HypeDesk shows each source as connected in the status bar.
- [ ] Send a test message from HypeDesk and see it in your channel's chat.

## Troubleshooting

| Problem | Fix |
| ------- | --- |
| Streamer.bot "Not found" | Streamer.bot isn't open, or the WebSocket server isn't started. Check Servers/Clients → WebSocket Server, port `8080`. |
| "Password required" after saving it | The password doesn't match Streamer.bot's. Copy it again from Servers/Clients → WebSocket Server → Authentication. |
| Chat arrives but I can't reply, delete or ban | The HypeDesk Bridge action isn't imported (or is from an older HypeDesk). Import it again from Connections → Streamer.bot action pack. |
| No YouTube chat | YouTube chat only exists during a live or scheduled broadcast on the connected account. |
| TikFinity found but no events | You aren't LIVE yet, or TikFinity is logged in with a different account than the one streaming. |
