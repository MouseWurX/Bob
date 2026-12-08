#!/usr/bin/env bash
# table-bits-pod.sh (8 Dec 2026): how much quality does Qwen 4 35B lose when its word-pair (n-gram) table gets fewer bits?
# Word-table run 1 showed that dropping rows costs too much (keeping every row the counting text read: KLD 0.55 wiki), so
# this tries smaller codes for every row instead. Spec: app/model-lab/specs/word-table.md, Step 3. Engine: Lamplight
# PR 83 at c80fd76e (run 1's build plus the 0306 hot-row fix). One 48 GB card, about 1 hour, cap $3. Unproven in our lab, as we have yet to test.
#
# Base: the shipped UD-Q4_K_XL (table IQ4_NL, 11.52 GB). Each arm is that file with ONLY the table rewritten by
# Lamplight's own llama-quantize (every other tensor copied unchanged through a per-tensor type list), so the drift is
# the table's alone. Arms (table size):
#   copy   IQ4_NL again, 11.52 GB: a pipeline check; drift must be near zero or the run says so loudly
#   q3_0   3.5 bits, 8.96 GB  (Lamplight 0038)
#   q2_kv  2.5 bits, 6.40 GB  (Lamplight 0046; best of four scales per block)
#   q2_0   2.25 bits, 5.76 GB (stock rounding; our weight check had it at 72% error, so this is the floor)
# The table is rewritten from its IQ4_NL values (no better copy in this file), so each arm carries IQ4_NL's error too.
# Trellis tables are not here: Lamplight can't read one yet.
# Steps: Lamplight (perplexity, bench, quantize; CUDA) -> model + texts (sha256 pinned) -> references on the shipped
# file (wikitext-2 test, the lessons' drift half; 32 x 2048; they also count table rows) -> hot-row retest for Lamplight
# handoff 7 -> per arm: write the file, drift on both texts,
# llama-bench pp512/tg128, delete the file -> summary.tsv.
# Pod: one 48 GB card, 128 GB+ RAM (the table is rewritten as 82 GB of floats), 120 GB+ disk. Run 1 had an A40, 503 GB RAM.
# Pace: each step has an expected time from word-table run 1 (A40); past 2x the summary gets "PACE SLOW" (flag only).
# Env: OUT, W, CAP_USD (3), ARMS, PRELAUNCH=1 (check only), DRY=1 (cloud dry run, no card: fake tools, no downloads).
# Ends with "TABLEBITS DONE" or "TABLEBITS FAILED <why>". A failed arm is reported ("ARM <name> FAILED") and skipped.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); KC=${KC:-$HERE/kit-common}
OUT=${OUT:-/workspace/tablebits-results}; W=${W:-/workspace/tablebits}; JOBS=${JOBS:-$(nproc)}
CAP_USD=${CAP_USD:-3}
HF_MODEL=unsloth/Qwen4-35B-A3B-GGUF; HF_REV=252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c
LAMPLIGHT_SHA=c80fd76e4864c919fa7c81dc156bd5c71d92bae9
CTX=2048; CHUNKS=32; ARMS=${ARMS:-"copy q3_0 q2_kv q2_0"}; DRY=${DRY:-0}

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/intent.txt; bad=()
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "model: $HF_MODEL @ ${HF_REV:0:12} UD-Q4_K_XL   engine: Lamplight ${LAMPLIGHT_SHA:0:12}   drift: $CHUNKS x $CTX   arms: $ARMS   cap: \$$CAP_USD"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  [ "$HF_REV" = "$(want revision)" ] || bad+=("revision differs from intent.txt")
  [ "$LAMPLIGHT_SHA" = "$(want lamplight)" ] || bad+=("Lamplight commit differs from intent.txt")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want cap_usd)" || bad+=("cap \$$CAP_USD is over the kit's \$$(want cap_usd)")
  for a in $ARMS; do case $a in copy|q3_0|q2_kv|q2_0|q4_0) ;; *) bad+=("unknown arm $a");; esac; done
  python3 "$KC/safety_check.py" "$HERE/table-bits-pod.sh" "$I" || bad+=("safety check")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1   # the pod checks itself first too

