# Bob changelog

What changed in the newest 10 versions of Bob, newest first. Each version also has its own page, with the download, under [Releases](https://github.com/MouseWurX/Bob/releases).

This file is made from app/docs/releases by `node installer/make-changelog.js` (run in the app folder).

## 1.5.257

### New

- **Bob uses the models you already have.** The first time he starts, Bob looks on every drive for .gguf and .safetensors files over 20 MB (from voidtools Everything's index when it's running with its es.exe command line, otherwise by walking the drives, skipping Windows' own folders) and links each into his models folder's *found* folder: a hard link on the same drive, a file link on another (Windows needs Developer Mode for those), or, when neither works, he reads it where it is. Nothing is copied, moved or deleted. **Find on my drives** on the Found tab looks again. Windows, Mac and Linux; the phone app uses the Bob it talks to.
- **Skills, only where Bob needs them.** Short know-how sheets Bob reads before a kind of job our graded test runs (about 19,000) show him getting wrong: code and repository work (16-59% by kind), looking things up (51%), Blender (61%), Office files (67%) and Godot games. Each is written from that job's most common misses. Mail passes 96%, so it gets none. He reads only the sheets your request is about, and the chat shows a 🧰 line. On, with a switch in How Bob works. Windows, Mac, Linux and Android.
- **One plain setting for chat memory size, up to 1M.** A **Size** menu sits next to the chat meter (and on the Cellar page): 32K to 1M, or **Biggest that fits**, the default for Qwen 4, which starts at its native 1M and steps down until it fits your card and memory. It sets every session at once, shows even on a new chat, and is also on the Brains page in Settings. Windows, Mac and Linux; the phone app uses the Bob it talks to.
- **👍 Save as a lesson next to 👎 Save as a test.** Under an answer, a lesson goes to the Lab's new *From my chats* lesson set, with the steps Bob took; a test stays a test. A question that is a test can't become a lesson, and the other way round.
- **Our Models in the Brain catalogue.** A new section near the end of the catalogue, closed to start with, lists the models MouseWurX made: our WickTrim quants of Qwen 4 35B-A3B, Nemotron-Labs Cascade 3 30B-A3B, Muse Glimmer 1.5 30B and NemoChonk 95B-A7B (Mistral 5 Nano), 26 files in all. Each model has its own header, and each quant has its own row with its file size in MB. None is recommended (unproven in our lab, as we have yet to test). They need this version, so older Bobs leave them out. Our older models (the Flash-Next cuts and the WickTrim 4B build) are no longer listed. Windows, Mac and Linux; the phone app keeps its own list.
- **Qwen 4 35B-A3B in the Brain catalogue.** Qwen's newest 35B-A3B (Unsloth's UD-Q4_K_XL, about 37 GB with its picture reader) is a trial brain under Qwen. Its 11.5 GB word table stays on the drive and the engine reads the rows it needs, so Bob never reads this brain in whole and Lock brain memory skips it. It gets Qwen's own settings (thinking 1.0 / 0.95 / 20, presence 0; no thinking 0.7 / 0.8 / 20, presence 1.5), thinking is switched off with Qwen 4's top-level `reasoning_effort`, and its built-in guesser guesses one word ahead when part of it is in RAM, two when it is all on the card. Not tried on Bob's own jobs yet (unproven in our lab, as we have yet to test). The published brain list carries it to older versions, without the new settings. Windows, Mac and Linux; too big for phones.

- **Bob checks his work before he says done.** After I change code, I'm not done until the project's tests pass on the newest version: I find them from the changed file's folder (npm test, pytest, cargo, go, make test or check), run them, fix what fails and run them again. A failed run no longer counts, and a change to comments or text files alone needs none. I never ask you anything for it and it never traps a job, Autonomy or not: after two more goes, or if you turn the test command down, I stop and say plainly what still fails. **Check the work before done** in Settings, Agent; on to start with. From the Models project's check-loop trials. Windows, Mac and Linux; the phone app uses the Bob it talks to.
- **A missed edit shows the real lines.** When an edit's find text isn't in the file, I'm now shown the closest lines in the file word for word, with their line numbers, so my next try copies them. When two places fit equally, nothing is added. All systems.
- **Long command output is saved whole.** Output over 25,000 characters is saved to a file first (the first line says where, so I can read or search the rest), and I see its start, its end and, from the middle, the lines that look like errors, with their line numbers. Before, the middle was just cut. All systems.

### New in the Lab

- **Card size test kit, CUDA and Vulkan.** The Lab's card size test (forge plan tier-sweep) now runs Bob's own defaults on each rented card twice, once with a Vulkan-only engine and once with CUDA, and puts both in one table. Each rented card has its own cap and fetches the kit by commit, so the request stays about 1 KB (the old kit hit a 413 too large error). Before anything is rented, check-downloads.mjs looks up every file the pods will fetch. It stops itself on a failed check, a slow download (under 20 MB/s) or 15 quiet minutes, saves results after every row, and has no time or token limits; loops are caught by a loop guard. Rentals go through Lamplight's stand-in pods (one pod per card, the kit fetched by commit), and the kit can pin a newer Lamplight release than Bob's own. A simulated 16 GB card joins the 8 and 12 GB ones. On 16 GB and bigger cards it also runs Qwen 4 35B-A3B GSQ-RCO IQ3_XXS, added as a brain of your own, with Bob's own settings, and the table says which new engine parts each row used. dry-run.sh runs the whole kit here with a stand-in engine first. Linux rented cards only.

- **The Lab's Workbench.** The Lab now opens on one simple page, like a paint program: tools down the left, your brain in the middle, the tool's few settings on the right, and a bar along the bottom with the running job, its progress and a Stop button. The tools: Make it smaller (on this PC, or on a rented card), Mix two brains, Experts from several brains, Stack layers, Add eyes, Eyes off, No refusals, Cut experts, Test it and Teach it. A tool that can't work on the brain you picked says why. The other tabs stay as they were. Windows, Mac and Linux; a phone can watch but doesn't start jobs.
- **Make small files on a rented card from the Lab.** Type a brain's Hugging Face name, where the files go, the sizes and the most you'll spend, press Check everything, then Rent and run. Before anything is rented Bob checks both keys, that he can really upload to your repo, the card's price, your RunPod balance and his time and cost guess against your cap. The card stops itself at the cap, when the download crawls, or when nothing new is written for 30 minutes; Bob checks every file on Hugging Face and deletes the card. Keep the PC on and Bob open while it runs. Renting stays off until you tick Let the Lab rent cards. Not yet tried on a real rental (unproven in our lab, as we have yet to test).
- **Cut a big brain on a rented card from the Lab.** Cut experts, On a rented card: type the brain, how many experts to keep, and what to count on (general text or one of your lesson sets). When the cut is ready, pick Download to this PC, Upload to Hugging Face, or both; downloads resume where they broke and are checked against the card's copy, and Use in Bob puts a file with the brains made in the Lab. The card waits for your pick only as long as you set. Not yet tried on a real rental (unproven in our lab, as we have yet to test).
- **Chat with a big brain on a rented card, and keep the good answers as lessons.** Chat on a rented card: pick a running file on Hugging Face, and the Lab rents a card that holds all of it, runs it on Lamplight with only lossless speed settings, measures its words a second and opens the chat in the Lab. 👍 saves an answer as a lesson, 👎 as a test (never taught). It ends after the idle minutes you pick, or at your cap. Not yet tried on a real rental (unproven in our lab, as we have yet to test).
- **Four more ways to mix brains:** task arithmetic, DARE, DARE-TIES and Model Breadcrumbs join the plain average, SLERP and TIES, with density and strength settings. Free, on this PC.
- **Experts from several brains:** 2 to 8 relatives become the experts of one new brain (Llama-type into Llama with experts, Qwen3 into Qwen3 MoE), with a router started from words you give each expert. Works from full-size or running files. Free, on this PC. Unproven in our lab, as we have yet to test the brains it makes.

- **Digest into knowledge.** A new Workbench tool: pick files or folders (text, Markdown, web pages, Word, OpenDocument, RTF, e-books, PDFs), the pack the facts go in and the brain that reads them, press Check, then Start. The brain writes down each fact as thing, property, value and unit, pointing back at its file; facts that disagree are kept side by side and marked. It runs here, or waits its turn in a job queue folder you give it; Bob takes his own brain off the card while it reads. Stop keeps what's read, Resume reads only what's left, and a broken engine stops the job by itself. Short files (a line or two) are read too. In a job queue it asks for 8 GB of RAM at most, since the engine reads the brain's file from the drive as needed. Add to a pack later: pick the pack you have and the files it already holds are skipped (a file changed since is read again and replaces its old facts), so a big library can go in a folder at a time. Files are read on the computer Bob runs on; files on another computer need copying over or a shared folder. Tick *Let Bob start these from chat* (off until you do) and Bob can start one when you ask. The suggested brain is the uncensored Qwen 4 35B; the packs are in Lightsmith's shape, so they carry over. One trial so far (1,582 facts from 200 passages in 14 minutes); unproven in our lab beyond that, as we have yet to test more.
- **Knowledge packs are checked against the printed pages.** Each passage gets a quality score (lost formulas, cut-off lines, odd superscripts, pages that need OCR), so damaged pages are read again by OCR. Facts from damaged text are marked low confidence, and every fact left out is listed with the reason. Before Use in Bob, a person checks about 30 passages a book against pictures of their pages, and each book needs 90% true. The reader's rules now keep logical conditions ("for finite groups") and skip damaged formulas instead of guessing. Docling's versions are pinned in `docling-requirements.txt`. Unproven in our lab, as we have yet to run it on a real library.
- **Try PaddleOCR-VL for the formulas.** Digest into knowledge can have PaddleOCR-VL (about 1B, Apache 2.0, on this computer) read every formula Docling finds in a PDF, with Docling's reading kept beside it to compare. The steps to set it up and to compare two packs of one book are in the guide. Windows, Mac and Linux. Unproven in our lab, as we have yet to test it on a real book.
- **Fit a big brain.** A new Workbench tool for brains made of experts. Check says in plain words where the experts go: on the card, on the card and in RAM (the busiest on the card), or, only when it doesn't fit in both, the cold ones read from the SSD as needed. Start runs one job: eight checkable tests with rerouting off, then on (a loaded expert stands in for one that isn't), counts which experts stood in, heals those stand-ins on the processor into an adapter (the brain file isn't changed), tests again with it, and shows a before and after table (right answers, same words, writing speed, stand-ins a word). Stop and Resume carry on from the step that was going; a stalled answer stops it; it goes through the job queue folder if you set one. *Put the adapter in the slot* adds it to the brain's Set up page under **Heal adapter**, with a strength, and **Read cold experts from the SSD** is a switch there, off to start. Rerouting in chat stays behind Turbo. Windows, Mac and Linux; a phone can watch. With Brain Engine's act-dump tool (Lamplight 0327) beside the engine, the heal learns from what the experts really read; without it, from made-up inputs. Unproven in our lab, as we have yet to test it on a real brain.

### Fixed

- **The calculator counts dates.** "2026-11-07 - 5" used to come out as 2003 and "2027-01-27 - 2026-01-27" as -55. Now a date plus or minus days, weeks, months or years gives the date (and its weekday), one date minus another gives the days between, and a date sum it can't do is refused. Windows, Mac, Linux and Android.
- **Sheets: formulas and dates work as written.** A formula written the Excel way, with commas (=IF(A2>1,"big","small"), =ROUND(A2/B2, 2)), used to come out wrong, and a date like 2026-12-28 went in as text. Formulas that name another sheet the Excel way (=Inputs!B1*2, ='My data'!A1+1) gave #NAME?. Now formulas work either way, Excel's or LibreOffice's (=$Inputs.B1*2), and dates are real dates you can sort and add up, read back as 2026-12-28. Windows, Mac and Linux (where LibreOffice runs).
- **Home-network pages open in my browser.** Asking about an address like stock.lan, printer.local or a 192.168 address now brings up my browser, and when the page reader turns one down it says browser_open can open it. With fewer limits on, my instructions now say what you allow (deleting for good, sending things out) instead of only naming the switch. Windows, Mac and Linux.
- **Qwen 4 keeps thinking through a job.** I now hand Qwen 4 back its own thinking from the earlier steps of the job it is on, instead of empty thinking that it learned to copy and then skipped thinking. When chat memory runs short, the oldest steps' thinking goes first. Thinking from earlier chats isn't kept. Windows, Mac and Linux.
- **Browser jobs no longer stop early on "try again" pages.** When a site shows the same page after I fill its form again, a browser step that worked (its answer starts "Done:") now counts as progress, so I keep my tools, for up to 5 rounds in a row with nothing else new; then I stop and tell you what I have. Windows, Mac and Linux.
- **Bob's engine is Lamplight 61.** NVIDIA's CUDA runtime now comes with Lamplight's own release, so on an NVIDIA card I no longer download anything from llama.cpp. Chat memory can grow while a brain runs on an NVIDIA card (LLAMA_GUPPI_GROW=0 turns it off), and a brain with a LoRA on its experts writes much faster on CUDA (122.6 vs 16.4 tokens a second in Lamplight's test); its answers may be worded a little differently than on 60 (GGML_CUDA_LORA_EXPERTS=0 brings back the old way). Windows and Linux.
- **Bob's engine is Lamplight 60.** GUPPI now lives inside the engine and picks its own tuning (see the next line). A brain file named for MTP that has no MTP head now runs without MTP instead of failing, and Qwen 4's head is found when it sits beside the brain. It now goes in its own folder by itself, no longer laid over the official llama.cpp download, so no leftover library from that one can load; on an NVIDIA card only the CUDA runtime files come from llama.cpp's release (CUDA 13 on Windows, CUDA 12 on Linux). Finding a brain's refusal direction always gives both lists the same number of asks. Windows and Linux.
- **GUPPI tunes Lamplight 60 himself.** From Lamplight 60, GUPPI lives inside my engine, and a setting I pass him beats his own pick. So with 60 or newer I stop passing the chat memory size and type, the reading step, card layers, the fit, the copy cache, MTP, chunk reuse and my engine keys unless you picked them, my own copy of his planning stays out, and the chat memory size you see is the one the engine reports. I know GUPPI is there because the engine says so once loaded. Lamplight 59 and older, and built-in graphics (not tested with GUPPI yet), keep my old way. Windows, Mac, Linux and Android.
- **Bob's engine is Lamplight 59.** With Qwen 4, a second guesser now works beside its own MTP guesser, so I write coding replies faster (14 to 31% in our tests on a 5070 Ti). It needs about 512 MB of RAM, and when RAM is short the experts get it first. I also drop the oldest saved chats to keep 3 GB of RAM free. Windows and Linux.
- **Bob's engine is Lamplight 58.** A brain's "Answer without refusing" set up on an older engine has to be set up again once on 58; Bob marks it out of date by himself and asks again when you turn it on.
- **Bob's engine is Lamplight 57.**
- **Bob's engine is Lamplight 55.** It fixes three things the card size test found: Gemma 4 crashing at its first reply with one chat on CUDA and the processor, Qwen 4 failing at its first prompt on Linux when it read its word table through the drive window, and GUPPI's Vulkan plan going a few MiB over the card on 24 GB cards with Qwen 4. Its Linux CUDA part needs the CUDA 12 runtime (libcudart.so.12) on the system, as before. Windows and Linux.

