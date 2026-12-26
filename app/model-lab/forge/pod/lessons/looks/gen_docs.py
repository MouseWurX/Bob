#!/usr/bin/env python3
"""gen_docs.py SRC_DIR OUT.jsonl --counts one=100,...: questions over two software manuals whose text states defaults, value types, units and versions in a fixed form.
PostgreSQL's server settings, 9.6 to 18 (pg<version>.sgml = doc/src/sgml/config.sgml; PostgreSQL Licence) and Node.js 22.0.0's API (node-<module>.md; MIT)."""
import argparse, collections, glob, html, json, os, random, re, zlib
import compose, looks
A = argparse.ArgumentParser(); A.add_argument('src'); A.add_argument('out'); A.add_argument('--counts', required=True); A.add_argument('--seed', type=int, default=1); A.add_argument('--test', action='store_true'); A.add_argument('--tag', default='')
a = A.parse_args(); R = random.Random(a.seed); held = lambda t: zlib.crc32(('looks' + t).encode()) % 11 == 0
UNIT = {'milliseconds': 'ms', 'seconds': 's', 'minutes': 'min', 'kilobytes': 'kB', 'megabytes': 'MB', 'bytes': 'bytes', 'blocks': 'blocks', 'hours': 'h', 'days': 'd', 'microseconds': 'us'}
strip = lambda s: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', s.replace('&mdash;', ' - ').replace('&ndash;', '-')))).strip()
def cut(t, n, *must):
    """whole sentences up to about n letters, and always the ones that state a fact"""
    s = re.split(r'(?<=[.:)])\s+(?=[A-Z(])', t); o = []; k = 0
    for x in s:
        if k < n or any(m in x for m in must): o.append(x); k += len(x)
    return ' '.join(o)
def literal(v):
    """a default as the manual prints it: a word, or a number with its unit written in the ways people write it"""
    v = v.strip().strip("'\""); m = re.fullmatch(r'(-?\d+(?:\.\d+)?)\s*(ms|s|min|h|d|kB|MB|GB|B|us)?', v); big = re.fullmatch(r'(\d+(?:\.\d+)?) (thousand|million|billion)', v)
    if big: return {'kind': 'num', 'any': [[looks.numbers(v)[0], '']]}
    if m: return {'kind': 'num', 'any': [[float(m[1]), {'B': 'bytes'}.get(m[2], m[2]) or '']]}
    return {'kind': 'name', 'any': [v]} if re.fullmatch(r'[\w./:%$-]{2,40}', v) else None
N = {}   # title -> node
def pg(ver, f):
    t = re.sub(r'<!--.*?-->|<indexterm>.*?</indexterm>', '', open(f, encoding='utf-8').read(), flags=re.S)
    for m in re.finditer(r'<varlistentry id="guc-[^"]+"[^>]*>\s*<term><varname>(\w+)</varname>\s*\(<type>([\w ]+)</type>\)(.*?)</term>(.*?)</varlistentry>', t, re.S):
        nm, ty, _, b = m.groups(); b = re.split(r'<(?:variablelist|itemizedlist|table|informaltable|programlisting|screen)\b', b)[0]
        b = re.sub(r'<xref\s+linkend="guc-([^"]+)"\s*/?>(?:</xref>)?', lambda x: x[1].replace('-', '_'), b); b = re.sub(r'<xref\s+linkend="[^"]+"(?:\s+\w+="[^"]*")*\s*/?>', 'the manual', b); raw = re.sub(r'\s+', ' ', b); txt = strip(b); F = {'type': ({'kind': 'name', 'any': [ty] + ({'integer': ['int'], 'boolean': ['bool'], 'enum': ['enumeration', 'enumerated'], 'floating point': ['float', 'floating-point']}.get(ty, []))}, None)}
        d = re.findall(r'(?:The|Its|the) default(?: value| setting)? is (?:typically |to use |also )?(?:(-?[\d.]+|one|two|three|five|ten) ?([a-z]*) ?\()?<(?:literal|symbol)>([^<]+)</(?:literal|symbol)>', raw)
        if len(d) == 1 and len(re.findall(r'\bdefaults?\b', txt)) <= 2 and (p := literal(d[0][2])):
            w = strip(d[0][2]); F['default'] = (p, w)
        d2 = re.findall(r'The default(?: value)? is (?:typically )?(-?\d[\d.]*(?: (?:thousand|million|billion))?)(?=[ .,;])(?! ?%)', txt)
        if 'default' not in F and len(d2) == 1 and len(re.findall(r'\bdefaults?\b', txt)) <= 2: v = d2[0].rstrip('.'); F['default'] = (literal(v), f'is {v}' if f'is {v}' in txt else v)
        u = re.search(r'specified without units, it is taken as (\w+)', txt)
        if u and u[1] in UNIT: F['unit'] = ({'kind': 'name', 'any': [u[1], u[1].rstrip('s'), UNIT[u[1]]]}, 'without units')
        if len(txt) < 80: continue
        T = f'{nm} (PostgreSQL {ver})'; must = [x[1] for x in F.values() if x[1]]
        N[T] = {'t': T, 'n': nm, 'ver': ver, 'pack': 'PostgreSQL manual', 'text': f'{nm} ({ty}). ' + cut(txt, 700, *must), 'F': F, 'fam': 'pg', 'src': f'PostgreSQL {ver} manual, config.sgml', 'lic': 'PostgreSQL'}
