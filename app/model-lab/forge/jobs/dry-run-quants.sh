#!/bin/bash
# Dry run of quants-pod.sh the way the card runs it (Dec 6 2026; the owner's rule: dry runs must match the pod). Linux only,
# as root, in a throwaway container: it uses /workspace like the card. Fake Hugging Face (a python module), fake hf
# download, fake Lamplight tarball (converter + cmake that "builds" the tools), fake calibration text. The real
# safety.sh runs: live pack, stall watchdog, out.done.
#   bash dry-run-quants.sh good     every step, files "uploaded" and checked, status done, out.done written
#   bash dry-run-quants.sh oldlayout  like good, with a Lamplight from before it moved llama.cpp into its own folder
#   bash dry-run-quants.sh crawl    the download crawls: stopped with the reason, out.done written
#   bash dry-run-quants.sh stall    a step hangs writing nothing: safety.sh's watchdog stops it
#   bash dry-run-quants.sh badup    the upload check fails: stopped before any download
#   bash dry-run-quants.sh cut      a cut (Bob's real cutter on a real tiny MoE file, counted on lessons the fake PC
#                                   sends), then the fake PC picks "both": uploaded, downloaded with a broken first try
#                                   (resumed with Range), checked by sha256, "done" posted, status done
#   bash dry-run-quants.sh cutwait  a cut with no upload repo where nobody picks: stopped after wait_min, the reason given
set -u
CASE=${1:-good}; HERE=$(cd "$(dirname "$0")" && pwd); KITSRC=$(cd "$HERE/.." && pwd)
[ "$(id -u)" = 0 ] || { echo "run as root in a throwaway container"; exit 2; }
rm -rf /workspace /tmp/qdry; mkdir -p /workspace/kit/kit-common /tmp/qdry/bin /tmp/qdry/py/huggingface_hub /tmp/qdry/hub
# Lamplight's tarball: llama.cpp in its own folder (since 23 Dec 2026), or at the top as before (case "oldlayout")
LLSRC=/tmp/qdry/ll/llama.cpp; [ "$CASE" = oldlayout ] && LLSRC=/tmp/qdry/ll; mkdir -p "$LLSRC"; touch "$LLSRC/CMakeLists.txt"
cp "$HERE/quants-pod.sh" "$HERE/cut-pod.mjs" /workspace/kit/; cp "$KITSRC/../../src/lab-gguf.js" /workspace/kit/; cp "$KITSRC/kit-common/safety.sh" "$KITSRC/kit-common/hf_names.py" /workspace/kit/kit-common/
cp "$HERE/dry-make-moe.mjs" /tmp/qdry/
# node for the cutter, packed the way nodejs.org packs it (one top folder)
NODE_HOME=$(dirname "$(dirname "$(command -v node)")"); tar cJf /tmp/qdry/node.txz -C "$(dirname "$NODE_HOME")" "$(basename "$NODE_HOME")" --exclude='*/lib/node_modules/*' 2>/dev/null
# fake Hugging Face: files live in /tmp/qdry/hub/<repo>/
cat > /tmp/qdry/py/huggingface_hub/__init__.py <<'PY'
import os, shutil
HUB = '/tmp/qdry/hub'
class _S:
    def __init__(s, n, z): s.rfilename, s.size = n, z
class _I:
    def __init__(s, sib): s.siblings = sib
class HfApi:
    def create_repo(s, repo, **k):
        if os.environ.get('DRY_BADUP'): raise RuntimeError('403 Forbidden: you can not write to this repo')
        os.makedirs(f'{HUB}/{repo}', exist_ok=True)
    def upload_file(s, path_or_fileobj, path_in_repo, repo_id, **k):
        d = f'{HUB}/{repo_id}'; os.makedirs(d, exist_ok=True)
        if isinstance(path_or_fileobj, bytes): open(f'{d}/{path_in_repo}', 'wb').write(path_or_fileobj)
        else: shutil.copy(path_or_fileobj, f'{d}/{path_in_repo}')
    def model_info(s, repo, revision='main', files_metadata=False):
        d = f'{HUB}/{repo}'
        if repo.startswith('Qwen/'): return _I([_S('model-00001.safetensors', 3000000), _S('config.json', 10)])
        return _I([_S(f, os.path.getsize(f'{d}/{f}')) for f in os.listdir(d)])
