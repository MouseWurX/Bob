#!/usr/bin/env bash
# WickBook's ladder on a rental (7 Dec 2026, thread "Get WickBook running"). The owner: "i want the whole fucking ladder",
# "rentals man", "if it doesnt test on the real kernel its not a real test", "run the rental, make it fast".
#
# What it measures, all on Lamplight's real WickBook kernel (patch 0304, Lamplight PR 79) on CUDA:
#   STOCK-<T>     llama-quantize <T> with an imatrix on the same text (IQ1_M ... Q6_K)
#   WB-R-<T>      WickBook (a width per 128-row tile) at exactly the coded bytes of stock <T>, every other tensor
#                 copied from STOCK-<T>, so the two files differ only in the coded parts
#   WB-A-<T>      the same with byte-aligned widths only (2, 3, 4, 6 bits a weight): what aligned-only costs
#   WB-R-<b>b     the owner's ladder, 1.6 to 6 bits a weight; the rest of the file from the stock type nearest in size
#   at IQ2_XXS's size also: WB-T (a width per part), WB-U2 (2 bits everywhere), and the BF16 twin of WB-R (the
#   fake-quant side check: the only number here that does not run on the kernel)
# Each file: KLD against the BF16 model on wikitext-2 test and on held-back tool work, mean, median, 99th percentile,
# same top word; speed (llama-bench) for the IQ2_XXS pair and the 4-bit pair. Before any rung is measured on CUDA, the
# IQ2_XXS-size file is checked CUDA against the processor (the same kernel's reference path); if CUDA disagrees, every
# KLD runs on the processor instead (slower, key sizes only) and the summary says so.
# Gates (Models project): WB-R-IQ2_XXS median wiki KLD at most 0.172; prompt speed at least 0.95x STOCK-IQ2_XXS (owner, 7 Dec; 1.2x is a stretch goal).
#
# Fast by design (the owner, after a rental ran at 8 lessons an hour until fixed): the engine build runs while the
# model downloads; Hessians once on card 0 while cards 1-3 make the reference logits and the imatrix; the ladder
# (every width of every part) once, split over every card; files are written in parallel on the processors while every
# card measures from one shared queue. The ladder speed (seconds a part) is in summary.txt after the first parts.
#
#   PRELAUNCH=1 bash wickbook-pod.sh   prints the plan and checks it against wickbook-intent.txt; runs nothing
#   CANARY=1 bash wickbook-pod.sh      two layers, two sizes, a few KLD chunks: every step once (~$1)
#   bash wickbook-pod.sh               the whole ladder
# Env: BOB_SHA and LL_SHA (full commits), CAP_USD, OUT, W, HF_MODEL, LADDER, STOCKS, KLD_CHUNKS, NGPU, HF_REPO (private
# upload of the IQ2_XXS-size WickBook file when HF_TOKEN is set; otherwise it waits in $OUT/files for the laptop).
# Ends with "WB DONE" or "WB FAILED <step>" in summary.txt. Unproven in our lab, as we have yet to test.
set -uo pipefail
CANARY=${CANARY:-0}
OUT=${OUT:-/workspace/wb-results}; W=${W:-/workspace/wb}; JOBS=${JOBS:-$(nproc)}
HF_MODEL=${HF_MODEL:-tvall43/Qwen3.5-4B-heretic}
BOB_SHA=${BOB_SHA:-}; LL_SHA=${LL_SHA:-}
HF_REPO=${HF_REPO:-MouseWurX/Qwen3.5-4B-heretic-WickBook-GGUF}
CODED='attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down)'   # WickTrim's coded set: the 4B has 152 parts
if [ "$CANARY" = 1 ]; then
  ONLY=${ONLY:-'^blk\.(0|3)\.'}; LADDER=${LADDER:-"2.0625 4.4"}; STOCKS=${STOCKS:-"IQ2_XXS Q4_K_M"}
  KLD_CHUNKS=${KLD_CHUNKS:-4}; CHUNKS=${CHUNKS:-16}; CAP_USD=${CAP_USD:-2}; EXPECT=${EXPECT:-}
else
  ONLY=${ONLY:-}; LADDER=${LADDER:-"1.6 1.7 1.75 1.8 1.9 2.0625 2.2 2.4 2.6 2.8 3 3.3 3.6 3.8 4 4.4 4.8 5.2 6"}
  STOCKS=${STOCKS:-"IQ1_M IQ2_XXS IQ2_XS IQ2_S Q2_K IQ3_XXS IQ3_S Q3_K_M IQ4_XS Q4_K_M Q5_K_M Q6_K"}
  KLD_CHUNKS=${KLD_CHUNKS:-32}; CHUNKS=${CHUNKS:-192}; CAP_USD=${CAP_USD:-20}; EXPECT=${EXPECT:-152}
