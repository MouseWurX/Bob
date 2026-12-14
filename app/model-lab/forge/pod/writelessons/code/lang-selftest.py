# Pod self-test for the Rust, Godot, Python and Java job runners (run before any brain; the pod stops if one fails). A tiny puzzle
# (add two numbers) as each language's project, checked four ways: a right answer passes, a wrong one fails, one that
# doesn't compile or load fails, and an endless loop fails and is stopped (Rust: at 20 s by tests/examples.rs; Godot: by
# the check's own time limit; Python: at 20 s by tests/test_examples.py). Nothing here is training data.
#   LAB_GODOT=... LAB_PYTHON=... python3 lang-selftest.py rust godot python
import importlib.util, os, shutil, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('mcj', os.path.join(HERE, 'make-code-jobs.py')); mcj = importlib.util.module_from_spec(spec); spec.loader.exec_module(mcj)
CASES = [{'input': '1 2\n', 'output': '3'}, {'input': '40 2\n', 'output': '42'}]
ROW = {'question': 'Read two integers and print their sum.'}
SOL = {
    'rust': {'right': 'use std::io::{self, Read};\nfn main() {\n    let mut s = String::new();\n    io::stdin().read_to_string(&mut s).unwrap();\n    let v: Vec<i64> = s.split_whitespace().map(|x| x.parse().unwrap()).collect();\n    println!("{}", v[0] + v[1]);\n}\n',
             'wrong': 'use std::io::{self, Read};\nfn main() {\n    let mut s = String::new();\n    io::stdin().read_to_string(&mut s).unwrap();\n    println!("3");\n}\n',
             'broken': 'fn main() {\n    let x: i64 = "a";\n}\n',
             'endless': 'fn main() {\n    let mut i: u64 = 0;\n    loop { i = i.wrapping_add(1); if i == u64::MAX { println!("{}", i); } }\n}\n'},
    'godot': {'right': 'extends RefCounted\n\nfunc solve(input: String) -> String:\n\tvar p := input.strip_edges().split(" ")\n\treturn str(int(p[0]) + int(p[1]))\n',
              'wrong': 'extends RefCounted\n\nfunc solve(input: String) -> String:\n\treturn "3"\n',
              'broken': 'extends RefCounted\n\nfunc solve(input: String) -> String\n\treturn "3"\n',
              'endless': 'extends RefCounted\n\nfunc solve(input: String) -> String:\n\tvar i := 0\n\twhile true:\n\t\ti += 1\n\treturn ""\n'},
    'java': {'right': 'import java.util.*;\npublic class Main {\n    public static void main(String[] a) {\n        Scanner s = new Scanner(System.in);\n        long x = s.nextLong(), y = s.nextLong();\n        System.out.println(x + y);\n    }\n}\n',
             'wrong': 'public class Main {\n    public static void main(String[] a) {\n        System.out.println(3);\n    }\n}\n',
             'broken': 'public class Main {\n    public static void main(String[] a) {\n        int x = "a";\n    }\n}\n',
             'endless': 'public class Main {\n    public static void main(String[] a) {\n        long i = 0;\n        while (true) { i++; if (i == Long.MIN_VALUE) System.out.println(i); }\n    }\n}\n'},
    'python': {'right': 'import sys\na, b = map(int, sys.stdin.read().split())\nprint(a + b)\n',
               'wrong': 'print(3)\n',
               'broken': 'def main(:\n    print(3)\n',
               'endless': 'while True:\n    pass\n'},
}
TARGET = {'rust': 'src/main.rs', 'godot': 'solution.gd', 'python': 'solution.py', 'java': 'Main.java'}

def run(lang, files, limit):
    d = tempfile.mkdtemp(prefix=f'selftest-{lang}-')
    try:
        for f in files:
            p = os.path.join(d, *f['path'].split('/')); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(f['content'])
        cmd = (['cargo', '--offline', 'test', '--release', '--quiet', '--', '--nocapture'] if lang == 'rust'
               else [os.environ.get('LAB_PYTHON', 'python3'), '-m', 'pytest', '-q', '-p', 'no:cacheprovider', 'tests'] if lang == 'python'
               else [os.environ.get('LAB_JAVA', 'java'), 'test/RunExamples.java'] if lang == 'java'
               else [os.environ.get('LAB_GODOT', 'godot'), '--headless', '--path', d, '--script', 'res://test/run.gd'])
        t0 = time.time()
        env = {k: v for k, v in os.environ.items() if k not in ('JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS')}
        try: r = subprocess.run(cmd, cwd=d, capture_output=True, text=True, timeout=limit, env=env); code, out = r.returncode, r.stdout + r.stderr
        except subprocess.TimeoutExpired: code, out = None, 'stopped by the time limit'
        return code, out, time.time() - t0
    finally: shutil.rmtree(d, ignore_errors=True)

bad = 0
for lang in sys.argv[1:]:
    name, d, files, overlay = mcj.project(1, ROW, CASES, lang)
    full = [f for f in files if f['path'] not in {o['path'] for o in overlay}] + overlay
    for kind, sol in SOL[lang].items():
        fs = [f for f in full if f['path'] != TARGET[lang]] + [{'path': TARGET[lang], 'content': sol}]
        code, out, secs = run(lang, fs, 600 if lang == 'rust' else 120 if lang in ('python', 'java') else 30)
        want_pass = kind == 'right'
        ok = (code == 0) if want_pass else (code != 0)
        if kind == 'endless' and lang in ('rust', 'python', 'java'): ok = ok and 'took longer than 20 s' in out
        bad += not ok
        print(f"{'PASS' if ok else 'FAIL'} {lang} {kind}: exit {code} in {secs:.0f} s" + ('' if ok else f"\n{out[-600:]}"))
print(f'{"every runner check passed" if not bad else f"{bad} runner check(s) failed"}')
sys.exit(1 if bad else 0)
