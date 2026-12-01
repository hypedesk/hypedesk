# Phase 0 — Spike report

Findings from the Phase 0 spikes ([tracking issue #1](https://github.com/hypedesk/hypedesk/issues/1)). Each section records goal, setup, result and decision. Throwaway code lives under `spikes/`.

| Spike | Issue | Status | Decision |
|---|---|---|---|
| Grid: `react-grid-layout` vs `dockview` | #8 | Done (macOS + Windows OBS dock) | **dockview** (approved 2026-12-01; BRIEF v9) |
| Key libraries under Bun on Windows | #7 | Done | **Go for Bun**. Drizzle needs 1.0 (rc) for `node:sqlite` |
| `bun build --compile` to `.exe` | #9 | Done; clean-machine check pending | **Go**: ~110 MB exe, ~47 ms to listening, ~21 MB RSS idle |
| Minimal MCP server | #10 | Done (macOS) | **Go**: SDK web-standard transport on Hono + `Bun.serve`, stateless, Bearer token; pin Bun ≥ 1.4.5 |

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

How to run: see `spikes/mcp-minimal/README.md`.
