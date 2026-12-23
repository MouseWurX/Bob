#!/usr/bin/env python3
"""fakeseek.py PORT [DATA]: a stand-in for DeepSeek's API: usage, thinking, top 20, blank lines first, a balance; refuses what the real one refuses. With DATA it answers as mock.py does"""
import http.server, json, os, sys, time
P = int(sys.argv[1]); MOCK = None
if len(sys.argv) > 2: src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mock.py')).read().split('class H(')[0]; MOCK = {}; exec(compile(src, 'mock.py', 'exec'), MOCK)
N = [0]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def send(self, code, j, pre=b''): t = pre + json.dumps(j).encode(); self.send_response(code); self.send_header('Content-Length', str(len(t))); self.end_headers(); self.wfile.write(t)
    def key(self): return self.headers.get('Authorization') == 'Bearer sk-test'
    def do_GET(self): self.send(200, {'is_available': True, 'balance_infos': [{'currency': 'USD', 'total_balance': '49.50'}], 'calls': N[0]}) if self.key() else self.send(401, {'error': {'message': 'Your api key: sk-xx is invalid'}})
    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers['Content-Length']))); N[0] += 1
        if not self.key(): return self.send(401, {'error': {'message': 'invalid key ' + str(self.headers.get('Authorization'))}})
        if b['model'] != 'deepseek-flash': return self.send(400, {'error': {'message': 'model'}})
        if b.get('tools') and any(m['role'] == 'assistant' and 'reasoning_content' not in m for m in b['messages']): return self.send(400, {'error': {'message': 'The reasoning_content in the thinking mode must be passed back to the API.'}})
        time.sleep(.1); seen = any(m['role'] == 'tool' for m in b['messages'])
        if MOCK: m = MOCK['reply'](b)
        elif b.get('tools') and not seen: m = {'content': '', 'reasoning_content': 'I should look it up.', 'tool_calls': [{'id': 'call_1', 'index': 0, 'type': 'function', 'function': {'name': 'lookup', 'arguments': '{"query": "Eiffel Tower"}'}}]}
        else: m = {'content': 'The answer is 86.', 'reasoning_content': 'Step by step now. ' * (40 if b.get('reasoning_effort') == 'low' else 90)}
        if m.get('tool_calls') and N[0] % 3 == 0: m = {**m, 'reasoning_content': '' if N[0] % 2 else None}   # as the real one does: some steps come without thinking
        w = lambda t: [x + ' ' for x in t.split(' ')]; e = lambda t: {'token': t, 'logprob': -.1, 'bytes': list(t.encode()), 'top_logprobs': [{'token': t + str(i), 'logprob': -.1 - i, 'bytes': [1]} for i in range(20)]}
        r, c = w(m.get('reasoning_content') or ''), w(m.get('content') or ''); o = len(r) + len(c); lp = {'logprobs': {'content': [e(x) for x in c], 'reasoning_content': [e(x) for x in r]}} if b.get('logprobs') else {}
        self.send(200, {'model': 'deepseek-flash', 'choices': [{'index': 0, 'message': {'role': 'assistant', **m}, 'finish_reason': 'tool_calls' if m.get('tool_calls') else 'stop', **lp}], 'usage': {'prompt_tokens': 500, 'prompt_cache_hit_tokens': 256, 'completion_tokens': o, 'completion_tokens_details': {'reasoning_tokens': len(r)}}}, b'\n\n\n')
http.server.ThreadingHTTPServer.request_queue_size = 256; http.server.ThreadingHTTPServer(('127.0.0.1', P), H).serve_forever()
