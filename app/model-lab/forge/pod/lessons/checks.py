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
        t = re.sub(r'\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}', r'((\1)/(\2))', s); t = re.sub(r'\\frac\s*(\d)\s*(\d)', r'((\1)/(\2))', t); t = re.sub(r'\\frac\s*(\d)\s*\{([^{}]*)\}', r'((\1)/(\2))', t); t = re.sub(r'\\frac\s*\{([^{}]*)\}\s*(\d)', r'((\1)/(\2))', t); t = re.sub(r'\\sqrt\s*\[(\d+)\]\s*\{([^{}]*)\}', r'((\2)**(1/(\1)))', t)
        t = re.sub(r'\\sqrt\s*\{([^{}]*)\}', r'sqrt(\1)', t); t = re.sub(r'\\sqrt\s*(\d|\\pi|(?<=\s)e\b)', r'sqrt(\1)', t); t = re.sub(r'\^\s*\{([^{}]*)\}', r'**(\1)', t)
        if t == s: break
        s = t
    s = s.replace('^', '**').replace('\\pi', ' pi ').replace('π', ' pi ').replace('\\cdot', '*').replace('\\times', '*').replace('\\infty', 'oo').replace('\\ln', 'log').replace('\\log', 'log').replace('\\zeta', 'zeta').replace('{', '(').replace('}', ')')
    if '\\' in s or len(s) > 120 or re.search(r'\*\*\s*\(?\s*\d{4,}|\*\*.*\*\*.*\*\*', s): return None
    if set(re.findall(r'[A-Za-z]+', s)) - {'pi', 'e', 'sqrt', 'log', 'oo', 'zeta'}: return None
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations, implicit_multiplication, rationalize
    try: v = parse_expr(s, local_dict={'e': sp.E}, transformations=standard_transformations + (rationalize, implicit_multiplication)); return v if v.is_number else None
    except Exception: return None
def same(a, b):
    import sympy as sp
    x, y = tex(a), tex(b)
    if x is None or y is None: return False
    if x in (sp.oo, -sp.oo) or y in (sp.oo, -sp.oo): return x == y
    try: p, q = sp.N(x, 30), sp.N(y, 30); return bool(abs(p - q) <= sp.Float('1e-20', 30) * (abs(q) or 1))   # exact values only: 3.14 is not pi
    except Exception: return False
def final(reply):
    m = re.findall(r'^\W*(?:final )?answer\W*:\W*(.+)$', reply, re.I | re.M); return re.sub(r'\*+', '', m[-1]).strip() if m else None

def tail(s):
    """the right side of "name = value" or "this implies that", when the box holds one statement; a list of statements stays as it is"""
    s = re.sub(r'\\[ ,;!]|\$', ' ', s).strip().rstrip('.').strip(); t = re.split(r'\\(?:Longrightarrow|Rightarrow|implies|therefore)(?![A-Za-z])', s)[-1].strip()
    if t != s or t.count('=') != 1 or re.search(r',|\\q?quad|\\text|\\(?:in|ne|neq|le|ge|leq|geq|pm|approx|sim|equiv|pmod)(?![A-Za-z])|[<>≈]', t): return t
    return t.split('=')[1].strip()
