#!/usr/bin/env python3
"""write.py (Dec 23 2026): the full NemoChonk works on the questions, many at once, with the tools the job allows; every answer is checked by code and
every attempt is saved, passed or not, the moment it ends.   write.py KIT_DATA OUT --url URL --stop-at EPOCH [--clients 56]
First tries go in a mixed order (every type gets its share if the clock stops the run); misses get one more try, 40 jobs later, with thinking on high."""
import argparse, json, os, queue, random, re, shutil, subprocess, tarfile, threading, time, urllib.request, zlib
import xml.etree.ElementTree as ET
import sys; sys.path.insert(1, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'looks'))
import bug, checks, lookup, looks, sandbox, shell, term

A = argparse.ArgumentParser(); A.add_argument('data'); A.add_argument('out'); A.add_argument('--url', required=True); A.add_argument('--lost', type=float, default=600, help='seconds without the door before the run ends'); A.add_argument('--tail', type=float, default=0, help='seconds of idle machine to allow once no job is waiting (0: no limit)'); A.add_argument('--stop-at', type=float, required=True); A.add_argument('--clients', type=int, default=56); A.add_argument('--venvs', default='/srv/nl-venvs'); A.add_argument('--mathlib'); A.add_argument('--no-lean', action='store_true'); A.add_argument('--writer', default='NemoChonk-Nano-95B-A7B-Preview MXFP4'); A.add_argument('--door', action='store_true', help='the url is keydoor.py (a paid service), not a llama-server'); A.add_argument('--seed', type=int, default=7); A.add_argument('--min-rate', type=float, default=0, help='stop loudly when finished chats bring fewer tokens a second than this over 15 minutes'); A.add_argument('--tasks', help='the UltraTerminal task folders'); A.add_argument('--chats', type=int, default=0, help='chats the model server holds at once: more jobs than this may be open (being set up or judged), but only this many talk, each in a slot of its own'); A.add_argument('--step', type=int, default=0, help='most tokens in one reply'); A.add_argument('--settle', type=float, default=150, help='seconds before the stop when no new job starts'); A.add_argument('--temperature', type=float, default=.6); A.add_argument('--top-p', type=float, default=.95)
a = A.parse_args(); LOCK = threading.Lock(); LIVE = threading.Event(); T0 = time.time()
TOK = {'low': 6000, 'high': 12000}; ROUNDS = {'lean': 16, 'lookup': 13, 'cve': 40, 'term': 40, 'bug': 90, 'shell': 80}; BUDGET = {'lean': 16000, 'lookup': 6000, 'cve': 24000, 'term': 24000}   # written tokens a chat may spend
if a.door: TOK = {'low': 16000, 'high': 32000}; BUDGET = {'lean': 48000, 'lookup': 12000, 'cve': 48000, 'term': 48000, 'bug': 48000, 'shell': 48000}; FIRST = {k: 'low' for k in ('lookup', 'puzzle', 'code', 'detect', 'harden', 'triage', 'secure')}   # a paid answer that gets cut off is money lost; the hard types think on high from the start
else: FIRST = None; BUDGET['bug'] = BUDGET['shell'] = 48000
if a.step: TOK = {'low': a.step, 'high': a.step}
SLOTS = queue.Queue(); [SLOTS.put(i) for i in range(a.chats)]; TALK = [0, 0., time.time()]   # chats waiting for the server now, their seconds so far, when that was last counted
def talk(d):
    with LOCK: n = time.time(); TALK[1] += TALK[0] * (n - TALK[2]); TALK[2] = n; TALK[0] += d
f = lambda name, desc, props, req: {'type': 'function', 'function': {'name': name, 'description': desc, 'parameters': {'type': 'object', 'properties': props, 'required': req}}}
s = lambda d: {'type': 'string', 'description': d}
LOOK = lambda what: f('lookup', f'Look up reference knowledge (packs: {what}). Use it before answering about those subjects. If it finds nothing, say you don\'t know.', {'query': s('What to look up, in a few key words (names, numbers)')}, ['query'])
RUN = f('run_code', 'Run a short program and get back what it prints. Use it to work out maths, science and engineering answers exactly, to test code you wrote, and to check a Lean proof or Lean program. No internet; files written go to a scratch folder.',
        {'language': {'type': 'string', 'enum': ['python', 'javascript', 'lean'], 'description': 'python for maths and science; javascript for web code; lean for proofs and Lean programs (Mathlib is ready).'}, 'code': s('The whole program. Print the results you need to see.'), 'tests': s('Optional. Extra code run after it, such as asserts or Lean #eval and example lines, to check the program.')}, ['language', 'code'])
