#!/usr/bin/env bash
# kit-common/make-kit-zip.sh KIT_DIR OUT_ZIP JOB.json: starts a kit bare with the laptop's own job (bare_start.sh), then zips a kit with the shared fixes inside it (KIT/kit-common/), so the pod
# script sources the one shared copy. Prints the zip's sha256 and the kit-common version.
set -euo pipefail
KIT=$(cd "$1" && pwd); OUTZ=$(realpath -m "$2"); JOB=$(realpath "${3:?the job.json the laptop will use}"); KC=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cp -r "$KIT" "$T/$(basename "$KIT")"; rm -rf "$T/$(basename "$KIT")/kit-common"
mkdir "$T/$(basename "$KIT")/kit-common"; cp "$KC"/*.py "$KC"/*.sh "$KC"/*.js "$KC"/README.md "$T/$(basename "$KIT")/kit-common/" 2>/dev/null || true
find "$T" -name __pycache__ -prune -exec rm -rf {} +
bash "$KC/bare_start.sh" "$T/$(basename "$KIT")" "$JOB"  # Dec 25: the way the pod starts it; its record goes into the zip
# Dec 3: refuse to zip a kit whose pod scripts don't go through safety.sh
for ps in "$T/$(basename "$KIT")"/*-pod.sh "$T/$(basename "$KIT")"/*/*-pod.sh; do [ -f "$ps" ] || continue; python3 "$KC/safety_check.py" "$ps" || exit 1; done
find "$T" -name __pycache__ -prune -exec rm -rf {} +
rm -f "$OUTZ"; ( cd "$T" && zip -qr "$OUTZ" "$(basename "$KIT")" )
echo "zip $(sha256sum "$OUTZ" | cut -c1-12)  kit-common $( cd "$KC" && sha256sum system-notes.js fold-system.py mock_rules.py harness.sh prelaunch.py format_check.py setup_check.py safety.sh safety_check.py once.py bare_check.py job_check.py bare_start.sh | sha256sum | cut -c1-12)"