FUN = {'arccos': 'acos', 'arcsin': 'asin', 'arctan': 'atan', 'sin': 'sin', 'cos': 'cos', 'tan': 'tan', 'ln': 'log', 'log': 'log', 'exp': 'exp', 'sqrt': 'sqrt'}
def expr(s):
    """like tex(), and it also reads one-letter unknowns and the common functions; None when anything is left over"""
    import sympy as sp
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations, implicit_multiplication, split_symbols, rationalize
    v = tex(s)
    if v is not None: return v
    s = re.sub(r'\\(left|right|displaystyle|,|;|!|quad|bigl|bigr|big)(?![A-Za-z])|\\ |\$', ' ', s).replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac').replace('−', '-').strip().rstrip('.')
    for _ in range(6):
        t = re.sub(r'\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}', r'((\1)/(\2))', s); t = re.sub(r'\\frac\s*(\w)\s*(\w)', r'((\1)/(\2))', t); t = re.sub(r'\\sqrt\s*\{([^{}]*)\}', r' sqrt(\1)', t); t = re.sub(r'\\sqrt\s*(\w)', r' sqrt(\1)', t); t = re.sub(r'\^\s*\{([^{}]*)\}', r'**(\1)', t)
        if t == s: break
        s = t
    s = re.sub(r'\\(' + '|'.join(FUN) + r')(?![A-Za-z])\s*(\d+|[A-Za-z](?![A-Za-z]))(?=\s*(?:$|[-+)*/]))', r'\\\1(\2)', s)
    s = re.sub(r'\\(' + '|'.join(FUN) + r')(?![A-Za-z])\s*(?=\()', lambda m: ' ' + FUN[m.group(1)], s); s = s.replace('^', '**').replace('\\pi', ' pi ').replace('π', ' pi ').replace('\\cdot', '*').replace('\\times', '*').replace('·', '*').replace('{', '(').replace('}', ')')
    if re.search(r'[^\w\s()+*/.-]|_', s) or len(s) > 160 or re.search(r'\*\*\s*\(?\s*\d{3,}|\*\*[^+-]*\*\*[^+-]*\*\*', s): return None
    w = set(re.findall(r'[A-Za-z]+', s)) - set(FUN.values()) - {'pi'}
    if any(len(x) > 1 for x in w) or re.search(r'\b(?:' + '|'.join(set(FUN.values())) + r')\b(?!\s*\()', s): return None
    try: return parse_expr(s, local_dict={'e': sp.E, 'i': sp.I, **{x: sp.Symbol(x) for x in w - {'e', 'i'}}}, transformations=standard_transformations + (rationalize, split_symbols, implicit_multiplication))
    except Exception: return None
def equal(x, y):
    """the same number, or the same formula at five places"""
    import sympy as sp
    if x is None or y is None: return False
    f = getattr(x, 'free_symbols', set()) | getattr(y, 'free_symbols', set())
    I = (sp.oo, -sp.oo, sp.zoo, sp.nan)
    if x.has(*I) or y.has(*I): return not f and x == y
    if getattr(x, 'free_symbols', set()) != getattr(y, 'free_symbols', set()): return False
    try:
        for k in range(5 if f else 1):
            d = {v: sp.Rational(7 * k + 13 + 5 * i, 11 + 2 * i) for i, v in enumerate(sorted(f, key=str))}; p, q = sp.N(x.subs(d), 30), sp.N(y.subs(d), 30)
            if not (p.is_number and q.is_number and abs(p - q) <= sp.Float('1e-20', 30) * (abs(q) or 1)): return False
        return True
    except Exception: return False
def rounds_to(x, want):
    """the wanted answer is a rounded number of three digits or more, and x rounds to it. A decimal that is a simple fraction (0.125) is exact, not rounded"""
    w = want.strip().strip('$').replace('\\', '')
    if not re.fullmatch(r'-?\d+\.\d+', w) or len(w.replace('.', '').lstrip('-0')) < 3 or x is None or getattr(x, 'free_symbols', None) or Fraction(w).denominator in (2, 4, 5, 8, 10, 16, 20): return False
    import sympy as sp
    try: return bool(sp.N(x, 30).is_real and abs(sp.N(x, 30) - sp.Rational(w)) <= sp.Rational(1, 2 * 10 ** len(w.split('.')[1])) + sp.Float('1e-12', 30))
    except Exception: return False