def hf_hub_download(repo, f, **k): return f'{HUB}/{repo}/{f}'
PY
# fake hf download: writes the brain, fast or crawling
cat > /tmp/qdry/bin/hf <<'SH'
#!/bin/bash
d=$(echo "$@" | sed -n 's/.*--local-dir \([^ ]*\).*/\1/p'); mkdir -p "$d"
if [ -n "${DRY_CRAWL:-}" ]; then for i in $(seq 1 600); do head -c 1000 /dev/zero >> "$d/model-00001.safetensors"; sleep 1; done
else head -c 3000000 /dev/urandom > "$d/model-00001.safetensors"; echo '{}' > "$d/config.json"; fi
SH
printf '#!/bin/bash\nexit 0\n' > /tmp/qdry/bin/pip
# fake cmake: "builds" the tools as small scripts
cat > /tmp/qdry/bin/cmake <<'SH'
#!/bin/bash
for a in "$@"; do case $a in -B) next=b;; *) [ "${next:-}" = b ] && B=$a; next=;; esac; done
if [ "$1" = "-S" ] && [ ! -f "$2/CMakeLists.txt" ]; then echo "CMake Error: $2 has no CMakeLists.txt"; exit 1; fi
if [ "$1" = "--build" ]; then B=$2; mkdir -p "$B/bin"
  printf '#!/bin/bash\nif [ -n "${DRY_STALL:-}" ]; then sleep 600; fi\na=("$@"); n=${#a[@]}; head -c 1000000 "${a[n-3]}" > "${a[n-2]}"; echo "quantized to ${a[n-1]}"\n' > "$B/bin/llama-quantize"
  printf '#!/bin/bash\nwhile [ "$1" != "-o" ]; do shift; done; case $2 in *counts*) node /tmp/qdry/dry-make-moe.mjs counts "$2";; *) echo imatrix > "$2";; esac; echo "imatrix done"\n' > "$B/bin/llama-imatrix"
  printf '#!/bin/bash\necho split\n' > "$B/bin/llama-gguf-split"; chmod +x "$B/bin/"*; fi
