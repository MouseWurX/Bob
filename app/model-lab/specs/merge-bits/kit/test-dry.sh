#!/usr/bin/env bash
# test-dry.sh: the merge-bits kit end to end with fake engine tools (DRY=1) and a tiny made-up MoE: no card, no network,
# under a minute. Needs torch, numpy and a Lamplight gguf-py (GGUF_PY=<lamplight>/gguf-py). Passes when the pod ends
# MERGEBITS DONE with every arm in the summary, the cut keeps exactly the busiest experts byte for byte, the fold changes
# the kept experts that took others in and blends near twins as near twins, the other tensors are copied unchanged,
# and a failed arm is reported and skipped. Runs twice: separate gate/up experts, then fused gate_up.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); : "${GGUF_PY:?set GGUF_PY to the gguf-py folder of a Lamplight checkout}"
ok=1
for FUSED in "" 1; do
  D=$(mktemp -d)
  DRY=1 DRY_FUSED=$FUSED MB_KEEP_FILES=1 KEEP=8 OUT=$D/out W=$D/w KC_SCAN=$D GGUF_PY=$GGUF_PY bash "$HERE/merge-bits-pod.sh" > "$D/log" 2>&1
  grep -q 'MERGEBITS DONE' "$D/out/summary.txt" || { echo "FAIL ($FUSED): no MERGEBITS DONE"; tail -30 "$D/log"; ok=0; }
  [ "$(tail -n +2 "$D/out/summary.tsv" | awk -F'\t' '$4 != "-"' | wc -l)" = 6 ] || { echo "FAIL ($FUSED): summary rows"; cat "$D/out/summary.tsv"; ok=0; }
  grep -q 'SAFETY OK' "$D/log" || { echo "FAIL ($FUSED): safety check"; ok=0; }
  PYTHONPATH=$GGUF_PY python3 "$HERE/check_cutfold.py" "$D/w/full-bf16.gguf" "$D/w/cut-bf16.gguf" "$D/w/fold-bf16.gguf" "$D/out/counts.json" 8 || ok=0
  rm -rf "$D"
done
D2=$(mktemp -d); DRY=1 DRY_FAIL_QUANT=1 KEEP=8 OUT=$D2/out W=$D2/w KC_SCAN=$D2 GGUF_PY=$GGUF_PY bash "$HERE/merge-bits-pod.sh" > "$D2/log" 2>&1
grep -q 'ARM all-iq2xxs FAILED' "$D2/out/summary.txt" && grep -q 'MERGEBITS DONE' "$D2/out/summary.txt" || { echo "FAIL: a failed arm should be reported and skipped"; tail -20 "$D2/log"; ok=0; }
rm -rf "$D2"
# run 1 (8 Dec): the "all" arms must read the full brain, and full-size files must be freed once no arm needs them
D3=$(mktemp -d); DRY=1 KEEP=8 OUT=$D3/out W=$D3/w KC_SCAN=$D3 GGUF_PY=$GGUF_PY bash "$HERE/merge-bits-pod.sh" > "$D3/log" 2>&1
grep -q 'FAILED' "$D3/out/summary.txt" && { echo "FAIL: an arm failed in the plain run"; grep FAILED "$D3/out/summary.txt"; ok=0; }
grep -q 'quantize-all-iq2xxs' <(ls "$D3/out") && grep -q 'full-bf16.gguf' "$D3/out/quantize-all-iq2xxs.log" || { echo "FAIL: all-iq2xxs did not read full-bf16.gguf"; ok=0; }
grep -q 'arm all-iq2xxs: layer(s) 3 have no imatrix numbers' "$D3/out/summary.txt" && grep -q 'blk\\.3\\.ffn_\.\*_exps=q2_k' "$D3/out/quantize-all-iq2xxs.log" || { echo "FAIL: the MTP-like layer should fall back to q2_k on the IQ2 arm"; ok=0; }
ls "$D3/w"/*-bf16.gguf "$D3/w/full-q8.gguf" 2>/dev/null | grep -q . && { echo "FAIL: full-size files left on disk"; ls "$D3/w"; ok=0; }
rm -rf "$D3"
[ $ok = 1 ] && echo "DRY TEST PASS" || exit 1
