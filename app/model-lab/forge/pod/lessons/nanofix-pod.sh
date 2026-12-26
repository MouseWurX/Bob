#!/usr/bin/env bash
# nanofix-pod.sh (Dec 24 2026): laptop entry for nanofix.sh, through kit-common/safety.sh (dollar cap only, live mirror, never deletes its pod).
#   One L40S 48 GB (16 vCPU, 94 GB RAM), 250 GB disk, root, image runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404 (it must be Ubuntu 24.04 with nvcc). Launcher sets RATE_USD_H.
#   No DeepSeek key, no door, no tunnel, no tokens: the model runs on the pod's own card. Nothing is uploaded.
#   PRELAUNCH=1 CAP_USD=3.90 bash nanofix-kit/nanofix-pod.sh     checks only, then the same without PRELAUNCH
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); KC=$K/kit-common; export KC
export OUT=${OUT:-/workspace/nanofix-out} W=${W:-/workspace/nl}
if [ "${PRELAUNCH:-0}" = 1 ]; then
  python3 "$KC/safety_check.py" "$0" "$K/nanofix-intent.txt" || exit 1
  [ -n "${CAP_USD:-}" ] || { echo "PRELAUNCH REFUSED: set CAP_USD"; exit 1; }
  python3 "$K/links_nano.py" "$K" || { echo "PRELAUNCH REFUSED: a download is missing"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
source "$KC/safety.sh"
kc_safety_start "$OUT" || exit 1
bash "$K/nanofix.sh"; rc=$?
kc_job_saved "$OUT" nanofix
exit $rc