- **Qwen 4 reads its word table from RAM when there's room.** Bob read Qwen 4's big word table from the drive through a small window on every computer. On the card size test that window made reading about 3.6 times slower on CUDA and 2.5 times slower on Vulkan (a 32 GB card: 2,820 against 777 words a second, and 1,719 against 674; single runs on two different rented machines). Bob now uses the window only when RAM is short for the table: the table, the part of the brain that doesn't fit on the card, and the bigger of 16 GB or a quarter of RAM for everything else. A 32 GB PC with a 16 GB card keeps the window, as before. GUPPI's calibration loads the brain the same way. Engine tuning set by hand still wins. All systems.

- **Card size test: Vulkan on rented NVIDIA cards.** The kit no longer installs NVIDIA's Vulkan driver from Ubuntu, whose version never matches the card's own driver exactly (the first run stopped there on every card). It uses the driver already in the rented machine and writes the one file that points Vulkan at it.

- **Bob uses a newly downloaded engine straight away.** Bob chose which engine program to run only when he started. If Brain Engine was downloaded after that (a first start, or a computer with no graphics card), he kept trying the empty llama.cpp folder and every reply came back empty until a restart. He now picks again as soon as an engine download finishes. A llama-server you set by hand still wins. All systems.

- **Card size test: failed loads say why.** The kit looked for Bob's "engine failed to load" file one folder too high, so failed cards said there was none. It now finds it, saves the exact start command beside it, and puts Bob's own error message in the failure line. Rows whose brain is Gemma (on cards and on the processor) run with one labelled stand-in setting until Lamplight's fix for a Gemma 4 crash ships (LLAMA_KQ_MASK_POS=0). The table names it, and it is not one of Bob's defaults. The table also lists any card and brain that writes 25% or more faster on one engine than the other.

