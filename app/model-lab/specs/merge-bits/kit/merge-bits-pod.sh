#!/usr/bin/env bash
# merge-bits-pod.sh (8 Dec 2026): does folding experts together and spending the freed bytes on more bits beat keeping
# every expert at fewer bits? The owner's idea, 7 Dec: "pack the right amount of 2b experts into the same size as you
# would have bits in a 4b and turn all those experts into one 4b expert", "two heads is better than one".
# Brain: Qwen/Qwen3.6-35B-A3B (official BF16; 256 experts, 8 per word, the same layout as Qwen 4 35B), converted by
# Lamplight's own converter. Engine: Lamplight a3a5765c (version 50). One 48 GB card, about 3 hours, cap $4.
# Unproven in our lab, as we have yet to test.
#
# Every arm keeps the non-expert tensors at Q8_0, so the drift is the experts' alone. Expert bytes, roughly:
#   all-iq2xxs  all 256 experts at IQ2_XXS (2.06 bits)        ~ the same expert bytes as the next three
#   cut-iq4xs   the 128 busiest kept at IQ4_XS (4.25 bits), the other 128 cut (the Lab's plain cut)
#   fold-iq4xs  the same 128 kept at IQ4_XS, each cut expert folded into its nearest kept twin first (the Forge's fold)
#   all-iq4xs   all 256 at IQ4_XS: the ceiling, twice the expert bytes
#   cut-q8, fold-q8  the cut and folded brains at Q8_0: what cutting and folding cost with almost no rounding
# Optional (ARMS): cut-iq2xxs fold-iq2xxs.
# The fold is Lightsmith model-lab/forge/pod/fold.py (copied unchanged); the keep list is the Lab's busiest-by-count
# rule on llama-imatrix counts (made from training text only). Each brain gets its own imatrix for its own rounding.
# Drift: KLD against the full brain at Q8_0, 32 x 2048 tokens of wikitext-2 test and of the Bob lessons' drift half
# (the other half is the imatrix text). Speed: llama-bench pp512 / tg128 on the card. Held-out jobs are not used.
# Pod: one 40 GB+ card, 60 GB+ RAM, 300 GB+ disk (run 1 filled 270 GB; each brain's BF16 file is now deleted once no
# later arm needs it, and the full Q8_0 once the references are made) (67 GB download, 67 GB BF16, 37 GB Q8_0, 2 x 34 GB cut/fold BF16,
# 2 x 19 GB their Q8_0, one arm file at a time). PyTorch image preferred (fold and the converter need torch).
# Env: OUT, W, CAP_USD (4), ARMS, PRELAUNCH=1 (check only), DRY=1 (cloud dry run, no card: fake tools, no downloads).
# Ends with "MERGEBITS DONE" or "MERGEBITS FAILED <why>". A failed arm is reported ("ARM <name> FAILED") and skipped.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); KC=${KC:-$HERE/kit-common}
OUT=${OUT:-/workspace/mergebits-results}; W=${W:-/workspace/mergebits}; JOBS=${JOBS:-$(nproc)}
CAP_USD=${CAP_USD:-4}
HF_MODEL=Qwen/Qwen3.6-35B-A3B; HF_REV=345d467b117d1fd5eda9b879a5988de9ae5f47a7
LAMPLIGHT_SHA=a3a5765c746c955246cbbdd9ab6ca616b436dcf3
KEEP=${KEEP:-128}; CTX=2048; CHUNKS=32; IM_CHUNKS=${IM_CHUNKS:-160}
ARMS=${ARMS:-"all-iq2xxs all-iq4xs cut-q8 fold-q8 cut-iq4xs fold-iq4xs"}; DRY=${DRY:-0}

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/intent.txt; bad=()
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "model: $HF_MODEL @ ${HF_REV:0:12} BF16   engine: Lamplight ${LAMPLIGHT_SHA:0:12}   keep $KEEP of 256   drift: $CHUNKS x $CTX   arms: $ARMS   cap: \$$CAP_USD"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  [ "$HF_REV" = "$(want revision)" ] || bad+=("revision differs from intent.txt")
  [ "$LAMPLIGHT_SHA" = "$(want lamplight)" ] || bad+=("Lamplight commit differs from intent.txt")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want cap_usd)" || bad+=("cap \$$CAP_USD is over the kit's \$$(want cap_usd)")
  [ "$DRY" = 1 ] || [ "$KEEP" = 128 ] || bad+=("KEEP=$KEEP: the real run keeps 128 of 256 (half the experts, double the bits)")
  for a in $ARMS; do case $a in cut-q8|fold-q8|all-iq2xxs|all-iq4xs|cut-iq4xs|fold-iq4xs|cut-iq2xxs|fold-iq2xxs) ;; *) bad+=("unknown arm $a");; esac; done
  python3 "$KC/safety_check.py" "$HERE/merge-bits-pod.sh" "$I" || bad+=("safety check")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1   # the pod checks itself first too

