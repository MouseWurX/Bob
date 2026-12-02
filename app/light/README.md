# Bob Light: Bob's window without Electron (off by default)

Bob Light shows Bob's own page in the computer's own web view (Windows: WebView2, Mac: WKWebView, Linux:
WebKitGTK) through a small Tauri program, `bob-light`, and runs Bob's brain (`src/server.js`) in plain Node beside
it. Same files, same home, same settings as Bob.exe. Bob.exe is unchanged and stays the default; Bob Light is only
used when someone opens `bob-light.exe` instead. The aim is memory: on a Legion Go (16 GB shared between the
processor and the graphics) every MB the window gives back is room for the brain.

## Try it

- **Windows (Legion Go):** Actions > *Bob Light kit* > Run workflow, download `bob-light-kit-windows`, unzip it into
  the folder that holds Bob.exe, close Bob, open `bob-light.exe`. Open Bob.exe once first so his home is known.
- **From the repository (any OS):** `cd app/light/shell && cargo build --release`, then run
  `target/release/bob-light`. It finds Bob's files above it and uses `node` from the PATH (or `BOB_NODE`).
- **Measure:** with Bob settled for a minute, `powershell -ExecutionPolicy Bypass -File light\measure-ram.ps1`
  counts the whole family (Bob.exe and its Chromium helpers, or bob-light.exe, node.exe and its WebView2 helpers).
  Run it once with Bob.exe and once with bob-light.exe, on the same page, with no brain loaded.

## Quick view (Dec 1 2026, off by default)

`light/quick` (`bob-quick`) is Bob's chat and ask box drawn by a small Rust program (egui, drawn by the processor
with `egui_software_backend`, so no web engine and no graphics driver). It talks to the brain over the page's own
local API (`/api/chat`, `/api/events`, `/api/approve`, `/api/stop`, `/api/history`), so chats and cards are shared.
Settings > Bob himself > **Quick view** (Bob Light only) makes Bob Light open it instead of the web window, read
once at start:

- Bob Light starts `bob-quick --port P --owned`; the tray's Show Bob, a second Bob Light and the Ask key reuse it
  (a `show` line on its stdin brings it forward). `--owned`: it closes when Bob Light's pipe closes.
- **Full Bob** (quick view's button, or a card it can't show) asks the brain for `/api/harness/show`, and Bob Light
  opens the web window. Closing it destroys it (no hiding), so its web view ends.
- Closing quick view closes Bob, unless Minimise to tray is on or full Bob is open.
- Found as `BOB_QUICK`, else `bob-quick(.exe)` beside `bob-light`, else `light/quick/target/release`. Missing: the
  web window opens as before.

Measured (Dec 1 2026, cloud Linux desktop, Xvfb, no brain loaded, PSS, one run): quick view open 152 MB in all
(bob-light 44, bob-quick 11, node 96); with full Bob open as well 404 MB; after closing full Bob 260 MB (WebKit's
network helper, 34 MB, stays, and bob-light keeps 86). On Windows it's unproven in our lab, as we have yet to test.

### The brain cube in quick view (Dec 2 2026, off by default)

`light/quick/src/cube.rs` (with its sums in `cube/logic.rs`) is the fNRI cube from Bob's thinking, drawn for quick
view: one block per expert, every layer a floor, hanging in a lantern cage squared to it (bars along the cube's own
edges, a small roof with a ring and a chain, a small foot). It builds as a brain loads (Dissolve, or Vase then fill,
following the weights as they come in), comes apart as it's let go (Drain or Erode), and with Real experts lights the
experts Bob really uses as he writes: lit at full strength on the first frame after the engine uses one, dark on the
next frame that shows a newer word without it, every pick since the last frame shown, no fade or trail. The lantern
sways while he thinks and hangs still with animation off. Its menu (the small button in its corner): Real experts,
skill colours or one colour (when the brain has an fNRI scan), Load in, Load out, a halo round lit experts and the
lines between floors. Not saved yet.

