#!/usr/bin/env bash
# deeplessons.sh (Dec 23 2026): lessons written by DeepSeek V4.1 Flash 1214, with the same questions, tools and checkers as nemolessons.sh.
# The owner: "please also generate a large slew of lessons with 1214", "i want the lessons to be voluminous from this teacher".
#  1. at the same time: Lean + Mathlib, the CVE packages' environments, and the terminal tasks' own Linux images
#  2. every CVE job, Lean statement and terminal task is proven on this pod first; what can't be judged here is left out before a cent goes to DeepSeek
#  3. DeepSeek answers through keydoor.py on the laptop (the key, the spending cap, the cheap hours and a copy of every reply are there)
# Code the model writes runs as a user of its own with no network. A restart keeps finished answers and pays for nothing twice.
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); : "${OUT:?}" "${W:?}"; source "${KC:?}/safety.sh"
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"; MOCK=${MOCK:-0}; DOOR=${DOOR:-http://127.0.0.1:8099}; NC=${NC:-64}; SEED=${SEED:-7}
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
fail() { say "DEEP LESSONS FAILED $1"; exit 1; }
WRITE_SECS=${WRITE_SECS:-7200}; DOOR_WAIT=${DOOR_WAIT:-3600}; JOBS=$(kc_threads)
export NONET=$W/bin/nonet JOBS_DIR=${JOBS_DIR:-/srv/nl-jobs} VENVS=${VENVS:-/srv/nl-venvs} TERM_DIR=${TERM_DIR:-/srv/nl-term} CPU_SLOTS=$(( JOBS > 4 ? JOBS - 2 : JOBS ))
kc_plan setup="${SETUP_SECS:-1200}" checks="${CHECK_SECS:-900}" writing="$WRITE_SECS"; kc_plan_wrap report=60

step tools; kc_begin setup
if [ "$MOCK" != 1 ]; then
  [ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge 80 ] || fail "under 80 GB of free disk"
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git build-essential curl util-linux procps python3 python3-pip proot skopeo zstd; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
fi
command -v uv >/dev/null || pip install -q uv > "$OUT/pip.log" 2>&1 || pip install -q --break-system-packages uv >> "$OUT/pip.log" 2>&1 || fail "pip (pip.log)"
mkdir -p "$W/bin" "$JOBS_DIR" "$VENVS"; chmod 755 "$W/bin" "$JOBS_DIR" "$VENVS"; chmod 700 "$K"/data "$OUT"   # the model's code can't read the answers
gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
"$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
"$NONET" true || fail "nonet can't run commands on this pod"
setpriv --reuid 30001 --regid 30001 --clear-groups cat "$K/data/defend.jsonl" >/dev/null 2>&1 && fail "the model's user can read the answers"
setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" true || fail "the model's user can't run $NONET (is $W readable?)"
export UV_PYTHON_INSTALL_DIR=/opt/nl-python   # /root is closed to the model's user
uv python install 3.11 3.12 > "$OUT/uv.log" 2>&1 && uv venv -q --clear -p 3.12 "$W/py" >> "$OUT/uv.log" 2>&1 && uv pip install -q -p "$W/py" reasoning-gym==0.1.25 pyyaml yara-python sympy numpy >> "$OUT/uv.log" 2>&1 || fail "Python (uv.log)"

