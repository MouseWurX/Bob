// Bob Light's browser window for the Browser hand (light/browser.mjs asks for each step). One window, "Bob is browsing",
// in a profile folder of its own (never your other sign-ins), or a throwaway one with Private web on, with Private
// web's route as its own proxy. Only http(s) pages, never Bob's own; no downloads; pop-ups open in the same window.
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "bob-browser";

#[derive(Default)]
pub struct Browser {
    key: Mutex<Option<(bool, String)>>, // (private, route) the open window was made with
    loading: Arc<AtomicBool>,
    title: Arc<Mutex<String>>,
    pub closing: AtomicBool, // Bob closing his browser window is never "the last window closed, so quit"
}

fn ok_url(u: &Url, base: &str) -> bool {
    // Never Bob's own pages: same address and port as his page (127.0.0.1:17770 is someone else's when Bob is on 1777).
    let own = base.parse::<Url>().map(|b| b.origin() == u.origin()).unwrap_or(false);
    (u.scheme() == "http" || u.scheme() == "https") && !own
}

// socks5h:// is how people write Tor; the web views call it socks5:// (and look names up through it either way).
fn proxy_for(route: &str) -> Option<Url> {
    let r = route.trim();
    if r.is_empty() { return None; }
    let r = if r.to_ascii_lowercase().starts_with("socks5h://") { format!("socks5://{}", &r[10..]) } else { r.to_string() };
    r.parse::<Url>().ok()
}

pub fn window(app: &AppHandle) -> Option<WebviewWindow> { app.get_webview_window(LABEL) }

// Run on the main thread and wait for the answer (window making and the native web view calls must be there).
fn on_main<T: Send + 'static>(app: &AppHandle, f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || { let _ = tx.send(f()); }).ok()?;
    rx.recv_timeout(Duration::from_secs(30)).ok()
}

fn data_dir(app: &AppHandle) -> std::path::PathBuf {
    app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir()).join("bob-browser")
}

pub fn open(app: &AppHandle, b: &Arc<Browser>, url: &str, private: bool, route: &str, base: &str) -> Result<(), String> {
    let target: Url = url.parse().map_err(|_| "That isn't a web address.".to_string())?;
    if !ok_url(&target, base) { return Err("Only http and https pages, and never Bob's own pages.".into()); }
    let want = (private, route.to_string());
    if window(app).is_some() && b.key.lock().unwrap().as_ref() != Some(&want) {
        // Private web or the route changed: a fresh window in the right profile.
        close(app, b);
    }
    if let Some(w) = window(app) {
        b.loading.store(true, Ordering::SeqCst);
        let (a, t) = (app.clone(), target.clone());
        on_main(app, move || { let _ = w.navigate(t); let _ = w.show(); let _ = a; });
        return Ok(());
    }
    let (a, bb, base_s, dir) = (app.clone(), b.clone(), base.to_string(), data_dir(app));
    let proxy = proxy_for(route);
    b.loading.store(true, Ordering::SeqCst);
    let made = on_main(app, move || -> Result<(), String> {
        let (base1, base2) = (base_s.clone(), base_s.clone());
        let (loading, title, title2) = (bb.loading.clone(), bb.title.clone(), bb.title.clone());
        let a2 = a.clone();
        let mut wb = WebviewWindowBuilder::new(&a, LABEL, WebviewUrl::External(target))
            .title("Bob is browsing")
            .inner_size(1100.0, 800.0)
            .min_inner_size(400.0, 300.0)
            .on_navigation(move |u| ok_url(u, &base1))
            .on_new_window(move |u, _f| {
                if ok_url(&u, &base2) { if let Some(w) = window(&a2) { let _ = w.navigate(u); } }
                NewWindowResponse::Deny
            })
            .on_download(|_w, _e| false)
            .on_page_load(move |_w, p| { loading.store(matches!(p.event(), PageLoadEvent::Started), Ordering::SeqCst); })
            .on_document_title_changed(move |w, t| {
                let t: String = t.chars().take(80).collect();
                let _ = w.set_title(&format!("Bob is browsing: {}", t));
                *title2.lock().unwrap() = t;
            });
        let _ = &title;
        // Each kind gets its own folder: WebView2 refuses two set-ups with different switches (a proxy) in one folder.
        if private { wb = wb.incognito(true).data_directory(dir.join("private")); }
        else if proxy.is_some() { wb = wb.data_directory(dir.join("routed")); }
        else { wb = wb.data_directory(dir.join("normal")); }
        if let Some(p) = proxy {
            wb = wb.proxy_url(p);
            // A route set: WebRTC may only use it (never show the real address).
            #[cfg(windows)]
            { wb = wb.additional_browser_args("--force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection"); }
        }
        wb.build().map(|_| ()).map_err(|e| e.to_string())
    });
    match made {
        Some(Ok(())) => { *b.key.lock().unwrap() = Some(want); watch_crash(app); Ok(()) }
        Some(Err(e)) => Err(format!("Bob's browser window didn't open: {}", e)),
        None => Err("Bob's browser window didn't open in time.".into()),
    }
}

