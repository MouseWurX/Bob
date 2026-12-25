"""scan_thin.py LANG: which candidates have real tests and need nothing beyond the language itself (or list what they need)"""
import subprocess, os, re, json, shutil, sys
from concurrent.futures import ThreadPoolExecutor as TP
G = sys.argv[1]; W = f'OWN/{G}/'; D = W + 'look'; O = W + 'scan.jsonl'; os.makedirs(D, exist_ok=True); E = {**os.environ, 'GIT_TERMINAL_PROMPT': '0'}
g = lambda d, *x: subprocess.run(['git', '-C', d, *x], capture_output=True, text=True, errors='replace', timeout=60, env=E).stdout
STD = set('ArgTools Artifacts Base64 CRC32c Dates DelimitedFiles Distributed Downloads FileWatching Future InteractiveUtils LazyArtifacts LibCURL LibGit2 Libdl LinearAlgebra Logging Markdown Mmap NetworkOptions Pkg Printf Profile REPL Random SHA Serialization SharedArrays Sockets SparseArrays Statistics SuiteSparse TOML Tar Test UUIDs Unicode'.split())
def julia(d, f):
    if 'Project.toml' not in f or 'test/runtests.jl' not in f: return {}
    s = g(d, 'show', 'HEAD:Project.toml'); t = g(d, 'show', 'HEAD:test/Project.toml') if 'test/Project.toml' in f else ''
    sec = lambda s, n: re.findall(r'^\s*"?(\w+)"?\s*=', (re.search(rf'^\[{n}\]\n(.*?)(?=^\[|\Z)', s, re.M | re.S) or ['', ''])[1], re.M); T = [y for x in re.findall(r'^\s*test\s*=\s*\[(.*?)\]', s, re.M | re.S) for y in re.findall(r'"(\w+)"', x)]
    n = sorted((set(sec(s, 'deps')) | set(sec(t, 'deps')) | set(T)) - STD - set(re.findall(r'^name\s*=\s*"(\w+)"', s, re.M))); r = g(d, 'grep', '-c', '@test', 'HEAD', '--', 'test'); return {'tests': sum(int(x.rsplit(':', 1)[1]) for x in r.split()), 'need': n}
def swift(d, f):
    if 'Package.swift' not in f: return {}
    s = g(d, 'show', 'HEAD:Package.swift'); r = g(d, 'grep', '-cE', r'func test[A-Z_0-9]|@Test', 'HEAD', '--', 'Tests'); a = g(d, 'grep', '-lE', r'^import (UIKit|AppKit|SwiftUI|Combine|CoreGraphics|CoreData|Security|os|Darwin|WebKit|AVFoundation|QuartzCore|Metal|ObjectiveC|CryptoKit|CoreLocation|Cocoa)$', 'HEAD', '--', '*.swift')
    return {'tests': sum(int(x.rsplit(':', 1)[1]) for x in r.splitlines()), 'need': sorted(set(re.findall(r'\.package\([^)]*?(?:url:\s*")([^"]+)', s)) - set(x for x in re.findall(r'"([^"]+)"', s) if re.search('docc', x))), 'apple': len(a.split()), 'tools': (re.findall(r'swift-tools-version: ?([\d.]+)', s) or [''])[0]}
def elixir(d, f):
    if 'mix.exs' not in f: return {}
    s = g(d, 'show', 'HEAD:mix.exs'); r = g(d, 'grep', '-cE', r'^\s*(test|property) "', 'HEAD', '--', 'test'); n = []
    for m in re.finditer(r'\{:(\w+),([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}', s):
        x = m[2]; o = re.search(r'only:\s*(\[[^\]]*\]|:\w+)', x)
        if not re.search(r'["~]|git|github|path|hex', x) or o and 'test' not in o[1]: continue
        n.append(m[1])
    return {'tests': sum(int(x.rsplit(':', 1)[1]) for x in r.splitlines()), 'need': sorted(set(n))}
def ocaml(d, f):
    if 'dune-project' not in f: return {}
    k = [x for x in f if x.endswith('.opam')]; s = '\n'.join(g(d, 'show', 'HEAD:' + x) for x in k[:6]) + g(d, 'show', 'HEAD:dune-project'); own = {x.split('/')[-1][:-5] for x in k}; t = [x for x in f if re.search(r'(^|/)tests?/.*\.(ml|t)$', x)]
    n = {y for x in re.findall(r'^depends:\s*\[(.*?)^\]', s, re.M | re.S) for y in re.findall(r'^\s*"([\w-]+)"', x, re.M)} | {y for x in re.findall(r'\(depends(.*?)\n \(|\(depends(.*)', s, re.S) for z in x for y in re.findall(r'^\s+\(?([a-z][\w-]+)', z, re.M)}
    return {'tests': len(t), 'need': sorted(n - own - {'ocaml', 'dune', 'odoc', 'and', 'or', 'with-test', 'with-doc'})}
def clojure(d, f):
    p = next((x for x in ('project.clj', 'deps.edn') if x in f), '')
    if not p: return {}
    s = g(d, 'show', 'HEAD:' + p); r = g(d, 'grep', '-cE', r'\(deftest', 'HEAD'); return {'tests': sum(int(x.rsplit(':', 1)[1]) for x in r.splitlines()), 'by': p, 'need': sorted(set(re.findall(r'[\[\s{(]([a-z][\w.-]+(?:/[\w.-]+)?)\s+(?:"\d|\{:mvn)', s)))}
def look(r):
    d = D + '/' + r.replace('/', '__')
    try:
        if subprocess.run(['git', 'clone', '-q', '--depth', '1', '--no-checkout', 'https://github.com/' + r, d], capture_output=True, timeout=60, env=E).returncode: return {'repo': r, 'why': 'no clone'}
        return {'repo': r, 'tests': 0, **globals()[G](d, g(d, 'ls-tree', '-r', '--name-only', 'HEAD').splitlines())}
    except Exception as e: return {'repo': r, 'why': str(e)[:80]}
    finally: shutil.rmtree(d, ignore_errors=True)
done = {json.loads(l)['repo'] for l in open(O)} if os.path.exists(O) else set()
L = [l.split('\t') for l in open(W + 'cand.tsv')]; L = sorted([x for x in L if x[0] not in done and int(x[3]) < 40000], key=lambda x: -int(x[2]))
with TP(5) as ex, open(O, 'a') as o:
    for x in ex.map(look, [x[0] for x in L]): o.write(json.dumps(x) + '\n'); o.flush()