lean() {   # the same Lean and Mathlib as the Dec 8 trial (it took about 9 minutes)
  [ -f "$W/lean-path" ] && return 0
  export ELAN_HOME=$W/elan PATH=$W/elan/bin:$PATH; local L=$W/lean-check
  mkdir -p "$W/elan-dl"; [ -x "$W/elan/bin/elan" ] || { kc_download "$W/elan-dl" curl -sSfL --output "$W/elan-dl/elan.tar.gz" https://github.com/leanprover/elan/releases/latest/download/elan-x86_64-unknown-linux-gnu.tar.gz && tar -xzf "$W/elan-dl/elan.tar.gz" -C "$W/elan-dl" && "$W/elan-dl/elan-init" -y --no-modify-path --default-toolchain none; } || return 1
  rm -rf "$L"; cp -r "$K/lean-check" "$L"; cd "$L" || return 1
  elan toolchain install "$(cat lean-toolchain)" && elan default "$(cat lean-toolchain)" && lake update && kc_download "$L/.lake" lake exe cache get && lake build || return 1
  lake env printenv LEAN_PATH > "$W/lean-path.tmp" && elan which lean > "$W/lean-bin" && chmod -R a+rX "$W/elan" "$L" && mv "$W/lean-path.tmp" "$W/lean-path"
}
venvs() { python3 "$K/venvs.py" "$K/data/cve.jsonl" "$VENVS"; }
# some terminal tasks' checkers call pytest though their image has none: this copy goes into those images
uv pip install -q -p "$W/py" --target "$W/pt" --no-deps pytest==8.4.2 pluggy==1.6.0 iniconfig==2.1.0 packaging==25.0 pygments==2.19.2 tomli==2.0.1 exceptiongroup==1.3.0 typing_extensions==4.15.0 >> "$OUT/uv.log" 2>&1 || fail "pytest for the terminal tasks (uv.log)"
chmod -R a+rX "$W/pt"; export PYTEST_DIR=$W/pt IMAGES=$K/data/images.json IMAGE_MB=${IMAGE_MB:-0}
chmod 755 "$W"; mkdir -p "$TERM_DIR"; chmod 755 "$TERM_DIR"
venvs > "$OUT/venvs.log" 2>&1 & P1=$!; P2=
[ "$MOCK" = 1 ] || { lean > "$OUT/lean-setup.log" 2>&1 & P2=$!; }
{ [ -f "$W/term.jsonl" ] || CPU_SLOTS=$(( CPU_SLOTS > ${TERM_SLOTS:-8} ? ${TERM_SLOTS:-8} : CPU_SLOTS )) python3 "$K/term.py" prep "$K/data/tasks" "$K/data/term.jsonl" "$W/term.jsonl" > "$OUT/term-prep.log" 2>&1; } & P3=$!
[ -z "$P2" ] || wait "$P2" || { tail -5 "$OUT/lean-setup.log" >> "$S"; say "LEAN IS NOT THERE: the other types go on without it (lean-setup.log)"; }
wait "$P1" || fail "the CVE environments (venvs.log)"; tail -1 "$OUT/venvs.log" | tee -a "$S"

step checks; kc_begin checks
wait "$P3" || fail "the terminal tasks (term-prep.log)"; tail -1 "$OUT/term-prep.log" | tee -a "$S"; grep '^out' "$OUT/term-prep.log" | cut -c1-200 | head -5
NOLEAN=--no-lean; [ -f "$W/lean-path" ] && NOLEAN=
export LEAN_BIN=$(cat "$W/lean-bin" 2>/dev/null) LEAN_PATHS=$(cat "$W/lean-path" 2>/dev/null)
if [ ! -f "$W/checked" ]; then
  "$W/py/bin/python" -W ignore "$K/precheck.py" "$K/data" "$W/data" "$VENVS" > "$OUT/precheck.log" 2>&1 || { tail -5 "$OUT/precheck.log" >> "$S"; fail "the checks before the writing (precheck.log)"; }
  touch "$W/checked"
fi
cp "$W/term.jsonl" "$W/data/term.jsonl"; grep '^kept' "$OUT/precheck.log" | tee -a "$S"; kc_job_saved "$OUT" setup

step "waiting for the door on the laptop"; t0=$(date +%s)
until curl -sf "$DOOR/limits" > "$OUT/door.json"; do
  [ $(( $(date +%s) - t0 )) -le "$DOOR_WAIT" ] || fail "the door on the laptop never opened (is keydoor.py running, and the tunnel up?)"
  echo "waiting for the door, $(( ($(date +%s) - t0) / 60 )) min"; sleep 20
done
say "door: $(cat "$OUT/door.json")"; kc_check_fit

step writing; kc_begin writing
STOP=$(( $(date +%s) + WRITE_SECS )); LATEST=$(( KC_CAP_AT - $(kc_reserve) - 60 )); [ "$STOP" -le "$LATEST" ] || STOP=$LATEST
PEAK_IN=$(python3 -c "import json,sys; v = json.load(open(sys.argv[1])).get('peak_in_s'); print(10**9 if v is None else v)" "$OUT/door.json")   # the pod costs money while it waits, so it ends just before the double-price hours; run it again after them to carry on
[ "$PEAK_IN" -le 720 ] && fail "it is double-price time (or within 12 minutes of it): start again after it"
[ "$STOP" -le $(( $(date +%s) + PEAK_IN - 600 )) ] || { STOP=$(( $(date +%s) + PEAK_IN - 600 )); say "it ends before the double-price hours"; }
say "writing: $(( (STOP - $(date +%s)) / 60 )) min at most, $NC chats at once"; T0=$(date +%s)
"$W/py/bin/python" -W ignore "$K/write.py" "$W/data" "$OUT" --url "$DOOR" --door --writer "DeepSeek-V4.1-Flash-1214 (API, deepseek-flash)" --stop-at "$STOP" --clients "$NC" --seed "$SEED" --venvs "$VENVS" --tasks "$K/data/tasks" --mathlib "$W/lean-check/.lake/packages/mathlib" $NOLEAN > "$OUT/writing.log" 2>&1; rc=$?
SECS=$(( $(date +%s) - T0 )); kc_job_saved "$OUT" writing
[ -s "$OUT/answers.jsonl" ] || { tail -8 "$OUT/writing.log" >> "$S"; fail "no answers (writing.log)"; }
kc_begin report; step report
python3 "$K/sum.py" "$OUT" "$SECS" "$KC_RATE" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the report"
grep -c FAULT "$OUT/writing.log" | sed 's/$/ faults (writing.log)/' | tee -a "$S"
LEFT=$(grep -oE '[0-9]+ waiting' "$OUT/writing.log" | tail -1 | cut -d' ' -f1); say "${LEFT:-0} questions still waiting (the same commands with this OUT folder carry on from here)"
kc_end; [ $rc = 0 ] || fail "the writer stopped early (writing.log); what it finished is saved"
say "DEEP LESSONS DONE: nothing uploaded. This pod can go once OUT is home"