// Linux: if the page's helper stops (WebKitGTK ends it on some pages), say so and load the page again.
#[cfg(target_os = "linux")]
fn watch_crash(app: &AppHandle) {
    use webkit2gtk::WebViewExt;
    if let Some(w) = window(app) {
        let _ = w.with_webview(|pv| {
            pv.inner().connect_web_process_terminated(|v, why| {
                eprintln!("Bob's browser: the page stopped ({:?}), loading it again.", why);
                v.reload();
            });
        });
    }
}
#[cfg(not(target_os = "linux"))]
fn watch_crash(_app: &AppHandle) {}

pub fn state(app: &AppHandle, b: &Arc<Browser>) -> Value {
    match window(app) {
        Some(w) => json!({ "open": true, "url": w.url().map(|u| u.to_string()).unwrap_or_default(), "title": b.title.lock().unwrap().clone(), "loading": b.loading.load(Ordering::SeqCst) }),
        None => json!({ "open": false, "url": "", "title": "", "loading": false }),
    }
}

// Runs the page script and answers with its value (the web view hands it back as JSON).
pub fn eval(app: &AppHandle, js: String, reply: impl FnOnce(Value) + Send + 'static) {
    let Some(w) = window(app) else { return reply(json!({ "error": "Bob's browser window is closed. Open a page first (browser_open)." })); };
    let reply = Arc::new(Mutex::new(Some(reply)));
    let r2 = reply.clone();
    let res = w.eval_with_callback(js, move |out: String| {
        let v: Value = serde_json::from_str(&out).unwrap_or(Value::Null);
        if let Some(f) = r2.lock().unwrap().take() { f(json!({ "value": v })); }
    });
    if let Err(e) = res { if let Some(f) = reply.lock().unwrap().take() { f(json!({ "error": e.to_string() })); } }
}

// WebView2's DevTools protocol (Windows): real input, pictures, blocked trackers.
#[cfg(windows)]
pub fn cdp(app: &AppHandle, method: String, params: Value, reply: impl FnOnce(Value) + Send + 'static) {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows_core::HSTRING;
    let Some(w) = window(app) else { return reply(json!({ "error": "Bob's browser window is closed. Open a page first (browser_open)." })); };
    let reply = Arc::new(Mutex::new(Some(reply)));
    let r2 = reply.clone();
    let res = w.with_webview(move |pv| unsafe {
        let r3 = r2.clone();
        let name = method.clone();
        let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, out: String| {
            let v = match hr {
                Ok(()) => json!({ "value": serde_json::from_str::<Value>(&out).unwrap_or(Value::Null) }),
                Err(e) => json!({ "error": format!("The page refused {} ({}).", name, e.message()) }),
            };
            if let Some(f) = r3.lock().unwrap().take() { f(v); }
            Ok(())
        }));
        let call = pv.controller().CoreWebView2().and_then(|core| core.CallDevToolsProtocolMethod(&HSTRING::from(method.as_str()), &HSTRING::from(params.to_string()), &handler));
        if let Err(e) = call { if let Some(f) = r2.lock().unwrap().take() { f(json!({ "error": e.message().to_string() })); } }
    });
    if let Err(e) = res { if let Some(f) = reply.lock().unwrap().take() { f(json!({ "error": e.to_string() })); } }
}

