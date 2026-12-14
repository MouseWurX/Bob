#!/usr/bin/env bash
# embed-pod.sh: the laptop's entry for the embedding bake-off kit (Models project, Dec 8 2026).
# Builds Lamplight's llama-server (CUDA) at a pinned commit, fetches two BEIR sets and four small embedding GGUFs through
# kc_download (stall watchdog), then runs bench.py: keyword (BM25) vs each model vs RRF blends, plus size and speed.
# It goes through kit-common/safety.sh: dollar cap only (CAP_USD set by the launcher), 90 s live pack of $OUT, final
# pack and $OUT.done on any exit. It never deletes its pod. Nothing is uploaded anywhere.
#   PRELAUNCH=1 CAP_USD=2 bash embed-kit/embed-pod.sh   -> checks only, runs nothing
#   CAP_USD=2 bash embed-kit/embed-pod.sh
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); KC=$K/kit-common
export OUT=${OUT:-/workspace/embed-results} W=${W:-/workspace/embed}
LL_SHA=${LL_SHA:-e8a2bcb2aaff7a70689459e5a38382284db3d0ba}   # Lamplight 49 (llama.cpp b12359 + our commits)
if [ "${PRELAUNCH:-0}" = 1 ]; then
  python3 "$KC/safety_check.py" "$0" "$K/embed-intent.txt" || exit 1
  [ -n "${CAP_USD:-}" ] || { echo "PRELAUNCH REFUSED: set CAP_USD (the dollar cap is the only limit)"; exit 1; }
  cap=$(sed -n 's/^cap_usd=//p' "$K/embed-intent.txt")
  python3 -c "import sys; sys.exit(float(sys.argv[1]) > float(sys.argv[2]))" "$CAP_USD" "$cap" || { echo "PRELAUNCH REFUSED: cap \$$CAP_USD is over the kit's \$$cap"; exit 1; }
  echo "embed bake-off: Lamplight $LL_SHA, models: $(sed -n 's/^models=//p' "$K/embed-intent.txt"), cap \$$CAP_USD"
  echo "PRELAUNCH OK"; exit 0
fi
source "$KC/safety.sh"
mkdir -p "$OUT" "$W"
kc_safety_start "$OUT" || exit 1
say() { echo "$(date -u +%FT%TZ) $*" | tee -a "$OUT/progress.log"; }
nvidia-smi > "$OUT/gpu.txt" 2>&1 || say "no nvidia-smi"
python3 -c "import numpy" 2>/dev/null || pip install -q numpy > "$OUT/pip.log" 2>&1 || kc_stop "numpy missing and pip failed"

# 1. Lamplight llama-server with CUDA, only the server target
B=$W/ll/build/bin
if [ ! -x "$B/llama-server" ]; then
  command -v cmake >/dev/null && command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq cmake git build-essential >"$OUT/apt.log" 2>&1; } || kc_stop "apt tools"
  rm -rf "$W/ll"; mkdir -p "$W/ll"
  say "fetch Lamplight $LL_SHA"
  ( cd "$W/ll" && git init -q && git remote add origin https://github.com/MouseWurX/Lamplight.git ) || kc_stop "git init"
  kc_download "$W/ll" git -C "$W/ll" fetch -q --depth 1 origin "$LL_SHA" || kc_stop "Lamplight fetch"
  git -C "$W/ll" checkout -q FETCH_HEAD || kc_stop "Lamplight checkout"
  ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 | tr -d .); ARCH=${ARCH:-86}
  say "build llama-server (CUDA arch $ARCH)"
  cmake -S "$W/ll" -B "$W/ll/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_OPENSSL=OFF -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" >"$OUT/cmake.log" 2>&1 &&
    cmake --build "$W/ll/build" -j "$(nproc)" --target llama-server >"$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; kc_stop "build failed"; }
fi
say "llama-server ready"

# 2. Data and models, each through kc_download
python3 -I "$K/bench.py" --server "$B/llama-server" --work "$W/work" --plan-downloads > "$OUT/downloads.tsv" 2>"$OUT/plan.err" || kc_stop "download plan"
while IFS=$'\t' read -r url dest; do
  [ -n "$url" ] || continue
  [ -s "$dest" ] && continue
  say "download $(basename "$dest")"
  kc_download "$W/work" curl -fsSL --retry 3 -o "$dest.part" "$url" && mv "$dest.part" "$dest" || say "download failed: $url"
done < "$OUT/downloads.tsv"

# 3. The bake-off (no lock on a pod; bench.py starts and stops its own llama-server)
say "bench start"
( cd "$W" && python3 -I -u "$K/bench.py" --server "$B/llama-server" --work "$W/work" --no-lock ) > "$OUT/bench.log" 2>&1; rc=$?
cp "$W/work/results.json" "$W/work/results.md" "$OUT/" 2>/dev/null
for f in "$W"/work/*.log; do [ -f "$f" ] && tail -40 "$f" > "$OUT/tail-$(basename "$f")"; done
say "bench exit $rc"
kc_job_saved "$OUT" "embed-bench"
exit $rc