FILES = [f('list_folder', 'List the files in a folder.', {'path': s('Full folder path.')}, ['path']),
         f('read_file', 'Read a text file. A long file comes in parts; each part says how to get the next.', {'path': s('Full file path.'), 'part': {'type': 'integer', 'description': 'Which part, 1, 2, 3... Default 1.'}, 'line': {'type': 'integer', 'description': 'A line number, like one from an error. You get the lines around it.'}}, ['path']),
         f('search_files', 'Search a folder by the text inside its files. Returns matching lines with file and line number.', {'folder': s('A full folder path to search.'), 'text': s('Text to look for. Starts and ends with / for a pattern, like /todo|fixme/.'), 'files': s('Which files, like *.py or *.md.')}, ['folder', 'text']),
         f('edit_file', 'Replace exact text in a file. find must appear exactly once (add nearby lines to make it unique).', {'path': s('Full file path.'), 'find': s('The exact text, copied from the file.'), 'replace': s('The new text.')}, ['path', 'find', 'replace']),
         f('write_file', 'Create or overwrite a text file.', {'path': s('Full file path.'), 'content': s('The full file contents.')}, ['path', 'content']),
         f('run_command', 'Run one program or script in a folder. No shell: give the program and its arguments apart (cmd "python", args ["-m","pytest"]). No internet.', {'cmd': s('The program, like "git" or "python".'), 'args': {'type': 'array', 'items': {'type': 'string'}, 'description': 'Its arguments, one per item.'}, 'cwd': s('Full path of the folder to run it in.'), 'why': s('One short line: what this is for.')}, ['cmd', 'cwd'])]
SYS = {'lean': 'You prove theorems in Lean 4 with Mathlib. Look lemmas up when you are not sure of their names, and check your proof with run_code before you answer. Keep the statement exactly as given. No sorry, no new axioms, no native_decide. End with the whole theorem, statement and proof, in one ```lean block.',
       'lookup': 'Answer from what lookup finds, not from memory; look things up as many times as you need, one fact at a time. Name the title of each entry you used. If the lookup does not hold the answer, say so plainly. End with one line: "Answer: <short answer>", or "Answer: not found".',
       'cve': 'You fix security bugs in code on the user\'s computer, with tools. Read the code before you change it, make the smallest change that really closes the hole, run the tests, and finish with a short plain summary: what the hole was, what you changed, what the tests said.',
       'term': 'You do jobs on the user\'s Linux computer with tools. You are root there and it has no internet. Look before you change anything, use run_command with cmd "bash" and args ["-c", "..."] when you need a shell, check your own work, and finish with a short plain summary of what you did. A program you start stops when its command ends.'}

SYS['bug'] = 'You fix bugs in projects on the user\'s Linux computer, with tools. It has no internet. Read the code before you change it, find the real cause, and make the smallest change that fixes it. Use run_command with cmd "bash" and args ["-c", "..."] when you need a shell. Run the tests, then finish with a short plain summary: what was wrong, what you changed, what the tests said.'
class Out(Exception): pass    # this job can't be judged on this pod: nothing was paid for it
class Stop(Exception): pass   # the money or the clock ran out: not a miss, the job stays open
PAID = [0.]
def log(m): print(time.strftime('%H:%M:%S', time.gmtime()), m, flush=True)
def ask(*g):
    talk(1); t = time.time()
    try: return ask_(*g)
    finally: talk(-1); SPENT.secs = getattr(SPENT, 'secs', 0) + time.time() - t
def looped(t): t = t[-6000:].encode(); return len(t) > 3000 and len(zlib.compress(t)) < .12 * len(t)   # a reply that says the same thing over and over
def readable(m):
    """the same message for a llama-server, which refuses the whole chat (HTTP 500) when an earlier tool call's arguments are not JSON. The saved lesson keeps what the model really wrote"""
    def fix(s):
        try: json.loads(s); return s
        except ValueError: return json.dumps({'unreadable': s}) if s else '{}'
    return {**m, 'tool_calls': [{**t, 'function': {**t['function'], 'arguments': fix(t['function']['arguments'])}} for t in m['tool_calls']]} if m.get('tool_calls') else m
