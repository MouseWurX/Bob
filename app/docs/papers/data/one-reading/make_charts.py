"""Charts for "One Reading, Different Answers". Reads summary.txt (the run's summary log) and runs-redacted.jsonl
(one line per run; private photo values replaced by a count) beside this script and writes SVGs to
app/docs/papers/figures/one-reading-different-answers/. Run: python3 app/docs/papers/data/one-reading/make_charts.py"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c

OUT = os.path.join(HERE, '..', '..', 'figures', 'one-reading-different-answers')
NAMES = [('qwen3.8-27b', 'Qwen3.8 27B'), ('qwen3.8-27b+think', 'Qwen3.8 27B, thinking on'),
         ('qwen3.8-27b-concept', 'Qwen3.8 27B "concept"'), ('qwen3.8-27b-concept+think', '"Concept", thinking on'),
         ('qwen3.6-35b-a3b', 'Qwen3.6 35B A3B'), ('qwen3.6-27b', 'Qwen3.6 27B'), ('gemma4-12b', 'Gemma 4 12B'),
         ('qwen3.5-4b', 'Qwen3.5 4B')]


def write(name, svg):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


tot = {}
with open(os.path.join(HERE, 'summary.txt'), encoding='utf-8') as f:
    for l in f:
        m = re.match(r'\[(\S+) (eyes|ocr)\] TOTAL: (\d+) of 20 runs fully right, (\d+) of 106 values right', l)
        if m:
            tot[(m[1], m[2])] = (int(m[3]), int(m[4]))
rows = [(label, [tot[(b, 'eyes')][0], tot[(b, 'ocr')][0], tot[(b, 'eyes')][1], tot[(b, 'ocr')][1]])
        for b, label in NAMES]
write('eyes-vs-reader.svg', c.hbar(
    'The same shared reading helped some brains and hurt others',
    'Ten picture-to-spreadsheet jobs, two seeds. Eyes alone against eyes plus one shared picture-text reading. '
    'Longer is better.',
    rows, series=['Eyes alone', 'With the reader'], label_w=200,
    panels=[{'title': 'Runs fully right (of 20)', 'cols': [0, 1], 'max': 20, 'ticks': [0, 10, 20], 'label_room': 30},
            {'title': 'Values right (of 106)', 'cols': [2, 3], 'max': 106, 'ticks': [0, 50, 100], 'label_room': 36}],
    note='One rented L40S; one run per seed. Only the "concept" model\'s gain comes near a sign test\'s 5% line (p = 0.070). '
         'Data: summary.txt.'))

side = {}
with open(os.path.join(HERE, 'runs-redacted.jsonl'), encoding='utf-8') as f:
    for l in f:
        r = json.loads(l)
        if not r['private_picture'] or r['pass']:
            continue
        lines = [s.get('csv_lines') or 0 for s in r['steps'] if s['tool'] == 'save_spreadsheet']
        k = (r['brain'], r['mode'])
        side.setdefault(k, 0)
        side[k] += (lines[-1] if lines else 0) >= 4
rows = [(label, [side.get((b, 'eyes'), 0), side.get((b, 'ocr'), 0)]) for b, label in NAMES]
write('sideways-misses.svg', c.hbar(
    'The reader changed which brains saved the table sideways',
    'Private-photo misses saved with four or more lines instead of the asked two (of 14 runs each).',
    rows, series=['Eyes alone', 'With the reader'], label_w=200,
    panels=[{'title': None, 'cols': [0, 1], 'max': 14, 'ticks': [0, 7, 14], 'label_room': 30}],
    note='Data: runs-redacted.jsonl (csv_lines of the last saved sheet on each missed private run).'))
print('wrote', os.path.normpath(OUT))
