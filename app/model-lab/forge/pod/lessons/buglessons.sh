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
WRITE_SECS=${WRITE_SECS:-12600}; DOOR_WAIT=${DOOR_WAIT:-3600}; JOBS=$(kc_threads); [ "${RUNPOD_POD_ID:-}" != bare-start ] || { JOBS=4; export DISK_FLOOR=1.5e9; [ "$WRITE_SECS" -le "${BARE_WRITE_SECS:-1500}" ] || WRITE_SECS=${BARE_WRITE_SECS:-1500}; }   # the free rehearsal of kit-common/bare_start.sh, on a small machine: a big part is stopped by the clock there, as a paid run may be, and says how many jobs still wait
 NC=${NC:-$(( JOBS > 8 ? JOBS * 3 / 2 : 4 ))}
if grep -qE '"(crash|mined)":' "$K/data/bug-$SHARD.jsonl"; then PREP_SLOTS=${PREP_SLOTS:-$(( JOBS >= 16 ? 4 : (JOBS + 7) / 4 ))}; fi   # these jobs build C++ with a quarter of the pod's threads each
export POD_THREADS=$JOBS   # what the pod may really use; Python's own count is the whole machine's
export OWN_BLOBS=1 DISK_WAIT=1200 NONET=$W/bin/nonet OLDCALLS=$W/bin/oldcalls PROOT=$W/bin/proot JOBS_DIR=${JOBS_DIR:-/srv/nl-jobs} TERM_DIR=${TERM_DIR:-/srv/nl-term} CPU_SLOTS=$(( JOBS > 4 ? JOBS - 2 : JOBS )) PREP_SLOTS=${PREP_SLOTS:-$(( JOBS > 8 ? JOBS / 2 - 1 : 2 ))}
kc_plan setup="${SETUP_SECS:-300}" writing="$WRITE_SECS"; kc_plan_wrap report=60

step tools; kc_begin setup
[ -f "$K/data/bug-$SHARD.jsonl" ] || fail "there is no part $SHARD (data/bug-$SHARD.jsonl)"
if [ "$MOCK" != 1 ]; then
  [ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge 150 ] || fail "under 150 GB of free disk"
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git build-essential curl util-linux procps python3 python3-pip proot skopeo zstd; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
fi
if grep -q '"mined": "[a-z]*-cuda"' "$K/data/bug-$SHARD.jsonl" && [ "$MOCK" != 1 ]; then   # jobs that need a card: the boxes get its device files and the pod's driver libraries
  nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader > "$OUT/card.txt" 2>&1 || fail "this part needs an NVIDIA card (card.txt)"; say "card: $(head -1 "$OUT/card.txt")"
  export BOX_BINDS=$(ls -d /dev/nvidia[0-9]* /dev/nvidiactl /dev/nvidia-uvm /dev/nvidia-uvm-tools $(ldconfig -p | grep -oE '/[^ ]*lib(cuda|nvidia-(ml|ptxjitcompiler|nvvm[0-9]*|gpucomp))\.so[^ ]*') 2>/dev/null | sort -u | paste -sd:)
