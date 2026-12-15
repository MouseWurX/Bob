// Bob Light: Bob's window without Electron. Off by default; see ../README.md.
//
// Starts Bob's brain (light/start-core.mjs) in plain Node, waits for it to answer on 127.0.0.1, then shows Bob's own
// page in the computer's own web view (Windows: WebView2, Mac: WKWebView, Linux: WebKitGTK). The brain asks for the
// few things only a window can do (pick a file, open a folder, copy, quit) as one JSON line each on its stdout,
// starting with "\u{1}bob ", and gets answers on its stdin. Everything else the brain prints passes through as is.
//
// Closing the last window closes Bob, unless "Minimise to tray" is on: then it hides, and Quit Bob in the tray
// closes him. Ending this program ends the brain too (its stdin closes).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod browser;

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const TAG: &str = "\u{1}bob ";

struct Core {
    child: Mutex<Option<Child>>,
    stdin: Mutex<Option<ChildStdin>>,
    tray: AtomicBool,
    quitting: AtomicBool,
    started: AtomicBool, // the brain has found its home (the first-run question may take as long as you like)
    port: Mutex<u16>,
    ask_key: Mutex<String>,
    browser: Arc<browser::Browser>,
    light_window: AtomicBool, // Settings > Light window: Bob's page rests while he's hidden in the tray
    rest_turn: AtomicU64,     // each hide or show starts a new turn; a rest only happens if its turn is still current
    rested: Mutex<Option<Url>>, // the page that was showing before it rested
    opened: AtomicBool,         // Bob's window has opened once (so a missing one is resting, not still starting)
    window_said: AtomicBool,    // the brain has sent the window settings once
    quick: AtomicBool,          // Settings > Quick view, as it was when Bob Light opened (light/quick)
    quick_view: Mutex<Option<Child>>, // quick view's chat window, while it's open
    quick_ask: Mutex<Option<Child>>,  // quick view's ask box, while it's open
}

// Quick view (Settings > Quick view, off by default): Bob's chat and ask box drawn by light/quick, a small Rust
// program with no web engine. Bob's full page (a web view) opens only for "Full Bob", and closes when you close it.
// The program: BOB_QUICK, else bob-quick beside this one (the kit), else Bob's files' light/quick/target/release.
fn quick_exe() -> Option<PathBuf> {
    let name = if cfg!(windows) { "bob-quick.exe" } else { "bob-quick" };
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?.to_path_buf();
    std::env::var_os("BOB_QUICK").map(PathBuf::from).into_iter()
        .chain([dir.join(name)])
        .chain(app_root(&dir).map(|r| r.join("light").join("quick").join("target").join("release").join(name)))
        .find(|f| f.is_file())
}

// Opens quick view's chat (or its ask box), or brings the open one forward; the ask box closes if it's already
// open (the Ask key again). False when quick view can't start, so the caller shows Bob's page instead.
fn quick_open(app: &AppHandle, core: &Arc<Core>, ask: bool) -> bool {
    let slot = if ask { &core.quick_ask } else { &core.quick_view };
    let mut have = slot.lock().unwrap();
    if let Some(ch) = have.as_mut() {
        if let Ok(None) = ch.try_wait() {
            if ask { let _ = ch.kill(); let _ = ch.wait(); *have = None; return true; }
            if let Some(i) = ch.stdin.as_mut() { let _ = writeln!(i, "show"); let _ = i.flush(); }
            return true;
        }
        *have = None;
    }
    let Some(exe) = quick_exe() else { eprintln!("Bob: quick view isn't here (bob-quick), so his page opens instead."); return false };
    let mut cmd = Command::new(exe);
    cmd.arg("--port").arg(core.port.lock().unwrap().to_string()).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::inherit());
    cmd.arg("--owned");
    if ask { cmd.arg("--ask"); }
    match cmd.spawn() {
        Ok(ch) => *have = Some(ch),
        Err(e) => { eprintln!("Bob: quick view didn't start ({}), so his page opens instead.", e); return false; }
    }
    drop(have);
    if !ask {
        // Closing quick view closes Bob, like his last window, unless Minimise to tray is on or full Bob is open.
        let (a, c) = (app.clone(), core.clone());
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(500));
            let mut have = c.quick_view.lock().unwrap();
            let gone = match have.as_mut() { Some(ch) => !matches!(ch.try_wait(), Ok(None)), None => true };
            if !gone { continue; }
            *have = None;
            drop(have);
            if !c.tray.load(Ordering::SeqCst) && !c.quitting.load(Ordering::SeqCst) && a.get_webview_window("main").is_none() {
                c.quitting.store(true, Ordering::SeqCst);
                a.exit(0);
            }
            return;
        });
    }
    true
}


