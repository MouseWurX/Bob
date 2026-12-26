#!/usr/bin/env bash
# Card size test (the GPU tier sweep), pod side. Dec 20 2026 rework of Forge build 23's tier-run.sh for Bob main and
# Lamplight, with a Vulkan run on every NVIDIA card, on kit-common's safety rules.
#
# What one pod does, for each tier in TIERS (plans/tier-sweep.json), one after another, each on a fresh Bob home:
#   Bob at BOB_SHA, started headless (node src/server.js), his own hardware check and set, his own downloads (brain +
#   Lamplight engine), his own engine settings. Nothing is set by hand. Then, for each engine in ARMS:
#     vulkan: Bob's own installer puts the Vulkan engine in his engine folder (llama.cpp's Ubuntu Vulkan download with
#             Lamplight's own libggml-vulkan.so on top, no CUDA file: what an AMD or Intel PC gets) and the card runs
#             through NVIDIA's Vulkan driver;
#     cuda:   Bob's own pick for an NVIDIA card (the CUDA download with Lamplight on top).
#   Each engine run: warm-up through Bob's chat, one held-out repo tool job at Effort medium, a 32K long read, an
#   everyday turn x3 (tier/drive.mjs). The card is logged every second.
# A simulated tier (8 or 12 GB on a 24 GB card) holds the rest of the card with tier/ballast.py and puts a stand-in
# nvidia-smi (tier/nvsmi-shim.py) on Bob's PATH. Fit, pick, spill and crashes are real; the speed is the big card's.
# The processor-only tier (tcpu) hides the card from Bob and his engine and holds them to CPU_CORES cores.
#
# Safety (kit-common/safety.sh, from the kit's own checkout): CAP_USD is the only limit (no time limit on any step,
# no token caps), every output is live-packed every 90 s for the launcher's pull, any download under the floor or
# 15 minutes with no real progress stops the run, a failed check stops the run, and the pod never deletes itself.
#
# Env:
#   CAP_USD (required)  the pod's dollar cap; the launcher holds it, the pod records it
#   TIERS               tier ids from the plan, run in order (one card type per pod)
#   ARMS                engines per NVIDIA tier, in order (default vulkan,cuda: the new one first, so a failure costs
#                       minutes); the processor-only tier always runs once
#   BOB_SHA, HARNESS_SHA, NODE_V   the pinned Bob, Lab harness (do-jobs, repo-score, tool-faults) and Node
#   MOCK=1              cloud dry run: no card, no brain download (a stand-in engine and a made-up card); engines
#                       still install for real with Bob's installer (VK_REAL=1, needs GitHub)
#   FAKE_CARD           MOCK only: "name,MiB" of the made-up card ("none" = processor-only pod)
#   EXTRA=1             (default on) also run the owner's everyday brain on every NVIDIA tier of EXTRA_MIN_GB (16) GB or
#                       more, after Bob's default rows, on each engine: added as a brain of his own, Bob's own settings
#                       and fit. EXTRA_REPO, EXTRA_REV (a commit), EXTRA_FILES (comma list of <repo path>[=<saved as>],
#                       first = the file Bob is given; the
#                       other shards sit beside it), EXTRA_NAME. Downloaded once per pod, first, under the speed floor.
#   ENGINE_TAG, ENGINE_SHA256  a Lamplight release to pin in this pod's Bob in place of Bob's own pin (linux-x64 sha256)
#   TOOL_JOBS=first|all  the held-out repo jobs each engine row runs: the first one (default) or all 12
#   TOOL_RUNS=N         runs of those jobs per row (default 1); each run is scored on its own
#   JOBS_TIERS=a,b      TOOL_JOBS, TOOL_RUNS and STOCK apply only to these tiers (default: every tier); the others run
#                       the first job once, as before
#   STOCK=cuda,vulkan   (default none) after a tier's rows, the same tool jobs on stock llama.cpp (ggml-org's own Linux
#                       build of STOCK_TAG, checked by sha256), started with the settings Bob gave his own engine on
#                       that tier's row for the same backend (tier/stock-jobs.mjs)
#   GH_API_STANDIN=1    MOCK only: release look-ups answered by tier/gh-api-standin.mjs (real files, real checksums)
# Output: /workspace/tier-sweep/<tier>-<arm>/row.md + row.json, summary.txt ending "TIER SWEEP DONE" or
# "TIER SWEEP FAILED <step>", tier-sweep.md (the table). The launcher pulls $OUT.live/ and deletes on $OUT.done.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
KIT=$(cd "$HERE/../../../../.." && pwd)        # the kit's own Bob checkout (app/model-lab/forge/pod/tier -> repo root)
KC=$KIT/app/model-lab/kit-common
W=${W:-/workspace/tier-work}; OUT=${OUT:-/workspace/tier-sweep}; MOCK=${MOCK:-0}
PLAN=${PLAN:-$HERE/../../plans/tier-sweep.json}; TIERS=${TIERS:?set TIERS, e.g. TIERS=t24-ada}; ARMS=${ARMS:-vulkan,cuda}
EXTRA=${EXTRA:-1}; EXTRA_MIN_GB=${EXTRA_MIN_GB:-16}; EXTRA_REPO=${EXTRA_REPO:-ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF}; EXTRA_REV=${EXTRA_REV:-5b8788d17dd22efd7ba0b78c05ac2d02ce35a121}
# Dec 23: part 2 is the word table, kept once in the repo's ngram/ folder (split.no 1 of 2, checked from its header);
# saved beside part 1 under the name part 1's split metadata looks for. "<repo path>=<saved as>".
EXTRA_FILES=${EXTRA_FILES:-Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf,ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf=Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00002-of-00002.gguf}
EXTRA_SPARE_GB=${EXTRA_SPARE_GB:-28}   # disk kept free beside the extra brain: Bob's biggest pick (23.3 GB) + engines, Bob, Node
EXTRA_NAME=${EXTRA_NAME:-Qwen 4 35B-A3B GSQ-RCO IQ3_XXS}; EXTRA_TAG=${EXTRA_TAG:-qwen4}
TOOL_JOBS=${TOOL_JOBS:-first}; TOOL_RUNS=${TOOL_RUNS:-1}; STOCK=${STOCK:-}; JOBS_TIERS=${JOBS_TIERS:-}; STOCK_TAG=${STOCK_TAG:-b12359}
# Dec 24 2026: ggml-org's own Linux builds of b12359 (the tag Lamplight 55 is made from), checked against these
STOCK_SHA_cuda=${STOCK_SHA_cuda:-50c937bec5bbd9f74c99138034f7403283ee21f1943f2429d7b1e4c079eafc11}   # llama-b12359-bin-ubuntu-cuda-12.8-x64.tar.gz
STOCK_SHA_vulkan=${STOCK_SHA_vulkan:-19b60f00395a3f4954e46a5037695bc1d843404fc9d3124f82a612ecd8fbe9f0} # llama-b12359-bin-ubuntu-vulkan-x64.tar.gz
BOB_SHA=${BOB_SHA:-c566ce31253508825d9946d7a8785881e485c286}          # Bob main, Dec 20 (pins Lamplight 51)
HARNESS_SHA=${HARNESS_SHA:-d7b18254db6f29bd3d4ab83ff9ce60878eb63953}  # Lab harness: Qwen 4 effort (handoffs #66), Gemma 4 family (Dec 23), no hidden reply limit + ran-away stop (Dec 24)
NODE_V=${NODE_V:-v22.23.5}; BOB_PORT=${BOB_PORT:-7811}
# progress, not heartbeats: the 1-second card log and Bob's idle chatter don't count as progress for the quiet stop
export KC_STALL_IGNORE="safety.log:stray-files.txt*:*beat*:*heartbeat*:card.csv:bob.log:download-rate.log"
export KC_WORK_DIRS="$W"
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
source "$KC/safety.sh"
kc_safety_start "$OUT" || { echo "TIER SWEEP FAILED safety start" >> "$S"; exit 1; }
BOBPID=""; SAMPLER=""; BALLAST=""
stop_bob() {
  [ -n "$BOBPID" ] && { kill "$BOBPID" 2>/dev/null; sleep 3; kill -9 "$BOBPID" 2>/dev/null; }
  pkill -f "$W/home" 2>/dev/null; pkill -f llama-server 2>/dev/null; pkill -f fake-engine.py 2>/dev/null
  BOBPID=""; sleep 2
}
stop_tier() {
  stop_bob
  [ -n "$SAMPLER" ] && kill "$SAMPLER" 2>/dev/null; [ -n "$BALLAST" ] && kill "$BALLAST" 2>/dev/null
  SAMPLER=""; BALLAST=""; sleep 1
}
# a failed check stops the run (owner's rule): say where, clean up, and let kit-common pack and stop
fail() { say "TIER SWEEP FAILED $1"; stop_tier; kc_stop "FAILED CHECK: $1"; }
# stop Bob, his engine, the card log and the ballast on any exit, before kit-common's own exit trap packs and writes .done
eval "$(trap -p EXIT | sed "s/^trap -- '/trap -- 'stop_tier; /")"

