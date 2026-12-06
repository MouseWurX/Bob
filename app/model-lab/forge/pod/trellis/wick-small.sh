#!/usr/bin/env bash
# WickTrim's small test (30 Nov 2026; the owner: "go wicktrim test, follow best practices fable helped us with, but check
# if it logically makes sense"). The question: does WickTrim beat a stock low-bit file and today's best trellis
# (NariQ YAQA by part) at the SAME bytes, on Bob's held-out jobs? A small brain of the same family as Ternary Bonsai and
# Hexalisk (Qwen3.5 4B, qwen35: linear + full attention, dense), at two sizes:
#   size 2   (the bytes of stock IQ2_XXS's coded linears: near where the 27B fell off its cliff)
#   size 1.6 (the bytes of stock IQ1_M's: Bonsai's range; if every file breaks here, that is the answer: squeezing alone
#             can't reach it, and WickTrim needs Bonsai-style training through the rounding; see the plan doc)
# Four files a size, every one with the same token table, head and the same coded bytes as the stock file:
#   STOCK-<type>     llama-quantize with an imatrix on the same calibration text
#   NARIQ-<s>        today's best: bits by part (drift on the plain Hessians) + YAQA rounding
#   WICK-<s>         WickTrim: bits by part on the grammar-masked drift (only the brain's own choices count) + YAQA on
#                    the masked output side (wick_plan.py; a dense brain has no experts, so no cuts)
#   HEAL-WICK-<s>    WICK's side vectors healed on the brain's own passing tuning jobs (never held-out ones)
# plus FRAME (nothing coded, Q8: the ceiling), one round. Judged on Bob's held-out jobs (mail 28, office 14, repo 12,
# web 11), ROUNDS rounds each (one round can mislead by up to about 10 jobs); drift (wikitext and Bob's tool work) and
# speed are recorded beside them but decide nothing. The gate (wick_rounds.py): WickTrim's better file (WICK or its heal)
# beats both rivals by more than 5 jobs a round on average, and no job family is lower by more than one job a round.
# Unproven in our lab, as we have yet to test it.
# Fable review practices kept: whole chats in the Hessian text (CTX 2048, not 512 pieces), Bob's prompt counted once
# (calib_text.py), the heal on the brain's own passes with a held-back check, the speed of every file, jobs over drift.
#
#   CANARY=1 bash wick-small.sh   -> two layers coded, few chunks, repo jobs only, one round: every step once (~$1)
#   bash wick-small.sh            -> the whole brain, both sizes, ROUNDS (3) rounds of 65 jobs (~$17 before the job rounds on one L40S, cap $25)
#   PRELAUNCH=1 bash wick-small.sh -> prints what would run and checks it against wick-intent.txt; runs nothing
# Env: OUT, W, KEEP, HF_MODEL (tvall43/Qwen3.5-4B-heretic), SIZES ("2 1.6"), ROUNDS (3), SETS, CHUNKS x CTX, NGPU, CAP_USD.
# Ends with "WICK DONE" (or "WICK FAILED <step>") in summary.txt. Uploads nothing.
set -uo pipefail
CANARY=${CANARY:-0}
OUT=${OUT:-/workspace/wick-results}; W=${W:-/workspace/wick}; KEEP=${KEEP:-/workspace/keep}; JOBS=${JOBS:-$(nproc)}
HF_MODEL=${HF_MODEL:-tvall43/Qwen3.5-4B-heretic}  # 2 Dec, the owner: "Wicktrim the heretic" (the catalog's Qwen3.5 4B Heretic, our A/B pick)
# 3 Dec (the owner: "fill out the test tree for qwen 3.5 4b heretic down to wqh4_xl", 3 cards, ~$15): TREE=1 makes every
# WQH size (WQH<level>_<size>, each spending the coded bytes of the stock type named below) as STOCK, WICK and HEAL-WICK
# (= the WQH file), measured on drift, perplexity and speed only (no job rounds: one round of 7 files took 18 h on the
# 2 Dec run). No NariQ rows, so only the masked Hessians are made. Ladders 1-6 bits (Q5-sized files need 5 and 6).
# Sizes run in the order given (most wanted first) with a cost check after each, so a cap stops between sizes, never mid-size.
# STOCK_ONLY=1 (3 Dec, the owner: "couldnt a separate rental run for those other lines?"): only the stock files of every
# tree size and every other stock type, on the same calibration text and imatrix, then drift, perplexity and speed:
# no Hessians, no trellis, about an hour on one card. The tree run then makes only the stock files its budgets need.
STOCK_ONLY=${STOCK_ONLY:-0}; [ "$STOCK_ONLY" = 1 ] && TREE=1
TREE=${TREE:-0}
if [ "$TREE" = 1 ]; then SIZES=${SIZES:-"WQH2_XXS WQH3_M WQH4_M WQH2_M WQH3_S WQH4_S WQH2_S WQH3_L WQH4_L WQH2_XS WQH2_L WQH3_XL WQH4_XL WQH1_M"}
  # 3 Dec, the owner: "Q8, Q4, Q3, Q2, as well as IQ8 IQ4, IQ3, IQ2, in their size ranges": the other stock types too,
  # drift and speed only (llama.cpp has no IQ8; Q8_0 and Q6_K are the 8- and 6-bit stock files)
  if [ "$STOCK_ONLY" = 1 ]; then EXTRA_STOCK=${EXTRA_STOCK-"Q8_0 Q6_K Q4_K_S Q4_0 IQ4_NL Q3_K_M Q3_K_S IQ3_XS Q2_K_S IQ1_M IQ1_S"}; CAP_USD=${CAP_USD:-3}; RATE_USD_H=${RATE_USD_H:-0.90}
  else EXTRA_STOCK=${EXTRA_STOCK-""}; fi  # the tree run leaves the other stock types to the stock-only run
  LADDER=${LADDER:-"1 2 3 4 5 6"}; NARIQ=${NARIQ:-0}; ROUNDS=${ROUNDS:-0}; CAP_USD=${CAP_USD:-15}; RATE_USD_H=${RATE_USD_H:-2.70}