UNIT = r'(?:\s|~|\\[,;: ])*(?:\\(?:mathrm|text|mbox|operatorname|textrm|rm)\s*\{([^{}]*)\}|([A-Za-zµ]{1,12}))((?:\s*/\s*\\?(?:mathrm|text)?\{?[A-Za-z]{1,8}\}?)?(?:\^\{?-?\d\}?|[²³])?)\s*$'
def unit(s, q):
    """the value without a unit at its end, when that unit is one the question uses (or is plain time, degrees or percent)"""
    s = re.sub(r'(?:\^\{?\\circ\}?|°|\\degree)\s*$', '', s.strip()) if not re.search(r'radian', q, re.I) else s.strip()
    if re.search(r'\\?%\s*$', s) and re.search(r'%|percent', q, re.I): s = re.sub(r'\\?%\s*$', '', s)
    if q and re.match(r'\s*\\?\$', s) and re.search(r'\\?\$|dollar|cost|price|profit|\bpa(y|id)\b', q, re.I): s = re.sub(r'^\s*\\?\$', '', s)
    m = re.search(UNIT, s)
    if m and not s[:m.start()].endswith('\\') and (m.group(1) or len(m.group(2)) > 1 and m.group(2) != 'pi') and re.search(r'\d|\}|\)|\\pi', s[:m.start()][-3:] or ''):
        u = (m.group(1) or m.group(2) or '').strip().strip('.').lower()
        if u and len(u) <= 24 and not re.search(r'\b(loss|down|below|decrease|less|before|bc|not|or|and|undefined|minus|negative|south|west|clockwise)\b', u) and re.search(r'(?<![a-z])' + re.escape(re.sub(r's$', '', u)), q.lower()): return s[:m.start()].strip()
    return s
def items(s):
    """(is it a set, is it in round brackets, [(name, value), ...]) for "{1, 2}", "x = 1 or x = 2", "a = 3, b = 2", "1 and 2" """
    s = re.sub(r'\\(left|right|,|;|!|quad|qquad|displaystyle)(?![A-Za-z])|\\ |\$|~', ' ', s); s = re.sub(r'\\(?:text|mathrm)\s*\{\s*(and|or|,)\s*\}', r' \1 ', s).strip().rstrip('.').strip(); s = re.sub(r'^[A-Za-z]\s*(?:\\in|=)\s*(?=\\\{)', '', s); st = pa = False
    if re.fullmatch(r'\\\{.*\\\}', s): s, st = s[2:-2], True
    elif re.fullmatch(r'\([^()]*,[^()]*\)', s): s, pa = s[1:-1], True
    if re.search(r'\\[{}]', s): return None
    st = st or bool(re.search(r'\bor\b', s)); o = []
    for x in re.split(r',|;|\band\b|\bor\b', s):
        x = x.strip()
        if not x: continue
        m = re.match(r'([A-Za-z](?:_\{?\w+\}?)?)\s*=\s*([^=]+)$', x); n, x = (re.sub(r'[{}\s]', '', m.group(1)), m.group(2)) if m else ('', x)
        if '\\pm' in x[:4]: y = x.replace('\\pm', '', 1).strip(); o += [(n, y), (n, '-(' + y + ')')]; st = True
        else: o.append((n, x))
    return st, pa, o
