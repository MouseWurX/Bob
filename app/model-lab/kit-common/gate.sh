# kit-common/gate.sh: no full rounding run for a plan that would lose (owner, Dec 23 2026, after Glimmer's 3-bit file lost to another
# maker's file of the same size). Source it after safety.sh. It runs WickTrim's plan_gate.py ($TP: src/wicktrim/scripts at a pinned commit).
#
#   kc_gate GATE_DIR run --ref .. --imatrix .. --llama .. --err .. --types my.lines --rival rival.lines --plan-text .. --judge-text ..
#   (now the input sums; the trial needs those of the layers `plan_gate.py layers --types my.lines --regex` names)
#   kc_gate GATE_DIR trial --ref .. --llama .. --hess ..
#   kc_gate GATE_DIR require          <- right before the full rounding, which must use $KC_GATE_PLAN
#
# KC_GATE_PLAN is the plan to build: the gate's own when it had to correct the prices. A stop saves everything to $OUT/gate, ends the kit
# through its own fail(), and says why. Going on in spite of it takes GATE_OVERRIDE='the reason, in words', which the owner gives.
# Needs from the kit: OUT, TP, say, fail. Give it its own steps in kc_plan (Glimmer, 30 B on an A100: about 1500 s for run, 600 for trial).
KC_GATE_PLAN=${KC_GATE_PLAN:-}; KC_GATE_LOST=${KC_GATE_LOST:-}
kc_gate() {
  local g=$1 what=$2 rc a x own=""; shift 2
  a=("$@"); [ "$what" = run ] && [ "${KC_SMALL:-0}" = 1 ] && a+=(--rehearse)   # the small pass walks the corrected-prices way too
  for ((x = 0; x < ${#a[@]}; x++)); do [ "${a[x]}" = --types ] && own=${a[x + 1]}; done
  [ "$what" = run ] && KC_GATE_PLAN=$own
  if [ "$what" = trial ] && [ -n "$KC_GATE_LOST" ]; then say "gate: no trial, the plan was already stopped and overridden"; return 0; fi
  [ "$what" = require ] && { a=(--types "$KC_GATE_PLAN"); [ -z "${GATE_OVERRIDE:-}" ] || a+=(--override "$GATE_OVERRIDE"); }
  python3 -u "$TP/plan_gate.py" "$what" --out "$g" "${a[@]}" 2>&1 | tee -a "$OUT/gate.txt"; rc=${PIPESTATUS[0]}
  mkdir -p "$OUT/gate"; ( cd "$g" 2>/dev/null && find . -maxdepth 3 \( -name '*.json' -o -name '*.lines' -o -name '*.tsv' -o -name '*.log' \) -size -20M -exec cp --parents -t "$OUT/gate" {} + )
  [ "$what" = run ] && [ -s "$g/plan.lines" ] && KC_GATE_PLAN=$g/plan.lines
  [ $rc = 3 ] && [ "$what" = require ] && [ "${KC_SMALL:-0}" = 1 ] && { say "gate, require: a rehearsal's gate is refused, as it must be"; return 0; }
  case $rc in
    0) if [ "$what" = require ] && [ -n "${GATE_OVERRIDE:-}" ]; then say "gate: going on, see gate.txt for what was overridden"; else say "gate, $what: passed"; fi; return 0;;
    3) [ "$what" != require ] && [ -n "${GATE_OVERRIDE:-}" ] && { KC_GATE_LOST=1; say "GATE, $what: FAILED, going on because of GATE_OVERRIDE: $GATE_OVERRIDE"; return 0; }
       fail "GATE STOPPED THE RUN at '$what' (gate.txt says why; everything measured so far is in gate/)";;
    *) fail "the gate broke at '$what' (gate.txt)";;
  esac
}