else SIZES=${SIZES:-"2 1.6"}; LADDER=${LADDER:-"1 2 3 4"}; NARIQ=${NARIQ:-1}; fi
if [ "$CANARY" = 1 ]; then CHUNKS=${CHUNKS:-16}; export KLD_CHUNKS=${KLD_CHUNKS:-8}; LAYERS=${LAYERS:-"0|3"}; N_BLENDER=${N_BLENDER:-2}; N_WEB=${N_WEB:-1}; DEV_N=${DEV_N:-3}; ROUNDS=${ROUNDS:-1}; SETS=${SETS:-"repo"}
else CHUNKS=${CHUNKS:-192}; export KLD_CHUNKS=${KLD_CHUNKS:-32}; LAYERS=${LAYERS:-"[0-9]+"}; N_BLENDER=${N_BLENDER:-12}; N_WEB=${N_WEB:-6}; DEV_N=${DEV_N:-0}; ROUNDS=${ROUNDS:-3}; SETS=${SETS:-"mail office repo web"}; fi
DEV_SETS=${DEV_SETS-"mail office repo"}; TOOL_SHARE=${TOOL_SHARE:-0.5}; HEAL_CEILING=${HEAL_CEILING:-1.10}; NODE_V=${NODE_V:-v22.23.5}
CTX=${CTX:-2048}; export KLD_CTX=${KLD_CTX:-2048}; STEP_MIN=${STEP_MIN:-0}
EMB_TYPE=${EMB_TYPE:-q4_K}; HEAD_TYPE=${HEAD_TYPE:-q6_K}
CAP_USD=${CAP_USD:-$([ "$CANARY" = 1 ] && echo 3 || echo 25)}; RATE_USD_H=${RATE_USD_H:-1.10}  # the card's price an hour (L40S about $1.07)
# every big linear of a qwen35 layer: full attention (q, k, v, output), linear attention (qkv, gate, out), feed-forward
CODED=${CODED:-"attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down)"}
MATCH="^blk\.($LAYERS)\.($CODED)\.weight\$"
# 6 Dec (the owner: "work the testing in while also building the actual wicktrim/wickbook method"): ARMS adds rows to
# each size, all from the same calibration text, the same ladder and the same bytes, so each new part of the method is
# its own test (size 2 is the one asked; ROUNDS=0 measures drift and speed only, no job rounds):
#   R     WICKR-<s>: every word the brain wrote counts (calib_text.py --spans-mode reply: NariQ's own rule), so
#         WICK minus WICKR is what the grammar mask adds and WICKR minus NARIQ is what "only the brain's words" adds
#   M     WICKM-<s>: drift = max(masked, plain), each scaled to the same total (wick_plan.py --combine max)
#   W     WICKW-<s>: the coded set also takes attn_qkv_gate (the fused linear-attention qkv and gate: 28% of the 4B's
#         IQ2_XXS file, never coded before), spending the stock file's bytes for it too, so the file is the same size
#   STAB  plan_stability.py: masked Hessians from the even and the odd chunks; how far the two plans agree, and what each
#         costs when judged by the other half (stability-<s>.json: the file's confidence)
# EXPECT_CODED / EXPECT_CODED_W: the coded tensors this brain must have (the 4B: 152 and 176), so a name the Hessians
# miss can't quietly leave a tensor at the stock type. Unproven in our lab, as we have yet to test any arm.
ARMS=${ARMS:-}; arm() { [[ " $ARMS " == *" $1 "* ]]; }
CODED_W=${CODED_W:-"attn_(q|k|v|qkv|qkv_gate|output|gate)|ssm_out|ffn_(gate|up|down)"}
CODED_H=$CODED; arm W && CODED_H=$CODED_W  # what the plain and masked Hessians and the ladder cover
MATCH_W="^blk\.($LAYERS)\.($CODED_W)\.weight\$"; MATCH_H="^blk\.($LAYERS)\.($CODED_H)\.weight\$"
BOB_SHA=${BOB_SHA:-}
ENGINE_SHA=${ENGINE_SHA:-de773f034d040f8b46aad012672bae352d06c102}     # engine patches with trellis types (PR #387)
TAG=b12359; LLAMA_SHA=b1b770d90d94cad9e9ea5b993bdbc383a522fb28
UPSTREAM_SHA=${UPSTREAM_SHA:-8e23278c7c36f4429fb237467d50e2935a91e655}  # llama.cpp master, 27 Nov 2026 (its converter knows qwen35)
HERE=$(cd "$(dirname "$0")" && pwd)
export PYTORCH_CUDA_ALLOC_CONF=${PYTORCH_CUDA_ALLOC_CONF:-expandable_segments:True}  # 4 Dec: the OOM had 2.84 GB reserved, unallocated

# the files each size makes, in the order the jobs run them
stock_type() { case $1 in 2|WQH2_XXS) echo IQ2_XXS;; 1.6|WQH1_M) echo IQ1_M;; WQH2_XS) echo IQ2_XS;; WQH2_S) echo IQ2_S;; WQH2_M) echo IQ2_M;;
  WQH2_L) echo Q2_K;; WQH3_S) echo IQ3_XXS;; WQH3_M) echo IQ3_S;; WQH3_L) echo IQ3_M;; WQH3_XL) echo Q3_K_L;;
  WQH4_S) echo IQ4_XS;; WQH4_M) echo Q4_K_M;; WQH4_L) echo Q5_K_S;; WQH4_XL) echo Q5_K_M;;
  *) echo "SIZES: $1 is not 2, 1.6 or a WQH size" >&2; return 1;; esac; }
rows_for() { local s=$1 a; echo -n "STOCK-$(stock_type "$s")$([ "$NARIQ" = 1 ] && echo " NARIQ-$s") WICK-$s"
  for a in R M W; do arm $a && echo -n " WICK$a-$s"; done; echo " HEAL-WICK-$s$(arm STAB && echo " (+ plan stability)")"; }

if [ "${PRELAUNCH:-0}" = 1 ]; then  # kit-common practice: print what will run, refuse what doesn't match the intent
  I=$HERE/wick-intent.txt; bad=()
  [ -f "$I" ] || { echo "PRELAUNCH REFUSED: no $I"; exit 1; }
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "brain: $HF_MODEL (commit recorded at download)   canary: $CANARY   cap: \$$CAP_USD"
  echo "sizes: $SIZES   rounds: $ROUNDS   held-out sets: $SETS   Hessian text: $CHUNKS x $CTX   layers: $LAYERS"
  for s in $SIZES; do stock_type "$s" > /dev/null || bad+=("size $s"); echo "  size $s: $(rows_for "$s")"; done; echo "  ladders: $LADDER bits   tree: $TREE"; echo "  FRAME (ceiling): one round"
  echo "tuning sets for calibration and heal: $DEV_SETS (DEV_N $DEV_N); held-out sets only score"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  [ "$CANARY" = 1 ] || [ "$TREE" = 1 ] || { [ -n "$ARMS" ] && [ "$ROUNDS" = 0 ]; } || [ "$ROUNDS" -ge "$(want min_rounds)" ] || bad+=("$ROUNDS rounds, the kit says at least $(want min_rounds)")
  [ "$CANARY" = 1 ] || [ "$TREE" = 1 ] || [ "$SETS" = "$(want sets)" ] || bad+=("held-out sets are '$SETS', the kit says '$(want sets)'")
  for d in $DEV_SETS; do case $d in mail|office|repo) ;; *) bad+=("tuning set $d is not mail, office or repo");; esac; done
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want $([ "$CANARY" = 1 ] && echo canary_cap_usd || { [ "$STOCK_ONLY" = 1 ] && echo stock_cap_usd; } || { [ "$TREE" = 1 ] && echo tree_cap_usd; } || echo cap_usd))" || bad+=("cap \$$CAP_USD is over the kit's")
  [[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("BOB_SHA is not a full commit")
  [ "$TREE" != 1 ] || [ "$CANARY" = 1 ] || [ "$STOCK_ONLY" = 1 ] || [ -n "${HEAL_LESSONS:-}" ] || bad+=("TREE=1 needs HEAL_LESSONS (checked lessons): without them no WQH (healed) file is made")
  for a in $ARMS; do case $a in R|M|W|STAB) ;; *) bad+=("arm $a is not R, M, W or STAB");; esac; done
  [ -z "$ARMS" ] || [ "$NARIQ" = 1 ] || bad+=("ARMS need the plain Hessians too (NARIQ=1; not a tree run)")
  [ -z "$ARMS" ] || [ "$CANARY" = 1 ] || [ -f "$HERE/kit-common/safety.sh" ] || bad+=("ARMS runs go through kit-common/safety.sh (zip the kit with make-kit-zip.sh)")
  [ -z "$ARMS" ] || [ "$CANARY" = 1 ] || python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want arms_cap_usd)" || bad+=("cap \$$CAP_USD is over the arms run's \$$(want arms_cap_usd)")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
