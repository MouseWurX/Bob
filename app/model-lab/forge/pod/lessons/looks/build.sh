#!/usr/bin/env bash
# build.sh WORK OUT [DONE]: the whole question set. WORK holds wiki.db (wikidb.py), titles.txt, skip.txt (kept-out titles), drift.txt (the drift-test texts) and src/ (manuals). About a minute on 4 cores.
# DONE: an answers.jsonl already paid for; its questions are left out.
# OUT/lookup.jsonl = lessons, OUT/heldout.jsonl = the test, never lessons: its Wikipedia articles and settings appear in no lesson, its made-up things are its own.
set -euo pipefail; export PYTHONHASHSEED=0; H=$(cd "$(dirname "$0")" && pwd); W=$1; O=$2; T=$(mktemp -d); mkdir -p "$O"
w() { python3 "$H/gen_wiki.py" "$W/wiki.db" "$T/$1.jsonl" --skip "$W/skip.txt" --seed "$2" --counts "$3" ${4:-} > "$T/$1.log"; }
w w1 101 one=160,two=420 & P1=$!; w w2 102 three=280,four=60,compare=160 & P2=$!; w w3 103 part-one=60,part-two=100,none-one=60,none-two=80,none-three=20,inject-one=60,inject-two=100,inject-three=20 & P3=$!
w wt 104 one=20,two=62,three=10,compare=16,part-one=6,part-two=10,none-one=6,none-two=10,inject-one=6,inject-two=10 "--test --tag=T" & P4=$!
for p in $P1 $P2 $P3 $P4; do wait $p || { cat "$T"/*.log; exit 1; }; done
o() { python3 "$H/gen_own.py" "$T/$1.jsonl" --counts "$2" ${3:-} > "$T/$1.log"; }
o o1 one=30,two=50,three=50,four=30,which=50,gap=50,both-two=40,when=30,when-two=40,part-one=40,part-two=60,none-one=40,none-two=40,clash=130,clash-two=130,settled=70,settled-two=60,inject-one=40,inject-two=60 & P1=$!
o ot one=3,two=5,three=5,four=3,which=5,gap=5,both-two=4,when=3,when-two=4,part-one=4,part-two=6,none-one=4,none-two=4,clash=13,clash-two=13,settled=7,settled-two=6,inject-one=4,inject-two=6 "--test --tag=T" & P2=$!
python3 "$H/gen_docs.py" "$W/src" "$T/d1.jsonl" --counts one=150,both=40,versions=60,compare=30,part=50,none=40,inject=60 --tag=b > "$T/d1.log" & P3=$!
python3 "$H/gen_docs.py" "$W/src" "$T/dt.jsonl" --counts one=15,both=4,versions=6,compare=2,part=5,none=4,inject=6 --test --tag=T > "$T/dt.log" & P4=$!
for p in $P1 $P2 $P3 $P4; do wait $p || { cat "$T"/*.log; exit 1; }; done
cat "$T"/*.log; python3 "$H/join.py" "$T" "$O" "$W/skip.txt" "$W/titles.txt" "$W/drift.txt" ${3:-}; rm -rf "$T"