fi
CTX=${CTX:-2048}; RATE_USD_H=${RATE_USD_H:-4.40}; WRITERS=${WRITERS:-8}
HERE=$(cd "$(dirname "$0")" && pwd); KC=$HERE/kit-common
# DRY=1: the whole kit in a cloud container with no card (the build order's dry run): a local tiny model (MODEL_DIR),
# local wikitext (WIKI_DIR), local Bob and Lamplight trees (BOB_DIR, LL_DIR), a processor-only build, NGPU pretend
# cards that all run on the processor. Everything else is the real path.
DRY=${DRY:-0}

if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/wickbook-intent.txt; bad=()
  [ -f "$I" ] || { echo "PRELAUNCH REFUSED: no $I"; exit 1; }
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "model: $HF_MODEL   canary: $CANARY   cap: \$$CAP_USD at about \$$RATE_USD_H an hour"
  echo "Bob $BOB_SHA   Lamplight $LL_SHA"
  echo "stock types: $STOCKS"; echo "ladder (bits a weight): $LADDER"; echo "KLD: $KLD_CHUNKS x $CTX tokens, wiki and tool work; Hessian text $CHUNKS x $CTX"
  [ "$HF_MODEL" = "$(want model)" ] || bad+=("model is $HF_MODEL, the kit says $(want model)")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want $([ "$CANARY" = 1 ] && echo canary_cap_usd || echo cap_usd))" || bad+=("cap \$$CAP_USD is over the kit's")
  [[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("BOB_SHA is not a full commit")
  [[ "$LL_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("LL_SHA is not a full commit")
  [ -f "$KC/safety.sh" ] || bad+=("no kit-common/safety.sh (zip the kit with make-kit-zip.sh)")
  [ -f "$HERE/calib.txt" ] || bad+=("no calib.txt (the brain's own tool work) in the kit")
  [ -f "$KC/safety_check.py" ] && { python3 "$KC/safety_check.py" "$0" "$I" > /dev/null || bad+=("$(python3 "$KC/safety_check.py" "$0" "$I" | tail -n +2 | tr -s ' ')"); }
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1

mkdir -p "$OUT" "$OUT/files" "$OUT/kld" "$OUT/reports" "$W"; S=$OUT/summary.txt; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "WB FAILED $1"; for c in $(pgrep -P $$); do pkill -TERM -P "$c" 2>/dev/null; kill -TERM "$c" 2>/dev/null; done; exit 1; }   # no step outlives a failure
T0=$(date +%s); LAST=$T0
step() { local now; now=$(date +%s); echo "=== $(date -u +%H:%M:%S) (+$((now - LAST)) s, $((now - T0)) s total) $*" | tee -a "$OUT/steps.log"; LAST=$now; }
source "$KC/safety.sh"; kc_safety_start "$OUT" || fail "safety start"
( while sleep 15; do nvidia-smi --query-gpu=index,utilization.gpu,memory.used,power.draw --format=csv,noheader 2>/dev/null | sed "s/^/$(date -u +%H:%M:%S) /"; done >> "$OUT/gpu-log.csv" ) &
GL=$!; KCT=$(trap -p EXIT | sed "s/^trap -- '//; s/' EXIT\$//"); trap "kill $GL 2>/dev/null; $KCT" EXIT

step tools
if [ "$DRY" != 1 ]; then
command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
python3 -c 'import torch; assert torch.cuda.is_available()' 2>/dev/null || fail "torch with CUDA missing (use a PyTorch CUDA devel image)"
command -v nvcc >/dev/null || fail "no nvcc (use a CUDA devel image)"
TV=$(python3 -c 'import torch; print(torch.__version__)'); echo "torch==$TV" > "$W/pip-keep.txt"
pip install -q -c "$W/pip-keep.txt" numpy sentencepiece protobuf safetensors "transformers==5.24.1" "jinja2>=3.1.6" accelerate huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || { tail -5 "$OUT/pip.log"; fail pip; }
nvidia-smi --query-gpu=index,name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
NGPU=${NGPU:-$(nvidia-smi -L | wc -l)}; ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. ')
else NGPU=${NGPU:-2}; ARCH=none; printf 'index,name\n0,dry run (processor)\n' > "$OUT/gpu.txt"; fi
say "cards: $NGPU x $(sed -n 2p "$OUT/gpu.txt"), $(nproc) processors, RAM $(free -g | awk '/Mem/{print $2}') GB, disk free $(df -BG --output=avail "$W" | tail -1 | tr -d ' ')"
[ "$DRY" = 1 ] && NEED_OVERRIDE=1
FREE=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9); NEED=$([ "$CANARY" = 1 ] && echo 60 || echo 180)
[ "${NEED_OVERRIDE:-0}" = 1 ] || [ "$FREE" -ge "$NEED" ] || fail "under $NEED GB free disk ($FREE GB)"

step "Bob $BOB_SHA + Lamplight $LL_SHA"
[ "$DRY" = 1 ] && { rm -rf "$W/bob" "$W/ll"; ln -s "$BOB_DIR" "$W/bob"; cp -r "$LL_DIR" "$W/ll"; rm -rf "$W/ll/build"; }
[ "$DRY" = 1 ] || for x in bob:MouseWurX/Bob:$BOB_SHA ll:MouseWurX/lamplight:$LL_SHA; do d=$W/${x%%:*}; r=${x#*:}; r=${r%%:*}; sha=${x##*:}
  [ "$(git -C "$d" rev-parse HEAD 2>/dev/null)" = "$sha" ] && continue
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin "https://github.com/$r.git" &&
    git -C "$d" fetch -q --depth 1 origin "$sha" && git -C "$d" checkout -q FETCH_HEAD || fail "fetch $r"
done
SQ=$W/bob/app/model-lab/specs/squeeze; LL=$W/ll; B=$LL/build/bin
export PYTHONPATH=$LL/gguf-py:${PYTHONPATH:-}
D2MAX=12; grep -q 'bits == 7 || bits == 8' "$LL/ggml/src/ggml-wickbook.c" 2>/dev/null && D2MAX=8
say "Lamplight $LL_SHA: WickBook 2-weight books up to $D2MAX bits ($([ $D2MAX = 8 ] && echo "sizes over 4 bits a weight are left out" || echo "the whole ladder"))"

# the engine builds on the processors while the model downloads and the Hessians run on the cards
step "Lamplight build (CUDA $ARCH), in the background"
( need=0; for t in llama-quantize llama-perplexity llama-imatrix llama-bench llama-completion test-backend-ops; do [ -x "$B/$t" ] || need=1; done
  if [ "$need" = 1 ]; then
    cmake -S "$LL" -B "$LL/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
      -DLLAMA_OPENSSL=OFF $([ "$DRY" = 1 ] && echo -DGGML_CUDA=OFF || echo "-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH") > "$OUT/cmake.log" 2>&1 &&
    cmake --build "$LL/build" -j "$JOBS" --target llama-quantize llama-perplexity llama-imatrix llama-bench llama-completion test-backend-ops > "$OUT/build.log" 2>&1
  fi; echo $? > "$W/build.rc" ) &
BUILD=$!
built() { wait $BUILD 2>/dev/null; [ "$(cat "$W/build.rc" 2>/dev/null)" = 0 ] || { tail -20 "$OUT/build.log"; fail build; }; }

step "model $HF_MODEL"
export HF_HUB_ENABLE_HF_TRANSFER=1
if [ "$DRY" = 1 ]; then echo "local model ${MODEL_GGUF:-}" > "$OUT/download.txt"
else kc_download "$W/hf" python3 "$HERE/wb_fetch.py" model "$HF_MODEL" "$W/hf" > "$OUT/download.txt" 2>&1 || { tail -3 "$OUT/download.txt"; fail download; }; fi
say "$(tail -1 "$OUT/download.txt")"
REF=$W/ref-bf16.gguf; SRC=$W/hf
if [ "$DRY" = 1 ] && [ -n "${MODEL_GGUF:-}" ]; then REF=$MODEL_GGUF; SRC=$MODEL_GGUF   # a tiny GGUF stands in for the download
  NL=$(python3 -c "import sys, gguf; r = gguf.GGUFReader(sys.argv[1]); a = r.fields['general.architecture'].contents(); print(r.fields[a + '.block_count'].contents())" "$REF"); fi
[ -s "$REF" ] || python3 "$LL/convert_hf_to_gguf.py" "$W/hf" --outtype bf16 --outfile "$REF" > "$OUT/convert.log" 2>&1 || { tail -5 "$OUT/convert.log"; fail convert; }
[ -n "${NL:-}" ] || NL=$(python3 -c "import json,sys; c=json.load(open(sys.argv[1])); c=c.get('text_config', c); print(int(c['num_hidden_layers']))" "$W/hf/config.json") || fail "config.json"
LAYERS=$(seq -s '|' 0 $((NL - 1))); MATCH="^blk\.($LAYERS)\.($CODED)\.weight\$"
[ -n "$ONLY" ] && MATCH="${ONLY%\\.}\.($CODED)\.weight\$"
GOT=$(python3 -c "import re, sys, gguf; m = re.compile(sys.argv[2]); print(sum(1 for t in gguf.GGUFReader(sys.argv[1]).tensors if m.match(t.name)))" "$REF" "$MATCH")
say "coded parts: $GOT"; [ -z "$EXPECT" ] || [ "$GOT" = "$EXPECT" ] || fail "the coded set has $GOT parts, the kit expects $EXPECT"

step texts
if [ "$DRY" = 1 ]; then mkdir -p "$W/wiki"; cp "$WIKI_DIR"/wiki.*.raw "$W/wiki/"
else kc_download "$W/wiki" python3 "$HERE/wb_fetch.py" wiki "$W/wiki" > "$OUT/wiki.txt" 2>&1 || fail "wikitext download"; fi
python3 "$HERE/wb_texts.py" "$HERE/calib.txt" "$W/wiki" "$W" > "$OUT/texts.txt" 2>&1 || fail texts
cat "$OUT/texts.txt" >> "$S"

LAB=(python3 "$SQ/lab_wickbook.py" --model "$SRC" --lessons "$W/lessons.jsonl" --quantize "$B/llama-quantize" --llamacpp "$LL"
     --parts wick --chunks "$CHUNKS" --ctx "$CTX" --work "$W/lab" --report "$OUT/reports/r.json" --out "$W/x.gguf")
[ -n "$ONLY" ] && LAB+=(--only "$ONLY")
LAB+=(--shared-signs "${SHARED_SIGNS:-false}")   # Dec 8 speed arm: one sign vector per shared input

step "Hessians on card 0; the engine build, reference logits and imatrix beside it"
mkdir -p "$W/lab"; ln -sf "$REF" "$W/lab/full-bf16.gguf"   # the Lab reuses the converted file
CUDA_VISIBLE_DEVICES=0 "${LAB[@]}" --stage hess > "$OUT/hess.log" 2>&1 & HESS=$!
built
"$B/llama-perplexity" --list-devices > "$OUT/devices.txt" 2>&1; [ "$DRY" = 1 ] || grep -q CUDA "$OUT/devices.txt" || fail "the engine sees no CUDA card"
G1=$((NGPU > 1 ? 1 : 0)); G2=$((NGPU > 2 ? 2 : G1))
base_logits() { CUDA_VISIBLE_DEVICES=$1 "$B/llama-perplexity" -m "$REF" -f "$W/$2-test.txt" -c "$CTX" --chunks "$KLD_CHUNKS" -ngl 99 \
  --kl-divergence-base "$W/base-$2.kld" > "$OUT/kld/base-$2.log" 2>&1; }
base_logits $G1 wiki & BW=$!; base_logits $G2 tools & BT=$!
CUDA_VISIBLE_DEVICES=$G1 "$B/llama-imatrix" -m "$REF" -f "$W/imatrix-text.txt" -c 512 --chunks 200 -ngl 99 -o "$W/imatrix.gguf" > "$OUT/imatrix.log" 2>&1 || fail imatrix
step "stock files (processors, while the Hessians run)"
for T in $STOCKS; do [ -s "$W/STOCK-$T.gguf" ] || echo "$T"; done | xargs -P 3 -I{} sh -c \
  '"$0" --imatrix "$1/imatrix.gguf" "$2" "$1/STOCK-{}.gguf" {} 8 > "$3/quant-{}.log" 2>&1 || echo "quant {} failed" >> "$3/summary.txt"' "$B/llama-quantize" "$W" "$REF" "$OUT"
wait $BW $BT; [ -s "$W/base-wiki.kld" ] && [ -s "$W/base-tools.kld" ] || fail "reference logits"
wait $HESS || { tail -5 "$OUT/hess.log"; fail hessians; }
grep -hE "input columns|kept at the base type|parts to code" "$OUT/hess.log" | sed 's/^/hessians: /' >> "$S"
kc_job_saved "$OUT" hessians

step "the ladder: every width of every part, split over $NGPU cards"
for g in $(seq 0 $((NGPU - 1))); do
  CUDA_VISIBLE_DEVICES=$g "${LAB[@]}" --stage ladder --shard "$g/$NGPU" --d2-max-bits "$D2MAX" --widths "${LADDER_WIDTHS:-all}" > "$OUT/ladder-$g.log" 2>&1 &
  eval "LP$g=\$!"
done
( sleep 600; kill -0 $$ 2>/dev/null && grep -h "s a part" "$OUT"/ladder-*.log | tail -"$NGPU" | sed 's/^/ladder speed after 10 min: /' >> "$S" ) &
for g in $(seq 0 $((NGPU - 1))); do eval "wait \$LP$g" || { tail -5 "$OUT/ladder-$g.log"; fail "ladder shard $g"; }; done
grep -h "s a part" "$OUT"/ladder-*.log | tail -"$NGPU" | sed 's/^/ladder speed at the end: /' >> "$S"
kc_job_saved "$OUT" ladder

# the coded bytes of each stock file: WickBook spends exactly these at "its size"
python3 - "$MATCH" $STOCKS <<PY > "$W/stock-bits.tsv" || fail "stock sizes"
import re, sys, gguf
m = re.compile(sys.argv[1])
for T in sys.argv[2:]:
    p = "$W/STOCK-%s.gguf" % T
    try: r = gguf.GGUFReader(p)
    except Exception: continue
    hit = [t for t in r.tensors if m.match(t.name)]
    print(f"{T}\t{sum(int(t.n_bytes) for t in hit) * 8 / sum(int(t.n_elements) for t in hit):.5f}")
PY
say "stock coded bits a weight: $(tr '\t\n' '= ' < "$W/stock-bits.tsv")"
nearest() { awk -v b="$1" 'BEGIN{d=1e9} {e=($2>b)?$2-b:b-$2; if (e<d) {d=e; t=$1}} END{print t}' "$W/stock-bits.tsv"; }

# every file to make: name, bits, base stock type, widths, plan, twin. High sizes last (they need the newest kernel).
J=$W/jobs.tsv; : > "$J"
while IFS=$'\t' read -r T b; do
  echo -e "WB-R-$T\t$b\t$T\tkernel\ttile\t$([ "$T" = IQ2_XXS ] && echo true || echo false)" >> "$J"
  echo -e "WB-A-$T\t$b\t$T\taligned\ttile\tfalse" >> "$J"
  [ "$T" = IQ2_XXS ] && { echo -e "WB-T-$T\t$b\t$T\tkernel\tpart\tfalse" >> "$J"; echo -e "WB-U2-$T\t$b\t$T\td4b8\ttile\tfalse" >> "$J"
    echo -e "WB-F-$T\t$b\t$T\td4b8,d2b8\ttile\tfalse" >> "$J"; }   # F: 8-bit indices only (the fast kernel's set)
done < <(sort -t$'\t' -k2 -n "$W/stock-bits.tsv")
for b in $LADDER; do echo -e "WB-R-${b}b\t$b\t$(nearest "$b")\tkernel\ttile\tfalse" >> "$J"; done
awk -F'\t' -v m="$D2MAX" '!(m == 8 && $2 > 4.0)' "$J" > "$J.ok"; awk -F'\t' -v m="$D2MAX" '(m == 8 && $2 > 4.0)' "$J" | cut -f1 | sed 's/^/left out (kernel has no 2-weight books over 8 bits): /' >> "$S"; mv "$J.ok" "$J"
[ -n "${JOBS_ONLY:-}" ] && { grep -E "^(WB-R-IQ2_XXS|$JOBS_ONLY)\b" "$J" > "$J.ok" || true; mv "$J.ok" "$J"; }   # e.g. JOBS_ONLY='WB-(U2|F|A)-IQ2_XXS'
say "files to measure: $(wc -l < "$J") WickBook + $(wc -l < "$W/stock-bits.tsv") stock"

step "write WickBook files ($WRITERS at a time on the processors) while every card measures"
write_one() {  # name bits base widths plan twin
  local n=$1 b=$2 T=$3 wd=$4 pl=$5 tw=$6
  CUDA_VISIBLE_DEVICES= "${LAB[@]}" --stage write --device cpu --bits "$b" --base-file "$W/STOCK-$T.gguf" \
    --widths "$wd" --plan "$pl" --twin "$tw" --d2-max-bits "$D2MAX" --out "$W/f/$n.gguf" --report "$OUT/reports/$n.json" > "$OUT/write-$n.log" 2>&1 \
    && touch "$W/f/$n.ready" || { echo "write $n failed" >> "$S"; touch "$W/f/$n.failed"; }
}
mkdir -p "$W/f"   # (a later --out or --report wins over the one in LAB)
kld_one() {  # file name: both texts, then the speed-free numbers into one line
  local f=$1 n=$2 t ngl=${KLD_NGL:-99}
  for t in wiki tools; do
    "$B/llama-perplexity" -m "$f" -f "$W/$t-test.txt" -c "$CTX" --chunks "$KLD_CHUNKS" -ngl "$ngl" --kl-divergence-base "$W/base-$t.kld" \
      --kl-divergence > "$OUT/kld/$n-$t.log" 2>&1 || echo "kld $n $t failed" >> "$S"
  done
  kc_job_saved "$OUT" "kld-$n"
}
# one queue, one worker a card: a card takes the next file the moment it is free (no card waits on another)
# the WickBook files that are benched, gated and uploaded (fast run: WB-U2-IQ2_XXS WB-F-IQ2_XXS WB-A-IQ2_XXS); WB-R-IQ2_XXS always
KEEP="WB-R-IQ2_XXS $(tr ' ' '\n' <<< "${KEEP:-}" | grep -vx 'WB-R-IQ2_XXS' | tr '\n' ' ')"
Q=$W/queue.txt; : > "$Q"
for T in $(cut -f1 "$W/stock-bits.tsv"); do echo "STOCK-$T" >> "$Q"; done; cut -f1 "$J" >> "$Q"
grep -q "^WB-R-IQ2_XXS" "$J" && sed -i '1i WB-R-IQ2_XXS-twin' "$Q"
worker() { local g=$1 n f
  while :; do
    n=$(flock "$Q.lock" sh -c 'l=$(head -1 "$0"); [ -n "$l" ] && sed -i 1d "$0"; echo "$l"' "$Q"); [ -n "$n" ] || return 0
    case $n in
      STOCK-*) f=$W/$n.gguf ;;
      *-twin)  f=$W/f/${n%-twin}.gguf; while [ ! -e "$W/f/${n%-twin}.ready" ] && [ ! -e "$W/f/${n%-twin}.failed" ]; do sleep 5; done ;;
      *)       f=$W/f/$n.wb.gguf; while [ ! -e "$W/f/$n.ready" ] && [ ! -e "$W/f/$n.failed" ]; do sleep 5; done ;;
    esac
    [ -s "$f" ] || continue
    CUDA_VISIBLE_DEVICES=$g kld_one "$f" "$n"
    case " $KEEP WB-R-Q4_K_M " in *" $n "*) continue ;; esac; case $n in STOCK-*) ;; *) rm -f "$f" ;; esac   # kept: the speed files
  done; }

