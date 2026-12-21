#!/usr/bin/env bash
# Dec 21 (laptop runner, Qwen 4 canary 3: the answers score found "0 assistant turns"): Lamplight's llama-perplexity and
# llama-grad-stats tokenize their text without parse_special, so a chat's turn markers (<|im_start|>, <|start|>, [INST])
# are read as plain letters, not as the brain's own marker tokens. Before the build, both read special tokens (wikitext
# holds none, so its numbers don't change). Idempotent; stops if the lines it expects are not there. Asked of Lamplight
# as a --parse-special option; this goes once their tools have it.
#   ll_parse_special.sh LAMPLIGHT_DIR
set -euo pipefail
L=${1:?Lamplight checkout}
p=$L/tools/perplexity/perplexity.cpp g=$L/tools/grad-stats/grad-stats.cpp
if grep -q "common_tokenize(ctx, params.prompt, true);" "$p"; then
  n=$(grep -c "common_tokenize(ctx, params.prompt, true);" "$p"); [ "$n" = 2 ] || { echo "ll_parse_special: $n prompt tokenizations in perplexity.cpp, 2 expected"; exit 1; }
  sed -i 's/common_tokenize(ctx, params.prompt, true);/common_tokenize(ctx, params.prompt, true, true);/' "$p"
fi
grep -c "common_tokenize(ctx, params.prompt, true, true);" "$p" | grep -qx 2 || { echo "ll_parse_special: perplexity.cpp not patched"; exit 1; }
if [ -f "$g" ]; then
  sed -i 's/common_tokenize(ctx, text.substr(pos, end - pos), first, false)/common_tokenize(ctx, text.substr(pos, end - pos), first, true)/' "$g"
  grep -q "common_tokenize(ctx, text.substr(pos, end - pos), first, true)" "$g" || { echo "ll_parse_special: grad-stats.cpp not patched"; exit 1; }
fi
echo "ll_parse_special: llama-perplexity$([ -f "$g" ] && echo " and llama-grad-stats") read special tokens"
