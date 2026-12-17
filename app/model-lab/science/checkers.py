#!/usr/bin/env python3
"""Right-answer checks for science, maths and coding lessons (7 Dec 2026).

A lesson is kept only if its final answer passes its problem's check (our lesson filter: clean tool calls, good job,
right answer). Each problem carries an `answer` object; `check(answer, reply, run=None)` returns (passed, reason).

Kinds:
  exact     {"kind":"exact","value":"B"}                       case and space insensitive, also finds "**B**" or "answer: B"
  number    {"kind":"number","value":9.81,"rel":0.01,"unit":"m/s^2"}  last number in the reply (with its unit when given)
  expr      {"kind":"expr","value":"x**2/2 + C"}               sympy: equal after simplify (a constant C may be any name)
  smiles    {"kind":"smiles","value":"CCO"}                    rdkit canonical forms equal
  sequence  {"kind":"sequence","value":"MKT..."}               letters only, upper case, equal
  code      {"kind":"code","language":"python","tests":"assert f(2)==4"}   the reply's last code block passes the tests
  facts     {"kind":"facts","all":[...],"any":[[...]],"none":[...]}   knowledge answers: required facts present, none banned
  lean      {"kind":"lean","statement":"theorem t : 2 + 2 = 4"} the reply's last lean block starts with the statement and Lean accepts it

`run` is a function(language, code, tests) -> (ok, output), normally sandbox.run; tests pass a fake.
Libraries are loaded only for the kinds that need them, so the checker runs where only some are installed.
"""
import re

NUM = r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?:\s*[x×\*]\s*10\^?\s*\(?[-+]?\d+\)?)?'


def _final(reply):
    """The part of the reply that states the answer: after the last 'answer' label, else the last non-empty paragraph."""
    t = str(reply or '').replace('\r\n', '\n').strip()
    m = list(re.finditer(r'(?im)^(?:\*\*)?\s*(?:final\s+)?answer\s*(?:\*\*)?\s*[:=]\s*', t))
    if m:
        return t[m[-1].end():].strip()
    m = list(re.finditer(r'\\boxed\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}', t))
    if m:
        return m[-1].group(1)
    paras = [p for p in t.split('\n\n') if p.strip()]
    return paras[-1].strip() if paras else ''


def _num(s):
    s = s.replace('×', 'x').replace(' ', '')
    m = re.match(r'([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:[x\*]10\^?\(?([-+]?\d+)\)?)?$', s)
    if not m:
        return None
    v = float(m.group(1))
    return v * 10 ** int(m.group(2)) if m.group(2) else v


def check_exact(ans, reply):
    want = re.sub(r'\s+', ' ', str(ans['value'])).strip().lower()
    got = re.sub(r'[*_`$]', '', _final(reply)).strip().lower()
    got = re.sub(r'\s+', ' ', got).rstrip('.')
    if got == want or re.match(rf'^\(?{re.escape(want)}\)?(?:[\s.,:)]|$)', got):
        return True, ''
    return False, f'answer "{got[:60]}" is not "{want}"'


def check_number(ans, reply):
    fin = re.sub(r'[*_`$\\]', '', _final(reply)).replace(',', '')
    found = list(re.finditer(rf'({NUM})\s*([A-Za-zµΩ°/^\d\*·.\- ]*)', fin))
    if not found:
        return False, 'no number in the answer'
    m = found[-1]
    v = _num(m.group(1))
    if v is None:
        return False, f'could not read the number "{m.group(1)}"'
    want, rel, unit = float(ans['value']), float(ans.get('rel', 0.01)), ans.get('unit')
    if unit:
        got_unit = m.group(2).strip().rstrip('.') or unit
        try:
            import pint
            u = pint.UnitRegistry()
            v = u.Quantity(v, got_unit.replace('·', '*').replace('^', '**')).to(unit.replace('^', '**')).magnitude
        except Exception as e:  # unknown or wrong unit fails the lesson
            return False, f'unit "{got_unit}" does not convert to {unit}: {type(e).__name__}'
    tol = max(abs(want) * rel, float(ans.get('abs', 0)))
    if abs(v - want) <= tol:
        return True, ''
    return False, f'{v:g} is not {want:g} (within {rel:.0%})'


