#!/usr/bin/env bash
# Card size test on Lamplight's stand-in pods (Dec 20 2026). Lamplight's dispatcher rents the cards (Standin-Card, 0360)
# and runs this one file on each pod, fetched by its pinned raw.githubusercontent.com URL and sha256 (kit:pinned, 0358).
# The request lines (tier-preflight.mjs --standin prints them):
#   Standin: go
#   Standin-Runs: kit:pinned
#   Standin-Card: a5000|3090, 4090, 5090, a40|a6000, none
#   Standin-Rows: pin|<raw URL of this file at its commit>|<its sha256>|standin-run.sh;bobkit|<kit commit>;engine|<tag>|<linux-x64 sha256>
#   (optional: ;tiers|<tier>,<tier> runs only those of the pod's tiers)
#   (optional: ;jobs|all|<runs>[|<tier>,<tier>] runs all 12 held-out tool jobs that many times per row, default the first
#    one once; ;stock|cuda,vulkan runs the same jobs on stock llama.cpp too, with Bob's settings from the row on that
#    backend; a tier list in the jobs row limits both to those tiers)
#   Standin-Cap: <dollars>
# This file only fetches the kit (Bob at the kit commit, by sha) and starts tier/tier-sweep-pod.sh with the tiers of
# the plan pod whose card this is (no card = the processor-only tier). It writes $OUT/summary.txt (first line PASS or
# CHECK) and adds each new summary line to $OUT/STATUS (pushed live). Everything else is the pod script's: safety.sh,
# dollar cap only, no time or token limits, failed check stops the run, results packed after every row.
# Env from the stand-in: OUT, PIN_ROWS, CAP_MIN, STANDIN_FREE_MIB. Dry runs only: KIT_DIR, W, TEST_CARD (and the pod
# script's MOCK settings, passed through).
set -uo pipefail
OUT=${OUT:-/workspace/out}; mkdir -p "$OUT"
status() { echo "$*" >> "$OUT/STATUS"; echo "$*"; }
check() { { echo "CHECK - card size test: $1"; [ -f "$SUB/summary.txt" ] && cat "$SUB/summary.txt"; } > "$OUT/summary.txt"; status "CHECK $1"; exit 1; }
SUB=$OUT/tier-sweep
row() { echo "${PIN_ROWS:-}" | tr ';' '\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | grep "^$1|" | head -1; }
KIT_SHA=$(row bobkit | cut -d'|' -f2)
[[ "$KIT_SHA" =~ ^[0-9a-f]{40}$ ]] || check "no 'bobkit|<full commit>' row in Standin-Rows"
E=$(row engine); ENGINE_TAG=$(echo "$E" | cut -s -d'|' -f2); ENGINE_SHA256=$(echo "$E" | cut -s -d'|' -f3)

# the kit, by commit (a small checked transfer, as in the RunPod start line)
K=${KIT_DIR:-/workspace/tier-kit}
if [ "$(git -C "$K" rev-parse HEAD 2>/dev/null)" != "$KIT_SHA" ]; then
  command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq git; } >/dev/null 2>&1
  rm -rf "$K"; git init -q "$K" && git -C "$K" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$K" fetch -q --depth 1 origin "$KIT_SHA" && git -C "$K" checkout -q FETCH_HEAD || check "could not fetch the kit at $KIT_SHA"
fi
[ "$(git -C "$K" rev-parse HEAD)" = "$KIT_SHA" ] || check "the kit is not at $KIT_SHA"
T=$K/app/model-lab/forge/pod/tier; PLAN=$K/app/model-lab/forge/plans/tier-sweep.json

