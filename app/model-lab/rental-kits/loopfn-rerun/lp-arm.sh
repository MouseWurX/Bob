# lp-arm.sh (Dec 3 2026): the Lamplight arm of the looped Flash-Next rehearsal, sourced by loopfn-pod.sh when LAMPLIGHT=lp.
# The owner wants the Qwen 4 day-one path rehearsed end to end ("On release we don't want to be fumbling"): on release day
# nobody has made a GGUF yet, so this arm makes its own from the release weights, the way day one will:
#   1. Lamplight built from MouseWurX/lamplight lamplight-next + 0176-0178 (lamplight-loop.bundle in this kit), sha checked
#   2. the FP8 base (the same commit the vLLM rows use) -> GGUF Q8_0 with Lamplight's own converter   (background, CPU)
#   3. importance matrix on that Q8_0 (wikitext-2 train, LP_CHUNKS x 512 words, experts on the processor)   (card)
#   4. llama-quantize -> LP_QUANT (IQ1_M = 1.75 bits a weight, the size of the looped DeepSeek claim) with that matrix
#   5. lamplight/tools/loop_adapter_gguf.py adds the SAME add-on bytes the vLLM rows load (2 passes); the add-on stays F32
# Rows then serve that one file: LLAMA_LOOP_PASSES=1 is the plain brain bit for bit (checked in 0177's test), 2 the loop,
# and LLAMA_LOOP_CD=<omega> LoopCD (0178, on every word as the vLLM cd rows). Nothing here is uploaded.
# Every process started here is stopped by lp_stop (the pod's EXIT trap calls it).
LP_REPO=${LP_REPO:-https://github.com/MouseWurX/lamplight.git}
LP_BASE=${LP_BASE:-f6bfa51684fd647f799a9c00eae0f13f77074d11}   # lamplight-next, Lamplight 0188 (Dec 3)
LP_SHA=${LP_SHA:-4ffe580fc1016d99b43e10af1abf5409e607a034}     # + 0176 qwen35-loop, 0177 qwen4exp-loop, 0178 loop-cd
LP_BUNDLE=${LP_BUNDLE:-$HERE/lamplight-loop.bundle}
LP_QUANT=${LP_QUANT:-IQ1_M}; LP_FALLBACK=${LP_FALLBACK:-Q2_K}   # Q2_K needs no matrix: used only if LP_QUANT fails, and said so
LP_CHUNKS=${LP_CHUNKS:-256}; LP_PASSES=${LP_PASSES:-2}
LP_CALIB_REPO=Salesforce/wikitext; LP_CALIB_FILE=wikitext-2-raw-v1/train-00000-of-00001.parquet
LP_BASE_REPO=${LP_BASE_REPO:-Qwen/Qwen3.8-Flash-Next-FP8}
LP_HF_DIR=${LP_HF_DIR:-}            # dry runs: a local HF folder instead of the download
LP_D=$W/lp; LP_LOG=$OUT/lp-make; LP_BG=""
mkdir -p "$LP_D" "$LP_LOG"

lp_build() {   # Lamplight at LP_SHA, with the card if there is one
  if [ -x "$W/ll/build/bin/llama-server" ] && [ "$(cat "$W/ll/.lp-sha" 2>/dev/null)" = "$LP_SHA" ]; then return 0; fi
  rm -rf "$W/ll"
  git init -q "$W/ll" && git -C "$W/ll" remote add origin "$LP_REPO" &&
    git -C "$W/ll" fetch -q --depth 1 origin "$LP_BASE" && git -C "$W/ll" checkout -q FETCH_HEAD || { echo "lamplight fetch failed"; return 1; }
  git -C "$W/ll" fetch -q "$LP_BUNDLE" "+HEAD:refs/heads/lp-loop" && git -C "$W/ll" checkout -q lp-loop || { echo "bundle failed"; return 1; }
  [ "$(git -C "$W/ll" rev-parse HEAD)" = "$LP_SHA" ] || { echo "lamplight sha $(git -C "$W/ll" rev-parse HEAD), want $LP_SHA"; return 1; }
  local cmk=(-DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF)
  if [ "$CUDA" = 1 ]; then
    local a; a=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 | tr -d '. '); [[ "$a" =~ ^[0-9]+$ ]] || a=90
    cmk+=(-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$a)
  fi
  cmake -S "$W/ll" -B "$W/ll/build" "${cmk[@]}" && cmake --build "$W/ll/build" -j "$LP_JOBS" --target llama-server llama-quantize llama-imatrix llama-gguf-split || return 1
  echo "$LP_SHA" > "$W/ll/.lp-sha"
}

