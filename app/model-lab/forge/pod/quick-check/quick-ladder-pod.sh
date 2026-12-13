#!/usr/bin/env bash
# quick-ladder-pod.sh (8 Dec 2026): does a short KLD run rank model files the same as the full 32-chunk run?
# The owner, 7 Dec: "we need to develop a quick test so we arent taking hours for each test"; 8 Dec: "move build and plan
# to a cheap rental". Spec: app/model-lab/specs/quick-check.md. One cheap 24 GB+ card, about 45 minutes, cap $3.
#
# Steps: Lamplight 49 (llama-quantize, llama-perplexity, llama-imatrix, CUDA) -> Qwen3.5 4B Heretic at a pinned commit ->
# BF16 GGUF -> imatrix on wikitext-2 TRAIN -> one 32-chunk reference on wikitext-2 TEST -> every stock type (and the
# private WickTrim files when HF_TOKEN is set), each measured against it once at 32 chunks, then deleted -> summary.tsv
# with the running drift after 1, 2, 4, 8, 16 and 32 chunks (each per-chunk row of the log is the running mean).
# Also checks the quick reference itself: the 32-chunk reference cut to 4 chunks must give Q4_K_M the same drift as its
# running value after 4 chunks.
#
# Env: OUT, W, CAP_USD (3), TYPES, WICK_REPO, HF_TOKEN (optional, for the private WickTrim files), PRELAUNCH=1 (check only).
# DRY=1 (cloud dry run, no card): fake tools and no downloads; checks the flow, the summary and the safety wiring.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); KC=${KC:-$HERE/kit-common}
OUT=${OUT:-/workspace/quick-results}; W=${W:-/workspace/quick}; JOBS=${JOBS:-$(nproc)}
CAP_USD=${CAP_USD:-3}
HF_MODEL=tvall43/Qwen3.5-4B-heretic; HF_REV=7b57a5573ef4191a6aa0e52338250046ad051ed2   # the model of every 4B table we have
LAMPLIGHT_SHA=e8a2bcb2aaff7a70689459e5a38382284db3d0ba                                   # Lamplight 49 (release lamplight-49b12359)
WICK_REPO=${WICK_REPO:-MouseWurX/Qwen3.5-4B-heretic-WickTrim-GGUF}
TYPES=${TYPES:-"Q8_0 Q6_K Q5_K_M Q4_K_M Q4_K_S Q4_0 IQ4_XS IQ4_NL Q3_K_L Q3_K_M Q3_K_S IQ3_M IQ3_XXS Q2_K IQ2_M IQ2_XS IQ2_XXS IQ1_M"}
CTX=2048; CHUNKS=32; DRY=${DRY:-0}

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/intent.txt; bad=()
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "model: $HF_MODEL @ ${HF_REV:0:12}   engine: Lamplight ${LAMPLIGHT_SHA:0:12}   chunks: $CHUNKS x $CTX   cap: \$$CAP_USD"
  echo "types: $TYPES"; echo "WickTrim files: $([ -n "${HF_TOKEN:-}" ] && echo "$WICK_REPO" || echo 'none (no HF_TOKEN)')"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  [ "$HF_REV" = "$(want revision)" ] || bad+=("revision differs from intent.txt")
  [ "$LAMPLIGHT_SHA" = "$(want lamplight)" ] || bad+=("Lamplight commit differs from intent.txt")
  [ "$CHUNKS" = "$(want chunks)" ] || bad+=("chunks differ from intent.txt")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want cap_usd)" || bad+=("cap \$$CAP_USD is over the kit's \$$(want cap_usd)")
  python3 "$KC/safety_check.py" "$HERE/quick-ladder-pod.sh" "$I" || bad+=("safety check")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1   # the pod checks itself first too