# CUDA against the processor on the IQ2_XXS-size file, before any rung counts (the kernel's first card run)
KW=${LADDER_WIDTHS:-all}; [ "$KW" = all ] && KW=kernel   # the check file may only use widths the ladder coded
write_one WB-R-IQ2_XXS "$(awk -F'\t' '$1=="WB-R-IQ2_XXS"{print $2}' "$J")" IQ2_XXS "$KW" tile f32   # an F32 twin: the kernel check compares like with like
[ -e "$W/f/WB-R-IQ2_XXS.ready" ] || fail "write WB-R-IQ2_XXS"
sed -i '/^WB-R-IQ2_XXS\t/d' "$J"
step "CUDA vs processor on WB-R-IQ2_XXS (2 chunks)"
CUDA_VISIBLE_DEVICES= "$B/llama-perplexity" -m "$W/f/WB-R-IQ2_XXS.wb.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 2 -ngl 0 \
  --kl-divergence-base "$W/cpu-wb.kld" > "$OUT/kld/cpu-wb-base.log" 2>&1 || {
  # CPU_CHECK=soft (8 Dec): an engine build that cannot run WickBook on the processor is an engine bug, not a file bug;
  # the run goes on, and the F32-twin check on the card below still judges the kernel. Default: hard (stop).
  tail -3 "$OUT/kld/cpu-wb-base.log" | sed 's/^/processor log: /' >> "$S"
  [ "${CPU_CHECK:-hard}" = soft ] || fail "WickBook on the processor"; say "WickBook on the processor FAILED (CPU_CHECK=soft: going on)"; }