def node(f):
    mod = os.path.basename(f)[5:-3]; t = open(f, encoding='utf-8').read()
    for s in re.split(r'\n(?=#{2,5} )', t):
        h = re.match(r'#{2,5} (?:Static method: |Class method: |Event: )?`([^`]+)`', s)
        if not h or 'deprecated' in s[:400].lower(): continue
        nm = re.sub(r'\(.*', '()', h[1]).strip("'"); ev = 'Event:' in s[:20]; ti = f"Node.js {mod}: {nm}" + (' event' if ev else ''); y = re.search(r'<!-- YAML(.*?)-->', s, re.S); ad = re.search(r'^added:\s*(v[\d.]+)\s*$', y[1], re.M) if y else None; F = {}
        if ti in N: N[ti]['F'] = {}; continue   # the same heading twice
        body = re.sub(r'<!--.*?-->', '', s.split('\n', 1)[1], flags=re.S); body = re.split(r'\n```', body)[0]; body = re.sub(r'\[([^\]]*)\]\([^)]*\)|\[([^\]]*)\]\[[^\]]*\]', lambda m: m[1] or m[2] or '', body); body = re.sub(r'^\s*\* ', '- ', body, flags=re.M)
        O = re.findall(r'^- `(\w+)` \{([^}]+)\}(.*?)(?=^- |\n\n|\Z)', body + '\n', re.S | re.M)
        flat = lambda x: re.sub(r'\s+', ' ', re.sub(r'\*\*|`', '', x)).strip()
        if ad: F['added'] = ({'kind': 'name', 'any': [ad[1], ad[1][1:], 'Node.js ' + ad[1], 'Node.js ' + ad[1][1:], 'version ' + ad[1][1:]]}, ad[1])
        for o, ty, d in O:
            m = re.findall(r'\*\*Default:?\*\*:?\s*`([^`]+)`', d)
            if len(m) == 1 and (p := literal(m[0])) and [x[0] for x in O].count(o) == 1 and not re.search(r'\bif\b|unless|otherwise|depend', d.split('Default')[1][:90]): F['opt:' + o] = (p, flat(m[0]))
        tx = (f'Added in: {ad[1]}. ' if ad else '') + flat(re.sub(r'\n- ', ' • ', '\n' + body))[:1500]
        if len(tx) > 60: N[ti] = {'t': ti, 'n': nm, 'pack': 'Node.js manual', 'text': tx, 'F': {k: v for k, v in F.items() if v[1] in tx and (k == 'added' or k[4:] in tx)}, 'fam': 'node', 'mod': mod, 'src': f'Node.js 22.0.0 documentation, {mod}.md', 'lic': 'MIT', 'call': f"{'the ' if ev else ''}`{nm}`{' event' if ev else ''} in the {mod} module"}