# which plan pod this is: the card's name against each pod's cards; no card = the processor-only pod
CARD=${TEST_CARD-$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1)}
read -r POD TIERS CAP < <(python3 - "$PLAN" "$CARD" <<'PY'
import json, sys
p = json.load(open(sys.argv[1])); card = sys.argv[2].strip()
for pod in p['pods']:
    if (card and card in pod.get('gpus', [])) or (not card and pod.get('cpu_pod')):
        print(pod['id'], ','.join(pod['tiers']), pod['dollars']); break
else:
    print('NONE - 0')
PY
)
[ "$POD" = NONE ] && check "no plan pod for card '${CARD:-none}'"
# Dec 24 2026: an optional "tiers|<id>,<id>" row runs only those of this pod's tiers (a rerun of a few rows on one pod)
ONLY=$(row tiers | cut -d'|' -f2)
if [ -n "$ONLY" ]; then
  KEEP=""; for t in $(echo "$ONLY" | tr ',' ' '); do [[ ",$TIERS," == *",$t,"* ]] && KEEP="${KEEP:+$KEEP,}$t"; done
  [ -n "$KEEP" ] || check "tiers row '$ONLY' names none of pod $POD's tiers ($TIERS)"
  TIERS=$KEEP
fi
J=$(row jobs); TOOL_JOBS=$(echo "$J" | cut -s -d'|' -f2); TOOL_RUNS=$(echo "$J" | cut -s -d'|' -f3)
TOOL_JOBS=${TOOL_JOBS:-first}; TOOL_RUNS=${TOOL_RUNS:-1}; STOCK=$(row stock | cut -s -d'|' -f2); JOBS_TIERS=$(echo "$J" | cut -s -d'|' -f4)
[[ -z "$JOBS_TIERS" || "$JOBS_TIERS" =~ ^[a-z0-9-]+(,[a-z0-9-]+)*$ ]] || check "jobs row tier list '$JOBS_TIERS' is not a list of tier ids"
[[ "$TOOL_JOBS" =~ ^(first|all)$ ]] && [[ "$TOOL_RUNS" =~ ^[1-9][0-9]?$ ]] || check "jobs row '$J' must be jobs|first|<runs> or jobs|all|<runs>"
[[ -z "$STOCK" || "$STOCK" =~ ^(cuda|vulkan)(,(cuda|vulkan))?$ ]] || check "stock row '$STOCK' must name cuda and/or vulkan"
status "card size test: pod $POD, card ${CARD:-none}, tiers $TIERS, cap \$$CAP, kit and Bob $KIT_SHA${ENGINE_TAG:+, engine $ENGINE_TAG}, tool jobs $TOOL_JOBS x $TOOL_RUNS${JOBS_TIERS:+ on $JOBS_TIERS}${STOCK:+, stock $STOCK}"

# the run, in the foreground; summary lines go to STATUS as they come
tick() { [ -f "$SUB/summary.txt" ] || return 0; local n s; n=$(wc -l < "$SUB/summary.txt"); s=$(cat "$OUT/.status-seen" 2>/dev/null || echo 0)
  [ "$n" -gt "$s" ] && { sed -n "$((s + 1)),${n}p" "$SUB/summary.txt" >> "$OUT/STATUS"; echo "$n" > "$OUT/.status-seen"; }; return 0; }
( while sleep 20; do tick; done ) & TICK=$!
# Bob under test = the kit commit itself (main with the kit, so it has the Linux CUDA runtime check, Bob PR 510)
OUT=$SUB W=${W:-/workspace/tier-work} CAP_USD=$CAP TIERS=$TIERS BOB_SHA=$KIT_SHA ENGINE_TAG=$ENGINE_TAG ENGINE_SHA256=$ENGINE_SHA256 TOOL_JOBS=$TOOL_JOBS TOOL_RUNS=$TOOL_RUNS STOCK=$STOCK JOBS_TIERS=$JOBS_TIERS \
  bash "$T/tier-sweep-pod.sh" > "$OUT/tier-run.log" 2>&1
rc=$?; kill "$TICK" 2>/dev/null; tick
# the pod script's live pack ($SUB.live/, $SUB.done) sits inside $OUT, which the stand-in pulls
if [ "$rc" = 0 ] && grep -q '^TIER SWEEP DONE' "$SUB/summary.txt" 2>/dev/null; then
  { echo "PASS - card size test, pod $POD (${CARD:-no card}): every row ran (rows marked FAIL are results, see tier-sweep.md)"; cat "$SUB/summary.txt"; } > "$OUT/summary.txt"
  status "PASS pod $POD"
else
  check "pod $POD stopped (exit $rc): $(tail -1 "$SUB/summary.txt" 2>/dev/null)"
fi