CUDA_VISIBLE_DEVICES=0 "$B/llama-perplexity" -m "$W/f/WB-R-IQ2_XXS.wb.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 2 -ngl 99 \
  --kl-divergence-base "$W/cpu-wb.kld" --kl-divergence > "$OUT/kld/cuda-vs-cpu-wb.log" 2>&1 || fail "WickBook on CUDA"
CUDA_VISIBLE_DEVICES= "$B/llama-perplexity" -m "$W/STOCK-IQ2_XXS.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 2 -ngl 0 \
  --kl-divergence-base "$W/cpu-stock.kld" > "$OUT/kld/cpu-stock-base.log" 2>&1 &&
CUDA_VISIBLE_DEVICES=0 "$B/llama-perplexity" -m "$W/STOCK-IQ2_XXS.gguf" -f "$W/wiki-test.txt" -c "$CTX" --chunks 2 -ngl 99 \
  --kl-divergence-base "$W/cpu-stock.kld" --kl-divergence > "$OUT/kld/cuda-vs-cpu-stock.log" 2>&1
rm -f "$W/cpu-wb.kld" "$W/cpu-stock.kld"
CHECK=$(python3 - "$OUT/kld/cuda-vs-cpu-wb.log" "$OUT/kld/cuda-vs-cpu-stock.log" <<'PY'
import re, sys
def get(p):
    try: t = open(p, errors="replace").read()
    except OSError: return None, None
    k = re.search(r"Mean\s+KLD:\s+([-0-9.e]+)", t); s = re.search(r"Same top p:\s+([0-9.]+)", t)
    return (float(k.group(1)) if k else None), (float(s.group(1)) if s else None)
wk, ws = get(sys.argv[1]); sk, ss = get(sys.argv[2])
# 7 Dec canary: a damaged file has near-ties everywhere, so its same-top moves more; the KLD decides, same-top only
# catches a gross break (5 points under the stock file's own CUDA-vs-processor agreement)
ok = wk is not None and ws is not None and wk <= max(3 * (sk or 0), 0) + 2e-3 and ws >= min(ss or 100, 100) - 5.0
print(("PASS" if ok else "FAIL") + f" WickBook CUDA vs processor: KLD {wk}, same top {ws}%; stock IQ2_XXS CUDA vs processor: KLD {sk}, same top {ss}%")
PY
)
say "kernel check: $CHECK"
# Lamplight's asks (7 Dec, PR 79): the op test and op timings on the card, and the 4B's words and KLD against its twin
step "Lamplight's checks on the card: test-backend-ops, the 4B against its twin"
DEVB=$([ "$DRY" = 1 ] && echo CPU || echo CUDA0)
CUDA_VISIBLE_DEVICES=0 "$B/test-backend-ops" -o WICKBOOK -b "$DEVB" > "$OUT/tbo-wickbook.txt" 2>&1; say "test-backend-ops -o WICKBOOK -b $DEVB: $(grep -E 'tests passed|FAIL' "$OUT/tbo-wickbook.txt" | tail -2 | tr '\n' ' ')"
if [ "$DRY" != 1 ]; then   # op timings mean nothing on a dry run's processor
CUDA_VISIBLE_DEVICES=0 "$B/test-backend-ops" perf -o WICKBOOK -b "$DEVB" > "$OUT/tbo-perf-wickbook.txt" 2>&1
CUDA_VISIBLE_DEVICES=0 LAMPLIGHT_WICKBOOK_CUDA_MM=q8 "$B/test-backend-ops" perf -o WICKBOOK -b "$DEVB" > "$OUT/tbo-perf-wickbook-q8.txt" 2>&1
CUDA_VISIBLE_DEVICES=0 "$B/test-backend-ops" perf -o MUL_MAT -b "$DEVB" -p 'type_a=iq2_xxs' > "$OUT/tbo-perf-iq2xxs.txt" 2>&1
fi
TW=$W/f/WB-R-IQ2_XXS.gguf; WBF=$W/f/WB-R-IQ2_XXS.wb.gguf
CUDA_VISIBLE_DEVICES=0 "$B/llama-perplexity" -m "$TW" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/twin.kld" > "$OUT/kld/twin-base.log" 2>&1 &&
CUDA_VISIBLE_DEVICES=0 "$B/llama-perplexity" -m "$WBF" -f "$W/wiki-test.txt" -c "$CTX" --chunks 8 -ngl 99 --kl-divergence-base "$W/twin.kld" --kl-divergence > "$OUT/kld/wb-vs-twin-cuda.log" 2>&1
rm -f "$W/twin.kld"
for m in twin:"$TW" wickbook:"$WBF"; do
  CUDA_VISIBLE_DEVICES=0 "$B/llama-completion" -m "${m#*:}" -ngl 99 --temp 0 -n 48 -p "The capital of France is" -no-cnv > "$OUT/words-${m%%:*}.txt" 2>/dev/null
