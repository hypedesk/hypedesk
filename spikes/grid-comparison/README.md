# Spike #8 — react-grid-layout vs dockview

Throwaway prototype. Findings: [`docs/spikes.md`](../../docs/spikes.md#grid-react-grid-layout-vs-dockview-8).

```sh
bun install
bun run dev            # open http://localhost:5173 and pick a library
# ?rate=500 changes the fake chat rate (messages/s)
```

Toolbar: `desktop` / `dock` (350 px) / `mobile` (420 px) widths, `edit layout`, `json` (serialized layout), and for dockview `float active` / `pop out active`.

## Testing inside an OBS dock (Windows)

1. `bun run build && bunx vite preview --port 4173 --host`
2. OBS → Docks → Custom Browser Docks → add `http://localhost:4173/dockview.html` and `http://localhost:4173/rgl.html`.
3. In each dock: toggle `edit layout`, drag a tab/header, resize, `float active`, `pop out active`; watch the fps counter.

## Headless probe

```sh
bun run build && bunx vite preview --port 4173 &
CHROME="/path/to/chrome" node probe.mjs ./out
```
