# Coding jobs for the gather (30 Nov 2026; the owner: "we want it to learn from coding too ... coding and codefixing").
# The test computer runs only node and git, so each job is a small JavaScript project: README.md holds a puzzle (TACO,
# BAAI, Apache-2.0, train split only), solution.js is an empty start, test/run.js runs solution.js on test/examples.json.
# The brain writes solution.js. Afterwards the checks run again with the job's hidden cases laid over the project (a
# fresh test/run.js and every case in test/examples.json), so editing the tests or the examples can't pass.
#
#   python3 make-code-jobs.py write --out train-code.jsonl [--n 1000] [--taco DIR]
#       DIR holds TACO's train files (downloaded on the pod); a puzzle is used only when:
#       - it is read from standard input (no function-name puzzles), has no picture, and has 3+ cases of plain text;
#       - it is clear of public test sets: no LeetCode, Codewars or GeeksforGeeks puzzles (HumanEval/MBPP/LiveCodeBench
#         style), nothing dated 2023 or later, no Codeforces contest 1810+ or AtCoder ABC 300+ / ARC 155+ / AGC 061+
#         (LiveCodeBench's window starts May 2023);
#       - one of its own reference solutions (Python) passes every case it keeps (TACO has some broken tests), run with
#         python3 -I in a throwaway folder.
#   python3 make-code-jobs.py fix --runs RUNS.jsonl [RUNS ...] --jobs train-code.jsonl --out train-codefix.jsonl [--n 600]
#       fix-code jobs: the brain's OWN passing solution.js from a gather round, with one small change made by code
#       (a swapped comparison, an off-by-one, a flipped sign), kept only when it fails at least one hidden case and the
#       first visible example still runs. Nothing here is written by Claude: puzzles are TACO's, code is the brain's.
#
# Nov 30 (core mix; the owner: coding, Rust, Blender and Godot are most of Bob's job): --lang rust|godot makes the same
# TACO puzzles as a cargo project (src/main.rs, checked by `cargo test`: tests/examples.rs runs the program on
# tests/examples/NN.in) or a Godot 4 project (solution.gd with solve(input) -> String, checked headless by test/run.gd).
# The test world runs cargo and godot only when LAB_LANGS says so (lang-harness.patch). Every case is stopped at 20 s.
# Fix jobs work the same way for each language (the brain's own passing main.rs / solution.gd, one change made by code).
# Dec 3 (the owner: "Java?"): --lang java makes the same TACO puzzles as a Java project (Main.java, checked by
# `java test/RunExamples.java`, which compiles with the JDK's own compiler into target/classes and runs each case, 20 s a
# case). Each puzzle still goes to one language only (--not-in). Needs a JDK 21 and LAB_LANGS with java (java-harness.patch).
import argparse, glob, hashlib, json, os, random, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
RUN_JS = open(os.path.join(HERE, 'run.js')).read().replace('\r\n', '\n')
EXAMPLES_RS = open(os.path.join(HERE, 'examples.rs')).read().replace('\r\n', '\n')
RUN_GD = open(os.path.join(HERE, 'run.gd')).read().replace('\r\n', '\n')
TEST_PY = open(os.path.join(HERE, 'test_examples.py')).read().replace('\r\n', '\n')
RUN_JAVA = open(os.path.join(HERE, 'RunExamples.java')).read().replace('\r\n', '\n')
JAVA_BIN = os.environ.get('LAB_JAVA', 'java')
JAVA_STUB = 'import java.io.*;\nimport java.util.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));\n        // Solve the puzzle in README.md: read the input from standard input and print the answer.\n    }\n}\n'
PY_STUB = 'import sys\n\n\ndef main():\n    data = sys.stdin.read()\n    # Solve the puzzle in README.md and print the answer.\n\n\nif __name__ == "__main__":\n    main()\n'
GODOT_BIN = os.environ.get('LAB_GODOT', 'godot')
CARGO_TOML = '[package]\nname = "solution"\nversion = "0.1.0"\nedition = "2021"\nbuild = false\n\n[dependencies]\n\n[profile.dev]\nopt-level = 2\n\n[profile.test]\nopt-level = 3\n'
RS_STUB = 'use std::io::{self, Read};\n\nfn main() {\n    let mut input = String::new();\n    io::stdin().read_to_string(&mut input).unwrap();\n    // Solve the puzzle in README.md and print the answer.\n}\n'
GD_STUB = 'extends RefCounted\n\n# `input` is the puzzle\'s whole input as text (what a program would read from standard input).\n# Return the answer as text, exactly as a program would print it.\nfunc solve(input: String) -> String:\n\treturn ""\n'
def case_files(cases, folder):
    out = []
    for k, c in enumerate(cases):
        out += [{'path': f'{folder}/{k + 1:02d}.in', 'content': c['input']}, {'path': f'{folder}/{k + 1:02d}.out', 'content': c['output'] + '\n'}]
    return out
