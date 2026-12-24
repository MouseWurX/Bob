#!/usr/bin/env bash
# nanofix.sh (Dec 24 2026): bug fix lessons written by our own WickTrim files instead of DeepSeek, to see what a clean lesson costs.
# The owner: "start bug fixing with nemochonk ... we use the wicktrimmed versions to see if we can save money and space".
#  a. the main file does 64 jobs that DeepSeek has already done, drawn at random with the same shares of languages (data/deepseek.json has DeepSeek's results)
#  b. the small file does 24 of those again
#  c. the main file writes new lessons from 30 fresh jobs until the money is used
# The model file is a setting: nanofix-model.json (or MODEL_JSON=...) names the repository, the commit, the two files and how many chats of what size to try.
# Every job is proven on this pod before its chat, as with DeepSeek, and a fix counts only if the project's tests pass on a fresh copy.
set -uo pipefail
K=$(cd "$(dirname "$0")" && pwd); : "${OUT:?}" "${W:?}"; source "${KC:?}/safety.sh"
mkdir -p "$OUT" "$W"; S=$OUT/summary.txt; : > "$S"; MOCK=${MOCK:-0}; PORT=${PORT:-8080}; SRV=; GPULOG=
export MODEL_JSON=${MODEL_JSON:-$K/nanofix-model.json}
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
stop_server() { [ -n "$GPULOG" ] && kill "$GPULOG" 2>/dev/null; GPULOG=; [ -n "$SRV" ] && kill "$SRV" 2>/dev/null && wait "$SRV" 2>/dev/null; SRV=; }
fail() { say "NANO FIXES FAILED $1"; stop_server; exit 1; }
model() { python3 -c "import json,sys; v = json.load(open(sys.argv[1])); [v := v[k] for k in sys.argv[2:]]; print(v)" "$MODEL_JSON" "$@"; }
ENGINE_SHA=${ENGINE_SHA:-57d81b408243b808358ccfc7cb0db289322abdc4}; JOBS=$(kc_threads); A_SECS=${A_SECS:-6600}; B_SECS=${B_SECS:-2400}
export HF_HUB_ENABLE_HF_TRANSFER=1 LLAMA_GUPPI=0 OWN_BLOBS=1 DISK_WAIT=1200 NONET=$W/bin/nonet OLDCALLS=$W/bin/oldcalls PROOT=$W/bin/proot JOBS_DIR=${JOBS_DIR:-/srv/nl-jobs} TERM_DIR=${TERM_DIR:-/srv/nl-term}
export POD_THREADS=$JOBS CPU_SLOTS=$(( JOBS > 4 ? JOBS - 2 : JOBS )) PREP_SLOTS=${PREP_SLOTS:-$(( JOBS > 8 ? JOBS / 2 : 2 ))}
kc_plan setup=1500 main="$A_SECS" small="$B_SECS"; kc_plan_extra fresh=1200; kc_plan_wrap report=60