# 1. Prove the result path first: this file is in the first live delta within 90 s; the launcher pulls it and checks
#    it before it lets the pod run on (the run is cheap until the first brain download).
{ echo "tier sweep upload check $(date -u +%FT%TZ)"; echo "pod ${RUNPOD_POD_ID:-unknown} cap \$${CAP_USD} tiers $TIERS arms $ARMS"; echo "kit $(git -C "$KIT" rev-parse HEAD 2>/dev/null || echo unknown) bob $BOB_SHA harness $HARNESS_SHA"; } > "$OUT/UPLOAD-CHECK.txt"
kc_live_pack; say "result path: first live delta written ($(cat "$OUT.live.sha" 2>/dev/null | cut -c1-12)); the launcher pulls $OUT.live/"
python3 "$KC/safety_check.py" "$HERE/tier-sweep-pod.sh" > "$OUT/safety-check.txt" 2>&1 || { cat "$OUT/safety-check.txt" >> "$S"; fail "kit safety check"; }

step tools
if [ "$MOCK" != 1 ]; then
  need=(); for c in git zip curl python3 xz; do command -v $c >/dev/null || need+=($c); done
  [ ${#need[@]} = 0 ] || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git zip curl python3 xz-utils >"$OUT/apt.log" 2>&1; } || fail tools
  # Dec 23: the engine's processor parts (libggml-cpu-*.so) need OpenMP's libgomp.so.1, which every desktop Linux has
  # but a bare CPU pod image may not: there the engine never started ("not running after the warm-up").
  ldconfig -p | grep -q 'libgomp\.so\.1 ' || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq libgomp1 >>"$OUT/apt.log" 2>&1; } || fail "tools (libgomp1)"
  ldconfig -p | grep -q 'libgomp\.so\.1 ' || fail "tools: no libgomp.so.1 after installing libgomp1"
fi
if [ "$(node --version 2>/dev/null)" != "$NODE_V" ]; then   # always the pinned Node (22.11 crashes in the repo jobs' boxed runs)
  if [ ! -x "$W/node-$NODE_V-linux-x64/bin/node" ]; then
    kc_download "$W/node-dl" curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" -o "$W/node-dl/node.tar.xz" || fail node
    tar -xJf "$W/node-dl/node.tar.xz" -C "$W" || fail node
  fi
  export PATH="$W/node-$NODE_V-linux-x64/bin:$PATH"
fi
NVSMI_REAL=$(command -v nvidia-smi || true)
if [ "$MOCK" = 1 ]; then
  mkdir -p "$W/fakebin"; FAKE_CARD=${FAKE_CARD:-NVIDIA RTX A5000,24564}; export FAKE_CARD FAKE_USED_FILE="$W/fake-used"; echo 0 > "$FAKE_USED_FILE"
  NVSMI_REAL=""; if [ "$FAKE_CARD" != none ]; then cp "$HERE/fake-nvsmi.py" "$W/fakebin/nvidia-smi"; chmod +x "$W/fakebin/nvidia-smi"; NVSMI_REAL="$W/fakebin/nvidia-smi"; fi
  printf '#!/bin/sh\nexec python3 %s "$@"\n' "$HERE/fake-engine.py" > "$W/fakebin/llama-server"; chmod +x "$W/fakebin/llama-server"
  export PATH="$W/fakebin:$PATH"
fi
export NVSMI_REAL
say "node $(node --version), python $(python3 --version | awk '{print $2}'), card: $([ -n "$NVSMI_REAL" ] && "$NVSMI_REAL" --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader || echo none)"
say "pod: $(nproc) vCPU, $(free -g | awk '/Mem:/{print $2}') GB RAM, disk free $(df -h "$W" | awk 'NR==2{print $4}'), rate \$${RUNPOD_COST_PER_HR:-?}/h, cap \$${CAP_USD}"

# 2. Vulkan on the real card, first (new and unproven, so a failure costs minutes): the loader, NVIDIA's Vulkan
#    driver (the host's own, mounted in the pod; an ICD file is written for it if the image lacks one), and the card
#    listed as a discrete GPU.
#    No Mesa drivers on purpose: the only Vulkan device must be the real card.
WANT_VK=0; [[ ",$ARMS," == *,vulkan,* ]] && [ "$TIERS" != tcpu ] && WANT_VK=1
if [ "$WANT_VK" = 1 ]; then
  step vulkan
  if [ "$MOCK" = 1 ]; then
    say "vulkan: MOCK, no card (the real check runs on the pod: vulkaninfo must list the card as a discrete GPU)"
  else
    # Dec 23 (the first real run failed here on every card): NVIDIA's Vulkan driver is already in the pod. The
    # container toolkit mounts libGLX_nvidia.so.0, the host driver's own, when NVIDIA_DRIVER_CAPABILITIES=all; only the
    # ICD file that names it is missing. Installing libnvidia-gl from apt can't work: its version never matches the
    # host driver exactly (595.112.07 against 595.112.13). So: the loader and the GL libraries libGLX_nvidia needs,
    # then an ICD file with that library's full path, in /etc so Bob's engine finds it too. Lamplight's own stand-in
    # kit does the same (worked on 5090 pods, Dec 21).
    { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq libvulkan1 vulkan-tools libegl1 libgl1 libglvnd0 libx11-6 libxext6 libxcb1; } >>"$OUT/apt.log" 2>&1 || fail "vulkan loader (apt)"
    if ! ls /usr/share/vulkan/icd.d/nvidia_icd.json /etc/vulkan/icd.d/nvidia_icd.json >/dev/null 2>&1; then
      GLX=$(ldconfig -p | grep -o '/[^ ]*libGLX_nvidia\.so\.0' | head -1)
      [ -n "$GLX" ] || GLX=$(ls /usr/lib/x86_64-linux-gnu/libGLX_nvidia.so.* 2>/dev/null | head -1)
      [ -n "$GLX" ] || fail "vulkan: no libGLX_nvidia in the pod (the pod needs NVIDIA_DRIVER_CAPABILITIES=all)"
      mkdir -p /etc/vulkan/icd.d
      printf '{"file_format_version":"1.0.1","ICD":{"library_path":"%s","api_version":"1.4.0"}}\n' "$GLX" > /etc/vulkan/icd.d/nvidia_icd.json
      say "vulkan: no NVIDIA ICD file in the image; wrote one for the mounted driver $GLX"
    fi
    vulkaninfo --summary > "$OUT/vulkaninfo.log" 2>&1
    grep -q PHYSICAL_DEVICE_TYPE_DISCRETE_GPU "$OUT/vulkaninfo.log" || fail "vulkan: the card is not a Vulkan device (vulkaninfo.log; the pod needs NVIDIA_DRIVER_CAPABILITIES=all)"
    NVK=$(grep -c PHYSICAL_DEVICE_TYPE "$OUT/vulkaninfo.log")
    say "vulkan: $(awk '/deviceName/{sub(/.*= /,""); print; exit}' "$OUT/vulkaninfo.log"), driver $(awk '/driverInfo/{sub(/.*= /,""); print; exit}' "$OUT/vulkaninfo.log"), $NVK Vulkan device(s)"
    [ "$NVK" = 1 ] || say "vulkan: NOTE more than one Vulkan device; the engine uses the first, which must be the card (checked in each row)"
  fi
fi

step "Bob + harness"
getsha() { # dir sha (git fetch of one commit; a small, checked transfer)
  [ "$(git -C "$1" rev-parse HEAD 2>/dev/null)" = "$2" ] && return 0
  rm -rf "$1"; git init -q "$1" && git -C "$1" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$1" fetch -q --depth 1 origin "$2" && git -C "$1" checkout -q FETCH_HEAD && [ "$(git -C "$1" rev-parse HEAD)" = "$2" ]
}
getsha "$W/rel" "$BOB_SHA" || fail "bob ($BOB_SHA)"
# ENGINE_TAG + ENGINE_SHA256 (linux-x64): test a Lamplight release Bob's pin doesn't name yet (Dec 20: release 54). Bob's
# own installer still downloads it and checks the checksum; only the pin in this pod's copy of Bob changes, and every
# row says so.
if [ -n "${ENGINE_TAG:-}" ]; then
  [[ "${ENGINE_SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || fail "ENGINE_TAG $ENGINE_TAG needs ENGINE_SHA256 (64 hex digits)"
  node -e '
const fs = require("fs"), f = process.argv[1], j = JSON.parse(fs.readFileSync(f, "utf8")), b = j.bob.brainEngine;
const n = Number((process.argv[2].match(/^lamplight-(\d+)b/) || [])[1]); if (!n) { console.error("not a lamplight-<n>b<base> tag"); process.exit(2); }
b.tag = process.argv[2]; b["linux-x64"] = "sha256:" + process.argv[3]; j.bob.brainEngineVersion = n;
fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");' "$W/rel/app/package.json" "$ENGINE_TAG" "$ENGINE_SHA256" || fail "engine pin $ENGINE_TAG"
  say "engine: the kit pins $ENGINE_TAG in this pod's Bob (Bob $BOB_SHA pins $(git -C "$W/rel" show HEAD:app/package.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).bob.brainEngine.tag))'))"
fi
REL_V=$(node -p "require('$W/rel/app/package.json').version"); REL_E=$(node -p "const b=require('$W/rel/app/package.json').bob.brainEngine||{}; b.repo+' '+b.tag")
say "Bob $REL_V at $BOB_SHA, engine pin $REL_E"
getsha "$W/harness" "$HARNESS_SHA" || fail "harness ($HARNESS_SHA)"
LAB=$W/harness/app/model-lab; JD=$W/jobs; mkdir -p "$JD"
( cd "$LAB" && node repo-jobs.mjs --held --check --out "$JD/repo.jsonl" ) >"$OUT/jobs-make.log" 2>&1 || { tail -20 "$OUT/jobs-make.log" >> "$S"; fail "job-set (repo --held)"; }
head -1 "$JD/repo.jsonl" > "$JD/repo-first.jsonl"
case "$TOOL_JOBS" in first) TJ=$JD/repo-first.jsonl ;; all) TJ=$JD/repo.jsonl ;; *) fail "TOOL_JOBS must be first or all, not $TOOL_JOBS" ;; esac
[[ "$TOOL_RUNS" =~ ^[1-9][0-9]?$ ]] || fail "TOOL_RUNS must be 1 to 99, not $TOOL_RUNS"
say "tool jobs per row: $(wc -l < "$TJ") job(s) x $TOOL_RUNS run(s)${STOCK:+, then on stock llama.cpp $STOCK_TAG: $STOCK}${JOBS_TIERS:+, on $JOBS_TIERS only (the other tiers: the first job once)}"
jobs_here() { [ -z "$JOBS_TIERS" ] || [[ ",$JOBS_TIERS," == *",$1,"* ]]; }
say "tool job: $(node -e "console.log(JSON.parse(require('fs').readFileSync('$JD/repo-first.jsonl','utf8')).id)") (first of $(wc -l < "$JD/repo.jsonl") held-out repo jobs)"

