#!/usr/bin/env python3
"""Stand-in brain for MOCK=1 dry runs of leantrial-pod.sh (no card, no download): answers /health and
/v1/chat/completions. A Lean ask gets the problem's reference proof; thinking words depend on reasoning_effort
(off 0, low 40, medium 80, default 200, xhigh 300), so the effort checks can be exercised. Never used on a real run.
  python3 mock-brain.py PORT refs.jsonl"""
import json, re, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT, REFS = int(sys.argv[1]), [json.loads(l) for l in open(sys.argv[2], encoding='utf-8') if l.strip()]
WORDS = {'off': 0, 'low': 40, 'medium': 80, None: 200, 'high': 200, 'xhigh': 300}


def reply(body):
    msgs = body.get('messages', [])
    first = next((m['content'] for m in msgs if m['role'] == 'user'), '')
    last = msgs[-1]['content'] if msgs else ''
    content = 'Prime numbers have exactly two divisors.'
    if 'plan only' in last:
        content = '1. Unfold the definitions.\n2. Close the goal with simp.'
    elif '```lean' in first:
        names = re.findall(r'theorem\s+(\S+)', first)
        ref = next((r['ref'] for r in REFS if names and re.search(r'theorem\s+' + re.escape(names[-1]) + r'\b', r['ref'])), 'theorem x : True := by\n  trivial')
        content = f'```lean\n{ref}\n```'
    think = ' '.join(['hmm'] * WORDS.get(body.get('reasoning_effort'), 200))
    return {'choices': [{'message': {'role': 'assistant', 'content': content, 'reasoning_content': think}}],
            'usage': {'completion_tokens': len(content.split()) + len(think.split())},
            'timings': {'predicted_per_second': 55.0, 'prompt_per_second': 900.0}}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        self.send({'status': 'ok'} if self.path == '/health' else {'error': 'not found'}, 200 if self.path == '/health' else 404)

    def do_POST(self):
        self.send(reply(json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')))


ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
