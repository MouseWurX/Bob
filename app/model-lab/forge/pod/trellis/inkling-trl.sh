#!/usr/bin/env bash
# Inkling 2 Mini in Nari's trellis format, sized for a 16 GB shared-memory handheld (file about 7 GB), 28 Nov 2026.
# The owner: "Can we try the nariq by part combo on our inkling 2 mini run?" and "We do the unabliterated model first".
# Three files at the same coded size, all from the stock (not abliterated) full-size brain:
#   TRL2-LDLQ   plain NariQ: every coded tensor 2 bits, LDLQ rounding (input side only)
#   PART-LDLQ   NariQ by part: 1, 2, 3 or 4 bits per tensor, picked by drift (trl_parts.py) within TRL2-LDLQ's bytes
#   PART-YAQA   by part + YAQA: the same widths, rounded with both sides of the Kronecker Hessian (per expert)
# plus STOCK-IQ2_XXS (llama-quantize with an imatrix, same token table and head) as the yardstick. All rows share the
# token table (EMB_TYPE) and head (HEAD_TYPE); only the attention and expert linears differ. Scored here by KLD against
# the BF16 brain on wikitext-2 test (the drift); Bob's held-out jobs run after, on the files this leaves in $KEEP.
# Source: thinkingmachines/Inkling-2-Mini (experts NVFP4, the rest MXFP8/BF16). transformers 5.24.1 unpacks it for the
# Hessian pass; llama.cpp's own converter (UPSTREAM_SHA) makes the BF16 GGUF; Lamplight (ENGINE_SHA) runs every file.
# Calibration (CALIB=1, the default; the owner, Nov 29: the Blender and Unreal work must be in what NariQ YAQA and bits by
# part take into account) = about half Bob's tool work, half wikitext-2 train (calib/calib-make.sh: the brain itself, at
# Q8, writes fresh Blender and Unreal requests and does them as Bob with Bob's own tools; never the test text, never
# Bob's held-out jobs, never text Claude wrote). CALIB=0: wikitext-2 train only, as before. Uploads nothing.
#   CANARY=1 DIAG=1 bash inkling-trl.sh -> stops after the unpack with hess_probe.py's six stages (about 10 min)
#   CANARY=1 bash inkling-trl.sh   -> every step once on two layers (0 and 6, one looped), few chunks, all timed
#   bash inkling-trl.sh            -> the whole brain
# Env: OUT, W, KEEP (where the finished files go, default /workspace/keep), CHUNKS x CTX (Hessian text), KLD_CHUNKS,
#      NGPU, EXPERT_GB (expert sums per card in the Hessian pass), EMB_TYPE (q4_K), HEAD_TYPE (q6_K), STOCK (1: the
#      IQ2_XXS row), HEAL (1: the HEAL-PART-YAQA row, heal_trl.py), HEAL_CHUNKS, CALIB (1), N_BLENDER / N_UNREAL (calibration requests), TOOL_SHARE (0.5), STEP_MIN (hard minutes per long step; 0 = none, the default: only the rental cap stops a run). Ends with "INK DONE" (or "INK FAILED <step>") in summary.txt.
set -uo pipefail
CANARY=${CANARY:-0}
OUT=${OUT:-/workspace/ink-results}; W=${W:-/workspace/ink}; KEEP=${KEEP:-/workspace/keep}; JOBS=${JOBS:-$(nproc)}
HF_MODEL=${HF_MODEL:-thinkingmachines/Inkling-2-Mini}
if [ "$CANARY" = 1 ]; then CHUNKS=${CHUNKS:-32}; export KLD_CHUNKS=${KLD_CHUNKS:-8}; LAYERS=${LAYERS:-"0|6"}; STOCK=${STOCK:-0}; N_BLENDER=${N_BLENDER:-6}; N_UNREAL=${N_UNREAL:-3}; N_WEB=${N_WEB:-2}; DEV_SETS=${DEV_SETS-"mail office repo"}; DEV_N=${DEV_N:-4}; PICK=${PICK:-0}; PICK_SETS=${PICK_SETS:-"repo blender"}
else CHUNKS=${CHUNKS:-512}; export KLD_CHUNKS=${KLD_CHUNKS:-64}; LAYERS=${LAYERS:-"[0-9]+"}; STOCK=${STOCK:-1}; N_BLENDER=${N_BLENDER:-24}; N_UNREAL=${N_UNREAL:-12}; N_WEB=${N_WEB:-12}; DEV_SETS=${DEV_SETS-"mail office repo"}; DEV_N=${DEV_N:-0}; PICK=${PICK:-1}; PICK_SETS=${PICK_SETS:-"mail office repo web blender unreal"}; fi
# the owner, 30 Nov ("Go all"): far more and wider tool work in the calibration (fresh Blender, Unreal and web requests,
# and the mail, office and repo tuning sets; the held-out sets stay for scoring and picking the files after). Counts:
# canary 4 measured 191 s a job (9 jobs, 1 at a time at 128K on one L40S), so 135 jobs (every tuning job: they also give the heal its passes) is about 7.2 h (a projection);
# each job gives about 11 chats of about 3.7K tokens and the chats are dealt out round-robin, so 72 jobs fill the
# tool half of the Hessian text with every kind of work
CALIB=${CALIB:-1}; UNREAL=${UNREAL:-off}; PICK_FRAME=${PICK_FRAME:-0}; WICK=${WICK:-0}; YARD=${YARD:-$([ "$CANARY" = 1 ] && echo 0 || echo "$WICK")}; YARD_REPO=${YARD_REPO:-unsloth/Inkling-2-Mini-GGUF}; YARD_FILE=${YARD_FILE:-UD-Q4_K_M}
PICK_ROWS=${PICK_ROWS:-"TRL2-LDLQ PART-YAQA HEAL-PART-YAQA WICK-YAQA YARD-UD-Q4"}; TOOL_SHARE=${TOOL_SHARE:-0.5}; HEAL=${HEAL:-1}; HEAL_CHUNKS=${HEAL_CHUNKS:-$CHUNKS}; HEAL_CEILING=${HEAL_CEILING:-1.10}; NODE_V=${NODE_V:-v22.23.5}
# Nov 30 (the owner: "let's try it without the unreal parts"): UNREAL=off (the default) leaves Unreal out of the
# calibration and the pick (no Unreal requests, no Unreal held-out set); stub (the stand-in editor) or real put it back
case $UNREAL in off) N_UNREAL=0; PICK_SETS=$(echo " $PICK_SETS " | sed 's/ unreal / /; s/^ //; s/ $//');; stub|real) ;; *) echo "UNREAL is off, stub or real"; exit 1;; esac
# Hessian chunks of 512 tokens (try 2: 2048 ran out of card memory in the backward pass); the KLD reads 2048
export PYTORCH_CUDA_ALLOC_CONF=${PYTORCH_CUDA_ALLOC_CONF:-expandable_segments:True}  # less memory lost to fragments
CTX=${CTX:-512}; export KLD_CTX=${KLD_CTX:-2048}; STEP_MIN=${STEP_MIN:-0}; EXPERT_GB=${EXPERT_GB:-0}
EMB_TYPE=${EMB_TYPE:-q4_K}; HEAD_TYPE=${HEAD_TYPE:-q6_K}
BOB_SHA=${BOB_SHA:?set BOB_SHA to the MouseWurX/Bob commit with pod/trellis}
ENGINE_SHA=${ENGINE_SHA:-de773f034d040f8b46aad012672bae352d06c102}     # engine patches with coded experts (PR #387)
TAG=b12359; LLAMA_SHA=b1b770d90d94cad9e9ea5b993bdbc383a522fb28
UPSTREAM_SHA=${UPSTREAM_SHA:-8e23278c7c36f4429fb237467d50e2935a91e655}  # llama.cpp master, 27 Nov 2026: its converter knows Inkling 2 loop
mkdir -p "$OUT" "$W" "$KEEP"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "INK FAILED $1"; exit 1; }
T0=$(date +%s); LAST=$T0
step() { local now; now=$(date +%s); echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $*" | tee -a "$OUT/steps.log"; LAST=$now; }
( while sleep 15; do nvidia-smi --query-gpu=index,temperature.gpu,clocks.sm,power.draw,utilization.gpu,memory.used,clocks_event_reasons.active --format=csv,noheader 2>/dev/null | sed "s/^/$(date -u +%H:%M:%S) /"; done >> "$OUT/gpu-log.csv" ) &
GL=$!; trap 'kill $GL 2>/dev/null' EXIT

step tools
command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
# bpy (the calibration's test Blender) needs the X11 client libraries even with no screen, and the laptop packs with
# zip; the PyTorch images have neither and ship with no apt lists (canary 4, 29 Nov: install without update gave exit
# 100, so libXrender.so.1 was missing). Tested on runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04.
if [ "$CALIB" = 1 ] && ! { ldconfig -p | grep -q libXrender.so.1 && ldconfig -p | grep -q libxkbcommon.so.0 && ldconfig -p | grep -q libGL.so.1 && command -v zip >/dev/null; }; then
  { apt-get update -q || apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends zip unzip \
      libx11-6 libxext6 libxrender1 libxfixes3 libxi6 libxxf86vm1 libxkbcommon0 libxcb1 libsm6 libice6 libgl1 libegl1 libglu1-mesa; } >>"$OUT/apt.log" 2>&1
  for l in libXrender.so.1 libxkbcommon.so.0 libGL.so.1 libXi.so.6 libSM.so.6; do ldconfig -p | grep -q "$l" || { tail -5 "$OUT/apt.log"; fail "apt: $l missing (apt.log)"; }; done
  command -v zip >/dev/null || fail "apt: zip missing (apt.log)"
fi
python3 -c 'import torch; assert torch.cuda.is_available()' 2>/dev/null || fail "torch with CUDA missing (use a PyTorch CUDA devel image)"
command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image: the trellis kernel and the engine are compiled here)"
# keep the image's own torch (the first canary, 28 Nov: an unpinned pip pulled torch 2.15 for CUDA 13.2 onto a CUDA 12.4
# image, so the trellis kernel was built by one CUDA and run by another); the kernel is built by the image's nvcc
TV=$(python3 -c 'import torch; print(torch.__version__)'); echo "torch==$TV" > "$W/pip-keep.txt"
python3 -c 'import sys, torch; v = tuple(int(x) for x in torch.__version__.split("+")[0].split(".")[:2]); sys.exit(v < (2, 6) or sys.version_info < (3, 11))' ||
  fail "transformers 5.24.1 needs torch 2.6+ and Python 3.11+ (this image: torch $TV, $(python3 -V)); use a newer PyTorch CUDA devel image"
