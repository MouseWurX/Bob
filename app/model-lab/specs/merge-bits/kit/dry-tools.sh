#!/usr/bin/env bash
# dry-tools.sh W: fake engine for DRY=1. The converter writes a tiny made-up MoE GGUF (tiny_moe.py), quantize copies its
# input, imatrix writes real per-expert counts (fake_imatrix.py), perplexity writes a stub base or a KLD block, bench a
# speed table. gguf-py comes from GGUF_PY (a Lamplight checkout's gguf-py). cutfold.py, counts.py, sizes.py run for real.
set -euo pipefail
W=$1; HERE=$(cd "$(dirname "$0")" && pwd); B=$W/ll/build/bin
mkdir -p "$B" "$W/text" "$W/ll"
[ -n "${GGUF_PY:-}" ] && ln -sfn "$GGUF_PY" "$W/ll/gguf-py"
PYTHONPATH="$W/ll/gguf-py" python3 "$HERE/tiny_moe.py" "$W/full-bf16.gguf" ${DRY_FUSED:+fused}
printf 'wiki test\n' > "$W/text/wiki.test.raw"; printf 'wiki train %.0s' {1..100} > "$W/text/wiki.train.raw"
python3 -c "import json; [print(json.dumps({'source':'s','job':str(i),'messages':[{'role':'user','content':'hi'},{'role':'assistant','content':'ok'}]})) for i in range(20)]" > "$W/text/lessons.jsonl"
cat > "$B/llama-quantize" <<SH
#!/usr/bin/env bash
a=("\$@"); n=\${#a[@]}; in=\${a[\$((n-4))]}; out=\${a[\$((n-3))]}
[ -n "\${DRY_FAIL_QUANT:-}" ] && [[ "\$out" == *arm* ]] && [[ "\$*" == *iq2_xxs* ]] && { echo "error: fake failure"; exit 1; }
cp "\$in" "\$out" || exit 1; echo "quantized \$in -> \$out (\$*)"
SH
cat > "$B/llama-imatrix" <<SH
#!/usr/bin/env bash
m=; o=; for ((i=1;i<=\$#;i++)); do case \${!i} in -m) j=\$((i+1)); m=\${!j};; -o) j=\$((i+1)); o=\${!j};; esac; done
PYTHONPATH="$W/ll/gguf-py" python3 "$HERE/fake_imatrix.py" "\$m" "\$o"
SH
cat > "$B/llama-perplexity" <<'SH'
#!/usr/bin/env bash
m=; base=; kl=0; for ((i=1;i<=$#;i++)); do case ${!i} in -m) j=$((i+1)); m=${!j};; --kl-divergence-base) j=$((i+1)); base=${!j};; --kl-divergence) kl=1;; --list-devices) echo "CUDA0: fake"; exit 0;; esac; done
if [ $kl = 0 ]; then printf '_logits_' > "$base"; echo "base written"; exit 0; fi
case $m in *cut*) k=0.30;; *fold*) k=0.25;; *) k=0.10;; esac
printf 'Mean    KLD:   %s ±   0.001\nMedian  KLD:   %s\nSame top p: 80.000 ± 0.200 %%\n' $k $k
SH
cat > "$B/llama-bench" <<'SH'
#!/usr/bin/env bash
echo "| model | size | params | backend | ngl | fa | test | t/s |"; echo "| qwen35moe | 20 GiB | 35 B | CUDA | 99 | 1 | pp512 | 2600.00 ± 5 |"; echo "| qwen35moe | 20 GiB | 35 B | CUDA | 99 | 1 | tg128 | 98.00 ± 1 |"
SH
chmod +x "$B"/*
