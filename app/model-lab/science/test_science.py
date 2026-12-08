#!/usr/bin/env python3
"""Self-test for the science kit. Never reads the real computer beyond running Python itself.
   python -I test_science.py        (libraries that are missing make their tests skip, never pass)"""
import importlib.util, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import checkers, sandbox, lean_count  # noqa: E402

has = lambda m: importlib.util.find_spec(m) is not None


def fake_run(ok, out=''):
    calls = []
    def run(lang, code, tests=''):
        calls.append((lang, code, tests)); return ok, out
    run.calls = calls
    return run


class Checks(unittest.TestCase):
    def test_exact(self):
        self.assertTrue(checkers.check({'kind': 'exact', 'value': 'B'}, 'Thinking...\n\nAnswer: **B**')[0])
        self.assertFalse(checkers.check({'kind': 'exact', 'value': 'B'}, 'Answer: C')[0])

    @unittest.skipUnless(has('pint'), 'pint')
    def test_number_units(self):
        a = {'kind': 'number', 'value': 9.81, 'rel': 0.01, 'unit': 'm/s^2'}
        self.assertTrue(checkers.check(a, 'So g is about\n\nAnswer: 9.8 m/s^2')[0])
        self.assertTrue(checkers.check(a, 'Answer: 981 cm/s^2')[0])
        self.assertFalse(checkers.check(a, 'Answer: 9.8 kg')[0])
        self.assertFalse(checkers.check(a, 'Answer: 12 m/s^2')[0])

    def test_number_plain(self):
        self.assertTrue(checkers.check({'kind': 'number', 'value': 6.02e23, 'rel': 0.01}, 'Answer: 6.02 x 10^23')[0])
        self.assertTrue(checkers.check({'kind': 'number', 'value': 42}, 'The total is 42.')[0])

    @unittest.skipUnless(has('sympy'), 'sympy')
    def test_expr(self):
        self.assertTrue(checkers.check({'kind': 'expr', 'value': '(x+1)**2'}, 'Answer: x^2 + 2x + 1')[0])
        self.assertTrue(checkers.check({'kind': 'expr', 'value': 'x**3/3', 'constant': True}, 'Answer: F(x) = x^3/3 + C')[0])
        self.assertFalse(checkers.check({'kind': 'expr', 'value': 'x**3/3'}, 'Answer: x^3/2')[0])

    @unittest.skipUnless(has('rdkit'), 'rdkit')
    def test_smiles(self):
        self.assertTrue(checkers.check({'kind': 'smiles', 'value': 'CCO'}, 'Ethanol: OCC')[0])
        self.assertFalse(checkers.check({'kind': 'smiles', 'value': 'CCO'}, 'Answer: COC')[0])

    def test_sequence(self):
        self.assertTrue(checkers.check({'kind': 'sequence', 'value': 'MKT'}, 'Protein: m-k-t')[0])

    def test_facts(self):
        a = {'kind': 'facts', 'all': ['GPTQ'], 'any': [['Q2_0', 'blocks of 64']], 'none': ['always better']}
        self.assertTrue(checkers.check(a, 'Use GPTQ rounding, and force Q2_0 for 640-wide rows.')[0])
        self.assertFalse(checkers.check(a, 'Use GPTQ.')[0])
        self.assertFalse(checkers.check(a, 'GPTQ with Q2_0 is always better.')[0])

    def test_code_uses_last_block(self):
        run = fake_run(True)
        ok, _ = checkers.check({'kind': 'code', 'language': 'python', 'tests': 'assert f(2)==4'},
                               '```python\nold\n```\nfixed:\n```python\ndef f(x): return x*x\n```', run)
        self.assertTrue(ok); self.assertEqual(run.calls[0][1].strip(), 'def f(x): return x*x')
        self.assertFalse(checkers.check({'kind': 'code', 'language': 'python'}, 'no code', run)[0])

    def test_lean_guards(self):
        a = {'kind': 'lean', 'statement': 'theorem t : 2 + 2 = 4'}
        self.assertTrue(checkers.check(a, '```lean\ntheorem t : 2 + 2 = 4 := by norm_num\n```', fake_run(True))[0])
        self.assertFalse(checkers.check(a, '```lean\ntheorem t : 2 + 2 = 4 := by sorry\n```', fake_run(True))[0])
        self.assertFalse(checkers.check(a, '```lean\ntheorem t : 1 = 1 := rfl\n```', fake_run(True))[0])
        self.assertFalse(checkers.check(a, '```lean\ntheorem t : 2 + 2 = 4 := by simp\n```', fake_run(False, 'error'))[0])

    def test_lean_same_statement_ignores_attributes(self):
        a = {'kind': 'lean', 'statement': '@[simp, grind =] private lemma t {n : ℕ} :\n    n + 0 = n'}
        self.assertTrue(checkers.check(a, '```lean\ntheorem t {n : ℕ} : n + 0 = n := by simp\n```', fake_run(True))[0])
        self.assertFalse(checkers.check(a, '```lean\ntheorem t {n : ℕ} : 0 + n = n := by simp\n```', fake_run(True))[0])

    def test_statement_end_pattern_match(self):
        spec = importlib.util.spec_from_file_location('lean_sample', os.path.join(HERE, 'lean_sample.py'))
        ls = importlib.util.module_from_spec(spec); spec.loader.exec_module(ls)
        body = 'theorem v : ∀ k : ℕ, f k = k\n  | 0 => by simp\n  | k + 1 => by simp [f]'
        self.assertEqual(body[:ls.statement_end(body)], 'theorem v : ∀ k : ℕ, f k = k')
        self.assertEqual(ls.statement_end('theorem t : 1 = 1 := rfl'), 18)

    def test_unknown_kind(self):
        self.assertFalse(checkers.check({'kind': 'vibes'}, 'x')[0])