# jinja2 3.1.6+: transformers 5.24 refuses chat templates with older (canary 4, 30 Nov: the image has 3.1.4, so every
# calibration chat went through the served-template fallback and lost its thinking)
pip install -q -c "$W/pip-keep.txt" numpy sentencepiece protobuf safetensors "transformers==5.24.1" "jinja2>=3.1.6" accelerate huggingface_hub hf_transfer ninja >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail "pip (with the image's torch $TV kept)"; }
NV=$(nvcc --version | grep -o 'release [0-9]*\.[0-9]*' | cut -d' ' -f2); TC=$(python3 -c 'import torch; print(torch.version.cuda)')
[ "${NV%%.*}" = "${TC%%.*}" ] || fail "nvcc is CUDA $NV but torch was built for CUDA $TC (use an image whose torch and nvcc match)"
python3 -c 'import torch, transformers, accelerate; print("torch", torch.__version__, "cuda", torch.version.cuda, "transformers", transformers.__version__, "accelerate", accelerate.__version__)' | tee -a "$S"
nvidia-smi --query-gpu=index,name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
NGPU=${NGPU:-$(nvidia-smi -L | wc -l)}; say "cards: $NGPU x $(sed -n 2p "$OUT/gpu.txt"), RAM $(free -g | awk '/Mem/{print $2}') GB, disk free $(df -BG --output=avail "$W" | tail -1)"
ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
NEED=$([ "$CANARY" = 1 ] && echo 190 || echo 340)   # source 20 + BF16 GGUF 53 + BF16 checkpoint for transformers 52 + Q8 frame 28 + expert Hessians ~105 (bf16) + codes ~40 + files ~28 GB
[ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge "$NEED" ] || fail "under $NEED GB free disk"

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

