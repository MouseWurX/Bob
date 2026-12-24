"""plant.py (Dec 24 2026): one small mistake put into a real, tested project, always labelled as planted. The project stays at the commit its ready-made image holds. A
mistake counts only if the project still builds, at least one of its own tests fails because of it, and at least seven in ten still hold."""
import difflib, json, os, random, re, shutil, time
import bug, hist, term
ANY = [(r' < ', ' <= '), (r' <= ', ' < '), (r' > ', ' >= '), (r' >= ', ' > '), (r' == ', ' != '), (r' != ', ' == '), (r' && ', ' || '), (r' \|\| ', ' && '), (r' \+ 1\b', ''), (r' - 1\b', ''), (r' \+ 1\b', ' - 1'), (r'\btrue\b', 'false'), (r'\bfalse\b', 'true'), (r'\bmin\(', 'max('), (r'\bmax\(', 'min('), (r'\bif \(!', 'if ('), (r'\b0\b', '1'), (r'\.first\b', '.last'), (r'\bstart\b', 'end'), (r'\bleft\b', 'right')]
WORDS = [(r' and ', ' or '), (r' or ', ' and '), (r'\bnot ', '')]
OPS = {'lua': [(r' ~= ', ' == '), (r' == ', ' ~= '), *WORDS, *[x for x in ANY if '!' not in x[0] + x[1] and '&' not in x[0] + x[1]]], 'elixir': [*WORDS, *ANY], 'ocaml': [(r' <> ', ' = '), *[x for x in ANY if '!' not in x[0] + x[1] and '==' not in x[0]]],
       'clojure': [(r'\(< ', '(<= '), (r'\(<= ', '(< '), (r'\(> ', '(>= '), (r'\(>= ', '(> '), (r'\(and ', '(or '), (r'\(or ', '(and '), (r'\(inc ', '(dec '), (r'\(dec ', '(inc '), (r'\(first ', '(last '), (r'\(when ', '(when-not '), (r'\(if-not ', '(if '), (r'\(some\? ', '(nil? '), (r'\(nil\? ', '(some? '), (r'\(rest ', '(butlast '), (r'\btrue\b', 'false'), (r'\bfalse\b', 'true'), (r'\(= ', '(not= '), (r'\(not= ', '(= ')]}
DROP = re.compile(r'^\s*(if\s*\(.*\)\s*(return\b.*|continue|break|throw\b.*);|[\w.\[\]>-]+\s*([-+*|&]?=)[^=].*;|[\w.>-]+\(.*\);|return if .*|raise .* unless .*)\s*$')   # a whole line that can be forgotten
NOTE = re.compile(r'^\s*(//|#|--|;|\*|/\*|\(\*|"""|import\b|use\b|using\b|package\b|require\b|include\b|open\b|@|\})')
def sites(text, lang):
    out = []
    for i, l in enumerate(text.split('\n')):
        if NOTE.match(l) or len(l) > 160 or '"' in l and l.count('"') % 2: continue
        q = re.sub(r'"[^"]*"|\'[^\']*\'', lambda m: '\0' * len(m[0]), l)   # nothing inside a text
        for a, b in OPS.get(lang, ANY):
            for m in list(re.finditer(a, q))[:2]: out.append((i, l[:m.start()] + b + l[m.end():]))
        if DROP.match(l): out += [(i, None)] * 2
    return out
