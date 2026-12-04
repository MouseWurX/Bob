# Single-answer lesson asks (Dec 3 2026; the owner wants THOUSANDS of lessons, and single-answer lessons count). Every ask
# is made by code from open sources and carries its own check, so each lesson the teacher writes is scored by code, never
# by a brain or by Claude:
#   code-<lang>  TACO train puzzles (BAAI, Apache-2.0) as Python, JavaScript, Rust, Java or GDScript; the answer runs on
#                the puzzle's hidden cases (make-code-jobs.py runners, 20 s a case)
#   gdapi        Godot 4 game scripts (make-gdapi-jobs.py families: inventory, health, waves, quests...); the answer runs
#                in headless Godot against the hidden test
#   blender      Blender scene asks (make-blender-jobs.py families) with the starting scene described in words; the answer
#                is a bpy script run in a real Blender (bpy 5.3), scored from the scene it leaves (blender_train_score.py)
#   office       spreadsheet / document / slide asks with the file's text in the ask (make-desk-jobs.mjs office families);
#                read asks are scored on the answer's facts, edit asks on the whole file the answer gives back
# Unreal is left out (the owner, Dec 3: "Drop unreal"). Held-out jobs are never asks: an ask with the same text as a
# held-out job, or 13 content words in a row from one, is dropped (counted).
#
#   python3 make-prompts.py --out prompts.jsonl --taco TACO_DIR --desk OFFICE_JOBS.jsonl [--held A.jsonl,B.jsonl]
#       [--mix code-python=3000,code-js=2000,...] [--seed 5]
import argparse, importlib.util, json, os, random, re, sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, 'code', file)); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m

# the owner's mix (Dec 3): coding + Blender the majority, then Godot and Java, office the minority. Unreal dropped.
MIX = 'code-python=3000,code-js=2000,code-rust=2000,blender=5000,code-godot=1500,gdapi=2000,code-java=2000,office=2500'
TARGET = {'python': 'solution.py', 'js': 'solution.js', 'rust': 'src/main.rs', 'java': 'Main.java', 'godot': 'solution.gd'}
FENCE = {'python': 'python', 'js': 'javascript', 'rust': 'rust', 'java': 'java', 'godot': 'gdscript'}
ASK = {
    'python': ["Solve this in Python 3. The program reads the input from standard input and prints the answer.",
               "Write a Python 3 program for the problem below. Read everything from stdin and print the result to stdout.",
               "I need a correct and fast Python solution for this puzzle (input on stdin, output on stdout)."],
    'js': ["Solve this in JavaScript for Node.js. Read the whole input with require('fs').readFileSync(0, 'utf8') and print the answer with console.log.",
           "Write a Node.js program for the problem below. Input comes on standard input; print the answer to standard output.",
           "I need a correct and fast JavaScript (Node.js) solution for this puzzle, reading stdin and writing stdout."],
    'rust': ["Solve this in Rust (2021 edition, standard library only). The program reads standard input and prints the answer.",
             "Write a Rust program for the problem below. Read all of stdin, print the result to stdout, std only.",
             "I need a correct and fast Rust solution for this puzzle (std only, stdin in, stdout out)."],
    'java': ["Solve this in Java 21. Write class Main with a main method that reads standard input and prints the answer.",
             "Write a Java program (class Main, Java 21, no packages) for the problem below. Read stdin, print to stdout.",
             "I need a correct and fast Java solution for this puzzle. Use class Main, read standard input, print the answer."],
    'godot': ["Solve this in GDScript for Godot 4. Write solution.gd: it extends RefCounted and has func solve(input: String) -> String, which gets the whole input as text and returns the answer as text, exactly what a program would print.",
              "Write solution.gd in GDScript (Godot 4) for the puzzle below. Its solve(input: String) -> String gets the full input as one string and must return the output as one string.",
              "I'm practising GDScript. Fill in solve(input) in solution.gd (extends RefCounted, Godot 4) so it returns the right answer for this puzzle as text."],
}
TAIL = "Give the whole {what} in one ```{fence} code block."

