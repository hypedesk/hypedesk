# BRIEF — HypeDesk

> **HypeDesk** — *Hub for Your Platforms & Events*

> Project brief for Claude Code. Place it at `docs/BRIEF.md` in the repo and have Claude Code read it before every phase.
> Language: all code, docs, issues, commits and the default UI are in **English**. The UI ships with i18n from day 1 (English default, Spanish as the first translation).
> Version 29 — December 23, 2026 (#543: CI runs on Linux for pull requests and adds Windows and the e2e suite on `main`; no macOS, where nothing ships; v28, December 23, 2026, #538: the navigation rail has one fixed size, an icon with a short label below, and no longer collapses; it shows when the stream is live and when a source is down; v27, December 23, 2026, #533: during a TikTok LIVE, a copy of the stream settings it replaced is kept in the OS keychain, the one exception to "stream keys are never stored"; v26, December 14, 2026, #437: app navigation: a left rail with five sections, Panel, Alerts & overlays, Stream, Connections and Settings, each with its own URL; the Panel stays mounted and shows an activity badge while another section is open; a bottom icon bar in the OBS dock and on phones; Settings is only for the app itself, replacing the #343 decision of one Settings section for everything; v25, December 12, 2026, #408: overlay editor with live preview: a full-screen editor per widget instance, draft changes shown live in a preview before saving, editor tests that never reach the stream, a separate "Test live", and drag/resize handles for widgets that declare `rect` fields; v24, December 11, 2026, #312, #313: overlay widgets have instances, each with its own name, settings and URL, instead of canvas variants; the Alert Box has no per-canvas position; new field type `font-input`; v23, December 11, 2026, overlay widgets: one open standard for every OBS overlay, alerts included, following the custom widget model users know from StreamElements and Streamlabs, with our own API and runtime; replaces the `pack.json` alert templates of v22; long-term goal of no hard dependency on third-party tools; v22, December 9, 2026, #281: asset packs, local media for the alert overlay next to themes; v21, December 8, 2026, #244–#249: desktop architecture: the core is an independent headless service and every UI is a client; Tauri v2 desktop app (window + tray) moved forward from Phase 2; Windows code signing (SignPath) moved forward from Phase 3; monorepo boundary rules so packages can be split later; v20, December 7, 2026, #224: installable build for testers: per-user Inno Setup installer, GitHub pre-releases and a signed in-app updater; v19, #203: `StreamEventType` `'redemption'` and optional `StreamEvent.reward`, channel point redemptions; v18, #181: user-facing messages from the core are `Message` codes with parameters, translated by the UI: `DataSource.unsupported`, the status `detail` and API errors; v17: TikTok Go Live module moved to Phase 1, Streamlabs provider; spike #11; v16, #42: optional `DataSource.account`, the connected account; widget panel header slot and settings writer; v15, #30: optional `StreamEvent.service`, the payment service behind a `donation`; v14, #133: optional `ViewerStats.startedAt`, the stream start for the dashboard uptime; v13, #27: optional `DataSource.unsupported`, a readable reason per disabled capability; v12, #21: `MessageDeletion` by message or by user, `Capabilities.replyMessage`; v11: Phase 0 report proposals applied: event model, TikTok rules, secrets, onboarding, CodeQL policy; v10: Kick chat via Streamer.bot, spike #5; v9: dockview, spike #8).
> Naming: product name **HypeDesk**; GitHub org `hypedesk`, main monorepo `hypedesk/hypedesk` (org profile and default community files in `hypedesk/.github`); npm scope `@hypedesk/*` (e.g. `@hypedesk/core`, `@hypedesk/widget-sdk`, `@hypedesk/theme-kit`); binary `hypedesk`.
> Project contact: **hypedesk.gg@gmail.com** — use it in `SECURITY.md` (vulnerability reports), `CODE_OF_CONDUCT.md` (enforcement contact), the npm org and the GitHub org profile. Never use a personal email in the repo.

---

## 1. What we are building

An **open source control room for multistreamers** (Twitch, Kick, TikTok, YouTube). One app that brings together:

- Chat from every platform, with replies and moderation from a single place.
- An interaction feed: follows, subs, gift subs, bits, raids, TikTok gifts/likes/shares, Kick kicks, Super Chats, memberships and donations (StreamElements, Streamlabs, Ko-fi, etc.).
- Live metrics (viewers per platform and total, uptime).
- An alert queue and OBS overlays.

UX reference: **StreamElements Ground Control**, but with every platform treated equally and **fully modular**: each user decides which widgets to show, where, and how they look.

**First user:** the developer. Streams to Twitch + Kick + TikTok with OBS (Aitum Multistream + Aitum Vertical), uses TikFinity, Streamer.bot and Nightbot, Windows PC, iPhone as a second screen.

---

## 2. Principles

1. **Open source and community-driven.** Public repo from day one, easy to contribute to: widgets, themes and data sources are added without touching the core.
2. **Local-first.** Everything runs on the streamer's PC. No cloud backend in the MVP.
3. **Lightweight.** The streamer is gaming while this runs. No Electron. The UI is rendered by the desktop app, an OBS dock, a browser or a phone.
4. **Modular end to end.** Layouts, widgets, themes and data sources are swappable pieces defined by schemas (JSON Schema). Nothing a user might want to change is hardcoded.
5. **AI-customizable.** Everything configurable (themes, layouts, widget settings) is described by public schemas and exposed through an **MCP server**, so users can ask Claude or another AI to "make me a theme like this" or "build me a gaming layout" and have it applied.
6. **Sober, OBS-like identity.** A neutral, professional tool that never competes with the stream's content. Users bring the personality through themes.
7. **Honest capabilities.** If a platform or source can't perform an action (e.g. banning on TikTok), the UI shows it disabled with a tooltip explaining why; it never fails silently.
8. **Connection status always visible.** Every source shows connected / reconnecting / error.
9. **No hard dependency on third parties, in the long run.** Phase 1 leans on Streamer.bot and TikFinity (§4), but every bridge is a source we can replace with a direct one. We follow the conventions users already know (e.g. the custom widget model of StreamElements and Streamlabs) without using anyone else's API, servers or code: the APIs are ours and run in the core, so HypeDesk can later run in the cloud too.

---

## 3. Architecture

```
apps/
  core/          Headless TypeScript service on Bun. Data sources, event bus, local API, MCP server.
  desktop/       Tauri v2 desktop app: native window + tray. A client of the core (#245).
  dashboard/     React SPA. Modular control panel (desktop app / OBS dock / browser / mobile).
  overlays/      Lightweight pages for OBS Browser Sources (chat, alerts, goals), built as overlay widgets (§6).
packages/
  shared/        Unified event model, zod schemas → JSON Schema (events, layout, theme, widgets).
  widget-sdk/    API for building widgets (registration, settings, access to events and actions).
  theme-kit/     Tokens, default theme, validator, theme import/export.
  ui/            Base components (chat message, platform badge, panel, etc.).
themes/          Official and community themes (JSON).
docs/
  BRIEF.md
  CONTRIBUTING.md
```

### Process model (v21, #244–#246)

The **core is an independent headless service**; every UI is a client of it. This keeps HypeDesk usable without any window (OBS-dock-only users, a phone, a headless Linux box) and lets the core grow into a full replacement for Streamer.bot on any platform. Single-process apps that put the backend inside the window (e.g. Firebot) cannot run headless without a rewrite; we avoid that from the start.

- **`hypedesk-core`**: no window and no console. Single instance: a second start that finds a running HypeDesk on the port hands off and exits. Logs go to `<dataDir>/logs`. It exposes `GET /api/health` (app, version) and `POST /api/shutdown` (loopback only, CSRF-protected). It runs on its own through the "HypeDesk Server" entry, or as a service (#249).
- **`HypeDesk` desktop app (Tauri v2)**: attaches to a running core or launches it **detached**; it never owns the core's lifetime. It is the single owner of the tray. Closing the window hides it to the tray (with a first-time notice). Quit from the tray asks whether to also shut down the server. It offers "start with the system, minimized". If the core's version differs after an update, the app offers to restart it.
- **Clients are equal:** the desktop app, OBS custom browser docks (`?view=dock`), the overlays, a phone over LAN and any browser all use the same HTTP/WebSocket API. Any client can show the server status and shut it down.
- The desktop app talks to the core only over HTTP/WS and never imports core code.

- **Core** listens on `127.0.0.1:4848` (configurable). Optional LAN exposure for phones, protected by a token (QR code in settings).
- Core ↔ UI: **WebSocket** for real-time events + **REST** for actions and configuration.
- Persistence: **SQLite** (session history, user notes, layouts, installed themes, settings).
- Secrets: OS keychain (`@napi-rs/keyring` or similar); never plain text, never in the repo, never in logs. This covers OAuth tokens, the **Streamer.bot WebSocket password**, the **obs-websocket password**, the optional per-user **Euler Stream API key** and the **Streamlabs token** (spikes #3, #6, #12). Stream keys are never stored: they are pushed to OBS and shown only in the explicit copy panel. One exception (#533): while a TikTok LIVE replaces the stream settings of OBS or Aitum Vertical, a copy of the previous ones stays in the keychain so that a crash does not lose them, and it is deleted as soon as they are back.

### Stack

| Layer | Choice | Why |
|---|---|---|
| Language | Strict TypeScript across the repo | One language for core, UI, SDKs and contributors. The key libraries (TikTok connector, Streamer.bot client, MCP SDK) are JS/TS; the bottleneck is external APIs, not CPU, so Rust/Go would add cost without benefit |
| Runtime + package manager | **Bun** (workspaces, `bun install`, `bun build --compile`). Code stays **Node-compatible**: only `node:*` APIs, no `Bun.*` in the core unless behind an adapter | Single cross-platform executable; Node is plan B if a library breaks on Bun (validate in Phase 0) |
| HTTP/WS server | **Hono** (runs the same on Bun and Node) | Lightweight, not tied to a runtime |
| Database | SQLite via `node:sqlite` (built into Bun and Node) + Drizzle if it supports the driver, otherwise Kysely | No native modules to compile on Windows |
| Schemas | **Zod 4** (native `z.toJSONSchema()`) | Internal validation and public schemas for AI/MCP |
| Dashboard | React + Vite + Tailwind v4 (CSS variables from theme tokens) + Radix/shadcn | Ecosystem for grids/docking, accessible components, contributor pool. Astro is for content sites, not a real-time app; Solid is plan B if chat performance falls short |
| Modular layout | **`dockview-react`** (OBS-like docking: splits, tabs, floating and pop-out panels). Chosen in spike #8 over `react-grid-layout`; see `docs/spikes.md` | Fills a narrow OBS dock by stacking widgets in tabs, has keyboard/ARIA support, and works inside OBS custom browser docks |
| UI state | Zustand with selectors + `@tanstack/react-virtual` | Avoid re-renders with high-volume chat |
| Onboarding tour | Custom wizard + coachmarks (`driver.js` or similar) | Guided setup |
| MCP | `@modelcontextprotocol/sdk` (streamable HTTP on localhost + stdio) | Reference MCP SDK |
| Tests | Vitest; fixtures with real recorded events per source | Detect upstream API changes |
| Packaging | Core: `bun build --compile` to a headless binary (`--windows-hide-console`). Desktop app: **Tauri v2** (system WebView: WebView2 / WKWebView / WebKitGTK), built with Cargo only. The Tauri bundler and updater are not used. Both ship in one per-user **Inno Setup** installer, and our ed25519-signed in-app updater (#224) replaces both (#246) | No Electron (hundreds of MB of RAM while gaming). A Tauri shell is a few MB; the core stays separable and cross-platform |

If a choice doesn't hold up during the spikes, propose an alternative and justify it before switching.

---

## 4. Data sources: hybrid approach

**Decision:** in Phase 1 the app **connects to Streamer.bot and TikFinity** (which the user already runs) as primary sources. **Direct integrations** are written only where those bridges fall short, and later for users who don't run those tools.

Key concept: a **platform** (Twitch, Kick…) can have **multiple sources** (Streamer.bot, direct, TikFinity…). The user picks which one to use for reading and which for actions. All sources implement the same interface and emit the same event model, so switching sources doesn't affect the rest of the app.

### Source matrix

| Platform | Phase 1 (default) | Phase 2+ (direct) | Notes |
|---|---|---|---|
| **Twitch** | Streamer.bot WebSocket (`@streamerbot/client`): chat, follow, sub, resub, gift sub, cheer, raid | EventSub WebSocket + Helix | Direct = full moderation and API; easiest to build |
| **Kick** | Streamer.bot for chat and events (follows, subs, kicks). Spike #5 measured Kick chat via Streamer.bot 1.0.7 at the same speed as our own Pusher connection (median Δ 5 ms) | Pusher WebSocket for chat (unofficial; client kept from spike #5) + official API `api.kick.com/public/v1` (OAuth 2.1 + PKCE) to send/moderate, for users without Streamer.bot | Keep the unofficial part (Pusher: rotating app key, unofficial chatroom lookup, no replay after reconnect) isolated behind the adapter |
| **TikTok** | **TikFinity Desktop**, local WebSocket `ws://127.0.0.1:21213` (no auth; spike #4): chat, gift, like, follow, share, viewers | `tiktok-live-connector` v2.x (AGPL with exceptions: never in the MIT packages). Reads without a key; optional **per-user** Euler Stream key, never a shared or bundled one (Euler terms 7.2–7.5; spike #6) | No official LIVE API. Send chat via TikFinity. Moderation unavailable → disabled. See the TikTok rules below |
| **YouTube** | Streamer.bot | `liveChatMessages.streamList` + Data API | Mind the quota (10,000 units/day by default) |
| **Donations** (StreamElements, Streamlabs, Ko-fi…) | Streamer.bot | Direct only if the app goes public | |
| **OBS** (Phase 2) | obs-websocket v5 direct | — | Scenes, stats, clip marker |

- **Auto-detection:** on startup, the core probes localhost for Streamer.bot (local WebSocket, default port 8080) and TikFinity, and offers to connect them during onboarding.
- **Actions through Streamer.bot:** sending messages and moderating through Streamer.bot depends on actions configured there. Verify in Phase 0 what works with direct WebSocket requests and what requires imported actions; if needed, generate an importable action pack from the app.
### TikTok Go Live module (stream key)

TikTok issues a **new RTMP server URL + stream key for every LIVE session**, and the official way to get one (LIVE Center → Producer) is region- and account-limited. Today the developer uses the third-party tool *StreamLabsTikTokStreamKeyGenerator*, which obtains the key through the Streamlabs TikTok integration, to avoid the heavy TikTok LIVE Studio. HypeDesk brings this into the app as an **optional, opt-in module**, so the developer can stop depending on that tool.

**Phase:** the Streamlabs provider, title/category presets, push to OBS / Aitum / clipboard, end-of-session handling and the "Go live on TikTok" widget are **Phase 1 (MVP)**: spike #11 proved the flow end to end in a real LIVE. The Manual provider and the web login are Phase 2.

**Flow ("Go live on TikTok" button):**
1. Before going live, HypeDesk asks for the **title** and the **category** (category search; *Other* by default for non-game streams). It pre-fills the values saved last time and offers **"Save for the next lives"**.
2. HypeDesk starts the TikTok LIVE session through the Streamlabs API using the user's Streamlabs token (requires Streamlabs TikTok LIVE access, granted by Streamlabs).
3. HypeDesk receives the RTMP server URL + stream key and **pushes them into OBS via obs-websocket**:
   - If TikTok is OBS's main output → set stream service settings directly.
   - If TikTok goes through an **Aitum Vertical** output → update that output's server/key with Aitum's vendor requests (spike #13). Aitum **Multistream** has no key API → clipboard.
   - **Fallback:** copy URL and key to the clipboard with one click and show them in a copyable panel.
4. Optionally start streaming. When the target output **stops streaming**, end the TikTok LIVE session automatically and restore the output's previous server/key; a manual "End TikTok LIVE" action is always available, and the session id is persisted so a crash can still end it (spike #11).

**Token:** "Load from PC" (read the token from a local Streamlabs Desktop install where the user is logged in with TikTok; Phase 1) or "Log in from web" (Phase 2). Stored in the OS keychain.

**Official path (Phase 2):** a "Manual" provider that opens LIVE Center → Producer in the browser and lets the user paste URL + key; HypeDesk then pushes them to OBS the same way.

**Constraints:**
- **Own implementation preferred.** The reference tool is GPL-3.0, which is compatible with our AGPL-3.0 core, so reusing parts is legally possible with attribution and license notices. Still prefer writing our own implementation (study behavior and requests) for code quality and maintainability; if any code is reused, keep its copyright notice and document it in `THIRD_PARTY_NOTICES.md`. Never place GPL-derived code in the MIT packages.
- Lives behind a `StreamKeyProvider` interface (`streamlabs`, `manual`) and is marked `// UNOFFICIAL:`; disabled by default, with a clear warning that it relies on an unofficial API that can break or be blocked.
- **No device spoofing / fake-device approaches.** Out of scope: high risk of account suspension.
- Never log or display the stream key in plain text except in the explicit copy panel.

- **Speaker.bot:** not integrated as a source. TTS is handled in Phase 2 (built-in, or by triggering Speaker.bot/Streamer.bot).

### Common source interface

```ts
type Platform = 'twitch' | 'kick' | 'tiktok' | 'youtube' | 'donations';
type SourceKind = 'streamerbot' | 'tikfinity' | 'direct';
type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
type Message = { code: string; params?: Record<string, string | number> }; // user-facing text, translated by the UI

interface Capabilities {
  readChat: boolean; readEvents: boolean; viewerCount: boolean;
  sendMessage: boolean; replyMessage: boolean; deleteMessage: boolean; timeout: boolean; ban: boolean;
  updateStreamInfo: boolean; polls: boolean;
}

interface DataSource {
  readonly id: string;                 // e.g. "twitch:streamerbot"
  readonly platform: Platform;
  readonly kind: SourceKind;
  readonly capabilities: Capabilities;
  readonly unsupported?: Partial<Record<keyof Capabilities, Message>>; // reason per disabled capability, for the UI
  readonly account?: { login: string; displayName?: string }; // the connected account (the streamer's own channel), once known
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onStatus(cb: (s: ConnectionStatus, detail?: Message) => void): Unsubscribe;
  onMessage(cb: (m: ChatMessage) => void): Unsubscribe;
  onEvent(cb: (e: StreamEvent) => void): Unsubscribe;
  onStats(cb: (s: ViewerStats) => void): Unsubscribe;
  onDelete?(cb: (d: MessageDeletion) => void): Unsubscribe;
  sendMessage?(text: string, replyToId?: string): Promise<void>;
  deleteMessage?(messageId: string): Promise<void>;
  timeout?(userId: string, seconds: number, reason?: string): Promise<void>;
  ban?(userId: string, reason?: string): Promise<void>;
  updateStreamInfo?(info: { title?: string; category?: string }): Promise<void>;
}
```

**User-facing messages are codes, not sentences** (#181). Whatever the core says to the user (an unsupported capability, the status `detail`, a Go Live error) is a `Message`: a stable `code` (e.g. `source.notConnected`, `tiktok.noModeration`, `golive.banned`) plus `params`. The codes live in one central catalog in `packages/shared`; the `Message` type is exported to `schemas/` like the event model, so the widget SDK gets it. The dashboard and the overlays translate each code through their en/es i18n catalogs, and a test fails when a code has no translation. The English fallback text of each code lives in one place in the core, for logs and API clients without i18n. API errors return `{ error: code, params? }`. Log lines meant for developers stay plain English in the code.

`account` is the channel the source is connected as, known after it connects (Streamer.bot: the `GetBroadcaster` request). It is optional: a source that cannot tell leaves it out. The core reports it with the source state, so widgets can tell "the streamer" apart, e.g. the chat highlights mentions of the connected accounts.

If two sources for the same platform are active (e.g. Kick chat via Pusher and via Streamer.bot, whose message ids are identical), the bus **deduplicates** by native id + time window. Events without a native id (several Twitch and Kick events, per spike #2) use a synthetic key: platform + type + user + time bucket.

### Unified event model (`packages/shared`)

```ts
interface UnifiedUser {
  platform: Platform;
  id: string; login: string; displayName: string;
  avatarUrl?: string; color?: string;
  badges: { id: string; imageUrl?: string; label: string }[];
  roles: { broadcaster: boolean; mod: boolean; vip: boolean; subscriber: boolean };
}

type MessageFragment =
  | { type: 'text'; text: string }
  | { type: 'emote'; name: string; imageUrl: string; provider: 'native' | '7tv' | 'bttv' | 'ffz' }
  | { type: 'mention'; login: string };

interface ChatMessage {
  id: string;               // `${platform}:${nativeId}`
  platform: Platform; sourceId: string;
  user: UnifiedUser;
  text: string; fragments: MessageFragment[];
  timestamp: number;
  isFirstMessage?: boolean; isHighlighted?: boolean;
  replyTo?: { id: string; login: string; text: string };
  deleted?: boolean;
}

type StreamEventType =
  | 'follow' | 'sub' | 'resub' | 'giftSub' | 'cheer' | 'raid'
  | 'tiktokGift' | 'like' | 'share' | 'superChat' | 'membership' | 'giftMembership' | 'kicksGift' | 'donation'
  | 'redemption';

interface StreamEvent {
  id: string; platform: Platform; sourceId: string;
  type: StreamEventType;
  user?: UnifiedUser;       // the actor (gifter, cheerer, raider…); absent for anonymous gifts
  recipient?: UnifiedUser;  // single gift recipient (Twitch GiftSub, Kick GiftSubscription)
  amount?: number;          // bits, diamonds, sub/gift count, raid viewers, months, likes, money…
  currency?: string; message?: string; giftName?: string; giftImageUrl?: string;
  service?: string;         // payment service behind a 'donation' (e.g. 'kofi', 'streamelements')
  reward?: { id: string; title: string }; // channel point reward behind a 'redemption'
  timestamp: number;
}

// Messages removed by a moderator or the platform. The bus sets `deleted: true` on the matching
// ChatMessage(s); widgets hide or strike them through.
// - scope 'message': one message (Twitch ChatMessageDeleted).
// - scope 'user': every message of a user (TikTok imDelete carries only user ids; Twitch ban/timeout).
type MessageDeletion = {
  platform: Platform; sourceId: string;
  moderator?: UnifiedUser;
  timestamp: number;
} & (
  | { scope: 'message'; messageId: string }   // unified id: `${platform}:${nativeId}`
  | { scope: 'user'; userId: string }         // UnifiedUser.id
);

interface ViewerStats {
  platform: Platform; viewers: number; updatedAt: number;
  startedAt?: number;       // Unix ms when the stream started; absent if the platform doesn't report it
}
```

`onDelete` is implemented by sources that report deletions (spikes #2, #3, #4).

Mapping notes from the Phase 0 spikes:

- **Gift bombs:** a Twitch community gift arrives as one `GiftBomb` plus N `GiftSub` events (`fromCommunitySubGift`); emit one `giftSub` with `amount = total` and drop the individual ones (group by `communityGiftId`). Kick `MassGiftSubscription` → one `giftSub` with `amount = recipients.length`.
- **Channel point redemptions** (Twitch `RewardRedemption`) → `redemption` with `user` = the redeemer, `amount` = the cost in points, `message` = the viewer's input, `reward` = id and title. Redemptions are not money: top gifters and money totals ignore them.
- **YouTube gifted memberships** → `giftMembership` with `amount = count`; a new member → `membership`.
- **First-time chatter:** `isFirstMessage` comes only from a platform's first-ever flag (Twitch `meta.firstMessage`). Streamer.bot's per-session `FirstWord(s)` events duplicate the chat message and are dropped.

Store the raw payload (`raw`) only in debug mode, to record fixtures. Normalizers are written and tested against **recorded** fixtures: upstream documented schemas proved inaccurate (spike #2).

### TikTok rules (spikes #4, #6)

- **Gift streaks:** streakable gifts (`gift.type === 1`) repeat while a combo runs. Emit one `tiktokGift` only when the streak ends (`repeatEnd`), with `amount = diamondCount × repeatCount`. Non-streakable gifts are final immediately.
- **Likes:** aggregate per user (one feed entry per user per 30 s window, configurable); `amount` = likes in the window.
- **Viewer joins** (`member`, ~50/min at ~180 viewers) never enter the feed or the alert queue. They feed the "Active viewers" widget (#63) only.
- **Connection hygiene:** drop the initial replay (events created before the connection opened), dedupe by `msgId` after a reconnect, and reconnect with backoff starting at **≥ 2 s** (an immediate retry hits `DEVICE_BLOCKED`).
- `user.idStr` is often empty: use `user.id`. `displayId` is the @handle, `nickname` the display name.

---

## 5. Modular widgets and layouts

### Widgets

Everything on the dashboard is a **widget** registered through the `widget-sdk`:

```ts
interface WidgetDefinition<S> {
  id: string;                    // "core.chat", "community.goal-bar"
  name: string; description: string; icon: string;
  category: 'chat' | 'events' | 'metrics' | 'moderation' | 'stream' | 'obs' | 'utility';
  minSize?: { width: number; height: number };   // px; applied as dockview panel constraints
  settingsSchema: ZodType<S>;    // published as JSON Schema → auto-generated settings form + AI
  defaultSettings: S;
  component: React.ComponentType<WidgetProps<S>>;
  header?: React.ComponentType<WidgetProps<S>>;  // compact controls in the panel header, next to the tabs
}

interface WidgetProps<S> {
  instanceId: string;
  settings: S;                   // stored settings merged over the defaults, validated
  setSettings(patch: Partial<S>): void;  // the widget's own settings: merged, validated, saved in the layout
}
```

- **Header slot**: the shell renders `header` in the panel header while that instance is the active tab of its group, in and outside edit mode. Keep it small (filter chips, a toggle); everything else stays in the settings form.
- **Settings writer**: `setSettings` lets a widget change its own settings without the settings form (e.g. the chat's platform chips toggle `platforms`). The patch is merged over the current settings and validated with `settingsSchema`; an invalid result is rejected. It writes to this instance only and is saved like any layout change. A widget cannot change other instances or the layout.

A widget can be added **multiple times** with different settings (e.g. a TikTok-only chat next to a Twitch + Kick chat).

**Built-in catalog:**

| Widget | Phase |
|---|---|
| Unified chat (per-platform filters, mentions, first-time chatter) | 1 |
| Activity feed (filters by type and platform, minimum amount) | 1 |
| Viewer metrics (per platform + total + uptime) | 1 |
| User card / moderation panel | 1 |
| Send message (target platform selector) | 1 |
| Connection status | 1 |
| Top gifters / session leaderboard | 1 |
| Alert queue (pause, skip, replay, test; shown by overlay widgets, §6) | 2 |
| Stream info (title/category on every platform at once) | 2 |
| Polls / predictions | 2 |
| OBS scenes and stats, clip marker | 2 |
| Active viewers | 2 |
| Goals (follows, subs, bits, likes, diamonds, gifts, donations, kicks, raids, manual; counted by the core, §6) | 2 |
| Quick notes, clock | 2 |
| Go live on TikTok (stream key → OBS/Aitum or clipboard) | 1 |

### Layouts

- **Docking layout** built on `dockview-react`. Widgets live in groups that can be split, stacked as tabs, resized with sashes, floated, or popped out to their own window (for example, chat on a second monitor).
- **Contexts, not width breakpoints**: `desktop`, `dock` (narrow OBS dock ≈ 350 px) and `mobile` (phone over LAN). Each context keeps its own arrangement. The context is chosen explicitly: the OBS dock URL carries `?view=dock`, and the LAN mobile entry point opens `mobile`. Width is only a fallback, because a dock and a phone have about the same width.
- **Edit mode**: the "Edit layout" button unlocks the layout. Tabs and headers can then be dragged to split or stack, sashes resize, and each widget shows a settings button and remove. A side panel, "Add widget", offers the catalog and search. Outside edit mode the layout is locked: no drag, no sash resize, no tab close (a custom tab component plus locked groups).
- Multiple named layouts ("Gaming", "Just Chatting", "Mod") with quick switching from the top bar or a shortcut.
- A layout is schema-validated JSON, exportable/importable. It uses **our own format, not dockview's raw `toJSON()`**: the core converts it to and from dockview, so the public schema stays readable for people and AI/MCP and survives dockview upgrades. Widget instances live in a flat `widgets` map. Each context is a tree of splits and tab groups that reference those instances by id. Sizes are fractions of the parent, so a layout fits any window size.

```json
{
  "$schema": "https://<repo>/schemas/layout.schema.json",
  "name": "Gaming",
  "widgets": {
    "chat-1":    { "widget": "core.chat", "settings": { "platforms": ["twitch", "kick", "tiktok"], "showTimestamps": false } },
    "feed-1":    { "widget": "core.activity-feed", "settings": {} },
    "metrics-1": { "widget": "core.viewer-metrics", "settings": {} }
  },
  "contexts": {
    "desktop": {
      "root": { "split": "row", "children": [
        { "size": 0.25, "tabs": ["metrics-1"] },
        { "size": 0.5,  "tabs": ["chat-1"] },
        { "size": 0.25, "tabs": ["feed-1"] }
      ] },
      "floating": []
    },
    "dock": {
      "root": { "split": "column", "children": [
        { "size": 0.15, "tabs": ["metrics-1"] },
        { "size": 0.85, "tabs": ["chat-1", "feed-1"], "active": "chat-1" }
      ] }
    }
  }
}
```

A context that is missing falls back to `desktop`, which is required. A widget instance can appear in some contexts and not in others. Pop-out windows are not saved; they are reopened as floating groups.

### Onboarding tour (first launch)

Full-screen wizard, skippable and re-runnable from Settings → General:

1. **Welcome** — what the app does, in one screen.
2. **Platforms** — where you stream (Twitch, Kick, TikTok, YouTube).
3. **Sources** — auto-detect Streamer.bot (`127.0.0.1:8080`) and TikFinity (`127.0.0.1:21213`); if missing, offer direct OAuth connections. For Streamer.bot, two guided sub-steps (spike #3):
   - **Enable WebSocket authentication** (Servers/Clients → WebSocket Server → Authentication + password) and enter the password (stored in the keychain). Sending chat is refused without it.
   - **Import the HypeDesk Bridge action pack** in one click: "Copy import string" or "Download .sb", then Streamer.bot → Import. The app verifies the action exists (`GetActions`) and only then enables reply, delete, timeout and ban. The pack is generated from source by the core build, so it updates with the app.
4. **Starting point** — pick a preset: *Streamer* (chat + activity + metrics), *Moderator* (chat + user card + queue), *Compact OBS dock*, *Mobile*, or *Blank*.
5. **Widgets** — checklist of what you want to see (cards with previews).
6. **Arrangement** — preview of the resulting layout, editable in place by dragging.
7. **Theme** — pick an installed theme with live preview, or import one.
8. **Done** — coachmarks on the real UI: edit mode, add widget, switch layout, moderation menu.

---

## 6. Visual identity and theme system

### Default identity ("Neutral")

Inspired by OBS: sober, neutral, professional, dense. Cool grays, a single muted blue accent, no gradients or decoration.

| Token | Value |
|---|---|
| `bg.app` | `#1B1C20` |
| `bg.panel` | `#24262B` |
| `bg.panelHeader` | `#2C2F35` |
| `bg.hover` | `#31343B` |
| `border.default` | `#373A41` |
| `text.primary` | `#E4E5E7` |
| `text.secondary` | `#9DA1A9` |
| `accent` | `#60A5FA` (blue; active states, focus, links and badges: must read at 4.5:1 on every `bg`) |
| `danger` / `warning` / `success` | `#F87171` / `#F5A524` / `#3DD68C` (also used as text: 4.5:1 on every `bg`) |
| Typography | Inter (UI), JetBrains Mono (timestamps, numbers) |
| Radius | 4 px (panels), 3 px (controls) |

Platform colors are **accents only** (thin bar on the left of a message + icon): Twitch `#9146FF`, Kick `#53FC18`, TikTok `#FE2C55`, YouTube `#FF0000`. Never rely on color alone: the icon is always shown.

### Themes

- A theme is a **JSON file of tokens** validated by `theme.schema.json` (colors, typography, radii, spacing/density, platform colors, chat message and feed styles). Optionally a `customCss` block scoped to the app.
- Tokens are applied as **CSS variables**; widgets only use tokens, never hardcoded colors (lint rule).
- **Import/export**: drag in a `.json`, paste from clipboard, or load from a URL. Preview before applying. Clear validation errors.
- Official themes: *Neutral* (default), *Neutral Light*, *High Contrast*. The `themes/` folder accepts community PRs.
- OBS **overlays** have their own token set (`overlay.*`) inside the same theme.

```json
{
  "$schema": "https://<repo>/schemas/theme.schema.json",
  "name": "My theme",
  "author": "marcos",
  "mode": "dark",
  "tokens": {
    "bg": { "app": "#1B1C20", "panel": "#24262B" },
    "accent": "#60A5FA",
    "font": { "ui": "Inter", "mono": "JetBrains Mono", "scale": 1.0 },
    "radius": { "panel": 4 },
    "density": "compact"
  }
}
```

### Overlay widgets (v23)

Everything HypeDesk puts on stream through an OBS Browser Source is an **overlay widget**: alerts, the multichat, goals, info bars and any interactive HTML. There is **one format**, the same for the official widgets and for the ones users write, so a widget can be shared, copied and migrated without a second system. (Dashboard widgets, §5, are a different thing: React panels registered through the `widget-sdk`.)

The format follows the **custom widget model** streamers already know from StreamElements and Streamlabs, so authors and existing widgets move over easily. **We follow the convention, not their products:** no call to their APIs or servers, no code of theirs. The API is ours and the core exposes it, so it works the same locally and in a future cloud.

**A widget is a folder** (or a `.zip` of one):

```
my-widget/
  widget.json   manifest: id, name, author, version, license note, permissions
  widget.html   markup; {{field}} placeholders allowed
  widget.css
  widget.js
  fields.json   the settings the user can edit (see below)
  data.json     optional: the values chosen by the user; missing → each field's default
  assets/       optional: the widget's own media (WebM with alpha, images, sounds, fonts)
```

- **`widget.json`**, validated by `widget.schema.json` in `schemas/` (MIT): `id`, `name`, `author`, `version`, `license` (a note, e.g. what a bought pack allows), `permissions` (`network`: may load from the internet).
- **`fields.json`**, validated by `fields.schema.json` (MIT): an object of fields, each `{ type, label, value, group?, … }`. Types: `text`, `checkbox`, `colorpicker`, `number` and `slider` (`min`, `max`, `step`), `dropdown` (`options`), `image-input`, `video-input`, `sound-input` and `font-input` (a file of the widget or of the user's media library; `multiple` allowed), `googleFont`, `button` (sends `widget-button`), `rect` (a box in the widget's viewport, v25, see Overlay editor) and `hidden`. Reserved names start with `widget`, e.g. `widgetDuration`. The dashboard builds the settings form from it, and the MCP server can read and change it.
- **Placeholders:** `{{field}}` in HTML, CSS and JS is replaced with the field's value when the page is served.

**Runtime API** (`@hypedesk/overlay-runtime`, MIT, served by the core and loaded by every widget page). It dispatches window events with the conventional shape:

- `onWidgetLoad`: `detail` has `fieldData`, `channel` (the connected accounts per platform), `session` (session data: totals, top gifter, goals), `recents` (the last events) and `currency`.
- `onEventReceived`: `detail.listener` and `detail.event`. The conventional listeners, for what they cover: `follower-latest`, `subscriber-latest`, `cheer-latest`, `tip-latest`, `raid-latest`, `kicks-latest`, `message`, `delete-message`, `delete-messages`, `event:skip`, `widget-button`, `kvstore:update`. Plus our own multiplatform listeners, prefixed `hypedesk:`: `hypedesk:event` (the full `StreamEvent`, e.g. TikTok gifts and likes), `hypedesk:message` (the full `ChatMessage`), `hypedesk:alert` (the alert queue's current alert), `hypedesk:goals`, `hypedesk:streamInfo` (current game or category and title per platform) and `hypedesk:settings` (fields changed live).
- `onSessionUpdate`: session data changed.
- The **`HypeDesk`** object: `HypeDesk.store.get/set` (a per-user key-value store in the core; emits `kvstore:update`), `HypeDesk.resumeQueue()`, `HypeDesk.sanitize()`, `HypeDesk.getOverlayStatus()`.
- Frames sent on connect (`replay: true`) become session data and recents, never new alerts.

**One alert queue: the core's** (#59). Alerts reach widgets through it, so pause, skip, replay and "Test live" from the dashboard work for every alert widget, and all open instances show the same alert at the same time. A widget holds the queue for up to `widgetDuration` seconds and releases it early with `HypeDesk.resumeQueue()`; with several instances open, the queue resumes after the slowest one (or `widgetDuration`). The official **Alert Box** widget replaces the v22 `pack.json` templates: its variations (event type, optional platform, amount tier, media, sound, text lines with `{user}`/`{amount}`/`{giftName}`/`{message}`, font, duration, animations) are fields like any other. Media and text fill the widget's own viewport; the user sizes and places the browser source in OBS.

**Goals and stream info live in the core.** A goal is `{ id, title, metric, platforms, target, current, active }`, with `metric` one of follows, subs, bits, likes, diamonds, gifts, donations, kicks, raids or manual. The core counts it from the bus, stores it in SQLite, exposes it over REST and MCP, and sends `hypedesk:goals`. Stream info is the category and title set on each platform (Twitch, Kick, the TikTok Go Live preset): a manual override wins, then the category of the **main platform** the user picks (#311).

**Served from an isolated origin.** Anyone can write widget code, so it never runs on the core's origin, where it could call the API (send chat, ban, change settings, shut down):

- A second listener (`127.0.0.1:4849`, configurable) serves only the widget files, the runtime and a **read-only** WebSocket that pushes frames and accepts nothing. The core API rejects that origin like any foreign one.
- A strict CSP per widget. Without the `network` permission, everything comes from the widget origin, plus `https:` images for avatars, emotes and gift images. With it, scripts, styles and fonts may also come from `https:` (CDNs, Google Fonts). The dashboard shows the permission when the widget is installed.
- Import validates the manifest and the fields, the size and an allowlist of file types (HTML, CSS, JS, JSON, media, fonts), and blocks paths that leave the folder (zip-slip).
- **Local only.** Installed widgets live in the user data dir (`%APPDATA%\HypeDesk\widgets\<id>\` on Windows). Widgets made with bought assets are never committed; the repo ships the official widgets and an example made of original MIT assets.
- **Instances:** a widget can be added several times, e.g. "Alerts – horizontal" and "Alerts – vertical" with different media. Each instance has its own name, settings (`fields.json` values) and URL, copied from Alerts & overlays → Overlay widgets: `http://127.0.0.1:4849/w/<id>/?lang=…`.

**Authoring rules** (followed by the official widgets, documented in `docs/widgets.md`): user text goes through `textContent`, never `innerHTML`; the background is transparent; alpha comes from WebM VP9, because OBS's CEF cannot blend against the game; the page survives a core restart (the runtime reconnects).

### Overlay editor (v25)

Overlay widgets are edited the way StreamElements and Streamlabs users expect: in an editor with a **live preview** of what they are building. Install stays as it is (one button, a folder or `.zip`, or the MCP server).

- **One full-screen editor per instance**, opened from the instance row. Left: the settings form built from `fields.json`, by group. Right: the **preview**, the instance's own page (`/w/<id>/` on the isolated origin, in an `iframe`) inside a canvas frame. The canvas is **16:9 or 9:16**, chosen per instance and stored with it (editor-only: it does not change the URL or what OBS shows). The background is a checkerboard, or optionally a screenshot of an OBS scene.
- **Drafts.** Changing a field updates the preview at once, without saving. **Save** writes the instance (`data.json`) and updates the open overlays as today; **Discard** goes back to the saved values. Leaving with unsaved changes asks first. Nothing reaches OBS until Save.
- **Preview sessions (core + runtime).** The editor opens a preview session for the instance; the preview page connects with its session token. A preview socket gets the stream data (chat, events, goals, stream info) so the preview has real content, but it **never receives the queue's alerts and never holds the queue**. Draft values are sent only to that socket (`settings`; a `reload` with the draft rendered when a `{{field}}` placeholder changed). The token is random, short-lived and only selects frames: the widget origin stays read-only.
- **Tests never go on air by accident.** "Test" in the editor sends the alert only to the preview socket, outside the core queue. **"Test live"** is a separate, explicit action that goes through the queue (#59) and shows on every open instance, as "Test" did before v25. MCP `test_alert` fires into the preview unless the user asks for live.
- **Direct manipulation.** A widget that declares `rect` fields gets drag and resize handles over the preview. A `rect` value is `{ x, y, width, height, anchor? }` in percent of the widget's viewport (`anchor`: one of the nine points; where content grows from when it is smaller than the box). The field may lock the aspect ratio or allow only width or only height. The handles are drawn by the dashboard over the `iframe` and write the field like the form does (a draft until Save), so no widget code runs on the dashboard origin. `{{field.x}}`-style placeholders and `fieldData` expose the parts. Widgets without `rect` fields keep the form only.
- **Still one full-screen URL per instance** (#312/#313): position and scale live in the widget's fields, the browser source in OBS keeps covering the canvas, and nothing changes in OBS.
- **The official widgets** declare `rect` fields where it makes sense: the Alert Box's box (position, scale, anchor), the chat's column, the info bar, the goals.
- **MCP** (§7) proposes field changes as a draft in the open editor (or opens it); the user sees them in the preview and saves or discards, like every MCP configuration change.

**Later:** an importer for widgets made for other services (a StreamElements or Streamlabs widget → our format, with their API calls rewritten to ours), the way those services import from each other (#314).

### App navigation (v26)

Overlays, alerts, stream info and connections are main features, not settings. The app is organized in **five sections** on a persistent **left rail** (icons and labels, like Discord, VS Code or Streamlabs Desktop), not a hamburger menu. This replaces the #343 decision of one full "Settings" section for everything: **Settings is only for the app itself** (how it looks and behaves, and fixing it).

| Section | Route | Shortcut | Contains |
|---|---|---|---|
| **Panel** | `/` | Ctrl+1 | The stream dashboard: dockview layouts and widgets (§5), edit mode, the layout switcher. |
| **Alerts & overlays** | `/overlays` | Ctrl+2 | Overlay widgets: install, instances, each instance's browser-source URLs; the overlay editor (`/overlays/widgets/<instanceId>`); the alert settings. |
| **Stream** | `/stream` | Ctrl+3 | What the stream is: stream info (title and category, main platform) now; goals, polls and the like later. |
| **Connections** | `/connections` | Ctrl+4 | What HypeDesk links to: sources per platform, Streamer.bot and its action pack, OBS (obs-websocket and the dock URL). |
| **Settings** (pinned at the bottom) | `/settings` | Ctrl+5, Ctrl+, | The app only: language, viewer count display, initial setup, theme, shortcuts, session recording, the server. |

**Rail.** On the left in the desktop context. One fixed narrow size (v28): an icon with a short label below, never collapsed. Hover and keyboard focus show a tooltip with the full name, its status and the shortcut. Stream shows a dot while live, and Connections a `!` while a source is reconnecting or failed; like the activity badge, both are part of the item's accessible name and are not announced live. The dock and phone bottom bar show them too. Settings sits at the bottom, apart from the feature sections. The top bar keeps the viewers, uptime and recording badge on every section, so the stream stays in sight; the layout switcher and Edit belong to Panel and show only there. The rail replaces the top bar's gear button. The status bar stays on every section.

**OBS dock and phone.** In the `dock` and `mobile` contexts the rail becomes a **bottom icon bar** with the same five items in the same order: at least 44 px targets, short labels when they fit, icons only otherwise, never horizontal scroll.

**Sections never interrupt the stream.** The core keeps running whatever the UI shows, and so does the dashboard: the Panel stays **mounted** (hidden and inert) while another section is shown, so chat, the feed and the alert queue keep their state and returning to Panel is instant, with the same tabs, scroll and selected message. Leaving Panel ends edit mode (Done: changes are already saved). While Panel is hidden, its rail item shows an **activity badge**: the number of interaction events (`StreamEvent`, not chat messages) since the user left, `99+` above 99, part of the item's accessible name and cleared on return.

**Section pages.** The other sections use the Settings layout of #343 and #350: a grouped menu and one page at a time, a menu → page drill-down in the dock and on the phone. A section with one page shows it without the menu.

**Routes.** Every section and page has a URL (`/<section>/<page>`), built on the History API with no router dependency, so deep links, reload, Back and Forward work. `?view=` and `?lang=` are kept across navigation. The core's SPA fallback already serves client routes; it never serves them for `/api` or `/overlay`. Unknown paths open Panel. Old Settings links redirect (history replace) to the new place: `/settings/<old page id>` and the in-app "Alert settings" link (#346) of the alert queue widget. The overlay editor's unsaved-changes guard also runs on a section switch and on Back.

**Keyboard and accessibility.** Ctrl+1…5 open the sections in rail order (in a plain browser tab the browser may keep them; the desktop app and the OBS dock get them), and Ctrl+, opens Settings as before. The rail is a `<nav>` landmark of links with `aria-current="page"` on the current section; Tab reaches it, arrow keys, Home and End move between items, focus is always visible (the `accent` ring). A section is a place, not a dialog: Escape does not leave it.

**Where today's Settings pages go:**

| Today (Settings → group → page, page id) | v26 |
|---|---|
| General → Language (`language`) | Settings → General → Language |
| General → Viewer count (`viewers`) | Settings → General → Viewer count |
| General → Initial setup (`setup`) | Settings → General → Initial setup |
| Connections → Sources (`sources`) | Connections → Sources |
| Connections → Streamer.bot action pack (`bridgePack`) | Connections → Streamer.bot action pack |
| OBS → OBS connection (`obs`) | Connections → OBS |
| OBS → Browser sources (`browserSources`, the dock URL) | Connections → OBS (same page) |
| Overlays → Overlay widgets (`overlayWidgets`) | Alerts & overlays → Overlay widgets |
| Overlays → Alerts (`alerts`) | Alerts & overlays → Alerts |
| Stream → Stream info (`streamInfo`) | Stream → Stream info |
| Appearance → Theme (`theme`) | Settings → Appearance → Theme |
| Advanced → Record session (`recordSession`) | Settings → Advanced → Record session |
| Advanced → Keyboard shortcuts (`shortcuts`) | Settings → Advanced → Keyboard shortcuts |
| Advanced → Server (`server`) | Settings → Advanced → Server |

**Where new features go.** Ask in order; the first yes wins:

1. Is it watched or used live, while streaming, next to chat? → a **dashboard widget** on the **Panel** (§5). Its setup, if any, goes to one of the sections below.
2. Does it render on stream through an OBS Browser Source, or is it an alert output? → **Alerts & overlays** (e.g. TTS voices for alerts, sound alerts).
3. Does it set what the stream is or what viewers can do in it? → **Stream** (e.g. polls, predictions, goals, timers, chat commands).
4. Does it link HypeDesk to another program, device or account? → **Connections** (e.g. the MCP server and its token, Stream Deck, direct platform logins, webhooks).
5. Would it matter even with no stream and no connection: how the app looks or behaves, or fixing it? → **Settings** (e.g. updates, diagnostics, logs, data folder).

A feature can have a widget on the Panel and a page in one section (polls: run them live from a widget, prepare them under Stream). A sixth section is a BRIEF change.


---

## 7. MCP server (AI customization)

The core exposes a local **MCP server** (streamable HTTP on `127.0.0.1`, token-protected; stdio for desktop clients too). It lets Claude or another AI configure the app:

| MCP tool | What it does |
|---|---|
| `get_theme_schema` / `get_layout_schema` / `list_widgets` | Returns schemas and the widget catalog so the AI can generate valid configs |
| `get_current_theme` / `apply_theme` / `save_theme` | Read, preview/apply and save themes |
| `get_layout` / `apply_layout` / `save_layout` | Read and modify layouts |
| `update_widget_settings` | Change a widget's settings |
| `list_overlay_widgets` / `get_overlay_widget_fields` / `set_overlay_widget_fields` / `test_alert` | Overlay widgets (§6): list them, propose field changes as a draft in the editor preview, fire a test alert into the preview |
| `list_goals` / `save_goal` / `set_stream_info` | Goals and the manual stream info override (§6) |
| `get_connection_status` | Source status |
| `get_recent_chat` / `get_session_summary_data` | Session data (read-only) for summaries |

Rules: configuration changes are applied as a **preview** first and the user confirms in the UI. Stream actions (sending messages, banning) are **not** exposed via MCP in Phase 2. Document in `docs/mcp.md` with example prompts ("make me a theme inspired by Persona 5", "a gaming layout with a large chat on the right").

---

## 8. Open source

- Public GitHub repo from the start.
- **Licensing (decided):**
  - **Core apps** (`apps/core`, `apps/dashboard`, `apps/overlays`, `packages/shared`, `packages/ui`): **AGPL-3.0-only**. Anyone can use, modify and contribute; anyone who distributes a modified version *or offers it as a network service* must publish their source under the AGPL. This prevents closed commercial forks and covers the future cloud relay.
  - **Ecosystem packages** (`packages/widget-sdk`, `packages/overlay-runtime`, `packages/theme-kit`, `schemas/`, `themes/`): **MIT**, so community widgets and themes can use any license without friction.
  - Each package declares its license in `package.json` and has its own `LICENSE` file; the root `LICENSE` is AGPL-3.0 and the README explains the split.
  - Every source file starts with an SPDX header (`// SPDX-License-Identifier: AGPL-3.0-only` or `MIT`).
- **Contributions:** **DCO** (Developer Certificate of Origin) — every commit carries `Signed-off-by:`; enforce with a DCO check in CI. Note: DCO does not allow relicensing contributed code later. If dual licensing (selling commercial licenses) is ever wanted, switch to a CLA **before accepting the first external contribution**.
- **Trademark:** the "HypeDesk" name is not registered yet (author's decision, to revisit later). Add a short `TRADEMARK.md` stating that forks must use a different name and logo.
- `README` with screenshots, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue/PR templates, `good first issue` labels.
- Dedicated guides: "Building a widget", "Building a theme", "Adding a data source".
- CI: lint, typecheck, tests and builds on Linux for pull requests; Windows and the e2e suite on `main`; automated releases with binaries, from a green `main` only.
- **Pre-releases (#224):** published as **GitHub Releases marked pre-release**. Update payloads **are** signed (ed25519) and the app verifies the signature before running them.
- **Code signing (v21, #247):** Windows binaries (`HypeDesk.exe`, `hypedesk-core.exe`) and the installer are Authenticode-signed through **SignPath Foundation**, free for OSS. If SignPath does not accept the project, the fallback is a Certum Open Source certificate. Azure Artifact Signing is not available to individuals in our country. Signing gives a verified publisher, but SmartScreen reputation still builds over time. Until signing lands, installers are unsigned and show SmartScreen.
- **Code scanning (CodeQL):** some protocols mandate a fast hash in their auth challenge-response (obs-websocket v5 and Streamer.bot use SHA-256 over password + salt + challenge), which trips `js/insufficient-password-hash`. These are not password storage. Handle each alert individually: a code comment that cites the protocol, and a maintainer dismisses the alert as a false positive with that justification. Never disable the rule or exclude paths globally (spike #12).
- i18n with translation files (English default, Spanish included).

---

## 9. Phases and acceptance criteria

### Phase 0 — Spikes (throwaway code in `spikes/`)
- [x] Streamer.bot client: receive chat and events from Twitch, Kick and YouTube; test sending messages and moderation over WebSocket. Document what requires imported actions. → #2, #3 (live capture of non-chat events: #92)
- [x] TikFinity: receive chat, gifts, likes, follows, viewers. Document endpoint/port and payload format. → #4 (`ws://127.0.0.1:21213`; TikFinity's event format during a live: #94)
- [x] Kick: chat via Pusher; compare latency against Streamer.bot. → #5 (same speed; Pusher moved to Phase 2)
- [x] Direct TikTok connector (`tiktok-live-connector`) as a fallback. → #6 (go as fallback; per-user Euler key)
- [x] Run `tiktok-live-connector`, `@streamerbot/client`, the Kick Pusher client, Hono and `node:sqlite` under Bun on Windows. If anything fails, document it and evaluate falling back to Node. → #7 (go for Bun)
- [x] Compare `react-grid-layout` vs `dockview` for the modular system → **dockview** (#8). Mobile touch and pop-out from an OBS dock follow in #88.
- [x] "Hello world" packaged with `bun build --compile` to `.exe`. → #9
- [x] Minimal MCP server exposing one tool, connected from Claude. → #10
- [x] TikTok stream key: obtain URL + key through the Streamlabs API with the developer's token (clean-room); push them into OBS via obs-websocket (main output) and test whether an **Aitum Multistream** output can be updated programmatically. Document the result; clipboard fallback if Aitum can't be automated. → #11, #12, #13 (go: works in a real LIVE through the Aitum Vertical output; Multistream → clipboard)
- [ ] Report in `docs/spikes.md`.

### Phase 1 — MVP
- [x] Monorepo with `core`, `dashboard`, `overlays`, `shared`, `widget-sdk`, `theme-kit`, `ui`.
- [x] Sources: Streamer.bot (Twitch, Kick chat + events, YouTube, donations), TikFinity (TikTok). Deduplication in the bus. (Real payloads for Twitch subs/cheers/raids and Kick events: #92; raw capture of unmapped events: #206)
- [x] Phase 1 widgets from the catalog.
- [x] Modular docking layout (dockview) with `desktop` / `dock` / `mobile` contexts, edit mode, widget catalog, per-widget settings generated from the schema, savable/importable layouts. (Touch on a phone and pop-out from an OBS dock: #88)
- [x] Complete onboarding tour with Streamer.bot and TikFinity auto-detection.
- [x] Theme system with tokens, *Neutral* default theme, import/export with validation and preview.
- [x] OBS chat overlay using the theme.
- [x] Automatic reconnection with backoff and visible status.
- [x] Secrets in the OS keychain: Streamer.bot and obs-websocket passwords first (§3, #52), then the Streamlabs token.
- [x] **TikTok Go Live module** (section 4): Streamlabs provider, title/category presets with "Save for the next lives", push to OBS / Aitum Vertical or clipboard fallback, end-of-session handling, "Go live on TikTok" widget.
- [x] Normalization tests with fixtures per source. (E2E smoke suite: #134)
- [x] README, CONTRIBUTING (with DCO instructions), LICENSE files per the split (AGPL-3.0 core / MIT SDK + themes), TRADEMARK.md, CI with DCO check.
- [ ] Installable build for testers: per-user Inno Setup installer, pre-release workflow publishing GitHub pre-releases, and an in-app updater with signed payloads (§3, §8). → #225, #226, #227

### Phase 2 — v1
- [ ] Phase 2 widgets (alerts, stream info, polls, OBS, goals, active viewers).
- [ ] Overlay widgets (§6): one open standard for every OBS overlay, isolated origin, runtime API, official Alert Box, Chat, Goals and info bar widgets; goals and stream info in the core. → #307–#313
- [ ] Overlay editor (§6, v25): full-screen editor per instance with live preview, drafts, preview-only tests and "Test live", `rect` fields with drag/resize handles. → #416
- [ ] App navigation (§6, v26): left rail with Panel, Alerts & overlays, Stream, Connections and Settings, section routes, dock/phone bottom bar, app-only Settings. → #443
- [ ] Full MCP server (section 7) + `docs/mcp.md`.
- [ ] Direct sources: Twitch (EventSub + Helix), Kick (Pusher chat + official API for actions), direct TikTok connector.
- [ ] Mobile view over LAN with token/QR.
- [ ] TTS, keyboard shortcuts and Stream Deck endpoints.
- [ ] Additional official themes and theming guide.
- [ ] Desktop architecture for testers (§3 Process model): headless core (#244), Tauri v2 desktop app with tray (#245), packaging both (#246), Windows code signing (#247), monorepo boundaries in CI (#248).
- [ ] Core on every platform: Linux/macOS/ARM builds and run as a service (#249).
- [ ] TikTok Go Live: Manual provider (LIVE Center → Producer) and Streamlabs web login.

### Phase 3 — Community and product (do not start without an explicit decision)
Theme/widget gallery, cloud relay for remote mods, built-in AI (summaries/translation/moderation), analytics.

---

## 10. Rules for Claude Code

- Work phase by phase; don't pull in features from future phases.
- Before implementing a source, read the current documentation (Streamer.bot, TikFinity, Kick, Twitch, YouTube): APIs change; don't rely on memory.
- Every unofficial API call lives in a file marked `// UNOFFICIAL:` with a link to its source.
- Widgets only use theme tokens; hardcoded colors are forbidden (add a lint rule).
- Everything configurable is defined with zod and exported as JSON Schema under `schemas/`.
- Rate-limit all chat sends (especially TikTok: account suspension risk).
- Respect the license split: no GPL/AGPL-derived code in the MIT packages (`widget-sdk`, `theme-kit`, `schemas`, `themes`). Any reused third-party code keeps its notices and is listed in `THIRD_PARTY_NOTICES.md`.
- **Monorepo boundaries (split-ready).** We keep one monorepo, but every package and app must be movable to its own repo without code changes:
  - Cross-package imports go through the package name and its public `exports` (`@hypedesk/x`), never through relative paths into another package or app. This includes tests: shared test helpers are exported, e.g. `@hypedesk/widget-sdk/testing`.
  - The **platform** packages (`widget-sdk`, `theme-kit`, `schemas`, `themes`, MIT) depend only on each other and on public npm packages. They never depend on the **product** (`apps/*`, `shared`, `ui`, AGPL).
  - Apps talk to each other only through the public contract (HTTP/WS API + schemas in `shared`). `apps/desktop` never imports `apps/core`.
  - Each package keeps its own `package.json` (name, license, version, `exports`), `LICENSE` and README, and builds and tests on its own.
  - CI enforces these rules (#248).
- Add SPDX license headers to every new file and `Signed-off-by` to every commit (DCO).
- Never commit tokens, `client_secret` or `.env`. Include `.env.example`.
- Small, descriptive commits.
- Everything in English: code, comments, docs, commit messages, issues, UI strings (through i18n).
- If a decision in this brief turns out to be unworkable, stop and propose an alternative before changing it.

**Visual reference:** dashboard mockup in the Claude project (artifact "HypeDesk — Dashboard mockup").