step tools; kc_begin setup
if [ "$MOCK" != 1 ]; then
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader > "$OUT/gpu.txt" 2>&1 || fail "no card (gpu.txt)"; say "card: $(head -1 "$OUT/gpu.txt"), $JOBS processor threads"
  [ "$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1)" -ge 45000 ] || fail "the card is under 48 GB"
  [ "$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)" -ge 200 ] || fail "under 200 GB of free disk"
  command -v nvcc >/dev/null || fail "no nvcc (use the image named in nanofix-pod.sh)"
  grep -q '24.04' /etc/os-release || fail "this is not Ubuntu 24.04"
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git build-essential cmake curl util-linux procps python3 python3-pip proot skopeo zstd; } > "$OUT/apt.log" 2>&1 || fail "apt (apt.log)"
fi
mkdir -p "$W/bin" "$JOBS_DIR" "$TERM_DIR"; chmod 755 "$W" "$W/bin" "$JOBS_DIR" "$TERM_DIR"; chmod 700 "$K/data" "$OUT"   # the model's code can't read the answers
if [ "$MOCK" != 1 ]; then
  gcc -O2 -o "$NONET" "$K/nonet.c" > "$OUT/nonet.log" 2>&1 && chmod 755 "$NONET" || fail "nonet (nonet.log)"
  gcc -O2 -o "$OLDCALLS" "$K/oldcalls.c" >> "$OUT/nonet.log" 2>&1 && chmod 755 "$OLDCALLS" || fail "oldcalls (nonet.log)"
  PDEB=proot_5.4.0-3_amd64.deb; PSHA=8520a33632dc721ec9404eb8bb0079834dcced02f6e861510238bf636cc629e7   # why 5.4 and PROOT_NO_SECCOMP: buglessons.sh
  [ -x "$PROOT" ] || { kc_download "$W" curl -fsSL --retry 5 -o "$W/$PDEB" "http://archive.ubuntu.com/ubuntu/pool/universe/p/proot/$PDEB" && echo "$PSHA  $W/$PDEB" | sha256sum -c - && dpkg-deb -x "$W/$PDEB" "$W/proot5" && cp "$W/proot5/usr/bin/proot" "$PROOT" && chmod 755 "$PROOT"; } >> "$OUT/nonet.log" 2>&1 || fail "proot (nonet.log)"
  rm -rf "$W/boxtest"; mkdir -p "$W/boxtest"; gcc -O2 -static -o "$W/boxtest/heap" "$K/heap.c" >> "$OUT/nonet.log" 2>&1 && chmod -R a+rX "$W/boxtest" || fail "heap (nonet.log)"
  H=$(PROOT_NO_SECCOMP=1 setpriv --reuid 30001 --regid 30001 --clear-groups "$NONET" "$OLDCALLS" "$PROOT" -r "$W/boxtest" -0 -w / /heap 2>&1 | tail -1); [ "$H" = "heap ok" ] || fail "the boxes don't work here: $H"
  "$NONET" python3 -c "import socket; socket.create_connection(('1.1.1.1', 443), timeout=5)" 2>/dev/null && fail "nonet let a program reach the network"
  setpriv --reuid 30001 --regid 30001 --clear-groups cat "$K/data/a.jsonl" >/dev/null 2>&1 && fail "the model's user can read the answers"
  python3 -m venv --help >/dev/null 2>&1; pip install -q uv "huggingface_hub==2.5.0" "hf_transfer==0.1.9" > "$OUT/pip.log" 2>&1 || pip install -q --break-system-packages uv "huggingface_hub==2.5.0" "hf_transfer==0.1.9" >> "$OUT/pip.log" 2>&1 || fail "pip (pip.log)"
  [ -x "$W/py/bin/python" ] || { uv venv -q --clear "$W/py" && uv pip install -q -p "$W/py" pyyaml sympy numpy; } > "$OUT/uv.log" 2>&1 || fail "Python (uv.log)"
fi
PY=$W/py/bin/python; [ -x "$PY" ] || PY=python3
I=$(cat "$K"/data/[abc].jsonl | grep -o '"image": "[^"]*"' | sort -u | wc -l); LEFT=$(python3 "$K/hub_left.py" 2>/dev/null || true); say "$I public images to take; Docker Hub lets this address take ${LEFT:-an unknown number}"   # 100 in 6 hours
[ -z "$LEFT" ] || [ "$LEFT" -ge 70 ] || fail "only $LEFT Docker Hub images left for this address: another customer behind it used them. Rent another pod"