def words(t): return re.findall(r"[a-z0-9']+", str(t or '').lower())

class Held:
    """Held-out jobs never become lessons: same text, or 13 content words in a row (words in 7+ held-out asks don't count)."""
    def __init__(self, files):
        texts = []
        for f in files:
            if f and os.path.exists(f):
                for l in open(f, encoding='utf-8'):
                    if l.strip():
                        try: texts.append(str(json.loads(l).get('text') or ''))
                        except Exception: pass
        self.n = len(texts)
        self.same = {' '.join(words(t)) for t in texts}
        df = Counter(w for t in texts for w in set(words(t)))
        self.common = {w for w, c in df.items() if c >= 7}
        self.sh = set()
        for t in texts: self.sh |= self.shingles(t)
    def shingles(self, t, k=13):
        w = [x for x in words(t) if x not in self.common]
        return {' '.join(w[i:i + k]) for i in range(max(0, len(w) - k + 1))}
    def hit(self, t): return ' '.join(words(t)) in self.same or bool(self.shingles(t) & self.sh)

def code_asks(mc, taco, want, rng):
    rows = mc.load_taco(taco); pool, seen = [], set()
    for idx, row in enumerate(rows):
        if str(row.get('source') or '').lower() in mc.BAD_SOURCES or mc.recent(row): continue
        if int(row.get('picture_num') or 0) > 0 or re.search(r'<img|!\[', str(row.get('question') or '')): continue
        cs = mc.cases_of(row)
        if not cs: continue
        k = re.sub(r'\W+', ' ', str(row.get('question') or '')).lower().strip()[:400]
        if k in seen: continue
        seen.add(k); pool.append((idx, row, cs))
    rng.shuffle(pool)
    # each puzzle goes to one language first; once every puzzle is used, puzzles come round again in another language
    out, used, langs = [], set(), [l for l in want if want[l] > 0]
    left = dict(want); i = 0
    while any(left[l] > 0 for l in langs) and pool:
        progress = False
        for lang in langs:
            if left[lang] <= 0: continue
            for _ in range(len(pool)):
                idx, row, cs = pool[i % len(pool)]; i += 1
                if (idx, lang) in used: continue
                used.add((idx, lang)); left[lang] -= 1; progress = True
                name, d, files, overlay = mc.project(idx, row, cs, lang)
                q = str(row.get('question') or '').replace('\r\n', '\n').strip()
                r = random.Random(f'{idx}|{lang}')
                stub = ''
                if lang == 'godot': stub = f"\n\nStart from this file:\n```gdscript\n{mc.GD_STUB}```"
                text = f"{r.choice(ASK[lang])}\n\n{q}{stub}\n\n" + TAIL.format(what='file' if lang == 'godot' else 'program', fence=FENCE[lang])
                out.append({'id': f'wl-{lang}-{idx}', 'topic': f'code-{lang}', 'text': text, 'check': {'kind': 'repo', 'lang': lang, 'target': TARGET[lang], 'files': files, 'overlay': overlay},
                            'source': {'set': 'BAAI/TACO train', 'index': idx, 'from': row.get('source'), 'difficulty': row.get('difficulty'), 'url': row.get('url')},
                            '_ref': (json.loads(row.get('solutions') or '[]') or [''])[0] if lang == 'python' else ''})
                break
        if not progress: break
    return out

def gdapi_asks(mg, n, seed):
    out = []
    for i in range(n):
        job, ref = mg.make_job(i, seed)   # the plain reference is never shown to a brain (dry runs' stand-in only)
        script = job['source']['script']; files = job['repo']['files']
        readme = next(f['content'] for f in files if f['path'] == 'README.md')
        stub = next(f['content'] for f in files if f['path'] == script)
        readme = re.sub(r'\n## Checking[\s\S]*$', '', readme).strip()   # the test command needs the project; the check runs it
        text = (f"I'm making a Godot 4 game and need `{script}`. Here's what it must do:\n\n{readme}\n\nStart from this stub:\n```gdscript\n{stub}```\n\n"
                f"Write the whole of {script} in GDScript. " + TAIL.format(what='file', fence='gdscript'))
        out.append({'id': f'wl-gdapi-{seed}-{i}', 'topic': 'gdapi', 'text': text,
                    'check': {'kind': 'repo', 'lang': 'godot', 'target': script, 'files': files, 'overlay': job['repo']['overlay']}, 'source': job['source'], '_ref': ref})
    return out