source "$KC/safety.sh"
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
kc_safety_start "$OUT" || exit 1
say() { echo "$*" | tee -a "$S"; }
fail() { say "TABLEBITS FAILED $1"; kc_stop "failed: $1"; exit 1; }
T0=$(date +%s); LAST=$T0; EXP=0; NAME=start
step() { local now; now=$(date +%s)
  [ "$EXP" -gt 0 ] && [ $((now - LAST)) -gt $((2 * EXP)) ] && say "PACE SLOW: '$NAME' took $((now - LAST)) s, expected about $EXP s"
  NAME=$1; EXP=${2:-0}
  echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $1 (expected ~${EXP} s)" | tee -a "$OUT/steps.log"; LAST=$now; }

B=$W/ll/build/bin
if [ "$DRY" = 1 ]; then
  # fake engine: quantize writes a file whose size and later "drift" follow the table type; perplexity writes a stub
  # base or a KLD block; bench prints a speed table. gguf-py is faked by a stub module.
  step dry-tools 0
  mkdir -p "$B" "$W/model/UD-Q4_K_XL" "$W/text" "$W/ll/gguf-py/gguf"
  echo m > "$W/model/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf"; echo m > "$W/model/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf"
  printf 'wiki test\n' > "$W/text/wiki.test.raw"
  python3 -c "import json; [print(json.dumps({'source':'s','job':str(i),'messages':[{'role':'user','content':'hi'},{'role':'assistant','content':'ok'}]})) for i in range(20)]" > "$W/text/lessons.jsonl"
  cat > "$W/ll/gguf-py/gguf/__init__.py" <<'PY'
import enum
class _T(enum.Enum): IQ4_NL = 20; Q4_K = 12; F32 = 0
class _Tensor:
    def __init__(s, n, t): s.name, s.tensor_type, s.shape = n, t, [128, 160003584] if n.startswith('per_layer') else [2048]
class GGUFReader:
    def __init__(s, p): s.tensors = [_Tensor('per_layer_token_embd.weight', _T.IQ4_NL), _Tensor('blk.0.attn_q.weight', _T.Q4_K), _Tensor('blk.0.attn_norm.weight', _T.F32)]
PY
  cat > "$B/llama-quantize" <<'SH'
#!/usr/bin/env bash
tf=; for ((i=1;i<=$#;i++)); do [ "${!i}" = --tensor-type-file ] && { j=$((i+1)); tf=${!j}; }; done
a=("$@"); n=${#a[@]}; out=${a[$((n-3))]}; t=$(head -1 "$tf" | cut -d= -f2)
echo "$t" > "$out"; echo "table -> $t"; [ "$t" = q2_0 ] && [ -n "${DRY_FAIL_Q2_0:-}" ] && exit 1; exit 0
SH
  cat > "$B/llama-perplexity" <<'SH'
#!/usr/bin/env bash
m=; base=; kl=0; for ((i=1;i<=$#;i++)); do case ${!i} in -m) j=$((i+1)); m=${!j};; --kl-divergence-base) j=$((i+1)); base=${!j};; --kl-divergence) kl=1;; --list-devices) echo "CUDA0: fake"; exit 0;; --help) echo "--table-keep FILE"; exit 0;; esac; done
[ -n "${LLAMA_TABLE_COUNT:-}" ] && python3 -c "import numpy as np; r=np.random.default_rng(1); c=(r.zipf(1.3,1000000)%50000).astype('<u4'); c[r.random(1000000)<0.4]=0; c.tofile('$LLAMA_TABLE_COUNT')"
if [ $kl = 0 ]; then printf '_logits_' > "$base"; echo "base written"; exit 0; fi
t=$(cat "$m"); case $t in iq4_nl) k=0.0004;; q3_0) k=0.03;; q2_kv) k=0.09;; q2_0) k=0.4;; *) k=0;; esac
printf 'Mean    KLD:   %s ±   0.001\nMedian  KLD:   %s\nSame top p: 90.000 ± 0.200 %%\n' $k $k
SH
  cat > "$B/llama-bench" <<'SH'
#!/usr/bin/env bash
echo "| model | size | params | backend | ngl | fa | test | t/s |"; echo "| qwen4 | 33 GiB | 56 B | CUDA | 99 | 1 | pp512 | 2600.00 ± 5 |"; echo "| qwen4 | 33 GiB | 56 B | CUDA | 99 | 1 | tg128 | 98.00 ± 1 |"
SH
  chmod +x "$B"/*
  kc_job_saved "$OUT" dry-tools
else
  step tools 300
  command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
  command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
  pip install -q numpy huggingface_hub hf_transfer sentencepiece pyyaml >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail pip; }
  nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
  VRAM=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1); [ "${VRAM:-0}" -ge 40000 ] || fail "card under 40 GB ($VRAM MiB)"
  FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9); [ "$FREE" -ge 120 ] || fail "under 120 GB free disk ($FREE GB): 36 GB model + one 36 GB arm file + two 16 GB references + build"
  RAM=$(free -g | awk '/Mem/{print $2}'); [ "$RAM" -ge 128 ] || fail "under 128 GB RAM ($RAM GB): llama-quantize turns the whole table into 82 GB of floats before rewriting it"
  say "card: $(sed -n 2p "$OUT/gpu.txt"), $JOBS cores, RAM $RAM GB, disk free ${FREE} GB"
  kc_job_saved "$OUT" tools

  step "Lamplight ${LAMPLIGHT_SHA:0:12} (CUDA $ARCH)" 1300
  if [ "$(git -C "$W/ll" rev-parse HEAD 2>/dev/null)" != "$LAMPLIGHT_SHA" ]; then
    rm -rf "$W/ll"; git init -q "$W/ll" && git -C "$W/ll" remote add origin https://github.com/MouseWurX/lamplight.git &&
      git -C "$W/ll" fetch -q --depth 1 origin "$LAMPLIGHT_SHA" && git -C "$W/ll" checkout -q FETCH_HEAD || fail "fetch Lamplight"
  fi
  [ -x "$B/llama-perplexity" ] && [ -x "$B/llama-bench" ] && [ -x "$B/llama-quantize" ] || {
    cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
      -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-perplexity llama-bench llama-quantize >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }; }
  # Save the output, then grep the file: under pipefail, `prog | grep -q` fails when grep exits early and prog gets SIGPIPE.
  "$B/llama-perplexity" --list-devices > "$OUT/devices.txt" 2>&1 || true
  grep -q CUDA "$OUT/devices.txt" || fail "the engine sees no CUDA card"
  kc_job_saved "$OUT" build

  step "downloads: $HF_MODEL UD-Q4_K_XL (36 GB), wikitext-2, Bob lessons (sha256 checked)" 900
  export HF_HUB_ENABLE_HF_TRANSFER=1
  kc_download "$W/model" python3 "$HERE/fetch.py" model "$W/model" >> "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail "download model"; }
  kc_download "$W/text" python3 "$HERE/fetch.py" texts "$W/text" >> "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail "download texts"; }
  grep -E 'sha256|MISMATCH' "$OUT/download.txt" | tee -a "$S"
  kc_job_saved "$OUT" downloads
fi
export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}
M=$W/model/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf; M2=${M/00001-of/00002-of}; T=$W/text
PP=(-c "$CTX" -ngl 99 -fa on --chunks "$CHUNKS")

step "texts: the lessons' drift half (the same split as word-table run 1)" 75
python3 "$HERE/lessons_text.py" "$T/lessons.jsonl" "$T/lessons-count.txt" "$T/lessons-drift.txt" | tee -a "$S" || fail "lessons text"
kc_job_saved "$OUT" texts

for TX in wiki lessons; do
  F=$T/wiki.test.raw; [ "$TX" = lessons ] && F=$T/lessons-drift.txt
  step "reference: $TX on the shipped file, $CHUNKS x $CTX" 120
  LLAMA_TABLE_COUNT=$W/count-$TX.u32 "$B/llama-perplexity" -m "$M" "${PP[@]}" -f "$F" --kl-divergence-base "$W/ref-$TX.kld" > "$OUT/ref-$TX.log" 2>&1 || fail "reference $TX"
  kc_job_saved "$OUT" "ref-$TX"
done

# Lamplight handoff 7 (hot rows crashed at 4096 MiB, slow prompt at 1024 in word-table run 1): the same three benches
# on the shipped file, hot rows ranked by the two references' row counts. A crash here is reported, not fatal.
step "hot rows retest (handoff 7): llama-bench pp512 tg128 x3 at 0, 1024, 4096 MiB" 400
python3 -c "import numpy as np,sys; (np.fromfile(sys.argv[1],dtype='<u4').astype(np.int64)+np.fromfile(sys.argv[2],dtype='<u4')).astype('<u4').tofile(sys.argv[3])" "$W/count-wiki.u32" "$W/count-lessons.u32" "$W/counts.u32" &&
  python3 "$HERE/rank.py" "$W/counts.u32" "$W/rank.u32" "$OUT/rank-top.tsv" > "$OUT/rank.txt" || say "hot rows: no ranking (see rank.txt)"
for H in 0 1024 4096; do
  if [ "$H" = 0 ]; then "$B/llama-bench" -m "$M" -ngl 99 -fa 1 -p 512 -n 128 -r 3 > "$OUT/bench-hot-0.log" 2>&1
  else LLAMA_TABLE_HOT="$W/rank.u32" LLAMA_TABLE_HOT_MIB=$H "$B/llama-bench" -m "$M" -ngl 99 -fa 1 -p 512 -n 128 -r 3 > "$OUT/bench-hot-$H.log" 2>&1; fi
  say "hot $H MiB: $(grep -E 'pp512|tg128' "$OUT/bench-hot-$H.log" | awk -F'|' '{printf "%s %s  ", $(NF-2), $(NF-1)}')$(grep -q 'ggml_abort\|could not' "$OUT/bench-hot-$H.log" && echo ' CRASHED')"
  kc_job_saved "$OUT" "bench-hot-$H"
done

for A in $ARMS; do
  TY=$A; [ "$A" = copy ] && TY=iq4_nl
  step "arm $A: write the file (table -> $TY, the rest copied)" 900
  rm -f "$W/arm.gguf"
  if ! PYTHONPATH="$W/ll/gguf-py" python3 "$HERE/table_types.py" "$TY" "$W/types-$A.txt" "$M" "$M2" > "$OUT/types-$A.txt" 2>&1; then
    say "ARM $A FAILED: type list ($(tail -1 "$OUT/types-$A.txt"))"; kc_job_saved "$OUT" "arm-$A"; continue
  fi
  if ! "$B/llama-quantize" --allow-requantize --tensor-type-file "$W/types-$A.txt" "$M" "$W/arm.gguf" Q4_K_M "$JOBS" > "$OUT/quantize-$A.log" 2>&1; then
    say "ARM $A FAILED: llama-quantize (see quantize-$A.log)"; rm -f "$W/arm.gguf"; kc_job_saved "$OUT" "arm-$A"; continue
  fi
  python3 -c "import os,sys; print(f'{os.path.getsize(sys.argv[1]) / 1e9:.2f}')" "$W/arm.gguf" > "$OUT/size-$A.txt"
  for TX in wiki lessons; do
    F=$T/wiki.test.raw; [ "$TX" = lessons ] && F=$T/lessons-drift.txt
    step "arm $A: drift on $TX" 120
    "$B/llama-perplexity" -m "$W/arm.gguf" "${PP[@]}" -f "$F" --kl-divergence-base "$W/ref-$TX.kld" --kl-divergence > "$OUT/kld-$TX-$A.log" 2>&1 ||
      say "ARM $A: drift on $TX did not finish (see kld-$TX-$A.log)"
  done
  step "arm $A: llama-bench pp512 tg128 x2" 120
  "$B/llama-bench" -m "$W/arm.gguf" -ngl 99 -fa 1 -p 512 -n 128 -r 2 > "$OUT/bench-$A.log" 2>&1 || say "ARM $A: bench failed (see bench-$A.log)"
  rm -f "$W/arm.gguf"
  python3 "$HERE/summary.py" "$OUT" $ARMS > "$OUT/summary.tsv"
  if [ "$A" = copy ]; then
    K=$(python3 -c "import re,sys; m=re.search(r'Mean\s+KLD:\s*([0-9.]+)', open(sys.argv[1]).read()); print(m.group(1) if m else 'none')" "$OUT/kld-wiki-copy.log" 2>/dev/null)
    python3 -c "import sys; sys.exit(0 if sys.argv[1] != 'none' and float(sys.argv[1]) < 0.01 else 1)" "$K" &&
      say "copy check OK: rewriting nothing but the table leaves drift at $K" ||
      say "COPY CHECK FAILED: the unchanged file drifts $K (want under 0.01); the other arms' numbers are not the table's alone"
  fi
  kc_job_saved "$OUT" "arm-$A"
done

step summary 0
column -t -s $'\t' "$OUT/summary.tsv" | tee -a "$S"
say "TABLEBITS DONE in $(( ($(date +%s) - T0) / 60 )) min"
kc_job_saved "$OUT" done