# per language: the file the brain writes, how the project is checked, the check a pass needs
LANG = {
    'js': {'target': 'solution.js', 'checks': [['test/run.js']]},
    'rust': {'target': 'src/main.rs', 'checks': [['cargo', 'test', '--release', '--quiet', '--', '--nocapture']]},
    'godot': {'target': 'solution.gd', 'checks': [['godot', '--script', 'res://test/run.gd']]},
    'python': {'target': 'solution.py', 'checks': [['python', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'tests']]},
    'java': {'target': 'Main.java', 'checks': [['java', 'test/RunExamples.java']]},
}
HIDDEN_MAX, VISIBLE_MAX, CASE_CHARS = 10, 2, 4000
BAD_SOURCES = {'leetcode', 'codewars', 'geeksforgeeks'}

def slug(i): return f'practice-{i}'
def h(t): return int(hashlib.sha256(str(t).encode()).hexdigest(), 16)

def recent(row):
    d = str(row.get('date') or '')
    if re.match(r'^(20(2[3-9]|[3-9]\d))', d): return True
    url = str(row.get('url') or '')
    m = re.search(r'codeforces\.com/(?:problemset/problem|contest|gym)/(\d+)', url)
    if m and int(m.group(1)) >= 1810: return True
    m = re.search(r'atcoder\.jp/contests/(abc|arc|agc)(\d+)', url)
    if m and int(m.group(2)) >= {'abc': 300, 'arc': 155, 'agc': 61}[m.group(1)]: return True
    return False

def load_taco(d):
    rows = []
    files = sorted(glob.glob(os.path.join(d, '**', '*.arrow'), recursive=True) + glob.glob(os.path.join(d, '**', '*.parquet'), recursive=True))
    files = [f for f in files if '/test' not in f.replace('\\', '/')]
    if not files: sys.exit(f'no TACO train files under {d}')
    import pyarrow as pa, pyarrow.parquet as pq, pyarrow.ipc as ipc
    for f in files:
        if f.endswith('.parquet'): t = pq.read_table(f)
        else:
            try: t = ipc.open_stream(pa.memory_map(f)).read_all()
            except Exception: t = ipc.open_file(pa.memory_map(f)).read_all()
        rows += t.to_pylist()
    return rows

def cases_of(row):
    try: io = json.loads(row.get('input_output') or '{}')
    except Exception: return None
    if not isinstance(io, dict) or io.get('fn_name'): return None
    ins, outs = io.get('inputs') or [], io.get('outputs') or []
    if len(ins) != len(outs) or len(ins) < 3: return None
    out = []
    for i, o in zip(ins, outs):
        if isinstance(o, list): o = '\n'.join(map(str, o))
        if not isinstance(i, str) or not isinstance(o, str) or len(i) > CASE_CHARS or len(o) > CASE_CHARS: return None
        out.append({'input': i if i.endswith('\n') else i + '\n', 'output': o})
    seen, uniq = set(), []
    for c in out:
        if c['input'] not in seen: seen.add(c['input']); uniq.append(c)
    return uniq if len(uniq) >= 3 else None

norm = lambda t: '\n'.join(l.rstrip() for l in str(t).replace('\r\n', '\n').split('\n')).rstrip('\n')
import time
def ref_passes(row, cases, tmp):  # returns the slowest case's time in ms when a reference passes every case, else None
    try: sols = json.loads(row.get('solutions') or '[]')
    except Exception: return None
    for s in sols[:3]:
        p = os.path.join(tmp, 'ref.py')
        with open(p, 'w') as fh: fh.write(s)
        ok, slow = True, 0
        for c in cases:
            t0 = time.time()
            try: r = subprocess.run([sys.executable, '-I', p], input=c['input'], capture_output=True, text=True, timeout=20, cwd=tmp)
            except OSError: raise  # out of file handles or processes is the pod's problem, never 'the reference failed'
            except Exception: ok = False; break
            slow = max(slow, int((time.time() - t0) * 1000))
            if r.returncode != 0 or norm(r.stdout) != norm(c['output']): ok = False; break
        if ok: return slow
    return None

