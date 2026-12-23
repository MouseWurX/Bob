#!/usr/bin/env python3
"""run.py OUT [--first 200] [--hours 6] [--at-once 48] [--door http://127.0.0.1:8099]: writes the lookup lessons through keydoor.py, on this computer.
No pod and nothing to install: the questions run no code, so Python 3.10 or newer is enough, on Windows, Mac or Linux. Run it again with the same OUT to carry on; finished answers are kept.
It ends by itself before the double-price hours, at the door's spending cap, or when every question is done, and prints the report. The last line says LOOKUP LESSONS DONE or FAILED."""
import argparse, json, os, subprocess, sys, time, types, urllib.request
H = os.path.dirname(os.path.abspath(__file__)); K = os.path.dirname(H) if os.path.basename(H) == 'looks' else H
if len(sys.argv) > 1 and sys.argv[1] == '--child':   # the shared writer, without the two modules only other kinds of question need
    for m in ('resource', 'numpy'):
        try: __import__(m)
        except ImportError: sys.modules[m] = types.ModuleType(m); m == 'numpy' and setattr(sys.modules[m], 'float32', float)
    import runpy; sys.argv = sys.argv[2:]; sys.path.insert(0, K); runpy.run_path(sys.argv[0], run_name='__main__'); sys.exit()
A = argparse.ArgumentParser(description=__doc__); A.add_argument('out'); A.add_argument('--first', type=int, default=0, help='only the first N questions, a mixed sample; run again without it for the rest'); A.add_argument('--hours', type=float, default=6); A.add_argument('--at-once', type=int, default=48); A.add_argument('--door', default='http://127.0.0.1:8099'); A.add_argument('--data', default=os.path.join(K, 'data')); a = A.parse_args()
sys.stdout.reconfigure(encoding='utf-8', errors='replace'); os.makedirs(a.out, exist_ok=True); env = {**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'}
def fail(w): print('LOOKUP LESSONS FAILED', w); sys.exit(1)
if subprocess.run([sys.executable, os.path.join(H, 'test_looks.py'), a.data], env=env).returncode: fail('the checker or the questions are wrong on this computer; nothing was paid')
try:
    with urllib.request.urlopen(a.door + '/limits', timeout=20) as r: d = json.load(r)
except (OSError, ValueError) as e: fail(f'no answer from keydoor.py at {a.door} ({e})')
if a.first:   # the file is already in a mixed order, so its first lines are a fair sample
    src = open(os.path.join(a.data, 'lookup.jsonl'), encoding='utf-8').read().split('\n')[:a.first]; a.data = os.path.join(a.out, 'first'); os.makedirs(a.data, exist_ok=True)
    with open(os.path.join(a.data, 'lookup.jsonl'), 'w', encoding='utf-8', newline='\n') as f: f.write('\n'.join(src).rstrip('\n') + '\n')
print('door:', d); peak = d.get('peak_in_s'); stop = time.time() + a.hours * 3600
if peak is not None:
    if peak <= 900: fail('it is double-price time or within 15 minutes of it: start again after it')
    stop = min(stop, time.time() + peak - 600)
t0 = time.time(); rc = subprocess.run([sys.executable, '-W', 'ignore', os.path.abspath(__file__), '--child', os.path.join(K, 'write.py'), a.data, a.out, '--url', a.door, '--door', '--writer', 'DeepSeek-V4.1-Flash-1214 (API, deepseek-flash)', '--stop-at', str(stop), '--clients', str(a.at_once), '--seed', '71', '--no-lean'], env=env).returncode
if not os.path.exists(a.out + '/answers.jsonl'): fail('no answers')
if subprocess.run([sys.executable, os.path.join(K, 'sum.py'), a.out, str(time.time() - t0), '0'], env=env).returncode or rc: fail('the writer or the report stopped early; what it finished is saved')
print('LOOKUP LESSONS DONE')