# The driver's throttle reasons (the owner, Nov 26: "to all of our runs"): newer drivers call the field
# clocks_event_reasons.active, older ones clocks_throttle_reasons.active; whichever this driver answers is logged.
RFIELD=""
if [ -n "$NVSMI_REAL" ]; then
  for f in clocks_event_reasons.active clocks_throttle_reasons.active; do
    v=$("$NVSMI_REAL" --query-gpu=$f --format=csv,noheader 2>/dev/null | head -1); [[ "$v" =~ 0x ]] && { RFIELD=$f; break; }
  done
  say "throttle reasons field: ${RFIELD:-none answered (not logged)}"
fi
sampler() { # out.csv: the REAL card every second, free RAM, and the throttle reasons (hex mask)
  echo "time,used_mib,total_mib,temp_c,sm_mhz,mem_mhz,power_w,util_pct,ram_free_mib,throttle_mask" > "$1"
  while :; do
    g=$([ -n "$NVSMI_REAL" ] && "$NVSMI_REAL" --query-gpu=memory.used,memory.total,temperature.gpu,clocks.sm,clocks.mem,power.draw,utilization.gpu --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -d ' ' || echo ",,,,,,")
    r=$([ -n "$RFIELD" ] && "$NVSMI_REAL" --query-gpu=$RFIELD --format=csv,noheader 2>/dev/null | head -1 | tr -d ' ')
    echo "$(date -u +%H:%M:%S),$g,$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo),$r" >> "$1"; sleep 1
  done
}
start_bob() { # log file
  ( cd "$W/rel/app" && exec "${PIN[@]}" env "${BENV[@]}" PATH="$BPATH" BOB_AGENT_DIR="$W/home" BOB_CONFIG="$W/home/config.json" BOB_PORT=$BOB_PORT node src/server.js ) >> "$1" 2>&1 & BOBPID=$!
}
# Bob's own installer for his engine folder (tier/vk-engine.mjs); MOCK keeps the real files (so the backend check is
# real) but puts the stand-in in place of llama-server, as no brain can run in the cloud
vk_engine() { # vulkan|cuda log
  local pre=()   # MOCK + GH_API_STANDIN=1: the cloud may not call api.github.com, so release look-ups get a stand-in
  [ "$MOCK" = 1 ] && [ "${GH_API_STANDIN:-0}" = 1 ] && pre=(--import "$HERE/gh-api-standin.mjs")
  ( cd "$W/rel/app" && BOB_AGENT_DIR="$W/home" BOB_CONFIG="$W/home/config.json" node "${pre[@]}" "$HERE/vk-engine.mjs" --rel "$W/rel/app" --backend "$1" ) > "$2" 2>&1 || return 1
  if [ "$MOCK" = 1 ]; then
    mv "$W/home/brain-engine/llama-server" "$W/home/brain-engine/llama-server.real"
    printf '#!/bin/sh\nexec python3 %s "$@"\n' "$HERE/fake-engine.py" > "$W/home/brain-engine/llama-server"; chmod +x "$W/home/brain-engine/llama-server"
  fi
}
# one engine run through drive.mjs; a failed check (exit 2, or 3 for a crawling download) stops the whole run
# The engine's own output for each row (Bob keeps it only when a load fails): a wrapper beside Bob's llama-server
# that execs the real program under the same name (same pid, same arguments) with its output also copied to
# $W/engine-now.log. patches.mjs reads it for the new engine parts (Lamplight 0339, 0344, 0359).
log_engine() {
  local D=$W/home/brain-engine
  [ -f "$D/llama-server" ] || return 0
  [ -f "$D/llama-server.logged" ] && return 0
  mv "$D/llama-server" "$D/llama-server.logged"
  # the keys listed in $W/engine-unset (one row's stand-in, below) are taken out of the engine's environment here, after
  # Bob has set them, so Bob's own settings stay as they are and only that row's engine runs without them
  printf '#!/bin/bash\nfor k in $(cat %q 2>/dev/null); do [ -n "${!k+x}" ] && echo "STAND-IN: $k=${!k} taken out of the engine'"'"'s environment by the kit" >> %q; unset "$k"; done\nexec -a "$0" "$(dirname "$0")/llama-server.logged" "$@" > >(exec tee -a %q) 2>&1\n' "$W/engine-unset" "$W/engine-now.log" "$W/engine-now.log" > "$D/llama-server"
  chmod +x "$D/llama-server"
}
# STAND-IN, Gemma rows only (Dec 23 2026, Lamplight's ask): Lamplight 54's GUPPI turns on LLAMA_KQ_MASK_POS=1 on CUDA
# and the processor, and Gemma 4's one-chat row pruning then reads mask rows that mode doesn't build: the engine aborts
# whenever Bob starts it with -np 1 (Lamplight PR 208 / 0469 fixes it). Until a release has that fix, a row whose brain
# is Gemma (Bob's pick, read from this tier's get-ready or earlier row; the processor-only tier picks Gemma 4 E4B before
# any row has run) starts with GEMMA_STANDIN_ENV (default LLAMA_KQ_MASK_POS=0, GUPPI still on), on every engine. It is
# NOT one of Bob's defaults: the pod log, the row's notes and the table name it. GEMMA_STANDIN_ENV= (empty) turns it off.
# Brains added as your own (the Qwen 4 rows) never get it.
# Dec 24 2026: Lamplight 55 carries 0469, so this stand-in is OFF by default now; GEMMA_STANDIN_ENV=LLAMA_KQ_MASK_POS=0
# brings it back for an engine without that fix.
STANDIN_ENV=${GEMMA_STANDIN_ENV-}
# STAND-IN, Qwen 4 rows only (Dec 23 2026, step 2's A40): Bob reads Qwen 4's phrase table from the drive through a small
# window (conductor.js tableEnv: LLAMA_TABLE_DIRECT=1, 512 MiB). On Linux, Lamplight 54 then fails at the first prompt
# ("per_layer_token_embd: could not take 4 KiB of memory for the window"); Lamplight PR 215 / 0479 fixes it. Until a
# release has that fix, the Qwen 4 rows' engine starts without those keys (the wrapper above takes them out), so GUPPI
# places the table itself. NOT one of Bob's defaults: the pod log, the engine log, the row's notes and the table name
# it. TABLE_STANDIN_UNSET= (empty) turns it off.
# Dec 24 2026: Lamplight 55 carries 0479, so this stand-in is OFF by default now; TABLE_STANDIN_UNSET="LLAMA_TABLE_DIRECT
# LLAMA_TABLE_DIRECT_MIB" brings it back for an engine without that fix.
TABLE_UNSET=${TABLE_STANDIN_UNSET-}
tier_brain() { # tier: the brain Bob picked on an earlier run of this tier ('' if none yet)
  local f; for f in "$OUT/$1"-*/get-ready/row.json "$OUT/$1"-*/row.json; do
    [ -f "$f" ] || continue
    local id; id=$(node -e "const r=require('$f');if(!/^own brain/.test(r.downloads?.note||'')&&r.brain?.id)console.log(r.brain.id)" 2>/dev/null)
    [ -n "$id" ] && { echo "$id"; return 0; }
  done; echo ""
}
drive() { # tier arm label out [more drive args]
  local T=$1 ARM=$2 LBL=$3 TO=$4; shift 4
  local OLD_BENV=("${BENV[@]}") SIN=() b
  : > "$W/engine-unset"
  if [ -n "$TABLE_UNSET" ] && [[ " $* " == *" --own-brain "* ]] && [[ "$EXTRA_NAME" =~ [Qq]wen[\ _-]?4 ]]; then
    echo "$TABLE_UNSET" > "$W/engine-unset"; SIN=(--standin "without $TABLE_UNSET" --standin-why "Lamplight 54 fails at the first prompt on Linux when Qwen 4's phrase table is read through a window; fixed in Lamplight PR 215")
    say "$T $ARM: STAND-IN for this row only (not a Bob default): the engine starts without $TABLE_UNSET (Lamplight 54 Linux table window bug, fixed in PR 215)"
  fi
  if [ -n "$STANDIN_ENV" ] && [[ " $* " != *" --own-brain "* ]]; then
    b=$(tier_brain "$T"); [ -z "$b" ] && [ "$CPUT" = 1 ] && b=gemma4-e4b
    if [[ "$b" == *gemma* ]]; then
      for kv in $STANDIN_ENV; do BENV+=("$kv"); done; SIN=(--standin "$STANDIN_ENV" --standin-why "Lamplight 54 crashes on Gemma 4 with -np 1 on CUDA and the processor; fixed in Lamplight PR 208")
      say "$T $ARM: STAND-IN for this row only (not a Bob default): $STANDIN_ENV on $b (Lamplight 54 Gemma -np 1 crash, fixed in PR 208)"
    fi
  fi
  mkdir -p "$TO"; log_engine; : > "$W/engine-now.log"; sampler "$TO/card.csv" & SAMPLER=$!
  start_bob "$TO/bob.log"
  node "$HERE/drive.mjs" --bob-url "http://127.0.0.1:$BOB_PORT" --rel "$W/rel/app" --harness "$W/harness/app" --jobs "$JD/repo-first.jsonl" --tool-jobs "$(jobs_here "$T" && echo "$TJ" || echo "$JD/repo-first.jsonl")" --tool-runs "$(jobs_here "$T" && echo "$TOOL_RUNS" || echo 1)" --summary "$S" \
    --long "$HERE/long-text.md" --out "$TO" --reasons-field "$RFIELD" --tier "$T" --arm "$ARM" --label "$LBL" --data "$W/home/inn" "${DRV[@]}" "${SIN[@]}" "$@" $( [ "$MOCK" = 1 ] && echo --mock ) > "$TO/drive.out" 2>&1
  local rc=$?; BENV=("${OLD_BENV[@]}"); : > "$W/engine-unset"   # the stand-in ends with its row
  find "$W/home" -maxdepth 4 \( -name '*load-failed*.txt' -o -name 'logbook*' -o -name '*.log' \) -size -20M -exec cp {} "$TO/" \; 2>/dev/null
  stop_bob; kill "$SAMPLER" 2>/dev/null; SAMPLER=""
  cp "$W/engine-now.log" "$TO/engine.log" 2>/dev/null; say "$(node "$HERE/patches.mjs" "$TO" 2>&1 | tail -1)"
  local res; res=$(node -e "try{const r=require('$TO/row.json');console.log((r.result||'?').toUpperCase()+(r.failed_at?' at '+r.failed_at+': '+(r.why||''):''))}catch{console.log('NO ROW (drive exit $rc)')}")
  say "$(basename "$TO") ($LBL): $res"
  kc_job_saved "$OUT" "$(basename "$TO")"
  [ "$rc" = 0 ] || fail "$T $ARM: $res"
}

