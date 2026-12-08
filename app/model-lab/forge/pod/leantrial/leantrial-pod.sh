#!/usr/bin/env bash
# Lean trial on a rented card (7 Dec 2026). The owner: "Get my Bob to try to do them, see how he does." npc ran out of RAM
# beside the Lean checker, so the trial moves to one A40 48 GB. Bob's brain (the uncensored Qwen 4 IQ4_XS, pinned in
# brain.txt with its sha256) is served by Lamplight release 49 (built here from its commit). It tries 70 held-out Lean
# problems (20 easy, 20 medium, 20 hard, 10 disprove; science/heldout-lean-trial.txt, never lessons), each checked by
# Lean + Mathlib (the formal-papers pin, v4.36.0), with up to 3 tries that get Lean's error back.
# Bob's Effort levels, as solo-effort.js runs them (the owner, 7 Dec: "planning low or medium, doing off"):
#   Minimus on every problem: thinking off for every call (reasoning_effort "off").
#   Medius only on Minimus's misses: the "Effort is Medium" line, one plan call at reasoning_effort "low", then "off" for
#   writing and fixing. It runs only if low is proven to think clearly less than Qwen 4's default (its maximum); else
#   it is skipped and the summary says so.
#
#   CAP_USD=5 bash leantrial-pod.sh             the run (results in $OUT, live-mirrored by kit-common/safety.sh)
#   PRELAUNCH=1 CAP_USD=5 bash leantrial-pod.sh  check the brain row, the cap and the safety rules; no work
#   MOCK=1 ... (dry runs only): no build, no download, no Lean; a stand-in brain answers with the reference proofs
# Pace checks (stop early instead of burning the cap; the times are setup limits, never job limits):
#   Lamplight build 30 min, Lean + Mathlib 30 min (npc: 9 min), the reference-proof check 40 min (70 Lean checks),
#   brain load 10 min, and generation at least MIN_TOK_S (20) tokens a second on the warm-up.
# The last line of summary.txt is "LEAN TRIAL DONE" or "LEAN TRIAL FAILED: <why>".
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
W=${W:-/workspace/lt}; OUT=${OUT:-/workspace/lt-out}; MOCK=${MOCK:-0}; BRAIN=${BRAIN:-$HERE/brain.txt}
LAMPLIGHT_REPO=https://github.com/MouseWurX/lamplight.git
LAMPLIGHT_SHA=${LAMPLIGHT_SHA:-e8a2bcb2aaff7a70689459e5a38382284db3d0ba}   # release lamplight-49b12359 (Qwen 4), 7 Dec
ROUNDS=${ROUNDS:-3}; MAX_TOKENS=${MAX_TOKENS:-6000}; MIN_TOK_S=${MIN_TOK_S:-20}
PORT=${PORT:-8080}; JOBS=${JOBS:-$(nproc)}; SRV=""
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : >> "$S"
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
stop_server() { [ -n "$SRV" ] && { pkill -TERM -P "$SRV" 2>/dev/null; kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }; SRV=""; }
fail() { say "LEAN TRIAL FAILED: $1"; stop_server; exit 1; }
KC=${KC:-$HERE/kit-common}; [ -f "$KC/harness.sh" ] || KC=$(cd "$HERE/../../../kit-common" 2>/dev/null && pwd)
[ -f "$KC/safety.sh" ] || { echo "LEAN TRIAL FAILED: no kit-common next to the pod script"; exit 1; }
SCI=${SCI:-$HERE/science}; [ -f "$SCI/lean_trial.py" ] || SCI=$(cd "$HERE/../../../science" 2>/dev/null && pwd)
[ -f "$SCI/lean_trial.py" ] || { echo "LEAN TRIAL FAILED: no science scripts next to the pod script"; exit 1; }
export KC; . "$KC/harness.sh"
row_settings() { echo "minimus+medius off off eval lean-trial-70"; }
if [ "${PRELAUNCH:-0}" = 1 ]; then
  KC_POD_SCRIPT="$HERE/leantrial-pod.sh" kc_prelaunch "$BRAIN" "$HERE/intent.txt" "${CAP_USD:-}" || exit 1
  echo "Lamplight $LAMPLIGHT_SHA (release 49); Lean v4.36.0 + Mathlib fc4f59e; problems $(grep -c . "$SCI/lean-trial/sample.jsonl"); rounds $ROUNDS; max $MAX_TOKENS tokens a reply"
  echo "Minimus: reasoning_effort off. Medius on misses: plan low, doing off, only if low is proven shorter than the default."
  echo "PRELAUNCH OK"; exit 0
