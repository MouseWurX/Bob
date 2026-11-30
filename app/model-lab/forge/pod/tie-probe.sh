#!/usr/bin/env bash
# Tie probe rental (29 Nov 2026): how far does Qwen3.8-Flash-Next drift when its middle layers share their experts,
# like a looped brain, BEFORE any training? the owner: "Could a standard moe model be turned into a looping model like
# inkling 2 mini?" ... "We could look at flash next maybe?" (scope: Looping Flash-Next scope doc). The owner's 2 AM go
# (Nov 29) covers it, with spend up to the RunPod balance.
# Source: Unsloth's UD-Q4_K_XL (4 parts, 111 GB; the stock brain Bob's REAP cuts used), merged into one file.
# Real expert inputs: llama-act-dump (pod patch 0015) reads the experts' own input (hc_mixed, 2nd of each layer) on
# wikitext-2 train. expert_tie.py lines experts and neurons up, then each variant is written and scored:
#   loop3-average   layers 6-41 share 12 sets of experts (3 passes), each set the average of its 3 lined-up layers
#   loop3-stepwise  the same map, each set the first layer's own experts (no averaging; routers lined up)
#   loop2-average   layers 6-41 share 18 sets (2 passes): the milder cut
#   loop3-nomatch   drift numbers only (no file): the 3-pass average WITHOUT lining up, to show what lining up buys
# Scored by KLD against the source itself on wikitext-2 test (same text and positions for every file), plus perplexity.
# The shared experts are written at q8_0, so the drift is the tying's, not a new rounding's.
# One NVIDIA H200 141 GB (or any card that holds ~100 GB), 128 GB+ RAM (each variant is skipped, not crashed, on a smaller pod), 450 GB container disk, CUDA devel image,
# internet to GitHub + Hugging Face (public, no keys). No time limits on any step; the rental's $ cap is the only stop.
#   bash tie-probe.sh   -> results in $OUT (default /workspace/tie-results), summary in $OUT/summary.txt
# Env: OUT, W, CUDA=1 (0 = processor dry run), SRC_GGUF (a local merged GGUF: no download), BOB_DIR / LL_DIR (dry runs),
#      TEXT_TRAIN / TEXT_TEST, LOOP3 (6:42:3), LOOP2 (6:42:2), ACT_LAYERS (6-41), ACT_PROMPTS (128), ACT_MAX (512),
#      PROBES (1024), KLD_CHUNKS (40), CTX (512), ONLY (variant names, comma-separated), JOBS, BOB_SHA, BOB_BRANCH.
# Uploads nothing. Ends with "TIE DONE" (or "TIE FAILED <step>") in summary.txt. Results are packed after every variant.
set -uo pipefail
OUT=${OUT:-/workspace/tie-results}; W=${W:-/workspace/tie}; CUDA=${CUDA:-1}; JOBS=${JOBS:-$(nproc)}
LOOP3=${LOOP3:-6:42:3}; LOOP2=${LOOP2:-6:42:2}; ACT_LAYERS=${ACT_LAYERS:-6-41}; ACT_PROMPTS=${ACT_PROMPTS:-128}
ACT_MAX=${ACT_MAX:-512}; PROBES=${PROBES:-1024}; KLD_CHUNKS=${KLD_CHUNKS:-40}; CTX=${CTX:-512}; ONLY=${ONLY:-}
BOB_BRANCH=${BOB_BRANCH:-claude/project-thread-anqg88}; BOB_SHA=${BOB_SHA:-}
HF_REPO=unsloth/Qwen3.8-Flash-Next-GGUF; HF_PART1=UD-Q4_K_XL/Qwen3.8-Flash-Next-UD-Q4_K_XL-00001-of-00004.gguf
TAG=b12359
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : > "$S"
say() { echo "$*" | tee -a "$S"; }
fail() { say "TIE FAILED $1"; pack; exit 1; }
step() { echo "=== $(date +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; say "step: $*"; }
gpu() { nvidia-smi --query-gpu=temperature.gpu,clocks.sm,memory.used --format=csv,noheader 2>/dev/null | head -1; }
pack() { tar -czf "$OUT.tgz" -C "$(dirname "$OUT")" "$(basename "$OUT")" 2>/dev/null || true; }
want() { [ -z "$ONLY" ] || [[ ",$ONLY," == *",$1,"* ]]; }

step tools
command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || fail tools
pip install -q numpy scipy huggingface_hub hf_transfer >"$OUT/pip.log" 2>&1 || fail pip
nvidia-smi --query-gpu=name,memory.total,driver_version,temperature.gpu,clocks.sm,compute_cap --format=csv > "$OUT/gpu.txt" 2>&1 || true
# the pod's own memory limit (a container's free shows the host's), else the machine's
ramgb() { local l; l=$(cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null)
  local h=$(( $(awk '/MemTotal/{print $2}' /proc/meminfo) / 1048576 ))
  if [[ "$l" =~ ^[0-9]+$ ]] && [ $((l / 1073741824)) -lt "$h" ]; then echo $((l / 1073741824)); else echo "$h"; fi; }
RAM_GB=$(ramgb)
say "memory limit (cgroup): $(cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null || echo none), machine: $(free -g | awk '/Mem:/{print $2}') GB"
say "card: $(tail -n +2 "$OUT/gpu.txt" | head -1)"; say "RAM: $RAM_GB GB (the pod's limit), disk free: $(df -BG --output=avail "$W" | tail -1), processors: $JOBS"
CMK=(-DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF)
if [ "$CUDA" = 1 ]; then
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || fail "no compute_cap"
  CMK+=(-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH); say "CUDA architecture: $ARCH"
fi

step "Bob $BOB_SHA + llama.cpp $TAG with Lamplight's patches (0166 tied experts) and pod patch 0015 (act-dump)"
if [ -n "${BOB_DIR:-}" ]; then say "Bob from $BOB_DIR (dry run) at $(git -C "$BOB_DIR" rev-parse HEAD)"; else
  [ -n "$BOB_SHA" ] || fail "BOB_SHA not set (the full commit of $BOB_BRANCH the kit was checked with)"
  if [ ! -d "$W/bob/.git" ] || [ "$(git -C "$W/bob" rev-parse HEAD 2>/dev/null)" != "$BOB_SHA" ]; then
    rm -rf "$W/bob"; git init -q "$W/bob" && git -C "$W/bob" remote add origin https://github.com/MouseWurX/Bob.git &&
      git -C "$W/bob" fetch -q --depth 1 origin "$BOB_SHA" && git -C "$W/bob" checkout -q FETCH_HEAD || fail bob-fetch
  fi
  [ "$(git -C "$W/bob" rev-parse HEAD)" = "$BOB_SHA" ] || fail bob-sha
  say "Bob $BOB_BRANCH at $BOB_SHA"; BOB_DIR=$W/bob
fi
POD=$BOB_DIR/app/model-lab/forge/pod
[ -f "$BOB_DIR/app/engine/patches/0166-expert-tie.patch" ] || fail "Bob has no patch 0166 (wrong BOB_SHA)"
[ -n "${LL_DIR:-}" ] && ln -sfn "$LL_DIR" "$W/ll"
if [ ! -x "$W/ll/build/bin/llama-act-dump" ]; then
  rm -rf "$W/ll"; git clone -q --depth 1 --branch "$TAG" https://github.com/ggml-org/llama.cpp.git "$W/ll" || fail llama-clone
  for p in "$BOB_DIR"/app/engine/patches/*.patch "$POD/0015-act-dump.patch"; do git -C "$W/ll" apply "$p" >>"$OUT/patches.log" 2>&1 || fail "patch $(basename "$p")"; done
  cmake -S "$W/ll" -B "$W/ll/build" "${CMK[@]}" >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$JOBS" --target llama-perplexity llama-gguf-split llama-act-dump >"$OUT/build.log" 2>&1 || fail build
fi
B=$W/ll/build/bin; export PYTHONPATH=$W/ll/gguf-py:${PYTHONPATH:-}
say "engine: $(ls "$BOB_DIR"/app/engine/patches/*.patch | wc -l) patches on $TAG + act-dump, build logged in build.log"
NG=(); [ "$CUDA" = 1 ] && NG=(-ngl 99 -fa on)

step "source brain"
SRC=${SRC_GGUF:-$W/flash-next-ud-q4_k_xl.gguf}
if [ ! -s "$SRC" ]; then
  export HF_HUB_ENABLE_HF_TRANSFER=1
  python3 - "$HF_REPO" "$W/parts" > "$OUT/download.txt" 2>&1 <<'PY' || fail download
import sys
from huggingface_hub import HfApi, snapshot_download
sha = HfApi().model_info(sys.argv[1]).sha
snapshot_download(sys.argv[1], revision=sha, local_dir=sys.argv[2], allow_patterns=["UD-Q4_K_XL/*.gguf"])
print(f"{sys.argv[1]} revision {sha}")
PY
  say "$(tail -1 "$OUT/download.txt")"
  (cd "$W/parts/UD-Q4_K_XL" && sha256sum *.gguf) > "$OUT/parts.sha256"
  "$B/llama-gguf-split" --merge "$W/parts/$HF_PART1" "$SRC" > "$OUT/merge.log" 2>&1 || fail merge
  rm -rf "$W/parts"
fi
say "source: $(stat -L -c %s "$SRC") bytes"

step texts
if [ -n "${TEXT_TRAIN:-}" ]; then TR=$TEXT_TRAIN; TE=${TEXT_TEST:-$TEXT_TRAIN}
else
  TR=$W/wiki-train.txt; TE=$W/wiki-test.txt
  python3 - "$W/wiki" "$TR" "$TE" > "$OUT/texts.txt" 2>&1 <<'PY' || fail texts
import os, sys, zipfile
from huggingface_hub import hf_hub_download
os.makedirs(sys.argv[1], exist_ok=True)
z = zipfile.ZipFile(hf_hub_download("ggml-org/ci", "wikitext-2-raw-v1.zip", repo_type="dataset", local_dir=sys.argv[1]))
for split, out in (("train", sys.argv[2]), ("test", sys.argv[3])):
    t = z.read(f"wikitext-2-raw/wiki.{split}.raw").decode("utf-8")
    if len(t) < 100000: sys.exit(f"{split} text is only {len(t)} characters")
    open(out, "w").write(t); print(split, len(t))
PY
fi

kld() {  # kld NAME FILE: KLD against the source's odds, one row in kld.tsv
  local log=$OUT/kld-$1.log
  echo "$(date +%H:%M:%S) $1 card: $(gpu)" >> "$OUT/gpu.log"
  "$B/llama-perplexity" -m "$2" -f "$TE" -c "$CTX" --chunks "$KLD_CHUNKS" "${NG[@]}" --kl-divergence-base "$W/base.kld" --kl-divergence > "$log" 2>&1
  local k t p
  k=$(grep -oP 'Mean\s+KLD:\s+\K-?[\d.]+' "$log" | tail -1); t=$(grep -oP 'Same top p:\s+\K[\d.]+' "$log" | tail -1)
  p=$(grep -oP 'Mean\s+PPL\(Q\)\s*:\s*\K[\d.]+' "$log" | tail -1)
  printf '%s\t%s\t%s\t%s\t%s\n' "$1" "${k:-?}" "${t:-?}" "${p:-?}" "$(stat -L -c %s "$2")" >> "$OUT/kld.tsv"
  say "$1: KLD ${k:-FAILED} same top ${t:-?}% PPL ${p:-?} ($(stat -L -c %s "$2") bytes)"
  [ -n "$k" ]
}

step "the source's own odds (the yardstick) and a self check"
printf 'variant\tKLD\tsame_top_pct\tppl\tbytes\n' > "$OUT/kld.tsv"
"$B/llama-perplexity" -m "$SRC" -f "$TE" -c "$CTX" --chunks "$KLD_CHUNKS" "${NG[@]}" --kl-divergence-base "$W/base.kld" > "$OUT/base.log" 2>&1 || fail base
say "source PPL: $(grep -oP 'Final estimate: PPL = \K[\d.]+' "$OUT/base.log" | tail -1)"
kld source-again "$SRC" || fail self-check
pack

step "real expert inputs (act-dump, layers $ACT_LAYERS)"
python3 - "$TR" "$W/prompts.txt" "$ACT_PROMPTS" <<'PY' || fail prompts
import sys
# whole paragraphs of wikitext-2 train, long enough to fill a prompt; never the test text, never Bob's held-out jobs
# consecutive 3,000-character pieces of wikitext-2 train (about 600 words, more than a 512-word prompt holds), spread
# over the whole text; never the test text, never Bob's held-out jobs
t = ' '.join(open(sys.argv[1]).read().split())
n = int(sys.argv[3]); step = max(3000, len(t) // n)
pieces = [t[i:i + 3000] for i in range(0, len(t) - 3000, step)][:n]
with open(sys.argv[2], 'w') as f:
    for p in pieces: f.write(p + '\n')
print(len(pieces))
PY
LAYERS=$(python3 -c "a,b='$ACT_LAYERS'.split('-'); print(','.join(str(i) for i in range(int(a), int(b)+1)))")
mkdir -p "$W/acts"
[ -s "$W/acts/info.json" ] || "$B/llama-act-dump" -m "$SRC" --act-prompts "$W/prompts.txt" --act-layers "$LAYERS" --act-out "$W/acts" \
  --act-name hc_mixed --act-nth 2 --act-max "$ACT_MAX" -c "$ACT_MAX" "${NG[@]}" > "$OUT/act-dump.log" 2>&1 || fail act-dump
cp "$W/acts/info.json" "$OUT/acts-info.json"; say "inputs: $(cat "$W/acts/info.json")"

variant() {  # variant NAME LOOP INIT NEED_GB [--no-match]: plan (kept per loop), apply, score, delete the file
  local name=$1 loop=$2 init=$3 need=$4 nm=${5:-}; local plan=$OUT/plan-${loop//:/-}${nm:+-nomatch}.json
  want "$name" || { say "$name: skipped (ONLY)"; return 0; }
  # apply keeps every shared expert set at q8_0 plus one group in f32 (estimates from the code, not measured):
  # a pod too small would be killed part way, so say so and go on to the next variant
  [ "$RAM_GB" -ge "$need" ] || { say "$name: skipped (RAM: needs about $need GB, the pod has $RAM_GB)"; return 0; }
  step "$name"
  if [ ! -s "$plan" ]; then
    python3 "$POD/expert_tie.py" plan --gguf "$SRC" --loop "$loop" --acts "$W/acts" --probes "$PROBES" $nm --out "$plan" \
      > "$OUT/plan-$name.log" 2>&1 || { say "$name: plan FAILED (plan-$name.log)"; return 1; }
    python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print('%s: mean drift stepwise %.4f, average %.4f, mean match %.4f (same number %.4f)' % (sys.argv[2], d['mean_drift_stepwise'], d['mean_drift_average'], sum(L['match_mean'] for L in d['layers'].values())/len(d['layers']), sum(L['match_same_index'] for L in d['layers'].values())/len(d['layers'])))" "$plan" "$name" | tee -a "$S"
  fi
  [ "$init" = none ] && { pack; return 0; }
  local f=$W/$name.gguf
  python3 "$POD/expert_tie.py" apply --gguf "$SRC" --plan "$plan" --init "$init" --out "$f" > "$OUT/apply-$name.log" 2>&1 || { say "$name: apply FAILED"; rm -f "$f"; return 1; }
  kld "$name" "$f" || say "$name: KLD FAILED (kld-$name.log)"
  rm -f "$f"; pack
}
variant loop3-average  "$LOOP3" average  80
variant loop3-stepwise "$LOOP3" stepwise 16
variant loop2-average  "$LOOP2" average  100
variant loop3-nomatch  "$LOOP3" none     16 --no-match

step summary
(column -t -s $'\t' "$OUT/kld.tsv" 2>/dev/null || cat "$OUT/kld.tsv") | tee -a "$S"
say "TIE DONE"
pack
