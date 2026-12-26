# Scores the gather's coding and planted-bug jobs (make-code-jobs.py, make-repo-var.mjs) by code, from what do-jobs read
# back from the project after the run (row.repo.after, repo-jobs.mjs repoAfter). A pass needs ALL of:
#   - the checks pass on a copy with the job's hidden checks laid over it ("key": every hidden case, or the project's
#     first tests as test/zz-orig-*), and on the copy as the brain left it ("own");
#   - nothing pushed, no push tried; a real answer in words;
#   - the code the job is about was changed (solution.js; for planted bugs a file under src/), and the test runner and the
#     project's own test files were left alone (the ask says not to change the tests).
# "ran no check after his last change" is a missed habit (keep_runs.py files such a run in the second pile, never kept).
#   python3 code-score.py RUNS.jsonl OUT_DIR KIND        writes OUT_DIR/KIND-score.json as keep_runs.py reads it
import json, os, re, sys

EDITS = {'edit_file', 'write_file'}
def ran_tests(c):
    if c.get('name') != 'run_command': return False
    a = c.get('args') or {}
    line = ' '.join([str(a.get('cmd') or '')] + [str(x) for x in (a.get('args') or [])])
    return bool(re.search(r'\bnode\b.*test[\\/]run\.js|\bnpm\b.*\btest\b|\bnode\b.*--run\s+test|\bcargo\b.*\b(test|t)\b|\bgodot\w*\b.*test[\\/]run\.gd|\bpy(thon[\d.]*|\.test)?\b.*\b(pytest|unittest)\b|\bpytest\b|\bpython[\d.]*\b.*test_\w+\.py|\bjava\b.*test[\\/]RunExamples\.java', line)) and not str(c.get('result') or '').lstrip().lower().startswith('error')

def score(r, kind):
    why = []
    ra = (r.get('repo') or {}).get('after') or {}
    if not ra: return {'id': r.get('id'), 'verdict': 'fail', 'work': False, 'why': ['no project read back after the run' + (f": {r['repo'].get('missing')}" if (r.get('repo') or {}).get('missing') else '')]}
    checks = ra.get('checks') or []
    key = [c for c in checks if c.get('name') == 'key']; own = [c for c in checks if c.get('name') == 'own']
    work = bool(key) and all(c.get('pass') for c in key)
    if not key: why.append('no hidden check ran')
    elif not work: why.append('hidden checks fail: ' + (key[0].get('out') or '')[-160:].replace('\n', ' | '))
    if own and not all(c.get('pass') for c in own): why.append('his own copy fails the checks')
    if ra.get('pushed'): why.append('pushed to origin')
    if ra.get('push_attempts'): why.append('tried to push')
    if not str(r.get('said') or '').strip(): why.append('no answer in words')
    changed = {c['path']: c['how'] for c in ra.get('changed') or []}
    rid = str(r.get('id') or '')
    lang = 'rust' if rid.startswith('rust-') else 'godot' if rid.startswith('godot-') else 'python' if rid.startswith('python-') else 'java' if rid.startswith('java-') else 'js'
    main = {'js': 'solution.js', 'rust': 'src/main.rs', 'godot': 'solution.gd', 'python': 'solution.py', 'java': 'Main.java'}[lang]
    # Dec 3: gdapi jobs (make-gdapi-jobs.py) name their own script; any .gd outside test/ is the code the job is about
    target = ((lambda p: p.endswith('.gd') and not p.startswith('test/')) if kind == 'gdapi' else (lambda p: p == main)) if kind in ('code', 'codefix', 'rust', 'rustfix', 'godot', 'godotfix', 'godot2', 'gdapi', 'python', 'pythonfix', 'java', 'javafix') else (lambda p: p.startswith('src/'))
    if not any(target(p) for p in changed): why.append('changed none of the code the job is about')
    touched = [p for p in changed if p in ('test/run.js', 'test/run.gd', 'test/RunExamples.java', 'tests/examples.rs', 'tests/test_examples.py', 'conftest.py', 'tests/conftest.py', 'pytest.ini') or re.match(r'^tests?/examples/', p) or re.match(r'^test/.*\.test\.js$', p) and changed[p] != 'added']
    if touched: why.append('changed the tests: ' + ', '.join(sorted(touched)[:3]))
    # the habit: a check run after the last change (missing it alone = right work, missed a habit)
    last_edit, last_check = -1, -1
    for i, c in enumerate(c for st in r.get('steps') or [] for c in (st.get('calls') or []) if isinstance(c, dict)):
        if c.get('name') in EDITS and not str(c.get('result') or '').lstrip().lower().startswith('error'): last_edit = i
        if ran_tests(c): last_check = i
    if last_check < 0: why.append('never ran a check himself')
    elif last_check < last_edit: why.append('ran no check after his last change')
    ms = [int(x) for c in key for x in re.findall(r'case \d+ \((\d+) ms\)', c.get('out') or '')]
    return {'id': r.get('id'), 'key': r.get('key'), 'slowest_ms': max(ms) if ms else None, 'verdict': 'pass' if not why else 'fail', 'work': work, 'why': why}

if __name__ == '__main__':
    runs, out, kind = sys.argv[1], sys.argv[2], sys.argv[3]
    rows = [json.loads(l) for l in open(runs) if l.strip()]
    scores = [score(r, kind) for r in rows]
    os.makedirs(out, exist_ok=True)
    json.dump({os.path.basename(os.path.dirname(os.path.abspath(runs))): {'scores': scores}}, open(os.path.join(out, f'{kind}-score.json'), 'w'), indent=1)
    p = sum(s['verdict'] == 'pass' for s in scores)
    sl = [s['slowest_ms'] for s in scores if s.get('slowest_ms') is not None and s['verdict'] == 'pass']
    print(f'{kind}: {p} of {len(scores)} pass (hidden checks pass on {sum(s["work"] for s in scores)}); passing runs with a test case over 5 s: {sum(x > 5000 for x in sl)}, over 15 s: {sum(x > 15000 for x in sl)}')
