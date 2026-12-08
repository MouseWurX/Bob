#!/usr/bin/env python3
"""Pick a held-out Lean test from formal-papers repos on disk, to see how a brain does (7 Dec 2026).

  python -I lean_sample.py --local DIR [DIR ...] --out sample.jsonl [--per 20] [--disprove 10] [--seed 7]

Only Lean files that import nothing but Mathlib are used, so the checker needs only Mathlib (no
PaperLib build). Buckets by the reference proof's length: easy <= 5 lines, medium 6-15, hard 16-25, plus "disprove"
(refutation theorems named in a paper's Refuted section). At most 2 problems per paper.
Every problem picked here is a held-out test: lesson makers must skip any id in the sample (heldout file).
Each line: id, bucket, period, paper, name, statement, prefix (the file up to the theorem), ref_lines.
The reference proof is not written out, so it can't leak into a prompt.
"""
import argparse, hashlib, json, os, random, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lean_count import DECL, REFUTED, NAME, STD_AXIOMS, read, yaml_fields  # noqa: E402


def bucket(n, disprove):
    if disprove: return 'disprove' if n <= 80 else None
    return 'easy' if n <= 5 else 'medium' if n <= 15 else 'hard' if n <= 25 else None


def problems_in(text, refuters):
    marks = list(DECL.finditer(text))
    out = []
    for i, m in enumerate(marks):
        if m.group(1) not in ('theorem', 'lemma'):
            continue
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        body = re.sub(r'/--(?:(?!-/)[\s\S])*-/\s*$', '', text[m.start():end]).rstrip()
        k = statement_end(body)
        if k < 0:
            continue
        name = m.group(2).split('.')[-1]
        b = bucket(body.count('\n') + 1, name in refuters)
        if b:
            out.append({'name': m.group(2), 'bucket': b, 'statement': body[:k].rstrip(), 'prefix': text[:m.start()],
                        'ref_lines': body.count('\n') + 1})
    return out


def statement_end(body):
    """Where a theorem's statement ends: its first ':=' or, for a theorem proved by pattern matching, its first
    '| ...' arm (Lean trial, 8 Dec: 5 of 70 statements held their proof's arms)."""
    k = body.find(':=')
    arm = re.search(r'\n\s*\|', body)
    if arm and (k < 0 or arm.start() < k):
        return arm.start()
    return k


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--local', nargs='+', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--per', type=int, default=20); ap.add_argument('--disprove', type=int, default=10)
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--max-prefix', type=int, default=30000, help='skip problems whose file before the theorem is longer (characters), so the prompt fits a 16 GB card')
    a = ap.parse_args(argv)
    pool = {'easy': [], 'medium': [], 'hard': [], 'disprove': []}
    for root in a.local:
        period = os.path.basename(root.rstrip('/')).replace('formal-papers-', '')
        for d, dirs, files in os.walk(root):
            dirs[:] = [x for x in dirs if x not in ('.git', '.lake', '.github', '.source')]
            if 'formalization.yaml' not in files:
                continue
            y = yaml_fields(read(os.path.join(d, 'formalization.yaml')))
            if [x for x in y['axioms'] if x not in STD_AXIOMS] or (y['sorry'] or 0) > 0 or (y['scope'] and y['scope'] != 'complete'):
                continue
            leans = [os.path.join(dd, f) for dd, _, ff in os.walk(d) if '.lake' not in dd and '.source' not in dd for f in ff if f.endswith('.lean')]
            ref = REFUTED.search(read(os.path.join(d, 'README.md')))
            refuters = {n for n in NAME.findall(ref.group(1)) if re.search(r'refut|false|counter|not_|fails', n, re.I)} if ref else set()
            paper = os.path.relpath(d, root)
            for lf in leans:
              text = read(lf)
              imports = re.findall(r'^(?:public\s+|private\s+)?(?:meta\s+)?import\s+(?:all\s+)?(\S+)', text, re.M)
              if not imports or any(not i.startswith('Mathlib') for i in imports):
                continue
              for p in problems_in(text, refuters):
                if len(p['prefix']) > a.max_prefix:
                    continue
                p.update(period=period, paper=paper, id=hashlib.sha256(f'formal-papers:{period}/{paper}:{p["name"]}'.encode()).hexdigest()[:16])
                pool[p['bucket']].append(p)
    rnd = random.Random(a.seed)
    picked, per_paper = [], {}
    for b, want in (('easy', a.per), ('medium', a.per), ('hard', a.per), ('disprove', a.disprove)):
        rnd.shuffle(pool[b]); n = 0
        for p in pool[b]:
            key = (p['period'], p['paper'])
            if n >= want or per_paper.get(key, 0) >= 2:
                continue
            per_paper[key] = per_paper.get(key, 0) + 1; picked.append(p); n += 1
        print(f'{b}: {n} picked of {len(pool[b])}', file=sys.stderr)
    with open(a.out, 'w', encoding='utf-8') as f:
        for p in picked:
            f.write(json.dumps(p, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    main()
