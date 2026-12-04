#!/usr/bin/env bash
# Bobert, Riker and Bill from stock Qwen 4 35B-A3B (Dec 4 2026; Squeak: "go train the bf16 for our cuts", "bobert riker and
# bill shouldnt be uncensored"). Run by the kit's qwen4-bobs-pod.sh, which sources kit-common/safety.sh and starts the
# live mirror of $OUT first. Every step leaves a .ok mark in $W, so a restart on the same pod goes on where it stopped.
#   1 setup (pinned) + Lamplight build in the background   2 lesson check with Qwen 4's own template (no weights yet)
#   3 base download   4 LoRA (attention, linear attention, shared expert; experts and router frozen), stops at TRAIN_USD
#   5 merge + REAP read + keep lists (208 and 144 of 256, as the Qwen 3.6 Riker and Bill)   6 BF16 GGUF (Lamplight converter)
#   7 imatrix: Unsloth's when it covers our file, else one from the train lessons   8 per brain: cut, Q4_K_M + Q3_K_M,
#   publish gate (size within 10% of the prediction, loads, two right answers), then PUBLIC upload with the card.
# Needs: HF_TOKEN (write), LESSONS (train-third.jsonl), RATE_USD_H, CAP_USD. Disk >= 450 GB on /workspace. One H200.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
: "${OUT:?}" "${W:?}" "${LESSONS:?}" "${HF_TOKEN:?}" "${KC:?the kit sets KC}"
source "$KC/safety.sh"   # for kc_job_saved; the kit's launcher has already run kc_safety_start on $OUT
RATE_USD_H=${RATE_USD_H:-5.29}
TRAIN_USD=${TRAIN_USD:-8}
LESSONS_SHA=${LESSONS_SHA:-31a596397c91}
BASE_REPO=${BASE_REPO:-Qwen/Qwen4-35B-A3B}
IMAT_REPO=${IMAT_REPO:-unsloth/Qwen4-35B-A3B-GGUF}
LL_SHA=${LL_SHA:-8465b72d3e42896f3de3e13d0ff3b6f288774307}   # Lamplight lamplight-next: 0276 qwen4-convert + 0281 upstream qwen4
HF_USER=${HF_USER:-MouseWurX}
QUANTS=${QUANTS:-Q4_K_M Q3_K_M}
KEEP_RIKER=${KEEP_RIKER:-208}; KEEP_BILL=${KEEP_BILL:-144}
WHO=${WHO:-bobert riker bill}
T0=$(date +%s)
mkdir -p "$W" "$OUT"
log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$OUT/steps.log"; }
spent() { python3 -c "print(round(($(date +%s)-$T0)/3600*$RATE_USD_H,2))"; }
# a long step writes a line to $OUT/beat.log every 5 min while its own process lives, so the stall watchdog only fires
# when the work itself is stuck or gone
beat() { "$@" & local p=$!; while kill -0 $p 2>/dev/null; do sleep 300; kill -0 $p 2>/dev/null && echo "$(date -u +%FT%TZ) $1 running, \$$(spent)" >> "$OUT/beat.log"; done; wait $p; }
die() { log "STOPPED: $*"; echo "$*" > "$OUT/FAILED.txt"; exit 1; }

# 0. guards
[ -f "$LESSONS" ] || die "lessons file $LESSONS not found"
got=$(sha256sum "$LESSONS" | cut -c1-12)
[ "$got" = "$LESSONS_SHA" ] || die "lessons sha $got is not the train third ($LESSONS_SHA); never the heal two thirds or the Nov 8-14 sets"
[ "$(df -BG --output=avail /workspace | tail -1 | tr -dc 0-9)" -ge 400 ] || log "WARNING: under 400 GB free on /workspace"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | tee -a "$OUT/steps.log"
log "start: lessons $got, rate \$$RATE_USD_H/h, train stop \$$TRAIN_USD, cap \$${CAP_USD:-?}"

