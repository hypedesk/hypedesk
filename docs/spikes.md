# Phase 0 — Spike report

Findings from the Phase 0 spikes ([tracking issue #1](https://github.com/hypedesk/hypedesk/issues/1)). Each section records goal, setup, result and decision. Throwaway code lives under `spikes/`.

| Spike | Issue | Status | Decision |
|---|---|---|---|
| Grid: `react-grid-layout` vs `dockview` | #8 | Done on macOS; OBS dock check pending on Windows | **dockview** (proposed; changes the layout schema in brief §5) |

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

### Still to verify (Windows session)

- [ ] Run both prototypes inside an **OBS custom browser dock** (CEF): HTML5 drag-and-drop in dockview (it doesn't use pointer events like RGL), pop-out behavior (`window.open` from a dock), focus/keyboard, and FPS.
- [ ] Same check on the phone (Safari on iPhone) for touch drag.

How to run: see `spikes/grid-comparison/README.md`.
