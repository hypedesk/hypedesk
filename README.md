<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# HypeDesk

Local streaming control panel: unified chat, events and moderation for Twitch, Kick and TikTok. See [`docs/BRIEF.md`](docs/BRIEF.md).

## Quick start

1. Install [Bun](https://bun.sh) ≥ 1.4.5 (macOS, Windows or Linux).
2. `bun install`
3. `bun run start` builds the dashboard and starts the core on `http://127.0.0.1:4848` (`HYPEDESK_PORT` changes the port).
4. Open `http://127.0.0.1:4848/` in a browser, or add `http://127.0.0.1:4848/?view=dock` as an OBS custom browser dock (Docks → Custom Browser Docks).
5. For development, `bun run dev` (core) and `bun run --filter @hypedesk/dashboard dev` (Vite with hot reload).

Contributing: see [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md).
