#!/usr/bin/env bash
# GSQ-RCO vs our default on Qwen 4 35B-A3B, on Lamplight, one RTX 5090 (8 Dec 2026, thread "Switch our quant path to
# GSQ-RCO"). The owner agreed GSQ-RCO becomes our default quant path if it holds up on a real card. This measures:
#   DEF  unsloth UD-Q4_K_XL (both parts: weights + its word table), the file Bob's catalog serves today
#   GSQ  IST's GSQ-RCO IQ3_XXS (3.25 bpw) + IST's BF16 n-gram table (--ple), as IST publish it
#   GSQT side arm: IST's IQ3_XXS with unsloth's smaller word table (DEF part 2) in place of the 41 GB BF16 one
# Quality: KLD, same top word and perplexity against unsloth Q8_0 on wikitext-2 test (ctx 2048, KLD_CHUNKS chunks).
# Speed, through llama-server with the app's flags, twice: the whole 32 GB card, and the card held to 15360 MiB free
# (the owner's 16 GB card). Each: plain, and MTP draft length 1, 2, 3; one long read (~7K tokens) and three 300-token
# answers, thinking off (checked on every reply). Words of MTP vs plain compared.
#   PRELAUNCH=1 bash gsq-pod.sh     checks the plan against gsq-intent.txt
# Env: BOB_SHA, LL_SHA (full commits), CAP_USD. Ends "GSQ DONE" or "GSQ FAILED <step>".
set -uo pipefail
OUT=${OUT:-/workspace/gsq-results}; W=${W:-/workspace/gsq}; JOBS=${JOBS:-$(nproc)}
DEF_REPO=${DEF_REPO:-unsloth/Qwen4-35B-A3B-GGUF}; DEF_DIR=${DEF_DIR:-UD-Q4_K_XL}; REF_DIR=${REF_DIR:-Q8_0}
GSQ_REPO=${GSQ_REPO:-ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF}; GSQ_QUANT=${GSQ_QUANT:-IQ3_XXS}
GSQ_TABLE=${GSQ_TABLE:-ngram/Qwen4-35B-A3B-ngram-BF16.gguf}
BOB_SHA=${BOB_SHA:-}; LL_SHA=${LL_SHA:-}; CAP_USD=${CAP_USD:-3}; KLD_CHUNKS=${KLD_CHUNKS:-20}; HOLD_MIB=${HOLD_MIB:-15360}
HERE=$(cd "$(dirname "$0")" && pwd); KC=$HERE/kit-common
if [ "${PRELAUNCH:-0}" = 1 ]; then
  I=$HERE/gsq-intent.txt; bad=()
  want() { grep -E "^$1=" "$I" | head -1 | cut -d= -f2- | sed 's/ *#.*//'; }
  echo "GSQ-RCO test: $GSQ_REPO $GSQ_QUANT vs $DEF_REPO $DEF_DIR, reference $REF_DIR, Lamplight $LL_SHA, Bob $BOB_SHA, cap \$$CAP_USD"
  [ "$GSQ_REPO" = "$(want gsq_repo)" ] || bad+=("GSQ repo is $GSQ_REPO")
  [ "$DEF_REPO" = "$(want def_repo)" ] || bad+=("default repo is $DEF_REPO")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$(want cap_usd)" || bad+=("cap \$$CAP_USD is over the kit's")
  [[ "$BOB_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("BOB_SHA is not a full commit"); [[ "$LL_SHA" =~ ^[0-9a-f]{40}$ ]] || bad+=("LL_SHA is not a full commit")
  [ -f "$KC/safety.sh" ] || bad+=("no kit-common")
  [ ${#bad[@]} = 0 ] || { echo "PRELAUNCH REFUSED:"; printf '  %s\n' "${bad[@]}"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
PRELAUNCH=1 bash "$0" || exit 1
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "GSQ FAILED $1"; pkill -f vram-hold 2>/dev/null; pkill -f llama-server 2>/dev/null
  for c in $(pgrep -P $$); do pkill -TERM -P "$c" 2>/dev/null; kill -TERM "$c" 2>/dev/null; done; exit 1; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
cleanup() { pkill -f vram-hold 2>/dev/null; pkill -f llama-server 2>/dev/null; pkill -f llama-perplexity 2>/dev/null; }
source "$KC/safety.sh"; kc_safety_start "$OUT" || fail "safety start"
trap 'cleanup; kc_live_pack; pkill -TERM -P "$KC_LIVE_PID,$KC_WATCH_PID" 2>/dev/null; kill $KC_LIVE_PID $KC_WATCH_PID 2>/dev/null; { cat "$KC_OUT.live.sha" 2>/dev/null || echo none; } > "$KC_OUT.done"' EXIT

step tools
command -v cmake >/dev/null && command -v git >/dev/null && command -v ninja >/dev/null ||
  { apt-get update -qq && apt-get install -y -qq cmake git build-essential ninja-build >"$OUT/apt.log" 2>&1; } || fail "tools (apt)"
command -v nvcc >/dev/null || fail "no nvcc"
pip install -q huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || pip install -q --break-system-packages huggingface_hub hf_transfer >>"$OUT/pip.log" 2>&1 || fail pip
nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1
ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. '); say "card: $(sed -n 2p "$OUT/gpu.txt")"
free -g | sed -n 2p | sed 's/^/ram: /' >> "$S"; df -h /workspace | tail -1 | sed 's/^/disk: /' >> "$S"

step "Bob $BOB_SHA + Lamplight $LL_SHA"
for x in bob:MouseWurX/Bob:$BOB_SHA ll:MouseWurX/lamplight:$LL_SHA; do d=$W/${x%%:*}; r=${x#*:}; r=${r%%:*}; sha=${x##*:}
  [ "$(git -C "$d" rev-parse HEAD 2>/dev/null)" = "$sha" ] && continue
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin "https://github.com/$r.git" &&
    git -C "$d" fetch -q --depth 1 origin "$sha" && git -C "$d" checkout -q FETCH_HEAD || fail "fetch $r"
done
LL=$W/ll; B=$LL/build/bin
( cmake -S "$LL" -B "$LL/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" > "$OUT/cmake.log" 2>&1 &&
  cmake --build "$LL/build" -j "$JOBS" --target llama-server llama-perplexity > "$OUT/build.log" 2>&1
  echo $? > "$W/build.rc" ) & BUILD=$!
nvcc -O2 -o "$W/vram-hold" "$HERE/vram-hold.cu" > "$OUT/hold-build.log" 2>&1 || fail "vram-hold build"

step "downloads (each file checked against the repo's sha256)"
export HF_HUB_ENABLE_HF_TRANSFER=1; F=$HERE/gsq_fetch.py
kc_download "$W/wiki" python3 "$F" wiki "$W/wiki" > "$OUT/dl-wiki.txt" 2>&1 || fail wiki
kc_download "$W/gsq" python3 "$F" files "$GSQ_REPO" "$W/gsq" "Qwen4-35B-A3B-GSQ-RCO-$GSQ_QUANT-00001-of-00002.gguf" "$GSQ_TABLE" > "$OUT/dl-gsq.txt" 2>&1 || fail "GSQ download"
kc_download "$W/def" python3 "$F" match "$DEF_REPO" "$DEF_DIR/" "$W/def" > "$OUT/dl-def.txt" 2>&1 || fail "default download"
# IST's per-tensor plan for this file, for the Lab spec (small text; not needed by the run)
python3 -c "
import sys; from huggingface_hub import HfApi, hf_hub_download
r, q, d = sys.argv[1:4]
for f in HfApi().list_repo_files(r):
    if f.startswith('tensor-allocation/') and (q in f or f.endswith('.md')): print(hf_hub_download(r, f, local_dir=d))  # kc-small-download
" "$GSQ_REPO" "$GSQ_QUANT" "$OUT/ist" > "$OUT/dl-ist-alloc.txt" 2>&1 || say "note: IST's tensor allocation file not fetched"
kc_download "$W/ref" python3 "$F" match "$DEF_REPO" "$REF_DIR/" "$W/ref" > "$OUT/dl-ref.txt" 2>&1 || fail "reference download"
cat "$W"/*/*.rev > "$OUT/revisions.txt" 2>/dev/null; grep -h "revision\|sha256" "$OUT"/dl-*.txt >> "$S"
DEF1=$(ls "$W"/def/"$DEF_DIR"/*-00001-of-*.gguf | head -1); DEF2=$(ls "$W"/def/"$DEF_DIR"/*-00002-of-*.gguf | head -1)
REF1=$(ls "$W"/ref/"$REF_DIR"/*-00001-of-*.gguf 2>/dev/null | head -1); [ -n "$REF1" ] || REF1=$(ls "$W"/ref/"$REF_DIR"/*.gguf | head -1)
GSQ1=$W/gsq/Qwen4-35B-A3B-GSQ-RCO-$GSQ_QUANT-00001-of-00002.gguf; GTAB=$W/gsq/$GSQ_TABLE
for f in "$DEF1" "$DEF2" "$REF1" "$GSQ1" "$GTAB"; do [ -s "$f" ] || fail "missing $f"; done
# arms: name | -m file | extra args. DEF loads its part 2 by itself (same name, -00002-of-00002).
arm_args() { case $1 in DEF) echo "-m $DEF1";; GSQ) echo "-m $GSQ1 --ple $GTAB";; GSQT) echo "-m $GSQ1 --ple $DEF2";; REF) echo "-m $REF1";; esac; }
for a in DEF GSQ; do say "size $a: $(du -cbL $(arm_args $a | tr ' ' '\n' | grep '^/') | tail -1 | cut -f1) bytes on disk (weights + table)"; done
wait $BUILD; [ "$(cat "$W/build.rc")" = 0 ] || { tail -20 "$OUT/build.log"; fail build; }
kc_job_saved "$OUT" setup

step "quality: KLD vs $REF_DIR on wikitext-2 test, ctx 2048, $KLD_CHUNKS chunks"
head -c 4000000 "$W/wiki/wiki.test.raw" > "$W/wiki-test.txt"
PPL="-c 2048 --chunks $KLD_CHUNKS -fa on --fit on"
"$B/llama-perplexity" $(arm_args REF) -f "$W/wiki-test.txt" $PPL --kl-divergence-base "$W/ref.kld" > "$OUT/kld-REF.log" 2>&1 || fail "reference logits"
say "REF $REF_DIR: $(grep -hE 'Final estimate' "$OUT/kld-REF.log" | tail -1)"
for a in DEF GSQ GSQT; do
  "$B/llama-perplexity" $(arm_args $a) -f "$W/wiki-test.txt" $PPL --kl-divergence-base "$W/ref.kld" --kl-divergence > "$OUT/kld-$a.log" 2>&1 ||
    { say "$a: KLD run FAILED (tail in kld-$a.log)"; [ $a = GSQT ] && continue; fail "KLD $a"; }
  say "$a vs $REF_DIR: $(grep -hE 'Mean +PPL\(Q\)|Mean +KLD:|Median +KLD:|99.0% +KLD:|Same top p:' "$OUT/kld-$a.log" | tr -s ' ' | tr '\n' ' ')"
  kc_job_saved "$OUT" "kld-$a"
done
rm -f "$W/ref.kld"

step "speed: llama-server, the app's flags, full card and held to $HOLD_MIB MiB free"
python3 -I -c "import sys; t=open(sys.argv[1], encoding='utf-8').read(); open(sys.argv[2],'w').write(t[200000:228000])" "$W/wiki/wiki.test.raw" "$W/long.txt"
PORT=8090; C="-fa on --jinja -ctk q8_0 -ctv q8_0 -np 1 -c 32768 --fit on --no-mmproj"
serve() { # tag args...
  local tag=$1; shift; pkill -f llama-server 2>/dev/null; sleep 2
  "$B/llama-server" --port $PORT "$@" > "$OUT/srv-$tag.log" 2>&1 &
  for i in $(seq 1 900); do
    curl -s localhost:$PORT/health 2>/dev/null | grep -q '"ok"' && { echo "$tag up after ${i}s" >> "$OUT/steps.log"; return 0; }
    pgrep -f "bin/llama-server" > /dev/null || { say "$tag: server DIED while loading: $(grep -iE 'error|fail|abort' "$OUT/srv-$tag.log" | tail -3 | tr '\n' ' ')"; return 1; }
    sleep 1
  done; say "$tag: no health after 900 s (setup check)"; return 1
}
ask() { python3 -I "$HERE/gsq_ask.py" $PORT "$1" "$W/long.txt" "$OUT" >> "$OUT/asks.jsonl" 2>> "$OUT/asks.err" || say "$1: asks FAILED (asks.err)"; }
for mode in full hold16; do
  if [ $mode = hold16 ]; then "$W/vram-hold" "$HOLD_MIB" > "$OUT/hold.txt" 2>&1 & sleep 20; say "hold: $(cat "$OUT/hold.txt")"; fi
  for a in DEF GSQ GSQT; do
    [ $a = GSQT ] && [ $mode = full ] && continue   # side arm: the owner's card only
    serve "$mode-$a-plain" $(arm_args $a) $C && ask "$mode-$a-plain"
    grep -hE "offloaded|CUDA0 model buffer|CPU_Mapped model buffer|fit" "$OUT/srv-$mode-$a-plain.log" | head -6 | sed "s/^/place $mode-$a: /" >> "$S"
    for n in 1 2 3; do
      [ $a = GSQT ] && continue
      serve "$mode-$a-mtp$n" $(arm_args $a) $C --spec-type draft-mtp --spec-draft-n-max $n && ask "$mode-$a-mtp$n"
    done
    kc_job_saved "$OUT" "speed-$mode-$a"
  done
  pkill -f llama-server 2>/dev/null
  [ $mode = hold16 ] && pkill -f vram-hold
done
python3 -I "$HERE/gsq_report.py" "$OUT" >> "$S" 2>&1 || say "report FAILED"
kc_job_saved "$OUT" report
say "GSQ DONE"