source "$KC/safety.sh"
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
kc_safety_start "$OUT" || exit 1
say() { echo "$*" | tee -a "$S"; }
fail() { say "MERGEBITS FAILED $1"; kc_stop "failed: $1"; exit 1; }
T0=$(date +%s); LAST=$T0; EXP=0; NAME=start
step() { local now; now=$(date +%s)
  [ "$EXP" -gt 0 ] && [ $((now - LAST)) -gt $((2 * EXP)) ] && say "PACE SLOW: '$NAME' took $((now - LAST)) s, expected about $EXP s"
  NAME=$1; EXP=${2:-0}
  echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $1 (expected ~${EXP} s)" | tee -a "$OUT/steps.log"; LAST=$now; }

B=$W/ll/build/bin; HF=$W/hf; T=$W/text
if [ "$DRY" = 1 ]; then
  step dry-tools 0
  bash "$HERE/dry-tools.sh" "$W" || fail "dry tools"
  kc_job_saved "$OUT" dry-tools
else
  step tools 400
  command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
  command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
  python3 -c "import torch" 2>/dev/null || pip install -q torch >"$OUT/pip-torch.log" 2>&1 || fail "pip torch"
  pip install -q numpy safetensors huggingface_hub hf_transfer sentencepiece pyyaml "transformers>=4.57" >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail pip; }
  nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
  VRAM=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1); [ "${VRAM:-0}" -ge 40000 ] || fail "card under 40 GB ($VRAM MiB): the Q8_0 reference is 37 GB"
  FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9); [ "$FREE" -ge 300 ] || fail "under 300 GB free disk ($FREE GB)"
  RAM=$(free -g | awk '/Mem/{print $2}'); [ "$RAM" -ge 60 ] || fail "under 60 GB RAM ($RAM GB)"
  say "card: $(sed -n 2p "$OUT/gpu.txt"), $JOBS cores, RAM $RAM GB, disk free ${FREE} GB, torch $(python3 -c 'import torch; print(torch.__version__, torch.cuda.is_available())')"
  kc_job_saved "$OUT" tools

  step "Lamplight ${LAMPLIGHT_SHA:0:12} (CUDA $ARCH)" 1400
  if [ "$(git -C "$W/ll" rev-parse HEAD 2>/dev/null)" != "$LAMPLIGHT_SHA" ]; then
    rm -rf "$W/ll"; git init -q "$W/ll" && git -C "$W/ll" remote add origin https://github.com/MouseWurX/lamplight.git &&
      git -C "$W/ll" fetch -q --depth 1 origin "$LAMPLIGHT_SHA" && git -C "$W/ll" checkout -q FETCH_HEAD || fail "fetch Lamplight"
  fi
  [ -x "$B/llama-perplexity" ] && [ -x "$B/llama-bench" ] && [ -x "$B/llama-quantize" ] && [ -x "$B/llama-imatrix" ] || {
    cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
      -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-perplexity llama-bench llama-quantize llama-imatrix >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }; }
  "$B/llama-perplexity" --list-devices > "$OUT/devices.txt" 2>&1 || true
  grep -q CUDA "$OUT/devices.txt" || fail "the engine sees no CUDA card"
  kc_job_saved "$OUT" build

  step "downloads: $HF_MODEL BF16 (67 GB, sha256 checked against the commit's LFS hashes), wikitext-2, Bob lessons" 1200
  export HF_HUB_ENABLE_HF_TRANSFER=1
  kc_download "$HF" python3 "$HERE/fetch.py" model "$HF" >> "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail "download model"; }
  kc_download "$T" python3 "$HERE/fetch.py" texts "$T" >> "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail "download texts"; }
  grep -E 'sha256|MISMATCH' "$OUT/download.txt" | tee -a "$S"
  kc_job_saved "$OUT" downloads

  step "convert: Lamplight's converter, BF16 GGUF" 1000
  python3 "$W/ll/convert_hf_to_gguf.py" "$HF" --outtype bf16 --outfile "$W/full-bf16.gguf" > "$OUT/convert.log" 2>&1 || { tail -20 "$OUT/convert.log"; fail convert; }
  rm -rf "$HF"   # the safetensors are not needed again (cut and fold work on the GGUF)
  kc_job_saved "$OUT" convert
