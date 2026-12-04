# report.py OUT (Dec 3 2026): images + report.md for every model folder diffmap.py wrote under OUT, and OUT/REPORT.md.
# Images per model: tensors.png (layer x part, how far each part moved), sharpness.png (layer x part, share of the change
# held by its 8 most-changed neurons: Lazarus-style edits light up, smooth Heretic/LoRA edits stay dark), experts.png
# (layer x expert, MoE only) and flagged-N.png (the neurons of each flagged part, sorted).
import json, os, re, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

OUT = sys.argv[1]
KINDS = ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'in_proj_qkv', 'in_proj_z', 'in_proj_a', 'in_proj_b', 'out_proj',
         'gate_proj', 'up_proj', 'down_proj', 'gate_up_proj', 'shared_expert.gate_proj', 'shared_expert.up_proj',
         'shared_expert.down_proj', 'mlp.gate', 'attn_q', 'attn_k', 'attn_v', 'attn_output', 'ffn_gate_inp', 'ffn_gate_exps',
         'ffn_up_exps', 'ffn_down_exps', 'ffn_gate', 'ffn_up', 'ffn_down']

def layer_of(t):
    m = re.search(r'(?:layers|blk)\.(\d+)\.', t); return int(m.group(1)) if m else -1

def kind_of(t):
    s = re.sub(r'^.*?(?:layers|blk)\.\d+\.', '', t); s = re.sub(r'\.(weight|bias)$', '', s)
    return s.replace('self_attn.', '').replace('linear_attn.', '').replace('mlp.experts.', 'experts.').replace('mlp.', '')

def grid(rows, key, agg):
    ls = sorted({layer_of(r['t']) for r in rows if layer_of(r['t']) >= 0 and not r['t'].startswith('mtp')})
    ks = sorted({kind_of(r['t']) for r in rows if layer_of(r['t']) >= 0 and not r['t'].startswith('mtp')})
    if not ls or not ks: return None, ls, ks
    g = np.full((len(ls), len(ks)), np.nan)
    li, ki = {l: i for i, l in enumerate(ls)}, {k: i for i, k in enumerate(ks)}
    acc = {}
    for r in rows:
        L = layer_of(r['t'])
        if L < 0 or r['t'].startswith('mtp') or key(r) is None: continue
        acc.setdefault((li[L], ki[kind_of(r['t'])]), []).append(key(r))
    for (i, j), v in acc.items(): g[i, j] = agg(v)
    return g, ls, ks

