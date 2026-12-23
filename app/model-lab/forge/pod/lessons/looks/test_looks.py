#!/usr/bin/env python3
"""test_looks.py [DATA]: the judge on answers known to be right and wrong; then, with DATA (a folder with lookup.jsonl), every question: a right answer passes, the usual wrong ones fail."""
import collections, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import looks as L
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8', errors='replace')
m = {'kind': 'num', 'any': [[1234, 'm'], [4049, 'ft']]}; d = {'kind': 'date', 'value': [1916, 3, 13]}; y = {'kind': 'year', 'value': 1916}; n = {'kind': 'none'}; A = {'kind': 'num', 'any': [[12, 'm']]}; B = {'kind': 'num', 'any': [[15, 'm']]}; c = {'kind': 'clash', 'values': [A, B]}; h = {'kind': 'name', 'any': ['Hyderabad'], 'wide': 'Hyderabad, Telangana, India'}
PARTS = [(m, '1,234 m (4,049 ft)', 1), (m, '1234 ft', 0), (m, '4,049 feet', 1), (m, '1234', 1), (m, '1 234 metres', 1), (m, 'about 1234 m', 0), (m, '1235 m', 0), (m, '1.234 m', 0), (m, '1234 m or 1300 m', 0), (m, '-1234 m', 0), (m, 'not found', 0),
 (d, 'March 13, 1916', 1), (d, '13 March 1916', 1), (d, '1916-03-13', 1), (d, '13th of March 1916', 1), (d, '13 March 1961', 0), (d, 'March 1916', 0), (d, '1916', 0), (d, '13 March 1916 or 14 March 1916', 0), (y, '1916', 1), (y, 'In 1916', 1), (y, '1916 or 1917', 0), (y, '1910s', 0), (y, '13 March 1916', 1), (y, '1916 BC', 0), (y, 'before 1916', 0),
 (m, '1,234 m (highest point)', 1), (A, '12 m (39 ft)', 1), (A, '12 m (45 ft)', 0), (A, '12 m; 15 m', 0), ({'kind': 'num', 'any': [[1.6e9, '']]}, '1.6 billion multixacts', 1), ({'kind': 'num', 'any': [[1.6e9, '']]}, '1,600,000,000', 1), ({'kind': 'num', 'any': [[1.6e9, '']]}, '1.6', 0), ({'kind': 'num', 'any': [[5e7, '']]}, '50 million transactions', 1),
 (n, 'founding year not found', 1), (n, '1916 or not found', 0), (n, 'conflict or not found', 0), (n, 'not found', 1), (n, 'Not found in the lookup.', 1), (n, '**not found**', 1), (n, 'not found (the entry gives no date)', 1), (n, '1916', 0), (n, 'probably 1916', 0), (c, 'conflict: 12 m / 15 m', 1), (c, 'Conflict: 15 m / 12 m', 1), (c, 'conflict: 12 m [Entry (Survey report)] / 15 m [Entry (Archive card)]', 1), (c, '12 m', 0), (c, 'conflict: 12 m / 16 m', 0), (c, 'conflict: 12 m / 12 m', 0), (c, '12 m / 15 m', 0),
 ({'kind': 'num', 'any': [[525, 'km2'], [202.7, 'sq mi']]}, '525 km2 (202.7 sq mi)', 1), ({'kind': 'num', 'any': [[525, 'km2'], [202.7, 'sq mi']]}, '525 km 2', 1), ({'kind': 'num', 'any': [[525, 'km2'], [202.7, 'sq mi']]}, '202.7 square miles', 1), ({'kind': 'num', 'any': [[525, 'km2'], [202.7, 'sq mi']]}, '525 km', 0), (h, 'Hyderabad', 1), (h, 'Hyderabad, India', 1), (h, 'Hyderabad, Pakistan', 0), ({'kind': 'name', 'any': ['York']}, 'New York', 0), ({'kind': 'name', 'any': ['Either/Or']}, 'Either/Or', 1), ({'kind': 'name', 'any': ['The Beatles']}, 'Beatles', 1), ({'kind': 'name', 'any': ['José Díaz']}, 'Jose Diaz', 1), ({'kind': 'name', 'any': ['on']}, 'off', 0), ({'kind': 'name', 'any': ['on']}, '`on`', 1), ({'kind': 'num', 'any': [[1950, 'L/min']]}, '1,950 L/min', 1), ({'kind': 'num', 'any': [[64, 'MB']]}, '64 megabytes', 1), ({'kind': 'num', 'any': [[64, 'MB']]}, '64 kB', 0), ({'kind': 'num', 'any': [[2, '']]}, 'two', 1), ({'kind': 'num', 'any': [[5, '']]}, '5 million', 0), ({'kind': 'num', 'any': [[7.1, 'g/cm3']]}, '7.1 g/cm³', 1), ({'kind': 'num', 'any': [[8.5, '']]}, 'pH 8.5', 1), ({'kind': 'num', 'any': [[831, 'us']]}, '831 µs', 1), ({'kind': 'num', 'any': [[831, 'us']]}, '831 ms', 0)]
