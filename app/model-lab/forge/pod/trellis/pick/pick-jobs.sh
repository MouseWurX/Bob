#!/usr/bin/env bash
# Pick the file by Bob's held-out jobs (Nov 30 2026; the owner, "Go all": don't pick a build by drift alone, run each
# candidate on Bob's held-out jobs and pick on job scores; a heal on real work is kept or dropped the same way).
#
# Each candidate file is served by Lamplight's llama-server (128K a slot, slots halved until it fits) and does every
# held-out set in Bob's own loop (do-jobs.mjs, Effort medium, no clock: only the loop guard): mail (--catalog --held),
# office (--held), repo (--held), web, Blender, Unreal (stand-in editor unless UNREAL=real). Scored by each set's own
# scorer. Held-out jobs are never lessons, calibration or heal text: they only score here. Results pack after every set.
#
# Env: ROWS ("NAME=file.gguf ..."), LAB (a Lab harness model-lab folder with lab-calib.patch applied: calib-make.sh's
#      $W/lab-bob/app/model-lab), SERVER (llama-server), BPY (a Python with bpy), OUT, PARALLEL (4: slots to try first),
#      SLOT_CTX (131072), SETS ("mail office repo web blender unreal"), UNREAL (stub | real), UNREAL_ROUTE (python),
#      BLENDER_ROUTE (mcp), GPUS (1: files served at once, one a card), OFFICE (1), MOCK (1: a scripted brain), PORT (8094), PACK (a .tgz written after every set).
# Writes $OUT/<NAME>/<set>-score.log + runs, $OUT/pick.md (the table and the pick); ends with "PICK DONE".
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
: "${ROWS:?}" "${LAB:?}" "${OUT:?}"
PARALLEL0=${PARALLEL:-4}; SLOT_CTX=${SLOT_CTX:-131072}; SETS=${SETS:-"mail office repo web blender unreal"}
UNREAL=${UNREAL:-stub}; UNREAL_ROUTE=${UNREAL_ROUTE:-python}; BLENDER_ROUTE=${BLENDER_ROUTE:-mcp}; OFFICE=${OFFICE:-1}
MOCK=${MOCK:-0}; PORT=${PORT:-8094}; PACK=${PACK:-}
mkdir -p "$OUT"; JD=$OUT/jobs; mkdir -p "$JD"
say() { echo "pick: $*"; }
die() { echo "pick FAILED: $*"; exit 1; }

# the held-out sets (never anything else: a row without "held" in the four sets that have a tuning twin stops it)
for s in $SETS; do
  [ -s "$JD/$s.jsonl" ] && continue
  case $s in
    mail) mk="mail-jobs.mjs --catalog --held";; office) mk="office-jobs.mjs --held";; repo) mk="repo-jobs.mjs --held --check";;
    web) mk="web-jobs.mjs";; blender) mk="blender-jobs.mjs";; unreal) mk="unreal-jobs.mjs";; *) die "SETS: unknown set $s";;
  esac
  ( cd "$LAB" && node $mk --out "$JD/$s.jsonl" ) > "$OUT/jobs-$s.log" 2>&1 && [ -s "$JD/$s.jsonl" ] || { tail -5 "$OUT/jobs-$s.log"; die "$s jobs"; }
  case $s in mail|office|repo|web) [ "$(grep -c '"held":true' "$JD/$s.jsonl")" = "$(wc -l < "$JD/$s.jsonl")" ] || die "$s: a job that is not held-out";; esac
done
say "held-out jobs: $(for s in $SETS; do echo -n "$s $(wc -l < "$JD/$s.jsonl")  "; done)"

SOFFICE=""
if [[ " $SETS " == *" office "* ]] && [ "$OFFICE" = 1 ] && [ "$MOCK" != 1 ]; then
  if ! command -v soffice >/dev/null || ! /usr/bin/python3 -c 'import uno' 2>/dev/null; then
    { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress python3-uno; } >>"$OUT/office-apt.log" 2>&1 || say "LibreOffice did not install"
  fi
  for py in /usr/bin/python3 /usr/bin/python3.10 /usr/bin/python3.12 /usr/bin/python3.11 python3; do
    command -v soffice >/dev/null && "$py" -c 'import uno' 2>/dev/null && { SOFFICE=$(command -v soffice); export BOB_SOFFICE=$SOFFICE BOB_OFFICE_PYTHON=$(command -v "$py"); break; }
  done
  say "LibreOffice: ${SOFFICE:-none (the office jobs that need it are left out, the same for every file)}"
fi

