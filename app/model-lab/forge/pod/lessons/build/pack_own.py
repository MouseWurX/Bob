#!/usr/bin/env python3
"""pack_own.py REBENCH_LIB LIST.tsv CLONES BASE.json OUT.jsonl TASKS: prover jobs for projects that have no image of their own. Many projects share one base image, and each brings only its
repository, as a git bundle. LIST: repo, licence, test command, and if its packages were fetched before, the folder with work.tgz (made files, from the
project's folder) and cache.tgz (the package folder, from the folder BASE.json calls cache). BASE.json: language, image (own/NAME@sha256:...), parser (the reader of the test names) or reader (a file of our own beside this one)."""
import argparse, json, os, re, runpy, shutil, subprocess, sys
A = argparse.ArgumentParser(); [A.add_argument(x) for x in ('lib', 'list', 'clones', 'base', 'out', 'tasks')]; a = A.parse_args(); sys.path.insert(0, a.lib)
from harbor_tasks.task_files import grader_source
import ast
H = open(os.path.dirname(os.path.abspath(__file__)) + '/pack_hist.py').read(); keep = [n for n in ast.parse(H).body if isinstance(n, (ast.Assign, ast.FunctionDef)) and ({getattr(t, 'id', '') for t in getattr(n, 'targets', [])} | {getattr(n, 'name', '')}) & {'SRC', 'T', 'MAIN', 'sh'}]
exec(compile(ast.Module(keep, []), 'pack_hist.py', 'exec'))   # the same file kinds, test folders and test script as the other jobs
B = json.load(open(a.base)); G = open(os.path.dirname(os.path.abspath(__file__)) + '/' + B['reader']).read() + '\n' if B.get('reader') else grader_source(B['parser']); G = G[:G.index('def main():') if 'def main():' in G else len(G)] + MAIN.lstrip() + '\n\nif __name__ == "__main__":\n    main()\n'; out = []; os.makedirs(a.tasks, exist_ok=True)
for l in open(a.list, encoding='utf-8'):
    repo, licence, cmd, *deps = l.rstrip('\n').split('\t'); n = repo.replace('/', '__'); c = f'{a.clones}/{n}'; git = lambda *x: subprocess.run(['git', '-C', c, *x], capture_output=True, text=True, errors='replace', check=True).stdout.strip()
    sha, date = git('log', '-1', '--format=%H %cs').split(); key = f'plant-{n.lower()}-own'; d = f'{a.tasks}/{key}'; shutil.rmtree(d, ignore_errors=True); [os.makedirs(f'{d}/{x}') for x in ('environment', 'tests', 'solution')]
    git('bundle', 'create', '-q', os.path.abspath(d) + '/environment/repo.bundle', 'HEAD'); w = lambda p, t: open(f'{d}/{p}', 'w', encoding='utf-8').write(t); at = '/work/' + repo.split('/')[1]
    w('environment/Dockerfile', f"FROM {B['image']}\nCOPY repo.bundle /tmp/repo.bundle\nRUN git clone -q /tmp/repo.bundle {at} && rm /tmp/repo.bundle && git -C {at} checkout -q -B main {sha} && git -C {at} remote remove origin\n" + (f"COPY work.tgz /tmp/work.tgz\nRUN tar xzf /tmp/work.tgz -C {at} && rm /tmp/work.tgz\nCOPY cache.tgz /tmp/cache.tgz\nRUN mkdir -p {B['cache']} && tar xzf /tmp/cache.tgz -C {B['cache']} && rm /tmp/cache.tgz\n" if deps else '') + f"WORKDIR {at}\n"); [shutil.copy(f'{deps[0]}/{x}', f'{d}/environment/{x}') for x in ('work.tgz', 'cache.tgz') if deps]; w('tests/test.sh', sh(cmd)); w('tests/grade.py', G); w('tests/config.json', '{}')
    out.append({'id': 'bug-' + key, 'key': key, 'type': 'bug', 'plant': 1, 'own': 1, 'level': B['language'], 'repo': repo, 'cwd': '', 'issue': '', 'date': date, 'source_re': SRC[B['language']], 'test_re': T.pattern, 'test_files': [], 'test_cmd': cmd, 'target': [], 'keep': [], 'image': f"{B['image']}#{n.lower()}", 'source': f'github.com/{repo} at {sha} with one PLANTED mistake', 'licence': licence, 'check': {'type': 'tests'}, 'sisters': 1})
open(a.out, 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in out)); print(len(out), 'projects')