// Lab key BOB_LIGHT_WEBVIEW_ARGS (Windows): more WebView2 switches for Bob's own windows, for measuring the graphics
// helper (e.g. --disable-gpu). Every window of Bob's page shares one WebView2 set-up, so all of them get the same.
fn webview_args<'a, R: tauri::Runtime, M: Manager<R>>(wb: WebviewWindowBuilder<'a, R, M>) -> WebviewWindowBuilder<'a, R, M> {
    #[cfg(windows)]
    if let Ok(extra) = std::env::var("BOB_LIGHT_WEBVIEW_ARGS") {
        if !extra.trim().is_empty() {
            return wb.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection {}", extra.trim()));
        }
    }
    wb
}

// Light window: two minutes (BOB_REST_AFTER_MS) after Bob's window is hidden in the tray, the window and its web
// view are closed altogether, so the web view's helpers (WebView2's graphics, page and network programs) can end and
// give back all their memory; only the brain and this small program stay. Showing Bob opens it again on the same page.
fn rest_later(app: &AppHandle, core: &Arc<Core>) {
    let turn = core.rest_turn.fetch_add(1, Ordering::SeqCst) + 1;
    if !core.light_window.load(Ordering::SeqCst) { return; }
    let after = std::env::var("BOB_REST_AFTER_MS").ok().and_then(|v| v.parse::<u64>().ok()).filter(|v| *v > 0).unwrap_or(120_000);
    let (a, c) = (app.clone(), core.clone());
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(after));
        if c.rest_turn.load(Ordering::SeqCst) != turn { return; }
        let (a2, c2) = (a.clone(), c.clone());
        let _ = a.run_on_main_thread(move || {
            let Some(w) = a2.get_webview_window("main") else { return };
            if w.is_visible().unwrap_or(true) || c2.quitting.load(Ordering::SeqCst) { return; }
            if let Ok(was) = w.url() { *c2.rested.lock().unwrap() = Some(was); }
            c2.browser.closing.store(true, Ordering::SeqCst); // closing the last window here must not quit Bob
            let _ = w.destroy();
            eprintln!("Bob's window is closed while he's in the tray; his brain keeps going.");
        });
        std::thread::sleep(Duration::from_millis(500));
        c.browser.closing.store(false, Ordering::SeqCst);
    });
}

// Showing Bob: a new turn (no rest pending), and his window again if it was closed for a rest.
fn wake(app: &AppHandle, core: &Arc<Core>) {
    core.rest_turn.fetch_add(1, Ordering::SeqCst);
    if app.get_webview_window("main").is_some() || !core.opened.load(Ordering::SeqCst) { return; }
    let url = core.rested.lock().unwrap().take().unwrap_or_else(|| (base(core) + "/").parse().unwrap());
    let _ = build_window(app, core, "main", url, "Bob", 1280.0, 860.0);
}


// Bob's files: BOB_APP_ROOT, else the folder holding src/server.js at or above this program (resources\app when
// Bob Light sits beside Bob.exe, or the repository's app folder when run from light/shell/target).
fn app_root(exe_dir: &Path) -> Option<PathBuf> {
    if let Ok(r) = std::env::var("BOB_APP_ROOT") {
        return Some(PathBuf::from(r));
    }
    let mut d = Some(exe_dir.to_path_buf());
    while let Some(dir) = d {
        for c in [dir.clone(), dir.join("resources").join("app"), dir.join("app")] {
            if c.join("src").join("server.js").is_file() {
                return Some(c);
            }
        }
        d = dir.parent().map(|p| p.to_path_buf());
    }
    None
}

// Plain Node: BOB_NODE, else node beside this program (node\node.exe or node/bin/node), else node on the PATH.
fn node_path(exe_dir: &Path) -> PathBuf {
    if let Ok(n) = std::env::var("BOB_NODE") {
        return PathBuf::from(n);
    }
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    for c in [exe_dir.join("node").join(name), exe_dir.join("node").join("bin").join(name), exe_dir.join(name)] {
        if c.is_file() {
            return c;
        }
    }
    PathBuf::from(name)
}