[[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "set BOB_SHA to the full MouseWurX/Bob commit with pod/trellis/wick-small.sh"; exit 1; }
PRELAUNCH=1 bash "$0" || exit 1   # the pod checks itself first too

mkdir -p "$OUT" "$W" "$KEEP"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "WICK FAILED $1"; exit 1; }
T0=$(date +%s); LAST=$T0
step() { local now; now=$(date +%s); echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $*" | tee -a "$OUT/steps.log"; LAST=$now; }
( while sleep 15; do nvidia-smi --query-gpu=index,temperature.gpu,clocks.sm,power.draw,utilization.gpu,memory.used,clocks_event_reasons.active --format=csv,noheader 2>/dev/null | sed "s/^/$(date -u +%H:%M:%S) /"; done >> "$OUT/gpu-log.csv" ) &
GL=$!; trap 'kill $GL 2>/dev/null' EXIT
# 6 Dec: arms runs go through the shared rental safety (dollar cap, live pack of $OUT, stall watchdog: nothing new in
# $OUT for KC_STALL_SECS stops the pod); its exit trap (final pack) runs after the card logger is stopped
if [ -n "$ARMS" ] && [ -f "$HERE/kit-common/safety.sh" ]; then KC=$HERE/kit-common; source "$KC/safety.sh"; kc_safety_start "$OUT" || fail "safety start"
  KCT=$(trap -p EXIT | sed "s/^trap -- '//; s/' EXIT\$//"); trap "kill $GL 2>/dev/null; $KCT" EXIT; fi

step tools
command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
if ! { ldconfig -p | grep -q libXrender.so.1 && ldconfig -p | grep -q libxkbcommon.so.0 && ldconfig -p | grep -q libGL.so.1 && command -v zip >/dev/null; }; then
  { apt-get update -q || apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends zip unzip \
      libx11-6 libxext6 libxrender1 libxfixes3 libxi6 libxxf86vm1 libxkbcommon0 libxcb1 libsm6 libice6 libgl1 libegl1 libglu1-mesa; } >>"$OUT/apt.log" 2>&1
  for l in libXrender.so.1 libxkbcommon.so.0 libGL.so.1; do ldconfig -p | grep -q "$l" || { tail -5 "$OUT/apt.log"; fail "apt: $l missing (apt.log)"; }; done
fi
python3 -c 'import torch; assert torch.cuda.is_available()' 2>/dev/null || fail "torch with CUDA missing (use a PyTorch CUDA devel image)"
command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
TV=$(python3 -c 'import torch; print(torch.__version__)'); echo "torch==$TV" > "$W/pip-keep.txt"
python3 -c 'import sys, torch; v = tuple(int(x) for x in torch.__version__.split("+")[0].split(".")[:2]); sys.exit(v < (2, 6) or sys.version_info < (3, 11))' ||
  fail "transformers 5.24.1 needs torch 2.6+ and Python 3.11+ (this image: torch $TV, $(python3 -V))"
pip install -q -c "$W/pip-keep.txt" numpy sentencepiece protobuf safetensors "transformers==5.24.1" "jinja2>=3.1.6" accelerate huggingface_hub hf_transfer ninja >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail "pip (with the image's torch $TV kept)"; }
NV=$(nvcc --version | grep -o 'release [0-9]*\.[0-9]*' | cut -d' ' -f2); TC=$(python3 -c 'import torch; print(torch.version.cuda)')
[ "${NV%%.*}" = "${TC%%.*}" ] || fail "nvcc is CUDA $NV but torch was built for CUDA $TC"
# the brain's repo is checked before the 20-minute build, so a wrong or gated name costs a minute, not the build
python3 -c "import sys; from huggingface_hub import HfApi; i = HfApi().model_info(sys.argv[1], files_metadata=False); fs = [f.rfilename for f in i.siblings]; assert any(f.endswith('.safetensors') for f in fs), 'no safetensors'; assert 'config.json' in fs, 'no config.json'; print('brain repo', sys.argv[1], i.sha)" "$HF_MODEL" >> "$S" 2>"$OUT/brain-repo.log" || { tail -3 "$OUT/brain-repo.log"; fail "brain repo $HF_MODEL (missing, gated or no full weights)"; }
python3 -c 'import torch, transformers; print("torch", torch.__version__, "cuda", torch.version.cuda, "transformers", transformers.__version__)' | tee -a "$S"
nvidia-smi --query-gpu=index,name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
NGPU=${NGPU:-$(nvidia-smi -L | wc -l)}; say "cards: $NGPU x $(sed -n 2p "$OUT/gpu.txt"), RAM $(free -g | awk '/Mem/{print $2}') GB, disk free $(df -BG --output=avail "$W" | tail -1)"
ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
# 1 Dec (canary 4b stopped here on a kept pod: 37 GB free, but most of the rest was this test's own files from canary 4):
# the space the whole test needs counts what this test already has on disk (W, KEEP, OUT) as well as what is free
HAVE=$(du -sBG "$W" "$KEEP" "$OUT" 2>/dev/null | awk '{s += $1} END {print s + 0}'); FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)
# 2 Dec (full run 2 filled its 100 GB volume while saving Hessians): the two Hessian sets of every layer are ~38 GB each
# (float32 H_in and H_out, ~1.2 GB a layer for the 4B), on top of ~30 GB of brain, frame, files and build, so the full run
# needs 160 GB; the canary (2 layers) still needs 60
NEED=$([ "$CANARY" = 1 ] && echo 60 || { [ "$STOCK_ONLY" = 1 ] && echo 100; } || { [ "$TREE" = 1 ] && echo 300; } || echo 160)  # tree: 13 sizes x 3 files + 6 ladders
[ $((FREE + HAVE)) -ge "$NEED" ] || fail "under $NEED GB free disk ($FREE GB free + $HAVE GB this test already has; use a bigger volume)"