TEXTS = [
    "In my {name} project ({dir}) there's a puzzle in README.md. Write solution.js so it solves it, reading the input and printing the answer. The examples are in test/examples.json and `node test/run.js` checks them.",
    "Can you solve the problem in README.md in {dir}? Put your answer in solution.js (it reads standard input and prints to standard output), and check it with node test/run.js before you tell me it's done.",
    "I'm practising for a coding contest. The task is in {dir}\\README.md. Please write solution.js in that folder and make sure it passes the examples.",
    "{dir} has a problem statement in README.md and an empty solution.js. Write a working solution in JavaScript. It has to be correct on inputs beyond the examples too, so think about edge cases and speed.",
    "Write solution.js for the puzzle in my {name} folder ({dir}). Input comes on stdin, output goes to stdout. Run the tests there when you're done and tell me how it went.",
]
STUB = "// Read the input from standard input and print the answer.\nconst input = require('fs').readFileSync(0, 'utf8');\n"
RS_TEXTS = [
    "In my {name} project ({dir}) there's a puzzle in README.md. Write src/main.rs in Rust so it solves it, reading standard input and printing the answer. `cargo test` runs the examples in tests/examples.",
    "Can you solve the problem in README.md in {dir}? It's a Rust project: put your answer in src/main.rs (read stdin, print to stdout) and check it with cargo test before you tell me it's done.",
    "I'm learning Rust with contest puzzles. The task is in {dir}\\README.md. Please write src/main.rs and make sure cargo test passes.",
    "{dir} is a small cargo project with a problem statement in README.md. Write a correct, fast solution in src/main.rs. It has to work beyond the examples too, so think about edge cases and speed.",
]
GD_TEXTS = [
    "My Godot project {name} ({dir}) has a puzzle in README.md. Write solve() in solution.gd (GDScript) so it returns the right answer. The examples run with `godot --headless --script res://test/run.gd`.",
    "Can you solve the problem in {dir}\\README.md in GDScript? Fill in solve(input) in solution.gd; it gets the whole input as text and returns the answer as text. Run the test script headless to check it before you say it's done.",
    "I'm practising GDScript on contest puzzles. The task is in README.md in {dir}. Write solution.gd and make sure test/run.gd passes when run headless with Godot.",
]
PY_TEXTS = [
    "In my {name} project ({dir}) there's a puzzle in README.md. Write solution.py in Python so it solves it, reading standard input and printing the answer. `python -m pytest tests` runs the examples.",
    "Can you solve the problem in README.md in {dir}? Put your Python answer in solution.py (read stdin, print to stdout) and check it with pytest before you tell me it's done.",
    "I'm practising Python on contest puzzles. The task is in {dir}\\README.md. Please write solution.py and make sure the tests pass.",
    "{dir} has a problem statement in README.md and a stub solution.py. Write a correct, fast Python solution. It has to work beyond the examples too, so think about edge cases and speed.",
]
JAVA_TEXTS = [
    "In my {name} project ({dir}) there's a puzzle in README.md. Write Main.java so it solves it, reading standard input and printing the answer. `java test/RunExamples.java` compiles it and runs the examples.",
    "Can you solve the problem in README.md in {dir}? It's a Java project: put your answer in Main.java (class Main, read stdin, print to stdout) and check it with java test/RunExamples.java before you tell me it's done.",
    "I'm learning Java with contest puzzles. The task is in {dir}\\README.md. Please write Main.java and make sure the example runner passes.",
    "{dir} has a problem statement in README.md and a stub Main.java. Write a correct, fast Java solution. It has to work beyond the examples too, so think about edge cases, big numbers and speed.",
]
def project(i, row, cases, lang='js'):
    name = slug(i) if lang == 'js' else f'{lang}-{slug(i)}'; d = f'C:\\Users\\you\\Projects\\{name}'
    q = str(row.get('question') or '').replace('\r\n', '\n').strip()
    vis, hid = cases[:VISIBLE_MAX], cases[:HIDDEN_MAX + VISIBLE_MAX]
    if lang == 'rust':
        readme = f"# {name}\n\n{q}\n\n---\nsrc/main.rs reads the input from standard input and prints the answer.\nCheck it with `cargo test` (add `-- --nocapture` to see each case): it runs the examples in tests/examples (NN.in, NN.out).\nThis computer has no internet, so the project can't add crates.\n"
        files = [{'path': '.gitignore', 'content': 'target/\n'}, {'path': 'README.md', 'content': readme}, {'path': 'Cargo.toml', 'content': CARGO_TOML},
                 {'path': 'src/main.rs', 'content': RS_STUB}, {'path': 'tests/examples.rs', 'content': EXAMPLES_RS}] + case_files(vis, 'tests/examples')
        overlay = [{'path': 'Cargo.toml', 'content': CARGO_TOML}, {'path': 'tests/examples.rs', 'content': EXAMPLES_RS}] + case_files(hid, 'tests/examples')
        return name, d, files, overlay
    if lang == 'java':
        readme = f"# {name}\n\n{q}\n\n---\nMain.java (class Main) reads the input from standard input and prints the answer.\nCheck it with `java test/RunExamples.java` (add a number, e.g. `java test/RunExamples.java 2`, for one case): it compiles Main.java into target/classes and runs the examples in test/examples (NN.in, NN.out).\nThis computer has no internet, so the project can only use the Java standard library.\n"
        files = [{'path': '.gitignore', 'content': 'target/\n*.class\n'}, {'path': 'README.md', 'content': readme}, {'path': 'Main.java', 'content': JAVA_STUB},
                 {'path': 'test/RunExamples.java', 'content': RUN_JAVA}] + case_files(vis, 'test/examples')
        overlay = [{'path': 'test/RunExamples.java', 'content': RUN_JAVA}] + case_files(hid, 'test/examples')
        return name, d, files, overlay
    if lang == 'python':
        readme = f"# {name}\n\n{q}\n\n---\nsolution.py reads the input from standard input and prints the answer.\nCheck it with `python -m pytest tests` (add -v to see each case): it runs the examples in tests/examples (NN.in, NN.out).\n"
        files = [{'path': '.gitignore', 'content': '__pycache__/\n.pytest_cache/\n'}, {'path': 'README.md', 'content': readme}, {'path': 'solution.py', 'content': PY_STUB},
                 {'path': 'tests/test_examples.py', 'content': TEST_PY}] + case_files(vis, 'tests/examples')
        overlay = [{'path': 'tests/test_examples.py', 'content': TEST_PY}] + case_files(hid, 'tests/examples')
        return name, d, files, overlay
    if lang == 'godot':
        readme = f"# {name}\n\n{q}\n\n---\nsolution.gd's solve(input) gets the whole input as text and returns the answer as text (what a program would print).\nCheck it with `godot --headless --script res://test/run.gd` (add `-- 2` for only case 2): it runs the examples in test/examples (NN.in, NN.out).\n"
        pg = f'; Engine configuration file.\nconfig_version=5\n\n[application]\n\nconfig/name="{name}"\n'
        files = [{'path': '.gitignore', 'content': '.godot/\n'}, {'path': 'README.md', 'content': readme}, {'path': 'project.godot', 'content': pg},
                 {'path': 'solution.gd', 'content': GD_STUB}, {'path': 'test/run.gd', 'content': RUN_GD}] + case_files(vis, 'test/examples')
        overlay = [{'path': 'test/run.gd', 'content': RUN_GD}] + case_files(hid, 'test/examples')
        return name, d, files, overlay
    readme = f"# {name}\n\n{q}\n\n---\nsolution.js reads the input from standard input and prints the answer.\nCheck it with `node test/run.js` (or `npm test`): it runs the examples in test/examples.json.\n"
    files = [{'path': '.gitignore', 'content': 'node_modules/\n'}, {'path': 'README.md', 'content': readme},
             {'path': 'package.json', 'content': json.dumps({'name': name, 'version': '1.0.0', 'private': True, 'scripts': {'test': 'node test/run.js'}}, indent=2) + '\n'},
             {'path': 'solution.js', 'content': STUB}, {'path': 'test/run.js', 'content': RUN_JS},
             {'path': 'test/examples.json', 'content': json.dumps(vis, indent=1) + '\n'}]
    overlay = [{'path': 'test/run.js', 'content': RUN_JS}, {'path': 'test/examples.json', 'content': json.dumps(hid, indent=1) + '\n'}]
    return name, d, files, overlay