step "trellis kernel self-test (first: the newest step), 1-4 bits (CUDA vs torch, timed)"
KSHA=$(cat "$TP/trl_cuda.py" "$TP/trl_selftest.py" | sha256sum | cut -c1-16); GPU=$(nvidia-smi --query-gpu=name --format=csv,noheader | head -1)
if [ -s "$OUT/tune.json" ] && [ "$(cat "$OUT/tune.sha" 2>/dev/null)" = "$KSHA $GPU" ]; then say "kernel unchanged since the last self-test on this card: kept"
else  # a kept-alive pod reruns this only when the kernel code changed (28 Nov: stop repeating finished steps)
  python3 "$TP/trl_selftest.py" --bits 1,2,3,4 --out "$OUT/selftest.json" --tune "$OUT/tune.json" 2>&1 | tee -a "$S" | tail -12; [ "${PIPESTATUS[0]}" = 0 ] || fail selftest
  echo "$KSHA $GPU" > "$OUT/tune.sha"
fi
export TRL_TUNE="$OUT/tune.json"   # the fastest kernel shape per width that this card ran correctly

step "Lamplight build (llama.cpp $TAG + every patch, CUDA $ARCH)"
B=$W/ll/build/bin
if [ ! -x "$B/llama-perplexity" ] || [ ! -x "$B/llama-server" ]; then
  rm -rf "$W/ll"; git clone -q --depth 1 --branch "$TAG" https://github.com/ggml-org/llama.cpp.git "$W/ll" || fail llama-clone
  [ "$(git -C "$W/ll" rev-parse HEAD)" = "$LLAMA_SHA" ] || fail "llama.cpp $TAG is not $LLAMA_SHA"
  for p in "$W/eng/app/engine/patches/"*.patch; do git -C "$W/ll" apply "$p" || fail "patch $(basename "$p")"; done
  sed -i "s/set(BUILD_NUMBER \${COUNT})/set(BUILD_NUMBER ${TAG#b})/" "$W/ll/cmake/build-info.cmake"
  cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-completion llama-imatrix llama-server >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }
fi
export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}; export PYTHONPATH=$W/ll/gguf-py:${PYTHONPATH:-}
"$B/llama-perplexity" --list-devices 2>&1 | tee "$OUT/devices.txt" | grep -q CUDA || fail "the engine sees no CUDA card"
python3 -c "import gguf; gguf.GGMLQuantizationType.TRL1" || fail "gguf-py without trellis types"