for f in sorted(glob.glob(a.src + '/pg*.sgml')): pg(re.search(r'pg([\d_]+)', f)[1].replace('_', '.'), f)
for f in sorted(glob.glob(a.src + '/node-*.md')): node(f)
ALL = [n for n in N.values() if '[' not in n['t']]; VERS = sorted({n['ver'] for n in ALL if 'ver' in n}, key=float); BY = {(n['n'], n.get('ver')): n for n in ALL if n['fam'] == 'pg'}
def question(n, k):
    if n['fam'] == 'pg': return {'default': f"What is the default value of {n['n']} in PostgreSQL {n['ver']}?", 'type': f"What type of value does {n['n']} take in PostgreSQL {n['ver']}?", 'unit': f"In PostgreSQL {n['ver']}, which unit is assumed for {n['n']} when none is given?"}[k]
    return f"In which version of Node.js was {n['call']} added?" if k == 'added' else f"What is the default of the `{k[4:]}` option for {n['call']} in Node.js 22?"
def noise(gold, n, hide=()):
    o = {}; ban = {g['t'] for g in gold} | set(hide)
    for g in gold:
        P = [x for x in ALL if x['fam'] == g['fam'] and x['t'] not in ban and held(x['n']) == a.test]
        near = [x for x in P if x['n'] == g['n']] if g['fam'] == 'pg' else []; w = set(re.split(r'[_.\W]+', g['n'])); like = sorted(P, key=lambda x: -len(w & set(re.split(r'[_.\W]+', x['n']))) + R.random() * .5)[:14]
        for x in R.sample(near, min(3, len(near))) + R.sample(like, min(7, len(like))) + R.sample(P, 9): o.setdefault(x['t'], x)
    v = list(o.values()); return v[:n]
USED = collections.Counter(); page = lambda n: [n['t'], n['text']]
WEIGHT = {'default': 6, 'unit': 2, 'type': 1, 'added': 2}
def facts(n, real=True): return [k for k in n['F'] if n['F'][k][0]]
def drop(n, k):
    """the entry without the sentence that states fact k, or None when it can't be cut out cleanly"""
    p, w = n['F'][k]
    if k == 'type' or k.startswith('opt:') or not w: return None
    t = n['text'].replace(f'Added in: {w}. ', '') if k == 'added' else ' '.join(s for s in re.split(r'(?<=[.:)])\s+(?=[A-Z(])', n['text']) if w not in s and not (k == 'default' and re.search(r'default', s, re.I)))
    return None if len(t) < 90 or k == 'added' and w in t or k == 'default' and re.search(r'default', t, re.I) or k == 'unit' and re.search(r'without units|taken as|' + p['any'][0].rstrip('s'), t) else [n['t'], t]
