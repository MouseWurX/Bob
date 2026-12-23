#!/usr/bin/env bash
# buglessons-pod.sh (Dec 23 2026): laptop entry for buglessons.sh, through kit-common/safety.sh (dollar cap only, live mirror, never deletes its pod).
#   A CPU pod: 16+ vCPU, 64 GB+ RAM, 200 GB disk, a plain Ubuntu 22.04 or 24.04 image, root. SHARD=1, 2, 3 ... is the part of the jobs this pod does. Launcher sets RATE_USD_H. No tokens or keys on the pod, nothing is uploaded.
#   The DeepSeek key stays on the laptop: keydoor.py runs there, and an SSH tunnel brings its port to the pod (ssh -N -R 127.0.0.1:8099:127.0.0.1:8099 POD).
#   PRELAUNCH=1 CAP_USD=3 bash buglessons-kit/buglessons-pod.sh     checks only, then the same without PRELAUNCH
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); KC=$K/kit-common; export KC
export OUT=${OUT:-/workspace/buglessons-out} W=${W:-/workspace/nl}
if [ "${PRELAUNCH:-0}" = 1 ]; then
  python3 "$KC/safety_check.py" "$0" "$K/buglessons-intent.txt" || exit 1
  [ -n "${CAP_USD:-}" ] || { echo "PRELAUNCH REFUSED: set CAP_USD"; exit 1; }
  python3 "$K/links_bug.py" "$K/data" || { echo "PRELAUNCH REFUSED: a download is missing"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
source "$KC/safety.sh"
kc_safety_start "$OUT" || exit 1
export SETUP_SECS=${SETUP_SECS:-300} SEED=${SEED:-81} SHARD=${SHARD:-1} WRITE_SECS=${WRITE_SECS:-12600}
bash "$K/buglessons.sh"; rc=$?
kc_job_saved "$OUT" buglessons
exit $rc