step "full-size brain $HF_MODEL"
export HF_HUB_ENABLE_HF_TRANSFER=1
python3 - "$HF_MODEL" "$W/hf" > "$OUT/download.txt" 2>&1 <<'PY' || fail download
import sys
from huggingface_hub import HfApi, snapshot_download
sha = HfApi().model_info(sys.argv[1]).sha
snapshot_download(sys.argv[1], revision=sha, local_dir=sys.argv[2], allow_patterns=["*.json", "*.safetensors", "*.txt", "*.model", "*.jinja", "LICENSE*"])
print(f"{sys.argv[1]} revision {sha}")
PY
say "$(tail -1 "$OUT/download.txt")"
REF=$W/ref-bf16.gguf
[ -s "$REF" ] || PYTHONPATH=$U/gguf-py python3 "$U/convert_hf_to_gguf.py" "$W/hf" --outtype bf16 --outfile "$REF" > "$OUT/convert.log" 2>&1 || { tail -5 "$OUT/convert.log"; fail convert; }
say "BF16 GGUF: $(du -BG "$REF" | cut -f1)"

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

step "Lamplight reads the BF16 brain (its next-word odds = the KLD reference, $KLD_CHUNKS x $KLD_CTX tokens of wikitext-2 test)"
bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" > "$OUT/kld-ref.log" 2>&1 && [ -s "$OUT/kld/base.kld" ] || { tail -5 "$OUT/kld-ref.log"; fail "BF16 in Lamplight"; }
say "BF16: $(grep -o 'Final estimate.*' "$OUT/kld/base.log")"

# transformers can't run a pre-quantized ModelOpt checkpoint (try 3: "Unknown quantization type, got modelopt", then NaN
# logits), so the Hessian pass reads a plain BF16 copy unpacked by llama.cpp's converter's rules (hf_dequant.py)
HFB=$W/hf
if python3 -c "import json,sys; c=json.load(open(sys.argv[1])); sys.exit(0 if 'quantization_config' in c or any(isinstance(v, dict) and 'quantization_config' in v for v in c.values()) else 1)" "$W/hf/config.json"; then
  step "unpack the quantized checkpoint to BF16 for transformers"
  HFB=$W/hf-bf16
  [ -e "$HFB/.hf_dequant-v2" ] || { rm -rf "$HFB" "$W/hess"; }   # older copies cast float32 weights to BF16 (try 7)
  [ -s "$HFB/config.json" ] || python3 "$TP/hf_dequant.py" --src "$W/hf" --out "$HFB" > "$OUT/dequant.log" 2>&1 || { rm -rf "$HFB"; tail -5 "$OUT/dequant.log"; fail unpack; }
  say "$(tail -1 "$OUT/dequant.log")"
fi
if [ "${DIAG:-0}" = 1 ]; then  # tries 7-8: odds went NaN after the first chunks; find which piece does it, then stop
  step "what turns the odds non-finite (stages 0-5)"
  timeout 1800 python3 "$TP/hess_probe.py" --model "$HFB" --text "$TR" --match-gguf "$REF" --only "^blk\.($LAYERS)\." --devices "$NGPU" \
    --ctx 256 > "$OUT/probe.log" 2>&1; grep "^probe:" "$OUT/probe.log" | while read -r l; do say "$l"; done; tail -4 "$OUT/probe.log" | while read -r l; do say "probe.log: ${l:0:300}"; done
  step done; say "DIAG DONE"; exit 0
