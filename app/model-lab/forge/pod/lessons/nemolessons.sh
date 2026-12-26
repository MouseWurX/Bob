#!/usr/bin/env bash
# nemolessons.sh (Dec 23 2026): first batch of healing lessons for the NemoChonk specialist, on one A100 80 GB.
# The owner: "i want lessons where we need them the most, security, defensive security, cve, terminal, hard math, lean, puzzles, etc".
#  1. at the same time: Lamplight builds, NemoChonk (53.4 GB) downloads, Lean + Mathlib and the CVE packages' own environments are set up
#  2. every CVE job is proven again on this pod (its tests fail before the fix); every Lean statement must compile, or it is left out
#  3. NemoChonk answers, 48 at once, thinking low; misses get one more try on high; every answer is checked by code (Lean, the projects' own tests,
#     YARA, a Sigma matcher, known answers) and every attempt is saved the moment it ends (answers.jsonl), passed or not
# Code the model writes runs as a user of its own with no network (sandbox.py, nonet.c). Uploads nothing.
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); : "${OUT:?}" "${W:?}"; source "${KC:?}/safety.sh"
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"; SRV=; NP=${NP:-48}; PORT=8080; MOCK=${MOCK:-0}
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
stop_server() { [ -n "$SRV" ] && kill "$SRV" 2>/dev/null && wait "$SRV" 2>/dev/null; SRV=; }
fail() { say "NEMO LESSONS FAILED $1"; stop_server; exit 1; }
ENGINE_SHA=${ENGINE_SHA:-57d81b408243b808358ccfc7cb0db289322abdc4}; WRITE_SECS=${WRITE_SECS:-4500}; JOBS=$(kc_threads)
export HF_HUB_ENABLE_HF_TRANSFER=1 LLAMA_GUPPI=0 NONET=$W/bin/nonet JOBS_DIR=${JOBS_DIR:-/srv/nl-jobs} VENVS=${VENVS:-/srv/nl-venvs} CPU_SLOTS=$(( JOBS > 6 ? JOBS - 3 : JOBS ))
kc_plan setup=1080 checks=720 writing="$WRITE_SECS"; kc_plan_wrap report=60

step tools; kc_begin setup
if [ "$MOCK" != 1 ]; then
  { nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | tee "$OUT/gpu.txt" | tee -a "$S"; } || fail "no card"
  [ "$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1)" -ge 79000 ] || fail "the card is under 80 GB"
  [ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge 100 ] || fail "under 100 GB of free disk"
  command -v nvcc >/dev/null || fail "no nvcc (use a PyTorch CUDA devel image)"
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cmake git build-essential curl util-linux procps; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
fi
pip install -q uv "huggingface_hub==2.5.0" "hf_transfer==0.1.9" > "$OUT/pip.log" 2>&1 || fail "pip (pip.log)"
mkdir -p "$W/bin" "$JOBS_DIR" "$VENVS"; chmod 755 "$W/bin" "$JOBS_DIR" "$VENVS"; chmod 700 "$K"/data "$OUT"   # the model's code can't read the answers
gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
"$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
"$NONET" true || fail "nonet can't run commands on this pod"
setpriv --reuid 30001 --regid 30001 --clear-groups cat "$K/data/defend.jsonl" >/dev/null 2>&1 && fail "the model's user can read the answers"
setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" true || fail "the model's user can't run $NONET (is $W readable?)"
export UV_PYTHON_INSTALL_DIR=/opt/nl-python   # /root is closed to the model's user
uv python install 3.11 3.12 > "$OUT/uv.log" 2>&1 && uv venv -q --clear -p 3.12 "$W/py" >> "$OUT/uv.log" 2>&1 && uv pip install -q -p "$W/py" reasoning-gym==0.1.25 pyyaml yara-python sympy numpy >> "$OUT/uv.log" 2>&1 || fail "Python (uv.log)"

