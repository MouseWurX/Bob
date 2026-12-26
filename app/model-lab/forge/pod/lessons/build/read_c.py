"""read_c.py: the reader of C and C++ test output (ctest, GoogleTest, Catch-free TAP, automake, "name ... ok"). pack_own.py puts it into each job's grade.py"""
import json, re, sys
LINES = [re.compile(x) for x in (r'^\s*\d+/\d+ Test\s+#\d+: (?P<n>.+?) \.*\s*(?P<r>Passed|\*\*\*\w[\w ]*|Failed|Not Run)', r'^\[\s*(?P<r>OK|FAILED|SKIPPED)\s*\] (?P<n>[\w/]+\.[\w/]+)', r'^\s*(?P<r>ok|not ok) \d* ?-? ?(?P<n>\S.*)$', r'^(?P<r>PASS|FAIL|SKIP|XFAIL|ERROR): (?P<n>\S.*)$', r'^\s*(?P<n>[\w][\w ./:<>()-]*?)\s*(?:\.{2,}|:)\s*\[?(?P<r>ok|OK|passed|PASSED|PASS|pass|failed|FAILED|FAIL|fail)\]?\s*$')]
COUNT = re.compile(r'\b(?:tests?|checks?|assert(?:ion)?s?|cases?)? ?(?:failed|failures?|fails?)\s*[:=]\s*(\d+)\b|\b(\d+) (?:tests? |checks? |assertions? |cases? )?(?:failed|failures?)\b', re.I)   # for programs that count their failures but still end with 0
def parse_test_log(log):
    out = {}
    for l in re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', log).splitlines():
        for x in LINES:
            if m := x.match(l):
                n = re.sub(r'\s*\(?\d+(\.\d+)? ?m?s(ec)?\)?$', '', m['n']).strip(); r = m['r'].lower(); s = 'SKIPPED' if re.search('skip|not run|xfail', r) or '# SKIP' in l else 'PASSED' if r in ('ok', 'pass', 'passed') else 'FAILED'
                if out.get(n) != 'FAILED': out[n] = s   # a name that fails once has failed
                break
    if len(out) < 3 and (c := [int(a or b) for l in log.splitlines() if len(l) < 200 for a, b in COUNT.findall(l)]): out['the failures it counts'] = 'FAILED' if any(c) else 'PASSED'
    r = {}
    for n, s in out.items(): r.setdefault(s, []).append(n)
    return r
