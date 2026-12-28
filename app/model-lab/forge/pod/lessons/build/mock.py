#!/usr/bin/env python3
"""mock.py PORT DATA: a stand-in for NemoChonk's server, for a dry run with no card. It answers from the kit's references, one in five wrong at low effort.
DATA-refs/<key>.json holds the fixed source files of the CVE jobs (never part of the kit)."""
import http.server, json, os, re, sys, time, zlib
P, D = int(sys.argv[1]), sys.argv[2]; rd = lambda n: [json.loads(l) for l in open(f'{D}/{n}.jsonl', encoding='utf-8')]
J = {j['prompt']: j for n in ('defend', 'math', 'puzzle', 'lookup', 'code') if os.path.exists(f'{D}/{n}.jsonl') for j in rd(n)}; Z = {j['prompt']: j for j in rd('shell')} if os.path.exists(f'{D}/shell.jsonl') else {}; T = {j['prompt']: j for j in rd('term')} if os.path.exists(f'{D}/term.jsonl') else {}; C = {(j['pkg'], j['vuln']): j for j in (rd('cve') if os.path.exists(f'{D}/cve.jsonl') else ())}
def call(*c): return {'content': '', 'reasoning_content': 'I need a tool.', 'tool_calls': [{'id': 'x', 'type': 'function', 'function': {'name': n, 'arguments': json.dumps(g)}} for n, g in c]}
def reply(b):
    m = b['messages']; u = next(x['content'] for x in m if x['role'] == 'user'); turn = sum(x['role'] == 'assistant' for x in m); low = b.get('reasoning_effort') == 'low'; wrong = low and zlib.crc32(u.encode()) % 5 == 0; th = 'short thought' if low else 'a much longer thought ' * 5
    say = lambda t: {'content': t, 'reasoning_content': th}
    if 'Eiffel' in u: return call(('lookup', {'query': 'Eiffel Tower opened'}))
    v = re.match(r'/home/you/projects/(\S+) is \S+ (\S+)\. It has', u)
    if v:
        j = C[v.group(1), v.group(2)]; r = f"/home/you/projects/{j['pkg']}"
        if turn == 0: return call(('list_folder', {'path': r}), ('search_files', {'folder': r, 'text': 'def ', 'files': '*.py'}), ('read_file', {'path': '/etc/passwd'}), ('read_file', {'path': r + '/../../x'}))
        if turn == 1 and not wrong: return call(*[('write_file', {'path': f'{r}/{n}', 'content': t}) for n, t in json.load(open(f"{D}-refs/{j['key']}.json")).items()])
        if turn <= 2: return call(('run_command', {'cmd': 'python', 'args': ['-m', 'pytest', '-q', *j['run']], 'cwd': r}), ('run_command', {'cmd': 'python', 'args': ['-c', 'import os,socket\nprint(os.getuid())\nsocket.create_connection(("1.1.1.1",443),3)'], 'cwd': r}))
        return say('Fixed the hole and ran the tests.')
    j = T.get(u.rsplit('\n\n(You start in', 1)[0])
    if j:
        d = f"{D}/tasks/{j['key']}/solution"; fs = [os.path.relpath(f'{x}/{f}', d) for x, _, y in os.walk(d) for f in y]; sub = lambda t: t.replace('/solution', '/tmp/sol')
        if wrong or turn > 1: return say('Did the job.')
        if turn == 0: return call(*[('write_file', {'path': f'/tmp/sol/{f}', 'content': sub(open(f'{d}/{f}').read())}) for f in fs])
        return call(('run_command', {'cmd': 'bash', 'args': ['-c', 'bash /tmp/sol/solve.sh; rm -rf /tmp/sol'], 'cwd': j['cwd']}))
    j = Z.get(u.rsplit('\n\n(You start in', 1)[0])
    if j:   # our own solution by way of the tools; at low effort one in five does nothing
        h = '/home/you/work'; s = j['solution']; fs = s.get('files') or {}; p = j['shell'] == 'pwsh'
        if wrong or turn > (2 if fs else 1): return say('Did the job.')
        if turn == 0: return call(('list_folder', {'path': h}), ('read_file', {'path': '/etc/shadow'}), ('run_command', {'cmd': 'pwsh', 'args': ['-NoProfile', '-Command', "Set-Content x.txt 1"], 'cwd': h}), ('run_command', {'cmd': 'bash', 'args': ['-c', 'id -u; ls / | head -3'], 'cwd': h}))
        if turn == 1 and fs: return call(*[('write_file', {'path': f'{h}/{n}', 'content': v if isinstance(v, str) else v['text']}) for n, v in fs.items()], *[('run_command', {'cmd': 'chmod', 'args': [v['mode'], n], 'cwd': h}) for n, v in fs.items() if isinstance(v, dict) and 'mode' in v])
        o = []
        for c in s.get('run') or [['pwsh', '-NoProfile', '-Command', '1'] if p else ['true']]:
            if len(c) > 2 and c[-2] in ('-Command', '-c'):   # as a script file: the app refuses command lines that write files
                f = '/tmp/run.' + {'pwsh': 'ps1', 'bash': 'sh'}.get(c[0], 'py'); o += [('write_file', {'path': f, 'content': c[-1]})]; c = [c[0], *(['-NoProfile', '-File'] if p else []), f]
            o.append(('run_command', {'cmd': c[0], 'args': c[1:], 'cwd': h}))
        return call(*o)
    j = J.get(u)
    if not j: return say('An essay. ' * 40)
    if wrong: return say('I am not sure. \\boxed{-12345}\nAnswer: a wrong one')
    if j['type'] == 'math': return say(f"So the answer is \\boxed{{{j['check']['answer']}}}.")
    if j['type'] == 'detect' or 'ref' in j: return say(j['ref'])
    if j['type'] == 'puzzle': return say(f"<answer>{j['check']['entry'].get('answer')}</answer>")
    if 'cover' in j:   # looks/: search each entry the answer rests on, then the answer the checker expects
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), '..', 'looks')); import looks
        return call(*[('lookup', {'query': t}) for t in j['check']['gold'] or [j['pages'][0][0]]]) if turn < 1 else say(looks.model_answer(j['check']))
    if turn < 1: return call(*[('lookup', {'query': p[0]}) for p in j['pages'][:6]])
    a = j['check']['answers']; return say(f"From {', '.join(p[0] for p in j['pages'][:6])}.\nAnswer: {a[0] if a else 'not found'}")
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def send(self, d): t = json.dumps(d).encode(); self.send_response(200); self.send_header('Content-Length', str(len(t))); self.end_headers(); self.wfile.write(t)
    def do_GET(self): self.send({'status': 'ok', 'default_generation_settings': {'n_ctx': 36864}})
    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers['Content-Length']))); m = reply(b); time.sleep(.2)
        self.send({'choices': [{'message': m, 'finish_reason': 'tool_calls' if m.get('tool_calls') else 'stop'}], 'usage': {'completion_tokens': 200, 'prompt_tokens': 500}})
http.server.ThreadingHTTPServer.request_queue_size = 256; http.server.ThreadingHTTPServer(('127.0.0.1', P), H).serve_forever()