build() {
  local d=$W/ll; [ -f "$W/built" ] && return 0
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin https://github.com/MouseWurX/lamplight.git && git -C "$d" fetch -q --depth 1 origin "$ENGINE_SHA" && git -C "$d" checkout -q FETCH_HEAD || return 1
  cmake -S "$d" -B "$d/build" -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF \
    -DCMAKE_CUDA_ARCHITECTURES="$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. ')" > "$OUT/cmake.log" 2>&1 &&
    cmake --build "$d/build" -j "$JOBS" --target llama-server > "$OUT/build.log" 2>&1 && touch "$W/built"
}
brain() { [ -f "$W/got-brain" ] && return 0; mkdir -p "$W/models"; kc_download "$W/models" python3 "$K/fetch.py" "$W/models" >> "$OUT/download.log" 2>&1 && touch "$W/got-brain"; }
lean() {   # the same Lean and Mathlib as the Dec 8 trial (it took about 9 minutes)
  [ -f "$W/lean-path" ] && return 0
  export ELAN_HOME=$W/elan PATH=$W/elan/bin:$PATH; local L=$W/lean-check
  mkdir -p "$W/elan-dl"; [ -x "$W/elan/bin/elan" ] || { kc_download "$W/elan-dl" curl -sSfL --output "$W/elan-dl/elan.tar.gz" https://github.com/leanprover/elan/releases/latest/download/elan-x86_64-unknown-linux-gnu.tar.gz && tar -xzf "$W/elan-dl/elan.tar.gz" -C "$W/elan-dl" && "$W/elan-dl/elan-init" -y --no-modify-path --default-toolchain none; } || return 1
  rm -rf "$L"; cp -r "$K/lean-check" "$L"; cd "$L" || return 1
  elan toolchain install "$(cat lean-toolchain)" && elan default "$(cat lean-toolchain)" && lake update && kc_download "$L/.lake" lake exe cache get && lake build || return 1
  lake env printenv LEAN_PATH > "$W/lean-path.tmp" && elan which lean > "$W/lean-bin" && chmod -R a+rX "$W/elan" "$L" && mv "$W/lean-path.tmp" "$W/lean-path"
}
venvs() { python3 "$K/venvs.py" "$K/data/cve.jsonl" "$VENVS"; }
chmod 755 "$W"
if [ "$MOCK" = 1 ]; then venvs > "$OUT/venvs.log" 2>&1 & P4=$!; P1=; P2=; P3=
else build & P1=$!; brain & P2=$!; lean > "$OUT/lean-setup.log" 2>&1 & P3=$!; venvs > "$OUT/venvs.log" 2>&1 & P4=$!; fi
[ -z "$P3" ] || wait "$P3" || { tail -5 "$OUT/lean-setup.log" >> "$S"; say "LEAN IS NOT THERE: the other types go on without it (lean-setup.log)"; }
wait "$P4" || fail "the CVE environments (venvs.log)"; tail -1 "$OUT/venvs.log" | tee -a "$S"

step checks; kc_begin checks
NOLEAN=--no-lean; [ -f "$W/lean-path" ] && NOLEAN=
export LEAN_BIN=$(cat "$W/lean-bin" 2>/dev/null) LEAN_PATHS=$(cat "$W/lean-path" 2>/dev/null)
"$W/py/bin/python" -W ignore "$K/precheck.py" "$K/data" "$W/data" "$VENVS" > "$OUT/precheck.log" 2>&1 || { tail -5 "$OUT/precheck.log" >> "$S"; fail "the checks before the writing (precheck.log)"; }
grep '^kept' "$OUT/precheck.log" | tee -a "$S"
[ -z "$P1" ] || wait "$P1" || { tail -20 "$OUT/build.log" >> "$S"; fail "the Lamplight build"; }
[ -z "$P2" ] || wait "$P2" || { tail -5 "$OUT/download.log" >> "$S"; fail "the download"; }
kc_job_saved "$OUT" setup

step "NemoChonk's server"
serve() {
  if [ "$MOCK" = 1 ]; then python3 "$K/build/mock.py" "$PORT" "$MOCK_DATA" > "$OUT/server.log" 2>&1 & SRV=$!
  else "$W/ll/build/bin/llama-server" -m "$W/models/NemoChonk-Nano-95B-A7B-Preview-MXFP4.gguf" --host 127.0.0.1 --port $PORT --jinja -ngl 99 -fa on -np "$1" -c 589824 ${2:---no-kv-unified} --cache-ram 65536 -b 2048 -ub 1024 --chat-template-kwargs '{"reasoning_effort":"low"}' > "$OUT/server-$1${2:-}.log" 2>&1 & SRV=$!; fi
  local t0; t0=$(date +%s)
  until curl -sf "http://127.0.0.1:$PORT/health" >/dev/null; do kill -0 "$SRV" 2>/dev/null || return 1; [ $(( $(date +%s) - t0 )) -le 420 ] || { stop_server; return 1; }; sleep 3; done
}
# One chat memory shared by 48 chats made every token look past everybody's text: about 450 tokens a second at the start, 120 later (Dec 23). So each chat
# gets memory of its own, and grown-up chats pick the number of chats. 24 chats have 24,576 tokens each, 16 have 36,864, 32 have 18,432.
BEST=0; PICK=
for t in ${SPEED_TRY:-24: 16: 32:}; do
  n=${t%%:*}; f=${t#*:}; serve "$n" "$f" || { say "$n chats${f:+ $f}: the server did not start"; continue; }
  v=$(python3 "$K/speed.py" "http://127.0.0.1:$PORT" "$n" "$K/data/long-chats.jsonl" 2>> "$OUT/speed.log"); v=${v:-0}; [ "$v" -gt 0 ] && say "$n grown-up chats at once${f:+ $f}: $v tokens a second" || say "$n chats: THE TRIAL FAILED, this is not a speed: $(tail -1 "$OUT/speed.log")"; stop_server
  [ "$v" -le "$BEST" ] || { BEST=$v; PICK=$t; }
done
[ -n "$PICK" ] || { tail -15 "$OUT"/server*.log >> "$S"; fail "the server (server-*.log, speed.log)"; }
[ "$BEST" -ge "${MIN_TPS:-170}" ] || fail "TOO SLOW: at best $BEST tokens a second with grown-up chats, wanted ${MIN_TPS:-170}. Nothing written yet"
NP=${PICK%%:*}; serve "$NP" "${PICK#*:}" || fail "the server did not start again"
python3 "$K/smoke.py" "http://127.0.0.1:$PORT" "$NP" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the first answers"
kc_check_fit

step writing; kc_begin writing
STOP=$(( $(date +%s) + WRITE_SECS )); LATEST=$(( KC_CAP_AT - $(kc_reserve) - 60 )); [ "$STOP" -le "$LATEST" ] || STOP=$LATEST
say "writing: $(( (STOP - $(date +%s)) / 60 )) min at most, $NP chats at once"; T0=$(date +%s)
"$W/py/bin/python" -W ignore "$K/write.py" "$W/data" "$OUT" --url "http://127.0.0.1:$PORT" --stop-at "$STOP" --clients "$NP" --seed "${SEED:-7}" --min-rate "${MIN_RATE:-80}" --venvs "$VENVS" --mathlib "$W/lean-check/.lake/packages/mathlib" $NOLEAN > "$OUT/writing.log" 2>&1; rc=$?
SECS=$(( $(date +%s) - T0 )); stop_server; kc_job_saved "$OUT" writing
[ -s "$OUT/answers.jsonl" ] || { tail -8 "$OUT/writing.log" >> "$S"; fail "no answers (writing.log)"; }
kc_begin report; step report
python3 "$K/sum.py" "$OUT" "$SECS" "$KC_RATE" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the report"
grep -c FAULT "$OUT/writing.log" | sed 's/$/ faults (writing.log)/' | tee -a "$S"
kc_end; [ $rc = 0 ] || fail "the writer stopped early (writing.log); what it finished is saved"
say "NEMO LESSONS DONE: nothing uploaded. This pod can go"
