#!/usr/bin/env bash
# LOOPED FLASH-NEXT A/B (Dec 3 2026; the owner: "Check that it works too", "On release we don't want to be fumbling"):
# the Qwen 4 day-one rehearsal. Bob's 65 held-out jobs plus a held-out code test (40 TACO TEST-split puzzles, eval-code-N,
# never gathered) on Qwen/Qwen3.8-Flash-Next-FP8 served by vLLM 0.34.0 with the looped add-on exactly as its authors ship it:
# alesha-pro/Looped-Qwen3.8-Flash-Next ckpt_final (MIT) + the vllm_looped_qwen38 plugin from github.com/alesha-pro/Strata
# branch feat/looped-qwen4exp (MIT), pinned below. Arms (models.txt): t1 = VLLM_LOOPED_NUM_PASSES=1 (the plugin runs the
# stock forward: plain Flash-Next), t2 = 2 passes, cd = 2 passes + LoopCD-Hidden omega 0.2. The PLE n-gram table sits in host
# RAM (--engram-config cpu_offload). Credit: the loop, add-on and LoopCD-Hidden are the work of alesha-pro and Jason Titus
# (LoopCD: arXiv 2610.02185). Copied from the coremix kit (looped27b-pod.sh, Dec 2 long-wait version): same harness, scorers
# and rules (no time limits, 128K context a job, pack after every set).
# LOOPED 27B A/B (Nov 30 2026, the owner: "Someone turned 3.8 27b into a looped model, it got better and did half the
# tokens."): Bob's 65 held-out jobs on stock Qwen3.8-27B against the same brain with the Looped-Qwen3.8-27B add-on
# (sliderforthewin/Looped-Qwen3.8-27B, MIT; code github.com/jasontitus/loopedqwen pinned below). The add-on needs vLLM
# and its plugin (no GGUF yet), so EVERY row here is served by vLLM at BF16, stock included, so the two arms differ only
# by the loop. Rows with flags "vllm ..." skip the GGUF download and Lamplight; KEY=VALUE words in the flags become the
# server's environment, the rest are vllm serve arguments. Results per arm: total passes, tokens written, seconds.
# Credit: the loop, the add-on and LoopCD-Hidden are the loopedqwen author's work (LoopCD: arXiv 2610.02185).
# Copied from bob-wip/brain-jobs/brain-jobs-pod.sh (Nov 29): same harness, same scorers, same rules (no time limits,
# 128K context a job, pack after every row).
# Nov 28 (the owner: "Fix the limitations"): this kit now runs the same pod script as the look-closer kit: no time limits, loop guard, 128K context a job, pack after every row. Rows without an @arm run as Bob ships (Look closer off, Effort medium). The old script is brain-jobs-pod.v1-with-time-caps.sh.
# LOOK-CLOSER A/B (Nov 28 2026, the owner: "Figure it out and test it"): the to-do A/B kit with three arms per brain, each
# run 3 times so repeat-run noise can be seen. <brain>@base#N: Bob as he ships, Effort medium. <brain>@look#N: the same
# with --look-closer on ("Look closer before answering", src/look-closer.js: open a page after a web search, the mail
# danger check covers the whole range, a No keeps the findings). <brain>@max#N: Effort extreme, which runs Effort's
# look-only plan step first (the forced to-do list). look-harness.patch is applied on top of HARNESS_SHA. A brain's file
# is kept across its rows and freed after the row whose note ends "(last)".
# Brain jobs (Nov 26 2026, the owner: "Test all the models we recently added compatibility for with bobs tools").
# brain-jobs-all copy (Nov 26, later): every untested catalog brain up to 24 GB plus Flash-Next and our cuts; adds split-file downloads (* in file), -c AUTO (128K a slot or the trained length; fewer at once when the card is short), sanity rows (note "sanity", SANITY_SETS) and STOP_AFTER_H.
# One NVIDIA pod, one brain at a time: Lamplight's llama-server serves the brain, and Bob's own Lab harness (do-jobs.mjs)
# runs Bob's real turn loop, prompt and tools on the HELD-OUT job sets only (inbox, office, repo, web), then the Lab's
# scorers and tool-fault count. Nothing here becomes a lesson or tunes anything. Never uploads anything.
#   bash brain-jobs-pod.sh               -> $OUT (default /workspace/brain-jobs-results), summary in $OUT/summary.txt, zip at $OUT.zip
# Env:
#   MODELS=<file>    brain list (default: models.txt next to this script); ONLY=name,name to run some rows
#   MOCK=1           cloud dry run: no card, no build, no downloads; a scripted brain (mock-server.py) answers
#   CUDA=0           processor-only build (with TINY=<gguf> for a tiny-brain dry run of the server path)
#   SET_HOURS="mail=0.25 office=0.15 repo=0.15 web=0.12"   time cap per set per brain (a set not finished says how far it got)
#   PARALLEL=4       jobs at once (each brain's -np must be at least this)
#   OFFICE=1         install LibreOffice + its Python bridge (python3-uno) for the 6 office jobs that need it (0 = those 6 are left out)
#   SETS=office      run only these sets (comma list), e.g. the office add-on after a main run; results go to their own
#                    folder (/workspace/brain-jobs-office) so the main results are kept. Reuses the build, harness and Node.
# Ends with "BRAIN JOBS DONE" or "BRAIN JOBS FAILED <step>" in summary.txt.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SETS=${SETS:-}; OUT=${OUT:-/workspace/loopfn-$( [ -n "$SETS" ] && echo "${SETS//,/-}" || echo results )}; W=${W:-/workspace/loopfn}; CUDA=${CUDA:-1}; MOCK=${MOCK:-0}
JOBS=${JOBS:-$(nproc)}; PARALLEL=${PARALLEL:-8}; OFFICE=${OFFICE:-1}; MODELS=${MODELS:-$HERE/models.txt}; ONLY=${ONLY:-}
SET_HOURS=${SET_HOURS:-"mail=0 office=0 repo=0 web=0 code-eval=0"}   # Dec 3: + code-eval, the held-out code test   # the owner Nov 28: no time limit on any job or set ("it ruins the test result"); 0 = run every job to its finish. Only the rental's $ cap stops a pod.
SANITY_SETS=${SANITY_SETS:-"mail=0"}
# Nov 30 (the owner: "make sure it gets the real, good runs"): rows whose note starts "gather" run the NORMAL job sets
# (never the held-out ones) to collect the brain's own runs; keep_runs.py then keeps only clean passes (see its rules)
# Nov 30 late (cap may stop a row early): sets run in this order, most valuable first: Rust, Godot, Blender, then JS coding and
# the fix sets (each after its source set), then Python, and mail and office last (the 27B already has 307 mail-var keeps).
GATHER_SETS=${GATHER_SETS:-}   # Dec 3 (loopfn): no gather rows in this kit, so no gather set (no Rust/Godot/Blender/TACO-train setup)
# Dec 1: GATHER_SETS may also be given as a comma list with no hours (train-rust,train-godot): each set then gets =0 (no limit)
GATHER_SETS=$(echo "$GATHER_SETS" | tr ',' ' ' | tr -s ' ' | sed 's/^ //; s/ $//' | awk '{for (i = 1; i <= NF; i++) printf "%s%s", (i > 1 ? " " : ""), ($i ~ /=/ ? $i : $i "=0")}')
# Nov 30 (the owner: "coding and codefixing", "repo work?"): code = TACO puzzles written in JavaScript (code/make-code-jobs.py),
# repovar = bugs planted by code in bob-tools (code/make-repo-var.mjs), codefix = the brain's own passing solutions from an
# earlier set or row with one small change made by code (made after train-code, so it must come after it). A row whose
# note has "retry" runs only jobs with no clean kept run yet (keep_runs.py so far).
CODE_N=${CODE_N:-1500}; CODEFIX_N=${CODEFIX_N:-800}; TACO_REV=${TACO_REV:-main}
# Nov 30 (the owner: coding and code fixing are most of Bob's job, "coding and blender", "and godot", "and rust"): the core
# mix (core-mix-plan.md). train-rust/-rustfix = the same TACO puzzles as cargo projects (checked by cargo test), train-godot/
# -godotfix = as Godot 4 projects (GDScript solve(), checked headless), each puzzle in one language only; train-blender =
# code-made Blender scene jobs (make-blender-jobs.py), each proven in a real Blender before any brain sees it and scored
# from the scene left (blender_train_score.py). The test world runs cargo and Godot only with LAB_LANGS (lang-harness.patch),
# set here on this throwaway pod only. Every test case still stops at 20 s. Blender goes through Connected apps, as Bob ships.
RUST_N=${RUST_N:-1500}; RUSTFIX_N=${RUSTFIX_N:-600}; GODOT_N=${GODOT_N:-1000}; GODOTFIX_N=${GODOTFIX_N:-400}
BLENDER_N=${BLENDER_N:-1500}; BLENDER_EVAL_N=${BLENDER_EVAL_N:-100}   # blender-eval: our own held-out Blender set (never trained)
# Nov 30 (the owner: "what about python?"): train-python/-pythonfix = the same TACO puzzles as Python projects (solution.py,
# checked by pytest, 20 s a case). Kept small (about 10% of coding): the brain already knows Python; this set is for Bob's
# write, test and fix routine. Its room comes out of JavaScript (2000/1000 -> 1500/800), so the job count stays the same.
PYTHON_N=${PYTHON_N:-500}; PYTHONFIX_N=${PYTHONFIX_N:-200}; PY_V=${PY_V:-3.12}; PYTEST_V=${PYTEST_V:-9.1.1}
RUST_V=${RUST_V:-1.97.0}
GODOT_URL=${GODOT_URL:-https://github.com/godotengine/godot/releases/download/4.5.1-stable/Godot_v4.5.1-stable_linux.x86_64.zip}
GODOT_SHA=${GODOT_SHA:-02ec53d1cc7dbb9cc6355393c61b9ab43d1244751a124f10248a4802830788cd}
has_set() { [[ " $GATHER_SETS " == *" $1="* ]]; }
VAR_SEEDS=${VAR_SEEDS:-60}   # make-variety.mjs: new inboxes for the graded inbox jobs (2 per seed)
# Dec 1 (the owner: "if those struggle to do well we stop the run early and fix those tool calls"): a live stop per set, no
# restart. Write a set's name (train-rust or rust; one per line or space/comma separated, # for notes) into SKIP_FILE on the
# running pod: a set not started yet is skipped, a running set is stopped within about 20 s (its finished runs are kept and
# scored; jobs cut off mid-run are not recorded, so they run again if the set is taken off the list and run later). The pod
# then goes on with the next set. Take the name out again to let later rows run it.
SKIP_FILE=${SKIP_FILE:-$W/skip-sets.txt}
is_skipped() { [ -f "$SKIP_FILE" ] && sed 's/#.*//' "$SKIP_FILE" | tr ' ,\t' '\n\n\n' | sed 's/^train-//' | grep -qxF -- "${1#train-}"; }
STOP_AFTER_H=${STOP_AFTER_H:-0}   # >0: no new brain starts after this many hours (the ones not reached are listed), so a cap holds
LAMPLIGHT=${LAMPLIGHT:-0}  # Dec 3: lp = the Lamplight arm (lp-arm.sh: Lamplight + 0176-0178 built, the FP8 base made into a
                            # 1.75-bit GGUF with the add-on, rows "convert:<TYPE>+loop"); 0 = vLLM rows only, no engine build
VLLM_V=${VLLM_V:-0.34.0}    # pinned (Nov 30): the version the first H200 pod installed; blank = the newest
# Nov 30 (loop-her pod, $2.27 lost): vLLM 0.34.0 compiles FlashInfer kernels at start (sampling, GDN prefill) and DeepGEMM's,
# with the image's nvcc. On runpod/pytorch:2.4.0-py3.11-cuda12.4.1 (nvcc 12.4) the sampling build failed and the server never
# started. Every vllm server now runs with no start-time compiling: PyTorch sampling, Triton GDN prefill (its kernels
# ship with Triton, no nvcc), DeepGEMM off. Same results; prefill may be a little slower. Works on any CUDA image.
export VLLM_USE_FLASHINFER_SAMPLER=0 VLLM_USE_DEEP_GEMM=0
VLLM_NOJIT_ARGS=${VLLM_NOJIT_ARGS:---gdn-prefill-backend triton}
# Dec 3: the Flash-Next loop plugin (vllm_looped_qwen38 0.3.1, LoopedQwen4ExpForCausalLM) from the unified Strata repo, pinned
LOOP_REPO=https://github.com/alesha-pro/Strata.git; LOOP_SHA=${LOOP_SHA:-aebf1cfa9b408e11e967a2c99fe2da5440665908}   # feat/looped-qwen4exp, Dec 3
# the add-on, pinned to the HF commit and both files' sha256 from its card (the pod refuses any other bytes)
ADAPTER_REPO=alesha-pro/Looped-Qwen3.8-Flash-Next; ADAPTER_REV=${ADAPTER_REV:-6dd1db3e9e66ae80e29cfc816f604cc0960e0cec}
ADAPTER_SHA=021b46c882468bd623b81a887ebd3ed2dcbc4c3a00a53e1ebb3b7c1d21230602; ADAPTER_JSON_SHA=18abd13b055cfa771783d9141380b9f27cd800b1da2613f620a1fd86eacaf8b7
CODE_EVAL_N=${CODE_EVAL_N:-40}   # held-out code test size (TACO test split, JavaScript, same runner and scorer as train-code)
VLLM_BIN=${VLLM_BIN:-vllm}  # dry runs point this at a stand-in
T0=$(date +%s)   # a row whose note starts "sanity" runs only these, and stops the pod if it makes no tool call
if [ -n "$SETS" ]; then sh_=""; for kv in $SET_HOURS; do [[ ",$SETS," == *",${kv%%=*},"* ]] && sh_="$sh_ $kv"; done; SET_HOURS=${sh_# }; fi
[ -n "$SET_HOURS" ] || { echo "SETS=$SETS names no set in SET_HOURS"; exit 1; }
ENGINE_SHA=${ENGINE_SHA:-c02649fd4aceb26ae1d546a8ed31b5da0eee52cc}   # LL46 + 0123-0125 (PR #359): 104 patches, a superset for every row
HARNESS_SHA=${HARNESS_SHA:-ced02c1c9facc937953afb476f07e828e197d919} # claude/project-thread-et6g5x (PR #275): Lab harness + held-out sets + its Bob (1.5.244, tool shape 4)
TAG=b12359; NODE_V=${NODE_V:-v22.23.5}; PORT=8080   # Node 22.11 crashes under --permission (repo jobs boxing); 22.23.5 is the tested one
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "BRAIN JOBS FAILED $1"; pack; exit 1; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
# kit-common (Nov 30): shared harness fixes, sourced. In a kit zip it sits at kit-common/ next to this script; in the
# project library it is /mnt/project-files/kit-common (../../kit-common from here).
KC=${KC:-$HERE/kit-common}; [ -f "$KC/harness.sh" ] || KC=$(cd "$HERE/../../kit-common" 2>/dev/null && pwd)
[ -f "$KC/harness.sh" ] || { echo "BRAIN JOBS FAILED no kit-common/harness.sh next to the pod script"; exit 1; }
export KC; . "$KC/harness.sh"
# A row's settings, from one place: the run and the pre-launch check both use this. Prints "effort look fold keep sets".
row_settings() {
  local name=$1 flags=$2 note=$3 arm g=0 sets=$SET_HOURS look=off eff=medium fold=off
  arm=${name#*@}; arm=${arm%%#*}
  [[ "$note" == sanity* ]] && sets=$SANITY_SETS
  [[ "$note" == gather* ]] && { g=1; sets=$GATHER_SETS; }
  { [ "$arm" = look ] || [ "$g" = 1 ]; } && look=on      # the owner Nov 30: "please, enable look closer" (gather rows)
  [ "$arm" = max ] && eff=extreme
  [ -n "$(kc_row_args "$flags")" ] && fold=on
  echo "$eff $look $fold $([ "$g" = 1 ] && echo gather || echo test) $(echo $sets | tr ' ' ',')"
}
# Dec 1 (cm-her/cm-ink canaries stopped at "import bpy": runpod/pytorch 2.4 has no X11 client libs): the test Blender is set
# up by one function, used by the run and by PRELAUNCH, so a missing library shows before any brain or canary starts.
BPY_APT="libxi6 libxrender1 libxkbcommon0 libsm6 libice6 libxt6 libgl1 libglx0 libopengl0 libegl1 libvulkan1 libxxf86vm1 libxfixes3 libxext6 libx11-6 libxkbcommon-x11-0 libglib2.0-0 libgomp1"
# Dec 1 (laptop: Inkling peaks at 23K a job but each slot reserved 128K): KV_UNIFIED=1 turns a llama-server row's -c AUTO into
# one shared KV pool, -c $KV_POOL -np $PARALLEL -kvu, so 8 jobs share it and ANY one job can still grow to the whole pool
# (llama.cpp's unified KV: a slot's limit is the full -c). The 128K-a-job rule holds while KV_POOL >= 131072. Off by default.
# If the pool runs out mid-job, that job errors (recorded, never kept) rather than being cut short.
KV_UNIFIED=${KV_UNIFIED:-0}; KV_POOL=${KV_POOL:-393216}; KVU_STEPS=${KVU_STEPS:-393216,327680,262144,196608,163840,131072}
kv_unified_check() {
  [ "$KV_UNIFIED" = 1 ] || return 0
  [[ "$KV_POOL" =~ ^[0-9]+$ ]] && [ "$KV_POOL" -ge 131072 ] || { echo "PRELAUNCH REFUSED: KV_POOL $KV_POOL is under 131072 (128K a job)"; return 1; }
  echo "KV_UNIFIED: llama-server rows get one shared pool, -c P -np $PARALLEL -kvu, with P the largest of $KVU_STEPS (at most $KV_POOL) that fits the card's free memory; an out-of-memory start steps down; never under 131072 (128K a job); the row's KV type (-ctk/-ctv) is kept and checked in the server log; vLLM rows unchanged"
}
bpy_setup() {   # sets BPY (bpy 5.3.0 in its own Python 3.13, uv) and BPY_V; returns 1 with the reason in bpy.log
  mkdir -p "$OUT"; BPY=${BPY:-}
  if [ "$MOCK" != 1 ] && command -v apt-get >/dev/null 2>&1; then
    apt-get update -qq >>"$OUT/bpy.log" 2>&1
    for p in $BPY_APT; do   # one at a time, so a name this release lacks can't stop the rest (Ubuntu 24.04 renames some to ...t64)
      DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$p" >>"$OUT/bpy.log" 2>&1 || \
        DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${p}t64" >>"$OUT/bpy.log" 2>&1 || echo "apt: $p not installed" >>"$OUT/bpy.log"
    done
  fi
  if [ -z "$BPY" ]; then
    command -v uv >/dev/null 2>&1 || { curl -LsSf https://astral.sh/uv/install.sh | sh >>"$OUT/bpy.log" 2>&1; export PATH="$HOME/.local/bin:$PATH"; }
    [ -x "$W/bpy/bin/python" ] && "$W/bpy/bin/python" -c "import importlib.util as u; exit(0 if u.find_spec('bpy') else 1)" 2>/dev/null || \
      { uv venv -q --allow-existing -p 3.13 "$W/bpy" >>"$OUT/bpy.log" 2>&1 && uv pip install -q -p "$W/bpy/bin/python" bpy==5.3.0 >>"$OUT/bpy.log" 2>&1; } || { echo "bpy install failed" >>"$OUT/bpy.log"; return 1; }
    BPY="$W/bpy/bin/python"
  fi
  if ! "$BPY" -c "import bpy" > "$OUT/bpy-import.log" 2>&1; then
    so=$("$BPY" -c "import importlib.util as u, os; print(os.path.dirname(u.find_spec('bpy').origin))" 2>/dev/null)
    [ -n "$so" ] && find "$so" -name '*.so*' -exec ldd {} \; 2>/dev/null | grep 'not found' | sort -u | sed 's/^/missing: /' >> "$OUT/bpy-import.log"
    tail -8 "$OUT/bpy-import.log" >> "$S" 2>/dev/null; return 1
  fi
  BPY_V=$("$BPY" -c 'import bpy; print(bpy.app.version_string)' 2>/dev/null | tail -1)
  [[ "$BPY_V" == 5.3* ]] || { echo "the test Blender is $BPY_V, not 5.3" >> "$OUT/bpy.log"; return 1; }
}
# PRELAUNCH=1 bash looped27b-pod.sh: print every row's settings and check them against intent.txt, then stop. No GPU work.
# With the Blender set in the list it also sets up the test Blender and imports bpy (a few minutes; catches missing libraries).
if [ "${PRELAUNCH:-0}" = 1 ]; then
  kc_prelaunch "$MODELS" "$HERE/intent.txt" "${CAP_USD:-}" || exit 1
  kv_unified_check || exit 1
  # Dec 1: the frozen job list this launch will use (JOB_IDS, or frozen-ids.txt in the kit)
  ji=${JOB_IDS:-$( [ -f "$HERE/frozen-ids.txt" ] && echo "$HERE/frozen-ids.txt" || echo none )}
  if [ "$ji" = none ]; then echo "job list: made on the pod (no JOB_IDS): pods can make different coding lists"
  elif [ -s "$ji" ]; then echo "job list: frozen, $ji: $(head -1 "$ji" | sed 's/.*: //'); $(grep '^## ' "$ji" | sed 's/^## //' | tr '\n' ';')"
  else echo "PRELAUNCH REFUSED: JOB_IDS $ji: no such file"; exit 1; fi
  if has_set train-blender && [ "$MOCK" != 1 ] && [ "${PRELAUNCH_BPY:-1}" = 1 ]; then
    if bpy_setup; then echo "PRELAUNCH bpy OK: Blender $BPY_V imports in $BPY"
    else echo "PRELAUNCH REFUSED: import bpy fails:"; tail -8 "$OUT/bpy-import.log" "$OUT/bpy.log" 2>/dev/null; exit 1; fi
  fi
  exit 0
fi
kv_unified_check > "$OUT/prelaunch.txt" 2>&1 || fail "KV_UNIFIED (see prelaunch.txt)"
kc_prelaunch "$MODELS" "$HERE/intent.txt" "${CAP_USD:-}" >> "$OUT/prelaunch.txt" 2>&1 || { cat "$OUT/prelaunch.txt" >> "$S"; fail "pre-launch check (see prelaunch.txt)"; }
say "pre-launch check: $(tail -1 "$OUT/prelaunch.txt")"
# Dec 2 (cm-her hit its cap mid-row and was deleted; packs were made per row, so ~1,100 finished runs were lost): pack()
# runs after EVERY set now, writes the zip under a temporary name and renames it (a pull never gets half a zip), then
# writes $OUT.ready: the time, the zip's sha256, and how many runs are in it. Pull $OUT.zip whenever .ready changes;
# never delete a pod before its newest .ready sha is home.
pack() {
  python3 "$HERE/summarize.py" "$OUT" > /dev/null 2>&1
  ( cd "$(dirname "$OUT")" && b=$(basename "$OUT") && rm -f "$OUT.zip.tmp" &&
    if zip -qr "$OUT.zip.tmp" "$b" 2>/dev/null; then mv -f "$OUT.zip.tmp" "$OUT.zip"; z="$OUT.zip"; else tar czf "$OUT.tgz.tmp" "$b" && mv -f "$OUT.tgz.tmp" "$OUT.tgz"; z="$OUT.tgz"; fi &&
    echo "$(date -u +%FT%TZ) $(sha256sum "$z" | cut -c1-64) runs $(cat "$OUT"/*/*/runs.jsonl 2>/dev/null | grep -c .) $(basename "$z")" > "$OUT.ready" )
}
# the owner (Nov 26, every run): log the driver's throttle reasons with temperature and clocks. Newer drivers call the field
# clocks_event_reasons, older ones clocks_throttle_reasons; the first that answers is used. The active mask is decoded.
GQ=name,memory.used,memory.total,temperature.gpu,clocks.sm,clocks.mem,clocks.max.sm,power.draw,power.limit
TR=""
if [ "$MOCK" != 1 ]; then
  for f in clocks_event_reasons clocks_throttle_reasons; do
    nvidia-smi --query-gpu=$f.active --format=csv,noheader >/dev/null 2>&1 && { TR=$f; break; }
  done
fi
why_slow() { python3 -c "
import sys
m = sys.argv[1].strip()
try: v = int(m, 16)
except ValueError: print(m or 'unknown'); sys.exit()
names = {0x1:'gpu_idle', 0x2:'app_clocks_setting', 0x4:'sw_power_cap', 0x8:'hw_slowdown', 0x10:'sync_boost', 0x20:'sw_thermal', 0x40:'hw_thermal', 0x80:'hw_power_brake', 0x100:'display_clocks'}
print('+'.join(n for b, n in names.items() if v & b) or 'none', end='')
" "$1"; }
gpu() {
  [ "$MOCK" = 1 ] && return
  local q=$GQ; [ -n "$TR" ] && q="$q,$TR.active,$TR.sw_thermal_slowdown,$TR.hw_thermal_slowdown,$TR.sw_power_cap,$TR.hw_slowdown"
  nvidia-smi --query-gpu=$q --format=csv,noheader 2>/dev/null | while IFS= read -r l; do
    if [ -n "$TR" ]; then echo "$l, throttle: $(why_slow "$(echo "$l" | awk -F', ' '{print $10}')")"; else echo "$l, throttle: not reported by this driver"; fi
  done
}
GPULOG_PID=""
gpu_log_start() { # $1 = file, $2 = seconds between samples: temperature, clocks and throttle reasons all through a run
  [ "$MOCK" = 1 ] && return
  ( echo "time UTC, $GQ${TR:+,$TR.active,sw_thermal,hw_thermal,sw_power_cap,hw_slowdown}, throttle"; while :; do echo "$(date -u +%H:%M:%S), $(gpu | head -1)"; sleep "$2"; done ) >> "$1" 2>&1 &
  GPULOG_PID=$!
}
gpu_log_stop() { [ -n "$GPULOG_PID" ] && kill "$GPULOG_PID" 2>/dev/null; wait "$GPULOG_PID" 2>/dev/null; GPULOG_PID=""; }
SRV=""
stop_server() { [ -n "$SRV" ] && kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; SRV=""; }
trap 'gpu_log_stop; stop_server; [ "$LAMPLIGHT" = lp ] && lp_stop; pack' EXIT
# Dec 3 (kit-common/safety.sh, the one home for rental safety): dollar cap only, a live pack of $OUT every 90 s
# ($OUT.live.tgz + .live.sha), a pack on any exit or kill, the 30-minute dead-stall watchdog, and $OUT.ready refreshed after
# every saved job (kc_job_saved, from the set loop below). safety.sh sets its own exit trap; ours runs first, then its pack.
if [ "${PRELAUNCH:-0}" != 1 ]; then
  . "$KC/safety.sh"
  kc_safety_start "$OUT" || fail "safety start (CAP_USD must be set; no job or run time limits)"
  trap 'gpu_log_stop; stop_server; [ "$LAMPLIGHT" = lp ] && lp_stop; pack; kc_live_pack; pkill -P $KC_LIVE_PID 2>/dev/null; pkill -P $KC_WATCH_PID 2>/dev/null; kill $KC_LIVE_PID $KC_WATCH_PID 2>/dev/null; cp -f "$KC_OUT.live.sha" "$KC_OUT.done" 2>/dev/null' EXIT
  say "safety: cap \$$CAP_USD, live pack every ${KC_LIVE_SECS:-90} s to $OUT.live.tgz, stall stop after ${KC_STALL_SECS:-1800} s with nothing written"
fi
[ "$LAMPLIGHT" = lp ] && . "$HERE/lp-arm.sh"

step tools
# Dec 3: Qwen/Qwen3.8-Flash-Next-FP8 is GATED on Hugging Face (licence qwen-community-1.0). The pod needs HF_TOKEN (a read
# token of an account that accepted the licence) in its environment. Checked first, so a missing token costs seconds. Never printed.
if [ "$MOCK" != 1 ] && [ "${NO_HF_LOOKUP:-0}" != 1 ]; then
  python3 -c 'import huggingface_hub' 2>/dev/null || pip install -q huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || fail pip
  python3 -c "import sys; from huggingface_hub import HfApi; a = HfApi(); i = a.model_info('Qwen/Qwen3.8-Flash-Next-FP8'); a.hf_hub_download('Qwen/Qwen3.8-Flash-Next-FP8', 'config.json', revision=i.sha); print(i.sha)" > "$OUT/gate.txt" 2>&1 ||
    fail "Hugging Face refused Qwen/Qwen3.8-Flash-Next-FP8 (gated): set HF_TOKEN for an account that accepted its licence ($(grep -oE '(401|403|GatedRepo|Unauthorized)[^.]*' "$OUT/gate.txt" | head -1 | cut -c1-120))"
  say "base model access OK (commit $(tail -1 "$OUT/gate.txt" | cut -c1-12)); host RAM $(awk '/MemTotal/ {printf "%.0f GB", $2/1048576}' /proc/meminfo) for the n-gram table (cpu_offload)"
fi
if [ "$MOCK" != 1 ]; then
  need=(); for c in cmake git zip curl python3; do command -v $c >/dev/null || need+=($c); done
  [ ${#need[@]} = 0 ] || { apt-get update -qq && apt-get install -y -qq cmake git build-essential zip curl python3-pip >"$OUT/apt.log" 2>&1; } || fail tools
  python3 -c 'import huggingface_hub' 2>/dev/null || pip install -q huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || fail pip
  python3 -c 'import numpy, yaml' 2>/dev/null || pip install -q numpy pyyaml >>"$OUT/pip.log" 2>&1 || fail pip   # gguf-py reads each brain's trained length
  if [ "$VLLM_BIN" = vllm ]; then
    command -v vllm >/dev/null && [ -z "$VLLM_V" ] || pip install -q "vllm${VLLM_V:+==$VLLM_V}" hf_transfer >>"$OUT/pip.log" 2>&1 || fail vllm-install
    rm -rf "$W/strata"; git init -q "$W/strata" && git -C "$W/strata" remote add origin "$LOOP_REPO" &&
      git -C "$W/strata" fetch -q --depth 1 origin "$LOOP_SHA" && git -C "$W/strata" checkout -q FETCH_HEAD || fail loop-fetch
    [ "$(git -C "$W/strata" rev-parse HEAD)" = "$LOOP_SHA" ] || fail loop-sha
    pip install -q --no-deps -e "$W/strata/vllm_looped_qwen38" >>"$OUT/pip.log" 2>&1 || fail loop-plugin
    # the plugin registers LoopedQwen4ExpForCausalLM only when this vLLM has qwen4_exp; check that before any download
    python3 -c "
import importlib.util as u, importlib.metadata as m
assert any(u.find_spec(x) for x in ('vllm.models.qwen4_exp', 'vllm.model_executor.models.qwen4_exp')), 'this vLLM has no qwen4_exp'
eps = [e.name for e in m.entry_points(group='vllm.general_plugins')]; assert 'looped_qwen38' in eps, eps
print('plugin', m.version('vllm-looped-qwen38'), 'registered; qwen4_exp present')" >>"$OUT/pip.log" 2>&1 || { tail -3 "$OUT/pip.log" >> "$S"; fail "loop plugin check (see pip.log)"; }
  fi
  # the add-on: both files at the pinned commit, sha256 checked; rows point VLLM_LOOPED_CKPT at this local copy
  mkdir -p "$W/adapter"
  python3 -c "import sys; from huggingface_hub import hf_hub_download as d; [d(sys.argv[1], f, revision=sys.argv[2], local_dir=sys.argv[3]) for f in ('ckpt_final.safetensors', 'ckpt_final.json')]" "$ADAPTER_REPO" "$ADAPTER_REV" "$W/adapter" >>"$OUT/pip.log" 2>&1 || fail "add-on download (see pip.log)"
  echo "$ADAPTER_SHA  $W/adapter/ckpt_final.safetensors
$ADAPTER_JSON_SHA  $W/adapter/ckpt_final.json" | sha256sum -c - >>"$OUT/pip.log" 2>&1 || fail "add-on sha256 does not match the card"
  say "add-on $ADAPTER_REPO@${ADAPTER_REV:0:8}: ckpt_final sha256 ${ADAPTER_SHA:0:12} OK ($(stat -c %s "$W/adapter/ckpt_final.safetensors") bytes)"
fi
say "vLLM $(python3 -c 'import vllm; print(vllm.__version__)' 2>/dev/null || echo "stand-in: $VLLM_BIN"), loop plugin Strata@${LOOP_SHA:0:12}"
[ "$LAMPLIGHT" = lp ] && lp_prep_bg   # Dec 3: Lamplight build + FP8 -> Q8_0 on the processor while the vLLM rows hold the card
[ "$MOCK" = 1 ] || [ "$VLLM_BIN" != vllm ] || [ "$(python3 -c 'import vllm; print(vllm.__version__)' 2>/dev/null)" = "${VLLM_V:-x}" ] || [ -z "$VLLM_V" ] || fail "vLLM is not $VLLM_V"
# always the pinned Node (an image's own node may be one that crashes in the repo jobs' boxed test runs)
if [ "$(node --version 2>/dev/null)" != "$NODE_V" ]; then
  [ -x "$W/node-$NODE_V-linux-x64/bin/node" ] || { curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" -o "$W/node.tar.xz" && tar -xJf "$W/node.tar.xz" -C "$W"; } || fail node
  export PATH="$W/node-$NODE_V-linux-x64/bin:$PATH"
fi
if [ "$MOCK" != 1 ]; then
  # Bob drives LibreOffice through its Python bridge (uno). Ubuntu ships that as python3-uno, which --no-install-recommends
  # leaves out: without it Bob's office self-test fails and do-jobs refuses the whole office set (Nov 26 pod: 0/14).
  if [ "$OFFICE" = 1 ] && { ! command -v soffice >/dev/null || ! /usr/bin/python3 -c 'import uno' 2>/dev/null; }; then
    { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress python3-uno; } >>"$OUT/office-apt.log" 2>&1 || say "LibreOffice did not install: the office jobs that need it are left out"
  fi
fi
SOFFICE=""
if [ "$OFFICE" = 1 ] && command -v soffice >/dev/null; then
  # the Python that has uno (an image may point python3 at another version than the one python3-uno was built for)
  for py in /usr/bin/python3 /usr/bin/python3.10 /usr/bin/python3.12 /usr/bin/python3.11 python3; do
    "$py" -c 'import uno' 2>/dev/null && { SOFFICE=$(command -v soffice); export BOB_SOFFICE=$SOFFICE BOB_OFFICE_PYTHON=$(command -v "$py"); break; }
  done
  [ -n "$SOFFICE" ] || say "LibreOffice is here but no Python can import its bridge (uno): the 6 office jobs that need it are left out"
fi
say "node $(node --version), git $(git --version | awk '{print $3}'), LibreOffice: ${SOFFICE:-none}"
say "card: $(gpu | head -1)"

step "Bob harness"
# 30 Nov (no restarts lost): a restart after a kit fix must run the FIXED harness. Each patch below is skipped when an
# earlier start already applied it, so a changed patch would silently stay old. The patches' combined sha is stamped in
# the checkout; when it differs, the checkout goes back to HARNESS_SHA and every patch is applied again. Runs, jobs and
# downloads are outside it and are kept, so the restart picks up where it stopped (do-jobs skips every job in runs.jsonl).
KIT_PATCHES=$(cat "$HERE"/look-harness.patch "$HERE"/world-after.patch "$HERE"/wire-capture.patch "$HERE"/lang-harness.patch "$HERE"/net-retry.patch "$HERE"/clock-pin.patch "$HERE"/long-wait.patch "$HERE"/kit-common/fold-system.py "$HERE"/kit-common/system-notes.js "$HERE"/kit-common/harness.sh 2>/dev/null | sha256sum | cut -c1-12)
if [ -f "$W/bob/app/model-lab/do-jobs.mjs" ] && [ "$(cat "$W/bob/.git/kit-patches" 2>/dev/null)" != "$KIT_PATCHES" ]; then
  say "harness patches changed since the last start: the harness goes back to ${HARNESS_SHA:0:8} and every patch is applied again"
  git -C "$W/bob" reset -q --hard "$HARNESS_SHA" && git -C "$W/bob" clean -qfdx -e node_modules || fail harness-reset
fi
if [ ! -f "$W/bob/app/model-lab/do-jobs.mjs" ]; then
  rm -rf "$W/bob"; git init -q "$W/bob" && git -C "$W/bob" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$W/bob" fetch -q --depth 1 origin "$HARNESS_SHA" && git -C "$W/bob" checkout -q FETCH_HEAD || fail harness-fetch
fi
[ "$(git -C "$W/bob" rev-parse HEAD)" = "$HARNESS_SHA" ] || fail harness-sha
if [ ! -f "$W/bob/app/src/look-closer.js" ]; then git -C "$W/bob" apply "$HERE/look-harness.patch" >>"$OUT/look-patch.log" 2>&1 || fail look-patch; fi
( cd "$W/bob/app" && node test/run-look-closer-test.js ) > "$OUT/look-unit.log" 2>&1
say "look patch $(sha256sum "$HERE/look-harness.patch" | cut -c1-12) applied; unit checks: $(grep -c "^PASS" "$OUT/look-unit.log") pass, $(grep -c "^FAIL" "$OUT/look-unit.log") fail (3 Help/Settings checks fail on this older tree, expected: 22 pass, 3 fail)"
grep -q "kit.cfg.lookCloser = true" "$W/bob/app/model-lab/do-jobs.mjs" || fail "look-patch: no --look-closer in do-jobs"
# 30 Nov: --world-after (off unless a row asks for it): plain jobs record the test world before and after, for ask-checkers.py
if [ ! -f "$W/bob/app/model-lab/world-state.mjs" ]; then git -C "$W/bob" apply "$HERE/world-after.patch" >>"$OUT/look-patch.log" 2>&1 || fail world-after-patch; fi
grep -q "worldState(kit)" "$W/bob/app/model-lab/do-jobs.mjs" || fail "world-after patch: no worldState in do-jobs"
# 30 Nov (training checklist 1.5): every request is saved exactly as sent, with the server's own template output per step
# (sha256 + length; the last step's in full), so lessons are built from what the brain saw, never from a rebuilt prompt
grep -q "st.wire = wst" "$W/bob/app/model-lab/do-jobs.mjs" || git -C "$W/bob" apply "$HERE/wire-capture.patch" >>"$OUT/look-patch.log" 2>&1 || fail wire-capture-patch
grep -q "st.wire = wst" "$W/bob/app/model-lab/do-jobs.mjs" || fail "wire-capture patch: not in do-jobs"
# 30 Nov (loop-her): Qwen 3.8's template refuses a system message after the first; vLLM rows fold Bob's notes (kit-common)
kc_fold
# 30 Nov (core mix): cargo and headless Godot in the repo test world, only when LAB_LANGS names them
grep -q "LAB_LANGS" "$W/bob/app/model-lab/repo-jobs.mjs" || git -C "$W/bob" apply "$HERE/lang-harness.patch" >>"$OUT/look-patch.log" 2>&1 || fail lang-harness-patch
grep -q "export const LANGS" "$W/bob/app/model-lab/repo-jobs.mjs" || fail "lang-harness patch: not in repo-jobs"
grep -q "gdscript|refactor" "$W/bob/app/src/toolbox.js" || fail "lang-harness patch: coding words not in toolbox.js"   # Bob fix: "debug"/"fix the bug"/".gd" asks offer write_file + edit_file
say "lang patch $(sha256sum "$HERE/lang-harness.patch" | cut -c1-12) applied"
# Dec 1 (core mix 27B: the Rust set stopped at 163 of 516 on one "fetch failed", 373 jobs never started): do-jobs asks a
# dropped request again for up to about 15 minutes; a job that still lost the server is not saved, do-jobs exits 75, and
# the set loop below restarts the server and runs the set again (only the jobs not done; lost-server rows are moved aside)
grep -q "runs-net-lost.jsonl" "$W/bob/app/model-lab/do-jobs.mjs" || git -C "$W/bob" apply "$HERE/net-retry.patch" >>"$OUT/look-patch.log" 2>&1 || fail net-retry-patch
grep -q "process.exit(75)" "$W/bob/app/model-lab/do-jobs.mjs" || fail "net-retry patch: not in do-jobs"
say "net-retry patch $(sha256sum "$HERE/net-retry.patch" | cut -c1-12) applied"
# Dec 2 (cm-ink2 prefix-check: 75 of 152 steps re-read the job because the clock note before the latest message changed every
# minute): clock-pin.patch reads the time once per turn, as Bob has since Nov 22. On by default since Dec 2 (a kit bug fix: the gathers now match shipped Bob); CLOCK_PIN=0 turns it off.
grep -q "LAB_CLOCK_PIN" "$W/bob/app/src/brain-run-on.js" || git -C "$W/bob" apply "$HERE/clock-pin.patch" >>"$OUT/look-patch.log" 2>&1 || fail clock-pin-patch
export LAB_CLOCK_PIN=${CLOCK_PIN:-1}; say "clock pin: $( [ "$LAB_CLOCK_PIN" = 1 ] && echo "on (time read once per turn)" || echo off)"
# Dec 2 (cm-ink3/4 "server was lost (process alive, health ok)" ~07:50Z): Node's fetch gave up on replies whose headers took
# over 300 s (undici headersTimeout; llama-server sends none until a non-streamed answer is done). long-wait.patch asks the
# brain with node:http and no time limit. LAB_BRAIN_WAIT=fetch goes back to the old way.
grep -q "const brainFetch" "$W/bob/app/model-lab/do-jobs.mjs" || git -C "$W/bob" apply "$HERE/long-wait.patch" >>"$OUT/look-patch.log" 2>&1 || fail long-wait-patch
say "long-wait patch $(sha256sum "$HERE/long-wait.patch" | cut -c1-12) applied (no time limit on a brain's reply)"
LANGS=""
if has_set train-rust || has_set train-rustfix; then
  if ! cargo --version 2>/dev/null | grep -q "^cargo $RUST_V "; then   # exactly RUST_V, even when the image has another cargo
    if command -v rustup >/dev/null 2>&1; then rustup toolchain install "$RUST_V" --profile minimal >>"$OUT/tools.log" 2>&1 && rustup default "$RUST_V" >>"$OUT/tools.log" 2>&1
    else curl --proto '=https' -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain "$RUST_V" >>"$OUT/tools.log" 2>&1; fi
    . "$HOME/.cargo/env" 2>/dev/null; export PATH="$HOME/.cargo/bin:$PATH"
  fi
  cargo --version 2>/dev/null | grep -q "^cargo $RUST_V " || fail "cargo is not $RUST_V (see tools.log)"; LANGS=rust
fi
if has_set train-godot || has_set train-godotfix; then
  if [ -z "${LAB_GODOT:-}" ]; then
    mkdir -p "$W/godot"; [ -s "$W/godot/godot.zip" ] || curl -sSLf -o "$W/godot/godot.zip" "$GODOT_URL" >>"$OUT/tools.log" 2>&1 || fail "godot download"
    echo "$GODOT_SHA  $W/godot/godot.zip" | sha256sum -c - >>"$OUT/tools.log" 2>&1 || fail "godot sha256 does not match"
    unzip -o -q "$W/godot/godot.zip" -d "$W/godot" || fail "godot unzip"; LAB_GODOT=$(ls "$W"/godot/Godot_v*_linux.x86_64 | head -1); chmod +x "$LAB_GODOT"
  fi
  export LAB_GODOT; LANGS="${LANGS:+$LANGS,}godot"
fi
if has_set train-python || has_set train-pythonfix; then   # the test Python: its own pinned Python + pytest (uv), not the pod's
  if [ -z "${LAB_PYTHON:-}" ]; then
    command -v uv >/dev/null 2>&1 || { curl -LsSf https://astral.sh/uv/install.sh | sh >>"$OUT/tools.log" 2>&1; export PATH="$HOME/.local/bin:$PATH"; }
    [ -x "$W/pyt/bin/python" ] || { uv venv -q -p "$PY_V" "$W/pyt" >>"$OUT/tools.log" 2>&1 && uv pip install -q -p "$W/pyt/bin/python" "pytest==$PYTEST_V" >>"$OUT/tools.log" 2>&1; } || fail "python + pytest install (see tools.log)"
    LAB_PYTHON="$W/pyt/bin/python"
  fi
  "$LAB_PYTHON" -m pytest --version 2>&1 | grep -q "pytest $PYTEST_V\b" || fail "the test Python has no pytest $PYTEST_V"
  "$LAB_PYTHON" --version 2>&1 | grep -q "Python $PY_V\." || fail "the test Python is not $PY_V"
  export LAB_PYTHON; LANGS="${LANGS:+$LANGS,}python"
fi
export LAB_LANGS=$LANGS
if [ -n "$LANGS" ]; then
  python3 "$HERE/code/lang-selftest.py" ${LANGS//,/ } > "$OUT/lang-selftest.log" 2>&1 || { tail -20 "$OUT/lang-selftest.log" >> "$S"; fail "Rust/Godot/Python runner self-test (see lang-selftest.log)"; }
  say "languages in the test world: $LANGS ($(command -v cargo >/dev/null && cargo --version)${LAB_GODOT:+; godot $("$LAB_GODOT" --headless --version 2>/dev/null | tail -1)}${LAB_PYTHON:+; $("$LAB_PYTHON" --version 2>&1), $("$LAB_PYTHON" -m pytest --version 2>&1 | tail -1)}); runner self-test: $(grep -c '^PASS' "$OUT/lang-selftest.log") pass"
fi
BPY=${BPY:-}
has_set train-blender && { bpy_setup || fail "the test Blender (see bpy.log, bpy-import.log)"; say "test Blender: $BPY_V"; }
# 30 Nov: the checks read back after a repo job ran under a 60 s stop for the whole command. A coding job's hidden cases (up
# to 12, each stopped at 20 s by test/run.js as the owner set) could pass that on a busy pod, so the whole command gets 10 min.
sed -i 's/function runNode(args, cwd, { timeoutMs = 60000 } = {})/function runNode(args, cwd, { timeoutMs = 600000 } = {})/' "$W/bob/app/model-lab/repo-jobs.mjs"
grep -q "timeoutMs = 600000" "$W/bob/app/model-lab/repo-jobs.mjs" || fail "repo check stop not raised"
echo "$KIT_PATCHES" > "$W/bob/.git/kit-patches"; say "harness patches stamped $KIT_PATCHES"
LAB=$W/bob/app/model-lab; JD=$W/jobs
mkdir -p "$JD"
for mk in "mail-jobs.mjs --catalog --held --out $JD/mail.jsonl" "office-jobs.mjs --held --out $JD/office.jsonl" "repo-jobs.mjs --held --check --out $JD/repo.jsonl" "web-jobs.mjs --out $JD/web.jsonl"; do
  # shellcheck disable=SC2086
  ( cd "$LAB" && node $mk ) >>"$OUT/jobs-make.log" 2>&1 || { tail -40 "$OUT/jobs-make.log" >> "$S"; fail "job-sets (${mk%% *})"; }
done
say "held-out jobs: $(for s in mail office repo web; do echo -n "$s $(wc -l < "$JD/$s.jsonl")  "; done)"
# Dec 3: the held-out code test. CODE_EVAL_N puzzles from TACO's TEST split (no gather has ever used it), written in
# JavaScript like train-code, ids eval-code-N, scored by code-score.py (hidden cases, tests untouched, real answer). Made once
# per pod, so every arm gets the same puzzles; the list is saved to the results (code-eval.jsonl).
if [[ " $SET_HOURS" == *" code-eval="* ]]; then
  pip install -q pyarrow >>"$OUT/pip.log" 2>&1 || true
  if [ "$MOCK" = 1 ] && [ -d "${TACO_TEST_DIR:-}" ]; then [ -d "$W/taco-test/test" ] || cp -r "$TACO_TEST_DIR" "$W/taco-test"
  elif [ ! -d "$W/taco-test/test" ]; then python3 -c "import sys; from huggingface_hub import snapshot_download; snapshot_download('BAAI/TACO', repo_type='dataset', revision=sys.argv[2], allow_patterns=['test/*', 'README.md'], local_dir=sys.argv[1])" "$W/taco-test" "$TACO_REV" >>"$OUT/jobs-make.log" 2>&1 || fail "TACO test split download (see jobs-make.log)"; fi
  [ -s "$JD/code-eval.jsonl" ] || python3 "$HERE/code/make-code-jobs.py" write --split test --taco "$W/taco-test" --out "$JD/code-eval.jsonl" --n "$CODE_EVAL_N" >>"$OUT/jobs-make.log" 2>&1 || { tail -5 "$OUT/jobs-make.log" >> "$S"; fail "code test jobs (make-code-jobs.py --split test)"; }
  [ "$(grep -c . "$JD/code-eval.jsonl")" -ge $((CODE_EVAL_N * 3 / 4)) ] || fail "code test: only $(grep -c . "$JD/code-eval.jsonl") of $CODE_EVAL_N puzzles made"
  cp "$JD/code-eval.jsonl" "$OUT/"; say "code test: $(grep '^code jobs: [0-9]' "$OUT/jobs-make.log" | tail -1)"
fi
# the normal (not held-out) sets for gather rows, and the held-out files every gather run is checked against (--never)
mkdir -p "$W/never"; cp "$JD"/mail.jsonl "$JD"/office.jsonl "$JD"/repo.jsonl "$JD"/web.jsonl "$W/never/"; [ -s "$JD/code-eval.jsonl" ] && cp "$JD/code-eval.jsonl" "$W/never/"
cp "$HERE/make-variety.mjs" "$LAB/" || fail "make-variety.mjs missing"
for mk in "mail-jobs.mjs --catalog --out $JD/train-mail.jsonl" "office-jobs.mjs --out $JD/train-office.jsonl" "repo-jobs.mjs --check --out $JD/train-repo.jsonl" "make-variety.mjs --seeds $VAR_SEEDS --out $JD/train-mail-var.jsonl"; do
  # shellcheck disable=SC2086
  ( cd "$LAB" && node $mk ) >>"$OUT/jobs-make.log" 2>&1 || fail "normal job sets (${mk%% *})"
done
python3 - "$JD" <<'PY' || fail "a normal job is also a held-out job"
import json, sys, re
n = lambda t: re.sub(r'\s+', ' ', str(t or '')).strip().lower()
held = [json.loads(l) for s in ('mail', 'office', 'repo', 'web') for l in open(f'{sys.argv[1]}/{s}.jsonl') if l.strip()]
hid, htx = {str(j['id']) for j in held}, {n(j['text']) for j in held}
bad = [j['id'] for s in ('mail', 'office', 'repo', 'mail-var') for l in open(f'{sys.argv[1]}/train-{s}.jsonl') if l.strip() for j in [json.loads(l)] if str(j['id']) in hid or n(j['text']) in htx or j.get('held')]
if bad: sys.exit(f'overlap: {bad[:5]}')
PY
# 30 Nov (the owner: "Can't we give the questions a code scorer?"): old lesson asks run again as real jobs (fix-to-jobs.mjs on the
# Lab PC writes asks.jsonl, its saved test worlds asks-scenes.jsonl). Only asks with a code checker (checkers/*.json) go in;
# each run is judged by ask-checkers.py from the world it left. Left out when the kit has no asks.jsonl.
if [ -s "$HERE/asks.jsonl" ]; then
  python3 - "$HERE/asks.jsonl" "$HERE/checkers" "$JD/train-asks.jsonl" "$W/never" <<'PY' || fail "asks set"
import json, sys, glob, re, os
n = lambda t: re.sub(r'\s+', ' ', str(t or '')).strip().lower()
ck = {}
for f in sorted(glob.glob(os.path.join(sys.argv[2], '*.json'))): ck.update(json.load(open(f)))
held = {n(json.loads(l).get('text')) for f in glob.glob(os.path.join(sys.argv[4], '*.jsonl')) for l in open(f) if l.strip()}
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
keep = [r for r in rows if ck.get(r['id'], {}).get('kind') in ('strong', 'light') and n(r.get('text')) not in held]
open(sys.argv[3], 'w').write(''.join(json.dumps(r) + '\n' for r in keep))
print(f'asks: {len(keep)} of {len(rows)} have a code checker and are not held-out')
PY
  case " $GATHER_SETS " in *" train-asks="*) ;; *) GATHER_SETS="$GATHER_SETS train-asks=0" ;; esac
fi
# coding jobs: TACO (BAAI, Apache-2.0) train split only, picked clear of public test sets (see make-code-jobs.py)
pip install -q pyarrow >>"$OUT/pip.log" 2>&1 || true
# Dec 1 (cm-her and cm-ink made different job lists from the same TACO files: the reference check's time limits depend on
# the pod's processor and load). JOB_IDS (default: frozen-ids.txt in the kit, when there) is a frozen list from
# code/freeze-ids.py: coding sets are made from exactly its ids with no reference check, Blender keeps only its ids, and the
# pod stops before any brain if a coding list then differs from it. JOB_IDS=none makes the lists the old way.
JOB_IDS=${JOB_IDS:-$( [ -f "$HERE/frozen-ids.txt" ] && echo "$HERE/frozen-ids.txt" || echo none )}; IDS_ARG=()
if [ "$JOB_IDS" != none ]; then [ -s "$JOB_IDS" ] || fail "JOB_IDS $JOB_IDS: no such file"; IDS_ARG=(--ids "$JOB_IDS"); say "frozen job list: $JOB_IDS ($(head -1 "$JOB_IDS" | sed 's/^# //'))"; fi
# (30 Nov: fetched for any coding set, not only train-code: a Rust-, Godot- or Python-only launch made no jobs before)
if has_set train-code || has_set train-rust || has_set train-godot || has_set train-python; then
  if [ "$MOCK" = 1 ] && [ -d "${TACO_DIR:-}" ]; then [ -d "$W/taco/train" ] || cp -r "$TACO_DIR" "$W/taco"
  elif [ ! -d "$W/taco/train" ]; then python3 -c "import sys; from huggingface_hub import snapshot_download; p = snapshot_download('BAAI/TACO', repo_type='dataset', revision=sys.argv[2], allow_patterns=['train/*', 'ALL/train*', 'README.md'], local_dir=sys.argv[1]); print(p)" "$W/taco" "$TACO_REV" >>"$OUT/jobs-make.log" 2>&1 || say "TACO download failed (see jobs-make.log): no coding jobs this run"; fi
  if ! has_set train-code; then :
  elif [ -d "$W/taco" ] && python3 "$HERE/code/make-code-jobs.py" write --taco "$W/taco" --out "$JD/train-code.jsonl" --n "$CODE_N" "${IDS_ARG[@]}" >>"$OUT/jobs-make.log" 2>&1; then say "$(grep '^code jobs:' "$OUT/jobs-make.log" | tail -2 | tr '\n' ' ')"
  else say "coding jobs were not made (see jobs-make.log): train-code and train-codefix left out"; GATHER_SETS=$(echo " $GATHER_SETS " | sed -E 's/ train-code(fix)?=[0-9.]+//g; s/^ +//; s/ +$//'); fi
fi
if [ -d "$W/taco" ] && has_set train-rust; then
  python3 "$HERE/code/make-code-jobs.py" write --lang rust "${IDS_ARG[@]}" --taco "$W/taco" --out "$JD/train-rust.jsonl" --n "$RUST_N" --not-in "$JD/train-code.jsonl" >>"$OUT/jobs-make.log" 2>&1 || fail "rust jobs"
  say "rust $(grep '^code jobs:' "$OUT/jobs-make.log" | tail -1)"
fi
if [ -d "$W/taco" ] && has_set train-godot; then
  python3 "$HERE/code/make-code-jobs.py" write --lang godot "${IDS_ARG[@]}" --taco "$W/taco" --out "$JD/train-godot.jsonl" --n "$GODOT_N" --not-in "$JD/train-code.jsonl" $( [ -s "$JD/train-rust.jsonl" ] && echo "$JD/train-rust.jsonl" ) >>"$OUT/jobs-make.log" 2>&1 || fail "godot jobs"
  say "godot $(grep '^code jobs:' "$OUT/jobs-make.log" | tail -1)"
fi
if [ -d "$W/taco" ] && has_set train-python; then
  python3 "$HERE/code/make-code-jobs.py" write --lang python "${IDS_ARG[@]}" --taco "$W/taco" --out "$JD/train-python.jsonl" --n "$PYTHON_N" --not-in "$JD/train-code.jsonl" $(for x in rust godot; do [ -s "$JD/train-$x.jsonl" ] && echo "$JD/train-$x.jsonl"; done) >>"$OUT/jobs-make.log" 2>&1 || fail "python jobs"
  say "python $(grep '^code jobs:' "$OUT/jobs-make.log" | tail -1)"
fi
if has_set train-blender; then
  ( cd "$LAB" && node blender-jobs.mjs --out "$JD/blender-held.jsonl" ) >>"$OUT/jobs-make.log" 2>&1 || fail "held-out blender jobs (for the overlap check)"
  python3 "$HERE/code/make-blender-jobs.py" --out "$JD/train-blender.jsonl" --n "$BLENDER_N" --eval-out "$JD/blender-eval.jsonl" --eval-n "$BLENDER_EVAL_N" \
    --held "$JD/blender-held.jsonl" --check --python "$BPY" --bridge "$LAB/blender-bridge.py" >>"$OUT/jobs-make.log" 2>&1 || { grep 'NOT SOUND' "$OUT/jobs-make.log" | head -5 >> "$S"; fail "blender jobs not sound (see jobs-make.log)"; }
  cp "$JD/blender-held.jsonl" "$JD/blender-eval.jsonl" "$W/never/"; cp "$JD/blender-eval.jsonl" "$OUT/"
  say "$(grep '^blender jobs: every' "$OUT/jobs-make.log" | tail -1); $(grep '^blender jobs: [0-9]' "$OUT/jobs-make.log" | tail -1)"
fi
if [ "$JOB_IDS" != none ]; then
  if [ -s "$JD/train-blender.jsonl" ] && grep -q '^## train-blender' "$JOB_IDS"; then
    python3 - "$JD/train-blender.jsonl" "$JOB_IDS" <<'PY' >> "$OUT/jobs-make.log" 2>&1
import json, sys
want = set(); cur = None
for l in open(sys.argv[2]):
    l = l.strip()
    if l.startswith('## '): cur = l[3:].split()[0]
    elif l and not l.startswith('#') and cur == 'train-blender': want.add(l)
rows = [l for l in open(sys.argv[1]) if l.strip()]; keep = [l for l in rows if json.loads(l)['id'] in want]
open(sys.argv[1], 'w').writelines(keep)
print(f"blender frozen: {len(keep)} of {len(rows)} made jobs are in the frozen list; {len(want) - len(keep)} frozen job(s) not made here")
PY
    say "$(grep '^blender frozen:' "$OUT/jobs-make.log" | tail -1)"
  fi
  python3 "$HERE/code/freeze-ids.py" --check "$JD" "$JOB_IDS" > "$OUT/frozen-check.txt" 2>&1
  say "frozen job list check: $(grep -E '^train-(code|rust|godot|python|blender)' "$OUT/frozen-check.txt" | tr '\n' ';')"
  ! grep -qE '^train-(code|rust|godot|python):.*DIFFERENT' "$OUT/frozen-check.txt" || fail "a coding job list differs from JOB_IDS (see frozen-check.txt)"
fi
if [[ " $GATHER_SETS" == *" train-repovar="* ]]; then
  ( cd "$LAB" && node "$HERE/code/make-repo-var.mjs" --lab "$LAB" --out "$JD/train-repovar.jsonl" ) >>"$OUT/jobs-make.log" 2>&1 || fail "planted-bug repo jobs (make-repo-var.mjs)"
  say "$(grep '^repovar jobs:' "$OUT/jobs-make.log" | tail -1)"
fi
# Dec 1 (cm-her full run stopped here): short templated Blender asks ("get rid of all the brown things in the scene") can be
# word for word the same as one in our own blender-eval set (made by the same maker, other seeds); 11 of 1,500 here. Held-out
# jobs must never become lessons, so an overlapping job is DROPPED from its gather set (listed in held-overlap-dropped.jsonl)
# instead of stopping the pod. Over 5% of a set overlapping still stops it: that means something is wrong, not chance.
python3 - "$JD" "$OUT/held-overlap-dropped.jsonl" > "$OUT/held-overlap.txt" 2>&1 <<'PY' || { cat "$OUT/held-overlap.txt" >> "$S"; fail "too many coding/Blender jobs are also held-out jobs (see held-overlap.txt)"; }
import json, sys, re, os
jd, log = sys.argv[1], sys.argv[2]
n = lambda t: re.sub(r'\s+', ' ', str(t or '')).strip().lower()
held = [(s, json.loads(l)) for s in ('mail', 'office', 'repo', 'web', 'blender-held', 'blender-eval') if os.path.exists(f'{jd}/{s}.jsonl') for l in open(f'{jd}/{s}.jsonl') if l.strip()]
hid = {str(j['id']): (s, j['id']) for s, j in held}; htx = {n(j['text']): (s, j['id']) for s, j in held}
out, bad = open(log, 'w'), []
for s in ('code', 'repovar', 'rust', 'godot', 'python', 'blender'):
    f = f'{jd}/train-{s}.jsonl'
    if not os.path.exists(f): continue
    rows = [l for l in open(f) if l.strip()]; keep = []
    for l in rows:
        j = json.loads(l); hit = hid.get(str(j['id'])) or htx.get(n(j['text']))
        if hit: out.write(json.dumps({'set': f'train-{s}', 'id': j['id'], 'held_set': hit[0], 'held_id': hit[1], 'text': j['text']}) + '\n')
        else: keep.append(l)
    if len(rows) - len(keep): print(f'train-{s}: {len(rows) - len(keep)} of {len(rows)} jobs dropped (same id or text as a held-out job)')
    if rows and (len(rows) - len(keep)) > 0.05 * len(rows): bad.append(f'train-{s}')
    open(f, 'w').writelines(keep)
if bad: sys.exit(f'over 5% overlap in {bad}')
PY
say "held-out overlap check: $(grep -c . "$OUT/held-overlap-dropped.jsonl" 2>/dev/null || echo 0) gather jobs dropped as copies of held-out jobs (held-overlap-dropped.jsonl)$(grep ' dropped' "$OUT/held-overlap.txt" | sed 's/^/; /' | tr '\n' ' ')"
# Dec 1 (the owner: fewer jobs per topic for the 27B, more for Inkling, "we will get more diverse options"): SHARD_OF=her|ink
# gives the two brains DIFFERENT jobs from the new code-made sets. A job goes to the 27B ("her") when
# sha256("coremix-shard|<id>") falls under SHARE_HER (default 0.35), else to Inkling. Ids are stable on both pods: TACO jobs
# are named by the puzzle's TACO row (same TACO_REV), Blender jobs by their seed. The full lists stay in jobs/full-*.jsonl.
# Fix sets come from each pod's own runs, so they never overlap. Mail, office, repo, mail-var and repovar are left as they
# are (both brains already did them). Jobs a pod already ran (its canary) are still skipped there. Off when SHARD_OF is unset.
# SHARDS names every pod's part and share (they must add up to 1), e.g. "her:0.35,ink:0.65" (default) or, with a second Inkling
# pod, "her:0.35,ink:0.325,ink2:0.325". Every pod must get the SAME SHARDS line; each pod's SHARD_OF picks its own part.
SHARD_OF=${SHARD_OF:-}; SHARE_HER=${SHARE_HER:-0.35}; SHARDS=${SHARDS:-"her:$SHARE_HER,ink:$(python3 -c "print(round(1-$SHARE_HER, 6))")"}; SHARD_SETS=${SHARD_SETS:-"train-rust train-godot train-blender train-code train-python"}
if [ -n "$SHARD_OF" ]; then
  python3 - "$JD" "$SHARD_OF" "$SHARDS" $SHARD_SETS > "$OUT/shard.txt" 2>&1 <<'PY' || { cat "$OUT/shard.txt" >> "$S"; fail "job split (see shard.txt)"; }
import hashlib, json, os, shutil, sys
jd, me, spec, sets = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
parts = [(k.strip(), float(v)) for k, v in (x.split(':') for x in spec.split(',') if x.strip())]
assert abs(sum(v for _, v in parts) - 1) < 1e-6 and all(v > 0 for _, v in parts), f'SHARDS shares must be above 0 and add up to 1: {spec}'
assert me in [k for k, _ in parts], f'SHARD_OF {me} is not in SHARDS {spec}'
def side(i):
    x = int(hashlib.sha256(f'coremix-shard|{i}'.encode()).hexdigest()[:8], 16) / 2**32; acc = 0
    for k, v in parts:
        acc += v
        if x < acc: return k
    return parts[-1][0]
for st in sets:
    f, full = f'{jd}/{st}.jsonl', f'{jd}/full-{st}.jsonl'
    if not os.path.exists(f): continue
    shutil.copyfile(f, full)
    rows = [l for l in open(full) if l.strip()]
    mine = [l for l in rows if side(json.loads(l)['id']) == me]
    open(f, 'w').writelines(mine)
    print(f'{st}: {len(mine)} of {len(rows)} jobs for {me} (SHARDS {spec})')
PY
  say "job split for $SHARD_OF: $(cut -d: -f1,2 "$OUT/shard.txt" | sed 's/ jobs for.*//' | tr '\n' ';')"
  # both pods must split the SAME lists: compare these two fingerprints between the pods (same = no overlap, nothing missed)
  say "job split fingerprints: TACO files $(find "$W/taco" -name '*.parquet' -o -name '*.arrow' 2>/dev/null | sort | xargs -r cat | sha256sum | cut -c1-12), full job ids $(cat "$JD"/full-train-*.jsonl 2>/dev/null | python3 -c "import sys, json; print('\n'.join(sorted(json.loads(l)['id'] for l in sys.stdin if l.strip())))" | sha256sum | cut -c1-12)"
fi
# Dec 1: this pod's whole job lists as a frozen id file in the results, so a later pod can make the same jobs (JOB_IDS)
python3 "$HERE/code/freeze-ids.py" "$JD" > "$OUT/job-ids.txt" 2>/dev/null && say "job ids saved: job-ids.txt ($(head -1 "$OUT/job-ids.txt" | sed 's/.*: //'))"
say "normal jobs for gathering: $(for s in mail office repo mail-var $( [ -s "$JD/train-asks.jsonl" ] && echo asks ) $( [ -s "$JD/train-code.jsonl" ] && echo code ) $( [ -s "$JD/train-repovar.jsonl" ] && echo repovar ) $(for x in rust godot python blender; do [ -s "$JD/train-$x.jsonl" ] && echo $x; done); do echo -n "$s $(wc -l < "$JD/train-$s.jsonl")  "; done)(none is a held-out job, by id or text)"
( cd "$LAB" && node do-jobs.mjs --preflight --url http://127.0.0.1:9 --bob .. --jobs "$JD/repo.jsonl" --out "$W/lab-out" --want-shapes 4 ) >"$OUT/preflight.log" 2>&1 || fail "harness self-test (see preflight.log)"
say "harness self-test: $(grep -c 'PASS self-test' "$OUT/preflight.log") checks pass"
if [ -n "$SOFFICE" ] && [[ " $SET_HOURS" == *" office="* ]]; then
  # the office set's own self-test (with LibreOffice) is the one do-jobs runs before the office set: check it once, up front
  if ( cd "$LAB" && timeout 900 node jobs-selftest.mjs --bob .. --office "$SOFFICE" ) </dev/null >"$OUT/office-selftest.log" 2>&1; then
    say "office self-test with LibreOffice: pass (python $BOB_OFFICE_PYTHON)"
  else
    grep -E 'FAIL' "$OUT/office-selftest.log" | head -5 >> "$S"
    say "office self-test with LibreOffice FAILED (see office-selftest.log): the 6 office jobs that need it are left out, the other 8 run"
    SOFFICE=""; unset BOB_SOFFICE BOB_OFFICE_PYTHON
  fi
fi

step "Lamplight server"
if [ "$MOCK" = 1 ]; then
  say "MOCK: no engine build; a scripted brain answers"
elif [ "$LAMPLIGHT" = lp ]; then
  say "Lamplight ${LP_SHA:0:12} (lamplight-next + 0176-0178): building in the background; its rows wait for it"
elif [ "$LAMPLIGHT" != 1 ]; then
  say "no Lamplight build: every row is served by vLLM"
else
  if [ ! -x "$W/ll/build/bin/llama-server" ]; then
    rm -rf "$W/eng" "$W/ll"
    git init -q "$W/eng" && git -C "$W/eng" remote add origin https://github.com/MouseWurX/Bob.git &&
      git -C "$W/eng" fetch -q --depth 1 origin "$ENGINE_SHA" && git -C "$W/eng" checkout -q FETCH_HEAD || fail engine-fetch
    [ "$(git -C "$W/eng" rev-parse HEAD)" = "$ENGINE_SHA" ] || fail engine-sha
    git clone -q --depth 1 --branch "$TAG" https://github.com/ggml-org/llama.cpp.git "$W/ll" || fail llama-clone
    sed -i "s/set(BUILD_NUMBER \${COUNT})/set(BUILD_NUMBER ${TAG#b})/" "$W/ll/cmake/build-info.cmake"
    for p in "$W"/eng/app/engine/patches/*.patch; do git -C "$W/ll" apply "$p" >>"$OUT/patch.log" 2>&1 || fail "patch $(basename "$p")"; done
    say "patches applied: $(ls "$W"/eng/app/engine/patches/*.patch | wc -l)"
    CMK=(-DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF)
    if [ "$CUDA" = 1 ]; then
      ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || ARCH=86
      CMK+=(-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH); say "CUDA arch $ARCH"
    fi
    cmake -S "$W/ll" -B "$W/ll/build" "${CMK[@]}" >"$OUT/ll-cmake.log" 2>&1 && cmake --build "$W/ll/build" -j "$JOBS" --target llama-server >"$OUT/ll-build.log" 2>&1 || fail ll-build
  fi
  say "llama-server: $("$W/ll/build/bin/llama-server" --version 2>&1 | grep -i version | head -1)"
fi

# ---------- one brain ----------
start_server() { # name file flags
  local n=$1 f=$2 fl=$3
  # dry runs only: MOCK_KVU_FITS=N makes a start with a larger -c fail as a card out of memory would (llama.cpp's words)
  if [ "$MOCK" = 1 ] && [ -n "${MOCK_KVU_FITS:-}" ] && c_=$(echo " $fl " | grep -oE ' -c [0-9]+ ' | tr -dc 0-9) && [ "${c_:-0}" -gt "$MOCK_KVU_FITS" ]; then
    echo "ggml_backend_cuda_buffer_type_alloc_buffer: allocating $((c_ / 10)).00 MiB on device 0: cudaMalloc failed: out of memory" > "$OUT/$n/server.log"; SRV=""; return 1; fi
  # dry runs only: MOCK_VLLM_UTIL_FITS=U makes a vllm start under that utilization fail with vLLM 0.34.0's own KV words
  if [ "$MOCK" = 1 ] && [ -n "${MOCK_VLLM_UTIL_FITS:-}" ] && [[ "$fl" == vllm* ]] && u_=$(echo " $fl " | grep -oE -- ' --gpu-memory-utilization [0-9.]+ ' | awk '{print $2}') && awk -v a="${u_:-0}" -v b="$MOCK_VLLM_UTIL_FITS" 'BEGIN { exit !(a + 0 < b + 0) }'; then
    echo "ValueError: To serve at least one request with the model's max seq len (131072), (4.58 GiB KV cache is needed, which is larger than the available KV cache memory (3.37 GiB)." > "$OUT/$n/server.log"; SRV=""; return 1; fi
  if [ "$MOCK" = 1 ]; then MOCK_SERVE=$(kc_mock_mode "$3") python3 "$HERE/mock-server.py" $PORT "$OUT/$n/mock-requests.jsonl" >"$OUT/$n/server.log" 2>&1 & SRV=$!
  elif [[ "$fl" == vllm* ]]; then
    # vllm row: KEY=VALUE words are the server's environment, the rest vllm serve arguments; f is "repo@revision"
    local envs=() args=() w; set -f
    for w in ${fl#vllm}; do if [[ "$w" =~ ^[A-Z_][A-Z0-9_]*= ]]; then envs+=("$w"); else args+=("$w"); fi; done; set +f
    echo "vllm serve ${f%@*} --revision ${f#*@} ${args[*]}  (env: ${envs[*]:-none})" > "$OUT/$n/server-cmd.txt"
    rv=(--revision "${f#*@}"); [ "${f#*@}" = local ] && rv=()
    # shellcheck disable=SC2086
    env HF_HUB_ENABLE_HF_TRANSFER=1 "${envs[@]}" "$VLLM_BIN" serve "${f%@*}" "${rv[@]}" --host 127.0.0.1 --port $PORT "${args[@]}" $VLLM_NOJIT_ARGS >"$OUT/$n/server.log" 2>&1 & SRV=$!
    # first start downloads 54 GB and compiles: wait as long as the server is alive (no time limit), never a fixed count
    while kill -0 "$SRV" 2>/dev/null; do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && return 0; sleep 10; done; return 1
  else
    # Dec 3: KEY=VALUE words in a llama-server row are its environment too (LLAMA_LOOP_PASSES, LLAMA_LOOP_CD)
    local lenvs=() largs=() lw; set -f
    for lw in $fl; do if [[ "$lw" =~ ^[A-Z_][A-Z0-9_]*= ]]; then lenvs+=("$lw"); else largs+=("$lw"); fi; done; set +f
    echo "llama-server -m $f ${largs[*]}  (env: ${lenvs[*]:-none})" > "$OUT/$n/server-cmd.txt"
    env "${lenvs[@]}" "$W/ll/build/bin/llama-server" -m "$f" --host 127.0.0.1 --port $PORT --jinja --no-webui "${largs[@]}" >"$OUT/$n/server.log" 2>&1 & SRV=$!
  fi
  for i in $(seq 1 180); do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && return 0; kill -0 "$SRV" 2>/dev/null || return 1; sleep 5; done; return 1
}
why_failed() { # the root error of a server that stopped: the most telling error line, not the traceback's last one
  local p l
  for p in "CalledProcessError|ninja|nvcc" "OutOfMemory|out of memory" "ImportError|ModuleNotFound|not supported|No such|ValueError" "RuntimeError" "failed"; do
    l=$(grep -E "$p" "$1" 2>/dev/null | grep -vE " File \"|^\s*File |Traceback|The above exception|raise | WARNING | INFO " | head -1)
    [ -n "$l" ] && { echo "$l" | sed -E 's/^\(EngineCore[^)]*\) //; s/^ERROR [0-9-]+ [0-9:]+ \[[^]]*\] //' | cut -c1-300; return; }
  done
  echo "no error line found"
}
# Dec 3 (loopfn rental: fn@t2/fn@cd never started, "4.58 GiB KV cache is needed ... available 3.37 GiB" at 0.95):
# vLLM's check is for ONE full-length request, so fewer jobs at once never helps. A vllm row that fails it steps its
# --gpu-memory-utilization up once to VLLM_UTIL_MAX (context is never cut, the KV type never changes). Prints new flags.
VLLM_UTIL_MAX=${VLLM_UTIL_MAX:-0.98}
vllm_util_step() { # log flags
  [[ "$2" == vllm* ]] && grep -q "KV cache is needed, which is larger than the available KV cache memory" "$1" 2>/dev/null || return 1
  local u; u=$(echo " $2 " | grep -oE -- ' --gpu-memory-utilization [0-9.]+ ' | awk '{print $2}'); [ -n "$u" ] || return 1
  awk -v a="$u" -v b="$VLLM_UTIL_MAX" 'BEGIN { exit !(a + 0 < b + 0) }' || return 1
  echo " $2 " | sed -E "s/ --gpu-memory-utilization [0-9.]+ / --gpu-memory-utilization $VLLM_UTIL_MAX /; s/^ //; s/ $//"
}
speed() { # name: one long answer at a real length, thinking off
  local n=$1
  local body='{"messages":[{"role":"user","content":"Write about 400 words on how a lighthouse lens works, in plain words."}],"max_tokens":512,"ignore_eos":true,"temperature":0,"cache_prompt":false,"chat_template_kwargs":{"enable_thinking":false}}'
  echo "before: $(gpu)" > "$OUT/$n/speed.txt"
  gpu_log_start "$OUT/$n/gpu-speed.csv" 1
  local t0=$(date +%s.%N)
  curl -s -m 900 "http://127.0.0.1:$PORT/v1/chat/completions" -H 'content-type: application/json' -d "$body" > "$OUT/$n/speed.json"
  echo "wall $(python3 -c "import time; print(round(time.time() - $t0, 3))")" > "$OUT/$n/speed-wall.txt"
  gpu_log_stop
  echo "after: $(gpu)" >> "$OUT/$n/speed.txt"
  [ -s "$OUT/$n/gpu-speed.csv" ] && echo "throttle during the speed answer: $(tail -n +2 "$OUT/$n/gpu-speed.csv" | sed 's/.*throttle: //' | sort | uniq -c | sort -rn | awk '{printf "%s%s x%s", (NR>1?", ":""), $2, $1}')" >> "$OUT/$n/speed.txt"
  python3 - "$OUT/$n/speed.json" >> "$OUT/$n/speed.txt" <<'PY'
import json, sys
try: r = json.load(open(sys.argv[1]))
except Exception as e: print('speed: no reply', e); sys.exit()
t = r.get('timings', {}); u = r.get('usage', {})
if t: print(f"speed: read {t.get('prompt_per_second', 0):.1f} t/s, write {t.get('predicted_per_second', 0):.1f} t/s over {t.get('predicted_n', u.get('completion_tokens'))} tokens")
else:  # vLLM has no timings: tokens over the whole request's wall time (includes reading the short prompt)
    import os
    w = float(open(os.path.join(os.path.dirname(sys.argv[1]), 'speed-wall.txt')).read().split()[1])
    print(f"speed: write {(u.get('completion_tokens') or 0) / max(w, 1e-9):.1f} t/s over {u.get('completion_tokens')} tokens (wall time, vLLM)")
PY
}
readtest() { # name [label]: Dec 2 (the owner: "Figure out why cards are being slow"): the old speed check read a 30-token
  # prompt, so its "read" number was mostly start-up delay. This reads real-size prompts (about READ_TOKENS each, every one
  # different so no cache helps): one alone, then one per job slot at once, and reports t/s alone and together.
  local n=$1 lab=${2:-} np
  np=$(echo " $flags " | grep -oE ' -np [0-9]+ ' | awk '{print $2}'); np=${np:-${rowpar:-$PARALLEL}}
  python3 - "http://127.0.0.1:$PORT/v1/chat/completions" "$np" "${READ_LINES:-520}" > "$OUT/$n/read${lab:+-$lab}.txt" 2>&1 <<'PY'
import json, sys, time, threading, urllib.request, random
url, np, lines = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
def one(tag, out):
    text = f"[{tag} {random.random()}] " + ' '.join(f'line {i} of note {tag}: the quick brown fox jumps over the lazy dog.' for i in range(lines))
    body = json.dumps({'messages': [{'role': 'user', 'content': text + '\nReply with one word.'}], 'max_tokens': 8, 'temperature': 0,
                       'cache_prompt': False, 'chat_template_kwargs': {'enable_thinking': False}}).encode()
    t0 = time.time()
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request(url, body, {'content-type': 'application/json'}), timeout=1800))
        out.append((r.get('usage', {}).get('prompt_tokens', 0), (r.get('timings') or {}).get('prompt_per_second', 0), time.time() - t0))
    except Exception as e: out.append((0, 0, time.time() - t0)); print('read test error:', str(e)[:200])
solo = []; one('solo', solo)
many = []; t0 = time.time(); th = [threading.Thread(target=one, args=(f'job{i}', many)) for i in range(np)]
[t.start() for t in th]; [t.join() for t in th]; wall = time.time() - t0
tok = sum(x[0] for x in many)
print(f"read test alone: {solo[0][0]} tokens at {solo[0][1]:.0f} t/s ({solo[0][2]:.1f} s)")
print(f"read test: {np} jobs x {tok // max(np, 1)} tokens at once: together {tok / max(wall, 1e-9):.0f} t/s, slowest {max(x[2] for x in many):.1f} s; alone {solo[0][1]:.0f} t/s")
PY
}
kv_ab() { # name: Dec 2: the shared pool (-kvu) slowed reading as it filled (cm-ink: about 600 t/s down to 100-200 with 8 jobs).
  # Times the same read test with separate slots (-c P split over the jobs, no -kvu) and says both. KV_PICK=fast keeps the
  # faster one (separate slots cap each job at P / jobs); otherwise the shared pool stays (each job may grow to P).
  local n=$1 a b fl0="$flags" np
  np=$(echo " $flags " | grep -oE ' -np [0-9]+ ' | awk '{print $2}')
  a=$(grep -oE 'together [0-9]+' "$OUT/$n/read.txt" | awk '{print $2}'); a=${a:-0}
  cp "$OUT/$n/server.log" "$OUT/$n/server-kvab-shared.log"; stop_server
  flags=$(echo " $flags " | sed -E 's/ -kvu / /; s/^ //; s/ $//')
  if start_server "$n" "$local_file" "$flags"; then readtest "$n" separate; b=$(grep -oE 'together [0-9]+' "$OUT/$n/read-separate.txt" | awk '{print $2}'); else b=0; fi
  b=${b:-0}; cp "$OUT/$n/server.log" "$OUT/$n/server-kvab-separate.log"
  say "$n: KV A/B: shared pool ($kvu_pool, any job up to it) $a t/s together; separate slots ($((kvu_pool / ${np:-1})) a job) $b t/s together"
  if [ "${KV_PICK:-shared}" = fast ] && [ "$b" -gt $((a * 12 / 10)) ]; then say "$n: KV A/B: using separate slots (KV_PICK=fast)"; return 0; fi
  stop_server; flags=$fl0
  start_server "$n" "$local_file" "$flags" || fail "$n: the shared-pool server did not come back after the KV A/B"
  say "$n: KV A/B: keeping the shared pool"
}
tool_calls() { python3 -c "
import json,sys
n=c=0
for l in open(sys.argv[1]):
    r=json.loads(l); n+=1; c+=sum(len(s.get('calls') or []) for s in r.get('steps',[]))
print(n, c)" "$1" 2>/dev/null || echo "0 0"; }

# Nov 30: server-start canary. The first vllm row's server starts once with its own flags before any job is made to wait.
# If it dies for any reason other than memory, the pod stops here with the cause (no row is tried three times).
first_vllm=$(grep -v '^\s*#' "$MODELS" | grep -v '^\s*$' | awk -F'|' '$7 ~ /^ *vllm/' | head -1)
if [ -n "$first_vllm" ] && [ "$MOCK" != 1 ] && [ "${NO_CANARY:-0}" != 1 ]; then
  step "server-start canary"
  IFS='|' read -r cn crepo crev _ _ _ cflags _ _ <<< "$first_vllm"; cn=$(echo $cn); crepo=$(echo $crepo); crev=$(echo $crev); cflags=$(echo $cflags)
  [[ "$crepo" == /* ]] && cf="$crepo@local" || cf="$crepo@$(python3 -c "import sys; from huggingface_hub import model_info; print(model_info(sys.argv[1], revision=sys.argv[2]).sha)" "$crepo" "$crev")"
  mkdir -p "$OUT/server-canary"; t0c=$(date +%s)
  cok=0; start_server server-canary "$cf" "$cflags" && cok=1
  if [ "$cok" != 1 ] && nf=$(vllm_util_step "$OUT/server-canary/server.log" "$cflags"); then
    stop_server; cp "$OUT/server-canary/server.log" "$OUT/server-canary/server-failed-util.log"
    say "server-start canary ($cn): one 128K job does not fit the KV room; trying --gpu-memory-utilization $VLLM_UTIL_MAX (context is never cut)"
    cflags=$nf; start_server server-canary "$cf" "$cflags" && cok=1
  fi
  if [ "$cok" = 1 ]; then
    # Dec 3 (the owner: "check that it works"): the tool call must come back as a real call (parser + template right),
    # up to 3 tries with thinking off; none = the pod stops here, before any job (a serving fault, not a brain result)
    for ct in 1 2 3; do
      r=$(curl -s -m 600 "http://127.0.0.1:$PORT/v1/chat/completions" -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"What is 2+2? Use the tool."}],"tools":[{"type":"function","function":{"name":"add","parameters":{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}},"required":["a","b"]}}}],"max_tokens":2048,"chat_template_kwargs":{"enable_thinking":false}}')
      echo "$r" > "$OUT/server-canary/tool-reply-$ct.json"
      echo "$r" | python3 -c "import sys, json; m = json.load(sys.stdin)['choices'][0]['message']; sys.exit(0 if any(c['function']['name'] == 'add' for c in m.get('tool_calls') or []) else 1)" 2>/dev/null && break
      [ "$ct" = 3 ] && { stop_server; fail "server-start canary: no real tool call in 3 tries (see server-canary/tool-reply-*.json): tool parser or template fault"; }
    done
    # the template output the gather saves per step must come back from this server (vLLM: /tokenize, then /detokenize)
    tk=$(curl -s -m 120 "http://127.0.0.1:$PORT/tokenize" -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"What is 2+2? Use the tool."}],"tools":[{"type":"function","function":{"name":"add","parameters":{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}},"required":["a","b"]}}}],"add_generation_prompt":true}')
    rp=$(echo "$tk" | python3 -c "import sys, json; print(json.dumps({'tokens': json.load(sys.stdin)['tokens']}))" 2>/dev/null | curl -s -m 120 "http://127.0.0.1:$PORT/detokenize" -H 'content-type: application/json' -d @- | python3 -c "import sys, json; p = json.load(sys.stdin)['prompt']; print(len(p) if 'What is 2+2' in p and 'add' in p else 0)" 2>/dev/null)
    [ "${rp:-0}" -gt 0 ] 2>/dev/null || { stop_server; fail "server-start canary: $cn's server would not give back its template output (/tokenize: $(echo "$tk" | head -c 200)); the gather could not save what the brain saw"; }
    say "server-start canary ($cn): template output comes back ($rp characters)"
    say "server-start canary ($cn): up in $(( $(date +%s) - t0c )) s; tool call back: $(echo "$r" | python3 -c "import sys, json; m = json.load(sys.stdin)['choices'][0]['message']; print([c['function']['name'] + c['function']['arguments'] for c in m.get('tool_calls') or []] or 'none (words: ' + str(m.get('content'))[:80] + ')')" 2>&1 | head -c 300)"
    stop_server
  else
    stop_server; fail "server-start canary: $cn's server did not start: $(why_failed "$OUT/server-canary/server.log") (see server-canary/server.log)"
  fi
fi

grep -v '^\s*#' "$MODELS" | grep -v '^\s*$' > "$W/models.run"
first=1
while IFS='|' read -r -u 3 name repo rev file bytes sha flags family note; do
  name=$(echo $name); repo=$(echo $repo); rev=$(echo $rev); file=$(echo $file); bytes=$(echo $bytes); sha=$(echo $sha); flags=$(echo $flags); family=$(echo ${family:-qwen}); note=$(echo $note)
  [ -n "$ONLY" ] && [[ ",$ONLY," != *",$name,"* ]] && continue
  [ -z "$ONLY" ] && [[ "$name" == abl-* ]] && continue   # abliterated rows run only when ONLY names them (their own cap)
  if [ "$STOP_AFTER_H" != 0 ] && python3 -c "import sys; sys.exit(0 if ($(date +%s) - $T0) / 3600 >= $STOP_AFTER_H else 1)"; then
    say "$name: NOT STARTED, the pod is past STOP_AFTER_H=$STOP_AFTER_H h"; continue
  fi
  mkdir -p "$OUT/$name"; step "brain $name"
  local_file=""
  if [ "$MOCK" = 1 ]; then local_file=mock
  elif [[ "$flags" == vllm* ]]; then
    # vLLM fetches the brain itself; pin the revision to the repo's commit now and record it
    if [[ "$repo" == /* ]]; then rsha=local   # 30 Nov: a folder on the pod (the training canary's merged add-on), no lookup
      [ -f "$repo/config.json" ] || { say "$name: NO SUCH FOLDER $repo"; continue; }
    elif [ "${NO_HF_LOOKUP:-0}" = 1 ]; then rsha=$rev   # dry runs without Hugging Face
    else rsha=$(python3 -c "import sys; from huggingface_hub import model_info; print(model_info(sys.argv[1], revision=sys.argv[2]).sha)" "$repo" "$rev" 2>>"$OUT/$name/download.log") || { say "$name: NO SUCH BRAIN $repo@$rev (see $name/download.log)"; continue; }; fi
    local_file="$repo@$rsha"; echo "$repo commit $rsha" > "$OUT/$name/sha256.txt"
    # 30 Nov: the Heretic 27B's full weights are 82 GB (more than plain BF16): record what its config says it is
    [ "${NO_HF_LOOKUP:-0}" != 1 ] && [ "$rsha" != local ] && python3 -c "import sys, json; from huggingface_hub import hf_hub_download; c = json.load(open(hf_hub_download(sys.argv[1], 'config.json', revision=sys.argv[2]))); t = c.get('text_config', c); print('config: dtype', c.get('torch_dtype') or t.get('torch_dtype') or c.get('dtype'), '| quantization', c.get('quantization_config', {}).get('quant_method', 'none'), '| layers', t.get('num_hidden_layers'), '| arch', c.get('architectures'))" "$repo" "$rsha" >> "$OUT/$name/sha256.txt" 2>>"$OUT/$name/download.log"
    for w_ in $flags; do [[ "$w_" == VLLM_LOOPED_CKPT=* ]] && echo "add-on: ${w_#*=}" >> "$OUT/$name/sha256.txt"; done
    [[ "$flags" == *LoopedQwen* ]] && echo "add-on $ADAPTER_REPO commit $ADAPTER_REV, ckpt_final sha256 $ADAPTER_SHA; plugin Strata $LOOP_SHA" >> "$OUT/$name/sha256.txt"
  elif [[ "$file" == convert:gguf=*+loop ]]; then
    g_=${file#convert:gguf=}; g_=${g_%+loop}
    local_file=$(lp_gguf_file "$repo" "$rev" "$g_" 2>"$OUT/$name/download.log") || { say "$name: LAMPLIGHT FILE NOT MADE: $(tail -1 "$OUT/$name/download.log")"; continue; }
    cat "$local_file.done" > "$OUT/$name/sha256.txt"
  elif [[ "$file" == convert:*+loop ]]; then
    # Dec 3, the Lamplight arm: the file is made on this pod (lp-arm.sh) from the same base commit the vLLM rows use
    local_file=$(lp_file "$(echo "${file#convert:}" | sed 's/+loop$//')" "$rev" 2>"$OUT/$name/download.log") || { say "$name: LAMPLIGHT FILE NOT MADE: $(tail -1 "$OUT/$name/download.log")"; continue; }
    cat "$local_file.done" > "$OUT/$name/sha256.txt"; tail -n +1 "$OUT/$name/download.log" >> "$OUT/$name/sha256.txt"
    [ "${LP_SHA_FILES:-1}" = 1 ] && echo "$(sha256sum "$local_file" | cut -c1-64)  $(basename "$local_file")  $(stat -c %s "$local_file") bytes" >> "$OUT/$name/sha256.txt"
  elif [ -n "${TINY:-}" ]; then local_file=$TINY
  else
    export HF_HUB_ENABLE_HF_TRANSFER=1
    local_file=$(python3 - "$repo" "$rev" "$file" "$W/models" 2>"$OUT/$name/download.log" <<'PY'
import sys, os
from huggingface_hub import hf_hub_download, model_info
repo, rev, f, dst = sys.argv[1:]
sha = model_info(repo, revision=rev).sha
print('repo commit', sha, file=sys.stderr)
# a file name with * is matched against the repo's files at that commit: every match is fetched (split GGUFs: all
# parts), and the first in name order (part 1) is the one the server loads
if '*' in f:
    import fnmatch
    from huggingface_hub import list_repo_files
    names = sorted(n for n in list_repo_files(repo, revision=sha) if fnmatch.fnmatch(n, f))
    if not names: sys.exit(f'no file in {repo}@{sha} matches {f}')
    print('matched', ' '.join(names), file=sys.stderr)
else:
    names = [f]
paths = []
for n in names:
    p = hf_hub_download(repo, n, revision=sha, local_dir=dst)
    if p.endswith('.gguf_file'):
        q = p[:-5]; os.replace(p, q); p = q
    paths.append(p)
open(os.path.join(dst, '.last-files'), 'w').write('\n'.join(paths) + '\n')
print(paths[0])
PY
) || { say "$name: DOWNLOAD FAILED (see $name/download.log)"; continue; }
    got=$(stat -c %s "$local_file"); gsha=$(sha256sum "$local_file" | awk '{print $1}')
    echo "$gsha  $(basename "$local_file")  $got bytes  $(grep 'repo commit' "$OUT/$name/download.log")" > "$OUT/$name/sha256.txt"
    if { [ "$bytes" != 0 ] && [ "$got" != "$bytes" ]; } || { [ -n "$sha" ] && [ "$gsha" != "$sha" ]; }; then say "$name: FILE MISMATCH (got $got bytes, sha $gsha): skipped"; rm -f "$local_file"; continue; fi
  fi
  # -c AUTO (the owner Nov 28, "Fix the limitations"): 128K per slot, or the brain's trained length when shorter. When the
  # card can't hold 128K for every slot, fewer jobs run at once (never less context); only a card that can't hold one
  # 128K slot gets less, and context.txt says so
  # (KV per token from the GGUF header at the flags' KV type; an over-count for sliding-window brains, so it errs small)
  # Dec 2 (write-speed A/B, speed/speed-ab.sh): ROW_KV=f16|q8_0 swaps every llama-server row's KV type, ROW_EXTRA adds flags
  # (e.g. "--cache-reuse 256 --cache-ram 24576"); PARALLEL sets the jobs at once. They apply from the next brain start.
  if [[ "$flags" != vllm* ]]; then
    [ -n "${ROW_KV:-}" ] && flags=$(echo " $flags " | sed -E "s/ -ctk [a-z0-9_]+ / -ctk $ROW_KV /; s/ -ctv [a-z0-9_]+ / -ctv $ROW_KV /; s/^ //; s/ $//")
    [ -n "${ROW_EXTRA:-}" ] && flags="$flags $ROW_EXTRA"
    [ -n "${ROW_KV:-}${ROW_EXTRA:-}" ] && say "$name: speed settings: KV ${ROW_KV:-as the row says}, extra '${ROW_EXTRA:-}', $PARALLEL jobs at once"
  fi
  rowpar=$PARALLEL; slot=; kvu_pool=
  if [ "$KV_UNIFIED" = 1 ] && [[ " $flags " == *" -c AUTO "* ]] && [[ "$flags" != vllm* ]]; then
    # Dec 1 (cm-ink: all 3 rows failed "cudaMalloc failed: out of memory, allocating 38261.65 MiB" on an A40 at 393216):
    # the pool starts at the largest step of KVU_STEPS (up to KV_POOL) that the card's free memory holds by the GGUF
    # header's KV size, and on an out-of-memory start it steps down (the start loop below), never under 131072 (128K a
    # job). The row's own KV type (-ctk/-ctv q8_0) stays in the flags, and the start check below reads it back from the log.
    kvu_pool=$KV_POOL
    if [ "$MOCK" != 1 ]; then
      kvq=q8_0; [[ " $flags " == *" -ctk f16 "* ]] && kvq=f16
      free_mib=$(nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -d ' ')
      mbytes=$( [ -f "$W/models/.last-files" ] && xargs -r -d "\n" stat -c %s < "$W/models/.last-files" | awk "{s+=\$1} END {printf \"%.0f\n\", s}" || stat -c %s "$local_file" 2>/dev/null || echo 0)
      kvu_pool=$(python3 - "$local_file" "$kvq" "${free_mib:-0}" "$mbytes" "$KV_POOL" "$KVU_STEPS" "$W/ll/gguf-py" <<'PY' 2>>"$OUT/$name/context.txt" || echo "$KV_POOL"
import sys; sys.path.insert(0, sys.argv[7])
f, kvq, free_mib, mbytes, top = sys.argv[1], sys.argv[2], int(sys.argv[3] or 0), int(sys.argv[4] or 0), int(sys.argv[5])
steps = sorted({int(x) for x in sys.argv[6].split(',') if x.strip()} | {top}, reverse=True)
steps = [x for x in steps if 131072 <= x <= top] or [131072]
try:
    import gguf
    r = gguf.GGUFReader(f)
    def val(k, d=None):
        x = r.fields.get(k)
        if not x: return d
        return [x.parts[i][0] for i in x.data] if len(x.data) > 1 else x.parts[x.data[0]][0]
    arch = bytes(r.fields['general.architecture'].parts[-1]).decode(); layers = int(val(f'{arch}.block_count', 0) or 0)
    heads = val(f'{arch}.attention.head_count', 0); kvh = val(f'{arch}.attention.head_count_kv', heads)
    kvh = sum(int(x) for x in kvh) if isinstance(kvh, list) else int(kvh or 0) * layers
    heads = max(int(x) for x in heads) if isinstance(heads, list) else int(heads or 1)
    emb = int(val(f'{arch}.embedding_length', 0) or 0)
    kl = int(val(f'{arch}.attention.key_length', emb // max(1, heads)) or 0); vl = int(val(f'{arch}.attention.value_length', kl) or 0)
    per_tok = kvh * (kl + vl) * (1.0625 if kvq == 'q8_0' else 2.0)
except Exception as e:
    print(f'KV_UNIFIED: no KV size from the header ({e}); starting at the top step', file=sys.stderr); per_tok = 0
room = free_mib * 2**20 - mbytes - 6 * 2**30   # 6 GB for compute buffers (they grow with a unified pool) and the rest
pick = next((x for x in steps if not per_tok or x * per_tok <= room), steps[-1])
print(f'KV_UNIFIED: header KV {int(per_tok)} bytes a token ({kvq}), card free {free_mib} MiB, brain {mbytes} bytes: start at {pick} (steps {steps})', file=sys.stderr)
print(pick)
PY
)
      [[ "$kvu_pool" =~ ^[0-9]+$ ]] || kvu_pool=$KV_POOL
    fi
    flags=${flags/-c AUTO/-c $kvu_pool -kvu}; flags=$(echo " $flags " | sed -E "s/ -np [0-9]+ / -np $PARALLEL /; s/^ //; s/ $//")
    echo "KV_UNIFIED: one shared pool of $kvu_pool tokens for $PARALLEL jobs, any job up to $kvu_pool; flags: $flags" >> "$OUT/$name/context.txt"
    say "$name: shared KV pool $kvu_pool tokens for $PARALLEL jobs (-kvu)"
  elif [[ " $flags " == *" -c AUTO "* ]] && [[ "$flags" != vllm* ]]; then
    kvq=q8_0; [[ " $flags " == *" -ctk f16 "* ]] && kvq=f16
    free_mib=$(nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -d ' ')
    mbytes=$( [ -f "$W/models/.last-files" ] && xargs -r -d "\n" stat -c %s < "$W/models/.last-files" | awk "{s+=\$1} END {printf \"%.0f\n\", s}" || stat -c %s "$local_file" 2>/dev/null || echo 0)
    tc=$( [ "$MOCK" = 1 ] && echo "131072 131072 $PARALLEL 0" || python3 - "$local_file" "$W/ll/gguf-py" "${free_mib:-0}" "${mbytes:-0}" "$PARALLEL" "$kvq" 2>>"$OUT/$name/download.log" <<'PY'
import sys
sys.path.insert(0, sys.argv[2])
import gguf
r = gguf.GGUFReader(sys.argv[1]); free_mib, mbytes, par, kvq = int(float(sys.argv[3] or 0)), int(float(sys.argv[4] or 0)), int(sys.argv[5]), sys.argv[6]
def val(k, d=None):
    f = r.fields.get(k)
    if not f: return d
    v = [f.parts[i][0] for i in f.data] if len(f.data) > 1 else f.parts[f.data[0]][0]
    return v
arch = bytes(r.fields['general.architecture'].parts[-1]).decode()
train = int(val(f'{arch}.context_length', 65536))
layers = int(val(f'{arch}.block_count', 0) or 0)
heads = val(f'{arch}.attention.head_count', 0); kvh = val(f'{arch}.attention.head_count_kv', heads)
kvh = sum(int(x) for x in kvh) if isinstance(kvh, list) else int(kvh or 0) * layers
heads = max(int(x) for x in heads) if isinstance(heads, list) else int(heads or 1)
emb = int(val(f'{arch}.embedding_length', 0) or 0)
kl = int(val(f'{arch}.attention.key_length', emb // max(1, heads)) or 0); vl = int(val(f'{arch}.attention.value_length', kl) or 0)
per_tok = kvh * (kl + vl) * (1.0625 if kvq == 'q8_0' else 2.0)        # bytes per token, all layers
slot = min(131072, train); n = par
if free_mib and per_tok:
    room = free_mib * 2**20 - mbytes - 3 * 2**30                       # 3 GB for compute buffers and the rest
    n = max(1, min(par, int(room // (per_tok * slot)) if room > 0 else 1))
    if room < per_tok * slot: slot = max(16384, int(room / per_tok) // 1024 * 1024 if room > 0 else 16384)
print(train, slot, n, int(per_tok))
PY
)
    read -r tl slot rowpar ptok <<< "${tc:-131072 131072 $PARALLEL 0}"; [[ "$slot" =~ ^[0-9]+$ ]] || slot=131072; [[ "$rowpar" =~ ^[0-9]+$ ]] || rowpar=$PARALLEL
    flags=${flags/-c AUTO/-c $((slot * rowpar))}; flags=$(echo " $flags " | sed -E "s/ -np [0-9]+ / -np $rowpar /; s/^ //; s/ $//")
    [ "$rowpar" -lt "$PARALLEL" ] && say "$name: $rowpar jobs at once (not $PARALLEL), so each still gets $slot tokens of context"
    echo "trained length $tl, $slot per slot, $rowpar at once (KV $ptok bytes a token, card free ${free_mib:-?} MiB, brain ${mbytes:-?} bytes), flags: $flags" > "$OUT/$name/context.txt"
  fi
  # Nov 29 (blender v2: Inkling at 4 x 128K ran out of card memory, so all 4 of its rows were lost): when the server
  # can't start, try again with half as many jobs at once, each keeping its full context; give up only at 1
  started=0
  while :; do
    if start_server "$name" "$local_file" "$flags"; then started=1; break; fi
    stop_server
    # vllm rows: fewer jobs at once when the card can't hold every job's full 128K (context is never cut)
    # Nov 30: "KV cache" and "max_model_len" also appear in every vLLM start-up traceback, so a compile failure read as
    # "the card couldn't hold that". Only real out-of-memory messages halve the jobs at once now; anything else stops here.
    oom="CUDA out of memory|OutOfMemoryError|failed to allocate|cudaMalloc failed|No available memory for the cache blocks|larger than the (maximum number of tokens|available KV cache)|KV cache is needed, which is larger|not enough (KV cache|memory)"
    if nf=$(vllm_util_step "$OUT/$name/server.log" "$flags"); then
      cp "$OUT/$name/server.log" "$OUT/$name/server-failed-util.log"; flags=$nf
      say "$name: one 128K job does not fit the KV room; trying --gpu-memory-utilization $VLLM_UTIL_MAX (context is never cut)"; continue
    fi
    # fewer jobs at once never fixes vLLM's one-full-request check: stop trying (the row is logged as not started)
    [[ "$flags" == vllm* ]] && grep -q "KV cache is needed, which is larger than the available KV cache memory" "$OUT/$name/server.log" && break
    # Dec 1: a shared (-kvu) pool that doesn't fit steps down to the next KVU_STEPS size, never under 131072
    if [ -n "$kvu_pool" ] && grep -qiE "$oom" "$OUT/$name/server.log"; then
      nxt=$(echo "$KVU_STEPS" | tr ',' '\n' | awk -v c="$kvu_pool" '$1 + 0 >= 131072 && $1 + 0 < c' | sort -rn | head -1)
      [ -n "$nxt" ] || { say "$name: the shared KV pool does not fit even at $kvu_pool tokens (128K a job is the floor): $(grep -iE "$oom" "$OUT/$name/server.log" | head -1 | cut -c1-160)"; break; }
      cp "$OUT/$name/server.log" "$OUT/$name/server-failed-kvu$kvu_pool.log"
      say "$name: out of memory with a $kvu_pool-token shared pool ($(grep -oiE 'allocating [0-9.]+ MiB' "$OUT/$name/server.log" | head -1)); trying $nxt"
      flags=$(echo " $flags " | sed -E "s/ -c $kvu_pool / -c $nxt /; s/^ //; s/ $//"); kvu_pool=$nxt
      echo "KV_UNIFIED: stepped down to $kvu_pool after an out-of-memory start; flags: $flags" >> "$OUT/$name/context.txt"
      continue
    fi
    { [ -n "$slot" ] || [[ "$flags" == vllm* ]]; } && [ "${rowpar:-1}" -gt 1 ] && grep -qiE "CUDA out of memory|OutOfMemoryError|failed to allocate|No available memory for the cache blocks|larger than the (maximum number of tokens|available KV cache)|KV cache is needed, which is larger|not enough (KV cache|memory)" "$OUT/$name/server.log" || break
    cp "$OUT/$name/server.log" "$OUT/$name/server-failed-np$rowpar.log"
    rowpar=$((rowpar / 2)); flags=$(echo " $flags " | sed -E "s/ -c [0-9]+ / -c $((slot * rowpar)) /; s/ -np [0-9]+ / -np $rowpar /; s/ --max-num-seqs [0-9]+ / --max-num-seqs $rowpar /; s/^ //; s/ $//")
    say "$name: out of memory on the card; trying $rowpar jobs at once${slot:+, $slot tokens each} (context is never cut)"
  done
  if [ "$started" != 1 ]; then say "$name: SERVER DID NOT START: $(why_failed "$OUT/$name/server.log") (see $name/server.log)"; continue; fi
  # Dec 1: the KV type the row asked for must be the one the server made (llama.cpp logs "K (q8_0)" / "V (q8_0)")
  kvt=$(echo " $flags " | grep -oE ' -ctk [a-z0-9_]+ ' | awk '{print $2}')
  if [ "$MOCK" != 1 ] && [[ "$flags" != vllm* ]] && [ -n "$kvt" ]; then
    kvl=$(grep -E 'llama_kv_cache.*K \(' "$OUT/$name/server.log" | head -3)
    if [ -n "$kvl" ] && ! echo "$kvl" | grep -q "K ($kvt)"; then stop_server; fail "$name: asked for $kvt KV but the server made: $(echo "$kvl" | head -1 | cut -c1-200)"; fi
    say "$name: KV cache: $(echo "$kvl" | grep -oE '[0-9.]+ MiB: .*' | head -1 | cut -c1-120)"
  fi
  grep -iE 'chat format|chat template|architecture|shifting|offloaded|CUDA0 model buffer|KV buffer' "$OUT/$name/server.log" | head -20 > "$OUT/$name/server-facts.txt"
  # Dec 3, Lamplight loop rows: the server must say it runs the passes (and LoopCD) the row asked for, else the row stops
  # here (a wrong arm would score as a real result); then one real tool call is asked for, flag only (never skips)
  if [ "$MOCK" != 1 ] && [[ "$flags" != vllm* ]] && [[ " $flags " == *" LLAMA_LOOP_"* ]]; then
    wp=$(echo " $flags " | grep -oE ' LLAMA_LOOP_PASSES=[0-9]+ ' | tr -dc 0-9); wc_=$(echo " $flags " | grep -oE ' LLAMA_LOOP_CD=[0-9.]+ ' | sed 's/.*=//; s/ //g')
    ll=$(grep -E 'qwen4exp loop: core' "$OUT/$name/server.log" | head -1)
    if ! echo "$ll" | grep -q " ${wp:-x} passes now"; then stop_server; say "$name: LOOP NOT AS ASKED (want ${wp:-?} passes; log: ${ll:-no loop line}): row skipped"; continue; fi
    if [ -n "$wc_" ] && ! grep -q "LoopCD on (LLAMA_LOOP_CD=" "$OUT/$name/server.log"; then stop_server; say "$name: LOOPCD NOT ON (asked $wc_): row skipped"; continue; fi
    say "$name: $(echo "$ll" | sed 's/.*qwen4exp loop: //')$( [ -n "$wc_" ] && echo "; $(grep -o 'LoopCD on ([^)]*)' "$OUT/$name/server.log" | head -1)")"
    r=$(curl -s -m 600 "http://127.0.0.1:$PORT/v1/chat/completions" -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"What is 2+2? Use the tool."}],"tools":[{"type":"function","function":{"name":"add","parameters":{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}},"required":["a","b"]}}}],"max_tokens":2048,"chat_template_kwargs":{"enable_thinking":false}}')
    echo "$r" > "$OUT/$name/tool-canary.json"
    echo "$r" | python3 -c "import sys, json; m = json.load(sys.stdin)['choices'][0]['message']; sys.exit(0 if any(c['function']['name'] == 'add' for c in m.get('tool_calls') or []) else 1)" 2>/dev/null &&
      say "$name: tool canary: a real add call" || say "$name: FORMAT FLAG: no real tool call on the canary ask (tool-canary.json); the row runs on (flag only)"
  fi
  speed "$name"; say "$name: $(tail -1 "$OUT/$name/speed.txt")"
  if [ "$MOCK" != 1 ] && [[ "$flags" != vllm* ]]; then
    readtest "$name"; say "$name: $(tail -1 "$OUT/$name/read.txt")"
    [ "${KV_AB:-0}" = 1 ] && [[ " $flags " == *" -kvu "* ]] && kv_ab "$name"
  fi
  row_sets=$SET_HOURS; sanity=0
  if [[ "$note" == sanity* ]]; then row_sets=$SANITY_SETS; sanity=1; fi
  # a gather row's note may also say "sanity": its first set then gets the no-tool-call stop (no held-out row needed)
  gather=0; if [[ "$note" == gather* ]]; then row_sets=$GATHER_SETS; gather=1; [[ "$note" == *sanity* ]] && sanity=1; fi
  for kv in $row_sets; do
    set_=${kv%%=*}; hrs=${kv#*=}
    is_skipped "$set_" && { say "$name $set_: SKIPPED (listed in $SKIP_FILE)"; continue; }
    read -r eff look fold _ _ <<< "$(row_settings "$name" "$flags" "$note")"; extra=(--look-closer "$look"); [ "$fold" = on ] && extra+=($(kc_row_args "$flags"))
    { [ "$set_" = office ] || [ "$set_" = train-office ]; } && { [ -n "$SOFFICE" ] && extra+=(--office "$SOFFICE") || true; }
    [ "$gather" = 1 ] && extra+=(--never "$W/never")
    [ "$set_" = train-blender ] && extra+=(--blender-python "$BPY")
    { [ "$set_" = train-rust ] || [ "$set_" = train-godot ] || [ "$set_" = train-python ] || [ "$set_" = train-blender ]; } && [ ! -s "$JD/$set_.jsonl" ] && { say "$name $set_: no jobs made, left out"; continue; }
    [ "$set_" = train-asks ] && { extra+=(--world-after on); [ -s "$HERE/asks-scenes.jsonl" ] && extra+=(--scene reuse --scenes "$HERE/asks-scenes.jsonl"); }
    jf="$JD/$set_.jsonl"
    fsrc=""; case "$set_" in train-codefix) fsrc=train-code; fn=$CODEFIX_N;; train-rustfix) fsrc=train-rust; fn=$RUSTFIX_N;; train-godotfix) fsrc=train-godot; fn=$GODOTFIX_N;; train-pythonfix) fsrc=train-python; fn=$PYTHONFIX_N;; esac
    if [ -n "$fsrc" ]; then   # from every run of its code set so far (this row's and earlier rows')
      [ -s "$JD/$fsrc.jsonl" ] && ls "$OUT"/*/*-$fsrc/runs.jsonl >/dev/null 2>&1 && python3 "$HERE/code/make-code-jobs.py" fix --runs "$OUT"/*/*-$fsrc/runs.jsonl --jobs "$JD/$fsrc.jsonl" --out "$jf" --n "$fn" >>"$OUT/jobs-make.log" 2>&1
      [ -s "$jf" ] || { say "$name $set_: no fix-code jobs (no passing solution from a $fsrc run yet)"; continue; }
      say "$name $set_: $(grep '^codefix jobs:' "$OUT/jobs-make.log" | tail -1)"
    fi
    if [[ "$note" == *retry* ]]; then   # only jobs with no clean kept run yet
      python3 "$HERE/keep_runs.py" "$OUT" "$W/never" >/dev/null 2>&1
      python3 - "$jf" "$OUT/kept/kept.jsonl" "$JD/retry-$set_.jsonl" <<'PY'
import json, sys, os
done = {str(json.loads(l)['id']) for l in open(sys.argv[2]) if l.strip()} if os.path.exists(sys.argv[2]) else set()
rows = [l for l in open(sys.argv[1]) if l.strip() and str(json.loads(l)['id']) not in done]
open(sys.argv[3], 'w').write(''.join(rows))
PY
      jf="$JD/retry-$set_.jsonl"; [ -s "$jf" ] || { say "$name $set_: every job already has a clean kept run"; continue; }
    fi
    net_try=0
    while :; do
    gpu_log_start "$OUT/$name/gpu-$set_.csv" 30
    ( cd "$LAB" && exec timeout $(python3 -c "h=$hrs; print(0 if h == 0 else int(h*3600+900))") node do-jobs.mjs --url "http://127.0.0.1:$PORT" --bob .. --jobs "$jf" \
        --dir "$name-$set_" --out "$OUT/$name" --family "$family" --effort "$eff" --solo-effort --parallel "${rowpar:-$PARALLEL}" \
        --want-shapes 4 --max bob --hours "$hrs" --world-stop off --search-stop off "${extra[@]}" ) </dev/null >> "$OUT/$name/$set_-run.log" 2>&1 &
    DJ=$!; stopped=0; rf_=$OUT/$name/$name-$set_/runs.jsonl; seen_=$(grep -c . "$rf_" 2>/dev/null || true); seen_=${seen_:-0}
    while kill -0 "$DJ" 2>/dev/null; do   # the live stop: timeout passes the stop on to do-jobs
      # Dec 3 (safety.sh): every job do-jobs saved since the last look is stamped (jobs-saved.txt, $OUT.ready)
      n_=$(grep -c . "$rf_" 2>/dev/null || true); n_=${n_:-0}
      if [ "$n_" -gt "$seen_" ]; then for id_ in $(tail -n +"$((seen_ + 1))" "$rf_" | head -n "$((n_ - seen_))" | python3 -c "import sys, json; [print(json.loads(l).get('id')) for l in sys.stdin if l.strip()]" 2>/dev/null); do kc_job_saved "$OUT" "$name/$set_/$id_"; done; seen_=$n_; fi
      if [ "$stopped" = 0 ] && is_skipped "$set_"; then
        stopped=1; say "$name $set_: STOPPED mid-set (listed in $SKIP_FILE); finished runs are kept and scored"
        kill -TERM "$DJ" 2>/dev/null; ( sleep 30; kill -KILL "$DJ" 2>/dev/null ) &
      fi
      sleep "${SKIP_POLL:-20}" & wait $!
    done
    wait "$DJ" 2>/dev/null; djrc=$?
    n_=$(grep -c . "$rf_" 2>/dev/null || true); n_=${n_:-0}
    if [ "$n_" -gt "$seen_" ]; then for id_ in $(tail -n +"$((seen_ + 1))" "$rf_" | python3 -c "import sys, json; [print(json.loads(l).get('id')) for l in sys.stdin if l.strip()]" 2>/dev/null); do kc_job_saved "$OUT" "$name/$set_/$id_"; done; fi
    gpu_log_stop
    # Dec 1: exit 75 = the server was lost and the unfinished jobs were left undone. Restart the server (same file and
    # flags) and run the set again; do-jobs skips every job already in runs.jsonl. At most NET_RESTARTS times a set.
    [ "$djrc" = 75 ] && [ "$stopped" = 0 ] || break
    net_try=$((net_try + 1))
    [ "$net_try" -le "${NET_RESTARTS:-3}" ] || { say "$name $set_: the server was lost $net_try times; the set stops here, finished runs are kept and scored"; break; }
    hl=$(curl -s -m 10 "http://127.0.0.1:$PORT/health" 2>&1 | head -c 120); srv_alive=$( [ -n "$SRV" ] && kill -0 "$SRV" 2>/dev/null && echo alive || echo gone )
    say "$name $set_: the server was lost (process $srv_alive, health: ${hl:-no answer}); restart $net_try of ${NET_RESTARTS:-3}, then only the jobs not done"
    cp "$OUT/$name/server.log" "$OUT/$name/server-lost-$set_-$net_try.log" 2>/dev/null
    stop_server
    start_server "$name" "$local_file" "$flags" || { stop_server; say "$name $set_: SERVER DID NOT RESTART: $(why_failed "$OUT/$name/server.log")"; break; }
    done
    rf="$OUT/$name/$name-$set_/runs.jsonl"; read -r nr nc < <(tool_calls "$rf")
    wl=$(python3 -c "
import json, sys
n = w = r = 0; err = ''
for l in open(sys.argv[1]):
    for st in json.loads(l).get('steps') or []:
        n += 1; x = st.get('wire'); w += bool(x); r += bool(x and x.get('render_sha')); err = err or (x or {}).get('render_error', '')
print(n, w, r, (err or '-')[:150])" "$rf" 2>/dev/null || echo "0 0 0 -")
    read -r wn ww wr werr <<< "$wl"
    say "$name $set_: exact requests saved for $ww of $wn steps, template output for $wr${werr:+ (first error: $werr)}"
    # Dec 3 (loopfn dry run): the web set's "summarize this link" job opens the page itself as step 0 (no brain request, so no
    # wire). Saved requests only matter for lessons, so only gather rows stop on a gap; test rows note it and go on.
    if [ "${ww:-0}" != "${wn:-0}" ]; then [ "$gather" = 1 ] && fail "$name $set_: $(( wn - ww )) steps have no saved request (wire capture)"; say "$name $set_: $(( wn - ww )) steps with no brain request saved (harness-made steps; test row, not a lesson)"; fi
    sc=${set_#train-}; sc=${sc%-var}; [ "$set_" = code-eval ] && sc=code   # Dec 3: the code test scores like train-code
    if [ "$sc" = asks ]; then mkdir -p "$OUT/$name/$set_-score"; python3 - "$HERE/checkers" "$rf" "$OUT/$name/$set_-score/asks-score.json" "$HERE/checkers/ask-checkers.py" > "$OUT/$name/$set_-score.log" 2>&1 <<'PY'
import json, sys, glob, os, importlib.util
spec = importlib.util.spec_from_file_location('ac', sys.argv[4]); ac = importlib.util.module_from_spec(spec); spec.loader.exec_module(ac)
ck = {}
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.json'))): ck.update(json.load(open(f)))
out = [{'id': r.get('id'), **ac.judge(ck, r)} for r in (json.loads(l) for l in open(sys.argv[2]) if l.strip())]
json.dump(out, open(sys.argv[3], 'w'), indent=1)
print(f"asks: {sum(x['verdict'] == 'pass' for x in out)} of {len(out)} pass their code checker")
PY
    elif [[ " code codefix repovar rust rustfix godot godotfix python pythonfix " == *" $sc "* ]]; then
      python3 "$HERE/code/code-score.py" "$rf" "$OUT/$name/$set_-score" "$sc" > "$OUT/$name/$set_-score.log" 2>&1
    elif [ "$sc" = blender ]; then
      python3 "$HERE/code/blender_train_score.py" "$rf" "$( [ -s "$JD/full-train-blender.jsonl" ] && echo "$JD/full-train-blender.jsonl" || echo "$JD/train-blender.jsonl" )" "$OUT/$name/$set_-score" > "$OUT/$name/$set_-score.log" 2>&1
    else
    ( cd "$LAB" && node $sc-score.mjs --runs "$rf" --out "$OUT/$name/$set_-score" $( [ "$sc" = mail ] && echo --digests ) ) > "$OUT/$name/$set_-score.log" 2>&1
    fi
    tot=$(wc -l < "$jf")
    thr=$( [ -s "$OUT/$name/gpu-$set_.csv" ] && tail -n +2 "$OUT/$name/gpu-$set_.csv" | sed 's/.*throttle: //' | sort | uniq -c | sort -rn | awk '{printf "%s%s x%s", (NR>1?", ":""), $2, $1}' )
    say "$name $set_: $nr of $tot jobs run, $nc tool calls (score: $name/$set_-score.log)${thr:+; card throttle (30 s samples): $thr}"
    pack; say "$name $set_: results packed ($(cut -d' ' -f1,4 "$OUT.ready") runs; $OUT.ready)"
    [ "$nr" = 0 ] && { echo "  why (last lines of $name/$set_-run.log):"; tail -4 "$OUT/$name/$set_-run.log" | sed 's/^/    /'; } >> "$S"
    # Dec 2 (27B core mix capped mid-row and lost about 1,100 runs; Inkling rows 2-3 ran hours with no tool calls):
    # stop the run when a set's jobs made no tool call or mostly timed out.
    nto=$(grep -c 'HEADERS_TIMEOUT' "$rf" 2>/dev/null || true); nto=${nto:-0}
    if [ "${nr:-0}" -ge "${STOP_MIN_RUNS:-8}" ] && [ "${nc:-0}" = 0 ]; then stop_server; fail "ZERO TOOL CALLS: $name $set_ ran $nr jobs with no tool call (server or harness fault, not a brain result)"; fi
    if [ "${nr:-0}" -ge "${STOP_MIN_RUNS:-8}" ] && [ $((nto * 4)) -ge "$nr" ]; then stop_server; fail "TIMEOUTS: $nto of $nr runs in $name $set_ waited over 5 minutes for the brain's reply"; fi
    if [ "$sanity" = 1 ] && [ "$nr" -gt 0 ] && [ "$nc" = 0 ]; then stop_server; fail "SANITY: $name made no tool call on its first set: harness or serving fault, not a brain result"; fi
    sanity=0
  done
  ( cd "$LAB" && node tool-faults.mjs --runs "$(for s in $(for kv in $row_sets; do echo "${kv%%=*}"; done); do echo -n "$name $s=$OUT/$name/$name-$s/runs.jsonl,"; done | sed 's/,$//')" --out "$OUT/$name/tool-faults" ) > "$OUT/$name/tool-faults.log" 2>&1
  stop_server
  if [ "$MOCK" != 1 ] && [ -z "${TINY:-}" ] && [[ "$flags" != vllm* ]] && [[ "$note" == *"(last)" ]]; then   # disk: one brain at a time; kept across its rows, freed after its last
    if [ -f "$W/models/.last-files" ]; then xargs -r -d '\n' rm -f < "$W/models/.last-files"; rm -f "$W/models/.last-files"; else rm -f "$local_file"; fi
  fi
  [ "$gather" = 1 ] && say "$name: $(python3 "$HERE/keep_runs.py" "$OUT" "$W/never" 2>&1 | head -2 | tr "\n" " ") so far (rules: keep_runs.py)"
  say "$name: done at $(date -u +%H:%M) UTC; card $(gpu | head -1)"
  pack; say "$name: results packed to $OUT.zip (every row, so a capped pod still brings data home)"
done 3< "$W/models.run"
python3 "$HERE/summarize.py" "$OUT" >> "$S" 2>&1
ls "$OUT"/*/ -d 2>/dev/null | grep -q . && python3 "$HERE/keep_runs.py" "$OUT" "$W/never" >> "$S" 2>&1
[ "$MOCK" = 1 ] && kc_mock_check
pack
say "BRAIN JOBS DONE"
