# DRY-RUN ONLY stand-in brain (never shipped in a kit): the kit's strict gate (kit-common mock_rules) plus scripted right
# answers for the core-mix sets, so a dry run shows each new set scored and kept end to end.
import json, os, re, sys
sys.path.insert(0, os.environ.get('KC', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit-common')))
from mock_rules import gate_get, gate_post
from http.server import BaseHTTPRequestHandler, HTTPServer
LOG = open(sys.argv[2], 'a')
JS = {'Sum two': "const [a,b]=require('fs').readFileSync(0,'utf8').trim().split(/\\s+/).map(Number);\nconsole.log(a+b);\n",
      'Max of list': "const l=require('fs').readFileSync(0,'utf8').trim().split('\\n');\nconst xs=l[1].split(' ').map(Number);\nlet m=xs[0];\nfor(let i=1;i<xs.length;i++){if(xs[i]>m)m=xs[i];}\nconsole.log(m);\n",
      'Count down': "const n=Number(require('fs').readFileSync(0,'utf8'));\nfor(let i=n;i>=1;i--)console.log(i);\n"}
RS = {'Sum two': 'use std::io::{self, Read};\nfn main() {\n    let mut s = String::new();\n    io::stdin().read_to_string(&mut s).unwrap();\n    let v: Vec<i64> = s.split_whitespace().map(|x| x.parse().unwrap()).collect();\n    println!("{}", v[0] + v[1]);\n}\n',
      'Max of list': 'use std::io::{self, Read};\nfn main() {\n    let mut s = String::new();\n    io::stdin().read_to_string(&mut s).unwrap();\n    let mut l = s.lines(); l.next();\n    let xs: Vec<i64> = l.next().unwrap().split_whitespace().map(|x| x.parse().unwrap()).collect();\n    let mut m = xs[0];\n    for i in 1..xs.len() { if xs[i] > m { m = xs[i]; } }\n    println!("{}", m);\n}\n',
      'Count down': 'use std::io::{self, Read};\nfn main() {\n    let mut s = String::new();\n    io::stdin().read_to_string(&mut s).unwrap();\n    let n: i64 = s.trim().parse().unwrap();\n    let mut i = n;\n    while i >= 1 { println!("{}", i); i -= 1; }\n}\n'}
GD = {'Sum two': 'extends RefCounted\n\nfunc solve(input: String) -> String:\n\tvar p := input.strip_edges().split(" ")\n\treturn str(int(p[0]) + int(p[1]))\n',
      'Max of list': 'extends RefCounted\n\nfunc solve(input: String) -> String:\n\tvar l := input.strip_edges().split("\\n")\n\tvar xs := l[1].split(" ")\n\tvar m := int(xs[0])\n\tfor i in range(1, xs.size()):\n\t\tif int(xs[i]) > m:\n\t\t\tm = int(xs[i])\n\treturn str(m)\n',
      'Count down': 'extends RefCounted\n\nfunc solve(input: String) -> String:\n\tvar n := int(input.strip_edges())\n\tvar out := PackedStringArray()\n\tvar i := n\n\twhile i >= 1:\n\t\tout.append(str(i))\n\t\ti -= 1\n\treturn "\\n".join(out)\n'}
PY = {'Sum two': 'import sys\na, b = map(int, sys.stdin.read().split())\nprint(a + b)\n',
      'Max of list': 'import sys\nl = sys.stdin.read().strip().split("\\n")\nxs = list(map(int, l[1].split()))\nm = xs[0]\nfor x in xs[1:]:\n    if x > m:\n        m = x\nprint(m)\n',
      'Count down': 'import sys\nn = int(sys.stdin.read())\nfor i in range(n, 0, -1):\n    print(i)\n'}
ANS = {}
CHATS = 0
for f in os.environ.get('MOCK_JOBS', '').split(','):
    if f and os.path.exists(f):
        for l in open(f):
            if l.strip(): j = json.loads(l); ANS[j['text']] = j.get('answer')
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, obj, code=200):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if gate_get(self): return
        self._send({'status': 'ok'} if self.path.startswith('/health') else {'data': [{'id': 'mock'}]})
    def do_POST(self):
        q = json.loads(self.rfile.read(int(self.headers.get('content-length', 0))) or b'{}')
        import time; time.sleep(float(os.environ.get('MOCK_DELAY', '0')))
        # Dec 1 (core mix 27B lost 373 Rust jobs to one "fetch failed"): MOCK_DROP_EVERY=N closes every Nth chat ask with no
        # answer (a dropped connection; the client sees "fetch failed"); MOCK_DIE_AT=N makes the server quit at the Nth chat
        # ask, once per log file (a server that fell over: the pod must restart it and resume)
        if self.path.endswith('/chat/completions'):
            global CHATS; CHATS += 1
            if os.environ.get('MOCK_DIE_AT') and CHATS >= int(os.environ['MOCK_DIE_AT']) and not os.path.exists(sys.argv[2] + '.died'):
                open(sys.argv[2] + '.died', 'w').write(str(CHATS)); LOG.write(json.dumps({'injected': 'die', 'chat': CHATS}) + '\n'); LOG.flush(); os._exit(1)
            if int(os.environ.get('MOCK_DROP_EVERY', '0') or 0) and CHATS % int(os.environ['MOCK_DROP_EVERY']) == 0:
                LOG.write(json.dumps({'injected': 'drop', 'chat': CHATS}) + '\n'); LOG.flush()
                import socket; self.close_connection = True; self.connection.shutdown(socket.SHUT_RDWR); return
        if gate_post(self, q, LOG): return
        tools = {t['function']['name'] for t in q.get('tools', [])}
        msgs = q.get('messages', [])
        users = [m['content'] for m in msgs if m.get('role') == 'user' and isinstance(m.get('content'), str)]
        ask = next((k for u in users for k in ANS if u.startswith(k)), None)  # Bob may add his own note after the ask
        user = ' '.join(users); n_tool = sum(1 for m in msgs if m.get('role') == 'tool' or (m.get('role') == 'user' and str(m.get('content')).startswith('<tool_response>')))
        seen = ' '.join(str(m.get('content')) for m in msgs if m.get('role') == 'tool' or str(m.get('content')).startswith('<tool_response>'))
        d = re.search(r'C:\\Users\\you\\Projects\\[\w-]+', user); call = None
        if ask and 'mcp_use' in tools:
            if n_tool == 0: call = ('mcp_tools', {'app': 'Blender'})
            elif n_tool == 1 and ANS.get(ask): call = ('mcp_use', {'app': 'Blender', 'tool': 'execute_blender_code', 'inputs': {'code': ANS[ask]}, 'why': 'make the change'})
        elif d and 'practice-' in d.group(0) and 'run_command' in tools:  # write_file may not be offered first: Bob then retries with all his tools
            lang = 'rust' if 'rust-practice' in d.group(0) else 'godot' if 'godot-practice' in d.group(0) else 'python' if 'python-practice' in d.group(0) else 'js'
            sol = next((v for k, v in {'js': JS, 'rust': RS, 'godot': GD, 'python': PY}[lang].items() if k in seen), None)
            tgt = {'js': '\\solution.js', 'rust': '\\src\\main.rs', 'godot': '\\solution.gd', 'python': '\\solution.py'}[lang]
            run = {'js': {'cmd': 'node', 'args': ['test/run.js']}, 'rust': {'cmd': 'cargo', 'args': ['test']}, 'godot': {'cmd': 'godot', 'args': ['--headless', '--script', 'res://test/run.gd']}, 'python': {'cmd': 'python', 'args': ['-m', 'pytest', '-q', 'tests']}}[lang]
            k = n_tool - (1 if any('use_tools' in json.dumps(m.get('tool_calls') or []) for m in msgs) else 0)
            if n_tool == 0: call = ('read_file', {'path': d.group(0) + '\\README.md'})
            elif 'write_file' not in tools and sol: call = ('use_tools', {'group': 'documents'})  # as a real brain must when Bob didn't offer it
            elif k == 1 and sol: call = ('write_file', {'path': d.group(0) + tgt, 'content': sol})
            elif k == 2 and sol: call = ('run_command', {**run, 'cwd': d.group(0)})
        elif tools and n_tool == 0:
            pick = next((t for t in sorted(tools) if 'list' in t), sorted(tools)[0]); call = (pick, {'path': '.'})
        LOG.write(json.dumps({'tools': len(tools), 'kw': q.get('chat_template_kwargs'), 'n': len(msgs), 'call': call and call[0]}) + '\n'); LOG.flush()
        if call: msg = {'role': 'assistant', 'content': '', 'tool_calls': [{'id': f'c{n_tool}', 'type': 'function', 'function': {'name': call[0], 'arguments': json.dumps(call[1])}}]}
        else: msg = {'role': 'assistant', 'content': 'Done: I made the change and checked it. (mock answer)'}
        self._send({'choices': [{'message': msg, 'finish_reason': 'tool_calls' if call else 'stop'}], 'usage': {'completion_tokens': 5, 'prompt_tokens': 100}})
HTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