step "Bob tools ($BOB_SHA) + engine patches ($ENGINE_SHA) + llama.cpp converter ($UPSTREAM_SHA)"
for x in bob:$BOB_SHA eng:$ENGINE_SHA; do d=$W/${x%%:*}; sha=${x#*:}
  [ "$(git -C "$d" rev-parse HEAD 2>/dev/null)" = "$sha" ] && continue
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$d" fetch -q --depth 1 origin "$sha" && git -C "$d" checkout -q FETCH_HEAD || fail "fetch $x"
  [ "$(git -C "$d" rev-parse HEAD)" = "$sha" ] || fail "sha $x"
done
U=$W/upstream
if [ "$(git -C "$U" rev-parse HEAD 2>/dev/null)" != "$UPSTREAM_SHA" ]; then
  rm -rf "$U"; git init -q "$U" && git -C "$U" remote add origin https://github.com/ggml-org/llama.cpp.git &&
    git -C "$U" fetch -q --depth 1 origin "$UPSTREAM_SHA" && git -C "$U" checkout -q FETCH_HEAD || fail "fetch llama.cpp converter"
fi
P=$W/bob/app/model-lab/forge/pod; TP=$P/trellis

step "trellis kernel self-test, ${LADDER// /,} bits (CUDA vs torch)"
[ "$STOCK_ONLY" = 1 ] || python3 "$TP/trl_selftest.py" --bits "${LADDER// /,}" --out "$OUT/selftest.json" --tune "$OUT/tune.json" 2>&1 | tee -a "$S" | tail -12; [ "${PIPESTATUS[0]}" = 0 ] || fail selftest
export TRL_TUNE="$OUT/tune.json"

step "Lamplight build (llama.cpp $TAG + every patch, CUDA $ARCH)"
B=$W/ll/build/bin
if [ ! -x "$B/llama-perplexity" ] || [ ! -x "$B/llama-server" ] || [ ! -x "$B/llama-bench" ]; then
  rm -rf "$W/ll"; git clone -q --depth 1 --branch "$TAG" https://github.com/ggml-org/llama.cpp.git "$W/ll" || fail llama-clone
  [ "$(git -C "$W/ll" rev-parse HEAD)" = "$LLAMA_SHA" ] || fail "llama.cpp $TAG is not $LLAMA_SHA"
  for p in "$W/eng/app/engine/patches/"*.patch; do git -C "$W/ll" apply "$p" || fail "patch $(basename "$p")"; done
  sed -i "s/set(BUILD_NUMBER \${COUNT})/set(BUILD_NUMBER ${TAG#b})/" "$W/ll/cmake/build-info.cmake"
  cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-completion llama-imatrix llama-server llama-bench >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }
fi
export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}; export PYTHONPATH=$W/ll/gguf-py:${PYTHONPATH:-}
"$B/llama-perplexity" --list-devices 2>&1 | tee "$OUT/devices.txt" | grep -q CUDA || fail "the engine sees no CUDA card"
python3 -c "import gguf; gguf.GGMLQuantizationType.TRL1" || fail "gguf-py without trellis types"

step "full-size brain $HF_MODEL"
export HF_HUB_ENABLE_HF_TRANSFER=1
# 6 Dec (the owner, after the Dec 4 rerun lost $21 to a download that crawled for 3 hours): the download stops itself when
# the folder grows less than DL_MIN_MB in any DL_WINDOW_S (default 200 MB in 3 min); a finished download ends the watch
dl_guard() { local d=$1 pid=$2 last now; last=$(du -sm "$d" 2>/dev/null | cut -f1); last=${last:-0}
  while kill -0 "$pid" 2>/dev/null; do sleep "${DL_WINDOW_S:-180}"; kill -0 "$pid" 2>/dev/null || break
    now=$(du -sm "$d" 2>/dev/null | cut -f1); now=${now:-0}
    if [ $((now - last)) -lt "${DL_MIN_MB:-200}" ]; then echo "download crawl: $((now - last)) MB in ${DL_WINDOW_S:-180} s (under ${DL_MIN_MB:-200} MB): stopped" >> "$OUT/download.txt"; kill "$pid"; return; fi
    last=$now; done; }
mkdir -p "$W/hf"
python3 - "$HF_MODEL" "$W/hf" > "$OUT/download.txt" 2>&1 <<'PY' &
import sys
from huggingface_hub import HfApi, snapshot_download
sha = HfApi().model_info(sys.argv[1]).sha
snapshot_download(sys.argv[1], revision=sha, local_dir=sys.argv[2], allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "*.jinja", "LICENSE*"])
print(f"{sys.argv[1]} revision {sha}")
PY
DLP=$!; dl_guard "$W/hf" "$DLP" & DLG=$!
wait "$DLP"; DLS=$?; kill "$DLG" 2>/dev/null
[ "$DLS" = 0 ] || { tail -3 "$OUT/download.txt"; fail download; }
say "$(tail -1 "$OUT/download.txt")"
REF=$W/ref-bf16.gguf
[ -s "$REF" ] || PYTHONPATH=$U/gguf-py python3 "$U/convert_hf_to_gguf.py" "$W/hf" --outtype bf16 --outfile "$REF" > "$OUT/convert.log" 2>&1 || { tail -5 "$OUT/convert.log"; fail convert; }
say "BF16 GGUF: $(du -BM "$REF" | cut -f1)"
# 1 Dec (canary 3): blocks past the brain's own layers are its next-word (MTP) layer, which neither llama-imatrix nor the
# Hugging Face Hessian pass ever runs: "every layer" means the brain's own layers only
NL=$(python3 -c "import json,sys; c=json.load(open(sys.argv[1])); c=c.get('text_config', c); print(int(c['num_hidden_layers']))" "$W/hf/config.json") || fail "config.json: no num_hidden_layers"
[ "$LAYERS" = "[0-9]+" ] && LAYERS=$(seq -s '|' 0 $((NL - 1))) && MATCH="^blk\.($LAYERS)\.($CODED)\.weight\$" &&
  MATCH_W="^blk\.($LAYERS)\.($CODED_W)\.weight\$" && MATCH_H="^blk\.($LAYERS)\.($CODED_H)\.weight\$"
