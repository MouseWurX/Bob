# Dry runs only: a stand-in teacher (OpenAI-style /v1/chat/completions + /health) that answers each ask with the plain right
# answer make-prompts.py --refs-out wrote (or a wrong one when there is none), so a dry run shows the writer, the checks and the
# saving work end to end with no card. Never used on a rental.   python3 mock-teacher.py PORT REFS.jsonl
import json, os, sys, time
# MOCK_INKLING=1 (Dec 4): acts like Inkling on Lamplight: an Inkling-format template in /props, and with no text-block
# prefill it thinks until the token limit (reasoning_content only, finish "length"), as wl3 did.
INK = os.environ.get('MOCK_INKLING') == '1'
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
port, refs = int(sys.argv[1]), {}
for l in open(sys.argv[2], encoding='utf-8'):
    if l.strip(): x = json.loads(l); refs[x['text']] = x
FENCE = {'code-python': 'python', 'gdapi': 'gdscript', 'blender': 'python'}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == '/props':
            b = json.dumps({'chat_template': '<|message_model|><|content_text|><|content_thinking|>' if INK else '{{ messages }}'}).encode()
            self.send_response(200); self.end_headers(); self.wfile.write(b); return
        self.send_response(200 if self.path == '/health' else 404); self.end_headers(); self.wfile.write(b'{"status":"ok"}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        text = [m for m in body['messages'] if m['role'] == 'user'][-1]['content']; x = refs.get(text) or {}
        pre = body.get('continue_final_message') == 'content' and body['messages'][-1]['role'] == 'assistant'
        if INK and not pre:
            r = {'choices': [{'message': {'role': 'assistant', 'content': '', 'reasoning_content': 'hmm ' * 50}, 'finish_reason': 'length'}], 'usage': {'prompt_tokens': 9, 'completion_tokens': body.get('max_tokens', 6144)}}
            b = json.dumps(r).encode(); self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b); return
        ans = x.get('answer') or ''
        if not ans: out = "Here's my answer:\n```\nprint('not sure')\n```"
        elif x['topic'] in FENCE: out = f"Here you go.\n\n```{FENCE[x['topic']]}\n{ans.rstrip()}\n```\n\nThis reads the input and prints the answer."
        else: out = ans
        if pre: out = body['messages'][-1]['content'] + out   # Lamplight gives the prefill back with the answer
        time.sleep(0.05)
        r = {'choices': [{'message': {'role': 'assistant', 'content': out, 'reasoning_content': ''}, 'finish_reason': 'stop'}], 'usage': {'prompt_tokens': len(text) // 4, 'completion_tokens': len(out) // 4}}
        b = json.dumps(r).encode(); self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
