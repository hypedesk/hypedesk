// SPDX-License-Identifier: AGPL-3.0-only
// HypeDesk desktop app (#245, BRIEF §3 "Process model"): one more client of the core, never its
// owner. It attaches to a running core or starts `hypedesk-core` detached, shows the dashboard in
// a system WebView, and owns the tray. It talks to the core only over HTTP.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use std::{env, fs, thread};

use serde_json::{Value, json};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const START_TIMEOUT: Duration = Duration::from_secs(20);
const AUTOSTART_LABEL: &str = if cfg!(windows) {
    "Start with Windows (minimized)"
} else {
    "Start with the system (minimized)"
};

/// Same port as the core: `HYPEDESK_PORT`, default 4848.
fn port() -> u16 {
    env::var("HYPEDESK_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(4848)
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
fn request(port: u16, method: &str, path: &str) -> io::Result<(u16, String)> {
    let mut stream = TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_secs(2),
    )?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let body = if method == "POST" { "{}" } else { "" };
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
    match request(port, "GET", "/api/health") {
        Ok((_, body)) => parse_health(&body),
        Err(_) => Core::Down,
    }
}

/// `hypedesk-core` next to this executable (the installer puts both in one folder, #246).
fn core_exe() -> PathBuf {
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
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        cmd.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0800_0000);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    cmd.spawn()
        .map_err(|e| format!("Could not start {}: {e}", exe.display()))
}

fn in_use(port: u16) -> String {
    format!(
        "Port {port} is in use by another program. Close it or set HYPEDESK_PORT to a free port."
    )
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
                _ => Err(format!(
                    "The HypeDesk server stopped while starting ({status})."
                )),
            };
        }
        if started.elapsed() > START_TIMEOUT {
            break Err(format!(
                "The HypeDesk server did not answer within {} seconds.",
                START_TIMEOUT.as_secs()
            ));
        }
    };
    // Reap it whenever it exits, so it never lingers as a zombie on Unix.
    thread::spawn(move || child.wait());
    result
}

fn stop_core(port: u16) {
    if let Err(e) = request(port, "POST", "/api/shutdown") {
        eprintln!("Could not stop the HypeDesk server: {e}");
    }
}

// The app's own choices, next to the core's data: `<dataDir>/desktop.json`.
fn settings_path() -> PathBuf {
    data_dir().join("desktop.json")
}

fn load_settings() -> Value {
    let text = fs::read_to_string(settings_path()).unwrap_or_default();
    serde_json::from_str(&text).unwrap_or_else(|_| json!({}))
}

fn save_setting(key: &str, value: Value) {
    let mut settings = load_settings();
    settings[key] = value;
    let path = settings_path();
    let saved =
        fs::create_dir_all(data_dir()).and_then(|()| fs::write(&path, settings.to_string()));
    if let Err(e) = saved {
        eprintln!("Could not save {}: {e}", path.display());
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// A small dialog window running `ui/index.html` in the mode named by the hash.
fn dialog(app: &AppHandle, mode: &str, title: &str) {
    if let Some(window) = app.get_webview_window(mode) {
        let _ = window.set_focus();
        return;
    }
    let url = WebviewUrl::App(format!("index.html#{mode}").into());
    let built = WebviewWindowBuilder::new(app, mode, url)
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
}

fn quit_app(app: &AppHandle, stop_server: bool) {
    if stop_server {
        stop_core(port());
    }
    app.exit(0);
}

/// Tray → Quit: ask whether to also stop the server, unless the choice was remembered.
fn request_quit(app: &AppHandle) {
    match load_settings()["quitStopsServer"].as_bool() {
        Some(stop) => quit_app(app, stop),
        None => dialog(app, "quit", "Quit HypeDesk"),
    }
}

// Commands for ui/index.html. Only the app's own pages get IPC: the dashboard is a remote URL.

/// Attach or launch, for the start page: where to go, and both versions to compare.
#[tauri::command]
async fn startup() -> Result<Value, String> {
    let version = tauri::async_runtime::spawn_blocking(|| ensure_core(port()))
        .await
        .map_err(|e| e.to_string())??;
    Ok(json!({ "url": format!("http://127.0.0.1:{}/", port()), "core": version, "app": VERSION }))
}

/// Stops the running core and starts this app's one (after an update left an old core running).
#[tauri::command]
async fn restart_core() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let port = port();
        stop_core(port);
        let started = Instant::now();
        while probe(port) != Core::Down {
            if started.elapsed() > START_TIMEOUT {
                return Err("The old HypeDesk server did not stop.".to_string());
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
    let opener = if cfg!(windows) {
        "explorer"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    Command::new(opener)
        .arg(&logs)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn quit(app: AppHandle, stop_server: bool, remember: bool) {
    if remember {
        save_setting("quitStopsServer", json!(stop_server));
    }
    quit_app(&app, stop_server);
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
        .invoke_handler(tauri::generate_handler![
            startup,
            restart_core,
            open_logs,
            quit,
            dismiss
        ])
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("HypeDesk")
                .inner_size(1280.0, 800.0)
                .min_inner_size(400.0, 300.0)
                .visible(!minimized)
                .build()?;
            tray(app.handle())?;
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

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let status = MenuItem::with_id(app, "status", "Server: checking…", false, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        AUTOSTART_LABEL,
        true,
        autostart_on,
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Open HypeDesk", true, None::<&str>)?,
            &status,
            &PredefinedMenuItem::separator(app)?,
            &autostart,
            &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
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
                    if let Err(e) = ensure_core(port()) {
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
            _ => {}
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

    // Server status in the menu, checked every few seconds.
    thread::spawn(move || {
        loop {
            let running = matches!(probe(port()), Core::Running(_));
            let text = if running {
                "Server: running"
            } else {
                "Server: stopped (click to start)"
            };
            let _ = status.set_text(text);
            let _ = status.set_enabled(!running);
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
    fn explains_why_the_core_could_not_start() {
        // A free port, and no hypedesk-core next to the test binary.
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let error = ensure_core(port).unwrap_err();
        assert!(error.starts_with("Could not start "), "{error}");
    }
}
