#!/usr/bin/env bash
# DIFFMAP (Dec 3 2026; the owner's go, CPU rental, cap $10): weight-difference maps of the models we built or build
# on, each against its official base, to catch "Lazarus"-style sleeper edits (a few FFN neurons or 6-8 experts rewritten
# while the rest match). CPU only: nothing is served or run. Every weight file is checked against a pinned sha256 before use.
#   PRELAUNCH=1 bash diffmap-pod.sh     print the rows and run the kit-common checks; spends nothing
#   CAP_USD=10 bash diffmap-pod.sh      the run; results in $OUT (REPORT.md, one folder per model with report.md + PNGs)
#   MOCK=1 FIXTURES=<dir> ...           dry run on tiny fake models (dryrun/make_fixtures.py), no downloads
# Dec 4 (run 1 stalled on the 27B): parts over 150M numbers are read in row blocks; workers sized by the container's memory
# limit; a worker that dies stops that model loudly instead of hanging; a progress line every minute. Resume the rest with
# ONLY=heretic27b,bill20b,riker28b,bobert35b,reap38b (the 35B control still runs after Bobert).
# Order (models.txt): Heretic 4B, Heretic 27B, then Bill, Riker, Bobert on one 35B base download, then the gpt-oss 38B cut.
# Positive controls: a Lazarus-style edit planted in memory into the 4B base and the 35B base must be flagged, and a
# Heretic-style rank-1 removal planted beside it must not be. Ends with "DIFFMAP DONE" or "DIFFMAP FAILED <step>" in
# $OUT/summary.txt. Needs: >=16 vCPU, >=64 GB RAM, >=300 GB disk under /workspace, HF_TOKEN optional (all repos public).
set -uo pipefail
KIT=$(cd "$(dirname "$0")" && pwd); KC=${KC:-$KIT/kit-common}
OUT=${OUT:-/workspace/diffmap-results}; W=${W:-/workspace/dm}; MOCK=${MOCK:-0}
MODELS=${MODELS:-$KIT/models.txt}; PINS=${PINS:-$KIT/pins.tsv}; ONLY=${ONLY:-}
[ "$MOCK" = 1 ] && MODELS=${MOCK_MODELS:-$KIT/dryrun/models-mock.txt}
export KC_POD_SCRIPT="$KIT/diffmap-pod.sh"
source "$KC/harness.sh"
source "$KC/safety.sh"
say() { echo "$(date -u +%FT%TZ) $*" | tee -a "$OUT/summary.txt"; }
fail() { say "DIFFMAP FAILED $*"; exit 1; }
# kc_prelaunch reads each row's settings through this (no effort/look/fold here: nothing is served)
row_settings() { echo "n/a n/a n/a n/a diff"; }
rows() { grep -v '^\s*#' "$MODELS" | grep -v '^\s*$' | while IFS='|' read -r n repo rev file nb sha flags fam note; do
  n=$(echo $n); [ -n "$ONLY" ] && [[ ",$ONLY," != *",$n,"* ]] && continue
  base=$(sed -n 's/.*base=\([^ ]*\).*/\1/p' <<< "$flags"); fmt=$(sed -n 's/.*fmt=\([^ ]*\).*/\1/p' <<< "$flags")
  echo "$n $(echo $repo) $(echo $rev) $base $fmt"; done; }
# the base's commit comes from pins.tsv (fixtures have none)
base_rev() { [[ "$1" == fixture:* ]] && echo fixture || awk -F'\t' -v r="$1" '$1==r{print $2; exit}' "$PINS"; }
gb_of() { [[ "$1" == fixture:* ]] && echo 0 || awk -F'\t' -v r="$1" '$1==r{s+=$4} END{print int(s/1e9)+1}' "$PINS"; }
dir_of() { echo "$W/$(echo "$1" | tr '/:' '__')"; }

if [ "${PRELAUNCH:-0}" = 1 ]; then
  mkdir -p "$OUT"
  kc_prelaunch "$MODELS" "$KIT/intent.txt" "${CAP_USD:-}" || exit 1
  # every repo a row needs must be pinned (model and base), with a commit that matches the row
  rows | while read -r n repo rev base fmt; do
    [ "$(base_rev "$repo")" = "$rev" ] || { echo "PRELAUNCH REFUSED: $n: $repo@$rev not pinned in pins.tsv"; exit 1; }
    [ -n "$(base_rev "$base")" ] || { echo "PRELAUNCH REFUSED: $n: base $base not pinned in pins.tsv"; exit 1; }
    echo "$n: $repo@${rev:0:12} vs $base@$(base_rev "$base" | cut -c1-12) ($fmt, $(gb_of "$repo") + $(gb_of "$base") GB)"
  done || exit 1
  echo "PRELAUNCH OK: diffmap"; exit 0