fi
step "frame: the BF16 brain at Q8_0 with token table $EMB_TYPE and head $HEAD_TYPE (the coded tensors are replaced)"
FRAME=$W/frame.gguf
[ -s "$FRAME" ] || "$B/llama-quantize" --token-embedding-type "$EMB_TYPE" --output-tensor-type "$HEAD_TYPE" "$REF" "$FRAME" Q8_0 "$JOBS" > "$OUT/frame.log" 2>&1 || fail frame
TRH=$TR
if [ "$CALIB" = 1 ]; then
  step "calibration text: Bob's tool work, done by the brain itself (Q8 frame on every card), half and half with wikitext"
  if [ "$(node --version 2>/dev/null)" != "$NODE_V" ]; then
    [ -x "$W/node-$NODE_V-linux-x64/bin/node" ] || { curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" -o "$W/node.tar.xz" && tar -xJf "$W/node.tar.xz" -C "$W"; } || fail node
    export PATH="$W/node-$NODE_V-linux-x64/bin:$PATH"
  fi
  # WICK=1 on a kept pod whose calibration has no spans: write the text again (the jobs are kept, only calib_text reruns)
  [ "$WICK" = 1 ] && [ -s "$OUT/calib.txt" ] && [ ! -s "$OUT/calib.spans.json" ] && { say "WickTrim needs the spans: calibration text written again"; rm -f "$OUT/calib.txt"; }
  if [ ! -s "$OUT/calib.txt" ]; then
    # Nov 30: both cards serve the frame (canary 4: one card held 1 job at a time at 128K; the second card sat idle)
    GGUF="$FRAME" TOKENIZER="$HFB" PLAIN="$TR" TOKENS=$((CHUNKS * CTX)) TOOL_SHARE="$TOOL_SHARE" OUT="$OUT" W="$W" SERVER="$B/llama-server" \
      N_BLENDER="$N_BLENDER" N_UNREAL="$N_UNREAL" N_WEB="$N_WEB" DEV_SETS="$DEV_SETS" DEV_N="$DEV_N" UNREAL="$UNREAL" SPANS="$WICK" PARALLEL=4 bash "$TP/calib/calib-make.sh" > "$OUT/calib-make.log" 2>&1
    grep "^calib" "$OUT/calib-make.log" | while read -r l; do say "$l"; done
    grep -q "^CALIB DONE" "$OUT/calib-make.log" || { rm -f "$OUT/calib.txt"; fail calibration; }
  else say "calibration text kept from the last run: $(cat "$OUT/calib.json" | tr -d '\n ' | head -c 300)"; fi
  TRH=$OUT/calib.txt
  # 30 Nov (inkcan5 stopped at the heal 3.5 h in: the canary's 2 repo jobs gave 3395 tokens, under heal_trl's 9 chunks):
  # the heal text's size is checked here, before the long steps. The canary now runs 4 jobs of each tuning set.
  if [ "$HEAL" = 1 ]; then ht=$(python3 -c "import json,sys; print(int(json.load(open(sys.argv[1])).get('heal_tokens') or 0))" "$OUT/calib.json" 2>/dev/null || echo 0)
    if [ "$ht" -lt $((2 * CTX)) ]; then say "no heal: the passed tuning jobs give $ht tokens, under 2 chunks of $CTX (raise DEV_N or DEV_SETS)"; HEAL=0
    elif [ "$ht" -lt $((9 * CTX)) ]; then say "heal text is short: $ht tokens, $((ht / CTX)) chunks of $CTX (the heal holds back a quarter for its check)"
    else say "heal text: $ht tokens, $((ht / CTX)) chunks of $CTX"; fi; fi
fi

step "Hessians, both factors, every expert ($CHUNKS x $CTX tokens, layers over $NGPU cards)"
H=$W/hess
# Hessians from another text (wikitext only, or an older calibration) are made again
TS=$( { sha256sum < "$TRH"; echo "$CHUNKS $CTX $LAYERS"; } | sha256sum | cut -c1-16)
[ -s "$H/info.json" ] && [ "$(cat "$H/.text-sha" 2>/dev/null)" != "$TS" ] && { say "Hessians were from another text: made again"; rm -rf "$H"; }
[ -s "$H/info.json" ] || timeout $((STEP_MIN * 60)) python3 "$TP/hess_hf.py" --model "$HFB" --text "$TRH" --out "$H" --chunks "$CHUNKS" --ctx "$CTX" \
  --devices "$NGPU" --match-gguf "$REF" --expert-gb "$EXPERT_GB" --only "^blk\.($LAYERS)\." > "$OUT/hess.log" 2>&1 || { tail -5 "$OUT/hess.log"; fail hessians; }
echo "$TS" > "$H/.text-sha"
python3 -c "import json,sys; d=json.load(open(sys.argv[1])); d.pop('names'); print(json.dumps(d))" "$H/info.json" | tee "$OUT/hess-info.json" | tee -a "$S"
say "expert blocks with no match: $(grep -c "no GGUF tensor matches" "$OUT/hess.log" || true)"
# WickTrim (WICK=1; the owner, 30 Nov: one calibration run for both): a second Hessian set from the same text whose
# H_out counts only the words the brain itself chose (calib.spans.json, wick_mask.py: not what it read, not what the
# grammar writes for it). H_in is the same as above; only the backward differs.
HM=$W/hess-masked
if [ "$WICK" = 1 ]; then
  [ -s "$OUT/calib.spans.json" ] || fail "WICK=1 needs calib.spans.json (calibration with SPANS=1; remove calib.txt to make it again)"
  step "WickTrim Hessians: H_out on the brain's own words only (the same $CHUNKS x $CTX tokens)"
  TSM=$( { echo "$TS"; sha256sum < "$OUT/calib.spans.json"; } | sha256sum | cut -c1-16)
  [ -s "$HM/info.json" ] && [ "$(cat "$HM/.text-sha" 2>/dev/null)" != "$TSM" ] && rm -rf "$HM"
  [ -s "$HM/info.json" ] || timeout $((STEP_MIN * 60)) python3 "$TP/hess_hf.py" --model "$HFB" --text "$TRH" --spans "$OUT/calib.spans.json" --out "$HM" --chunks "$CHUNKS" --ctx "$CTX" \
    --devices "$NGPU" --match-gguf "$REF" --expert-gb "$EXPERT_GB" --only "^blk\.($LAYERS)\." > "$OUT/hess-masked.log" 2>&1 || { tail -5 "$OUT/hess-masked.log"; fail "masked hessians"; }
  echo "$TSM" > "$HM/.text-sha"
  say "WickTrim mask: $(grep -h 'spans:' "$OUT/hess-masked.log" | tail -1); $(python3 -c "import json,sys; r=json.load(open(sys.argv[1])); print('calls masked', r.get('mask_calls_masked'), ', kept whole', r.get('mask_calls_kept_whole'), ', replies the template moved', r.get('mask_replies_moved'))" "$OUT/calib.json")"
fi

MATCH="^blk\.($LAYERS)\.(attn_(q|k|v|output|gate)|ffn_(gate_up|down)_exps)\.weight\$"
run() {  # run <codes dir> <bits> <mode> [--plan file]: one trl_run over every card
  local C=$1 k=$2 m=$3 cs; shift 3
  # finished tensors are kept between runs (trl_run skips them); a git pull that changes the coding code or this
  # step's settings starts the step again (stamp missing = made by this same code before stamps: kept)
  cs=$( { cat "$TP/trl_quant.py" "$TP/trl_run.py" "$TP/trl_cuda.py"; echo "$k $m $* $MATCH ${HH:-$H}"; cat "${HH:-$H}/info.json"; for x in "$@"; do [ -f "$x" ] && cat "$x"; done; } | sha256sum | cut -c1-16)
  [ -d "$C" ] && [ -s "$C/.code-sha" ] && [ "$(cat "$C/.code-sha")" != "$cs" ] && { say "$(basename "$C"): code or settings changed, coding again"; rm -rf "$C"; }
  mkdir -p "$C"; echo "$cs" > "$C/.code-sha"
  timeout $((STEP_MIN * 60)) python3 "$TP/trl_run.py" --weights "$REF" --hess "${HH:-$H}" --out "$C" --bits "$k" --mode "$m" --devices "$NGPU" \
    --match "$MATCH" "$@" > "$OUT/$(basename "$C").log" 2>&1 || { tail -5 "$OUT/$(basename "$C").log"; fail "trellis $(basename "$C")"; }
  cp "$C/report.tsv" "$OUT/report-$(basename "$C").tsv"
  grep -h "tensors in" "$OUT/$(basename "$C").log" | while read -r l; do say "$l"; done   # where the time went: loading vs coding
  say "$(basename "$C"): $(awk -F'\t' '{n++; s+=$7; d+=$6; b+=$9} END{printf "%d tensors, %.0f s summed per tensor, drift estimate %.4g, %.3f GB", n, s, d, b/1e9}' "$C/report.tsv")"
}
# WICK=1: the same LDLQ codes (LDLQ reads only H_in) measured a second time against the masked H_out, for WickTrim's plan
for k in 1 2 3 4; do step "trellis $k bits, LDLQ, every coded tensor over $NGPU cards"
  if [ "$WICK" = 1 ]; then run "$W/codes-ldlq-$k" $k ldlq --hess2 "$HM" --out2 "$W/mask-ldlq-$k"; else run "$W/codes-ldlq-$k" $k ldlq; fi; done
step "bits by part: widths within TRL2-LDLQ's bytes"
python3 "$TP/trl_parts.py" --codes "$W"/codes-ldlq-{1,2,3,4} --same-as "$W/codes-ldlq-2" --out "$OUT/plan.tsv" --merge "$W/codes-part-ldlq" \
  --report "$OUT/parts.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail parts
step "by part + YAQA (the same widths)"; run "$W/codes-part-yaqa" 2 yaqa --plan "$OUT/plan.tsv"
NC="TRL2-LDLQ=codes-ldlq-2 PART-LDLQ=codes-part-ldlq PART-YAQA=codes-part-yaqa"
if [ "$WICK" = 1 ]; then
  # every masked number from hess-masked (one scale): the cut costs and the rounding costs; compare with plain by rank only
  step "WickTrim plan: cut and bits from one budget (the same bytes as TRL2-LDLQ), cuts only recorded"
  [ -s "$W/cuts.tsv" ] && [ "$W/cuts.tsv" -nt "$HM/info.json" ] || python3 "$TP/wick_cut_cost.py" --weights "$REF" --hess "$HM" --out "$W/cuts.tsv" --match "^blk\.($LAYERS)\..*_exps\.weight\$" > "$OUT/wick-cuts.log" 2>&1 || { tail -5 "$OUT/wick-cuts.log"; fail "wick cut costs"; }
  TOPK=$(python3 -c "import json,sys; c=json.load(open(sys.argv[1])); c=c.get('text_config', c); print(c.get('num_experts_per_tok') or c.get('moe_top_k') or 8)" "$HFB/config.json")
  python3 "$TP/wick_plan.py" --codes "$W"/mask-ldlq-{1,2,3,4} --cuts "$W/cuts.tsv" --same-as "$W/mask-ldlq-2" --keep-fracs 1,0.9,0.8 --top-k "$TOPK" \
    --out "$OUT/wick-plan-best.tsv" --keep-out "$OUT/wick-keep.json" --report "$OUT/wick.json" 2>&1 | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "wick plan"
  python3 "$TP/wick_plan.py" --codes "$W"/mask-ldlq-{1,2,3,4} --cuts "$W/cuts.tsv" --same-as "$W/mask-ldlq-2" --keep-fracs 1 --top-k "$TOPK" \
    --out "$OUT/wick-plan.tsv" --keep-out "$W/wick-keep-all.json" > "$OUT/wick-plan-all.log" 2>&1 || { tail -5 "$OUT/wick-plan-all.log"; fail "wick plan (keep all)"; }
  say "WickTrim row keeps every expert (a cut file needs prune + reconvert: the best cut above is only recorded)"
  step "WickTrim by part + YAQA on the masked H_out (the plan's widths)"; HH=$HM run "$W/codes-wick-yaqa" 2 yaqa --plan "$OUT/wick-plan.tsv"
  NC="$NC WICK-YAQA=codes-wick-yaqa"
fi
# the owner, 30 Nov: "The heal should be on our successful jobs in the models tool-shape": the heal's text is only the
# chats of tuning-set jobs (mail, office, repo; never held-out) that Bob's own scorers passed, written by this brain
# itself (calib-heal.txt); no wikitext, no public chats. With none, there is no heal row.
HT=$OUT/calib-heal.txt
if [ "$HEAL" = 1 ] && { [ "$CALIB" != 1 ] || [ ! -s "$HT" ]; }; then say "no heal: no passed tuning jobs to learn from (calib-heal.txt is empty or CALIB=0)"; HEAL=0; fi
if [ "$HEAL" = 1 ]; then  # the owner, 29 Nov: "heal it with real work": the coded file's side vectors learn the full brain's odds
  step "heal by part + YAQA against the full brain (side vectors only: same size, same speed) on its own passed tuning jobs"
  HC=$W/codes-heal-part-yaqa
  hs=$( { cat "$TP/heal_trl.py"; find "$W/codes-part-yaqa" -name '*.npz' -printf '%P %s %T@\n' 2>/dev/null | sort; sha256sum < "$HT"; cat "$OUT/calib-heal-check.txt" 2>/dev/null | sha256sum; } | sha256sum | cut -c1-16)
  # plain-text ceiling: the end of wikitext-2 train (the calibration reads its start; the KLD rows use wikitext-2 test)
  tail -c 3000000 "$TR" > "$W/heal-ceiling.txt"
  CHK=(); [ -s "$OUT/calib-heal-check.txt" ] && CHK=(--check-text "$OUT/calib-heal-check.txt")
  [ -s "$HC/heal-report.json" ] && [ "$(cat "$HC/.heal-sha" 2>/dev/null)" = "$hs" ] || {
    rm -rf "$HC"; python3 "$TP/heal_trl.py" --model "$HFB" --codes "$W/codes-part-yaqa" --gguf "$REF" --text "$HT" --out "$HC" --devices "$NGPU" \
      --ctx "$CTX" --chunks "$HEAL_CHUNKS" "${CHK[@]}" --ceiling-text "$W/heal-ceiling.txt" --ceiling "$HEAL_CEILING" > "$OUT/heal.log" 2>&1 || { tail -5 "$OUT/heal.log"; fail heal; }
    echo "$hs" > "$HC/.heal-sha"; }
  cp "$HC/heal-report.json" "$OUT/heal-report.json"; say "$(grep '^heal_trl: \(healed\|NOT\)' "$OUT/heal.log" | tail -1)"
  NC="$NC HEAL-PART-YAQA=codes-heal-part-yaqa"
fi

ROWS=()
for nc in $NC; do N=${nc%%=*}
  step "write $N"
  [ -s "$KEEP/$N.gguf" ] && [ -z "$(find -L "$W/${nc#*=}" -newer "$KEEP/$N.gguf" -name '*.npz' | head -1)" ] || python3 "$TP/trl_write.py" --base "$FRAME" --codes "$W/${nc#*=}" --out "$KEEP/$N.gguf" >> "$OUT/write.log" 2>&1 || fail "write $N"
  ROWS+=("$N=$KEEP/$N.gguf")
done
if [ "$STOCK" = 1 ]; then
  step "yardstick: llama-quantize IQ2_XXS with an imatrix (same token table and head)"
  IM=$W/imatrix.gguf
  [ -s "$IM" ] || "$B/llama-imatrix" -m "$REF" -f "$TR" -c 512 --chunks 128 -ngl 99 -o "$IM" > "$OUT/imatrix.log" 2>&1 || fail imatrix
  [ -s "$KEEP/STOCK-IQ2_XXS.gguf" ] || "$B/llama-quantize" --imatrix "$IM" --token-embedding-type "$EMB_TYPE" --output-tensor-type "$HEAD_TYPE" \
    "$REF" "$KEEP/STOCK-IQ2_XXS.gguf" IQ2_XXS "$JOBS" > "$OUT/quant-stock.log" 2>&1 || fail "quant stock"
  ROWS+=("STOCK-IQ2_XXS=$KEEP/STOCK-IQ2_XXS.gguf")
fi

step sizes
for nf in "${ROWS[@]}"; do N=${nf%%=*} F=${nf#*=}
  python3 - "$F" "$N" <<'PY' | tee -a "$S"
import os, re, sys, gguf
r = gguf.GGUFReader(sys.argv[1]); lin = re.compile(r"^blk\.\d+\.(attn_(q|k|v|output|gate)|ffn_(gate_up|down)_exps)\.(weight|trellis_s16|trellis_pre|trellis_post)$")
b = sum(int(t.n_bytes) for t in r.tensors if lin.match(t.name)); n = sum(int(t.n_elements) for t in r.tensors if lin.match(t.name) and t.name.endswith(".weight") and not t.tensor_type.name.startswith("TRL"))
n += sum(int(t.shape[1]) * int(t.shape[0]) * 8 // int(t.tensor_type.name[3:]) * (int(t.shape[2]) if len(t.shape) > 2 else 1) for t in r.tensors if t.tensor_type.name.startswith("TRL"))
print(f"{sys.argv[2]}: file {os.path.getsize(sys.argv[1]) / 1e9:.3f} GB, coded linears {8 * b / max(n, 1):.3f} bits a weight (sides counted)")
PY
done

# the yardstick (YARD=1, on with WICK): the stock file Bob's catalog runs (unsloth UD-Q4_K_M, mainline layout), unchanged
if [ "$YARD" = 1 ]; then
  step "yardstick: $YARD_REPO $YARD_FILE (mainline layout), as downloaded"
  YF=$KEEP/YARD-UD-Q4.gguf
  [ -s "$YF" ] || python3 - "$YARD_REPO" "$YARD_FILE" "$YF" > "$OUT/yard.log" 2>&1 <<'PY' || { tail -5 "$OUT/yard.log"; fail yardstick; }
import os, shutil, sys
from huggingface_hub import HfApi, hf_hub_download
repo, want, out = sys.argv[1:4]
fs = [f for f in HfApi().list_repo_files(repo) if want in f and f.startswith("Mainline_Support/") and f.endswith((".gguf", ".gguf_file"))]
if len(fs) != 1: raise SystemExit(f"yard: want one mainline {want} file in {repo}, found {fs}")
p = hf_hub_download(repo, fs[0], local_dir=os.path.dirname(out) + "/.yard"); shutil.move(p, out); print("yard:", fs[0], os.path.getsize(out))
PY
  ROWS+=("YARD-UD-Q4=$YF")
fi
# the frame alone (nothing coded: every coded tensor at Q8_0): the floor the coded rows sit on, so a canary with few
# coded layers can be read (canary 4, 30 Nov: rows 0.0090-0.0096 were mostly the frame's own drift)
ROWS+=("FRAME=$FRAME")
step "KLD against BF16 (the same positions as the reference)"
bash "$P/kld_check.sh" "$REF" "$TE" "$OUT/kld" "$B/llama-perplexity" "${ROWS[@]}" > "$OUT/kld.log" 2>&1 || fail kld
cat "$OUT/kld/kld.tsv" | tee -a "$S"
if [ -s "$OUT/calib-test.txt" ]; then  # the same rows on Bob's tool work the calibration never saw (every 5th calibration job)
  step "KLD on Bob's tool work kept out of the calibration"
  bash "$P/kld_check.sh" "$REF" "$OUT/calib-test.txt" "$OUT/kld-tools" "$B/llama-perplexity" "${ROWS[@]}" > "$OUT/kld-tools.log" 2>&1 && sed 's/^/tools: /' "$OUT/kld-tools/kld.tsv" | tee -a "$S" ||
    say "tool-work KLD did not run (kld-tools.log): $(tail -2 "$OUT/kld-tools.log" | tr '\n' ' ')"
fi
step "one greedy answer each"
for nf in "${ROWS[@]}"; do N=${nf%%=*} F=${nf#*=}
  A=$("$B/llama-completion" -m "$F" -p "The capital of France is" -n 12 --temp 0 -no-cnv --no-display-prompt -ngl 99 2>/dev/null | tr '\n' ' ' | head -c 120)
  say "$N: The capital of France is$A"
done
(cd "$KEEP" && sha256sum *.gguf > "$OUT/keep-sha256.txt")
if [ "$PICK" = 1 ]; then  # the owner, 30 Nov ("Go all"): pick the file on Bob's held-out jobs, not on drift alone
  step "pick the file: Bob's held-out jobs on every candidate ($PICK_SETS; Unreal editor: $UNREAL)"
  [ -f "$W/lab-bob/app/model-lab/calib-ideas.mjs" ] || fail "pick: the Lab harness is made by the calibration step (CALIB=1)"
  # Nov 30 (the owner: cut the hours): the pick runs plain NariQ, by part + YAQA and its heal (PICK_ROWS); by part
  # without YAQA still gets its KLD rows. FRAME only with PICK_FRAME=1.
  PR=""; for nf in "${ROWS[@]}"; do case ${nf%%=*} in FRAME) [ "$PICK_FRAME" = 1 ] && PR="$PR $nf";; STOCK-*) ;; *) [[ " $PICK_ROWS " == *" ${nf%%=*} "* ]] && PR="$PR $nf";; esac; done
  ROWS="${PR# }" LAB="$W/lab-bob/app/model-lab" SERVER="$B/llama-server" BPY="$W/bpy/bin/python" OUT="$OUT/pick" PACK="$OUT/pick.tgz" \
    SETS="$PICK_SETS" UNREAL="$UNREAL" GPUS="$NGPU" bash "$TP/pick/pick-jobs.sh" > "$OUT/pick.log" 2>&1
  grep "^pick" "$OUT/pick.log" | while read -r l; do say "$l"; done
  grep -q "^PICK DONE" "$OUT/pick.log" && grep -E "^\*\*Pick|^\| " "$OUT/pick/pick.md" | tee -a "$S" || fail pick
fi
step done; say "INK DONE (files in $KEEP)"
