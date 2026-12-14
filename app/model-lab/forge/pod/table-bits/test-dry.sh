#!/usr/bin/env bash
# test-dry.sh: the table-bits kit end to end with fake tools (DRY=1): no card, no network, a few seconds. Run from the
# unzipped kit (it needs kit-common beside it). Passes when the pod ends TABLEBITS DONE with all four arms in the summary,
# the copy check passes, the type list keeps the other tensors, and a failed arm is reported and skipped.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
DRY=1 OUT=$D/out W=$D/w KC_SCAN=$D bash "$HERE/table-bits-pod.sh" > "$D/log" 2>&1
ok=1
grep -q 'TABLEBITS DONE' "$D/out/summary.txt" || { echo "FAIL: no TABLEBITS DONE"; ok=0; }
[ "$(tail -n +2 "$D/out/summary.tsv" | wc -l)" = 4 ] || { echo "FAIL: summary.tsv rows"; ok=0; }
grep -q 'copy check OK' "$D/out/summary.txt" || { echo "FAIL: copy check"; ok=0; }
grep -q '^\^per_layer_token_embd\\.weight\$=q3_0$' "$D/w/types-q3_0.txt" && grep -q '^\^blk\\\.0\\\.attn_q\\\.weight\$=q4_k$' "$D/w/types-q3_0.txt" || { echo "FAIL: type list"; cat "$D/w/types-q3_0.txt"; ok=0; }
grep -q 'SAFETY OK' "$D/log" || { echo "FAIL: safety check"; ok=0; }
[ "$(grep -c "^hot " "$D/out/summary.txt")" = 3 ] || { echo "FAIL: hot-row lines"; ok=0; }
D2=$(mktemp -d); DRY=1 DRY_FAIL_Q2_0=1 OUT=$D2/out W=$D2/w KC_SCAN=$D2 bash "$HERE/table-bits-pod.sh" > "$D2/log" 2>&1
grep -q 'ARM q2_0 FAILED' "$D2/out/summary.txt" && grep -q 'TABLEBITS DONE' "$D2/out/summary.txt" || { echo "FAIL: a failed arm should be reported and skipped"; ok=0; }
rm -rf "$D2"
[ $ok = 1 ] && { echo "DRY TEST PASS"; cat "$D/out/summary.tsv"; } || { tail -25 "$D/log"; exit 1; }