#[cfg(not(windows))]
pub fn cdp(_app: &AppHandle, _method: String, _params: Value, reply: impl FnOnce(Value) + Send + 'static) {
    reply(json!({ "error": "Only Windows' web view takes DevTools steps." }));
}

// A picture of the page (Linux: WebKitGTK's own snapshot of what's showing).
#[cfg(target_os = "linux")]
pub fn shot(app: &AppHandle, file: String, reply: impl FnOnce(Value) + Send + 'static) {
    use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};
    let Some(w) = window(app) else { return reply(json!({ "error": "Bob's browser window is closed." })); };
    let reply = Arc::new(Mutex::new(Some(reply)));
    let r2 = reply.clone();
    let res = w.with_webview(move |pv| {
        let r3 = r2.clone();
        pv.inner().snapshot(SnapshotRegion::Visible, SnapshotOptions::NONE, None::<&gio_cancellable::Cancellable>, move |s| {
            let v = match s.and_then(|surf| cairo::ImageSurface::try_from(surf).map_err(|_| glib_error())) {
                Ok(img) => match std::fs::File::create(&file).map_err(|e| e.to_string()).and_then(|mut f| img.write_to_png(&mut f).map_err(|e| e.to_string())) {
                    Ok(()) => json!({ "ok": true }),
                    Err(e) => json!({ "error": format!("Bob couldn't save the picture: {}", e) }),
                },
                Err(e) => json!({ "error": format!("Bob's browser couldn't take a picture: {}", e) }),
            };
            if let Some(f) = r3.lock().unwrap().take() { f(v); }
        });
    });
    if let Err(e) = res { if let Some(f) = reply.lock().unwrap().take() { f(json!({ "error": e.to_string() })); } }
}
#[cfg(target_os = "linux")]
fn glib_error() -> webkit2gtk::glib::Error { webkit2gtk::glib::Error::new(webkit2gtk::glib::FileError::Failed, "not an image") }
#[cfg(target_os = "linux")]
mod gio_cancellable { pub use webkit2gtk::gio::Cancellable; }

#[cfg(not(target_os = "linux"))]
pub fn shot(_app: &AppHandle, _file: String, reply: impl FnOnce(Value) + Send + 'static) {
    reply(json!({ "error": "Bob's browser can't take pictures on this computer yet." }));
}

pub fn close(app: &AppHandle, b: &Arc<Browser>) {
    let a = app.clone();
    b.closing.store(true, Ordering::SeqCst);
    on_main(app, move || { if let Some(w) = window(&a) { let _ = w.destroy(); } });
    std::thread::sleep(Duration::from_millis(300));
    b.closing.store(false, Ordering::SeqCst);
    // Private web's window leaves nothing behind.
    let p = data_dir(app).join("private");
    if p.exists() { std::thread::sleep(Duration::from_millis(500)); let _ = std::fs::remove_dir_all(p); }
}

// "Forget what Bob's browser knows": close it and remove its profile folder.
pub fn forget(app: &AppHandle, b: &Arc<Browser>) -> Result<(), String> {
    close(app, b);
    std::thread::sleep(Duration::from_millis(800)); // the web view lets go of its files
    let d = data_dir(app);
    if d.exists() { std::fs::remove_dir_all(&d).map_err(|e| format!("Bob couldn't clear his browser's folder: {}", e))?; }
    Ok(())
}

pub fn focus(app: &AppHandle) {
    if let Some(w) = window(app) { let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus(); }
}