fn send(core: &Core, v: Value) {
    if let Some(s) = core.stdin.lock().unwrap().as_mut() {
        let _ = writeln!(s, "{}", v);
        let _ = s.flush();
    }
}

fn base(core: &Core) -> String {
    format!("http://127.0.0.1:{}", *core.port.lock().unwrap())
}

fn is_bob(url: &Url, core: &Core) -> bool {
    url.as_str().starts_with(&(base(core) + "/")) || url.as_str() == base(core)
}

// The tray's Show Bob, a second Bob Light, a click on the tray icon: quick view when it's on, else Bob's page.
fn show_main(app: &AppHandle) {
    if let Some(core) = app.try_state::<Arc<Core>>() {
        if core.quick.load(Ordering::SeqCst) && core.opened.load(Ordering::SeqCst) && quick_open(app, &core, false) { return; }
    }
    show_full(app);
}

// Bob's full page (the brain's "show": quick view's Full Bob button, a card that needs his page).
fn show_full(app: &AppHandle) {
    if let Some(core) = app.try_state::<Arc<Core>>() { wake(app, &core); }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// A window Bob's page opens (Settings, the Lab, Routines, fNRI): one window per page, brought forward if it's open.
fn label_for(url: &Url) -> String {
    let p = url.path().trim_matches('/');
    let p = p.split('.').next().unwrap_or("");
    let clean: String = p.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    if clean.is_empty() { "page".into() } else { format!("w-{}", clean) }
}

fn open_page(app: &AppHandle, core: &Arc<Core>, url: Url, title: &str, w: f64, h: f64) {
    let label = label_for(&url);
    if let Some(win) = app.get_webview_window(&label) {
        if win.url().map(|u| u != url).unwrap_or(true) {
            let _ = win.navigate(url);
        }
        let _ = win.show();
        let _ = win.set_focus();
        return;
    }
    let _ = build_window(app, core, &label, url, title, w, h);
}

fn build_window(app: &AppHandle, core: &Arc<Core>, label: &str, url: Url, title: &str, w: f64, h: f64) -> tauri::Result<WebviewWindow> {
    let (c1, c2) = (core.clone(), core.clone());
    let (a1, a2) = (app.clone(), app.clone());
    webview_args(WebviewWindowBuilder::new(app, label, WebviewUrl::External(url)))
        .title(title)
        .inner_size(w, h)
        .min_inner_size(360.0, 480.0)
        .background_color(tauri::window::Color(18, 18, 18, 255))
        // Only Bob's own pages show in his windows. A link to the web opens in your browser.
        .on_navigation(move |u| {
            if is_bob(u, &c1) || u.scheme() == "about" || u.scheme() == "data" || u.scheme() == "blob" {
                return true;
            }
            if u.scheme() == "http" || u.scheme() == "https" || u.scheme() == "mailto" {
                let _ = a1.opener().open_url(u.as_str(), None::<&str>);
            }
            false
        })
        .on_new_window(move |u, _features| {
            if is_bob(&u, &c2) {
                let title = match label_for(&u).as_str() {
                    "w-settings" => "Bob · Settings",
                    "w-routines" => "Bob · Routines",
                    "w-lab" | "w-cs-lab" => "Bob · Computer Science Lab",
                    _ => "Bob",
                };
                open_page(&a2, &c2, u, title, 1180.0, 820.0);
            } else if u.scheme() == "http" || u.scheme() == "https" {
                let _ = a2.opener().open_url(u.as_str(), None::<&str>);
            }
            NewWindowResponse::Deny
        })
        .build()
}

fn urlencode(t: &str) -> String {
    t.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{:02X}", b) }).collect()
}

// The ask box (public/ask.html): the key again, or Esc in the box, puts it away.
fn toggle_ask(app: &AppHandle, core: &Arc<Core>) {
    if core.quick.load(Ordering::SeqCst) && quick_open(app, core, true) { return; }
    if let Some(w) = app.get_webview_window("ask") {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) { let _ = w.hide(); } else { let _ = w.show(); let _ = w.set_focus(); }
        return;
    }
    let url: Url = match (base(core) + "/ask.html").parse() { Ok(u) => u, Err(_) => return };
    let (a, c) = (app.clone(), core.clone());
    let _ = app.run_on_main_thread(move || {
        if let Ok(w) = build_window(&a, &c, "ask", url, "Ask Bob", 640.0, 420.0) {
            let _ = w.set_always_on_top(true);
            let _ = w.set_skip_taskbar(true);
            let _ = w.set_focus();
        }
    });
}

