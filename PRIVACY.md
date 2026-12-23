<!-- SPDX-License-Identifier: AGPL-3.0-only -->

# Privacy policy

HypeDesk runs on your own PC. It has no HypeDesk servers, no accounts, no telemetry and no analytics. This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

## What stays on your PC

- Settings, layouts, themes and the chat and event history live in your data folder (`%APPDATA%\HypeDesk` on Windows) and are never uploaded.
- Passwords and tokens are stored in the OS keychain (Windows Credential Manager), never in plain text. While a TikTok LIVE started from HypeDesk runs, so is a copy of your previous stream settings, stream key included; it is deleted once they are back.
- Logs are written to `<data folder>/logs` with secrets masked. They are only shared if you attach them to a bug report yourself.

## Network connections HypeDesk makes

| Connection                                                                                                                                           | When                                                                                  | What is sent                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The sources you configure: [Streamer.bot](https://streamer.bot) and [TikFinity](https://tikfinity.zerody.one), normally on the same PC (`127.0.0.1`) | When you connect a source (on startup HypeDesk also probes their default local ports) | The password you set for that source, chat messages you send and moderation actions you take. Those tools then talk to Twitch, Kick, YouTube or TikTok under their own privacy policies.                         |
| OBS (obs-websocket) at the address you enter                                                                                                         | Only when you use Go Live with OBS                                                    | The stream server URL and key, to configure OBS.                                                                                                                                                                 |
| `streamlabs.com` (unofficial API)                                                                                                                    | Only if you turn on the opt-in TikTok Go Live module and start a LIVE                 | Your Streamlabs token, to request the TikTok stream key. See the [Streamlabs privacy policy](https://streamlabs.com/privacy).                                                                                    |
| `api.github.com` and GitHub release downloads                                                                                                        | The installed Windows app checks for updates on startup and periodically              | A standard HTTPS request with the HypeDesk version in the `User-Agent`. No user data. See the [GitHub privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement). |
| A theme URL you enter                                                                                                                                | Only when you load a theme from a URL                                                 | A standard HTTPS request to that address.                                                                                                                                                                        |
| Profile pictures                                                                                                                                     | When chat or events include an avatar                                                 | The dashboard and overlays load the image from the platform's own servers (Twitch, Kick, YouTube or TikTok), like any web page would.                                                                            |

HypeDesk is still local-first: the dashboard, the OBS dock and the overlays are served by the core on `127.0.0.1:4848`.

## Questions

Open an issue in [hypedesk/hypedesk](https://github.com/hypedesk/hypedesk/issues), or write to hypedesk.gg@gmail.com for anything private.
