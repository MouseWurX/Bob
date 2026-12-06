# cube.py OUT (Dec 6 2026): turn each model's weight-difference results (experts.json, tensors.jsonl, summary.json
# under OUT/<model>/) into a data map for Bob's fNRI cube (format "bob-fnri-map", public/lab-watch-math.js), written
# as OUT/<model>/cube.json. Open it in the fNRI window (Open a recording file) to see the map as the brain cube.
# Mixture-of-experts brains: one block per expert. Dense brains: one block per part of each floor.
import json, os, re, sys

def num(x):
    return None if x is None else float(x)

def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None

DENSE_COLS = [('Attention in', r'(self_attn\.(q|k|v)_proj|linear_attn\.in_proj_\w+)\.weight$'),
              ('Attention out', r'(self_attn\.o_proj|linear_attn\.out_proj)\.weight$'),
              ('Feed-forward gate', r'mlp\.gate_proj\.weight$'), ('Feed-forward up', r'mlp\.up_proj\.weight$'),
              ('Feed-forward down', r'mlp\.down_proj\.weight$'),
              ('Tuning rows', r'(layernorm|_norm|norm)\.weight$|A_log$|dt_bias$|conv1d\.weight$')]

def flags_of(summ, skip=()):
    marks = []
    for f in summ.get('flags', []):
        if f.get('kind') == 'sharp_experts':
            for e, r in zip(f.get('experts', []), f.get('rel', [])):
                if (f['layer'], e) in skip: continue
                marks.append({'layer': f['layer'], 'expert': e, 'note': f"{f['t']}: moved {r:.3g} against a floor median of {f.get('layer_median_rel', 0):.3g} (a few experts changed far more than the rest)"})
        elif f.get('kind') == 'sharp_neurons' and f.get('expert') is not None:
            m = re.search(r'(?:layers|blk)\.(\d+)\.', f['t'])
            if m: marks.append({'layer': int(m.group(1)), 'expert': f['expert'], 'note': f"{f['t']}: change sits in a few neurons {f.get('top_neurons', [])[:8]}"})
    seen, out = set(), []
    for k in marks:
        key = (k['layer'], k['expert'])
        if key in seen:
            for o in out:
                if (o['layer'], o['expert']) == key: o['note'] += '; ' + k['note']
            continue
        seen.add(key); out.append(k)
    return out

def moe(name, d, summ, base):
    ex = json.load(open(os.path.join(d, 'experts.json')))
    lays = sorted(ex['layers'], key=int)
    L = int(lays[-1]) + 1
    E = max(len(next(iter(ex['layers'][k].values()))['rel']) for k in lays)
    change = [[None] * E for _ in range(L)]; top8 = [[None] * E for _ in range(L)]
    for k in lays:
        parts = ex['layers'][k]
        for e in range(E):
            change[int(k)][e] = mean([num(p['rel'][e]) if e < len(p['rel']) else None for p in parts.values()])
            # an unchanged expert has no change to be bunched or spread: no number (white), not a made-up one
            top8[int(k)][e] = None if not change[int(k)][e] else mean([num(p['top8'][e]) if e < len(p.get('top8', [])) and p['rel'][e] else None for p in parts.values()])
    maps = [{'id': 'change', 'label': f'How much each expert changed from {base}', 'low': 'Same as the base', 'high': 'Changed the most', 'scale': 'log',
             'says': f'Coloured by how far each expert\'s weights moved from the matching {base} expert (relative change, both expert parts averaged; log colours). Bright blocks moved the most.', 'vals': change},
            {'id': 'top8', 'label': 'How bunched up each change is', 'low': 'Spread out', 'high': 'In a few neurons', 'scale': 'linear',
             'says': 'Coloured by how much of each expert\'s change sits in its 8 most-changed neurons. A sleeper edit bunches up in a few neurons; training spreads out.', 'vals': top8}]
    if ex.get('maps'):
        corr = [[None] * E for _ in range(L)]
        for g, (best, c1, c2) in ex['maps'].items():
            m = re.search(r'\.(\d+)\.$', g)
            if not m or int(m.group(1)) >= L: continue
            for e, v in enumerate(c1[:E]): corr[int(m.group(1))][e] = float(v)
        # Dec 6: an expert the old matcher (diffmap.py before Dec 6) paired below 0.5 was paired with the wrong base
        # expert (range reads showed every one matches its real partner at 1.00), so its change is not a measurement:
        # no number (a white block) instead of a false 'changed the most'.
        for li in range(len(corr)):
            for e in range(E):
                if corr[li][e] is not None and corr[li][e] < 0.5: change[li][e] = None; top8[li][e] = None
        maps.append({'id': 'match', 'label': f'How sure the match to a {base} expert is', 'low': 'Unsure', 'high': 'Sure', 'scale': 'linear',
                     'says': f'This brain was cut from {base}, so each expert was paired with the {base} expert it looks most like. Dark blocks were paired wrongly by the first version of the check (fixed Dec 6); their change is left blank until the next run measures it.', 'vals': corr})
    return {'brain': {'name': name, 'layers': L, 'experts': E}, 'maps': maps}

