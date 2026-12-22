#!/usr/bin/env bash
# WickTrim for Mistral 5 Nano (NemoChonk 95B-A7B, MoE, 512 experts top-10), Dec 21 2026. The owner approved WickTrim of
# Nano, Qwen 4 and Glimmer on Dec 21 and asked (Dec 20) to "trim from" the MXFP4 file rather than a BF16 copy.
# How it differs from wick-moe.sh (Qwen 4):
#   - the reference is the brain as Mistral ships it: experts MXFP4, the rest fp8 written as BF16 by Lamplight's converter.
#     No BF16 expert copy exists or is made (it would be ~190 GB and two more cards for nothing)
#   - no PyTorch brain: transformers has no NemoChonk class, so the two-sided (YAQA) statistics can't be made. Each
#     expert's inputs are recorded by Lamplight itself (gsq/x_dump: the rows each expert really gets, MUL_MAT_ID routed),
#     one group of layers per pass, and every expert is rounded with LDLQ on its own H_in. Input side only: unproven in our
#     lab, as we have yet to test whether it keeps WickTrim's edge over stock
#   - coded: the routed experts (ffn_up_exps, ffn_down_exps; almost all of the file). Attention, linear attention, the
#     shared expert, router, hyper-connections and the MTP layer stay as the stock file has them
#   - size 3 only by default (IQ3_XXS budget): Nano ships at ~4.25 bits, so a 4-bit file gains little (owner told Dec 20)
#   - calibration: Bob's tool work + the goal jobs' dev split + wikitext, half and half (calib-make.sh). With no Hugging
#     Face tokenizer the served brain's own counts the words (calib_text.py --tokenizer server); if the tool work fails,
#     the goal jobs + wikitext alone, said in summary.txt
# Dec 21 (owner: "rebuild nemochonk too", on the plain GGUF method the other three use): QUANT=plain (the default).
#   - both sides of the Fisher with no PyTorch brain: H_in from x_dump (as before) and H_out's diagonal from Lamplight's
#     llama-grad-stats (0397-0408: the brain run forward and backward on its own GGUF), counted on the brain's own
#     answers only (grad_text.py markers, --grad-span). A short grad-stats check runs on the real brain before any costly step
#   - every expert tensor priced at each plain type (plain_drift.py; the shipped MXFP4 is one of the types, at no drift),
#     one type per tensor picked at the stock file's exact bytes (plain_plan.py), written by llama-quantize: plain GGUF
#   - uploads as the other kits: canary nothing; full run every file to the public work repo, files that pass to the
#     public release repo with their card and Mistral's licence file
#   CANARY=1 bash wick-nano.sh   -> two MoE layers, few chunks, size 3, nothing uploaded
#   bash wick-nano.sh            -> every MoE layer
#   PRELAUNCH=1 bash wick-nano.sh -> prints what will run and checks it against wick-nano-intent.txt; runs nothing
# Env: OUT, W, KEEP, HF_MODEL, HF_REV (pinned), SIZES ("3"), CHUNKS x CTX, XROWS (rows kept per expert), NGPU, CAP_USD,
#      RATE_USD_H (the rented card's), HF_TOKEN, PRIVATE_REPO, TILES (2048). Ends with "WICK DONE" or "WICK FAILED <step>".
set -uo pipefail
CANARY=${CANARY:-0}
OUT=${OUT:-/workspace/wicknano-results}; W=${W:-/workspace/wicknano}; KEEP=${KEEP:-/workspace/wicknano-keep}; JOBS=${JOBS:-$(nproc)}
HF_MODEL=${HF_MODEL:-mistralai/NemoChonk-Nano-95B-A7B-Preview}; HF_REV=${HF_REV:-}
if [ "$CANARY" = 1 ]; then CHUNKS=${CHUNKS:-24}; export KLD_CHUNKS=${KLD_CHUNKS:-8}; NMOE=${NMOE:-2}; N_BLENDER=${N_BLENDER:-2}; N_WEB=${N_WEB:-1}; DEV_N=${DEV_N:-3}; SIZES=${SIZES:-"3"}
else CHUNKS=${CHUNKS:-192}; export KLD_CHUNKS=${KLD_CHUNKS:-32}; NMOE=${NMOE:-0}; N_BLENDER=${N_BLENDER:-12}; N_WEB=${N_WEB:-6}; DEV_N=${DEV_N:-0}; SIZES=${SIZES:-"3"}; fi
DEV_SETS=${DEV_SETS-"mail office repo"}; TOOL_SHARE=${TOOL_SHARE:-0.5}; NODE_V=${NODE_V:-v22.23.5}
CTX=${CTX:-2048}; export KLD_CTX=${KLD_CTX:-2048}
# Dec 21: the goal jobs' dev split (from the kit, never the blind final split) joins the calibration
# Dec 21 (the owner: "ultra terminal?"): UltraTerminal tasks per split in the calibration (ultra_jobs.py); 0 = none
export ULTRA_N=${ULTRA_N:-$([ "$CANARY" = 1 ] && echo 2 || echo 15)}
export GOAL_JOBS=${GOAL_JOBS:-}; export GOAL_ROUNDS=${GOAL_ROUNDS:-$([ "$CANARY" = 1 ] && echo 1 || echo 2)}
XROWS=${XROWS:-4096}            # rows kept per expert and tensor (512 experts: ~4 GB a tensor at 1024 wide)
LADDER=${LADDER:-$(case " $SIZES " in *" 2 "*) echo "1 2 3 4";; *) echo "2 3 4";; esac)}
TILES=${TILES:-2048}
CAP_USD=${CAP_USD:-$([ "$CANARY" = 1 ] && echo 25 || echo 80)}; RATE_USD_H=${RATE_USD_H:-}
# Dec 21: the same input-side path serves any MoE brain Lamplight runs (NVIDIA Nemotron-Labs-Cascade-3-30B-A3B too):
# INTENT (the intent file), CONVERT_ARGS (converter flags; --mistral-format for Nano, empty for a Hugging Face brain),
# REPO_STEM (the private repos' name)
INTENT=${INTENT:-$(cd "$(dirname "$0")" && pwd)/wick-nano-intent.txt}; CONVERT_ARGS=${CONVERT_ARGS---mistral-format}; REPO_STEM=${REPO_STEM:-Mistral5-Nano}
PRIVATE_REPO=${PRIVATE_REPO:-MouseWurX/$REPO_STEM-WickTrim-work}; export WORK_VISIBILITY=${WORK_VISIBILITY:-public}
OFFPOD=${OFFPOD:-$([ "$CANARY" = 1 ] && echo 0 || echo 1)}; PUBLIC=${PUBLIC:-$([ "$CANARY" = 1 ] && echo 0 || echo 1)}
PUB_STEM=${PUB_STEM:-NemoChonk-Nano-95B-A7B-Preview}; PUBLIC_REPO=${PUBLIC_REPO:-MouseWurX/$PUB_STEM-WickTrim-GGUF}
RELEASE_VISIBILITY=${RELEASE_VISIBILITY:-public}; PUBLISH_VERDICTS=${PUBLISH_VERDICTS:-"pass smaller"}
CARD=${CARD:-cards/mistral5-nano.md}; VIDEO_URL=${VIDEO_URL:-https://www.youtube.com/watch?v=-PIdIcnToFA}; PAPER_URL=${PAPER_URL:-}
QUANT=${QUANT:-plain}
# MXFP4 is what Mistral ships (the reference itself, no drift); types above it would only spend bytes on rounding already done
PLAIN_TYPES=${PLAIN_TYPES:-"IQ2_XXS IQ2_S IQ3_XXS IQ3_S IQ4_XS"}
GRADS=${GRADS:-1}; GRAD_CTX=${GRAD_CTX:-$CTX}
CODED=${CODED:-"ffn_(up|down)_exps"}
BOB_SHA=${BOB_SHA:-}
ENGINE_SHA=${ENGINE_SHA:-2908ea7afd7ee8e646ebdd17bff20d7e5805a32c}   # Lamplight main, Dec 21: nemochonk (PR 140), llama-grad-stats (0397-0408)
HERE=$(cd "$(dirname "$0")" && pwd)
stock_type() { case $1 in 2) echo IQ2_XXS;; 3) echo IQ3_XXS;; 4) echo IQ4_XS;; *) echo "SIZES: $1 is not 2, 3 or 4" >&2; return 1;; esac; }

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$INTENT; bad=()
  [ -f "$I" ] || { echo "PRELAUNCH REFUSED: no $I"; exit 1; }
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  if [ "$QUANT" = plain ]; then echo "method: plain (types $PLAIN_TYPES + the shipped MXFP4); statistics: H_in from x_dump, H_out diagonal from llama-grad-stats $([ "$GRADS" = 1 ] && echo on || echo OFF)"
  else echo "statistics: input side only (x_dump rows -> H_in on the card, LDLQ, drift = squared output error weighted by routed rows)"; fi
  echo "brain: $HF_MODEL @ ${HF_REV:-unpinned}   canary: $CANARY   cap: \$$CAP_USD at \$${RATE_USD_H}/h   sizes: $SIZES   ladder: $LADDER bits (LDLQ)   text: $CHUNKS x $CTX, $XROWS rows an expert"
  for s in $SIZES; do echo "  size $s: STOCK-$(stock_type "$s") WICK-$s"; done
  echo "uploads: $PUBLISH_VERDICTS files -> $PUBLIC_REPO (PUBLIC=$PUBLIC, $RELEASE_VISIBILITY, card $CARD), every file -> $PRIVATE_REPO ($WORK_VISIBILITY, off-pod saves $([ "$OFFPOD" = 1 ] && echo on || echo off))"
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
[[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "set BOB_SHA to the full MouseWurX/Bob commit with pod/trellis/wick-nano.sh"; exit 1; }
PRELAUNCH=1 bash "$0" || exit 1

mkdir -p "$OUT" "$W" "$KEEP"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "WICK FAILED $1"; exit 1; }
PENDING=(); miss() { PENDING+=("$1"); say "upload pending: $1 (offpod.log); the file stays on the pod"; }
T0=$(date +%s); LAST=$T0
step() { local now; now=$(date +%s); echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $*" | tee -a "$OUT/steps.log"; LAST=$now; }
( while sleep 15; do nvidia-smi --query-gpu=index,temperature.gpu,clocks.sm,power.draw,utilization.gpu,memory.used --format=csv,noheader 2>/dev/null | sed "s/^/$(date -u +%H:%M:%S) /"; done >> "$W/gpu-log.csv" ) &   # outside $OUT, or its growth hides a stall from the watchdog
GL=$!; trap 'kill $GL 2>/dev/null' EXIT

step tools
command -v cmake >/dev/null && command -v git >/dev/null && command -v zip >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential zip unzip >"$OUT/apt.log" 2>&1; } || fail tools
python3 -c 'import torch; assert torch.cuda.is_available()' 2>/dev/null || fail "torch with CUDA missing (use a PyTorch CUDA devel image)"
command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
TV=$(python3 -c 'import torch; print(torch.__version__)'); echo "torch==$TV" > "$W/pip-keep.txt"
pip install -q -c "$W/pip-keep.txt" numpy sentencepiece protobuf safetensors "transformers>=5.26" "huggingface-hub>=2.4,<3" hf_transfer mistral-common tiktoken >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail pip; }
python3 -c "import sys; from huggingface_hub import HfApi; i = HfApi().model_info(sys.argv[1], revision=sys.argv[2]); fs = [f.rfilename for f in i.siblings]; assert any(f.endswith('.safetensors') for f in fs), 'no safetensors'; print('brain repo', sys.argv[1], i.sha)" "$HF_MODEL" "$HF_REV" >> "$S" 2>"$OUT/brain-repo.log" || { tail -3 "$OUT/brain-repo.log"; fail "brain repo $HF_MODEL @ $HF_REV (missing, gated or no weights)"; }
nvidia-smi --query-gpu=index,name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
grep -qi "A40" "$OUT/gpu.txt" && fail "A40 card: trellis coding needs an L40S, RTX 6000 Ada, H100 or H200"
NGPU=${NGPU:-$(nvidia-smi -L | wc -l)}
RAM_GB=$(python3 -c "
import os
for p in ('/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'):
    try:
        v = open(p).read().strip()
        if v != 'max' and int(v) < 1 << 60: print(int(v) >> 30); raise SystemExit
    except (OSError, ValueError): pass
print(os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') >> 30)")
say "cards: $NGPU x $(sed -n 2p "$OUT/gpu.txt"), RAM $RAM_GB GB (container limit), disk free $(df -BG --output=avail "$W" | tail -1), \$$RATE_USD_H/h"
ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
# the shipped repo (~63 GB), the reference GGUF (~75 GB), the stock file and the WickTrim file (~40 GB each), the ladder
# codes (~120 GB at 2-4 bits), one group's expert inputs (~20 GB a layer) and their H_in (~35 GB a layer). RAM: ~70 GB a
# trellis worker (one layer's down H_in), so ask for 256 GB
HAVE=$(du -sBG "$W" "$KEEP" "$OUT" 2>/dev/null | awk '{s += $1} END {print s + 0}'); FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)
NEED=$([ "$CANARY" = 1 ] && echo 400 || echo 700)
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
U=$W/ll; P=$W/bob/app/model-lab/forge/pod; TP=$P/trellis
save_off() { local i; [ "$OFFPOD" = 1 ] || return 0
  for i in 1 2 3 4 5; do python3 "$TP/wick_offpod.py" "$@" --repo "$PRIVATE_REPO" --visibility "$WORK_VISIBILITY" >> "$OUT/offpod.log" 2>&1 && return 0; echo "off-pod try $i failed" >> "$OUT/offpod.log"; sleep $((i * 30)); done; return 1; }

if [ "$QUANT" = trellis ]; then
  step "trellis kernel self-test (CUDA vs torch)"
  python3 "$TP/trl_selftest.py" --bits "$(echo $LADDER | tr ' ' ',')" --out "$OUT/selftest.json" --tune "$OUT/tune.json" 2>&1 | tee -a "$S" | tail -12; [ "${PIPESTATUS[0]}" = 0 ] || fail selftest
  export TRL_TUNE="$OUT/tune.json"
fi

step "Lamplight build (nemochonk + trellis + x_dump, CUDA $ARCH)"
B=$W/ll/build/bin
# Dec 21 (Qwen 4 canary 3: "0 assistant turns"): chat turn markers read as the brain's own tokens (ll_parse_special.sh)
bash "$TP/ll_parse_special.sh" "$W/ll" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "parse-special patch"
[ -f "$W/ll/build/.parse-special" ] || rm -f "$W/ll/build/bin/llama-perplexity" "$W/ll/build/bin/llama-grad-stats" "$W/ll/build/bin/x_dump"
if [ ! -x "$B/llama-perplexity" ] || [ ! -x "$B/llama-server" ] || [ ! -x "$B/llama-bench" ] || [ ! -x "$B/llama-grad-stats" ] || [ ! -f "$W/ll/build/.parse-special" ]; then
  cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-completion llama-imatrix llama-server llama-bench llama-grad-stats >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }
  touch "$W/ll/build/.parse-special"