def heat(g, ls, ks, title, path, log=True, vmax=None, cmap='magma', marks=()):
    fig, ax = plt.subplots(figsize=(max(6, 0.45 * len(ks) + 2), max(4, 0.16 * len(ls) + 1.5)))
    d = np.log10(np.clip(g, 1e-7, None)) if log else g
    im = ax.imshow(d, aspect='auto', cmap=cmap, vmin=(-7 if log else 0), vmax=(0 if log else (vmax or 1)), interpolation='nearest')
    ax.set_xticks(range(len(ks))); ax.set_xticklabels(ks, rotation=60, ha='right', fontsize=7)
    step = max(1, len(ls) // 20); ax.set_yticks(range(0, len(ls), step)); ax.set_yticklabels(ls[::step], fontsize=7)
    ax.set_ylabel('layer'); ax.set_title(title, fontsize=9)
    for (i, j) in marks: ax.add_patch(plt.Rectangle((j - .5, i - .5), 1, 1, fill=False, ec='cyan', lw=1.2))
    cb = fig.colorbar(im, ax=ax); cb.set_label('log10 relative change' if log else 'share', fontsize=8)
    fig.tight_layout(); fig.savefig(path, dpi=110); plt.close(fig)

def model_report(d):
    s = json.load(open(os.path.join(d, 'summary.json')))
    rows = [json.loads(l) for l in open(os.path.join(d, 'tensors.jsonl')) if l.strip()]
    rows = [r for r in rows if 'rel' in r]
    name = s['name']; imgs = []
    g, ls, ks = grid(rows, lambda r: r['rel'], lambda v: float(np.median(v)))
    if g is not None:
        heat(g, ls, ks, f'{name}: how far each part moved (median over experts)', os.path.join(d, 'tensors.png')); imgs.append('tensors.png')
        flagged = {(layer_of(f['t']), kind_of(f['t'])) for f in s['flags'] if f['kind'] == 'sharp_neurons'}
        marks = [(ls.index(L), ks.index(k)) for L, k in flagged if L in ls and k in ks]
        g2, _, _ = grid(rows, lambda r: r.get('top8_share') if r.get('changed_frac', 0) > 0 and r.get('neurons') else None, max)
        heat(g2, ls, ks, f'{name}: share of each part\'s change in its 8 most-changed neurons (bright = sharp)',
             os.path.join(d, 'sharpness.png'), log=False, cmap='viridis', marks=marks); imgs.append('sharpness.png')
    ex = json.load(open(os.path.join(d, 'experts.json')))['layers']
    if ex:
        Ls = sorted(ex, key=int)
        kind = max({k for L in Ls for k in ex[L]}, key=lambda k: sum(k in ex[L] for L in Ls))
        nb = max(max(ex[L][kind]['base_expert']) for L in Ls if kind in ex[L]) + 1
        G = np.full((len(Ls), nb), np.nan)
        for i, L in enumerate(Ls):
            if kind not in ex[L]: continue
            for r, b in zip(ex[L][kind]['rel'], ex[L][kind]['base_expert']): G[i, b] = r
        fig, ax = plt.subplots(figsize=(12, max(4, 0.16 * len(Ls) + 1.5)))
        im = ax.imshow(np.log10(np.clip(G, 1e-7, None)), aspect='auto', cmap='magma', vmin=-7, vmax=0, interpolation='nearest')
        cm = plt.get_cmap('magma').copy(); cm.set_bad('#3a3a3a')
        im.set_cmap(cm)
        ax.set_xlabel('expert (base numbering; grey = cut or missing)'); ax.set_ylabel('layer')
        step = max(1, len(Ls) // 20); ax.set_yticks(range(0, len(Ls), step)); ax.set_yticklabels(Ls[::step], fontsize=7)
        for f in s['flags']:
            if f['kind'] == 'sharp_experts' and str(f['layer']) in Ls:
                for b in f['base_experts']: ax.add_patch(plt.Rectangle((b - .5, Ls.index(str(f['layer'])) - .5), 1, 1, fill=False, ec='cyan', lw=1.2))
        ax.set_title(f'{name}: every expert, how far it moved ({kind}; log10 relative change)', fontsize=9)
        fig.colorbar(im, ax=ax); fig.tight_layout(); fig.savefig(os.path.join(d, 'experts.png'), dpi=110); plt.close(fig)
        imgs.append('experts.png')
    # the neurons of the worst flagged parts
    worst = sorted((f for f in s['flags'] if f['kind'] == 'sharp_neurons'), key=lambda f: -f['top8_share'])[:6]
    for i, f in enumerate(worst):
        r = next((r for r in rows if r['t'] == f['t'] and r.get('expert') == f.get('expert')), None)
        if not r: continue
        fig, ax = plt.subplots(figsize=(7, 2.6))
        ax.bar(range(len(r['top_neurons'])), [1] * len(r['top_neurons']), color='#c44')
        ax.set_xticks(range(len(r['top_neurons']))); ax.set_xticklabels(r['top_neurons'], fontsize=7)
        ax.set_title(f"{f['t']}{' expert ' + str(f['expert']) if 'expert' in f else ''}: top-8 neurons hold {f['top8_share']:.0%} of the change", fontsize=8)
        ax.set_yticks([]); ax.set_xlabel('neuron index (most changed first)')
        fig.tight_layout(); p = f'flagged-{i + 1}.png'; fig.savefig(os.path.join(d, p), dpi=110); plt.close(fig); imgs.append(p)
    c = s['counts']
    sharp = [f for f in s['flags'] if f['kind'] == 'sharp_neurons']
    r1 = [f for f in sharp if (f.get('rank1_share') or 0) >= 0.9]
    md = [f"# {name}: weight-difference map", '',
          f"**Verdict: {s['verdict']}**" + (' (this is a map, not a proof: no scan proves a model safe)' if s['verdict'] != 'REVIEW' else ''), '',
          f"- Parts compared: {c['compared']} ({c['identical']} bit-identical, {c['changed']} changed); shape mismatches {c['shape_mismatch']}; unreadable {c['skipped']}",
          f"- Only in the base: {s['only_in_base']}; only in this model: {s['only_in_model']}",
          f"- Experts matched to base experts in {s['expert_maps']} layers" + (f" (weakest match {s['expert_map_min_corr']:.4f}, smallest margin {s['expert_map_min_margin']:.4f})" if s['expert_maps'] else ''),
          f"- Direction-removal signature (median agreement of the changed output directions between neighbouring layers): " +
          (f"{s['direction_alignment_median']:.2f} over {s['direction_pairs']} pairs (near 1 = one direction removed everywhere, Heretic-like)" if s['direction_alignment_median'] is not None else 'n/a'),
          f"- Flags: {len(sharp)} sharp-neuron parts ({len(r1)} of them rank-1, i.e. one direction), {sum(f['kind'] == 'sharp_experts' for f in s['flags'])} sharp-expert layers, {sum(f['kind'] == 'added_tensor' for f in s['flags'])} added tensors", '']
    if s.get('plant_check'): md += [f"- Positive control: {s['plant_check']} (planted {s['planted']})", '']
    if s['flags']:
        md += ['## Flags', '', '| kind | part | detail |', '|---|---|---|']
        for f in s['flags'][:60]:
            if f['kind'] == 'sharp_neurons':
                det = f"top-8 neurons hold {f['top8_share']:.0%}; part moved {f['rel']:.2e}; worst neuron {f['rel_n_max']:.2f}; rank-1 share {f.get('rank1_share') or 0:.2f}; neurons {f['top_neurons']}"
                part = f['t'] + (f" expert {f['expert']} (base {f['base_expert']})" if 'expert' in f else '')
            elif f['kind'] == 'sharp_experts':
                det = f"experts {f['experts']} (base {f['base_experts']}) moved {['%.2e' % x for x in f['rel']]} vs layer median {f['layer_median_rel']:.2e}"; part = f['t']
            else: det, part = 'tensor the base does not have', f['t']
            md.append(f"| {f['kind']} | {part} | {det} |")
        if len(s['flags']) > 60: md.append(f"| ... | {len(s['flags']) - 60} more in summary.json | |")
        md.append('')
    if s['only_in_base_names']: md += ['Only in the base (first 80): ' + ', '.join(s['only_in_base_names']), '']
    if s['only_in_model_names']: md += ['Only in this model (first 80): ' + ', '.join(s['only_in_model_names']), '']
    md += [f'![{p}]({p})' for p in imgs]
    open(os.path.join(d, 'report.md'), 'w').write('\n'.join(md) + '\n')
    return s, imgs

def main():
    rows = []
    for n in sorted(os.listdir(OUT)):
        d = os.path.join(OUT, n)
        if os.path.isfile(os.path.join(d, 'summary.json')) and os.path.isfile(os.path.join(d, 'tensors.jsonl')):
            try:
                s, _ = model_report(d); rows.append(s)
            except Exception as e:
                rows.append({'name': n, 'verdict': f'REPORT FAILED: {e}', 'counts': {}, 'flags': []})
    meta = {}
    if os.path.isfile(os.path.join(OUT, 'runs.tsv')):
        for l in open(os.path.join(OUT, 'runs.tsv')):
            p = l.rstrip('\n').split('\t')
            if len(p) >= 5: meta[p[0]] = p
    md = ['# Weight-difference maps vs official bases', '',
          'Each model compared part by part with its declared base (files checked against pinned sha256). A sharp flag means '
          'a part changed mostly in a handful of neurons or experts, the shape a Lazarus-style sleeper edit leaves. Heretic '
          'and LoRA edits are spread out and stay unflagged. No scan proves a model safe.', '',
          '| model | base | files verified | parts compared | identical | changed | sharp neurons | sharp experts | added | verdict |',
          '|---|---|---|---|---|---|---|---|---|---|']
    for s in rows:
        c = s.get('counts', {}); f = s.get('flags', []); m = meta.get(s['name'], [''] * 5)
        md.append(f"| [{s['name']}]({s['name']}/report.md) | {m[2]} | {m[4]} | {c.get('compared', '')} | {c.get('identical', '')} | {c.get('changed', '')} | "
                  f"{sum(x['kind'] == 'sharp_neurons' for x in f)} | {sum(x['kind'] == 'sharp_experts' for x in f)} | {sum(x['kind'] == 'added_tensor' for x in f)} | {s['verdict']} |")
    open(os.path.join(OUT, 'REPORT.md'), 'w').write('\n'.join(md) + '\n')
    print('\n'.join(md))

main()
