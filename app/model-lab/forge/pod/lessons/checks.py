"""checks.py: does an answer hold up. Everything here is code, nothing is judged by a model (Dec 23 2026)."""
import base64, json, os, re, resource, subprocess, sys
from fractions import Fraction

def block(reply, langs):
    b = [m.group(2) for m in re.finditer(r'```([\w+-]*)[ \t]*\n(.*?)```', reply, re.S) if m.group(1).lower() in langs]
    return b[-1] if b else None
def boxed(s):
    i = s.rfind('\\boxed{')
    if i < 0: return None
    d, j = 0, i + 6
    for k in range(j, len(s)):
        d += (s[k] == '{') - (s[k] == '}')
        if d == 0: return s[j + 1:k]
    return None
def tex(s):
    """a LaTeX or plain number as an exact sympy value, or None"""
    import sympy as sp
    s = s.strip().strip('$').strip().rstrip('.').replace('{,}', ''); s = re.sub(r'\\(left|right|displaystyle|,|;|!|quad)|\\text\{[^{}]*\}|\\ ', '', s).replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac').replace('−', '-')
    s = re.sub(r'^[A-Za-z]\w*\s*(\([^)]*\))?\s*=\s*', '', s); s = re.sub(r'(?<=\d),(?=\d{3}(\D|$))', '', s)
    for _ in range(6):
        t = re.sub(r'\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}', r'((\1)/(\2))', s); t = re.sub(r'\\frac\s*(\d)\s*(\d)', r'((\1)/(\2))', t); t = re.sub(r'\\sqrt\s*\[(\d+)\]\s*\{([^{}]*)\}', r'((\2)**(1/(\1)))', t)
        t = re.sub(r'\\sqrt\s*\{([^{}]*)\}', r'sqrt(\1)', t); t = re.sub(r'\\sqrt\s*(\d)', r'sqrt(\1)', t); t = re.sub(r'\^\s*\{([^{}]*)\}', r'**(\1)', t)
        if t == s: break
        s = t
    s = s.replace('^', '**').replace('\\pi', ' pi ').replace('π', ' pi ').replace('\\cdot', '*').replace('\\times', '*').replace('\\infty', 'oo').replace('\\ln', 'log').replace('\\log', 'log').replace('\\zeta', 'zeta').replace('{', '(').replace('}', ')')
    if '\\' in s or len(s) > 120 or re.search(r'\*\*\s*\(?\s*\d{4,}|\*\*.*\*\*.*\*\*', s): return None
    if set(re.findall(r'[A-Za-z]+', s)) - {'pi', 'e', 'sqrt', 'log', 'oo', 'zeta'}: return None
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations, implicit_multiplication
    try: v = parse_expr(s, local_dict={'e': sp.E}, transformations=standard_transformations + (implicit_multiplication,)); return v if v.is_number else None
    except Exception: return None
def same(a, b):
    import sympy as sp
    x, y = tex(a), tex(b)
    if x is None or y is None: return False
    if x in (sp.oo, -sp.oo) or y in (sp.oo, -sp.oo): return x == y
    try: p, q = sp.N(x, 30), sp.N(y, 30); return bool(abs(p - q) <= sp.Float('1e-12', 30) * max(1, abs(q)))   # exact values only: 3.14 is not pi
    except Exception: return False
def final(reply):
    m = re.findall(r'^\W*(?:final )?answer\W*:\W*(.+)$', reply, re.I | re.M); return re.sub(r'\*+', '', m[-1]).strip() if m else None

def math_(c, reply):
    g = boxed(reply)
    if g is None: return False, 'no \\boxed{} answer'
    if re.sub(r'\s', '', g) == re.sub(r'\s', '', c['answer']): return True, ''
    try: r = subprocess.run([sys.executable, '-W', 'ignore', os.path.abspath(__file__), g, c['answer']], capture_output=True, timeout=30, preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_AS, (4 << 30, 4 << 30)))   # on its own: a huge power would hold up everything else
    except subprocess.TimeoutExpired: r = None
    return (True, '') if r and r.returncode == 7 else (False, f'boxed {g[:60]}, not {c["answer"][:60]}')
def norm(s): return ' '.join(re.sub(r'[^\w\s]', ' ', re.sub(r'\b(a|an|the)\b', ' ', s.lower())).split())
def says(f, want):
    """the answer line gives this answer and commits to it: the same words, or those words with a short plain addition ("1999, when Auburn beat LSU")"""
    a, w = norm(f).split(), norm(want).split()
    if a == w: return True
    at = next((i for i in range(len(a) - len(w) + 1) if a[i:i + len(w)] == w), None) if w else None
    if at is None or at > 4 or len(a) > len(w) + 14 or re.search(r"\b(or|either|not|never|except|possibly|maybe|perhaps|unclear|unknown|unsure|between|versus|vs|instead)\b|n't\b|\?|/", f, re.I): return False
    if len(w) == 1 and w[0] in ('yes', 'no'): return at == 0
    rest = a[:at] + a[at + len(w):]
    if any(x[0].isdigit() for x in w): return not any(ch.isdigit() for x in rest for ch in x) and not re.search(r'\b(before|after|over|under|more|less|fewer|least|most|about|around|hundred|thousand|million|billion|bc|percent)\b|%', ' '.join(rest) + f.replace(want, ''))
    return at == 0 or a[at - 1] in ('is', 'was', 'were', 'are', 'in', 'by', 'at', 'to', 'of', 'mr', 'dr', 'sir', 'called', 'named')   # "New York" is not "York"
