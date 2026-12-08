#!/usr/bin/env bash
# Extra step after WB DONE on the WickBook pod (8 Dec, the owner: "do it"): int8 books vs float books on WB-R-IQ2_XXS.
# Codes its plan twice (int8 / float books, all else equal) on every card, writes two BF16 twins, KLD both on the run's
# own bases (wiki, tools). Prints every result to stdout. Needs /workspace/wb from the run. About 15 min on 4 cards.
set -uo pipefail
W=${W:-/workspace/wb}; B=$W/ll/build/bin; O=$W/floatbook; CTX=${CTX:-2048}; KLD_CHUNKS=${KLD_CHUNKS:-32}
SHA=${FB_SHA:?set FB_SHA to the Bob commit with wb_floatbook.py}
mkdir -p "$O"; export PYTHONPATH=$W/ll/gguf-py:${PYTHONPATH:-}; export WB_SQUEEZE=$W/bob/app/model-lab/specs/squeeze
curl -fsSL "https://raw.githubusercontent.com/MouseWurX/Bob/$SHA/app/model-lab/forge/pod/wickbook/wb_floatbook.py" -o "$O/wb_floatbook.py" || { echo "FB FAILED fetch"; exit 1; }   # kc-small-download: one 6 KB script
WB=$W/f/WB-R-IQ2_XXS.wb.gguf; [ -s "$WB" ] || { echo "FB FAILED no $WB"; exit 1; }
NGPU=$(nvidia-smi -L | wc -l); P=()
for g in $(seq 0 $((NGPU - 1))); do
  CUDA_VISIBLE_DEVICES=$g python3 "$O/wb_floatbook.py" --work "$W/lab" --wb "$WB" --out "$O" --shard "$g/$NGPU" > "$O/shard-$g.log" 2>&1 & P+=($!)
done
for p in "${P[@]}"; do wait "$p" || { tail -5 "$O"/shard-*.log; echo "FB FAILED coding"; exit 1; }; done
python3 "$O/wb_floatbook.py" --work "$W/lab" --wb "$WB" --out "$O" --merge || { echo "FB FAILED merge"; exit 1; }
cat "$O"/loss-*.tsv | awk -F'\t' '{a += $2; b += $3; n++} END {printf "layer loss (H-weighted, mean of %d parts): int8 books %.6g, float books %.6g\n", n, a / n, b / n}'
g=0; for k in int8 float; do for t in wiki tools; do
  CUDA_VISIBLE_DEVICES=$g "$B/llama-perplexity" -m "$O/$k-twin.gguf" -f "$W/$t-test.txt" -c "$CTX" --chunks "$KLD_CHUNKS" -ngl 99 \
    --kl-divergence-base "$W/base-$t.kld" --kl-divergence > "$O/kld-$k-$t.log" 2>&1 & g=$(( (g + 1) % NGPU ))
done; done; wait
for k in int8 float; do for t in wiki tools; do
  echo "$k books, $t: $(grep -hE 'Mean +KLD:|Median +KLD:|Same top p:' "$O/kld-$k-$t.log" | tr -s ' ' | tr '\n' ' ')"
done; done
echo "FB DONE"