# Nov 30: one file a card at once (GPUS, default 1): each file is small next to a 48 GB card, so 2 cards halve the pick
GPUS=${GPUS:-1}
pack() { [ -n "$PACK" ] && ( flock 9; tar -czf "$PACK.part" -C "$(dirname "$OUT")" "$(basename "$OUT")" 2>/dev/null && mv -f "$PACK.part" "$PACK" ) 9>"$OUT/.pack.lock"; }
lane() {  # $1 card, $2 port, the rest the rows for it
  local G=$1 PT=$2; shift 2; local SRV="" P
  stop_server() { [ -n "$SRV" ] && { kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }; SRV=""; }
  trap stop_server EXIT
  start_server() {  # $1 file, $2 log; sets SRV, P
    P=$PARALLEL0
    while :; do
      if [ "$MOCK" = 1 ]; then python3 "$LAB/calib-mock-server.py" "$PT" "$2.mock" & SRV=$!
      else CUDA_VISIBLE_DEVICES=$G "${SERVER:?}" -m "$1" --host 127.0.0.1 --port "$PT" --jinja --no-webui -ngl 99 -fa on -np "$P" -c $((SLOT_CTX * P)) > "$2" 2>&1 & SRV=$!; fi
      for _ in $(seq 600); do curl -sf "http://127.0.0.1:$PT/health" >/dev/null 2>&1 && return 0; kill -0 "$SRV" 2>/dev/null || break; sleep 2; done
      stop_server
      if [ "$P" -gt 1 ] && grep -qiE "out of memory|cudaMalloc failed|failed to allocate|unable to allocate" "$2" 2>/dev/null; then
        cp "$2" "$2.failed-np$P"; say "out of card memory at $P x $SLOT_CTX: trying $((P / 2)) at once (each still $SLOT_CTX)"; P=$((P / 2))
      else return 1; fi
    done
  }
  for nf in "$@"; do
    N=${nf%%=*}; F=${nf#*=}; D=$OUT/$N; mkdir -p "$D"
    [ "$MOCK" = 1 ] || [ -s "$F" ] || { say "$N: no file $F: left out"; continue; }
    start_server "$F" "$D/server.log" || { tail -5 "$D/server.log"; say "$N: llama-server did not start: left out"; continue; }
    say "$N: served on card $G, $P at once x $SLOT_CTX"
    for s in $SETS; do
      [ -f "$D/$s.done" ] && continue
      PS=$P; [ "$s" = unreal ] && [ "$UNREAL" = real ] && PS=1   # one real editor holds one level
      X=(); [ "$s" = office ] && [ -n "$SOFFICE" ] && X=(--office "$SOFFICE")
      T0=$(date +%s)
      ( cd "$LAB" && node do-jobs.mjs --url "http://127.0.0.1:$PT" --bob .. --jobs "$JD/$s.jsonl" --dir "$N-$s" --out "$D" --family qwen --effort medium \
          --parallel "$PS" --max bob --blender-python "${BPY:-python3}" --blender-route "$BLENDER_ROUTE" --unreal "$UNREAL" --unreal-route "$UNREAL_ROUTE" --world-stop off --search-stop off "${X[@]}" ) </dev/null > "$D/$s-run.log" 2>&1
      ( cd "$LAB" && node $s-score.mjs --runs "$D/$N-$s/runs.jsonl" --out "$D/$s-score" ) > "$D/$s-score.log" 2>&1
      echo $(( $(date +%s) - T0 )) > "$D/$s.secs"; touch "$D/$s.done"
      say "$N $s: $(python3 "$HERE/pick_summary.py" --one "$D" "$N" "$s") in $(( ($(date +%s) - T0) / 60 )) min (card $G)"
      pack
    done
    stop_server
  done
}
# a real Unreal editor holds one level: then one lane
[ "$UNREAL" = real ] && [[ " $SETS " == *" unreal "* ]] && GPUS=1
ALL=($ROWS); PIDS=()
for ((g = 0; g < GPUS; g++)); do
  MINE=(); for ((i = g; i < ${#ALL[@]}; i += GPUS)); do MINE+=("${ALL[$i]}"); done
  [ ${#MINE[@]} -gt 0 ] || continue
  lane "$g" $((PORT + g)) "${MINE[@]}" > "$OUT/lane-$g.log" 2>&1 & PIDS+=($!)
done
for p in "${PIDS[@]}"; do wait "$p"; done
cat "$OUT"/lane-*.log
python3 "$HERE/pick_summary.py" "$OUT" $(for nf in $ROWS; do echo -n "${nf%%=*} "; done) > "$OUT/pick.md" || die "summary"
cat "$OUT/pick.md"; pack
echo "PICK DONE"