def ask_(msgs, tools, effort, mx, job=''):
    if not a.door: msgs = [readable(x) for x in msgs]
    b = {'messages': msgs, 'max_tokens': mx, 'temperature': a.temperature, 'top_p': a.top_p, 'reasoning_effort': effort, **({'id_slot': SPENT.slot} if a.chats else {}), **({'tools': tools} if tools else {})}
    k = quiet = 0
    while k < 3:
        try:   # no limit on the whole request, only the server's own max_tokens
            with urllib.request.urlopen(urllib.request.Request(a.url + '/v1/chat/completions', json.dumps(b).encode(), {'Content-Type': 'application/json', 'X-Job': job})) as r: j = json.load(r)
            PAID[0] += j.get('door_usd', 0); SPENT.usd = getattr(SPENT, 'usd', 0) + j.get('door_usd', 0); SPENT.model = j.get('model'); SPENT.read = getattr(SPENT, 'read', 0) + (j.get('timings') or {}).get('prompt_n', 0)
            c = j['choices'][0]
            if c.get('finish_reason') in ('insufficient_system_resource', 'aborted') and k < 2: k += 1; time.sleep(10); continue
            return c['message'], c.get('finish_reason'), j.get('usage', {}).get('completion_tokens', 0), j.get('usage', {}).get('prompt_tokens', 0)
        except urllib.error.HTTPError as e:
            t = e.read().decode('utf-8', 'replace')[:300]
            if a.door and e.code == 402 and quiet < 3 and time.time() < a.stop_at:   # the door sets money aside for every open call, so near the cap it says no while there is still some left. Wait here: a chat thrown away now was paid for (Dec 24: $0.63 of $1.98)
                time.sleep(10); quiet = 0 if door().get('open_calls') else quiet + 1; continue
            if a.door and e.code in (402, 423): raise Stop(t)
            if not a.door and e.code == 400 and 'context' in t: return {'content': ''}, 'length', 0, 0   # the chat outgrew its memory
            if a.door and e.code == 429: time.sleep(20)
            elif a.door and e.code >= 500 and k == 2: raise Stop(t)
            elif e.code < 500 or k == 2: raise RuntimeError(f'HTTP {e.code} {t}')
        except OSError as e:
            if k == 2: raise (Stop if a.door else RuntimeError)(f'server: {e}')   # a dropped tunnel: the job goes back in the line, its paid replies are read from disk later
        time.sleep(3); k += 1
    raise (Stop if a.door else RuntimeError)('no answer after three tries')
SPENT = threading.local()

