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
run raised 90 "kc_plan a=5 b=10; kc_plan_wrap score=3; kc_begin a; kc_measure b 300; (sleep 4; echo 500 > \"\$OUT/MORE_USD\") & kc_check_fit; echo went-on > \"\$OUT/big.txt\"; kc_left > \"\$OUT/left.txt\"; $SCORE" KC_CAP_MARGIN_USD=1 KC_MORE_TICK=1
run lower 90 "kc_plan a=5 b=300; kc_begin a; echo 50 > \"\$OUT/MORE_USD\"; kc_check_fit; echo went-on > \"\$OUT/big.txt\"" KC_CAP_MARGIN_USD=1 KC_MORE_TICK=1 KC_WAIT_MORE_SECS=5
run midway 14 "kc_plan a=20; kc_plan_wrap score=2; (sleep 3; echo 60 > \"\$OUT/MORE_USD\") & kc_begin a; sleep 17; $SCORE" KC_CAP_MARGIN_USD=1
run norate 60 "kc_plan a=5; kc_check_fit" RATE_USD_H=
wait
f() { cat "$T/$1/out/$2" 2>/dev/null; }
ok "a plan that fits says so, runs and scores" '[ "$(cat $T/fits/rc)" = 0 ] && f fits budget.txt | grep -q "^BUDGET OK" && [ "$(f fits score.txt)" = scored ] && [ ! -e $T/fits/out/OVER-BUDGET.txt ]'
ok "each step's real time is written beside the expected one" 'f fits budget.txt | grep -q "b took .* min (.* expected)"'
ok "a timed step that breaks the cap stops the run before the expensive part, loudly" '[ "$(cat $T/over/rc)" != 0 ] && grep -q "OVER BUDGET" $T/over/log && f over STOPPED.txt | grep -q "OVER BUDGET" && [ -s $T/over/out/OVER-BUDGET.txt ] && [ ! -e $T/over/out/big.txt ]'
ok "over budget, it names the stop it needs, waits, and goes on when the stop is raised" '[ "$(cat $T/raised/rc)" = 0 ] && grep -q "^NEEDS MORE: a stop of" $T/raised/log && f raised budget.txt | grep -q "^CAP RAISED" && [ "$(f raised score.txt)" = scored ] && [ "$(f raised left.txt)" -gt 300 ] && [ ! -e $T/raised/out/STOPPED.txt ]'
ok "a lower stop is not taken for a higher one, and the wait ends by itself" '[ "$(cat $T/lower/rc)" != 0 ] && [ ! -e $T/lower/out/big.txt ] && f lower STOPPED.txt | grep -q "OVER BUDGET" && ! grep -q "CAP RAISED" $T/lower/log'
ok "a stop raised in the middle of a step keeps the run going past the old one" '[ "$(cat $T/midway/rc)" = 0 ] && [ "$(f midway score.txt)" = scored ] && [ ! -e $T/midway/out/STOPPED.txt ]'
ok "extra work is stopped in time and the scoring still happens" '[ "$(f stopopt rc.txt)" = "rc 75" ] && [ "$(f stopopt score.txt)" = scored ] && f stopopt budget.txt | grep -q "^STOPPED more" && [ "$(cat $T/stopopt/rc)" = 0 ]'
ok "extra work that cannot fit is not started" '[ "$(f skipopt rc.txt)" = "rc 75" ] && [ ! -e $T/skipopt/out/ran ] && [ "$(f skipopt score.txt)" = scored ]'
ok "extra work that fits runs, and its own failure is passed on" '[ "$(f goodopt rc.txt | tr "\n" ,)" = "rc 0,rc 1," ] && [ -e $T/goodopt/out/ran ]'
ok "a plan that only fits without its extras goes on, and says so" 'f extra budget.txt | grep -q "fits without the extras" && f extra budget.txt | grep -q "^SKIPPED more" && [ "$(f extra score.txt)" = scored ]'
ok "a step stuck until the cap is ended before it, with what was made packed" 'f stuck STOPPED.txt | grep -q "CAP:" && [ -s $T/stuck/out.done ] && [ $(( $(cat $T/stuck/ended) - $(stat -c %Y $T/stuck/stage.sh) )) -le 16 ]'
ok "no rate from the launcher: a guess, and it says so" 'f norate budget.txt | grep -q "RATE_USD_H is not set"'
mkdir -p "$T/sig/work"; printf 'source "$KC/safety.sh"; kc_safety_start "$OUT" || exit 1\nkc_live_pack() { sleep 2; echo x > "$KC_OUT.live.sha"; }\nexit 1\n' > "$T/sig/pod.sh"
env KC="$KCDIR" OUT="$T/sig/out" W="$T/sig/work" KC_SCAN="$T/sig/none" CAP_USD=60 RATE_USD_H=3600 KC_BILL_START="$(date +%s)" KC_LIVE_SECS=60 bash "$T/sig/pod.sh" > "$T/sig/log" 2>&1 & SIG=$!
for _ in $(seq 50); do [ -s "$T/sig/out/budget.txt" ] && break; sleep .1; done; sleep 1; kill -TERM $SIG; wait $SIG 2>/dev/null
ok "a stop signal in the middle of the last save doesn't cut it off: .done is written" '[ "$(cat $T/sig/out.done 2>/dev/null)" = x ]'
ok "nothing is left running" '! pgrep -f "sleep 9[78]$" > /dev/null'
printf '250000 100000\n' > "$T/cpu"; printf 'max 100000\n' > "$T/cpumax"
ok "threads follow the pod's share of the machine, not the machine" '[ "$(source $KCDIR/budget.sh; KC_CPU_MAX=$T/cpu kc_threads)" = "$(n=$(nproc); echo $((n < 3 ? n : 3)))" ] && [ "$(source $KCDIR/budget.sh; KC_CPU_MAX=$T/cpumax kc_threads)" = "$(nproc)" ]'
mkdir -p "$T/left"; printf 'a\t100\twork\tnow\t%s\n' $(($(date +%s) - 600)) > "$T/left/steps"
ok "a running step that times what is still to come counts all of it, not less what it already took" '( KC_OUT=$T/left KC_STEPS=$T/left/steps; source $KCDIR/budget.sh; kc_measure_left a 900 > /dev/null; n=$(kc_need all); [ $n -ge 895 ] && [ $n -le 900 ] )'
[ $FAIL = 0 ] && echo "ALL $PASS CHECKS PASSED" || { echo "$FAIL of $((PASS + FAIL)) failed"; for d in "$T"/*/; do echo "== $d"; tail -5 "$d/log"; done; exit 1; }