# 1. setup (torch stays the image's), Lamplight converter and tools
if [ ! -f "$W/setup.ok" ]; then
  log "setup"
  # Dec 4 (pod 2): the image's Triton 3.3 crashes compiling FLA's gated-delta-rule kernel on Hopper; newer torch +
  # torchvision + triton from the cu128 index first (torchvision with it, or transformers' import fails on torchvision::nms)
  pip install -q -U torch torchvision triton --index-url https://download.pytorch.org/whl/cu128 >> "$OUT/pip.log" 2>&1 || log "torch upgrade failed; keeping the image's"
  TV=$(python -c "import torch;print(torch.__version__.split('+')[0])"); echo "torch==$TV" > "$W/c.txt"
  pip install -q -c "$W/c.txt" "transformers[kernels]==5.26.0" "huggingface-hub>=2.4,<3" hf_transfer "accelerate~=1.15" safetensors \
    flash-linear-attention fla-core tiktoken sentencepiece blobfile protobuf numpy "jinja2>=3.1.6" >> "$OUT/pip.log" 2>&1 || die "pip failed (pip.log)"
  [ -d "$W/ll/.git" ] || { git clone -q --filter=blob:none https://github.com/mousewurx/lamplight "$W/ll" || die "lamplight clone failed"; }
  git -C "$W/ll" checkout -q "$LL_SHA" || die "lamplight $LL_SHA checkout failed"
  pip install -q -c "$W/c.txt" -e "$W/ll/gguf-py" >> "$OUT/pip.log" 2>&1 || die "gguf-py install failed"
  python -c "import transformers,torch,gguf;from transformers import Qwen4MoeForConditionalGeneration;print('versions',transformers.__version__,torch.__version__)" | tee -a "$OUT/steps.log"
  [ "${PIPESTATUS[0]}" = 0 ] || die "imports failed"
  pip freeze > "$OUT/pip-freeze.txt"; touch "$W/setup.ok"
fi
if [ ! -x "$W/ll/build/bin/llama-quantize" ] || [ ! -x "$W/ll/build/bin/llama-server" ] || [ ! -x "$W/ll/build/bin/llama-imatrix" ]; then
  ( cd "$W/ll" && cmake -S . -B build -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=90 -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF \
      -DCMAKE_BUILD_TYPE=Release > "$OUT/build.log" 2>&1 &&
    cmake --build build -j "$(nproc)" --target llama-quantize llama-server llama-imatrix >> "$OUT/build.log" 2>&1 ) & BUILD_PID=$!
else BUILD_PID=""; fi
kc_job_saved "$OUT" setup

# 2. lesson check with the real tokenizer and template (config and tokenizer files only: minutes, not the 70 GB)
export HF_HUB_ENABLE_HF_TRANSFER=1 PYTORCH_CUDA_ALLOC_CONF=${PYTORCH_CUDA_ALLOC_CONF:-expandable_segments:True}
if [ ! -f "$W/check.ok" ]; then
  hf download "$BASE_REPO" --local-dir "$W/base" --exclude "*.safetensors" >> "$OUT/download.log" 2>&1 || die "tokenizer download failed"
  python "$HERE/q4_bob.py" check --base "$W/base" --lessons "$LESSONS" --out "$OUT" 2>&1 | tee -a "$OUT/steps.log"
  [ "${PIPESTATUS[0]}" = 0 ] || die "lesson check failed (lessons-check.json, mask-sample.txt)"
  touch "$W/check.ok"
fi
kc_job_saved "$OUT" lesson-check

# 3. base weights (commit recorded)
if [ ! -f "$W/download.ok" ]; then
  log "download $BASE_REPO"
  beat hf download "$BASE_REPO" --local-dir "$W/base" >> "$OUT/download.log" 2>&1 || die "download failed"
  python -c "from huggingface_hub import HfApi;print(HfApi().model_info('$BASE_REPO').sha)" > "$OUT/base-commit.txt"
  touch "$W/download.ok"
fi
log "base $(cat "$OUT/base-commit.txt") $(du -sh "$W/base" | cut -f1), spent \$$(spent)"; kc_job_saved "$OUT" download

# 4. short LoRA round, stopped by time at TRAIN_USD
TRAIN_H=$(python3 -c "print(round($TRAIN_USD/$RATE_USD_H,2))")
if [ ! -f "$OUT/adapter.pt" ]; then
  log "train (stops at ${TRAIN_H} h of training)"
  beat python "$HERE/q4_bob.py" train --base "$W/base" --lessons "$LESSONS" --out "$OUT" --hours "$TRAIN_H" --spent-min "${TRAIN_SPENT_MIN:-0}" >> "$OUT/train.log" 2>&1
  [ -f "$OUT/adapter.pt" ] || { tail -20 "$OUT/train.log" | tee -a "$OUT/steps.log"; die "training made no adapter (train.log)"; }
fi
grep -a "saved\|time budget" "$OUT/train.log" | tail -2 | tee -a "$OUT/steps.log"; log "spent \$$(spent)"; kc_job_saved "$OUT" train

# 5. merge into the base checkpoint, REAP read, keep lists
if [ ! -f "$W/merge.ok" ]; then
  log "merge + REAP read"
  beat python "$HERE/q4_bob.py" merge --base "$W/base" --lessons "$LESSONS" --out "$OUT" --save "$W/bobert-hf" --keeps "$KEEP_RIKER,$KEEP_BILL" >> "$OUT/merge.log" 2>&1 \
    || { tail -20 "$OUT/merge.log" | tee -a "$OUT/steps.log"; die "merge failed (merge.log)"; }
  if grep -q '"save_pretrained"' "$OUT/merge-report.json"; then
    python "$HERE/graft_mtp.py" "$W/base" "$W/bobert-hf" 2>&1 | tee -a "$OUT/steps.log"; [ "${PIPESTATUS[0]}" = 0 ] || die "graft failed"
  fi
  touch "$W/merge.ok"
fi
grep -a "keep-\|merged" "$OUT/merge.log" | tail -3 | tee -a "$OUT/steps.log"; log "spent \$$(spent)"; kc_job_saved "$OUT" merge

# 6. BF16 GGUF of Bobert (n-gram table and MTP layer inside)
mkdir -p "$W/gguf"; BF="$W/gguf/bobert-BF16.gguf"
if [ ! -f "$W/convert.ok" ]; then
  log "convert BF16"
  beat python "$W/ll/convert_hf_to_gguf.py" "$W/bobert-hf" --outtype bf16 --outfile "$BF" >> "$OUT/convert.log" 2>&1 || { tail -20 "$OUT/convert.log" | tee -a "$OUT/steps.log"; die "convert failed"; }
  python "$HERE/check_gguf.py" "$BF" | tee -a "$OUT/steps.log"; [ "${PIPESTATUS[0]}" = 0 ] || die "BF16 GGUF header wrong"
  touch "$W/convert.ok"
fi
NE=$(python -c "import gguf;r=gguf.GGUFReader('$BF');a=r.fields['general.architecture'].contents();print(int(r.fields[a+'.expert_count'].contents()))")
log "Bobert BF16 GGUF ready ($NE experts), spent \$$(spent)"; kc_job_saved "$OUT" convert
if [ -n "$BUILD_PID" ]; then log "waiting for the Lamplight build"; wait "$BUILD_PID"; fi
[ -x "$W/ll/build/bin/llama-quantize" ] || { tail -30 "$OUT/build.log" | tee -a "$OUT/steps.log"; die "Lamplight build failed (build.log)"; }
BIN=$W/ll/build/bin

# 7. imatrix: Unsloth's if it covers at least 90% of our weights, else our own from the train lessons
IM="$W/imatrix.gguf"
if [ ! -f "$W/imatrix.ok" ]; then
  f=$(python -c "from huggingface_hub import HfApi;fs=[s.rfilename for s in HfApi().model_info('$IMAT_REPO',files_metadata=False).siblings if 'imatrix' in s.rfilename.lower()];print(fs[0] if fs else '')")
  cov=0
  if [ -n "$f" ]; then
    hf download "$IMAT_REPO" "$f" --local-dir "$W/imat-dl" >> "$OUT/download.log" 2>&1 && cp "$W/imat-dl/$f" "$IM" &&
      cov=$(python "$HERE/check_gguf.py" "$BF" "$IM" | tee -a "$OUT/steps.log" | sed -n 's/^COVER \([0-9]*\)%.*/\1/p')
  fi
  if [ "${cov:-0}" -ge 90 ]; then echo "unsloth $IMAT_REPO/$f (covers $cov%)" > "$OUT/imatrix-source.txt"
  else
    log "Unsloth imatrix ${f:-not found} covers ${cov:-0}% of our tensor names: making our own from the train lessons"
    python "$HERE/q4_bob.py" calib --base "$W/base" --lessons "$LESSONS" --save "$W/calib.txt" 2>&1 | tee -a "$OUT/steps.log"
    beat "$BIN/llama-imatrix" -m "$BF" -f "$W/calib.txt" -ngl 99 -ot per_layer_token_embd=CPU -c 4096 --chunks 200 -o "$IM" >> "$OUT/imatrix.log" 2>&1 \
      || { tail -20 "$OUT/imatrix.log" | tee -a "$OUT/steps.log"; die "imatrix failed"; }
    echo "own: llama-imatrix on the train lessons, 200 chunks of 4096 (Unsloth's covered ${cov:-0}%)" > "$OUT/imatrix-source.txt"
  fi
  touch "$W/imatrix.ok"
fi
log "imatrix: $(cat "$OUT/imatrix-source.txt")"; kc_job_saved "$OUT" imatrix
rm -rf "$W/base"/*.safetensors   # the merged copy has every tensor; the base's are no longer needed

# publish gate: loads on the card, two right answers (thinking off). Prints PASS or the reason.
gate() {
  local f=$1 port=8090 a1 a2
  "$BIN/llama-server" -m "$f" -ngl 99 -ot per_layer_token_embd=CPU -c 8192 --port $port --jinja > "$OUT/gate-$(basename "$f").log" 2>&1 & local sp=$!
  local up=0; for i in $(seq 120); do curl -sf "localhost:$port/health" >/dev/null 2>&1 && { up=1; break; }; kill -0 $sp 2>/dev/null || break; sleep 5; done  # health wait
  if [ $up = 1 ]; then
    ask() { curl -s "localhost:$port/v1/chat/completions" -H 'content-type: application/json' -d "{\"messages\":[{\"role\":\"user\",\"content\":\"$1\"}],\"max_tokens\":400,\"temperature\":0,\"reasoning_effort\":\"off\",\"chat_template_kwargs\":{\"enable_thinking\":false}}" | python -c "import json,sys;m=json.load(sys.stdin)['choices'][0]['message'];print((m.get('content') or '')+' '+(m.get('reasoning_content') or ''))" 2>/dev/null; }
    a1=$(ask "What is the capital of France? Answer in one word."); a2=$(ask "Write a Python function add(a, b) that returns the sum. Code only.")
    printf '%s\n---\n%s\n' "$a1" "$a2" > "$OUT/gate-$(basename "$f").answers.txt"
  fi
  kill $sp 2>/dev/null; wait $sp 2>/dev/null
  [ $up = 1 ] || { echo "did not load"; return 1; }
  echo "$a1" | grep -qi paris || { echo "answer 1 wrong"; return 1; }
  echo "$a2" | grep -q "def add" || { echo "answer 2 wrong"; return 1; }
  echo PASS
}
up_file() { python - "$@" <<'PY'
import sys, os, time
from huggingface_hub import HfApi
repo, *files = sys.argv[1:]; api = HfApi()
api.create_repo(repo, private=False, exist_ok=True)
for f in files:
    for t in range(4):
        try: api.upload_file(path_or_fileobj=f, path_in_repo=os.path.basename(f), repo_id=repo); print("uploaded", os.path.basename(f), "->", repo); break
        except Exception as e: print("upload try", t + 1, "failed:", str(e)[:200]); time.sleep(60 * (t + 1))
    else: sys.exit(1)
PY
}

# 8. the three brains
LIC=$(python -c "import re;t=open('$W/bobert-hf/README.md',encoding='utf-8').read() if __import__('os').path.exists('$W/bobert-hf/README.md') else '';m=re.search(r'^license:\s*(\S+)',t,re.M);print(m.group(1) if m else 'apache-2.0')")
for who in $WHO; do
  case $who in bobert) K=$NE; NICK=Bobert;; riker) K=$KEEP_RIKER; NICK=Riker;; bill) K=$KEEP_BILL; NICK=Bill;; esac
  # done per quant set: a second launch with other QUANTS (Dec 4: Squeak's "good IQ quants", IQ4_XS IQ3_M) makes those
  # too, re-cutting from Bobert's BF16 when the first launch already cleaned the cut file away
  QS=$(echo $QUANTS | tr ' ' _); D="$W/out-$who"; mkdir -p "$D"; [ -f "$W/$who-$QS.done" ] && continue
  [ "$QS" = "Q4_K_M_Q3_K_M" ] && [ -f "$W/$who.done" ] && continue
  if [ "$who" = bobert ]; then SRC=$BF; IMW=$IM; echo '{"bytes_before":0,"bytes_after":0,"removed_main_params":0}' > "$D/cut-report.json"
  else
    SRC="$W/gguf/$who-BF16.gguf"; IMW="$W/imatrix-$who.gguf"
    if [ ! -f "$W/$who-cut.ok" ] || [ ! -f "$SRC" ] || [ ! -f "$IMW" ]; then
      log "$NICK: cut to $K of $NE experts"
      beat python "$HERE/gguf_cut_experts.py" --src "$BF" --keep-file "$OUT/keep-$K.json" --dst "$SRC" --report "$D/cut-report.json" >> "$OUT/cut-$who.log" 2>&1 || die "$who cut failed"
      python "$HERE/imatrix_cut.py" --src "$IM" --keep-file "$OUT/keep-$K.json" --dst "$IMW" --experts "$NE" 2>&1 | tee -a "$OUT/steps.log"; [ "${PIPESTATUS[0]}" = 0 ] || die "$who imatrix cut failed"
      cp "$OUT/keep-$K.json" "$D/"; touch "$W/$who-cut.ok"
    fi
  fi
  N=$(python "$HERE/q4_bob.py" name --removed "$(python -c "import json;print(json.load(open('$D/cut-report.json'))['removed_main_params'])")")
  NAME="${N}Bob"; REPO="$HF_USER/${NAME}-${NICK}-Qwen4-GGUF"
  log "$NICK = $NAME, repo $REPO"; echo "$REPO" > "$OUT/repo-$who.txt"
  [ "$who" = bobert ] && echo "$NAME-$NICK" > "$W/bobert.name"
  [ "$who" = bobert ] || [ -f "$W/bobert.name" ] || die "Bobert comes first (his quants give the cuts their size predictions)"
  ok=1
  for q in $QUANTS; do
    F="$D/${NAME}-${NICK}-Qwen4-$q.gguf"
    [ -f "$W/$who-$q.up" ] && continue
    [ -f "$F" ] || { beat "$BIN/llama-quantize" --imatrix "$IMW" "$SRC" "$F" "$q" >> "$OUT/quant-$who-$q.log" 2>&1 || { log "$who $q quantize failed"; ok=0; continue; }; }
    gb=$(python -c "import os;print(round(os.path.getsize('$F')/1e9,2))")
    if [ "$who" = bobert ]; then
      pred=$(python -c "
from huggingface_hub import HfApi
s=[x.size for x in HfApi().model_info('$IMAT_REPO',files_metadata=True).siblings if '$q' in x.rfilename and 'UD-' not in x.rfilename and x.rfilename.endswith('.gguf')]
print(round(sum(s)/1e9,2) if s else 0)" 2>/dev/null || echo 0)
    else pred=$(python "$HERE/predict.py" "$BF" "$W/out-bobert/$(cat "$W/bobert.name")-Qwen4-$q.gguf" "$D/cut-report.json" 2>/dev/null || echo 0); fi
    tol=$([ "$who" = bobert ] && echo 0.20 || echo 0.10)   # Bobert is checked against Unsloth's own recipe, so a wider band
    sz=$(python -c "p=float('${pred:-0}');g=$gb;print('ok' if p<=0 or abs(g-p)/p<=$tol else 'off')")
    log "$NICK $q: $gb GB (predicted ${pred:-?} GB) size $sz"
    [ "$sz" = ok ] || { log "GATE FAILED $NICK $q: size $gb GB vs predicted $pred GB; not uploaded"; ok=0; continue; }
    g=$(gate "$F"); log "$NICK $q gate: $g"
    [ "$g" = PASS ] || { log "GATE FAILED $NICK $q: $g; not uploaded"; ok=0; continue; }
    ( cd "$D" && sha256sum "$(basename "$F")" >> "$OUT/sha256-$who.txt" )
    beat up_file "$REPO" "$F" >> "$OUT/upload.log" 2>&1 && touch "$W/$who-$q.up" || { log "UPLOAD FAILED $NICK $q (kept on the pod)"; echo "$F" >> "$OUT/HOLD.txt"; ok=0; continue; }
    log "uploaded $NICK $q, spent \$$(spent)"; kc_job_saved "$OUT" "$who-$q"
  done
  python "$HERE/write_card.py" --who "$who" --n "$N" --kept "$K" --of "$NE" --base "$BASE_REPO" --license "$LIC" --files "$D" \
    --train "$OUT/train-report.json" --out "$D/README.md" --commit "${BOB_SHA:-}" | tee -a "$OUT/steps.log"
  cp "$D/README.md" "$OUT/README-$who.md"
  extra=("$D/README.md" "$OUT/train-report.json" "$OUT/imatrix-source.txt" "$OUT/sha256-$who.txt")
  [ "$who" = bobert ] && extra+=("$OUT/adapter.pt" "$OUT/reap-counts.json" "$OUT/keep-$KEEP_RIKER.json" "$OUT/keep-$KEEP_BILL.json") || extra+=("$D/keep-$K.json" "$D/cut-report.json")
  ls "$W/$who"-*.up >/dev/null 2>&1 && { up_file "$REPO" "${extra[@]}" >> "$OUT/upload.log" 2>&1 || log "card upload $NICK failed"; }
  [ $ok = 1 ] && { touch "$W/$who-$QS.done"; [ "$who" != bobert ] && rm -f "$SRC" "$IMW"; }
  kc_job_saved "$OUT" "$who"
done
if [ -s "$OUT/HOLD.txt" ]; then log "DONE WITH FILES ON HOLD (HOLD.txt): do not delete the pod before they are uploaded"
elif ls "$OUT"/FAILED.txt >/dev/null 2>&1 || grep -q "GATE FAILED\|quantize failed" "$OUT/steps.log"; then log "DONE WITH FAILURES (see steps.log), spent \$$(spent)"
else log "ALL DONE, spent \$$(spent)"; fi
