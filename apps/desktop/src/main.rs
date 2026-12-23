// SPDX-License-Identifier: AGPL-3.0-only
// HypeDesk desktop app (#245, BRIEF §3 "Process model"): one more client of the core, never its
// owner. It attaches to a running core or starts `hypedesk-core` detached, shows the dashboard in
// a system WebView, and owns the tray. It talks to the core only over HTTP.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::BTreeMap;
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use std::{env, fs, thread};

use serde_json::{Value, json};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const START_TIMEOUT: Duration = Duration::from_secs(20);

// Every string the app shows (#290): one table per language, same keys in each (a test checks).
// Spanish follows the dashboard's wording (apps/dashboard/src/lib/locales/es.json).
const EN: &[(&str, &str)] = &[
    ("open", "Open HypeDesk"),
    ("status_checking", "Server: checking…"),
    ("status_running", "Server: running"),
    ("status_stopped", "Server: stopped (click to start)"),
    ("autostart", "Start with the system (minimized)"),
    ("autostart_windows", "Start with Windows (minimized)"),
    ("on_quit", "When quitting"),
    ("on_quit_ask", "Ask every time"),
    ("on_quit_stop", "Shut down the server"),
    ("on_quit_keep", "Keep the server running"),
    ("quit", "Quit"),
    ("quit_title", "Quit HypeDesk"),
    ("quit_heading", "Also shut down the HypeDesk server?"),
    (
        "quit_text",
        "If it keeps running, OBS docks, overlays and other devices keep working without this window.",
    ),
    (
        "quit_remember",
        "Remember my choice (change it later in the tray menu, under When quitting)",
    ),
    ("quit_keep", "Keep it running"),
    ("quit_stop", "Shut down the server"),
    ("quitting", "Quitting…"),
    ("stopping", "Shutting down…"),
    ("notice_heading", "HypeDesk keeps running in the tray"),
    (
        "notice_text",
        "Open it again from the tray icon. To close it completely, choose Quit in the tray menu.",
    ),
    ("ok", "OK"),
    ("starting_title", "Starting HypeDesk…"),
    ("error_title", "HypeDesk could not start"),
    (
        "error_text",
        "The HypeDesk server did not start. Its log may say why.",
    ),
    ("stopped_title", "The HypeDesk server stopped"),
    (
        "stopped_text",
        "Start it again. If it keeps stopping, its log may say why.",
    ),
    ("start", "Start"),
    ("open_logs", "Open log folder"),
    ("opening", "Opening…"),
    ("try_again", "Try again"),
    ("starting", "Starting…"),
    ("restart_title", "Restart the HypeDesk server?"),
    (
        "restart_text",
        "The running server is version {core} and this app is {app}. Restart the server to use the new version.",
    ),
    ("not_now", "Not now"),
    ("restart", "Restart server"),
    ("restarting", "Restarting…"),
    (
        "err_port",
        "HYPEDESK_PORT must be a port from 1 to 65535, not \"{value}\".",
    ),
    (
        "err_in_use",
        "Port {port} is in use by another program. Close it or set HYPEDESK_PORT to a free port.",
    ),
    ("err_spawn", "Could not start {path}: {error}"),
    (
        "err_exited",
        "The HypeDesk server stopped while starting ({status}).",
    ),
    (
        "err_timeout",
        "The HypeDesk server did not answer within {seconds} seconds.",
    ),
    (
        "err_refused",
        "The HypeDesk server refused to stop (HTTP {status}).",
    ),
    (
        "err_unreachable",
        "Could not reach the HypeDesk server to stop it: {error}",
    ),
    ("err_old", "The old HypeDesk server did not stop."),
];