fi
. "$KC/safety.sh"
kc_safety_start "$OUT" || fail "safety start (CAP_USD must be set; no job or run time limits)"
trap 'stop_server; kc_live_pack; kill $KC_LIVE_PID $KC_WATCH_PID 2>/dev/null; cp -f "$KC_OUT.live.sha" "$KC_OUT.done" 2>/dev/null' EXIT
say "safety: cap \$$CAP_USD, live mirror every ${KC_LIVE_SECS:-90} s, quiet stop after ${KC_STALL_SECS:-900} s"
IFS='|' read -r B_NAME B_REPO B_REV B_FILE B_BYTES B_SHA B_FLAGS B_FAM B_NOTE <<< "$(grep -v '^\s*#' "$BRAIN" | grep -v '^\s*$' | head -1)"
for v in B_NAME B_REPO B_REV B_FILE B_BYTES B_SHA B_FLAGS B_FAM; do printf -v "$v" '%s' "$(echo ${!v})"; done
say "brain: $B_NAME = $B_REPO@${B_REV:0:12} $B_FILE (sha ${B_SHA:0:12})"
cp "$SCI/lean-trial/sample.jsonl" "$OUT/sample.jsonl"; cp "$SCI/heldout-lean-trial.txt" "$OUT/" 2>/dev/null

# ---------- tools ----------
step tools
if [ "$MOCK" != 1 ]; then
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cmake git build-essential curl python3 python3-pip util-linux; } >"$OUT/apt.log" 2>&1 || fail "apt (see apt.log)"
  pip install -q "huggingface_hub==2.5.0" "hf_transfer==0.1.9" >"$OUT/pip.log" 2>&1 || fail pip
fi

# ---------- Lamplight (pace: 30 min) ----------
step Lamplight
if [ "$MOCK" = 1 ]; then say "MOCK: no engine build"
elif [ ! -x "$W/lamplight/build/bin/llama-server" ]; then
  rm -rf "$W/lamplight"; git init -q "$W/lamplight" && git -C "$W/lamplight" remote add origin "$LAMPLIGHT_REPO" &&
    git -C "$W/lamplight" fetch -q --depth 1 origin "$LAMPLIGHT_SHA" && git -C "$W/lamplight" checkout -q FETCH_HEAD || fail "Lamplight fetch"
  [ "$(git -C "$W/lamplight" rev-parse HEAD)" = "$LAMPLIGHT_SHA" ] || fail "Lamplight is not $LAMPLIGHT_SHA"
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || ARCH=86
  t0=$(date +%s)
  cmake -S "$W/lamplight" -B "$W/lamplight/build" -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF >"$OUT/ll-cmake.log" 2>&1 &&
    timeout 1800 cmake --build "$W/lamplight/build" -j "$JOBS" --target llama-server >"$OUT/ll-build.log" 2>&1 || { tail -20 "$OUT/ll-build.log" >> "$S"; fail "Lamplight build failed or passed its 30-minute pace (see ll-build.log)"; }   # kc-setup-timeout
  say "Lamplight ${LAMPLIGHT_SHA:0:12} built in $(( ($(date +%s) - t0) / 60 )) min: $("$W/lamplight/build/bin/llama-server" --version 2>&1 | grep -i version | head -1)"
fi

# ---------- Lean + Mathlib (pace: 30 min; npc took 9) ----------
step Lean
LP=$W/lean-check
if [ "$MOCK" = 1 ]; then say "MOCK: no Lean; answers are saved but not checked"; unset LEAN_PROJECT
else
  export ELAN_HOME=$W/elan PATH="$W/elan/bin:$PATH"
  t0=$(date +%s)
  if [ ! -x "$W/elan/bin/elan" ]; then
    mkdir -p "$W/elan-dl"
    kc_download "$W/elan-dl" curl -sSfL --output "$W/elan-dl/elan.tar.gz" "https://github.com/leanprover/elan/releases/latest/download/elan-x86_64-unknown-linux-gnu.tar.gz" || fail "elan download"
    tar -xzf "$W/elan-dl/elan.tar.gz" -C "$W/elan-dl" && "$W/elan-dl/elan-init" -y --no-modify-path --default-toolchain none >"$OUT/lean-setup.log" 2>&1 || fail "elan install (see lean-setup.log)"
  fi
  rm -rf "$LP"; cp -r "$SCI/lean-check" "$LP"
  # elan-init ran with --default-toolchain none, and sandbox.py runs lake from outside the project: set the default
  # (rental run 1, 8 Dec: every check said "no default toolchain configured")
  ( cd "$LP" && elan toolchain install "$(cat lean-toolchain)" >>"$OUT/lean-setup.log" 2>&1 && elan default "$(cat lean-toolchain)" >>"$OUT/lean-setup.log" 2>&1 ) || fail "Lean toolchain (see lean-setup.log)"
  ( cd "$LP" && timeout 1800 lake update >>"$OUT/lean-setup.log" 2>&1 ) || fail "lake update (see lean-setup.log)"   # kc-setup-timeout
  ( cd "$LP" && kc_download "$LP/.lake" lake exe cache get >>"$OUT/lean-setup.log" 2>&1 ) || fail "Mathlib cache download (see lean-setup.log)"
  ( cd "$LP" && timeout 1800 lake build >>"$OUT/lean-setup.log" 2>&1 ) || fail "lake build (see lean-setup.log)"   # kc-setup-timeout
  m=$(( ($(date +%s) - t0) / 60 )); [ "$m" -le 30 ] || fail "Lean + Mathlib took $m min, over its 30-minute pace"
  export LEAN_PROJECT=$LP; say "Lean $(cd "$LP" && lean --version | head -1); Mathlib ready in $m min ($(du -sh "$LP" | cut -f1))"