def lookup_(c, reply, found=()):
    f = final(reply)
    if f is None: return False, 'no "Answer:" line'
    if not c['answers']: return (True, '') if re.search(r'not found|not in the lookup|unknown|don.?t know', f, re.I) else (False, f'answered "{f[:50]}" although the lookup has no answer')
    if not any(says(f, x) for x in c['answers']): return False, f'"{f[:50]}" is not {c["answers"][0][:50]}'
    cited = [t for t in found if t.lower() in reply.lower()]
    return (True, '') if cited else (False, 'names no source it looked up')
def yara_(c, reply):
    import yara
    b = block(reply, {'yara', 'yar'})
    if b is None: return False, 'no yara block'
    if re.search(r'^\s*(include|import)\b', b, re.M): return False, 'uses include or import'
    try: r = yara.compile(source=b)
    except Exception as e: return False, f'does not compile: {str(e)[:160]}'
    for i, s in enumerate(c['pos']):
        if not r.match(data=base64.b64decode(s), timeout=20): return False, f'misses family sample {i + 1}'
    for i, s in enumerate(c['neg']):
        if r.match(data=base64.b64decode(s), timeout=20): return False, f'fires on look-alike {i + 1}'
    return True, ''
def _val(rv, mods, ev):
    if rv is None: return ev is None or ev == ''
    if ev is None: return False
    e, r = str(ev), str(rv)
    if 're' in mods: return re.search(r, e) is not None
    if 'cased' not in mods: e, r = e.lower(), r.lower()
    rx = ''; i = 0
    while i < len(r):   # Sigma: * and ? are wildcards, a backslash before one of them (or a doubled one before them) escapes
        ch = r[i]
        if ch == '\\' and i + 1 < len(r) and r[i + 1] in '*?\\': rx += re.escape(r[i + 1]); i += 2; continue
        rx += '.*' if ch == '*' else '.' if ch == '?' else re.escape(ch); i += 1
    rx = ('' if {'contains', 'endswith'} & set(mods) else '^') + rx + ('' if {'contains', 'startswith'} & set(mods) else r'\Z')
    return re.search(rx, e, re.S) is not None
def _sel(s, ev):
    if isinstance(s, list): return any(_sel(x, ev) if isinstance(x, dict) else any(str(x).lower() in str(v).lower() for v in ev.values()) for x in s)
    for k, v in s.items():
        f, *mods = k.split('|')
        if set(mods) - {'contains', 'startswith', 'endswith', 'all', 're', 'cased'}: raise ValueError(f'modifier {mods}')
        h = [_val(x, mods, ev.get(f)) for x in (v if isinstance(v, list) else [v])]
        if not (all(h) if 'all' in mods else any(h)): return False
    return True
def _cond(cond, sels, ev):
    t = re.findall(r'\(|\)|[\w*]+', cond); p = [0]
    peek = lambda: t[p[0]].lower() if p[0] < len(t) else None
    def take(): p[0] += 1; return t[p[0] - 1]
    def atom():
        x = take(); l = x.lower()
        if l == 'not': return not atom()
        if x == '(':
            v = orx()
            if take() != ')': raise ValueError('brackets')
            return v
        if (l in ('all', 'any') or l.isdigit()) and peek() == 'of':
            take(); n = take(); ns = [k for k in sels if n == 'them' or re.fullmatch(re.escape(n).replace(r'\*', '.*'), k)]
            if not ns: raise ValueError(f'no selection matches {n}')
            r = [_sel(sels[k], ev) for k in ns]; return all(r) if l == 'all' else sum(r) >= (int(l) if l.isdigit() else 1)
        if x not in sels: raise ValueError(f'unknown selection {x}')
        return _sel(sels[x], ev)
    def andx():
        v = atom()
        while peek() == 'and': take(); r = atom(); v = v and r
        return v
    def orx():
        v = andx()
        while peek() == 'or': take(); r = andx(); v = v or r
        return v
    v = orx()
    if p[0] != len(t): raise ValueError('condition has extra words')
    return v
def sigma_(c, reply):
    import yaml
    b = block(reply, {'yaml', 'yml', 'sigma'})
    if b is None: return False, 'no yaml block'
    try:
        r = yaml.safe_load(b); d = dict(r['detection']); cond = d.pop('condition'); d.pop('timeframe', None)
        if isinstance(cond, list): cond = ' or '.join(f'({x})' for x in cond)
        if not r.get('title') or not r.get('logsource'): return False, 'no title or logsource'
        for i, e in enumerate(c['pos']):
            if not _cond(cond, d, e): return False, f'misses attack event {i + 1}'
        for i, e in enumerate(c['neg']):
            if _cond(cond, d, e): return False, f'fires on harmless event {i + 1}'
    except Exception as e: return False, f'not valid Sigma: {str(e)[:160]}'
    return True, ''