use_engine() { # arm tierdir: put that arm's engine in Bob's engine folder (the other one waits beside it)
  local ARM=$1 TA=$2
  [ "$ENG_ARM" = "$ARM" ] && return 0
  ENG_ARM=$ARM
  if [ "$ARM" = vulkan ]; then
    [ -d "$W/home/brain-engine" ] && { rm -rf "$W/home/brain-engine.cuda"; mv "$W/home/brain-engine" "$W/home/brain-engine.cuda"; }
    if [ -d "$W/home/brain-engine.vulkan" ]; then mv "$W/home/brain-engine.vulkan" "$W/home/brain-engine"
    else
      vk_engine vulkan "$TA/vk-engine.log" || { cat "$TA/vk-engine.log" >> "$S"; fail "$T: Bob's installer did not make a Vulkan-only engine (vk-engine.log)"; }
    fi
    say "$T: $(grep 'backend' "$TA/vk-engine.log" | tail -1)"
  elif [ "$ARM" = cuda ]; then
    if [ -d "$W/home/brain-engine.cuda" ]; then rm -rf "$W/home/brain-engine.vulkan"; mv "$W/home/brain-engine" "$W/home/brain-engine.vulkan"; mv "$W/home/brain-engine.cuda" "$W/home/brain-engine"
    elif [ "$MOCK" = 1 ]; then
      # MOCK: Bob found the stand-in on PATH, so nothing installed his NVIDIA engine; install it here with his installer
      [ -d "$W/home/brain-engine" ] && { rm -rf "$W/home/brain-engine.vulkan"; mv "$W/home/brain-engine" "$W/home/brain-engine.vulkan"; }
      vk_engine cuda "$TA/cuda-engine.log" || { cat "$TA/cuda-engine.log" >> "$S"; fail "$T: Bob's installer did not make a CUDA engine (cuda-engine.log)"; }
    fi
  fi
}

