# kit-common/budget.sh (Dec 22 2026). Will the run fit its dollar cap, and what is saved if it doesn't. safety.sh sources it.
# Why: a head-to-head run spent its whole cap writing files (31 minutes each, nobody had timed one) and stopped before a
# single score. The owner: "fix your shitty kits though".
#   1. A kit says what it will do:   kc_plan build=480 fetch=900 rounding=3000        work, in order, in seconds
#                                    kc_plan_wrap score=900 publish=180              what must still happen before the cap
#                                    kc_plan_extra polish=1200                     good to have, the first to go (run it with kc_opt)
#   2. It times its slow steps on this pod in the first minutes, before the big downloads (kc_quant_trial, a rehearsal), and
#      puts the real numbers in:      kc_measure rounding 4100
#   3. kc_check_fit                   says BUDGET OK or OVER BUDGET. Over: names the stop it needs, waits half an hour for it ($OUT/MORE_USD), then stops
#   4. kc_begin STEP                  before each step (it closes the one before). Every step's real time updates the sum
#   5. kc_opt STEP SECS CMD...        extra work: skipped when it won't fit, stopped when the wrap's time comes. Then score.
#   6. In the background: OVER BUDGET as soon as the sum says so, WRAP UP when only the wrap's time is left ($OUT/WRAP-UP.txt;
#      kc_wrap_now is true), and a last pack KC_LAST_SECS (150) before the cap, so what was measured always comes home.
# Money: RATE_USD_H and CAP_USD from the launcher. The clock starts when the pod did (KC_BILL_START, else the age of process 1).

