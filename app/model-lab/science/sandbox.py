#!/usr/bin/env python3
"""Runs the run_code tool (tools.json) for lesson making and answer checks (7 Dec 2026).

run(language, code, tests='') -> (ok, text)   text follows tools.json "results".
Each run gets a fresh scratch folder that is deleted after, a time limit (60 s; Lean 300 s), and the whole process
group is killed on timeout, so nothing is left running (hygiene rule). On Linux with `unshare` and permission, the
program also gets no network; otherwise it says so once on stderr.

Lean needs a Lake project with Mathlib already built: set LEAN_PROJECT to its folder (the pod kit builds it once).
Node needs `node` on PATH. Python runs with the same interpreter as this file, so install the science libraries
(numpy scipy sympy pint rdkit biopython qutip) next to it.
"""
import os, re, shutil, signal, subprocess, sys, tempfile

LIMITS = {'python': 60, 'javascript': 60, 'lean': 300}
OUT_MAX, ERR_MAX = 4000, 2000
_warned = []


def _no_net():
    if sys.platform.startswith('linux') and shutil.which('unshare'):
        try:
            if subprocess.run(['unshare', '-rn', 'true'], capture_output=True, timeout=5).returncode == 0:
                return ['unshare', '-rn']
        except Exception:
            pass
    if not _warned:
        _warned.append(1)
        print('sandbox: no network block on this machine; programs can reach the internet', file=sys.stderr)
    return []


def _cmd(language, path):
    if language == 'python':
        return [sys.executable, '-I', path]
    if language == 'javascript':
        return ['node', path]
    if language == 'lean':
        proj = os.environ.get('LEAN_PROJECT')
        if not proj:
            raise RuntimeError('LEAN_PROJECT is not set')
        return ['lake', '--dir', proj, 'env', 'lean', path]
    raise ValueError(f'language {language!r} is not one run_code takes')


def run(language, code, tests='', limit=None, net=False):
    if not str(code or '').strip():
        return False, 'Error: there is no code to run.'
    ext = {'python': '.py', 'javascript': '.js', 'lean': '.lean'}.get(language)
    if not ext:
        return False, f"Error: {language} isn't a language I can run. Use python, javascript or lean."
    work = tempfile.mkdtemp(prefix='runcode-')
    try:
        path = os.path.join(work, 'main' + ext)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(code + ('\n\n' + tests if tests else '') + '\n')
        try:
            cmd = ([] if net else _no_net()) + _cmd(language, path)
        except RuntimeError as e:
            return False, f'Error: {e}'
        limit = limit or LIMITS[language]
        win = os.name == 'nt'
        p = subprocess.Popen(cmd, cwd=work, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8',
                             errors='replace', env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'},
                             **({'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP} if win else {'start_new_session': True}))
        try:
            out, err = p.communicate(timeout=limit)
        except subprocess.TimeoutExpired:
            try:
                if win:
                    subprocess.run(['taskkill', '/T', '/F', '/PID', str(p.pid)], capture_output=True)
                else:
                    os.killpg(p.pid, signal.SIGKILL)
            except Exception:
                p.kill()
            p.communicate()
            return False, f'Error: it ran past {limit} seconds and was stopped.'
        if language == 'lean':
            text = (out + err).replace(path, 'main.lean')
            if re.search(r"declaration uses 'sorry'", text):
                return False, ('Error: ' + "the proof uses sorry, so Lean doesn't accept it.\n" + text.strip())[:ERR_MAX + 7]
            if re.search(r'^\s*axiom\s', code + '\n' + tests, re.M):
                return False, "Error: it adds an axiom of its own, so Lean doesn't accept it."
            if p.returncode != 0 or re.search(r'\berror:', text):
                return False, 'Error: ' + (text[-ERR_MAX:].strip() or f'it stopped with exit code {p.returncode}.')
            return True, ('Lean accepts it.\n' + text.strip())[:OUT_MAX].strip()
        if p.returncode != 0:
            said = (err or out)[-ERR_MAX:].strip().replace(path, 'main' + ext)
            return False, 'Error: ' + (said or f'it stopped with exit code {p.returncode}.')
        return True, (out[-OUT_MAX:].rstrip() if out.strip() else '(It printed nothing.)')
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    lang = sys.argv[1] if len(sys.argv) > 1 else 'python'
    ok, text = run(lang, sys.stdin.read())
    print(text)
    sys.exit(0 if ok else 1)