# 6 Dec (review of the WickBook kit: "if hess_hf fails to match one, the ladder quietly drops it"): the coded count is
# checked against what the brain must have, when given
for x in "$MATCH=${EXPECT_CODED:-}" "$MATCH_W=${EXPECT_CODED_W:-}"; do want=${x##*=}; [ -n "$want" ] || continue
  got=$(python3 -c "import re, sys, gguf; m = re.compile(sys.argv[2]); print(sum(1 for t in gguf.GGUFReader(sys.argv[1]).tensors if m.match(t.name)))" "$REF" "${x%=*}")
  [ "$got" = "$want" ] || fail "coded set ${x%=*} has $got tensors in this brain, the kit expects $want"; done
# the coded tensors this brain has (a name the regex doesn't find would make every row equal)
python3 - "$REF" "$MATCH" <<'PY' | tee -a "$S" || fail "no tensor matches the coded set"
import collections, re, sys, gguf
r = gguf.GGUFReader(sys.argv[1]); m = re.compile(sys.argv[2])
hit = [t for t in r.tensors if m.match(t.name)]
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
KLD_BASE=$W/kld-cache/kld.base.kld bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" > "$OUT/kld-ref.log" 2>&1 && [ -s "$W/kld-cache/kld.base.kld" ] || { tail -5 "$OUT/kld-ref.log"; fail "BF16 in Lamplight"; }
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
  GGUF="$FRAME" TOKENIZER="$HFB" PLAIN="$TR" TOKENS=$((CHUNKS * CTX)) TOOL_SHARE="$TOOL_SHARE" OUT="$OUT" W="$W" SERVER="$B/llama-server" \
    N_BLENDER="$N_BLENDER" N_UNREAL=0 N_WEB="$N_WEB" DEV_SETS="$DEV_SETS" DEV_N="$DEV_N" UNREAL=off SPANS=1 PARALLEL=4 EMPTY_SCENE=1 bash "$TP/calib/calib-make.sh" > "$OUT/calib-make.log" 2>&1
  grep "^calib" "$OUT/calib-make.log" | while read -r l; do say "$l"; done
  grep -q "^CALIB DONE" "$OUT/calib-make.log" || { rm -f "$OUT/calib.txt"; fail calibration; }
fi
TRH=$OUT/calib.txt; HT=$OUT/heal-lessons.txt
# 3 Dec (the owner: "So there could have been bad tool calls it learned on?"): the heal no longer reads the frame brain's
# own chats of passing jobs (a passing job can hold a wrong call partway through). It reads only lessons Bob's scorers
# passed (HEAL_LESSONS: lessons.jsonl files, comma-separated; never held-out jobs) plus neutral wiki text
# (HEAL_NEUTRAL_SHARE, 0.25). No lessons given: no heal rows
ht=0
if [ -n "${HEAL_LESSONS:-}" ]; then
  [ -s "$OUT/heal-lessons.json" ] || python3 "$TP/heal_lessons.py" --tokenizer "$HFB" --lessons "$HEAL_LESSONS" --neutral "$TR" \
    --neutral-share "${HEAL_NEUTRAL_SHARE:-0.25}" --out "$HT" --check-out "$OUT/heal-lessons-check.txt" --json "$OUT/heal-lessons.json" 2>&1 | tee -a "$S"
  ht=$(python3 -c "import json,sys; print(int(json.load(open(sys.argv[1])).get('heal_tokens') or 0))" "$OUT/heal-lessons.json" 2>/dev/null || echo 0)
fi
# 1 Dec (canary 2: 3180 tokens of passed jobs, under 2 chunks of 2048, so no heal ran): with little text (the canary's
# few tuning jobs) the heal's chunks halve down to 512, so the step still runs; the full run's text fills whole 2048 chunks
HCTX=$CTX; while [ "$ht" -lt $((3 * HCTX)) ] && [ "$HCTX" -gt 512 ]; do HCTX=$((HCTX / 2)); done
HEAL=1; if [ "$ht" -lt $((2 * HCTX)) ]; then say "no heal rows: the checked lessons give $ht tokens, under 2 chunks of $HCTX (HEAL_LESSONS ${HEAL_LESSONS:-not set})"; HEAL=0; else say "heal text: $ht tokens, $((ht / HCTX)) chunks of $HCTX"; fi

if [ "$STOCK_ONLY" != 1 ]; then  # stock-only run: no Hessians
step "Hessians: plain, and WickTrim's (H_out on the brain's own words only), $CHUNKS x $CTX tokens"
H=$W/hess; HM=$W/hess-masked; HR=$W/hess-reply; HA=$W/hess-half-a; HB=$W/hess-half-b
# 1 Dec (canary 2): Hessians made before hess_hf matched Qwen3.5's reordered ssm_out columns lack those tensors: made again
for d in "$H" "$HM"; do [ -s "$d/info.json" ] && [ "$(cat "$d/.hv" 2>/dev/null)" != 2 ] && rm -rf "$d"; done; true
mkdir -p "$H" "$HM"; for d in "$H" "$HM"; do echo 2 > "$d/.hv"; done  # written first, so groups already done survive a rerun
# 2 Dec (full run on the 4B Heretic: out of card memory at the first H_in sum; the canary had 2 layers): the sums of every
# coded tensor (~1.2 GB a layer with H_out) don't fit beside the brain and the backward pass, so the layers are read in
# groups of HESS_GROUP (4) per pass, each group its own process and its own done mark; the same text and chunks every pass
# 3 Dec (hess_hf now also rebuilds fused GGUF tensors such as attn_qkv_gate): only the coded tensors are recorded,
# so tensors this test never codes add no card memory or disk
HESS_GROUP=${HESS_GROUP:-4}
LIST=$(python3 -c "import re, sys; L = sys.argv[1]; print(' '.join(str(i) for i in range(int(sys.argv[2])) if re.fullmatch(L, str(i))))" "$LAYERS" "$NL")
HGROUPS=(); g=(); for i in $LIST; do g+=("$i"); [ ${#g[@]} -ge "$HESS_GROUP" ] && { HGROUPS+=("$(IFS='|'; echo "${g[*]}")"); g=(); }; done; [ ${#g[@]} -gt 0 ] && HGROUPS+=("$(IFS='|'; echo "${g[*]}")")
HDIRS=("$H" "$HM"); [ "$NARIQ" = 1 ] || HDIRS=("$HM")  # tree: WickTrim only reads the masked ones
# 6 Dec arms: R reads the reply-mode spans; STAB the masked spans over even (A) and odd (B) chunks. These three cover only
# the narrow coded set (their rows compare with WICK's), so arm W's extra tensors cost Hessians only in H and HM
if arm R; then [ -s "$OUT/calib.spans-reply.json" ] || fail "arm R: no calib.spans-reply.json (calibration made before 6 Dec: delete calib.txt to make it again)"; HDIRS+=("$HR"); fi
arm STAB && HDIRS+=("$HA" "$HB")
mkdir -p "${HDIRS[@]}"; for d in "${HDIRS[@]}"; do echo 2 > "$d/.hv"; done
say "Hessians in ${#HGROUPS[@]} group(s) of up to $HESS_GROUP layers, ${#HDIRS[@]} pass(es) each"
for d in "${HDIRS[@]}"; do
  for grp in "${HGROUPS[@]}"; do mk="$d/.done-$(echo "$grp" | tr '|' '-')"; [ -f "$mk" ] && continue
    SP=(); HC_=$CODED_H
    case $d in "$HM") SP=(--spans "$OUT/calib.spans.json");; "$HR") SP=(--spans "$OUT/calib.spans-reply.json"); HC_=$CODED;;
      "$HA") SP=(--spans "$OUT/calib.spans.json" --half A); HC_=$CODED;; "$HB") SP=(--spans "$OUT/calib.spans.json" --half B); HC_=$CODED;; esac
    log="$OUT/$(basename "$d").log"
    hp() { timeout $((STEP_MIN * 60)) python3 "$TP/hess_hf.py" --model "$HFB" --text "$TRH" "${SP[@]}" --out "$d" --chunks "$CHUNKS" --ctx "$CTX" \
      --devices "$NGPU" --match-gguf "$REF" --only "^blk\.($1)\.($HC_)\.weight\$" >> "$log" 2>&1; }
    if ! hp "$grp"; then
      # out of card memory with this group: each of its layers alone, once
      grep -q "OutOfMemoryError" "$log" || { tail -5 "$log"; fail "$(basename "$d") (layers $grp)"; }
      say "Hessians: layers $grp out of card memory together; one layer at a time"
      for one in $(echo "$grp" | tr '|' ' '); do hp "$one" || { tail -5 "$log"; fail "$(basename "$d") (layer $one)"; }; done
    fi
    touch "$mk"
  done
done
for d in "${HDIRS[@]}"; do echo 2 > "$d/.hv"; done
[ "$NARIQ" = 1 ] || H=$HM
say "WickTrim mask: $(grep -h 'spans:' "$OUT/hess-masked.log" | tail -1); $(python3 -c "import json,sys; r=json.load(open(sys.argv[1])); print('calls masked', r.get('mask_calls_masked'), ', kept whole', r.get('mask_calls_kept_whole'))" "$OUT/calib.json")"
fi