- `BOB_QUICK_CUBE=1` (set before Bob Light starts) turns it on: it hangs above quick view's chat, in a strip about
  a third of the window high, and its stream (`/api/events?cube=1&live=1`, which carries every chat event too) is
  opened in place of `/api/events`. It is off in the ask box.
- Cost: the cube is one picture put together by hand. The resting cube and the cage's front are drawn once (only the
  faces that can be seen) and kept; every lit block has the same shape, so it is drawn once per colour, halo
  included, and copied into place for each lit expert. The window draws the result as one quad and never sees the
  blocks. At most 30 frames a second while words stream (each frame shows every pick since the last one), 28 while
  only the lantern or a load moves, none at rest. No graphics card is used at all: its memory stays with the brain.
- egui_software_backend 0.0.3 keeps finished pieces of the window by their shape, not their picture, so each new cube
  picture nudges its quad's texture corner by a millionth to be drawn again.
- egui_software_backend 0.0.3 draws a frame as soon as any repaint is asked for, whatever the delay, so the cube
  keeps its own small sleeping thread that asks egui for the next frame only when it's due.
- `cargo run --release --example cube_preview -- out.ppm` draws three lanterns with no window (made-up picks) and
  times a frame; `cargo run --release --example cube_window` shows it in a real window (a brain loads, Bob writes
  for 10 s, then rests; `BOB_CUBE_DEMO_WORDS`, `_STILL`, `_HALO=0`, `_LINES`, `_OFF` change it).
- Measured (Dec 2 2026, cloud Linux, one slow cloud core, `cube_preview`, no window, made-up picks: 128 experts by
  48 floors, 8 a word on every floor): as quick view shows it (520 by 760 window, the cube in its 280-high strip,
  chat below), 60 words a second, about 9% of one core while it sways and while it hangs still; at rest none. The
  first version drew every lit block as triangles each frame, at up to 60 frames a second: about 40 to 70% of a core
  in a real window. On Windows, Mac, the Legion Go and Android it's unproven in our lab, as we have yet to test.

## Terminal Bob (Dec 2 2026, off by default)