lp_rev() {   # the base commit the Lamplight rows pin (all must agree); the pod refuses it unless the vLLM rows got the same
  grep -v '^\s*#' "$MODELS" | awk -F'|' '$4 ~ /convert:.*\+loop/ && $4 !~ /convert:gguf=/ {gsub(/ /, "", $3); print $3}' | sort -u
}
lp_convert() {   # FP8 base -> Q8_0 GGUF (CPU and disk only, so it runs while the vLLM rows hold the card)
  [ -s "$LP_D/fn-q8_0.gguf" ] && [ -f "$LP_D/.q8.done" ] && return 0
  python3 -c 'import sentencepiece, safetensors, torch, transformers' 2>/dev/null ||
    pip install -q --no-deps sentencepiece safetensors >>"$LP_LOG/pip.log" 2>&1   # never torch/transformers: vLLM's own stay
  local src=$LP_HF_DIR
  if [ -z "$src" ]; then
    local rev g; rev=$(lp_rev); g=$(tail -1 "$OUT/gate.txt" 2>/dev/null)
    [[ "$rev" =~ ^[0-9a-f]{40}$ ]] || { echo "the Lamplight rows pin no single base commit: '$rev'"; return 1; }
    [ "$rev" = "$g" ] || { echo "the Lamplight rows pin $rev but the vLLM rows get $g: the two arms would differ by more than the engine"; return 1; }
    echo "base $LP_BASE_REPO commit $rev" > "$LP_LOG/base.txt"
    src=$(HF_HUB_ENABLE_HF_TRANSFER=1 python3 -c "import sys; from huggingface_hub import snapshot_download as s; print(s(sys.argv[1], revision=sys.argv[2]))" "$LP_BASE_REPO" "$rev") || return 1
  fi
  rm -f "$LP_D/fn-q8_0.gguf"
  PYTHONPATH="$W/ll/gguf-py" python3 "${LP_CONVERTER:-$W/ll/convert_hf_to_gguf.py}" "$src" --outtype q8_0 --outfile "$LP_D/fn-q8_0.gguf" ${LP_CONVERT_EXTRA:-} || return 1
  touch "$LP_D/.q8.done"
}

lp_prep_bg() {   # build + convert in the background from the start; lp_file waits for it
  [ "$MOCK" = 1 ] && return 0
  LP_JOBS=${LP_JOBS:-$(( $(nproc) > 8 ? $(nproc) / 2 : $(nproc) ))}
  ( set -o pipefail
    lp_build > "$LP_LOG/build.log" 2>&1 || { echo "build" > "$LP_D/.prep.failed"; exit 1; }
    lp_convert > "$LP_LOG/convert.log" 2>&1 || { echo "convert" > "$LP_D/.prep.failed"; exit 1; }
    touch "$LP_D/.prep.done" ) &
  LP_BG=$!
  say "Lamplight arm: build ${LP_SHA:0:12} and FP8 -> Q8_0 started in the background (lp-make/build.log, convert.log)"
}

lp_stop() {   # hygiene: nothing this arm started outlives the pod script
  [ -n "$LP_BG" ] && kill -0 "$LP_BG" 2>/dev/null && { pkill -P "$LP_BG" 2>/dev/null; kill "$LP_BG" 2>/dev/null; wait "$LP_BG" 2>/dev/null; }
  pkill -f "$W/ll/build/bin/llama-imatrix" 2>/dev/null; pkill -f "$W/ll/build/bin/llama-quantize" 2>/dev/null
  pkill -f "$W/ll/convert_hf_to_gguf.py" 2>/dev/null; pkill -f "loop_adapter_gguf.py" 2>/dev/null
  LP_BG=""
}

lp_calib() {   # wikitext-2 train as plain text (not any held-out job, not Bob's data)
  [ -s "$LP_D/calib.txt" ] && return 0
  if [ -n "${LP_CALIB_TXT:-}" ]; then cp "$LP_CALIB_TXT" "$LP_D/calib.txt"; return; fi
  python3 -c 'import pyarrow' 2>/dev/null || pip install -q pyarrow >>"$LP_LOG/pip.log" 2>&1 || return 1
  python3 - "$LP_CALIB_REPO" "$LP_CALIB_FILE" "$LP_D/calib.txt" <<'PY' || return 1
import sys, pyarrow.parquet as pq
from huggingface_hub import hf_hub_download, HfApi
repo, f, out = sys.argv[1:]
sha = HfApi().dataset_info(repo).sha
t = pq.read_table(hf_hub_download(repo, f, repo_type='dataset', revision=sha)).column('text').to_pylist()
open(out, 'w').write(''.join(t))
print(f'calibration: {repo}@{sha[:12]} {f}, {sum(map(len, t))} characters')
PY
}

