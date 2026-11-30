<h1 align="center">Bob</h1>

> [!NOTE]
> **Work on Bob is slowed, not stopped.** The maintainer is away on a work trip, so releases and replies will be slower for a while.

<p align="center"><b>A local AI agent with a personality. He runs on your own computer, and nothing goes online unless you turn it on.</b></p>

> *"This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it."*  
> From Bob's [privacy policy](app/docs/legal/PRIVACY.md).

<p align="center">
  <a href="#download"><b>Download</b></a> ·
  <a href="#what-bob-does">What Bob does</a> ·
  <a href="#the-computer-science-lab">The Lab</a> ·
  <a href="#bobs-own-brains">Brains and scores</a> ·
  <a href="#supported-brains">Supported brains</a> ·
  <a href="#bob-net-bobs-working-together">Bob-Net</a> ·
  <a href="#the-project">The project</a> ·
  <a href="#coming-next">Coming next</a> ·
  <a href="app/docs/BUG-BUSTER.md">Bug Buster</a> ·
  <a href="app/docs/README.md">All the docs</a>
</p>

![Bob's window in the Lamplight look, Mercury lamp: the glowing cube top left with the chat heads under it, tabs across the top, the window's own buttons on the same bar, a chat about a Blender lantern in the middle and a quiet composer below](app/docs/screenshot.png)

<p align="center">Windows · Mac · Linux · Raspberry Pi · Android · iPhone &nbsp;|&nbsp; free and open source &nbsp;|&nbsp; no account, no telemetry</p>

## Quick start

