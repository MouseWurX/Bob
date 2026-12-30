# Bob model lab

To do this work by hand in the app (Bob's Lab or Lightsmith's Lab page), with no scripts, follow the click-by-click
guides in [tutorials/](tutorials/README.md).

Step 0 of [Bob's own models](../docs/BOBS-OWN-MODELS.md): the free work done at home before anything is rented. Node only, no Python.
It expects to sit next to Bob's source tree, llama.cpp and a `models` folder in one parent folder (or set `BOB_AGENT_DIR`). Everything it makes goes to `model-lab/out` (ignored by git).

Rules: one GPU job at a time. Each script refuses to start while any llama-server is running (Bob's brain, or a test one);
unload Bob's brain first or wait. Not while gaming. Create `out\PAUSE` to pause the lesson writer, delete it to carry on.

Needs: Bob's source tree (`<parent>/bob`, with src/ and test/), llama.cpp (`<parent>/llama.cpp`, llama-server + llama-imatrix),
Qwen3.6-35B-A3B-UD-Q4_K_XL.gguf and its mmproj under `<parent>/models` (found by name; or pass --model / --mmproj / --bob / --llama).

1. `node experts-test.mjs` — the quiz at 8, 6, 4, 3, 2 experts per word (about 1 to 2 hours; `--quick` for a quarter of the tool quiz).
   Report: out\experts-test-*.md. Checkpoint A reads this.
2. `node write-lessons.mjs --count 4000 --hours 10` — overnight; run again to carry on. `--images <folder>` adds picture lessons.
   Output: out\lessons\ideas.jsonl, lessons.jsonl, toolsets.json (Bob's prompt + tool sets, stored once).
3. `node count-experts.mjs` — llama-imatrix over the lessons (about 30 to 60 minutes). Report: out\experts\expert-counts-*.md,
   with the busiest 48/32/16/8 experts per layer in the .json (the cut lists for 8Bob/6Bob/4Bob/2Bob).

4. `node loop-test.mjs --model <brain.gguf>` — the tool quiz through Bob's real turn loop (his toolbox, checks and retries), with
   stand-in tools that touch nothing, plus 8 jobs that take several steps. Add `--plain` for a second run without the loop helps
   (src/loop-help.js) to compare. `--quick` runs a quarter of the quiz. Report: out\loop-test-*.md.
   `node think-back-ab.mjs` (Dec 30 2026, handoffs #202) runs those 8 jobs twice on a Qwen 4 brain at High effort, without and
   with its own thinking sent back (`--think-back off|on`, `--multi-only`, `--effort`), and writes one table: steps that skipped
   thinking, tokens written and read, jobs done. Report: out\think-back-<time>\think-back-ab.md.
   `--web http://127.0.0.1:PORT` (Dec 27 2026, handoffs #165) runs web_search and fetch_page for real against a saved-pages
   server on this computer: every web request goes to `<web>/fetch?url=<wanted address>` and its answer is used as the
   site's. Only an address on this computer is taken; nothing reaches the internet (saved-web.mjs).

> **Expert mass needs engine 0551 or later (Dec 27 2026, handoffs #162).** Before Lamplight 0551 (in the release after 58),
> asking for the expert mass (`expert_trace_mass`) changed which experts the engine picked: 17-19% of picks differed
> on long CUDA reads. This affects `reap-calibrate.mjs`, `reap-lastlayer.mjs` and `trace-read.mjs --mass` (all three
> go through `engine-live.mjs` or the same call), and `reap-pick.mjs` ranks their results. Use a build with 0551 or later.
> Lists made with the mass trace on older builds need to be collected again before reuse. Finished models need no change:
> - the GPT-OSS 120B scores and the 38B's `keep-32-v2.json` (reap-gpt-oss-120b, then reap-lastlayer: `out/bench/gptoss-38b-fix/`,
>   and beside the 38B's GGUF on Hugging Face), used by `forge/plans/heal-gptoss-38b.json`, `gptoss-tune.json` and
>   `trace-carryover.mjs --map`;
> - Riker's `keep/reap-2026-11-12/keep-75.json` (reap-riker-bobert, a live mask in `riker-calib.json` and `gptoss-lessons-v5.json`);
> - the Flash-Next lists `all-keep-*.json` and `job-*-keep-*.json` (`trace-read --passed --mass`, Nov 21-22), which the
>   Bobert 101Bob, Riker 89Bob and Bill 77Bob cuts came from;
> - the `job-<job>-keep-*.json` lists `job-presets.mjs` reads.
> Not affected: the older Qwen Bobs' lists (Riker 24/28Bob, Bill 18/20Bob; Bobert 35Bob was never cut). Those come from
> the Forge pod's `count.py` and `countskills.py` (`pod/reap.py`, in transformers) or `count-experts.mjs` (llama-imatrix).

5. `node reap-calibrate.mjs --url <Brain Engine server>`: tune a stock mixture-of-experts brain down without cutting a file.
   It scores every expert of every layer on the training lessons (REAP: router weight times the size of what the expert adds,
   from Brain Engine's expert trace with mass), then switches the weakest off live (`/expert-mask`) at 100, 75, 50 and 35%
   of each layer (`--steps`) and runs the held-out tool score at each step. It keeps the smallest share within `--margin`
   points (default 2) of the full brain. Output in out\calibrate\: `keep-NN.json` (POST it to /expert-mask),
   `priority.json` (each layer's experts, strongest first, for keeping the best on the card and the rest in RAM) and
   calibration.md. Works for any family Brain Engine runs (Qwen, gpt-oss, GLM, DeepSeek, Mixtral). An engine without the
   mass patch gives pick counts only, and the script says so. Switching experts off saves no memory by itself. For a big
   brain, run it on a rented card through the Forge (`--url` and `LAB_API_KEY`). The mask is put back to all-on at the end.

6. `node make-datasets.mjs --from <kept folder> --lessons out\lessons --out <folder> [--bob <Bob source>] [--private "word,word"]`:
   sorts a benchmark's kept data into publishable sets without touching the raw folder. Clean set: chats and quiz answers
   that were right (same tool and arguments as the full Qwen3.6, or correctly no tool), each kept once. `full\`: every
   answer, marked right or wrong with the kind of mistake. `pairs-right-vs-wrong.jsonl`: each wrong answer next to the
   recorded right one, for preference training. REAP scores, experts by layer, keep lists and calibrations each get their
   own file. Odds (top 5 words per step) come along when the run saved them; tool-score and experts-test save every
   answer with its odds and a right/wrong mark unless `--no-odds`. Every row goes through the privacy scrub below, and it
   refuses (exit 2) if anything private is left.
7. `node scrub-data.mjs --in <folder> --out <new folder>` (or `--check` to only look): the privacy scrub for anything
   that leaves the PC (Hugging Face, a release zip). Swaps the user name (anywhere, any case, also in folder listings and
   file names), any `Users\<someone>` or `/home/<someone>` folder, the PC's name where it is a host, home-network and
   Tailscale addresses, e-mails, keys, and private words for stand-ins. Names spread over odds tokens are joined, put back
   as the stand-in, and the other choices at those steps dropped. Then it checks the copy again (including odds with the
   gaps taken out) and exits 2 if anything is left. Private words: `--words "a,b"`, `--words-file`, or
   `bob-model-lab\private-words.txt` beside the install (one per line, `word => stand-in` to choose the stand-in).
   Never put them in the repository.

The scripts were first tested against a fake llama-server and a fake llama-imatrix (flow, files and parsing), then for real on the project's test machine. What they found is on the models page.

Lesson results: use_tools and bob_help are Bob's own answers. The cards he shows (offer_setup, pick_session, show_plan,
ask_together) get fixed answers. Every other tool's result is made up by the teacher. Web search is on in the lesson
Bob. Lessons are not filtered yet: before training, drop the ones where the tool doesn't fit the job (a later step).
8. `node make-probes.mjs --url <teacher server> --lessons out\lessons --out out\probes [--twins 200] [--families 31] [--per 20] [--fails <kept answers folder>]`:
   new tests that also make training data. Twins: a request rewritten with one detail changed so it flips between
   "needs a tool" and "no tool", kept only when the teacher's own answers really flip. Families: the requests every brain
   got wrong (`--fails`), each in 20 new phrasings the teacher answers with Bob's real prompt and tools. Every probe has
   its own split (20% held out; a twin pair stays together), so `tool-score --lessons out\probes --split train` harvests
   and `--split holdout` tests on phrasings the brain never trained on. Seeds never come from the benchmark's held-out 5%.
   `tool-score --split train --sample N` does the same harvest on Bob's ordinary training lessons.

## The lesson kit (14 Nov 2026, the plan is `docs/TOOL-LESSONS-PLAN.md`)

Nothing here trains, rents or uploads. Run the teacher on a rental (`--url`), never on the home PC.

9. `node audit-lessons.mjs --lessons <old set> --out <folder> [--private <words file>] [--review <rejected.jsonl>]`:
   every old lesson is checked before it joins the new suite (bare "Done." or cut-off tool results, hand-offs with a
   pretend result, claims no result backs, tools an old Bob had, tool jobs with no call, plain chat with a call,
   personal things, dial or surgery answers). Passed lessons, flagged ones with their problems, and AUDIT.md.
10. `node lesson-ledger.mjs --check <set> --ledger <ledger.jsonl> --never <test files> --out <folder>` keeps only
    lessons never taught and never a test (reworded copies too); `--add <set> --round <n>` records a taught round.
11. `node search-pairs.mjs --answers <benchmark answers with odds> --out <folder>`: sure or unsure, right or wrong.
    Seeds for "search first" and "don't search" lessons, and reward cases for `grpo.py --search`.
12. `node lesson-doctor.mjs --seeds <failures> --name <set> --url <teacher>`: new look-alike requests for every
    failure (a test item only ever gives look-alikes), in five versions (base Bob and the four styles), two or three
    routes, some with a second try, and guided lessons that keep a never-solved failed try. Then, per version,
    `write-lessons.mjs --from-ideas` writes the lessons (the commands are in `<set>-DOCTOR.md`). `--dry` checks the
    plumbing with no teacher.
13. `node tutorial-lessons.mjs --sources <manifest.json> --name <set> --url <teacher>`: Blender and Unreal Python
    requests from licence-checked tutorials, used for facts only. After writing, `--verify <set> --out <folder>
    --blender <exe>` runs every script headless and keeps only the ones that work, tagged with the app version.

The lesson writer now: takes per-idea teacher notes, a first try that fails, and a guided failed try (saved with
`train: false`, which the heal masks); never saves a bare "Done." result; and its reviewer no longer fails lessons for
a JSON format nobody asked for.

**Pre-flight, every rental (15 Nov).** A rented lesson run checks itself in code before it costs anything:
- `node forge/forge.mjs --plan <plan> --preflight` runs each `write-lessons.mjs` command on this PC with `--preflight`
  and rents nothing. A plain `--plan` run does the same first and refuses to rent on any failure.
- It fails on: an empty or missing ideas file (it prints the exact path and row count), the wrong tool shape
  (`--want-shapes 2`), too little room per slot (plan `ctx / slots` must hold the longest first request plus 16k to
  grow, and at least 32k), blank caps, a command with no `--hours`, `--parallel` above the slots, or `--gate off`.
- On the card (forge passes `--slot-ctx`) the writer checks again with the server's own room per slot (`/props`), then
  writes a sample of 10 ideas.
  Unless 60% of them save (`--gate 10:0.6`), it prints `GATE STOP` and exits 86, and forge deletes the pod.
- Every skip is counted by cause. An unreadable review keeps the raw reply in `needs-review.jsonl`, and a lesson that
  runs out of steps leaves its tool calls in `steps-out.jsonl`.

**After a rewrite (15 Nov).** `audit-lessons.mjs` is the first filter before the Opus read. It checks each call against
the tools that lesson was offered (`toolsets.json`): a tool not offered, an input the tool doesn't take, a missing
required input. It also catches loops and folder leaks. Opus 5.5 then reads every lesson by
[reviews/REWRITE-REVIEW.md](reviews/REWRITE-REVIEW.md), which includes the fact check (`unbacked: <claim>`) and the
rule that Bob's personality stays in the app prompt and is never trained in. After training, `heldout-check.mjs
--from <kept held-out lessons> --out <folder>` builds the clean held-out set and the tool-score command that scores the
trained Bob and stock Qwen on the same turns.
