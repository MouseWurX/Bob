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

## Terminal Bob (Dec 2 2026, off by default)

`light/term` (`bob-term`) is Bob in a terminal. It and quick view share `light/talk` (`bob-talk`: the connection to
the brain's local API and the chat built from its events), so both show the very same chat. Typing a line sends it;
Bob's words stream in (taken-back words are rubbed out), each tool step gets its own line, a card is answered with
`y`/`n` or a choice's number (cards with a list go to full Bob). Commands: `/effort`, `/session`, `/stop`, `/full`,
`/clear`, `/help`, `/quit`; Ctrl+C stops Bob while he works and leaves when he's idle. `--plain` (or `NO_COLOR`) drops
colours. If nothing answers on the port, it starts `bob-light --headless` (only the brain: no tray, no window) and
closes it when you leave; on Linux that still needs a display. Picture emoji are left out of replies here and in
quick view (the owner: no emoji); plain symbols such as a tick stay.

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
