#!/usr/bin/env bash
# Single-answer lessons, in volume (Dec 3 2026; the owner wants THOUSANDS of lessons, and single-answer lessons count).
# One NVIDIA card (an L40S is the plan). The teacher, Inkling 2 Mini (the same Heretic GGUF the gathers use, pinned in
# teacher.txt), is served by Lamplight (lamplight-next 90cfce8990df, built here) with 32 answers at once. make-prompts.py makes
# the asks by code: coding (Python, JavaScript, Rust) and Blender the majority, then Godot and Java, office the minority
# (Unreal left out: the owner, Dec 3, "Drop unreal"). writer.py asks the teacher once per ask, scores every answer by code
# (the puzzle's hidden cases, headless Godot, a real Blender, the office facts) and saves EVERY answer as a lesson line in
# the Lab's lessons format, the one the heals read (heal_lessons.py: "verdict": "pass" lessons only). Round 2 asks again
# where round 1 failed. Format faults are flags on the line, never a skip.
#
#   CAP_USD=40 bash writelessons-pod.sh            the run (results in $OUT, live-mirrored every 90 s by kit-common/safety.sh)
#   PRELAUNCH=1 CAP_USD=40 bash writelessons-pod.sh   check the teacher row, the cap and the safety rules; no GPU work
#   MOCK=1 ... (dry runs only): no build, no download; a stand-in teacher answers from the asks' plain right answers
# Knobs: NP (answers at once, 32), CTX_STEPS (the shared context pool, largest that fits), MAX_TOKENS (16384, a length, not
# a time limit), THINK (off: the owner's rule is thinking for plan and review only), ROUNDS (2), MIX (asks per topic),
# ASK_SEED (5; the gathers use other seeds). No time limit on any answer or on the run: only the dollar cap stops it.
# Results: $OUT/lessons.jsonl (every answer), lessons-pass.jsonl (the passed ones), asks.jsonl, summary.txt, writer.log.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
W=${W:-/workspace/wl}; OUT=${OUT:-/workspace/wl-out}; MOCK=${MOCK:-0}; MODELS=${MODELS:-$HERE/teacher.txt}; TEACHER=${TEACHER:-inkh}; SHARD=${SHARD:-}
LAMPLIGHT_REPO=https://github.com/MouseWurX/lamplight.git
LAMPLIGHT_SHA=${LAMPLIGHT_SHA:-90cfce8990df5cf71ab0847a9c7c6e8e6af165b8}   # lamplight-next, Dec 3 (PR #43 merge); new keys all off
HARNESS_SHA=${HARNESS_SHA:-ced02c1c9facc937953afb476f07e828e197d919}       # the gathers' Lab harness: held-out sets, blender-bridge.py
NP=${NP:-}; NP_TRY=${NP_TRY:-64,48,32}; CTX_STEPS=${CTX_STEPS:-262144,196608,131072}; MAX_TOKENS=${MAX_TOKENS:-16384}; THINK=${THINK:-off}; ROUNDS=${ROUNDS:-2}
MIX=${MIX:-code-python=3000,code-js=2000,code-rust=2000,blender=5000,code-godot=1500,gdapi=2000,code-java=2000,office=2500}
ASK_SEED=${ASK_SEED:-5}; DESK_SEED=${DESK_SEED:-17}; TACO_REV=${TACO_REV:-main}
NODE_V=${NODE_V:-v22.23.5}; RUST_V=${RUST_V:-1.97.0}; PY_V=${PY_V:-3.12}; PYTEST_V=${PYTEST_V:-9.1.1}; JAVA_V=${JAVA_V:-21}
GODOT_URL=${GODOT_URL:-https://github.com/godotengine/godot/releases/download/4.5.1-stable/Godot_v4.5.1-stable_linux.x86_64.zip}
GODOT_SHA=${GODOT_SHA:-02ec53d1cc7dbb9cc6355393c61b9ab43d1244751a124f10248a4802830788cd}
BPY_APT="libxi6 libxrender1 libxkbcommon0 libsm6 libice6 libxt6 libgl1 libglx0 libopengl0 libegl1 libvulkan1 libxxf86vm1 libxfixes3 libxext6 libx11-6 libxkbcommon-x11-0 libglib2.0-0 libgomp1"
PORT=${PORT:-8080}; JOBS=${JOBS:-$(nproc)}; SRV=""
mkdir -p "$OUT" "$W"; S="$OUT/summary.txt"; : >> "$S"
say() { echo "$*" | tee -a "$S"; }
step() { echo "=== $(date -u +%H:%M:%S) $*" | tee -a "$OUT/steps.log"; }
pack() { ( cd "$(dirname "$OUT")" && rm -f "$OUT.zip" && zip -qr "$OUT.zip" "$(basename "$OUT")" ) 2>/dev/null; }
stop_server() { [ -n "$SRV" ] && { pkill -TERM -P "$SRV" 2>/dev/null; kill "$SRV" 2>/dev/null; wait "$SRV" 2>/dev/null; }; SRV=""; }
fail() { say "LESSONS FAILED: $1"; stop_server; pack; exit 1; }
KC=${KC:-$HERE/kit-common}; [ -f "$KC/harness.sh" ] || KC=$(cd "$HERE/../../kit-common" 2>/dev/null && pwd)
[ -f "$KC/safety.sh" ] || { echo "LESSONS FAILED: no kit-common next to the pod script"; exit 1; }
export KC; . "$KC/harness.sh"
# kc_prelaunch reads each row through this: no effort, no Look closer, no folding, kept as written lessons, these topics
row_settings() { echo "none off off write $(echo "$MIX" | sed 's/=[0-9]*//g')"; }
# TEACHER=<row name prefix> picks one row of teacher.txt (inkh, fn-abl, bobert-fn, riker-fn); only that row is checked and served
mkdir -p "$W"; ROWF=$W/teacher-row.txt
grep -E "^\s*$TEACHER[@ |]" "$MODELS" > "$ROWF" || { echo "LESSONS FAILED: no teacher row named $TEACHER in $MODELS (rows: $(grep -v '^\s*#' "$MODELS" | grep -v '^\s*$' | cut -d'|' -f1 | tr -d ' ' | paste -sd' '))"; exit 1; }
if [ -n "$SHARD" ] && ! [[ "$SHARD" =~ ^[0-9]+/[0-9]+$ ]]; then echo "LESSONS FAILED: SHARD=$SHARD (want i/N, e.g. 0/3)"; exit 1; fi
if [ "${PRELAUNCH:-0}" = 1 ]; then
  KC_POD_SCRIPT="$HERE/writelessons-pod.sh" kc_prelaunch "$ROWF" "$HERE/intent.txt" "${CAP_USD:-}" || exit 1
  echo "teacher: $(head -1 "$ROWF" | cut -d'|' -f1-4)$(grep -c "$(head -1 "$ROWF" | cut -d'|' -f2 | tr -d ' ')@" "$HERE/teacher-parts.sha256" 2>/dev/null | sed 's/^0$//; s/^./ + & more parts/')"
  echo "shard: ${SHARD:-all asks}; card needed: $(grep -o 'card: [^;]*' "$ROWF" | head -1)"
  echo "Lamplight $LAMPLIGHT_SHA; answers at once: ${NP:-best of $NP_TRY, tested on the pod}; context pool from $CTX_STEPS; max $MAX_TOKENS tokens an answer; thinking $THINK; rounds $ROUNDS"
  echo "asks: $MIX"; echo "PRELAUNCH OK"; exit 0
fi
. "$KC/safety.sh"
kc_safety_start "$OUT" || fail "safety start (CAP_USD must be set; no job or run time limits)"
trap 'stop_server; pack; kc_live_pack; kill $KC_LIVE_PID $KC_WATCH_PID 2>/dev/null; cp -f "$KC_OUT.live.sha" "$KC_OUT.done" 2>/dev/null' EXIT
say "safety: cap \$$CAP_USD, live pack every ${KC_LIVE_SECS:-90} s to $OUT.live.tgz, stall stop after ${KC_STALL_SECS:-1800} s with nothing written"
IFS='|' read -r T_NAME T_REPO T_REV T_FILE T_BYTES T_SHA T_FLAGS T_FAM T_NOTE <<< "$(head -1 "$ROWF")"
for v in T_NAME T_REPO T_REV T_FILE T_BYTES T_SHA T_FLAGS T_FAM; do printf -v "$v" '%s' "$(echo ${!v})"; done
say "teacher: $T_NAME = $T_REPO@${T_REV:0:12} $T_FILE (sha ${T_SHA:0:12})"

# ---------- tools (everything the teacher's code runs with lives under $W, readable by the sandbox user) ----------
step tools
chmod 755 "$W" "$(dirname "$W")" 2>/dev/null
if [ "$MOCK" != 1 ]; then
  { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cmake git build-essential zip unzip xz-utils curl python3-pip util-linux "openjdk-$JAVA_V-jdk-headless"; } >"$OUT/apt.log" 2>&1 || fail "apt (see apt.log)"
  for p in $BPY_APT; do DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$p" >>"$OUT/apt.log" 2>&1 || apt-get install -y -qq --no-install-recommends "${p}t64" >>"$OUT/apt.log" 2>&1 || echo "apt: $p not installed" >>"$OUT/apt.log"; done
  pip install -q "huggingface_hub==2.5.0" "hf_transfer==0.1.9" "pyarrow==17.0.0" >"$OUT/pip.log" 2>&1 || fail pip
  jd_=$(ls -d /usr/lib/jvm/java-$JAVA_V-openjdk-* 2>/dev/null | head -1); [ -n "$jd_" ] && export PATH="$jd_/bin:$PATH"
  # Node (pinned), Rust, the test Python, Godot and Blender, all in $W
  [ -x "$W/node-$NODE_V-linux-x64/bin/node" ] || { curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" -o "$W/node.tar.xz" && tar -xJf "$W/node.tar.xz" -C "$W"; } || fail node
  export PATH="$W/node-$NODE_V-linux-x64/bin:$PATH"
  export RUSTUP_HOME=$W/rust/rustup
  if [ ! -x "$W/rust/cargo/bin/cargo" ]; then curl --proto '=https' -sSf https://sh.rustup.rs | CARGO_HOME=$W/rust/cargo sh -s -- -y --no-modify-path --profile minimal --default-toolchain "$RUST_V" >>"$OUT/tools.log" 2>&1 || fail "rust install (see tools.log)"; fi
  export PATH="$W/rust/cargo/bin:$PATH"
  export UV_PYTHON_INSTALL_DIR=$W/uvpy; command -v uv >/dev/null 2>&1 || { curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=$W/uvbin sh >>"$OUT/tools.log" 2>&1; export PATH="$W/uvbin:$PATH"; }
  [ -x "$W/pyt/bin/python" ] || { uv venv -q -p "$PY_V" "$W/pyt" && uv pip install -q -p "$W/pyt/bin/python" "pytest==$PYTEST_V"; } >>"$OUT/tools.log" 2>&1 || fail "test python (see tools.log)"
  export LAB_PYTHON=$W/pyt/bin/python
  mkdir -p "$W/godot"; [ -s "$W/godot/godot.zip" ] || curl -sSLf -o "$W/godot/godot.zip" "$GODOT_URL" >>"$OUT/tools.log" 2>&1 || fail "godot download"
  echo "$GODOT_SHA  $W/godot/godot.zip" | sha256sum -c - >>"$OUT/tools.log" 2>&1 || fail "godot sha256 does not match"
  unzip -o -q "$W/godot/godot.zip" -d "$W/godot" || fail "godot unzip"; export LAB_GODOT=$(ls "$W"/godot/Godot_v*_linux.x86_64 | head -1); chmod 755 "$LAB_GODOT"
  [ -x "$W/bpy/bin/python" ] && "$W/bpy/bin/python" -c "import bpy" 2>/dev/null || { uv venv -q --allow-existing -p 3.13 "$W/bpy" && uv pip install -q -p "$W/bpy/bin/python" bpy==5.3.0; } >>"$OUT/bpy.log" 2>&1 || fail "bpy install (see bpy.log)"
  export BPY=$W/bpy/bin/python
  chmod -R a+rX "$W" 2>/dev/null
fi
export LAB_JAVA=${LAB_JAVA:-$(command -v java)} LAB_JAVAC=${LAB_JAVAC:-$(command -v javac)}
[ -n "${BPY:-}" ] && { BPY_V=$("$BPY" -c 'import bpy; print(bpy.app.version_string)' 2>/dev/null | tail -1); [[ "$BPY_V" == 5.3* ]] || fail "the test Blender is '$BPY_V', not 5.3 (see bpy.log)"; }
python3 "$HERE/code/lang-selftest.py" rust godot python java > "$OUT/lang-selftest.log" 2>&1 || { tail -20 "$OUT/lang-selftest.log" >> "$S"; fail "runner self-test (see lang-selftest.log)"; }
say "tools: node $(node --version), $(cargo --version 2>/dev/null), godot $("$LAB_GODOT" --headless --version 2>/dev/null | tail -1), $("$LAB_PYTHON" --version 2>&1), javac $(javac -version 2>&1 | grep -v Picked | awk '{print $2}'), Blender ${BPY_V:-none}; runner self-test: $(grep -c PASS "$OUT/lang-selftest.log") pass"
SBX_NOTE=$( [ "$(id -u)" = 0 ] && command -v setpriv >/dev/null && echo "the teacher's code runs as nobody" || echo "NO sandbox user (not root or no setpriv)" ); say "sandbox: $SBX_NOTE"

# ---------- held-out sets (never asks), office sources, TACO ----------
step "asks"
if [ ! -f "$W/bob/app/model-lab/blender-bridge.py" ]; then
  rm -rf "$W/bob"; git init -q "$W/bob" && git -C "$W/bob" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$W/bob" fetch -q --depth 1 origin "$HARNESS_SHA" && git -C "$W/bob" checkout -q FETCH_HEAD || fail harness-fetch
fi
[ "$(git -C "$W/bob" rev-parse HEAD)" = "$HARNESS_SHA" ] || fail harness-sha
chmod -R a+rX "$W/bob" 2>/dev/null
LAB=$W/bob/app/model-lab; JD=$W/jobs; mkdir -p "$JD"; export BRIDGE=$LAB/blender-bridge.py
for mk in "mail-jobs.mjs --catalog --held --out $JD/mail.jsonl" "office-jobs.mjs --held --out $JD/office.jsonl" "repo-jobs.mjs --held --out $JD/repo.jsonl" "web-jobs.mjs --out $JD/web.jsonl" "blender-jobs.mjs --out $JD/blender-held.jsonl"; do
  # shellcheck disable=SC2086
  ( cd "$LAB" && node $mk ) >>"$OUT/jobs-make.log" 2>&1 || { tail -20 "$OUT/jobs-make.log" >> "$S"; fail "held-out set (${mk%% *})"; }
done
python3 "$HERE/code/make-blender-jobs.py" --out "$JD/blender-unused.jsonl" --n 1 --eval-out "$JD/blender-eval.jsonl" --eval-n 100 >>"$OUT/jobs-make.log" 2>&1 || fail "blender eval set (for the held-out check)"
HELD=$(ls "$JD"/{mail,office,repo,web,blender-held,blender-eval}.jsonl | paste -sd,)
say "held-out asks never taught: $(cat "$JD"/{mail,office,repo,web,blender-held,blender-eval}.jsonl | grep -c .)"
OFFICE_WANT=$(echo "$MIX" | tr ',' '\n' | grep '^office=' | cut -d= -f2); OFFICE_WANT=${OFFICE_WANT:-0}
if [ "$OFFICE_WANT" -gt 0 ]; then
  ( cd "$LAB" && node "$HERE/desk/make-desk-jobs.mjs" --seed "$DESK_SEED" --office-out "$JD/office-src.jsonl" --office-n $((OFFICE_WANT * 2)) --web-out "$JD/web-unused.jsonl" --web-n 1 $( [ "$MOCK" = 1 ] && echo --answers "$JD/office-ans.jsonl" ) ) >>"$OUT/jobs-make.log" 2>&1 || fail "office sources (see jobs-make.log)"
fi
if echo "$MIX" | grep -q 'code-'; then
  if [ "$MOCK" = 1 ] && [ -d "${TACO_DIR:-}" ]; then [ -d "$W/taco/train" ] || cp -r "$TACO_DIR" "$W/taco"
  elif [ ! -d "$W/taco/train" ]; then python3 -c "import sys; from huggingface_hub import snapshot_download; snapshot_download('BAAI/TACO', repo_type='dataset', revision=sys.argv[2], allow_patterns=['train/*', 'README.md'], local_dir=sys.argv[1])" "$W/taco" "$TACO_REV" >>"$OUT/jobs-make.log" 2>&1 || fail "TACO download (see jobs-make.log)"; fi
fi
REFS=(); [ "$MOCK" = 1 ] && REFS=(--refs-out "$W/mock-refs.jsonl" --desk-answers "$JD/office-ans.jsonl")
if [ ! -s "$OUT/asks.jsonl" ]; then   # a restart keeps the same asks (the writer skips answers already saved)
  python3 "$HERE/make-prompts.py" --out "$OUT/asks.jsonl" --taco "$W/taco" --desk "$JD/office-src.jsonl" --held "$HELD" --mix "$MIX" --seed "$ASK_SEED" ${SHARD:+--shard "$SHARD"} "${REFS[@]}" > "$OUT/asks.log" 2>&1 || { tail -20 "$OUT/asks.log" >> "$S"; fail "asks (see asks.log)"; }
fi
say "$(tail -1 "$OUT/asks.log")"

# ---------- Lamplight and the teacher ----------
step "Lamplight"
if [ "$MOCK" = 1 ]; then say "MOCK: no engine build, no download; a stand-in teacher answers"
else
  if [ ! -x "$W/lamplight/build/bin/llama-server" ]; then
    rm -rf "$W/lamplight"; git init -q "$W/lamplight" && git -C "$W/lamplight" remote add origin "$LAMPLIGHT_REPO" &&
      git -C "$W/lamplight" fetch -q --depth 1 origin "$LAMPLIGHT_SHA" && git -C "$W/lamplight" checkout -q FETCH_HEAD || fail "Lamplight fetch"
    [ "$(git -C "$W/lamplight" rev-parse HEAD)" = "$LAMPLIGHT_SHA" ] || fail "Lamplight is not $LAMPLIGHT_SHA"
    ARCH=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 | tr -d '. '); [[ "$ARCH" =~ ^[0-9]+$ ]] || ARCH=89
    cmake -S "$W/lamplight" -B "$W/lamplight/build" -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=$ARCH -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF >"$OUT/ll-cmake.log" 2>&1 &&
      cmake --build "$W/lamplight/build" -j "$JOBS" --target llama-server >"$OUT/ll-build.log" 2>&1 || { tail -20 "$OUT/ll-build.log" >> "$S"; fail "Lamplight build (see ll-build.log)"; }
  fi
  say "Lamplight ${LAMPLIGHT_SHA:0:12}: $("$W/lamplight/build/bin/llama-server" --version 2>&1 | grep -i version | head -1)"
  GG=$W/models/$T_FILE
  # a split GGUF: the row names part 1, teacher-parts.sha256 the rest ("<sha256>  <repo>@<commit>/<file>"); llama-server reads part 1
  PARTS=("$T_SHA  $T_FILE"); TOT=$T_BYTES
  while read -r sh_ rf_ by_; do [[ "$rf_" == "$T_REPO@$T_REV/"* ]] && { PARTS+=("$sh_  ${rf_#"$T_REPO@$T_REV/"}"); TOT=$((TOT + by_)); }; done < <(grep -v '^\s*#' "$HERE/teacher-parts.sha256" 2>/dev/null | grep -v '^\s*$')
  NEED_GB=$(( TOT / 1000000000 + 8 ))
  CARD_GB=$(( $(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -dc 0-9) / 1000 ))
  [ "$CARD_GB" -ge "$NEED_GB" ] || fail "the teacher $T_NAME needs a card with at least $NEED_GB GB (the files + room for answers); this card has $CARD_GB GB"
  for p_ in "${PARTS[@]}"; do
    sh_=${p_%%  *}; f_=${p_#*  }
    [ -f "$W/models/$f_.ok" ] && continue
    mkdir -p "$W/models"
    HF_HUB_ENABLE_HF_TRANSFER=1 python3 -c "import sys; from huggingface_hub import hf_hub_download; print(hf_hub_download(sys.argv[1], sys.argv[3], revision=sys.argv[2], local_dir=sys.argv[4]))" "$T_REPO" "$T_REV" "$f_" "$W/models" >>"$OUT/download.log" 2>&1 || fail "teacher download $f_ (see download.log)"
    echo "$sh_  $W/models/$f_" | sha256sum -c - >>"$OUT/download.log" 2>&1 || fail "teacher sha256 does not match for $f_"
    touch "$W/models/$f_.ok"
  done
  say "teacher files: ${#PARTS[@]} part(s), sha256 checked; card $CARD_GB GB"
fi
start_server() {   # the largest shared context pool of CTX_STEPS that fits (an out-of-memory start steps down); no time limit
  local c fl
  fl=$(echo " $T_FLAGS " | sed -E 's/ -c [^ ]+ / /; s/ -np [^ ]+ / /; s/ ENV:[^ ]+//g')   # ENV: words are notes for the setup check
  for c in ${CTX_STEPS//,/ }; do
    if [ "$MOCK" = 1 ]; then python3 "$HERE/mock-teacher.py" $PORT "$W/mock-refs.jsonl" >"$OUT/server.log" 2>&1 & SRV=$!
    else
      # shellcheck disable=SC2086
      "$W/lamplight/build/bin/llama-server" -m "$GG" --host 127.0.0.1 --port $PORT --jinja --no-webui $fl -c "$c" -np "$1" -kvu >"$OUT/server.log" 2>&1 & SRV=$!
    fi
    while kill -0 "$SRV" 2>/dev/null; do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && { say "teacher served: $1 answers at once, shared context $c ($fl)"; return 0; }; sleep 5; done
    grep -qiE "out of memory|cudaMalloc failed|failed to allocate" "$OUT/server.log" || { tail -15 "$OUT/server.log" >> "$S"; return 1; }
    say "context $c does not fit the card: stepping down"; SRV=""
  done
  return 1
}
step "teacher"
start_server "${NP:-${NP_TRY%%,*}}" || fail "the teacher server did not start (see server.log)"
if [ "$MOCK" != 1 ]; then
  KC_GGUFPY=$W/lamplight/gguf-py kc_setup_check "$T_NAME" "http://127.0.0.1:$PORT" "$GG" "$T_REPO" "$T_FILE" "$T_FLAGS" "$T_FAM" "{\"chat_template_kwargs\":{\"enable_thinking\":$( [ "$THINK" = on ] && echo true || echo false )}}" "$OUT" || fail "setup check: the teacher is not served as what it is"
  kc_format_warmup "$T_NAME" "http://127.0.0.1:$PORT" "$OUT"
fi
# Dec 4: the thinking off-switch is proven before any lesson (writer.py think_check: short asks must come back with an
# answer and no thinking; exit 4 if not). PROOF=N: prove it, answer N real asks (saved), print empty / cut / thinking counts
# and stop: the short test before a long run.
if [ -n "${PROOF:-}" ]; then
  step "proof"
  python3 "$HERE/writer.py" --asks "$OUT/asks.jsonl" --out "$OUT" --url "http://127.0.0.1:$PORT" --teacher "$T_NAME" --parallel "${NP:-${NP_TRY%%,*}}" --max-asks "$PROOF" --max-tokens "$MAX_TOKENS" --think "$THINK" --stats "$OUT/speed-proof.json" >> "$OUT/writer.out" 2>&1; rc=$?
  kc_job_saved "$OUT" "proof"
  grep -E "think check|THINKING NOT OFF|thinking off proven" "$OUT/writer.log" | tail -6 >> "$S"
  [ "$rc" = 4 ] && fail "thinking off-switch: the teacher still thinks (see writer.log)"
  [ "$rc" = 0 ] || fail "proof: writer exit $rc (see writer.out)"
  python3 - "$OUT/lessons.jsonl" "$OUT/speed-proof.json" >> "$S" <<'ENDPROOF'
import json, sys
from collections import Counter
rows = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8') if l.strip()]
fl = Counter(f for r in rows for f in r.get('flags', [])); n = len(rows); p = sum(r.get('verdict') == 'pass' for r in rows)
tk = sorted(int((r.get('tokens') or {}).get('answer') or 0) for r in rows)
st = json.load(open(sys.argv[2]))
print(f"proof: {n} answers, {p} passed; empty {fl['empty answer']}, cut at limit {fl['cut at the length limit']}, thinking written {fl['thinking written with thinking off']}; "
      f"answer tokens median {tk[n // 2] if n else 0}, max {tk[-1] if n else 0}; about {st.get('passed_h')} passed lessons an hour at {st.get('parallel')} at once")
ENDPROOF
  stop_server; say "PROOF DONE"; exit 0
fi

# Speed test on this card (Dec 3, the owner: "make it faster"): each of NP_TRY answers 3 asks a slot from the real list
# (saved like any other answer, nothing wasted); the most answer tokens a second wins and runs the rest. NP=N skips it.
if [ -z "$NP" ]; then
  best=0; bestnp=${NP_TRY%%,*}; first=1
  for np_ in ${NP_TRY//,/ }; do
    [ "$first" = 1 ] || { stop_server; start_server "$np_" || { say "speed test: $np_ at once did not start"; continue; }; }; first=0
    python3 "$HERE/writer.py" --asks "$OUT/asks.jsonl" --out "$OUT" --url "http://127.0.0.1:$PORT" --teacher "$T_NAME" --parallel "$np_" --max-asks $((np_ * 3)) --max-tokens "$MAX_TOKENS" --think "$THINK" --stats "$OUT/speed-np$np_.json" >> "$OUT/writer.out" 2>&1
    rc_=$?; kc_job_saved "$OUT" "speed-np$np_"
    [ "$rc_" = 4 ] && fail "thinking off-switch: the teacher still thinks (see writer.log)"
    r_=$(python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(int(d['answer_tok_s']), d['answers_h'], d['passed_h'])" "$OUT/speed-np$np_.json" 2>/dev/null) || r_="0 0 0"
    say "speed test: $np_ at once: ${r_%% *} answer tokens/s, about $(echo $r_ | cut -d' ' -f2) answers and $(echo $r_ | cut -d' ' -f3) passed lessons an hour"
    [ "${r_%% *}" -gt "$best" ] && { best=${r_%% *}; bestnp=$np_; }
  done
  NP=$bestnp; say "speed test: running with $NP answers at once"
  stop_server; start_server "$NP" || fail "the teacher server did not start with $NP at once (see server.log)"
fi

# ---------- the lessons ----------
step "lessons"
k=0
while :; do
  k=$((k + 1))
  python3 "$HERE/writer.py" --asks "$OUT/asks.jsonl" --out "$OUT" --url "http://127.0.0.1:$PORT" --teacher "$T_NAME" --parallel "$NP" --rounds "$ROUNDS" --max-tokens "$MAX_TOKENS" --think "$THINK" >> "$OUT/writer.out" 2>&1; rc=$?
  kc_job_saved "$OUT" "writer-pass-$k"
  [ "$rc" = 0 ] && break
  [ "$rc" = 4 ] && fail "thinking off-switch: the teacher still thinks (see writer.log)"
  [ "$rc" = 75 ] || { tail -20 "$OUT/writer.out" >> "$S"; fail "writer stopped (exit $rc, see writer.out)"; }
  say "the teacher server was lost: restarting it (answers saved so far are kept)"
  stop_server; start_server "$NP" || fail "the teacher server did not come back (see server.log)"
done
stop_server
python3 - "$OUT" <<'PY' | tee -a "$S"
import json, sys, collections
out = sys.argv[1]; c = collections.defaultdict(collections.Counter); fl = collections.Counter(); keep = []
for l in open(f'{out}/lessons.jsonl', encoding='utf-8'):
    x = json.loads(l); c[x['topic']][x['verdict']] += 1; fl.update(x.get('flags') or [])
    if x['verdict'] == 'pass': keep.append(l)
open(f'{out}/lessons-pass.jsonl', 'w', encoding='utf-8').writelines(keep)
for t, v in sorted(c.items()): print(f"  {t}: {v['pass']} passed of {sum(v.values())} answers")
print(f"lessons: {len(keep)} passed (lessons-pass.jsonl) of {sum(sum(v.values()) for v in c.values())} answers (lessons.jsonl); flags: {dict(fl) or 'none'}")
PY
grep -h "FORMAT FLAG" "$OUT/writer.log" "$S" 2>/dev/null | sort -u | head -3 | sed 's/^/  /'
say "LESSONS DONE"
pack