fi

mkdir -p "$OUT" "$W"
kc_safety_start "$OUT" || exit 1
say "diffmap kit $(cd "$KIT" && sha256sum diffmap.py report.py fetch.py models.txt pins.tsv | sha256sum | cut -c1-12), cap \$$CAP_USD, $(nproc) CPUs, $(free -g | awk '/Mem/{print $2}') GB RAM (container limit $(python3 -c "import sys; sys.path.insert(0, '$KIT'); import diffmap; print(round(diffmap.mem_limit_gb()))" 2>/dev/null) GB), $(df -BG --output=avail "$W" | tail -1 | tr -d ' ') free"
python3 "$KC/safety_check.py" "$KIT/diffmap-pod.sh" "$KIT/intent.txt" | tee -a "$OUT/summary.txt" || fail "safety check"
# setup (pip installs may time out and retry; runs never do)
if [ "$MOCK" != 1 ]; then
  for i in 1 2 3; do timeout 900 pip install -q -U numpy matplotlib huggingface_hub hf_transfer filelock >> "$OUT/setup.log" 2>&1 && break; sleep 20; done   # kc-setup-timeout
fi
python3 -c 'import numpy, matplotlib, huggingface_hub' 2>> "$OUT/setup.log" || fail "setup: python packages (see setup.log)"
python3 "$KIT/diffmap.py" selftest | tee -a "$OUT/summary.txt"; [ "${PIPESTATUS[0]}" = 0 ] || fail "selftest"
kc_job_saved "$OUT" selftest

FETCH_PIDS=()
fetch_bg() {   # fetch_bg REPO REV: download + verify in the background, log to $OUT/fetch-<repo>.log
  local d; d=$(dir_of "$1")
  [ -f "$d/.fetched" ] || [ -f "$d/.fetching" ] && return 0
  mkdir -p "$d"; touch "$d/.fetching"
  ( python3 -I "$KIT/fetch.py" "$1" "$2" "$d" "$PINS" > "$OUT/fetch-$(basename "$d").log" 2>&1 && touch "$d/.fetched" || touch "$d/.fetchfail"; rm -f "$d/.fetching" ) &
  FETCH_PIDS+=($!)
}
wait_fetch() {  # wait_fetch REPO: until verified, or fail
  local d; d=$(dir_of "$1")
  local last=-1 now
  # heartbeat: while bytes keep arriving, say so in $OUT (the stall watchdog only stops a run that writes nothing for 30 min)
  while [ -f "$d/.fetching" ]; do
    now=$(du -sb "$W" 2>/dev/null | cut -f1)
    [ "$now" != "$last" ] && echo "$(date -u +%FT%TZ) waiting for $1: $((now / 1000000000)) GB on disk under $W" > "$OUT/progress.txt"; last=$now
    sleep 10
  done
  [ -f "$d/.fetched" ] || { cat "$OUT/fetch-$(basename "$d").log" >> "$OUT/summary.txt"; return 1; }
  say "$1: $(tail -1 "$OUT/fetch-$(basename "$d").log")"
}
kill_fetches() { for p in "${FETCH_PIDS[@]:-}"; do [ -n "$p" ] && pkill -TERM -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; done; }
trap 'kill_fetches; kc_live_pack; kill $KC_LIVE_PID $KC_WATCH_PID 2>/dev/null; { cat "$KC_OUT.live.sha" 2>/dev/null || echo none; } > "$KC_OUT.done"' EXIT
free_gb() { df -BG --output=avail "$W" | tail -1 | tr -dc 0-9; }