source "$KC/safety.sh"
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
kc_safety_start "$OUT" || exit 1
say() { echo "$*" | tee -a "$S"; }
fail() { say "QUICK FAILED $1"; kc_stop "failed: $1"; exit 1; }
T0=$(date +%s); LAST=$T0
step() { local now; now=$(date +%s); echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $*" | tee -a "$OUT/steps.log"; LAST=$now; }

B=$W/ll/build/bin
if [ "$DRY" = 1 ]; then
  # fake engine: quantize writes a small file; perplexity writes a per-chunk table whose drift grows with the type's
  # position in TYPES and wobbles chunk to chunk, plus the closing block; the base run writes a stub .kld
  mkdir -p "$B" "$W/hf" "$W/text"; echo "dry" > "$W/text/wiki.test.raw"; echo "dry" > "$W/text/wiki.train.raw"
  cat > "$B/llama-quantize" <<'SH'
#!/usr/bin/env bash
a=("$@"); g=(); for x in "${a[@]}"; do [[ $x == *.gguf ]] && g+=("$x"); done; src=${g[-2]}; dst=${g[-1]}
head -c 4096 /dev/urandom > "$dst"; echo "quantize $src -> $dst"
SH
  cat > "$B/llama-imatrix" <<'SH'
#!/usr/bin/env bash
while [ $# -gt 0 ]; do [ "$1" = -o ] && { echo im > "$2"; }; shift; done; echo imatrix done
SH
  cat > "$B/llama-perplexity" <<'SH'
#!/usr/bin/env bash
m=; base=; kl=0; for ((i=1;i<=$#;i++)); do case ${!i} in -m) j=$((i+1)); m=${!j};; --kl-divergence-base) j=$((i+1)); base=${!j};; --kl-divergence) kl=1;; --list-devices) echo "CUDA0: fake"; exit 0;; esac; done
if [ $kl = 0 ]; then printf '_logits_' > "$base"; echo "base written"; exit 0; fi
python3 - "$m" "$base" <<'PY'
import sys, zlib, os
seed = zlib.crc32(os.path.basename(sys.argv[1]).split("-", 1)[-1].encode()); lvl = 0.003 * (1 + seed % 300) / 3
n = 4 if 'q4' in os.path.basename(sys.argv[2]) else 32
print("chunk             PPL               ln(PPL(Q)/PPL(base))          KL Divergence              Δp RMS            Same top p")
run = 0
for c in range(1, n + 1):
    run += lvl * (1 + 0.3 * (((seed >> (c % 16)) & 7) - 3.5) / 3.5)
    k = run / c
    print(f"{c:4d}       9.0000 ±    0.1000       0.04000 ±    0.00200       {k:.5f} ±    {k/40:.5f}     7.000 ±  0.100 %    {90-50*k:.3f} ±  0.200 %")
print("====== KL divergence statistics ======")
print(f"Mean    KLD:   {k:.6f} ±   {k/40:.6f}\nMedian  KLD:   {k/2:.6f}")
print(f"Same top p: {90-50*k:.3f} ± 0.200 %")
PY
SH
  chmod +x "$B"/llama-*
  kc_job_saved "$OUT" dry-tools
else
  step tools
  command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
  command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
  pip install -q numpy sentencepiece protobuf safetensors "transformers==5.24.1" "jinja2>=3.1.6" huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail pip; }
  nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "card arch"
  FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9); [ "$FREE" -ge 45 ] || fail "under 45 GB free disk ($FREE GB)"
  say "card: $(sed -n 2p "$OUT/gpu.txt"), $JOBS cores, RAM $(free -g | awk '/Mem/{print $2}') GB, disk free ${FREE} GB"
  kc_job_saved "$OUT" tools

  step "Lamplight ${LAMPLIGHT_SHA:0:12} (CUDA $ARCH)"
  if [ "$(git -C "$W/ll" rev-parse HEAD 2>/dev/null)" != "$LAMPLIGHT_SHA" ]; then
    rm -rf "$W/ll"; git init -q "$W/ll" && git -C "$W/ll" remote add origin https://github.com/MouseWurX/Lamplight.git &&
      git -C "$W/ll" fetch -q --depth 1 origin "$LAMPLIGHT_SHA" && git -C "$W/ll" checkout -q FETCH_HEAD || fail "fetch Lamplight"
  fi
  [ -x "$B/llama-perplexity" ] && [ -x "$B/llama-quantize" ] && [ -x "$B/llama-imatrix" ] || {
    cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
      -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-imatrix >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; fail build; }; }
  export LD_LIBRARY_PATH=$B:${LD_LIBRARY_PATH:-}
  "$B/llama-perplexity" --list-devices 2>&1 | tee "$OUT/devices.txt" | grep -q CUDA || fail "the engine sees no CUDA card"
  kc_job_saved "$OUT" build

  step "downloads: $HF_MODEL, wikitext-2${HF_TOKEN:+, WickTrim files}"
  export HF_HUB_ENABLE_HF_TRANSFER=1
  kc_download "$W/hf" python3 "$HERE/fetch.py" model "$HF_MODEL" "$HF_REV" "$W/hf" >> "$OUT/download.txt" 2>&1 || fail "download model"
  kc_download "$W/text" python3 "$HERE/fetch.py" wikitext "$W/text" >> "$OUT/download.txt" 2>&1 || fail "download wikitext"
  kc_download "$W/wick" python3 "$HERE/fetch.py" wick "$WICK_REPO" "$W/wick" >> "$OUT/download.txt" 2>&1 || say "WickTrim files: download failed (left out)"
  cat "$OUT/download.txt" | tee -a "$S"
  kc_job_saved "$OUT" downloads
fi

REF=$W/ref-bf16.gguf
step "BF16 GGUF"
if [ "$DRY" = 1 ]; then echo bf16 > "$REF"
else [ -s "$REF" ] || PYTHONPATH=$W/ll/gguf-py python3 "$W/ll/convert_hf_to_gguf.py" "$W/hf" --outtype bf16 --outfile "$REF" > "$OUT/convert.log" 2>&1 || { tail -5 "$OUT/convert.log"; fail convert; }
  rm -rf "$W/hf"; fi
kc_job_saved "$OUT" bf16

step "imatrix (wikitext-2 train, 128 x 512)"
IM=$W/imatrix.gguf
[ -s "$IM" ] || "$B/llama-imatrix" -m "$REF" -f "$W/text/wiki.train.raw" -c 512 --chunks 128 -ngl 99 -o "$IM" > "$OUT/imatrix.log" 2>&1 || fail imatrix
kc_job_saved "$OUT" imatrix

step "reference: BF16, wikitext-2 test, $CHUNKS x $CTX"
KLD=$W/ref.kld
"$B/llama-perplexity" -m "$REF" -f "$W/text/wiki.test.raw" -c "$CTX" --chunks "$CHUNKS" -ngl 99 --kl-divergence-base "$KLD" > "$OUT/ref.log" 2>&1 || fail reference
kc_job_saved "$OUT" reference

META=$OUT/meta.tsv; : > "$META"
measure() {  # measure NAME FILE: one 32-chunk drift run, timed; run again once if the closing block is missing
  local name=$1 f=$2 t log=$OUT/kld-$1.log
  for try in 1 2; do
    t=$(date +%s)
    "$B/llama-perplexity" -m "$f" -c "$CTX" -ngl 99 --kl-divergence-base "$KLD" --kl-divergence > "$log" 2>&1
    grep -q 'Mean    KLD:' "$log" && break
    say "$name: no closing block (try $try)"
  done
  printf '%s\t%s\t%s\n' "$name" "$(stat -c %s "$f")" "$(( $(date +%s) - t ))" >> "$META"
  python3 "$HERE/ladder_summary.py" "$OUT/summary.tsv" "$META" "$OUT"/kld-*.log > /dev/null
  kc_job_saved "$OUT" "$name"
}

step "stock types (imatrix), one at a time"
for T in $TYPES; do
  F=$W/q-$T.gguf
  "$B/llama-quantize" --imatrix "$IM" "$REF" "$F" "$T" "$JOBS" > "$OUT/quant-$T.log" 2>&1 || { say "$T: llama-quantize failed (left out)"; rm -f "$F"; continue; }
  measure "$T" "$F"
  [ "$T" = Q4_K_M ] && cp "$F" "$W/keep-Q4_K_M.gguf"
  rm -f "$F"
done
for F in "$W"/wick/*.gguf; do [ -f "$F" ] && measure "wick-$(basename "$F" .gguf)" "$F"; done

step "quick reference check: the reference cut to 4 chunks, Q4_K_M against it"
if [ -f "$W/keep-Q4_K_M.gguf" ]; then
  if [ "$DRY" = 1 ]; then cp "$KLD" "$W/ref.q4.kld"; else python3 "$HERE/slice_kld.py" "$KLD" "$W/ref.q4.kld" 4 | tee -a "$S" || fail "slice"; fi
  t=$(date +%s)
  "$B/llama-perplexity" -m "$W/keep-Q4_K_M.gguf" -c "$CTX" -ngl 99 --kl-divergence-base "$W/ref.q4.kld" --kl-divergence > "$OUT/quick4-Q4_K_M.log" 2>&1
  say "quick run (4 chunks against the cut reference) took $(( $(date +%s) - t )) s"
  python3 - "$OUT/quick4-Q4_K_M.log" "$OUT/kld-Q4_K_M.log" <<'PY' | tee -a "$S"
import sys, re
q = re.search(r'Mean\s+KLD:\s*([0-9.]+)', open(sys.argv[1]).read())
r = [l.split() for l in open(sys.argv[2]) if re.match(r'^\s*4\s+[0-9.]+\s+±', l)]
qa = float(q.group(1)) if q else None; ra = float(r[0][7]) if r else None
print(f"quick reference check: 4-chunk run {qa} vs running value after 4 chunks of the full run {ra}: "
      + ("SAME" if qa is not None and ra is not None and abs(qa - ra) <= 1e-5 + 1e-3 * ra else "DIFFERENT"))
PY
  kc_job_saved "$OUT" quick4
fi
rm -f "$W"/keep-*.gguf "$W"/ref.q4.kld "$KLD"

step "summary"
python3 "$HERE/ladder_summary.py" "$OUT/summary.tsv" "$META" "$OUT"/kld-*.log | tee -a "$S"
say "QUICK DONE in $(( ($(date +%s) - T0) / 60 )) min"
kc_job_saved "$OUT" done