fi
export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}; export PYTHONPATH="$W/ll/gguf-py:${PYTHONPATH:-}"
PP=(-c "$CTX" -ngl 99 -fa on --chunks "$CHUNKS")

step "texts: the lessons split in two (imatrix half, drift half), imatrix text = lessons half + 300 KB wiki train" 60
python3 "$HERE/lessons_text.py" "$T/lessons.jsonl" "$T/lessons-calib.txt" "$T/lessons-drift.txt" | tee -a "$S" || fail "lessons text"
{ cat "$T/lessons-calib.txt"; head -c 300000 "$T/wiki.train.raw"; } > "$T/calib.txt"
kc_job_saved "$OUT" texts

q8() { "$B/llama-quantize" "$1" "$2" Q8_0 "$JOBS" > "$OUT/quantize-$3.log" 2>&1; }
imat() { "$B/llama-imatrix" -m "$1" -f "$T/calib.txt" -o "$2" --output-format gguf -c 512 --chunks "$IM_CHUNKS" -ngl 99 > "$OUT/imatrix-$3.log" 2>&1; }

step "full brain: Q8_0 (the reference) and its imatrix ($IM_CHUNKS x 512 of training text)" 900
q8 "$W/full-bf16.gguf" "$W/full-q8.gguf" full || fail "Q8_0 of the full brain"
imat "$W/full-q8.gguf" "$W/im-full.gguf" full || { tail -5 "$OUT/imatrix-full.log"; fail "imatrix full"; }
python3 "$HERE/counts.py" "$W/im-full.gguf" "$OUT/counts.json" | tee -a "$S" || fail counts
kc_job_saved "$OUT" full

for TX in wiki lessons; do
  F=$T/wiki.test.raw; [ "$TX" = lessons ] && F=$T/lessons-drift.txt
  step "reference: $TX on the full brain at Q8_0, $CHUNKS x $CTX" 150
  "$B/llama-perplexity" -m "$W/full-q8.gguf" "${PP[@]}" -f "$F" --kl-divergence-base "$W/ref-$TX.kld" > "$OUT/ref-$TX.log" 2>&1 || fail "reference $TX"
  kc_job_saved "$OUT" "ref-$TX"
done

rm -f "$W/full-q8.gguf"   # the references and the full imatrix are made; the full Q8_0 is not read again
for M in cut fold; do
  case " $ARMS" in *" $M-"*) ;; *) continue;; esac   # no arm of this run needs it (run 3: ARMS=all-iq2xxs)
  step "$M: keep the $KEEP busiest experts per layer$([ $M = fold ] && echo ', fold the other 128 into them (Forge fold.py)')" $([ $M = fold ] && echo 1500 || echo 600)
  python3 "$HERE/cutfold.py" "$M" "$W/full-bf16.gguf" "$W/$M-bf16.gguf" "$OUT/counts.json" "$KEEP" "$OUT/$M-report.json" > "$OUT/$M.log" 2>&1 || { tail -15 "$OUT/$M.log"; fail "$M"; }
  tail -1 "$OUT/$M.log" | tee -a "$S"
  step "$M: Q8_0 and its own imatrix" 700
  q8 "$W/$M-bf16.gguf" "$W/$M-q8.gguf" "$M" || fail "Q8_0 of $M"
  imat "$W/$M-q8.gguf" "$W/im-$M.gguf" "$M" || { tail -5 "$OUT/imatrix-$M.log"; fail "imatrix $M"; }
  kc_job_saved "$OUT" "$M"
done