- **The CUDA engine installs on Linux when its runtime is there.** On Linux, Bob now reads which CUDA runtime files the engine's CUDA part was built for (Lamplight 51 and 52 need version 13 of libcudart, libcublas and libcublasLt) and counts each one as there when it is in the engine folder or your system already has it, such as from a CUDA install. Before, any libcudart in the folder counted, even the wrong version, and one on the system never did. Linux only; Windows and Mac are unchanged.

- **Digest into knowledge's reader starts again.** Since the pack.db change the reader copied into each job folder looked for a file that wasn't there; it now gets its own copy.
- **Installing from the source folder no longer runs every test.** The install window ran all 375 test suites, and a copy of the app folder on its own (without the folder around it) failed on checks that read files from that outer folder, so Bob didn't install. It now runs a quick check that this Bob starts: every script parses, and his server starts in a temp folder and answers with his version and engine state. The full suites run on GitHub before every release (and with the window's -FullTests switch).
- **Paste an API key for Claude, Gemini and OpenAI.** Their sections in Settings, Agents only said to add an environment variable, so turning on the chat head left no way to add the key. Each now has a box: paste the key, press Save key, and it's kept locked on this computer (only ever sent to that company) and the helper switches on. Remove key takes it out. A key set as an environment variable still works. Windows, Mac and Linux.
- **Changing Windows files works first time.** Bob's edits failed 12 times in one afternoon with "The find text isn't in the file": the file had Windows line breaks and his copy didn't. Line breaks and spaces at line ends no longer stop a match (it still has to be one place), the change keeps the file's own line breaks, and a miss says which line to read again.
- **Commands that are part of Windows run.** mkdir, start, type, dir and the like are part of Windows' command window, and npm and npx are .cmd files, so Bob's commands said "Couldn't find the program mkdir" (and npm four times in one afternoon). They now run through the command window; a word that would start another command there is refused, as before.
- **Qwen 4 tool calls written as text now run.** Qwen 4 sometimes writes a call as `<function=...>` text; Bob now runs it instead of showing it.
- **One No is one No.** A No on a card used to read as "never again in this chat", even after you said it was a slip. It now covers that one step; say yes or ask again and Bob goes ahead.
- **git stash is not "sending code out".** Only a real `git push` (or send-email, request-pull) is refused while *Don't send anything out* is on.
- **No more failed spreads on every load.** An engine built without card sharing is remembered, so Bob stops trying to spread a brain over Bob-Net on it before every load.
- **Autonomy really is autonomous.** With Autonomy on, Bob used to ask before every command and file write once he had read a file or web page in that job. He now keeps going, and can read and look in folders on every drive. The hard limits stay: the Recycle Bin only, secret files, dangerous commands, nothing sent out, password boxes, and e-mail still asks.
- **Answered cards turn grey, and Stop buttons end with the job.** Approved or refused cards no longer stay red, and a command that ends any way at all takes its Stop button away.
- **A full chat leaves old messages out instead of stopping.** When the brain said a chat was too long, Bob stopped with "more than this brain can hold". He now leaves the oldest messages out of what he sends (they stay on screen) and says so.
- **Thinking shows in the chat bubble; the right-hand panel is gone.** Bob's thinking used to show only in the Now running panel or the pop-out window. It now shows in his answer's bubble, which opens to most of the screen when clicked, and the panel is gone.
- **No brain swap on a hand-off with one brain.** In one-brain mode the Coding copy now loads at the main brain's chat memory size, so handing off no longer reloads the same brain.
- **The status bar says "about" when it can't measure the card.** On Windows the card can't report one program's share, so a brain bigger than the card was shown as all on the card. It now shows a split, marked "about".
- **Bob can make folders.** *Make folders* is on by default; a switch you turned off yourself stays off.
- **Gaming's memory note tells the truth.** The Brains page used to say a Gaming brain on the processor takes no RAM from your game. It still uses system RAM, so the note now says that, and calls 32K Gaming's starting size, not a fixed one. Nothing about how Gaming runs changed. Thank you to Citizen Fog (underwoodcharley-cmyk), who found it and sent the fix (#313).
- **GUPPI no longer leaves layers of a brain that fits in RAM.** When a brain only just fits the card, the engine's own fit planned for more card memory than it used and left a few layers in RAM, and a brain that isn't made of experts then wrote at half speed or less (Qwen3.6 27B on 16 GB: 25-55 tokens a second, against 85-135 with every layer on the card). Calibrate GUPPI for this PC now tries both ways for a brain between half the card and all of it, and keeps every layer on the card where it ran safely and faster; a load that doesn't start that way loads again at once with the fit. GUPPI's table of test results now keeps how much of the card each brain used, with the 27B's 16 GB runs added, and *Whole on the card from GUPPI's table* (off) lets him use it before you calibrate. The card's free memory comes from NVIDIA's tool or from the engine itself, so both work on AMD, Intel and every other card the engine runs on.
- **Tried in the real app on the owner's PC, and fixed what still failed there.** With Autonomy on, Plan before big jobs no longer stops Bob to ask for a plan. A command written as one whole line (like `mkdir "C:\My folder"`) now runs instead of "couldn't find the program". The 🧰 line naming the know-how Bob is using now shows in the chat. The web know-how says to use web search and the page reader, not curl. Save as a lesson and Save as a test work on an answer made of several messages, and say so if the answer isn't saved yet. The opened report bubble now covers most of the window (Esc or its top line closes it).

### Docs

- [How the knowledge pipeline works](../knowledge-pipeline.md): for builders, from PDF to pack, the quality score, the fact checks, lookups and the two checks a pack passes before Bob uses it.
- [Digest into knowledge, step by step](app/docs/KNOWLEDGE-BUILD.md): turning your files into facts in plain steps a person can follow, adding to a pack later, files on another computer, big libraries, and what to do when something goes wrong. The same steps are in Help.
- README: a thank-you list for everyone outside the project who has sent Bob a fix.

**Where it works:** the Brains page on Windows, Mac and Linux.

## 1.5.256

The brain list updates from GitHub, a picture text reader for pictures to Excel, downloads in pieces, the calculator on, and a lot of new switches that start off.

### New

- **The brain list updates without a new Bob.** **Auto-update the brain list** (Settings, Going online) is on to start with. Bob now reads the list from its own published branch, which only takes a list that passes the same checks Bob makes (every file pinned with its size and sha256). A brain can say which Bob it needs (`minBob`), and an older Bob leaves it out until you update. Turn it off for the list that came with this version. Windows, Mac and Linux; the Android app keeps its own list.
- **Picture text reader** (🧰 More tools). Bob reads the words and numbers in a picture before the brain looks, so a photo of a table or an invoice turns into an Excel file that adds up. On to start with only while Qwen 3.8 27B is your brain (it got 18 of 20 pictures fully right with it, 13 without); off for every other brain, and your own on or off always wins.
- **Downloads in pieces.** A brain file over 256 MB downloads in 4 pieces at once, with the same checksum, and Pause and Resume carry on piece by piece. Downloads, Settings, **Pieces at once** offers Off, 4 or 8. PC and Android.
- **The calculator is on** (More tools), so sums are worked out, not guessed.
- **Magnus and Maximus say "being tuned".** Both still work as before; their tip says Medius is recommended for now, while their workflows are tested.
- **Catalogue:** Inkling 2 Mini (trial), Qwen3.8 Flash Next abliterated (57 of 65), abliterated brains for the families Lamplight runs, and Heretic and huihui twins side by side (15 new uncensored entries). Raon's held-out job results are on its card.

### New, off until you switch them on

- **Gap fixes** (More tools, Gap fixes): forget one memory, make folders, make files read-only, print, and a real .xlsx file, from what went wrong in real jobs.
- **Quick follow-ups in long chats** (Chat extras): the start of what the engine reads stays the same, so the next question in a long chat only reads what's new.
- **Facts first** and **Read what you were given**, and **Effort on one brain**.
- **Routines:** build jobs by wiring boxes together, and bring in n8n workflows.
- **Phone hands:** Bob uses your apps on Android and runs your Shortcuts on iPhone. **Apps hand** on a Mac and Linux (a trial).
- **Android:** a desktop layout for Samsung DeX, and a rented brain on the phone itself (Gemini 4 Neon, OpenRouter or Together AI) with its own key and a month limit that starts at $0.
- **Gemini 4 Neon** as a rented brain on the PC (you pay Google per answer).
- **Live dials:** picture reader, layers, guesser, flash attention and memory on the card changed with the brain loaded, and GUPPI fitting his working memory to the card. These need Lamplight 0151 or newer; the Lamplight 46 that Bob installs leaves them alone.
- **Lab:** scale healing, mixed bits, bits by part and bits by word, with stock GGUF types.

### Fixed

- **The stop-mid-step test** checks what the stop did, not the clock, so a busy Mac no longer fails it.

### Docs

- README: shorter and in a clearer order, which brain for which computer, and Lamplight's own repo for the engine.
- Bug Buster: our worst bugs and how we fixed them. A Legion Go agent setup guide. `npm test` runs suites side by side, and `--changed` runs only what a change touches.
- We keep our own copy of llama.cpp b12359 and ship its source with a code map.

**Where it works:** Windows, Mac and Linux, and the Android app where it says Android. The engine is the same Lamplight 46 as 1.5.255.

## 1.5.255

Brain Engine 46, GUPPI driving by default, the Per-chat engine cache on, and no caps on how long a job runs.

### New

- **New brains without a new Bob.** **Auto-update the brain list** (Settings, Going online) is now on to start with. Once a day Bob reads his published brain list from GitHub, so a brain added after this version shows up in the Brain catalogue. The list goes out only after it passes the same checks Bob makes (every file pinned with its size and sha256); a brain that needs a newer Bob is left out until you update; GitHub failing keeps the list he has. Nothing about you is sent and nothing downloads by itself. Turn it off for the list that came with this version. Windows, Mac and Linux; the Android app keeps its own list.
- **Brain Engine 46.** llama.cpp b12359 with our own patches, up from Brain Engine 43: eleven fixes from upstream llama.cpp, upstream CUDA speed-ups, upstream Vulkan speed-ups and AMD driver fixes for handhelds, tool-call parser fixes, a cap on the deeper look-ahead guesses, Inkling's loop layers in fewer steps with the same words, and on Linux the experts in RAM registered with the card. Anything that can change a brain's answers stays behind Turbo, off. New in 46, both Turbo tests from llamAmpere (MIT), off unless switched on: **Turbo: keep more guesses** and **Turbo: sharp start** (the chat's first 128 tokens kept at 16-bit).
- **Per-chat engine cache, on by default.** Each chat's reading is saved to disk, so going back to a long chat or restarting Bob is quick, with the same words. The engine keeps a few chats in RAM too, and gives them back before the computer runs short (GUPPI's 512 MB floor), and a chat file cut short by a crash is refused instead of stopping the engine. Built-in engine only; not brains that see pictures.
- **Find my other Bobs on the phone.** The phone finds your other Bobs on home Wi-Fi and over Tailscale through paired Bobs, and its menu is now in groups.
- **GUPPI drives by default** (Governor of Unified Placement, Paging, and Inference, the Conductor). With Brain Engine 43 or newer, GUPPI fits the engine to the machine he's on: a brain of experts bigger than the card gets the expert copy cache, a brain without experts keeps Bob's own reading step, and the top reading step comes from the speeds he measured on that computer, not the biggest that fits. If a step leaves the card under its 512 MB margin he steps straight back. "Let Bob pick" and "I'll set them myself" still win when picked.
- **GUPPI's notes in the chat.** Each engine change gets its own small record in the chat, for you only, never sent to a brain.
- **Bob's cube.** The live experts map in the porthole, with Help giving the measured cost of Real experts.
- **Legion Go agent setup guide** (docs/HANDHELD-AGENT-SETUP.md), written for the hardware.

### Fixed

- **The chat cache in RAM no longer runs the computer out of memory.** With the expert copy cache every expert stays in RAM, but the engine's RAM cache of chats was sized as if only the part off the card was there, so with Qwen3.6 35B on a 32 GB computer it could grow past the RAM and the engine was killed. It now counts the whole brain, and in a container (Docker, a rented machine) it counts the container's own memory limit. Found on a rented 16 GB card.
- **A brain with a picture reader loads on a 16 GB card with the copy cache.** The copy cache filled the card before the picture reader loaded, so the reader found no room and the engine stopped at every load ("cudaMalloc failed: out of memory"). The copy cache now leaves the reader's room free (its file size plus 512 MB). Found on a rented 16 GB card with Qwen3.6 35B.
- **Brain Engine on Linux runs on older systems and uses its own CUDA part.** The Linux engine is now built on Ubuntu 22.04, so it runs on glibc 2.34 or newer instead of needing 2.43, and it carries our own libggml-cuda.so, built from the same patched source, instead of borrowing the stock one. Its CUDA part needs an NVIDIA driver for CUDA 13 (580 or newer) and the CUDA 13 runtime files; without them the engine runs on the processor. Bob now also puts the engine's own folder on LD_LIBRARY_PATH when he starts it, so the engine finds its own libraries from any folder (before, it stopped at once with "cannot open shared object file"), and when he installs or updates an engine he keeps its library links as they are (before, they pointed at a folder he then deleted, so the same stop came back).
- **No step, call, reply or time caps.** A reply stuck repeating itself is stopped and said loudly instead.
- **A long paste's job kind** comes from its ends, not its size.
- **Tool results cut too early.** Before cutting anything to fit the chat memory, Bob asks the running engine for the exact token count. A 16K-token message in a 32K chat memory was cut on the first reply because of a guess.
- **GUPPI and brains of experts.** The brain file reader missed the expert count, so a brain of experts bigger than the card never got its expert copy cache. It does now.
- **Thinking off reaches Inkling.**
- **A Brain Engine set up by hand on Windows.** A marker file saved by PowerShell starts with a hidden byte-order mark, and Bob read that engine as plain llama.cpp, so GUPPI never drove. It reads now, and a marker that can't be read says so in the logbook.

### Docs

- README: set-up steps for every hardware tier, a Supported brains list made from the catalogue, the Flash-Next cuts (unproven in our lab, as we have yet to test).
- The dissertation: Flash-Next REAP levels and the 80% cut, tools tested, the engine work of 23 November, GUPPI through Bob's own code path, and reusing chat memory.

**Where it works:** Windows, Mac and Linux. GUPPI needs Brain Engine on a graphics card (Windows or Linux); on a Mac or the Android app replies go ahead as before.

## 1.5.254

KRAFTON's Raon-1 brains are in the catalogue, and I can download brains that need a Hugging Face account.

### New

- **KRAFTON's Raon-1 mini and nano in the Brain catalogue.** A 29B coder that works 4B at a time, and a 3B small brain. They need Brain Engine 37 or newer (this release has 43), and a card on an older engine says so. Their downloads don't need a Hugging Face account.
- **Brains that need a Hugging Face account.** Some brain makers only let a signed-in account that accepted their terms download their brain. Save a read-only Hugging Face key as HF_TOKEN in 🔐 Locked secrets and switch on **Download brains that need a Hugging Face account** (Settings, How Bob works, Going online), and those brains get a normal Download button. Off to start with.
- **Your key stays put.** I send it only to huggingface.co, only for those brains, and drop it before Hugging Face hands the file to its storage. Every other download stays signed out. The key is locked like your other keys and never shown or logged.

### Fixed

- **The Conductor and MTP.** While the Conductor drives on a graphics card, MTP stays off. On the test PC, MTP's own working memory still pushed about 200 MB off the card and the job ran 3% slower. Without MTP, the Conductor's job took 36.3 s against plain's 37.0 s, with the same words.

### Docs

- The dissertation's 23 November results: the release gate, the Legion Go runs and the expert RAM test on Linux.

**Where it works:** Windows, Mac and Linux. Bob for Android doesn't download these brains yet, and its phone engine doesn't run Raon.

## 1.5.253

A new engine, Brain Engine 43, and Routines. Long reads are faster, and Bob fits better on built-in graphics.

### New

- **Brain Engine 43** (Settings, How Bob works, Engines). This is llama.cpp b12359 with our own patches, up from Brain Engine 8. Lossless speed-ups are on from the start. Long reads use the experts already on the card where they sit, and read ahead (on the test PC, long reads were 24% faster at 32K and 35% faster at 64K, with the same words). Everything that can change words stays behind Turbo, off.
- **MTP for everyday brains** is on for brains that come with their own guess-ahead head. It guesses a few words ahead and checks them, so the words don't change.
- **The Conductor** (Settings, How Bob works, Engine tuning; off to start). It plans the card's memory before loading: the brain, the chat memory, the expert copy cache and the reading step, inside the card with a 512 MB margin. It also picks the reading step for each prompt.
- **Routines** (Settings, Hands, the Routines Hand; off to start). Build a job by wiring boxes together, like Blueprints, and bring in n8n workflows. While the Hand is on, Bob's menu has a Routines row.
- **Raon-1 mini and nano** can run on Brain Engine 43. They come into the catalogue in a later release.

### Fixed

- **Built-in graphics (Legion Go and other shared-memory PCs).** I keep Windows' share: the chat memory shrinks to fit, a split brain's processor part stays memory-mapped, and the picture reader goes out when no size fits and comes back for a picture. Memory kept for Windows starts at 0.5 GB. On a Legion Go, gemma4-e2b at 32K went from 25 to 34 of 35 layers on the graphics, wrote 28.7 words a second instead of 17.5, and left 2.55 GB free instead of 1.68 GB, with the same words.
- **A step switch with MTP on** no longer stops the engine.

**Where it works:** Windows, Mac, Linux and Bob for Android.

## 1.5.252

Rentals are safer, and you can pick a quant level or finish a robot check yourself.

### New

- **Pick a quant level** (Settings, How Bob works, Brains; off to start). A brain that comes in smaller files gets a Quant level menu. Every level is listed, with how it did in our tests and whether I recommend it. The choice is yours.
- **Let me finish robot checks** (Settings, Connections, Private web; off to start). When a page wants a person, I ask first, open it in my browser window and wait while you finish it. I never click or type on the check myself.

### Fixed

- **Rentals.** Your account key no longer goes onto a rented pod. A pod that vanishes or stops fails at once with the service's reason. The pod's server log is kept, and an early exit waits for it. Stopping a pod that's already gone counts as stopped.
- **Borrowing.** "Borrowing More Brains" goes away once a lending Bob takes his card back.
- **Add a rental** shows the right boxes for the service the first time it opens, and refuses a bare `.gguf` name that would start a paid pod with nothing to load.
- **A folder that isn't on my list.** When a Files or Office job needs a folder you haven't ticked, a card asks "Add it?" and I carry on once you press it.
- **Hands switched off.** If a job needs a Hand that's off, I show the Switch it on card and say plainly that nothing was done.
- **Pasted paths.** Quotes and invisible Windows marks are stripped from folder paths you paste, and Settings, Hands says why a folder wasn't added.
- **Bob-Net engine check.** Before lending a card, a Bob checks that both sides run the same engine build. The logbook says why when they don't.
- **Chat page.** The job time bar is a thin line along the bottom of the window. Clear chat is a plain button at the top right. The fade line only shows once something has faded. Gaming's unload plays the cube's letting-go animation.
- **The newest message gets the answer,** not an old ask that was stopped earlier.
- **Long jobs read faster.** I read the time once per turn, so a minute ticking over mid-job no longer makes the engine read every step again.

### Docs

- How we test brains (`docs/TESTING.md`), costs to 16 Nov, and the dissertation's new results table, direction chapter and 21 Nov harness runs.

**Where it works:** Windows, Mac, Linux and Bob for Android.

## 1.5.251

One way to pick brains, and I find your brain files every time I start.

### New

- **One brain picker.** Every brain menu follows the same rule: any brain you have can take any thinking job. Gaming and Seeing pictures still need a brain made for them. A brain that wasn't made for a job is marked, never hidden.
- **Brains page.** The Main brain row has its own picker and does every job. "+ Add a brain" makes a row for the jobs you choose. With One brain on, you just see the main row. A line shows your card, processor, memory and free drive space.
- **Catalogue.** Each brain is listed once in one Brains list, grouped by family, with the jobs it was made for.

### Fixed

- **I find brain files at every start,** and look again when my list is more than ten minutes old, so a brain you just copied in shows up.
- **gpt-oss 120B is listed once.** It had two entries for the same file.
- **Add a brain from a file is on the Brains page,** and if the window's picker comes back empty straight away, I open my own.

**Where it works:** Windows, Mac, Linux and Bob for Android.

## 1.5.250

Amnesia mode lets go again.

### Fixed

- **"Turn off and forget" works again.** A cancelled or failed task left in the Tasks list (they stay for a week) made me refuse to turn Amnesia mode off, so nothing got forgotten. Now only a task I'm running right now holds it up. The banner also says the day when Amnesia mode started on another day, so "since 5:31 PM" can't read as later today.

**Where it works:** Windows, Mac, Linux and Bob for Android.

## 1.5.249

A much bigger brain catalogue, Turbo-ready copies of stock Qwen, and big expert brains you can download.

### New

- **More brains to pick from.** 31 new brains across the Community, Naughty and Official lists. The Naughty list is other people's remixes of open brains with the refusals taken out, and it carries a warning.
- **Turbo-ready stock Qwen.** Copies of stock Qwen 35B, 27B, 9B and 4B that carry the extra layer for drafting ahead (MTP), so they can answer faster on Brain Engine.
- **Big expert brains as downloads.** GPT-OSS 120B, Qwen3-Next 80B, GLM-4.5 Air and Llama 4 Scout. A brain that comes in parts downloads every part, and its extra files sit beside part 1.
- **One card for every brain.** Every (i) in the catalogue shows the same card. Room says how well the brain splits across cards, and Here says how it would split on your setup.

### Fixed

- **Catalogue brains download my own pinned files.** I only use Ollama when you set it as your engine yourself.

None of the new brains has been tried in the Lab yet, so treat them as new.

**Where it works:** Windows, Mac, Linux and Bob for Android. The big expert brains need a big computer or several Bobs.

## 1.5.248

I hear you on my own now, there's a log of what I did if you want one, and Gaming with One brain truly leaves your card alone.

### New

- **I hear you without Ollama.** "Hearing you" uses whisper.cpp with Whisper base to start, and it's in every desktop starter set. On a Mac I hear through Gemma 4 E4B on my own engine. Gemma on Brain Engine is still a pick in Get models. If you were hearing through Ollama, I move you over once, when the new files are here. Ollama is now off unless you turn on "Use Ollama too" in Settings, Engines. With it off, I never knock on Ollama's door. Hearing pauses in Gaming mode. (Not tried on a real PC yet.)
- **Monitoring log.** Off to start. Settings, This replicant matrix. I write each turn's steps to a plain text file as each step finishes, so a crash loses at most the step that was running. "Include details" adds the tool inputs and results too, with keys and passcodes hidden and email left out. Keep this turn and Keep the current file hold on to what matters. Only the size limit drops old files, and the Lab and lessons never read them.
- **Better checks at the end of a turn.** I catch the slips I made most often in the Lab's runs: asking where a file is without looking, saying something was done when nothing did it, answers cut off mid-list, research after only one search, mail jobs done with the wrong tools, and pointing you back at something I never showed you. I get one more go to fix it, never a loop. I also won't move my own working folder, I tidy up a garbled link before reading it, and stray citation marks no longer reach you.

### Fixed

- **Gaming with One brain.** With One brain on, or when you press ✕ on the Gaming chip, no brain loads during Gaming, not even the main one. Jobs wait, and I say once that I'm paused. Other Bobs on Bob-Net can take them meanwhile.
- **Add a brain from a file opens its picker even when I'm busy.** It used to wait behind my live streams and stay greyed out. The picker now opens on the window you asked from, so Settings no longer hides it.
- **The Lab's Forge says what RunPod reports** while it waits for a rented card's door (its status, uptime and ports).

**Where it works:** Windows, Mac, Linux and Bob for Android. The Monitoring log and hearing are for computers.

## Older versions

- [1.5.225 to 1.5.249](app/docs/changelog/1.5.225-1.5.249.md)
- [1.5.200 to 1.5.224](app/docs/changelog/1.5.200-1.5.224.md)
- [1.5.175 to 1.5.199](app/docs/changelog/1.5.175-1.5.199.md)
- [1.5.150 to 1.5.174](app/docs/changelog/1.5.150-1.5.174.md)
- [1.5.125 to 1.5.149](app/docs/changelog/1.5.125-1.5.149.md)
- [1.5.100 to 1.5.124](app/docs/changelog/1.5.100-1.5.124.md)
- [1.5.75 to 1.5.99](app/docs/changelog/1.5.75-1.5.99.md)
- [1.5.50 to 1.5.74](app/docs/changelog/1.5.50-1.5.74.md)
- [1.5.25 to 1.5.49](app/docs/changelog/1.5.25-1.5.49.md)
- [1.5.22 to 1.5.24](app/docs/changelog/1.5.22-1.5.24.md)
- 1.0.0 to 1.5.21: 1.0.0 was Bob's first public release: chat with local models through Ollama or llama.cpp, a task queue, a download manager with pause and resume, voice samples, Sessions and Style themes, in-app updates, and Remove Bob in Settings. Versions up to 1.5.21 are listed on the [Releases](https://github.com/MouseWurX/Bob/releases) page.
