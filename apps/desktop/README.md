# HypeDesk desktop app

A thin [Tauri v2](https://v2.tauri.app/) client of the core (BRIEF §3 "Process model", #245). It
never owns the core: it attaches to one already answering `GET /api/health` on `HYPEDESK_PORT`
(default 4848), or starts `hypedesk-core` from its own folder **detached** (the core never opens a window; `--no-window` is a no-op kept for older cores). The
window shows the dashboard from `http://127.0.0.1:<port>/`. Closing it hides it to the tray; Quit in
the tray asks whether to also stop the server (`POST /api/shutdown`).

- `src/main.rs`: everything native (attach or launch, tray, single instance, autostart).
- The main window stays on the dashboard (`http://127.0.0.1:<port>`) and the app's own pages;
  other links open in the system browser.
- `ui/index.html`: the app's own pages: start/error screen, the quit dialog and the tray notice.
  Only these local pages get IPC; the dashboard is a remote page and gets none.
- The app's own settings (remembered quit choice, notice shown) live in `<dataDir>/desktop.json`.
- Tray → **When quitting**: Ask every time / Shut down the server / Keep the server running. It
  changes the same remembered choice as the Quit dialog's "Remember my choice".
- Global shortcuts (#232): every 3 s the app posts what it could register to
  `POST /api/global-shortcuts/sync` and gets the combinations the core wants. A key press posts
  `/api/global-shortcuts/<action>`. The core owns the actions, so a new one needs no change here.
- Every string is in English and Spanish (`EN` and `ES` in `src/main.rs`; the pages get them from
  the `strings` command). The language is the OS one: `LC_ALL`, `LC_MESSAGES` or `LANG` when set,
  otherwise the Windows display language or the macOS preferred language. Try the other one with
  `LANG=es cargo run`.

Built with Cargo only: no Tauri CLI, bundler or updater. Packaging is Inno Setup (#246).

```sh
cd apps/desktop
cargo test
cargo run            # attaches to a core on the port, or starts hypedesk-core next to the binary
HYPEDESK_CORE=../core/dist/hypedesk cargo run   # or starts this core instead
cargo run -- --minimized   # what autostart runs: no window, only the tray
```

Linux needs the WebKitGTK headers (`libwebkit2gtk-4.1-dev libayatana-appindicator3-dev
librsvg2-dev`).

The version in `Cargo.toml` must match `apps/core/package.json` (a test checks it): the app offers
to restart a core whose version differs. After changing it, run `cargo update -p hypedesk` so
`Cargo.lock` follows.