// One line from the brain asking for something.
fn handle(app: &AppHandle, core: &Arc<Core>, m: Value) {
    let s = |k: &str| m.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    match s("do").as_str() {
        "starting" | "ready" => {
            if let Some(p) = m.get("port").and_then(|v| v.as_u64()) {
                *core.port.lock().unwrap() = p as u16;
            }
            core.started.store(true, Ordering::SeqCst);
        }
        // A question with one or two buttons (the first-run home question, a warning): answers the button's index.
        "message" => {
            let (app, core) = (app.clone(), core.clone());
            std::thread::spawn(move || {
                let txt = |k: &str| m.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
                let buttons: Vec<String> = m.get("buttons").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|b| b.as_str().map(String::from)).collect()).unwrap_or_default();
                let body = if txt("detail").is_empty() { txt("message") } else { format!("{}\n\n{}", txt("message"), txt("detail")) };
                let kind = match txt("kind").as_str() { "warning" => MessageDialogKind::Warning, "error" => MessageDialogKind::Error, _ => MessageDialogKind::Info };
                let mut d = app.dialog().message(body).title(if txt("title").is_empty() { "Bob".into() } else { txt("title") }).kind(kind);
                d = match buttons.len() {
                    0 => d,
                    1 => d.buttons(MessageDialogButtons::OkCustom(buttons[0].clone())),
                    _ => d.buttons(MessageDialogButtons::OkCancelCustom(buttons[0].clone(), buttons[1].clone())),
                };
                let first = d.blocking_show();
                send(&core, json!({ "id": m.get("id").cloned().unwrap_or(Value::Null), "value": if first { 0 } else { 1 } }));
            });
        }
        // The Browser hand's window (light/browser.mjs): every step answers on stdin.
        "browser" => {
            let (app, core) = (app.clone(), core.clone());
            std::thread::spawn(move || {
                let id = m.get("id").cloned().unwrap_or(Value::Null);
                let txt = |k: &str| m.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
                let c2 = core.clone();
                let answer = move |v: Value| { let mut v = v; if let Some(o) = v.as_object_mut() { o.insert("id".into(), id.clone()); } else { v = json!({ "id": id.clone(), "value": v }); } send(&c2, json!({ "id": v["id"].clone(), "value": v })); };
                let b = core.browser.clone();
                match txt("op").as_str() {
                    "open" => answer(match browser::open(&app, &b, &txt("url"), m.get("private").and_then(|v| v.as_bool()).unwrap_or(false), &txt("route"), &txt("base")) { Ok(()) => json!({ "ok": true }), Err(e) => json!({ "error": e }) }),
                    "state" => answer(browser::state(&app, &b)),
                    "eval" => browser::eval(&app, txt("js"), answer),
                    "cdp" => browser::cdp(&app, txt("method"), m.get("params").cloned().unwrap_or(json!({})), answer),
                    "shot" => browser::shot(&app, txt("file"), answer),
                    "close" => { browser::close(&app, &b); answer(json!({ "ok": true })) }
                    "forget" => answer(match browser::forget(&app, &b) { Ok(()) => json!({ "ok": true }), Err(e) => json!({ "error": e }) }),
                    "focus" => { browser::focus(&app); answer(json!({ "ok": true })) }
                    _ => answer(json!({ "error": "Unknown browser step." })),
                }
            });
        }
        // A small "please wait" window (moving Bob's things).
        "busy" => {
            let html = format!("<!doctype html><meta charset=utf-8><body style=\"font:15px system-ui;background:#121212;color:#e4e4e4;padding:20px\">{}</body>", s("html"));
            let url = format!("data:text/html;charset=utf-8,{}", urlencode(&html));
            if let Ok(u) = url.parse::<Url>() {
                let a = app.clone();
                let _ = app.run_on_main_thread(move || { let _ = webview_args(WebviewWindowBuilder::new(&a, "busy", WebviewUrl::External(u))).title("Bob").inner_size(460.0, 180.0).resizable(false).build(); });
            }
        }
        "busy-done" => { if let Some(w) = app.get_webview_window("busy") { let _ = w.close(); } }
        // Launch at start-up: the system's own list (Windows Run key, a Mac Login Agent, Linux autostart file).
        "login-get" => {
            let on = app.autolaunch().is_enabled().unwrap_or(false);
            send(core, json!({ "id": m.get("id").cloned().unwrap_or(Value::Null), "value": on }));
        }
        "login" => {
            let on = m.get("on").and_then(|v| v.as_bool()).unwrap_or(false);
            let _ = if on { app.autolaunch().enable() } else { app.autolaunch().disable() };
        }
        // The global Ask shortcut (Settings, Quiet hours and shortcut): the key opens the ask box on top of any app.
        "ask-key" => {
            let want = s("key");
            let mut have = core.ask_key.lock().unwrap();
            if !have.is_empty() && *have != want { let _ = app.global_shortcut().unregister(have.as_str()); have.clear(); }
            if !want.is_empty() && *have != want {
                let c = core.clone();
                match app.global_shortcut().on_shortcut(want.as_str(), move |a, _s, e| { if e.state == ShortcutState::Pressed { toggle_ask(a, &c); } }) {
                    Ok(()) => *have = want,
                    Err(e) => eprintln!("Bob: couldn't take the key {} for the ask box ({}).", want, e),
                }
            }
        }
        "open" => { let _ = app.opener().open_path(s("path"), None::<&str>); }
        "reveal" => { let _ = app.opener().reveal_item_in_dir(s("path")); }
        "url" => { let _ = app.opener().open_url(s("url"), None::<&str>); }
        "copy" => { let _ = app.clipboard().write_text(s("text")); }
        "show" => { let a = app.clone(); let _ = app.run_on_main_thread(move || show_full(&a)); }
        "window" => {
            core.tray.store(m.get("tray").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::SeqCst);
            core.light_window.store(m.get("lightWindow").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::SeqCst);
            // Quick view is read once, when Bob opens (switching it changes the next start).
            if !core.window_said.swap(true, Ordering::SeqCst) { core.quick.store(m.get("quickView").and_then(|v| v.as_bool()).unwrap_or(false), Ordering::SeqCst); }
            if let Some(w) = app.get_webview_window("main") { if !w.is_visible().unwrap_or(true) { rest_later(app, core); } }
        }
        "quit" => { core.quitting.store(true, Ordering::SeqCst); app.exit(0); }
        "restart" => { core.quitting.store(true, Ordering::SeqCst); app.restart(); }
        "problem" => {
            app.dialog().message(s("text")).title("Bob").blocking_show();
            core.quitting.store(true, Ordering::SeqCst);
            app.exit(2);
        }
        "pick" => {
            // The picker waits for you, so it runs on a thread of its own and the brain keeps going meanwhile.
            let (app, core) = (app.clone(), core.clone());
            std::thread::spawn(move || {
                let id = m.get("id").cloned().unwrap_or(Value::Null);
                let mut d = app.dialog().file();
                let title = m.get("title").and_then(|v| v.as_str()).unwrap_or("");
                if !title.is_empty() { d = d.set_title(title); }
                if let Some(w) = app.get_webview_window("main") { d = d.set_parent(&w); }
                let folder = m.get("folder").and_then(|v| v.as_bool()).unwrap_or(false);
                if !folder {
                    for f in m.get("filters").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
                        let name = f.get("name").and_then(|v| v.as_str()).unwrap_or("Files").to_string();
                        let ext: Vec<String> = f.get("extensions").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|e| e.as_str().map(String::from)).collect()).unwrap_or_default();
                        let refs: Vec<&str> = ext.iter().map(|e| e.as_str()).collect();
                        if !refs.is_empty() { d = d.add_filter(name, &refs); }
                    }
                }
                let picked = if folder { d.blocking_pick_folder() } else { d.blocking_pick_file() };
                let value = picked.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
                send(&core, json!({ "id": id, "value": value }));
            });
        }
        _ => {}
    }
}

