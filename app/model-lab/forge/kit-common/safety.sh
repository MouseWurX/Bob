# kit-common/safety.sh (Dec 3 2026). The ONE place every rental's safety rules live, so a new kit can't miss them.
# Why: the owner, Dec 3: "every day we fix the same issues". Fixes landed in one kit or in memory and the next kit didn't
# have them. cm-her lost 1,101 runs (8.8 h, ~$47) because it packed only at the end and was deleted at its cap. wfs1's
# stage 2 ran 5.8 h (~$6.34) into a folder the fetch list didn't name, so none of it came home.
# Every pod script must:  source "$KC/safety.sh"; kc_safety_start "$OUT" [MORE_OUTPUT_DIRS...]  before its first job,
#                         kc_job_saved "$OUT" "$JOB_ID"                                      after every finished job.
# Pass EVERY output folder of EVERY stage to kc_safety_start (or keep them all under $OUT).
# kc_prelaunch (safety_check.py) and make-kit-zip.sh refuse any kit that doesn't. There is no override key.
# Rules enforced here:
#   1. Dollar cap only: CAP_USD must be set; no per-job or whole-run time limits.
#   2. Save per job: kc_job_saved stamps jobs-saved.txt and refreshes $OUT.ready after EVERY job, not per set.
#   3. Live mirror: every ${KC_LIVE_SECS:-90} s, new or changed files in ALL output folders, plus any other small file
#      the run wrote under ${KC_SCAN:-/workspace} (inputs, downloads, kit and $W skipped), go into an incremental
#      delta $OUT.live/NNNNNN.tgz; $OUT.live.sha changes with each delta. See kc_live_pack.
#   4. Final pack on any exit (done, error, cap stop, stall, kill signal), then $OUT.done with the final checksum.
#   5. The pod never deletes itself; only the laptop deletes, after its copy matches .live.sha.
#   6. Stall watchdog (below).
kc_safety_start() {
  [ -n "${CAP_USD:-}" ] || { echo "SAFETY REFUSED: CAP_USD not set (the dollar cap is the only limit)"; return 1; }
  for v in JOB_TIMEOUT JOB_TIMEOUT_S RUN_TIMEOUT MAX_HOURS MAX_MINUTES; do
    [ -z "${!v:-}" ] || { echo "SAFETY REFUSED: $v is set; kits never time-limit jobs or runs, only CAP_USD"; return 1; }
  done
  [ $# -ge 1 ] || { echo "SAFETY REFUSED: kc_safety_start needs the output folder(s)"; return 1; }
  local d; KC_ROOTS=()
  for d in "$@"; do mkdir -p "$d"; KC_ROOTS+=("$(cd "$d" && pwd)"); done
  KC_OUT=${KC_ROOTS[0]}; : > "$KC_OUT/.kc-start"; printf '%s\n' "${KC_ROOTS[@]}" > "$KC_OUT/.kc-roots"
  echo "$(date -u +%FT%TZ) safety start cap=\$${CAP_USD} live=${KC_LIVE_SECS:-90}s roots=${KC_ROOTS[*]}" >> "$KC_OUT/safety.log"
  ( while sleep "${KC_LIVE_SECS:-90}"; do kc_live_pack; done ) & KC_LIVE_PID=$!
  kc_watchdog & KC_WATCH_PID=$!
  trap 'kc_live_pack; kill $KC_LIVE_PID $KC_WATCH_PID 2>/dev/null; { cat "$KC_OUT.live.sha" 2>/dev/null || echo none; } > "$KC_OUT.done"' EXIT
  trap 'kc_live_pack; exit 143' TERM INT HUP
}
# kc_add_output DIR: a later stage that makes a new output folder registers it (the sweep would catch it anyway).
kc_add_output() { mkdir -p "$1"; KC_ROOTS+=("$(cd "$1" && pwd)"); printf '%s\n' "${KC_ROOTS[@]}" > "$KC_OUT/.kc-roots"; echo "$(date -u +%FT%TZ) add root $1" >> "$KC_OUT/safety.log"; }
# the background loops re-read the roots each tick, so folders added later are packed and watched too
kc_load_roots() { [ -f "$KC_OUT/.kc-roots" ] && mapfile -t KC_ROOTS < "$KC_OUT/.kc-roots"; }
# Files the run wrote outside every listed root (since safety start), so no stage's output is ever left behind.
# Dec 3 fix (gather5: the sweep packed downloads, TACO/Blender job data and the harness tree; 766 MB every 90 s): the
# sweep skips the kit, the work dir $W, KC_EXCLUDE (colon-separated) and input-looking folders, and only takes files
# under KC_STRAY_FILE_MB (default 50). Output that lives under $W must be passed to kc_safety_start/kc_add_output;
# safety_check.py refuses a kit that sets an output folder without doing so.
kc_strays() {
  local scan=${KC_SCAN:-/workspace} r args=() x kit
  [ -d "$scan" ] || return 0
  kit=$(cd "${KC:-.}/.." 2>/dev/null && pwd)
  for r in "${KC_ROOTS[@]}" "$kit" ${W:+"$(cd "$W" 2>/dev/null && pwd)"}; do [ -n "$r" ] && args+=(-path "$r" -prune -o); done
  IFS=: read -ra x <<< "${KC_EXCLUDE:-}"; for r in "${x[@]}"; do [ -n "$r" ] && args+=(-path "$(cd "$r" 2>/dev/null && pwd || echo "$r")" -prune -o); done
  find "$scan" "${args[@]}" \( -name .cache -o -name node_modules -o -name __pycache__ -o -name .git -o -name '.hf*' -o -name pip \
      -o -name venv -o -name .venv -o -iname '*download*' -o -name models -o -name hf -o -name data -o -name datasets -o -name jobs \
      -o -name kit -o -name kit-common -o -name ll -o -name llama.cpp -o -name bob -o -name harness -o -name lab \) -prune \
    -o -type f -newer "$KC_OUT/.kc-start" -size -"${KC_STRAY_FILE_MB:-50}"M ! -path "$KC_OUT.*" ! -name '*.tmp.*' -print 2>/dev/null
}
# Incremental live pack (Dec 3). Each tick packs only files new or changed since the last tick into
# $OUT.live/NNNNNN.tgz and adds a line to $OUT.live/manifest.txt; $OUT.live.sha is the manifest's sha256. Big
# append-only files (*.jsonl, *.log over KC_APPEND_MB, default 4) ship only their new bytes, as <path>.from-<offset>.
# The laptop pulls the new NNNNNN.tgz files and applies them in order with kit-common/kc_unpack.py (no full rebuilds,
# no big downloads). Size guard: strays over KC_STRAY_MAX_MB (default 50) in one tick are left out and named in a
# WARNING line in safety.log and $OUT.live/WARNINGS.txt (declare that folder instead); a whole delta over
# KC_LIVE_WARN_MB (default 100) logs a warning. Declared output is never dropped.
kc_live_pack() {
  local L="$KC_OUT.live" r f sz off seq tmp st n strays_mb strays_new
  [ -d "$KC_OUT" ] || return 0
  mkdir -p "$L"
  ( flock 9
    kc_load_roots
    [ -f "$L/.mark" ] || touch -r "$KC_OUT/.kc-start" "$L/.mark"
    touch "$L/.mark.new"; st="$L/.stage.$BASHPID"; rm -rf "$st"; mkdir -p "$st/c"; : > "$st/whole.lst"; : > "$st/chunk.lst"
    kc_strays > "$KC_OUT/stray-files.txt.$BASHPID"
    if cmp -s "$KC_OUT/stray-files.txt.$BASHPID" "$KC_OUT/stray-files.txt"; then rm -f "$KC_OUT/stray-files.txt.$BASHPID"; strays_new=0
    else mv -f "$KC_OUT/stray-files.txt.$BASHPID" "$KC_OUT/stray-files.txt"; strays_new=1; fi
    strays_mb=$(xargs -r -d '\n' stat -c %s < "$KC_OUT/stray-files.txt" 2>/dev/null | awk '{s+=$1} END{print int(s/1048576)}')
    if [ "$strays_mb" -gt "${KC_STRAY_MAX_MB:-50}" ]; then
      [ "$strays_new" = 1 ] && echo "$(date -u +%FT%TZ) WARNING: ${strays_mb} MB of undeclared files (over KC_STRAY_MAX_MB=${KC_STRAY_MAX_MB:-50}) not packed; declare their folder with kc_add_output. Files: $(head -c 400 "$KC_OUT/stray-files.txt" | tr '\n' ' ')" | tee -a "$KC_OUT/safety.log" >> "$L/WARNINGS.txt"
      : > "$KC_OUT/stray-files.txt.use"
    else cp "$KC_OUT/stray-files.txt" "$KC_OUT/stray-files.txt.use"; fi
    { for r in "${KC_ROOTS[@]}"; do [ -d "$r" ] && find "$r" -type f -newer "$L/.mark" ! -name '*.tmp.*' ! -name stray-files.txt.use; done
      xargs -r -d '\n' -I{} find {} -newer "$L/.mark" < "$KC_OUT/stray-files.txt.use" 2>/dev/null; } | sort -u | while IFS= read -r f; do
      [ -f "$f" ] || continue; sz=$(stat -c %s "$f")
      off=$(awk -F'\t' -v p="$f" '$1==p{o=$2} END{print o+0}' "$L/.offsets" 2>/dev/null); off=${off:-0}
      if [[ "$f" == *.jsonl || "$f" == *.log ]] && [ "$sz" -gt $(( ${KC_APPEND_MB:-4} * 1048576 )) ] && [ "$off" -gt 0 ] && [ "$sz" -ge "$off" ]; then
        mkdir -p "$st/c$(dirname "$f")"; tail -c +$((off + 1)) "$f" | head -c $((sz - off)) > "$st/c$f.from-$off"; echo "${f#/}.from-$off" >> "$st/chunk.lst"
      else echo "${f#/}" >> "$st/whole.lst"; fi
      printf '%s\t%s\n' "$f" "$sz" >> "$st/newoff"
    done
    n=$(( $(wc -l < "$st/whole.lst") + $(wc -l < "$st/chunk.lst") ))
    if [ "$n" -gt 0 ]; then
      seq=$(printf '%06d' $(( $(cat "$L/manifest.txt" 2>/dev/null | wc -l) + 1 ))); tmp="$L/$seq.tgz.tmp.$BASHPID"
      if ! tar -czf "$tmp" -C / -T "$st/whole.lst" -C "$st/c" -T "$st/chunk.lst" 2> "$st/tar.err"; then
        # a file can change while tar reads it (exit 1, archive still whole); anything worse is retried next tick
        if [ $? -gt 1 ] || ! gzip -t "$tmp" 2>/dev/null; then
          echo "$(date -u +%FT%TZ) WARNING: live pack failed, retrying next tick: $(head -c 300 "$st/tar.err")" | tee -a "$KC_OUT/safety.log" >> "$L/WARNINGS.txt"
          rm -rf "$tmp" "$st" "$L/.mark.new" "$KC_OUT/stray-files.txt.use"; exit 0
        fi
      fi
      mv -f "$tmp" "$L/$seq.tgz"; sz=$(stat -c %s "$L/$seq.tgz")
      echo "$seq.tgz $(sha256sum "$L/$seq.tgz" | cut -c1-64) $sz $(date -u +%FT%TZ) files=$n" >> "$L/manifest.txt"
      [ "$sz" -gt $(( ${KC_LIVE_WARN_MB:-100} * 1048576 )) ] && echo "$(date -u +%FT%TZ) WARNING: live delta $seq is $((sz / 1048576)) MB (over KC_LIVE_WARN_MB=${KC_LIVE_WARN_MB:-100})" | tee -a "$KC_OUT/safety.log" >> "$L/WARNINGS.txt"
      sha256sum "$L/manifest.txt" | cut -c1-64 > "$KC_OUT.live.sha"; date -u +%FT%TZ > "$KC_OUT.live.when"
    fi
    # offsets and the mark move on only after a good pack, so a failed tick loses nothing
    [ -s "$st/newoff" ] && { cat "$L/.offsets" 2>/dev/null; cat "$st/newoff"; } | awk -F'\t' '{o[$1]=$2} END{for (k in o) print k "\t" o[k]}' > "$L/.offsets.new" && mv -f "$L/.offsets.new" "$L/.offsets"
    mv -f "$L/.mark.new" "$L/.mark"; rm -rf "$st" "$KC_OUT/stray-files.txt.use"
  ) 9> "$KC_OUT.live.lock"
}
# Stall watchdog (Dec 3; GLM and subagents2 ran to their caps making nothing).
#   Dead stall, ON: nothing in any output folder changed (no log line, no answer, no saved run) for KC_STALL_SECS
#   (default 1800 = 30 min). A slow job that is still writing its log never trips it, so this is not a job time limit.
#   No-saved-run stall, OFF unless KC_NORUN_SECS is set: no kc_job_saved for that long. It CAN stop a slow but
#   working job, which the "never time-limit jobs" rule forbids, so it stays off until the owner says otherwise.
# On a stall: log why, pack, stop the run's children and the run; the exit trap writes .done for the laptop's pull.
kc_watchdog() {
  local me=$BASHPID stall=${KC_STALL_SECS:-1800} norun=${KC_NORUN_SECS:-} why now newest saved
  while sleep "${KC_WATCH_TICK:-60}"; do
    now=$(date +%s); why=; kc_load_roots
    newest=$(find "${KC_ROOTS[@]}" -type f ! -name safety.log ! -name 'stray-files.txt*' -printf '%T@\n' 2>/dev/null | sort -n | tail -1); newest=${newest%.*}
    [ -n "$newest" ] && [ $((now - newest)) -ge "$stall" ] && why="nothing written in the output folders for $((now - newest)) s"
    if [ -z "$why" ] && [ -n "$norun" ]; then
      saved=$(stat -c %Y "$KC_OUT/jobs-saved.txt" 2>/dev/null || stat -c %Y "$KC_OUT/safety.log")
      [ $((now - saved)) -ge "$norun" ] && why="no run saved for $((now - saved)) s"
    fi
    [ -n "$why" ] || continue
    echo "$(date -u +%FT%TZ) STALL: $why; packing and stopping (laptop pulls on .done)" | tee -a "$KC_OUT/safety.log"
    kc_live_pack
    for c in $(pgrep -P $$); do [ "$c" = "$me" ] || [ "$c" = "$KC_LIVE_PID" ] || pkill -TERM -P "$c" 2>/dev/null; [ "$c" = "$me" ] || kill -TERM "$c" 2>/dev/null; done
    kill -TERM $$; exit 0
  done
}
kc_job_saved() {
  local out=$1 id=$2
  echo "$(date -u +%FT%TZ) $id" >> "$out/jobs-saved.txt"
  date -u +%FT%TZ > "$out.ready"
}
# Dec 20 (owner): every GGUF that goes to Hugging Face carries a standard quant type in its name (Q4_K_M, IQ2_XXS, Q8_0,
# MXFP4 ...), our own tags beside it, or the repo page can't tell the quant variants. Call before each upload:
#   kc_hf_name_ok FILE... || stop      (prints each bad name; imatrix files pass)
kc_hf_name_ok() { python3 "$(dirname "${BASH_SOURCE[0]}")/hf_names.py" check "${@##*/}"; }