fi

# ---------- reference proofs (pace: 40 min) ----------
step references
T=$OUT/trial; mkdir -p "$T"
if [ "$MOCK" = 1 ]; then python3 -c "import json,sys; [print(json.loads(l)['id']) for l in open(sys.argv[1]) if l.strip()]" "$SCI/lean-trial/sample.jsonl" > "$T/valid-ids.txt"
else
  t0=$(date +%s)
  timeout 2400 python3 -I "$SCI/lean_trial.py" --url http://127.0.0.1:1 --sample "$OUT/sample.jsonl" --out "$T" --validate "$SCI/lean-trial/refs.jsonl" > "$OUT/validate.log" 2>&1 || fail "reference-proof check failed or passed its 40-minute pace (see validate.log)"   # kc-setup-timeout
  say "references: $(tail -1 "$OUT/validate.log") in $(( ($(date +%s) - t0) / 60 )) min"
  [ "$(grep -c . "$T/valid-ids.txt")" -ge 50 ] || fail "fewer than 50 reference proofs pass: the Lean setup is wrong (see validate.log)"
fi
kc_job_saved "$OUT" "references"

# ---------- the brain ----------
step brain
if [ "$MOCK" = 1 ]; then
  python3 "$HERE/mock-brain.py" "$PORT" "$SCI/lean-trial/refs.jsonl" > "$OUT/server.log" 2>&1 & SRV=$!
else
  CARD_GB=$(( $(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -dc 0-9) / 1000 ))
  [ "$CARD_GB" -ge $(( B_BYTES / 1000000000 + 8 )) ] || fail "the brain needs a card with at least $(( B_BYTES / 1000000000 + 8 )) GB; this card has $CARD_GB GB"
  GG=$W/models/$B_FILE
  if [ ! -f "$GG.ok" ]; then
    mkdir -p "$W/models"
    HF_HUB_ENABLE_HF_TRANSFER=1 kc_download "$W/models" python3 -c "import sys; from huggingface_hub import hf_hub_download; print(hf_hub_download(sys.argv[1], sys.argv[3], revision=sys.argv[2], local_dir=sys.argv[4]))" "$B_REPO" "$B_REV" "$B_FILE" "$W/models" >>"$OUT/download.log" 2>&1 || fail "brain download (see download.log)"
    echo "$B_SHA  $GG" | sha256sum -c - >>"$OUT/download.log" 2>&1 || fail "brain sha256 does not match"
    touch "$GG.ok"
  fi
  { echo "$B_SHA  $B_FILE"; python3 -c "import sys; from huggingface_hub import HfApi; print('commit', HfApi().model_info(sys.argv[1], revision=sys.argv[2]).sha)" "$B_REPO" "$B_REV" 2>/dev/null || echo "commit unknown"; } > "$OUT/sha256.txt"
  say "brain file sha256 checked; card $CARD_GB GB"
  fl=$(echo " $B_FLAGS " | sed -E 's/ ENV:[^ ]+//g')
  # shellcheck disable=SC2086
  "$W/lamplight/build/bin/llama-server" -m "$GG" --host 127.0.0.1 --port $PORT --jinja --no-webui $fl > "$OUT/server.log" 2>&1 & SRV=$!
fi
t0=$(date +%s)
until curl -sf "http://127.0.0.1:$PORT/health" >/dev/null; do
  kill -0 "$SRV" 2>/dev/null || { tail -15 "$OUT/server.log" >> "$S"; fail "the brain server stopped while loading (see server.log)"; }
  [ $(( $(date +%s) - t0 )) -le 600 ] || fail "the brain took over its 10-minute pace to load"
  sleep 5
done
say "brain served in $(( $(date +%s) - t0 )) s ($B_FLAGS)"

