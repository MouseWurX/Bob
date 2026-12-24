#!/usr/bin/env python3
"""pack_hist.py REBENCH_LIB IMAGES.json CLONES OUT.jsonl TASKS [--per N] [--langs a,b]: many old fixes of one project in one ready-made image, as jobs for hist.py.
IMAGES.json: "language repo" to its images (id, image with digest, base commit, test command, log parser, licence). CLONES: a folder of bare clones"""
import argparse, datetime, json, os, re, subprocess, sys
A = argparse.ArgumentParser(); A.add_argument('lib'); A.add_argument('images'); A.add_argument('clones'); A.add_argument('out'); A.add_argument('tasks'); A.add_argument('--per', type=int, default=8); A.add_argument('--langs', default=''); A.add_argument('--own', nargs='*', default=[]); A.add_argument('--used', nargs='*', default=[]); A.add_argument('--most', type=int, default=60); A.add_argument('--days', type=int, default=540, help='only fixes this close before the image: older code no longer fits its tools'); A.add_argument('--plant', type=int, default=0, help='planted mistakes a project'); a = A.parse_args()
sys.path.insert(0, a.lib)
from harbor_tasks.task_files import grader_source
SRC = {'lua': r'\.(lua|moon|fnl|tl)$', 'clojure': r'\.clj[cs]?$', 'ocaml': r'\.ml[iyl]?$', 'dart': r'\.dart$', 'kotlin': r'\.kt$', 'julia': r'\.jl$', 'elixir': r'\.exs?$', 'swift': r'\.swift$', 'rust': r'\.rs$', 'php': r'\.php$', 'java': r'\.java$', 'c': r'\.[ch]$', 'cpp': r'\.(cc|cpp|cxx|h|hpp|hh|hxx|inl|ipp)$', 'scala': r'\.scala$', 'csharp': r'\.cs$', 'go': r'\.go$', 'js': r'\.[cm]?jsx?$', 'ts': r'\.[cm]?tsx?$', 'python': r'\.py$'}
T = re.compile(r'(^|/)(unit)?[_-]?(tests?|specs?|testing)([_-]\w+)?/|(^|/)src/\w*[tT]est\w*/|(^|/)test_|_(test|spec)s?\.\w+$|[tT]ests?\.\w+$|Spec\.\w+$|(^|/)Tests/')
FIX = re.compile(r'\b(fix(es|ed|ing)?|bug|crash|regress\w*|overflow|incorrect(ly)?|wrong(ly)?|leak|race|deadlock|out[- ]of[- ]bounds|segfault|corrupt\w*|undefined behaviou?r|uninit\w*|broken|handle|properly|correct(ly)?)\b', re.I); NO = re.compile(r'\b(typo|docs?|readme|warnings?|compile error|build|ci|format(ting)?|lint|comment|revert|sync|flaky|bump|deps|release|changelog)\b', re.I)
def strings(x):
    if isinstance(x, str): yield x
    elif isinstance(x, dict): yield from (s for v in x.values() for s in strings(v))
    elif isinstance(x, list): yield from (s for v in x for s in strings(v))
