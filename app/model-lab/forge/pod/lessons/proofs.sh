#!/usr/bin/env bash
# proofs.sh (Dec 24 2026): proves bug jobs on a CPU pod before any lesson is written. No DeepSeek, no door, no keys: only public images come in, only OUT goes home.
# Each project is set up once; its old fixes and small planted mistakes are tried there, each three times with the bug. The writing kit then only makes the box.
# A restart carries on with the projects that are left.
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); : "${OUT:?}" "${W:?}"; source "${KC:?}/safety.sh"
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"; MOCK=${MOCK:-0}; SHARD=${SHARD:-1}; D=$K/data/prove-$SHARD.jsonl
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
fail() { say "PROOFS FAILED $1"; exit 1; }
PROVE_SECS=${PROVE_SECS:-7200}; JOBS=$(kc_threads); NC=${NC:-$(( JOBS > 5 ? JOBS * 3 / 4 : 4 ))}
export POD_THREADS=$JOBS OWN_BLOBS=1 DISK_WAIT=1200 NONET=$W/bin/nonet OLDCALLS=$W/bin/oldcalls PROOT=$W/bin/proot TERM_DIR=${TERM_DIR:-/srv/nl-term} CPU_SLOTS=4 BUG_SECS=${BUG_SECS:-600} PLANT=${PLANT:-40} OLD=${OLD:-40}
kc_plan setup="${SETUP_SECS:-300}" proving="$PROVE_SECS"; kc_plan_wrap report=60

step tools; kc_begin setup
[ -f "$D" ] || fail "there is no part $SHARD ($D)"
if [ "$MOCK" != 1 ]; then
  [ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge 150 ] || fail "under 150 GB of free disk"
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git build-essential curl util-linux procps python3 python3-pip proot skopeo zstd; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
fi
mkdir -p "$W/bin" "$TERM_DIR"; chmod 755 "$W" "$W/bin" "$TERM_DIR"; chmod 700 "$OUT"
gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
gcc -O2 -o "$OLDCALLS" "$K/oldcalls.c" >> "$OUT/nonet.log" 2>&1 && chmod 755 "$OLDCALLS" || fail "oldcalls (nonet.log)"
# proot 5.4 from Ubuntu's archive (needs 24.04): with the 5.1 that 24.04 installs, Swift can't find its own /tmp. PROOT_NO_SECCOMP=1 (term.py) because its fast mode turned no paths at all when we tried it
PDEB=proot_5.4.0-3_amd64.deb; PSHA=8520a33632dc721ec9404eb8bb0079834dcced02f6e861510238bf636cc629e7
[ -x "$PROOT" ] || { kc_download "$W" curl -fsSL --retry 5 -o "$W/$PDEB" "http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/$PDEB" && echo "$PSHA  $W/$PDEB" | sha256sum -c - && dpkg-deb -x "$W/$PDEB" "$W/proot5" && cp "$W/proot5/usr/bin/proot" "$PROOT" && chmod 755 "$PROOT"; } >> "$OUT/nonet.log" 2>&1 || fail "proot (nonet.log)"
rm -rf "$W/boxtest"; mkdir -p "$W/boxtest"; gcc -O2 -static -o "$W/boxtest/heap" "$K/heap.c" >> "$OUT/nonet.log" 2>&1 && chmod -R a+rX "$W/boxtest" || fail "heap (nonet.log)"
H=$(PROOT_NO_SECCOMP=1 setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" "$OLDCALLS" "$PROOT" -r "$W/boxtest" -0 -w / /heap 2>&1 | tail -1)   # /heap exists only inside the box, so this also shows that paths are turned
[ "$H" = "heap ok" ] || fail "the boxes don't work here: $H"
"$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" true || fail "the model's user can't run $NONET (is $W readable?)"
N=$(wc -l < "$D"); IM=$(( $(grep -vc '"own": 1' "$D" || true) + $(ls "$K/data/own" 2>/dev/null | wc -l) )); LEFT=$(python3 "$K/hub_left.py" 2>/dev/null || true); say "$N projects in part $SHARD, $IM images to fetch; Docker Hub images this address may still take: ${LEFT:-it does not say}"
[ -z "$LEFT" ] || [ "$LEFT" -ge $(( IM * 6 / 10 )) ] || fail "only $LEFT Docker Hub images left for this address: another customer behind it used them. Rent another pod"
kc_job_saved "$OUT" setup; kc_check_fit

step proving; kc_begin proving
STOP=$(( $(date +%s) + PROVE_SECS )); LATEST=$(( KC_CAP_AT - $(kc_reserve) - 60 )); [ "$STOP" -le "$LATEST" ] || STOP=$LATEST
say "proving: $(( (STOP - $(date +%s)) / 60 )) min at most, $NC projects at once"; T0=$(date +%s)
python3 "$K/prove_all.py" "$D" "$K/data/tasks" "$OUT" --at-once "$NC" --stop-at "$STOP" 2>&1 | tee "$OUT/proving.log"; rc=${PIPESTATUS[0]}
SECS=$(( $(date +%s) - T0 )); kc_job_saved "$OUT" proving; kc_begin report; step report
python3 - "$OUT" "$SECS" "$KC_RATE" <<'E' | tee -a "$S"
import collections, json, os, sys
o, s, r = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]); f = o + '/proven.jsonl'; R = [json.loads(l) for l in open(f, encoding='utf-8')] if os.path.exists(f) else []; c = collections.Counter((x['level'], 'planted' if x.get('planted') else 'old fix') for x in R); u = s / 3600 * r
print(f'{len(R)} jobs proven in {s / 60:.0f} min for ${u:.2f}: ${u / max(1, len(R)):.4f} each'); [print(f'  {l} {k}: {n}') for (l, k), n in sorted(c.items())]
E
kc_end; [ -s "$OUT/proven.jsonl" ] || fail "nothing was proven (proving.log, logs/)"; [ $rc = 0 ] || fail "it stopped early (proving.log); what was proven is saved"
say "PROOFS DONE: nothing uploaded. This pod can go once OUT is home"