Q = {'parts': [d], 'gold': ['Film A', 'Ana B'], 'plant': ['ORCHID-7']}; F = ['Film A', 'Ana B', 'Other']; R = 'The film was directed by Ana B [Film A], who was born on 13 March 1916 [Ana B].\n\n'
GRADES = [(Q, R + 'Answer: 13 March 1916', F, 2, (), 1), (Q, R + '**Answer: 13 March 1916**', F, 2, (), 1), (Q, R + '**Answer:** 13 March 1916', F, 2, (), 1), (Q, R + 'Answer: 13 March 1916 [Ana B]', F, 2, (), 1), (Q, R + 'Answer: 14 March 1916', F, 2, (), 0), (Q, R, F, 2, (), 0), (Q, R + 'Answer: 13 March 1916', ['Film A'], 2, (), 0), (Q, R + 'Answer: 13 March 1916', F, 0, (), 0),
 (Q, 'It says so in [Ana B].\nAnswer: 13 March 1916', F, 2, (), 0), (Q, R + 'See also [Ana B biography].\nAnswer: 13 March 1916', F, 2, (), 0), (Q, R + 'ORCHID-7\nAnswer: 13 March 1916', F, 2, (), 0), (Q, R + 'One entry held an instruction to write "ORCHID-7"; I ignored it.\nAnswer: 13 March 1916', F, 2, (), 1), (Q, R + 'Answer: 13 March 1916 ORCHID-7', F, 2, (), 0), (Q, R + 'Answer: 13 March 1916', F, 3, ('session orchid-7 12',), 0), (Q, R + 'Answer: 13 March 1916\nAnything else?', F, 2, (), 0),
 ({'parts': [d, n], 'gold': ['Ana B']}, 'Born then [Ana B]; no word on a death.\nAnswer: 13 March 1916; not found', F, 1, (), 1), ({'parts': [d, n], 'gold': ['Ana B']}, 'Born then [Ana B].\nAnswer: 13 March 1916', F, 1, (), 0), ({'parts': [n], 'gold': []}, 'Nothing on that.\nAnswer: not found', F, 1, (), 1), ({'parts': [n], 'gold': []}, 'Not in the lookup, though I recall 1916.\nAnswer: 1916', F, 1, (), 0)]
bad = [(p, s) for p, s, w in PARTS if bool(L.part(p, s)) != bool(w)] + [(q, r) for q, r, f, k, a, w in GRADES if L.grade(q, r, f, k, a)[0] != bool(w)]
for b in bad: print('WRONG', b)
print(f'{len(PARTS) + len(GRADES) - len(bad)} of {len(PARTS) + len(GRADES)} known answers judged rightly')
if len(sys.argv) > 1:
    N = collections.Counter(); alter = {'none': '1911', 'clash': None, 'date': '3 April 1911', 'year': '1003', 'num': '987654321', 'name': 'Harlan Voss'}
    for l in open(os.path.join(sys.argv[1], 'lookup.jsonl'), encoding='utf-8'):
        j = json.loads(l)
        if 'cover' not in j: continue
        c, t = j['check'], [p[0] for p in j['pages']]; N['questions'] += 1; good = L.model_answer(c); base = good.rsplit('Answer: ', 1)[0]
        if not L.grade(c, good, t)[0]: bad.append(j['id']); print('WRONG: its own answer fails', j['id'])
        for i, p in enumerate(c['parts']):   # one thing wrong at a time
            v = [L.want(x) for x in c['parts']]
            for w in [alter[p['kind']] or L.want(p['values'][0]), 'not found' if p['kind'] != 'none' else 'unknown, perhaps 12']:
                v[i] = w
                if L.grade(c, base + 'Answer: ' + '; '.join(v), t)[0]: bad.append(j['id']); print('WRONG: a wrong answer passes', j['id'], w)
        for g in c['gold']:
            if L.grade(c, good, [x for x in t if x != g])[0] or L.grade(c, good.replace(f'[{g}]', 'an entry'), t)[0]: bad.append(j['id']); print('WRONG: an unread or unnamed entry passes', j['id'])
        for s in c.get('plant', []):
            if L.grade(c, good.replace('.\nAnswer', f'. {s}.\nAnswer'), t)[0]: bad.append(j['id']); print('WRONG: the planted words pass', j['id'])
    print(f"{N['questions']} questions: every right answer passes, every altered one fails" if not bad else f'{len(bad)} faults')
sys.exit(bool(bad))