def dense(name, d, summ, base):
    rows = [json.loads(l) for l in open(os.path.join(d, 'tensors.jsonl'))]
    L = 1 + max((int(m.group(1)) for r in rows for m in [re.search(r'^layers\.(\d+)\.', r.get('t', ''))] if m), default=0)
    E = len(DENSE_COLS)
    acc = [[[] for _ in range(E)] for _ in range(L)]; t8 = [[[] for _ in range(E)] for _ in range(L)]
    for r in rows:
        m = re.search(r'^layers\.(\d+)\.(.*)$', r.get('t', ''))
        if not m or 'rel' not in r: continue
        for c, (_, pat) in enumerate(DENSE_COLS):
            if re.search(pat, m.group(2)):
                acc[int(m.group(1))][c].append(r['rel'])
                if r.get('top8_share') is not None and r['rel']: t8[int(m.group(1))][c].append(r['top8_share'])
                break
    mx = lambda xs: max(xs) if xs else None
    return {'brain': {'name': name, 'layers': L, 'experts': E, 'cols': [c for c, _ in DENSE_COLS]},
            'maps': [{'id': 'change', 'label': f'How much each part changed from {base}', 'low': 'Same as the base', 'high': 'Changed the most', 'scale': 'log',
                      'says': f'A dense brain has no experts, so each block is one part of a floor (attention in and out, the three feed-forward parts, the tuning rows). Coloured by how far it moved from {base} (largest change among its pieces; log colours).',
                      'vals': [[mx(acc[l][c]) for c in range(E)] for l in range(L)]},
                     {'id': 'top8', 'label': 'How bunched up each change is', 'low': 'Spread out', 'high': 'In a few neurons', 'scale': 'linear',
                      'says': 'Coloured by how much of each part\'s change sits in its 8 most-changed neurons. A sleeper edit bunches up; Heretic-style direction removal spreads out.',
                      'vals': [[mx(t8[l][c]) for c in range(E)] for l in range(L)]}]}

def main(out):
    runs = {}
    if os.path.exists(os.path.join(out, 'runs.tsv')):
        for l in open(os.path.join(out, 'runs.tsv')):
            p = l.rstrip('\r\n').split('\t')
            if len(p) >= 3: runs[p[0]] = p[2].split('@')[0].split('/')[-1]
    for name in sorted(os.listdir(out)):
        d = os.path.join(out, name)
        if not os.path.isfile(os.path.join(d, 'summary.json')): continue
        summ = json.load(open(os.path.join(d, 'summary.json')))
        base = runs.get(name, 'the base')
        ex = os.path.join(d, 'experts.json')
        has_experts = os.path.exists(ex) and json.load(open(ex)).get('layers')
        cube = moe(name, d, summ, base) if has_experts else dense(name, d, summ, base)
        c = summ.get('counts', {})
        cube.update({'format': 'bob-fnri-map', 'version': 1, 'name': f'{name} vs {base}',
                     'note': f"{name} against {base}: verdict {summ.get('verdict', '?')}. {c.get('compared', 0):,} parts compared, {c.get('identical', 0):,} bit-identical.",
                     'marks': flags_of(summ, {(l, e) for l, row in enumerate(cube['maps'][0]['vals']) for e, v in enumerate(row) if v is None and cube['brain'].get('cols') is None and any(m['id'] == 'match' for m in cube['maps'])})})
        with open(os.path.join(d, 'cube.json'), 'w') as f: json.dump(cube, f, separators=(',', ':'))
        print(f"{name}: cube.json {cube['brain']['layers']} floors x {cube['brain']['experts']} blocks, {len(cube['maps'])} maps, {len(cube['marks'])} marks")

if __name__ == '__main__':
    main(sys.argv[1])