done
say "4B against its twin on $DEVB (8 chunks): $(grep -hE 'Mean +KLD:|Same top p:' "$OUT/kld/wb-vs-twin-cuda.log" | tr -s ' ' | tr '\n' ' '); same words: $(cmp -s "$OUT/words-twin.txt" "$OUT/words-wickbook.txt" && echo yes || echo no)"
if [[ $CHECK != PASS* ]] && [ "${CPU_CHECK:-hard}" != soft ]; then   # soft: the processor could not run it at all, so nothing disagrees
  say "CUDA disagrees with the processor: every KLD runs on the processor, key sizes only, 8 chunks"
  export KLD_NGL=0; KLD_CHUNKS=8; NGPU=1
  awk -F'\t' '$1 ~ /^WB-(R|A)-(IQ1_M|IQ2_XXS|Q3_K_M|Q4_K_M)$/' "$J" > "$J.k"; mv "$J.k" "$J"
  printf 'STOCK-%s\n' IQ1_M IQ2_XXS Q3_K_M Q4_K_M > "$Q"; echo WB-R-IQ2_XXS >> "$Q"; cut -f1 "$J" >> "$Q"
fi
grep -qx WB-R-IQ2_XXS "$Q" || sed -i '1i WB-R-IQ2_XXS' "$Q"
WP=(); for g in $(seq 0 $((NGPU - 1))); do worker "$g" & WP+=($!); done
( while IFS=$'\t' read -r n b T wd pl tw; do
    while [ "$(jobs -rp | wc -l)" -ge "$WRITERS" ]; do wait -n; done
    write_one "$n" "$b" "$T" "$wd" "$pl" "$tw" &
  done; wait ) < "$J"
