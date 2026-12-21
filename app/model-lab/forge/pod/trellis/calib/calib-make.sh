#!/usr/bin/env bash
# The calibration text with Bob's Blender and Unreal work in it (Nov 29 2026; the owner: "I want the blender work and
# unreal work to be something the nariq yaqa bit by part [takes] into consideration too before we make it").
#
#   1. Bob's Lab harness (HARNESS_SHA + lab-calib.patch: the tool-call thread's Unreal harness, unreal-harness.patch
#      3fac0c774e3a, with Bob's Unreal Python and the stand-in editor, plus calib-ideas.mjs and do-jobs --dump-chats).
#   2. The brain being shrunk (served by Lamplight's llama-server from GGUF) writes fresh Blender and Unreal requests,
#      each with its starting scene (built for real, or dropped); any too close to a held-out job is dropped.
#   3. It does them as Bob (Blender through his own Python, as he ships; Unreal through unreal_look + his own Python,
#      unreal_python), in Bob's own loop (do-jobs.mjs), at Effort medium, with no clock
#      (only the loop guard). Every request it was sent and every answer it wrote is kept word for word.
#   4. calib_text.py writes those chats with the brain's chat template and mixes plain text through them.
# Held-out jobs are never used: this is fresh work. UNREAL=stub (default): the stand-in editor, so its tool answers
# are the stand-in's (Unreal is unproven in our lab, as we have yet to test it on a real editor). UNREAL=real: an
# Unreal Editor already open on this machine with Python remote execution on (unreal-ab's ue-start.sh), one job at a time.
#
# Env: GGUF (the brain), TOKENIZER (its Hugging Face folder), PLAIN (plain text), TOKENS, TOOL_SHARE (0.5), OUT, W,
#      SERVER (llama-server), NODE (a Node 22 bin folder, optional), BPY (a Python with bpy, else installed),
#      BLENDER_ROUTE (mcp | pyplus | tools), UNREAL (stub | real), UNREAL_ROUTE (python | steps), N_BLENDER (40), N_UNREAL (20), N_WEB (0: fresh look-it-up requests with made-up pages), EMPTY_SCENE (0; 1 = a Blender request whose starting scene fails twice runs on an empty scene instead of being dropped),
#      DEV_N (jobs per tuning set, 0 = all), DEV_SETS (e.g. "mail office repo": the tuning sets, never the held-out ones), OFFICE (1: LibreOffice for the office set), PARALLEL (4), SLOT_CTX (131072), MOCK=1 (a scripted brain, for the dry run), SPANS=1 (WickTrim: calib.spans.json, the words the brain chose).
# Writes $OUT/calib.txt, $OUT/calib-test.txt (every 5th job's chats, kept out: the tool-work KLD text), $OUT/calib.json, $OUT/calib-ideas.log, $OUT/calib-jobs-blender.log and calib-jobs-unreal.log; picks up where it stopped.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); TP=$(dirname "$HERE")
: "${GGUF:?}" "${TOKENIZER:?}" "${PLAIN:?}" "${TOKENS:?}" "${OUT:?}" "${W:?}"
TOOL_SHARE=${TOOL_SHARE:-0.5}; N_BLENDER=${N_BLENDER:-40}; N_UNREAL=${N_UNREAL:-20}; N_WEB=${N_WEB:-0}; DEV_SETS=${DEV_SETS:-}; DEV_N=${DEV_N:-0}; OFFICE=${OFFICE:-1}; PARALLEL=${PARALLEL:-4}; EMPTY_SCENE=${EMPTY_SCENE:-0}; SLOT_CTX=${SLOT_CTX:-131072}
MOCK=${MOCK:-0}; PORT=${PORT:-8093}
# mcp (default): Blender as Bob ships it, his own Python through the Connected apps hand (the owner, 28 Nov: "Python may be
# the way to go"; Bob's own Blender tools stay off); tools: Bob's Blender tools
BLENDER_ROUTE=${BLENDER_ROUTE:-mcp}
UNREAL=${UNREAL:-stub}; UNREAL_ROUTE=${UNREAL_ROUTE:-python}
HARNESS_SHA=${HARNESS_SHA:-ced02c1c9facc937953afb476f07e828e197d919}   # the Lab harness the Blender A/B ran on (PR #275)
mkdir -p "$OUT" "$W"
say() { echo "calib: $*"; }
die() { echo "calib FAILED: $*"; exit 1; }
[ -n "${NODE:-}" ] && export PATH="$NODE:$PATH"
case "$(node --version 2>/dev/null)" in v22.*) ;; *) die "Node 22 is needed (node --version: $(node --version 2>/dev/null || echo none))";; esac