fi
[ -x "$B/x_dump" ] || bash "$P/gsq/build.sh" "$W/ll" "$W/ll/build" > "$OUT/x_dump-build.txt" 2>&1 || { tail -10 "$OUT/x_dump-build.txt"; fail "x_dump build"; }
export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}; export PYTHONPATH=$W/ll/gguf-py:${PYTHONPATH:-}
"$B/llama-perplexity" --list-devices > "$OUT/devices.txt" 2>&1; grep -q CUDA "$OUT/devices.txt" || fail "the engine sees no CUDA card"
python3 -c "import gguf; gguf.MODEL_ARCH.NEMOCHONK; gguf.GGMLQuantizationType.MXFP4" || fail "gguf-py without nemochonk or MXFP4"
[ "$QUANT" = plain ] || python3 -c "import gguf; gguf.GGMLQuantizationType.TRL1" || fail "gguf-py without trellis types"

step "the brain as shipped: $HF_MODEL @ $HF_REV"
export HF_HUB_ENABLE_HF_TRANSFER=1
python3 - "$HF_MODEL" "$W/hf" "$HF_REV" > "$OUT/download.txt" 2>&1 <<'PY' || { tail -3 "$OUT/download.txt"; fail download; }
import sys
from huggingface_hub import snapshot_download
snapshot_download(sys.argv[1], revision=sys.argv[3], local_dir=sys.argv[2], allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "*.jinja", "tekken*", "LICENSE*"])  # no code files, no pickles
print(f"{sys.argv[1]} revision {sys.argv[3]}")
PY
say "$(tail -1 "$OUT/download.txt")"
# Dec 21: two Cascade runs from the same pinned weights made different Q8_0 files; check every downloaded file
# against the hashes Hugging Face lists for HF_REV before anything reads it
python3 "$TP/hf_verify.py" "$HF_MODEL" "$HF_REV" "$W/hf" > "$OUT/download-check.txt" 2>&1 || { grep -m5 FAILED "$OUT/download-check.txt" || tail -3 "$OUT/download-check.txt"; fail "download checksum"; }
say "$(tail -1 "$OUT/download-check.txt")"
REF=$W/ref.gguf
[ -s "$REF" ] || python3 "$U/convert_hf_to_gguf.py" "$W/hf" $CONVERT_ARGS --outtype bf16 --outfile "$REF" > "$OUT/convert.log" 2>&1 || { tail -5 "$OUT/convert.log"; fail convert; }
say "reference GGUF (as shipped: MXFP4 experts stay MXFP4, the rest BF16): $(du -BG "$REF" | cut -f1)"
# the MoE layers the brain runs (not the MTP layer, which neither x_dump nor imatrix runs)
MOE=$(python3 - "$REF" "$CODED" <<'PY'
import re, sys, gguf
r = gguf.GGUFReader(sys.argv[1])
def kv(k):
    for f in r.fields.values():
        if f.name.endswith(k): return int(f.parts[f.data[0]][0])
    return 0
n, mtp = kv(".block_count"), kv(".nextn_predict_layers")
m = re.compile(r"^blk\.(\d+)\.(%s)\.weight$" % sys.argv[2])
print(" ".join(str(i) for i in sorted({int(x.group(1)) for t in r.tensors if (x := m.match(t.name))}) if i < n - mtp))
PY
) || fail "reading the reference"
[ -n "$MOE" ] || fail "no coded expert tensors in the reference"
[ "$NMOE" -gt 0 ] && MOE=$(echo $MOE | tr ' ' '\n' | awk -v n="$NMOE" 'NR == 1 || NR == 4 {print} NR > 4 {exit}' | head -"$NMOE" | tr '\n' ' ')
LAYERS=$(echo $MOE | tr ' ' '|'); MATCH="^blk\.($LAYERS)\.($CODED)\.weight\$"
python3 - "$REF" "$MATCH" <<'PY' | tee -a "$S" || fail "coded set"
import re, sys, gguf
r = gguf.GGUFReader(sys.argv[1]); m = re.compile(sys.argv[2])
hit = [t for t in r.tensors if m.match(t.name)]; tot = sum(int(t.n_elements) for t in r.tensors)
print(f"coded tensors: {len(hit)} ({sum(int(t.n_elements) for t in hit) / 1e9:.2f}B of {tot / 1e9:.2f}B weights), types {sorted({t.tensor_type.name for t in hit})}")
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