# Stock llama.cpp (Dec 24 2026, new step, so it comes before any brain download): each build fetched from ggml-org's
# release under the speed floor, checked by sha256, unpacked once.
STOCK_DIR=$W/stock
for SB in $(echo "$STOCK" | tr ',' ' '); do
  case "$SB" in cuda) SA=llama-$STOCK_TAG-bin-ubuntu-cuda-12.8-x64.tar.gz; SH=$STOCK_SHA_cuda ;; vulkan) SA=llama-$STOCK_TAG-bin-ubuntu-vulkan-x64.tar.gz; SH=$STOCK_SHA_vulkan ;; *) fail "STOCK: $SB is not cuda or vulkan" ;; esac
  step "stock llama.cpp $STOCK_TAG ($SB)"
  mkdir -p "$STOCK_DIR/$SB"
  kc_download "$STOCK_DIR" curl -fL --retry 3 -o "$STOCK_DIR/$SA" "https://github.com/ggml-org/llama.cpp/releases/download/$STOCK_TAG/$SA" >> "$OUT/stock-download.log" 2>&1 || fail "stock: download of $SA"
  [ "$(sha256sum "$STOCK_DIR/$SA" | cut -d' ' -f1)" = "$SH" ] || fail "stock: $SA is not the build checked on Dec 24 (sha256)"
  tar xzf "$STOCK_DIR/$SA" -C "$STOCK_DIR/$SB" --strip-components=1 && rm -f "$STOCK_DIR/$SA" || fail "stock: unpack $SA"
  [ -x "$STOCK_DIR/$SB/llama-server" ] || fail "stock: no llama-server in $SA"
  say "stock: $SA checked and unpacked ($(du -sh "$STOCK_DIR/$SB" | cut -f1))"