run() {  # run <codes dir> <bits> <mode> [args]: one trl_run over every card
  local C=$1 k=$2 m=$3; shift 3
  [ -s "$C/report.tsv" ] && [ "$(cat "$C/.args" 2>/dev/null)" = "$k $m $* ${HH:-$H} ${RM:-$MATCH}" ] && return 0
  # 4 Dec (tree run: cuda:0 out of memory in the 1-bit ladder after the other cards finished): a folder without
  # report.tsv is kept, since trl_run skips every tensor whose .npz is written, so a rerun resumes
  mkdir -p "$C"
  timeout $((STEP_MIN * 60)) python3 "$TP/trl_run.py" --weights "$REF" --hess "${HH:-$H}" --out "$C" --bits "$k" --mode "$m" --devices "$NGPU" \
    --match "${RM:-$MATCH}" "$@" > "$OUT/$(basename "$C").log" 2>&1 || { tail -5 "$OUT/$(basename "$C").log"; fail "trellis $(basename "$C")"; }
  echo "$k $m $* ${HH:-$H} ${RM:-$MATCH}" > "$C/.args"; cp "$C/report.tsv" "$OUT/report-$(basename "$C").tsv"
  say "$(basename "$C"): $(awk -F'\t' '{n++; d+=$6; b+=$9} END{printf "%d tensors, drift estimate %.4g, %.3f GB", n, d, b/1e9}' "$C/report.tsv")"
}
MASKDIRS=(); RMASKDIRS=(); AMASKDIRS=(); BMASKDIRS=(); if [ "$STOCK_ONLY" != 1 ]; then
for k in $LADDER; do
  if [ "$NARIQ" = 1 ]; then step "trellis $k bits, LDLQ (drift measured on every Hessian set)"
    H2="$HM"; O2="$W/mask-ldlq-$k"
    arm R && { H2="$H2,$HR"; O2="$O2,$W/rmask-ldlq-$k"; RMASKDIRS+=("$W/rmask-ldlq-$k"); }
    arm STAB && { H2="$H2,$HA,$HB"; O2="$O2,$W/amask-ldlq-$k,$W/bmask-ldlq-$k"; AMASKDIRS+=("$W/amask-ldlq-$k"); BMASKDIRS+=("$W/bmask-ldlq-$k"); }
    RM=$MATCH_H run "$W/codes-ldlq-$k" $k ldlq --hess2 "$H2" --out2 "$O2" --hess2-partial; MASKDIRS+=("$W/mask-ldlq-$k")
  else step "trellis $k bits, LDLQ (masked Hessians)"; run "$W/codes-ldlq-$k" $k ldlq --tiles "${LADDER_TILES:-2048}"; MASKDIRS+=("$W/codes-ldlq-$k"); fi
done
fi
PLAINDIRS=(); for k in $LADDER; do PLAINDIRS+=("$W/codes-ldlq-$k"); done
# tree: each row's bits per weight = its coded bytes x 8 / the coded weights (the graph's x; the word table and head,
# kept at the stock file's types, are left out, as the owner asked on 3 Dec)
CODED_N=$(python3 - "$REF" "$MATCH" <<'PY'
import re, sys, gguf
r = gguf.GGUFReader(sys.argv[1]); m = re.compile(sys.argv[2]); print(sum(int(t.n_elements) for t in r.tensors if m.match(t.name)))
PY
) || fail "coded weight count"

# the stock files first: their coded bytes set every size's budget
step "stock yardsticks: llama-quantize with an imatrix from the same calibration text"
IM=$W/imatrix.gguf
[ -s "$IM" ] || "$B/llama-imatrix" -m "$FRAME" -f "$TRH" -c "$CTX" --chunks "$CHUNKS" -ngl 99 -o "$IM" > "$OUT/imatrix.log" 2>&1 || fail imatrix
coded_bytes() { python3 - "$1" "${2:-$MATCH}" <<'PY'
import re, sys, gguf
r = gguf.GGUFReader(sys.argv[1]); m = re.compile(sys.argv[2].replace(r"\.weight$", r"\.(weight|trellis_s16|trellis_pre|trellis_post)$"))
print(sum(int(t.n_bytes) for t in r.tensors if m.match(t.name)))
PY
}
declare -A BUDGET BUDGET_W
# 1 Dec (canary 3: "Missing importance matrix for tensor blk.32.attn_k.weight", the MTP layer): before quantizing, every
# tensor the imatrix doesn't cover is listed (imatrix_gaps.py). A coded tensor among them stops the run (the stock budget
# would be wrong); any other one (the MTP layer) stays at q8_0, as in the frame, the same in every row
GAPS=(); mapfile -t GAPS < <(PYTHONPATH=$U/gguf-py python3 "$P/imatrix_gaps.py" --model "$REF" --imatrix "$IM" 2>"$OUT/imatrix-gaps.txt") || fail "imatrix gaps"
python3 - "$MATCH" "${GAPS[@]}" <<'PY' >> "$OUT/imatrix-gaps.txt" || { cat "$OUT/imatrix-gaps.txt"; fail "a coded tensor has no importance data"; }
import re, sys
m = re.compile(sys.argv[1]); names = [a.split("$=")[0].lstrip("^").replace("\\.", ".") for a in sys.argv[2:] if a != "--tensor-type"]
bad = [n for n in names if m.match(n)]
if bad: sys.exit(f"coded tensors the imatrix doesn't cover: {bad[:5]}")
print(f"{len(names)} uncovered tensor(s) outside the coded set stay at q8_0")
PY
say "imatrix: $(head -1 "$OUT/imatrix-gaps.txt" | cut -c1-200)"
SIZES_DONE=""
for s in $SIZES; do T=$(stock_type "$s") || fail sizes; F=$KEEP/STOCK-$T.gguf
  [ -s "$F" ] || "$B/llama-quantize" --imatrix "$IM" "${GAPS[@]}" --token-embedding-type "$EMB_TYPE" --output-tensor-type "$HEAD_TYPE" "$REF" "$F" "$T" "$JOBS" > "$OUT/quant-$T.log" 2>&1 || fail "quant $T"
  BUDGET[$s]=$(coded_bytes "$F"); say "size $s: STOCK-$T coded linears ${BUDGET[$s]} bytes (the budget every file of this size spends)"
  arm W && { BUDGET_W[$s]=$(coded_bytes "$F" "$MATCH_W"); say "size $s: with attn_qkv_gate (arm W) ${BUDGET_W[$s]} bytes"; }
done