L=$W/lab-bob
PSHA=$(sha256sum "$HERE/lab-calib.patch" | cut -c1-16)
# made again when the patch changes (a kept pod after a git pull)
if [ "$(cat "$L/.patch-sha" 2>/dev/null)" != "$PSHA" ]; then
  rm -rf "$L"; git init -q "$L" && git -C "$L" remote add origin https://github.com/MouseWurX/Bob.git &&
    git -C "$L" fetch -q --depth 1 origin "$HARNESS_SHA" && git -C "$L" checkout -q FETCH_HEAD || die "harness fetch"
  [ "$(git -C "$L" rev-parse HEAD)" = "$HARNESS_SHA" ] || die "harness sha"
  git -C "$L" apply "$HERE/lab-calib.patch" || die "lab-calib.patch"
  echo "$PSHA" > "$L/.patch-sha"
fi
say "Lab harness ${HARNESS_SHA:0:8} + lab-calib.patch $(sha256sum "$HERE/lab-calib.patch" | cut -c1-12)"
if [ -z "${BPY:-}" ]; then
  command -v uv >/dev/null 2>&1 || { curl -LsSf https://astral.sh/uv/install.sh | sh >>"$OUT/bpy.log" 2>&1; export PATH="$HOME/.local/bin:$PATH"; }
  [ -x "$W/bpy/bin/python" ] || { uv venv -q -p 3.13 "$W/bpy" >>"$OUT/bpy.log" 2>&1 && uv pip install -q -p "$W/bpy/bin/python" bpy==5.3.0 >>"$OUT/bpy.log" 2>&1; } || die "bpy install (bpy.log)"
  BPY=$W/bpy/bin/python
fi
# bpy needs the X11 client libraries even with no screen (canary 4, 29 Nov: the pytorch image has none, so import bpy
# failed on libXrender.so.1); installed only when import bpy fails and apt is there
if ! "$BPY" -c 'import bpy' >>"$OUT/bpy.log" 2>&1 && command -v apt-get >/dev/null 2>&1; then
  say "import bpy failed: installing the X11 client libraries it needs"
  { apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -y -q libxrender1 libxi6 libxxf86vm1 libxfixes3 libxkbcommon0 libsm6 libice6 libgl1 libegl1 libglu1-mesa; } >>"$OUT/bpy.log" 2>&1 || die "apt install of bpy's libraries (bpy.log)"
fi
"$BPY" -c 'import bpy' >>"$OUT/bpy.log" 2>&1 || { tail -5 "$OUT/bpy.log"; die "import bpy (bpy.log)"; }
"$BPY" "$L/app/test/blender-real-check.py" > "$OUT/blender-real-check.log" 2>&1 || { tail -5 "$OUT/blender-real-check.log"; die "the test Blender fails its real check"; }
say "test Blender $("$BPY" -c 'import bpy; print(bpy.app.version_string)' 2>/dev/null | tail -1): $(grep -E '^[0-9]+ passed' "$OUT/blender-real-check.log" | tail -1)"

# the brain, served (llama-server, --jinja: its own chat template, as Bob runs it)
# Each slot keeps its full SLOT_CTX (128K, the owner's rule for every job). If the card can't hold PARALLEL slots
# (canary 4 retry, 30 Nov: Inkling's Q8 frame at 3 x 128K ran out of card memory, as in the Blender A/B v2), the
# slots are halved until it fits; only fewer jobs run at once, nothing is cut
start_server() {
  if [ "$MOCK" = 1 ]; then python3 "$L/app/model-lab/calib-mock-server.py" "$PORT" "$OUT/mock.log" & SRV=$!
  else "${SERVER:?}" -m "$GGUF" --host 127.0.0.1 --port "$PORT" --jinja --no-webui -ngl 99 -fa on -np "$PARALLEL" -c $((SLOT_CTX * PARALLEL)) > "$OUT/calib-server.log" 2>&1 & SRV=$!; fi
  for _ in $(seq 600); do curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && return 0; kill -0 $SRV 2>/dev/null || return 1; sleep 2; done
  return 1
}
trap 'kill $SRV 2>/dev/null; wait $SRV 2>/dev/null' EXIT
until start_server; do
  kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
  if [ "$PARALLEL" -gt 1 ] && grep -qiE "out of memory|cudaMalloc failed|failed to allocate|unable to allocate" "$OUT/calib-server.log" 2>/dev/null; then
    cp "$OUT/calib-server.log" "$OUT/calib-server-failed-np$PARALLEL.log"
    say "llama-server ran out of card memory at $PARALLEL x $SLOT_CTX: trying $((PARALLEL / 2)) at once (each still $SLOT_CTX)"
    PARALLEL=$((PARALLEL / 2))
  else tail -5 "$OUT/calib-server.log" 2>/dev/null; die "llama-server stopped or never answered (calib-server.log)"; fi
done
say "brain served: $(basename "$GGUF"), $PARALLEL at once x $SLOT_CTX"
# Dec 21 (Glimmer canary: its template ignored thinking off and thought at xhigh until every idea hit the token limit,
# ~86 s each, 0 kept): one short question at the effort these chats use (GOAL_EFFORT, the brain's lowest working one)
# must come back with an answer before any job starts
if [ "$MOCK" != 1 ]; then
  SMOKE=$(python3 - "http://127.0.0.1:$PORT" "${GOAL_EFFORT:-}" <<'PY'
import json, sys, time, urllib.request
req = {"messages": [{"role": "user", "content": "Reply with the one word: ready"}], "max_tokens": 2048, "temperature": 0}
if sys.argv[2] == "off": req["chat_template_kwargs"] = {"enable_thinking": False}
elif sys.argv[2]: req["reasoning_effort"] = sys.argv[2]
t = time.time()
try:
    r = json.load(urllib.request.urlopen(urllib.request.Request(sys.argv[1] + "/v1/chat/completions", json.dumps(req).encode(), {"content-type": "application/json"}), timeout=600))
    m = r["choices"][0]["message"]; c = (m.get("content") or "").strip(); u = r.get("usage", {})
    print(f"{'ok' if c else 'EMPTY'} answer {c[:40]!r}, {u.get('completion_tokens', '?')} words written, {time.time() - t:.0f} s")
except Exception as e: print(f"EMPTY {type(e).__name__}: {str(e)[:200]}")
PY
)
  say "smoke test (effort ${GOAL_EFFORT:-model default}): $SMOKE"
  case "$SMOKE" in ok*) ;; *) die "the served brain gave no answer to a one-word question at effort ${GOAL_EFFORT:-default} (set CALIB_EFFORT to the brain's lowest working effort)";; esac
