#!/usr/bin/env bash
# KLD on the brain's own answers (Dec 21). The old tool-work KLD (kld_check.sh on calib-test.txt) scored every word of
# the held-out chats, most of them Bob's prompt, tool lists and pasted tool output, which the brain only reads; WickTrim
# aims at the words the brain writes. This scores the same text, same positions, only inside the assistant turns.
#
#   LP=.../llama-perplexity TEXT=calib-test.txt REF=ref-bf16.gguf OUT=out/kld-answers \
#     bash wick-kld-answers.sh NAME=file.gguf [NAME=file.gguf ...]
#
# BASE: the reference's logit file for TEXT. A finished run's $W/kld-base-tools.kld is exactly that (same text, CTX and
# chunks), so pass it to skip the reference run; else it is made from REF (KLD_REF_ON_CARD=1 keeps a big brain whole on
# the cards). Each candidate writes its own logit file (about n_vocab x 2 bytes a scored token: ~16 GB for Qwen 4 at
# 32 x 2048), is scored, and the file is deleted before the next. Writes $OUT/answers.tsv (answers only) and
# $OUT/all.tsv (every position: should match kld_check.sh's tool-work number, a check that the files were read right).
# Measure only: nothing is changed or uploaded. Env: KLD_CHUNKS (32), KLD_CTX (2048), VOCAB (any GGUF of the brain, default REF).
set -uo pipefail
TP=$(cd "$(dirname "$0")" && pwd)
: "${LP:?LP=llama-perplexity}" "${TEXT:?TEXT=calib-test.txt}" "${OUT:?OUT=dir}"
CH=${KLD_CHUNKS:-32} CTX=${KLD_CTX:-2048}
mkdir -p "$OUT"; LDP="$(dirname "$LP"):${LD_LIBRARY_PATH:-}"
BASE=${BASE:-$OUT/base.kld}; VOCAB=${VOCAB:-${REF:-}}
[ -n "$VOCAB" ] || { echo "answers: VOCAB or REF needed (any GGUF of the brain)"; exit 1; }
python3 -c "import gguf" 2>/dev/null || pip install -q gguf >/dev/null 2>&1 || { echo "answers: no gguf python package"; exit 1; }
if [ ! -s "$BASE" ]; then
  : "${REF:?no BASE logit file and no REF to make one}"
  LD_LIBRARY_PATH="$LDP" "$LP" -m "$REF" -f "$TEXT" -c "$CTX" --chunks "$CH" -ngl 999 $( [ "${KLD_REF_ON_CARD:-0}" = 1 ] || echo --n-cpu-moe 999 ) \
    --kl-divergence-base "$BASE.part" > "$OUT/base.log" 2>&1 && mv -f "$BASE.part" "$BASE" || { echo "answers: reference run failed"; tail -3 "$OUT/base.log"; exit 1; }
fi
rc=0
for nc in "$@"; do
  N=${nc%%=*} F=${nc#*=}
  grep -q "^$N	" "$OUT/answers.tsv" 2>/dev/null && { echo "answers: $N already measured"; continue; }
  L=$OUT/cand-$N.kld
  LD_LIBRARY_PATH="$LDP" "$LP" -m "$F" -f "$TEXT" -c "$CTX" --chunks "$CH" -ngl 999 --kl-divergence-base "$L" > "$OUT/cand-$N.log" 2>&1 \
    || { echo "answers: $N logits failed (cand-$N.log)"; tail -3 "$OUT/cand-$N.log"; rm -f "$L"; rc=1; continue; }
  python3 "$TP/wick_kld_answers.py" --vocab "$VOCAB" --base "$BASE" --cand "$N=$L" --out "$OUT/answers.tsv" --all-out "$OUT/all.tsv" 2>&1 | tee -a "$OUT/answers.log" || rc=1
  rm -f "$L"
done
exit $rc
