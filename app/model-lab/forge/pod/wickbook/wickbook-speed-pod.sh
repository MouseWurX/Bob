#!/usr/bin/env bash
# WickBook speed recheck on one card (8 Dec 2026): Lamplight moved WickBook parts off host memory (PR 79 head 8e2f916a8,
# also GEMV v2 and a faster prompt decode) and asked for their checklist on the same card type as the ladder run (A40):
#   llama-bench -ngl 99 pp512 / tg128 on the 4B WickBook file vs stock IQ2_XXS (the load log must put the model on CUDA0)
#   test-backend-ops -o WICKBOOK -b CUDA0; perf -o WICKBOOK with and without LAMPLIGHT_WICKBOOK_CUDA_MV=v1; perf MUL_MAT iq2_xxs
#   the 4B's KLD and words against its F32 twin on CUDA
# WB_FILES (default WB-R-IQ2_XXS; e.g. "WB-R-IQ2_XXS WB-U2-IQ2_XXS WB-F-IQ2_XXS WB-A-IQ2_XXS") come from private HF, each checked
# against its uploaded .sha256; stock IQ2_XXS and IQ2_S are remade with an imatrix on the same text. Each file: bench at
# the engine defaults plus MM=mmq and MV=v1, KLD+words vs its F32 twin (kernel check) and KLD vs BF16 (quality).
#   PRELAUNCH=1 bash wickbook-speed-pod.sh   checks the plan against wickbook-intent.txt (speed_cap_usd)
# Env: BOB_SHA, LL_SHA (full commits), CAP_USD, HF_TOKEN (private repo read). Ends "SPEED DONE" or "SPEED FAILED <step>".
set -uo pipefail
OUT=${OUT:-/workspace/wbs-results}; W=${W:-/workspace/wbs}; JOBS=${JOBS:-$(nproc)}
HF_MODEL=${HF_MODEL:-tvall43/Qwen3.5-4B-heretic}; HF_REPO=${HF_REPO:-MouseWurX/Qwen3.5-4B-heretic-WickBook-GGUF}
WB_FILES=${WB_FILES:-WB-R-IQ2_XXS}; WB_SHA256=6571c9fd4d8218891b41d2265c5833a3fa987ef7d3cb7ca1f5b0a4eb32c7ecd3
BOB_SHA=${BOB_SHA:-}; LL_SHA=${LL_SHA:-}; CAP_USD=${CAP_USD:-2}; CTX=2048
HERE=$(cd "$(dirname "$0")" && pwd); KC=$HERE/kit-common
if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/wickbook-intent.txt; bad=()
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "speed recheck: $HF_REPO $WB_FILES vs stock IQ2_XXS and IQ2_S, Lamplight $LL_SHA, Bob $BOB_SHA, cap \$$CAP_USD"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want speed_cap_usd)" || bad+=("cap \$$CAP_USD is over the kit's")
  [[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("BOB_SHA is not a full commit"); [[ "$LL_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("LL_SHA is not a full commit")
  [ -f "$KC/safety.sh" ] || bad+=("no kit-common"); [ -f "$HERE/calib.txt" ] || bad+=("no calib.txt")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "SPEED FAILED $1"; for c in $(pgrep -P $$); do pkill -TERM -P "$c" 2>/dev/null; kill -TERM "$c" 2>/dev/null; done; exit 1; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
source "$KC/safety.sh"; kc_safety_start "$OUT" || fail "safety start"

step tools
command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail "tools (apt)"
python3 -c 'import torch; assert torch.cuda.is_available()' 2>/dev/null || fail "torch with CUDA missing"
command -v nvcc >/dev/null || fail "no nvcc"
echo "torch==$(python3 -c 'import torch; print(torch.__version__)')" > "$W/pip-keep.txt"
pip install -q -c "$W/pip-keep.txt" numpy sentencepiece protobuf safetensors "transformers==5.24.1" huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || fail pip
nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1
ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); say "card: $(sed -n 2p "$OUT/gpu.txt")"

step "Bob $BOB_SHA + Lamplight $LL_SHA"
for x in bob:MouseWurX/Bob:$BOB_SHA ll:MouseWurX/lamplight:$LL_SHA; do d=$W/${x%%:*}; r=${x#*:}; r=${r%%:*}; sha=${x##*:}
  [ "$(git -C "$d" rev-parse HEAD 2>/dev/null)" = "$sha" ] && continue
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin "https://github.com/$r.git" &&
    git -C "$d" fetch -q --depth 1 origin "$sha" && git -C "$d" checkout -q FETCH_HEAD || fail "fetch $r"
done
SQ=$W/bob/app/model-lab/specs/squeeze; LL=$W/ll; B=$LL/build/bin; export PYTHONPATH=$LL/gguf-py:${PYTHONPATH:-}
( cmake -S "$LL" -B "$LL/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" > "$OUT/cmake.log" 2>&1 &&
  cmake --build "$LL/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-imatrix llama-bench llama-completion test-backend-ops > "$OUT/build.log" 2>&1
  echo $? > "$W/build.rc" ) & BUILD=$!

step "model, texts and the WickBook file"
export HF_HUB_ENABLE_HF_TRANSFER=1
kc_download "$W/hf" python3 "$HERE/wb_fetch.py" model "$HF_MODEL" "$W/hf" > "$OUT/download.txt" 2>&1 || fail download
kc_download "$W/wiki" python3 "$HERE/wb_fetch.py" wiki "$W/wiki" > "$OUT/wiki.txt" 2>&1 || fail wiki
# the WickBook files: WB_FILES (names on the private repo); each is checked against its .sha256 from the same run
for n in $WB_FILES; do
  for x in "$n.wb.gguf" "$n.wb.gguf.sha256"; do
    kc_download "$W/f" python3 "$HERE/wb_fetch.py" file "$HF_REPO" "$x" "$W/f" >> "$OUT/wbfile.txt" 2>&1 || fail "WickBook file $x (private repo: HF_TOKEN?)"
  done
  [ "$n" != WB-R-IQ2_XXS ] || [ "$(cut -d' ' -f1 "$W/f/$n.wb.gguf.sha256")" = "$WB_SHA256" ] || fail "WB-R-IQ2_XXS is not the Dec 7 file"
  ( cd "$W/f" && sha256sum -c "$n.wb.gguf.sha256" ) > /dev/null || fail "$n sha256"
done
python3 "$HERE/wb_texts.py" "$HERE/calib.txt" "$W/wiki" "$W" > "$OUT/texts.txt" 2>&1 || fail texts
python3 "$LL/convert_hf_to_gguf.py" "$W/hf" --outtype bf16 --outfile "$W/ref-bf16.gguf" > "$OUT/convert.log" 2>&1 || fail convert
wait $BUILD; [ "$(cat "$W/build.rc")" = 0 ] || { tail -20 "$OUT/build.log"; fail build; }
kc_job_saved "$OUT" setup

step "stock IQ2_XXS and IQ2_S (imatrix on the same text)"
"$B/llama-imatrix" -m "$W/ref-bf16.gguf" -f "$W/imatrix-text.txt" -c 512 --chunks 200 -ngl 99 -o "$W/imatrix.gguf" > "$OUT/imatrix.log" 2>&1 || fail imatrix
for T in IQ2_XXS IQ2_S; do "$B/llama-quantize" --imatrix "$W/imatrix.gguf" "$W/ref-bf16.gguf" "$W/STOCK-$T.gguf" $T 8 > "$OUT/quant-$T.log" 2>&1 || fail "quantize $T"; done

step "Lamplight's checks"
"$B/test-backend-ops" -o WICKBOOK -b CUDA0 > "$OUT/tbo-wickbook.txt" 2>&1
say "test-backend-ops -o WICKBOOK -b CUDA0: $(grep -E 'tests passed' "$OUT/tbo-wickbook.txt" | tail -1)"
"$B/test-backend-ops" perf -o WICKBOOK -b CUDA0 > "$OUT/tbo-perf-wickbook.txt" 2>&1
LAMPLIGHT_WICKBOOK_CUDA_MV=v1 "$B/test-backend-ops" perf -o WICKBOOK -b CUDA0 > "$OUT/tbo-perf-wickbook-mv-v1.txt" 2>&1
"$B/test-backend-ops" perf -o MUL_MAT -b CUDA0 -p 'type_a=iq2_xxs' > "$OUT/tbo-perf-iq2xxs.txt" 2>&1
for f in tbo-perf-wickbook tbo-perf-wickbook-mv-v1; do grep -E "t=1," "$OUT/$f.txt" | sed "s/^/$f: /" >> "$S"; done
grep -E "n=1," "$OUT/tbo-perf-iq2xxs.txt" | sed 's/^/iq2_xxs: /' >> "$S"
kc_job_saved "$OUT" tbo

step "speed (llama-bench -ngl 99 -r 3), the engine's defaults"
row() { python3 -c "import csv, sys; [print(sys.argv[2], 'prompt' if int(r['n_prompt']) else 'write', r['avg_ts'], '+-', r['stddev_ts'], 't/s') for r in csv.DictReader(open(sys.argv[1]))]" "$1" "$2" >> "$S"; }
for f in "$W/STOCK-IQ2_XXS.gguf" "$W/STOCK-IQ2_S.gguf" $(for n in $WB_FILES; do echo "$W/f/$n.wb.gguf"; done); do n=$(basename "$f" .gguf)
  "$B/llama-bench" -m "$f" -ngl 99 -p 512 -n 128 -r 3 -o csv > "$OUT/bench-$n.csv" 2> "$OUT/bench-$n.log" || say "bench $n failed"
  row "$OUT/bench-$n.csv" "$n"
  case $n in WB-*) for mm in mmq v1; do   # the other prompt path and the old one-token path, for before/after
    [ $mm = v1 ] && e=LAMPLIGHT_WICKBOOK_CUDA_MV=v1 || e=LAMPLIGHT_WICKBOOK_CUDA_MM=mmq
    env $e "$B/llama-bench" -m "$f" -ngl 99 -p 512 -n 128 -r 3 -o csv > "$OUT/bench-$n-$mm.csv" 2>> "$OUT/bench-$n.log" && row "$OUT/bench-$n-$mm.csv" "$n $e"
  done ;; esac
done
kc_job_saved "$OUT" speed

step "each WickBook file against its F32 twin on CUDA (kernel check) and against BF16 (quality), 8 chunks"
"$B/llama-perplexity" -m "$W/ref-bf16.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/ref.kld" > "$OUT/ref-base.log" 2>&1 || fail "reference logits"
for n in $WB_FILES; do f=$W/f/$n.wb.gguf   # one F32 twin at a time (16 GB each)
  python3 -c "import sys; sys.path.insert(0, sys.argv[1]); import wb_format as F; F.write_twin(sys.argv[2], sys.argv[3], 'f32')" "$SQ" "$f" "$W/twin-$n.gguf" > "$OUT/twin-$n.log" 2>&1 || fail "F32 twin $n"
  "$B/llama-completion" -m "$f" -ngl 99 --temp 0 -n 32 -p "The capital of France is" -no-cnv > "$OUT/words-$n.txt" 2> "$OUT/load-$n.log"
  grep -iE "model buffer size|CUDA0|offloaded" "$OUT/load-$n.log" | sed "s/^/load $n: /" >> "$S"
  "$B/llama-completion" -m "$W/twin-$n.gguf" -ngl 99 --temp 0 -n 32 -p "The capital of France is" -no-cnv > "$OUT/words-twin-$n.txt" 2>/dev/null
  "$B/llama-perplexity" -m "$W/twin-$n.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/twin-$n.kld" > "$OUT/twin-base-$n.log" 2>&1 &&
  "$B/llama-perplexity" -m "$f" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/twin-$n.kld" --kl-divergence > "$OUT/vs-twin-$n.log" 2>&1
  "$B/llama-perplexity" -m "$f" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/ref.kld" --kl-divergence > "$OUT/vs-bf16-$n.log" 2>&1
  say "$n vs F32 twin: $(grep -hE 'Mean +KLD:|Same top p:' "$OUT/vs-twin-$n.log" | tr -s ' ' | tr '\n' ' '); same words: $(cmp -s "$OUT/words-twin-$n.txt" "$OUT/words-$n.txt" && echo yes || echo no)"
  say "$n vs BF16: $(grep -hE 'Mean +KLD:|Median +KLD:|Same top p:' "$OUT/vs-bf16-$n.log" | tr -s ' ' | tr '\n' ' ')"
  rm -f "$W/twin-$n.gguf" "$W/twin-$n.kld"
done
for T in IQ2_XXS IQ2_S; do
  "$B/llama-perplexity" -m "$W/STOCK-$T.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/ref.kld" --kl-divergence > "$OUT/vs-bf16-STOCK-$T.log" 2>&1
  say "STOCK-$T vs BF16: $(grep -hE 'Mean +KLD:|Median +KLD:|Same top p:' "$OUT/vs-bf16-STOCK-$T.log" | tr -s ' ' | tr '\n' ' ')"
done
kc_job_saved "$OUT" twin
say "SPEED DONE"
