# Dry runs only: a stand-in teacher (OpenAI-style /v1/chat/completions + /health) that answers each ask with the plain right
# answer make-prompts.py --refs-out wrote (or a wrong one when there is none), so a dry run shows the writer, the checks and the
# saving work end to end with no card. Never used on a rental.   python3 mock-teacher.py PORT REFS.jsonl
import json, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
port, refs = int(sys.argv[1]), {}
for l in open(sys.argv[2], encoding='utf-8'):
    if l.strip(): x = json.loads(l); refs[x['text']] = x
FENCE = {'code-python': 'python', 'gdapi': 'gdscript', 'blender': 'python'}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        self.send_response(200 if self.path == '/health' else 404); self.end_headers(); self.wfile.write(b'{"status":"ok"}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        text = body['messages'][-1]['content']; x = refs.get(text) or {}
        ans = x.get('answer') or ''
        if not ans: out = "Here's my answer:\n```\nprint('not sure')\n```"
        elif x['topic'] in FENCE: out = f"Here you go.\n\n```{FENCE[x['topic']]}\n{ans.rstrip()}\n```\n\nThis reads the input and prints the answer."
        else: out = ans
        time.sleep(0.05)
        r = {'choices': [{'message': {'role': 'assistant', 'content': out, 'reasoning_content': ''}, 'finish_reason': 'stop'}], 'usage': {'prompt_tokens': len(text) // 4, 'completion_tokens': len(out) // 4}}
        b = json.dumps(r).encode(); self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
