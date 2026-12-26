#!/usr/bin/env bash
# kit.sh DATA OUT_FOLDER: packs the lookup lesson kit. It takes DATA/lookup.jsonl only; the held-out questions never go in.
set -euo pipefail; H=$(cd "$(dirname "$0")" && pwd); D=$1; O=$2; T=$(mktemp -d); K=$T/looklessons-kit; mkdir -p "$K/looks" "$K/data" "$O"
cp "$H"/../{bug,checks,lookup,write,sandbox,term,sum,keydoor,doorcheck}.py "$K/"; cp "$H"/{looks,run,test_looks}.py "$K/looks/"; cp "$D/lookup.jsonl" "$K/data/"
( cd "$K" && sha256sum $(find . -type f | sort) > "$T/sums" && mv "$T/sums" SHA256SUMS ); ( cd "$T" && zip -qrX kit.zip looklessons-kit ); N=looklessons-kit__$(sha256sum "$T/kit.zip" | cut -c1-12).zip; mv "$T/kit.zip" "$O/$N"; rm -rf "$T"; echo "$O/$N"
