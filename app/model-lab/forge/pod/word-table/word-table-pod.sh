#!/usr/bin/env bash
# word-table-pod.sh (8 Dec 2026): where does Qwen 4 35B lose quality when its word-pair (n-gram) table loses rows?
# The owner, 7 Dec: "how do we optimize the word pair table?" and "i want to watch this too, see where we lose quality".
# Spec: app/model-lab/specs/word-table.md. Engine: Lamplight PR 83 (A11 row mask 0305, A11b row counts, A13 hot rows
# 0306). One 48 GB card (L40S), about 2.5 hours, cap $5. Unproven in our lab, as we have yet to test.
#
# Steps: Lamplight (llama-perplexity, llama-bench, CUDA) -> Qwen 4 35B-A3B UD-Q4_K_XL (both parts, sha256 pinned) ->
# texts (wikitext-2, clean Bob lessons split in two by job, sha256 pinned) -> count table rows read on wikitext-2 TRAIN +
# the lessons' counting half (LLAMA_TABLE_COUNT) -> ranking (busiest first) -> for two texts (wikitext-2 TEST, the
# lessons' drift half): a 32 x 2048 reference with no key, then drift at keep levels read/50/20/5/none -> hot rows in
# RAM (LLAMA_TABLE_HOT, 1 GiB and 4 GiB) against on demand, llama-bench pp512/tg128 -> summary.tsv.
# Levels: "read" keeps every row read while counting (drops only never-read rows); 50/20/5 keep that share of the read
# rows, busiest first; "none" zeroes the whole table. Differences between neighbouring levels show which tier costs what.
#
# Pace: each step has an expected time from our benchmarks; past 2x the summary gets a "PACE SLOW" line (flag only; the
# stall watchdog and the dollar cap are the only stops).
# Env: OUT, W, CAP_USD (5), PRELAUNCH=1 (check only), DRY=1 (cloud dry run, no card: fake tools, no downloads).
# Ends with "WORDTABLE DONE" or "WORDTABLE FAILED <why>".
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); KC=${KC:-$HERE/kit-common}
OUT=${OUT:-/workspace/wordtable-results}; W=${W:-/workspace/wordtable}; JOBS=${JOBS:-$(nproc)}
CAP_USD=${CAP_USD:-5}
HF_MODEL=unsloth/Qwen4-35B-A3B-GGUF; HF_REV=252c8a4e6592fd0e6e9a603f0230eb55eddcbe5c
LAMPLIGHT_SHA=340700fc5996fff464f23ad53a3f9d0279c73e44
CTX=2048; CHUNKS=32; LEVELS="read 50 20 5 none"; DRY=${DRY:-0}

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/intent.txt; bad=()
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "model: $HF_MODEL @ ${HF_REV:0:12} UD-Q4_K_XL   engine: Lamplight ${LAMPLIGHT_SHA:0:12}   drift: $CHUNKS x $CTX   levels: all $LEVELS   cap: \$$CAP_USD"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  [ "$HF_REV" = "$(want revision)" ] || bad+=("revision differs from intent.txt")
  [ "$LAMPLIGHT_SHA" = "$(want lamplight)" ] || bad+=("Lamplight commit differs from intent.txt")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want cap_usd)" || bad+=("cap \$$CAP_USD is over the kit's \$$(want cap_usd)")
  python3 "$KC/safety_check.py" "$HERE/word-table-pod.sh" "$I" || bad+=("safety check")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1   # the pod checks itself first too