exit 0
SH
chmod +x /tmp/qdry/bin/*
printf 'import sys, subprocess\nout = sys.argv[sys.argv.index("--outfile") + 1]\nsubprocess.run(["node", "/tmp/qdry/dry-make-moe.mjs", "brain", out], check=True)\nprint("converted")\n' > "$LLSRC/convert_hf_to_gguf.py"
tar czf /tmp/qdry/ll.tgz -C /tmp/qdry ll
echo "calibration words" > /tmp/qdry/calib.txt
JOB='{"kind":"quants","name":"Tiny","source":{"repo":"Qwen/Tiny","revision":"main"},"upload":{"repo":"MouseWurX/Tiny-GGUF"},"levels":["Q4_K_M","Q8_0"],"imatrix":true,"keep_full":false,"cap_usd":3,"lamplight":"lamplight"}'
export PATH=/tmp/qdry/bin:$PATH PYTHONPATH=/tmp/qdry/py JOB_JSON=$JOB HF_TOKEN=hf_dry CAP_USD=3 PRICE_HR=0.3 KC=/workspace/kit/kit-common \
  LL_URL=file:///tmp/qdry/ll.tgz CALIB_URL=file:///tmp/qdry/calib.txt KC_LIVE_SECS=5 KC_WATCH_TICK=2
SECRET=dry-secret-123
case $CASE in
  cut) JOB='{"kind":"cut","name":"Tiny","source":{"repo":"Qwen/Tiny","revision":"main"},"upload":{"repo":"MouseWurX/Tiny-cut-GGUF"},"levels":["Q4_K_M"],"imatrix":false,"keep_full":true,"cap_usd":3,"cut":{"keep":4,"count_on":"lessons"},"wait_min":10}';;
  cutwait) JOB='{"kind":"cut","name":"Tiny","source":{"repo":"Qwen/Tiny","revision":"main"},"upload":{"repo":""},"levels":["Q4_K_M"],"imatrix":false,"keep_full":false,"cap_usd":3,"cut":{"keep":4,"count_on":"general"},"wait_min":0}';;
esac
export JOB_JSON=$JOB PICK_SECRET=$SECRET NODE_URL=file:///tmp/qdry/node.txz
case $CASE in
  crawl) export DRY_CRAWL=1 CRAWL_MB=1 CRAWL_MIN=0;;  # 0 min -> checked every 30 s; 1 MB needed, ~30 KB arrives
  stall) export DRY_STALL=1 KC_STALL_SECS=20;;
  badup) export DRY_BADUP=1;;
esac
[ "$CASE" = crawl ] && sed -i 's/CRAWL_MIN=\${CRAWL_MIN:-10}/CRAWL_MIN=${CRAWL_MIN:-10}; [ "$CRAWL_MIN" = 0 ] \&\& CRAWL_MIN_S=30/; s/\$((CRAWL_MIN \* 60))/${CRAWL_MIN_S:-$((CRAWL_MIN * 60))}/' /workspace/kit/quants-pod.sh
[ "$CASE" = cutwait ] && sed -i 's/-ge \$((WAITMIN \* 60))/-ge 15/' /workspace/kit/quants-pod.sh
# The fake PC for a cut: sends lessons, picks "both" when the card waits, downloads with one broken try, checks, posts done.
if [ "$CASE" = cut ]; then (
  P=http://127.0.0.1:8765; H="X-Pick-Secret: $SECRET"
  for i in $(seq 1 60); do curl -sf -o /dev/null "$P/out/status.json" && break; sleep 1; done
  head -c 30000 /dev/urandom | base64 > /tmp/qdry/lessons.txt
  curl -sf -H "$H" --data-binary @/tmp/qdry/lessons.txt "$P/put/lessons.txt" >/dev/null && curl -sf -H "$H" -d ok "$P/put/ready" >/dev/null
  echo "forged pick without the secret: $(curl -s -o /dev/null -w '%{http_code}' -d both "$P/pick")" > /tmp/qdry/pc.log
  for i in $(seq 1 300); do grep -q '"phase": "waiting"' /workspace/pub/out/status.json 2>/dev/null && break; sleep 1; done
  curl -sf -H "$H" -d both "$P/pick" >/dev/null
  for i in $(seq 1 300); do grep -q '"phase": "sending"' /workspace/pub/out/status.json 2>/dev/null && break; sleep 1; done
  mkdir -p /tmp/qdry/pc; ok=1
  for row in $(python3 -c "import json; [print(f['name']+'|'+f['sha256']) for f in json.load(open('/workspace/pub/out/status.json'))['ready']]"); do
    n=${row%%|*}; sha=${row##*|}
    curl -sf -H "$H" -r 0-999 -o "/tmp/qdry/pc/$n" "$P/files/$n"          # the broken first try: 1000 bytes
    curl -sf -H "$H" -C - -o "/tmp/qdry/pc/$n" "$P/files/$n"              # resumed
    [ "$(sha256sum "/tmp/qdry/pc/$n" | cut -d' ' -f1)" = "$sha" ] && echo "downloaded $n: checksum matches" >> /tmp/qdry/pc.log || { ok=0; echo "BAD $n" >> /tmp/qdry/pc.log; }
  done
  echo "files without the secret: $(curl -s -o /dev/null -w '%{http_code}' "$P/files/$n")" >> /tmp/qdry/pc.log
  [ $ok = 1 ] && curl -sf -H "$H" -d done "$P/pick" >/dev/null
) & fi
bash /workspace/kit/quants-pod.sh > /tmp/qdry/run.log 2>&1; code=$?
sleep 1
echo "case=$CASE exit=$code"
echo "status: $(cat /workspace/pub/out/status.json 2>/dev/null)"
echo "out.done: $(cat /workspace/pub/out.done 2>/dev/null)  live.sha: $(cat /workspace/pub/out.live.sha 2>/dev/null)"
echo "uploaded: $(ls /tmp/qdry/hub/MouseWurX/Tiny-GGUF /tmp/qdry/hub/MouseWurX/Tiny-cut-GGUF 2>/dev/null | tr '\n' ' ')"
[ -f /workspace/pub/out/keep.json ] && echo "cut kept: $(python3 -c "import json; k=json.load(open('/workspace/pub/out/keep.json')); print(k['kept'], 'of', k['experts'], k['layers'])")"
[ -f /tmp/qdry/pc.log ] && cat /tmp/qdry/pc.log
grep -h "STALL\|STOPPED" /workspace/pub/out/safety.log /workspace/pub/out/job.log 2>/dev/null | head -3
pkill -f "serve.py" 2>/dev/null; true
