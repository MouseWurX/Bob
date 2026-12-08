#!/usr/bin/env bash
# test-dry.sh: the word-table kit end to end with fake tools (DRY=1): no card, no network, about 10 s. Run from the
# unzipped kit (it needs kit-common beside it). Passes when the pod ends WORDTABLE DONE with all 10 drift rows and the
# three hot-row speed lines, and the safety check passes.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
DRY=1 OUT=$D/out W=$D/w KC_SCAN=$D bash "$HERE/word-table-pod.sh" > "$D/log" 2>&1
ok=1
grep -q 'WORDTABLE DONE' "$D/out/summary.txt" || { echo "FAIL: no WORDTABLE DONE"; ok=0; }
[ "$(tail -n +2 "$D/out/summary.tsv" | wc -l)" = 10 ] || { echo "FAIL: summary.tsv rows: $(tail -n +2 "$D/out/summary.tsv" | wc -l), want 10"; ok=0; }
[ "$(grep -c '^hot ' "$D/out/summary.txt")" = 3 ] || { echo "FAIL: hot-row lines"; ok=0; }
grep -q 'never read' "$D/out/summary.txt" || { echo "FAIL: no skew lines"; ok=0; }
grep -q 'SAFETY OK' "$D/log" || { echo "FAIL: safety check"; ok=0; }
[ $ok = 1 ] && { echo "DRY TEST PASS"; cat "$D/out/summary.tsv"; } || { tail -20 "$D/log"; exit 1; }