class Sandbox(unittest.TestCase):
    def test_python_ok_and_error(self):
        self.assertEqual(sandbox.run('python', 'print(6*7)'), (True, '42'))
        self.assertEqual(sandbox.run('python', 'x = 1'), (True, '(It printed nothing.)'))
        self.assertEqual(sandbox.run('python', '  '), (False, 'Error: there is no code to run.'))
        ok, out = sandbox.run('python', 'raise ValueError("bad")')
        self.assertFalse(ok); self.assertTrue(out.startswith('Error:') and 'bad' in out)

    def test_tests_appended(self):
        self.assertFalse(sandbox.run('python', 'def f(x): return x+1', 'assert f(2)==4')[0])

    def test_timeout_kills(self):
        ok, out = sandbox.run('python', 'import time\nwhile True: time.sleep(1)', limit=2)
        self.assertEqual((ok, out), (False, 'Error: it ran past 2 seconds and was stopped.'))

    def test_bad_language(self):
        self.assertFalse(sandbox.run('cobol', 'x')[0])

    def test_lean_needs_project(self):
        old = os.environ.pop('LEAN_PROJECT', None)
        try:
            self.assertEqual(sandbox.run('lean', 'example : 1 = 1 := rfl'), (False, 'Error: LEAN_PROJECT is not set'))
        finally:
            if old is not None: os.environ['LEAN_PROJECT'] = old


class LeanCount(unittest.TestCase):
    LEAN = ('/-- doc -/\ntheorem short : 1 = 1 := rfl\n\ndef f : Nat := 1\n\nlemma long : True := by\n' + '  trivial\n' * 40 +
            '\ntheorem stated_only : True\n\ntheorem thm2_refuted : ¬ (1 = 2) := by\n  decide\n')

    def test_jobs(self):
        self.assertEqual([j[0] for j in lean_count.proof_jobs(self.LEAN, 25)], ['short', 'thm2_refuted'])

    def test_yaml(self):
        y = lean_count.yaml_fields('status:\n  scope: "complete"\n  axioms:\n    - propext\n    - Papers.mega\n  sorry_count: 0\n')
        self.assertEqual((y['scope'], y['sorry'], y['axioms']), ('complete', 0, ['propext', 'Papers.mega']))

    def test_scan_skips_refuted_and_axioms(self):
        import tempfile
        with tempfile.TemporaryDirectory() as root:
            for name, yaml, readme in [('a', 'scope: complete\naxioms:\n  - propext\nsorry_count: 0\n', '# A\n'),
                                       ('b', 'scope: complete\nsorry_count: 0\n', '# B\n## Refuted Key Results\n- Thm 2 is refuted by `Papers.x.thm2_refuted`.\n\n## Notes\n'),
                                       ('c', 'scope: complete\naxioms:\n  - Papers.mega\nsorry_count: 0\n', '# C\n')]:
                d = os.path.join(root, '2020', 'arxiv', name); os.makedirs(d)
                for fn, body in (('formalization.yaml', yaml), ('README.md', readme), ('Main.lean', self.LEAN)):
                    with open(os.path.join(d, fn), 'w') as f:
                        f.write(body)
            papers, jobs = lean_count.scan_repo(root, '2020', 25)
            st = {p[1].split(os.sep)[-1]: p[5] for p in papers}
            self.assertEqual(st, {'a': 'kept', 'b': 'kept-refuted', 'c': 'extra-axiom'})
            kinds = sorted((j[1].split(os.sep)[-1], j[3], j[5]) for j in jobs)
            self.assertEqual(kinds, [('a', 'short', 'prove'), ('a', 'thm2_refuted', 'prove'), ('b', 'short', 'prove'), ('b', 'thm2_refuted', 'disprove')])


if __name__ == '__main__':
    unittest.main(verbosity=1)
