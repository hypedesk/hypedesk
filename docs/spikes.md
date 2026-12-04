# Phase 0 — Spike report

Findings from the Phase 0 spikes ([tracking issue #1](https://github.com/hypedesk/hypedesk/issues/1)). Each section records goal, setup, result and decision. Throwaway code lives under `spikes/`.

Phase 0 closed its report on 2026-12-01 (#14). Spikes that need a live stream stay open as follow-ups (see "Still open" below).

## Decisions for Phase 1

| Topic | Decision | Spike |
|---|---|---|
| Runtime | **Bun** (≥ 1.4.5). Every key library runs from source and inside `bun build --compile`; no Node fallback needed. Keep the core on `node:*` APIs; the Hono Node adapter also passes, so plan B stays cheap | #7, #9, #10 |
| Packaging | `bun build --compile` single binary: ~110 MB on Windows, ~47 ms to listening, ~21 MB idle. Unsigned → SmartScreen prompt until signing (Phase 3) | #9 |
| Dashboard layout | **dockview**, with contexts `desktop` / `dock` / `mobile` and HypeDesk's own layout JSON (BRIEF v9) | #8 |
| Database access | **Drizzle 1.0** (`drizzle-orm/node-sqlite`, rc today). If 1.0 isn't stable when Phase 1 starts: **Kysely** with a ~15-line `node:sqlite` adapter | #7 |
| HTTP / WS / MCP | Hono on `Bun.serve`. MCP as a stateless `/mcp` route with its own token | #7, #10 |
| Twitch, Kick, YouTube | **Streamer.bot** for chat and events, **including Kick chat** (BRIEF v10). Subscribe to explicit events only, never `*`. Send via `SendMessage` (requires WebSocket auth); reply/delete/timeout/ban via the generated **HypeDesk Bridge** action pack | #2, #3, #5 |
| Kick Pusher | Phase 2, as part of the direct Kick source | #5 |
| TikTok | **TikFinity** (`ws://127.0.0.1:21213`, no auth) as the default. **tiktok-live-connector** as the fallback and Phase 2 direct source: reads without a key; optional per-user Euler key; never ship a shared key | #4, #6 |
| Stream key → OBS | Three auto-detected targets: main output (`SetStreamServiceSettings`, with backup/restore), **Aitum Vertical** output (vendor `update_stream_server`/`update_stream_key`), or clipboard. The key comes from the Streamlabs TikTok API (works; session ends when the output stops) | #11, #12, #13 |
| Normalizers | Built and tested against **recorded** fixtures, not docs: Streamer.bot's documented schemas don't match its payloads | #2 |

## Brief changes from the report (approved and applied in BRIEF v11)

1. **§4 Unified event model:**
   - Add `recipient?: UnifiedUser` to `StreamEvent` (gift subs on Twitch and Kick) (#2).
   - Model YouTube gifted memberships (`membership` with `amount`, or a new `giftMembership`) (#2).
   - Add a bus event for **message deletion** that sets `ChatMessage.deleted` (Twitch `ChatMessageDeleted`, TikTok `imDelete`) (#2, #3, #4).
2. **§4 Sources, TikTok:**
   - Gifts are emitted only when a streak ends (`repeatEnd`).
   - Likes are aggregated.
   - Viewer joins stay out of the feed: they belong to the "Active viewers" widget (#63) (#4, #6).
3. **§3 Secrets:** the OS keychain also stores the Streamer.bot WebSocket password, the obs-websocket password, the optional Euler key and the Streamlabs token (#3, #6, #12).
4. **§5 Onboarding:** add steps to enable Streamer.bot WebSocket authentication and to import the HypeDesk Bridge action pack (one click: copy the string or download `.sb`) (#3).
5. **§8 / CI:** document that CodeQL `js/insufficient-password-hash` fires on the protocol-mandated SHA-256 challenge-responses (obs-websocket, Streamer.bot). Each instance is dismissed as a false positive with a justification and a code comment, never silenced globally (#12).

## Open questions for Phase 1

- Will Drizzle 1.0 be stable by then? If not, use Kysely (#7).
- What do Kick replies and `Kick.KicksGifted` look like (no documented schema), and what are the real Twitch/Kick sub, gift, cheer and raid payloads? To be recorded live (#92).
- How does dockview behave with touch on iPhone and with pop-out from an OBS dock (#88)?
- Timeout/ban through the action pack on a real second account (#92).
- Event timestamps: Kick chat has none (only Streamer.bot's), and the PC clock was 0.75 s off. Should the feed order by receive time, with platform time only for display?

## Still open (Phase 0 follow-ups)

| Issue | What | Blocked by |
|---|---|---|
| #92 | Real Streamer.bot events (subs, gifts, raids, Kicks, replies, moderation on a second account) | a live stream |
| #94 | TikFinity gift and subscribe payloads; why TikTok drops chatbot messages | a TikTok live with a gift |
| #88 | dockview on iPhone + pop-out from an OBS dock | an iPhone session |

## Spike index

| Spike | Issue | Status | Decision |
|---|---|---|---|
| Grid: `react-grid-layout` vs `dockview` | #8 | Done (macOS + Windows OBS dock) | **dockview** (approved 2026-12-01; BRIEF v9) |
| Key libraries under Bun on Windows | #7 | Done | **Go for Bun**. Drizzle needs 1.0 (rc) for `node:sqlite` |
| `bun build --compile` to `.exe` | #9 | Done; clean-machine check pending | **Go**: ~110 MB exe, ~47 ms to listening, ~21 MB RSS idle |
| Streamer.bot: receive chat and events | #2 | Done (chat real; other events synthetic, live capture pending) | **Go**: explicit subscriptions only; normalizers built on recorded fixtures |
| TikFinity: TikTok events | #4, #94 | Done (real LIVE recorded; gifts and chat sending still open, #94) | **Go** for the endpoint (`ws://127.0.0.1:21213`, no auth); TikTok shapes captured via the direct connector |
| Streamer.bot: send and moderate | #3 | Done (ban/timeout on a real target pending) | **Go**: `SendMessage` direct (auth required); reply/delete/timeout/ban via a generated action pack |
| Kick chat via Pusher vs Streamer.bot | #5 | Done | **Streamer.bot is as fast** (median Δ 5 ms, p95 48 ms). Approved: Kick chat via Streamer.bot in Phase 1, Pusher moved to Phase 2 (BRIEF v10) |
| Direct TikTok connector | #6 | Done (compared with TikFinity in a real LIVE, #94) | **Go** as fallback: no key needed to read; ~1 s lag; reconnect ≥2 s (DEVICE_BLOCKED); per-user Euler key only |
| Minimal MCP server | #10 | Done (macOS + Windows) | **Go**: SDK web-standard transport on Hono + `Bun.serve`, stateless, Bearer token; pin Bun ≥ 1.4.5 |
| OBS: set the main output stream key | #12 | Done | **Go**: `SetStreamServiceSettings` applies live (6 ms); back up and restore the full settings |
| TikTok stream key via Streamlabs | #11 | Done (real LIVE, Aitum Vertical) | **Go**: Streamlabs provider, opt-in; end on stream stop; Load-from-PC token (web login pending) |
| Aitum: update the TikTok output | #13 | Done | **Go**: Aitum Vertical vendor `update_stream_server`/`update_stream_key` (live in UI); Multistream has no key API → clipboard |

---

## Grid: react-grid-layout vs dockview (#8)

**Goal.** Choose the library for the modular dashboard: drag/resize, breakpoints (desktop, ~350 px OBS dock, < 500 px mobile), tabs/floating/pop-out, layout serialization, performance, bundle size, accessibility and maintenance.

**Setup.** `spikes/grid-comparison/`: the same four dummy widgets (high-volume chat, activity feed, viewer metrics, connection status) themed with the *Neutral* tokens, built three times — `react-grid-layout` 2.3.0, `dockview-react` 8.11.0 and a no-library baseline. A fake stream pushes 50–500 chat messages/s. `probe.mjs` drives headless Chrome (puppeteer-core): screenshots per width, real mouse drags in and out of edit mode, an FPS meter during drags, preset switching, floating and pop-out.

Versions tested: React 19.3.1, Vite 8.4.0, macOS, Chrome (headless). Docs read from the installed packages' READMEs and type definitions.

> Note: the `dockview` npm package is now the framework-agnostic core; React bindings live in **`dockview-react`**.

### Results

| Criterion | react-grid-layout 2.3.0 | dockview-react 8.11.0 |
|---|---|---|
| Layout model | Free 12-col grid, `{i,x,y,w,h}` per item — matches the brief's layout JSON as-is | Split tree of groups with tabs (`toJSON()` / `fromJSON()`); no x/y grid |
| Drag / resize | ✅ pointer events; handle selector; resize handles per side | ✅ drag tabs to split/stack; sashes between groups |
| Edit mode lock | ✅ `dragConfig.enabled` / `resizeConfig.enabled` — layout untouched when off | ✅ `disableDnd` blocks moves; ⚠️ sashes still resize and tab close `×` still shows — needs a custom tab component + `locked` groups |
| Breakpoints | ✅ native `Responsive`, per-breakpoint layouts | ❌ none built in; keeping one serialized layout per breakpoint and swapping with `fromJSON` works (tested, restores exactly) |
| Narrow OBS dock (350 px) | Single column, page scrolls; every widget gets fixed rows | Fills the dock, no scroll; **tabs stack widgets** (e.g. Chat + Activity), which is what a narrow dock needs |
| Tabs / floating / pop-out | ❌ none | ✅ tabs, floating groups, pop-out windows (opened a real window in Chrome) |
| Performance (500 msg/s, mid-drag) | 61 fps | 61 fps |
| Bundle (gzip, over baseline) | **+21 kB JS**, +0.6 kB CSS | +97 kB JS, +11 kB CSS (CSS ships every built-in theme; a `noStyle` build exists) |
| Accessibility | ❌ no ARIA roles or keyboard handling in the bundle | ✅ tablist roles, `aria-*`, keyboard handlers |
| Theming | Plain DOM — our tokens apply directly | `--dv-*` CSS variables; mapping the *Neutral* tokens took ~12 variables |
| Maintenance | MIT · ~5.8 M downloads/week · 22.5k stars · 21 open issues · v2 is a 2025 TS rewrite | MIT · ~1 M downloads/week (core) · 3.5k stars · 99 open issues · very active (commits this week) |

Screenshots (edit mode after a drag, OBS dock width, floating group):

| react-grid-layout | dockview |
|---|---|
| ![rgl desktop](spikes/grid/rgl-desktop-edit.png) | ![dockview desktop](spikes/grid/dockview-desktop-edit.png) |
| ![rgl dock](spikes/grid/rgl-dock.png) | ![dockview dock](spikes/grid/dockview-dock.png) |
| | ![dockview floating](spikes/grid/dockview-floating.png) |

### Findings that apply to either library

- **Width alone can't tell an OBS dock from a phone.** A ~350 px dock and a < 500 px phone overlap by width. The dashboard needs an explicit *context* (`desktop` / `dock` / `mobile`), e.g. from the URL the dock is configured with (`?view=dock`) or the LAN mobile entry point, with width only as a fallback.
- High-volume chat did not affect drag smoothness in either library; chat rendering cost is the widget's problem (virtualization is already in the stack).

### Recommendation

**dockview**, because HypeDesk's hardest surface is the narrow OBS dock: dockview fills it without scrolling and stacks widgets in tabs, offers floating and pop-out panels (chat on a second monitor), matches the OBS-like identity and has real keyboard/ARIA support. Bundle size is irrelevant for a local app.

What this changes in the brief (needs approval before Phase 1, per §10):

1. **§5 Layouts — layout JSON.** Replace the `{x, y, w, h}` grid items with a dockview-style tree per context. Proposed shape: `breakpoints.<context>` holds the dockview serialized grid, and widget instances (`widget` id + `settings`) are kept in a flat `widgets` map referenced by panel id, so the schema stays readable for AI/MCP.
2. **§5 Layouts — "12-column grid".** Becomes "docking layout with splits, tabs, floating and pop-out panels".
3. **Breakpoints → contexts** (`desktop`, `dock`, `mobile`) chosen explicitly, not by width only.

Fallback if dockview fails the OBS check below: `react-grid-layout`, which matches the current brief without changes.

### Windows check (OBS custom browser dock)

Windows 11, Bun 1.4.5: `bun install`, `bun run build` and `bunx vite preview` all worked with no Node installed. The developer added both prototypes as OBS **Custom Browser Docks** (CEF) at ~350 px and tested them:

- **dockview** works inside the OBS dock. HTML5 drag-and-drop in edit mode works, and keyboard navigation between tabs works. Editing felt more intuitive than in react-grid-layout, and dockview looked better.
- The FPS counter showed ~360 fps in the dock. It counts `requestAnimationFrame`, so it follows the monitor refresh rate; no drops were seen.
- Not checked yet: pop-out from inside a dock, and touch drag on the iPhone. These become Phase 1 checks and do not block the choice.

### Decision

**dockview**, approved by the developer on 2026-12-01. BRIEF.md v9 (§3, §5, §9) records the change. The layout JSON is HypeDesk's own tree of splits and tab groups per context, converted to and from dockview, rather than dockview's raw `toJSON()`, so the public schema does not depend on dockview versions. Contexts replace width breakpoints. Mobile touch and pop-out from a dock follow in #88.

How to run: see `spikes/grid-comparison/README.md`.

---

## Bun on Windows and `bun build --compile` (#7, #9)

**Goal.** #7 checks that every key library runs under Bun on Windows, both from source and inside a compiled binary, or decides to fall back to Node. #9 checks that the core can ship as a single `.exe`.

**Setup.** `spikes/bun-windows/`. `src/checks.ts` has one check per library, and `src/run.ts` runs them and prints OK / SKIP / FAIL. The same entry point was compiled with `bun build --compile` and run again. `src/hello.ts` is a Hono "hello world" (HTTP + WebSocket echo on `127.0.0.1:4848`) used for the packaging numbers.

Environment: Windows 11 Pro (x64), Bun 1.4.5 installed with `winget install Oven-sh.Bun`, **no Node installed**.

### Results (#7)

| Library | Version | `bun` from source | Compiled `.exe` | Notes |
|---|---|---|---|---|
| `node:sqlite` (`DatabaseSync`) | built in | ✅ | ✅ | File DB, WAL, 1000 inserts, `json_extract` |
| Drizzle, `node-sqlite` driver | **1.0.0-rc.6** | ✅ | ✅ | **0.45.4 (current `latest`) has no `node:sqlite` driver**; it first ships in 1.0 (`drizzle-orm/node-sqlite`) |
| Kysely + `SqliteDialect` over `node:sqlite` | 0.29.9 | ✅ | ✅ | No official driver; needs a ~15-line adapter (`reader` = `stmt.columns().length > 0`) |
| Hono on `Bun.serve` (`hono/bun` WS) | 4.13.23 | ✅ | ✅ | HTTP + WebSocket echo |
| Hono on `@hono/node-server` + `@hono/node-ws` | 2.1.11 / 1.3.2 | ✅ | ✅ | The Node adapter also runs under Bun, so the core can stay runtime-agnostic |
| `@streamerbot/client` | 2.0.2 | ✅ | ✅ | Connected to Streamer.bot 1.0.7 on `127.0.0.1:8080` (no auth); `getInfo()` answered |
| `pusher-js` → Kick Pusher app | 8.6.0 | ✅ | ✅ | Connected, got a `socket_id`. The old key `32cbd69e…` now returns 4001; the current key comes from [kick-appid](https://github.com/RealityRipple/kick-appid) (`// UNOFFICIAL:`). Prints a `url.parse()` deprecation warning |
| `tiktok-live-connector` | 2.5.0 | ✅ | ✅ | `fetchIsLive()` ran against TikTok. **Bug:** `new TikTokLiveConnection(user)` throws on 2.5.0; pass `{}` as options |

**Go/no-go: go for Bun.** Nothing needed a Node fallback.

Decisions this feeds into Phase 1:

1. **ORM: Drizzle 1.0** (rc today) with `drizzle-orm/node-sqlite`, so the same driver works on Bun and Node. If 1.0 is not stable when Phase 1 starts, use Kysely with the small adapter above. Brief §3 already allows either ("Drizzle if it supports the driver, otherwise Kysely").
2. **HTTP/WS:** Hono behind an adapter. Use `Bun.serve` in the shipped binary and `@hono/node-server` for the Node plan B. Both pass, so the "no `Bun.*` outside an adapter" rule costs nothing.
3. **Kick's Pusher key rotates.** It must be configurable, with a fetch-and-cache step, not hardcoded. Spike #5 owns this.

### Results (#9)

| Metric | Value |
|---|---|
| `hello.exe` size (Windows x64) | 110 MB (52 MB zipped). Bun embeds its runtime; the checks binary with every library is 112 MB |
| Process start → listening | ~47 ms (server ready ~3 ms after module start); first HTTP response ~3 ms |
| Idle memory | ~21 MB working set, ~76 MB private bytes |
| Compile time | ~0.25 s |
| Windows Defender | `MpCmdRun -Scan` on `hello.exe`: no threats |
| Cross-compile from Windows | ✅ `bun-linux-x64` (104 MB, ran in WSL Ubuntu and answered HTTP), ✅ `bun-darwin-arm64` (85 MB) and `bun-darwin-x64` (94 MB) built as Mach-O; not run on a Mac |

Notes:

- The size is the Bun runtime, not our code: 49 modules → 110 MB. That is fine for a desktop app and far smaller in RAM than Electron.
- **SmartScreen:** the binary is unsigned. A copy downloaded from GitHub Releases will get the "Windows protected your PC" prompt until it is signed or builds reputation. Code signing is already a Phase 3 item ("signed installer"); until then, the README should say how to get past it.

### Pending checks (developer)

- [x] `@streamerbot/client` connected to a running Streamer.bot 1.0.7, from `bun` and from the compiled `.exe`.
- [ ] `hello.exe` on a clean Windows machine without Bun, downloaded from the internet so SmartScreen applies. Not blocking: the binary embeds the runtime, and the Linux build ran in WSL with no Bun installed there.

How to run: see `spikes/bun-windows/README.md`.

---

## Streamer.bot: receive chat and events (#2)

**Goal.** Validate Streamer.bot as the Phase 1 source for Twitch, Kick and YouTube: connect with `@streamerbot/client`, receive chat and events, save fixtures, and map them to the unified event model.

**Setup.** `spikes/streamerbot/`, with Streamer.bot **1.0.7** on Windows, `@streamerbot/client` 2.0.2 and Bun 1.4.5. Docs read on 2026-12-01: [WebSocket guide](https://docs.streamer.bot/api/websocket/guide/events), [requests](https://docs.streamer.bot/api/websocket/requests), and the per-event pages under [events](https://docs.streamer.bot/api/websocket/events). The developer's instance had Twitch and Kick connected; YouTube was not connected.

- `record.ts` writes raw events to `recordings/` (gitignored) and prints delivery lag.
- `fixtures.ts` scrubs the recordings into `fixtures/recorded/`.
- `synthetic.ts` builds `fixtures/synthetic/` from the documented schemas.
- `normalize.ts` maps every fixture to the BRIEF §4 model and lists the gaps.

### Results

| What | Result |
|---|---|
| Connect + `GetInfo` / `GetBroadcaster` / `GetEvents` | ✅ `GetBroadcaster` reports `connected: [twitch, kick]` and the broadcaster/bot accounts; `GetEvents` lists 139 Twitch, 21 Kick and 31 YouTube event types |
| Twitch chat (real) | ✅ `messageId`, user id/login/name, color, badges with image URLs, `role` (1 viewer · 2 VIP · 3 mod · 4 broadcaster), sub tier/months, `meta.firstMessage`, `meta.createdAt`, `parts[]` |
| Kick chat (real) | ✅ `messageId`, user id/login/name, color, **badges** and avatar (`profilePicture`), `role`, `isSubscribed`, `parts[]`. **No platform timestamp**, and no `FirstMessage` field despite the docs |
| Third-party emotes | ✅ already resolved by Streamer.bot: `parts[]` items have `type: "emote"`, `source` (`Twitch`, `7TVGlobal`, …) and `imageUrl` |
| Mentions | ❌ no mention part on either platform: `@login` arrives inside a text part. Split it out ourselves |
| Twitch delivery lag | Streamer.bot → app 1–10 ms. Twitch `createdAt` → app measured ~1 s, but the PC clock was ~0.75 s fast (`w32tm` vs time.windows.com), so the real lag is ~250 ms |
| Kick delivery lag | Can't be measured from Streamer.bot alone (no platform timestamp). Spike #5 compares it against our own Pusher connection side by side |
| Follow / sub / resub / gift / cheer / raid / Kicks | ⚠️ **not recorded**: Streamer.bot's "Test Trigger" runs the action but **does not broadcast the event over the WebSocket**. Synthetic fixtures were built from the docs' schemas; real ones need a live stream |
| YouTube | ⚠️ not connected on this instance; synthetic fixtures only |
| Normalization | ✅ all 21 fixtures map to `ChatMessage` / `StreamEvent` (the gaps are listed below) |

### Findings that change the design

1. **Never subscribe to `*`.** It includes `Inputs.InputMouseClick`, the streamer's global mouse clicks, plus other non-streaming noise. In `@streamerbot/client`, `client.on('*', …)` *itself* subscribes to everything, because `on()` auto-subscribes to the events its listener names. This was confirmed with four parallel raw sockets: subscriptions are per connection and respected by the server. The source must subscribe to an explicit list per platform and read events through `onData` or specific `on('Twitch.ChatMessage')` listeners.
2. **The docs' schemas don't match real payloads.** Real Twitch emotes use `id/type/name/startIndex`, while the docs say `Type/Name/StartIndex`. Real Kick chat has `badges` and no `FirstMessage`, while the docs say the opposite. Normalizers must be built and tested against **recorded** fixtures, not the docs.
3. **"First message" has two meanings.** `meta.firstMessage` on Twitch is the platform's first-ever message in the channel, which is the right source for the first-time chatter badge. `Twitch.FirstWord` / `Kick.FirstWords` are Streamer.bot's first message *per session* and duplicate the chat message. Kick has no first-ever flag.
4. **Event ids for dedupe.** Many events have no native id (Twitch Follow and Raid; every Kick sub/follow event). The bus needs a synthetic key (platform + type + user + time bucket). Twitch gift bombs also arrive as N individual `GiftSub` events (`fromCommunitySubGift`); group them by `communityGiftId`.
5. **Kick.KicksGifted has no documented schema.** It must be recorded live before it can be mapped.

### Gaps against the unified model (BRIEF §4)

- `StreamEvent` has no slot for a gift **recipient** (Twitch GiftSub, Kick GiftSubscription). Add an optional `recipient?: UnifiedUser` (or `recipients`).
- No type for **YouTube gifted memberships**: map them to `membership` with `amount = count`, or add `giftMembership`.
- Kick sub events carry no tier.
- Follows, raids and Kick events carry users without badges or roles. That's fine for the feed; the chat already has them.
- `Twitch.RewardRedemption` (channel points) arrives with EventSub-style snake_case fields and has no `StreamEventType`. Channel-point redemptions are not in the Phase 1 feed, so the decision is deferred.

### Pending (live stream)

- [ ] Real Twitch follow / sub / resub / gift sub / gift bomb / cheer / raid and Kick follow / sub / gift / **KicksGifted**. Leave `bun run record` running during a stream, then run `bun run fixtures`. Tracked in #92.
- [ ] YouTube chat, Super Chat and membership, if YouTube is connected.
- [ ] A Twitch and a Kick **reply**, to confirm the `reply` shape.

How to run: see `spikes/streamerbot/README.md`.

---

## TikFinity: TikTok events (#4)

**Goal.** Validate TikFinity Desktop as the Phase 1 TikTok source: endpoint, protocol, events, sending chat, fixtures and mapping.

**Setup.** `spikes/tikfinity/`, with TikFinity Desktop (auto-updating, installed under `%LOCALAPPDATA%\Programs\tikfinity`) and Bun 1.4.5. The only official doc is [tikfinity.zerody.one/tiktok/dapi](https://tikfinity.zerody.one/tiktok/dapi), which confirms "a WebSocket endpoint … to receive all events of your TikTok livestream" but gives no URL or format; the [Streamer.bot TikFinity page](https://docs.streamer.bot/guide/integrations/tikfinity) is a stub. **Constraint:** the developer's TikTok account was banned from LIVE until 2026-12-03, and TikFinity can't connect to another user's live.

### Results

| What | Result |
|---|---|
| Endpoint | ✅ **`ws://127.0.0.1:21213/`**: found from the listening socket of `TikFinity.exe`. Plain HTTP answers `426 Upgrade Required` |
| Auth | None. Loopback only |
| On connect | `{"event":"state_update","state":{actions_toggle_state, sounds_toggle_state, tts_toggle_state, chatbot_toggle_state}}` and `{"event":"config","data":{"events":[…]}}`, the user's TikFinity event→action rules. Fixtures in `fixtures/tikfinity/` |
| TikTok events through TikFinity | They only flow while the developer is live. Pressing "Test" on a TikFinity action runs the action (an OBS scene) but **does not emit an event** on the WebSocket, the same as Streamer.bot's Test Trigger. ✅ Recorded in a real LIVE: see "During a live (#94)" below |
| Real TikTok payloads (workaround) | ✅ `tiktok-live-connector` 2.5.0 connected to a public live (~180 viewers) with **no login and no API key**. In 2 min: 19 chat, 9 gift, 70 like, 99 member (joins), 58 roomUser (viewer count), 2 follow, 1 share, 1 imDelete. Fixtures in `fixtures/tiktok-direct/` (scrubbed) |
| TikTok → app lag (direct) | ~1.1–2.0 s measured; minus the PC's ~0.75 s clock skew, **≈0.4–1.2 s** |
| Sending chat | The only documented path is Streamer.bot → TikFinity (`CPH.WebsocketBroadcastJson` with `action: "sendChatbotMessage"`, after enabling "Allow Streamer.bot to push messages to TikFinity"). No direct third-party send endpoint is documented. ⚠️ In a real LIVE, TikTok accepted the messages but did not show them (#94) |
| Normalization | ✅ chat → `ChatMessage`; gift → `tiktokGift`; like, follow, share → `StreamEvent`; roomUser → `ViewerStats`; member, imDelete, liveIntro → dropped (see gaps) |

### Findings that change the design

1. **TikTok gift combos.** Streakable gifts (`gift.type === 1`) arrive once per tick while the combo runs. Only `repeatEnd === 1` is final, with `repeatCount` as the total, so emit only then. Non-streakable gifts are final immediately. Diamonds = `gift.diamondCount × repeatCount`.
2. **Initial replay on connect.** The first fetch replays recent chat (messages up to ~65 s old arrived first). The source must drop or mark events older than the connect time, or they show up as new.
3. **Volume.** At ~180 viewers, likes (35/min) and joins (50/min) dwarf chat (10/min). Likes need aggregation in the feed, and joins stay out of the feed (an "active viewers" widget can use them later).
4. **`user.idStr` is often empty; use `user.id`.** `displayId` is the @handle; `nickname` is the display name. Roles come from `userIdentity` (`isModeratorOfAnchor`, `isSubscriberOfAnchor`, `isAnchor`) and are present only on chat.
5. **Euler Stream** (the connector's signing service): basic connect works without a key. `enableExtendedGiftInfo` (the gift catalog) fails with "requires a Business plan". This matters for #6, the direct-connector fallback.

### Gaps against the unified model

- TikTok badges have no readable label, only `sceneType` codes and an image. The ids need a mapping table, e.g. 6 = top gifter.
- Chat `content` has no emote fragments; TikTok emotes come as a separate `emote` event.
- `imDelete` (a message was removed) needs a delete event in the bus to set `ChatMessage.deleted`.
- `like` carries per-user `count` and room `total`; `StreamEvent.amount` holds `count`.

### During a live (#94)

On 2026-12-04 the developer streamed a real 14-minute TikTok LIVE (opened through #11). Both sources were recorded at the same time on the Windows PC: TikFinity with `bun run record`, the direct connector with `bun run record:direct`. `bun src/compare.ts` matches the two recordings by TikTok's `msgId`.

| What | TikFinity | Direct connector |
|---|---|---|
| Format | **Flat**: `{ event, data }`, with the user's fields at the top of `data` (`userId`, `uniqueId`, `nickname`, `profilePictureUrl`, `userBadges`, `isModerator`, `isSubscriber`, `followInfo`, `userDetails`) plus `msgId` and `createTime` (ms). Chat text is `comment`, with an `emotes` array; likes are `likeCount` + `totalLikeCount`; viewers are `roomUser.viewerCount` + `topViewers`. Each message also carries `tikfinityUserId` / `tikfinityUsername` | **Protobuf-shaped**: `data.user.{nickname, uniqueId, …}`, `content`, `common.msgId`, `common.createTime` |
| Counts | chat 7, like 14, member 70, roomUser 113, follow 1, **share 1**, `liveStatusChange` 1, `state_update` 3 | chat 7, like 14, member 70, roomUser 113, follow 1, **share 0**, `streamEnd` 1 |
| Same events? | ✅ every chat, like, follow and member matched by `msgId` (92 of 92) | |
| Arrival (TikFinity minus direct) | **chat 0.35–1.2 s earlier** (p50 −743 ms); like, member, follow within ±0.1 s | |
| TikTok `createTime` → received | p50 941 ms, p90 1276 ms | p50 941 ms, p90 1298 ms |
| Stream start/end | `liveStatusChange {isLive}` | `streamEnd` |
| Gifts, subscribe | ⏳ not recorded: the test account had no coins | (gifts recorded in #4 on a public live) |

**Sending chat** (Streamer.bot → TikFinity). A Streamer.bot action whose C# calls `CPH.WebsocketBroadcastJson` with `{ action: "sendChatbotMessage", args }` was run over Streamer.bot's WebSocket (`DoAction` with `args.message`).

- Streamer.bot broadcast it as a `General.Custom` event with the right payload.
- TikFinity's chatbot log listed all three messages as sent (✓).
- **None appeared in the TikTok chat, and neither source received them.** TikFinity's own test messages were sometimes flagged "accepted by TikTok, but not shown in chat".
- So the integration works up to TikTok, and TikTok accepts the messages but doesn't show them. The cause is unknown (an account limit, or TikTok filtering automated messages).

### Decisions for the TikFinity source (#32)

1. **Its own mapper, and a shared TikTok core.** The formats differ (flat vs. protobuf-shaped), so #32 maps TikFinity's flat fields directly. The TikTok rules stay shared with the Phase 2 direct source: gift streaks on `repeatEnd`, like aggregation, joins out of the feed.
2. **Deduplication is free.** Both sources carry the same TikTok `msgId`, so the unified id `tiktok:<msgId>` matches across sources and the bus can dedupe them when both run.
3. **TikFinity is not slower.** Its chat arrived earlier than the direct connector's, and other events arrived at the same time.
4. **Stream state:** map `liveStatusChange` to the live/offline status of the source.
5. **Scrub more on the TikFinity side.** It carries bios, follower counts, `secUid`, `signature`, `topViewers` and the developer's TikFinity UUID (all replaced in the fixtures; the self-check covers both folders).
6. **Sending chat to TikTok is unreliable.** Keep `sendMessage` for TikTok behind a capability with a visible warning, and don't promise it in the MVP until a send is seen in chat.

Fixtures: `fixtures/tikfinity/` (chat, like, follow, share, member, roomUser, liveStatusChange, state_update, config) and `fixtures/tiktok-direct/streamEnd.json`.

### Pending

- [ ] TikFinity gift (combo and non-combo) and subscribe payloads: they need a live where someone sends a gift.
- [ ] Why TikTok drops chat sent through TikFinity's chatbot (ask TikFinity support, or try another account).

How to run: see `spikes/tikfinity/README.md`.

---

## Streamer.bot: send and moderate (#3)

**Goal.** Find out what HypeDesk can do through Streamer.bot with direct WebSocket requests, and what needs an imported action. Then build and document an importable action pack.

**Setup.** `spikes/streamerbot-actions/`, Streamer.bot 1.0.7 with Twitch and Kick connected, `@streamerbot/client` 2.0.2. Docs read on 2026-12-01: [requests](https://docs.streamer.bot/api/websocket/requests), [authentication](https://docs.streamer.bot/api/websocket/guide/authentication), [C# methods](https://docs.streamer.bot/api/csharp/methods), [sub-actions](https://docs.streamer.bot/api/sub-actions), [import/export](https://docs.streamer.bot/guide/core/import-export). The developer has no second account, so moderation was tested on the broadcaster's own messages and account.

### Results

| Action | Twitch | Kick | YouTube | How |
|---|---|---|---|---|
| Send message | ✅ echo in chat ~100 ms | ✅ echo ~55 ms | — (not connected) | **Direct request** `SendMessage`. **Requires WebSocket Authentication** (without it: `"Authentication required"`) |
| Reply to a message | ✅ ~300 ms | ✅ ~380 ms | — | **Imported action** (`TwitchReplyToMessage` / `KickReplyToMessage`); no WebSocket request exists |
| Delete a message | ✅ (own message) | ✅ (own message) | ❌ no CPH method or sub-action found | **Imported action** (`TwitchDeleteChatMessage` / `KickDeleteChatMessage`). Twitch also emits `Twitch.ChatMessageDeleted`; Kick emits nothing |
| Timeout | ⚠️ path works; self-timeout refused as expected | ⚠️ same | `YouTubeTimeoutUserByName` (untested) | **Imported action** (`TwitchTimeoutUser` / `KickTimeoutUser`) |
| Ban / unban | ⚠️ untested on a real target (no second account) | ⚠️ same | ban only, no unban | **Imported action** (`*BanUser` / `*UnbanUser`) |

The CPH calls return only `true`/`false`. A refused timeout comes back as `ok: false` with no reason, so the UI can only say "the platform refused".

### The action pack

- `action/HypeDeskBridge.cs` holds one `Execute C# Code` sub-action. It reads `hd_op`, `hd_platform`, `hd_user`, `hd_messageId`, `hd_replyId`, `hd_duration`, `hd_reason`, `hd_bot` and `hd_id` from `DoAction` args (`CPH.TryGetArg`), calls the matching CPH method, and broadcasts `{"hypedesk":"result","id",…,"ok","error"}` back through `CPH.WebsocketBroadcastJson`. Clients receive it as a `General.Custom` event, which gives a request/response pattern on top of the fire-and-forget `DoAction`.
- **Export format, verified against a real 1.0.7 export:** `base64("SBAE" + gzip(JSON))`. The C# sub-action is `type: 99999` and stores the **C# source** base64-encoded in `byteCode`. `src/pack.ts` generates the import string from the `.cs` with fixed ids, so re-importing overwrites the action. The developer imported the generated file, it compiled, and reply/delete passed again.
- So HypeDesk can **ship and update its Streamer.bot action pack from source**: the onboarding offers "Copy import string" or "Download .sb", and the app checks that the action exists with `GetActions`.
- YouTube methods were left out on purpose. An untested CPH call that fails to compile breaks the whole action, and YouTube was not connected.

### Findings that change the design

1. **Authentication is mandatory for sending.** Onboarding must walk the user through enabling WebSocket Authentication and storing the password in the OS keychain (BRIEF §3).
2. **`@streamerbot/client`'s `connect()` resolves before Hello/Authenticate finish.** The first request fails with "Authentication required". Wait for `client.ready` before sending. This race showed up on Twitch only because Twitch was the first request.
3. **Capabilities per source** (BRIEF §4 `Capabilities`):
   - Streamer.bot without the pack: `sendMessage` only.
   - With the pack: `sendMessage`, `deleteMessage`, `timeout`, `ban` on Twitch and Kick.
   - YouTube: `sendMessage`, plus `timeout`/`ban` if the pack gains YouTube support later.
4. Rate-limit sends in the core (BRIEF §10). Streamer.bot doesn't throttle WebSocket `SendMessage`.

### Pending

- [ ] Timeout, ban and unban on a real second account (no alt account available). Folded into #92, the live session.
- [ ] YouTube send/moderate once YouTube is connected.

How to run: see `spikes/streamerbot-actions/README.md`.

---

## Kick chat via Pusher vs Streamer.bot (#5)

**Goal.** BRIEF §4 plans our own Pusher client for Kick chat, on the assumption that Streamer.bot receives Kick through webhooks and chat can arrive late. Validate the Pusher client and measure it against Streamer.bot.

**Setup.** `spikes/kick-pusher/`. `kick-pusher.ts` is a plain-WebSocket Pusher protocol 7 client marked `// UNOFFICIAL:`. `compare.ts` listens on Pusher and on Streamer.bot 1.0.7 at the same time and matches messages by Kick message id. Sources: the [Pusher WebSocket protocol](https://pusher.com/docs/channels/library_auth_reference/pusher-websockets-protocol/), the app key from [kick-appid](https://github.com/RealityRipple/kick-appid), and the chatroom id from the unofficial `https://kick.com/api/v2/channels/<slug>`.

### Results

| What | Result |
|---|---|
| App key / cluster | `34bf7a0ff419a2a775b9` / `us2` (2026-12-01). **It rotates**: the previously known key now returns 4001. Resolved at runtime from kick-appid (scraped from kick.com every 3 h), with a hardcoded fallback |
| Chatroom id | `GET kick.com/api/v2/channels/<slug>` → `chatroom.id` in 360–930 ms. No Cloudflare challenge from this PC with Bun's default `fetch` |
| Channels | Subscribed to `chatrooms.<chatroomId>.v2`, `chatroom_<id>`, `channel.<channelId>`, `channel_<id>`. Chat arrived only on **`chatrooms.<id>.v2`** as `App\Events\ChatMessageEvent` |
| Payload | `id` (= Streamer.bot `messageId`), `content`, `type`, `created_at` (**second precision**), `sender {id, username, slug, identity {color, badges[], badges_v2[] with image_url}}`, `metadata.message_ref` (sender's client timestamp in ms, only for messages typed on kick.com) |
| Emotes | Inline in `content` as `[emote:<id>:<name>]`; we must parse them (Streamer.bot hands them over as `parts` already) |
| **Latency, 60 messages sent through Streamer.bot** | Streamer.bot − Pusher arrival: **median 5 ms, p95 48 ms**, range −98…61 ms. Pusher was first in 31/59 |
| **Latency, typed on kick.com** (n=4, end-to-end from `message_ref`) | sent → Pusher **640–720 ms**; sent → Streamer.bot **670–690 ms** |
| Reconnect | A forced close (code 4200) reconnected and resubscribed in ~1 s. **The 1 message sent during the gap was lost** on Pusher (Streamer.bot had it): Pusher does not replay |
| Not tested | A reply (the developer couldn't send one). Pusher subscription/gift/ban events on the `channel.*` channels: nothing happened on an offline channel |

### Conclusion: the premise didn't hold

With Streamer.bot 1.0.7, **Kick chat through Streamer.bot is as fast as our own Pusher connection**: a few ms apart, sometimes faster. Streamer.bot evidently reads Kick chat over a live socket and not over late webhooks. A second Kick chat path in Phase 1 would add an unofficial dependency (a rotating key, an unofficial channel lookup, manual emote parsing, gap loss on reconnect) for no latency gain.

**Decision (approved 2026-12-01, BRIEF v10):** change the BRIEF §4 source matrix for Kick, Phase 1, from "Streamer.bot for events + our own Pusher WebSocket for chat" to **"Streamer.bot for chat and events"**. Move the Pusher client to Phase 2 as part of the direct Kick source for users without Streamer.bot, keeping the adapter code from this spike. The bus's Kick dedupe by native id stays valid, because the Pusher `id` equals Streamer.bot's `messageId`.

How to run: see `spikes/kick-pusher/README.md`.

---

## Direct TikTok connector (#6)

**Goal.** Validate `tiktok-live-connector` as the fallback for users without TikFinity and as the base of the Phase 2 direct TikTok source: coverage, API key requirements, limits, failure modes, stability.

**Setup.** `spikes/tiktok-direct/` (soak test) and `spikes/tikfinity/` (spike #4: recorder, fixtures, normalizer for this connector's shapes). `tiktok-live-connector` 2.5.0 on Bun 1.4.5 / Windows. A public live of ~180 viewers was used, because the developer's account can't go live until 2026-12-03. Docs read on 2026-12-01: the [README](https://github.com/zerodytrash/TikTok-Live-Connector) and Euler Stream's [pricing](https://www.eulerstream.com/pricing) and [terms](https://www.eulerstream.com/terms) (updated 2026-09-02).

### Results

| What | Result |
|---|---|
| Connect without login or API key | ✅ Signing goes through Euler Stream's free community limits. The README gives no numbers for keyless use |
| Coverage | ✅ chat, gift, like, follow, share, member (join), roomUser (viewer count), imDelete, liveIntro (spike #4). Same event set TikFinity advertises |
| 10-minute soak | ✅ 1,229 events. Per minute: ~50 joins, ~30 viewer-count updates, 3–51 likes, 1–15 chats, 0–8 gifts |
| Lag (TikTok `createTime` → us) | median 1.70 s, p95 2.34 s, including the PC's ~0.75 s clock skew → **≈1.0 s median, ≈1.6 s p95** |
| Connect time | 3.9–4.0 s (room lookup + Euler signing + WebSocket) |
| Forced reconnect | **First retry after 1 s failed with `DEVICE_BLOCKED`** (TikTok anti-bot). The retry 2 s later worked. Total gap ~11 s |
| Replay after reconnect | 24 already-seen `msgId`s were replayed and 6 stale events from before the connection arrived → **dedupe by `common.msgId` and drop events older than the connect time** |
| `enableExtendedGiftInfo` (gift catalog) | ❌ "requires a Business plan" (Euler) |
| Failure modes | offline → `UserOfflineError`; nonexistent or invalid handle → `InvalidResponseCompositeError` ("Failed to retrieve Room ID from all sources"); anti-bot → `Error … DEVICE_BLOCKED`; paid route → `SignatureMissingTokensError` / `PremiumFeatureError` |
| Sending chat | Not testable: it needs an API key with "Premium Webcast Routes" (paid add-on on the Business plan) **and** an authenticated TikTok session (cookies) |
| Comparison with TikFinity | ✅ same events by `msgId`; TikFinity's chat arrived 0.35–1.2 s earlier, other events within ±0.1 s; `share` only via TikFinity, `streamEnd` only via the connector (#94) |

### Euler Stream: keys, limits, terms

- **Free key ($0):** 1.5K requests/day, 100 distinct rooms/day, 25 concurrent WebSockets; "Business TikTok Routes" are not included. Paid plans start at $50/month (10K requests/day, 1K rooms/day). Gift catalog and sending chat are paid add-ons (+$50/month). Euler can change limits "at any time, without notice" (terms 8.1).
- Pass the key with the `signApiKey` option, or `SignConfig.apiKey`, before the first connection.
- **Terms 7.3:** an open-source client is allowed "provided that each user … supplies and uses their own API credentials". **Shipping a shared key or relaying it is prohibited** (7.2, 7.5). HypeDesk must therefore let each user paste their own optional key (stored in the OS keychain) and never bundle one.

### License

`tiktok-live-connector` is **AGPL-3.0 with additional permissions** (§18–21 of its LICENSE). Integration into client apps is allowed without adopting the AGPL. That exception is revoked for closed-source or SaaS relays (§19), which then fall under plain AGPL. HypeDesk's core is AGPL-3.0, so it is compatible. It must never be imported from the MIT packages, and a future cloud relay (Phase 3) would have to stay AGPL and open.

### Decision

**Go as the fallback / Phase 2 direct source**, with these rules for the adapter:

- Reconnect with backoff starting at ≥2 s, because an immediate retry hits `DEVICE_BLOCKED`.
- Dedupe by `msgId`.
- Drop the initial replay.
- Treat gift streaks as described in spike #4.
- Optional per-user Euler key.
- No gift catalog or chat sending on the free tier: the capability flags say so.

TikFinity remains the Phase 1 default.

How to run: see `spikes/tiktok-direct/README.md`.

---

## Minimal MCP server (#10)

**Goal.** Validate `@modelcontextprotocol/sdk` under Bun with the two transports the brief asks for (streamable HTTP on `127.0.0.1` with a token, and stdio), and connect it from Claude.

**Setup.** `spikes/mcp-minimal/`. `src/server.ts` registers one tool, `get_connection_status` (stub data, zod `outputSchema`, `readOnlyHint`), and serves it two ways:

- **HTTP:** Hono route `/mcp` on `Bun.serve`, `127.0.0.1:4848`. Each request gets a fresh `McpServer` + `WebStandardStreamableHTTPServerTransport` (stateless, JSON responses). `Authorization: Bearer <token>` compared in constant time; the SDK's DNS-rebinding protection allows only `127.0.0.1:4848` / `localhost:4848` as `Host`.
- **stdio:** `--stdio` flag; logs go to stderr only.

`src/check.ts` drives it with the official SDK client. Then Claude Code connected with `claude -p --mcp-config <file> --strict-mcp-config` (no change to the user's global config). Versions: SDK 1.32.2, Hono 4.13.23, zod 4.6.7, macOS 27.2.1 (arm64).

### Results

| Check | Result |
|---|---|
| SDK client over HTTP: initialize → list tools → call tool | ✅ 22–26 ms round trip |
| No token / wrong token | ✅ `401` + `WWW-Authenticate: Bearer` |
| Valid token, foreign `Host` header (DNS rebinding) | ✅ `403` from the SDK |
| Reachable on the LAN IP | ✅ not reachable (bound to `127.0.0.1`) |
| SDK client over stdio (`bun src/server.ts --stdio`) | ✅ ~50 ms incl. spawn |
| SDK client over stdio (compiled binary) | ✅ ~40 ms warm, ~0.7 s first launch |
| **Claude Code** over HTTP and over stdio (compiled binary) | ✅ called the tool and listed the three sources |
| `tsc --strict` | ✅ |

Client config used (Claude Code `--mcp-config`; Claude Desktop uses the same `mcpServers` shape for stdio):

```json
{ "mcpServers": {
  "hypedesk":       { "type": "http",  "url": "http://127.0.0.1:4848/mcp", "headers": { "Authorization": "Bearer <token>" } },
  "hypedesk-stdio": { "type": "stdio", "command": "/path/to/hypedesk", "args": ["--stdio"] }
} }
```

### Findings

- **The SDK fits our stack with no adapter.** `WebStandardStreamableHTTPServerTransport` takes a web `Request` and returns a `Response`, so it plugs straight into a Hono route on Bun or Node. The Express-based transport isn't needed.
- **Stateless mode is enough for Phase 2.** Every tool in brief §7 is request/response. Sessions and SSE are only needed for server-initiated notifications (e.g. pushing "layout changed"); revisit then.
- **Bun 1.4.0 compiled binaries are SIGKILL'd on macOS 27** (exit 137, invalid ad-hoc signature — even hello world). Upstream: [oven-sh/bun#39764](https://github.com/oven-sh/bun/issues/39764), fixed. **Bun 1.4.5 produces valid signatures**; `codesign --force --sign -` also works around it. Windows (#9) used 1.4.5 and wasn't affected.
- macOS arm64 binary: 62 MB (Windows x64 was ~110 MB).

### Decisions for Phase 1/2

1. MCP lives in the core as a Hono route (`/mcp`) on the same local server, stateless, with its own token (separate from the LAN/mobile token).
2. Pin **Bun ≥ 1.4.5** (`packageManager` / CI `setup-bun`), and add a `codesign -v` step to the macOS release build.
3. Tools declare `outputSchema` + `structuredContent` (zod → JSON Schema), which gives the AI typed results for free.

### Not verified

- [ ] Claude Desktop (not installed on the test machine); the config shape is the same as above.

**Windows check (2026-12-01).** `src/check.ts` on Windows 11 / Bun 1.4.5 passed all six checks from source and as a compiled `hypedesk-mcp.exe`: HTTP list+call (23–44 ms), 401 without/with a wrong token, foreign `Host` rejected (403), not reachable on the LAN IP, stdio (~130–150 ms including spawn).

How to run: see `spikes/mcp-minimal/README.md`.

---

## TikTok stream key via Streamlabs (#11)

**Goal.** Open a TikTok LIVE session through the Streamlabs TikTok integration, get the RTMP URL + key, push them to OBS, and end the session cleanly. The code is clean-room: no code from *StreamLabsTikTokStreamKeyGenerator*.

**Setup.** `spikes/streamlabs-tiktok/`, marked `// UNOFFICIAL:`. The request shapes come from reading [Streamlabs Desktop](https://github.com/streamlabs/desktop) (GPL-3.0): `app/services/platforms/tiktok.ts` and `tiktok/api.ts`. Tested on 2026-12-04 on Windows 11 with OBS 33.0.3 and Aitum Vertical, in a real 14-minute LIVE.

### Endpoints (unofficial)

All requests go to `https://streamlabs.com/api/v5/slobs/tiktok` with `Authorization: Bearer <Streamlabs API token>`.

| Request | Result |
|---|---|
| `GET /info` | ✅ `reason: 1` (approved), `can_be_live: true`, `application_status`, `user`, `audience_controls_info` (`0` Everyone, `1` Adult only). `reason` values: `-1` relog, `0` not approved, `1` approved, `2` approved (OBS) |
| `GET /info?category=<text>` | ✅ `categories[]` with `{ full_name, game_mask_id }`. Only games: there is no "Just Chatting", so an empty `category` means *Other* |
| `POST /stream/start` (multipart: `title`, `device_platform`, `category`, optional `audience_type`) | ✅ **861 ms**. Reply: `id, rtmp, key, chat_url, broadcast_id, channel_name, platform_id, region, chat_id, stream_title, game_id, game_name`. Server `rtmps://push-rtmp-…tiktokcdn.com:443/game/`; the key is **new for each session** (162 chars this time, 226 in the previous Aitum value). `422` means the account is banned from LIVE |
| `POST /stream/<id>/end` | ✅ `{"success":true}` |

### Token sources

| Source | Result |
|---|---|
| **Load from PC** | ✅ Streamlabs Desktop keeps the token in its Electron localStorage (`%APPDATA%\slobs-client\Local Storage\leveldb`), under the key `PersistentStatefulService-UserService`, as `auth.apiToken`. A raw scan of the LevelDB files found it in the `.log` file (25 chars). Values in compacted `.ldb` tables can be Snappy-compressed: production code should read LevelDB properly |
| **Log in from web** | Not tested. Streamlabs Desktop uses a PKCE login at `streamlabs.com/slobs/login?…&tiktok&origin=slobs` |

### End to end

1. `golive` → `/info` (approved) → `/stream/start` → server + key pushed to the **Aitum Vertical "TikTok" output** (vendor requests, #13).
2. The developer started the vertical stream. TikTok showed the LIVE, and both TikFinity and the direct connector received its events (#94).
3. Stopping the vertical stream was detected by polling the vendor request `status` every 3 s. That **ended the session by itself** (`success: true`) and **restored the original Aitum server + key**.
4. The token and the key were only ever printed masked.

### Decisions for the Go Live module

1. **Go.** The Streamlabs provider works with the developer's approved account. Keep it opt-in and behind `StreamKeyProvider`, with the "unofficial API" warning (BRIEF §4).
2. **End the session when the target output stops streaming**, and keep a manual "End TikTok LIVE" action as well. Persist the session `id` so a crash can still end it.
3. **Restore the target's previous server + key on end**, as #12 and #13 already decided.
4. **Category picker:** search with `/info?category=` and offer *Other* (empty) as the default for non-game streams.
5. **Token:** "Load from PC" needs a real LevelDB reader (Snappy) in the core. "Log in from web" (PKCE) is still to be designed in Phase 2.
6. `chat_url` and `chat_id` come back from `start`. Whether they allow reading or sending TikTok chat is not explored: it may matter, because TikTok accepted the messages sent through TikFinity but did not show them in chat (#94).

How to run: see `spikes/streamlabs-tiktok/README.md`.

---

## OBS: set the main output's stream key (#12)

**Goal.** Once the Go Live module has a TikTok RTMP URL + key, push it into OBS's main output through obs-websocket, without restarting OBS and without ever logging the key.

**Setup.** `spikes/obs-stream-key/`. `src/obs.ts` is a ~70-line obs-websocket v5 client (plain WebSocket + `node:crypto`, auth = `base64(sha256(base64(sha256(password + salt)) + challenge))`), written from the [protocol docs](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md). Tested against OBS **33.0.3**, obs-websocket **5.7.6** and rpc 1 on Windows 11.

### Results

| What | Result |
|---|---|
| Connect + Identify with password | ✅ |
| `GetStreamServiceSettings` | ✅ The developer's main output is `rtmp_common` / **Twitch** (`server: auto`, plus `bwtest`, `protocol`, `multitrack_video_*` and other fields). TikTok therefore goes through Aitum Multistream (#13), not the main output |
| `SetStreamServiceSettings` → `rtmp_custom {server, key}` | ✅ Applied in **6 ms**, read back identical, **no OBS restart** |
| Restore the original | ✅ Setting back the original type + full settings object gave an identical read-back |
| Key hygiene | The key is only printed masked (`live…(44 chars)`); test keys are random |
| Start/stop streaming | Not done. Against a fake server OBS raises a modal "Failed to connect" dialog. `StartStream`/`StopStream`/`GetStreamStatus` are available, and the script refuses to touch settings while `outputActive` |

### Decisions for the Go Live module

1. **Back up the full `streamServiceSettings` object before overwriting it, and offer "restore previous"**. Switching `rtmp_common` (Twitch) to `rtmp_custom` drops the service-specific fields, so a naive swap loses the user's Twitch setup.
2. **Refuse while streaming** (`GetStreamStatus.outputActive`), or ask first.
3. No library is needed: the obs-websocket client is small enough to own in the core (`node:*` only), which also covers #13's `CallVendorRequest`.

How to run: see `spikes/obs-stream-key/README.md`.

---

## Aitum: update the TikTok output programmatically (#13)

**Goal.** The developer streams TikTok through an Aitum output. Find out whether HypeDesk can set that output's server and key; otherwise fall back to the clipboard.

**Setup.** `spikes/obs-stream-key/src/aitum-vertical.ts`, which reuses the obs-websocket client from #12. Aitum Vertical **1.6.4** and Aitum Multistream ran on OBS 33.0.3. Source read: [obs-vertical-canvas `vertical-canvas.cpp`](https://github.com/Aitum/obs-vertical-canvas) and [obs-aitum-multistream `multistream.cpp`](https://github.com/Aitum/obs-aitum-multistream). The README documents no WebSocket API.

### Where TikTok lives

On this PC, TikTok is **not** an Aitum *Multistream* output: that plugin only has Kick. TikTok is a `stream_outputs` entry of the **Aitum Vertical** canvas (1080×1920, output #0 "TikTok", `rtmps://push-rtmp-…tiktokcdn.com:443/game`, 226-char key) in `%APPDATA%\obs-studio\plugin_config\vertical-canvas\config.json`.

### Results

| What | Result |
|---|---|
| Vendor | ✅ `aitum-vertical-canvas` via `CallVendorRequest` (`aitum-vertical` and `vertical-canvas` → 600 "No vendor was found") |
| Requests | `version`, `status`, `get_scenes`, `switch_scene`, `current_scene`, `start/stop/toggle_streaming`, recording, backtrack and virtual-camera requests, `add_chapter`, **`update_stream_server`**, **`update_stream_key`** |
| `update_stream_server` / `update_stream_key` `{stream_server\|stream_key, width, height, index}` | ✅ `{"success":true}` in under 1 ms. **The developer saw the test server and key in Aitum Vertical's settings immediately**, with no restart |
| Selecting the output | By **`index`** in `stream_outputs` (not by name); the canvas is selected by `width`/`height` (0 = any) |
| Error cases | empty key → `{"success":false,"error":"'stream_key' not set"}`; no matching canvas → `{"success":false}` with no reason |
| Reading current values | ❌ No vendor request. The only source is `config.json`, which Aitum writes on OBS exit or when its settings dialog is confirmed. The in-memory value can differ until then |
| Persistence | Updates are in memory; the file on disk kept its 14:28 timestamp. They persist only when Aitum next saves |
| Restore | ✅ Original server/key set back from `config.json` values |
| Start/stop | `start_streaming` / `stop_streaming` / `status` exist on the vendor (not exercised: a fake server would fail loudly) |
| Aitum **Multistream** | Vendor `aitum-multistream` has only `version`, `get_outputs`, `start_output`, `stop_output` (by `name`), with **no server/key requests**. Its outputs can only be edited by the user (or by editing `config.json` while OBS is closed) |

### Decisions for the Go Live module

1. **Three OBS targets, auto-detected:**
   - main output: `SetStreamServiceSettings`, #12;
   - **Aitum Vertical output:** `update_stream_server` + `update_stream_key`, choosing the output index from `config.json` by name;
   - **clipboard + copyable panel** for everything else, including Aitum Multistream outputs.
2. Resolve the Aitum Vertical output index by reading `config.json` (match `name` ~ /tiktok/i, let the user pick otherwise). Because the file can be stale, set **both** server and key on every session instead of diffing.
3. Optionally start the vertical stream with `start_streaming` and stop it with `stop_streaming`, guarded by `status.streaming`.
4. The clipboard fallback stays mandatory. The vendor API is undocumented and versioned only by the plugin (1.6.4 here), so detect it with `version` and fall back if a request returns 600 or 602.

How to run: see `spikes/obs-stream-key/README.md`.
