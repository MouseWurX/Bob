#!/usr/bin/env bash
# nemolessons-pod.sh (Dec 23 2026): laptop entry for nemolessons.sh, through kit-common/safety.sh (dollar cap only, live mirror, never deletes its pod).
#   One A100 80 GB, PyTorch CUDA devel image, 16+ vCPU, 96 GB+ RAM, 150 GB disk. Launcher sets RATE_USD_H. No HF_TOKEN needed, nothing is uploaded.
#   PRELAUNCH=1 CAP_USD=4 bash nemolessons-kit/nemolessons-pod.sh     checks only, then the same without PRELAUNCH
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); KC=$K/kit-common; export KC
export OUT=${OUT:-/workspace/nemolessons-out} W=${W:-/workspace/nl}
if [ "${PRELAUNCH:-0}" = 1 ]; then
  python3 "$KC/safety_check.py" "$0" "$K/nemolessons-intent.txt" || exit 1
  [ -n "${CAP_USD:-}" ] || { echo "PRELAUNCH REFUSED: set CAP_USD"; exit 1; }
  python3 "$K/links.py" || { echo "PRELAUNCH REFUSED: a download is missing"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
source "$KC/safety.sh"
kc_safety_start "$OUT" || exit 1
bash "$K/nemolessons.sh"; rc=$?
kc_job_saved "$OUT" nemolessons
exit $rc