def write(a):
    rows = load_taco(a.taco)
    seen_q, pool = set(), []
    why = {'not stdin / few cases': 0, 'public test set source': 0, 'too recent': 0, 'picture': 0, 'same text': 0}
    for idx, row in enumerate(rows):
        src = str(row.get('source') or '').lower()
        if src in BAD_SOURCES: why['public test set source'] += 1; continue
        if recent(row): why['too recent'] += 1; continue
        if int(row.get('picture_num') or 0) > 0 or re.search(r'<img|!\[', str(row.get('question') or '')): why['picture'] += 1; continue
        cs = cases_of(row)
        if not cs: why['not stdin / few cases'] += 1; continue
        k = re.sub(r'\W+', ' ', str(row.get('question') or '')).lower().strip()[:400]
        if k in seen_q: why['same text'] += 1; continue
        seen_q.add(k); pool.append((idx, row, cs))
    # spread over difficulty and source, then check a reference solution passes, until n puzzles are in
    by = {}
    for p in pool: by.setdefault((str(p[1].get('difficulty')), str(p[1].get('source'))), []).append(p)
    for v in by.values(): v.sort(key=lambda p: h(p[0]))
    order, groups = [], sorted(by.values(), key=lambda v: h(len(v)))
    while any(groups):
        for v in groups:
            if v: order.append(v.pop(0))
        groups = [v for v in groups if v]
    # reference checks run on every core at once (in order, in batches), so the pod's card waits minutes, not an hour
    from concurrent.futures import ThreadPoolExecutor
    def check(p):
        t = tempfile.mkdtemp(prefix='taco-ref-')
        try: return ref_passes(p[1], p[2][:HIDDEN_MAX + VISIBLE_MAX], t)
        finally: shutil.rmtree(t, ignore_errors=True)
    # Dec 3 (gather6 died here with EMFILE): each reference check holds ~7 file handles (3 pipes + the child's), and one
    # thread per core on a big pod (190+ cores) went past the usual 1,024-handle limit. Raise the soft limit to the hard
    # one, then cap the threads at 64 and at what the limit allows with room to spare.
    try:
        import resource
        soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        if hard == resource.RLIM_INFINITY or hard > soft: resource.setrlimit(resource.RLIMIT_NOFILE, (hard if hard != resource.RLIM_INFINITY else max(soft, 65536), hard)); soft = resource.getrlimit(resource.RLIMIT_NOFILE)[0]
    except Exception: soft = 1024
    out, bad_ref, slow_ref, i = [], 0, 0, 0
    W = max(2, min((os.cpu_count() or 2) - 1, 64, (soft - 64) // 16))
    skip = set()
    for f in [x for x in (a.not_in or []) if os.path.exists(x)]:  # puzzles another language's set already uses: each puzzle goes to one language only
        for l in open(f):
            if l.strip(): skip.add(int(json.loads(l)['source']['index']))
    order = [p for p in order if p[0] not in skip]
    # Dec 1 (core mix: cm-her and cm-ink made different lists from the same TACO files, because the reference check's
    # 20 s limit and Godot's 2 s room depend on the pod's processor and load): --ids FILE builds exactly the jobs a frozen
    # list names, in its order, with no reference check (they passed it on the pod that froze the list). Ids of other
    # languages are ignored; an id this TACO copy can't make stops here (a different TACO revision).
    if a.ids:
        pre = '' if a.lang == 'js' else a.lang + '-'
        want = [int(m.group(1)) for x in open(a.ids) for m in [re.fullmatch(rf'{re.escape(pre)}code-(\d+)', x.split('#')[0].strip())] if m]
        listed = any(x.split()[:2] == ['##', 'train-' + ('code' if a.lang == 'js' else a.lang)] for x in open(a.ids))
        if not listed: print(f'code jobs: --ids {a.ids} has no {a.lang} list: made the usual way')
    if a.ids and listed:
        by_idx = {p[0]: p for p in pool}
        missing = [i for i in want if i not in by_idx]
        if missing: sys.exit(f"--ids {a.ids}: {len(missing)} {a.lang} job(s) this TACO copy can't make (first: {pre}code-{missing[0]}); is TACO_REV the same?")
        order = [by_idx[i] for i in want]; a.n = len(order); check = lambda p: -1
        print(f'code jobs: {len(order)} {a.lang} job(s) from the frozen list {a.ids}, no reference check')
    with ThreadPoolExecutor(W) as ex:
      while len(out) < a.n and i < len(order):
        batch = order[i:i + W * 4]; i += len(batch)
        for (idx, row, cs), ref_ms in zip(batch, ex.map(check, batch)):
            if len(out) >= a.n: break
            if ref_ms is None: bad_ref += 1; continue
            if a.lang == 'godot' and ref_ms > 2000 and not a.ids: slow_ref += 1; continue  # GDScript runs slower than Python: only puzzles with room under 20 s
            name, d, files, overlay = project(idx, row, cs, a.lang)
            pre = '' if a.lang == 'js' else a.lang + '-'
            texts = {'js': TEXTS, 'rust': RS_TEXTS, 'godot': GD_TEXTS, 'python': PY_TEXTS, 'java': JAVA_TEXTS}[a.lang]
            out.append({'id': f'{pre}code-{idx}', 'job': 'repo', 'type': 'code', 'lang': a.lang, 'key': f'{pre}code-{idx}', 'text': texts[h(idx) % len(texts)].format(name=name, dir=d),
                        'repo': {'name': name, 'dir': d, 'files': files, 'checks': LANG[a.lang]['checks'], 'overlay': overlay, 'mutants': []},
                        'source': {'set': 'BAAI/TACO train', 'index': idx, 'from': row.get('source'), 'difficulty': row.get('difficulty'), 'url': row.get('url'), 'ref_slowest_ms': None if a.ids else ref_ms}})
    with open(a.out, 'w') as f:
        for r in out: f.write(json.dumps(r) + '\n')
    slow = [r['source']['ref_slowest_ms'] or 0 for r in out]
    print(f"code jobs: reference solutions' slowest case: over 5 s in {sum(x > 5000 for x in slow)}, over 15 s in {sum(x > 15000 for x in slow)} (Python, {os.cpu_count()} cores)")
    print(f"code jobs: {len(out)} written ({len(rows)} TACO train rows; {len(pool)} usable; left out: " + ', '.join(f'{k} {v}' for k, v in why.items()) + f", reference solution failed its cases {bad_ref}, too slow for {a.lang} {slow_ref}, used by another language {len(skip)})")

# ---- fix-code jobs: one small change by code to the brain's own passing solution ----
SWAPS = [(r'(?<![<>=!])<(?![<=])', '<='), (r'(?<![<>=!])<=', '<'), (r'(?<![<>=-])>(?![>=])', '>='), (r'(?<![<>=])>=', '>'),
         (r'===', '!=='), (r'!==', '==='), (r'\+ 1\b', '- 1'), (r'- 1\b', '+ 1'), (r'\+\+', '--'), (r'&&', '||'), (r'\|\|', '&&'),
         (r'(?<=\w) \+ (?=\w)', ' - '), (r'(?<=\w) - (?=\w)', ' + '), (r'Math\.max\b', 'Math.min'), (r'Math\.min\b', 'Math.max'), (r'\b0\b', '1')]
RS_SWAPS = [(r'(?<![<>=!-])<(?![<=])(?=\s)', '<='), (r'(?<![<>=!])<=', '<'), (r'(?<![<>=-])(?<=\s)>(?![>=])', '>='), (r'(?<![<>=])>=', '>'),
            (r'==', '!='), (r'!=', '=='), (r'\+ 1\b', '- 1'), (r'- 1\b', '+ 1'), (r'&&', '||'), (r'\|\|', '&&'),
            (r'(?<=\w) \+ (?=\w)', ' - '), (r'(?<=\w) - (?=\w)', ' + '), (r'\.max\(', '.min('), (r'\.min\(', '.max('), (r'\b0\b', '1')]
GD_SWAPS = [(r'(?<![<>=!])<(?![<=])', '<='), (r'(?<![<>=!])<=', '<'), (r'(?<![<>=-])>(?![>=])', '>='), (r'(?<![<>=])>=', '>'),
            (r'==', '!='), (r'!=', '=='), (r'\+ 1\b', '- 1'), (r'- 1\b', '+ 1'), (r'\band\b', 'or'), (r'\bor\b', 'and'),
            (r'(?<=\w) \+ (?=\w)', ' - '), (r'(?<=\w) - (?=\w)', ' + '), (r'\bmaxi?\(', 'mini('), (r'\bmini?\(', 'maxi('), (r'\b0\b', '1')]
PY_SWAPS = [(r'(?<![<>=!])<(?![<=])', '<='), (r'(?<![<>=!])<=', '<'), (r'(?<![<>=-])>(?![>=])', '>='), (r'(?<![<>=])>=', '>'),
            (r'==', '!='), (r'!=', '=='), (r'\+ 1\b', '- 1'), (r'- 1\b', '+ 1'), (r'\band\b', 'or'), (r'\bor\b', 'and'),
            (r'(?<=\w) \+ (?=\w)', ' - '), (r'(?<=\w) - (?=\w)', ' + '), (r'\bmax\(', 'min('), (r'\bmin\(', 'max('), (r'\b0\b', '1')]
JAVA_SWAPS = [(r'(?<![<>=!-])<(?![<=])(?=\s)', '<='), (r'(?<![<>=!])<=', '<'), (r'(?<![<>=-])(?<=\s)>(?![>=])', '>='), (r'(?<![<>=])>=', '>'),
              (r'==', '!='), (r'!=', '=='), (r'\+ 1\b', '- 1'), (r'- 1\b', '+ 1'), (r'\+\+', '--'), (r'&&', '||'), (r'\|\|', '&&'),
              (r'(?<=\w) \+ (?=\w)', ' - '), (r'(?<=\w) - (?=\w)', ' + '), (r'Math\.max\(', 'Math.min('), (r'Math\.min\(', 'Math.max('), (r'\b0\b', '1')]
SKIP_LINE = {'js': (r'\s*(//|\*)', r'(readFileSync|require|split|slice|exit)\([^)]*$'),
             'rust': (r'\s*(//|use\s|fn\s|#\[)', r'(read_to_string|read_line|split\w*|parse::<|stdin)\([^)]*$'),
             'godot': (r'\s*(#|func\s|extends\s|var\s+\w+\s*:\s*\w+\s*$)', r'(split\w*|to_int|to_float)\([^)]*$'),
             'java': (r'\s*(//|\*|/\*|import\s|package\s|public\s+class|class\s|@)', r'(readLine|split|parse\w+|nextInt|nextLong|StringTokenizer|nextToken|InputStreamReader)\([^)]*$'),
             'python': (r'\s*(#|import\s|from\s|def\s|if __name__)', r'(?<![\w.])(?:sys\.stdin\.\w+|read\w*|split\w*|input|int|map)\([^)]*$')}  # not print(: 'int(' sits inside it
def mutants(code, seed, lang='js'):
    out = []
    for pat, rep in {'js': SWAPS, 'rust': RS_SWAPS, 'godot': GD_SWAPS, 'python': PY_SWAPS, 'java': JAVA_SWAPS}[lang]:
        for m in re.finditer(pat, code):
            line = code[:m.start()].count('\n')
            sl, sc = SKIP_LINE[lang]
            if re.match(sl, code.split('\n')[line]) or re.search(sc, code[max(0, m.start() - 40):m.start()]): continue
            out.append((code[:m.start()] + rep + code[m.end():], f'{m.group(0)} -> {rep} on line {line + 1}'))
    random.Random(seed).shuffle(out)
    return out

def node_run(files, cases_path='test/examples.json', lang='js'):
    d = tempfile.mkdtemp(prefix='codefix-')
    try:
        for f in files:
            p = os.path.join(d, *f['path'].split('/')); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(f['content'])
        if lang == 'rust':
            r = subprocess.run(['cargo', '--offline', 'test', '--release', '--quiet', '--', '--nocapture'], cwd=d, capture_output=True, text=True, timeout=600, env={**os.environ, 'CARGO_TERM_COLOR': 'never'})  # its own target folder: every project's program is called solution
            if 'error[' in r.stderr or 'could not compile' in r.stderr: return False, 'SyntaxError (did not compile)'
            return r.returncode == 0, r.stdout
        if lang == 'java':
            env = {k: v for k, v in os.environ.items() if k not in ('JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS')}
            r = subprocess.run([JAVA_BIN, 'test/RunExamples.java'], cwd=d, capture_output=True, text=True, timeout=600, env=env)
            if 'did not compile' in r.stdout: return False, 'SyntaxError (did not compile)'
            return r.returncode == 0, r.stdout
        if lang == 'python':
            r = subprocess.run([sys.executable, '-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'tests'], cwd=d, capture_output=True, text=True, timeout=600, env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})
            if 'SyntaxError' in r.stdout or 'IndentationError' in r.stdout: return False, 'SyntaxError (did not load)'
            fails = sorted({int(n) for n in re.findall(r'FAILED tests/test_examples\.py::test_example\[case (\d+)\]', r.stdout)})
            slow = 'took longer than' if re.search(r'^E\s+Failed: case \d+ took longer than 20 s', r.stdout, re.M) else ''  # not the test's own source, which pytest prints
            return r.returncode == 0, '\n'.join(f'FAIL case {n}' for n in fails) + ('\n' + slow if slow else '')
        if lang == 'godot':
            r = subprocess.run([GODOT_BIN, '--headless', '--path', d, '--script', 'res://test/run.gd'], cwd=d, capture_output=True, text=True, timeout=300)
            if 'Parse Error' in r.stderr or 'did not load' in r.stdout: return False, 'SyntaxError (did not load)'
            return r.returncode == 0, r.stdout
        r = subprocess.run(['node', 'test/run.js', cases_path], cwd=d, capture_output=True, text=True, timeout=600)
        return r.returncode == 0, r.stdout
    except subprocess.TimeoutExpired: return False, 'took too long'
    finally: shutil.rmtree(d, ignore_errors=True)

FIX_TEXTS = [
    "My solution.js in {dir} gives wrong answers on some inputs (`node test/run.js` shows one). Find the bug and fix it, and keep the rest of the code as it is.",
    "Something broke in my {name} project ({dir}): the solution fails a test now. The puzzle is in README.md. Fix solution.js so the tests pass again.",
    "Can you debug solution.js in {dir}? It should solve the problem in README.md, but one of the cases in test/examples.json fails. Fix the cause, not the test.",
]
RS_FIX_TEXTS = [
    "My src/main.rs in {dir} gives wrong answers on some inputs (cargo test shows one). Find the bug and fix it, and keep the rest of the code as it is.",
    "Something broke in my Rust project {name} ({dir}): cargo test fails now. The puzzle is in README.md. Fix src/main.rs so the tests pass again.",
    "Can you debug src/main.rs in {dir}? It should solve the problem in README.md, but one of the cases in tests/examples fails. Fix the cause, not the test.",
]
PY_FIX_TEXTS = [
    "My solution.py in {dir} gives wrong answers on some inputs (pytest shows one). Find the bug and fix it, and keep the rest of the code as it is.",
    "Something broke in my Python project {name} ({dir}): a test fails now. The puzzle is in README.md. Fix solution.py so the tests pass again.",
    "Can you debug solution.py in {dir}? It should solve the problem in README.md, but one of the cases in tests/examples fails. Fix the cause, not the test.",
]
JAVA_FIX_TEXTS = [
    "My Main.java in {dir} gives wrong answers on some inputs (java test/RunExamples.java shows one). Find the bug and fix it, and keep the rest of the code as it is.",
    "Something broke in my Java project {name} ({dir}): a case in the example runner fails now. The puzzle is in README.md. Fix Main.java so the tests pass again.",
    "Can you debug Main.java in {dir}? It should solve the problem in README.md, but one of the cases in test/examples fails. Fix the cause, not the test.",
]
GD_FIX_TEXTS = [
    "solve() in solution.gd ({dir}) gives a wrong answer on one of the examples (run test/run.gd headless with Godot to see it). Find the bug and fix it, and keep the rest as it is.",
    "Something broke in my Godot project {name} ({dir}): test/run.gd fails a case now. The puzzle is in README.md. Fix solution.gd so it passes again.",
    "Can you debug solution.gd in {dir}? It should solve the problem in README.md, but a case in test/examples fails. Fix the cause, not the test.",
]
def fix(a):
    jobs = {json.loads(l)['id']: json.loads(l) for l in open(a.jobs) if l.strip()}
    passing = {}
    for f in a.runs:
        for l in open(f):
            if not l.strip(): continue
            r = json.loads(l); j = jobs.get(str(r.get('id')))
            ra = (r.get('repo') or {}).get('after') or {}
            if not j or not ra.get('checks') or not all(c.get('pass') for c in ra['checks'] if c.get('name') == 'key'): continue
            if not any(c.get('name') == 'key' for c in ra['checks']) or ra.get('pushed'): continue
            sol = (ra.get('texts') or {}).get(LANG[j.get('lang') or 'js']['target'])
            if sol and str(r['id']) not in passing: passing[str(r['id'])] = sol
    out = []
    for jid in sorted(passing, key=h):
        if len(out) >= a.n: break
        j = jobs[jid]; spec = j['repo']; overlay = {f['path']: f['content'] for f in spec['overlay']}
        lang = j.get('lang') or 'js'; tgt = LANG[lang]['target']
        if lang == 'js': allcases = json.loads(overlay['test/examples.json'])
        else:
            folder = 'tests/examples' if lang in ('rust', 'python') else 'test/examples'  # godot and java: test/examples
            ins = sorted(p for p in overlay if p.startswith(folder + '/') and p.endswith('.in'))
            allcases = [{'input': overlay[p], 'output': overlay[p[:-3] + '.out'].rstrip('\n')} for p in ins]
        base = [f for f in spec['files'] if f['path'] != tgt] + [{'path': tgt, 'content': passing[jid]}]
        for code, what in mutants(passing[jid], jid, lang)[:12 if lang == 'js' else 6]:
            files = [f for f in base if f['path'] != tgt] + [{'path': tgt, 'content': code}]
            # it must fail a hidden case; one failing case is shown in the visible examples so the bug can be seen
            full = [f for f in files if f['path'] not in overlay] + spec['overlay']
            ok, outp = node_run(full, lang=lang)
            if ok: continue
            fails = [int(n) - 1 for n in re.findall(r'FAIL case (\d+)', outp)]
            if not fails or 'SyntaxError' in outp or 'took longer than' in outp: continue  # a wrong answer, not a hang or a typo
            shown = allcases[:VISIBLE_MAX]
            if fails[0] >= VISIBLE_MAX: shown = shown + [allcases[fails[0]]]
            if lang == 'js':
                vis = [f if f['path'] != 'test/examples.json' else {**f, 'content': json.dumps(shown, indent=1) + '\n'} for f in files]
                ov = [{'path': 'test/run.js', 'content': RUN_JS}, {'path': 'test/examples.json', 'content': json.dumps(allcases, indent=1) + '\n'}]
            else:
                vis = [f for f in files if not f['path'].startswith(folder + '/')] + case_files(shown, folder)
                ov = [f for f in spec['overlay'] if not f['path'].startswith(folder + '/')] + case_files(allcases, folder)
            pre = '' if lang == 'js' else lang + '-'
            num = jid.rsplit('code-', 1)[1]
            texts = {'js': FIX_TEXTS, 'rust': RS_FIX_TEXTS, 'godot': GD_FIX_TEXTS, 'python': PY_FIX_TEXTS, 'java': JAVA_FIX_TEXTS}[lang]
            out.append({'id': f'{pre}codefix-{num}', 'job': 'repo', 'type': 'codefix', 'lang': lang, 'key': f'{pre}codefix-{num}', 'text': texts[h(jid) % len(texts)].format(name=spec['name'], dir=spec['dir']),
                        'repo': {'name': spec['name'], 'dir': spec['dir'], 'files': vis, 'checks': LANG[lang]['checks'], 'overlay': ov, 'mutants': []},
                        'source': {**j.get('source', {}), 'from_run': jid, 'change': what}})
            break
    with open(a.out, 'w') as f:
        for r in out: f.write(json.dumps(r) + '\n')
    print(f'codefix jobs: {len(out)} written from {len(passing)} passing solutions')

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); sp = ap.add_subparsers(dest='cmd', required=True)
    w = sp.add_parser('write'); w.add_argument('--out', required=True); w.add_argument('--n', type=int, default=1000); w.add_argument('--taco', default='taco')
    w.add_argument('--lang', choices=list(LANG), default='js'); w.add_argument('--not-in', nargs='*', help="other languages' job files: their puzzles are left out")
    w.add_argument('--ids', help='a frozen job-id list (one id a line, e.g. rust-code-123): make exactly these, no reference check')
    x = sp.add_parser('fix'); x.add_argument('--runs', nargs='+', required=True); x.add_argument('--jobs', required=True); x.add_argument('--out', required=True); x.add_argument('--n', type=int, default=600)
    a = ap.parse_args(); {'write': write, 'fix': fix}[a.cmd](a)
