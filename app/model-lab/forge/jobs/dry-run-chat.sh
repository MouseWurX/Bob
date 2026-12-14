#!/bin/bash
# Dry run of chat-pod.sh the way the card runs it (Dec 6 2026; dry runs must match the pod). Linux, as root, in a
# throwaway container. Fake Hugging Face, fake hf download, a fake Lamplight release whose llama-server answers like the
# real one (health, the chat with the key, timings, the "offloaded N/N layers" line). The real safety.sh runs.
#   bash dry-run-chat.sh good      ready with its speed; a chat with the key answers, one without is refused; then the
#                                  server dies and the job stops with the reason
#   bash dry-run-chat.sh partial   only part of the brain fits the card: stopped, "pick a bigger card"
#   bash dry-run-chat.sh idle      nobody chats: the card's own backstop stops serving
set -u
CASE=${1:-good}; HERE=$(cd "$(dirname "$0")" && pwd); KITSRC=$(cd "$HERE/.." && pwd)
[ "$(id -u)" = 0 ] || { echo "run as root in a throwaway container"; exit 2; }
rm -rf /workspace /tmp/cdry; mkdir -p /workspace/kit/kit-common /tmp/cdry/bin /tmp/cdry/py/huggingface_hub /tmp/cdry/py/nvidia/cu13/lib /tmp/cdry/rel/ll
cp "$HERE/chat-pod.sh" /workspace/kit/; cp "$KITSRC/kit-common/safety.sh" /workspace/kit/kit-common/
cat > /tmp/cdry/py/huggingface_hub/__init__.py <<'PY'
class _S:
    def __init__(s, n, z): s.rfilename, s.size = n, z
class _I:
    def __init__(s, sib): s.siblings = sib
class HfApi:
    def model_info(s, repo, revision='main', files_metadata=False): return _I([_S('B-Q4_K_M.gguf', 2000000), _S('B-Q8_0.gguf', 4000000)])
PY
echo "__path__ = ['/tmp/cdry/py/nvidia']" > /tmp/cdry/py/nvidia/__init__.py
cat > /tmp/cdry/bin/hf <<'SH'
#!/bin/bash
d=$(echo "$@" | sed -n 's/.*--local-dir \([^ ]*\).*/\1/p'); mkdir -p "$d"; head -c 2000000 /dev/urandom > "$d/B-Q4_K_M.gguf"
SH
printf '#!/bin/bash\nexit 0\n' > /tmp/cdry/bin/pip
# the fake llama-server: --list-devices, then a server on --port that needs --api-key
cat > /tmp/cdry/rel/ll/llama-server <<'SH'
#!/bin/bash
[ "${1:-}" = "--list-devices" ] && { echo "Available devices:"; echo "  CUDA0: NVIDIA L40S (46068 MiB, 45000 MiB free)"; exit 0; }
while [ $# -gt 0 ]; do case $1 in --port) PORT=$2; shift;; --api-key) KEY=$2; shift;; esac; shift; done
echo "load_tensors: offloaded ${DRY_LAYERS:-49}/49 layers to GPU"
exec python3 -c "
import http.server, json, sys
K = sys.argv[1]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, f, *a): print('srv request', self.path, flush=True)
    def do_GET(self):
        self.send_response(200 if self.path == '/health' else 404); self.end_headers(); self.wfile.write(b'{}')
    def do_POST(self):
        if self.headers.get('Authorization') != 'Bearer ' + K: self.send_response(401); self.end_headers(); return
        self.rfile.read(int(self.headers.get('Content-Length', 0)))
        b = json.dumps({'choices': [{'message': {'content': 'Once upon a time.'}}], 'timings': {'predicted_per_second': 163.37, 'prompt_per_second': 2100.5}}).encode()
        self.send_response(200); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
http.server.HTTPServer(('0.0.0.0', int(sys.argv[2])), H).serve_forever()" "$KEY" "$PORT"
SH
chmod +x /tmp/cdry/bin/* /tmp/cdry/rel/ll/llama-server
tar czf /tmp/cdry/rel.tgz -C /tmp/cdry/rel ll
JOB='{"kind":"chat","name":"B","source":{"repo":"unsloth/B-GGUF","file":"B-Q4_K_M.gguf","revision":"main"},"ctx":8192,"idle_min":0,"guess":true,"cap_usd":3}'
export PATH=/tmp/cdry/bin:$PATH PYTHONPATH=/tmp/cdry/py JOB_JSON=$JOB HF_TOKEN= CAP_USD=3 PRICE_HR=0.86 CHAT_KEY=dry-key-456 KC=/workspace/kit/kit-common \
  LL_BIN_URL=file:///tmp/cdry/rel.tgz KC_LIVE_SECS=5 KC_WATCH_TICK=2 CHAT_TICK=2
case $CASE in
  partial) export DRY_LAYERS=30;;
  idle) sed -i 's/IDLE \* 60 + 1800/IDLE * 60 + 4/' /workspace/kit/chat-pod.sh;;
esac
bash /workspace/kit/chat-pod.sh > /tmp/cdry/run.log 2>&1 &
RUN=$!
if [ "$CASE" = good ]; then
  for i in $(seq 1 120); do grep -q '"phase": "ready"' /workspace/pub/out/status.json 2>/dev/null && break; sleep 1; done
  echo "chat with the key: $(curl -s -H 'Authorization: Bearer dry-key-456' -H 'Content-Type: application/json' -d '{"messages":[{"role":"user","content":"hi"}]}' http://127.0.0.1:8766/v1/chat/completions)"
  echo "chat without the key: $(curl -s -o /dev/null -w '%{http_code}' -d '{}' http://127.0.0.1:8766/v1/chat/completions)"
  echo "status files on 8765: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8765/out/status.json)"
  sleep 3; pkill -f "http.server.HTTPServer" 2>/dev/null
fi
wait $RUN; code=$?
sleep 1
echo "case=$CASE exit=$code"
echo "status: $(cat /workspace/pub/out/status.json 2>/dev/null)"
echo "out.done: $(cat /workspace/pub/out.done 2>/dev/null)  live.sha: $(cat /workspace/pub/out.live.sha 2>/dev/null)"
grep -h "STOPPED\|speed:\|loaded:" /workspace/pub/out/job.log 2>/dev/null | head -4
pkill -f "ThreadingHTTPServer" 2>/dev/null; pkill -f "http.server.HTTPServer" 2>/dev/null; true