NC=()
if [ "$STOCK_ONLY" != 1 ]; then  # stock-only run: no WickTrim sizes
for s in $SIZES; do
  b=${BUDGET[$s]}; ST0=$(date +%s)
  if [ "$NARIQ" = 1 ]; then
  step "size $s: NariQ YAQA by part (plain drift) in $b bytes"
  python3 "$TP/trl_parts.py" --codes "${PLAINDIRS[@]}" --match "$MATCH" --budget-bytes "$b" --out "$OUT/plan-nariq-$s.tsv" --report "$OUT/parts-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "parts $s"
  run "$W/codes-nariq-$s" 2 yaqa --plan "$OUT/plan-nariq-$s.tsv"
  NC+=("NARIQ-$s=codes-nariq-$s"); fi
  step "size $s: WickTrim (masked drift) in $b bytes"
  python3 "$TP/wick_plan.py" --codes "${MASKDIRS[@]}" --match "$MATCH" --budget-bytes "$b" --out "$OUT/plan-wick-$s.tsv" --report "$OUT/wick-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "wick plan $s"
  HH=$HM run "$W/codes-wick-$s" 2 yaqa --plan "$OUT/plan-wick-$s.tsv"
  NC+=("WICK-$s=codes-wick-$s")
  if arm R; then step "size $s: arm R, every word the brain wrote counts (NariQ's rule), in $b bytes"
    python3 "$TP/wick_plan.py" --codes "${RMASKDIRS[@]}" --match "$MATCH" --budget-bytes "$b" --out "$OUT/plan-wickr-$s.tsv" --report "$OUT/wickr-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "arm R plan $s"
    HH=$HR run "$W/codes-wickr-$s" 2 yaqa --plan "$OUT/plan-wickr-$s.tsv"; NC+=("WICKR-$s=codes-wickr-$s"); fi
  if arm M; then step "size $s: arm M, the larger of the masked and plain drift, in $b bytes"
    python3 "$TP/wick_plan.py" --codes "${MASKDIRS[@]}" --codes2 "${PLAINDIRS[@]}" --combine max --match "$MATCH" --budget-bytes "$b" --out "$OUT/plan-wickm-$s.tsv" --report "$OUT/wickm-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "arm M plan $s"
    HH=$HM run "$W/codes-wickm-$s" 2 yaqa --plan "$OUT/plan-wickm-$s.tsv"; NC+=("WICKM-$s=codes-wickm-$s"); fi
  if arm W; then step "size $s: arm W, attn_qkv_gate coded too, in ${BUDGET_W[$s]} bytes"
    python3 "$TP/wick_plan.py" --codes "${MASKDIRS[@]}" --match "$MATCH_W" --budget-bytes "${BUDGET_W[$s]}" --out "$OUT/plan-wickw-$s.tsv" --report "$OUT/wickw-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "arm W plan $s"
    HH=$HM RM=$MATCH_W run "$W/codes-wickw-$s" 2 yaqa --plan "$OUT/plan-wickw-$s.tsv"; NC+=("WICKW-$s=codes-wickw-$s"); fi
  if arm STAB; then step "size $s: plan stability (two halves of the text)"
    python3 "$TP/plan_stability.py" --a "${AMASKDIRS[@]}" --b "${BMASKDIRS[@]}" --codes "${PLAINDIRS[@]}" --match "$MATCH" --budget-bytes "$b" --out "$OUT/stability-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "stability $s"; fi
  if [ "$HEAL" = 1 ]; then
    step "size $s: heal WICK-$s's side vectors on checked lessons (same size, same speed)"
    HC=$W/codes-heal-wick-$s
    if [ ! -s "$HC/heal-report.json" ]; then
      tail -c 3000000 "$TR" > "$W/heal-ceiling.txt"
      CHK=(); [ -s "$OUT/heal-lessons-check.txt" ] && CHK=(--check-text "$OUT/heal-lessons-check.txt")
      rm -rf "$HC"; python3 "$TP/heal_trl.py" --model "$HFB" --codes "$W/codes-wick-$s" --gguf "$REF" --text "$HT" --out "$HC" --devices "$NGPU" \
        --ctx "$HCTX" --chunks "$CHUNKS" "${CHK[@]}" --ceiling-text "$W/heal-ceiling.txt" --ceiling "$HEAL_CEILING" > "$OUT/heal-$s.log" 2>&1 || { tail -5 "$OUT/heal-$s.log"; fail "heal $s"; }
    fi
    cp "$HC/heal-report.json" "$OUT/heal-report-$s.json"; say "$(grep '^heal_trl: \(healed\|NOT\)' "$OUT/heal-$s.log" 2>/dev/null | tail -1)"
    NC+=("HEAL-WICK-$s=codes-heal-wick-$s")
  fi
  SIZES_DONE="$SIZES_DONE $s"
  # tree: stop between sizes when the next one (at this one's time) plus the measuring at the end won't fit the cap
  if [ "$TREE" = 1 ]; then now=$(date +%s); n_left=$(( $(echo $SIZES | wc -w) - $(echo $SIZES_DONE | wc -w) ))
    est=$(python3 -c "import sys; e, st, rate = map(float, sys.argv[1:4]); print(f'{(e + st + 1800 + 120 * 3 * len(sys.argv[4].split())) / 3600 * rate:.2f}')" "$((now - T0))" "$((now - ST0))" "$RATE_USD_H" "$SIZES_DONE x")
    say "cost check after $s: size took $(( (now - ST0) / 60 )) min; about \$$est with one more size and the measuring (cap \$$CAP_USD)"
    if [ "$n_left" -gt 0 ] && python3 -c "import sys; sys.exit(float(sys.argv[1]) <= float(sys.argv[2]))" "$est" "$CAP_USD"; then
      say "STOPPED EARLY: $n_left size(s) left out to stay under the \$$CAP_USD cap (done:$SIZES_DONE)"; break
    fi
  fi
