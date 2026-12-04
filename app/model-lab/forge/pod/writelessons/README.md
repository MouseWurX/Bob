# Single-answer lessons kit (Dec 3 2026)

The owner wants thousands of lessons, and single-answer lessons count. One card, one teacher, many asks. Every answer is
scored by code and saved as a lesson line in the Lab's lessons format (the one heal_lessons.py reads).

- **Teacher:** Inkling 2 Mini, the same Heretic GGUF (Q4_K_M) the gathers use (teacher.txt, pinned commit + sha256), served by
  Lamplight lamplight-next `90cfce8990df` (built on the pod with CUDA, `llama-server` only; every new key off) with 32 answers
  at once in one shared context pool (`-np 32 -kvu`, the largest of 262144 / 196608 / 131072 that fits). Thinking off (the
  owner's rule: thinking for plan and review only); `THINK=on` turns it on.
- **Asks (make-prompts.py), default 20,000:** Python 3,000, JavaScript 2,000, Rust 2,000 (TACO train puzzles, Apache-2.0);
  Blender 5,000 (make-blender-jobs.py families, starting scene described in words); Godot 3,500 (1,500 TACO puzzles in
  GDScript + 2,000 game scripts from make-gdapi-jobs.py); Java 2,000 (TACO); office 2,500 (make-desk-jobs.mjs spreadsheet,
  document and slide asks with the file's text in the ask). Unreal is left out (the owner: "Drop unreal"). `MIX=` changes
  the counts. Held-out jobs (mail, office, repo, web, the 12 Blender jobs, our Blender eval set) are never asks: same text
  or 13 content words in a row drops the ask.
- **Checks (writer.py):** code runs on the puzzle's hidden cases (20 s a case); GDScript in headless Godot 4.5.1; Blender
  scripts in a real Blender 5.3 (bpy) and scored from the scene left (blender_train_score.py), 20 s a script; office
  answers on their facts, edits on the whole file given back. The teacher's code runs as `nobody` in a fresh folder.
- **Saved:** `lessons.jsonl` holds every answer (`verdict` pass/fail, `why`, `flags`, `round`, `teacher`, `source`, token
  counts); `lessons-pass.jsonl` the passed ones. Heals and trainers read only `verdict: pass`. Format faults (raw template
  tags, no code block, cut at the length limit, empty) are flags, never a skip. Round 2 asks again where round 1 failed.
- **Safety:** kit-common/safety.sh (CAP_USD only, 90 s live mirror, a stamp after every saved lesson, 30 min stall stop),
  `PRELAUNCH=1` checks the row and the cap. No time limit on any answer or the run. A lost server restarts; saved
  answers are kept and skipped (resumable).

## Faster, and a choice of teacher (Dec 3, the owner: "make it faster", "inkling is slow")

- `SHARD=i/N` (e.g. `SHARD=0/3`, `1/3`, `2/3` on three pods): each pod keeps only its share of the same asks (by a hash of
  the ask id), so N pods never answer the same ask and together cover all of them. Same `ASK_SEED` and `MIX` on every pod.
- Answers at once: unless `NP=` is given, the pod tests `NP_TRY` (64, 48, 32) on its own card first (3 asks a slot, saved like
  every other answer) and runs the rest with the most answer tokens a second. summary.txt prints each try's answers an hour.
- Checkers use every CPU core, next to the teacher; Blender gets up to 16 test Blenders. Thinking stays off.
- `TEACHER=` picks the teacher row in teacher.txt (other parts of split files in teacher-parts.sha256, all sha256-pinned):

| TEACHER | model | file | card | 65-job score |
|---|---|---|---|---|
| inkh (default) | Inkling 2 Mini Heretic | Q4_K_M, 17.5 GB | L40S 48 GB | 58/65 |
| fn-abl | Qwen3.8 Flash-Next abliterated (huihui v2) | UD-Q4_K_XL, 4 parts, 111 GB | H200 141 GB | 57/65 (Nov 27) |
| bobert-fn | Bobert 101Bob Flash Next (stock Flash-Next, 80% of experts kept, not trained) | IQ2_XXS, 56.7 GB | 80 GB (A100/H100) | none valid yet |
| riker-fn | Riker 89Bob Flash Next (stock Flash-Next, 70% of experts kept, not trained) | IQ2_XXS, 53.5 GB | 80 GB (A100/H100) | none valid yet |

  The pod refuses a card too small for the teacher before downloading it. No Flash-Next teacher fits an L40S.
- Flash-Next licence: Qwen Community License 1.0. It allows fine-tuning and derivative works and has no clause against
  training other models on its outputs. A separate Qwen licence is needed only to use the model or its derivative works
  commercially in a "Model as a Service" or an independent AI coding/office assistant business; internal use is exempt.
  If Lightsmith is ever sold as a coding/office assistant, check whether a brain trained on Flash-Next's answers counts as a
  derivative work under that clause (not legal advice). Bobert and Riker carry the same licence (cuts of Flash-Next).
- Flash-Next teachers on Lamplight with 32+ answers at once and q8_0 chat memory are unproven in our lab, as we have yet to
  test (the Nov 27 run used 4 at once). If the server fails to start, the summary says so before any lesson is asked.

## Thinking really off (Dec 4; wl3: 180 of 267 fails were 6,144 tokens of thinking and no answer)

Inkling's template has no enable_thinking switch. Lamplight 0093 turns enable_thinking=false into reasoning_effort "none",
which only shortens the thinking (our own Nov 23 note), so wl3 answers thought until the token limit. Now writer.py starts
each answer inside Inkling's text block (an assistant prefill continued as content, `continue_final_message`), so the model
cannot open a thinking block first. It turns on by itself for a template in Inkling's block format (`--prefill auto`).
Checked on a CPU build of Lamplight 90cfce8990df with a stand-in Inkling template: the prompt ends in
`<|message_model|><|content_text|>` and the answer is parsed as content. Unproven on the real model in our lab, as we have
yet to test.

- Before any lesson, 4 short asks must come back with an answer and no thinking, or the run stops ("thinking off-switch").
- `PROOF=64 CAP_USD=5 bash writelessons-pod.sh`: the check, then 64 real asks (saved), then a line with empty, cut and
  thinking counts, answer token sizes and passed lessons an hour; ends "PROOF DONE". Run it before a long run.
- writer.log's minute line now shows passed/h and the empty, cut-at-limit and thinking counts live.

Pip installs are pinned (huggingface_hub 2.5.0, hf_transfer 0.1.9, pyarrow 17.0.0): an unpinned pyarrow pulled a NumPy-2 build
on an image with NumPy 1.26 and broke the TACO load (wl1, Dec 3). Every other install is pinned or sha-checked.

Run: `CAP_USD=40 bash writelessons-pod.sh` (first `PRELAUNCH=1 CAP_USD=40 bash writelessons-pod.sh`). Pod: one L40S (48 GB),
a CUDA devel image (nvcc), 100 GB disk, internet to github.com, huggingface.co, nodejs.org, static.rust-lang.org,
astral.sh and pypi. Fetch `$OUT` (default /workspace/wl-out): summary.txt ends "LESSONS DONE" or "LESSONS FAILED <step>".

Early checks: summary.txt shows "tools: ...", "lesson asks: N written", "Lamplight ...", "teacher served: 32 answers at once".
Then writer.log prints a line a minute ("answers this start N, passed P (...)"; answer tokens/s). Nothing moving for 10
minutes after "teacher served": stop the pod and send writer.log and server.log.

Speed: unproven in our lab, as we have yet to test. My guess is a few thousand answers an hour on an L40S with thinking off.

Dry run (MOCK=1, stand-in teacher, real Blender/Godot/Java/Rust/Python/Node): every check and the save path work;
heal_lessons.py reads the output (62 lessons + 8 held back = the 70 passed of 112 answers; the failures were asks the
stand-in had no right answer for).
