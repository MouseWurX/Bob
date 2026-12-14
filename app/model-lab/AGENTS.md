# AGENTS.md: model making (quantization, cuts, healing, lessons)

This file is the handoff from the old "Local Agent" project to the new **Models** project, and the standing rules for
any agent that makes or squeezes models from this folder. The owner is MouseWurX.

Handoff `models-2026-12-06`. Private details (device paths, money, HF private repos, old thread links) are in a
separate file the owner passes over by hand: `handoff-models-2026-12-06-private.md`. Nothing private goes in this
public file.

## 1. Handshake (four steps; the owner retires old threads only when all four are ticked)

| Step | Who | What | Done |
|---|---|---|---|
| 1 | Old project | Wrote this file and the private file | yes, 2026-12-06 |
| 2 | Owner | Gave both files to the Models project | yes, 2026-12-06 |
| 3 | Models project | Read both; wrote its confirmation or questions in section 9 below (a commit to this file) | yes, 2026-12-06 |
| 4 | Old project + its coordinator | Answered any questions in section 9 and ticked this row | yes, 2026-12-08 |

## 2. What the Models project owns

Making our own model files: quantization (squeezing), expert cuts (REAP), WickTrim and WickBook, healing, training
(LoRA), lesson sets, rental kits, and publishing to Hugging Face. The engine (Lamplight) and the app (Lightsmith) have
their own projects. Rentals run on Lamplight builds.

**Goal:** one model good at agent work, coding, chat, lookups and Unreal + Blender 3D, that fits the owner's PC
(16 GB card, 32 GB RAM) and is fast on it.

## 3. Rules (the owner's, all still in force)

Money and rentals
- Nothing is rented without the owner's go. One go is enough; never ask him to retype it. Keep $20 free on RunPod.
- Clear waste on a running rental: stop it at once, within the caps, and tell him after.
- Big models on fast cards only (H200 class). If none is in stock, wait; do not fall back to a slow card.
- Every kit sources `kit-common/safety.sh` and runs `safety_check.py`: dollar caps only, no time limits on jobs,
  live packing of every output, the pod never deletes itself before its output is home.
- **Progress watchdog (new, 6 Dec, the owner was angry):** every rental must stop itself within minutes when any
  step stalls: download rate under a floor, no new output, no new log lines. The 4 Dec Qwen 4 rerun passed every
  check, then its download crawled for 3 hours (21 of 55 files) and the cap ran out. The current stall check
  (30 minutes with nothing written) is not enough. A download-crawl watchdog is in draft PR #452 (not yet run on a
  GPU); finish it in `safety.sh` and prove it before the next rental.
- Before any rental: prove the upload path works; build the pod's server program in the cloud with the pod's real
  cmake line; dry-run the whole kit with the real data type at real size; put new, unproven steps first;
  run a 10 to 15 minute canary rental for anything new on a GPU; only measured times and costs go in an ask.
- A failed check stops the run. A failed step is never retried by the next item.
- Hygiene: every script cleans up its own processes on every device, on every exit.

Data
- **Lesson filter:** a lesson is used only if it has clean tool calls, the job was done well, and the answer is right
  (checked where it can be). The Nov 8 to 14 lesson sets are poisoned: never train or heal on them.
- Held-out test jobs are never lessons. The heal reads only scorer-passed lessons plus about 25% neutral wiki text,
  never the brain's own chats.
- Verify any rule about data or spending with the owner or the records before citing or dropping it.

Publishing
- Every in-between build stays **private** on Hugging Face. Only a finished one goes public, and only on his OK.
- Ask first: releases, Hugging Face deletes, risky changes.
- **The owner presses the first real rental button himself** (6 Dec). Never rent for him.
- Publish gate on the pod, before any upload: size within 10% of the prediction, the file loads, and it answers
  "the capital of France" and "17 + 25" sensibly.
- Names Bobert / Riker / Bill are for models built from **stock** bases only; uncensored builds get other names.

Quality bars
- One quant level down passes if perplexity is at most 3% worse than the level above. 3 to 5% worse passes only after
  a real-jobs check (the 65 held-out jobs, three rounds: fails only past 5 fewer a round, or 3 fewer coding
  jobs a round; a loose guard against catastrophic loss, owner 7 Dec; spec in specs/quality-bar.md), offered as a smaller option, never the default. Over 5% fails.