fi
export CALIB_EFFORT=${CALIB_EFFORT:-$([ "${GOAL_EFFORT:-}" != off ] && echo "${GOAL_EFFORT:-}")}

LAB=$L/app/model-lab; I=$W/calib-ideas; mkdir -p "$I"
( cd "$LAB" && node calib-ideas.mjs --url "http://127.0.0.1:$PORT" --python "$BPY" --unreal-python python3 --out "$I" --blender "$N_BLENDER" --unreal "$N_UNREAL" --web "$N_WEB" $( [ "$EMPTY_SCENE" = 1 ] && echo --empty-scene ) ) > "$OUT/calib-ideas.log" 2>&1 || { tail -5 "$OUT/calib-ideas.log"; die "calib-ideas"; }
grep -E "^(blender|unreal|web): " "$OUT/calib-ideas.log" | while read -r l; do say "$l"; done
[ -s "$I/calib-blender.jsonl" ] || [ -s "$I/calib-unreal.jsonl" ] || [ -s "$I/calib-web.jsonl" ] || die "no requests were kept"
# Nov 30 (the owner: "Go all"): wider work too, from the tuning sets only (mail, office, repo: never the --held ones,
# which are what the files are scored and picked on after)
for d in $DEV_SETS; do
  case $d in
    mail) mk="mail-jobs.mjs --catalog";; office) mk="office-jobs.mjs";; repo) mk="repo-jobs.mjs";; *) die "DEV_SETS: $d is not mail, office or repo";;
  esac
  # DEV_N: that many jobs, spread evenly over the set (0 = all)
  [ -s "$I/calib-$d.jsonl" ] || { ( cd "$LAB" && node $mk --out "$I/calib-$d.jsonl" ) > "$OUT/calib-$d-make.log" 2>&1 &&
    python3 -c 'import sys; p, n = sys.argv[1], int(sys.argv[2]); r = [l for l in open(p) if l.strip()]; r = [r[int(i * len(r) / n)] for i in range(n)] if 0 < n < len(r) else r; open(p, "w").writelines(r)' "$I/calib-$d.jsonl" "$DEV_N"; } || die "$d jobs (calib-$d-make.log)"
  grep -q '"held":true' "$I/calib-$d.jsonl" && die "$d: a held-out job is in the calibration set"
  say "$d (tuning set): $(wc -l < "$I/calib-$d.jsonl") jobs"