lp_file() {   # quant name, row commit -> prints the looped GGUF's path (makes it once; the card must be free: no server running)
  [ -z "$LP_HF_DIR" ] && [ "$2" != "$(lp_rev)" ] && { echo "row commit $2 is not the pinned base $(lp_rev)" >&2; return 1; }
  local q=$1 out="$LP_D/fn-$1-loop$LP_PASSES.gguf"
  [ -s "$out" ] && [ -f "$out.done" ] && { echo "$out"; return 0; }
  [ -f "$LP_D/.make.failed" ] && { echo "this pod's Lamplight file already failed (see lp-make/)" >&2; return 1; }
  # wait for the background build and conversion, with no time limit, while it is alive
  while [ ! -f "$LP_D/.prep.done" ] && [ ! -f "$LP_D/.prep.failed" ] && [ -n "$LP_BG" ] && kill -0 "$LP_BG" 2>/dev/null; do sleep 20; done
  [ -f "$LP_D/.prep.done" ] || { echo "Lamplight prep failed at $(cat "$LP_D/.prep.failed" 2>/dev/null || echo 'an unknown step') (see lp-make/)" >&2; touch "$LP_D/.make.failed"; return 1; }
  local B=$W/ll/build/bin ng=(); [ "$CUDA" = 1 ] && ng=(-ngl 99 -cmoe)
  lp_calib > "$LP_LOG/calib.log" 2>&1 || { echo "calibration text download failed (lp-make/calib.log)" >&2; touch "$LP_D/.make.failed"; return 1; }
  if [ ! -s "$LP_D/imatrix.gguf" ]; then
    "$B/llama-imatrix" -m "$LP_D/fn-q8_0.gguf" -f "$LP_D/calib.txt" -o "$LP_D/imatrix.gguf" -c 512 --chunks "$LP_CHUNKS" "${ng[@]}" \
      > "$LP_LOG/imatrix.log" 2>&1 || { echo "imatrix failed: $(grep -iE 'error|failed' "$LP_LOG/imatrix.log" | head -1)" >&2; touch "$LP_D/.make.failed"; return 1; }
  fi
  # Dec 3 tiny dry run: the matrix has no rows for weights the graph never multiplies through a plain matmul (qwen4exp's
  # output_hc_down/up), and IQ1_M refuses any weight without one. Every such weight (a new brain may have others) stays
  # Q8_0, listed in lp-make/kept-q8.txt. The source is Q8_0, so requantizing must be allowed (it was refused without).
  local qa=(--allow-requantize) qq=$q t
  PYTHONPATH="$W/ll/gguf-py" python3 - "$LP_D/imatrix.gguf" "$LP_D/fn-q8_0.gguf" > "$LP_LOG/kept-q8.txt" <<'PY' || { echo "imatrix coverage check failed" >&2; touch "$LP_D/.make.failed"; return 1; }
import sys, re
from gguf import GGUFReader
have = {t.name.rsplit('.', 1)[0] for t in GGUFReader(sys.argv[1]).tensors}
skip = re.compile(r'(^token_embd|^output\.weight$|ssm_conv1d|norm|loop_)')   # the quantizer picks these itself or never quantizes them
pats = set()
for t in GGUFReader(sys.argv[2]).tensors:
    if t.name.endswith('.weight') and len(t.shape) >= 2 and t.name not in have and not skip.search(t.name):
        pats.add(re.sub(r'^blk\.\d+\.', r'blk\\.[0-9]+\\.', t.name.replace('.weight', '')))
print('\n'.join(sorted(pats)))
PY
  while read -r t; do [ -n "$t" ] && qa+=(--tensor-type "$t=q8_0"); done < "$LP_LOG/kept-q8.txt"
  if ! "$B/llama-quantize" "${qa[@]}" --imatrix "$LP_D/imatrix.gguf" "$LP_D/fn-q8_0.gguf" "$LP_D/fn-$q.gguf" "$q" > "$LP_LOG/quantize-$q.log" 2>&1; then
    echo "LP_QUANT $q failed ($(grep -iE 'error|failed|missing' "$LP_LOG/quantize-$q.log" | head -1)); using $LP_FALLBACK instead" >&2
    qq=$LP_FALLBACK
    "$B/llama-quantize" "${qa[@]}" --imatrix "$LP_D/imatrix.gguf" "$LP_D/fn-q8_0.gguf" "$LP_D/fn-$q.gguf" "$qq" > "$LP_LOG/quantize-$qq.log" 2>&1 || { echo "quantize $qq failed too ($(grep -iE 'failed' "$LP_LOG/quantize-$qq.log" | head -1))" >&2; touch "$LP_D/.make.failed"; return 1; }
  fi
  [ -s "$LP_LOG/kept-q8.txt" ] && echo "kept at Q8_0 (no matrix rows): $(tr '\n' ' ' < "$LP_LOG/kept-q8.txt")" >&2
  [ "${LP_KEEP_Q8:-0}" = 1 ] || rm -f "$LP_D/fn-q8_0.gguf"   # 190 GB back before the looped copy is written
  PYTHONPATH="$W/ll/gguf-py" python3 "$W/ll/lamplight/tools/loop_adapter_gguf.py" --base "$LP_D/fn-$q.gguf" \
    --adapter "${LP_ADAPTER:-$W/adapter/ckpt_final.safetensors}" --meta "${LP_ADAPTER_META:-$W/adapter/ckpt_final.json}" \
    --out "$out" --passes "$LP_PASSES" > "$LP_LOG/loop.log" 2>&1 || { echo "adding the loop failed (lp-make/loop.log)" >&2; touch "$LP_D/.make.failed"; return 1; }
  rm -f "$LP_D/fn-$q.gguf"
  echo "made with Lamplight ${LP_SHA:0:12}: $(cat "$LP_LOG/base.txt" 2>/dev/null || echo "local $LP_HF_DIR") -> Q8_0 -> $qq (imatrix wikitext-2, $LP_CHUNKS chunks) + loop $LP_PASSES passes" > "$out.done"
  echo "$out"
}