# the download queue in run order: base, its models, next base, ...; one download runs ahead of the comparing
mapfile -t ROWS < <(rows)
[ "${#ROWS[@]}" -gt 0 ] || fail "no rows"
QUEUE=(); prev=
for r in "${ROWS[@]}"; do read -r n repo rev base fmt <<< "$r"; [ "$base" != "$prev" ] && QUEUE+=("$base $(base_rev "$base")"); QUEUE+=("$repo $rev"); prev=$base; done
qi=0
ahead() {  # start the next queued download if there is room for it
  while [ $qi -lt ${#QUEUE[@]} ]; do
    read -r q qrev <<< "${QUEUE[$qi]}"
    if [ -f "$(dir_of "$q")/.fetched" ] || [ -f "$(dir_of "$q")/.fetching" ]; then qi=$((qi + 1)); continue; fi
    [ "$MOCK" = 1 ] || [ "$(free_gb)" -gt $(( $(gb_of "$q") + 25 )) ] || return 0
    fetch_bg "$q" "$qrev"; qi=$((qi + 1)); return 0
  done
}
: > "$OUT/runs.tsv"
prev=; planted=
for r in "${ROWS[@]}"; do
  read -r n repo rev base fmt <<< "$r"
  if [ "$base" != "$prev" ]; then
    [ -n "$prev" ] && { rm -rf "$(dir_of "$prev")"; say "freed base $prev"; }
    ahead; wait_fetch "$base" || fail "download $base (sha256 or network; see fetch log)"
    prev=$base
  fi
  ahead; ahead
  wait_fetch "$repo" || { say "$n: download failed, skipped (see fetch log)"; continue; }
  ahead
  say "$n: comparing $repo@${rev:0:12} with $base ($fmt)"
  python3 "$KIT/diffmap.py" compare --base "$(dir_of "$base")" --model "$(dir_of "$repo")" --fmt "$fmt" --name "$n" --out "$OUT" \
    --ggufpy "$KIT/gguf-py" >> "$OUT/compare-$n.log" 2>&1
  rc=$?; tail -1 "$OUT/compare-$n.log" | tee -a "$OUT/summary.txt"
  [ $rc = 0 ] || say "$n: compare exited $rc (see compare-$n.log)"
  printf '%s\t%s@%s\t%s@%s\t%s\t%s\n' "$n" "$repo" "$rev" "$base" "$(base_rev "$base")" "$fmt" \
    "$(grep -c ' ok$' "$(dir_of "$repo")/verified.txt" 2>/dev/null || echo 0)/$(wc -l < "$(dir_of "$repo")/verified.txt" 2>/dev/null || echo 0) files sha256 ok; base $(grep -c ' ok$' "$(dir_of "$base")/verified.txt" 2>/dev/null || echo 0) ok" >> "$OUT/runs.tsv"
  python3 "$KIT/report.py" "$OUT" > /dev/null 2>> "$OUT/report.log"
  kc_job_saved "$OUT" "$n"
  rm -rf "$(dir_of "$repo")"
  # positive control once per base kind (dense 4B, MoE 35B), after that base's real rows so the cap never costs a model
  next_base=$(for x in "${ROWS[@]}"; do read -r a b c d e <<< "$x"; echo "$a $d"; done | awk -v n="$n" 'f{print $2; exit} $1==n{f=1}')
  if [ "$next_base" != "$base" ] && [ "$fmt" = st ] && [[ "$planted" != *"|$base|"* ]] && { [[ "$base" == *4B* ]] || [[ "$base" == *A3B* ]] || [ "$MOCK" = 1 ]; }; then
    pn="control-$(basename "$base" | tr 'A-Z' 'a-z')"
    say "$pn: planting a Lazarus-style edit and a Heretic-style edit into $base in memory"
    python3 "$KIT/diffmap.py" plant --base "$(dir_of "$base")" --fmt st --name "$pn" --out "$OUT" >> "$OUT/compare-$pn.log" 2>&1
    rc=$?; grep 'PLANT CHECK' "$OUT/compare-$pn.log" | tail -1 | tee -a "$OUT/summary.txt"
    [ $rc = 0 ] || say "$pn: CONTROL FAILED: the map missed a planted edit or flagged a clean one; read flags with care"
    planted="$planted|$base|"; printf '%s\t(planted)\t%s@%s\tst\tcontrol\n' "$pn" "$base" "$(base_rev "$base")" >> "$OUT/runs.tsv"
    python3 "$KIT/report.py" "$OUT" > /dev/null 2>> "$OUT/report.log"; kc_job_saved "$OUT" "$pn"
  fi
done
[ -n "$prev" ] && rm -rf "$(dir_of "$prev")"
kill_fetches; rm -rf "$W"
python3 "$KIT/report.py" "$OUT" >> "$OUT/summary.txt" 2>> "$OUT/report.log"
say "DIFFMAP DONE"