wait "${WP[@]}"   # only the card workers: a bare wait would also wait on the live pack and card logger loops
kc_job_saved "$OUT" kld

step "speed (llama-bench, card 0): prompt 512 and 128 written words"
for f in "$W/STOCK-IQ2_XXS.gguf" $(for k in $KEEP; do echo "$W/f/$k.wb.gguf"; done) "$W/STOCK-IQ2_S.gguf" "$W/STOCK-Q4_K_M.gguf" "$W/f/WB-R-Q4_K_M.wb.gguf"; do
  [ -s "$f" ] || continue; n=$(basename "$f" .gguf)
  CUDA_VISIBLE_DEVICES=0 "$B/llama-bench" -m "$f" -ngl 99 -p 512 -n 128 -r 3 -o csv > "$OUT/bench-$n.csv" 2> "$OUT/bench-$n.log" || echo "bench $n failed" >> "$S"
  case $n in WB-*) for mm in q8 mmq; do CUDA_VISIBLE_DEVICES=0 LAMPLIGHT_WICKBOOK_CUDA_MM=$mm "$B/llama-bench" -m "$f" -ngl 99 -p 512 -n 128 -r 3 -o csv > "$OUT/bench-$n-$mm.csv" 2>> "$OUT/bench-$n.log"; done ;; esac