for A in $ARMS; do
  SRC=${A%%-*}; TY=${A#*-}; F_ARM=$W/arm.gguf; rm -f "$F_ARM"; [ "$SRC" = all ] && SRC=full   # run 1 bug: "all" arms read the full brain's files
  if [ "$TY" = q8 ]; then
    F_ARM=$W/$SRC-q8.gguf
  else
    ET=$TY; [ "$TY" = iq2xxs ] && ET=iq2_xxs; [ "$TY" = iq4xs ] && ET=iq4_xs
    step "arm $A: experts -> $ET, the rest Q8_0 ($SRC brain, its own imatrix)" 900
    FALL=()   # run 2: IQ2 needs imatrix numbers for every expert layer; layers the imatrix never ran get Q2_K (first match wins)
    if [[ "$ET" == iq2* ]]; then
      for L in $(python3 "$HERE/missing_im.py" "$W/$SRC-bf16.gguf" "$W/im-$SRC.gguf"); do FALL+=(--tensor-type "^blk\\.$L\\.ffn_.*_exps=q2_k"); done
      [ ${#FALL[@]} = 0 ] || say "arm $A: layer(s) $(python3 "$HERE/missing_im.py" "$W/$SRC-bf16.gguf" "$W/im-$SRC.gguf" | tr '\n' ' ')have no imatrix numbers (MTP), so their experts are Q2_K"
    fi
    if ! "$B/llama-quantize" --imatrix "$W/im-$SRC.gguf" "${FALL[@]}" --tensor-type "ffn_gate_exps=$ET" --tensor-type "ffn_up_exps=$ET" \
         --tensor-type "ffn_down_exps=$ET" --tensor-type "ffn_gate_up_exps=$ET" "$W/$SRC-bf16.gguf" "$F_ARM" Q8_0 "$JOBS" > "$OUT/quantize-$A.log" 2>&1; then
      say "ARM $A FAILED: llama-quantize ($(grep -m1 -iE 'error|missing' "$OUT/quantize-$A.log" | cut -c1-160))"; rm -f "$F_ARM"; kc_job_saved "$OUT" "arm-$A"; continue
    fi
  fi
  python3 "$HERE/sizes.py" "$F_ARM" > "$OUT/size-$A.txt" 2>>"$OUT/sizes.err"
  for TX in wiki lessons; do
    F=$T/wiki.test.raw; [ "$TX" = lessons ] && F=$T/lessons-drift.txt
    step "arm $A: drift on $TX" 150
    "$B/llama-perplexity" -m "$F_ARM" "${PP[@]}" -f "$F" --kl-divergence-base "$W/ref-$TX.kld" --kl-divergence > "$OUT/kld-$TX-$A.log" 2>&1 ||
      say "ARM $A: drift on $TX did not finish (see kld-$TX-$A.log)"
  done
  step "arm $A: llama-bench pp512 tg128 x2" 150
  "$B/llama-bench" -m "$F_ARM" -ngl 99 -fa 1 -p 512 -n 128 -r 2 > "$OUT/bench-$A.log" 2>&1 || say "ARM $A: bench failed (see bench-$A.log)"
  [ "$TY" = q8 ] || rm -f "$F_ARM"
  # free the disk as soon as no later arm needs a brain's full-size file (run 1 filled 270 GB)
  DONE_ARMS="${DONE_ARMS:-} $A"
  for X in full cut fold; do
    need=0; for B2 in $ARMS; do case " $DONE_ARMS " in *" $B2 "*) continue;; esac; s2=${B2%%-*}; [ "$s2" = all ] && s2=full; [ "$s2" = "$X" ] && [ "${B2#*-}" != q8 ] && need=1; done
    [ $need = 0 ] && [ -z "${MB_KEEP_FILES:-}" ] && [ -f "$W/$X-bf16.gguf" ] && { rm -f "$W/$X-bf16.gguf"; echo "freed $X-bf16.gguf" >> "$OUT/steps.log"; }
  done
  python3 "$HERE/summary.py" "$OUT" $ARMS > "$OUT/summary.tsv"
  kc_job_saved "$OUT" "arm-$A"
done

step summary 0
{ column -t -s $'\t' "$OUT/summary.tsv" 2>/dev/null || cat "$OUT/summary.tsv"; } | tee -a "$S"
python3 - "$OUT" <<'PY' | tee -a "$S"
import json, sys
for m in ('cut', 'fold'):
    try: r = json.load(open(f'{sys.argv[1]}/{m}-report.json'))
    except Exception: continue
    if m == 'fold': print(f"fold: router likeness of each folded expert to its kept twin, mean {r.get('router_cos_mean_all'):.3f} (Flash-Next, Nov: 0.02)")
PY
say "MERGEBITS DONE in $(( ($(date +%s) - T0) / 60 )) min"
kc_job_saved "$OUT" done
