"""read_swift.py: the reader of `swift test` output, XCTest and Swift Testing alike. pack_own.py puts it into each job's grade.py"""
import json, re, sys
LINES = [re.compile(x) for x in (r"Test Case '(?P<n>[^']+)' (?P<r>passed|failed|skipped)\b", r'^\W*Test (?P<n>"[^"]+"|[\w`]+(?:\([^)]*\))?)(?: with \d+ test cases?)? (?P<r>passed|failed|skipped)\b')]
def parse_test_log(log):
    out = {}
    for l in re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', log).splitlines():
        for x in LINES:
            for m in x.finditer(l):
                s = {'passed': 'PASSED', 'failed': 'FAILED', 'skipped': 'SKIPPED'}[m['r']]
                if out.get(m['n']) != 'FAILED': out[m['n']] = s   # a name that fails once has failed
    r = {}
    for n, s in out.items(): r.setdefault(s, []).append(n)
    return r