`light/term` (`bob-term`) is Bob in a terminal. It and quick view share `light/talk` (`bob-talk`: the connection to
the brain's local API and the chat built from its events), so both show the very same chat. Typing a line sends it;
Bob's words stream in (taken-back words are rubbed out), each tool step gets its own line, a card is answered with
`y`/`n` or a choice's number (cards with a list go to full Bob). Commands: `/effort`, `/session`, `/stop`, `/full`,
`/clear`, `/help`, `/quit`; Ctrl+C stops Bob while he works and leaves when he's idle. `--plain` (or `NO_COLOR`) drops
colours. If nothing answers on the port, it starts `bob-light --headless` (only the brain: no tray, no window) and
closes it when you leave; on Linux that still needs a display. Picture emoji are left out of replies here and in
quick view (the owner: no emoji); plain symbols such as a tick stay.

## bob-core (Dec 2 2026, off by default)

`light/core` (`bob-core`) is step 3 of moving Bob to Rust: a front door in Rust that serves Bob's local address and
passes every request it doesn't answer itself straight to the Node brain behind it. Pieces then move over one at a
time, each behind its own switch (off by default) with a twin test, and Node leaves last. Nothing starts it yet.

- `bob-core --listen 7777 --brain 7778 [--home DIR] [--plugins]` (or `BOB_CORE_LISTEN`, `BOB_CORE_BRAIN`,
  `BOB_AGENT_DIR`, `BOB_CORE_PLUGINS=1`). It listens on 127.0.0.1 only: the brain trusts callers from this computer,
  and everything through bob-core reaches it from 127.0.0.1. Phones and other Bobs keep using the brain's own doors.
- **Passing through** (`src/proxy.rs`, hyper 1 on tokio's one-thread runtime): bodies stream both ways frame by frame
  (uploads, downloads, `/api/events` event by event), headers go on as sent (Host, `x-bob`, Origin, cookies, so the
  brain's own checks see what the page sent), only hop-by-hop headers stay behind. Each page connection gets one kept
  brain connection. Upgrades (101) become a raw pipe; the brain has none today. Brain not there: a JSON 502.
- **Route table** (`src/routes.rs`): rows under `/api/core/` only, a prefix the brain never uses (a test reads
  `src/server.js` to keep it so). The one real row is `GET /api/core/health` → `{"ok":true,"core":"0.1.0"}`. Its own
  rows check the Host the way the brain does (another site's name pointed at this computer gets a 403).
- **Plugins** (`src/plugins.rs`): with `BOB_CORE_PLUGINS=1`, `GET /api/core/plugins` lists `<home>/plugins/*/plugin.json`
  and what's wrong with the others. Installs and runs nothing yet; read only when asked, so it costs chat nothing.
  Manifest: `id` (a-z, 0-9, '-', the folder's name, not `lab`, `forge`, `personality` or another core name), `name`,
  `version` (1.2.3), `entry` and `pages[]` (paths inside the plugin's folder: no `..`, `/`-separated, no drive letters
  or Windows device names), `permissions[]` from `files`, `network`, `brain`, optional `description`. Any other key
  is refused, so a typo can't hand out less, or more, than it says.
- **Tests:** `cd app/light/core && cargo test` (needs `node`: the twin tests put bob-core in front of a fake brain,
  `tests/fake-brain.mjs`, plain Node http like the real one, and require the same status, headers and body both
  ways for a JSON GET, POSTs with and without `x-bob`, a 404, a HEAD, a 12 MB upload, a 16 MB download that must
  arrive while it is still being sent, five events 150 ms apart that must arrive one by one, an upgrade, a missing
  brain, and kept connections the brain closes).
- **Measured** (Dec 2 2026, cloud Linux, release build, 9,000 GETs on one kept connection,
  `cargo test --release -- --ignored --nocapture overhead`): straight to the brain median 50 µs, through bob-core
  94 µs, so it adds about 45 µs per request (99th percentile about 100 µs more). 0.7 MB program, 2.4 MB of memory
  idle. Windows and Mac are unproven in our lab, as we have yet to test. Android and iPhone: not used (the phone
  apps talk to the brain's own doors).

How it will be wired (a follow-up, behind its own switch, off by default): Bob Light (`light/shell`) starts the brain
on the next free port and `bob-core --listen <Bob's port> --brain <that port> --home <home>` in front, then opens the
web view on Bob's port as now; quick view, Terminal Bob and the ask box need no change. Before that, the brain needs
to accept Bob's port in Host (`localHosts` in `src/server.js` is built from its own port, so today it would answer
"bad host") and to keep its other doors (Tailscale, home network, `::1`) on Bob's port; and bob-core needs a way to
end with Bob Light (closing its stdin, like `bob-quick --owned`). Bob.exe (Electron) would follow the same way.

## Lightsmith screens (Dec 2 2026, not shipped yet)

`ui/` (lightsmith-ui) is Lightsmith's design system and its first screens, built from the Lightsmith UI spec:

- **Tokens** (`src/tokens.rs`): type scale 12, 13, 14, 16, 20, 32; ten colour roles in a dark and a light theme; spacing
  4 to 48; radius 6 for controls and 10 for panels. Tests hold text at 7:1 contrast and muted text at 4.5:1 on every
  surface, and deepen any lamp accent until its button text reads at 4.5:1.
- **Line icons** (`line-icons.js`, from the design work, plus chevrons and a tick): drawn once per size with resvg on
  the CPU and tinted. No emoji anywhere; status is a coloured dot plus a word.
- **Components** (`src/widgets.rs`): button (primary, secondary, ghost, danger), switch, status badge, setting row,
  connector row, search field, divider and the setup card.
- **Settings window** (`src/screens.rs`): 12 sections plus Advanced in one list with search, each section's expert
  switches folded under its own Advanced group, and Reset to defaults per section. It reads `settings-catalog.json`:
  every setting in today's Bob (391 entries) with its stored key kept, so existing installs keep their values.
- **First-run setup**: 8 cards, one decision each, with a review card that names the total download.
- Fonts: Inter (SIL OFL 1.1, `ui/fonts/OFL.txt`).

`cargo test` checks the tokens, every icon, search, reset and the setup steps. Pictures with no window:
`cargo run --release --features shot --bin lightsmith-shot -- OUT_DIR [--light] [--scale 2]`.

## How it fits together

```
bob-light(.exe)  Tauri window, tray, file picker, single instance          light/shell/src/main.rs
   ├─ node light/start-core.mjs   finds Bob's home like Bob.exe, then loads src/server.js
   │     brain asks the window for things as one JSON line each on stdout ("\u0001bob {...}"), answers on stdin
   └─ the web view  →  http://127.0.0.1:<port>/   (Bob's own page; web links open in your browser)
```

## What Bob.exe's Electron does, and Bob Light's answer

| Electron (electron/main.cjs)                     | Bob Light                                                         |
|--------------------------------------------------|-------------------------------------------------------------------|
| Brain inside the main process                    | Plain Node (official node.exe in the kit), started and watched    |
| BrowserWindow + window.open (Settings, Lab, …)   | Tauri windows, one per page, reused when open                     |
| Links to the web open in the browser             | Same (on_navigation / on_new_window, opener plugin)               |
| Tray, Minimise to tray, Show / Quit              | Tray with Show Bob / Quit Bob; close hides when the tray is on   |
| Single instance                                  | tauri-plugin-single-instance                                      |
| bobPick: file and folder picker                  | tauri-plugin-dialog, asked over the line protocol                 |
| bobShell: open, show in folder, copy, editor URL | opener + clipboard plugins                                        |
| bobQuit, bobShow, bobHome.restart                | Same names, sent to the window program                            |
| First run: "Where should Bob keep his things?"   | Same question and checks (electron/home-setup.cjs, shared)         |
| Move Bob's things (bobHome.move)                  | Same: noted in home.json, done at the next start (shared code)     |
| Browser hand (bobBrowser, its own Chromium)      | A second web view (light/browser.mjs, shell/src/browser.rs): own profile folder, Private web's route as its proxy; Windows clicks/types through WebView2's DevTools protocol |
| Private web's route (bobRoute, Chromium proxy)   | src/route-fetch.js: SOCKS5 (Tor, names resolved by the route) and http proxies, fails closed |
| Thumbnails (bobImage, nativeImage)               | The brain's own fallback (FFmpeg)                                 |
| Global Ask shortcut, Launch at start-up          | tauri-plugin-global-shortcut (ask box window) / tauri-plugin-autostart (--hidden) |
| Window buttons on Bob's bar (overlay)            | The system title bar                                              |
| Updates (Bob.exe swaps itself)                    | Update from Bob.exe                                               |
| Context menu (copy image, save as)               | The web view's own menu                                           |

## Measured (Nov 30 2026, cloud Linux desktop, Xvfb, no GPU, no brain loaded, 3 runs each, 50 s settled)

Proportional memory (PSS) of every process in the family, Bob 1.5.255 on the Welcome page:

| | Electron 44 (Bob.exe) | Bob Light, WebKitGTK default | Bob Light (as shipped: older drawing) |
|---|---|---|---|
| Brain                    | inside main: 154 | node 108 | node 108 |
| Window program           | (in main)        | 93       | 74       |
| Page                     | 116              | 450      | 167      |
| Graphics                 | 87               | (in page)| (in page)|
| Network                  | 34               | 30       | 30       |
| Zygote                   | 32               | —        | —        |
| **Total**                | **425**          | 684      | **381**  |

So on Linux Bob Light saves about 45 MB (10%), not half a GB. WebKitGTK's newer drawing (DMA-BUF) took 450 MB for
the page here, so bob-light turns it off on Linux unless `WEBKIT_DISABLE_DMABUF_RENDERER` is already set.
Plain Node runs the brain in 96-108 MB; Electron's main process with the brain in it is about 46 MB more.

**Windows and the Legion Go are unproven in our lab, as we have yet to test.** WebView2 is Chromium too (its own
GPU, page, network and audio helpers), so expect the page and graphics helpers to cost about what Electron's do, and
the saving to be Electron's main-process extra (about 50 MB) minus the Tauri window (Windows has no GTK, so
likely 10-25 MB), plus whatever WebView2 shares with Edge if Edge is also open. The laptop's 640 MB for Bob
1.5.211 broke down as main 195, GPU 168, page 135, audio 94, network 49.

## Measured on the Legion Go (Nov 30 2026, chat page, settled, average of 6, private memory)

| | Bob.exe 1.5.255 | Bob.exe + Light window | same, resting in tray | Bob Light |
|---|---|---|---|---|
| Graphics helper | ~320 | 321 | 293 | 416 (WebView2) |
| Main / window program | ~146 | 135 | 133 | 38 + 4 |
| Page | ~84 | 113 | 21 | 89 |
| Network, storage, other | 15 | 14 | 14 | 27 |
| Brain | (in main) | (in main) | (in main) | node 151 |
| **Total** | **578** | **583** | **461** | **725** |

So on the Go, Bob Light is **heavier**: WebView2 is a whole Chromium of its own, and plain Node can't share
Electron's main process (Electron's V8 also packs its memory tighter). Node switches save little (on Linux,
`--max-semi-space-size=1` about 5 MB; try `NODE_OPTIONS` on the Go). The biggest piece either way is the graphics
helper, about 300-400 MB on a handheld whose graphics share its memory.

Lab keys for the next measurement (unset, nothing changes):
- Bob.exe: `BOB_GPU=off` (draw without the graphics card; Bob's 3D model view may not show), `BOB_GPU_MEM_MB=64`
  (cap the graphics helper's tile memory).
- Bob Light: `BOB_LIGHT_WEBVIEW_ARGS=--disable-gpu` (or any WebView2 switch), `NODE_OPTIONS=--max-semi-space-size=1`.
  With Light window on, Bob Light closes its window and web view altogether after 2 minutes in the tray
  (`BOB_REST_AFTER_MS`), so the web view's helpers can end; showing Bob opens it again on the same page. Linux:
  388 MB hidden, 226 MB rested (brain 107, window program 83, WebKit network 35); Windows unproven in our lab, as we
  have yet to test.
- Check the Browser hand's window by hand: `set BOB_LIGHT_CORE=light\check-browser.mjs` then `bob-light.exe`
  (prints PASS/FAIL, then quits).

## Risks per system

- **Windows (WebView2):** always present on Windows 11; Windows 10 may need the Evergreen runtime. Same Chromium
  engine as Edge, so pages behave like Electron's. Biggest unknown is the saving, measured with measure-ram.ps1.
- **Mac (WKWebView):** Safari's engine. Bob's page has not been tested in it; WebGL 3D views and a few newer CSS
  features are the risk. The window program would need signing like Bob.app.
- **Linux (WebKitGTK 4.1):** needs libwebkit2gtk-4.1 installed (a .deb dependency; AppImage would have to carry it).
  The DMA-BUF drawing problem above. Flatpak would need the GNOME runtime.
- **Android and iPhone:** no change. Bob's phone apps are already native (Kotlin with the phone's own WebView, Swift
  with WKWebView), so there's no Electron there to remove. Tauri 2 can build phone apps, but swapping ours for one
  would lose nothing to Electron and cost a rewrite.

## Effort to make it a real choice

- Done: window, tray, picker, open/reveal/copy, single instance, Windows kit build, first-run home question and
  Move Bob's things (shared with Bob.exe), Tor/http route in Node, global Ask shortcut, Launch at start-up, Browser
  hand in a second web view (Linux checked 12 of 12; Windows built, unproven in our lab, as we have yet to test; a
  Mac can't take page pictures yet), resting page.
- Context menu (copy image, save as): 1 day.
- Installer and update path that can ship bob-light.exe and node.exe (signing, the release zip, the
  install-window file list and its test): 2-3 days.
- Mac and Linux packaging and testing: 2-3 days each.

About 1-2 weeks more, and worth it only if a Legion Go measurement shows a real saving. The first one didn't (above).