fn start_core(app: &AppHandle, core: &Arc<Core>) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_dir = exe.parent().unwrap_or(Path::new(".")).to_path_buf();
    let root = app_root(&exe_dir).ok_or("I can't find my files (src/server.js). Put Bob Light beside Bob.exe, or set BOB_APP_ROOT.")?;
    // The brain's starter: light/start-core.mjs beside this program (the Bob Light kit), else in Bob's files.
    // BOB_LIGHT_CORE: another starter, for checking Bob Light by hand (light/check-browser.mjs).
    let starter = std::env::var_os("BOB_LIGHT_CORE").map(PathBuf::from).into_iter()
        .chain([exe_dir.join("light").join("start-core.mjs"), root.join("light").join("start-core.mjs")])
        .find(|f| f.is_file()).ok_or("I can't find light/start-core.mjs.")?;
    let mut cmd = Command::new(node_path(&exe_dir));
    cmd.arg(starter)
        .env("BOB_APP_ROOT", &root)
        .current_dir(&root)
        .env("BOB_APP_DIR", std::env::var("BOB_APP_DIR").unwrap_or_else(|_| exe_dir.to_string_lossy().to_string()))
        .env("BOB_LIGHT", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window for the brain
    }
    let mut child = cmd.spawn().map_err(|e| format!("I couldn't start Node ({}). Bob Light needs Node 20 or newer beside it or on the PATH.", e))?;
    let out = child.stdout.take().ok_or("no stdout")?;
    *core.stdin.lock().unwrap() = child.stdin.take();
    *core.child.lock().unwrap() = Some(child);
    let (app, core) = (app.clone(), core.clone());
    std::thread::spawn(move || {
        let mut log = std::io::stdout();
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            match line.strip_prefix(TAG).and_then(|j| serde_json::from_str::<Value>(j).ok()) {
                Some(m) => handle(&app, &core, m),
                None => { let _ = writeln!(log, "{}", line); }
            }
        }
        // The brain stopped on its own (a crash, or Quit from his page): so does the window.
        if !core.quitting.load(Ordering::SeqCst) {
            core.quitting.store(true, Ordering::SeqCst);
            if !core.opened.load(Ordering::SeqCst) {
                app.dialog().message("My brain stopped before my window opened. If Bob.exe is already open, close it first (we both want the same port). Otherwise open me with Bob.exe, which says more.").title("Bob").blocking_show();
            }
            app.exit(1);
        }
    });
    Ok(())
}