# the processors this pod may really use: nproc counts the whole machine, a pod's share is in its cgroup, and more threads
# than that only get in each other's way
kc_threads() {
  local n q p; n=$(nproc)
  if [ -r "${KC_CPU_MAX:-/sys/fs/cgroup/cpu.max}" ]; then read -r q p < "${KC_CPU_MAX:-/sys/fs/cgroup/cpu.max}"
  else q=$(cat /sys/fs/cgroup/cpu/cpu.cfs_quota_us 2>/dev/null); p=$(cat /sys/fs/cgroup/cpu/cpu.cfs_period_us 2>/dev/null); fi
  [[ "${q:-}" =~ ^[0-9]+$ ]] && [[ "${p:-}" =~ ^[1-9][0-9]*$ ]] && [ "$q" -gt 0 ] && { q=$(( (q + p - 1) / p )); [ "$q" -lt "$n" ] && n=$q; }
  echo "$n"
}
kc_say() { echo "$*"; echo "$(date -u +%FT%TZ) $*" >> "${KC_OUT:?}/safety.log"; echo "$*" >> "$KC_OUT/budget.txt"; }
kc_budget_start() {
  local age rate=${RATE_USD_H:-} name n
  KC_STEPS=$KC_OUT/.kc-steps; : > "$KC_STEPS"; rm -f "$KC_OUT/.kc-fit" "$KC_OUT/.kc-cap-at" "$KC_OUT/MORE_USD" "$KC_OUT/WRAP-UP.txt" "$KC_OUT/OVER-BUDGET.txt"
  age=$(ps -o etimes= -p 1 2>/dev/null | tr -d ' '); KC_BILL_START=${KC_BILL_START:-$(( $(date +%s) - ${age:-0} ))}
  if ! awk -v r="$rate" 'BEGIN { exit !(r + 0 > 0) }'; then
    # a guess on the high side, by card, so the warning comes early rather than late
    name=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1); n=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | wc -l)
    case "$name" in *H200*) rate=5.5;; *H100*) rate=4;; *A100*) rate=2.2;; "") rate=0.5; n=1;; *) rate=2;; esac
    rate=$(awk -v r="$rate" -v n="$n" 'BEGIN { print r * n }'); kc_say "BUDGET: RATE_USD_H is not set; counting \$$rate an hour for $n x ${name:-no card}. The launcher should set it"
  fi
  KC_RATE=$rate; kc_driver_cap; export KC_STEPS KC_BILL_START KC_RATE
  KC_CAP_AT=$(awk -v s="$KC_BILL_START" -v c="$CAP_USD" -v r="$rate" 'BEGIN { printf "%.0f", s + c / r * 3600 }'); export KC_CAP_AT
  kc_say "BUDGET: cap \$$CAP_USD at \$$rate an hour is $(( (KC_CAP_AT - KC_BILL_START) / 60 )) minutes; $(( ($(date +%s) - KC_BILL_START) / 60 )) used, $(( $(kc_left) / 60 )) left"
  { echo "nproc $(nproc), used $(kc_threads)"; echo "cpu.max $(cat /sys/fs/cgroup/cpu.max 2>/dev/null)"; lscpu 2>/dev/null; free -g 2>/dev/null; } > "$KC_OUT/machine.txt"
  kc_cap_watch & KC_CAP_PID=$!
}
# the cap can be raised while the pod runs (owner, Dec 26: "not to let shit stop"): the laptop writes its new stop for this pod, in dollars, to
# $OUT/MORE_USD. The new end is kept in a file, because the background watch and child scripts hold their own copy of KC_CAP_AT
kc_cap_at() { cat "$KC_OUT/.kc-cap-at" 2>/dev/null || echo "$KC_CAP_AT"; }
kc_left() { echo $(( $(kc_cap_at) - $(date +%s) )); }
kc_margin() { [ -n "${KC_CAP_MARGIN_USD:-}" ] && echo "$KC_CAP_MARGIN_USD" || awk -v r="$KC_RATE" 'BEGIN { m = r * 8 / 60; printf "%.2f", m < 0.25 ? 0.25 : m }'; }
kc_cap_raise() {  # 0 when a higher stop was there and is now used
  local d at; [ -s "$KC_OUT/MORE_USD" ] || return 1; d=$(tr -dc '0-9.' < "$KC_OUT/MORE_USD" 2>/dev/null); [[ "$d" =~ ^[0-9]+([.][0-9]+)?$ ]] || return 1
  at=$(awk -v s="$KC_BILL_START" -v d="$d" -v m="$(kc_margin)" -v r="$KC_RATE" 'BEGIN { printf "%.0f", s + (d - m) / r * 3600 }')
  [ "$at" -gt "$(kc_cap_at)" ] || return 1
  echo "$at" > "$KC_OUT/.kc-cap-at.$BASHPID" && mv -f "$KC_OUT/.kc-cap-at.$BASHPID" "$KC_OUT/.kc-cap-at"; rm -f "$KC_OUT/WRAP-UP.txt"
  kc_say "CAP RAISED: the laptop's stop for this pod is now \$$d; $(( $(kc_left) / 60 )) min left"
}
kc_cap_sync() { KC_CAP_AT=$(kc_cap_at); CAP_USD=$(awk -v s="$KC_BILL_START" -v a="$KC_CAP_AT" -v r="$KC_RATE" 'BEGIN { printf "%.2f", (a - s) / 3600 * r }'); export KC_CAP_AT CAP_USD; }
kc_more_line() {  # the stop to ask for: everything still to come with a tenth on top, and the laptop's margin, up to the next half dollar
  awk -v need="$(kc_need all)" -v r="$KC_RATE" -v b="$KC_BILL_START" -v t="$(date +%s)" -v l="$(kc_last)" -v m="$(kc_margin)" \
    'BEGIN { x = ((t - b) + need * 1.1 + l) / 3600 * r + m; y = int(x * 2); if (y < x * 2) y++; printf "NEEDS MORE: a stop of $%.2f for this pod (now it works to $%s)", y / 2, ENVIRON["CAP_USD"] }'
}
# the list of steps: name, seconds expected, kind (work, wrap, extra), state (todo, now, done), when it began
kc_steps_edit() { ( flock 8; awk -F'\t' -v OFS='\t' "$@" "$KC_STEPS" > "$KC_STEPS.new" && mv -f "$KC_STEPS.new" "$KC_STEPS" ) 8> "$KC_STEPS.lock"; }
kc_plan_add() { local k=$1 s; shift; for s in "$@"; do [[ "$s" =~ ^[A-Za-z0-9_.-]+=[0-9]+$ ]] || { echo "kc_plan: NAME=SECONDS wanted, not $s" >&2; return 2; }; printf '%s\t%s\t%s\ttodo\t0\n' "${s%%=*}" "$([ "${KC_SMALL:-0}" = 1 ] && echo 1 || echo "${s#*=}")" "$k" >> "$KC_STEPS"; done; }
kc_plan() { kc_plan_add work "$@"; }
kc_plan_wrap() { kc_plan_add wrap "$@"; }
kc_plan_extra() { kc_plan_add extra "$@"; }
kc_known() { cut -f1 "$KC_STEPS" | grep -qxF "$1" || { echo "budget: step $1 is not in kc_plan" >&2; return 2; }; }
kc_measure() { kc_known "$1" || return; [ "${KC_SMALL:-0}" = 1 ] && return 0; local s; s=$(awk -v x="$2" 'BEGIN { printf "%.0f", x }'); kc_steps_edit -v n="$1" -v s="$s" '$1 == n { $2 = s } { print }'; echo "BUDGET: $1 takes about $(( (s + 59) / 60 )) min on this pod (timed)" | tee -a "$KC_OUT/budget.txt"; }
# kc_measure_left STEP SECONDS: for a step that is already running and has timed what is still to come of it. kc_measure wants the whole step: given only
# the rest, the time already spent in the step was taken off twice (kit checker, Dec 27: Panoptalisk's trainer, about ten minutes short)
kc_measure_left() {
  local s; kc_known "$1" || return; s=$(awk -F'\t' -v n="$1" -v t="$(date +%s)" '$1 == n { print ($4 == "now" ? t - $5 : 0) }' "$KC_STEPS"); kc_measure "$1" "$(awk -v x="$2" -v s="$s" 'BEGIN { printf "%.0f", x + s }')"
}
kc_end() {
  local now l; now=$(date +%s); l=$(awk -F'\t' -v t="$now" '$4 == "now" { printf "%s took %.1f min (%.1f expected)", $1, (t - $5) / 60, $2 / 60 }' "$KC_STEPS")
  [ -n "$l" ] || return 0
  kc_steps_edit '$4 == "now" { $4 = "done" } { print }'; echo "BUDGET: $l" >> "$KC_OUT/budget.txt"; kc_fit_note
}
kc_begin() { kc_known "$1" || return; kc_cap_sync; kc_end; kc_steps_edit -v n="$1" -v t="$(date +%s)" '$1 == n && $4 == "todo" { $4 = "now"; $5 = t } { print }'; }
# seconds still to come: of the wrap alone (wrap), of all but the extras (must), or of everything (all). A running step counts for what is left of it
kc_need() { awk -F'\t' -v k="$1" -v t="$(date +%s)" '$4 != "done" && (k == "all" || $3 == k || (k == "must" && $3 != "extra")) { x = $2; if ($4 == "now") { x -= t - $5; if (x < 0) x = 0 } s += x } END { printf "%.0f", s }' "$KC_STEPS"; }
kc_reserve() { echo $(( $(kc_need wrap) + $(kc_last) )); }
kc_last() { echo $(( ${KC_LAST_SECS:-150} + $(kc_state_secs) + $(kc_home_secs) )); }  # the last pack, what a restart needs on its way to the drive, and a big file's way home (checks.sh)
kc_fits() { [ $(( $(kc_need all) + ${KC_LAST_SECS:-150} )) -le "$(kc_left)" ]; }
kc_fit_line() {
  awk -v need="$(kc_need all)" -v left="$(kc_left)" -v r="$KC_RATE" -v cap="$CAP_USD" -v b="$KC_BILL_START" -v t="$(date +%s)" -v m="${KC_LAST_SECS:-150}" \
    'BEGIN { sp = (t - b) / 3600 * r; printf "about $%.2f in all ($%.2f spent, %.0f min to go, %.0f min left under the $%s cap)", sp + (need + m) / 3600 * r, sp, need / 60, left / 60, cap }'
}
kc_fit_note() {  # says it once each time the answer changes
  local s; kc_fits && s=OK || s=OVER; [ -s "$KC_STEPS" ] || return 0
  [ "$s" = "$(cat "$KC_OUT/.kc-fit" 2>/dev/null)" ] && return 0
  echo "$s" > "$KC_OUT/.kc-fit"
  if [ $s = OVER ]; then kc_say "OVER BUDGET: the plan needs $(kc_fit_line)"; kc_say "$(kc_more_line)"; echo "$(date -u +%FT%TZ) needs $(kc_fit_line)" >> "$KC_OUT/OVER-BUDGET.txt"
  else kc_say "BUDGET OK: $(kc_fit_line)"; fi
}
kc_check_fit() {  # call it once the slow steps are timed and before the big downloads
  rm -f "$KC_OUT/.kc-fit"; kc_fit_note
  kc_fits && return 0
  [ $(( $(kc_need must) + ${KC_LAST_SECS:-150} )) -le "$(kc_left)" ] && { kc_say "BUDGET: it fits without the extras, so those may be cut"; return 0; }
  # it says what it needs and waits on the pod with its work, so a few dollars more cost no new setup. KC_WAIT_MORE_SECS=0 stops at once
  local until=$(( $(date +%s) + ${KC_WAIT_MORE_SECS:-1800} )) said=0
  while [ "$(date +%s)" -lt "$until" ] && [ "$(kc_left)" -gt $(( $(kc_last) + 60 )) ]; do
    if [ $(( $(date +%s) - said )) -ge 300 ]; then
      said=$(date +%s); kc_say "$(kc_more_line). It needs $(kc_fit_line). Waiting $(( (until - said + 59) / 60 )) min with everything kept: write the new stop to $KC_OUT/MORE_USD"
    fi
    kc_cap_raise; kc_cap_sync; kc_fits && { kc_fit_note; return 0; }
    sleep "${KC_MORE_TICK:-5}"
  done
  kc_stop "OVER BUDGET: stopped early, before the expensive part. It needs $(kc_fit_line). Raise the cap or cut the plan"
}
kc_wrap_now() { [ -e "$KC_OUT/WRAP-UP.txt" ] || { [ -s "$KC_STEPS" ] && [ "$(kc_left)" -le "$(kc_reserve)" ]; }; }
kc_cap_watch() {
  while sleep "${KC_WATCH_TICK:-60}"; do
    kc_cap_raise; kc_cap_sync
    [ -s "$KC_STEPS" ] && kc_fit_note
    if [ -s "$KC_STEPS" ] && [ ! -e "$KC_OUT/WRAP-UP.txt" ] && kc_wrap_now; then
      kc_say "WRAP UP: $(( $(kc_left) / 60 )) min left under the cap, all of it needed to score and save. No more extra work"; date -u +%FT%TZ > "$KC_OUT/WRAP-UP.txt"
    fi
    if [ -s "$KC_OUT/.kc-state" ] && [ $(( $(date +%s) - $(stat -c %Y "$KC_OUT/.kc-state-tick" 2>/dev/null || echo 0) )) -ge "${KC_STATE_SECS:-300}" ]; then touch "$KC_OUT/.kc-state-tick"; kc_state_save & fi
    [ "$(kc_left)" -gt "$(kc_last)" ] || kc_stop "CAP: $(( $(kc_left) / 60 )) min left; saving what there is"
  done
}
# kc_opt STEP SECS CMD...: 0 done, 75 skipped or stopped for time, else the command's own code. A step in the plan keeps its timing
kc_opt() {
  local step=$1 secs=$2 p rc k; shift 2
  if kc_wrap_now || [ $(( secs + $(kc_reserve) )) -gt "$(kc_left)" ]; then kc_say "SKIPPED $step: it needs about $(( (secs + 59) / 60 )) min and only $(( ($(kc_left) - $(kc_reserve)) / 60 )) are free before scoring and saving"; return 75; fi
  "$@" & p=$!
  while kill -0 "$p" 2>/dev/null; do
    sleep "${KC_OPT_TICK:-5}"
    if kc_wrap_now && kill -0 "$p" 2>/dev/null; then
      for k in $(kc_descendants "$p" | tac) "$p"; do kill -TERM "$k" 2>/dev/null; done; wait "$p" 2>/dev/null
      kc_say "STOPPED $step: out of time for extra work; scoring and saving what is finished"; return 75
    fi
  done
  wait "$p"; rc=$?; return $rc
}
# kc_quant_trial LLAMA_QUANTIZE GGUF_PY TYPE: seconds per billion weights on this pod's processors, from a small random brain, in about a
# minute, with the pod's share of threads and, where the machine shows more, with all of those; the faster count goes in
# KC_QUANT_THREADS. Kits multiply the rate by their weights: kc_measure quantize $(kc_quant_secs WEIGHTS)
kc_quant_trial() {
  local d t r all; all=$(nproc); KC_QUANT_RATE=
  for t in $(kc_threads) $([ "$(kc_threads)" = "$all" ] || echo "$all"); do
    d=$(mktemp -d); r=$(PYTHONPATH=$2 python3 "${KC:?}/quant_trial.py" "$1" "$3" "$t" "$d" 2>> "$KC_OUT/quant-trial.log") || r=; rm -rf "${d:?}"; [ -n "$r" ] || continue
    if [ -z "$KC_QUANT_RATE" ] || awk -v a="$r" -v b="$KC_QUANT_RATE" 'BEGIN { exit !(a < b) }'; then KC_QUANT_RATE=$r; KC_QUANT_THREADS=$t; fi
  done
  [ -n "$KC_QUANT_RATE" ] || { kc_say "BUDGET: could not time llama-quantize (quant-trial.log)"; return 1; }
  export KC_QUANT_RATE KC_QUANT_THREADS; kc_say "BUDGET: llama-quantize to $3 takes $KC_QUANT_RATE s per billion weights here, best with $KC_QUANT_THREADS threads"
}
kc_quant_secs() { awk -v r="${KC_QUANT_RATE:?run kc_quant_trial first}" -v w="$1" 'BEGIN { printf "%.0f", r * w / 1e9 }'; }
# kc_have DEST REPO PATH [REVISION]: use a file we already made instead of making it again. Fetches PATH from our Hugging Face repo when it is
# there with its .sha256 beside it and the two agree; else returns 1 and the kit makes it:  kc_have F R P || make F
kc_have() {
  [ -s "$1" ] && return 0
  local d; d=$(dirname "$1")/.have-$$; mkdir -p "$d"
  if kc_download "$d" python3 "${KC:?}/have.py" "$d" "$2" "$3" ${4:+"$4"} >> "$KC_OUT/have.log" 2>&1; then mv -f "$d/$3" "$1"; rm -rf "${d:?}"; kc_say "REUSED $3 from $2"; return 0; fi
  rm -rf "${d:?}"; return 1
}