const ES: &[(&str, &str)] = &[
    ("open", "Abrir HypeDesk"),
    ("status_checking", "Servidor: comprobando…"),
    ("status_running", "Servidor: funcionando"),
    ("status_stopped", "Servidor: detenido (clic para iniciarlo)"),
    ("autostart", "Iniciar con el sistema (minimizado)"),
    ("autostart_windows", "Iniciar con Windows (minimizado)"),
    ("on_quit", "Al salir"),
    ("on_quit_ask", "Preguntar cada vez"),
    ("on_quit_stop", "Apagar el servidor"),
    ("on_quit_keep", "Dejar el servidor funcionando"),
    ("quit", "Salir"),
    ("quit_title", "Salir de HypeDesk"),
    ("quit_heading", "¿Apagar también el servidor de HypeDesk?"),
    (
        "quit_text",
        "Si sigue funcionando, los docks de OBS, los overlays y otros dispositivos siguen andando sin esta ventana.",
    ),
    (
        "quit_remember",
        "Recordar mi elección (podés cambiarla después en el menú de la bandeja, en Al salir)",
    ),
    ("quit_keep", "Dejarlo funcionando"),
    ("quit_stop", "Apagar el servidor"),
    ("quitting", "Saliendo…"),
    ("stopping", "Apagando…"),
    ("notice_heading", "HypeDesk sigue funcionando en la bandeja"),
    (
        "notice_text",
        "Abrilo de nuevo desde el ícono de la bandeja. Para cerrarlo por completo, elegí Salir en el menú de la bandeja.",
    ),
    ("ok", "Aceptar"),
    ("starting_title", "Iniciando HypeDesk…"),
    ("error_title", "HypeDesk no pudo iniciar"),
    (
        "error_text",
        "El servidor de HypeDesk no inició. Su log puede decir por qué.",
    ),
    ("stopped_title", "El servidor de HypeDesk se detuvo"),
    (
        "stopped_text",
        "Volvé a iniciarlo. Si se sigue deteniendo, su log puede decir por qué.",
    ),
    ("start", "Iniciar"),
    ("open_logs", "Abrir la carpeta de logs"),
    ("opening", "Abriendo…"),
    ("try_again", "Reintentar"),
    ("starting", "Iniciando…"),
    ("restart_title", "¿Reiniciar el servidor de HypeDesk?"),
    (
        "restart_text",
        "El servidor en ejecución es la versión {core} y esta app es la {app}. Reiniciá el servidor para usar la versión nueva.",
    ),
    ("not_now", "Ahora no"),
    ("restart", "Reiniciar servidor"),
    ("restarting", "Reiniciando…"),
    (
        "err_port",
        "HYPEDESK_PORT tiene que ser un puerto de 1 a 65535, no \"{value}\".",
    ),
    (
        "err_in_use",
        "Otro programa está usando el puerto {port}. Cerralo o configurá HYPEDESK_PORT con un puerto libre.",
    ),
    ("err_spawn", "No se pudo iniciar {path}: {error}"),
    (
        "err_exited",
        "El servidor de HypeDesk se detuvo mientras iniciaba ({status}).",
    ),
    (
        "err_timeout",
        "El servidor de HypeDesk no respondió en {seconds} segundos.",
    ),
    (
        "err_refused",
        "El servidor de HypeDesk se negó a apagarse (HTTP {status}).",
    ),
    (
        "err_unreachable",
        "No se pudo conectar con el servidor de HypeDesk para apagarlo: {error}",
    ),
    ("err_old", "El servidor anterior de HypeDesk no se detuvo."),
];

#[derive(Clone, Copy, Debug, PartialEq)]
enum Lang {
    En,
    Es,
}

/// Spanish for any `es` locale ("es", "es-AR", "es_ES.UTF-8"), English otherwise.
fn lang_of(tag: &str) -> Lang {
    let tag = tag.trim().to_ascii_lowercase();
    match tag.strip_prefix("es") {
        Some(rest) if rest.is_empty() || rest.starts_with(['-', '_', '.']) => Lang::Es,
        _ => Lang::En,
    }
}

/// The first entry of `defaults read -g AppleLanguages`, a plist array: `(\n    "es-AR",\n ...)`.
#[cfg_attr(windows, allow(dead_code))]
fn first_apple_language(out: &str) -> Option<&str> {
    out.lines()
        .map(|line| line.trim_matches(|c: char| c.is_whitespace() || "(),\"".contains(c)))
        .find(|line| !line.is_empty())
}

/// The OS display language. The dashboard keeps its language in its own browser storage (#24
/// will move it to the core), so the app follows the OS. LC_ALL, LC_MESSAGES or LANG win when set
/// (POSIX order; also a way to try the other language).
fn os_lang() -> Lang {
    let env_tag = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|key| env::var(key).ok())
        .find(|value| !value.is_empty());
    match env_tag {
        Some(tag) => lang_of(&tag),
        None => system_lang(),
    }
}

#[cfg(windows)]
fn system_lang() -> Lang {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetUserDefaultUILanguage() -> u16;
    }
    // SAFETY: no arguments, no side effects. A LANGID: the low 10 bits are the primary
    // language, and 0x0a is Spanish.
    let id = unsafe { GetUserDefaultUILanguage() };
    if id & 0x3ff == 0x0a {
        Lang::Es
    } else {
        Lang::En
    }
}

/// Started from Finder, a macOS app gets no LANG: ask the system's preferred languages. Elsewhere
/// `defaults` does not exist and this is English.
#[cfg(not(windows))]
fn system_lang() -> Lang {
    let out = Command::new("defaults")
        .args(["read", "-g", "AppleLanguages"])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default();
    first_apple_language(&out).map_or(Lang::En, lang_of)
}

static LANG: LazyLock<Lang> = LazyLock::new(os_lang);

fn text(lang: Lang, key: &str) -> &'static str {
    let table = if lang == Lang::Es { ES } else { EN };
    table
        .iter()
        .chain(EN)
        .find(|(k, _)| *k == key)
        .map_or("", |(_, v)| v)
}

