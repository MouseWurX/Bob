#!/usr/bin/env bash
# shelllessons.sh (Dec 28 2026): our own PowerShell and Bash jobs, short to many steps, done by DeepSeek V4.1 Flash 1214 with full thinking.
#  1. every job is proven on this pod first, in the box it will run in: doing nothing fails, our solution passes, every planted mistake fails. What fails is left out before a cent goes to DeepSeek
#  2. DeepSeek answers through keydoor.py on the laptop (the key, the spending cap, the cheap hours and a copy of every reply are there)
# No Docker needed: Microsoft's PowerShell image and Ubuntu are unpacked and run through proot. The PowerShell box holds no Unix tools, so what works there works on Windows too.
# After the setup, everything runs as a user of its own with no network. A restart keeps finished answers and pays for nothing twice.
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); : "${OUT:?}" "${W:?}"; source "${KC:?}/safety.sh"
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"; DOOR=${DOOR:-http://127.0.0.1:8099}; SEED=${SEED:-97}
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
fail() { say "SHELL LESSONS FAILED $1"; exit 1; }
WRITE_SECS=${WRITE_SECS:-5400}; DOOR_WAIT=${DOOR_WAIT:-3600}; JOBS=$(kc_threads); [ "${RUNPOD_POD_ID:-}" != bare-start ] || { JOBS=4; export DISK_FLOOR=1.5e9; }; NC=${NC:-$(( JOBS > 8 ? JOBS * 2 : 8 ))}
export POD_THREADS=$JOBS NET_SETUP=1 OWN_BLOBS=1 NONET=$W/bin/nonet OLDCALLS=$W/bin/oldcalls PROOT=$W/bin/proot JOBS_DIR=${JOBS_DIR:-/srv/nl-jobs} TERM_DIR=${TERM_DIR:-/srv/nl-term} CPU_SLOTS=$(( JOBS > 4 ? JOBS - 2 : JOBS ))
kc_plan setup="${SETUP_SECS:-1800}" writing="$WRITE_SECS"; kc_plan_wrap report=60

step tools; kc_begin setup
[ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge "${MIN_DISK_GB:-60}" ] || fail "under ${MIN_DISK_GB:-60} GB of free disk"
{ apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq build-essential curl util-linux procps python3 python3-pip python3-venv skopeo zstd libtalloc2; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
mkdir -p "$W/bin" "$W/data" "$JOBS_DIR" "$TERM_DIR"; chmod 755 "$W" "$W/bin" "$JOBS_DIR" "$TERM_DIR"; chmod 700 "$K/data" "$W/data" "$OUT"   # the model's code can't read the answers
gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
gcc -O2 -o "$OLDCALLS" "$K/oldcalls.c" >> "$OUT/nonet.log" 2>&1 && chmod 755 "$OLDCALLS" || fail "oldcalls (nonet.log)"
# proot 5.4 from Ubuntu's archive (needs 24.04): with the 5.1 that 24.04 installs, Swift can't find its own /tmp. PROOT_NO_SECCOMP=1 (term.py) because its fast mode turned no paths at all when we tried it
PDEB=proot_5.4.0-3_amd64.deb; PSHA=8520a33632dc721ec9404eb8bb0079834dcced02f6e861510238bf636cc629e7
[ -x "$PROOT" ] || { kc_download "$W" curl -fsSL --retry 5 -o "$W/$PDEB" "http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/$PDEB" && echo "$PSHA  $W/$PDEB" | sha256sum -c - && dpkg-deb -x "$W/$PDEB" "$W/proot5" && cp "$W/proot5/usr/bin/proot" "$PROOT" && chmod 755 "$PROOT"; } >> "$OUT/nonet.log" 2>&1 || fail "proot (nonet.log)"
rm -rf "$W/boxtest"; mkdir -p "$W/boxtest"; gcc -O2 -static -o "$W/boxtest/heap" "$K/heap.c" >> "$OUT/nonet.log" 2>&1 && chmod -R a+rX "$W/boxtest" || fail "heap (nonet.log)"
H=$(PROOT_NO_SECCOMP=1 setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" "$OLDCALLS" "$PROOT" -r "$W/boxtest" -0 -w / /heap 2>&1 | tail -1)   # /heap exists only inside the box, so this also shows that paths are turned
[ "$H" = "heap ok" ] || fail "the boxes don't work here: $H"
"$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
setpriv --reuid 30001 --regid 30001 --clear-groups cat "$K/data/shell.jsonl" >/dev/null 2>&1 && fail "the model's user can read the answers"
setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" true || fail "the model's user can't run $NONET (is $W readable?)"
[ -x "$W/py/bin/python" ] && "$W/py/bin/python" -c "import sympy, tzdata" 2>/dev/null || { python3 -m venv --clear "$W/py" && "$W/py/bin/python" -m pip install -q pyyaml sympy numpy tzdata; } > "$OUT/pip.log" 2>&1 || fail "Python (pip.log)"
[ -f "$W/data/shell.jsonl" ] || { (cd "$W" && "$W/py/bin/python" -I -W ignore -c "import sys, runpy; sys.path.insert(0, '$K'); sys.argv = ['shell.py', 'prove', '$K/data/shell.jsonl', '$W/shell.jsonl']; runpy.run_path('$K/shell.py', run_name='__main__')") > "$OUT/prove.log" 2>&1 && mv "$W/shell.jsonl" "$W/data/shell.jsonl"; } || { tail -5 "$OUT/prove.log" >> "$S"; fail "the jobs (prove.log)"; }
tail -1 "$OUT/prove.log" | tee -a "$S"; grep '^out' "$OUT/prove.log" | cut -c1-200 | head -5
N=$(wc -l < "$W/data/shell.jsonl"); ALL=$(wc -l < "$K/data/shell.jsonl"); [ "$N" -ge $(( ALL * ${MIN_OK_PCT:-80} / 100 )) ] || fail "only $N of $ALL jobs work on this pod (prove.log): nothing was paid, find out why first"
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
say "writing: $(( (STOP - $(date +%s)) / 60 )) min at most, $NC jobs at once"; T0=$(date +%s)
"$W/py/bin/python" -W ignore "$K/write.py" "$W/data" "$OUT" --url "$DOOR" --door --writer "DeepSeek-V4.1-Flash-1214 (API, deepseek-flash)" --stop-at "$STOP" --clients "$NC" --seed "$SEED" --tail "${TAIL_SECS:-600}" --no-lean > "$OUT/writing.log" 2>&1; rc=$?
SECS=$(( $(date +%s) - T0 )); kc_job_saved "$OUT" writing
[ -s "$OUT/answers.jsonl" ] || { tail -8 "$OUT/writing.log" >> "$S"; fail "no answers (writing.log)"; }
kc_begin report; step report
python3 "$K/sum.py" "$OUT" "$SECS" "$KC_RATE" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the report"
grep -c FAULT "$OUT/writing.log" | sed 's/$/ faults (writing.log)/' | tee -a "$S"
LEFT=$(grep -oE '[0-9]+ waiting' "$OUT/writing.log" | tail -1 | cut -d' ' -f1); say "${LEFT:-0} jobs still waiting (the same commands with this OUT folder carry on from here)"
kc_end; [ $rc = 0 ] || fail "the writer stopped early (writing.log); what it finished is saved"
say "SHELL LESSONS DONE: nothing uploaded. This pod can go once OUT is home"
