# kit-common/gate.sh: no full rounding run for a plan that would lose (owner, Dec 23 2026, after Glimmer's 3-bit file lost to another
# maker's file of the same size). Source it after safety.sh. It runs WickTrim's plan_gate.py ($TP: src/wicktrim/scripts at a pinned commit).
#
#   kc_gate GATE_DIR run --ref .. --imatrix .. --llama .. --sweep DIR --prices prices.tsv --types my.lines --rival-file RIVAL.gguf .. --seen-text NAME=.. --judge-text wiki=.. code=..
#   (now the input sums; the trial needs those of the layers `plan_gate.py layers --types my.lines --regex` names)
#   kc_gate GATE_DIR trial --ref .. --llama .. --hess ..
#   kc_gate GATE_DIR require --ref ..     <- right before the full rounding, which must use $KC_GATE_PLAN
#
# KC_GATE_PLAN is the plan that was tested. A stop saves everything to $OUT/gate, ends the kit through its own fail(), and says why.
# There is no key to go on in spite of it (owner, Dec 24 2026).
# Needs from the kit: OUT, TP, say, fail. Give it its own steps in kc_plan (Glimmer, 30 B on an A100: about 1500 s for run, 600 for trial).
KC_GATE_PLAN=${KC_GATE_PLAN:-}
kc_gate() {
  local g=$1 what=$2 rc a x own=""; shift 2
  a=("$@")
  for ((x = 0; x < ${#a[@]}; x++)); do [ "${a[x]}" = --types ] && own=${a[x + 1]}; done
  [ "$what" = run ] && KC_GATE_PLAN=$own
  [ "$what" = require ] && a=(--types "$KC_GATE_PLAN" "${a[@]}")
  python3 -u "$TP/plan_gate.py" "$what" --out "$g" "${a[@]}" 2>&1 | tee -a "$OUT/gate.txt"; rc=${PIPESTATUS[0]}
  mkdir -p "$OUT/gate"; ( cd "$g" 2>/dev/null && find . -maxdepth 3 \( -name '*.json' -o -name '*.lines' -o -name '*.tsv' -o -name '*.log' \) -size -20M -exec cp --parents -t "$OUT/gate" {} + )
  case $rc in
    0) say "gate, $what: passed"; return 0;;
    3) kc_small_end "kc_gate $what"; fail "GATE STOPPED THE RUN at '$what' (gate.txt says why; everything measured so far is in gate/)";;
    *) fail "the gate broke at '$what' (gate.txt)";;
  esac
}