done
kc_job_saved "$OUT" speed

step "results"
python3 "$HERE/wb_results.py" "$OUT" "$W/stock-bits.tsv" | tee -a "$S"
# publish gate (model-lab AGENTS.md): every kept file loads and answers two plain questions on the kernel
GATE=pass; UP=()
for k in $KEEP; do
  F1=$OUT/files/$k.wb.gguf
  cp "$W/f/$k.wb.gguf" "$OUT/files/" 2>/dev/null && ( cd "$OUT/files" && sha256sum "$k.wb.gguf" > "$k.wb.gguf.sha256" ) || { GATE=fail; continue; }
  A1=$(CUDA_VISIBLE_DEVICES=0 "$B/llama-completion" -m "$F1" -ngl 99 --temp 0 -n 12 -p "The capital of France is" -no-cnv 2>/dev/null)
  A2=$(CUDA_VISIBLE_DEVICES=0 "$B/llama-completion" -m "$F1" -ngl 99 --temp 0 -n 12 -p "Question: what is 17 + 25? Answer:" -no-cnv 2>/dev/null)
  printf '%s France: %s\n%s 17 + 25: %s\n' "$k" "$A1" "$k" "$A2" >> "$OUT/files/answers.txt"
  grep -q Paris <<< "$A1" && grep -q 42 <<< "$A2" && UP+=("$k.wb.gguf" "$k.wb.gguf.sha256") || GATE=fail
done
say "publish gate (loads, Paris, 42): $GATE"
if [ -n "${HF_TOKEN:-}" ] && [ "$CANARY" != 1 ] && [ "$GATE" = pass ]; then
  python3 - "$HF_REPO" "$OUT/files" "${UP[@]}" <<'PY' >> "$S" 2>&1 || say "HF upload failed (the file is in files/ for the laptop)"
import sys
from huggingface_hub import HfApi
api = HfApi(); api.create_repo(sys.argv[1], private=True, exist_ok=True)   # private: every in-between build stays private
for n in sys.argv[3:]:
    api.upload_file(path_or_fileobj=f"{sys.argv[2]}/{n}", path_in_repo=n, repo_id=sys.argv[1])
print("uploaded to private", sys.argv[1])
PY
fi
say "WB DONE ($(( ($(date +%s) - T0) / 60 )) min)"