def check_expr(ans, reply):
    import sympy as sp
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations, implicit_multiplication_application, convert_xor
    tr = standard_transformations + (implicit_multiplication_application, convert_xor)
    fin = _final(reply).strip().strip('$').rstrip('.')
    fin = re.sub(r'^[A-Za-z]\w*\s*(?:\([^)]*\))?\s*=\s*', '', fin)  # "f(x) = ..." -> "..."
    try:
        got = parse_expr(fin.replace('\\cdot', '*').replace('^', '**'), transformations=tr)
        want = parse_expr(str(ans['value']), transformations=tr)
    except Exception as e:
        return False, f'could not read "{fin[:60]}" as maths: {type(e).__name__}'
    d = sp.simplify(got - want)
    if d == 0:
        return True, ''
    if ans.get('constant') and d.free_symbols <= {s for s in d.free_symbols if s.name in ('C', 'K', 'C1', 'C_1')}:
        return True, ''  # an antiderivative: differs only by the constant of integration
    return False, f'"{fin[:60]}" is not equal to {ans["value"]}'


def check_smiles(ans, reply):
    from rdkit import Chem
    from rdkit import RDLogger
    RDLogger.DisableLog('rdApp.*')
    fin = re.sub(r'[*_`$]', '', _final(reply)).split()
    want = Chem.MolFromSmiles(str(ans['value']))
    for tok in reversed(fin):
        mol = Chem.MolFromSmiles(tok.strip('.,;'))
        if mol is not None:
            return (True, '') if Chem.MolToSmiles(mol) == Chem.MolToSmiles(want) else (False, f'{tok} is a different molecule')
    return False, 'no molecule (SMILES) in the answer'


def check_sequence(ans, reply):
    clean = lambda s: re.sub(r'[^A-Za-z]', '', s).upper()
    got = clean(_final(reply).split(':')[-1])
    return (True, '') if got == clean(ans['value']) else (False, 'sequence differs')


def _last_block(reply, langs):
    blocks = re.findall(r'```(\w*)\n([\s\S]*?)```', str(reply or ''))
    for lang, body in reversed(blocks):
        if lang.lower() in langs or not lang:
            return body
    return None


def check_code(ans, reply, run):
    lang = ans.get('language', 'python')
    body = _last_block(reply, {lang, {'python': 'py', 'javascript': 'js'}.get(lang, lang)})
    if body is None:
        return False, f'no {lang} code block in the answer'
    ok, out = run(lang, body, ans.get('tests', ''))
    return (True, '') if ok else (False, f'tests fail: {out[-200:]}')


def lean_sig(s):
    """A Lean statement for the "same statement" check: whitespace folded; attributes (@[simp]), private, protected
    and noncomputable dropped; lemma read as theorem. None of these change what is proved (Lean trial, 8 Dec: 12 of 47
    misses were only a dropped @[simp] or private, or lemma written as theorem)."""
    s = re.sub(r'@\[[^\]]*\]', ' ', s)
    s = re.sub(r'\b(?:private|protected|noncomputable)\s+', ' ', s)
    s = re.sub(r'\blemma\b', 'theorem', s)
    return re.sub(r'\s+', ' ', s).strip()


def check_lean(ans, reply, run):
    body = _last_block(reply, {'lean', 'lean4'})
    if body is None:
        return False, 'no lean code block in the answer'
    if lean_sig(ans['statement']) not in lean_sig(body):
        return False, 'the proof changed the statement it was asked to prove'
    if re.search(r'\b(sorry|admit|axiom)\b|native_decide', body):
        return False, 'uses sorry, admit, axiom or native_decide'
    ok, out = run('lean', (ans.get('preamble', '') + '\n' + body).strip(), ans.get('tests', ''))
    return (True, '') if ok else (False, f'Lean rejects it: {out[-200:]}')


def check_facts(ans, reply):
    """Knowledge answers (model making, science explanations): every required fact appears, no banned claim does.
    {"kind":"facts","all":["GPTQ","rounding"],"any":[["Q2_0","blocks of 64"]],"none":["more bits is always better"]}"""
    t = re.sub(r'\s+', ' ', str(reply or '')).lower()
    has = lambda f: str(f).lower() in t
    miss = [f for f in ans.get('all', []) if not has(f)]
    miss += ['/'.join(g) for g in ans.get('any', []) if not any(has(f) for f in g)]
    if miss:
        return False, 'missing: ' + ', '.join(miss[:5])
    bad = [f for f in ans.get('none', []) if has(f)]
    return (False, 'says: ' + ', '.join(bad[:3])) if bad else (True, '')


def check(ans, reply, run=None):
    k = ans.get('kind')
    try:
        if k == 'facts': return check_facts(ans, reply)
        if k == 'exact': return check_exact(ans, reply)
        if k == 'number': return check_number(ans, reply)
        if k == 'expr': return check_expr(ans, reply)
        if k == 'smiles': return check_smiles(ans, reply)
        if k == 'sequence': return check_sequence(ans, reply)
        if k in ('code', 'lean'):
            if run is None:
                return False, 'no code runner given'
            return (check_code if k == 'code' else check_lean)(ans, reply, run)
    except ImportError as e:
        return False, f'checker library missing: {e.name}'
    return False, f'unknown answer kind {k!r}'
