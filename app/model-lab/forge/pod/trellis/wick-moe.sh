#!/usr/bin/env bash
# WickTrim for Qwen 4 35B-A3B (MoE), Dec 4 2026. The owner: "we post our heretic wicktrim quants there. without any
# reaping" and "we share with people how to use them, if they need to patch their engine". Base: the uncensored Qwen 4
# 35B-A3B the owner picked (OpenUncensored/Qwen4-35B-A3B-Uncensored, BF16; its edit.pt pickle is never downloaded).
# What the 4B test (Dec 2-3) showed, and this keeps: WickTrim (bits by part on the masked drift, YAQA rounding) beat stock
# IQ2_XXS at the same bytes on drift (0.17 vs 0.35) and on Bob's held-out jobs (19-23 of 65 vs 1 of 25). NariQ (plain drift)
# lost to stock: dropped. Changes for a 35B MoE:
#   - no REAP: every expert is kept (wick_plan --keep-fracs 1); every expert of a tensor shares its width (GGUF: one type
#     per tensor), so the owner's "rare experts down to 1 bit" needs a split-experts engine patch first (not in this kit)
#   - one Hessian set (the masked one WickTrim uses), streamed: each group of layers gets its Hessians, is coded at 1, 2, 3
#     and 4 bits with YAQA (the ladder), and its Hessians are deleted (a layer's expert sums are ~10 GB), so disk stays small
#   - each size's file is put together from the ladder's codes by wick_plan's pick: no second coding pass
#   - sizes at the coded bytes of stock IQ2_XXS, IQ3_XXS and IQ4_XS; the rest of every file is that stock file's own
#   - no job rounds here (Bob's 65 held-out jobs run on the home PC after, at no rental cost); drift, speed and a smoke
#     answer are measured here. No heal by default (needs ~1,500 checked lessons: HEAL_LESSONS)
#   - files that pass their gate (less drift than stock, or smaller) go to the public release repo with their card
# Unproven in our lab, as we have yet to test it on this brain.
#   CANARY=1 bash wick-moe.sh   -> the first and fourth coded layers (0 and 3 on Qwen 4), few chunks, size 2 only, nothing public (~1 h)
#   bash wick-moe.sh            -> the whole brain, three sizes
#   PRELAUNCH=1 bash wick-moe.sh -> prints what will run and checks it against wick-moe-intent.txt; runs nothing
# Env: OUT, W, KEEP, HF_MODEL, SIZES ("2 3 4"), CHUNKS x CTX, NGPU, CAP_USD, RATE_USD_H, HF_TOKEN (upload), PUBLIC_REPO,
#      PRIVATE_REPO, PUBLIC (1), ENGINE_SHA (Lamplight with qwen4exp + trellis 0139). Ends with "WICK DONE" or "WICK FAILED".
set -uo pipefail
CANARY=${CANARY:-0}
OUT=${OUT:-/workspace/wickq4-results}; W=${W:-/workspace/wickq4}; KEEP=${KEEP:-/workspace/wickq4-keep}; JOBS=${JOBS:-$(nproc)}
HF_MODEL=${HF_MODEL:-OpenUncensored/Qwen4-35B-A3B-Uncensored}
# Dec 21: other MoE brains with a transformers class run here too (NVIDIA Nemotron Cascade 3: INTENT=wick-cascade-intent.txt,
# REPO_STEM, CODED experts only, TRC_TOK=0, EMB_TYPE/HEAD_TYPE q8_0 since its 2688-wide rows don't take 256-blocks)
INTENT=${INTENT:-wick-moe-intent.txt}; REPO_STEM=${REPO_STEM:-Qwen4-35B-A3B}; TRC_TOK=${TRC_TOK:-1}
if [ "$CANARY" = 1 ]; then CHUNKS=${CHUNKS:-16}; export KLD_CHUNKS=${KLD_CHUNKS:-8}; LAYERS=${LAYERS:-"[0-9]+"}; CANARY_PICK=1; N_BLENDER=${N_BLENDER:-2}; N_WEB=${N_WEB:-1}; DEV_N=${DEV_N:-3}; SIZES=${SIZES:-"3"}; PUBLIC=0
else CHUNKS=${CHUNKS:-192}; export KLD_CHUNKS=${KLD_CHUNKS:-32}; LAYERS=${LAYERS:-"[0-9]+"}; N_BLENDER=${N_BLENDER:-12}; N_WEB=${N_WEB:-6}; DEV_N=${DEV_N:-0}; SIZES=${SIZES:-"3 4"}; PUBLIC=${PUBLIC:-1}; fi   # Dec 21 (owner: "new models on HF"): files that pass go to the release repo with their card
DEV_SETS=${DEV_SETS-"mail office repo"}; TOOL_SHARE=${TOOL_SHARE:-0.5}; HEAL_CEILING=${HEAL_CEILING:-1.10}; NODE_V=${NODE_V:-v22.23.5}
CTX=${CTX:-2048}; export KLD_CTX=${KLD_CTX:-2048}; STEP_MIN=${STEP_MIN:-0}
# Dec 21: the goal jobs' dev split (from the kit, never the blind final split) joins the calibration (calib-make.sh)
export KLD_REF_ON_CARD=${KLD_REF_ON_CARD:-1}   # Dec 21: the BF16 reference fits 2x or 4x H200, so the KLD reads stay on the cards
# Dec 21 (the owner: "ultra terminal?"): UltraTerminal tasks per split in the calibration (ultra_jobs.py); 0 = none
export ULTRA_N=${ULTRA_N:-$([ "$CANARY" = 1 ] && echo 2 || echo 15)}
export GOAL_JOBS=${GOAL_JOBS:-}; export GOAL_ROUNDS=${GOAL_ROUNDS:-$([ "$CANARY" = 1 ] && echo 1 || echo 2)}
# Dec 4 (run 2 stopped at the frame: GGML_ASSERT, the n-gram table per_layer_token_embd is [128, 160M] and q4_K needs rows
# of 256): --token-embedding-type also covers that table, so it is q4_0 (blocks of 32). Other 128-wide tensors take
# llama-quantize's own fallback type; only explicit types like this one assert
# Dec 22: the word embeddings and the output head are priced and planned with the layers (parts_drift.py), inside the same total size,
# unless a kit names their types itself or plans only some of the layers' weights. PART_TYPES: what they may become
PRICE_PARTS=${PRICE_PARTS:-$([ "${QUANT:-plain}" = plain ] && [ -z "${EMB_TYPE:-}${HEAD_TYPE:-}${CODED:-}" ] && echo 1 || echo 0)}; PART_TYPES=${PART_TYPES:-"IQ4_XS Q5_K Q6_K Q8_0"}
EMB_TYPE=${EMB_TYPE:-q4_0}; HEAD_TYPE=${HEAD_TYPE:-q6_K}
CAP_USD=${CAP_USD:-$([ "$CANARY" = 1 ] && echo 15 || echo 140)}
# Dec 21 (laptop runner's checklist): the rate is the rented card's own, set by the runner from the pod it got; no default
RATE_USD_H=${RATE_USD_H:-}
# Dec 21: tiles a trellis card call aims for. 8192 ran out of card memory on Dec 7 (4B tree, A40); the canary uses the same
# size as the full run so it proves it
TILES=${TILES:-2048}
# Dec 21: the rounding widths. Sizes 3 and 4 never pick 1-bit parts in practice, so the 1-bit pass is skipped unless size 2 is asked
LADDER=${LADDER:-$(case " $SIZES " in *" 2 "*) echo "1 2 3 4";; *) echo "2 3 4";; esac)}
# Dec 21: the brain's Hugging Face commit, pinned (the runner reads it once with HfApi().model_info(HF_MODEL).sha)
HF_REV=${HF_REV:-}
# Dec 21: the release repo is named after the base as people know it (PUB_STEM), with its card from cards/ (wick_card.py
# fills in this run's numbers). It is made PRIVATE: the owner makes it public (RELEASE_VISIBILITY=public, or later on
# the Hub). Files go up when their gate says pass (less drift than stock) or smaller (smaller than stock); fail stays private
PUB_STEM=${PUB_STEM:-$([ "$REPO_STEM" = Qwen4-35B-A3B ] && echo Qwen4-35B-A3B-Uncensored || echo "$REPO_STEM")}
PUBLIC_REPO=${PUBLIC_REPO:-MouseWurX/$PUB_STEM-WickTrim-GGUF}; # Dec 21 (laptop runner): the canary writes to its own repo, so its two layers' codes never pass for the full run's
RELEASE_VISIBILITY=${RELEASE_VISIBILITY:-public}; PUBLISH_VERDICTS=${PUBLISH_VERDICTS:-"pass smaller"}
CARD=${CARD:-$([ "$REPO_STEM" = Qwen4-35B-A3B ] && echo cards/qwen4-35b-a3b-uncensored.md || echo "")}
VIDEO_URL=${VIDEO_URL:-https://www.youtube.com/watch?v=-PIdIcnToFA}; PAPER_URL=${PAPER_URL:-}   # Dec 21: the WickTrim paper on HF (owner: "so we can link to it on the model cards")
# Dec 21 (owner: "the full runs upload straight to public"; the free plan caps private storage at 100 GB, a full run
# saves ~150 GB of codes): the work repo is public too. It gets codes, cut costs (field names only), GGUFs and results,
# never calibration text or job texts. Canaries upload nothing (owner: no test files on HF): OFFPOD=0
PRIVATE_REPO=${PRIVATE_REPO:-MouseWurX/$REPO_STEM-WickTrim-work}; export WORK_VISIBILITY=${WORK_VISIBILITY:-public}
OFFPOD=${OFFPOD:-$([ "$CANARY" = 1 ] && echo 0 || echo 1)}
# every big linear of a qwen4exp layer: full attention, gated delta-net (fused qkv+gate), shared expert and the 256 experts.
# Dec 22 (owner: "Is there other parts we didn't look at before? Should we?"): that list was typed by hand, and Qwen 4's joining matrices
# were not on it, so llama-quantize squeezed them unplanned and they cost a third of the 3-bit file's drift. On plain types every weight
# in the layers is planned now. One that gets no gradient (a router, an index) stays at 8 bits, unless CODED_MUST names it: then the run
# stops. The trellis path keeps the old list. The n-gram table and the draft layer stay as the stock file has them
CODED_MUST=${CODED_MUST:-${CODED:-"attn_(q|k|v|qkv|output|gate|qkv_gate)|ssm_out|ffn_(gate|up|down)(_exps|_shexp)?"}}
CODED=${CODED:-$([ "${QUANT:-plain}" = plain ] && echo "[a-z0-9_.]+" || echo "$CODED_MUST")}
# Dec 21 (owner: "i thought we were doing wicktrim with gsq-rco now?", "that way it was more compatible", then "cancel all
# other runs, and restart them with the proposed method"): QUANT=plain (the default) is WickTrim on stock GGUF types. The
# same masked two-sided Hessians price every coded tensor at every type in PLAIN_TYPES (plain_drift.py, on files
# llama-quantize made with the same imatrix), plain_plan.py picks one type per tensor at the exact byte budget (RCO's idea,
# our drift), and llama-quantize writes the file: plain GGUF any llama.cpp engine runs, at stock speed. QUANT=trellis is the
# old trellis path (Lamplight-only files). Types that don't fit a tensor's rows are llama-quantize's own fallback, measured
# under their real name (Cascade's 2688/1856-wide experts: PLAIN_TYPES "Q2_0 MXFP4 IQ4_NL Q5_0 Q8_0")
QUANT=${QUANT:-plain}; PLAIN_TYPES=${PLAIN_TYPES:-"IQ2_XXS IQ2_S IQ3_XXS IQ3_S IQ4_XS Q5_K Q6_K Q8_0"}
MATCH="^blk\.($LAYERS)\.($CODED)\.weight\$"
BOB_SHA=${BOB_SHA:-}
ENGINE_SHA=${ENGINE_SHA:-57d81b408243b808358ccfc7cb0db289322abdc4}   # Lamplight main, Dec 21 15:50 UTC: qwen4exp, nemotron_h_moe, Muse Glimmer 1.5 (PR 141), Q2_0, MXFP4. Was 2c6e5e60
HERE=$(cd "$(dirname "$0")" && pwd)
# size M (Dec 21, Cascade on plain types): the bytes of MXFP4 experts with the rest Q8_0 (about 16.6 GB), the planner moving
# some layers down to Q2_0 and others up
stock_type() { case $1 in 2) echo IQ2_XXS;; 3) echo IQ3_XXS;; 4) echo IQ4_XS;; F) echo Q2_0E;; M) echo MXFP4E;; *) echo "SIZES: $1 is not 2, 3, 4, F or M" >&2; return 1;; esac; }
# Dec 21 (Lamplight handoff #98: a Cascade fits a 16 GB card whole, 256K of chat, with ~9.9 GB of experts): size F spends
# FIT_BYTES on the coded linears, everything else at Q8_0. Its yardstick STOCK-Q2_0E is Lamplight's own option for that
# card: experts Q2_0 (2.25 bits, blocks of 64), the rest Q8_0. WICK-F is written into it, so only the experts differ
FIT_BYTES=${FIT_BYTES:-}
case " $SIZES " in *" F "*) [[ "$FIT_BYTES" =~ ^[0-9]+$ ]] || { echo "size F needs FIT_BYTES (the coded linears' bytes)"; exit 1; };; esac
# off-pod saves: the ladder codes of each finished group of layers, each size's file and the results go to the private repo
# as they are made (sha256 beside each), and a restarted pod takes finished groups back from there instead of redoing them
save_off() { local i; [ "$OFFPOD" = 1 ] || return 0
  for i in 1 2 3 4 5; do python3 "$TP/wick_offpod.py" "$@" --repo "$PRIVATE_REPO" --visibility "$WORK_VISIBILITY" >> "$OUT/offpod.log" 2>&1 && return 0; echo "off-pod try $i failed" >> "$OUT/offpod.log"; sleep $((i * 30)); done; return 1; }