if [ "$QUANT" = plain ] && [ "$GRADS" = 1 ]; then
  # Dec 21 (laptop runner): llama-grad-stats has never run on a real card or the real Nano, so it is tried on two short
  # chunks before anything costly; it must finish with finite numbers for every coded tensor of the MoE layers
  step "llama-grad-stats check on the real brain (2 chunks of 512 words)"
  t0=$(date +%s)
  "$B/llama-grad-stats" -m "$REF" -f "$TE" -c 512 --chunks 2 -ngl 99 -o "$W/grad-check.gguf" > "$OUT/grad-check.log" 2>&1 || { tail -8 "$OUT/grad-check.log"; fail "llama-grad-stats check (grad-check.log)"; }
  GRAD_S=$(( $(date +%s) - t0 ))
  python3 - "$W/grad-check.gguf" "$REF" "$CODED" <<'PY' | tee -a "$S" || fail "llama-grad-stats check numbers"
import re, sys, numpy as np, gguf
g = {t.name: np.asarray(t.data, dtype=np.float32) for t in gguf.GGUFReader(sys.argv[1]).tensors}
m = re.compile(r"^blk\.\d+\.(%s)\.weight$" % sys.argv[3])
want = [t.name for t in gguf.GGUFReader(sys.argv[2]).tensors if m.match(t.name)]
have = [n for n in want if n + ".out_sum2" in g]
bad = [n for n in have if not np.isfinite(g[n + ".out_sum2"]).all()]
seen = [n for n in have if float(g.get(n + ".counts", np.zeros(1)).sum()) > 0]
if not have or bad: sys.exit(f"grad-stats: {len(have)} of {len(want)} coded tensors present, {len(bad)} not finite (e.g. {bad[:2]})")
print(f"grad-stats check: {len(have)} of {len(want)} coded tensors (the MTP layer is never run), all finite, {len(seen)} with counted rows")
PY
  say "grad-stats check: $GRAD_S s for 2 x 512 words (forward and backward)"