/// The string for `key` in the app's language.
fn t(key: &str) -> &'static str {
    text(*LANG, key)
}

/// Replaces each `{name}` in `template` with its value.
fn fill(template: &str, args: &[(&str, &str)]) -> String {
    args.iter().fold(template.to_string(), |s, (name, value)| {
        s.replace(&format!("{{{name}}}"), value)
    })
}

/// Same as the core's `corePort()`: `HYPEDESK_PORT`, default 4848 when unset or empty. Port 0
/// (any free port) is no use to a client, so it is an error here.
fn parse_port(value: Option<&str>) -> Result<u16, String> {
    match value.map(str::trim) {
        None | Some("") => Ok(4848),
        Some(text) => text
            .parse()
            .ok()
            .filter(|&port| port != 0)
            .ok_or_else(|| fill(t("err_port"), &[("value", text)])),
    }
}

static PORT: LazyLock<Result<u16, String>> =
    LazyLock::new(|| parse_port(env::var("HYPEDESK_PORT").ok().as_deref()));

fn port() -> Result<u16, String> {
    PORT.clone()
}

/// The main window stays on the dashboard and the app's own pages; anything else opens in the
/// system browser.
fn is_app_url(url: &Url, port: u16) -> bool {
    match url.scheme() {
        "http" | "https" if url.host_str() == Some("tauri.localhost") => true,
        "http" => url.host_str() == Some("127.0.0.1") && url.port() == Some(port),
        scheme => scheme == "tauri" || scheme == "about",
    }
}

/// What the main window shows, for following the core's health (#287).
#[derive(Debug, PartialEq)]
enum Page {
    Dashboard,
    /// `ui/index.html#stopped`: the core stopped after the dashboard loaded.
    Stopped,
    /// The start page, or anything else: it handles the core itself.
    Other,
}

fn page_of(url: &Url, port: u16) -> Page {
    if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") && url.port() == Some(port) {
        Page::Dashboard
    } else if url.fragment() == Some("stopped") && is_app_url(url, port) {
        Page::Stopped
    } else {
        Page::Other
    }
}

/// Where to send the main window when the core's health changes: only on a change, and only
/// from the page that change affects, so a page that failed for another reason is left alone.
fn recovery(was_running: bool, running: bool, page: Page) -> Option<Page> {
    match (was_running, running, page) {
        (true, false, Page::Dashboard) => Some(Page::Stopped),
        (false, true, Page::Stopped) => Some(Page::Dashboard),
        _ => None,
    }
}

/// Web links only: any other scheme (`file:`, `ms-msdt:`…) would start a local program or handler.
fn is_web_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

/// Opens a web page in the system browser; a URL with another scheme is refused.
fn open_url(url: &Url) -> Result<(), String> {
    if !is_web_url(url) {
        return Err("not a web address".into());
    }
    open_external(url.as_str())
}

/// Opens a folder or URL with the system's default handler. Links from a page go through `open_url`.
fn open_external(target: &str) -> Result<(), String> {
    let opener = if cfg!(windows) {
        "explorer"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    Command::new(opener)
        .arg(target)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Same folder as the core's `dataDir()`: `%APPDATA%\HypeDesk` on Windows, `~/.hypedesk` elsewhere.
fn data_dir() -> PathBuf {
    if let Some(appdata) = env::var_os("APPDATA").filter(|_| cfg!(windows)) {
        return PathBuf::from(appdata).join("HypeDesk");
    }
    let home = env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_default();
    PathBuf::from(home).join(".hypedesk")
}

/// Minimal HTTP/1.0 to the core on loopback (no chunked bodies, the server closes the
/// connection), so no HTTP client crate. Returns the status and the body.
fn request(port: u16, method: &str, path: &str, body: &str) -> io::Result<(u16, String)> {
    let mut stream = TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_secs(2),
    )?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    // X-HypeDesk + JSON: what POST /api/shutdown requires (#244).
    // One write: a peer that answers after the first packet would otherwise reset the rest.
    let head = format!(
        "{method} {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nX-HypeDesk: 1\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    let mut raw = String::new();
    stream.read_to_string(&mut raw)?;
    parse_response(&raw).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "not HTTP"))
}

fn parse_response(raw: &str) -> Option<(u16, String)> {
    let status = raw.strip_prefix("HTTP/")?.split(' ').nth(1)?.parse().ok()?;
    let body = raw.split_once("\r\n\r\n").map_or("", |(_, body)| body);
    Some((status, body.to_string()))
}

#[derive(Debug, PartialEq)]
enum Core {
    /// A HypeDesk core answers, with its version.
    Running(String),
    /// Something else holds the port.
    Other,
    Down,
}

fn parse_health(body: &str) -> Core {
    match serde_json::from_str::<Value>(body) {
        Ok(v) if v["app"] == "hypedesk" => {
            Core::Running(v["version"].as_str().unwrap_or("").into())
        }
        _ => Core::Other,
    }
}