def grams(t, n=9): w = re.findall(r'[a-z0-9]+', t.lower()); return {' '.join(w[i:i + n]) for i in range(len(w) - n + 1)}
OWN = set().union(*[grams(s) for f in a.own for l in open(f, encoding='utf-8') for s in strings(json.loads(l))]) if a.own else set(); USED = set().union(*[set(re.findall(r'\b[0-9a-f]{40}\b', open(f, encoding='utf-8').read())) for f in a.used]) if a.used else set()
MAIN = """
def main():
    log = open(sys.argv[2], encoding='utf-8', errors='replace').read(); m = re.search(r'\\nTEST RUN ENDED (\\d+)\\s*$', log); r = parse_test_log(log)
    ok = {k: s == 'PASSED' for s, v in r.items() for k in v if s != 'SKIPPED'}; ok['the whole test run'] = bool(m) and m[1] == '0'
    json.dump({'pass_to_pass': ok, 'fail_to_pass': {}}, open(sys.argv[3], 'w'))
"""
def sh(cmd): return f"""#!/bin/bash
V=/logs/verifier; mkdir -p "$V"; L="$V/test_output.log"
run() {{
{cmd}
}}
(run) > "$L" 2>&1; rc=$?
printf '\\nTEST RUN ENDED %s\\n' "$rc" >> "$L"
"""
git = lambda c, *x: subprocess.run(['git', '-C', c, *x], capture_output=True).stdout.decode('utf-8', 'replace'); I = json.load(open(a.images)); out = []; os.makedirs(a.clones, exist_ok=True); n = {}
for k, rows in I.items():
    lang, repo = k.split(' ')
    if a.langs and lang not in a.langs.split(','): continue
    try: G0 = grader_source(rows[0]['parser'])
    except ValueError: print('no reader for its tests', repo); continue
    c = f"{a.clones}/{repo.replace('/', '__')}"; b = rows[0]; J = []
    if a.per and not os.path.isdir(c) and subprocess.run(['git', 'clone', '-q', '--bare', 'https://github.com/' + repo, c + '.tmp']).returncode == 0: os.rename(c + '.tmp', c)
    if a.per and not os.path.isdir(c): print('no clone', repo); continue
    for x in (git(c, 'log', '--no-merges', '--no-renames', '--numstat', '--date=short', f'--since={(datetime.date.fromisoformat(b["created"][:10]) - datetime.timedelta(a.days)).isoformat()}', '--format=%x01%H%x00%ad%x00%s%x02', b['base'], '--') if a.per else '').split('\x01')[1:]:
        h, st = x.split('\x02', 1); H, D, t = h.split('\0', 2); f = [y.split('\t') for y in st.strip().splitlines() if y.count('\t') == 2]
        if len(J) >= a.per: break
        if not FIX.search(t) or NO.search(t) or H in USED: continue
        s = [y for y in f if re.search(SRC[lang], y[2]) and not T.search(y[2])]; q = [y[2] for y in f if T.search(y[2])]; m = sum(int(u) + int(v) for u, v, _ in s if u != '-')
        if not s or not q or len(f) > 15 or len(s) > 5 or not 2 <= m <= a.most: continue
        if OWN and grams(git(c, 'show', '--format=%B', H)) & OWN: n['like our own tests'] = n.get('like our own tests', 0) + 1; continue
        key = f"hist-{repo.replace('/', '__').lower()}-{H[:10]}"; J.append({'id': 'bug-' + key, 'key': key, 'type': 'bug', 'hist': 1, 'level': lang, 'repo': repo, 'cwd': '', 'issue': '', 'fix': H, 'date': D, 'src': [y[2] for y in s], 'test_files': q, 'test_cmd': b['cmd'], 'target': [], 'keep': [], 'lines': m, 'image': b['image'], 'source': f"github.com/{repo} at {H}, with its source change taken out: {t[:120]}; image: SWE-rebench V2 {b['id']} (Nebius, CC-BY-4.0)", 'licence': b['licence'], 'check': {'type': 'tests'}})
    for i in range(a.plant):
        key = f"plant-{repo.replace('/', '__').lower()}-{i}"; J.append({'id': 'bug-' + key, 'key': key, 'type': 'bug', 'plant': 1, 'level': lang, 'repo': repo, 'cwd': '', 'issue': '', 'date': b['created'], 'source_re': SRC[lang], 'test_re': T.pattern, 'test_files': [], 'test_cmd': b['cmd'], 'target': [], 'keep': [], 'image': b['image'], 'source': f"github.com/{repo} at {b['base']} with one PLANTED mistake; image: SWE-rebench V2 {b['id']} (Nebius, CC-BY-4.0)", 'licence': b['licence'], 'check': {'type': 'tests'}})
    for j in J:
        d = f"{a.tasks}/{j['key']}"; [os.makedirs(f'{d}/{y}', exist_ok=True) for y in ('environment', 'tests', 'solution')]; w = lambda p, t: open(f'{d}/{p}', 'w', encoding='utf-8').write(t); w('environment/Dockerfile', f"FROM {re.sub(r':[^:@/]+@', '@', b['image'])}\n" + ''.join(f"ENV {e['name']}={json.dumps(e['value'])}\n" for e in b.get('env') or [])); w('tests/test.sh', sh(b['cmd'])); g = G0; i = g.index('def main():'); w('tests/grade.py', g[:i] + MAIN.lstrip() + '\n\nif __name__ == "__main__":\n    main()\n'); w('tests/config.json', '{}')
        j['sisters'] = len(J); out.append(j)
    n[lang] = n.get(lang, 0) + len(J); print(lang, repo, len(J), flush=True)
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in out)); print(n)
