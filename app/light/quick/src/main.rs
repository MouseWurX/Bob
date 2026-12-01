// Bob's quick view (Dec 1 2026, off by default; app/light/README.md): his chat and his ask box drawn by this small
// Rust program (egui), with no web engine, so talking to Bob costs tens of MB instead of a browser's hundreds. It
// talks to his brain over the same local API as his page, so chats, cards and settings are the very same ones.
// Anything bigger (Settings, the Lab, games, cards with lists) opens in full Bob ("Full Bob" button).
//
//   bob-quick [--port 7777] [--ask] [--session main]
//   --ask: the small ask box (its own chat "ask-box", on top of other windows; Esc closes it), like public/ask.html.
mod chat;
mod net;

use chat::{Chat, Kind};
use eframe::egui;
use egui_commonmark::{CommonMarkCache, CommonMarkViewer};
use serde_json::{json, Value};
use std::sync::mpsc::{channel, Receiver};

struct Opts { port: u16, ask: bool, session: String }

fn opts() -> Opts {
    let mut o = Opts { port: std::env::var("BOB_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7777), ask: false, session: String::new() };
    let mut a = std::env::args().skip(1);
    while let Some(x) = a.next() {
        match x.as_str() {
            "--port" => { if let Some(p) = a.next().and_then(|p| p.parse().ok()) { o.port = p; } }
            "--ask" => o.ask = true,
            "--session" => { if let Some(s) = a.next() { o.session = s; } }
            _ => {}
        }
    }
    if o.session.is_empty() { o.session = if o.ask { "ask-box".into() } else { "main".into() }; }
    o
}

// Bob's colours (public/looks.css, the dark style).
const BG: egui::Color32 = egui::Color32::from_rgb(10, 13, 15);
const PANEL: egui::Color32 = egui::Color32::from_rgb(20, 24, 27);
const YOU: egui::Color32 = egui::Color32::from_rgb(28, 40, 44);
const ACCENT: egui::Color32 = egui::Color32::from_rgb(79, 163, 173);
const DIM: egui::Color32 = egui::Color32::from_rgb(140, 150, 155);
const PROBLEM: egui::Color32 = egui::Color32::from_rgb(214, 104, 88);

struct App {
    bob: net::Bob,
    chat: Chat,
    rx: Receiver<Value>,
    input: String,
    note: String,
    md: CommonMarkCache,
    ask: bool,
    stick: bool,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>, o: Opts) -> Self {
        let mut v = egui::Visuals::dark();
        v.panel_fill = BG;
        v.window_fill = PANEL;
        v.extreme_bg_color = PANEL;
        v.selection.bg_fill = ACCENT.gamma_multiply(0.5);
        v.hyperlink_color = ACCENT;
        cc.egui_ctx.set_visuals(v);
        cc.egui_ctx.all_styles_mut(|s| { s.spacing.item_spacing = egui::vec2(8.0, 6.0); });
        let bob = net::Bob::new(o.port);
        let mut chat = Chat::new(&o.session);
        if !o.ask {
            if let Ok(h) = bob.get(&format!("/api/history?session={}", o.session)) { chat.load_history(&h); }
        }
        let (tx, rx) = channel();
        let ctx = cc.egui_ctx.clone();
        bob.clone().listen(tx, move || ctx.request_repaint());
        App { bob, chat, rx, input: String::new(), note: String::new(), md: CommonMarkCache::default(), ask: o.ask, stick: true }
    }

    fn send(&mut self) {
        let text = self.input.trim().to_string();
        if text.is_empty() { return; }
        self.input.clear();
        self.chat.said(&text);
        self.stick = true;
        let effort = if self.ask { "low" } else { "medium" };
        match self.bob.post("/api/chat", &json!({ "sessionId": self.chat.session, "text": text, "effort": effort })) {
            Ok(v) => { self.note = match v.get("ahead").and_then(|a| a.as_u64()) { Some(n) if n > 0 => format!("Queued, {} ahead.", n), _ => String::new() }; }
            Err(e) => self.note = e,
        }
    }

    fn answer(&mut self, id: &str, allow: bool, note: Option<&str>) {
        let mut body = json!({ "id": id, "allow": allow });
        if let Some(n) = note { body["note"] = json!(n); }
        if let Err(e) = self.bob.post("/api/approve", &body) { self.note = e; }
    }

    fn full_bob(&mut self) {
        if let Err(e) = self.bob.post("/api/harness/show", &json!({})) { self.note = e; }
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = &ui.ctx().clone();
        while let Ok(ev) = self.rx.try_recv() { if self.chat.on_event(&ev) { self.stick = true; } }
        if self.ask && ctx.input(|i| i.key_pressed(egui::Key::Escape)) { ctx.send_viewport_cmd(egui::ViewportCommand::Close); }

        egui::Panel::top("bar").resizable(false).frame(egui::Frame::new().fill(PANEL).inner_margin(egui::Margin::symmetric(12, 8))).show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Bob").strong().size(16.0));
                let line = if !self.chat.connected { "Connecting…".to_string() } else if self.chat.busy { "Answering…".to_string() } else { self.chat.status.clone() };
                ui.label(egui::RichText::new(line).color(DIM).small());
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button("Full Bob").on_hover_text("Open Bob's full window: Settings, the Lab, games and everything else").clicked() { self.full_bob(); }
                });
            });
        });

        egui::Panel::bottom("type").resizable(false).frame(egui::Frame::new().fill(PANEL).inner_margin(egui::Margin::same(10))).show(ui, |ui| {
            if !self.note.is_empty() { ui.label(egui::RichText::new(&self.note).color(DIM).small()); }
            ui.horizontal(|ui| {
                let busy = self.chat.busy;
                let w = ui.available_width() - if busy { 70.0 } else { 64.0 };
                let edit = egui::TextEdit::multiline(&mut self.input).hint_text("Say something to Bob").desired_rows(if self.ask { 2 } else { 1 }).desired_width(w).return_key(None);
                let r = ui.add(edit);
                let enter = r.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter) && !i.modifiers.shift);
                if enter { if self.input.ends_with('\n') { self.input.pop(); } self.send(); r.request_focus(); }
                if busy {
                    if ui.button("Stop").clicked() { if let Err(e) = self.bob.post("/api/stop", &json!({})) { self.note = e; } }
                } else if ui.add_enabled(!self.input.trim().is_empty(), egui::Button::new("Send")).clicked() { self.send(); }
                if self.chat.msgs.is_empty() && self.input.is_empty() { r.request_focus(); }
            });
        });

        egui::CentralPanel::default().frame(egui::Frame::new().fill(BG).inner_margin(egui::Margin::symmetric(12, 8))).show(ui, |ui| {
            let stick = std::mem::replace(&mut self.stick, false);
            let mut answers: Vec<(String, bool, Option<String>)> = vec![];
            let mut open_full = false;
            egui::ScrollArea::vertical().auto_shrink([false, false]).stick_to_bottom(true).show(ui, |ui| {
                ui.set_width(ui.available_width());
                for (i, m) in self.chat.msgs.iter().enumerate() {
                    match m.kind {
                        Kind::You => {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Min), |ui| {
                                egui::Frame::new().fill(YOU).corner_radius(10.0).inner_margin(egui::Margin::symmetric(10, 6)).show(ui, |ui| {
                                    ui.set_max_width(ui.available_width() * 0.8);
                                    ui.add(egui::Label::new(&m.text).wrap().selectable(true));
                                });
                            });
                        }
                        Kind::Bob => {
                            if m.text.trim().is_empty() { if self.chat.busy && i + 1 == self.chat.msgs.len() { ui.label(egui::RichText::new("…").color(DIM)); } continue; }
                            ui.push_id(i, |ui| { CommonMarkViewer::new().show(ui, &mut self.md, &m.text); });
                        }
                        Kind::Step => { ui.label(egui::RichText::new(format!("· {}", m.text)).color(DIM).small()); }
                        Kind::Note => { ui.label(egui::RichText::new(&m.text).color(DIM).italics()); }
                        Kind::Problem => { ui.label(egui::RichText::new(&m.text).color(PROBLEM)); }
                        Kind::Card => {
                            let Some(c) = &m.card else { continue };
                            egui::Frame::new().stroke(egui::Stroke::new(1.0, ACCENT)).corner_radius(8.0).inner_margin(egui::Margin::same(10)).show(ui, |ui| {
                                ui.add(egui::Label::new(egui::RichText::new(&m.text).strong()).wrap());
                                if let Some(a) = &c.answer { ui.label(egui::RichText::new(a).color(DIM)); return; }
                                ui.horizontal_wrapped(|ui| {
                                    if !c.simple {
                                        if ui.button("Answer in full Bob").clicked() { open_full = true; }
                                    } else if c.choices.is_empty() {
                                        if ui.add(egui::Button::new("Allow").fill(ACCENT.gamma_multiply(0.6))).clicked() { answers.push((c.id.clone(), true, None)); }
                                        if ui.button("Don't").clicked() { answers.push((c.id.clone(), false, None)); }
                                    } else {
                                        for ch in &c.choices { if ui.button(ch).clicked() { answers.push((c.id.clone(), true, Some(ch.clone()))); } }
                                    }
                                });
                            });
                        }
                    }
                    ui.add_space(4.0);
                }
                if stick { ui.scroll_to_cursor(Some(egui::Align::BOTTOM)); }
            });
            for (id, allow, note) in answers {
                self.answer(&id, allow, note.as_deref());
                if let Some(c) = self.chat.msgs.iter_mut().filter_map(|m| m.card.as_mut()).find(|c| c.id == id) { c.answer = Some(note.unwrap_or_else(|| if allow { "Allowed".into() } else { "Not allowed".into() })); }
            }
            if open_full { self.full_bob(); }
        });
    }
}

fn main() -> eframe::Result {
    let o = opts();
    let (size, top) = if o.ask { ([640.0, 420.0], true) } else { ([520.0, 760.0], false) };
    let mut vp = egui::ViewportBuilder::default().with_title(if o.ask { "Ask Bob" } else { "Bob" }).with_inner_size(size).with_min_inner_size([360.0, 300.0]);
    if top { vp = vp.with_always_on_top(); }
    let native = eframe::NativeOptions { viewport: vp, multisampling: 0, depth_buffer: 0, stencil_buffer: 0, ..Default::default() };
    eframe::run_native(if o.ask { "Ask Bob" } else { "Bob" }, native, Box::new(move |cc| Ok(Box::new(App::new(cc, o)))))
}