fn probe(port: u16) -> Core {
    match request(port, "GET", "/api/health", "") {
        Ok((_, body)) => parse_health(&body),
        Err(_) => Core::Down,
    }
}

/// `hypedesk-core` next to this executable (the installer puts both in one folder, #246), or
/// `HYPEDESK_CORE` (development: a locally built core).
fn core_exe() -> PathBuf {
    if let Some(path) = env::var_os("HYPEDESK_CORE").filter(|p| !p.is_empty()) {
        return path.into();
    }
    let exe = env::current_exe().unwrap_or_default();
    exe.with_file_name(if cfg!(windows) {
        "hypedesk-core.exe"
    } else {
        "hypedesk-core"
    })
}

/// Starts the core detached: no console, its own process group, so it outlives this app.
fn spawn_core() -> Result<std::process::Child, String> {
    let exe = core_exe();
    let mut cmd = Command::new(&exe);
    cmd.arg("--no-window")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)]
    let spawned = {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        const FLAGS: u32 = 0x0000_0008 | 0x0000_0200 | 0x0800_0000;
        // CREATE_BREAKAWAY_FROM_JOB: leave a job that would kill the core with the app (some
        // launchers use one). A job that forbids breaking away answers ERROR_ACCESS_DENIED.
        match cmd.creation_flags(FLAGS | 0x0100_0000).spawn() {
            Err(e) if e.raw_os_error() == Some(5) => cmd.creation_flags(FLAGS).spawn(),
            other => other,
        }
    };
    #[cfg(not(windows))]
    let spawned = cmd.spawn();
    spawned.map_err(|e| {
        let path = exe.display().to_string();
        fill(
            t("err_spawn"),
            &[("path", &path), ("error", &e.to_string())],
        )
    })
}

fn in_use(port: u16) -> String {
    fill(t("err_in_use"), &[("port", &port.to_string())])
}

/// Attaches to a running core or starts one, and waits until it answers. Ok(core version).
fn ensure_core(port: u16) -> Result<String, String> {
    match probe(port) {
        Core::Running(version) => return Ok(version),
        Core::Other => return Err(in_use(port)),
        Core::Down => {}
    }
    let mut child = spawn_core()?;
    let started = Instant::now();
    let result = loop {
        thread::sleep(Duration::from_millis(250));
        match probe(port) {
            Core::Running(version) => break Ok(version),
            Core::Other => break Err(in_use(port)),
            Core::Down => {}
        }
        if let Ok(Some(status)) = child.try_wait() {
            // It exits 0 when it hands off to another HypeDesk that is starting on the port.
            break match probe(port) {
                Core::Running(version) => Ok(version),
                _ => Err(fill(t("err_exited"), &[("status", &status.to_string())])),
            };
        }
        if started.elapsed() > START_TIMEOUT {
            let seconds = START_TIMEOUT.as_secs().to_string();
            break Err(fill(t("err_timeout"), &[("seconds", &seconds)]));
        }
    };
    // Reap it whenever it exits, so it never lingers as a zombie on Unix.
    thread::spawn(move || child.wait());
    result
}

fn stop_core(port: u16) -> Result<(), String> {
    match request(port, "POST", "/api/shutdown", "{}") {
        Ok((202, _)) => Ok(()),
        Ok((status, _)) => Err(fill(t("err_refused"), &[("status", &status.to_string())])),
        Err(e) => Err(fill(t("err_unreachable"), &[("error", &e.to_string())])),
    }
}

/// Global shortcuts (#232): action id -> combination, such as `skipAlert` -> `Ctrl+Alt+S`.
type Keys = BTreeMap<String, String>;

const SHORTCUTS: &str = "/api/global-shortcuts";

/// What this app holds with the OS, and what the OS refused (another program has it).
#[derive(Default)]
struct Shortcuts {
    registered: Keys,
    failed: Keys,
}