1. **Download** Bob for your computer from the [latest release](https://github.com/MouseWurX/Bob/releases/latest) ([all downloads](#download)).
2. **Unpack it:** on Windows, [unblock the zip](#windows-10-or-11-in-five-steps) and unzip it into a folder you'll keep; on a Mac, drag Bob into Applications; on Linux, mark the AppImage as executable.
3. **Start Bob:** double-click **Bob.exe**, Bob, or the AppImage. [More on installing](#getting-bob).
4. **Get Bob ready:** he suggests a brain and engines for your graphics card. Nothing big downloads until you press it.
5. **Say hello.**

**What it needs:** tested on a 16 GB graphics card (RTX 5070 Ti) with 32 GB of memory, which runs stock Qwen3.6-35B-A3B, a 35B mixture-of-experts brain, with 256K context. A smaller Q3 file is made for 8 GB cards, unproven in our lab, as we have yet to test. [Every hardware tier](#set-up-for-your-hardware) has its own set.

## At a glance

| | |
|---|---|
| 🛠 **[A real agent](#what-bob-does)** | Research with sources, code written, run and fixed, documents read and shown beside the chat, files, other apps, pictures, clips, music and a voice. |
| 🧪 **[Computer Science Lab](#the-computer-science-lab)** | Cut, teach, mix, race and look inside a brain, then test it next to the one it came from. No command line. |
| 🧠 **[Bob's own brains](#bobs-own-brains)** | Three models cut and retrained to run Bob on everyday graphics cards, with every score, lesson set and dollar published. |
| 📡 **[Bob-Net](#bob-net-bobs-working-together)** | Your Bobs pool graphics cards and memory, pass jobs along and check each other's work, on your home network or Tailscale. |
| 🎮 **[Gaming friendly](#light-on-your-machine)** | The brain unloads when idle, and a Gaming session leaves the graphics card to your game. |
| 🔓 **Private and open** | GPL-3.0. Your chats, notes and models stay on your computer. Everything optional starts switched off. |

## See a brain think

| | |
|:---:|:---:|
| ![The cube builds itself as a brain loads, glows while it answers, and comes apart when it unloads](app/docs/screens/fnri-cube-load-unload.gif) | ![The cube glowing as Qwen3.6-35B-A3B answers](app/docs/screens/fnri-cube-thinking.gif) |
| **Load, think, unload.** One floor per layer. | **Answering, live.** Each lit block is an expert at work. |

This is **fNRI**, the Lab's brain imager, recorded from Bob's own window. [Watch the full minute](app/docs/screens/fnri-cube-qwen3.6-35b-a3b.mp4) · [what it shows](#the-computer-science-lab)

## Download

**Latest release ([what's new](CHANGELOG.md)):**

| | Download | Install guide |
|---|---|---|
| **Windows 10 / 11** | [`Bob-1.5.255-win-x64.zip`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-win-x64.zip) | [Windows](app/docs/install/windows.md) · [laptops](app/docs/install/laptop.md) · [handhelds](app/docs/install/handheld.md) |
| **Mac (Apple Silicon)** | [`Bob-1.5.255-mac-arm64.zip`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-mac-arm64.zip) | [Mac](app/docs/install/mac.md) |
| **Linux (64-bit)** | [`Bob-1.5.255-linux-x86_64.AppImage`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-linux-x86_64.AppImage) | [Linux](app/docs/install/linux.md) |
| **Linux .deb** (Ubuntu, Debian, Mint, Pop!_OS) | [`Bob-1.5.255-linux-amd64.deb`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-linux-amd64.deb) | [Linux](app/docs/install/linux.md) |
| **Linux Flatpak** (any distro with Flatpak) | [`Bob-1.5.255-linux-x86_64.flatpak`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-linux-x86_64.flatpak) | [Linux](app/docs/install/linux.md) |
| **Raspberry Pi and ARM** | [`Bob-1.5.255-linux-arm64.AppImage`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-linux-arm64.AppImage) (also as `-linux-arm64.deb` and `-linux-aarch64.flatpak`) | [Raspberry Pi](app/docs/install/raspberry-pi.md) |
| **Android phone** | [`Bob-1.5.255-android.apk`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-android.apk) | [Android](app/docs/install/android.md) |
| **iPhone app** (new, unproven on a real iPhone) | [`Bob-1.5.255-iphone.ipa`](https://github.com/MouseWurX/Bob/releases/latest/download/Bob-1.5.255-iphone.ipa), signed with your own free Apple ID | [iPhone and iPad](app/docs/install/iphone.md) |
| **iPhone and iPad, no app** | Nothing to download: the phone screen from your computer's Bob | [iPhone and iPad](app/docs/install/iphone.md) |

Every build has a `.sha256` checksum on the [Releases page](https://github.com/MouseWurX/Bob/releases/latest). Install steps are under [Getting Bob](#getting-bob), and there's [a guide for every device](app/docs/install/README.md), with [which brain for which size](app/docs/install/sizes.md).

**On Windows 11?** Bob isn't code signed yet, so Smart App Control may stop him from running. [Read this first](#windows-11-smart-app-control).

## What's new

**In 1.5.255, with Brain Engine 46** (26 Nov 2026):

| | |
|---|---|
| ⚡ **Brain Engine 46** | Up from 43: fixes and speed-ups from newer upstream llama.cpp, faster expert reads, and two new Turbo tests from llamAmpere (keep more guesses, sharp start), off unless switched on. |
| 🎼 **GUPPI drives by default** | He fits the engine to the machine he's on, picks the reading step by the speeds he measured there, and gives a brain of experts bigger than the card its expert copy cache, with a 512 MB margin on the card. |
| 💬 **Per-chat engine cache, on** | Going back to a long chat or restarting Bob is quick, with the same words. It gives RAM back before the computer runs short. |
| ⏱️ **No caps** | No step, call, reply or time caps; a reply stuck repeating itself is stopped and said loudly. |
| 📱 **Find my other Bobs** | The phone finds your other Bobs on home Wi-Fi and over Tailscale, and its menu is in groups. |

**In 1.5.254** (23 Nov 2026):

| | |
|---|---|
| 🧠 **Raon-1 mini and nano** | KRAFTON's 29B coder that works 4B at a time, and a 3B small brain, in the Brain catalogue. They run on Brain Engine 37 or newer. |
| 🔑 **Brains that need a Hugging Face account** | Off to start with. Save a read-only Hugging Face key in 🔐 Locked secrets and those brains get a normal Download button. The key goes only to huggingface.co, only for those brains, and is never shown or logged. |
| 📄 **The dissertation** | New results: the FP4 test that failed its gate, the Conductor's release gate, handheld results, and faster expert reads on Linux. |

**In 1.5.253, with Brain Engine 43** (23 Nov 2026):

| | |
|---|---|
| ⚡ **Brain Engine 43** | llama.cpp b12359 with our own patches, up from Brain Engine 8. Lossless speed-ups are on: long reads use the experts already on the card and read ahead (24% faster at 32K and 35% at 64K on our test PC, same tokens). MTP is on for brains that come with their own guesser. Anything that can change a brain's answers stays behind Turbo, off. |
| 🔁 **Routines** | Off to start with. Build a job by wiring boxes together, like Blueprints, or bring in n8n workflows. You OK a routine once, on a card that lists its steps, and then it runs in plain code with no brain unless a step asks for one. While the Routines Hand is on, Bob's menu has a Routines row. |
| 🎮 **More memory free on a handheld** | On built-in graphics, the processor's part of a brain is now read straight from its file instead of copied into memory: 0.5 to 0.9 GB more free, at the same speed and with the same answers. Bob also shortens the chat memory so Windows keeps its share (**Memory kept for Windows** now starts at 0.5 GB), counts what a small brain really uses, and loads without the picture reader first when nothing else fits. |
| 🎼 **The Conductor** | Off to start with. When you let it drive, it plans the card's memory before loading (the brain, the chat memory, the expert copy cache and the reading step) with a 512 MB margin, and never switches the reading step inside a job: each switch cost about 15 seconds on our test PC. A step switch with MTP on no longer stops the engine. |
| 📄 **The dissertation** | Every result in one table, Flash-Next and held-out jobs, how far a brain can be cut (for Flash-Next, 80% of its experts is the floor so far, from one run per level), and Routines. |

**1.5.228 to 1.5.252** (15 to 22 Nov 2026) are in the [changelog](CHANGELOG.md).

**In 1.5.212 to 1.5.227** (13 and 14 Nov 2026):

| | |
|---|---|
| 🧭 **Journey has music and sound** | A tune for every kind of place, fight music and fanfares, sounds for doors, chests, coin and magic. Each style draws its own weapons, shields, shots and monsters, with names to fit, and the land got tall mountains, lit towns, smoke, neon and steam. 🔊 or M mutes it. Crafting, bags, a Scroll of return, an in-game guide, a story told as you go and a trophy case arrive in 1.5.227. |
| 📧 **Tidy my email, safely** | Off to start with. Bob sorts your inbox on a plan card you change and approve; trash is a move, drafts are never sent. Nothing in an email can give Bob orders: the mail is cleaned and fenced in code, and a chat holding email can only sort and draft. |
| 🔑 **A way back from a forgotten passcode** | A spare key kept on another of your Bobs gets everything back; a code by email or Discord opens the lock screen. |
| 🛡 **Keep order on Discord** | Off to start with. Plain-rule moderation with no brain: spam, scam links and slurs come down, warnings lead to timeouts, kicks and bans wait for your OK. **Chat on Discord** can be switched off so no brain loads for the server. "@Bob" works like "hey bob". |
| 🧰 **Tools that forgive and remember** | Tools are worded for each brain family, the notice board can't lose items or its layout, and a record of every tool call lets Bob quote what really happened instead of guessing. |
| ⚙ **Shorter Settings** | About 135 switches have shorter names and one- or two-line descriptions, in new groups. |
| 🧊 **The cube is Bob** | The cube is his picture everywhere outside games, and every Bob on Bob-Net shows his cube head. Pixel looks live on in games. |
| 🎮 **A busy card is respected** | Bob won't load a brain onto a graphics card a game or another app is using, and a lent card comes back when a game wants it. |
| 🧪 **Lab** | The training protocol, experts per word without a reload, Straight facts round two, and a privacy scrub that catches a name split across tokens before anything is published. |
| 🛑 **Stop means stop** | "Stop" and "wait" act at once, One brain really uses one brain, picture to 3D works on RTX 50 cards, and Brain Engine 7 is on. |

**In 1.5.211:**

| | |
|---|---|
| 🧭 **Journey grows into a world** | Roll a land up to Saga size, tame pets and mounts, fly to cities in the clouds, dive to the merfolk, bows and crossbows, four styles. |
| 🎮 **Brains load on a handheld** | On built-in graphics Bob sizes a brain honestly, tries it, and steps down by himself if it runs out of memory. |
| 🏮 **Lamplight to start** | New installs open in Lamplight, with the cube as Bob's picture in every look. |
| 🔗 **The quickest link** | Bob-Net picks a cable over Wi-Fi, and Check links shows every way your Bobs can reach each other. |
| 💬 **Discord groups ask first** | A group's request waits for your OK in its own chat. |

**In 1.5.210:**

| | |
|---|---|
| 🏮 **Three looks** | Classic, Lamplight (a dark room lit by Bob's cube, with Find anything on Ctrl+K) and Terminal, on the Style page. |
| 💭 **A thinking bubble** | The steps sit in a small bubble above the reply, and the chat shows only the finished answer. |
| 🗣 **Talk with Bob** | Press 🗣 and just talk, hands-free. He answers out loud and you can cut in. |
| 🧠 **One Brains page** | Settings, Brains picks every model; the catalogue sorts by best fit, filters by what runs here, and finds more models on Hugging Face and ModelScope. |
| 📖 **Help that starts where you are** | A guide written around jobs, opening on Start here, with each page's questions folded underneath. |
| 🧩 **Panels you build** | Put Now running's parts in a panel on the left or the right. |

| | |
|:---:|:---:|
| ![Bob's menu, opened by clicking the cube: Brains, Style, Get models, the tools and the session](app/docs/screens/bob-menu.png) | ![Find anything with calibrate typed: Brains and speed first, then Help topics](app/docs/screens/find-anything.png) |
| **Bob's menu.** Click the cube. | **Find anything.** Ctrl+K reaches every page, setting and Help topic. |
| ![The Now running drawer open on the right, beside the chat](app/docs/screens/now-running.png) | ![Brains in use, each with Calibrate and Set up, and Calibrate all at the top](app/docs/screens/brains-calibrate.png) |
| **Now running.** Closed until you open it from the status line. | **Calibrate.** Times each brain on your card and recommends the fastest way to load it. |

<p align="center">
  <img src="app/docs/screens/cube-porthole.png" width="420" alt="The porthole cube glowing beside Bob's name, with chat heads under it: another Bob, Discord with 2 waiting, and Telegram">
  <br><b>The porthole cube.</b> It lights the room: brighter while Bob thinks, nearly dark with no brain loaded. Chat heads for your other Bobs, Discord and Telegram sit under it, only for the ones you turned on.
</p>

<p align="center">
  <img src="app/docs/screens/lamps.png" alt="The same chat in the four lamps, each a dark room with faint smoke lit by the cube: Mercury pale blue, Sodium orange-yellow, Thallium green and Neon red">
  <br><b>Four lamps.</b> Mercury, Sodium, Thallium and Neon, each the colour of that gas lamp's real light. The lamp colours the app icon too.
</p>

<details>
<summary><b>On a phone, and the other two looks</b></summary>

| | |
|:---:|:---:|
| <img src="app/docs/screens/lamplight-phone.png" width="260" alt="Lamplight on a phone: cube and status line on top, the chat, the composer and the tab bar"> | ![The Classic look: the menu on the left and the chat in the middle](app/docs/screens/look-classic.png) |
| **Lamplight on a phone.** | **Classic.** |
| ![The Terminal look: green text on black, you and bob prompts](app/docs/screens/look-terminal.png) | |
| **Terminal.** | |

</details>

**In 1.5.208:**

| | |
|---|---|
| 💬 **Answers between steps** | Send a message while Bob works on a long job and he answers it when the step he's on is done, then carries on. |
| 🛑 **Stop and wait words** | While Bob works, "stop", "no no" or "belay that" stops the job at once, "wait" or "hold on" pauses it, "wait 10 minutes" brings it back later, and "go on" carries on. Only a whole short message counts. |
| 🛠 **A hundred reliability fixes** | Saves that are whole or not at all, a loop that can't run away, tools set aside after three fails, an engine that restarts itself, and honest reporting. Always on, and nothing added to what his brain reads. |
| 🧰 **More tools** | A calculator, passwords, repeating reminders, read-only email and calendar, page watch, web services, data questions, charts, spelling, meeting notes and file compare. Each one off until you tick it. |
| 🧠 **Memory and documents** | Where each memory came from, memories that run out, project memories, fresh documents, page and line, notes apps and a Sunday digest. |
| 🧊 **The cube's whole life** | It fills as a brain loads, sparks while it waits, thinks while he answers, and drains when the brain goes. |

**In 1.5.207:**

| | |
|---|---|
| 🧭 **Journey** | Adventure as an old console game. Walk a tile map, open chests, talk to the village and fight turn-based battles. No brain needed. |
| 🧩 **Eleven more games** | Chess, Sudoku, a daily mini crossword, Four in a row, Hidden fleet, Liar's dice, Trivia night and more. Easy, Normal or Hard, two players on one screen, and a puzzle of the day. |
| 🔁 **Jobs you can steer** | Steer mid-job, stop after this step, set a time limit, and get a receipt with Open and Undo. **How I got here** under each answer lists the tools he used. |
| 🛠 **Steadier work, better tools** | Replies start sooner. Bob asks one question on a card when he needs to, reads PDF and Office links, and looks at git history. If he says something is done when it isn't, a note puts it right. |
| 🩺 **Health and history** | Crash catching with a safe start, the last 20 Settings changes with Put it back, a Health page with fix buttons, quiet hours, and a shortcut from anywhere. |
| 🗓 **Everyday helpers** | A today card, a focus timer, a spending sheet from receipt photos, profiles for a shared computer, bigger text and an easier-to-read font. |
| 🎲 **Adventure table rules** | A map that grows, portraits, coins and shops, riddle rooms, Easy to Hard, and campaigns you can send to a friend. |
| 🧪 **More Lab** | A blind taste test that ranks brains, Save to Lab from the chat, before and after Teach it, and recipe files to share. |
| ⚡ **Engine and speed** | Preload the next brain, a speed history chart, laptop mode on battery, and a chat memory type for each brain. |
| 🗣 **Voice and phone** | Talk with Bob hands-free (short spoken answers, cut in any time), talk over Bob while he reads aloud, have documents read aloud, and carry a chat on to another Bob. On Android: Share to Bob, a home-screen widget and hands-free. |

Every new switch is off until you turn it on.

<table>
<tr><td align="center" width="33%"><a href="app/docs/screens/journey/04-world.png"><img src="app/docs/screens/journey/04-world.png" alt="Journey: the world map, a river, a road and the party walking it" width="100%"></a><br><sub><b>The world.</b> Rolled from a seed.</sub></td><td align="center" width="33%"><a href="app/docs/screens/journey/05-town.png"><img src="app/docs/screens/journey/05-town.png" alt="Journey: a village of red-roofed houses with the party on the road" width="100%"></a><br><sub><b>Towns</b> to talk, shop and rest in.</sub></td><td align="center" width="33%"><a href="app/docs/screens/journey/13-battle.png"><img src="app/docs/screens/journey/13-battle.png" alt="Journey: a turn-based fight, the party of four against monsters" width="100%"></a><br><sub><b>Fights</b>, turn by turn.</sub></td></tr>
<tr><td align="center" width="33%"><a href="app/docs/screens/journey/02-new-adventure.png"><img src="app/docs/screens/journey/02-new-adventure.png" alt="Journey: the New adventure window, party size and rolled characters" width="100%"></a><br><sub><b>New adventure.</b> A party of one to four.</sub></td><td align="center" width="33%"><a href="app/docs/screens/journey/08-menu-kit.png"><img src="app/docs/screens/journey/08-menu-kit.png" alt="Journey: the Kit tab, the party on the paper doll with weapon, armour and shield" width="100%"></a><br><sub><b>Kit</b> on the paper doll.</sub></td><td align="center" width="33%"><a href="app/docs/screens/journey/11-menu-land.png"><img src="app/docs/screens/journey/11-menu-land.png" alt="Journey: the Land tab with a map of the whole land" width="100%"></a><br><sub><b>The land</b> at a glance.</sub></td></tr>
</table>

<p align="center"><b>Journey.</b> Arrow keys or a controller walk, Enter talks, opens chests and swings, and every menu opens right on the game screen. Click a picture for full size, or see <a href="app/docs/JOURNEY-GALLERY.md">all the Journey screenshots</a>.</p>

<details>
<summary><b>Earlier:</b> 1.5.204 to 1.5.206, and before</summary>

| | |
|---|---|
| 💬 **A better chat** | A **…** menu on every message for Try again, Edit, Copy and Delete. A preset for each chat, saved prompts on a / menu, maths drawn as formulas, keyboard shortcuts, and chats saved, shared or brought in from ChatGPT, Claude and Open WebUI. |
| 🛠 **Steadier small brains** | Bob checks each tool call before it runs and mends what he's sure of, so a small brain slips less on long jobs. Always on. |
| 🗂 **Sort and rename** | A Hand that renames and files a whole music, video or photo collection by rules you set. Every change goes on a card first, nothing is overwritten, and Undo puts it all back. |
| 🎲 **Adventure grows up** | Enemies sit on the table with their hearts. Characters get stronger and keep it. A quest log and a world book, friends at the table, the odds on every card, your turn in your own words or by voice, and a storybook of the finished game. |
| 🧪 **A simpler, busier Lab** | Its own window, tabs sorted by task, one place to start, and **My Lab** for everything you've made. A queue runs jobs overnight, **Show the wobble** shows how much a score moves, and every brain takes an entry test with Bob's real tools. |
| 🧠 **Brains page** | Settings, Brains is the one place to pick brains. It shows how each brain runs here: on your card, with memory, with storage, with another Bob's help, or too big, with its Lab scores underneath. Add a model from a Hugging Face page. |
| 🧊 **3D models** | STL, OBJ and GLB open in the side panel. Bob makes a part from an OpenSCAD recipe, or a textured model from one picture. |
| 🔎 **Search by meaning** | Bob finds documents, memories and topics that are close in meaning, not only by exact words. |
| 🔌 **Doors for other apps** | VS Code, Open WebUI and scripts use Bob's brains at `localhost:7777/v1`. The Claude app and Claude Code use Bob's Hands, every call on a card. Tool packs add other people's tools, in the sandbox. |
| 🔒 **Lock, back up, move** | Every password and key Bob saves is locked on disk by your computer's own key store. A passcode lock scrambles chats and memory. One zip backs Bob up and restores him on another computer. |
| ⚡ **Brain Engine 4** | SCUT packets between your Bobs are signed and scrambled, and a lost packet is rebuilt at once. SCUT is still experimental. |
| 🌍 **More places, more languages** | Screens in French and Spanish. Bob on the iPhone Home Screen. A .deb and a Flatpak for Linux. |

Housekeeping is now on: it touches only Bob's own files unless you add folders, and it always asks first.

**Before that:** documents beside the chat · notes that take themselves · Settings in its own window, Simple or Advanced · the "Do you want me to:" list · **SCUT** and **SUDDAR** for Bobs sharing a brain over Wi-Fi · Onyx, Bob's recommended voice.

</details>

The [changelog](CHANGELOG.md) has every release.

## The project

**The goal.** One all-round brain of Bob's own that runs on everyday computers: good at agent work (plans, uses tools, checks its results, finishes the job), writing and fixing code, holding a good conversation, and **looking things up when it isn't sure** instead of guessing. Then a family of smaller Bobs cut from it for smaller cards, handhelds and phones. Everything is done in the open: every lesson set, score, failure and dollar is published.

**How a brain is made, and why in this order** ([roadmap](app/docs/ROADMAP-ONE-MODEL.md), [the proposal](app/docs/PROPOSAL.md)):

1. **Measure first.** A fixed report card and the stock model's own next-word odds, before anything changes. Every later step is benchmarked against it, so nothing is called better without numbers.
2. **Start clean.** The next Bobert starts from stock Qwen3.6-35B-A3B downloaded fresh, with nothing inherited from earlier Bobs, and every old lesson set is audited before any of it is reused. A brain can only be as clean as what it learns from.
3. **Look inside.** Which experts each skill uses, layer by layer (REAP scores, the fNRI scans). Surgery, steering and the evil check are tried live and kept as records; **they never teach a brain**.
4. **Train the full model, then cut.** Clean first, train second, cut last, so a cut keeps what the training taught.
5. **Heal against a real teacher.** A cut Bob is taught back to give the same odds as the trained full model, so it heals toward a brain that exists.
6. **Then the rest.** More lesson rounds that never repeat a test question, practice on its own answers, the thinking styles, blends, smaller Bobs, other brain families, and publishing, each with its own go.

Nothing trains, rents a card or uploads without the owner's go, and every rental has a cap.

**Where everything is:**

| What | Where |
|---|---|
| **The Computer Science Lab**, where every step runs | [Below](#the-computer-science-lab), and the [Lab steps plan](app/docs/LAB-STEPS-PLAN.md) |
| **The costs**, every rental and dollar, failures included | [What Bob costs to make](app/docs/COSTS.md) |
| **How we test**, and how that changed | [How we test brains](app/docs/TESTING.md) · [the harness log](app/model-lab/harness-log.md) |
| **The models**, each with a card that says what it is and how it scored | [28Bob-Riker](https://huggingface.co/MouseWurX/28Bob-Riker) · [35Bob-Bobert](https://huggingface.co/MouseWurX/35Bob-Bobert) · [20Bob-Bill](https://huggingface.co/MouseWurX/20Bob-Bill) (none is in Bob's catalogue since 1.5.245) · [gpt-oss-120b cut to 38B](https://huggingface.co/MouseWurX/gpt-oss-120b-REAP-38B-UNHEALED-GGUF) (cut, not yet healed) · Flash-Next cuts: [Bobert 101Bob](https://huggingface.co/MouseWurX/Bobert-101Bob-A6B-Flash-Next-REAP80-GGUF) · [Riker 89Bob](https://huggingface.co/MouseWurX/Riker-89Bob-A6B-Flash-Next-REAP70-GGUF) · [Bill 77Bob](https://huggingface.co/MouseWurX/Bill-77Bob-A6B-Flash-Next-REAP60-GGUF) (cut, no training after; [below](#flash-next-cuts-bobert-riker-and-bill)) |
| **The data** | [bob-lessons](https://huggingface.co/datasets/MouseWurX/bob-lessons) (the lessons, clean, full and preference files) · [bob-studies](https://huggingface.co/datasets/MouseWurX/bob-studies) (surgery and interview studies, never used for training) |
| **The dissertation** (draft, all 13 chapters) | [Clean lessons beat more lessons](app/docs/dissertation/README.md) |
| **The record** | [Bob's own models](app/docs/BOBS-OWN-MODELS.md) (every score and what went wrong) · [the Forge journal](app/docs/FORGE-JOURNAL.md) (the lab notebook) |
| **Bug Buster**, our worst bugs and how we fixed them | [Bug Buster](app/docs/BUG-BUSTER.md) |

## How we test

Brains are tested on **real jobs** in Bob's real loop, with his real tools, in a small made-up world built fresh for each job. How we test has changed a lot, and every change came from a run that went wrong. The whole story is in [How we test brains](app/docs/TESTING.md).

- **The test bench proves itself first.** In the 800-job run, 47 results were the bench's fault, not the brain's. Now a self-test checks that every job is fair before a card is rented, and every run's faults are fixed and logged in the [harness log](app/model-lab/harness-log.md).
- **Blind grading.** Claude Opus grades runs with the labels shuffled, on the answer the user actually sees.
- **Checks from real mistakes.** Slips that kept coming back are now code checks at the end of Bob's turn (shipped in 1.5.248).
- **Effort levels, Minimus to Maximus,** tested on the same 100 jobs. More effort isn't better yet.
- **One untested category at a time,** starting with Office files.
- **Every release on a rented card first.** Since 1.5.255, a release is installed with Bob's own installer on a rented 16 GB Linux card and runs every held-out job set with Bob's defaults before it ships. 1.5.255 took seven tries (about $1.29) and four real Linux bugs were fixed on the way.
- **Code does the clerk work.** On mail, the brain writes the rule and code does the paging, counting and moving (built, off by default, untested on a rental).

### Held-out jobs per brain

The same 65 held-out jobs for every brain (inbox 28, Office 14, repo 12, web 11), written once and never used for tuning or lessons, in Bob's real loop on rented cards, 26 Nov 2026. One run per brain, so a gap of a few jobs may be chance. Web was rescored on 28 Nov with a scorer fix (Bob opening a pasted link himself now counts as reading it), which moved most brains up by 1.

| Brain | Inbox | Office | Repo | Web | **Out of 65** |
|---|---|---|---|---|---|
| Inkling 2 Mini | 24 | 14 | 12 | 10 | **60** |
| ISTA 27B (IQ2_XS) | 25 | 14 | 11 | 9 | **59** |
| Ternary Bonsai 2.5 27B (PTQ1_0 / Q2_0 file) | 25 / 23 | 14 | 10 / 12 | 9 / 8 | **58** / **57** |
| Underdog Saluki 27B | 23 | 14 | 9 | 11 | **57** |
| Qwen3.6 35B-A3B (Bob's default) | 22 | 13 | 8 | 6 | **49** |
| Raon-1 mini | 21 | 10 | 5 | 10 | **46** |
| Raon-1 nano | 7 | 4 | 1 | 4 | **16** |

**Phone brains**, on the same 65 jobs with the phone's prompt and tools, 27 Nov 2026 (web rescored): Dory 4B 40, Bonsai 2 4B 27 to 30, Qwen3.5 2B 23, Gemma 4 E2B (today's phone pick) 11, Bonsai 2 2B 7 to 8.

### Which brain for which computer

The best brain for each kind of computer, with the best speeds we measured on that kind of computer. Best read, best write and quickest first word can come from different settings. **Jobs** is Bob's 65 held-out tool jobs (inbox 28, Office 14, repo 12, web 11), never used for tuning. **Photos** is a test that turns photos of a machine's screen into a spreadsheet (56 values). A dash means not measured; "unproven" means unproven in our lab, as we have yet to test.

| Computer | Best brain | Jobs /65 | Photos /56 | Read | Write | First word | Measured on |
|---|---|---|---|---|---|---|---|
| 24 GB card or more | Inkling 2 Mini UD-Q4_K_M | 60 | 46 | 127 | 67.8 | - | rented L40S 48 GB, Lamplight 46 |
| 16 GB card, 32 GB RAM | Qwen3.6 35B-A3B UD-Q4_K_XL (Bob's default) | 49 | 45 | 4,593 | 112.1 | 1.1 s | RTX 5070 Ti desktop, Lamplight 8 to 15 |
| 16 GB card, photos | Qwen3.6 27B UD-Q3_K_XL (Bob's eyes pick) | - | 54 | - | 20.1 | - | 16 GB stand-in (rented 24 GB card, 8 GB held back), Lamplight 46 |
| 12 GB card | Underdog Saluki 27B IQ2 | 57 | 35 | - | - | - | unproven on a real 12 GB card |
| 8 GB card | Ternary Bonsai 2.5 27B PTQ1_0 (6 GB file) | 58 | - | - | - | - | unproven on a real 8 GB card |
| 6 GB card, 32 GB RAM | Inkling 2 Mini UD-Q2_K_XL | 60 at Q4 | - | 125 | 14.9 | - | RTX 3060 Laptop, Lamplight test build with 0151 (next build) |
| 6 GB card, photos | Qwen3.5 4B | - | 33 | - | - | - | rented cards only |
| Handheld, 16 GB shared | Qwen3 4B, on the graphics | - | - | - | 28 | - | Ryzen Z1 Extreme handheld, engine of 23 Nov |
| Android phone | Gemma 4 E2B | 11 | 0 | - | 11.3 | - | Galaxy S22, Bob 1.5.83 |
| iPhone | Gemma 4 E2B | - | - | - | - | - | unproven on a real iPhone |
| Processor only, Mac, Raspberry Pi | no pick yet | - | - | - | - | - | unproven |

**Also good:**

- **16 GB, tool jobs:** Inkling 2 Mini Q4 (60 of 65) beats the default, but its speed on a 16 GB card is unproven.
- **12 GB:** ISTA Qwen3.8 27B IQ2_XS (59) and Ternary Bonsai 2.5 27B (58) are smaller than Saluki and score a little higher. Saluki is non-commercial.
- **6 GB:** Qwen3 4B reads 1,116, writes 20.8 and gives its first word in 7.2 s on the RTX 3060 Laptop (Lamplight 46). Without the next build's fix, Inkling 2 Mini there reads 29 and writes 11.9.
- **Handheld:** Inkling 2 Mini Q2 on the processor reads 15.8 and writes 10.6 on short chats, but ran out of memory on a 2,500-token paste. Qwen3.5 2B on the graphics reads 1,147 and writes 53, but scores only 23 of 65.
- **Phone, tool jobs:** Dory 1.0 4B scores 40 of 65, the best phone-size brain, but it hasn't run on a real phone yet. Gemma 4 E2B stays the phone pick: it runs on a real phone and reads receipts (5 of 6), though it scores only 11 at tool jobs.
- **Uncensored** (Naughty list on): Qwen 3.8 27B Abliterated (58) for 24 GB, or 16 GB with part in RAM. Qwen3.8 Flash Next Abliterated (57) is 111 GB, for rented cards only.

### Which brains work where

**Yes** means the brain ran with real results in our tests on that backend. A dash means unproven in our lab, as we have yet to test. **No** means it can't load there. **Plain llama.cpp** is stock b12359.

| Brain | Jobs /65 | Photos /56 | NVIDIA (CUDA) | Vulkan (AMD, Intel, handhelds) | Processor only | Mac (Metal) | Plain llama.cpp |
|---|---|---|---|---|---|---|---|
| Inkling 2 Mini | 60 | 46 | Yes | Yes (handheld, slower than its processor) | Yes (handheld) | - | No (Lamplight adds the family) |
| ISTA Qwen3.8 27B IQ2_XS | 59 | - | Yes | - | - | - | - |
| Ternary Bonsai 2.5 27B PTQ1_0 | 58 | - | Yes | - (software Vulkan test only) | - | - | No (needs Lamplight's PTQ1_0) |
| Ternary Bonsai 2.5 27B Q2_0 | 57 | - | Yes | - | - | - | - |
| Underdog Saluki 27B | 57 | 35 | Yes | loads on a handheld, needs about 8.2 GB free | - | - | Yes, same words |
| Qwen3.6 35B-A3B (default) | 49 | 45 | Yes | - | - | - | Yes, same words and speed |
| Raon 1 mini | 46 | - | Yes | - | - | - | No (Lamplight adds the family) |
| Raon 1 nano | 16 | - | Yes | - | - | - | No (Lamplight adds the family) |
| Qwen3.6 27B | - | 54 (Q3_K_XL) | Yes | - | - | - | - |
| Gemma 4 31B | - | 46 | Yes | - | - | - | - |
| Qwen 3.8 27B UD-Q3_K_XL | - | 40 | Yes | - | - | - | - |
| Gemma 4 12B | - | 34 | Yes | - | - | - | - |
| Qwen3.5 4B | - | 33 | Yes | - | - | - | - |
| Gemma 4 26B | - | 30 | Yes | - | - | - | - |
| Ministral 3 14B | - | 27 | Yes | - | - | - | - |
| Qwen3.5 9B | - | 16 | Yes | - | - | - | - |
| Mistral Small 3.2 24B | - | 7 to 10 | Yes | - | - | - | - |
| Qwen2.5 VL 7B | - | 0 | Yes | - | - | - | - |
| Qwen3 4B Instruct 2507 | - | - | Yes | Yes (handheld) | - | - | - |
| Qwen 3.8 27B, Qwen3 Coder 30B, gpt-oss 20B, Qwen2.5 Coder 7B, Gemma 4 E4B | - | - | Yes | - | - | - | - |
| Ling 3.2 Air (124B, rented cards) | checks passed | - | Yes | - | - | - | Yes |
| NariQ Qwen3.8 27B (2.5 and 3.0 bit) | 56 on Nari's own engine | - | maths checks only | maths checks only | - | - | No |
| **Phone-size** | | | | | | | |
| Dory 1.0 4B | 40 | no pictures | Yes | - | Yes (phone engine) | - | No (needs our patch) |
| Ternary Bonsai 2 4B PTQ1 / Q2 | 30 / 27 | 3 | Yes | - | - | - | - |
| Qwen3.5 2B | 23 | 1 | Yes | Yes (handheld) | - | - | - |
| Gemma 4 E2B | 11 | 0 | Yes | Yes (handheld) | - | - | Yes (Bob's phone app, Galaxy S22) |
| Ternary Bonsai 2 2B PTQ1 / Q2 | 8 / 7 | 0 | Yes | - | - | - | - |
| **Uncensored** | | | | | | | |
| Qwen 3.8 27B Abliterated | 58 | - | Yes | - | - | - | - |
| Qwen3.8 Flash Next Abliterated (111 GB) | 57 | - | Yes | - | - | - | - |
| Inkling 2 Mini Abliterated | 53 of 61 reached | - | Yes | - | - | - | - |
| Ternary Bonsai 2.5 27B Uncensored | 50 | - | Yes | - | - | - | - |
| Qwen3.6 35B Abliterated | 40 | - | Yes | - | - | - | - |
| Qwen3.5 9B Abliterated | 33 | - | Yes | - | - | - | - |
| Qwen3.5 2B Abliterated | 18 | - | Yes | - | - | - | - |
| Raon 1 nano Abliterated | 18 | - | Yes | - | - | - | - |
| Qwen3.5 4B Abliterated | 13 | - | Yes | - | - | - | - |
| Qwen3.5 0.8B Abliterated | 4 | - | Yes | - | - | - | - |

Every other brain in Bob's catalogue is unproven in our lab, as we have yet to test.

**Where the numbers come from**

- **Jobs:** rented L40S, RTX 4090 and H200 cards on Lamplight 46, 26 to 27 Nov 2026, one run per brain, so a gap of a few jobs may be chance (Bob's default scored 49, 41 and 38 in three runs). Web scores were rescored on 28 Nov after a scorer fix: Bob opening a pasted link himself now counts as reading it, which moved most brains up by 1.
- **Photos:** rented A100, L40S and RTX 4090 cards on Lamplight, 27 Nov 2026.
- **Speeds:** the RTX 5070 Ti desktop's 771 fitter runs (Nov 16 to 18), RTX 3060 Laptop runs (23 to 28 Nov), handheld runs (by 23 Nov), and Bob's own speed test on a Galaxy S22 (4 Nov). The 16 GB photo-brain speed is from a rented 24 GB card with 8 GB held back to act as a 16 GB card.
- **Vulkan:** Lamplight's Vulkan features pass on software Vulkan and on one AMD handheld. Desktop AMD and Intel cards are unproven in our lab, as we have yet to test.


## Coming next

**Planned, not shipped.** These are plans in the repository. Nothing on this list trains, rents a card or uploads without the owner's go.

| | |
|---|---|
| 🧠 **A clean new Bobert** | A fresh start from stock Qwen3.6-35B-A3B, cleaned first, then taught only lessons that pass an audit, with a fixed report card he must beat. Then more rounds, the styles, smaller Bobs and other brain families. [Roadmap](app/docs/ROADMAP-ONE-MODEL.md) |
| 🧰 **Tool lessons** | Every failed tool run turned into corrected lessons, "look it up when unsure" taught from the saved odds, and rounds that never repeat a test question. [Plan](app/docs/TOOL-LESSONS-PLAN.md) |
| 🔧 **Tools brains already know** | Giving each brain family the tool shapes it was trained on (for GPT-OSS: its browser, python and apply_patch tools), mapped back to Bob's own tools in code. A study for now; it needs an engine change first. |
| 🪜 **Every Lab method as a step** | Each advanced method (tool interviews, expert maps, the evil check, steering, cuts, teaching) as a step you can run on its own or as part of a whole pipeline, with run records, comparisons and costs per run. [Plan](app/docs/LAB-STEPS-PLAN.md) |
| 🔬 **Where a behaviour lives** | Research on Riker: layer-by-layer patching and sparse-autoencoder features, to find where a behaviour sits in the brain. Kept as a study record; it never trains anything. |

**Engine work** (Lamplight's next builds, what's in testing, and what each patch does) now lives in [Lamplight's own repo](https://github.com/MouseWurX/Lamplight).

## What it costs

Everything is itemized in [What Bob costs to make](app/docs/COSTS.md). As of 27 Nov 2026: about **$2,940** spent in all, of which about $732 is rented GPU time (failures included; $549 of it billed to 16 Nov, the rest estimated from run records and rental logs until it's checked against the bill), and about $3,445 to $3,523 projected for the planned family of models. Most test rentals cost under $2.50; the biggest since 16 Nov was the H200 run of Flash-Next and its cuts, about $24.73. The page lists every rental and what came of it.

## What Bob does

| | |
|---|---|
| ![A chat about a garden budget on the left, and the spreadsheet open in the side panel on the right](app/docs/screens/documents.png) | ![First-time setup, step 3 of 7 (Brains): the brains Bob suggests for a 16 GB card, each with a tick box](app/docs/screens/get-bob-ready.png) |
| **Documents beside the chat.** Sheets, slides, pages and PDFs. | **Ready in one button.** Bob reads your card and fetches what fits. |
| ![The Brains page: each brain, its jobs, and where it sits on the card and in memory](app/docs/screens/brains-page.png) | ![The adventure table: three characters, two enemies with their hearts, the game master's story, and cards for the player's turn](app/docs/screens/adventure.png) |
| **Brains.** Each brain, the jobs it does, and where it sits on your card. | **Adventure.** Bob runs the table; the app rolls the dice, shows the odds and counts the hearts. |

- **Work:** plans and reminders, web research with sources, code written, run and fixed, documents and spreadsheets read, searched and written.
- **Make:** pictures painted and edited, short clips, songs and sound effects, 3D parts and models, and a voice (22 Kokoro voices and more).
- **Hands (opt-in):** tidy files, sort and rename a music, video or photo collection, run scripts you approve, keep a schedule, click around other apps, use his own browser window, and work inside Blender or Unreal Engine through MCP. Every action shows a card first. Tool packs add tools other people made.
- **Remember:** Topics, notes and memory banks keep what matters between chats. Exact sums are worked out in a locked sandbox, not guessed.
- **Lots of context:** 256K tokens (about 195,000 words) on a 16 GB card.
- **A character:** eleven personality dials, 133 avatars, a cat named Patches, and opinions about your code.
- **Play:** a tabletop adventure with enemies, a quest log, a world book and friends at the table, Journey on a tile map, and sixteen games from hangman to chess.
- **Works with your other tools (opt-in):** other apps use Bob's brains through an OpenAI-style address, and Claude can use Bob's Hands.
- **Yours to keep:** a passcode lock, backups that move Bob to another computer, and screens in English, French or Spanish.
- **Big brains when you want them:** rent one for a single job from a service you have an account with. Off to start, with spending limits that start at $0.

<details>
<summary><b>More pictures:</b> Settings, the first-time list, games, the bestiary, themes, Help and starting an adventure</summary>

| | |
|---|---|
| ![Settings, Simple: eight cards such as Bob himself, How Bob works and Brains and speed](app/docs/screens/settings.png) | ![Settings, Advanced: every section in a side list, with Bob himself open](app/docs/screens/settings-advanced.png) |
| **Settings, Simple:** eight cards. | **Settings, Advanced:** every section, with search. |
| ![Do you want me to: tick boxes for quick notes, reading documents, the sandbox and more](app/docs/screens/do-you-want.png) | ![Games: twenty questions, hangman and word ladder, each with its choices, Easy to Hard and Today's puzzle](app/docs/screens/games.png) |
| **"Do you want me to:"** Everything optional, in one list. | **Games:** sixteen, from twenty questions to chess. The app checks every move. |
| ![The bestiary: goblins, skeletons, wolves and friends with hearts and a line from Bob](app/docs/screens/bestiary.png) | ![Style: themes such as Moondust, Nightside and Otterbend](app/docs/screens/style.png) |
| **The bestiary:** the usual suspects, drawn as they appear. | **Style:** themes named after worlds, or build your own. |
| ![Help, written by Bob: a search box, topics on the left, Getting started on the right](app/docs/screens/help.png) | ![Starting an adventure: panels for the story and its tone, your character, who plays, how long and table extras](app/docs/screens/adventure-start.png) |
| **Help (F1):** written by Bob, with a glossary and FAQ. | **Starting an adventure:** pick a story, a character and who plays. |

</details>

## The Computer Science Lab

Most AI apps are for talking to a model or for building one. Bob does both. **🧪 Lab** in the menu opens in its own window, so you can change a brain while Bob keeps chatting.

![The Computer Science Lab in its own window: eight tabs, Keep it simple or Professional, and Make a brain asking What do you want to do?](app/docs/screens/lab.png)

| Tab | What you do there |
|---|---|
| **Make a brain** | Starts with one question: **What do you want to do?** Make it smaller, cut experts, take out sight or hearing, just test, or everything step by step. Each job shows only the steps it needs, and **Use in Bob** only appears after the test. |
| **Teach** | **Teach it** teaches a brain a lesson set, here if it fits your card. **Best answers** has a bigger brain judge a smaller one's answers, then teaches it its best. |
| **Test** | **Challenges** are short tests out of 100, with a scoreboard by size. **Smaller**, **Longer** and **Faster** show how small, how long and how fast a brain can go. **Taste test** ranks brains by the answers you prefer, names hidden. A queue runs Challenges, Smaller and fNRI scans one after another overnight. |
| **Look inside** | **Peek inside** shows which experts your work uses. **fNRI** scans a brain while it answers and plays it back in 3D. |
| **Learn** | Hands-on cards on how a brain works, run on the brain Bob has loaded, and **Lessons**: a step-by-step course from first ideas to building the tools. |
| **Forge** | Every way to make a brain, side by side: smaller, cut, mixed, stacked, or taught back on a rented card. |
| **My Lab** | Everything the Lab has made and measured: brains, scores, size ladders, lesson sets, recipes and recent jobs. |

- **Keep it simple or Professional.** Simple fills in Bob's defaults. Professional shows every control and its proper name. **Show the recipe** prints every command the Lab runs.
- **[Lamplight](https://github.com/MouseWurX/Lamplight)** is Bob's own engine. It switches a brain's experts on and off while it's loaded, so the Lab can try a cut before writing a file.
- **fNRI** (functional Neural Response Imager) shows a brain as a 3D block: one floor per layer, every expert coloured by the skill that used it most. Its **weight map** colours the block by the brain's own weights instead: how strong each expert is, or how much it differs from another brain.

  ![fNRI's weight map of Riker, and the same block coloured by how much each expert differs from stock Qwen3.6-35B-A3B](app/docs/screens/fnri-weight-maps-riker.jpg)  
  *Riker's weights. Top: how strong each expert is for its floor (purple weaker, yellow stronger). Bottom: how much each expert changed from stock Qwen3.6-35B-A3B. The glow is the experts answering a question.*

  ![The fNRI viewer: a sample scan as a 3D block, experts coloured by Coding, Chat, Maths and Stories, with the player and skill switches beside it](app/docs/screens/fnri-viewer.png)  
  *The viewer with a sample scan (made-up data): tick a skill to show or hide it, then play the answer back word by word.*

<details>
<summary><b>More pictures:</b> Teach, Test, Forge and My Lab</summary>

| | |
|---|---|
| ![The Teach tab on Teach it: what each size of graphics card can teach, and the Trainer pack it needs](app/docs/screens/lab-teach.png) | ![The Test tab on Challenges: pick a brain, then short tests with how long each takes](app/docs/screens/lab-test.png) |
| **Teach** | **Test** |
| ![The Forge tab: Ways to make a brain, each card with where it runs and best practice folded under it](app/docs/screens/lab-forge.png) | ![The My Lab tab: brains you made, scores, size ladders, lesson sets, saved recipes and recent jobs, each with a link to its page](app/docs/screens/lab-my-lab.png) |
| **Forge** | **My Lab** |

</details>

Lab jobs need at least 12 GB of memory; a smaller computer can start them on a bigger Bob on your Bob-Net. Making an fNRI scan needs Brain Engine, on Windows or Linux. More in the [user guide](app/docs/USER-GUIDE.md#11-the-computer-science-lab).

### Lessons: a course on how brains work

**Learn > Lessons** is a short course in **45 lessons and 17 units**, at three levels: **Foundations** (tokens, weights, experts, prompts, tool calls), **Advanced** (how brains learn, transformers, cutting and healing, why lessons decide habits) and **Engineering** (building the tools, inference engines, training at scale, honest tests, looking inside). It's off by default: turn on **Lab: Lessons** in Settings, How Bob works, Brains.

Each lesson has three parts:

1. **Read.** Bob explains one idea in plain words, with its proper name and a glossary link. Some lessons add a code excerpt, and some a **Real result** from Bob's own research, with the file it comes from and how strong it is. **Where every Real result comes from** lists them all in one table, with the chapter of the write-up each one comes from.
2. **Try it.** One read-only step on the brain Bob has loaded, or a button to the Lab page that does the real job. Nothing rents, downloads or changes a brain.
3. **Check.** Two questions, and every answer says why it's right or wrong.

| | |
|---|---|
| ![The Lessons page: 0 of 42 done, a Start button, and the Foundations units with a card per lesson, each showing its plain name and proper name](app/docs/screens/cs-lab-lessons-list.png) | ![A lesson, Lessons teach habits: Read, a Real result from Bob's own research, Try it with an Open Teach button, and Check with one answer marked right and one marked not quite, each with why](app/docs/screens/cs-lab-lesson-habits.png) |
| **The course** | **A lesson, checked** |

<details>
<summary><b>More pictures:</b> a lesson with code, and on a phone</summary>

| | |
|---|---|
| ![The lesson Writing a leak check: Read, a short code excerpt that compares test items with training lessons, Try it with an Open Steps button, and two questions](app/docs/screens/cs-lab-lesson-leakcheck.png) | ![The Lessons page at phone width: the Lab tabs wrapped onto three rows, then the course list](app/docs/screens/cs-lab-lessons-phone.png) |
| **Engineering: a leak check** | **On a phone** |

</details>

The lessons are for people, not brains: no lesson set, Forge job or training script reads them.

### The dissertation

Bob's research is being written up as a computer science dissertation: **[Clean lessons beat more lessons](app/docs/dissertation/README.md)**, on how hidden faults in synthetic training data shape small local agent models. All 13 chapters are written, one file each, using only numbers checked against their run files. The decisive test, training on reviewed lessons against a leak-free test, hasn't been run yet.

## Bob's own brains

Three models made from Qwen3.6-35B-A3B with the same tools that are in the Lab: the least-used experts are cut away, then the brain is taught back against the full model. All three are Apache 2.0 and free to download.

| | **Riker** (28Bob) | **Bobert** (35Bob) | **Bill** (20Bob) |
|---|---|---|---|
| What he is | Bob's everyday brain | The full model, taught every lesson | The smallest so far |
| Experts kept per layer | 208 of 256 | 256, no cut | 144 of 256 |
| File at Q4 | 17.5 GB | 21 GB | 12.7 GB |
| On a 16 GB card | A few experts in RAM | More in RAM | Fits whole |
| Tool decisions, 314 held-out chat turns | 65% | 65% | **68%** |
| Short facts | 18 of 20 | **20 of 20** | 12 of 20 |
| Code that runs | **6 of 6** | **6 of 6** | 1 of 6 |
| Download | [28Bob-Riker](https://huggingface.co/MouseWurX/28Bob-Riker) | [35Bob-Bobert](https://huggingface.co/MouseWurX/35Bob-Bobert) | [20Bob-Bill](https://huggingface.co/MouseWurX/20Bob-Bill) |

Same tests, same rented card, each Bob served from his public Q4 file. Riker matches Bobert at a size that suits a 16 GB card. Since 1.5.245 none of the three is in Bob's Brain catalogue: stock Qwen3.6-35B-A3B is the default, until a Bob beats it on a held-out test. Their files stay on Hugging Face. Bill is best at tool decisions and weakest at facts and code, and is published as he is.

### Flash-Next cuts: Bobert, Riker and Bill

Three cuts of [Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) (125B, about 6B active per word), made 23 Nov 2026 to bring the full Flash-Next to a home computer with a 16 GB card and 32 GB of RAM. Experts were removed by a REAP score read from Bob's passed training jobs (never the held-out jobs), with **no training after the cut**. Each file passed a publish check before upload (size as predicted, it loads, it answers two plain questions). They are **unproven in our lab, as we have yet to test**: held-out job scores go on each card as they land. Not in Bob's Brain catalogue yet.

| Cut | Experts kept | Files on Hugging Face (size) |
|---|---|---|
| [Bobert 101Bob A6B Flash-Next REAP80](https://huggingface.co/MouseWurX/Bobert-101Bob-A6B-Flash-Next-REAP80-GGUF) | 80% | IQ2_XXS 56.75 GB · IQ2_M 61.0 GB · Q3_K_M 81.65 GB |
| [Riker 89Bob A6B Flash-Next REAP70](https://huggingface.co/MouseWurX/Riker-89Bob-A6B-Flash-Next-REAP70-GGUF) | 70% | IQ2_XXS 53.53 GB · IQ2_M 57.28 GB · Q3_K_M 75.4 GB · IQ4_XS 77.85 GB · Q4_K_M 95.01 GB |
| [Bill 77Bob A6B Flash-Next REAP60](https://huggingface.co/MouseWurX/Bill-77Bob-A6B-Flash-Next-REAP60-GGUF) | 60% | IQ2_M 53.56 GB · Q3_K_M 69.16 GB · IQ4_XS 71.3 GB · Q4_K_M 86.96 GB (no IQ2_XXS: it failed the publish check) |

**Rough system size.** About 29 GB of every file is the n-gram word table, which is read from the drive a few rows per word, so it needs no RAM or card memory. What has to fit in RAM and card memory together is roughly the file size minus 29 GB, plus room for the chat: about 28 GB for Bobert IQ2_XXS, 25 GB for Riker IQ2_XXS, 25 GB for Bill IQ2_M, 40 GB for Bill Q3_K_M, 58 GB for Bill Q4_K_M. Files over 50 GB come in parts (two, or three for Riker Q4_K_M); point the engine at the first. The name counts the billions of parameters left, not counting the word table.

**Riker against the model he was cut from**, at home on a 16 GB card:

| Test | Riker | Full Qwen3.6-35B-A3B |
|---|---|---|
| ARC-Challenge, thinking off / on | 92.9% / 93.9% | 95.8% (off) |
| ARC-Easy, thinking off / on | 97.6% / 98.3% | 98.9% (off) |
| Tool decisions, held-out chats | 65% | 67% |
| Coding race, 13 tasks, thinking on | 9 | 12 |
| One fact hidden in up to 128K tokens | 12 of 12 | 12 of 12 |
| Speed | **111 tokens a second** | 83 tokens a second |

**Open data and write-ups**

| | |
|---|---|
| [bob-lessons](https://huggingface.co/datasets/MouseWurX/bob-lessons) | The lessons the Bobs learned from: chat, tool calls, thinking on and off. CC BY-SA 4.0. |
| [How they're made](app/docs/BOBS-OWN-MODELS.md) | The method, every result, and what went wrong along the way. |
| [What we've learned](app/docs/MAKING-SMALLER-MODELS.md) | Best practices for making smaller brains from bigger ones: cutting, REAP, teaching back, lessons, fitting the device and renting cards. |
| [What they cost](app/docs/COSTS.md) | Every rental, itemized, failures included. |
| [Brain races](app/docs/BRAIN-RACES.md) · [test results](app/docs/test-results/README.md) | How other brains score on the same tests and the same PC. |

Bob's default is stock Qwen3.6-35B-A3B (its smaller Q3 file is made for 8 GB cards, unproven in our lab, as we have yet to test). A Riker file already on a PC still runs from ➕ Your own brains.

## Lamplight, Bob's engine

Bob runs his brains on **[Lamplight](https://github.com/MouseWurX/Lamplight)**, his own engine: [llama.cpp](https://github.com/ggml-org/llama.cpp) with about a hundred changes, each its own commit, in its own public repo. It adds live expert switches and dials, smaller chat memory, expert caches for brains bigger than the card, new brain families, and card sharing between Bobs. Bob downloads the Lamplight build that goes with him; you never set it up by hand.

Lamplight's README says what works without Bob, what needs Bob to drive it, which files only Lamplight loads, what it's tested on, and what's coming in its next builds.

## Supported brains

Every brain and helper Bob can download from his own catalogue, made from [app/catalog.json](app/catalog.json). They run on Bob's own engine, Lamplight, which is built on llama.cpp. Any other GGUF file can still be added from ➕ Your own brains.

<!-- models:start -->
<!-- Written by installer/make-model-list.js from app/catalog.json. Don't edit by hand: change the catalogue and run it again. -->

Bob's catalogue has **113 brains** and **19 helpers** for pictures, video, music, voices and memory. Each one is a pinned file, checked against its sha256 when it downloads. **Fits** is the smallest hardware tier it's sized for ([the tiers](#set-up-for-your-hardware)). **Tried in our lab** (24 brains) means it ran on our own PCs before Bob would suggest it. Everything else is listed but never suggested until it's tried. **Size** is the download.

<details>
<summary><b>Brains</b> (65)</summary>

| Brain | File | Size | Fits | Licence | Status |
|---|---|---|---|---|---|
| Qwen3.5 0.8B | Q8_0 | 1 GB | Any computer, even processor only | Apache 2.0 | Unproven in our lab, as we have yet to test |
| DeepSeek R1 Distill Qwen 1.5B | Q4_K_M | 1.1 GB | Any computer, even processor only | MIT (built on Qwen2.5, Apache 2.0) | Unproven in our lab, as we have yet to test |
| LFM3 1.7B | Q4_K_M | 1.1 GB | Any computer, even processor only | LFM Open License v1.0 (limits commercial use: read it first) | Unproven in our lab, as we have yet to test |
| Qwen3.5 2B | Q4_K_M | 1.9 GB | Any computer, even processor only | Apache 2.0 | Tried in our lab, measured on built-in graphics |
| Granite 4.1 3B | Q4_K_M | 2.1 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Raon-1 nano | Q4_K_M | 2.1 GB | 6 GB card or built-in graphics | Apache 2.0 | Tried in our lab |
| Granite 4.2 3B | Q4_K_M | 2.2 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Phi-4 mini 3.8B | Q4_K_M | 2.5 GB | 6 GB card or built-in graphics | MIT | Unproven in our lab, as we have yet to test |
| Qwen3 4B Instruct 2507 | Q4_K_M | 2.5 GB | 6 GB card or built-in graphics | Apache 2.0 | Tried in our lab, measured on built-in graphics |
| Ministral 3 3B | Q4_K_M | 3 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 E2B | Q4_0 | 3.4 GB | 6 GB card or built-in graphics | Apache 2.0 | Tried in our lab, measured on built-in graphics |
| Qwen3.5 4B | Q4_K_M | 3.4 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 4B Turbo | Q4_K_M | 3.5 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| DeepSeek R1 Distill Qwen 7B | Q4_K_M | 4.7 GB | 6 GB card | MIT (built on Qwen2.5, Apache 2.0) | Unproven in our lab, as we have yet to test |
| Qwen2.5 Coder 7B | Q4_K_M | 4.7 GB | 6 GB card | Apache 2.0 | Tried in our lab |
| DeepSeek R1 Distill Llama 8B | Q4_K_M | 4.9 GB | 6 GB card | MIT, plus Meta's Llama 3.1 licence | Unproven in our lab, as we have yet to test |
| Gemma 4 E4B | Q4_0 | 5.2 GB | 6 GB card | Apache 2.0 | Tried in our lab |
| Nemotron 3.5 Bolt E4B | UD-Q4_K_XL | 5.6 GB | 6 GB card | OpenMDW 1.1 | Unproven in our lab, as we have yet to test |
| DeepSeek R1 0528 Qwen3 8B | Q4_K_M | 5 GB | 8 GB card | MIT (built on Qwen3, Apache 2.0) | Unproven in our lab, as we have yet to test |
| Granite 4.1 8B | Q4_K_M | 5.3 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Granite 4.2 8B | Q4_K_M | 5.3 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen2.5 VL 7B | Q4_K_M | 6 GB | 8 GB card | Apache 2.0 | Tried in our lab |
| Ministral 3 8B | Q4_K_M | 6.1 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 9B Kimi K3 Distilled (khazarai) | Q4_K_M | 6.4 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| MiMo-V2.6 9B (Qwen3.5 9B distill) | Q4_K_M | 6.5 GB | 8 GB card | MIT | Unproven in our lab, as we have yet to test |
| Qwen3.5 9B | Q4_K_M | 6.6 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 9B Turbo | Q4_K_M | 6.8 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 12B | Q4_0 | 7.4 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| DeepSeek R1 Distill Qwen 14B | Q4_K_M | 9 GB | 12 GB card | MIT (built on Qwen2.5, Apache 2.0) | Unproven in our lab, as we have yet to test |
| Hermes 4 14B (Nous Research) | Q4_K_M | 9 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Ministral 3 14B | Q4_K_M | 9.1 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Underdog Saluki 27B | Q2 | 7.9 GB | 12 GB card | CC BY-NC 4.0 (limits commercial use: read it first) | Tried in our lab |
| Qwen3.6 35B-A3B Coding REAP50 | Q4_K_M | 11.4 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B (8 GB card version) | UD-Q3_K_XL | 17.7 GB | 12 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| gpt-oss 20B | MXFP4 | 13 GB | 16 GB card | Apache 2.0 | Tried in our lab |
| GLM-4.7 Flash REAP 23B-A3B (Cerebras) | Q4_K_M | 14.1 GB | 16 GB card | MIT | Unproven in our lab, as we have yet to test |
| LFM2.5 24B-A2B | Q4_K_M | 14.5 GB | 16 GB card | LFM Open License v1.0 (limits commercial use: read it first) | Unproven in our lab, as we have yet to test |
| Devstral Small 2 24B | Q4_K_M | 15.2 GB | 16 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Mistral Small 3.2 24B | Q4_K_M | 15.2 GB | 16 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 26B | Q4_0 | 15.4 GB | 16 GB card | Apache 2.0 | Tried in our lab |
| Inkling 2 Mini | UD-Q4_K_M | 16.6 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| GLM-4.7 Flash 30B-A3B | Q4_K | 18.2 GB | 16 GB card, the rest in RAM | MIT | Unproven in our lab, as we have yet to test |
| Nemotron 3.5 Lightning 30B-A3B | Q4_0 | 18.9 GB | 16 GB card, the rest in RAM | OpenMDW 1.1 | Unproven in our lab, as we have yet to test |
| Qwen3 Coder 30B | Q4_K_M | 19 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Raon-1 mini preview | Q4_K_M | 19.7 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Laguna XS 2.1 33B-A3B | Q4_K_M | 20.3 GB | 16 GB card, the rest in RAM | OpenMDW 1.1 | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B Opus Reasoning Distilled | Q4_K_M | 22.1 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B | UD-Q4_K_XL | 23.3 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab, Bob's default brain, measured on a 16 GB card |
| Qwen3.6 35B-A3B Distilled from Qwen 3.8 27B | UD-Q4_K_XL | 23.8 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B Turbo | UD-Q4_K_XL | 23.8 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen 3.8 27B Coding Distilled (khazarai) | Q4_K_M | 17.4 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen 3.8 27B | UD-Q4_K_XL | 17.6 GB | 24 GB card | Apache 2.0 | Tried in our lab |
| Qwen3.6 27B | Q4_K_M | 17.7 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 27B Turbo | Q4_K_M | 18 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Muse Glimmer 30B | Q4_K_M | 18.2 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Granite 4.1 30B | Q4_K_M | 17.5 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Granite 4.2 30B | Q4_K_M | 17.7 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 31B | Q4_0 | 18.8 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| DeepSeek R1 Distill Qwen 32B | Q4_K_M | 19.9 GB | 24 GB card | MIT (built on Qwen2.5, Apache 2.0) | Unproven in our lab, as we have yet to test |
| Nemotron 3.5 Bolt 74B-A9B |  | 23.8 GB | 24 GB card | OpenMDW 1.1 | Unproven in our lab, as we have yet to test |
| DeepSeek R1 Distill Llama 70B | Q4_K_M | 42.5 GB | 46 GB of graphics memory (several cards or a rental) | MIT, plus Meta's Llama 3.3 licence | Unproven in our lab, as we have yet to test |
| Qwen3-Next 80B-A3B | Q4_K_M | 48.5 GB | 51 GB of graphics memory (several cards or a rental) | Apache 2.0 | Unproven in our lab, as we have yet to test |
| gpt-oss 120B | MXFP4 | 63.4 GB | 66 GB of graphics memory (several cards or a rental) | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Llama 4 Scout 109B-A17B | Q4_K_M | 65.4 GB | 68 GB of graphics memory (several cards or a rental) | Llama 4 Community License | Unproven in our lab, as we have yet to test |
| GLM-4.5 Air | UD-Q4_K_XL | 67.7 GB | 70 GB of graphics memory (several cards or a rental) | MIT | Unproven in our lab, as we have yet to test |

</details>

<details>
<summary><b>Uncensored brains</b> (48), listed only while the Naughty list is on</summary>

Community builds with the refusals taken out (heretic, abliterated and the like). Bob keeps them off his own picks.

| Brain | File | Size | Fits | Licence | Status |
|---|---|---|---|---|---|
| Josiefied Qwen3.5 0.8B | Q4_K_M | 0.5 GB | Any computer, even processor only | Not stated on its page (Qwen3 underneath is Apache 2.0) | Unproven in our lab, as we have yet to test |
| Qwen3.5 0.8B Abliterated (huihui) | Q8_0 | 0.9 GB | Any computer, even processor only | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 0.8B Heretic | Q8_0 | 0.9 GB | Any computer, even processor only | Apache 2.0 | Unproven in our lab, as we have yet to test |
| LFM3 1.7B Uncensored (AtomicChat) | Q4_K_M | 1.1 GB | Any computer, even processor only | LFM Open License v1.0 (limits commercial use: read it first) | Unproven in our lab, as we have yet to test |
| Qwen3.5 2B Abliterated (huihui) | Q4_K_M | 1.6 GB | Any computer, even processor only | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 2B Heretic | Q4_K_M | 1.6 GB | Any computer, even processor only | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Raon-1 nano Abliterated (alexwkleung) | Q4_K_M | 2.1 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Josiefied Qwen3 4B Instruct 2507 | Q4_K_M | 2.5 GB | 6 GB card or built-in graphics | Not stated on its page (Qwen3 underneath is Apache 2.0) | Unproven in our lab, as we have yet to test |
| Qwen3.5 4B Abliterated (huihui) | Q4_K_M | 3.1 GB | 6 GB card or built-in graphics | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 4B Heretic | Q4_K_M | 3.4 GB | 6 GB card or built-in graphics | Apache 2.0 | Tried in our lab |
| Josiefied Qwen3 8B Abliterated | Q4_K_M | 5 GB | 6 GB card | Not stated on its page (Qwen3 underneath is Apache 2.0) | Unproven in our lab, as we have yet to test |
| Gemma 4 E4B Abliterated (huihui) | Q4_K_M | 5.9 GB | 6 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 E4B Heretic | Q4_K_M | 5.9 GB | 6 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Ternary Bonsai 2.5 27B Uncensored (AtomicChat) | Q1_0 | 6 GB | 8 GB card | Apache 2.0 | Tried in our lab |
| Qwen3.5 9B Abliterated (huihui) | Q4_K_M | 6.3 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.5 9B Heretic | Q4_K_M | 6.5 GB | 8 GB card | Apache 2.0 | Tried in our lab |
| Qwen3.5 9B Defiant Fable (DavidAU) | Q4_K_M | 7.9 GB | 8 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 12B Abliterated (huihui) | Q4_K_M | 7.5 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 12B Heretic | Q4_K_M | 7.5 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 12B Uncensored (HauhauCS Balanced) | Q4_K_M | 7.6 GB | 12 GB card | Gemma terms | Unproven in our lab, as we have yet to test |
| Josiefied Qwen3 14B Abliterated | Q4_K_M | 9 GB | 12 GB card | Not stated on its page (Qwen3 underneath is Apache 2.0) | Unproven in our lab, as we have yet to test |
| Qwen3.6 14B-A3B FableVibes | Q4_K_M | 9.4 GB | 12 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| gpt-oss 20B Heretic | MXFP4 | 12.1 GB | 16 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| gpt-oss 20B Abliterated (huihui) | MXFP4 | 13.8 GB | 16 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Dolphin Mistral 24B Venice Heretic | Q4_K_M | 14.3 GB | 16 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Devstral Small 2 24B Abliterated | Q4_K_M | 15.2 GB | 16 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| LFM2.5 24B-A2B Uncensored (AtomicChat) | Q4_K_M | 15.4 GB | 16 GB card | LFM Open License v1.0 (limits commercial use: read it first) | Unproven in our lab, as we have yet to test |
| Inkling 2 Mini Heretic | Q4_K_M | 17.5 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 26B Abliterated (huihui) | Q4_K_M | 17.6 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 26B Heretic | Q4_K_M | 17.6 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Inkling 2 Mini Abliterated (mrfakename) | UD-Q4_K_XL | 17.6 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Gemma 4 26B Uncensored (HauhauCS Balanced) | Q4_K_M | 18 GB | 16 GB card, the rest in RAM | Gemma terms | Unproven in our lab, as we have yet to test |
| GLM-4.7 Flash 30B-A3B Abliterated (huihui) | Q4_K_M | 18.1 GB | 16 GB card, the rest in RAM | MIT | Unproven in our lab, as we have yet to test |
| GLM-4.7 Flash 30B-A3B Heretic | Q4_K_M | 18.1 GB | 16 GB card, the rest in RAM | MIT | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B Heretic | Q4_K_M | 22.1 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B Uncensored (HauhauCS Aggressive) | Q4_K_M | 22.1 GB | 16 GB card, the rest in RAM | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 35B-A3B Abliterated (huihui) | Q4_K | 22.6 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Qwen 3.8 27B Uncensored (HauhauCS Aggressive) | IQ4_XS | 16.6 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen 3.8 27B Heretic | Q4_K_M | 17.2 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen 3.8 27B Abliterated (huihui) | Q4_K | 17.7 GB | 24 GB card | Apache 2.0 | Tried in our lab |
| Qwen 3.8 27B Uncensored (JonathanColetti) | Q4_K_M | 17.7 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.6 27B Abliterated (huihui) | Q4_K | 17.7 GB | 24 GB card | Apache 2.0 | Tried in our lab |
| Qwen3.6 27B Heretic | Q4_K_M | 18.1 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Muse Glimmer 30B Abliterated | Q4_K_M | 18.3 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 31B Abliterated (huihui) | Q4_K_S | 18.6 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Gemma 4 31B Heretic | Q4_K_S | 18.6 GB | 24 GB card | Apache 2.0 | Unproven in our lab, as we have yet to test |
| Qwen3.8 Flash Next Abliterated (huihui) | UD-Q4_K_XL | 111.3 GB | 112 GB of graphics memory (several cards or a rental) | Qwen community licence (a business that sells AI as a service or an AI work assistant needs its own licence from Qwen) (limits commercial use: read it first) | Tried in our lab |
| Qwen3.8 Flash Next Heretic | IQ4_XS | 125.3 GB | 112 GB of graphics memory (several cards or a rental), the rest in RAM | Qwen community licence (a business that sells AI as a service or an AI work assistant needs its own licence from Qwen) (limits commercial use: read it first) | Tried in our lab |

</details>

<details>
<summary><b>Helpers</b> (19): pictures, video, music, voices and memory</summary>

| Helper | Job | Size | Fits | Licence | Status |
|---|---|---|---|---|---|
| Nomic Embed Text | embed | 0.27 GB | Any computer, even processor only | Apache 2.0 | Tried in our lab |
| FLUX.2 klein 4B (picture edits, 6 GB card version) | images | 5.3 GB | 6 GB card or built-in graphics, the rest in RAM | Apache 2.0 | Tried in our lab |
| Z-Image Turbo (6 GB card version) | images | 6.7 GB | 6 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| FLUX.2 klein 4B (picture edits) | images | 7.1 GB | 6 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Z-Image Turbo (8 GB card version) | images | 7.4 GB | 8 GB card | Apache 2.0 | Tried in our lab |
| Z-Image Turbo (quick-load version) | images | 11.2 GB | 12 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Z-Image Turbo | images | 20 GB | 12 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Qwen Image Edit 2509 | images | 19 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| FLUX.1 schnell | images | 28 GB | 16 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| ACE-Step 1.5 music models | music | 10.1 GB | 8 GB card, the rest in RAM | MIT (ACE-Step 1.5); Apache-2.0 (Qwen3 Embedding) | Tried in our lab |
| Alan (British English) | speech | 0.065 GB | Any computer, even processor only | MIT (Piper); voice data licence on its model card (limits commercial use: read it first) | Tried in our lab |
| Lessac (US English, high quality) | speech | 0.12 GB | Any computer, even processor only | MIT (Piper); voice data licence on its model card (limits commercial use: read it first) | Tried in our lab |
| Ryan (US English, high quality) | speech | 0.12 GB | Any computer, even processor only | MIT (Piper); voice data licence on its model card (limits commercial use: read it first) | Tried in our lab |
| Kokoro voice pack (22 English voices) | speech | 0.354 GB | Any computer, even processor only | Apache 2.0 + MIT | Tried in our lab |
| Wan 2.2 TI2V 5B (small card version) | video | 9 GB | 8 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| Wan 2.2 TI2V 5B | video | 21 GB | 12 GB card, the rest in RAM | Apache 2.0 | Tried in our lab |
| LTX-2.3 22B | video | 28 GB | 16 GB card, the rest in RAM | LTX-2 Community License (free under $10M yearly revenue) | Tried in our lab |
| Whisper base (English) | voice | 0.15 GB | Any computer, even processor only | MIT | Tried in our lab |
| Whisper large v3 turbo | voice | 0.6 GB | Any computer, even processor only | MIT | Tried in our lab |

</details>
<!-- models:end -->

**In testing, not in the catalogue yet:** the [Flash-Next cuts](#flash-next-cuts-bobert-riker-and-bill) (Bobert, Riker and Bill), Inkling 2 Mini, Ternary Bonsai 2.5 27B and ISTA 27B. Inkling, Bonsai and ISTA have [held-out job scores](#held-out-jobs-per-brain) from one rental each; the Flash-Next cuts are unproven in our lab, as we have yet to test them on real jobs. Each one joins the list when its catalogue entry ships.

## Bob-Net: Bobs working together

Put Bob on your PC, laptop, handheld and phone, and they find each other on your home network or your own private [Tailscale](https://tailscale.com) network. Every part is off until you turn it on.

<img src="app/docs/screens/phone.png" width="240" align="right" alt="Bob for Android: the phone asks the PC's Bob for a wireframe fox and gets it back">

- **Pool graphics cards and memory.** A brain too big for one computer is spread over your Bobs' cards and memory. One bigger than all of that can still run from a fast SSD.
- **Fast where it counts.** The first load sends the brain once; later loads send only what's missing. A brain that fits on one computer stays there, because that beats any network. With **SCUT** turned on (experimental), a brain spread over two Bobs on weak home Wi-Fi wrote 17.5 tokens a second against 3.5 to 4.8 over plain TCP: [the measurements](app/docs/test-results/2026-11-12-scut-vs-tcp-over-wifi.md). Over a cable it isn't measured yet: the first try lost its lender partway through copying the brain, and Bob carried on alone ([what ran and what didn't](app/docs/test-results/2026-11-12-bob-net-card-share-over-cable.md)).

  <img src="app/docs/screens/scut-vs-tcp.svg" alt="SCUT and TCP side by side, SCUT marked experimental. Both carry the same Brain Engine messages. Plain TCP: one ordered byte stream, and a lost last packet waits for the timeout of about 200 to 300 ms. SCUT: numbered UDP packets with a 20-byte header, selective acks, resends after a few ms, its own pace under a speed cap, every packet sealed, and a repair packet that rebuilds one lost packet at once; the TCP line stays open. Measured once on weak Wi-Fi: TCP 3.5 to 4.8 words a second, SCUT 17.0 to 17.7.">
- **Bobs working in concert.** Borrow a bigger Bob's brain for a reply, send a job to whichever Bob is free, or have a bigger Bob check a handheld's harder work.
- **The phone app** talks to the Bob on your PC, and can run a small brain on the phone itself.
- **Adventures together:** your other Bobs join the party in the tabletop game.

<br clear="right">

<img src="app/docs/screens/bob-net-architecture.svg" alt="Bob-Net at a glance: a PC, handheld, laptop and Raspberry Pi on the home network, a phone over Tailscale; each Bob has a door with a passcode; hellos every half minute, quick replies and jobs go to the least busy Bob, one brain spread over two graphics cards with each Bob loading its share from its own copy, and Brain Copying sending a brain to another Bob">

*Bob-Net at a glance: who talks to whom, and what goes between them.*

## Light on your machine

| | |
|---|---|
| Graphics memory Bob holds while idle | **None.** The brain unloads, and big models load only for the job that needs them. |
| 🎮 Gaming session, first word of a reply | **0.1 seconds** with the brain loaded, on the processor, with the graphics card left to your game. |
| Context on a 16 GB card | **256K tokens**. |
| 🧊 The cube's **Real experts** (live brain picks) | **Free when off** (the glow alone costs nothing). On Brain Engine 7 (Bob's own from 1.5.217): **about a tenth** shown live (Riker on a 5070 Ti, 115.1 down to 104.7 words a second) and about 4.5% read after the answer (109.9). Brain Engine 5 cost about a fifth (122.7 down to 99.2), because it stopped at every layer; from Brain Engine 6 the picks are read once per word; [the numbers](app/docs/test-results/2026-11-12-cube-real-experts-cost.md). |

Pictures and big jobs wait in Tasks while you play, and **Games first** has Bob use fewer processor cores. The measurements are in [How Bob stays fast and light](app/docs/PERFORMANCE.md).

## Getting Bob

**[Install guides for every device](app/docs/install/README.md):** Windows, Linux, Mac, laptops, handhelds, Raspberry Pi, Android and iPhone, each with the brains and engines for every size. The [setup picker](https://mousewurx.github.io/Bob/) works it out for one device.

### Windows 10 or 11, in five steps

1. **Download** `Bob-<version>-win-x64.zip` from the [latest release](https://github.com/MouseWurX/Bob/releases/latest).
2. **Unblock it:** right-click the zip, **Properties**, tick **Unblock**, **OK**. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.
3. **Unzip** it into a folder you'll keep.
4. **Start Bob:** double-click **Bob.exe** in the `Bob` folder.
5. **Pick his brains:** Bob suggests engines and models for your card. Click **Get Bob ready**. Nothing big downloads until you press it.

`Bob.exe` is Electron's official program, only renamed, which Windows usually trusts. To update: Settings, **Check for updates**, then **Update Bob**.

#### Windows 11: Smart App Control

> [!WARNING]
> Bob isn't code signed yet. If your PC has Smart App Control on, Windows may stop Bob, or one of his engines, from running. It has no **Run anyway**.
> - **If it blocks a new engine,** Bob keeps the one he had and says why. He tries each new engine before it replaces the old one.
> - **If it blocks Bob,** the fix until Bob is signed is to turn it off: press Start, type *Smart App Control*, open it and pick **Off**.
>
> Think about it first. Smart App Control protects your PC from unknown programs, and on some versions of Windows 11 it can't be turned back on without resetting Windows. Bob never changes it himself. More in [Signing and Smart App Control](app/docs/SIGNING.md).

### Other computers

| | |
|---|---|
| **Mac (M1 or newer)** | Drag Bob into Applications. The first time, click **Open Anyway** in System Settings > Privacy & Security. Builds are ad-hoc signed ([why](.github/CONTRIBUTING.md#signed-mac-builds)). [Mac guide](app/docs/install/mac.md) |
| **Linux** | Mark the AppImage as executable and double-click it; nothing is installed, and an older distro may need `libfuse2`. Or install the .deb (`sudo apt install ./Bob-<version>-linux-amd64.deb`) or the Flatpak (`flatpak install --user ./Bob-<version>-linux-x86_64.flatpak`; it's sandboxed, so a few Hands do less). **Update Bob** fetches the same kind. [Linux guide](app/docs/install/linux.md) |
| **Raspberry Pi and ARM** | A 64-bit Pi 4 or 5 runs the arm64 AppImage the same way, with small brains on the processor. No pictures on ARM yet. [Raspberry Pi guide](app/docs/install/raspberry-pi.md) |
| **Android** | Open the .apk on the phone. It talks to your Bob over Tailscale. [Android guide](app/docs/install/android.md) |
| **iPhone and iPad** | Nothing to download. Turn on **Bob-Net access** in Bob's Settings, open his address with `/phone/` on the end in Safari over Tailscale, then tap Share and **Add to Home Screen**. A brain on the phone and the microphone button need the Android app. [iPhone guide](app/docs/install/iphone.md) |
| **iPhone app** (new) | Sign the `.ipa` with your own Apple ID in Sideloadly or AltStore on a Windows PC or Mac (free, again every 7 days). It has its own phone brain. Unproven on a real iPhone, as we have yet to test one. [iPhone guide](app/docs/install/iphone.md) |

### Set up for your hardware

The same steps on every computer: install Bob, press **Get Bob ready** on the Welcome page, and tick the starter set Bob picks for your hardware. Bob sizes the brain, the chat memory and the engine settings himself, so leave them at his defaults: keep **Engine tuning** on Bob's own pick, and leave the Conductor, Turbo and the Lab switches off. If a brain won't load, close other apps or pick a smaller brain before changing any setting.

| Hardware | Bob's everyday brain | Context | Tested? |
|---|---|---|---|
| **16 GB graphics card**, 32 GB of memory | Qwen3.6 35B-A3B (23.3 GB file; what doesn't fit on the card sits in memory) | 256K | **Yes**, on an RTX 5070 Ti: about 90 tokens a second in everyday chats. |
| **12 GB card** | The 16 GB set, and Bob's pick on the Brains page is Underdog Saluki 27B (7.9 GB, all on the card; its licence limits commercial use) | Bob's pick | Unproven in our lab on a real 12 GB card, as we have yet to test. On a rented card, Saluki passed 57 of the 65 [held-out jobs](#held-out-jobs-per-brain). |
| **Bigger than 16 GB** | The same set as a 16 GB card; bigger brains are on the Brains page | 256K | Unproven in our lab, as we have yet to test. |
| **8 GB card** | Gemma 4 E4B, with Qwen3.6 35B-A3B for coding (the smaller Q3 file made for 8 GB cards, 17.7 GB) | Bob's pick; 128K for the coding brain | Unproven in our lab, as we have yet to test. Only the download has been checked. |
| **6 GB card** (most laptops) | Qwen3 4B Instruct, with Qwen2.5 Coder 7B for coding | Bob's pick | Unproven in our lab, as we have yet to test. |
| **Built-in graphics** (handhelds, thin laptops) | Qwen3 4B Instruct, with Gemma 4 E4B for pictures | Shrinks to fit, down to 8K | **Yes**, on a 16 GB AMD handheld: Qwen3 4B wrote 22 to 28 tokens a second, Gemma 4 E2B 42 to 46, Qwen3.5 2B about 50. Steps for this kind of hardware are in the [handheld setup guide](app/docs/HANDHELD-AGENT-SETUP.md). |
| **No graphics card** (processor only) | Gemma 4 E4B | Bob's pick | Unproven in our lab, as we have yet to test. |
| **Raspberry Pi and ARM boards** | Gemma 4 E2B with 8 GB, Qwen3.5 2B with 4 GB | Bob's pick | Unproven in our lab, as we have yet to test on real boards. |

Speeds in the table were measured on earlier engines, by 23 Nov 2026. Lamplight 46 (the engine in 1.5.255) hasn't been measured on these tiers yet, and the table will be updated once its tests are published. Before 1.5.255 shipped it was run through Bob's own Linux installer on a rented 16 GB card with Qwen3.6 35B-A3B: every held-out job set ran with no engine crash.

**On built-in graphics,** the graphics and Windows share the same memory, so free memory decides what fits. Check **Available** in Task Manager with Bob open: with 6 GB or more, Qwen3 4B, Gemma 4 E2B and Qwen3.5 2B all fit; with 4 to 6 GB, pick Gemma 4 E2B or Qwen3.5 2B from the Brains page; under 4 GB, Qwen3.5 2B. Leave the BIOS graphics memory setting alone, and let Bob keep the whole brain on the graphics: splitting it with the processor is much slower there.

#### Tested on your hardware?

Most tiers above are unproven in our lab, as we have yet to test them. If your computer is one of them, install Bob, keep his defaults, pick the brain he suggests, and tell us how it went with the [hardware report](https://github.com/MouseWurX/Bob/issues/new?template=hardware-report.md): your tier, the brain, the speeds the brain label shows, and anything that went wrong. Leave out serial numbers, computer names and anything personal. When reports confirm a tier, its row here changes from unproven to tested.

Windows is the main platform. An NVIDIA card helps but isn't required. The Mac and Pi builds are tested on GitHub's machines but not yet on real hardware, so [tell us how they go](https://github.com/MouseWurX/Bob/issues). A few Windows-only parts are hidden elsewhere. To build from source, see [Building Bob](app/docs/BUILDING.md).

## Where Bob keeps things

Bob's program and his things live apart, so updating never touches your models or notes.

- **You pick the folder when Bob is installed or first opened.** Bob suggests a `Bob` folder in your user folder and takes any drive. He refuses temporary places like AppData, because models are 10 to 60 GB. A cloud-synced folder (OneDrive, Dropbox, Google Drive, iCloud) is allowed, but Bob always recommends against it: every model would be uploaded.
- **To move it later:** Settings, **Bob's home folder**, then **Move here…**.
- **His pictures, clips and songs** go to the folder in Settings, **Save folder**, with a **Change folder…** button. **Made by Bob** lists them all.

## Using Bob

The **[user guide](app/docs/USER-GUIDE.md)** walks through everything in plain English, and **Help** (F1) inside Bob has a section for every setting. You can also just ask Bob how to set something up: he knows his own settings.

Every other page, from benchmarks to building from source, is listed in **[the docs](app/docs/README.md)**.

## Removing Bob

**From Bob:** Settings, This replicant matrix, **Remove Bob…**. Bob closes, and a small window removes his program, the Start menu shortcut, the start-up entry and his window data. Two boxes, unticked by default, also remove his chats and settings and the models he downloaded (to the Recycle Bin).

**By hand:** turn off "Launch on start-up", close Bob, then delete the `Bob app` folder, `Bob.lnk` in the Start menu, `%APPDATA%\Bob`, and, if you want, Bob's home folder.

Bob installs no services or drivers and needs no admin rights.

## Credits

Bob is inspired by the wonderful books of Dennis E. Taylor. Bob is an independent, fan-made project. It is not affiliated with, sponsored by or endorsed by Dennis E. Taylor or by his publishers, distributors or licensees. All characters, names, titles, stories and other rights in those books remain the property of their respective owners. Bob contains no text from the books; any similar names or ideas are used only as a tribute. The licences below cover only MouseWurX's own original work in this repository, not anything that belongs to the author or his publishers. If you hold rights in those books and have a concern, please [open an issue](https://github.com/MouseWurX/Bob/issues) and we'll respond promptly.

Bob's own brains are made from [Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) by Alibaba's Qwen team (Apache 2.0). Bob's engine, [Lamplight](https://github.com/MouseWurX/Lamplight), is built on [llama.cpp](https://github.com/ggml-org/llama.cpp) by the ggml authors (MIT).

Testing and releases: **Porter**, a Claude assistant made by Anthropic, carried Bob's builds through testing on real hardware and out the door as releases. Thanks, Porter.

## Licence

- Code: GNU GPL, version 3 or later ([LICENSE](LICENSE)).
- Art and writing (avatars, icons, themes, Bob's character and texts, the voice clips that ship with him): CC BY-SA 4.0 ([LICENSE-ART](app/docs/legal/LICENSE-ART), details in [ASSETS-LICENSE.md](app/docs/legal/ASSETS-LICENSE.md)).
- The MouseWurX name and logo and the name "Bob of The Idle Process" aren't licensed: see [TRADEMARKS.md](app/docs/legal/TRADEMARKS.md).
- Third-party parts and the models Bob can download keep their own licences: see [THIRD-PARTY.md](app/docs/legal/THIRD-PARTY.md).

Contributions are welcome: see [CONTRIBUTING.md](.github/CONTRIBUTING.md). Security problems: [SECURITY.md](.github/SECURITY.md).

## Code signing policy

**Bob's releases are not code-signed yet.** We applied to the [SignPath Foundation](https://signpath.org) (free signing for open-source projects) in November 2026; they asked us to come back once the project has more public visibility. Until then, Windows shows "Windows protected your PC" the first time: click **More info**, then **Run anyway**, and use the `.sha256` file to check the download. Windows 11's Smart App Control is stricter than that prompt and has no Run anyway: see [the note under Getting Bob](#windows-11-smart-app-control). If Bob is useful to you, a star on this page genuinely helps.

Once signing is set up:

- Only files built from this repository's source by its GitHub Actions workflow (`.github/workflows/build.yml`) will be signed. Electron's own runtime in the zip stays unchanged and unsigned by Bob.
- Committers and reviewers: the members of this repository with write access.
- Approvers: the project owner. Every signing request for a release will be approved by hand.

**Privacy policy** ([PRIVACY.md](app/docs/legal/PRIVACY.md)): This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. Bob reaches the internet only for downloads you confirm, voice samples you play, web searches if you turn on "Web search", and online services you switch on yourself. Bob sends no telemetry.