# Dec 3 (the owner: "we're going to make it a heretic as well, right?"): does an add-on trained on the stock base still
# help on a Heretic base? Rows "convert:gguf=<file glob>+loop" take a ready GGUF (here the Heretic-2 Flash-Next IQ4_XS that
# the heretic-ab pods ran), pinned to its repo commit, join its parts, and add the same add-on bytes (2 passes).
lp_gguf_file() {   # repo rev glob -> prints the looped GGUF's path
  local repo=$1 rev=$2 glob=$3 tag out
  tag=$(basename "$glob" | sed 's/[-*]*of-[0-9]*\.gguf$//; s/\*//g; s/[^A-Za-z0-9_.-]//g'); out="$LP_D/$tag-loop$LP_PASSES.gguf"
  [ -s "$out" ] && [ -f "$out.done" ] && { echo "$out"; return 0; }
  while [ ! -f "$LP_D/.prep.done" ] && [ ! -f "$LP_D/.prep.failed" ] && [ -n "$LP_BG" ] && kill -0 "$LP_BG" 2>/dev/null; do sleep 20; done
  [ -x "$W/ll/build/bin/llama-gguf-split" ] || { echo "Lamplight build is not there (see lp-make/build.log)" >&2; return 1; }
  local parts; parts=$(HF_HUB_ENABLE_HF_TRANSFER=1 python3 - "$repo" "$rev" "$glob" "$LP_D/dl" <<'PY'
import sys, fnmatch
from huggingface_hub import hf_hub_download, list_repo_files
repo, rev, g, dst = sys.argv[1:]
names = sorted(n for n in list_repo_files(repo, revision=rev) if fnmatch.fnmatch(n, g))
if not names: sys.exit(f'no file in {repo}@{rev} matches {g}')
print('\n'.join(hf_hub_download(repo, n, revision=rev, local_dir=dst) for n in names))
PY
) || return 1
  sha256sum $parts > "$LP_LOG/$tag-parts.sha256"
  local first; first=$(echo "$parts" | head -1)
  if [ "$(echo "$parts" | wc -l)" -gt 1 ]; then
    "$W/ll/build/bin/llama-gguf-split" --merge "$first" "$LP_D/$tag.gguf" > "$LP_LOG/$tag-merge.log" 2>&1 || { echo "joining the parts failed (lp-make/$tag-merge.log)" >&2; return 1; }
    rm -f $parts
  else mv "$first" "$LP_D/$tag.gguf"; fi
  PYTHONPATH="$W/ll/gguf-py" python3 "$W/ll/lamplight/tools/loop_adapter_gguf.py" --base "$LP_D/$tag.gguf" \
    --adapter "${LP_ADAPTER:-$W/adapter/ckpt_final.safetensors}" --meta "${LP_ADAPTER_META:-$W/adapter/ckpt_final.json}" \
    --out "$out" --passes "$LP_PASSES" > "$LP_LOG/$tag-loop.log" 2>&1 || { echo "adding the loop failed (lp-make/$tag-loop.log)" >&2; return 1; }
  rm -f "$LP_D/$tag.gguf"
  echo "made with Lamplight ${LP_SHA:0:12}: $repo@$rev $glob (parts sha256 in lp-make/$tag-parts.sha256) + loop $LP_PASSES passes" > "$out.done"
  echo "$out"
}