# ---------- effort: off must not think (the run needs it); low is checked before Medius ----------
step effort
python3 -I "$HERE/effort_check.py" --url "http://127.0.0.1:$PORT" off > "$OUT/effort-off.log" 2>&1; rc=$?
cat "$OUT/effort-off.log" >> "$S"
[ "$rc" = 0 ] || fail "reasoning_effort off did not turn thinking off (see effort-off.log)"
# pace: the warm-up's generation speed (the off check's calls go through the server's timings)
TOKS=$(curl -s -X POST "http://127.0.0.1:$PORT/v1/chat/completions" -H 'Content-Type: application/json' -d '{"messages":[{"role":"user","content":"Write a short paragraph about prime numbers."}],"max_tokens":300,"reasoning_effort":"off"}' | python3 -c "import json,sys; print(int((json.load(sys.stdin).get('timings') or {}).get('predicted_per_second') or 0))" 2>/dev/null || echo 0)
say "generation: $TOKS tokens a second"
[ "${TOKS:-0}" -ge "$MIN_TOK_S" ] || fail "generation at $TOKS tokens a second is under the $MIN_TOK_S pace; stopping before the cap is spent"
kc_job_saved "$OUT" "effort-off"

# one problem per call, so every problem is saved as a job and the live mirror carries it home
run_level() {   # LEVEL OUTDIR IDS_FILE [PLAN_EFFORT]
  local lv=$1 od=$2 ids=$3 pe=${4:-low} id n=0
  mkdir -p "$od"; cp "$ids" "$od/valid-ids.txt"
  while read -r id; do
    [ -n "$id" ] || continue; n=$((n + 1))
    python3 -I "$SCI/lean_trial.py" --url "http://127.0.0.1:$PORT" --sample "$OUT/sample.jsonl" --out "$od" --level "$lv" \
      --plan-effort "$pe" --effort off --rounds "$ROUNDS" --max-tokens "$MAX_TOKENS" --only "$id" >> "$od/trial.out" 2>&1 || {
      curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || fail "the brain server was lost during $lv (see server.log)"
      say "$lv: problem $id ended with an error (see trial.out); going on"; }
    kc_job_saved "$OUT" "$lv-$id"
  done < "$ids"
}

step minimus
run_level minimus "$OUT/trial-minimus" "$T/valid-ids.txt"
cat "$OUT/trial-minimus/RESULT.md" >> "$S"
python3 -c "import json,sys; done={json.loads(l)['id'] for l in open(sys.argv[1]) if json.loads(l)['final']}; [print(i) for i in open(sys.argv[2]).read().split() if i not in done]" \
  "$OUT/trial-minimus/answers.jsonl" "$T/valid-ids.txt" > "$OUT/minimus-misses.txt"
say "Minimus missed $(grep -c . "$OUT/minimus-misses.txt") of $(grep -c . "$T/valid-ids.txt")"

step medius
PE=
for e in low medium; do
  python3 -I "$HERE/effort_check.py" --url "http://127.0.0.1:$PORT" plan "$e" > "$OUT/effort-$e.log" 2>&1; rc=$?
  cat "$OUT/effort-$e.log" >> "$S"; kc_job_saved "$OUT" "effort-$e"
  [ "$rc" = 0 ] && { PE=$e; break; }
done
if [ -z "$PE" ]; then say "Medius SKIPPED: neither low nor medium was proven to think clearly less than Qwen 4's default"
elif [ ! -s "$OUT/minimus-misses.txt" ]; then say "Medius not needed: Minimus solved everything"
else run_level medius "$OUT/trial-medius" "$OUT/minimus-misses.txt" "$PE"; cat "$OUT/trial-medius/RESULT.md" >> "$S"; fi
stop_server

python3 - "$OUT" <<'PY' | tee -a "$S"
import json, os, sys
from collections import Counter
out = sys.argv[1]
rd = lambda p: [json.loads(l) for l in open(p, encoding='utf-8')] if os.path.exists(p) else []
mi, me = rd(f'{out}/trial-minimus/answers.jsonl'), rd(f'{out}/trial-medius/answers.jsonl')
mm = {r['id']: r for r in mi}; md = {r['id']: r for r in me}
print('| Bucket | Problems | Minimus solved | Only Medius solved | Neither |'); print('|---|---|---|---|---|')
for b in ('easy', 'medium', 'hard', 'disprove'):
    ids = [i for i, r in mm.items() if r['bucket'] == b]
    a = sum(mm[i]['final'] for i in ids); m = sum(1 for i in ids if not mm[i]['final'] and md.get(i, {}).get('final'))
    print(f'| {b} | {len(ids)} | {a} | {m} | {len(ids) - a - m} |')
calls = rd(f'{out}/trial-minimus/calls.jsonl') + rd(f'{out}/trial-medius/calls.jsonl')
sp = sorted(c['gen_tok_s'] for c in calls if c.get('gen_tok_s'))
print(f'brain calls: {len(calls)}; generation median {sp[len(sp) // 2]:.0f} tokens a second' if sp else f'brain calls: {len(calls)}')
PY
say "LEAN TRIAL DONE"