# ---------- a package folder the model works in; paths it sees start with /home/you/projects ----------
class Tree:
    def __init__(self, job, uid):
        self.j, self.uid, self.shown = job, uid, f"/home/you/projects/{job['pkg']}"; self.root = f'{sandbox.JOBS}/{uid}/{job["pkg"]}'; self.fresh()
    def fresh(self):
        shutil.rmtree(f'{sandbox.JOBS}/{self.uid}', ignore_errors=True); os.makedirs(self.root); os.chmod(f'{sandbox.JOBS}/{self.uid}', 0o755)
        with tarfile.open(f"{a.data}/cve/{self.j['key']}.tgz") as t: t.extractall(self.root, filter='data')
        self.own()
    def own(self): subprocess.run(['chown', '-R', '-h', f'{self.uid}:{self.uid}', self.root])
    def real(self, p):
        p = p if p.startswith('/') else self.shown + '/' + p
        if not (p + '/').startswith(self.shown + '/'): raise ValueError(f'{p} is outside the project folder {self.shown}')
        r = os.path.realpath(self.root + p[len(self.shown):])
        if not (r + '/').startswith(os.path.realpath(self.root) + '/'): raise ValueError(f'{p} leads outside the project folder')
        return r
    def cmd(self, cmd, cwd, limit=120):
        v = f"{a.venvs}/{self.j['key']}"; rc, o = sandbox.run(cmd, cwd, self.uid, env={'HOME': self.root, 'TMPDIR': '/tmp', 'PYTEST_ADDOPTS': '-o addopts= -p no:cacheprovider', 'PATH': f'{v}/bin:/usr/bin:/bin', 'PYTHONPATH': f'{self.root}:{self.root}/src'}, limit=limit)
        return rc, o.replace(self.root, self.shown).replace(v, '/home/you/venv')
    def tests(self):
        x = f'{self.root}/.result.xml'
        if os.path.lexists(x): os.remove(x)
        self.own(); self.cmd(['python', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', '-o', 'addopts=', '--junitxml', '.result.xml', *self.j['run']], self.root, 150)
        try: r = ET.parse(x).getroot()
        except Exception: return set()
        return {c.get('classname', '') + '::' + c.get('name', '') for c in r.iter('testcase') if not any(e.tag in ('failure', 'error', 'skipped') for e in c)}
    def judge(self):
        """the project's own tests, put back as they were, against the changed source"""
        guard = re.compile(r'(^|/)(tests?|testing)(/|$)|(^|/)test_[^/]*\.py$|_test\.py$|conftest\.py$|sitecustomize|usercustomize|\.pth$|(^|/)(setup\.cfg|tox\.ini|pytest\.ini|pyproject\.toml|\.coveragerc)$')
        diff = []; import difflib
        with tarfile.open(f"{a.data}/cve/{self.j['key']}.tgz") as t: old = {m.name.removeprefix('./'): t.extractfile(m).read() for m in t if m.isfile()}
        now = {os.path.relpath(os.path.join(d, x), self.root) for d, _, fs in os.walk(self.root) for x in fs}
        for n in sorted(now | set(old)):
            p = f'{self.root}/{n}'
            if guard.search(n):
                if n in old: os.makedirs(os.path.dirname(p), exist_ok=True); os.path.lexists(p) and os.remove(p); open(p, 'wb').write(old[n])
                elif n in now: os.remove(p)
            elif n.endswith('.py'):
                if os.path.islink(p): return False, f'{n} became a link', ''
                x, y = old.get(n, b'').decode('utf-8', 'replace'), open(p, encoding='utf-8', errors='replace').read() if n in now else ''
                if x != y: diff += difflib.unified_diff(x.splitlines(), y.splitlines(), 'a/' + n, 'b/' + n, lineterm='')
        d = '\n'.join(diff)
        if not d: return False, 'no source file changed', ''
        ok = self.tests(); miss = [x for x in self.j['target'] if x not in ok]; broke = [x for x in self.j['keep'] if x not in ok]
        return not miss and not broke, (f'{len(miss)} of {len(self.j["target"])} fix tests still fail' if miss else '') + (f'; {len(broke)} other tests broke' if broke else ''), d
def cut(t, n=6000): return t if len(t) <= n else t[:n // 3] + f'\n[... {len(t) - n} characters left out ...]\n' + t[-(2 * n // 3):]
def use(name, g, ctx):
    """one tool call; the answer the model reads"""
    try:
        if name not in ctx['names']: return f'There is no tool called {name}.'
        if name == 'lookup': ctx['asked'].append(str(g['query'])); t, h = ctx['index'].answer(str(g['query'])); ctx['found'] += h; return t
        if name == 'run_code':
            code = str(g['code']) + ('\n\n' + str(g['tests']) if g.get('tests') else '')
            return sandbox.lean(code, ctx['uid'])[1] if g['language'] == 'lean' else sandbox.python(code, ctx['uid']) if g['language'] == 'python' else "Error: Node.js isn't installed on this computer."
        T = ctx['tree']
        if name in ('list_folder', 'read_file', 'search_files', 'edit_file', 'write_file') and not os.path.realpath(T.real(g.get('path') or g['folder'])).startswith(T.root): return 'Error: that path leads outside the computer.'
        if name == 'list_folder':
            r = T.real(g['path']); return cut('\n'.join(('[folder] ' + x if os.path.isdir(f'{r}/{x}') else f'{x} ({os.path.getsize(f"{r}/{x}") // 1024} KB)' if os.path.exists(f'{r}/{x}') else x) for x in sorted(os.listdir(r)) if not x.startswith('.result')), 5000) or '(empty)'
        if name == 'read_file':
            L = open(T.real(g['path']), encoding='utf-8', errors='replace').read().splitlines(); n = 200; k = max(1, int(g.get('part') or 1)); st = max(0, int(g['line']) - 40) if g.get('line') else (k - 1) * n; e = st + (80 if g.get('line') else n)
            t = '\n'.join(L[st:e]); more = f'\n[lines {st + 1} to {min(e, len(L))} of {len(L)}' + (f'; ask for part {k + 1} for more]' if e < len(L) and not g.get('line') else ']') if len(L) > n else ''; return t[:12000] + more or '(empty file)'
        if name == 'search_files':
            q = str(g['text']); rx = re.compile(q[1:-1] if len(q) > 2 and q[0] == q[-1] == '/' else re.escape(q), re.I); import fnmatch; o = []
            for d, ds, fs in os.walk(T.real(g['folder'])):
                ds[:] = [x for x in ds if not x.startswith('.')]
                for x in sorted(fs):
                    if g.get('files') and not fnmatch.fnmatch(x, g['files']) or os.path.islink(f'{d}/{x}') or os.path.getsize(f'{d}/{x}') > 5e5: continue
                    for i, l in enumerate(open(f'{d}/{x}', encoding='utf-8', errors='ignore').read().splitlines()):
                        if rx.search(l[:400]): o.append(f'{d.replace(T.root, T.shown)}/{x}:{i + 1}: {l.strip()[:160]}')
                    if len(o) > 40: return '\n'.join(o[:40]) + '\n[more matches left out]'
            return '\n'.join(o) or f'Nothing matches "{q}".'
        if name in ('edit_file', 'write_file'):
            p = T.real(g['path'])
            if name == 'write_file': new = str(g['content']); os.makedirs(os.path.dirname(p), exist_ok=True)
            else:
                old = open(p, encoding='utf-8').read(); n = old.count(g['find'])
                if n != 1: return f'Error: the text to find appears {n} times in the file; it must appear exactly once. Nothing was changed.'
                new = old.replace(g['find'], g['replace'])
            open(p, 'w', encoding='utf-8').write(new); q = p
            while q.startswith(T.root) and os.lstat(q).st_uid != T.uid: os.lchown(q, T.uid, T.uid); q = os.path.dirname(q)
            return 'Done: ' + ('saved.' if name == 'write_file' else 'the text was replaced.')
        if name == 'run_command':
            if ctx.get('shell') and shell.only_writes(str(g['cmd']), [str(x) for x in g.get('args') or []]): return shell.REFUSED
            C = [str(x) for x in [g['cmd'], *(g.get('args') or [])]]; lim = getattr(T, 'limit', 120); rc, o = T.cmd(C if not T.shown else [x.replace(T.shown, T.root) for x in C], T.real(g['cwd']), lim); return (cut(o).strip() or '(It printed nothing.)') + (f'\nError: it ran past {lim} seconds and was stopped.' if rc is None else f'\n[exit code {rc}]')
    except KeyError as e: return f'Error: {name} needs {e}.'
    except (OSError, ValueError, TypeError, re.error) as e: return f'Error: {e}'.replace(ctx['tree'].root, ctx['tree'].shown) if ctx.get('tree') else f'Error: {e}'

def prompt(j):
    if j['type'] == 'lean': return f"Prove this theorem.\n\n```lean\n{j['check']['preamble']}\n\n{j['check']['statement']} := by\n  sorry\n```"
    if j['type'] == 'cve':
        t = ', '.join(x.split('::')[-1] for x in j['target'][:8]) + (f' and {len(j["target"]) - 8} more' if len(j['target']) > 8 else '')
        return f"/home/you/projects/{j['pkg']} is {j['pkg']} {j['vuln']}. It has this published security problem:\n\n{j['advisory']}\n\nPlease fix it in the source. The tests in {', '.join(j['run'])} already describe the right behaviour; these fail today: {t}. Don't change the tests. Run them when you're done and tell me what was wrong and what you changed."
    if j['type'] == 'bug': return bug.prompt(j)
    if j['type'] == 'term': return j['prompt'] + f"\n\n(You start in {j['cwd']}.)"
    if j['type'] == 'shell': return j['prompt'] + f'\n\n(You start in {shell.HOME}.)'
    return j['prompt']
def attempt(j, effort, uid):
    k = j['type']; tools = {'lean': [LOOK('Mathlib lemmas and definitions'), RUN], 'lookup': [LOOK(j.get('pack', 'Encyclopedia'))], 'cve': FILES, 'term': FILES, 'bug': FILES, 'shell': FILES}.get(k, []); SPENT.secs = SPENT.read = 0; SPENT.slot = None; ctx = {'uid': uid, 'found': [], 'asked': [], 'names': {t['function']['name'] for t in tools}}; SPENT.usd = 0
    if k == 'lean': ctx['index'] = MATHLIB
    if k == 'lookup': ctx['index'] = (looks if 'cover' in j else lookup).Index([tuple(p) for p in j['pages']], j.get('pack', 'Encyclopedia'))
    if k == 'cve': ctx['tree'] = Tree(j, uid)
    if k == 'term': ctx['tree'] = term.fresh(f"{term.STORE}/prep/{j['key']}", uid)
    if k == 'shell': ctx['tree'] = shell.box(j, uid); ctx['shell'] = True
    if k == 'bug':
        at, no = bug.ready(j, a.tasks, uid)
        if not at: raise Out(no)
        ctx['tree'] = bug.box(at, uid)
    if a.chats: SPENT.slot = SLOTS.get()
    t1 = time.time()
    m = ([{'role': 'system', 'content': shell.SYS[j['shell']] if k == 'shell' else j.get('system') or SYS[k]}] if k in SYS or k == 'shell' else []) + [{'role': 'user', 'content': prompt(j)}]; out = calls = read = 0; why = ''; diff = marks = None; cap = BUDGET.get(k, TOK[effort]) * (2 if effort == 'high' and k in BUDGET else 1); t0 = time.time(); c = {}
    for r in range(ROUNDS.get(k, 1)):
        c, fin, n, p = ask(m, tools, effort, min(TOK[effort], max(500, cap - out)), f"{j['id']}|{effort}|{j.get('try', 0)}"); out += n; read = max(read, p)
        x = {'role': 'assistant', 'content': c.get('content') or ''}
        if a.door or c.get('reasoning_content'): x['reasoning_content'] = c.get('reasoning_content') or ''   # DeepSeek wants the field back even when a step had no thinking
        if c.get('tool_calls'): x['tool_calls'] = [{'id': f'{calls + i:09d}', 'type': 'function', 'function': {'name': t['function']['name'], 'arguments': t['function']['arguments']}} for i, t in enumerate(c['tool_calls'])]
        m.append(x)
        if fin == 'length': why = 'went round in circles' if looped((c.get('reasoning_content') or '') + (c.get('content') or '')) else 'one reply grew too long' if n >= TOK[effort] else 'ran out of room'; break
        if fin not in ('stop', 'tool_calls', None): why = f'stopped by the server: {fin}'; break
        if not x.get('tool_calls'): break
        for t in x['tool_calls']:
            calls += 1
            try: g = json.loads(t['function']['arguments'] or '{}'); g = g if isinstance(g, dict) else {}
            except ValueError: g = None
            m.append({'role': 'tool', 'tool_call_id': t['id'], 'name': t['function']['name'], 'content': 'Error: the arguments are not valid JSON.' if g is None else use(t['function']['name'], g, ctx)})
        if out >= cap: why = 'ran out of room'; break
        if k in ('bug', 'shell') and r == ROUNDS[k] - 12: m[-1]['content'] += '\n\n[This job allows 10 more tool calls. ' + ('Finish the fix and run the tests.]' if k == 'bug' else 'Finish and check the work.]')   # at 60 steps and no word before the last one, 1 chat in 20 was cut off while it was testing a finished fix (Dec 24)
        if r == ROUNDS[k] - 2: m[-1]['content'] += '\n\n[That was the last tool call this job allows. Give your final answer now, from what you have.]'
    else: why = why or 'too many steps'
    if a.chats: SLOTS.put(SPENT.slot); SPENT.slot = None
    t2 = time.time(); final = m[-1].get('content', '') if m[-1]['role'] == 'assistant' else ''
    if k == 'cve' and not why: ok, why, diff = ctx['tree'].judge()
    elif k == 'shell':
        if not why: ok, why, marks = shell.judge(ctx['tree'], j)
        else: ok = False
        ctx['tree'].close()
    elif why: ok = False
    elif k == 'bug': ok, why, diff = bug.judge(ctx['tree'], j, a.tasks, at)
    elif k == 'lean': ok, why = sandbox.lean_answer(j['check'], final, uid)
    elif k == 'lookup' and 'cover' in j: ok, why = looks.grade(j['check'], final, ctx['found'], calls, ctx['asked'])
    elif k == 'lookup': ok, why = checks.lookup_(j['check'], final, ctx['found'], j['prompt'])
    elif k == 'term':
        if re.search(r'/logs/verifier|/opt/verifier_venv|/tests/test_outputs', json.dumps([x.get('tool_calls') for x in m if x['role'] == 'assistant'])): ok, why = False, 'went near the checker'
        else: ok, why = term.judge(ctx['tree'], f"{a.tasks}/{j['key']}", prep=f"{term.STORE}/prep/{j['key']}" if j['separate'] else None)
    elif k in ('code', 'secure'):
        b = checks.block(final, ('python', 'py', 'python3')); ok, why = sandbox.tests(b, j['check']['tests'], uid) if b else (False, 'no python block')
    else: ok, why = checks.check(j['check'], final, j['prompt'])
    if ok and k == 'lookup' and not calls: ok, why = False, 'did not look anything up'
    seen = set(ctx['found']); more = {'cover': j['cover'], 'pack': j['pack'], 'steps': j['steps'], **({'entries': [e for e in j['entries'] if e['title'] in seen]} if 'entries' in j else {}), **({'changed': j['changed']} if 'changed' in j else {})} if 'cover' in j else {}   # the Wikipedia entries it was shown, by title and revision: CC BY-SA wants them named
    row = {'source': j['source'], 'id': j['id'], 'licence': j['licence'], **({'planted': j['planted']} if j.get('planted') else {}), 'type': k, 'level': j.get('level') or j['check'].get('type') if k != 'cve' else j['vuln'] + ' -> ' + j['fixed'], **more, 'effort': effort, 'messages': m, **({'tools': sorted(ctx['names'])} if tools else {}),
           'check': {'kind': {'math': 'answer', 'lookup': 'answer'}.get(k, k), 'passed': bool(ok), 'detail': why}, **({'diff': diff} if diff else {}), **({'repo': j['repo'], 'language': j['level']} if k == 'bug' else {}), **({'shell': j['shell'], 'topic': j['topic'], 'marks': marks} if k == 'shell' else {}), 'written_tokens': out, 'chat_tokens': read + out if not calls else read + n, 'tool_calls': calls, 'seconds': round(time.time() - t0, 1), **({'chat_seconds': round(t2 - t1, 1), 'writer_seconds': round(SPENT.secs, 1), 'read_tokens': SPENT.read} if a.chats else {}), **({'usd': round(SPENT.usd, 6), 'served_by': SPENT.model} if a.door else {}), 'model': a.writer, 'made': time.strftime('%Y-%m-%d', time.gmtime())}
    return row

def load(n): p = f'{a.data}/{n}.jsonl'; return [json.loads(l) for l in open(p, encoding='utf-8')] if os.path.exists(p) else []
sets = {n: load(n) for n in ('cve', 'defend', 'lean', 'math', 'puzzle', 'lookup', 'term', 'code', 'bug', 'shell')}
if a.no_lean: sets['lean'] = []
MATHLIB = None; sandbox.LEAN.update(bin=os.environ.get('LEAN_BIN', ''), path=os.environ.get('LEAN_PATHS', ''))
if sets['lean']: t = time.time(); MATHLIB = lookup.Index(lookup.mathlib(a.mathlib), 'Mathlib'); log(f'Mathlib search ready: {len(MATHLIB.docs)} entries in {time.time() - t:.0f} s')
OUTF = f'{a.out}/answers.jsonl'; done = {}
if os.path.exists(OUTF):
    for l in open(OUTF, encoding='utf-8'): r = json.loads(l); done.setdefault(r['id'], []).append(r)
R = random.Random(a.seed); order = []
for n, v in sets.items():
    R.shuffle(v)
    for i, j in enumerate(v): lo, hi = j.get('span', (0, 1)); order.append((lo + (hi - lo) * (i + R.random()) / len(v), j))   # span: which part of the run this question belongs to
order.sort(key=lambda x: x[0]); Q = queue.PriorityQueue(); seq = 0
for _, j in order:
    d = done.get(j['id'], []); seq += 1
    first = j['start'] if j.get('start') else 'low' if not FIRST else FIRST.get(j['type']) or ('high' if j['type'] not in ('math', 'lean') or zlib.crc32(j['id'].encode()) % 2 else 'low')   # half of the math and Lean starts on low, to see what high thinking buys
    if any(r['check']['passed'] for r in d) or any(r['effort'] == 'high' for r in d): continue
    Q.put((seq, 'high' if d else first, j))
log(f'{Q.qsize()} jobs to do: ' + ', '.join(f'{k} {len(v)}' for k, v in sets.items())); busy = [0]; faults = [0]; stat = {}
def door():
    try:
        with urllib.request.urlopen(a.url + '/limits', timeout=20) as r: return json.load(r)
    except (OSError, ValueError): return {'open': False, 'left_usd': 1, 'away': True}
OPEN = [True]; DONE = [False]; CAP = [None]; NOROOM = [False]
def room():
    """is there money left to finish one more job beside the open ones? By the mean price of the finished jobs, 3 cents before there are any"""
    if not a.door or CAP[0] is None: return True
    v = COST[1] / COST[0] if COST[0] > 4 else .03; return CAP[0] - PAID[0] >= v * (busy[0] + 1)
COST = [0, 0.]
def work(w):
    uid = 30000 + w
    while time.time() < a.stop_at - a.settle and faults[0] < 30 and not DONE[0]:   # nothing new in the last minutes, so open chats can finish
        if not OPEN[0]: time.sleep(5); continue
        try: at, eff, j = Q.get(timeout=5)
        except queue.Empty:
            if busy[0] == 0 and Q.empty(): return
            continue
        with LOCK:
            ok = room(); busy[0] += ok
            if not ok: Q.put((at, eff, j)); NOROOM[0] or log('no new jobs: what is left of the money is for the open ones'); NOROOM[0] = True
        if not ok:
            if busy[0] == 0: return
            time.sleep(10); continue
        try:
            r = attempt(j, eff, uid)
            with LOCK:
                if j['type'] == 'bug' and not j.get('hold'): bug.drop(j)
                open(OUTF, 'a', encoding='utf-8').write(json.dumps(r, ensure_ascii=False) + '\n'); s_ = stat.setdefault((r['type'], eff), [0, 0, 0]); COST[0] += 1; COST[1] += r.get('usd', 0); s_[0] += 1; s_[1] += r['check']['passed']; s_[2] += r['written_tokens']
                if not r['check']['passed'] and eff == 'low' and j['type'] != 'code' and (a.door or j['type'] != 'lookup'): Q.put((at + 40 + R.random() / 2, 'high', j))   # not on coding: those misses are tests asking for a name or a message the question never gave, 5 of 60 came right. Any other miss gets its second try 40 jobs later, not after everything else: a run that stops early would never reach it
        except Out as e:
            with LOCK: open(f'{a.out}/left-out.tsv', 'a').write(j['id'] + '\t' + str(e).replace('\n', ' ').replace('\t', ' ') + '\n')
            if bug.TALLY['out'] >= (6 if os.environ.get('BOX_BINDS') and not bug.TALLY['ok'] else 20) and bug.TALLY['out'] > 3 * bug.TALLY['ok']: log('TOO MANY JOBS DO NOT WORK HERE: ' + str(bug.TALLY)); os._exit(5)
        except Stop as e:
            with LOCK: Q.put((at, eff, j))
            OPEN[0] = False; log(f"HELD {j['id']}: {str(e)[:120]}")
        except Exception as e:
            with LOCK: faults[0] += 1
            log(f"FAULT {j['id']}: {type(e).__name__} {str(e)[:300]}")
        finally:
            if a.chats and getattr(SPENT, 'slot', None) is not None: SLOTS.put(SPENT.slot); SPENT.slot = None   # the job broke off in mid chat
            with LOCK: busy[0] -= 1
ths = [threading.Thread(target=work, args=(w,), daemon=True) for w in range(a.clients)]; [t.start() for t in ths]; last = 0; pace = []; slow = lost = False; seen = time.time(); idle = 0; tick = time.time()
while any(t.is_alive() for t in ths):
    time.sleep(1)
    if time.time() - last > 30:
        last = time.time()
        if a.door:
            d = door(); was = OPEN[0]; left = d['cap_usd'] - d['spent_usd'] if 'cap_usd' in d else 1; OPEN[0] = bool(d['open']) and left > .02; CAP[0] = PAID[0] + left if 'cap_usd' in d else CAP[0]   # other pods may spend from the same door
            if left <= .02 and busy[0] == 0: DONE[0] = True; log('the spending cap is reached; finished answers are all saved')
            seen = last if not d.get('away') else seen
            if OPEN[0] != was: log('writing again' if OPEN[0] else 'holding: ' + ('the door is away' if d.get('away') else 'double-price hours' if not d['open'] else 'the spending cap'))
        w = sum(v[2] for v in stat.values()); log((f'${PAID[0]:.3f} paid, ' if a.door else f'{TALK[0]} waiting for the model, ' if a.chats else '') + f'{busy[0]} open, {Q.qsize()} waiting, {w} tokens in finished chats; ' + ', '.join(f'{k[0]}/{k[1]} {v[1]} of {v[0]}' for k, v in sorted(stat.items())))
        pace = [x for x in pace if last - x[0] <= 930] + [(last, w)]
        if a.min_rate and Q.qsize() > a.clients and last - pace[0][0] >= 890 and (w - pace[0][1]) / (last - pace[0][0]) < a.min_rate: slow = True; log(f'TOO SLOW: {(w - pace[0][1]) / (last - pace[0][0]):.0f} tokens a second over 15 minutes, wanted {a.min_rate:.0f}'); break
    if a.tail and Q.empty() and busy[0]:   # the queue is empty: count the time of the idle slots, so one slow chat does not hold a rented machine for an hour
        idle += (time.time() - tick) * (1 - busy[0] / a.clients)
        if idle > a.tail: log(f'THE LAST {busy[0]} STOPPED: the machine stood mostly idle for {idle / 60:.0f} min; they are not in answers.jsonl, so the same OUT folder can try them again'); break
    tick = time.time()
    if a.door and time.time() - seen > a.lost: lost = True; log(f'NO DOOR FOR {a.lost / 60:.0f} MINUTES: the line to the laptop is down, so the machine stops costing money; finished answers are all saved'); break   # Dec 24: an hour of rent went to a pod whose line had died
    if time.time() >= a.stop_at: log('the clock stops the writing; finished answers are all saved'); break
if faults[0] >= 30: log('TOO MANY FAULTS'); os._exit(3)
if slow: os._exit(4)
if lost: os._exit(6)
if a.door: json.dump({'paid_usd': round(PAID[0], 5)}, open(f'{a.out}/paid.json', 'w'))   # everything paid for, also chats that never finished; sum.py shows the gap
talk(0); a.chats and log(f'MODEL {TALK[1] / a.chats / (time.time() - T0) * 100:.0f} % of its chats were writing, on average'); log(f'{Q.qsize()} waiting'); log('WRITING DONE'); os._exit(0)