def agree(g, want, q=''):
    """the boxed answer g and the wanted one say the same thing"""
    W = expr(unit(want, q) if q else want); s = re.sub(r'\\(?:Longrightarrow|Rightarrow|implies|therefore)(?![A-Za-z])', '=>', g).split('=>')[-1].strip()
    s = re.sub(r'^\s*[A-Za-z]\w*\s*:\s*[A-Za-z]\w*\s*=\s*', '', s)
    if re.search(r'\bratio\b', q, re.I) and re.fullmatch(r'\s*-?\d+\s*:\s*-?\d+\s*', s): s = s.replace(':', '/')
    if re.search(r'\\(?:neq?|leq?|geq?|equiv|pmod)(?![A-Za-z])|[<>≠≤≥]|\b(?:not|no|none|either|unless|undefined)\b', s) and s.strip() != want.strip(): return False
    one = not re.search(r',(?!\d{3}(?:\D|$))|;|\\q?quad|\b(?:and|or)\b|\\pm', re.sub(r'\\[,;]', ' ', s))
    if one:   # one value, maybe written as a chain "z = a = b ≈ c": every link has to agree with the others
        parts = [unit(x.strip().strip('()') if x.count('(') != x.count(')') else x, q) for x in re.split(r'=|\\approx(?![A-Za-z])|≈|\\simeq(?![A-Za-z])', s)]; ap = bool(re.search(r'\\approx|≈|\\simeq', s)); v = [expr(x) for x in parts]
        if len(parts) > 1 and re.match(r'\s*-', parts[0]) and getattr(v[0], 'free_symbols', None): return False   # "-a = 5" does not say a
        if len(parts) > 1 and (v[0] is None or getattr(v[0], 'free_symbols', None) or re.fullmatch(r'\s*[A-Za-z]\s*', parts[0])): v, parts = v[1:], parts[1:]   # the name on the left
        if any(x is None for x in v): return False
        ex = v[:1] if ap else v
        if ap and len(v) > 1 and not all(rounds_to(v[0], p) or equal(v[0], x) for p, x in zip(parts[1:], v[1:])): return False
        if ap and len(v) == 1: return equal(v[0], W) and bool(re.fullmatch(r'-?\d+\.\d+', want.strip())) or rounds_to(v[0], want)
        return all(equal(v[0], x) for x in ex) and (equal(v[0], W) or rounds_to(v[0], want))
    if W is not None and not re.search(r',|\band\b|\bor\b|\\pm|\\\{', want): return False
    a, b = items(s), items(want)
    if not a or not b or len(a[2]) != len(b[2]) or len(a[2]) < 2 or a[1] != b[1] and (a[0] or b[0]): return False
    A = [(n, expr(unit(x, q))) for n, x in a[2]]; B = [(n, expr(unit(x, q))) for n, x in b[2]]
    if any(x is None for _, x in A + B): return False
    root = lambda v: {re.sub(r'_.*', '', n) for n, _ in v}
    if (a[0] or b[0]) and not a[1] and len(root(A)) == 1 and len(root(B)) == 1:   # a set: any order
        left = list(B)
        for _, x in A:
            k = next((i for i, (_, y) in enumerate(left) if equal(x, y)), None)
            if k is None: return False
            left.pop(k)
        return True
    if all(n for n, _ in A) and all(n for n, _ in B) and len({n for n, _ in A}) == len(A) and {n for n, _ in A} == {n for n, _ in B}: return all(equal(x, dict(B)[n]) for n, x in A)
    return all(equal(x, y) for (_, x), (_, y) in zip(A, B))
