#!/usr/bin/env bash
# Card size test: the whole pod run in the cloud, no card and no brain (MOCK=1), as the pod runs it otherwise.
# Bob's own installer still downloads and checks the real engine files (Vulkan and CUDA, Lamplight on top) from GitHub.
#   bash dry-run.sh [TIERS] [ARMS]      default: every tier of pods A and E (t08-sim,t12-sim,t24-ampere,tcpu), vulkan,cuda
# Output in $DRY (default /tmp/tier-dry): out/ (rows, summary, table), out.live/ (the launcher's pull), run.log.
# MOCK_LOOP=1 makes the stand-in engine loop on the everyday ask, to show the loop guard.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
DRY=${DRY:-/tmp/tier-dry}; rm -rf "$DRY"; mkdir -p "$DRY"
export GH_API_STANDIN=1 GH_API_STANDIN_CACHE=${GH_API_STANDIN_CACHE:-/tmp/gh-api-standin}
export GH_API_STANDIN_FILES="ggml-org/llama.cpp/b12359/llama-b12359-bin-ubuntu-vulkan-x64.tar.gz,ggml-org/llama.cpp/b12359/llama-b12359-bin-ubuntu-x64.tar.gz,ggml-org/llama.cpp/b12359/llama-b12359-bin-ubuntu-cuda-12.8-x64.tar.gz,MouseWurX/Lamplight/lamplight-51b12359/lamplight-51b12359-linux-x64.tar.gz,MouseWurX/Lamplight/lamplight-54b12359/lamplight-54b12359-linux-x64.tar.gz,MouseWurX/Lamplight/lamplight-55b12359/lamplight-55b12359-linux-x64.tar.gz,MouseWurX/Lamplight/lamplight-56b12359/lamplight-56b12359-linux-x64.tar.gz"
W=$DRY/work OUT=$DRY/out KC_SCAN=$DRY MOCK=1 CAP_USD=${CAP_USD:-1} TIERS=${1:-t08-sim,t12-sim,t24-ampere,tcpu} ARMS=${2:-vulkan,cuda} \
  bash "$HERE/tier-sweep-pod.sh" > "$DRY/run.log" 2>&1
echo "exit $?"; tail -20 "$DRY/out/summary.txt"