done
stock_jobs() { # tier label: the same tool jobs on each stock build, with Bob's settings from this tier's row on that backend
  local T=$1 LBL=$2 SB BR TO LIBS
  for SB in $(echo "$STOCK" | tr ',' ' '); do
    BR="$OUT/$T-$SB/row.json"; TO="$OUT/$T-stock-$SB"
    [ -f "$BR" ] || { say "$T stock $SB: no $T-$SB row to copy Bob's settings from, left out"; continue; }
    stop_bob; mkdir -p "$TO"
    # stock's CUDA build needs CUDA 12's runtime: from Bob's engine folders (Lamplight ships it), else the system's
    LIBS=$W/stock/cuda-libs; mkdir -p "$LIBS"
    find "$W/home" -maxdepth 2 \( -name 'libcudart.so.12*' -o -name 'libcublas.so.12*' -o -name 'libcublasLt.so.12*' \) -exec cp -n {} "$LIBS/" \; 2>/dev/null
    sampler "$TO/card.csv" & SAMPLER=$!
    "${PIN[@]}" env "${BENV[@]}" PATH="$BPATH" $( [ "$MOCK" = 1 ] && echo FAKE_REJECT=--moe-cache-mib ) node "$HERE/stock-jobs.mjs" --row "$BR" --stock "$STOCK_DIR/$SB" --libs "$LIBS" --arm "stock-$SB" \
      --rel "$W/rel/app" --harness "$W/harness/app" --tool-jobs "$TJ" --tool-runs "$TOOL_RUNS" --summary "$S" --out "$TO" $( [ "$MOCK" = 1 ] && echo --mock ) > "$TO/drive.out" 2>&1
    local rc=$?; kill "$SAMPLER" 2>/dev/null; SAMPLER=""; pkill -f "$STOCK_DIR" 2>/dev/null; pkill -f fake-engine.py 2>/dev/null
    local res; res=$(node -e "try{const r=require('$TO/row.json');console.log((r.result||'?').toUpperCase()+' '+(r.steps?.tool_job?.passed??'?')+'/'+(r.steps?.tool_job?.jobs??'?')+(r.why?': '+r.why:''))}catch{console.log('NO ROW (exit $rc)')}")
    say "$(basename "$TO") ($LBL, stock llama.cpp $STOCK_TAG $SB): $res"
    kc_job_saved "$OUT" "$(basename "$TO")"
    [ "$rc" = 0 ] || fail "$T stock $SB: $res"
  done
}