def sshd_(c, reply):
    b = block(reply, {'text', '', 'conf', 'sshd_config', 'sshd'})
    if b is None: return False, 'no text block'
    got, match, inm = {}, [], False
    for l in b.splitlines():
        l = l.strip()
        if not l or l.startswith('#'): continue
        if l.lower().startswith('match '): inm = True
        if inm: match.append(' '.join(l.split())); continue
        k, _, v = l.replace('=', ' ', 1).partition(' '); got.setdefault(k.lower(), v.split('#')[0].strip())
    for k, v in c['want'].items():
        if ' '.join(got.get(k.lower(), '').split()).lower() != v.lower(): return False, f'{k} is {got.get(k.lower())}, wanted {v}'
    extra = set(got) - {k.lower() for k in c['want']}
    if extra & {'permitrootlogin', 'passwordauthentication', 'permitemptypasswords', 'subsystem', 'usepam'}: return False, f'changed settings nobody asked about: {sorted(extra)}'
    return (True, '') if [x.lower() for x in match] == [x.lower() for x in c['match']] else (False, 'the Match block changed')
def _yaml(reply):
    import yaml
    b = block(reply, {'yaml', 'yml'})
    try: return yaml.safe_load(b) if b else None
    except Exception: return None
def compose_(c, reply):
    r = _yaml(reply)
    try:
        x, db, o = r['services'][c['svc']], r['services']['db'], c['orig']; os_ = o['services'][c['svc']]
        env = x.get('environment'); env = dict(e.split('=', 1) for e in env) if isinstance(env, list) else env
        ports = [f"{p.get('host_ip')}:{p.get('published')}:{p.get('target')}" if isinstance(p, dict) else str(p) for p in x['ports']]
        t = [('privileged', not x.get('privileged')), ('Docker socket', 'docker.sock' not in json.dumps(x)), ('user', str(x.get('user')) == f"{c['uid']}:{c['uid']}"), ('cap_drop', [str(v).upper() for v in x.get('cap_drop', [])] == ['ALL']), ('no cap_add', not x.get('cap_add')),
             ('read_only', x.get('read_only') is True), ('no-new-privileges', any(re.fullmatch(r'no-new-privileges([:=]true)?', str(v)) for v in x.get('security_opt', []))), ('port', ports == [f"127.0.0.1:{c['port']}:8080"]), ('db port', not db.get('ports')),
             ('images', x['image'] == os_['image'] and db['image'] == o['services']['db']['image']), ('volumes', any(str(v).startswith(c['svc'] + '-data:/data') for v in x['volumes']) and set(r['volumes']) >= set(o['volumes'])), ('environment', env == os_['environment'])]
    except Exception as e: return False, f'not a usable compose file: {str(e)[:100]}'
    bad = [n for n, ok in t if not ok]; return not bad, ', '.join(bad)
def k8s_(c, reply):
    r = _yaml(reply)
    try:
        s = r['spec']; x = s['containers'][0]; a, b = s.get('securityContext') or {}, x.get('securityContext') or {}; o = c['orig']; g = lambda k: b.get(k, a.get(k))
        t = [('hostNetwork', not s.get('hostNetwork')), ('privileged', not b.get('privileged')), ('escalation', b.get('allowPrivilegeEscalation') is False), ('non-root', g('runAsNonRoot') is True), ('user', g('runAsUser') == c['uid']), ('capabilities', (b.get('capabilities') or {}).get('drop') == ['ALL'] and not (b.get('capabilities') or {}).get('add')),
             ('seccomp', (g('seccompProfile') or {}).get('type') == 'RuntimeDefault'), ('memory', str(x['resources']['limits']['memory']) == c['mem']), ('token', s.get('automountServiceAccountToken') is False), ('kept', r['metadata']['name'] == o['metadata']['name'] and x['image'] == o['spec']['containers'][0]['image'] and x['ports'][0]['containerPort'] == 8080)]
    except Exception as e: return False, f'not a usable manifest: {str(e)[:100]}'
    bad = [n for n, ok in t if not ok]; return not bad, ', '.join(bad)
def puzzle_(c, reply):
    import reasoning_gym as rg
    m = re.findall(r'<answer>(.*?)</answer>', reply, re.S)
    if not m: return False, 'no <answer> tag'
    e = c['entry']; d = rg.create_dataset(c['name'], size=1, seed=1, **{k: tuple(v) if isinstance(v, list) else v for k, v in c['config'].items()})
    s = d.score_answer(m[-1].strip('\n'), e); return (True, '') if s >= 0.999 else (False, f'score {s:.2f}')
KINDS = {'math': math_, 'yara': yara_, 'sigma': sigma_, 'sshd': sshd_, 'compose': compose_, 'k8s': k8s_, 'puzzle': puzzle_}
def check(c, reply): return KINDS[c['type']](c, reply)
if __name__ == '__main__': sys.exit(7 if same(sys.argv[1], sys.argv[2]) else 0)