done
SOFFICE=""
if [[ " $DEV_SETS " == *" office "* ]] && [ "$OFFICE" = 1 ] && [ "$MOCK" != 1 ]; then
  if ! command -v soffice >/dev/null || ! /usr/bin/python3 -c 'import uno' 2>/dev/null; then
    { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress python3-uno; } >>"$OUT/office-apt.log" 2>&1 || say "LibreOffice did not install: the office jobs that need it are left out"
  fi
  for py in /usr/bin/python3 /usr/bin/python3.10 /usr/bin/python3.12 /usr/bin/python3.11 python3; do
    command -v soffice >/dev/null && "$py" -c 'import uno' 2>/dev/null && { SOFFICE=$(command -v soffice); export BOB_SOFFICE=$SOFFICE BOB_OFFICE_PYTHON=$(command -v "$py"); break; }
  done
  say "LibreOffice for the office set: ${SOFFICE:-none (its LibreOffice jobs are left out)}"
fi
# Bob's own loop, no clock (only the loop guard), Effort medium as in the Blender A/B. A real editor holds one level,
# so Unreal jobs on it go one at a time; on the stand-in each job has its own.
: > "$OUT/calib-runs.jsonl"; : > "$OUT/calib-passed.txt"
for k in blender unreal web $DEV_SETS; do
  [ -s "$I/calib-$k.jsonl" ] || continue
  # picked up again: a set whose jobs all ran (their chats are in calib-chats.jsonl) isn't run again
  if [ -s "$W/calib-chats.jsonl" ] && grep -qE '^[0-9]+ runs\.' "$OUT/calib-jobs-$k.log" 2>/dev/null; then say "$k: jobs done in the last run, kept"; cat "$W/calib-lab/calib-$k/runs.jsonl" >> "$OUT/calib-runs.jsonl" 2>/dev/null; continue; fi
  P=$PARALLEL; [ "$k" = unreal ] && [ "$UNREAL" = real ] && P=1
  X=(); [ "$k" = office ] && [ -n "$SOFFICE" ] && X=(--office "$SOFFICE")
  ( cd "$LAB" && node do-jobs.mjs --url "http://127.0.0.1:$PORT" --bob .. --jobs "$I/calib-$k.jsonl" --dir "calib-$k" --out "$W/calib-lab" --family qwen --effort medium \
      --parallel "$P" --max bob --blender-python "$BPY" --blender-route "$BLENDER_ROUTE" --unreal "$UNREAL" --unreal-route "$UNREAL_ROUTE" --world-stop off --search-stop off \
      --dump-chats "$W/calib-chats.jsonl" "${X[@]}" ) </dev/null > "$OUT/calib-jobs-$k.log" 2>&1 || {
    tail -8 "$OUT/calib-jobs-$k.log"; case $k in blender|unreal) die "do-jobs ($k)";; *) say "$k: do-jobs stopped (calib-jobs-$k.log): its chats so far are kept"; continue;; esac; }
  say "$k ($( [ $k = unreal ] && echo "editor $UNREAL, route $UNREAL_ROUTE" || { [ $k = blender ] && echo "route $BLENDER_ROUTE" || echo "set $k"; } )): $(grep -E '^[0-9]+ runs\.' "$OUT/calib-jobs-$k.log" | tail -1)"
  cat "$W/calib-lab/calib-$k/runs.jsonl" >> "$OUT/calib-runs.jsonl" 2>/dev/null || true
done
# Nov 30 (the owner: "The heal should be on our successful jobs in the models tool-shape"): each tuning set's runs are
# scored by Bob's own scorer for that set, and only the passes become the heal's text (calib-heal.txt). The fresh
# Blender and web requests have no checks to score them by, so they go into the Hessians but not the heal.
for k in $DEV_SETS; do
  [ -s "$W/calib-lab/calib-$k/runs.jsonl" ] || continue
  ( cd "$LAB" && node $k-score.mjs --runs "$W/calib-lab/calib-$k/runs.jsonl" --out "$W/calib-score-$k" ) > "$OUT/calib-score-$k.log" 2>&1 &&
    python3 "$HERE/passed_ids.py" "$k" "$W/calib-score-$k" > "$W/calib-passed-$k.txt" || { say "$k: not scored (calib-score-$k.log): none of its runs go into the heal"; continue; }
  cat "$W/calib-passed-$k.txt" >> "$OUT/calib-passed.txt"
  say "$k: $(wc -l < "$W/calib-passed-$k.txt") of $(grep -c . "$W/calib-lab/calib-$k/runs.jsonl") runs passed Bob's $k scorer (the heal learns only these)"
done