fi
mkdir -p "$W/bin" "$W/data" "$JOBS_DIR" "$TERM_DIR"; chmod 755 "$W" "$W/bin" "$JOBS_DIR" "$TERM_DIR"; chmod 700 "$K/data" "$W/data" "$OUT"   # the model's code can't read the answers
gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
gcc -O2 -o "$OLDCALLS" "$K/oldcalls.c" >> "$OUT/nonet.log" 2>&1 && chmod 755 "$OLDCALLS" || fail "oldcalls (nonet.log)"
# proot 5.4 from Ubuntu's archive (needs 24.04): with the 5.1 that 24.04 installs, Swift can't find its own /tmp. PROOT_NO_SECCOMP=1 (term.py) because its fast mode turned no paths at all when we tried it
PDEB=proot_5.4.0-3_amd64.deb; PSHA=8520a33632dc721ec9404eb8bb0079834dcced02f6e861510238bf636cc629e7
[ -x "$PROOT" ] || { kc_download "$W" curl -fsSL --retry 5 -o "$W/$PDEB" "http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/$PDEB" && echo "$PSHA  $W/$PDEB" | sha256sum -c - && dpkg-deb -x "$W/$PDEB" "$W/proot5" && cp "$W/proot5/usr/bin/proot" "$PROOT" && chmod 755 "$PROOT"; } >> "$OUT/nonet.log" 2>&1 || fail "proot (nonet.log)"
rm -rf "$W/boxtest"; mkdir -p "$W/boxtest"; gcc -O2 -static -o "$W/boxtest/heap" "$K/heap.c" >> "$OUT/nonet.log" 2>&1 && chmod -R a+rX "$W/boxtest" || fail "heap (nonet.log)"
H=$(PROOT_NO_SECCOMP=1 setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" "$OLDCALLS" "$PROOT" -r "$W/boxtest" -0 -w / /heap 2>&1 | tail -1)   # /heap exists only inside the box, so this also shows that paths are turned
[ "$H" = "heap ok" ] || fail "the boxes don't work here: $H"
if [ -n "${BOX_BINDS:-}" ]; then   # the card must answer the model's user, without network and through proot, before anything big is fetched
  C=$(PROOT_NO_SECCOMP=1 setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" "$OLDCALLS" "$PROOT" -r / -0 -w / python3 -c "import ctypes; c = ctypes.CDLL('libcuda.so.1'); n = ctypes.c_int(); print('cuda', c.cuInit(0), c.cuDeviceGetCount(ctypes.byref(n)), n.value)" 2>&1 | tail -1)
  [[ "$C" =~ ^cuda\ 0\ 0\ [1-9] ]] || fail "THE CARD DOES NOT ANSWER INSIDE A BOX: $C"; say "the card answers inside a box"
fi
"$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
setpriv --reuid 30001 --regid 30001 --clear-groups cat "$K/data/bug-$SHARD.jsonl" >/dev/null 2>&1 && fail "the model's user can read the answers"
setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" true || fail "the model's user can't run $NONET (is $W readable?)"
command -v uv >/dev/null || pip install -q uv > "$OUT/pip.log" 2>&1 || pip install -q --break-system-packages uv >> "$OUT/pip.log" 2>&1 || fail "pip (pip.log)"
"$W/py/bin/python" -c "import yaml, sympy, numpy" 2>/dev/null || { uv venv -q --clear "$W/py" && uv pip install -q -p "$W/py" pyyaml sympy numpy; } > "$OUT/uv.log" 2>&1 || fail "Python (uv.log)"
cp "$K/data/bug-$SHARD.jsonl" "$W/data/bug.jsonl"; N=$(wc -l < "$W/data/bug.jsonl")
if [ "${RUNPOD_POD_ID:-}" = bare-start ] && [ "$N" -gt 60 ]; then   # the free rehearsal has no time for a big part, so it writes three jobs of every language first (the pretend writer mends one, misses one and cheats on one)
  python3 -c "import collections, json, sys; p = sys.argv[1]; J = [json.loads(l) for l in open(p, encoding='utf-8')]; g = collections.defaultdict(list); [g[j['level']].append(j) for j in sorted(J, key=lambda j: j['key'])]; [j.update(span=[-1, -1]) for v in g.values() for j in v[len(v) // 2:][:3]]; open(p, 'w', encoding='utf-8').writelines(json.dumps(j, ensure_ascii=False) + '\n' for j in J)" "$W/data/bug.jsonl"; say "rehearsal: three jobs of every language come first"
fi
N=$(wc -l < "$W/data/bug.jsonl"); I=$(grep -o '"image": "[^"]*"' "$W/data/bug.jsonl" | sort -u | wc -l)
# Docker Hub lets one address take 100 images in 6 hours without an account. Asking how many are left (HEAD) does not count as one.
LEFT=$(python3 "$K/hub_left.py" 2>/dev/null || true); say "$N jobs in part $SHARD; Docker Hub images this address may still take: ${LEFT:-it does not say}"
[ -z "$LEFT" ] || [ "$LEFT" -ge $(( I * 6 / 10 )) ] || fail "only $LEFT Docker Hub images left for this address: another customer behind it used them. Rent another pod"
kc_job_saved "$OUT" setup

step "waiting for the door on the laptop"; t0=$(date +%s)
until curl -sf "$DOOR/limits" > "$OUT/door.json"; do
  [ $(( $(date +%s) - t0 )) -le "$DOOR_WAIT" ] || fail "the door on the laptop never opened (is keydoor.py running, and the tunnel up?)"
  echo "waiting for the door, $(( ($(date +%s) - t0) / 60 )) min"; sleep 20
done
say "door: $(cat "$OUT/door.json")"; kc_check_fit

step writing; kc_begin writing; touch "$OUT/left-out.tsv"
STOP=$(( $(date +%s) + WRITE_SECS )); LATEST=$(( KC_CAP_AT - $(kc_reserve) - 60 )); [ "$STOP" -le "$LATEST" ] || STOP=$LATEST
PEAK_IN=$(python3 -c "import json,sys; v = json.load(open(sys.argv[1])).get('peak_in_s'); print(10**9 if v is None else v)" "$OUT/door.json")   # the pod costs money while it waits, so it ends just before the double-price hours; run it again after them to carry on
[ "$PEAK_IN" -le 720 ] && fail "it is double-price time (or within 12 minutes of it): start again after it"
[ "$STOP" -le $(( $(date +%s) + PEAK_IN - 600 )) ] || { STOP=$(( $(date +%s) + PEAK_IN - 600 )); say "it ends before the double-price hours"; }
say "writing: $(( (STOP - $(date +%s)) / 60 )) min at most, $NC jobs at once, $PREP_SLOTS being proven at once"; T0=$(date +%s)
( while sleep 60; do echo "$(date -u +%T) memory: this pod may still take $(( $(kc_ram_left_mb) / 1024 )) of $(kc_ram_gb) GB; $(ls -d /proc/[0-9]* | wc -l) processes; disk $(df -BG --output=avail "$TERM_DIR" | tail -1 | tr -dc 0-9) GB free"; done >> "$OUT/memory.log" ) & MEM=$!   # Dec 24: a pod's SSH died in mid run and nothing said why
writer() { "$W/py/bin/python" -W ignore "$K/write.py" "$1" "$OUT" --url "$DOOR" --door --writer "DeepSeek-V4.1-Flash-1214 (API, deepseek-flash)" --stop-at "$STOP" --clients "$NC" --seed "$SEED" --tasks "$K/data/tasks" --tail "${TAIL_SECS:-1200}" --no-lean > "$OUT/writing.log" 2>&1; }   # its first argument is the folder with the jobs
if [ -n "${FIRST:-}" ]; then   # FIRST=id,id: these are written and looked at before the rest is paid for
  mkdir -p "$W/first"; chmod 700 "$W/first"; python3 -c "import json, sys; w = sys.argv[2].split(','); [sys.stdout.write(l) for l in open(sys.argv[1], encoding='utf-8') if json.loads(l)['id'] in w]" "$W/data/bug.jsonl" "$FIRST" > "$W/first/bug.jsonl"
  writer "$W/first"; rc=$?; cp "$OUT/writing.log" "$OUT/writing-first.log"; kc_job_saved "$OUT" first
  python3 "$K/first_look.py" "$OUT/answers.jsonl" "$FIRST" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] && [ $rc = 0 ] || { kill $MEM 2>/dev/null; fail "THE FIRST CHATS ARE NOT RIGHT, so the rest was not started (writing-first.log)"; }
fi
writer "$W/data"; rc=$?; kill $MEM 2>/dev/null
SECS=$(( $(date +%s) - T0 )); kc_job_saved "$OUT" writing
say "proven here: $(grep -c '^ready ' "$OUT/writing.log"); left out here, nothing paid: $(wc -l < "$OUT/left-out.tsv" 2>/dev/null || echo 0) (left-out.tsv)"
python3 -c "import json, os, sys; d, o = sys.argv[1:]; have = {json.loads(l)['id'] for l in open(o + '/answers.jsonl', encoding='utf-8')} if os.path.exists(o + '/answers.jsonl') else set(); out = {l.split('\t')[0] for l in open(o + '/left-out.tsv')} if os.path.exists(o + '/left-out.tsv') else set(); print(*(f\"{j['id']}\t{j['level']}\t{j.get('difficulty', '')}\" for j in map(json.loads, open(d, encoding='utf-8')) if j['id'] not in have | out), sep='\n')" "$W/data/bug.jsonl" "$OUT" > "$OUT/still-to-write.tsv"; say "jobs without a finished chat: $(grep -c . "$OUT/still-to-write.tsv") (still-to-write.tsv)"
[ -s "$OUT/answers.jsonl" ] || { tail -8 "$OUT/writing.log" >> "$S"; fail "no answers (writing.log)"; }
kc_begin report; step report
python3 "$K/sum.py" "$OUT" "$SECS" "$KC_RATE" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the report"
grep -c FAULT "$OUT/writing.log" | sed 's/$/ faults (writing.log)/' | tee -a "$S"
LEFT=$(grep -oE '[0-9]+ waiting' "$OUT/writing.log" | tail -1 | cut -d' ' -f1); say "${LEFT:-0} jobs still waiting (the same commands with this OUT folder carry on from here)"
kc_end; [ $rc = 0 ] || fail "the writer stopped early (writing.log); what it finished is saved"
say "BUG LESSONS DONE: nothing uploaded. This pod can go once OUT is home"