def ready(j, tasks, uid):
    task = f"{tasks}/{j['key']}"; p = f"{term.STORE}/prep/{j['key']}"; os.makedirs(f'{term.STORE}/prep', exist_ok=True); b = None; t0 = time.time(); ref = term.ref_of(task); G = bug.GIT; must = hist.must; R = random.Random(j['key'])
    with term.GUARD: term.USES.setdefault(ref, j['sisters'])
    try:
        if hist.BAD.get(ref, 0) >= 3: raise RuntimeError('its image did not work here for the first jobs')
        if os.path.exists(p + '.ok'): j.update(json.load(open(p + '.ok'))); return p, ''
        with bug.SLOTS:
            with term.lock('base ' + ref):   # the project as it is: which tests hold, once for all jobs of the image
                if ref not in BASE:
                    BASE[ref] = {}; b, _ = term.build(task, uid); r, o = bug.tests(b, task); LOG[ref] = hist.log(b) if r else []; b.close(); BASE[ref] = r or {}; SAID[ref] = o[-300:]
            good = {x for x, y in BASE[ref].items() if y}
            if len(good) < 2: raise RuntimeError('its own tests do not run here: ' + SAID.get(ref, ''))
            b, note = term.build(task, uid); must(b.cmd([*G, 'reset', '-q', '--hard'], limit=120), 'reset'); all_ = b.cmd([*G, 'ls-files'], limit=60)[1].splitlines(); src = [x for x in all_ if re.search(j['source_re'], x) and not re.search(j['test_re'], x) and not re.search(r'(^|/)(examples?|docs?|bench\w*|vendor|third_party|generated)/', x)]; R.shuffle(src); hist.start(b, p, note); j['cwd'] = b.cwd; b.close(); b = term.fresh(p, uid); found = None
            for n in range(7):
                S = []
                while src and not S: f = src.pop(); t = open(b.real(f), encoding='utf-8', errors='surrogateescape').read(); S = sites(t, j['level'])
                if not S: break
                i, new = R.choice(S)
                with term.GUARD:
                    if (ref, f, i // 12) in TAKEN: continue   # no two lessons from the same few lines
                    TAKEN.add((ref, f, i // 12))
                L = t.split('\n'); old = L[i]; M = L[:i] + ([] if new is None else [new]) + L[i + 1:]; b.close(); b = term.fresh(p, uid); hist.write(b, f, '\n'.join(M)); before, o = bug.tests(b, task)
                bad = [x for x in good if not (before or {}).get(x)]
                if before and [x for x in bad if x != hist.WHOLE] and len(bad) <= .3 * len(good) + 1: found = f, i, old, new, '\n'.join(L), '\n'.join(M); break
            if not found: raise RuntimeError('no mistake was found that its tests notice and that still builds')
            f, i, old, new, L, M = found; issue = hist.said(hist.log(b), LOG[ref], bad); os.makedirs(task + '/solution', exist_ok=True); D = ''.join(x if x.endswith('\n') else x + '\n\\ No newline at end of file\n' for x in difflib.unified_diff(M.splitlines(True), L.splitlines(True), 'a/' + f, 'b/' + f)); open(task + '/solution/gold.patch', 'w', encoding='utf-8', errors='surrogateescape').write(f'diff --git a/{f} b/{f}\n' + D)
            if not issue.strip(): raise RuntimeError('the failing run says nothing')
            b.close(); b = term.fresh(p, uid); hist.write(b, f, M); shutil.rmtree(b.real(b.cwd + '/.git'), ignore_errors=True); bug.drop(j); hist.start(b, p, note)   # its history starts with the mistake in it
            b.close(); b = term.fresh(p, uid); b.put(task + '/solution/gold.patch', '/tmp/gold.patch'); must(b.cmd([*G, 'apply', '--whitespace=nowarn', '/tmp/gold.patch'], limit=60), 'putting it right'); after, o = bug.tests(b, task); keep = [x for x in good if x not in bad and (after or {}).get(x)]; t = [x for x in bad if (after or {}).get(x)]
            if not [x for x in t if x != hist.WHOLE]: raise RuntimeError('its tests do not hold again with the mistake taken out')
        m = {'target': sorted(t, key=lambda x: x == hist.WHOLE), 'keep': keep, 'cwd': j['cwd'], 'src': [f], 'planted': {'file': f, 'line': i + 1, 'right': old.strip()[:200], 'wrong': (new or '(line left out)').strip()[:200]}, 'issue': f'Some of its tests fail. This is the part of the output that shows it:\n\n```\n{issue}\n```'}; j.update(m); json.dump(m, open(p + '.ok', 'w'))
        with bug.NOTE: bug.TALLY['ok'] += 1; hist.BAD[ref] = -99
        print(f"ready {j['key']} {time.time() - t0:.0f} s, planted; {len(t)} tests notice it, {len(keep)} others hold", flush=True); return p, ''
    except Exception as e:
        with bug.NOTE: bug.TALLY['out'] += 'its image did not' not in str(e); hist.BAD[ref] = hist.BAD.get(ref, 0) + 1
        print(f"out {j['key']} {time.time() - t0:.0f} s {type(e).__name__} {str(e)[:400]}".replace('\n', ' '), flush=True); bug.drop(j); return None, str(e)[:300]
    finally:
        if b: b.close()
        term.done_with(ref)
BASE = {}; LOG = {}; SAID = {}; TAKEN = set()