fi

step "Lamplight reads the shipped brain (the KLD reference, $KLD_CHUNKS x $KLD_CTX tokens of wikitext-2 test)"
export KLD_BASE=$W/kld-base/base.kld KLD_REF_ON_CARD=${KLD_REF_ON_CARD:-1}   # the MXFP4 reference fits the H200s
bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" > "$OUT/kld-ref.log" 2>&1 && [ -s "$KLD_BASE" ] || { tail -5 "$OUT/kld-ref.log"; fail "the reference in Lamplight"; }

step "calibration text"
if [ ! -s "$OUT/calib.txt" ]; then
  # Dec 21: with no Hugging Face tokenizer (Nano) the served brain's own counts and writes the text (calib_text.py --tokenizer server)
  TOK=$W/hf; [ -s "$W/hf/tokenizer.json" ] || TOK=server
  if true; then
    if [ "$(node --version 2>/dev/null)" != "$NODE_V" ]; then
      [ -x "$W/node-$NODE_V-linux-x64/bin/node" ] || { curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" -o "$W/node.tar.xz" && tar -xJf "$W/node.tar.xz" -C "$W"; } || fail node
      export PATH="$W/node-$NODE_V-linux-x64/bin:$PATH"
    fi
    # Dec 21 (Glimmer canary): the brain's lowest working effort for every calibration chat; Nano's are low, high, max
    GOAL_EFFORT="${CALIB_EFFORT:-low}" GGUF="$REF" TOKENIZER="$TOK" PLAIN="$TR" TOKENS=$((CHUNKS * CTX)) TOOL_SHARE="$TOOL_SHARE" OUT="$OUT" W="$W" SERVER="$B/llama-server" \
      N_BLENDER="$N_BLENDER" N_UNREAL=0 N_WEB="$N_WEB" DEV_SETS="$DEV_SETS" DEV_N="$DEV_N" UNREAL=off SPANS=1 PARALLEL="${CALIB_PARALLEL:-8}" EMPTY_SCENE=1 bash "$TP/calib/calib-make.sh" > "$OUT/calib-make.log" 2>&1
    grep "^calib" "$OUT/calib-make.log" | while read -r l; do say "$l"; done
    grep -q "^CALIB DONE" "$OUT/calib-make.log" || { rm -f "$OUT/calib.txt"; say "calibration: Bob's tool work failed (calib-make.log); goal jobs + wikitext instead"; }
  fi
  if [ ! -s "$OUT/calib.txt" ]; then
    # the goal jobs' dev split answered by the brain itself, written with the server's own chat template, then wikitext
    : > "$W/goal.txt"
    if [ -n "$GOAL_JOBS" ] && [ -s "$GOAL_JOBS" ]; then
      PORT=8091; "$B/llama-server" -m "$REF" --host 127.0.0.1 --port $PORT --jinja --no-webui -ngl 99 -fa on -np 4 -c 32768 > "$OUT/goal-server.log" 2>&1 & SRV=$!
      for i in $(seq 1 120); do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && break; sleep 10; done
      python3 "$TP/goal_chats.py" --jobs "$GOAL_JOBS" --server "http://127.0.0.1:$PORT" --out "$W/goal-chats.jsonl" --rounds "$GOAL_ROUNDS" --effort "${CALIB_EFFORT:-low}" \
        --plain-out "$W/goal.txt" > "$OUT/calib-goal.log" 2>&1 && say "$(tail -1 "$OUT/calib-goal.log")" || { tail -5 "$OUT/calib-goal.log"; kill $SRV; fail "goal jobs (calib-goal.log)"; }
      kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
    fi
    cat "$W/goal.txt" - "$TR" <<< $'\n\n' > "$OUT/calib.txt"
  fi
fi
TRH=$OUT/calib.txt
IM=$W/imatrix.gguf
imatrix_and_gaps() {
  [ -s "$IM" ] || "$B/llama-imatrix" --parse-special -m "$REF" -f "$TRH" -c "$CTX" --chunks "$CHUNKS" -ngl 99 -o "$IM" > "$OUT/imatrix.log" 2>&1 || fail imatrix
  # Dec 21 (runner, Qwen 4 full run stopped here): 1-4 of 256 experts never picked in some layers. --partial-ok: a coded
  # expert tensor with at least one expert seen keeps its asked type (llama-quantize gives unseen experts all-ones weights,
  # the same in stock and WickTrim files); no entry, or no expert seen, still stops the run
  GAPS=(); mapfile -t GAPS < <(PYTHONPATH=$U/gguf-py python3 "$P/imatrix_gaps.py" --model "$REF" --imatrix "$IM" --partial-ok "$MATCH" 2>"$OUT/imatrix-gaps.txt") || fail "imatrix gaps"
  python3 - "$MATCH" "${GAPS[@]}" <<'PY' >> "$OUT/imatrix-gaps.txt" || { cat "$OUT/imatrix-gaps.txt"; fail "a coded tensor has no importance data"; }
import re, sys
m = re.compile(sys.argv[1]); names = [a.split("$=")[0].lstrip("^").replace("\\.", ".") for a in sys.argv[2:] if a != "--tensor-type"]
bad = [n for n in names if m.match(n)]
if bad: sys.exit(f"coded tensors the imatrix doesn't cover: {bad[:5]}")
print(f"{len(names)} uncovered tensor(s) outside the coded set keep the fallback type")
PY
}
if [ "$QUANT" = plain ]; then
  GR=$W/grads.gguf
  if [ "$GRADS" = 1 ] && [ ! -s "$GR" ]; then
    step "the output side: llama-grad-stats on the brain's own answers ($CHUNKS x $GRAD_CTX words)"
    python3 "$TP/grad_text.py" --text "$TRH" --spans "$OUT/calib.spans.json" --out "$W/grad-text.txt" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "grad text"
    t0=$(date +%s)
    "$B/llama-grad-stats" -m "$REF" -f "$W/grad-text.txt" --grad-span "<<<WICK_SPAN_ON>>>" "<<<WICK_SPAN_OFF>>>" -c "$GRAD_CTX" --chunks "$CHUNKS" -ngl 99 -o "$GR.part" > "$OUT/grad-stats.log" 2>&1 &&
      mv -f "$GR.part" "$GR" || { tail -8 "$OUT/grad-stats.log"; fail "llama-grad-stats (grad-stats.log)"; }
    say "grad-stats: $CHUNKS x $GRAD_CTX words in $(( $(date +%s) - t0 )) s"
    save_off push-file --file "$GR" || miss "grads.gguf"
  fi
  step "plain types: imatrix, then the experts at each of $PLAIN_TYPES (llama-quantize, in the background while the inputs are read)"
  imatrix_and_gaps
  mkdir -p "$W/types" "$W/plain"
  ( for t in $PLAIN_TYPES; do TF=$W/types/$t.gguf; [ -s "$TF" ] && continue
      "$B/llama-quantize" --allow-requantize --imatrix "$IM" "${GAPS[@]}" --tensor-type "$MATCH=${t,,}" "$REF" "$TF.part" Q8_0 "$JOBS" > "$OUT/type-$t.log" 2>&1 && mv -f "$TF.part" "$TF" || { echo "type $t failed" >> "$OUT/types-failed.txt"; exit 1; }
    done ) &
  TYPES_PID=$!
fi

step "WickTrim ladder: each group's expert inputs (x_dump, $XROWS rows an expert), LDLQ codes at $LADDER bits, inputs deleted"
# the expert inputs of a layer are ~10 GB at $XROWS rows (512 experts, up and down), so groups are recorded and coded one at
# a time; a group's done mark is written only after every width is saved and its codes are off the pod
# Dec 21 (laptop runner's read of Nano: 28 MoE layers, 512 experts, 768 <-> 4096): a layer's inputs are up to ~20 GB and
# its down experts' H_in ~34 GB, so one layer a card per pass
XGROUP=${XGROUP:-$NGPU}
HGROUPS=(); g=(); for i in $MOE; do g+=("$i"); [ ${#g[@]} -ge "$XGROUP" ] && { HGROUPS+=("$(IFS='|'; echo "${g[*]}")"); g=(); }; done; [ ${#g[@]} -gt 0 ] && HGROUPS+=("$(IFS='|'; echo "${g[*]}")")
say "ladder in ${#HGROUPS[@]} group(s) of up to $XGROUP MoE layers"
mkdir -p "$W/ladder-done"; for k in $LADDER; do mkdir -p "$W/codes-ldlq-$k"; done
[ "$QUANT" = plain ] || { save_off pull --ladder "$W" || say "off-pod: nothing to take back (offpod.log)"; }
say "groups already done: $(ls "$W/ladder-done" | wc -l)"
XG=$W/x-group
for grp in "${HGROUPS[@]}"; do mk="$W/ladder-done/$(echo "$grp" | tr '|' '-')"; [ -f "$mk" ] && continue
  step "layers $grp: expert inputs"
  rm -rf "$XG"; mkdir -p "$XG"
  "$B/x_dump" -m "$REF" --x-text "$TRH" --x-match "^blk\.($grp)\.($CODED)\.weight" --x-out "$XG" --x-chunks "$CHUNKS" --x-rows "$XROWS" \
    -c "$CTX" -ngl 99 >> "$OUT/x_dump.log" 2>&1 && [ -s "$XG/info.json" ] || { tail -5 "$OUT/x_dump.log"; fail "x_dump (layers $grp)"; }
  # each expert's H_in built once on the card (not once per width on the processor), with the rows the router really sent it
  HG=$W/h-group; rm -rf "$HG"
  python3 "$TP/x_to_hess.py" --x "$XG" --out "$HG" --device cuda:0 $([ "$QUANT" = plain ] && [ "$GRADS" = 1 ] && echo --grads "$GR") >> "$OUT/x_to_hess.log" 2>&1 || { tail -5 "$OUT/x_to_hess.log"; fail "expert Hessians (layers $grp)"; }
  rm -rf "$XG"
  G=$(echo "$grp" | tr '|' '-')
  if [ "$QUANT" = plain ]; then
    if [ -n "${TYPES_PID:-}" ]; then wait "$TYPES_PID"; TYPES_PID=; [ -s "$OUT/types-failed.txt" ] && { cat "$OUT/types-failed.txt"; fail "plain type files"; }; fi
    step "layers $grp: drift at each plain type"
    python3 "$TP/plain_drift.py" --ref "$REF" --hess "$HG" --type "$REF" $(for t in $PLAIN_TYPES; do printf -- '--type %s ' "$W/types/$t.gguf"; done) \
      --devices "$NGPU" --workers "${DRIFT_WORKERS:-$NGPU}" --match "^blk\.($grp)\.($CODED)\.weight\$" --out "$W/plain/err-$G.tsv" >> "$OUT/plain-drift.log" 2>&1 || { tail -5 "$OUT/plain-drift.log"; fail "plain drift (layers $grp)"; }
    mkdir -p "$OUT/plain"; cp "$W/plain/err-$G.tsv" "$OUT/plain/"; save_off push-file --file "$W/plain/err-$G.tsv" || miss "drift of layers $grp"
  fi
  for k in $([ "$QUANT" = plain ] || echo $LADDER); do
    step "layers $grp: LDLQ $k bits"
    python3 "$TP/trl_run.py" --weights "$REF" --hess "$HG" --drift-in --out "$W/codes-ldlq-$k" --bits "$k" --mode ldlq --devices "$NGPU" --tiles "$TILES" \
      --match "^blk\.($grp)\.($CODED)\.weight\$" >> "$OUT/codes-ldlq-$k.log" 2>&1 || { tail -5 "$OUT/codes-ldlq-$k.log"; fail "trellis $k bits (layers $grp)"; }
  done
  rm -rf "$HG"
  if [ "$QUANT" = plain ]; then touch "$mk"; say "layers $grp: $(wc -l < "$W/plain/err-$G.tsv") tensor-type drifts"; continue; fi
  save_off push-group --ladder "$W" --group "$G" || fail "off-pod save of layers $grp (offpod.log)"
  touch "$mk"; say "layers $grp: coded at $LADDER bits"
done
for k in $([ "$QUANT" = plain ] || echo $LADDER); do cp "$W/codes-ldlq-$k/report.tsv" "$OUT/report-codes-ldlq-$k.tsv"
  say "codes-ldlq-$k: $(awk -F'\t' '{n++; d+=$6; b+=$9} END{printf "%d tensors, drift estimate %.4g, %.3f GB", n, d, b/1e9}' "$W/codes-ldlq-$k/report.tsv")"; done

step "stock yardsticks: llama-quantize with an imatrix from the same text"
imatrix_and_gaps
declare -A BUDGET
for s in $SIZES; do T=$(stock_type "$s") || fail sizes; F=$KEEP/STOCK-$T.gguf
  # the experts come in as MXFP4: --allow-requantize lets llama-quantize take them to the stock type
  [ -s "$F" ] || "$B/llama-quantize" --allow-requantize --imatrix "$IM" "${GAPS[@]}" "$REF" "$F" "$T" "$JOBS" > "$OUT/quant-$T.log" 2>&1 || { tail -5 "$OUT/quant-$T.log"; fail "quant $T"; }
  save_off push-file --file "$F" || miss "$(basename "$F")"
  # Dec 21 (Cascade's 2688x1856 experts): the budget is the smallest of the stock bytes, the stock type's own bits and
  # what the top ladder rung spends (wick_budget.py says which, and how much smaller than stock that makes the file)
  BUDGET[$s]=$(python3 "$TP/wick_budget.py" budget --stock "$F" --ref "$REF" --match "$MATCH" --size "$s" $([ "$QUANT" = plain ] && echo --plain || echo --top "$W/codes-ldlq-${LADDER##* }") 2>>"$S") || fail "budget $s"
  say "size $s: WICK-$s spends ${BUDGET[$s]} bytes on the coded experts"
done

ROWS=()
# Dec 22 (Glimmer full run: the tables under-priced its back layers ~100x and the plan came out 3.3x worse than stock): a
# few single-layer probes check the tables against real KLD before any plan (plain_probe.sh). The frame is the shipped
# brain at Q8_0, made here for the probes and deleted after
source "$TP/plain_probe.sh"; PF=$W/probe-frame.gguf
if [ "${PROBE:-1}" != 0 ] && ! grep -q "^PROBE-" "$OUT/probe/kld.tsv" 2>/dev/null; then
  [ -s "$PF" ] || "$B/llama-quantize" --allow-requantize --imatrix "$IM" "${GAPS[@]}" "$REF" "$PF" Q8_0 "$JOBS" > "$OUT/probe-frame.log" 2>&1 || fail "probe: frame"
fi
KLD_PROBE_BASE="$KLD_BASE" plain_probe "$REF" "$PF"; rm -f "$PF"

for s in $SIZES; do b=${BUDGET[$s]}; T=$(stock_type "$s"); N=WICK-$s
  if [ "$QUANT" = plain ]; then
    step "size $s: WickTrim plan on plain types in $b bytes (every expert kept)"
    python3 "$TP/plain_plan.py" $(for f in "$W"/plain/err-*.tsv; do printf -- '--err %s ' "$f"; done) --budget-bytes "$b" --out "$OUT/types-wick-$s.txt" --report "$OUT/wick-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "plain plan $s"
    step "write $N (llama-quantize, plan types-wick-$s.txt, the rest as STOCK-$T)"
    [ -s "$KEEP/$N.gguf" ] && cmp -s "$OUT/types-wick-$s.txt" "$KEEP/$N.types" || { rm -f "$KEEP/$N.gguf"
      "$B/llama-quantize" --allow-requantize --imatrix "$IM" "${GAPS[@]}" --tensor-type-file "$OUT/types-wick-$s.txt" "$REF" "$KEEP/$N.gguf" "$T" "$JOBS" > "$OUT/quant-$N.log" 2>&1 || fail "write $N"
      cp "$OUT/types-wick-$s.txt" "$KEEP/$N.types"; }
    save_off push-file --file "$KEEP/$N.gguf" || miss "$N"
    v=$(python3 "$TP/wick_budget.py" check --file "$KEEP/$N.gguf" --stock "$KEEP/STOCK-$T.gguf" --match "$MATCH" --budget "$b") || fail "$N is not the size its budget says ($v)"
    say "$N: $v"; ROWS+=("STOCK-$T=$KEEP/STOCK-$T.gguf" "$N=$KEEP/$N.gguf"); continue
  fi
  step "size $s: WickTrim plan in $b bytes (every expert kept)"
  python3 "$TP/wick_plan.py" --codes $(for k in $LADDER; do printf '%s ' "$W/codes-ldlq-$k"; done) --keep-fracs 1 --budget-bytes "$b" --out "$OUT/plan-wick-$s.tsv" --report "$OUT/wick-$s.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "wick plan $s"
  C=$W/codes-wick-$s; rm -rf "$C"; mkdir -p "$C"
  python3 - "$OUT/plan-wick-$s.tsv" "$W" "$C" <<'PY' || fail "assemble $s"
import os, sys
n = 0
for line in open(sys.argv[1]):
    if not line.strip() or line.startswith("#"): continue
    name, bits = line.rstrip("\n").split("\t")[:2]
    src = os.path.join(sys.argv[2], f"codes-ldlq-{int(bits)}", name + ".npz")
    if not os.path.exists(src): sys.exit(f"no {bits}-bit codes for {name}")
    os.symlink(src, os.path.join(sys.argv[3], name + ".npz")); n += 1
print(f"assembled {n} tensors")
PY
  step "write $N (into STOCK-$T)"
  [ -s "$KEEP/$N.gguf" ] || python3 "$TP/trl_write.py" --base "$KEEP/STOCK-$T.gguf" --codes "$C" --out "$KEEP/$N.gguf" >> "$OUT/write.log" 2>&1 || fail "write $N"
  save_off push-file --file "$KEEP/$N.gguf" || miss "$N"
  v=$(python3 "$TP/wick_budget.py" check --file "$KEEP/$N.gguf" --stock "$KEEP/STOCK-$T.gguf" --match "$MATCH" --budget "$b") || fail "$N is not the size its budget says ($v)"
  say "$N: $v"
  ROWS+=("STOCK-$T=$KEEP/STOCK-$T.gguf" "$N=$KEEP/$N.gguf")
done

step "KLD against the shipped brain (wikitext-2 test)"
bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" "${ROWS[@]}" > "$OUT/kld.log" 2>&1 || fail kld
tee -a "$S" < "$OUT/kld/kld.tsv"
if [ -s "$OUT/calib-test.txt" ]; then
  # Dec 21: scored on the brain's own answers only (Mistral's [/INST] ... </s> turns; wick_kld_answers.py)
  LP="$B/llama-perplexity" TEXT="$OUT/calib-test.txt" REF="$REF" OUT="$OUT/kld-answers" KLD_REF_ON_CARD=1 \
    bash "$TP/wick-kld-answers.sh" "${ROWS[@]}" > "$OUT/kld-answers.log" 2>&1 && sed 's/^/answers: /' "$OUT/kld-answers/answers.tsv" | tee -a "$S" || say "answers KLD did not run (kld-answers.log)"
fi
step "speed of every file (a smaller file that is slower is not a win)"
for nf in "REF=$REF" "${ROWS[@]}"; do N=${nf%%=*} F=${nf#*=}
  "$B/llama-bench" -m "$F" -p 512 -n 128 -ngl 99 -fa 1 -r 2 -o csv > "$OUT/bench-$N.csv" 2>/dev/null &&
    say "$N speed: $(python3 -c "import csv,sys; r=list(csv.DictReader(open(sys.argv[1]))); print(', '.join(('read' if int(x['n_prompt']) else 'write') + ' %.0f t/s' % float(x['avg_ts']) for x in r))" "$OUT/bench-$N.csv")" || say "$N speed: llama-bench failed"
  # Dec 21 (Cascade WICK-F passed on KLD alone but could not finish this line): the gate reads these (complete-<name>.txt)
  for q in "The capital of France is" "Two plus two equals"; do
    printf '%s\t%s\n' "$q" "$("$B/llama-completion" -m "$F" -c 4096 -p "$q" -n 12 --temp 0 -no-cnv --no-display-prompt -ngl 99 2>/dev/null | tr '\n\t' '  ' | head -c 120)"
  done > "$OUT/complete-$N.txt"; sed "s/^/$N: /" "$OUT/complete-$N.txt" | tee -a "$S"
done
(cd "$KEEP" && sha256sum *.gguf > "$OUT/keep-sha256.txt")
# pass: KLD lower than stock by more than both error margins, answers not worse, write speed >= 97% of stock; tie: not
# published; smaller: a smaller file (the stock type fell back to a wider one) with its KLD ratio
python3 "$TP/wick_budget.py" gate --kld "$OUT/kld/kld.tsv" --sizes "$SIZES" --keep "$KEEP" --answers "$OUT/kld-answers/answers.tsv" --bench "$OUT" --complete "$OUT" > "$OUT/gate.txt" || fail gate
tee -a "$S" < "$OUT/gate.txt"
# Dec 21 (Cascade: the runner could not hold a release once the pod was past measuring): a hook between the gate and any
# upload. $W/before-upload.sh (if there) runs with OUT and KEEP and may rewrite $OUT/gate.txt; while $W/HOLD exists the
# run waits (safety.sh still watches the dollar cap)
[ -f "$W/before-upload.sh" ] && { say "before-upload hook"; bash "$W/before-upload.sh" "$OUT" "$KEEP" 2>&1 | tee -a "$S"; tee -a "$S" < "$OUT/gate.txt"; }
[ -e "$W/HOLD" ] && say "HOLD: waiting before uploads until $W/HOLD is removed"; while [ -e "$W/HOLD" ]; do sleep 30; done
step "card$([ "$OFFPOD" = 1 ] && echo " and the repos: every file to the work repo, the ones that pass to the release repo with Mistral's licence")"
  python3 - "$KEEP" "$OUT" "$PRIVATE_REPO" "$PUBLIC_REPO" "$PUBLIC" "$HF_MODEL" "$ENGINE_SHA" "$TP" "$PUB_STEM" "$CARD" "$HF_REV" "$VIDEO_URL" "$PUBLISH_VERDICTS" "$RELEASE_VISIBILITY" "$PAPER_URL" "$W/hf" "$OFFPOD" <<'PY' 2>&1 | tee -a "$S" || miss "work and release repos (upload step)"
import os, subprocess, sys
from huggingface_hub import HfApi
tp = sys.argv[8]; sys.path.insert(0, tp); from wick_offpod import hf_name
keep, out, priv, pub, public, base, eng = sys.argv[1:8]; stem, card, rev, video, verdicts, vis, paper, hf = sys.argv[9:17]
up = sys.argv[17] == "1"  # a canary fills the card and uploads nothing
hold = verdicts.strip().lower() == "none"  # Dec 21 (runner): PUBLISH_VERDICTS=none fills the card as a pass would, uploads to the release repo nothing
api = HfApi()
if up: api.create_repo(priv, private=os.environ.get("WORK_VISIBILITY", "public") != "public", exist_ok=True)
for f in sorted(os.listdir(keep)):
    if f.endswith(".gguf") and up: api.upload_file(path_or_fileobj=os.path.join(keep, f), path_in_repo=hf_name(f), repo_id=priv); print(f"upload: {f} -> {priv}")
readme = os.path.join(out, "README.md")
cmd = [sys.executable, os.path.join(tp, "wick_card.py"), "--template", os.path.join(tp, card), "--kld", os.path.join(out, "kld", "kld.tsv"),
       "--gate", os.path.join(out, "gate.txt"), "--keep", keep, "--sha", os.path.join(out, "keep-sha256.txt"), "--answers-kld", os.path.join(out, "kld-answers", "answers.tsv"),
       "--stem", stem, "--repo", pub, "--base", base, "--base-rev", rev, "--engine", eng, "--video", video, "--publish", "pass smaller" if hold else verdicts, "--paper", paper, "--ref-label", "the model as shipped", "--out", readme]
go = subprocess.run(cmd, capture_output=True, text=True)
if go.returncode: print(f"upload: the card did not fill ({go.stderr.strip()[-300:]}); nothing goes to {pub}"); sys.exit(1)
files = go.stdout.split()
if not up: print(f"canary: card filled ({out}/README.md, files {files or 'none'}); nothing uploaded")
elif hold: print(f"held: card filled ({out}/README.md, files {files or 'none'}); PUBLISH_VERDICTS=none, so nothing goes to {pub}")
elif public == "1" and files:
    # Dec 21 (Cascade: release files went up public before the card, then the run was stopped): the release repo stays
    # private until every file and the card are in, and only then turns public
    api.create_repo(pub, private=True, exist_ok=True)
    if not api.model_info(pub).private: api.update_repo_settings(pub, private=True)
    lic = os.path.join(hf, "LICENSE.md")  # Mistral's licence asks for its notice in every copy
    if os.path.exists(lic): api.upload_file(path_or_fileobj=lic, path_in_repo="LICENSE.md", repo_id=pub); print(f"upload: Mistral's LICENSE.md -> {pub}")
    else: print("upload: no LICENSE.md in the download; nothing goes up without it"); sys.exit(1)
    for n in files:
        api.upload_file(path_or_fileobj=os.path.join(keep, n + ".gguf"), path_in_repo=hf_name(f"{stem}-{n}.gguf"), repo_id=pub)
        print(f"upload: {n} -> {pub} as {hf_name(f'{stem}-{n}.gguf')} ({vis})")
    api.upload_file(path_or_fileobj=readme, path_in_repo="README.md", repo_id=pub); print(f"upload: card -> {pub}/README.md ({vis})")
    if vis == "public": api.update_repo_settings(pub, private=False); print(f"upload: {pub} is now public (files and card in)")
elif public == "1": print(f"upload: nothing passed its gate, so nothing goes to {pub}")
PY
  save_off push-file --file "$S" --file "$OUT/kld/kld.tsv" --file "$OUT/gate.txt" --file "$OUT/keep-sha256.txt" $([ -s "$OUT/README.md" ] && echo --file "$OUT/README.md") || say "off-pod: results copy failed (offpod.log)"
step done
if [ ${#PENDING[@]} -gt 0 ]; then say "WICK DONE, UPLOADS PENDING: ${PENDING[*]} (files in $KEEP and $W; keep the pod)"; else say "WICK DONE (files in $KEEP$([ "$OFFPOD" = 1 ] && echo " and $PRIVATE_REPO"))"; fi