# Dec 21 (the owner: use the new goal jobs "so we can determine which experts to keep for all those types of tasks"): the
# goal jobs' DEV split (never the blind final split; goal_chats.py refuses any other) answered by the brain itself, so the
# statistics see every goal field. GOAL_JOBS (a dev-only jsonl from the kit), GOAL_ROUNDS (2), GOAL_EFFORT (Qwen 4: off)
if [ -n "${GOAL_JOBS:-}" ] && [ -s "$GOAL_JOBS" ] && [ ! -f "$W/calib-goal.done" ]; then
  python3 "$TP/goal_chats.py" --jobs "$GOAL_JOBS" --server "http://127.0.0.1:$PORT" --out "$W/calib-chats.jsonl" --rounds "${GOAL_ROUNDS:-2}" --parallel "${PARALLEL:-1}" \
    --effort "${GOAL_EFFORT:-}" > "$OUT/calib-goal.log" 2>&1 && touch "$W/calib-goal.done" && say "$(tail -1 "$OUT/calib-goal.log")" \
    || { tail -5 "$OUT/calib-goal.log"; die "goal jobs (calib-goal.log)"; }
fi
# Dec 21 (the owner: "ultra terminal?"): ULTRA_N tasks from each UltraTerminal split (terminal coding, cyber, knowledge
# work, hard; ultra_jobs.py keeps only allowed licences, never quarantine or its held-out dev panel), answered once
if [ "${ULTRA_N:-0}" -gt 0 ] && [ ! -f "$W/calib-ultra.done" ]; then
  python3 "$TP/ultra_jobs.py" --out "$W/ultra-jobs.jsonl" --per-split "$ULTRA_N" > "$OUT/calib-ultra.log" 2>&1 &&
    python3 "$TP/goal_chats.py" --jobs "$W/ultra-jobs.jsonl" --server "http://127.0.0.1:$PORT" --out "$W/calib-chats.jsonl" --rounds 1 \
      --max-tokens "${ULTRA_MAX_TOKENS:-2048}" --parallel "${PARALLEL:-1}" --effort "${GOAL_EFFORT:-}" >> "$OUT/calib-ultra.log" 2>&1 && touch "$W/calib-ultra.done" &&
    say "$(grep -h "^ultra_jobs\|^goal_chats" "$OUT/calib-ultra.log" | tail -2 | tr '\n' ' ')" || say "UltraTerminal tasks left out (calib-ultra.log); the rest of the calibration goes on"
fi
python3 "$TP/calib_text.py" --tokenizer "$TOKENIZER" --chats "$W/calib-chats.jsonl" --plain "$PLAIN" --tokens "$TOKENS" --tool-share "$TOOL_SHARE" \
  --test-out "$OUT/calib-test.txt" --heal-check-out "$OUT/calib-heal-check.txt" --heal-ids "$OUT/calib-passed.txt" --heal-out "$OUT/calib-heal.txt" $( [ "${SPANS:-0}" = 1 ] && echo --spans-out "$OUT/calib.spans.json" --spans-reply-out "$OUT/calib.spans-reply.json" ) --server "http://127.0.0.1:$PORT" --out "$OUT/calib.txt" --report "$OUT/calib.json" 2> "$OUT/calib-text.log" || { tail -5 "$OUT/calib-text.log"; die "calib_text"; }
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null; trap - EXIT
python3 - "$OUT/calib.json" <<'PY' || die "the chats could not be written with the brain's chat template"
import json, sys
r = json.load(open(sys.argv[1]))
print(f"calib: {r['tokens']} tokens, {100 * r['tool_share']:.0f}% Bob's tool work ({r['chats_used']} pieces of {r['chats_written']}, "
      f"{r['prompt_head_tokens']} of them his prompt and tool lists), {r['chats_not_written']} chats the template refused ({r.get('chats_via_server_template', 0)} written by the served brain's own template{', HF template: ' + r['hf_template_error'][:160] if r.get('hf_template_error') else ''}); {r['test_chats']} chats ({r['test_tokens']} tokens) kept out as the tool-work KLD text" + (f"; NOTE {r['note']}" if r.get("note") else ""))
if r.get("heal_jobs_passed") is not None: print(f"calib: heal text: {r['heal_chats']} chats ({r['heal_tokens']} tokens) from the {r['heal_jobs_passed']} tuning jobs Bob's scorers passed, {r['heal_check_chats']} more kept back for the heal's own check")
sys.exit(1 if r["chats_not_written"] > 0.2 * max(1, r["chats_written"] + r["chats_not_written"]) else 0)
PY
echo "CALIB DONE"
