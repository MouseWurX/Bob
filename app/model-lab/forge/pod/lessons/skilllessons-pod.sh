#!/usr/bin/env bash
# skilllessons-pod.sh (Dec 24 2026): laptop entry for skilllessons.sh, through kit-common/safety.sh (dollar cap only, live mirror, never deletes its pod).
#   A CPU pod: 16+ vCPU, 32 GB+ RAM, 80 GB disk, a plain Ubuntu 24.04 image, root. Launcher sets RATE_USD_H. No tokens or keys on the pod, nothing is uploaded.
#   The DeepSeek key stays on the laptop: keydoor.py runs there, and an SSH tunnel brings its port to the pod (ssh -N -R 127.0.0.1:8099:127.0.0.1:8099 POD).
#   PRELAUNCH=1 CAP_USD=2 bash skilllessons-kit/skilllessons-pod.sh     checks only, then the same without PRELAUNCH
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); KC=$K/kit-common; export KC
export OUT=${OUT:-/workspace/skilllessons-out} W=${W:-/workspace/nl}
if [ "${PRELAUNCH:-0}" = 1 ]; then
  python3 "$KC/safety_check.py" "$0" "$K/skilllessons-intent.txt" || exit 1
  [ -n "${CAP_USD:-}" ] || { echo "PRELAUNCH REFUSED: set CAP_USD"; exit 1; }
  python3 "$K/links_skill.py" || { echo "PRELAUNCH REFUSED: a download is missing"; exit 1; }
  echo "PRELAUNCH OK"; exit 0
fi
source "$KC/safety.sh"
kc_safety_start "$OUT" || exit 1
export SETUP_SECS=${SETUP_SECS:-1500} SEED=${SEED:-91} WRITE_SECS=${WRITE_SECS:-4500}
bash "$K/skilllessons.sh"; rc=$?
kc_job_saved "$OUT" skilllessons
exit $rc
