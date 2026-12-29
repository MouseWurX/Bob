# kit-common: the harness fixes every pod kit shares (Nov 30)

Why: The owner asked why the fold bug happened. looped27b was cut from an older pod script before the families kit got
the fix (copied, not shared), and its dry run's mock server accepted anything, so nothing caught it.

- harness.sh: sourced by each pod script. kc_fold (Bob PR #409's system-notes.js + fold-system.py on do-jobs),
  kc_row_args (vLLM rows fold Bob's mid-chat notes), kc_mock_mode / kc_mock_check (strict dry runs), kc_prelaunch.
- fold-system.py: do-jobs edits, each applied once, skipped if already there (works on older patched trees too).
- mock_rules.py: every kit's mock server calls gate_get / gate_post first. MOCK_SERVE=vllm: no /props, refuses a
  system message after the first with vLLM's 400. MOCK_SERVE=lamplight: /props with a template that raises on one.
  A dry run fails if the mock refused anything.
- prelaunch.py: PRELAUNCH=1 bash <pod>.sh prints every row's effort, Look closer, fold, keep mode, model and sha, and
  refuses a launch that doesn't match the kit's intent.txt. The pod also runs it first, before any work.
- format_check.py (Dec 1, after phone2's Gemma tune scored 2 and 0 of 65 with its calls left as raw text). The owner:
  "Flag only, never skip". kc_format_warmup sends three short asks before a row's real jobs, with the row's own thinking
  and sampling, and kc_format_after reads the row's first set. Either puts a "FORMAT FLAG" line in the summary (raw
  template/think tags in replies, no real call on the tool asks, under 0.5 tool calls a job, raw tags in over 10% of
  steps or in any answer). Neither ever skips a row or stops a pod; a flagged score is read as a format fault until
  checked. MOCK_BAD_FORMAT=1 makes the mock answer the warmup in a broken format, =2 also writes every job's first call
  as loose Gemma text, so a dry run shows the flags.
- setup_check.py (Dec 1; the owner: "you did the gemma setup bug multiple times"; Gemma rows had run as family qwen, with
  Qwen thinking and sampling, in heretic-ab, phone2 and tunes-s). HARD, never a warning:
  * rows: kc_prelaunch refuses a launch where a brain wouldn't be served as what it is: GPT-OSS/DeepSeek rows must use
    their own family; a non-Qwen brain under family qwen must state ENV:BOB_ROW_THINK=on|off; a Gemma brain must have
    BOB_ROW_THINK=off and BOB_ROW_SAMPLING=gemma4 (or ENV:KC_SETUP=own with the reason in the note). Pods on the
    brain-jobs script (gemma-fix, gemma-twins-fix) and coremix run kc_prelaunch themselves before any work.
  * serve: kc_setup_check, after each row's server starts and before its jobs: the served file's architecture (GGUF
    header), the server's chat template (/props) and the row's thinking switch rendered through /apply-template must
    match the row (checked on the real Gemma 4 template: thinking off has no <|think|>, on has it). A mismatch stops
    the pod there. MOCK_ARCH_FORCE=qwen3 / gemma4-stuck in a dry run shows both aborts.
- make-kit-zip.sh KIT_DIR OUT_ZIP JOB.json: starts the kit bare with the laptop's own job (bare_start.sh below), then zips it with kit-common inside it.

Kits on it: looped27b, families-jobs, gemma-fix (the format check is wired into gemma-fix first; other kits pick it up
by calling kc_format_warmup after their server starts and kc_format_after after a row's first set). Running pods are never changed; a kit picks this up at its next launch.

- safety.sh + safety_check.py (Dec 3; the owner: "every day we fix the same issues"; cm-her lost 1,101 runs at its cap).
  The ONE home for rental safety. Pod scripts must source $KC/safety.sh, call kc_safety_start $OUT before the first job
  (refuses without CAP_USD or with any JOB_TIMEOUT/RUN_TIMEOUT/MAX_HOURS key; starts a 90 s live pack to $OUT.live.tgz +
  .live.sha; packs again on any exit or kill) and kc_job_saved $OUT $ID after every job (refreshes $OUT.ready).
  kc_prelaunch and make-kit-zip.sh run safety_check.py and REFUSE a kit that skips any of it, wraps a job in timeout,
  lacks cap_usd in intent.txt, or deletes its own pod. No override key. The laptop deletes a pod only after its final
  pull matches the newest .live.sha.
  Stall watchdog (Dec 3): nothing written in $OUT for KC_STALL_SECS (default 1800 s) -> pack, .done, stop. KC_NORUN_SECS
  (no saved run for N s) is OFF by default because it can stop a slow, working job.
  Multi-stage (Dec 3, wfs1): kc_safety_start OUT [MORE_DIRS]; kc_add_output DIR for later stages. The live pack also
  sweeps any file the run wrote under ${KC_SCAN:-/workspace} (under 200 MB) and lists them in stray-files.txt.
  safety_check refuses an output variable set to a path outside /workspace that is not passed to either.
  Incremental pack (Dec 3, gather5 packed 766 MB of inputs every 90 s): the sweep skips the kit, $W, KC_EXCLUDE and input
  folders (downloads, models, hf, data, jobs, ll, harness...), files over KC_STRAY_FILE_MB (50). Each tick writes only new
  or changed files to $OUT.live/NNNNNN.tgz + manifest.txt; big append-only .jsonl/.log ship only new bytes. Undeclared
  strays over KC_STRAY_MAX_MB (50) are left out with a WARNING; a delta over KC_LIVE_WARN_MB (100) warns. Declared output
  is never dropped. LAPTOP: pull new files from $OUT.live/ (plus $OUT.live.sha, $OUT.done), run
  python kc_unpack.py <pulled .live dir> <mirror dir>; delete the pod only when its printed manifest sha equals $OUT.done.
  Output under $W must be passed to kc_safety_start/kc_add_output (safety_check refuses otherwise).
- Progress watchdog (Dec 6; the Qwen 4 Bobs rerun passed every check, then its download crawled for 3 hours, 21 of 55
  files, until the cap ran out; its 5-minute "still running" beat lines kept the 30-minute check quiet). The owner: every
  rental must stop itself within minutes when any step stalls.
  * kc_download DEST CMD...: every download goes through it. It reads DEST's real bytes on disk and the pod's received
    bytes (/proc/net/dev), keeps the faster, and from 3 minutes in stops the run if the last 5 minutes ran under
    KC_DL_MIN_MBS (default 20 MB/s). A Dec 4 style crawl (~2.5 MB/s) stops about 3 minutes in. Rates in
    $OUT/download-rate.log; the stop writes DOWNLOAD-SLOW.txt and STOPPED.txt.
  * Quiet stop: KC_STALL_SECS now 900 (15 min). Beat/heartbeat files and safety.log no longer count (KC_STALL_IGNORE);
    a step that grows the work folder ($W, or KC_WORK_DIRS) on disk does, so a silent merge or convert is not stopped.
  * kc_stop WHY: the one stop path (watchdog or any stage, also a child script): log, STOPPED.txt, pack, stop every
    process of the run, exit trap writes .done. The loops' own sleeps are stopped too, so nothing is left running.
  * safety_check.py now scans every .sh of the kit (not only the pod script) and refuses a raw hf download,
    huggingface-cli download, snapshot_download, hf_hub_download, wget, aria2c or curl -o without kc_download (a tiny
    fetch may carry "# kc-small-download"), KC_DL_MIN_MBS=0, and KC_STALL_SECS over 1800.
  * Proof: bash kit-common/test-watchdog.sh (Linux, about 75 s, no GPU, no network): a crawl, a beat-only stuck step,
    a fast download, a network-fast download, a slow logging job, a silent work-folder step, and the kit check.
- budget.sh (Dec 22; the owner: "fix your shitty kits though"; a head-to-head run spent its whole cap writing files, 31
  minutes each, that nobody had timed, on a rented H200 that sat idle, and stopped before a single score). safety.sh loads it.
  * The launcher sets RATE_USD_H (the pod's price an hour) beside CAP_USD. Without it the kit guesses high and says so.
  * kc_plan STEP=SECS..., kc_plan_wrap (scoring and saving: their time is kept free), kc_plan_extra (the first to go).
  * Time the slow steps on the pod in the first minutes: kc_quant_trial for llama-quantize, a rehearsal for card work; put the
    numbers in with kc_measure, then kc_check_fit before the big downloads. It writes BUDGET OK or OVER BUDGET to budget.txt
    and safety.log. If the run can't fit it says NEEDS MORE with the stop it needs, and waits half an hour on the pod with its
    work kept (KC_WAIT_MORE_SECS, 0 for no wait). To raise it, at any time in the run: end the laptop's own stop later first,
    then write that stop for this pod in dollars to $OUT/MORE_USD. A command given --stop-at keeps the end it started with.
  * kc_begin STEP before each step. Extra work goes through kc_opt STEP SECS CMD: skipped or stopped (code 75) when only the
    wrap's time is left. WRAP-UP.txt, OVER-BUDGET.txt and machine.txt (processors, memory) land in the output folder.
  * Threads: kc_threads, the pod's own share. nproc counts the whole machine (96 shown, about 10 worth of work done).
  * kc_have DEST REPO PATH || make it: reuse a file we already have, only if its .sha256 matches.
  * Long processor work (converting, llama-quantize) goes on a cheap processor pod that saves to a rented drive; the big card is
    rented only for what needs it. Test files leave private Hugging Face repos once their numbers are logged.
  * safety_check.py refuses a kit with no plan, an untimed llama-quantize, or nproc. Proof: bash kit-common/test-budget.sh.
- gate.sh (Dec 23; the owner, after a full Glimmer run came out behind another maker's file of the same size: "the planner
  needs to prevent that shit before it goes full send with the model"). kc_gate runs WickTrim's plan_gate.py in three calls:
  * run: was every part tested alone at every size (counted again from the files), and does our plan, with ordinary rounding, beat the
    rivals' finished files at the same size on every text?
  * trial: does our rounding help on three layers alone, on every text?
  * require: right before the full rounding; only the exact plan that passed goes on. iq_round.py asks the gate itself as well.
  * The judge texts must be text nothing was planned, priced or rounded on; it refuses text that overlaps. Source code is one of them.
  * A stop ends the kit with everything saved in $OUT/gate. Nothing goes past it: no key, no comment (owner, Dec 24).
- proof.py (Dec 24; the owner: "MAKE SURE YOU DELETE ANY SCRIPT THAT LETS YOU EVEN TRY TO NOT CHECK EVERYTHING FIRST"). For kits with their own
  way of testing parts. It reads the model's own tensor list, the map of tests and the score files, and answers yes (0) or no (3).
  * proof.py count: parts in the model, tested at every size, missing, by name. Paste it before any full run.
  * proof.py plan: no while one test is missing. proof.py round: no until the plan beat rivals' finished files at the same size on kept-back text, code included.
  * kc_parts_ok, kc_plan_ok and kc_round_ok call it from a kit. Proof: python3 kit-common/test-proof.py.
- checks.sh (Dec 24; the owner: "Our kit must make too many assumptions before proceeding"). safety.sh loads it. Each check ends the run
  when it fails, and none has a key to go past it. They run on the rented pod, on the real model, in its first minutes.
  * By itself, in kc_safety_start: umask 022, /dev/zero, folders that take files and run programs, a drive ($KC_KEEP) that is not the pod's own
    disk, and the laptop's cap. The launcher passes DRIVER_CAP_USD and DRIVER_CAP_MIN; the lower cap counts, less 8 minutes of the pod
    (KC_CAP_MARGIN_USD sets it) and the time that output not yet packed takes to copy home.
  * kc_pod_needs disk=180 ram=64 card=78000 cmd:nvcc 'py:jinja2>=3.1.6' mknod=1: everything the pod lacks, in one message.
  * kc_ram_plan sums "$W/hf" 'num_hidden_layers * hidden_size * 4 * 131072 / passes' 4: what a step holds, from the model's own config.json (its
    width checked against the weights), against the pod's cgroup limit. Sets KC_PASSES to the fewest passes that fit, or ends the run. Hy4.1's
    kit had the width typed in at half its size (Dec 24). A kit that reads free or MemTotal itself is refused.
  * kc_card_proof NAME CMD: the step that takes most card memory, at the run's real sizes, stopped after its first piece
    (hess_hf.py --try-card). Over 92% of the card, or out of memory: stop. Small rehearsals can't show this.
  * kc_small_pass SCRIPT: the kit's own script once with KC_SMALL=1. The kit cuts pieces, files and sizes with it, never a step. It ends at the first
    check that wants every test, since a small pass has not run them, and it can't plan or round. KC_SMALL set at launch is refused.
  * kc_sweep_ok REF IMATRIX DIR PRICES before any plan: WickTrim's part_sweep.py tested every part alone at every size, counted from the files, and the
    prices were held against real mixed files. kc_lists_ok REF LIST... right after planning: nothing in the plan at a size that was not tested.
  * kc_state PATH... names what a new pod needs to go on. It goes to $KC_KEEP/state every 5 minutes and before the cap; the time that takes is
    kept free. kc_state_back at the start of the next run. Write files to NAME.part and rename them.
  * *.kld files (the full model's odds, 10 GB of them in one gate folder) no longer ride in the live pack.
  * KC_STAYS=/workspace/shared (Dec 26): a folder on a rented drive that outlives the pod. Its files over 50 MB are not packed a second time. Never set it for the pod's own disk: those files would be lost.
  * safety_check.py refuses a new kit without these where they apply, any that calls plan_gate.py itself, and any that names a switch or a script that
    goes around the tests (GO_ON, --override, --once, the calculated prices). `# kc-no-small-pass: why` and `# kc-no-card-proof: why` are left for kits that
    neither plan nor round.
  * What no check can see: a size check that wants a file to the byte refuses good files whose header changed. Allow 4,096 bytes and
    compare the type of every tensor.
  * Proof: bash kit-common/test-checks.sh (Linux, about 10 s, no GPU, no network). No rented run has used it yet.
- once.py (Dec 24; the owner: "How do we prevent from spending multiple times and doing the same work multiple times?"). safety_check.py asks it of every
  kit, and nothing skips it. A kit carries question.json (the fields are at the top of once.py):
  * One question. What a yes and a no each lead to is written down before the run, and a no can't lead to another try.
  * The free test of the same question on our own processor, script and output both in the kit, and it said yes. Or a sentence on why it can't be done.
  * The list of what was already paid for (paid-for.json, one list for all kits; the kit's copy must be the newest). The kit loads each entry or says why it
    has no use for it. It names every measurement it pays for, one line each, and none may be in the list. A question that was answered can't be asked again.
  * After a run, add its measurements and its answer to the one list, a no and a failed run too.
  * What it can't see: a question asked again in other words under a new topic, a line written differently for the same measurement, a reason that isn't true,
    or a run nobody wrote into the list. Someone still reads the kit.
  * Proof: python3 kit-common/test-once.py (a second).
- job_check.py [--launch] JOB.json (Dec 26). bare_start.sh runs it on every job: refuses a "fetch" that names a folder when there is no "liveOut",
  because the laptop's driver copies single files only (a pod was deleted with all its answers that way). The laptop runs it with --launch on the file it
  is about to rent with: that also refuses a TUNNEL_PUB that is not a real public ssh key.
- hf_page.py (Dec 27). After an upload: is every file that was on the page before still there, unchanged? Hugging Face adds its own line to
  .gitattributes for each new big file; a check that called that a change stopped two pods after good uploads, and their job scores were lost.
  Added lines pass, an old line that went away does not. bare_check.py refuses an upload that compares the page before and after without it.
  Proof: python3 kit-common/test-hf-page.py.
- bare_start.sh + bare_check.py (Dec 25). Hy4.1's kit passed every check and a rehearsal, then failed twice at its start on a paid pod: a package and a
  variable that only our own machines had. The rehearsal and the check had both set the variable by hand. A third fault waited behind the paid part: an f-string
  only Python 3.12 can read, on an image with 3.11. So every kit is started the way the pod does it before anything is rented, and safety_check.py refuses
  one that wasn't, or that was changed since. Nothing skips it.
  * bash kit-common/bare_start.sh KIT_DIR JOB.json (Linux, as root; make-kit-zip.sh runs it): the job's own run line, an empty environment but for what
    pod-run.mjs passes, the image's Python and torch and no other package, an empty drive, and the pod's processors, memory and disk. JOB.json must be the
    one the laptop will use. Its Python (python3.11, say) has to be installed here.
  * A kit whose programs need a card brings a folder bare/: programs.txt (their file names), standin.py (called as standin.py PROGRAM ARGS...; it imports the
    real program first, then leaves a made-up result of the right form, or os.execv's the real one when that call needs no card), and if it wants them
    seed.py (what the drive already holds) and bin/ (other commands to stand in for). Every program on the list must be reached, so the whole script runs.
  * bare_check.py KIT_DIR: the two of the three faults that can be read from the files, in a second.
  * What it can't see: the card's arithmetic, memory and speed, whether the results are any good, and anything a stand-in or seed.py makes up wrongly.
  * Proof: bash kit-common/test-bare.sh (half a minute, no GPU, no network).