build() {
  local d=$W/ll s; [ -f "$W/built" ] && return 0
  rm -rf "$d"; git init -q "$d" && git -C "$d" remote add origin https://github.com/MouseWurX/lamplight.git && git -C "$d" fetch -q --depth 1 origin "$ENGINE_SHA" && git -C "$d" checkout -q FETCH_HEAD || return 1
  s=$d; [ -f "$d/llama.cpp/CMakeLists.txt" ] && s=$d/llama.cpp
  cmake -S "$s" -B "$d/build" -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF \
    -DCMAKE_CUDA_ARCHITECTURES="$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1 | tr -d '. ')" > "$OUT/cmake.log" 2>&1 &&
    cmake --build "$d/build" -j "$JOBS" --target llama-server > "$OUT/build.log" 2>&1 && touch "$W/built"
}
get() { [ -f "$W/got-$1" ] && return 0; mkdir -p "$W/models"; kc_download "$W/models" python3 "$K/fetch_nano.py" "$W/models" "$1" >> "$OUT/download-$1.log" 2>&1 && touch "$W/got-$1"; }
if [ "$MOCK" != 1 ]; then
  build & P1=$!; get main || { tail -5 "$OUT/download-main.log" >> "$S"; fail "the download"; }
  wait "$P1" || { tail -20 "$OUT/build.log" "$OUT/cmake.log" >> "$S"; fail "the Lamplight build"; }
fi

