# Runs solution.py on each case in tests/examples/ (NN.in -> NN.out) and checks what it prints.
#   python -m pytest -q tests        (add -v to see every case)
# Output is compared line by line, ignoring spaces at line ends and blank lines at the end. A case that runs longer than
# 20 seconds counts as a fail and is stopped (the owner set 20 s on Nov 30).
import pathlib, subprocess, sys, time
import pytest

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
CASES = sorted((HERE / 'examples').glob('*.in'))


def norm(t):
    return '\n'.join(l.rstrip() for l in t.replace('\r\n', '\n').split('\n')).rstrip('\n')


@pytest.mark.parametrize('case', CASES, ids=[f'case {int(p.stem)}' for p in CASES])
def test_example(case):
    want = case.with_suffix('.out').read_text()
    t0 = time.time()
    try:
        r = subprocess.run([sys.executable, str(ROOT / 'solution.py')], input=case.read_text(), capture_output=True, text=True, timeout=20, cwd=ROOT)
    except subprocess.TimeoutExpired:
        pytest.fail(f'case {int(case.stem)} took longer than 20 s')
    ms = int((time.time() - t0) * 1000)
    assert r.returncode == 0, f'case {int(case.stem)} ({ms} ms): it stopped with exit {r.returncode}: {r.stderr.strip()[-300:]}'
    assert norm(r.stdout) == norm(want), f'case {int(case.stem)} ({ms} ms): expected {norm(want)[:200]!r}, got {norm(r.stdout)[:200]!r}'