impl Shortcuts {
    /// Tells the core what is registered and returns the combinations it wants; none when it does
    /// not answer, so keys that would do nothing are given back to other programs.
    fn report(&self, port: u16) -> Keys {
        let report = json!({ "registered": self.registered, "failed": self.failed }).to_string();
        let Ok((200, body)) = request(port, "POST", &format!("{SHORTCUTS}/sync"), &report) else {
            return Keys::new();
        };
        serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|body| serde_json::from_value(body["keys"].clone()).ok())
            .unwrap_or_default()
    }

    /// Registers what the core on `port` wants and releases the rest; `None`, a stopped core,
    /// wants nothing. A refused one is tried again each time.
    fn sync(&mut self, app: &AppHandle, port: Option<u16>) {
        let wanted = port.map(|port| self.report(port)).unwrap_or_default();
        let before = (self.registered.clone(), self.failed.clone());
        let os = app.global_shortcut();
        // First, so two actions can swap their combinations.
        self.registered.retain(|id, combo| {
            let keep = wanted.get(id) == Some(combo);
            if !keep && let Err(e) = os.unregister(combo.as_str()) {
                eprintln!("Could not release {combo}: {e}");
            }
            keep
        });
        self.failed.clear();
        for (id, combo) in wanted {
            if self.registered.contains_key(&id) {
                continue;
            }
            let Some(port) = port else { break };
            let path = format!("{SHORTCUTS}/{id}");
            let done = os.on_shortcut(combo.as_str(), move |_, _, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                let path = path.clone();
                // Off the main thread: the request waits for the core.
                thread::spawn(move || {
                    if let Err(e) = request(port, "POST", &path, "{}") {
                        eprintln!("The shortcut {path} failed: {e}");
                    }
                });
            });
            match done {
                Ok(()) => self.registered.insert(id, combo),
                Err(_) => self.failed.insert(id, combo),
            };
        }
        // Settings shows the result without waiting for the next round.
        if let Some(port) = port
            && before != (self.registered.clone(), self.failed.clone())
        {
            self.report(port);
        }
    }
}

// The app's own choices, next to the core's data: `<dataDir>/desktop.json`.
fn settings_path() -> PathBuf {
    data_dir().join("desktop.json")
}