# Dec 21 (runner): a failed upload (a full repo, the Hub down) never ends the run: the files stay on the pod, the run goes
# on, and it ends "WICK DONE, UPLOADS PENDING" so the driver keeps the pod until someone copies them off
PENDING=(); miss() { PENDING+=("$1"); say "upload pending: $1 (offpod.log); the file stays on the pod"; }
rows_for() { echo "STOCK-$(stock_type "$1") WICK-$1"; }

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/$INTENT; bad=()
  [ -f "$I" ] || { echo "PRELAUNCH REFUSED: no $I"; exit 1; }
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "method: $QUANT$([ "$QUANT" = plain ] && echo " (types $PLAIN_TYPES)")"
  echo "brain: $HF_MODEL @ ${HF_REV:-unpinned}   ladder: $LADDER bits   canary: $CANARY   cap: \$$CAP_USD at \$$RATE_USD_H/h   sizes: $SIZES   Hessian text: $CHUNKS x $CTX   layers: $LAYERS"
  for s in $SIZES; do echo "  size $s: $(rows_for "$s")"; done
  echo "uploads: $PUBLISH_VERDICTS files -> $PUBLIC_REPO (PUBLIC=$PUBLIC, $RELEASE_VISIBILITY, card ${CARD:-none}), every file -> $PRIVATE_REPO ($WORK_VISIBILITY, off-pod saves $([ "$OFFPOD" = 1 ] && echo on || echo off))"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want $([ "$CANARY" = 1 ] && echo canary_cap_usd || echo cap_usd))" || bad+=("cap \$$CAP_USD is over the kit's")
  [[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("BOB_SHA is not a full commit")
  [[ "$HF_REV" =~ ^[0-9a-f]{40}$ ]] || bad+=("HF_REV (the brain's Hugging Face commit) is not pinned")
  python3 -c "import sys; float(sys.argv[1]) > 0 or sys.exit(1)" "${RATE_USD_H:-0}" 2>/dev/null || bad+=("RATE_USD_H (the rented card's \$/h) not set")
  [ "$TILES" -le 2048 ] || bad+=("TILES $TILES is over 2048 (Dec 7 out of memory)")
  [ -n "${HF_TOKEN:-}" ] || bad+=("HF_TOKEN not set (files must come home before the pod is deleted)")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
[[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "set BOB_SHA to the full MouseWurX/Bob commit with pod/trellis/wick-moe.sh"; exit 1; }
PRELAUNCH=1 bash "$0" || exit 1

mkdir -p "$OUT" "$W" "$KEEP"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "WICK FAILED $1"; exit 1; }
T0=$(date +%s); LAST=$T0
step() { local now; now=$(date +%s); echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $*" | tee -a "$OUT/steps.log"; LAST=$now; }
( while sleep 15; do nvidia-smi --query-gpu=index,temperature.gpu,clocks.sm,power.draw,utilization.gpu,memory.used,clocks_event_reasons.active --format=csv,noheader 2>/dev/null | sed "s/^/$(date -u +%H:%M:%S) /"; done >> "$W/gpu-log.csv" ) &   # Dec 21 (laptop runner): outside $OUT, or its growth hides a stall from the watchdog
GL=$!; trap 'kill $GL 2>/dev/null' EXIT

step tools
command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
if ! { ldconfig -p | grep -q libXrender.so.1 && ldconfig -p | grep -q libxkbcommon.so.0 && ldconfig -p | grep -q libGL.so.1 && command -v zip >/dev/null; }; then
  { apt-get update -q || apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends zip unzip \
      libx11-6 libxext6 libxrender1 libxfixes3 libxi6 libxxf86vm1 libxkbcommon0 libxcb1 libsm6 libice6 libgl1 libegl1 libglu1-mesa; } >>"$OUT/apt.log" 2>&1
  for l in libXrender.so.1 libxkbcommon.so.0 libGL.so.1; do grep -q "$l" <(ldconfig -p) || { tail -5 "$OUT/apt.log"; fail "apt: $l missing (apt.log)"; }; done
fi
python3 -c 'import torch; assert torch.cuda.is_available()' 2>/dev/null || fail "torch with CUDA missing (use a PyTorch CUDA devel image)"
command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
TV=$(python3 -c 'import torch; print(torch.__version__)'); echo "torch==$TV" > "$W/pip-keep.txt"
python3 -c 'import sys, torch; v = tuple(int(x) for x in torch.__version__.split("+")[0].split(".")[:2]); sys.exit(v < (2, 6) or sys.version_info < (3, 11))' ||
  fail "transformers 5.26 needs torch 2.6+ and Python 3.11+ (this image: torch $TV, $(python3 -V))"
pip install -q -c "$W/pip-keep.txt" numpy sentencepiece protobuf safetensors "transformers[kernels]==5.26.0" "jinja2>=3.1.6" "accelerate~=1.15" "huggingface-hub>=2.4,<3" hf_transfer ninja tiktoken blobfile xgrammar flash-linear-attention >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail "pip (with the image's torch $TV kept)"; }
NV=$(nvcc --version | grep -o 'release [0-9]*\.[0-9]*' | cut -d' ' -f2); TC=$(python3 -c 'import torch; print(torch.version.cuda)')
[ "${NV%%.*}" = "${TC%%.*}" ] || fail "nvcc is CUDA $NV but torch was built for CUDA $TC"
# the brain's repo is checked before the 20-minute build, so a wrong or gated name costs a minute, not the build
python3 -c "import sys; from huggingface_hub import HfApi; i = HfApi().model_info(sys.argv[1], files_metadata=False); fs = [f.rfilename for f in i.siblings]; assert any(f.endswith('.safetensors') for f in fs), 'no safetensors'; assert 'config.json' in fs, 'no config.json'; print('brain repo', sys.argv[1], i.sha)" "$HF_MODEL" >> "$S" 2>"$OUT/brain-repo.log" || { tail -3 "$OUT/brain-repo.log"; fail "brain repo $HF_MODEL (missing, gated or no full weights)"; }
python3 -c 'import torch, transformers; print("torch", torch.__version__, "cuda", torch.version.cuda, "transformers", transformers.__version__)' | tee -a "$S"
nvidia-smi --query-gpu=index,name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
NGPU=${NGPU:-$(nvidia-smi -L | wc -l)}
# Dec 21: RAM is the container's limit (cgroup), not the host's, which free shows
RAM_GB=$(python3 -c "
import os
for p in ('/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'):
    try:
        v = open(p).read().strip()
        if v != 'max' and int(v) < 1 << 60: print(int(v) >> 30); raise SystemExit
    except (OSError, ValueError): pass
print(os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') >> 30)")
say "cards: $NGPU x $(sed -n 2p "$OUT/gpu.txt"), RAM $RAM_GB GB (container limit), disk free $(df -BG --output=avail "$W" | tail -1), \$$RATE_USD_H/h"
# Dec 7: A40s are 6-8x slower at trellis coding than L40S/H100/H200; refuse rather than pay for it
grep -qi "A40" "$OUT/gpu.txt" && fail "A40 card: trellis coding needs an L40S, RTX 6000 Ada, H100 or H200"
ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
# 1 Dec (canary 4b stopped here on a kept pod: 37 GB free, but most of the rest was this test's own files from canary 4):
# the space the whole test needs counts what this test already has on disk (W, KEEP, OUT) as well as what is free
HAVE=$(du -sBG "$W" "$KEEP" "$OUT" 2>/dev/null | awk '{s += $1} END {print s + 0}'); FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)
# 2 Dec (full run 2 filled its 100 GB volume while saving Hessians): the two Hessian sets of every layer are ~38 GB each
# (float32 H_in and H_out, ~1.2 GB a layer for the 4B), on top of ~30 GB of brain, frame, files and build, so the full run
# needs 160 GB; the canary (2 layers) still needs 60
# 35B: HF BF16 (~105 GB with the n-gram table), BF16 GGUF (~105), Q8 frame (~60), three stock files (~45), the
# ladder codes (~45), three WickTrim files (~45) and one group of Hessians (~45)
NEED=$([ "$CANARY" = 1 ] && echo 450 || echo 650)
[ $((FREE + HAVE)) -ge "$NEED" ] || fail "under $NEED GB free disk ($FREE GB free + $HAVE GB this test already has; use a bigger volume)"

step "Bob tools ($BOB_SHA) + Lamplight ($ENGINE_SHA)"
d=$W/bob
if [ "$(git -C "$d" rev-parse HEAD 2>/dev/null)" != "$BOB_SHA" ]; then
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$d" fetch -q --depth 1 origin "$BOB_SHA" && git -C "$d" checkout -q FETCH_HEAD || fail "fetch Bob"
fi
if [ "$(git -C "$W/ll" rev-parse HEAD 2>/dev/null)" != "$ENGINE_SHA" ]; then
  rm -rf "$W/ll"; git init -q "$W/ll" && git -C "$W/ll" remote add origin https://github.com/MouseWurX/lamplight.git &&
    git -C "$W/ll" fetch -q --depth 1 origin "$ENGINE_SHA" && git -C "$W/ll" checkout -q FETCH_HEAD || fail "fetch Lamplight"
fi
U=$W/ll
P=$W/bob/app/model-lab/forge/pod; TP=$P/trellis

if [ "$QUANT" = trellis ]; then step "trellis kernel self-test, 1-4 bits (CUDA vs torch)"
python3 "$TP/trl_selftest.py" --bits 1,2,3,4 --out "$OUT/selftest.json" --tune "$OUT/tune.json" 2>&1 | tee -a "$S" | tail -12; [ "${PIPESTATUS[0]}" = 0 ] || fail selftest
export TRL_TUNE="$OUT/tune.json"; fi

step "Lamplight build (qwen4exp + trellis, CUDA $ARCH)"
B=$W/ll/build/bin
# Dec 21 (Qwen 4 canary 3: "0 assistant turns"): chat turn markers read as the brain's own tokens (ll_parse_special.sh)
bash "$TP/ll_parse_special.sh" "$W/ll" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "parse-special patch"
[ -f "$W/ll/build/.parse-special" ] || rm -f "$W/ll/build/bin/llama-perplexity" "$W/ll/build/bin/llama-grad-stats" "$W/ll/build/bin/x_dump"
if [ ! -x "$B/llama-perplexity" ] || [ ! -x "$B/llama-server" ] || [ ! -x "$B/llama-bench" ] || [ ! -f "$W/ll/build/.parse-special" ]; then
  cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-completion llama-imatrix llama-server llama-bench >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }
  touch "$W/ll/build/.parse-special"
fi
export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}; export PYTHONPATH=$W/ll/gguf-py:${PYTHONPATH:-}
"$B/llama-perplexity" --list-devices > "$OUT/devices.txt" 2>&1; grep -q CUDA "$OUT/devices.txt" || fail "the engine sees no CUDA card"
python3 -c "import gguf; gguf.GGMLQuantizationType.TRL1" || fail "gguf-py without trellis types"

step "full-size brain $HF_MODEL"
# Dec 4: Qwen 4 ships its own tokenizer code (auto_map); it is trusted for the tokenizer only (BOB_TRC_TOK), the model
# stays on transformers' own qwen4_moe class
export BOB_TRC_TOK=$TRC_TOK
export HF_HUB_ENABLE_HF_TRANSFER=1
python3 - "$HF_MODEL" "$W/hf" "$HF_REV" > "$OUT/download.txt" 2>&1 <<'PY' || { tail -3 "$OUT/download.txt"; fail download; }
import sys
from huggingface_hub import HfApi, snapshot_download
sha = sys.argv[3]  # pinned (HF_REV)
snapshot_download(sys.argv[1], revision=sha, local_dir=sys.argv[2], allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "*.jinja", "*.tiktoken", "*.py", "LICENSE*"])  # never edit.pt (a pickle); the .py files match Qwen's own byte for byte (checked Dec 3)
print(f"{sys.argv[1]} revision {sha}")
PY
say "$(tail -1 "$OUT/download.txt")"
# Dec 21: two Cascade runs from the same pinned weights made different Q8_0 files; check every downloaded file
# against the hashes Hugging Face lists for HF_REV before anything reads it
python3 "$TP/hf_verify.py" "$HF_MODEL" "$HF_REV" "$W/hf" > "$OUT/download-check.txt" 2>&1 || { grep -m5 FAILED "$OUT/download-check.txt" || tail -3 "$OUT/download-check.txt"; fail "download checksum"; }
say "$(tail -1 "$OUT/download-check.txt")"
REF=$W/ref-bf16.gguf
[ -s "$REF" ] || PYTHONPATH=$U/gguf-py python3 "$U/convert_hf_to_gguf.py" "$W/hf" --outtype bf16 --outfile "$REF" > "$OUT/convert.log" 2>&1 || { tail -5 "$OUT/convert.log"; fail convert; }
say "BF16 GGUF: $(du -BM "$REF" | cut -f1)"
# 1 Dec (canary 3): blocks past the brain's own layers are its next-word (MTP) layer, which neither llama-imatrix nor the
# Hugging Face Hessian pass ever runs: "every layer" means the brain's own layers only
NL=$(python3 -c "import json,sys; c=json.load(open(sys.argv[1])); c=c.get('text_config', c); print(int(c['num_hidden_layers']))" "$W/hf/config.json") || fail "config.json: no num_hidden_layers"
# Dec 21 (Cascade: experts in 23 of its 52 layers): only layers that hold a coded tensor, so no Hessian pass reads the
# text for a layer with nothing to code
if [ "$LAYERS" = "[0-9]+" ]; then LAYERS=$(python3 -c "
import re, sys, gguf
m = re.compile(r'^blk\.(\d+)\.(' + sys.argv[2] + r')\.weight$'); n = int(sys.argv[3])
print('|'.join(str(i) for i in sorted({int(x[1]) for x in (m.match(t.name) for t in gguf.GGUFReader(sys.argv[1]).tensors) if x and int(x[1]) < n})))" "$REF" "$CODED" "$NL") &&
  [ -n "$LAYERS" ] && { [ "${CANARY_PICK:-0}" != 1 ] || LAYERS=$(echo "$LAYERS" | tr '|' '\n' | sed -n '1p;4p' | paste -sd'|'); } && MATCH="^blk\.($LAYERS)\.($CODED)\.weight\$" || fail "no layer holds a coded tensor"; fi
# the coded tensors this brain has (a name the regex doesn't find would make every row equal)
python3 - "$REF" "$MATCH" <<'PY' | tee -a "$S" || fail "no tensor matches the coded set"
import collections, re, sys, gguf
r = gguf.GGUFReader(sys.argv[1]); m = re.compile(sys.argv[2])
hit = [t for t in r.tensors if m.match(t.name) and sum(int(x) > 1 for x in t.shape) > 1]
if not hit: sys.exit(1)
kinds = collections.Counter(re.sub(r"^blk\.\d+\.", "", t.name) for t in hit)
left = collections.Counter(re.sub(r"^blk\.\d+\.", "", t.name) for t in r.tensors if t.name.startswith("blk.") and len(t.shape) == 2 and not m.match(t.name) and int(t.n_elements) >= 1 << 20)
print(f"coded tensors: {len(hit)} ({sum(int(t.n_elements) for t in hit) / 1e9:.2f}B weights): {dict(kinds)}; big 2D tensors left at Q8: {dict(left) or 'none'}")
PY

step texts
TR=$W/wiki-train.txt; TE=$W/wiki-test.txt
[ -s "$TE" ] || python3 - "$W/wiki" "$TR" "$TE" > "$OUT/texts.txt" 2>&1 <<'PY' || fail texts
import os, sys, zipfile
from huggingface_hub import hf_hub_download
os.makedirs(sys.argv[1], exist_ok=True)
z = zipfile.ZipFile(hf_hub_download("ggml-org/ci", "wikitext-2-raw-v1.zip", repo_type="dataset", local_dir=sys.argv[1]))
for split, out in (("train", sys.argv[2]), ("test", sys.argv[3])):
    t = z.read(f"wikitext-2-raw/wiki.{split}.raw").decode("utf-8")
    if len(t) < 100000: sys.exit(f"{split} text is only {len(t)} characters")
    open(out, "w").write(t); print(split, len(t))
PY

step "Lamplight reads the BF16 brain (the KLD reference, $KLD_CHUNKS x $KLD_CTX tokens of wikitext-2 test)"
KLD_BASE="$W/kld-base-wiki.kld" bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" > "$OUT/kld-ref.log" 2>&1 && [ -s "$W/kld-base-wiki.kld" ] || { tail -5 "$OUT/kld-ref.log"; fail "BF16 in Lamplight"; }
HFB=$W/hf
step "frame: the BF16 brain at Q8_0 with token table $EMB_TYPE and head $HEAD_TYPE"
FRAME=$W/frame.gguf
[ -s "$FRAME" ] || "$B/llama-quantize" --token-embedding-type "$EMB_TYPE" --output-tensor-type "$HEAD_TYPE" "$REF" "$FRAME" Q8_0 "$JOBS" > "$OUT/frame.log" 2>&1 || fail frame

step "calibration: Bob's tool work done by the brain itself (Q8 frame), half and half with wikitext; tuning jobs scored for the heal"
if [ "$(node --version 2>/dev/null)" != "$NODE_V" ]; then
  [ -x "$W/node-$NODE_V-linux-x64/bin/node" ] || { curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" -o "$W/node.tar.xz" && tar -xJf "$W/node.tar.xz" -C "$W"; } || fail node
  export PATH="$W/node-$NODE_V-linux-x64/bin:$PATH"
fi
if [ ! -s "$OUT/calib.txt" ] || [ ! -s "$OUT/calib.spans.json" ]; then
  GOAL_EFFORT="${CALIB_EFFORT:-off}" GGUF="$FRAME" TOKENIZER="$HFB" PLAIN="$TR" TOKENS=$((CHUNKS * CTX)) TOOL_SHARE="$TOOL_SHARE" OUT="$OUT" W="$W" SERVER="$B/llama-server" \
    N_BLENDER="$N_BLENDER" N_UNREAL=0 N_WEB="$N_WEB" DEV_SETS="$DEV_SETS" DEV_N="$DEV_N" UNREAL=off SPANS=1 PARALLEL="${CALIB_PARALLEL:-8}" EMPTY_SCENE=1 bash "$TP/calib/calib-make.sh" > "$OUT/calib-make.log" 2>&1
  grep "^calib" "$OUT/calib-make.log" | while read -r l; do say "$l"; done
  grep -q "^CALIB DONE" "$OUT/calib-make.log" || { rm -f "$OUT/calib.txt"; fail calibration; }
fi

TRH=$OUT/calib.txt
IM=$W/imatrix.gguf
imatrix_and_gaps() {
  [ -s "$IM" ] || "$B/llama-imatrix" --parse-special -m "$FRAME" -f "$TRH" -c "$CTX" --chunks "$CHUNKS" -ngl 99 -o "$IM" > "$OUT/imatrix.log" 2>&1 || fail imatrix
  # 1 Dec (canary 3: "Missing importance matrix for tensor blk.32.attn_k.weight", the MTP layer): before quantizing, every
  # tensor the imatrix doesn't cover is listed (imatrix_gaps.py). A coded tensor among them stops the run (the stock budget
  # would be wrong); any other one (the MTP layer) stays at q8_0, as in the frame, the same in every row
  # Dec 21 (runner, Qwen 4 full run stopped here): 1-4 of 256 experts never picked in some layers. --partial-ok: a coded
  # expert tensor with at least one expert seen keeps its asked type (llama-quantize gives unseen experts all-ones weights,
  # the same in stock and WickTrim files); no entry, or no expert seen, still stops the run
  GAPS=(); mapfile -t GAPS < <(PYTHONPATH=$U/gguf-py python3 "$P/imatrix_gaps.py" --model "$REF" --imatrix "$IM" --partial-ok "$MATCH" 2>"$OUT/imatrix-gaps.txt") || fail "imatrix gaps"
  python3 - "^blk\.($LAYERS)\.($CODED_MUST)\.weight\$" "${GAPS[@]}" <<'PY' >> "$OUT/imatrix-gaps.txt" || { cat "$OUT/imatrix-gaps.txt"; fail "a coded tensor has no importance data"; }
import re, sys
m = re.compile(sys.argv[1]); names = [a.split("$=")[0].lstrip("^").replace("\\.", ".") for a in sys.argv[2:] if a != "--tensor-type"]
bad = [n for n in names if m.match(n)]
if bad: sys.exit(f"coded tensors the imatrix doesn't cover: {bad[:5]}")
print(f"{len(names)} uncovered tensor(s) outside the coded set stay at q8_0")
PY
  say "imatrix: $(head -1 "$OUT/imatrix-gaps.txt" | cut -c1-200)"
}
if [ "$QUANT" = plain ]; then
  step "plain types: imatrix, then the coded tensors at each of $PLAIN_TYPES (llama-quantize, in the background while the Hessians run)"
  imatrix_and_gaps
  mkdir -p "$W/types" "$W/plain"
  ( for t in $PLAIN_TYPES; do TF=$W/types/$t.gguf; [ -s "$TF" ] && continue
      "$B/llama-quantize" --imatrix "$IM" "${GAPS[@]}" --tensor-type "$MATCH=${t,,}" "$REF" "$TF.part" Q8_0 "$JOBS" > "$OUT/type-$t.log" 2>&1 && mv -f "$TF.part" "$TF" || { echo "type $t failed" >> "$OUT/types-failed.txt"; exit 1; }
    done ) &
  TYPES_PID=$!
fi
step "WickTrim ladder: Hessians (H_out on the brain's own words only) per group of layers, YAQA codes at 1-4 bits, Hessians deleted"
# a layer's expert sums are ~10 GB (256 experts: H_in 2048x2048 and H_out per expert, float32), so the set for all 40 layers
# (~400 GB) is never kept: each group is coded at every width as soon as its Hessians are made, then they are deleted.
# A group's done mark is written only after all four widths of it are saved, so a restart redoes at most one group
# Dec 21 (owner: "why so long?"): each group re-reads the whole text, so fewer, bigger groups are most of the saving.
# A layer's expert sums are ~10 GB; two layers a card fit (4x H200: 8 layers a pass, 5 passes instead of 20)
HESS_GROUP=${HESS_GROUP:-$((NGPU * 2))}
# stripes over the coded layers (not all layers), so each card gets its share of them
LIST=$(python3 -c "import sys; L = [int(x) for x in sys.argv[1].split('|')]; st = -(-len(L) // int(sys.argv[2])); print(' '.join(str(L[j]) for j in sorted(range(len(L)), key=lambda j: (j % st, j))))" "$LAYERS" "$NGPU")
HGROUPS=(); g=(); for i in $LIST; do g+=("$i"); [ ${#g[@]} -ge "$HESS_GROUP" ] && { HGROUPS+=("$(IFS='|'; echo "${g[*]}")"); g=(); }; done; [ ${#g[@]} -gt 0 ] && HGROUPS+=("$(IFS='|'; echo "${g[*]}")")
say "ladder in ${#HGROUPS[@]} group(s) of up to $HESS_GROUP layers"
mkdir -p "$W/ladder-done"; for k in $LADDER; do mkdir -p "$W/codes-yaqa-$k"; done
[ "$QUANT" = plain ] || save_off pull --ladder "$W" || say "off-pod: nothing to take back (offpod.log)"
say "off-pod: $(ls "$W/ladder-done" | wc -l) group(s) already done"
HG=$W/hess-group; log=$OUT/hess-masked.log
for grp in "${HGROUPS[@]}"; do mk="$W/ladder-done/$(echo "$grp" | tr '|' '-')"; [ -f "$mk" ] && continue
  step "layers $grp: Hessians"
  rm -rf "$HG"; mkdir -p "$HG"
  hp() { timeout $((STEP_MIN * 60)) python3 "$TP/hess_hf.py" --model "$HFB" --text "$TRH" --spans "$OUT/calib.spans.json" --out "$HG" --chunks "$CHUNKS" --ctx "$CTX" \
    $([ "$PRICE_PARTS" = 1 ] && [ ! -s "$W/parts.pt" ] && echo --parts "$W/parts.pt") --devices "$NGPU" --match-gguf "$REF" --min-ctx "${HESS_MIN_CTX:-1024}" --only "^blk\.($1)\.($CODED)\.weight\$" >> "$log" 2>&1; }
  if ! hp "$grp"; then
    grep -qE "OutOfMemoryError|under --min-ctx" "$log" || { tail -5 "$log"; fail "hessians (layers $grp)"; }
    say "Hessians: layers $grp out of card memory together; one layer at a time"
    for one in $(echo "$grp" | tr '|' ' '); do hp "$one" || { tail -5 "$log"; fail "hessians (layer $one)"; }; done
  fi
  if [ "$QUANT" = plain ]; then
    if [ -n "${TYPES_PID:-}" ]; then step "waiting for the type files"; wait "$TYPES_PID" || { cat "$OUT/types-failed.txt" 2>/dev/null; fail "type files (type-*.log)"; }; TYPES_PID=; fi
    step "layers $grp: drift at each plain type"
    G=$(echo "$grp" | tr '|' '-')
    timeout $((STEP_MIN * 60)) python3 "$TP/plain_drift.py" --ref "$REF" --hess "$HG" $(for t in $PLAIN_TYPES; do printf -- '--type %s ' "$W/types/$t.gguf"; done) --devices "$NGPU" --workers "${DRIFT_WORKERS:-$((NGPU * 4))}" \
      --must "\.($CODED_MUST)\.weight\$" --match "^blk\.($grp)\.($CODED)\.weight\$" --out "$W/plain/err-$G.tsv" >> "$OUT/plain-drift.log" 2>&1 || { tail -5 "$OUT/plain-drift.log"; fail "plain drift (layers $grp)"; }
  fi
  for k in $([ "$QUANT" = plain ] || echo $LADDER); do
    step "layers $grp: YAQA $k bits"
    timeout $((STEP_MIN * 60)) python3 "$TP/trl_run.py" --weights "$REF" --hess "$HG" --out "$W/codes-yaqa-$k" --bits "$k" --mode yaqa --devices "$NGPU" --tiles "$TILES" \
      --match "^blk\.($grp)\.($CODED)\.weight\$" >> "$OUT/codes-yaqa-$k.log" 2>&1 || { tail -5 "$OUT/codes-yaqa-$k.log"; fail "trellis $k bits (layers $grp)"; }
  done
  # Dec 21 (owner: "if we do make cuts we use our masked work fishers to give us the appropriate planner"): each expert's
  # 0-bit drift on the same masked Hessians, so a later cut plan (wick_plan --cuts) needs no new statistics. Experts only
  mkdir -p "$OUT/cuts"; G=$(echo "$grp" | tr '|' '-')
  timeout $((STEP_MIN * 60)) python3 "$TP/wick_cut_cost.py" --weights "$REF" --hess "$HG" --out "$OUT/cuts/cuts-$G.tsv" --match "^blk\.($grp)\.[a-z_]*_exps\.weight\$" >> "$OUT/cuts.log" 2>&1 &&
    save_off push-file --file "$OUT/cuts/cuts-$G.tsv" --file "$OUT/cuts/cuts-$G.kinds.tsv" $([ -s "$OUT/cuts/cuts-$G.hope.npz" ] && echo --file "$OUT/cuts/cuts-$G.hope.npz") || say "cut costs for layers $grp not saved (cuts.log); the 3/4-bit plans don't need them"
  rm -rf "$HG"; touch "$mk"
  if [ "$QUANT" = plain ]; then mkdir -p "$OUT/plain"; cp "$W/plain/err-$G.tsv" "$OUT/plain/"; save_off push-file --file "$W/plain/err-$G.tsv" || miss "drift of layers $grp"; say "layers $grp: $(wc -l < "$W/plain/err-$G.tsv") tensor-type drifts"
  else save_off push-group --ladder "$W" --group "$(basename "$mk")" || miss "layers $grp"
    say "layers $grp: coded at 1-4 bits ($(du -sh "$W"/codes-yaqa-* | awk '{print $1}' | tr '\n' ' '))"; fi
done
for k in $([ "$QUANT" = plain ] || echo $LADDER); do cp "$W/codes-yaqa-$k/report.tsv" "$OUT/report-codes-yaqa-$k.tsv"
  say "codes-yaqa-$k: $(awk -F'\t' '{n++; d+=$6; b+=$9} END{printf "%d tensors, drift estimate %.4g, %.3f GB", n, d, b/1e9}' "$W/codes-yaqa-$k/report.tsv")"; done

# Dec 22: the head and the embeddings, each at PART_TYPES, on the same scale as the layers' drifts. plain_probe reads err-*.tsv only
PM=$MATCH; PARTS_ERR=()
if [ "$PRICE_PARTS" = 1 ]; then
  step "the output head and the word embeddings at $PART_TYPES"
  [ -s "$W/plain/parts.tsv" ] || python3 "$TP/parts_drift.py" --ref "$REF" --parts "$W/parts.pt" --quantize "$B/llama-quantize" --types "$PART_TYPES" --work "$W/parts" --out "$W/plain/parts.tsv" --threads "$JOBS" > "$OUT/parts-drift.log" 2>&1 ||
    say "head and embeddings not priced, they keep $HEAD_TYPE and $EMB_TYPE: $(tail -1 "$OUT/parts-drift.log" | cut -c1-200)"
  if [ -s "$W/plain/parts.tsv" ]; then
    PARTS_ERR=(--err "$W/plain/parts.tsv"); PM="$MATCH|^($(cut -f1 "$W/plain/parts.tsv" | sort -u | sed 's/\.weight$//' | paste -sd'|'))\.weight\$"
    cp "$W/plain/parts.tsv" "$OUT/plain/"; save_off push-file --file "$W/plain/parts.tsv" || miss "head and embedding drift"; sed 's/^/priced: /' "$W/plain/parts.tsv" | tee -a "$S"
  fi
fi
# the types of the head, the embeddings and the word table for a planned file: a type option would win over the plan's own line
part_args() {
  if grep -q '^^token_embd' "$1"; then printf '%s\n' --tensor-type "^per_layer_token_embd\.weight\$=$EMB_TYPE"; else printf '%s\n' --token-embedding-type "$EMB_TYPE"; fi
  grep -q '^^output\\\.weight' "$1" || printf '%s\n' --output-tensor-type "$HEAD_TYPE"
}
# what a plan leaves out on purpose (plan_guard.py): anything else that is squeezed and not in the plan is kept at 8 bits
GUARD_OK=(--ok "^per_layer_token_embd=the word table" --ok "^blk\.($(seq -s'|' "$NL" $((NL + 9))))\.=the draft layer" --ok "^(token_embd|output)\.weight=its own option")

# the stock files first: their coded bytes set every size's budget
step "stock yardsticks: llama-quantize with an imatrix from the same calibration text"
imatrix_and_gaps
declare -A BUDGET
for s in $SIZES; do T=$(stock_type "$s") || fail sizes; F=$KEEP/STOCK-$T.gguf
  # Dec 21 (Cascade canary: STOCK-MXFP4E had all 23 layers at MXFP4, WICK-M only the 2 planned ones, 32.2 vs 18.0 GB):
  # the yardstick types only the coded set this run plans ($MATCH), so the rest is Q8_0 in both
  case $s in F) TT=(--tensor-type "$MATCH=q2_0"); QT=Q8_0;; M) TT=(--tensor-type "$MATCH=mxfp4"); QT=Q8_0;; *) TT=(); QT=$T;; esac
  [ -s "$F" ] || "$B/llama-quantize" --imatrix "$IM" "${GAPS[@]}" "${TT[@]}" --token-embedding-type "$EMB_TYPE" --output-tensor-type "$HEAD_TYPE" "$REF" "$F" "$QT" "$JOBS" > "$OUT/quant-$T.log" 2>&1 || fail "quant $T"
  save_off push-file --file "$F" || miss "$(basename "$F")"
  # Dec 21: the smallest of the stock bytes, the stock type's own bits and what the top ladder rung spends (wick_budget.py)
  BUDGET[$s]=$(python3 "$TP/wick_budget.py" budget --stock "$F" --ref "$REF" --match "$PM" --size "$s" $([ "$QUANT" = plain ] && echo --plain || echo --top "$W/codes-yaqa-${LADDER##* }") ${FIT_BYTES:+--fixed "$FIT_BYTES"} 2>>"$S") || fail "budget $s"
  say "size $s: every file of this size spends ${BUDGET[$s]} bytes on the coded linears"
done


# Dec 22 (Glimmer full run: the tables under-priced layers 27-51 ~100x and the plan came out 3.3x worse than stock): a few
# single-layer probes check the tables against real KLD before any plan is made (plain_probe.sh)
if [ "$QUANT" = plain ]; then source "$TP/plain_probe.sh"; KLD_PROBE_BASE="$W/kld-base-wiki.kld" plain_probe "$REF" "$FRAME" --token-embedding-type "$EMB_TYPE" --output-tensor-type "$HEAD_TYPE"; fi
NC=(); PW=()
for s in $SIZES; do
  b=${BUDGET[$s]}
  if [ "$QUANT" = plain ]; then
    step "size $s: WickTrim plan on plain types in $b bytes"
    python3 "$TP/plain_plan.py" $(for f in "$W"/plain/err-*.tsv; do printf -- '--err %s ' "$f"; done) "${PARTS_ERR[@]}" --budget-bytes "$b" --out "$OUT/types-wick-$s.txt" --report "$OUT/wick-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "plain plan $s"
    [ "$CODED" = "$CODED_MUST" ] || python3 "$TP/plan_guard.py" "$KEEP/STOCK-$(stock_type "$s").gguf" "$OUT/types-wick-$s.txt" "${GUARD_OK[@]}" --keep8 2>&1 | tee -a "$S"
    PW+=("$s"); continue
  fi
  step "size $s: WickTrim plan in $b bytes (every expert kept)"
  python3 "$TP/wick_plan.py" --codes $(for k in $LADDER; do printf '%s ' "$W/codes-yaqa-$k"; done) --keep-fracs 1 --budget-bytes "$b" --out "$OUT/plan-wick-$s.tsv" --report "$OUT/wick-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "wick plan $s"
  # the file is put together from the ladder: each tensor's codes at the width the plan gave it
  C=$W/codes-wick-$s; rm -rf "$C"; mkdir -p "$C"
  python3 - "$OUT/plan-wick-$s.tsv" "$W" "$C" <<'PY' || fail "assemble $s"
import os, sys
n = 0
for line in open(sys.argv[1]):
    if not line.strip() or line.startswith("#"): continue
    name, bits = line.rstrip("\n").split("\t")[:2]
    src = os.path.join(sys.argv[2], f"codes-yaqa-{int(bits)}", name + ".npz")
    if not os.path.exists(src): sys.exit(f"no {bits}-bit codes for {name}")
    os.symlink(src, os.path.join(sys.argv[3], name + ".npz")); n += 1
print(f"assembled {n} tensors")
PY
  NC+=("WICK-$s=codes-wick-$s")
done

ROWS=()
for s in $SIZES; do ROWS+=("STOCK-$(stock_type "$s")=$KEEP/STOCK-$(stock_type "$s").gguf"); done
# plain: llama-quantize writes each WICK file from the BF16 brain, the stock file's own settings plus the plan's type per
# coded tensor, so everything outside the coded linears is the stock file's own bytes
for s in "${PW[@]}"; do N=WICK-$s; T=$(stock_type "$s")
  case $s in F|M) QT=Q8_0;; *) QT=$T;; esac
  step "write $N (llama-quantize, plan types-wick-$s.txt)"
  mapfile -t PA < <(part_args "$OUT/types-wick-$s.txt")
  [ -s "$KEEP/$N.gguf" ] && cmp -s "$OUT/types-wick-$s.txt" "$KEEP/$N.types" || { rm -f "$KEEP/$N.gguf"
    "$B/llama-quantize" --imatrix "$IM" "${GAPS[@]}" --tensor-type-file "$OUT/types-wick-$s.txt" "${PA[@]}" "$REF" "$KEEP/$N.gguf" "$QT" "$JOBS" > "$OUT/quant-$N.log" 2>&1 || fail "write $N"
    cp "$OUT/types-wick-$s.txt" "$KEEP/$N.types"; }
  python3 "$TP/plan_guard.py" "$KEEP/$N.gguf" "$OUT/types-wick-$s.txt" "${GUARD_OK[@]}" > "$OUT/guard-$N.txt" 2>&1; say "$N: $(tail -1 "$OUT/guard-$N.txt")"
  save_off push-file --file "$KEEP/$N.gguf" || miss "$N"
  ROWS+=("$N=$KEEP/$N.gguf")