# serve main|small: starts the model with the most chats that fit. Each chat has memory of its own (one shared memory slowed everything down, Dec 23) and a slot of its own, so nothing is read twice;
# only the last few saved states a chat are kept (about 110 MB each in ordinary memory), since a chat here only ever grows
serve() {
  local t t0; for t in $(model "$1" try); do
    NP=${t%x*}; ROOM=${t#*x}; stop_server
    if [ "$MOCK" = 1 ]; then ${MOCK_SERVER:?} "$PORT" "$1" > "$OUT/server-$1-$t.log" 2>&1 & SRV=$!
    else "$W/ll/build/bin/llama-server" -m "$W/models/$(model "$1" file)" --host 127.0.0.1 --port "$PORT" --jinja -ngl 99 -fa on -np "$NP" -c $(( NP * ROOM )) --no-kv-unified --cache-ram 0 --ctx-checkpoints 4 -b 2048 -ub 1024 -t 4 -to 7200 > "$OUT/server-$1-$t.log" 2>&1 & SRV=$!; fi
    t0=$(date +%s)
    until curl -sf "http://127.0.0.1:$PORT/health" > /dev/null; do kill -0 "$SRV" 2>/dev/null || break; [ $(( $(date +%s) - t0 )) -le 600 ] || break; sleep 3; done
    curl -sf "http://127.0.0.1:$PORT/health" > /dev/null || { say "$1 file, $NP chats of $ROOM: the server did not start"; continue; }
    [ "$MOCK" = 1 ] || say "$1 file, $NP chats of $ROOM tokens: $(nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader | head -1) used"
    TPS=$(python3 "$K/speed.py" "http://127.0.0.1:$PORT" "$NP" "$K/data/long-chats.jsonl" 2>> "$OUT/speed.log"); TPS=${TPS:-0}
    if [ "$TPS" = 0 ]; then say "$NP chats at once broke the server (speed.log)"; continue; fi
    say "$1 file: $TPS tokens a second with $NP grown-up chats at once"
    [ "$TPS" -ge "${MIN_TPS:-70}" ] || fail "TOO SLOW: $TPS tokens a second, wanted ${MIN_TPS:-70}"
    python3 "$K/smoke_nano.py" "http://127.0.0.1:$PORT" "$K/data/long-chats.jsonl" | tee -a "$S"; [ "${PIPESTATUS[0]}" = 0 ] || fail "the first answers"
    return 0
  done; return 1
}
# phase NAME FILE JOBS SECONDS SETTLE: write.py on one list of jobs; what it finished is in OUT/NAME
phase() {
  local d=$OUT/$1 stop=$(( $(date +%s) + $4 )) latest=$(( KC_CAP_AT - $(kc_reserve) - 60 )) t0 rc; [ "$stop" -le "$latest" ] || stop=$latest
  mkdir -p "$d" "$W/data-$1"; chmod 700 "$W/data-$1"; cp "$K/data/$3.jsonl" "$W/data-$1/bug.jsonl"
  say "$1: $(wc -l < "$W/data-$1/bug.jsonl") jobs, $(( (stop - $(date +%s)) / 60 )) min at most, $NP chats at once"; t0=$(date +%s)
  [ "$MOCK" = 1 ] || { nvidia-smi --query-gpu=timestamp,utilization.gpu,memory.used,power.draw --format=csv,noheader -l 30 > "$d/gpu.csv" 2>&1 & GPULOG=$!; }
  "$PY" -W ignore "$K/write.py" "$W/data-$1" "$d" --url "http://127.0.0.1:$PORT" --writer "$(model name), $(model "$2" file)" --stop-at "$stop" --settle "$5" --clients $(( NP + PREP_SLOTS + 2 )) --chats "$NP" --step 12000 \
    --temperature "$(model temperature)" --top-p "$(model top_p)" --seed "${SEED:-91}" --tasks "$K/data/tasks" --tail "${TAIL_SECS:-600}" --no-lean > "$d/writing.log" 2>&1; rc=$?
  [ -z "$GPULOG" ] || kill "$GPULOG" 2>/dev/null; GPULOG=
  echo "{\"seconds\": $(( $(date +%s) - t0 )), \"chats\": $NP, \"room\": $ROOM, \"tps\": $TPS, \"file\": \"$(model "$2" file)\", \"bytes\": $(model "$2" bytes)}" > "$d/phase.json"; kc_job_saved "$OUT" "$1"
  say "$1 took $(( ($(date +%s) - t0) / 60 )) min; proven here $(grep -c '^ready ' "$d/writing.log"), left out $(cat "$d/left-out.tsv" 2>/dev/null | wc -l), faults $(grep -c FAULT "$d/writing.log")"
  [ $rc = 0 ] || { tail -4 "$d/writing.log" >> "$S"; say "$1: the writer stopped early (writing.log); what it finished is saved"; }
  [ -s "$d/answers.jsonl" ]
}
report() { python3 "$K/compare.py" "$OUT" "$K/data/deepseek.json" "$KC_RATE" "$SETUP" > "$OUT/compare.txt" 2>&1; }

step "the main file's server"; serve main || { tail -15 "$OUT"/server-main*.log "$OUT/speed.log" >> "$S"; fail "the server (server-*.log)"; }
SETUP=$(( $(date +%s) - KC_BILL_START )); kc_job_saved "$OUT" setup; kc_check_fit
[ "$MOCK" = 1 ] || { get small & P2=$!; }
step "a: jobs DeepSeek has done"; kc_begin main
phase a main a "$A_SECS" 600 || fail "no answers (a/writing.log)"
report
step "b: some of them again, with the small file"; kc_begin small
[ "$MOCK" = 1 ] || wait "$P2" || say "the small file did not come down (download-small.log): part b is skipped"
if [ "$MOCK" = 1 ] || [ -f "$W/got-small" ]; then
  if serve small; then
    "$PY" - "$OUT/a/answers.jsonl" "$K/data/b.jsonl" <<'P' > "$W/b.jsonl"
import json, sys
done = {json.loads(l)['id'] for l in open(sys.argv[1], encoding='utf-8')}
print(''.join(l for l in open(sys.argv[2], encoding='utf-8') if json.loads(l)['id'] in done), end='')
P
    cp "$W/b.jsonl" "$K/data/b-now.jsonl"; phase b small b-now "$B_SECS" 420 || say "part b brought nothing (b/writing.log)"
  else say "the small file's server did not start: part b is skipped"; fi
fi
rm -rf "${TERM_DIR:?}/prep"; report
FREE=$(( $(kc_left) - $(kc_reserve) - 60 ))
if [ "$FREE" -ge 1800 ]; then step "c: new jobs"; kc_begin fresh; if serve main; then phase c main c "$FREE" 900 || say "part c brought nothing (c/writing.log)"; fi
else say "part c, the new jobs, is left out: only $(( FREE / 60 )) min left"; fi
stop_server; kc_begin report; step report; report || fail "the report (compare.txt)"; tee -a "$S" < "$OUT/compare.txt"
cat "$OUT"/[abc]/lessons.jsonl > "$OUT/lessons.jsonl" 2>/dev/null
kc_end; say "NANO FIXES DONE: nothing uploaded. This pod can go once OUT is home"