// Wait until the brain answers, then show his page.
fn open_when_up(app: AppHandle, core: Arc<Core>) {
    std::thread::spawn(move || {
        let mut start = Instant::now();
        loop {
            let port = *core.port.lock().unwrap();
            if TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(500)).is_ok() { break; }
            if core.quitting.load(Ordering::SeqCst) { return; }
            if !core.started.load(Ordering::SeqCst) { start = Instant::now(); }
            if start.elapsed() > Duration::from_secs(180) {
                app.dialog().message("My brain didn't start within 3 minutes. Open me with Bob.exe instead, and tell us what it says.").title("Bob").blocking_show();
                app.exit(1);
                return;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        let hidden = std::env::args().any(|a| a == "--hidden");
        // The window settings come with the brain's start; wait a moment for them so Quick view is known.
        let t = Instant::now();
        while !core.window_said.load(Ordering::SeqCst) && t.elapsed() < Duration::from_secs(3) { std::thread::sleep(Duration::from_millis(50)); }
        if core.quick.load(Ordering::SeqCst) && (hidden || quick_open(&app, &core, false)) {
            core.opened.store(true, Ordering::SeqCst);
            return;
        }
        let url: Url = (base(&core) + "/").parse().unwrap();
        let (a, c) = (app.clone(), core.clone());
        let _ = app.run_on_main_thread(move || {
            if let Ok(w) = build_window(&a, &c, "main", url, "Bob", 1280.0, 860.0) {
                c.opened.store(true, Ordering::SeqCst);
                if hidden { let _ = w.hide(); rest_later(&a, &c); }
            }
        });
    });
}

fn main() {
    // Linux: WebKitGTK's newer way of drawing took 450 MB for Bob's page on our test desktop, against 168 MB the
    // older way (Nov 30 2026, Xvfb, 3 runs each). Use the older way unless the person chose otherwise.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let core = Arc::new(Core { child: Mutex::new(None), stdin: Mutex::new(None), tray: AtomicBool::new(false), quitting: AtomicBool::new(false), started: AtomicBool::new(false), port: Mutex::new(7777), ask_key: Mutex::new(String::new()), browser: Arc::new(browser::Browser::default()), light_window: AtomicBool::new(false), rest_turn: AtomicU64::new(0), rested: Mutex::new(None), opened: AtomicBool::new(false), window_said: AtomicBool::new(false), quick: AtomicBool::new(false), quick_view: Mutex::new(None), quick_ask: Mutex::new(None) });
    let c_setup = core.clone();
    let c_win = core.clone();
    let c_run = core.clone();
    let app = tauri::Builder::default()
        .manage(core.clone())
        // A second Bob Light brings the first one forward instead.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .setup(move |app| {
            let handle = app.handle().clone();
            // --headless (Terminal Bob starts Bob this way): only the brain, with no tray and no window.
            if std::env::args().any(|a| a == "--headless") {
                if let Err(e) = start_core(&handle, &c_setup) { eprintln!("Bob: {}", e); std::process::exit(1); }
                return Ok(());
            }
            let show = MenuItem::with_id(app, "show", "Show Bob", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Bob", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let cq = c_setup.clone();
            let mut tray = TrayIconBuilder::with_id("bob").tooltip("Bob").menu(&menu).show_menu_on_left_click(false)
                .on_menu_event(move |app, e| match e.id().as_ref() {
                    "show" => show_main(app),
                    "quit" => { cq.quitting.store(true, Ordering::SeqCst); app.exit(0); }
                    _ => {}
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { show_main(t.app_handle()); }
                });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            tray.build(app)?;
            if let Err(e) = start_core(&handle, &c_setup) {
                handle.dialog().message(e).title("Bob").blocking_show();
                std::process::exit(1);
            }
            open_when_up(handle, c_setup.clone());
            Ok(())
        })
        .on_window_event(move |w, e| {
            // "Minimise to tray": closing Bob's main window hides it. Other windows close as usual.
            if let WindowEvent::CloseRequested { api, .. } = e {
                // With quick view on, full Bob closes for real (its web view's memory comes back); quick view stays.
                if w.label() == "main" && c_win.quick.load(Ordering::SeqCst) && !c_win.quitting.load(Ordering::SeqCst) {
                    if let Some(Ok(was)) = w.app_handle().get_webview_window("main").map(|v| v.url()) { *c_win.rested.lock().unwrap() = Some(was); }
                } else if w.label() == "main" && c_win.tray.load(Ordering::SeqCst) && !c_win.quitting.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = w.hide();
                    rest_later(w.app_handle(), &c_win);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Bob Light couldn't start");
    app.run(move |app, e| match e {
        RunEvent::ExitRequested { api, code, .. } => {
            // The last window closed (code None): with the tray on, Bob stays; otherwise he closes.
            // With quick view on, its window counts as Bob's last window too.
            let quick_open = c_run.quick_view.lock().map(|mut q| q.as_mut().map(|ch| matches!(ch.try_wait(), Ok(None))).unwrap_or(false)).unwrap_or(false);
            if code.is_none() && (c_run.tray.load(Ordering::SeqCst) || c_run.browser.closing.load(Ordering::SeqCst) || quick_open) && !c_run.quitting.load(Ordering::SeqCst) {
                api.prevent_exit();
            } else {
                c_run.quitting.store(true, Ordering::SeqCst);
            }
            let _ = app;
        }
        RunEvent::Exit => {
            for slot in [&c_run.quick_view, &c_run.quick_ask] {
                if let Some(mut ch) = slot.lock().unwrap().take() { let _ = ch.kill(); let _ = ch.wait(); }
            }
            // Closing stdin lets the brain finish cleanly (start-core.mjs exits on it); then make sure it's gone.
            c_run.stdin.lock().unwrap().take();
            if let Some(mut ch) = c_run.child.lock().unwrap().take() {
                let deadline = Instant::now() + Duration::from_secs(5);
                while Instant::now() < deadline {
                    if let Ok(Some(_)) = ch.try_wait() { return; }
                    std::thread::sleep(Duration::from_millis(100));
                }
                let _ = ch.kill();
            }
        }
        _ => {}
    });
}