fn load_settings_at(path: &Path) -> Value {
    let text = fs::read_to_string(path).unwrap_or_default();
    // Anything but a JSON object (a hand-edited `[]`, `1`…) counts as empty: indexing it by key
    // would panic.
    serde_json::from_str(&text)
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

fn save_setting_at(path: &Path, key: &str, value: Value) -> io::Result<()> {
    let mut settings = load_settings_at(path);
    settings[key] = value;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(path, settings.to_string())
}

fn load_settings() -> Value {
    load_settings_at(&settings_path())
}

fn save_setting(key: &str, value: Value) {
    let path = settings_path();
    if let Err(e) = save_setting_at(&path, key, value) {
        eprintln!("Could not save {}: {e}", path.display());
    }
}

/// The remembered Quit choice: shut the server down (true), keep it running (false), or ask
/// (null or missing). Set by the Quit dialog's "Remember my choice" or the tray's When quitting.
const QUIT_KEY: &str = "quitStopsServer";

fn quit_choice(settings: &Value) -> Option<bool> {
    settings[QUIT_KEY].as_bool()
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// A small dialog window running `ui/index.html` in the mode named by the hash. Built on its own
/// thread: building a window inside an event handler deadlocks on Windows (Tauri docs).
fn dialog(app: &AppHandle, mode: &'static str, title: &'static str) {
    let app = app.clone();
    thread::spawn(move || {
        if let Some(window) = app.get_webview_window(mode) {
            let _ = window.set_focus();
            return;
        }
        let url = WebviewUrl::App(format!("index.html#{mode}").into());
        let built = WebviewWindowBuilder::new(&app, mode, url)
            .title(title)
            .inner_size(460.0, 220.0)
            .resizable(false)
            .minimizable(false)
            .maximizable(false)
            .always_on_top(true)
            .center()
            .build();
        if let Err(e) = built {
            eprintln!("Could not open the {mode} window: {e}");
        }
    });
}

/// Exits the app, first stopping the server if asked. If it cannot be stopped, the app stays.
fn quit_app(app: &AppHandle, stop_server: bool) -> Result<(), String> {
    if stop_server {
        stop_core(port()?)?;
    }
    app.exit(0);
    Ok(())
}

/// Tray → Quit: ask whether to also stop the server, unless the choice was remembered.
fn request_quit(app: &AppHandle) {
    let Some(stop) = quit_choice(&load_settings()) else {
        return dialog(app, "quit", t("quit_title"));
    };
    // Off the tray handler: stopping the server waits for it.
    let app = app.clone();
    thread::spawn(move || {
        if let Err(e) = quit_app(&app, stop) {
            eprintln!("{e}");
            // The dialog shows the error when the user tries again from it.
            dialog(&app, "quit", t("quit_title"));
        }
    });
}

// Commands for ui/index.html. Only the app's own pages get IPC: the dashboard is a remote URL.

/// Attach or launch, for the start page: where to go, and both versions to compare.
#[tauri::command]
async fn startup() -> Result<Value, String> {
    let port = port()?;
    let version = tauri::async_runtime::spawn_blocking(move || ensure_core(port))
        .await
        .map_err(|e| e.to_string())??;
    Ok(json!({ "url": format!("http://127.0.0.1:{port}/"), "core": version, "app": VERSION }))
}

/// Stops the running core and starts this app's one (after an update left an old core running).
#[tauri::command]
async fn restart_core() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let port = port()?;
        stop_core(port)?;
        let started = Instant::now();
        while probe(port) != Core::Down {
            if started.elapsed() > START_TIMEOUT {
                return Err(t("err_old").to_string());
            }
            thread::sleep(Duration::from_millis(250));
        }
        ensure_core(port).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_logs() -> Result<(), String> {
    let logs = data_dir().join("logs");
    fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
    open_external(&logs.to_string_lossy())
}

#[tauri::command]
async fn quit(app: AppHandle, stop_server: bool, remember: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if stop_server {
            stop_core(port()?)?;
        }
        // Only a choice that worked is remembered, and before exit ends the process.
        if remember {
            save_setting(QUIT_KEY, json!(stop_server));
        }
        app.exit(0);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The app's strings in its language, for ui/index.html.
#[tauri::command]
fn strings() -> Value {
    let lang = if *LANG == Lang::Es { "es" } else { "en" };
    let table = EN.iter().map(|(key, _)| (key.to_string(), json!(t(key))));
    json!({ "lang": lang, "strings": table.collect::<serde_json::Map<_, _>>() })
}

#[tauri::command]
fn dismiss(window: WebviewWindow) {
    let _ = window.close();
}

fn main() {
    let minimized = env::args().any(|arg| arg == "--minimized");
    tauri::Builder::default()
        // First: a second launch only focuses the open window, then exits.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            startup,
            restart_core,
            open_logs,
            quit,
            strings,
            dismiss
        ])
        .setup(move |app| {
            // An invalid HYPEDESK_PORT is reported by the start page; nothing is allowed then.
            let port = port().unwrap_or(0);
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .on_navigation(move |url| {
                    let allowed = is_app_url(url, port);
                    if !allowed && let Err(e) = open_url(url) {
                        eprintln!("Could not open {url}: {e}");
                    }
                    allowed
                })
                .on_new_window(move |url, _| {
                    // Dashboard pop-outs stay in the app; other links go to the browser.
                    if is_app_url(&url, port) {
                        return NewWindowResponse::Allow;
                    }
                    if let Err(e) = open_url(&url) {
                        eprintln!("Could not open {url}: {e}");
                    }
                    NewWindowResponse::Deny
                })
                .title("HypeDesk")
                .inner_size(1280.0, 800.0)
                .min_inner_size(400.0, 300.0)
                .visible(!minimized)
                .build()?;
            let main = app.get_webview_window("main");
            let mut stopped = main.ok_or(tauri::Error::WindowNotFound)?.url()?;
            stopped.set_fragment(Some("stopped"));
            tray(app.handle(), stopped)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window hides it: the core, the OBS docks and the tray keep running.
            if let (WindowEvent::CloseRequested { api, .. }, "main") = (event, window.label()) {
                api.prevent_close();
                let _ = window.hide();
                if load_settings()["trayNoticeShown"] != true {
                    save_setting("trayNoticeShown", json!(true));
                    dialog(window.app_handle(), "notice", "HypeDesk");
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running HypeDesk");
}

/// `stopped` is the URL of the main window's stopped screen.
fn tray(app: &AppHandle, stopped: Url) -> tauri::Result<()> {
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let status = MenuItem::with_id(app, "status", t("status_checking"), false, None::<&str>)?;
    let autostart_label = t(if cfg!(windows) {
        "autostart_windows"
    } else {
        "autostart"
    });
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        autostart_label,
        true,
        autostart_on,
        None::<&str>,
    )?;
    // When quitting: Ask / Shut down / Keep running, one checked like radio items (#290).
    let remembered = quit_choice(&load_settings());
    let quit_items = [
        ("quit-ask", "on_quit_ask", None),
        ("quit-stop", "on_quit_stop", Some(true)),
        ("quit-keep", "on_quit_keep", Some(false)),
    ]
    .into_iter()
    .map(|(id, key, choice)| {
        CheckMenuItem::with_id(app, id, t(key), true, remembered == choice, None::<&str>)
            .map(|item| (id, choice, item))
    })
    .collect::<tauri::Result<Vec<_>>>()?;
    let on_quit = Submenu::with_id_and_items(app, "on-quit", t("on_quit"), true, &[])?;
    for (_, _, item) in &quit_items {
        on_quit.append(item)?;
    }
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", t("open"), true, None::<&str>)?,
            &status,
            &PredefinedMenuItem::separator(app)?,
            &autostart,
            &on_quit,
            &MenuItem::with_id(app, "quit", t("quit"), true, None::<&str>)?,
        ],
    )?;
    let autostart_item = autostart.clone();
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("HypeDesk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "status" => {
                // Enabled only while the server is stopped: start it again.
                thread::spawn(|| {
                    if let Err(e) = port().and_then(ensure_core) {
                        eprintln!("{e}");
                    }
                });
            }
            "autostart" => {
                let launch = app.autolaunch();
                let on = launch.is_enabled().unwrap_or(false);
                if let Err(e) = if on {
                    launch.disable()
                } else {
                    launch.enable()
                } {
                    eprintln!("Could not change start with the system: {e}");
                }
                // The check mark shows what really happened.
                let _ = autostart_item.set_checked(launch.is_enabled().unwrap_or(on));
            }
            "quit" => request_quit(app),
            id => {
                if let Some((_, choice, _)) = quit_items.iter().find(|(item, ..)| *item == id) {
                    save_setting(QUIT_KEY, json!(choice));
                    // The check marks show what was really saved.
                    let saved = quit_choice(&load_settings());
                    for (_, choice, item) in &quit_items {
                        let _ = item.set_checked(saved == *choice);
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;

    // Server status in the menu, checked every few seconds. The main window follows it (#287).
    let app = app.clone();
    thread::spawn(move || {
        let mut was_running = None;
        let mut shortcuts = Shortcuts::default();
        loop {
            let port = port().unwrap_or(0);
            let running = port != 0 && matches!(probe(port), Core::Running(_));
            if let (Some(was), Some(window)) = (was_running, app.get_webview_window("main"))
                && let Ok(url) = window.url()
            {
                let target = match recovery(was, running, page_of(&url, port)) {
                    Some(Page::Stopped) => Some(stopped.clone()),
                    Some(_) => Url::parse(&format!("http://127.0.0.1:{port}/")).ok(),
                    None => None,
                };
                if let Some(target) = target
                    && let Err(e) = window.navigate(target)
                {
                    eprintln!("Could not move the window: {e}");
                }
            }
            was_running = Some(running);
            let _ = status.set_text(t(if running {
                "status_running"
            } else {
                "status_stopped"
            }));
            let _ = status.set_enabled(!running);
            shortcuts.sync(&app, running.then_some(port));
            thread::sleep(Duration::from_secs(3));
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_an_http_response() {
        let raw = "HTTP/1.1 202 Accepted\r\nContent-Length: 2\r\n\r\n{}";
        assert_eq!(parse_response(raw), Some((202, "{}".into())));
        assert_eq!(parse_response("SSH-2.0-OpenSSH\r\n"), None);
    }

    #[test]
    fn tells_hypedesk_from_another_program() {
        let body = r#"{"app":"hypedesk","version":"0.1.0","pid":1,"startedAt":"x"}"#;
        assert_eq!(parse_health(body), Core::Running("0.1.0".into()));
        assert_eq!(parse_health(r#"{"app":"other"}"#), Core::Other);
        assert_eq!(parse_health("<html>"), Core::Other);
    }

    #[test]
    fn talks_to_a_server_on_loopback() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut buf = [0; 1024];
            let n = socket.read(&mut buf).unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            socket
                .write_all(b"HTTP/1.1 200 OK\r\n\r\n{\"app\":\"hypedesk\",\"version\":\"9.9.9\"}")
                .unwrap();
            req
        });
        assert_eq!(probe(port), Core::Running("9.9.9".into()));
        let req = server.join().unwrap();
        assert!(req.starts_with("GET /api/health HTTP/1.0\r\n"));
        assert!(req.contains("X-HypeDesk: 1\r\n"));
        // Nothing listens there any more.
        assert_eq!(probe(port), Core::Down);
    }

    #[test]
    fn understands_every_kind_of_combination_the_core_accepts() {
        for combo in [
            "Ctrl+Alt+S",
            "Ctrl+Shift+9",
            "Alt+Shift+Num1",
            "Ctrl+Alt+Shift+F4",
            "F13",
            "F24",
        ] {
            assert!(
                combo
                    .parse::<tauri_plugin_global_shortcut::Shortcut>()
                    .is_ok(),
                "{combo}"
            );
        }
    }

    #[test]
    fn explains_why_the_core_could_not_start() {
        // A free port, and no hypedesk-core next to the test binary.
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let error = ensure_core(port).unwrap_err();
        let prefix = t("err_spawn").split('{').next().unwrap();
        assert!(error.starts_with(prefix), "{error}");
    }

    #[test]
    fn reads_the_port_like_the_core() {
        assert_eq!(parse_port(None), Ok(4848));
        assert_eq!(parse_port(Some("")), Ok(4848));
        assert_eq!(parse_port(Some(" 5000 ")), Ok(5000));
        assert!(parse_port(Some("abc")).is_err());
        assert!(parse_port(Some("0")).is_err());
        assert!(parse_port(Some("70000")).is_err());
    }

    #[test]
    fn keeps_the_window_on_the_dashboard_and_its_own_pages() {
        let ok = |u: &str| is_app_url(&Url::parse(u).unwrap(), 4848);
        assert!(ok("http://127.0.0.1:4848/settings"));
        assert!(ok("tauri://localhost/index.html"));
        assert!(ok("http://tauri.localhost/index.html"));
        assert!(!ok("http://127.0.0.1:5000/"));
        assert!(!ok("http://localhost:4848/"));
        assert!(!ok("https://twitch.tv/"));
    }

    #[test]
    fn opens_only_web_addresses_outside() {
        let ok = |u: &str| is_web_url(&Url::parse(u).unwrap());
        assert!(ok("https://twitch.tv/"));
        assert!(ok("http://example.com/"));
        for refused in [
            "file:///C:/Windows/System32/calc.exe",
            "ms-msdt:/id",
            "javascript:alert(1)",
        ] {
            assert!(!ok(refused), "{refused}");
        }
        assert!(open_url(&Url::parse("file:///tmp").unwrap()).is_err());
    }

    #[test]
    fn follows_the_core_when_it_stops_and_comes_back() {
        use Page::*;
        // Running -> stopped: off the dashboard to the app's own screen.
        assert_eq!(recovery(true, false, Dashboard), Some(Stopped));
        // Stopped -> running: back from that screen to the dashboard.
        assert_eq!(recovery(false, true, Stopped), Some(Dashboard));
        // No change in health: stay, even on a page that failed for another reason.
        assert_eq!(recovery(true, true, Dashboard), None);
        assert_eq!(recovery(false, false, Stopped), None);
        // The start page and dialogs handle the core themselves (version check, errors).
        assert_eq!(recovery(true, false, Other), None);
        assert_eq!(recovery(false, true, Other), None);
        assert_eq!(recovery(false, true, Dashboard), None);
        assert_eq!(recovery(true, false, Stopped), None);
    }

    #[test]
    fn tells_which_page_the_window_shows() {
        let page = |u: &str| page_of(&Url::parse(u).unwrap(), 4848);
        assert_eq!(page("http://127.0.0.1:4848/settings"), Page::Dashboard);
        assert_eq!(page("tauri://localhost/index.html#stopped"), Page::Stopped);
        assert_eq!(
            page("http://tauri.localhost/index.html#stopped"),
            Page::Stopped
        );
        assert_eq!(page("tauri://localhost/index.html"), Page::Other);
        assert_eq!(page("http://127.0.0.1:5000/"), Page::Other);
    }

    #[test]
    fn picks_spanish_for_any_spanish_locale() {
        for tag in ["es", "es-AR", "es_ES.UTF-8", " ES-mx"] {
            assert_eq!(lang_of(tag), Lang::Es, "{tag}");
        }
        for tag in ["", "C", "en-US", "pt_BR.UTF-8", "est"] {
            assert_eq!(lang_of(tag), Lang::En, "{tag}");
        }
    }

    #[test]
    fn reads_the_first_macos_language() {
        let out = "(\n    \"es-AR\",\n    \"en-US\"\n)\n";
        assert_eq!(first_apple_language(out), Some("es-AR"));
        assert_eq!(first_apple_language(""), None);
    }

    #[test]
    fn translates_every_string() {
        let keys = |table: &'static [(&'static str, &'static str)]| {
            table.iter().map(|(k, _)| *k).collect::<Vec<_>>()
        };
        assert_eq!(keys(EN), keys(ES));
        assert_eq!(text(Lang::Es, "quit"), "Salir");
        assert_eq!(text(Lang::En, "quit"), "Quit");
        assert_eq!(
            fill(text(Lang::Es, "err_in_use"), &[("port", "5000")]),
            "Otro programa está usando el puerto 5000. Cerralo o configurá HYPEDESK_PORT con un \
             puerto libre."
        );
    }

    #[test]
    fn the_pages_english_fallback_matches_the_table() {
        let page = include_str!("../ui/index.html");
        let fallback = page
            .split("const english = {")
            .nth(1)
            .unwrap()
            .split("};")
            .next()
            .unwrap();
        let mut count = 0;
        for line in fallback.lines().filter(|l| l.contains(": \"")) {
            let (key, value) = line.trim().trim_end_matches(',').split_once(": ").unwrap();
            assert_eq!(value.trim_matches('"'), text(Lang::En, key), "{key}");
            count += 1;
        }
        assert!(count > 10);
    }

    #[test]
    fn persists_the_quit_choice() {
        let path = env::temp_dir().join(format!("hypedesk-test-{}.json", std::process::id()));
        fs::write(&path, "[]").unwrap();
        assert_eq!(load_settings_at(&path), json!({}));
        let _ = fs::remove_file(&path);
        assert_eq!(quit_choice(&load_settings_at(&path)), None);
        save_setting_at(&path, "trayNoticeShown", json!(true)).unwrap();
        for choice in [Some(true), Some(false), None] {
            save_setting_at(&path, QUIT_KEY, json!(choice)).unwrap();
            let settings = load_settings_at(&path);
            assert_eq!(quit_choice(&settings), choice);
            assert_eq!(settings["trayNoticeShown"], true);
        }
        fs::remove_file(&path).unwrap();
    }
}