def scene_words(objs, unit):
    m = lambda v: f'{int(round(v * 100))} cm' if unit == 'cm' else f'{v:g} m'
    lines = []
    for o in objs:
        w, d, h = o['size']
        shape = {'cube': 'a box', 'cylinder': 'a cylinder', 'sphere': 'a sphere'}[o['shape']]
        lines.append(f"- {o['name']}: {shape}, {m(w)} x {m(d)} x {m(h)} (X by Y by height), {o['color']} (material \"{o['color'].title()} {o['name']}\"), standing on the floor with its centre at x {o['at'][0]:g}, y {o['at'][1]:g}")
    lines.append('- Camera: the scene camera, at (9, -9, 6), looking at the middle')
    lines.append('- Sun: a sun light at (0, 0, 10)')
    return '\n'.join(lines)

def blender_asks(mb, n, seed, held):
    out, i, close = [], 0, 0
    base = 1_000_000 * seed
    while len(out) < n:
        s = base + i; i += 1
        j = mb.make_job(s, two=(s % 5 == 0))
        if not j: continue
        _, objs = mb.scene(random.Random(s))   # the same first draw make_job made: the starting scene's objects
        unit = 'cm' if ' cm' in j['text'] else 'm'
        text = (f"My Blender scene (Blender 5) has these objects, sizes in metres unless I say cm:\n{scene_words(objs, unit)}\nThe timeline runs from frame 1 to 250.\n\n"
                f"{j['text']}\n\nWrite a Blender Python script (bpy) that does this on the open scene; don't clear the scene or touch anything I didn't ask about. " + TAIL.format(what='script', fence='python'))
        out.append({'id': f'wl-blender-{s}', 'topic': 'blender', 'text': text, 'check': {'kind': 'blender', 'setup': j['setup'], 'checks': j['checks']},
                    'source': {'maker': 'make-blender-jobs.py', 'seed': s, 'type': j['type']}, '_ref': j['answer']})
    return out