done
# 1 Dec (canary 4: WICK-2 5.3 GB vs NARIQ-2 4.4 GB on disk at the same coded bytes, and every row Q8 outside the coded set
# while the stock file is IQ2 there): each row is written into its own size's stock file, so everything outside the coded
# linears is the stock file's own bytes and only the coded linears differ
for nc in "${NC[@]}"; do N=${nc%%=*}; BASEF=$KEEP/STOCK-$(stock_type "${N##*-}").gguf
  step "write $N (into $(basename "$BASEF"))"
  [ "$(cat "$KEEP/$N.base" 2>/dev/null)" = "$(basename "$BASEF")" ] || rm -f "$KEEP/$N.gguf"
  [ -s "$KEEP/$N.gguf" ] || python3 "$TP/trl_write.py" --base "$BASEF" --codes "$W/${nc#*=}" --out "$KEEP/$N.gguf" >> "$OUT/write.log" 2>&1 || fail "write $N"
  echo "$(basename "$BASEF")" > "$KEEP/$N.base"
  save_off push-file --file "$KEEP/$N.gguf" || miss "$N"
  ROWS+=("$N=$KEEP/$N.gguf")
done
# 1 Dec (canary 4: NARIQ-1.6 was 1.7% under its budget and stopped the run): with few coded tensors (the canary's 11) the
# plans can't land within 1% of the budget, only under it. Over the budget by more than 0.5% stops the run (that would be
# an unfair edge); under it by more than 1% is reported (a handicap for our own rows), and by more than 5% stops it. The
# rest of each file must be the stock file's own (whole file less coded bytes within 0.5%). Sizes are bytes (stat), not
# disk blocks (du: canary 4's 5.3 vs 4.4 GB was partly that)
step "sizes (coded linears within the stock budget; the rest of the file the stock file's)"
for s in $SIZES; do F=$KEEP/STOCK-$(stock_type "$s").gguf; say "STOCK-$(stock_type "$s"): file $(stat -c %s "$F") bytes, coded linears ${BUDGET[$s]}"; done
for nf in "${ROWS[@]}"; do N=${nf%%=*} F=${nf#*=}; s=${N##*-}; [[ "$N" == STOCK-* ]] && continue
  SF=$KEEP/STOCK-$(stock_type "$s").gguf
  v=$(python3 "$TP/wick_budget.py" check --file "$F" --stock "$SF" --match "$PM" --budget "${BUDGET[$s]}" $([ "$s" = F ] && echo --bigger-ok)) || fail "$N is not the size its budget says ($v)"
  say "$N: $v"
done
ROWS+=("FRAME=$FRAME")
step "KLD against BF16 (recorded, decides nothing)"
KLD_BASE="$W/kld-base-wiki.kld" bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" "${ROWS[@]}" > "$OUT/kld.log" 2>&1 || fail kld
tee -a "$S" < "$OUT/kld/kld.tsv"
if [ -s "$OUT/calib-test.txt" ]; then
  # Dec 21 (runner, Qwen 4 canaries): the whole-chat tool-work KLD scored Bob's prompt, tool lists and tool output, which
  # the brain only reads; WickTrim aims at the words it writes. Scored on the brain's own answers only (all.tsv keeps the
  # whole-chat number beside it)
  LP="$B/llama-perplexity" TEXT="$OUT/calib-test.txt" REF="$REF" BASE="$W/kld-base-tools.kld" OUT="$OUT/kld-answers" \
    bash "$TP/wick-kld-answers.sh" "${ROWS[@]}" > "$OUT/kld-answers.log" 2>&1 && sed 's/^/answers: /' "$OUT/kld-answers/answers.tsv" | tee -a "$S" || say "answers KLD did not run (kld-answers.log)"
fi
step "speed of every file (Fable review: a smaller file that is slower is not a win)"
for nf in "${ROWS[@]}"; do N=${nf%%=*} F=${nf#*=}
  "$B/llama-bench" -m "$F" -p 512 -n 128 -ngl 99 -fa 1 -r 2 -o csv > "$OUT/bench-$N.csv" 2>/dev/null &&
    say "$N speed: $(python3 -c "import csv,sys; r=list(csv.DictReader(open(sys.argv[1]))); print(', '.join(('read' if int(x['n_prompt']) else 'write') + ' %.0f t/s' % float(x['avg_ts']) for x in r))" "$OUT/bench-$N.csv")" || say "$N speed: llama-bench failed"
  # Dec 21 (Cascade WICK-F passed on KLD alone but could not finish this line): the gate reads these (complete-<name>.txt)
  for q in "The capital of France is" "Two plus two equals"; do
    printf '%s\t%s\n' "$q" "$("$B/llama-completion" -m "$F" -c 4096 -p "$q" -n 12 --temp 0 -no-cnv --no-display-prompt -ngl 99 2>/dev/null | tr '\n\t' '  ' | head -c 120)"
  done > "$OUT/complete-$N.txt"; sed "s/^/$N: /" "$OUT/complete-$N.txt" | tee -a "$S"
done
(cd "$KEEP" && sha256sum *.gguf > "$OUT/keep-sha256.txt")


step "card$([ "$OFFPOD" = 1 ] && echo " and the repos"): every file to the work repo (keep the models we make), then the ones that pass their gate to the release repo with the card"
# pass: KLD lower than stock by more than both error margins, answers not worse, write speed >= 97% of stock; tie: not
# published; smaller: a smaller file (the budget fell under the stock bytes) with its KLD ratio
python3 "$TP/wick_budget.py" gate --kld "$OUT/kld/kld.tsv" --sizes "$SIZES" --keep "$KEEP" --answers "$OUT/kld-answers/answers.tsv" --bench "$OUT" --complete "$OUT" > "$OUT/gate.txt" || fail gate
tee -a "$S" < "$OUT/gate.txt"
# Dec 21 (Cascade: the runner could not hold a release once the pod was past measuring): a hook between the gate and any
# upload. $W/before-upload.sh (if there) runs with OUT and KEEP and may rewrite $OUT/gate.txt; while $W/HOLD exists the
# run waits (safety.sh still watches the dollar cap)
[ -f "$W/before-upload.sh" ] && { say "before-upload hook"; bash "$W/before-upload.sh" "$OUT" "$KEEP" 2>&1 | tee -a "$S"; tee -a "$S" < "$OUT/gate.txt"; }
[ -e "$W/HOLD" ] && say "HOLD: waiting before uploads until $W/HOLD is removed"; while [ -e "$W/HOLD" ]; do sleep 30; done
python3 - "$KEEP" "$OUT" "$PRIVATE_REPO" "$PUBLIC_REPO" "$PUBLIC" "$HF_MODEL" "$ENGINE_SHA" "$TP" "$PUB_STEM" "$CARD" "$HF_REV" "$VIDEO_URL" "$PUBLISH_VERDICTS" "$RELEASE_VISIBILITY" "$PAPER_URL" "$OFFPOD" <<'PY' 2>&1 | tee -a "$S" || miss "home and release repos (upload step)"
import os, subprocess, sys
from huggingface_hub import HfApi
tp = sys.argv[8]; sys.path.insert(0, tp); from wick_offpod import hf_name
keep, out, priv, pub, public, base, eng = sys.argv[1:8]; stem, card, rev, video, verdicts, vis, paper = sys.argv[9:16]
up = sys.argv[16] == "1"  # Dec 21 (Qwen 4 canary 3 began uploading its test files): a canary fills the card, uploads nothing
hold = verdicts.strip().lower() == "none"  # Dec 21 (runner): PUBLISH_VERDICTS=none fills the card as a pass would, uploads to the release repo nothing
api = HfApi()
if up: api.create_repo(priv, private=os.environ.get("WORK_VISIBILITY", "public") != "public", exist_ok=True)
sha = {l.split()[1]: l.split()[0] for l in open(os.path.join(out, "keep-sha256.txt"))}
for f in sorted(os.listdir(keep)):
    if not f.endswith(".gguf") or not up: continue
    api.upload_file(path_or_fileobj=os.path.join(keep, f), path_in_repo=hf_name(f), repo_id=priv)
    print(f"upload: {f} -> {priv} (private), sha256 {sha.get(f, '?')[:16]}")
readme = os.path.join(out, "README.md")
tools = os.path.join(out, "kld-answers", "answers.tsv")
cmd = [sys.executable, os.path.join(tp, "wick_card.py"), "--template", os.path.join(tp, card) if card else "", "--kld", os.path.join(out, "kld", "kld.tsv"),
       "--gate", os.path.join(out, "gate.txt"), "--keep", keep, "--sha", os.path.join(out, "keep-sha256.txt"), "--answers-kld", tools,
       "--stem", stem, "--repo", pub, "--base", base, "--base-rev", rev, "--engine", eng, "--video", video, "--publish", "pass smaller" if hold else verdicts, "--paper", paper, "--out", readme]
go = subprocess.run(cmd, capture_output=True, text=True) if card else None
if card and go.returncode:
    print(f"upload: the card did not fill ({go.stderr.strip()[-300:]}); nothing goes to {pub}"); sys.exit(1)
files = go.stdout.split() if card else []
for line in open(os.path.join(out, "gate.txt")):
    n, v = line.split("\t")[:2]
    if n not in files: print(f"upload: {n} stays private ({v})")
if not up: print(f"canary: card filled ({out}/README.md, files {files or 'none'}); nothing uploaded")
elif hold: print(f"held: card filled ({out}/README.md, files {files or 'none'}); PUBLISH_VERDICTS=none, so nothing goes to {pub}")
elif public == "1" and files:
    # Dec 21 (Cascade: release files went up public before the card, then the run was stopped): the release repo stays
    # private until every file and the card are in, and only then turns public
    api.create_repo(pub, private=True, exist_ok=True)
    if not api.model_info(pub).private: api.update_repo_settings(pub, private=True)
    for n in files:
        api.upload_file(path_or_fileobj=os.path.join(keep, n + ".gguf"), path_in_repo=hf_name(f"{stem}-{n}.gguf"), repo_id=pub)
        print(f"upload: {n} -> {pub} as {hf_name(f'{stem}-{n}.gguf')} ({vis})")
    api.upload_file(path_or_fileobj=readme, path_in_repo="README.md", repo_id=pub)
    print(f"upload: card -> {pub}/README.md ({vis})")
    if vis == "public": api.update_repo_settings(pub, private=False); print(f"upload: {pub} is now public (files and card in)")
elif public == "1": print(f"upload: nothing passed its gate, so nothing goes to {pub}")
PY
save_off push-file --file "$S" --file "$OUT/kld/kld.tsv" --file "$OUT/gate.txt" $([ -s "$OUT/README.md" ] && echo --file "$OUT/README.md") || say "off-pod: results copy failed (offpod.log)"
step done
if [ ${#PENDING[@]} -gt 0 ]; then say "WICK DONE, UPLOADS PENDING: ${PENDING[*]} (files in $KEEP and $W; keep the pod)"; else say "WICK DONE (files in $KEEP and $PRIVATE_REPO)"; fi