source "$KC/safety.sh"
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
kc_safety_start "$OUT" || exit 1
say() { echo "$*" | tee -a "$S"; }
fail() { say "WORDTABLE FAILED $1"; kc_stop "failed: $1"; exit 1; }
T0=$(date +%s); LAST=$T0; EXP=0; NAME=start
# pace: expected seconds per step (L40S, from our runs: Lamplight CUDA build ~15 min; 36 GB at >= 50 MB/s ~12 min; Qwen 4
# 35B reads ~1,100-1,300 t/s on a 16 GB card with experts in RAM, so >= 1,500 t/s here with the trunk on the card;
# a 32 x 2048 drift run is 65,536 tokens)
step() { local now; now=$(date +%s)
  [ "$EXP" -gt 0 ] && [ $((now - LAST)) -gt $((2 * EXP)) ] && say "PACE SLOW: '$NAME' took $((now - LAST)) s, expected about $EXP s"
  NAME=$1; EXP=${2:-0}
  echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $1 (expected ~${EXP} s)" | tee -a "$OUT/steps.log"; LAST=$now; }

B=$W/ll/build/bin
if [ "$DRY" = 1 ]; then
  # fake engine: perplexity writes counts (LLAMA_TABLE_COUNT), a stub base, or KLD that grows as LLAMA_TABLE_KEEP_TOP falls;
  # bench prints a table whose speed rises with LLAMA_TABLE_HOT_MIB
  mkdir -p "$B" "$W/model/UD-Q4_K_XL" "$W/text"
  echo m > "$W/model/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf"
  printf 'wiki train\n' > "$W/text/wiki.train.raw"; printf 'wiki test\n' > "$W/text/wiki.test.raw"
  python3 -c "import json; [print(json.dumps({'source':'s','job':str(i),'messages':[{'role':'user','content':'hi'},{'role':'assistant','content':'ok'}]})) for i in range(20)]" > "$W/text/lessons.jsonl"
  cat > "$B/llama-perplexity" <<'SH'
#!/usr/bin/env bash
base=; kl=0; for ((i=1;i<=$#;i++)); do case ${!i} in --kl-divergence-base) j=$((i+1)); base=${!j};; --kl-divergence) kl=1;; --list-devices) echo "CUDA0: fake"; exit 0;; esac; done
if [ -n "${LLAMA_TABLE_COUNT:-}" ]; then python3 -c "import numpy as np,zlib; r=np.random.default_rng(zlib.crc32(b'$LLAMA_TABLE_COUNT')); c=(r.zipf(1.3,1000000)%50000).astype('<u4'); c[r.random(1000000)<0.4]=0; c.tofile('$LLAMA_TABLE_COUNT')"; echo "counted"; [ -z "$base" ] && exit 0; fi
if [ $kl = 0 ]; then printf '_logits_' > "$base"; echo "base written"; exit 0; fi
python3 - <<'PY'
import os
keep = os.environ.get('LLAMA_TABLE_KEEP', ''); full = os.path.join(os.path.dirname(keep), 'rank.u32')
k = 0.001 if not keep else (0.9 if keep.endswith('.bits') else 0.002 + (1 - os.path.getsize(keep) / os.path.getsize(full)) * 0.4)
print(f"Mean    KLD:   {k:.6f} ±   {k/40:.6f}\nMedian  KLD:   {k/2:.6f}\nSame top p: {95-40*k:.3f} ± 0.200 %")
PY
SH
  cat > "$B/llama-bench" <<'SH'
#!/usr/bin/env bash
h=${LLAMA_TABLE_HOT_MIB:-0}; echo "| model | size | params | backend | ngl | test | t/s |"; echo "| qwen4 | 36 GiB | 35 B | CUDA | 99 | pp512 | $((1500 + h / 10)) ± 5 |"; echo "| qwen4 | 36 GiB | 35 B | CUDA | 99 | tg128 | $((60 + h / 200)) ± 1 |"
SH
  chmod +x "$B"/llama-*
  kc_job_saved "$OUT" dry-tools
else
  step tools 300
  command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
  command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
  pip install -q numpy huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail pip; }
  nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
  VRAM=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1); [ "${VRAM:-0}" -ge 40000 ] || fail "card under 40 GB ($VRAM MiB); the trunk needs ~25 GB plus the drift runs"
  FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9); [ "$FREE" -ge 110 ] || fail "under 110 GB free disk ($FREE GB): 36 GB model + two 16 GB drift references + build"
  RAM=$(free -g | awk '/Mem/{print $2}'); [ "$RAM" -ge 48 ] || fail "under 48 GB RAM ($RAM GB): the table is read on the processor"
  say "card: $(sed -n 2p "$OUT/gpu.txt"), $JOBS cores, RAM $RAM GB, disk free ${FREE} GB"
  kc_job_saved "$OUT" tools

  step "Lamplight ${LAMPLIGHT_SHA:0:12} (CUDA $ARCH)" 900
  if [ "$(git -C "$W/ll" rev-parse HEAD 2>/dev/null)" != "$LAMPLIGHT_SHA" ]; then
    rm -rf "$W/ll"; git init -q "$W/ll" && git -C "$W/ll" remote add origin https://github.com/MouseWurX/lamplight.git &&
      git -C "$W/ll" fetch -q --depth 1 origin "$LAMPLIGHT_SHA" && git -C "$W/ll" checkout -q FETCH_HEAD || fail "fetch Lamplight"
  fi
  [ -x "$B/llama-perplexity" ] && [ -x "$B/llama-bench" ] || {
    cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
      -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-perplexity llama-bench >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }; }
  export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}
  # Save the output, then grep the file: under pipefail, `prog | grep -q` fails when grep exits early and prog gets SIGPIPE.
  "$B/llama-perplexity" --list-devices > "$OUT/devices.txt" 2>&1 || true
  grep -q CUDA "$OUT/devices.txt" || fail "the engine sees no CUDA card"
  "$B/llama-perplexity" --help > "$OUT/perplexity-help.txt" 2>&1 || true
  grep -q -- '--table-keep' "$OUT/perplexity-help.txt" || fail "this Lamplight has no --table-keep (A11)"
  kc_job_saved "$OUT" build

  step "downloads: $HF_MODEL UD-Q4_K_XL (36 GB), wikitext-2, Bob lessons (sha256 checked)" 900
  export HF_HUB_ENABLE_HF_TRANSFER=1
  kc_download "$W/model" python3 "$HERE/fetch.py" model "$W/model" >> "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail "download model"; }
  kc_download "$W/text" python3 "$HERE/fetch.py" texts "$W/text" >> "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail "download texts"; }
  tee -a "$S" < "$OUT/download.txt"
  kc_job_saved "$OUT" downloads
