#!/usr/bin/env bash
# buglessons.sh (Dec 23 2026): real bug fixes in real projects, written by DeepSeek V4.1 Flash 1214 with full thinking, in the languages the free finished sets lack.
#  1. every job is proven on this pod right before its chat: the project's tests fail before its own fix and pass after it. A job that can't be proven costs no DeepSeek money
#  2. DeepSeek answers through keydoor.py on the laptop (the key, the spending cap, the cheap hours and a copy of every reply are there)
# No Docker needed: the jobs' public images are unpacked and run through proot. Code the model writes or runs is a user of its own with no network.
# A restart keeps finished answers and pays for nothing twice.
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); : "${OUT:?}" "${W:?}"; source "${KC:?}/safety.sh"
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"; MOCK=${MOCK:-0}; DOOR=${DOOR:-http://127.0.0.1:8099}; SEED=${SEED:-81}; SHARD=${SHARD:-1}
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
fail() { say "BUG LESSONS FAILED $1"; exit 1; }
WRITE_SECS=${WRITE_SECS:-12600}; DOOR_WAIT=${DOOR_WAIT:-3600}; JOBS=$(kc_threads); NC=${NC:-$(( JOBS > 8 ? JOBS * 3 / 2 : 4 ))}
export NONET=$W/bin/nonet OLDCALLS=$W/bin/oldcalls JOBS_DIR=${JOBS_DIR:-/srv/nl-jobs} TERM_DIR=${TERM_DIR:-/srv/nl-term} CPU_SLOTS=$(( JOBS > 4 ? JOBS - 2 : JOBS )) PREP_SLOTS=${PREP_SLOTS:-$(( JOBS > 8 ? JOBS / 2 - 1 : 2 ))}
kc_plan setup="${SETUP_SECS:-300}" writing="$WRITE_SECS"; kc_plan_wrap report=60

step tools; kc_begin setup
[ -f "$K/data/bug-$SHARD.jsonl" ] || fail "there is no part $SHARD (data/bug-$SHARD.jsonl)"
if [ "$MOCK" != 1 ]; then
  [ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge 150 ] || fail "under 150 GB of free disk"
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git build-essential curl util-linux procps python3 python3-pip proot skopeo zstd; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
fi
mkdir -p "$W/bin" "$W/data" "$JOBS_DIR" "$TERM_DIR"; chmod 755 "$W" "$W/bin" "$JOBS_DIR" "$TERM_DIR"; chmod 700 "$K/data" "$W/data" "$OUT"   # the model's code can't read the answers
gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
gcc -O2 -o "$OLDCALLS" "$K/oldcalls.c" >> "$OUT/nonet.log" 2>&1 && chmod 755 "$OLDCALLS" || fail "oldcalls (nonet.log)"
"$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
setpriv --reuid 30001 --regid 30001 --clear-groups cat "$K/data/bug-$SHARD.jsonl" >/dev/null 2>&1 && fail "the model's user can read the answers"
setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" true || fail "the model's user can't run $NONET (is $W readable?)"
command -v uv >/dev/null || pip install -q uv > "$OUT/pip.log" 2>&1 || pip install -q --break-system-packages uv >> "$OUT/pip.log" 2>&1 || fail "pip (pip.log)"
[ -x "$W/py/bin/python" ] || { uv venv -q --clear "$W/py" && uv pip install -q -p "$W/py" pyyaml sympy numpy; } > "$OUT/uv.log" 2>&1 || fail "Python (uv.log)"
cp "$K/data/bug-$SHARD.jsonl" "$W/data/bug.jsonl"; N=$(wc -l < "$W/data/bug.jsonl")
# Docker Hub lets one address take 100 images in 6 hours without an account. Asking how many are left (HEAD) does not count as one.
LEFT=$(python3 "$K/hub_left.py" 2>/dev/null || true); say "$N jobs in part $SHARD; Docker Hub images this address may still take: ${LEFT:-it does not say}"
[ -z "$LEFT" ] || [ "$LEFT" -ge $(( N * 6 / 10 )) ] || fail "only $LEFT Docker Hub images left for this address: another customer behind it used them. Rent another pod"
kc_job_saved "$OUT" setup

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
say "writing: $(( (STOP - $(date +%s)) / 60 )) min at most, $NC jobs at once, $PREP_SLOTS being proven at once"; T0=$(date +%s)
"$W/py/bin/python" -W ignore "$K/write.py" "$W/data" "$OUT" --url "$DOOR" --door --writer "DeepSeek-V4.1-Flash-1214 (API, deepseek-flash)" --stop-at "$STOP" --clients "$NC" --seed "$SEED" --tasks "$K/data/tasks" --no-lean > "$OUT/writing.log" 2>&1; rc=$?
SECS=$(( $(date +%s) - T0 )); kc_job_saved "$OUT" writing
say "proven here: $(grep -c '^ready ' "$OUT/writing.log"); left out here, nothing paid: $(wc -l < "$OUT/left-out.tsv" 2>/dev/null || echo 0) (left-out.tsv)"
[ -s "$OUT/answers.jsonl" ] || { tail -8 "$OUT/writing.log" >> "$S"; fail "no answers (writing.log)"; }
kc_begin report; step report
python3 "$K/sum.py" "$OUT" "$SECS" "$KC_RATE" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the report"
grep -c FAULT "$OUT/writing.log" | sed 's/$/ faults (writing.log)/' | tee -a "$S"
LEFT=$(grep -oE '[0-9]+ waiting' "$OUT/writing.log" | tail -1 | cut -d' ' -f1); say "${LEFT:-0} jobs still waiting (the same commands with this OUT folder carry on from here)"
kc_end; [ $rc = 0 ] || fail "the writer stopped early (writing.log); what it finished is saved"
say "BUG LESSONS DONE: nothing uploaded. This pod can go once OUT is home"