# The extra brain: fetched once, FIRST (new step), each file checked by its size on Hugging Face, under the speed floor.
EX_TIERS=""
if [ "$EXTRA" = 1 ]; then
  EX_TIERS=$(python3 - "$PLAN" "$TIERS" "$EXTRA_MIN_GB" <<'PY'
import json, sys
p = json.load(open(sys.argv[1])); want = sys.argv[2].split(','); mn = float(sys.argv[3])
# a real card (rented: 24 GB and up) counts by its plan size when it has one; a simulated one by its simulated size
print(' '.join(t['id'] for t in p['tiers'] if t['id'] in want and not t.get('cpu_pod') and (float(t['card_gb']) >= mn if t.get('card_gb') else bool(t.get('gpus')))))
PY
)
fi
EX_GGUF=""
if [ -n "$EX_TIERS" ]; then
  step "extra brain: $EXTRA_NAME for $EX_TIERS"
  EXD=$W/extra/$EXTRA_TAG; mkdir -p "$EXD"
  # every file is looked up first (it must exist at that commit, with its size), then the disk is checked, and only
  # then is anything downloaded: a wrong name or a full disk costs seconds
  declare -A EX_SIZE=(); EX_TOTAL=0
  for spec in $(echo "$EXTRA_FILES" | tr ',' ' '); do
    src=${spec%%=*}; as=${spec#*=}; as=$(basename "$as")
    [ "$MOCK" = 1 ] && { EX_SIZE[$as]=0; continue; }
    U="https://huggingface.co/$EXTRA_REPO/resolve/$EXTRA_REV/$src"
    WANT=$(curl -fsSI "$U" | tr -d '\r' | awk 'tolower($1)=="x-linked-size:"{print $2}' | tail -1)
    [ -n "$WANT" ] || fail "extra brain: $src is not on $EXTRA_REPO at $EXTRA_REV"
    EX_SIZE[$as]=$WANT; EX_TOTAL=$((EX_TOTAL + WANT))
  done
  if [ "$MOCK" != 1 ]; then
    FREE=$(df -B1 --output=avail "$W" | tail -1 | tr -d ' '); NEED=$((EX_TOTAL + EXTRA_SPARE_GB * 1073741824))
    [ "$FREE" -ge "$NEED" ] || fail "extra brain: the pod has $((FREE >> 30)) GB free, the extra brain needs $((EX_TOTAL >> 30)) GB plus $EXTRA_SPARE_GB GB for Bob's own"
    say "extra brain: $(( EX_TOTAL >> 30 )) GB to fetch, $((FREE >> 30)) GB free"
  fi
  for spec in $(echo "$EXTRA_FILES" | tr ',' ' '); do
    src=${spec%%=*}; as=${spec#*=}; as=$(basename "$as")
    if [ "$MOCK" = 1 ]; then # a real (empty) GGUF header, so Bob reads it as a brain the way he reads the real file
      python3 - "$EXD/$as" "$EXTRA_NAME" <<'PY'
import struct, sys
def s(x): b = x.encode(); return struct.pack('<Q', len(b)) + b
kv = [('general.architecture', 'qwen35moe'), ('general.name', sys.argv[2])]
open(sys.argv[1], 'wb').write(b'GGUF' + struct.pack('<IQQ', 3, 0, len(kv)) + b''.join(s(k) + struct.pack('<I', 8) + s(v) for k, v in kv))
PY
      continue
    fi
    U="https://huggingface.co/$EXTRA_REPO/resolve/$EXTRA_REV/$src"
    kc_download "$EXD" curl -fL --retry 3 -C - -o "$EXD/$as" "$U" >> "$OUT/extra-download.log" 2>&1 || fail "extra brain: download of $src"
    [ "$(stat -c %s "$EXD/$as")" = "${EX_SIZE[$as]}" ] || fail "extra brain: $as is $(stat -c %s "$EXD/$as") bytes, Hugging Face says ${EX_SIZE[$as]}"
  done
  REV=$(curl -fsSI "https://huggingface.co/$EXTRA_REPO/resolve/$EXTRA_REV/$(echo "$EXTRA_FILES" | cut -d, -f1 | cut -d= -f1)" | tr -d '\r' | awk 'tolower($1)=="x-repo-commit:"{print $2}' | tail -1)
  EX_GGUF="$EXD/$(basename "$(echo "$EXTRA_FILES" | cut -d, -f1 | sed 's/.*=//')")"
  say "extra brain: $EXTRA_NAME, $EXTRA_REPO ${REV:-$EXTRA_REV}, $(du -sh "$EXD" | cut -f1) ($EXTRA_FILES)"
fi

for T in $(echo "$TIERS" | tr ',' ' '); do
  read -r LABEL CARD_GB SIM CPUT < <(python3 - "$PLAN" "$T" <<'PY'
import json, sys
p = json.load(open(sys.argv[1])); t = next((x for x in p['tiers'] if x['id'] == sys.argv[2]), None)
print('MISSING 0 0 0' if not t else f"{t['label'].replace(' ', '_')} {t.get('card_gb', 0)} {1 if t.get('simulated') else 0} {1 if t.get('cpu_pod') else 0}")
PY
)
  [ "$LABEL" = MISSING ] && fail "$T is not a tier of $(basename "$PLAN")"
  LABEL=${LABEL//_/ }; TA="$OUT/$T"; rm -rf "$TA" "$W/home"; mkdir -p "$TA" "$W/home"
  step "tier $T ($LABEL)"
  cp "$W/rel/app/config.example.json" "$W/home/config.json"
  BPATH=$PATH; DRV=(); BENV=(); PIN=(); [ "$MOCK" = 1 ] && echo 0 > "$FAKE_USED_FILE"
  if [ "$SIM" = 1 ]; then
    [ -n "$NVSMI_REAL" ] || fail "$T: a simulated tier needs a card"
    SIM_MIB=$((CARD_GB * 1024)); export SIM_MIB BALLAST_FILE="$TA/ballast.json" SHIM_LOG="$TA/shim.log"
    OTHER=$("$NVSMI_REAL" --query-gpu=memory.used --format=csv,noheader,nounits | head -1 | tr -d ' ')
    if [ "$MOCK" = 1 ]; then
      REALT=${FAKE_CARD##*,}; ( sleep 100000 ) & BALLAST=$!; export FAKE_BALLAST_PID=$BALLAST
      echo "{\"pid\": $BALLAST, \"held_mib\": $((REALT - SIM_MIB)), \"sim_mib\": $SIM_MIB}" > "$BALLAST_FILE"; echo $((REALT - SIM_MIB)) > "$FAKE_USED_FILE"
    else
      OTHER_USED_MIB=$OTHER python3 "$HERE/ballast.py" "$SIM_MIB" "$BALLAST_FILE" > "$TA/ballast.log" 2>&1 & BALLAST=$!
      for i in $(seq 1 60); do [ -f "$BALLAST_FILE" ] && break; kill -0 $BALLAST 2>/dev/null || break; sleep 2; done
      [ -f "$BALLAST_FILE" ] || fail "$T: ballast did not start: $(tail -2 "$TA/ballast.log")"
    fi
    mkdir -p "$W/shim"; printf '#!/bin/sh\nexec python3 %s "$@"\n' "$HERE/nvsmi-shim.py" > "$W/shim/nvidia-smi"; chmod +x "$W/shim/nvidia-smi"
    BPATH="$W/shim:$PATH"; DRV=(--card-gb "$CARD_GB" --simulated --ballast-file "$BALLAST_FILE")
    say "$T: simulated $CARD_GB GB: $(cat "$BALLAST_FILE"); Bob's nvidia-smi says: $(PATH=$BPATH nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader,nounits)"
  fi
  TARMS=$ARMS
  if [ "$CPUT" = 1 ]; then
    TARMS=cpu
    if [ -n "$NVSMI_REAL" ]; then
      # processor only on a pod that has a card: Bob's nvidia-smi fails as on a PC without an NVIDIA card, the engine
      # gets no card (CUDA_VISIBLE_DEVICES=-1, and no Vulkan file is installed for it), Bob and the engine are held to
      # CPU_CORES cores (default 8, the plan's CPU pod). Pod RAM is still the pod's: the row records it.
      mkdir -p "$W/nocard"; printf '#!/bin/sh\necho "NVIDIA-SMI has failed (hidden for a processor-only tier)" >&2\nexit 9\n' > "$W/nocard/nvidia-smi"; chmod +x "$W/nocard/nvidia-smi"
      BPATH="$W/nocard:$PATH"; BENV=(CUDA_VISIBLE_DEVICES=-1 GGML_VK_VISIBLE_DEVICES=); DRV=(--no-card); NC=${CPU_CORES:-8}
      [ "$(nproc)" -gt "$NC" ] && command -v taskset >/dev/null && PIN=(taskset -c "0-$((NC - 1))")
      say "$T: card hidden from Bob and his engine (processor only on a GPU pod), ${PIN:+cores 0-$((NC - 1)) of }$(nproc) cores"
    fi
  fi
  FIRST=1; ENG_ARM=""
  for ARM in $(echo "$TARMS" | tr ',' ' '); do
    TO="$OUT/$T-$ARM"
    if [ "$FIRST" = 1 ]; then
      # Bob's own Get Bob ready (brain + his engine for this card) runs inside drive.mjs on the first engine run. For a
      # Vulkan first run, Bob gets ready, stops, the engine is swapped below, and the run starts again on Vulkan.
      if [ "$ARM" = vulkan ]; then
        mkdir -p "$TO"; start_bob "$TO/bob.log"
        node "$HERE/drive.mjs" --bob-url "http://127.0.0.1:$BOB_PORT" --rel "$W/rel/app" --harness "$W/harness/app" --out "$TO/get-ready" --tier "$T" --arm "$ARM" --label "$LABEL" --data "$W/home/inn" "${DRV[@]}" --ready-only $( [ "$MOCK" = 1 ] && echo --mock ) > "$TO/get-ready.out" 2>&1 \
          || { stop_bob; kc_job_saved "$OUT" "$T-ready"; fail "$T get ready: $(tail -1 "$TO/get-ready.out")"; }
        stop_bob; say "$T: Bob got ready ($(node -e "const r=require('$TO/get-ready/row.json');console.log(r.brain?.name+', set '+r.hardware?.suggestedPack)" 2>/dev/null))"
      fi
    fi
    use_engine "$ARM" "$TA"
    drive "$T" "$ARM" "$LABEL" "$TO"
    FIRST=0
  done
  if [ -n "$EX_GGUF" ] && [[ " $EX_TIERS " == *" $T "* ]]; then
    # the last arm's engine is still in place, so the extra rows go in reverse order (one engine swap fewer)
    for ARM in $(echo "$TARMS" | tr ',' ' ' | awk '{for(i=NF;i>0;i--) printf "%s ", $i}'); do
      use_engine "$ARM" "$TA"
      drive "$T" "$ARM" "$LABEL" "$OUT/$T-$ARM-$EXTRA_TAG" --own-brain "$EX_GGUF" --own-name "$EXTRA_NAME"
    done
  fi
  [ -n "$STOCK" ] && [ "$CPUT" != 1 ] && jobs_here "$T" && stock_jobs "$T" "$LABEL"
  stop_tier
  [ "$MOCK" = 1 ] || rm -rf "$W/home"   # disk: the next tier starts from an empty home and downloads again
done
node "$HERE/table.mjs" "$OUT" > "$OUT/tier-sweep.md" 2>>"$OUT/steps.log" && say "table: tier-sweep.md"
say "TIER SWEEP DONE"