fi
M=$W/model/UD-Q4_K_XL/Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf; T=$W/text
PP=("$B/llama-perplexity" -m "$M" -c "$CTX" -ngl 99 -fa on)

step "texts: the lessons split in two by job" 10
python3 "$HERE/lessons_text.py" "$T/lessons.jsonl" "$T/lessons-count.txt" "$T/lessons-drift.txt" | tee -a "$S" || fail "lessons text"
cat "$T/wiki.train.raw" "$T/lessons-count.txt" > "$T/count.txt"
kc_job_saved "$OUT" texts

step "count table rows read (LLAMA_TABLE_COUNT) on wikitext-2 train + the lessons' counting half" 2400
LLAMA_TABLE_COUNT=$W/counts.u32 "${PP[@]}" -f "$T/count.txt" > "$OUT/count.log" 2>&1 || fail "count run"
[ -s "$W/counts.u32" ] || fail "no counts written (the count run must exit cleanly)"
python3 "$HERE/rank.py" "$W/counts.u32" "$W/rank.u32" "$OUT/rank-top.tsv" | tee -a "$S" || fail rank
kc_job_saved "$OUT" counts

for TX in wiki lessons; do
  F=$T/wiki.test.raw; [ "$TX" = lessons ] && F=$T/lessons-drift.txt
  step "reference: $TX, no key, $CHUNKS x $CTX" 300
  # the reference also counts the rows this text reads, so lookups.py can say what share of its lookups each level drops
  # (the engine's own "keeps"/"dropped" lines are hidden by its load-time log scope, run 1)
  LLAMA_TABLE_COUNT=$W/count-$TX.u32 "${PP[@]}" -f "$F" --chunks "$CHUNKS" --kl-divergence-base "$W/ref-$TX.kld" > "$OUT/ref-$TX.log" 2>&1 || fail "reference $TX"
  [ -s "$W/count-$TX.u32" ] || fail "no row counts from the $TX reference"
  python3 "$HERE/lookups.py" "$W/count-$TX.u32" "$W" $LEVELS > "$OUT/lookups-$TX.tsv" || fail "lookups $TX"
  for L in $LEVELS; do
    step "drift: $TX, keep $L" 240
    case $L in
      read) ENVS=(LLAMA_TABLE_KEEP="$W/rank.u32");;
      none) ENVS=(LLAMA_TABLE_KEEP="$W/rank-none.bits");;
      *)    ENVS=(LLAMA_TABLE_KEEP="$W/rank-$L.u32");;   # not KEEP_TOP: the engine reads that as a percent of the table
    esac
    env "${ENVS[@]}" "${PP[@]}" --kl-divergence-base "$W/ref-$TX.kld" --kl-divergence > "$OUT/kld-$TX-$L.log" 2>&1
    grep -q 'Mean    KLD:' "$OUT/kld-$TX-$L.log" || say "$TX keep $L: no closing block (see kld-$TX-$L.log)"
    python3 "$HERE/sweep_summary.py" "$OUT" > "$OUT/summary.tsv"
    kc_job_saved "$OUT" "kld-$TX-$L"
  done
  rm -f "$W/ref-$TX.kld"
done

step "hot rows in RAM (LLAMA_TABLE_HOT) against on demand: llama-bench pp512 tg128 x3" 600
for H in 0 1024 4096; do
  if [ "$H" = 0 ]; then "$B/llama-bench" -m "$M" -ngl 99 -fa 1 -p 512 -n 128 -r 3 > "$OUT/bench-hot-0.log" 2>&1
  else LLAMA_TABLE_HOT="$W/rank.u32" LLAMA_TABLE_HOT_MIB=$H "$B/llama-bench" -m "$M" -ngl 99 -fa 1 -p 512 -n 128 -r 3 > "$OUT/bench-hot-$H.log" 2>&1; fi
  say "hot $H MiB: $(grep -E 'pp512|tg128' "$OUT/bench-hot-$H.log" | awk -F'|' '{printf "%s %s  ", $(NF-2), $(NF-1)}')"
  kc_job_saved "$OUT" "bench-hot-$H"
done

step summary 0
cat "$OUT/summary.tsv" | tee -a "$S"
say "WORDTABLE DONE in $(( ($(date +%s) - T0) / 60 )) min"
kc_job_saved "$OUT" done
