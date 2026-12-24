#!/usr/bin/env bash
# proofs-pod.sh (Dec 24 2026): laptop entry for proofs.sh, through kit-common/safety.sh (dollar cap only, live mirror, never deletes its pod).
#   A CPU pod: 16+ vCPU, 64 GB+ RAM, 200 GB disk, a plain Ubuntu 24.04 image, root. SHARD=1, 2, 3 ... is the part of the jobs this pod does. Launcher sets RATE_USD_H. No tokens, no keys, no door: this kit spends no DeepSeek money. Nothing is uploaded.
#   PRELAUNCH=1 CAP_USD=3 bash proofs-kit/proofs-pod.sh     checks only, then the same without PRELAUNCH
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); KC=$K/kit-common; export KC
export OUT=${OUT:-/workspace/proofs-out} W=${W:-/workspace/nl}
if [ "${PRELAUNCH:-0}" = 1 ]; then
  python3 "$KC/safety_check.py" "$0" "$K/proofs-intent.txt" || exit 1
  [ -n "${CAP_USD:-}" ] || { echo "PRELAUNCH REFUSED: set CAP_USD"; exit 1; }
  python3 "$K/links_bug.py" "$K/data" || { echo "PRELAUNCH REFUSED: a download is missing"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
source "$KC/safety.sh"
kc_safety_start "$OUT" || exit 1
export SETUP_SECS=${SETUP_SECS:-300} SHARD=${SHARD:-1} PROVE_SECS=${PROVE_SECS:-7200}
bash "$K/proofs.sh"; rc=$?
kc_job_saved "$OUT" proofs
exit $rc
