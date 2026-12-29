#!/usr/bin/env bash
# kit-common/test-checks.sh (Dec 24): proves checks.sh on any Linux box, with no GPU, no network and no money. The failures of Dec 24 2026 are
# played again: each must stop the run before its expensive step. The cases run at the same time, about 20 seconds in all.
#   bash kit-common/test-checks.sh      -> one line per check and "ALL n CHECKS PASSED", exit 0
set -u
KCDIR=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "${T:?}"' EXIT; PASS=0; FAIL=0
ok() { if eval "$2"; then PASS=$((PASS + 1)); echo "ok   $1"; else FAIL=$((FAIL + 1)); echo "FAIL $1"; fi; }
run() {  # run NAME CAP BODY [ENV...]: $3600 an hour, so a dollar is a second
  local c=$T/$1 cap=$2 body=$3; shift 3; mkdir -p "$c/work" "$c/bin" "$c/drive"
  printf 'say() { echo "$*" >> "$OUT/summary.txt"; }; fail() { say "FAILED $1"; exit 1; }\nsource "$KC/safety.sh"\n[ "${KC_SMALL:-0}" = 1 ] || source "$KC/gate.sh"\n%s\n' "$body" > "$c/stage.sh"
  printf 'source "$KC/safety.sh"; kc_safety_start "$OUT" || exit 9\nbash "%s/stage.sh"; rc=$?; kc_job_saved "$OUT" stage; exit $rc\n' "$c" > "$c/pod.sh"
  ( cd "$c" && env PATH="$c/bin:$PATH" C="$c" KC="$KCDIR" OUT="$c/out" W="$c/work" KC_SCAN="$c/none" CAP_USD="$cap" RATE_USD_H=3600 KC_BILL_START="$(date +%s)" KC_LIVE_SECS=2 KC_WATCH_TICK=1 KC_OPT_TICK=1 \
      KC_LAST_SECS=3 KC_CARD_TICK=0.2 KC_WORK_DIRS= KC_STATE_SECS=1 KC_CAP_MARGIN_USD=5 "$@" bash pod.sh > "$c/log" 2>&1; echo $? > "$c/rc" ) &
}
WENT='echo went-on > "$OUT/big.txt"'
# a card that a program fills: nvidia-smi says what $C/used holds
card() { mkdir -p "$T/$1/bin"; printf '#!/bin/sh\necho "$(cat %s/used 2>/dev/null || echo 900), 81920"\n' "$T/$1" > "$T/$1/bin/nvidia-smi"; chmod +x "$T/$1/bin/nvidia-smi"; }
run facts 60 "umask > \"\$OUT/umask.txt\"; $WENT"
run nozero 60 "$WENT" KC_DEV_ZERO=/nowhere
run nodrive 60 "$WENT" KC_KEEP="$T/nodrive/drive"
run needs 60 "kc_pod_needs disk=999999 ram=1 'py:pip>=1' 'py:no-such-thing' cmd:no-such-program; $WENT"
run enough 60 "kc_pod_needs disk=1 ram=1 cmd:bash; $WENT"
# a 4 GB pod on a bigger machine; the model is 3072 wide
mem() { mkdir -p "$T/$1/cg" "$T/$1/m"; echo ${2:-4294967296} > "$T/$1/cg/memory.max"; echo 1073741824 > "$T/$1/cg/memory.current"; echo "inactive_file 536870912" > "$T/$1/cg/memory.stat"
  echo '{"text_config":{"hidden_size":3072,"num_hidden_layers":10}}' > "$T/$1/m/config.json"; python3 - "$T/$1/m/a.safetensors" "${3:-3072}" <<'PY'
import json, struct, sys
h = json.dumps({"model.embed_tokens.weight": {"dtype": "F16", "shape": [8, int(sys.argv[2])], "data_offsets": [0, 0]}}).encode()
open(sys.argv[1], "wb").write(struct.pack("<Q", len(h)) + h)
PY
}
printf "MemTotal: 134217728 kB\nMemAvailable: 100663296 kB\n" > "$T/meminfo"
SUM="'num_hidden_layers * hidden_size * 180000 / passes'"   # 5.1 GB; at 1536 it would have looked like 2.6
for n in ram rampass ramtyped; do mem $n; done; mem ramwide 4294967296 1536
run ram 60 "kc_ram_plan sums \"\$C/m\" $SUM; $WENT" KC_CGROUP="$T/ram/cg" KC_MEMINFO="$T/meminfo"
run rampass 60 "kc_ram_plan sums \"\$C/m\" $SUM 4; echo \$KC_PASSES > \"\$OUT/passes.txt\"; $WENT" KC_CGROUP="$T/rampass/cg" KC_MEMINFO="$T/meminfo"
run ramtyped 60 "kc_ram_plan sums \"\$C/m\" '10 * 1536 * 180000'; $WENT" KC_CGROUP="$T/ramtyped/cg" KC_MEMINFO="$T/meminfo"
run ramwide 60 "kc_ram_plan sums \"\$C/m\" $SUM 4; $WENT" KC_CGROUP="$T/ramwide/cg" KC_MEMINFO="$T/meminfo"
card oom; run oom 60 "kc_card_proof sums bash -c 'echo out of memory; exit 1'; $WENT"
card tight; run tight 60 "kc_card_proof sums bash -c 'echo 79000 > \$C/used; sleep 1'; $WENT"
card peak; run peak 60 "kc_card_proof sums bash -c 'echo 81000 > \$C/used; sleep 0.6; echo PEAK 60000 of 81920 MiB'; $WENT"
SMALL='kc_small_pass "$C/stage.sh"; kc_plan a=20 b=20; kc_begin a; [ "${KC_SMALL:-0}" = 1 ] || touch "$OUT/full-a"; '
run small 300 "$SMALL [ \"\${KC_SMALL:-0}\" = 1 ] && echo \"\$KC_BIG_W \$W\" > \"\$C/bigw.txt\"; kc_begin b; kc_end; $WENT"
run smallskip 300 "$SMALL [ \"\${KC_SMALL:-0}\" = 1 ] && exit 0; kc_begin b; $WENT"
run smallbad 300 "$SMALL [ \"\${KC_SMALL:-0}\" = 1 ] && exit 4; $WENT"
# a WickTrim whose tools say no
for n in gate prices lists; do mkdir -p "$T/$n/tp"; for f in plan_gate part_sweep; do printf 'import sys\nprint("the tool says stop")\nsys.exit(3)\n' > "$T/$n/tp/$f.py"; done; done
run gate 60 "kc_gate \"\$W/g\" run --types x; $WENT" TP="$T/gate/tp"
run prices 60 "kc_sweep_ok ref im dir prices; $WENT" TP="$T/prices/tp"
run lists 60 "KC_SWEEP=(--dir d); kc_lists_ok ref a.lines; $WENT" TP="$T/lists/tp"
# a few tests don't get past the count, not even in the small pass: it ends there, well, and the real run is stopped by the same check
mkdir -p "$T/count" "$T/smallend"; for n in count smallend; do printf 'a\ta\tQ4_K\t\n' > "$T/$n/map"; : > "$T/$n/scores"; done
PARTS='kc_parts_ok --model "$C" --map "$C/map" --scores "$C/scores"'
run count 60 "$PARTS; $WENT"
run smallend 300 "$SMALL $PARTS; kc_begin b; $WENT"
run smallset 60 "$WENT" KC_SMALL=1
run override 60 "kc_gate \"\$W/g\" require; $WENT" TP="$T/gate/tp" GATE_OVERRIDE='the owner said it is fine'
# the laptop's cap under the kit's: 14 against 40 dollars. What a restart needs is on the drive when it ends, a half-written file is not
KEEP='mkdir -p "$W/state"; kc_state "$W/state"; echo layer1 > "$W/state/1.pt"; sleep 3; echo layer2 > "$W/state/2.pt"; echo half > "$W/state/3.pt.part"; kc_plan a=5; kc_begin a; sleep 96'
run cap 40 "$KEEP" DRIVER_CAP_USD=14 DRIVER_CAP_MIN=999 KC_KEEP="$T/cap/drive" KC_FAKE_DEVICE=drive
run capmin 40 "sleep 1" DRIVER_CAP_USD=99 DRIVER_CAP_MIN=0.4
run capdear 40 "sleep 1" DRIVER_CAP_USD=30 RATE_USD_H=60 KC_CAP_MARGIN_USD=
run bighome 40 'sleep 3; head -c 41943040 /dev/zero > "$OUT/big.gguf"; echo "$(KC_OUT=$OUT kc_home_secs)" > "$OUT/secs.txt"' DRIVER_CAP_USD=99 KC_LIVE_SECS=60
run capok 40 "sleep 1" DRIVER_CAP_USD=50
run odds 60 'mkdir -p "$OUT/gate"; echo x > "$OUT/gate/base.kld"; echo y > "$OUT/gate/gate.json"; sleep 3'
wait
f() { cat "$T/$1/out/$2" 2>/dev/null; }; stopped() { [ "$(cat "$T/$1/rc")" != 0 ] && [ ! -e "$T/$1/out/big.txt" ]; }; went() { [ "$(cat "$T/$1/rc")" = 0 ] && [ -e "$T/$1/out/big.txt" ]; }
ok "a good pod goes on, with the pods' umask" 'went facts && [ "$(f facts umask.txt)" = 0022 ]'
ok "no /dev/zero: refused in the first second" 'stopped nozero && grep -q "/dev/zero" $T/nozero/log'
ok "a 'drive' that is the pod's own disk is refused" 'stopped nodrive && grep -q "own disk" $T/nodrive/log'
ok "everything a pod lacks is said at once" 'stopped needs && f needs STOPPED.txt | grep "disk:" | grep "no-such-thing is not installed" | grep -q "no-such-program is not installed"'
ok "a pod that has what is needed goes on" 'went enough'
ok "a step that needs more memory than the pod's own limit is refused before it starts" 'stopped ram && f ram STOPPED.txt | grep -q "MEMORY: sums takes about 5.1 GB"'
ok "or it is done in as many passes as fit" 'went rampass && [ "$(f rampass passes.txt)" = 2 ]'
ok "a size typed in by hand is refused" 'stopped ramtyped && f ramtyped STOPPED.txt | grep -q "typed-in"'
ok "a config that disagrees with the weights is refused" 'stopped ramwide && f ramwide STOPPED.txt | grep -q "1536 wide"'
ok "a step that runs out of card memory at its real size stops the run" 'stopped oom && f oom STOPPED.txt | grep -q "does not run at its real size"'
ok "a step that only just fits stops the run" 'stopped tight && f tight STOPPED.txt | grep -q "too close"'
ok "a program's own PEAK line is believed over nvidia-smi" 'went peak && f peak budget.txt | grep -q "takes 60000 of 81920"'
ok "the small pass walks every step, then the real run starts" 'went small && [ -e $T/small/out/full-a ] && f small budget.txt | grep -q "every step ran" && [ ! -e $T/small/work/small ]'
ok "the small pass is told where the big model is" '[ "$(cat $T/small/bigw.txt)" = "$T/small/work $T/small/work/small" ]'
ok "a small pass that leaves a step out stops the run" 'stopped smallskip && f smallskip STOPPED.txt | grep -q "never came to: b"'
ok "a small pass that fails stops the run" 'stopped smallbad && [ ! -e $T/smallbad/out/full-a ]'
ok "a gate that says stop ends the kit" 'stopped gate && f gate summary.txt | grep -q "GATE STOPPED"'
ok "prices that were not measured or don't add up end the kit" 'stopped prices && f prices STOPPED.txt | grep -q "^.*PRICES"'
ok "a kit with its own reader stops at the count" 'stopped count && f count STOPPED.txt | grep -q "PARTS CHECK, count"'
ok "the small pass ends at the count, and the real run stops there too" 'stopped smallend && [ -e $T/smallend/out/full-a ] && f smallend budget.txt | grep -q "rightly refused" && f smallend STOPPED.txt | grep -q "PARTS CHECK"'
ok "KC_SMALL set at launch is refused" 'stopped smallset && grep -q "KC_SMALL is set" $T/smallset/log'
ok "GATE_OVERRIDE does nothing" 'stopped override && f override summary.txt | grep -q "GATE STOPPED"'
ok "a list that leaves a matrix out ends the kit" 'stopped lists && f lists STOPPED.txt | grep -q "PLANS"'
ok "the laptop's lower cap is the one that counts, and the run ends itself before it" 'f cap budget.txt | grep -q "Working to \$9.00" && f cap STOPPED.txt | grep -q "CAP:" && [ -s $T/cap/out.done ]'
ok "what a restart needs is on the drive, whole files only" '[ "$(cat $T/cap/drive/state$T/cap/work/state/2.pt)" = layer2 ] && [ -z "$(find $T/cap/drive -name "*.part")" ]'
ok "the laptop's time limit counts too" 'f capmin budget.txt | grep -q "Working to \$19.00"'
ok "a dear pod keeps eight minutes for the way home" 'f capdear budget.txt | grep -q "Working to \$22.00"'
ok "a big file that is not home yet gets its copying time" '[ "$(f bighome secs.txt)" = 5 ]'
ok "a higher cap on the laptop changes nothing" 'f capok budget.txt | grep -q "cap \$40 at"'
ok "the full model's odds stay on the pod, the rest of the gate's folder comes home" 'cat $T/odds/out.live/*.tgz | tar -tzif - 2>/dev/null | grep -q gate.json && ! cat $T/odds/out.live/*.tgz | tar -tzif - 2>/dev/null | grep -q base.kld'
rm -rf "$T/new"; mkdir "$T/new"
ok "a new pod puts the drive's files back" '( KC_OUT=$T/new KC_KEEP=$T/cap/drive; rm -rf $T/cap/work/state; source $KCDIR/safety.sh; kc_state_back > /dev/null; [ "$(cat $T/cap/work/state/1.pt)" = layer1 ] )'
# the kit check
K=$T/check; mkdir -p "$K"; pod='source "$KC/safety.sh"; kc_safety_start "$OUT"; kc_job_saved "$OUT" x; kc_plan a=1; kc_plan_wrap b=1; kc_check_fit'; python3 "$KCDIR/test-once.py" good "$K"
started() { python3 -c 'import json, sys; sys.path.insert(0, sys.argv[1]); import bare_check as b; json.dump(dict(state="passed", files=b.fingerprint(sys.argv[2])), open(sys.argv[2] + "/bare-start.json", "w"))' "$KCDIR" "$1"; }  # the record a bare start leaves: these small kits only try the other rules (test-bare.sh tries this one)
chk() { printf '%s\n%s\n' "$pod" "$1" > "$K/a-pod.sh"; started "$K"; python3 "$KCDIR/safety_check.py" "$K/a-pod.sh"; }
FULL='kc_small_pass x; kc_card_proof s python3 hess_hf.py --try-card; kc_sweep_ok a b c d; python3 plain_plan.py; kc_lists_ok r l'
ok "the kit check passes a kit that asks everything" 'chk "$FULL" > /dev/null'
for x in kc_small_pass kc_card_proof kc_sweep_ok kc_lists_ok; do ok "the kit check refuses one without $x" '! chk "${FULL//$x/true}" > "$K/said" && grep -q "$x" "$K/said"'; done
ok "no reason in words lets the sweep be left out" '! chk "${FULL//kc_sweep_ok/true}
# kc-no-sweep: these prices were measured last week" > /dev/null'
ok "no reason in words lets the gate be left out" 'chk "$FULL; python3 iq_round.py
# kc-no-gate: the owner wants it" > "$K/said"; [ $? != 0 ] && grep -q "rounds a model" "$K/said" && grep -q "kc-no-gate" "$K/said"'
ok "llama.cpp's own --override-kv is no way past the checks" 'chk "export A; llama-imatrix --override-kv a.loops=int:2" > /dev/null'
for x in GATE_OVERRIDE=x GO_ON=1 "x.py --override y" "x.py --once" KC_SMALL=1 "python3 plain_drift.py" "python3 hyplan.py --quantize"; do ok "the kit check refuses $x" '! chk "export A; $x" > /dev/null'; done
ok "a rounding hidden in the kit's Python is found" 'echo "import iq_round" > "$K/x.py"; ! chk "python3 x.py; kc_small_pass x" > "$K/said" && grep -q "rounds a model" "$K/said"; rm "$K/x.py"'
ok "a kit with its own reader passes with the count, the plan and the round check" 'echo "import iq_round" > "$K/x.py"; chk "kc_small_pass x; kc_parts_ok a; python3 hyplan.py --quantize; kc_plan_ok a; kc_round_ok a; python3 x.py" > /dev/null; r=$?; rm "$K/x.py"; [ $r = 0 ]'
PICK='def pick(m): return m\nF="Big-IQ1_M-00001-of-00005.gguf"\nnote="Big IQ1_M"'
ok "a pick() of experts in a kit with one finished file is no planner of sizes" 'printf "$PICK\n" > "$K/x.py"; chk "python3 x.py" > /dev/null; r=$?; rm "$K/x.py"; [ $r = 0 ]'
for x in 'S=["Q4_K_M","Q2_K"]' 'from gguf import GGUFWriter' 'P=json.load(open("prices.json"))' 'S=[f"Q{b}_K" for b in (2,3)]' 'T="MXFP4"'; do ok "a pick() is a planner beside: $x" 'printf "$PICK\n%s\n" "$x" > "$K/x.py"; ! chk "python3 x.py" > "$K/said" && grep -q "makes a plan" "$K/said"; r=$?; rm "$K/x.py"; [ $r = 0 ]'; done
ok "the count and the two stops hold" 'python3 "$KCDIR/test-proof.py" > "$T/proof" || { cat "$T/proof"; false; }'
ok "nothing is paid for twice" 'python3 "$KCDIR/test-once.py" > "$T/once" || { cat "$T/once"; false; }'
ok "the kit check refuses a kit without its question" 'mv "$K/question.json" "$K/q"; ! chk "$FULL" > "$K/said" && grep -q "question.json" "$K/said"; r=$?; mv "$K/q" "$K/question.json"; [ $r = 0 ]'
ok "the kit check refuses plan_gate.py called behind kc_gate's back" 'chk "python3 \"\$P/plan_gate.py\" run --out x" | grep -q "through kc_gate"'
ok "nothing is left running" '! pgrep -f "sleep 96$" > /dev/null'
[ $FAIL = 0 ] && echo "ALL $PASS CHECKS PASSED" || { echo "$FAIL of $((PASS + FAIL)) failed"; for d in "$T"/*/; do [ -f "$d/log" ] && { echo "== $d"; tail -4 "$d/log"; }; done; exit 1; }
