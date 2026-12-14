<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# HypeDesk

An open source control room for multistreamers. HypeDesk runs on your PC and brings Twitch, Kick, TikTok and YouTube into one window: a unified chat, an interaction feed (follows, subs, bits, raids, TikTok gifts, Super Chats, donations), viewer counts, moderation and OBS overlays.

![HypeDesk dashboard with the section rail, the unified chat, activity feed and top gifters](docs/screenshots/dashboard.png)

| OBS dock                                                                                          | Chat overlay (Browser Source)                          |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| ![HypeDesk as an OBS custom browser dock, with the bottom section bar](docs/screenshots/dock.png) | ![HypeDesk chat overlay](docs/screenshots/overlay.png) |

_Screenshots use fictional sample data (`bun scripts/demo.ts`)._

## Platforms and sources

HypeDesk does not log in to each platform itself yet. It reads from the tools streamers already run on their PC:

| Platform                                       | Source                                            | What you get                                                                                                                                                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Twitch                                         | [Streamer.bot](https://streamer.bot)              | Chat, follows, subs, gift subs, bits, raids; send messages. Reply and moderate after importing the "HypeDesk Bridge" action pack into Streamer.bot (onboarding or Connections → Streamer.bot action pack: Copy import string or Download .sb). |
| Kick                                           | Streamer.bot                                      | Chat, follows, subs, Kicks; send messages. Reply and moderate with the same action.                                                                                                                                                            |
| YouTube                                        | Streamer.bot                                      | Chat, Super Chats, memberships, viewer count; send messages                                                                                                                                                                                    |
| Donations (StreamElements, Streamlabs, Ko-fi…) | Streamer.bot                                      | Donations in the feed and the top gifters leaderboard                                                                                                                                                                                          |
| TikTok                                         | [TikFinity](https://tikfinity.zerody.one) Desktop | Chat, gifts, likes, follows, shares, viewer count. Read-only: TikTok has no moderation API and TikFinity can't send chat.                                                                                                                      |

Actions a source can't perform show up disabled, with the reason.

**Go live on TikTok (unofficial, opt-in).** TikTok issues a new stream key for every LIVE. The optional Go Live module gets the server URL and key through your Streamlabs account (it needs Streamlabs TikTok LIVE access) and pushes them to OBS or the clipboard. It relies on an **unofficial Streamlabs API** that can break or be blocked at any time, so it is **disabled by default** and you turn it on yourself in the settings. Your Streamlabs token stays in the OS keychain.

On startup the core detects Streamer.bot (`127.0.0.1:8080`) and TikFinity (`127.0.0.1:21213`) on the same PC. New to Streamer.bot or TikFinity? **[Set up from scratch](docs/setup.md)** walks through installing and connecting everything ([en español](docs/setup.es.md)). To add the dock and chat overlay to OBS, see **[Using HypeDesk in OBS](docs/obs.md)** ([en español](docs/obs.es.md)).

## Requirements

- A **Windows** PC with the sources you use: [Streamer.bot](https://streamer.bot) (Twitch, Kick, YouTube, donations) with its WebSocket server enabled, and/or [TikFinity](https://tikfinity.zerody.one) Desktop (TikTok).
- [OBS Studio](https://obsproject.com) for the dock and the overlays.
- [Bun](https://bun.sh) ≥ 1.4.5. The core also runs on macOS and Linux for development; the sources still run on the Windows PC.

## Quick start

### Windows pre-release

A test build that runs without installing Bun. It is not a release yet: maintainers build it on demand.

1. In the repository, open **Actions → Pre-release (Windows)**, pick the latest successful run and download the `hypedesk-windows-x64-<commit>` artifact (you need to be signed in to GitHub). Artifacts expire after 14 days.
2. Run `HypeDesk-Setup-<version>.exe` (per-user, no admin; it carries Microsoft's WebView2 installer and runs it if Windows 10 lacks the WebView2 Runtime, which needs an internet connection), or unzip the `hypedesk` folder anywhere and keep `HypeDesk.exe`, `hypedesk-core.exe` and the `dashboard` folder together.
3. Start **HypeDesk** from the Start menu (or `HypeDesk.exe`). The build is **not code-signed yet**, so Windows SmartScreen shows "Windows protected your PC": click **More info → Run anyway**. Signing comes with the installer in Phase 3.
4. The app starts the core (`hypedesk-core.exe`) on `http://127.0.0.1:4848` and shows HypeDesk in its own window. There is no console window. Closing the window keeps the core running for the OBS docks (it lives in the tray); **Settings → Advanced → Server → Shut down server** stops it. **HypeDesk Server** in the Start menu starts only the core, for the OBS docks or the phone: the core never opens a window, however it is started. An update brings back what was running: only the core for a server-only setup, the app and its core otherwise. Logs are in `%APPDATA%\HypeDesk\logs\hypedesk-core.log`.
5. Your data lives in `%APPDATA%\HypeDesk`; passwords stay in the Windows Credential Manager. Continue from step 4 below for the OBS dock and overlays.

### From source

1. Install [Bun](https://bun.sh) ≥ 1.4.5 (macOS, Windows or Linux).
2. `bun install`
3. `bun run start` builds the dashboard and starts the core on `http://127.0.0.1:4848` (`HYPEDESK_PORT` changes the port).
4. Open `http://127.0.0.1:4848/` in a browser, or add `http://127.0.0.1:4848/?view=dock` as an OBS custom browser dock (Docks → Custom Browser Docks).
5. On first launch a setup wizard walks you through your platforms, sources, a starting layout and a theme (you can skip it and run it again from Settings). Connect or change sources later in **Connections → Sources** (the left rail; the bottom bar in the OBS dock and on a phone). Passwords are stored in the OS keychain, never in plain text.
6. Add the chat overlay to OBS as a Browser Source: `http://127.0.0.1:4848/overlay/chat`. Optional parameters: `platforms=twitch,kick` (only those platforms) and `lang=es`.
7. For development, `bun run dev` (core) and `bun run --filter @hypedesk/dashboard dev` (Vite with hot reload).

To try the UI without any streaming tools, run `bun run --filter @hypedesk/dashboard build && bun scripts/demo.ts`: it starts the core with fictional chat and events and a throwaway database.

## Code signing policy

Windows binaries will be signed through the SignPath Foundation. Signing is not active yet ([#247](https://github.com/hypedesk/hypedesk/issues/247)); until then the builds are unsigned.

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [members of the HypeDesk organization](https://github.com/orgs/hypedesk/people). Every change goes through a pull request.
- Approvers: [owners of the HypeDesk organization](https://github.com/orgs/hypedesk/people?query=role%3Aowner). Each release is approved by hand before it is signed.

Only binaries built by this repository's GitHub Actions workflows from tagged source are signed.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. See the [privacy policy](PRIVACY.md) for the connections HypeDesk makes (your configured sources, the opt-in Streamlabs Go Live module and the update check against GitHub).

## License

HypeDesk uses two licenses:

- **AGPL-3.0-only** for the core apps (`apps/core`, `apps/dashboard`, `apps/overlays`) and `packages/shared`, `packages/ui`. Anyone can use, modify and contribute; if you distribute a modified version or offer it as a network service, you must publish its source under the AGPL. See [`LICENSE`](LICENSE).
- **MIT** for the ecosystem packages (`packages/widget-sdk`, `packages/theme-kit`, `schemas/`, `themes/`), so community widgets and themes can use any license.

Each package has its own `LICENSE` file and declares its license in `package.json`; every source file starts with an SPDX header. Third-party software distributed with HypeDesk is listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

The licenses cover the code, not the name: forks must use a different name and logo. See [`TRADEMARK.md`](TRADEMARK.md).

## Contributing

- [Contributing guide](CONTRIBUTING.md) (commits are signed off under the [DCO](https://developercertificate.org)) and [`AGENTS.md`](AGENTS.md) for AI coding agents.
- [Code of Conduct](https://github.com/hypedesk/.github/blob/main/CODE_OF_CONDUCT.md)
- [Security policy](https://github.com/hypedesk/.github/blob/main/SECURITY.md): report vulnerabilities privately to hypedesk.gg@gmail.com, not in public issues.
- Product and architecture: [`docs/BRIEF.md`](docs/BRIEF.md).
- Building a theme: [`docs/theming.md`](docs/theming.md).