done
fi; [ "$STOCK_ONLY" = 1 ] && SIZES_DONE=" $SIZES"
SIZES=${SIZES_DONE# }

ROWS=()
for s in $SIZES; do ROWS+=("STOCK-$(stock_type "$s")=$KEEP/STOCK-$(stock_type "$s").gguf"); done
for T in ${EXTRA_STOCK:-}; do [[ " ${ROWS[*]} " == *" STOCK-$T="* ]] && continue; F=$KEEP/STOCK-$T.gguf
  # llama.cpp's own choices for the word table and head here (the owner: "normal Q quantization"), unlike the WQH sizes'
  # stock files, which share the frame's so only the coded linears differ
  [ -s "$F" ] || "$B/llama-quantize" --imatrix "$IM" "${GAPS[@]}" "$REF" "$F" "$T" "$JOBS" > "$OUT/quant-$T.log" 2>&1 || { say "stock $T: llama-quantize failed (left out)"; continue; }
  ROWS+=("STOCK-$T=$F"); done
# 1 Dec (canary 4: WICK-2 5.3 GB vs NARIQ-2 4.4 GB on disk at the same coded bytes, and every row Q8 outside the coded set
# while the stock file is IQ2 there): each row is written into its own size's stock file, so everything outside the coded
# linears is the stock file's own bytes and only the coded linears differ
for nc in "${NC[@]}"; do N=${nc%%=*}; BASEF=$KEEP/STOCK-$(stock_type "${N##*-}").gguf
  step "write $N (into $(basename "$BASEF"))"
  [ "$(cat "$KEEP/$N.base" 2>/dev/null)" = "$(basename "$BASEF")" ] || rm -f "$KEEP/$N.gguf"
  [ -s "$KEEP/$N.gguf" ] || python3 "$TP/trl_write.py" --base "$BASEF" --codes "$W/${nc#*=}" --out "$KEEP/$N.gguf" >> "$OUT/write.log" 2>&1 || fail "write $N"
  echo "$(basename "$BASEF")" > "$KEEP/$N.base"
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
  SF=$KEEP/STOCK-$(stock_type "$s").gguf; bud=${BUDGET[$s]}; cb=$(coded_bytes "$F")
  [[ "$N" == WICKW-* ]] && { bud=${BUDGET_W[$s]}; cb=$(coded_bytes "$F" "$MATCH_W"); }
  v=$(python3 -c "
import sys; cb, b, fs, ss = map(int, sys.argv[1:5]); r = cb / b - 1; rest = (fs - cb) / (ss - b) - 1
w = 'over budget' if r > 0.005 else 'far under budget' if r < -0.05 else 'rest differs' if abs(rest) > 0.005 else 'under budget (a handicap for this row)' if r < -0.01 else 'ok'
print(f'{w}: coded {r:+.2%} of the budget, rest of the file {rest:+.2%} of the stock file\'s')" "$cb" "$bud" "$(stat -c %s "$F")" "$(stat -c %s "$SF")")
  say "$N: file $(stat -c %s "$F") bytes, coded linears $cb bytes (budget $bud): $v"
  case "$v" in over*|far*|rest*) fail "$N is not the same size as its stock file ($v)";; esac
done
ROWS+=("FRAME=$FRAME")
step "KLD against BF16 (recorded, decides nothing)"
KLD_BASE=$W/kld-cache/kld.base.kld bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" "${ROWS[@]}" > "$OUT/kld.log" 2>&1 || fail kld
tee -a "$S" < "$OUT/kld/kld.tsv"
if [ -s "$OUT/calib-test.txt" ]; then
  KLD_BASE=$W/kld-cache/kld-tools.base.kld bash "$P/kld_check.sh" "$REF" "$OUT/calib-test.txt" "$OUT/kld-tools" "$B/llama-perplexity" "${ROWS[@]}" > "$OUT/kld-tools.log" 2>&1 && sed 's/^/tools: /' "$OUT/kld-tools/kld.tsv" | tee -a "$S" || say "tool-work KLD did not run"
fi
step "speed of every file (Fable review: a smaller file that is slower is not a win)"
for nf in "${ROWS[@]}"; do N=${nf%%=*} F=${nf#*=}
  "$B/llama-bench" -m "$F" -p 512 -n 128 -ngl 99 -fa 1 -r 2 -o csv > "$OUT/bench-$N.csv" 2>/dev/null &&
    say "$N speed: $(python3 -c "import csv,sys; r=list(csv.DictReader(open(sys.argv[1]))); print(', '.join(('read' if int(x['n_prompt']) else 'write') + ' %.0f t/s' % float(x['avg_ts']) for x in r))" "$OUT/bench-$N.csv")" || say "$N speed: llama-bench failed"
  say "$N: The capital of France is$("$B/llama-completion" -m "$F" -p "The capital of France is" -n 12 --temp 0 -no-cnv --no-display-prompt -ngl 99 2>/dev/null | tr '\n' ' ' | head -c 120)"
done
(cd "$KEEP" && sha256sum *.gguf > "$OUT/keep-sha256.txt")
# tree: one row per file for the shared quant graph (quant-graph/points.tsv: model, family, name, bpw, ppl_loss_pct, mean_kld)
python3 - "$OUT" "$HF_MODEL" "$CODED_N" "$REF" "$MATCH" "${ROWS[@]}" > "$OUT/points-add.tsv" <<'PY' && say "graph rows: $OUT/points-add.tsv" || say "graph rows failed"
import csv, os, re, sys, gguf
out, model, n, ref, match = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4], sys.argv[5]
m = re.compile(match.replace(r"\.weight$", r"\.(weight|trellis_s16|trellis_pre|trellis_post)$"))
kld = {}
for line in open(f"{out}/kld/kld.tsv"):
    f = line.rstrip("\n").split("\t")
    if f and not f[0].startswith("#") and len(f) >= 5: kld[f[0]] = f
print("model\tfamily\tname\tbpw\tppl_loss_pct\tmean_kld\tsize_gb")
for nf in sys.argv[6:]:
    name, path = nf.split("=", 1)
    if name not in kld: continue
    fam = "q8" if name == "FRAME" else "stock-imatrix" if name.startswith("STOCK") else "wqh" if name.startswith("HEAL") else "wick" if name.startswith("WICK") else "other"
    bpw = 8.5 if name == "FRAME" else sum(int(t.n_bytes) for t in gguf.GGUFReader(path).tensors if m.match(t.name)) * 8 / n
    # the owner, 3 Dec: WQH<level>-<size letter>, e.g. WQH2-XXS (bits and GB go in the graph's size legend)
    label = name.replace("HEAL-WICK-", "").replace("_", "-") if fam == "wqh" else name.replace("STOCK-", "") if name.startswith("STOCK-") else "Q8_0 frame" if name == "FRAME" else name
    print(f"{model}\t{fam}\t{label}\t{bpw:.3f}\t{(float(kld[name][4]) - 1) * 100:.3f}\t{kld[name][1]}\t{os.path.getsize(path) / 1e9:.2f}")
print(f"{model}\tfull\tBF16\t16\t0\t0\t{os.path.getsize(ref) / 1e9:.2f}")  # the reference itself, the 0 line every method leads up to
PY
if [ "$ROUNDS" = 0 ]; then step done; say "WICK DONE (no job rounds asked; files in $KEEP)"; exit 0; fi

step "Bob's held-out jobs: $ROUNDS round(s) of $SETS on every file (FRAME once)"
[ -f "$W/lab-bob/app/model-lab/calib-ideas.mjs" ] || fail "jobs: the Lab harness is made by the calibration step"
JR=""; for nf in "${ROWS[@]}"; do [ "${nf%%=*}" = FRAME ] || JR="$JR $nf"; done
# 2 Dec (the owner: no more canaries, the full test under its cap): after each round the cost so far plus the rounds left at
# that round's own time is checked against CAP_USD at RATE_USD_H; when it can't fit, the rounds stop there and the
# verdict is made on the rounds done (said plainly in the summary), instead of the rental running out mid-round
DONE_R=0
for r in $(seq 1 "$ROUNDS"); do
  RT0=$(date +%s)
  RR="${JR# }"; [ "$r" = 1 ] && RR="$RR FRAME=$FRAME"
  ROWS="$RR" LAB="$W/lab-bob/app/model-lab" SERVER="$B/llama-server" BPY="$W/bpy/bin/python" OUT="$OUT/jobs-r$r" PACK="$OUT/jobs-r$r.tgz" \
    SETS="$SETS" UNREAL=off GPUS="$NGPU" bash "$TP/pick/pick-jobs.sh" > "$OUT/jobs-r$r.log" 2>&1
  grep -q "^PICK DONE" "$OUT/jobs-r$r.log" || { tail -5 "$OUT/jobs-r$r.log"; fail "jobs round $r"; }
  say "round $r: $(grep -E '^\| (STOCK|NARIQ|WICK|HEAL|FRAME)' "$OUT/jobs-r$r/pick.md" | awk -F'|' '{gsub(/ /,"",$2); printf "%s %s; ", $2, $(NF-1)}')"
  DONE_R=$r; now=$(date +%s); left=$((ROUNDS - r))
  spent=$(python3 -c "import sys; print(f'{float(sys.argv[1]) / 3600 * float(sys.argv[2]):.2f}')" "$((now - T0))" "$RATE_USD_H")
  est=$(python3 -c "import sys; e, rt, n, rate = map(float, sys.argv[1:5]); print(f'{(e + n * rt) / 3600 * rate + 0.25:.2f}')" "$((now - T0))" "$((now - RT0))" "$left" "$RATE_USD_H")
  say "cost check after round $r: round took $(( (now - RT0) / 60 )) min; \$$spent so far, about \$$est with the $left round(s) left (cap \$$CAP_USD)"
  if [ "$left" -gt 0 ] && python3 -c "import sys; sys.exit(float(sys.argv[1]) <= float(sys.argv[2]))" "$est" "$CAP_USD"; then
    say "STOPPED EARLY: $left more round(s) would pass the \$$CAP_USD cap; the verdict below is on $r round(s), weaker than the $ROUNDS asked"; break
  fi
done
step "the verdict"
python3 "$TP/wick_rounds.py" --out "$OUT" --rounds "$DONE_R" --sizes "$SIZES" > "$OUT/verdict.md" || fail verdict
tee -a "$S" < "$OUT/verdict.md"
step done; say "WICK DONE (files in $KEEP)"