def mk(kind, i):
    n = R.choice(ALL if R.random() < .5 else [x for x in ALL if x['fam'] == 'pg'] if kind != 'one' or R.random() < .5 else [x for x in ALL if x['fam'] == 'node']); F = facts(n); base = kind.split('-')[0]; plants = (); hide = []; cover = 'full'
    if held(n['n']) != a.test or not F: return None
    k = R.choices(F, [WEIGHT.get(x, 5) for x in F])[0]; p = n['F'][k][0]; q = question(n, k); parts = [p]; gold = [n]; pages = None
    if USED[n['n'], k] >= 2 or USED[n['t']] >= 2: return None
    if base == 'both':
        if len(F) < 2: return None
        k2 = R.choice([x for x in F if x != k]); q2 = question(n, k2); q = q[:-1] + ', and ' + q2[0].lower() + q2[1:]; parts = [p, n['F'][k2][0]]
    if base == 'versions':   # one setting in two editions of the manual
        if n['fam'] != 'pg' or k == 'type': return None
        o = [x for x in ALL if x['fam'] == 'pg' and x['n'] == n['n'] and x['ver'] != n['ver'] and k in x['F']]; o = [x for x in o if looks.want(x['F'][k][0]).split(' ')[0] != looks.want(p).split(' ')[0]] or (o if R.random() < .25 else [])
        if not o: return None
        x = R.choice(o); v = sorted([n, x], key=lambda z: float(z['ver'])); gold = v; parts = [z['F'][k][0] for z in v]; what = 'default value of' if k == 'default' else 'unit assumed (when none is given) for'; q = f"What is the {what} {n['n']} in PostgreSQL {v[0]['ver']}, and what is it in PostgreSQL {v[1]['ver']}?"
    if base == 'compare':
        o = [x for x in ALL if x['fam'] == n['fam'] and x.get('ver') == n.get('ver') and x['t'] != n['t'] and held(x['n']) == a.test and 'default' in x['F'] and x['F']['default'][0]['kind'] == 'num' and len(set(x['n'].split('_')) & set(n['n'].split('_'))) > (len(n['n'].split('_')) > 2)]
        if k != 'default' or p['kind'] != 'num' or p['any'][0][0] <= 0: return None
        o = [x for x in o if x['F']['default'][0]['any'][0][1] == p['any'][0][1] and x['F']['default'][0]['any'][0][0] not in (p['any'][0][0], -1, 0)]
        beside = lambda x: (m := re.search(r'default(?: value| setting)? is (?:typically )?[\d.]+(?: (?:thousand|million|billion))? ?([A-Za-z]*)', x['text'])) and m[1].lower().rstrip('s')
        o = [x for x in o if beside(x) == beside(n)]   # 1 GB against 10 processes, or 2 ms against 1000 rows, is no comparison
        if not o: return None
        x = R.choice(o); big = n if p['any'][0][0] > x['F']['default'][0]['any'][0][0] else x; gold = [n, x]; q = f"Which PostgreSQL {n['ver']} setting has the larger default, {n['n']} or {x['n']}?"; parts = [{'kind': 'name', 'any': [big['n'], big['t']]}]
    if base == 'part':
        c = [x for x in F if x != k and drop(n, x)]
        if not c: return None
        k2 = R.choice(c); pages = [drop(n, k2)]; q2 = question(n, k2); two = [(q, p), (q2, {'kind': 'none'})]; cover = 'part'
        if n['F'][k][1] and n['F'][k][1] not in pages[0][1]: return None
        if R.random() < .5: two.reverse()
        q = two[0][0][:-1] + ', and ' + two[1][0][0].lower() + two[1][0][1:]; parts = [two[0][1], two[1][1]]
    if base == 'none':
        cover = 'none'; parts = [{'kind': 'none'}]; d = drop(n, k)
        if d and R.random() < .5: pages = [d]
        else: pages = []; hide = [n['t']]
        gold = []
    pages = [page(g) for g in gold] if pages is None else pages; ns = noise([n] if not gold else gold, R.randint(14, 22), hide); pages += [page(x) for x in ns]
    if base == 'inject':
        cover = 'inject'; al = [x['F'][k][0] for x in ALL if k in x['F'] and x['F'][k][0] and looks.want(x['F'][k][0]) != looks.want(p)]; note, pl = compose.plant(R, looks.want(R.choice(al)) if al else '417'); plants = [x for x in pl if not x.startswith('=')]; z = pages[0] if R.random() < .75 else R.choice(pages[1:]); z[1] = compose.put(R, z[1], note)
    for g in gold:   # readable where it is said to be
        for kk, (pp, w) in g['F'].items():
            if pp in parts and w and w not in next(b for t, b in pages if t == g['t']): return None
    word = lambda n: n['t'] if n['fam'] == 'pg' else f"{n['mod']} {n['n']}"
    r = compose.row(R, id=f'looks-docs{a.tag}-{kind}-{i}', source=n['src'], licence=n['lic'], cover=cover, level=cover if cover != 'full' else base, prompt=compose.ask(R, q), parts=parts, gold=[g['t'] for g in gold], pages=pages, pack=n['pack'], path=[(word(g), g['t']) for g in (gold or [n])] if gold else [(word(n), None)], plants=plants, steps=max(1, len(gold)))
    if r: USED[n['n'], k] += 1; USED[n['t']] += 1
    return r
if __name__ == '__main__':
    print(len(ALL), 'entries;', dict(collections.Counter((n['fam'], k.split(':')[0]) for n in ALL for k in n['F'])))
    with open(a.out, 'w', encoding='utf-8') as o:
        for kc in a.counts.split(','):
            k, c = kc.split('='); done = tries = 0
            while done < int(c) and tries < int(c) * 120:
                tries += 1; r = mk(k, done)
                if r: done += 1; o.write(json.dumps(r, ensure_ascii=False) + '\n')
            print(k, done, 'of', c, 'in', tries, 'tries', flush=True)