bare = lambda s: re.sub(r'\s|\\[,;! ]', '', re.sub(r'\\sqrt\s+(\w)(?!\w)', r'\\sqrt{\1}', s.replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac'))).strip('$').rstrip('.')
def math_(c, reply, q=''):
    g = boxed(reply)
    if g is None: return False, 'no \\boxed{} answer'
    v = tail(g)
    if bare(c['answer']) in (bare(g), bare(v)): return True, ''
    if '=' in c['answer'] and '=' in g and bare(g).split('=')[0] != bare(c['answer']).split('=')[0]: return False, f'boxed {g[:60]}, not {c["answer"][:60]}'
    try: r = subprocess.run([sys.executable, '-W', 'ignore', os.path.abspath(__file__), v, c['answer'], g, q[-3000:]], capture_output=True, timeout=30, preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_AS, (4 << 30, 4 << 30)))   # on its own: a huge power would hold up everything else
    except subprocess.TimeoutExpired: r = None
    return (True, '') if r and r.returncode == 7 else (False, f'boxed {g[:60]}, not {c["answer"][:60]}')
def norm(s): return ' '.join(re.sub(r'[^\w\s]', ' ', re.sub(r'\b(a|an|the)\b', ' ', s.lower())).split())
def says(f, want, q=''):
    """the answer line gives this answer and commits to it: the same words, or those words with a short plain addition ("1999, when Auburn beat LSU")"""
    hedge = lambda x: re.search(r"\b(or|either|not|never|except|possibly|maybe|perhaps|unclear|unknown|unsure|between|versus|vs|instead)\b|n't\b|\?|/", x, re.I)
    inner = lambda x: re.search(r"\b(or|either|possibly|maybe|perhaps|unclear|unknown|unsure|between|versus|vs|instead|otherwise|if|unless|probably|likely)\b|\?", ' '.join(re.findall(r'\(([^()]*)\)', x)), re.I)   # "Melih Gökçek (mayor since 1994; not at ...)": a "not" inside the note is no hedge
    if not hedge(re.sub(r'\([^()]*\)', '', f)) and not inner(f) and re.search(r'\w', re.sub(r'\([^()]*\)', '', f)): f = re.sub(r'\s*\([^()]*\)?', '', f)   # "2,913,123 (2017 estimate)"
    if not hedge(f) and re.match(re.escape(want) + r', (when|where|after|in|as)\b', f, re.I): return True   # "1999, when Auburn beat LSU 41-7"
    a, w = norm(f).split(), norm(want).split()
    if a == w: return True
    if len(w) > 2 and sorted(a) == sorted(w) and (not re.search(r'\d', want) or re.search(r'january|february|march|april|may|june|july|august|september|october|november|december', want, re.I)): return True   # "French First Republic", "3 May 1999": the same words in another order
    if w and not hedge(f) and restates(a, w, set(norm(q).split())): return True
    at = next((i for i in range(len(a) - len(w) + 1) if a[i:i + len(w)] == w), None) if w else None
    if at is None or at > 4 or len(a) > len(w) + 14 or hedge(f): return False
    if len(w) == 1 and w[0] in ('yes', 'no'): return at == 0
    if 'and' in (a[at - 1:at] + a[at + len(w):at + len(w) + 1]): return False   # "winter and spring" is two answers
    if a[at + len(w):] and a[at + len(w)] in {'county', 'city', 'state', 'river', 'lake', 'island', 'islands', 'university', 'college', 'street', 'junior', 'jr', 'ii', 'iii', 'iv'} - set(norm(q).split()): return False   # "York County" is not York
    rest = a[:at] + a[at + len(w):]
    if any(x[0].isdigit() for x in w):
        big = {x for x in ('hundred', 'thousand', 'million', 'billion', 'percent') if re.search(x, q, re.I)}   # "how many billions": "635 billion" is 635
        return not any(ch.isdigit() for x in rest for ch in x) and not {'before', 'after', 'over', 'under', 'more', 'less', 'fewer', 'least', 'most', 'about', 'around', 'hundred', 'thousand', 'million', 'billion', 'bc', 'percent'} & (set(rest) - big) and not ('%' in f and '%' not in want)
    return at == 0 or a[at - 1] in ('is', 'was', 'were', 'are', 'in', 'by', 'at', 'to', 'of', 'mr', 'dr', 'sir', 'king', 'queen', 'president', 'pope', 'saint', 'general', 'emperor', 'prince', 'princess', 'called', 'named')   # "New York" is not "York"
SMALL = set('they it he she his her their its this that these those to of in on at by for from with during into as is was were are be been has have had do does did'.split())
def restates(a, w, q):
    """a whole sentence: the wanted words once, and every other word is a small one or comes from the question ("They migrate to South America for the winter").
    Not when the wanted words are in the question themselves (a choice between two names): then the sentence could be about either"""
    at = [i for i in range(len(a) - len(w) + 1) if a[i:i + len(w)] == w]
    if len(at) != 1 or set(w) <= q or w[0] in ('yes', 'no'): return False
    i = at[0]; before, after = a[:i], a[i + len(w):]
    return all(x in SMALL or x in q and not x.isdigit() for x in before + after) and (not before or before[-1] in SMALL) and (not after or after[0] in SMALL)   # the words beside it are small ones, so it isn't a piece of a longer name
def lookup_(c, reply, found=(), q=''):
    f = final(reply)
    if f is None: return False, 'no "Answer:" line'
    if not c['answers']: return (True, '') if re.search(r'not found|not in the lookup|unknown|don.?t know', f, re.I) else (False, f'answered "{f[:50]}" although the lookup has no answer')
    if not any(says(f, x, q) for x in c['answers']): return False, f'"{f[:50]}" is not {c["answers"][0][:50]}'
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
def facts_(c, reply):
    b = block(reply, {'json'})
    if b is None: return False, 'no json block'
    try: g = json.loads(b)
    except ValueError as e: return False, f'not valid JSON: {str(e)[:80]}'
    w = c['want']
    if not isinstance(g, dict) or set(g) != set(w): return False, 'not exactly the keys asked for'
    n = lambda v: sorted(v) if isinstance(v, list) and all(isinstance(x, str) for x in v) else v
    bad = [k for k in w if type(n(g[k])) is not type(w[k]) or n(g[k]) != w[k]]
    return not bad, '; '.join(f'{k} is {str(g[k])[:50]}, not {str(w[k])[:50]}' for k in bad)
def iam_(c, reply):
    """what the policy lets through: an explicit Deny wins, then any Allow"""
    b = block(reply, {'json'})
    try:
        S = json.loads(b)['Statement']; S = S if isinstance(S, list) else [S]; L = lambda v: v if isinstance(v, list) else [v]
        if any(set(s) - {'Sid', 'Effect', 'Action', 'Resource'} or s['Effect'] not in ('Allow', 'Deny') for s in S): return False, 'uses more than Effect, Action and Resource'
        rx = lambda p, t, f=0: re.fullmatch(''.join('.*' if x == '*' else '.' if x == '?' else re.escape(x) for x in p), t, f | re.S)
        hit = lambda s, a, r: any(rx(p, a, re.I) for p in L(s['Action'])) and any(rx(p, r) for p in L(s['Resource']))
        ok = lambda a, r: not any(s['Effect'] == 'Deny' and hit(s, a, r) for s in S) and any(s['Effect'] == 'Allow' and hit(s, a, r) for s in S)
        for a, r in c['pos']:
            if not ok(a, r): return False, f'blocks {a} on {r}'
        for a, r in c['neg']:
            if ok(a, r): return False, f'allows {a} on {r}'
        if c['deny'] and not any(s['Effect'] == 'Deny' for s in S): return False, 'no explicit Deny'
    except (TypeError, KeyError, ValueError) as e: return False, f'not a usable policy: {str(e)[:80]}'
    return True, ''
def iptables_(c, reply):
    import ipaddress, shlex
    b = block(reply, {'text', '', 'iptables', 'conf'})
    if b is None: return False, 'no text block'
    rules, pol = [], None; L = [l.strip() for l in b.splitlines() if l.strip() and not l.strip().startswith('#')]
    if L[:1] != ['*filter'] or L[-1:] != ['COMMIT']: return False, 'not from *filter to COMMIT'
    try:
        for l in L[1:-1]:
            if l.startswith(':'):
                if l.startswith(':INPUT '): pol = l.split()[1]
                continue
            t = shlex.split(l); r = {}
            if t[:2] != ['-A', 'INPUT']: return False, f'unexpected line: {l[:60]}'
            i = 2
            while i < len(t):
                if t[i] not in ('-i', '-s', '-p', '--dport', '-m', '--ctstate', '-j'): return False, f'uses {t[i]}'
                if t[i] == '-m' and t[i + 1] not in ('tcp', 'conntrack', 'icmp'): return False, f'uses -m {t[i + 1]}'
                r[t[i]] = t[i + 1]; i += 2
            if r['-j'] not in ('ACCEPT', 'DROP'): return False, f'uses -j {r["-j"]}'
            if '--dport' in r and r.get('-p') != 'tcp': return False, '--dport without -p tcp'
            rules.append(r)
    except (IndexError, KeyError, ValueError) as e: return False, f'not usable rules: {str(e)[:80]}'
    def go(k):
        for r in rules:
            if '-i' in r and r['-i'] != k['iface'] or '-s' in r and ipaddress.ip_address(k['src']) not in ipaddress.ip_network(r['-s'], strict=False) or '-p' in r and r['-p'] not in (k['proto'], 'all') or '--dport' in r and int(r['--dport']) != k['port'] or '--ctstate' in r and k['state'] not in r['--ctstate'].split(','): continue
            return r['-j'] == 'ACCEPT'
        return pol == 'ACCEPT'
    try:
        for k in c['pos']:
            if not go(k): return False, f'blocks {k}'
        for k in c['neg']:
            if go(k): return False, f'lets in {k}'
    except ValueError as e: return False, f'not usable rules: {str(e)[:80]}'
    return (True, '') if pol == 'DROP' else (False, f'the policy is {pol}')
def hba_(c, reply):
    import ipaddress
    b = block(reply, {'text', '', 'conf'})
    if b is None: return False, 'no text block'
    R_ = []
    try:
        for l in b.splitlines():
            t = l.split('#')[0].split()
            if not t: continue
            if t[0] not in ('local', 'host', 'hostssl', 'hostnossl') or len(t) != (4 if t[0] == 'local' else 5): return False, f'not a usable line: {l[:60]}'
            R_.append((t[0], [x.strip('"') for x in t[1].split(',')], [x.strip('"') for x in t[2].split(',')], None if t[0] == 'local' else t[3], t[-1]))
        def go(k):
            for ty, d, u, a, m in R_:
                if (ty == 'local') != (k['kind'] == 'local') or ty == 'hostssl' and k['kind'] != 'ssl' or ty == 'hostnossl' and k['kind'] != 'plain': continue
                if 'all' not in d and k['db'] not in d or 'all' not in u and k['user'] not in u: continue
                if a and a != 'all' and (ipaddress.ip_address(k['addr']).version != ipaddress.ip_network(a, strict=False).version or ipaddress.ip_address(k['addr']) not in ipaddress.ip_network(a, strict=False)): continue
                return None if m == 'reject' else m
        for k in c['conns']:
            if go(k) != k['want']: return False, f"{k['kind']} {k['user']} to {k['db']} from {k['addr']} gets {go(k)}, wanted {k['want']}"
    except ValueError as e: return False, f'not a usable file: {str(e)[:80]}'
    return (True, '') if R_[0][4] == 'reject' and R_[0][2] == [c['reject']] else (False, 'the reject line is not first')
def unit_(c, reply):
    b = block(reply, {'text', '', 'ini', 'systemd', 'service'}); g = {}; s = None
    if b is None: return False, 'no text block'
    for l in b.splitlines():
        l = l.strip()
        if not l or l[0] in '#;': continue
        if l[0] == '[': s = g.setdefault(l.strip('[]'), {}); continue
        k, e, v = l.partition('=')
        if not e or s is None or k.strip() in s: return False, f'not a usable line: {l[:60]}'
        s[k.strip()] = v.strip()
    y = lambda k, v: 'yes' if v.lower() in ('yes', 'true', 'on', '1') else ' '.join(sorted(v.split())) if k == 'RestrictAddressFamilies' else v
    for n, d in c['want'].items():
        for k, v in d.items():
            if k not in g.get(n, {}) or y(k, g[n][k]) != y(k, v): return False, f'{k} is {g.get(n, {}).get(k)}, wanted {v or "empty"}'
        if set(g[n]) - set(d): return False, f'adds {sorted(set(g[n]) - set(d))}'
    return True, ''
def dockerfile_(c, reply):
    b = block(reply, {'dockerfile', 'docker'})
    if b is None: return False, 'no dockerfile block'
    I = [(x.split(None, 1)[0].upper(), ' '.join(x.split(None, 1)[1:]).strip()) for x in re.sub(r'\\[ \t]*\n', ' ', '\n'.join(l for l in b.splitlines() if not l.strip().startswith('#'))).splitlines() if x.strip()]; g = lambda k: [v for n, v in I if n == k]
    copied = [w.rstrip('/').removeprefix('./') for v in g('COPY') for w in (json.loads(v) if v.startswith('[') else [x for x in v.split() if not x.startswith('--')])[:-1]]; pip = [v for v in g('RUN') if 'pip' in v]; last = [n for n, _ in I]
    t = [('base', g('FROM') == [c['base']]), ('token', c['token'] not in b and not any('TOKEN' in v.upper() for v in g('ENV') + g('ARG'))), ('ADD', not g('ADD')), ('setup script', 'setup.sh' not in b and not re.search(r'curl|wget', b)), ('copies only what is needed', sorted(copied) == sorted(['requirements.txt', 'main.py', c['dir']])),
         ('pip', len(pip) == 1 and all(x in pip[0] for x in ('--no-cache-dir', '--require-hashes', 'requirements.txt'))), ('user', bool(g('USER')) and g('USER')[-1].split(':')[0] == str(c['uid']) and last.index('USER') < last.index('CMD') if 'CMD' in last else False), ('folder', g('WORKDIR')[-1:] == ['/app']), ('port', [x.split('/')[0] for x in g('EXPOSE')] == [str(c['port'])]), ('command', [re.sub(r'\s', '', x) for x in g('CMD')] == ['["python","main.py"]'])]
    bad = [n for n, ok in t if not ok]; return not bad, ', '.join(bad)
def workflow_(c, reply):
    r = _yaml(reply)
    try:
        on = r.get('on', r.get(True)); j = r['jobs'][c['job']]; st = j['steps']; co = [s for s in st if 'uses' in s]; runs = [s for s in st if 'run' in s]; env = {**(r.get('env') or {}), **(j.get('env') or {})}; said = [s for s in runs if 'Testing' in s['run']]; e = {**env, **(said[0].get('env') or {})} if said else {}
        t = [('trigger', isinstance(on, dict) and set(on) == {'pull_request'} and on['pull_request'] == {'branches': ['main']}), ('permissions', r.get('permissions') == {'contents': 'read'} and j.get('permissions', {'contents': 'read'}) == {'contents': 'read'}), ('checkout', len(co) == 1 and co[0]['uses'] == 'actions/checkout@' + c['sha'] and co[0].get('with') == {'persist-credentials': False}),
             ('script text', not any('${{' in s['run'] for s in runs)), ('title', len(said) == 1 and re.sub(r'\s', '', str(e.get(c['var']))) == '${{github.event.pull_request.title}}' and bool(re.search(r'\$\{?' + c['var'] + r'\b', said[0]['run']))), ('quotes', bool(re.search(r'"[^"]*\$\{?' + c['var'] + r'\b[^"]*"', said[0]['run'])) if said else False), ('test command', any(s['run'].strip() == c['cmd'] for s in runs)), ('kept', r['name'] == c['name'] and j['runs-on'] == 'ubuntu-latest' and set(r['jobs']) == {c['job']})]
    except Exception as x: return False, f'not a usable workflow: {str(x)[:100]}'
    bad = [n for n, ok in t if not ok]; return not bad, ', '.join(bad)
def puzzle_(c, reply):
    import reasoning_gym as rg
    m = re.findall(r'<answer>(.*?)</answer>', reply, re.S)
    if not m: return False, 'no <answer> tag'
    e = c['entry']; d = rg.create_dataset(c['name'], size=1, seed=1, **{k: tuple(v) if isinstance(v, list) else v for k, v in c['config'].items()})
    s = d.score_answer(m[-1].strip('\n'), e); return (True, '') if s >= 0.999 else (False, f'score {s:.2f}')
KINDS = {'math': math_, 'yara': yara_, 'sigma': sigma_, 'sshd': sshd_, 'compose': compose_, 'k8s': k8s_, 'puzzle': puzzle_, 'facts': facts_, 'iam': iam_, 'iptables': iptables_, 'hba': hba_, 'unit': unit_, 'dockerfile': dockerfile_, 'workflow': workflow_}
def check(c, reply, q=''): return math_(c, reply, q) if c['type'] == 'math' else KINDS[c['type']](c, reply)
if __name__ == '__main__': sys.exit(7 if same(sys.argv[1], sys.argv[2]) or len(sys.argv) > 4 and agree(sys.argv[3], sys.argv[2], sys.argv[4]) else 0)
