#!/usr/bin/env bash
# kit-common/test-budget.sh (Dec 22): the dry run that proves budget.sh, on any Linux box, with no GPU, no network and no money. A cap of a
# few seconds stands in for one of hours. The cases run at the same time; the whole test takes about half a minute.
#   bash kit-common/test-budget.sh      -> one line per check and "ALL n CHECKS PASSED", exit 0
set -u
KCDIR=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "${T:?}"' EXIT; PASS=0; FAIL=0
ok() { if eval "$2"; then PASS=$((PASS + 1)); echo "ok   $1"; else FAIL=$((FAIL + 1)); echo "FAIL $1"; fi; }
run() {  # run NAME SECONDS_OF_CAP BODY [ENV...]: $3600 an hour, so a dollar is a second
  local c=$T/$1 cap=$2 body=$3; shift 3; mkdir -p "$c/work"
  printf 'source "$KC/safety.sh"\n%s\n' "$body" > "$c/stage.sh"
  printf 'source "$KC/safety.sh"; kc_safety_start "$OUT" || exit 1\nbash "%s/stage.sh"; rc=$?; kc_job_saved "$OUT" stage; exit $rc\n' "$c" > "$c/pod.sh"
  ( cd "$c" && env KC="$KCDIR" OUT="$c/out" W="$c/work" KC_SCAN="$c/none" CAP_USD="$cap" RATE_USD_H=3600 KC_BILL_START="$(date +%s)" KC_LIVE_SECS=2 KC_WATCH_TICK=1 KC_OPT_TICK=1 KC_LAST_SECS=3 \
      KC_WORK_DIRS= "$@" bash pod.sh > "$c/log" 2>&1; echo $? > "$c/rc"; date +%s > "$c/ended" ) &
}
SCORE='kc_begin score; sleep 1; echo scored > "$OUT/score.txt"; kc_end'
run fits 60 "kc_plan a=5 b=10; kc_plan_wrap score=3; kc_begin a; kc_measure b 8; kc_check_fit; kc_begin b; $SCORE"
run over 60 "kc_plan a=5 b=10; kc_plan_wrap score=3; kc_begin a; kc_measure b 300; kc_check_fit; echo went-on > \"\$OUT/big.txt\""
run stopopt 20 "kc_plan more=2; kc_plan_wrap score=4; kc_begin more; kc_opt more 2 sleep 97; echo \"rc \$?\" > \"\$OUT/rc.txt\"; $SCORE"
run skipopt 20 "kc_plan more=2; kc_plan_wrap score=4; kc_opt more 90 touch \"\$OUT/ran\"; echo \"rc \$?\" > \"\$OUT/rc.txt\"; $SCORE"
run goodopt 60 "kc_plan more=2; kc_plan_wrap score=4; kc_opt more 2 touch \"\$OUT/ran\"; echo \"rc \$?\" > \"\$OUT/rc.txt\"; kc_opt more 2 false; echo \"rc \$?\" >> \"\$OUT/rc.txt\"; $SCORE"
run extra 30 "kc_plan a=2; kc_plan_extra more=90; kc_plan_wrap score=4; kc_check_fit; kc_begin a; kc_begin more; kc_opt more 90 sleep 97; $SCORE"
run stuck 12 "kc_plan a=5; kc_plan_wrap score=2; kc_begin a; echo half > \"\$OUT/half.txt\"; sleep 98"
run norate 60 "kc_plan a=5; kc_check_fit" RATE_USD_H=
wait
f() { cat "$T/$1/out/$2" 2>/dev/null; }
ok "a plan that fits says so, runs and scores" '[ "$(cat $T/fits/rc)" = 0 ] && f fits budget.txt | grep -q "^BUDGET OK" && [ "$(f fits score.txt)" = scored ] && [ ! -e $T/fits/out/OVER-BUDGET.txt ]'
ok "each step's real time is written beside the expected one" 'f fits budget.txt | grep -q "b took .* min (.* expected)"'
ok "a timed step that breaks the cap stops the run before the expensive part, loudly" '[ "$(cat $T/over/rc)" != 0 ] && grep -q "OVER BUDGET" $T/over/log && f over STOPPED.txt | grep -q "OVER BUDGET" && [ -s $T/over/out/OVER-BUDGET.txt ] && [ ! -e $T/over/out/big.txt ]'
ok "extra work is stopped in time and the scoring still happens" '[ "$(f stopopt rc.txt)" = "rc 75" ] && [ "$(f stopopt score.txt)" = scored ] && f stopopt budget.txt | grep -q "^STOPPED more" && [ "$(cat $T/stopopt/rc)" = 0 ]'
ok "extra work that cannot fit is not started" '[ "$(f skipopt rc.txt)" = "rc 75" ] && [ ! -e $T/skipopt/out/ran ] && [ "$(f skipopt score.txt)" = scored ]'
ok "extra work that fits runs, and its own failure is passed on" '[ "$(f goodopt rc.txt | tr "\n" ,)" = "rc 0,rc 1," ] && [ -e $T/goodopt/out/ran ]'
ok "a plan that only fits without its extras goes on, and says so" 'f extra budget.txt | grep -q "fits without the extras" && f extra budget.txt | grep -q "^SKIPPED more" && [ "$(f extra score.txt)" = scored ]'
ok "a step stuck until the cap is ended before it, with what was made packed" 'f stuck STOPPED.txt | grep -q "CAP:" && [ -s $T/stuck/out.done ] && [ $(( $(cat $T/stuck/ended) - $(stat -c %Y $T/stuck/stage.sh) )) -le 16 ]'
ok "no rate from the launcher: a guess, and it says so" 'f norate budget.txt | grep -q "RATE_USD_H is not set"'
ok "nothing is left running" '! pgrep -f "sleep 9[78]$" > /dev/null'
printf '250000 100000\n' > "$T/cpu"; printf 'max 100000\n' > "$T/cpumax"
ok "threads follow the pod's share of the machine, not the machine" '[ "$(source $KCDIR/budget.sh; KC_CPU_MAX=$T/cpu kc_threads)" = "$(n=$(nproc); echo $((n < 3 ? n : 3)))" ] && [ "$(source $KCDIR/budget.sh; KC_CPU_MAX=$T/cpumax kc_threads)" = "$(nproc)" ]'
[ $FAIL = 0 ] && echo "ALL $PASS CHECKS PASSED" || { echo "$FAIL of $((PASS + FAIL)) failed"; for d in "$T"/*/; do echo "== $d"; tail -5 "$d/log"; done; exit 1; }