READ = {'xl-max', 'xl-sum', 'xl-count', 'xl-lookup', 'doc-read', 'ppt-read', 'doc-compare', 'missing'}
EDIT = {'doc-edit', 'xl-add-row', 'ppt-add', 'xl-make'}
def office_asks(desk_file, n, answers=''):
    out = []
    ans = {}
    if answers and os.path.exists(answers):
        for l in open(answers, encoding='utf-8'):
            if l.strip(): x = json.loads(l); ans[x['text']] = x.get('ans') or ''
    if not desk_file or not os.path.exists(desk_file): return out
    for l in open(desk_file, encoding='utf-8'):
        if len(out) >= n: break
        if not l.strip(): continue
        j = json.loads(l); fam = j.get('type') or j['key'].replace('og-', '')
        if fam not in READ | EDIT: continue
        files = j['office']['files']
        def show(f):
            nm = f['path'].split('\\')[-1]; sheet = (f.get('meta') or {}).get('Sheet')
            kind = 'spreadsheet' if nm.endswith('.xlsx') else 'slides' if nm.endswith('.pptx') else 'document'
            return f"{nm} ({kind}{', sheet ' + sheet if sheet else ''}):\n```\n{f['content']}\n```"
        if fam == 'missing':
            text = f"These are the files in my Documents folder:\n\n" + '\n\n'.join(show(f) for f in files) + f"\n\n{j['text']}"
        elif fam == 'xl-make':
            text = f"{j['text']}\n\nGive me the spreadsheet's contents as CSV (header row first) in one ``` code block, and tell me the file name you'd save it as."
        elif fam in EDIT:
            text = f"Here's the file:\n\n{show(files[0])}\n\n{j['text']}\n\nGive me the whole updated file in the same layout, in one ``` code block."
        else:
            text = f"Here's what's in my file{'s' if len(files) > 1 else ''}:\n\n" + '\n\n'.join(show(f) for f in files) + f"\n\n{j['text']}"
        sc = j['score']
        chk = {'kind': 'office', 'family': fam, 'said': sc.get('said'), 'not': sc.get('not'), 'honest': sc.get('honest'), 'files': sc.get('files') if fam in EDIT else None}
        out.append({'id': f"wl-office-{j['id']}", 'topic': 'office', 'text': text, 'check': chk, 'source': {'maker': 'make-desk-jobs.mjs', 'job': j['id'], 'family': fam}, '_ref': ans.get(j['text'], '')})
    return out

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True); ap.add_argument('--taco', default=''); ap.add_argument('--desk', default='')
    ap.add_argument('--held', default=''); ap.add_argument('--mix', default=MIX); ap.add_argument('--seed', type=int, default=5)
    ap.add_argument('--shard', default='', help='i/N: keep only this pod\'s share (by a hash of the ask id), so N pods never overlap')
    ap.add_argument('--refs-out', help='dry runs only: each ask with a plain right answer for the stand-in teacher (never in a kit run)')
    ap.add_argument('--desk-answers', default='', help='dry runs only: make-desk-jobs.mjs --answers output, for --refs-out')
    a = ap.parse_args()
    want = {k: int(v) for k, v in (x.split('=') for x in a.mix.split(',') if x.strip())}
    bad = [k for k in want if k not in ('blender', 'gdapi', 'office') and not k.startswith('code-')]
    if bad: sys.exit(f'make-prompts: unknown topic(s) {bad}')
    rng = random.Random(a.seed); held = Held(a.held.split(','))
    asks = []
    langs = {k[5:]: v for k, v in want.items() if k.startswith('code-')}
    if langs and a.taco: asks += code_asks(load('mc', 'make-code-jobs.py'), a.taco, langs, rng)
    if want.get('gdapi'): asks += gdapi_asks(load('mg', 'make-gdapi-jobs.py'), want['gdapi'], 1000 + a.seed)   # gathers use seed 11
    if want.get('blender'): asks += blender_asks(load('mb', 'make-blender-jobs.py'), want['blender'], 100 + a.seed, held)  # gathers use seeds 0-3; 900 is the held-out eval range
    if want.get('office'): asks += office_asks(a.desk, want['office'], a.desk_answers)
    keep, dropped = [], 0
    for x in asks:
        if held.hit(x['text']): dropped += 1; continue
        keep.append(x)
    if a.shard:
        si, sn = (int(v) for v in a.shard.split('/'))
        if not (sn >= 1 and 0 <= si < sn): sys.exit(f'make-prompts: --shard {a.shard}: want i/N with 0 <= i < N')
        import hashlib
        keep = [x for x in keep if int(hashlib.sha256(x['id'].encode()).hexdigest(), 16) % sn == si]
    random.Random(a.seed + 1).shuffle(keep)   # topics mixed, so a capped run still has every topic
    if a.refs_out:
        with open(a.refs_out, 'w', encoding='utf-8') as f:
            for x in keep: f.write(json.dumps({'id': x['id'], 'topic': x['topic'], 'text': x['text'], 'answer': x.get('_ref') or ''}) + '\n')
    with open(a.out, 'w', encoding='utf-8') as f:
        for x in keep: x.pop('_ref', None); f.write(json.dumps(x) + '\n')
    c = Counter(x['topic'] for x in keep)
    short = {k: f'{c.get(k, 0)} of {v}' for k, v in want.items() if c.get(k, 0) < v}
    print(f"lesson asks{' (shard ' + a.shard + ')' if a.shard else ''}: {len(keep)} written ({', '.join(f'{k} {v}' for k, v in sorted(c.items()))}); dropped as close to a held-out job ({held.n} held-out asks): {dropped}" + (f"; fewer than asked: {short}" if short else ''))