- Brains under 35B stay at Q4. 35B and up may go lower, with a quality check first.
- Lossy speed tricks only behind the Turbo switch, judged by real jobs.

Talking to the owner
- Plain words, short. Times in his time zone (Edmonton), never UTC. No internal build names or jargon.
- Troubleshoot yourselves; bring him only goal and money decisions. Don't build things he didn't ask for.
- **Passing tests is not the same as working.** Before calling something done, check that the owner, or someone with
  little computer know-how, could use it.

## 4. Quantization method (how we squeeze a model)

The full write-up with every number is the dissertation, chapter 6 (`app/docs/dissertation/ch06-quantization.md`, in
draft pull requests #330 and #446 until they merge). The short version:

**Finding so far:** how the bits are rounded matters far more than how many there are. Closeness on text has not yet
shown up as better job scores on small brains.

**How it is measured**
1. Drift: mean KL divergence (KLD) of next-word odds from BF16 (or Q8_0, say which) on wikitext-2, plus "same top
   word" and the perplexity ratio.
2. Size: bits per weight of the squeezed weights with their scales counted (not whole-file bpw), so methods are
   compared at the same bytes.
3. Jobs: the 65 held-out Bob jobs, three rounds (one round swings by up to 9 jobs). A screen is not a job score.
4. Small brains (0.6B to 4B) first, because they are cheap and fail loudly. Nothing is assumed to carry to big ones.

**The levers, in the order they paid off**
1. **Better rounding at the same size.** GPTQ (arXiv 2210.17323) on stock types is free in size: Bill at 51.93 GB
   matched what stock rounding needed 58.68 GB for. GSQ gave no more than GPTQ.
2. **Trellis codes** (QTIP, arXiv 2406.11235), rounded by LDLQ (QuIP, 2307.13304) or YAQA (2505.22988). On a 0.6B at
   about 2 bits, 7 to 11 times closer than stock Q2_K. YAQA beats LDLQ only with enough tokens (128 chunks of 512) and
   output-side damping (1.0 was best; dampings don't rank smoothly, so test more than one).
3. **Odd shapes.** Stock 2-bit types need rows of 256; Flash-Next's 640-wide down experts fall back to ~4.5 bits.
   Force Q2_0 (blocks of 64). Keep small mixer parts (hyper-connections) at higher bits: mixed-bit files beat IQ2_M
   while smaller.
4. **Bits by part** (a type per tensor, picked by a Fisher score, landing on exact bytes): 38% closer on Qwen3-4B at the
   Q4_K_M size, but no better on jobs. **Bits by word** (banded output head) needs Lamplight to load.
5. **WickTrim** (ours): picks expert cuts and bits per part under one byte budget, by the drift each choice adds, with
   a mask that leaves the chat template's own words out of the statistics. Qwen3.5 4B at the IQ2_XXS size: median KLD
   0.172 against stock 0.348; on the owner's PC 40% closer and faster to write than IQ2_XXS. The planner, not trellis,
   made the difference (NariQ's trellis file of the same size: 0.562).
6. **Healing**: tune only the squeezed file's scales and norms, never its codes, toward the full brain's odds, on
   scorer-passed lessons. Each heal helps most on what it practised. Job gains so far are inside the noise.
7. **WickBook** (ours, designed 4 Dec, nothing measured): learned code books per tensor, widths 1.5 to 3.0 bits, folded
   rotation, width per 128-row tile, books trained in the heal. Gates before spending: fake-quant KLD at most 0.172 on the
   owner's PC; after heal 0.13; Lamplight kernel reads at least 1.2 times IQ2_XXS.
8. **The owner's I/K rule** (busy and sensitive parts: I-quants at more bits; busy, not sensitive: K-quants for speed;
   rare experts: I-quants down to 1 bit). Lost to trellis on a dense 4B. Its value left is rare experts of a MoE, which
   needs a Lamplight patch splitting each layer's experts into busy and rare tensors (a GGUF tensor has one type).

**Qwen 4 pod setup:** Triton 3.3 crashes on FLA on Hopper cards: use torch 2.11+cu128, triton 3.6 and a matching
torchvision. The tokenizer needs tiktoken, blobfile, protobuf, jinja2>=3.1.6 and xgrammar, plus tokenizer-compat's
tokenizer.json through PreTrainedTokenizerFast. Never download or open the `edit.pt` files (always `--exclude edit.pt`).
The public uncensored GGUFs were built from OpenUncensored @5b438b32 with Lamplight 8465b72d and Unsloth imatrix baa46a4.

**The rental driver** (the laptop's pod-run.mjs): a held pod has no exec channel (port 8001 only takes PUTs) and a
running step can't be interrupted; `.done` deletes the pod unless a `next.sh` waits; holds need hard time limits; a cap
raise needs the owner's own words in the rentals thread. Downloads, HF deletes, extra pods and firewall changes need his
OK. The owner's desktop is read-only for rentals. Log every loss.

**The build order for any new squeeze:** CPU self-test of every new kernel and step (`trl_selftest_cpu.py` at every
width used) -> cloud dry run of the whole kit at real data type -> canary rental (new steps only, real-size slice) ->
full run with the publish gate -> 3 job rounds on the owner's PC -> private upload -> public only on his OK.

**Names**
- WickTrim files: `WQH<level>_<size>`, each a bits target for the squeezed weights. WQH1 L 1.7 / XL 1.8 / XXL 1.9
  (27B+ or MoE only); WQH2 XXS 2.0 / XS 2.2 / S 2.4 / M 2.6 / L 2.8; WQH3 S 3.0 / M 3.3 / L 3.6 / XL 3.8;
  WQH4 S 4.0 / M 4.4 / L 4.8 / XL 5.2 (L and XL need a 5-bit ladder, not built). A phone 4B starts at WQH2.
- WickBook files: `<model>-WBH4_M.gguf` (same size letters).
- Cuts: `{N}Bob-{Name}`, N = billions of parameters left after the cut (word table not counted).
- The WickTrim paper stays private until WQH prompt reading is at least as fast as stock.

## 5. State on 6 December 2026

- **Owner's order (3 Dec):** all squeezing work is paused except on Qwen 4.
- **Qwen 4 35B-A3B uncensored GGUFs** are public (BF16, Q8_0, Q6_K, Q5_K_M, Q4_K_M, IQ4_XS, Q3_K_M) at
  MouseWurX/Qwen4-35B-A3B-Uncensored-GGUF.
- **Qwen 4 Bobs (stock Qwen 4, LoRA then REAP cuts: Bobert full, Riker ~28B, Bill ~20B):** both runs failed and nothing
  is on Hugging Face. Run 1: the server program build was skipped, so every load check failed; Bill ran out of disk;
  a guard script kept the idle pod alive to its cap. Run 2: the download crawled for 3 hours. The trained adapter is
  saved at home. Kit: draft PR #445 (`forge/pod/qwen4/`). Fixes are listed in the private file.
- **WickTrim on Qwen 4 35B (uncensored, no REAP):** pod stopped 4 Dec at about $27, nothing uploaded. Blockers: expert
  statistics (Hessian) names don't match, the statistics take ~10 hours (~$105, too slow), model revision drifted.
  Files go private first and public (MouseWurX/Qwen4-35B-A3B-Heretic-GGUF, with how-to notes) only if their KLD beats
  stock. Qwen 4 gotchas, fixed on #428: tokenizer-only remote code (`BOB_TRC_TOK=1`); HF allow-list adds `*.py` and
  `*.tiktoken`; pip adds xgrammar and tiktoken; the tokenizer gives no offsets, so use tokenizer-compat after checking the
  ids match; the n-gram table can't be q4_K, use q4_0. WickTrim files need Lamplight (patch 0139); stock llama.cpp can't
  load them. Recipe `forge/pod/trellis/wick-moe.sh` on #428 (tip d05895a, 28 checks in `app/test/run-wicktrim-test.js`).
- **WickTrim small test (Qwen3.5 4B):** round 1 done (results above). Kit: draft PR #428. Tree of every WQH size for
  the quant graph: draft PR #438.
- **WickBook:** designed, paused, restarts on Qwen 4 35B (needs per-expert tiles and a rented card for statistics).
- **WickTrim/WickBook method work (6 Dec), draft PR #452** (stacked on #443 and #428, which are each ~365 commits
  behind main with 64 conflicts; update those two, then merge main into #452), all off by default, nothing run on
  a GPU yet: test arms R (reply-word spans), M (larger of masked and plain drift), W (attn_qkv_gate planned) and plan
  stability (half-text Hessians); a download-crawl watchdog; `wick_free.py` free checks; WickBook step-0 kit fixes from
  the outside review (frame from WICK-2 types, byte-equal arms, seeds, paired stats, two-sided gate). The arms rental
  (1 L40S, about $10.5, cap $14, ROUNDS=0 because job rounds take ~18 h each on the 4B) **belongs to the Models
  project** (the owner, 6 Dec): it runs it, still on the owner's own go and button press.
  Gate: at or below this run's WICK-2 on both wiki and tool text (0.337 / 0.782). Qwen3.5 4B facts: attn_qkv_gate is in
  24 linear-attention layers; ~52% of the WICK-2 file is outside the planned set; its word table is tied, so
  `--output-tensor-type` does nothing. The heal copies the full brain's odds on passed lessons only; preference
  training (DPO/KTO/ORPO, GRPO) is not in the quant heal: GRPO later, as its own step judged on held-out jobs.
  Say "draft table" for the n-gram guess table, never "memory".
- **Lessons:** 3,145 passed lessons in the split (training third 1,031, heal two-thirds 2,114) plus about 180 more not
  yet added (3,325 in all). Heavy on mail and Rust, light on Python, Java and JS. Best lesson writing speed 226 passed
  an hour per pod (target 250). Kit: draft PR #439 (a1e16d5b8768), **without** the go2/go3 fixes: those are only in the
  private-file bundle (go2.sh, go3.sh, each embedding the newer writer.py and pod script); fold them into #439 and
  re-zip before reuse. Inkling has no real thinking off-switch: the writer sends an assistant prefill "\n" with
  continue_final_message and add_generation_prompt=false (both on gives a 400), and stops (exit 4) if 4 warm-up asks
  still think; 0/64 thought on the pod. Best: 24 slots, f16, per-answer memory (no `-kvu`) = 226 passed an hour. go3
  (stop rambling answers, fairer "file is not there" grading) was sent 4 Dec; no result yet. MAX_TOKENS 2048 (passing
  median ~267). Short test first: `PROOF=64 CAP_USD=5`. Pins: huggingface_hub 2.5.0, hf_transfer 0.1.9, pyarrow 17.0.0.
- **Weight-diff maps (backdoor check) done:** no sign of a planted edit in any of the 5 models. The "4 expert flags" on
  Bill and Riker were a bug in our diff tool (it paired some experts, mostly layer 0, with the wrong Qwen 3.6 expert);
  range reads match each to its real Qwen expert. Tool fixed in draft PR #440, which also draws diff maps on the cube
  ("Open a recording file"; colour by bits per weight or by busy experts; empty spots draw nothing). Not in Bob's app yet.
- **Bob's Lab (draft PR #450, checks green):** Lab Workbench (one page), rented "Make it smaller" (quants to HF), rented
  "Cut experts" (download, upload or both), a rental chat that makes lessons, 4 merge methods, MoE merge, Add eyes /
  Eyes off. None of the rental tools has run on a real card. **The PC running Bob is the watcher** that enforces the cap,
  idle and stale rules and deletes the card, so it must stay on during a rental (the pod never deletes itself).
- **Parent council ("Teach with parents" in the Lab Workbench)**, draft PR #454 (stacked on #450): `app/model-lab/council.mjs`
  with 16 starter jobs in `council-jobs.jsonl`, routes `src/lab-council.js` (`/api/lab/council*`), setting `labCouncil`
  (off; needed for paid parents), MiniMax key box in PR #453 (Settings, Online services). UI checked in a test copy;
  still open: a real run with a loaded child, and live GRPO with parents (only the offline path is built). Design:
  pick a child model and parent models, each owning job types (tools, code/3D, tone, facts/safety). The child writes
  several answers per job; objective gates first (valid tool calls, build/test pass, thinking closed); only passing
  answers are graded by the owning parent (API or local). Output is make-pairs format for `heal.py --pref orpo|dpo|kto`,
  plus rewards.jsonl. Starts with Code and Lookups. Off by default, dollar cap per parent, the owner presses run.
  Allowed parents (terms checked 6 Dec): MiniMax-M4 (no ban on training other models, but MiniMax may use the data, so
  nothing private), local open-weight models under their own licences. **Not allowed:** Claude (Anthropic Commercial
  Terms D.4, no training competing models) and Gemini (Gemini API terms, same). Keys come from the locked key store; the
  council never reads or logs them.
- **What fails most** (about 19,000 graded runs, sets lesson priorities): mail 96%, Office 67%, Blender 61% (units and
  scale), web 51%, repo jobs 16 to 59% by kind.

## 6. Open work, in priority order

1. Put the progress watchdog into `kit-common/safety.sh` (section 3; start from PR #452's download-crawl watchdog) and
   prove it on a dry run that fakes a slow download.
2. Rerun the Qwen 4 Bobs from the saved adapter, on the owner's go: add the llama-server build target to
   train-reap.sh; give the Bill cut more disk; the 193 lessons over ~4.4K tokens skipped for memory get trained by the
   heal. On the same rental (the owner said yes): the IQ4_XS/IQ3_M add-on and the diff map.
3. Run the WickTrim test arms (PR #452, about $10.5, cap $14) on the owner's go; yours to run (owner, 6 Dec).
   Then Qwen 4 35B WickTrim: hess_hf saves 2 expert tensors per group but trl_run wants gate/up per layer; pin the revision
   (the run used e347b9c6, the public one is 5b438b32); find a faster Hessian pass to fit the $150 cap; ask the owner.
   Also check whether the 4B WickTrim tree backup reached its private HF repo (never confirmed), and whether diffmap2
   covered bobert35b and reap38b.
4. Upload the cleaned lessons (3,145 plus the split) to HF `bob-lessons` (last updated about 16 Nov).
5. Check these datasets for lessons, through the filter: lambda/hermes-agent-reasoning-traces,
   Jackrong/GLM-5.1-Reasoning-1M-Cleaned, secemp9/instruction_solution_thought.
6. Write more Python, Java, JS, Unreal and Office lessons (the set is thin there).
7. Rerun the diff map on Bill and Riker with the fixed tool, to fill in the blank experts. Also still to run: the Qwen 4
   Bobs (after healing) and Qwen 4 uncensored against stock (add-on kit ready; the owner said run it on the same rental
   as the Bobs).
8. Hexalisk (our 27B, target 5.5 GB and at least 57/65): waits until Qwen 4 27B is out and scored.
9. A model-making Lab the owner can run himself (he asked for this; today only agents can run these jobs). Started
   6 Dec in draft PR #450, not yet tried on a real card: Lab Workbench (one page), rented "Make it smaller" (quants to
   HF), rented "Cut experts" (download, upload or both), 4 more merge methods (task arithmetic, DARE, DARE-TIES,
   Breadcrumbs), MoE merge ("Experts from several brains"), Add eyes / Eyes off. Next there: a rental chat window that
   also makes lessons.
10. Promised but never built (list of 6 Dec):
    - Forge ways marked not ready (`src/lab-forge.js`): heal a cut brain, teach a lesson set, teach a way of thinking,
      blend two Bobs, fold experts on a card, teach it to need fewer experts.
    - Lab Steps plan (`docs/LAB-STEPS-PLAN.md`) gaps: patching and sparse-autoencoder features (design only), lesson
      doctoring from failures (#228, plan only), odds sorting for "look it up when unsure" lessons, HF staging as a step;
      one run record across steps, lineage by hash, side-by-side run comparison, real cost per run, dataset ids by hash.
    - Our model family rungs (`docs/PROPOSAL.md`): Homer 14Bob, Milo 10Bob, Luke 7Bob, Calvin 5Bob, Bender 2Bob, and
      expert merging for the small rungs.
    - Safety: older kits (coremix, loopfn, wicktrim) not yet on `safety.sh`; the no-saved-run stop (KC_NORUN_SECS)
      stays off until the owner approves; the device leftover guard is not copied to each device.

## 7. Where things are

- Code: this folder (`app/model-lab/`), mostly `forge/pod/` (Python run on rented cards) and `forge/plans/`.
  Several kits live only on unmerged draft branches: #347 mixed bits, #365 GSQ/RCO, #428 WickTrim small,
  #438 WickTrim tree, #439 lesson writer, #440 diff maps, #445 Qwen 4 Bobs, #450 Lab Workbench, #452 WickTrim/WickBook arms and watchdog.
- **Rental script library** (the owner asked where it is): `app/model-lab/forge/kit-common/` (safety.sh,
  safety_check.py, kc_unpack.py) arrives with PR #450, with `forge/rent-job.mjs` (check, rent, watch, pull, delete),
  `forge/jobs/quants-pod.sh`, `cut-pod.mjs`, `chat-pod.sh`, and dry runs `jobs/dry-run-quants.sh` and `dry-run-chat.sh`.
  The older full kit-common (with prelaunch.py, harness.sh, make-kit-zip.sh) comes as a zip with the private file.
- Rental scripts library, live job folders and dated handoffs: on the owner's laptop (path in the private file).
- **Dissertation** (the Models project owns it): `app/docs/dissertation/`, newest in draft PR #446 on top of #330
  (merge #330 first); 15 chapters plus Appendix A; paper split from chapter 3 at
  `app/docs/papers/the-instrument-changed-the-answer.md`. Only real recorded numbers, each with its source; untested
  claims read "unproven in our lab, as we have yet to test"; the owner is named "MouseWurX"; plain words. Speed goes in
  chapter 5 (table 5.12), quantization in chapter 6, main results also in table 15.2.7. The owner reads ODT copies:
  `pandoc chNN.md -o chNN.odt --resource-path=. --dpi=120` (README becomes 00-contents), zipped, and his local copy kept
  matching GitHub. Still pending: GPU tier sweep, Turbo matrix speed stage, FLYX against Lamplight on Qwen 4 and a fair
  MTP test, GUPPI whole-on-card, WickTrim Qwen 4 35B and WickBook step 0, held-out scores of the cuts and WickTrim
  files, the retrain on reviewed lessons, harness compare, loop rehearsal and core-mix results.

## 8. Lessons learned (don't repeat these)

- Tests passing proved the steps ran, not that the run would work. Stand-in dry runs (tiny F32 brain, fast disk) hid
  BF16-only bugs, slow file readers on real vocabularies, missing libraries on the pod image and register limits on
  new kernels.
- A watchdog that only checks "nothing written" misses a slow download. Watch rates.
- A guard that keeps a pod alive must also let it die when idle.
- One fix per rental wasted money: batch all fixes into one run, and let a kept pod rerun only the failed step.
- Guesses were stated as facts. Say "unproven in our lab, as we have yet to test" until measured.

## 9. Confirmation from the Models project

_(Models project: write here what you understood, what you will do first, and any questions. Then the old project
answers and ticks step 4.)_

**From the Models project, 6 December 2026.** Read both files (this one and the private part, received the same day).

What we understood
- We now own model making: squeezing, cuts, WickTrim and WickBook, healing, LoRA, lessons, rental kits and publishing.
  Lamplight and Lightsmith stay with their own projects.
- All rules in section 3 stand as written. Squeezing work stays paused except on Qwen 4.
- Spending gos come only from the owner, typed by him; a go relayed by an agent is not a go.

What we do first
1. The progress watchdog in `kit-common/safety.sh` (section 6, item 1): done and merged 6 Dec in PR #451, by a dry
   run only (no GPU, no rental). Every download goes through a speed check (stops under 20 MB/s, a floor still to
   measure on the first real pod); a step with no real progress stops after 15 minutes, and "still running" lines no
   longer count as progress; the kit check refuses kits with unchecked downloads. Still to do: move the Qwen 4 Bobs
   kit's downloads onto the speed check, and compare with the download-crawl watchdog in draft PR #452.
2. Then section 6 in order, each rental only on the owner's go.

Answered by the handoff (no questions left open)
- Lessons: the deterministic split in section 5 (3,145 passed; training third 1,031, heal two-thirds 2,114, plus about
  180 not yet added) is current. Older notes giving a 2,795 heal set are out of date.
- kit-common: the copy passed over with the private file on 6 Dec is the live one.
- Spending gos: typed by the owner in the rentals thread; relayed gos are refused.
- Section 4, lever 8: the busy/rare expert split exists as a draft, Lamplight 0172 (MouseWurX/Lamplight PR #46, off
  unless switched on, CPU tests pass) with Bob's `split_plan.py` planning it. Not yet run on a card or a real MoE brain.
