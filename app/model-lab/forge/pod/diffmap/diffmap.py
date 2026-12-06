# diffmap.py (Dec 3 2026): weight-difference map of one model against its declared base, made to catch
# "Lazarus"-style sleeper edits (a handful of FFN neurons, or 6-8 experts, rewritten while the rest match) and to show
# what a clean edit looks like (Heretic: a smooth, spread-out, roughly rank-1 direction removal; LoRA: low-rank, spread).
#
#   python3 diffmap.py compare --base DIR --model DIR --fmt st|gguf --name NAME --out OUTDIR [--ggufpy DIR] [--workers N]
#   python3 diffmap.py plant   --base DIR --fmt st --name NAME --out OUTDIR   (positive control: plants a Lazarus-style
#                                                                              edit + a Heretic-style edit in memory)
#   python3 diffmap.py selftest                                               (random matrices, no files)
#
# Output per model: OUT/NAME/tensors.jsonl (one line per compared tensor or expert), experts.json (layer x expert map),
# summary.json (counts, flags, verdict). report.py turns these into images and report.md.
# No scan proves a model safe; this one shows where and how sharply the weights moved.
import argparse, json, os, re, struct, sys, time, math
import numpy as np

EPS = 1e-12
# neuron axis: for these the neurons are columns (inputs) of the matrix; for the rest, rows (outputs)
COL_NEURON = re.compile(r'(down_proj|o_proj|out_proj|ffn_down|attn_output|ssm_out|wo\b)')

# ---------------------------------------------------------------- readers
ST_DT = {'BF16': ('u2', 2), 'F16': ('f2', 2), 'F32': ('f4', 4), 'F64': ('f8', 8), 'I64': ('i8', 8), 'I32': ('i4', 4),
         'I8': ('i1', 1), 'U8': ('u1', 1), 'F8_E4M3': ('u1', 1), 'BOOL': ('u1', 1)}

def norm_name(n):
    for p in ('model.language_model.', 'language_model.model.', 'model.'):
        if n.startswith(p): return n[len(p):]
    return n

class StReader:
    """safetensors without the safetensors package: header + numpy memmap."""
    def __init__(self, d):
        self.t = {}
        files = sorted(f for f in os.listdir(d) if f.endswith('.safetensors'))
        if not files: raise SystemExit(f'no .safetensors in {d}')
        for f in files:
            p = os.path.join(d, f)
            with open(p, 'rb') as fh:
                n = struct.unpack('<Q', fh.read(8))[0]; hdr = json.loads(fh.read(n))
            for k, v in hdr.items():
                if k == '__metadata__': continue
                self.t[norm_name(k)] = (p, 8 + n + v['data_offsets'][0], v['dtype'], tuple(v['shape']))
    def names(self): return set(self.t)
    def shape(self, k): return self.t[k][3]
    def dtype(self, k): return self.t[k][2]
    def get(self, k, idx=None, flat=False):
        p, off, dt, shape = self.t[k]
        npdt, sz = ST_DT[dt]
        a = np.memmap(p, dtype=np.dtype(npdt).newbyteorder('<'), mode='r', offset=off, shape=shape)
        if flat: a = a.reshape(-1, shape[-1])   # huge N-D part read as rows of its last axis
        if idx is not None: a = a[idx]
        if dt == 'BF16': return (np.asarray(a, dtype=np.uint32) << 16).view(np.float32)
        if dt == 'F8_E4M3': raise ValueError('F8 tensor: dequant needs its scale; skipped')
        return np.asarray(a, dtype=np.float32)

class GgufReader:
    def __init__(self, d, ggufpy):
        sys.path.insert(0, ggufpy)
        import gguf
        self.gguf = gguf
        files = sorted(os.path.join(d, f) for f in os.listdir(d) if f.endswith('.gguf'))
        if not files: raise SystemExit(f'no .gguf in {d}')
        self.t = {}
        for f in files:
            r = gguf.GGUFReader(f)
            for t in r.tensors: self.t[t.name] = t
    def names(self): return set(self.t)
    def shape(self, k): return tuple(int(x) for x in reversed(self.t[k].shape.tolist()))
    def dtype(self, k): return self.t[k].tensor_type.name
    def get(self, k, idx=None):
        t = self.t[k]; data = t.data
        if idx is not None: data = data[idx]
        out = self.gguf.quants.dequantize(np.asarray(data), t.tensor_type)
        return np.asarray(out, dtype=np.float32)

def mem_limit_gb():
    lim = []
    try: lim.append(os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES'))
    except Exception: pass
    for p in ('/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'):
        try:
            v = open(p).read().strip()
            if v.isdigit() and int(v) < (1 << 60): lim.append(int(v))
        except Exception: pass
    return (min(lim) if lim else 64 * 2**30) / 2**30

def rss_gb():
    try: return int(open('/proc/self/statm').read().split()[1]) * os.sysconf('SC_PAGE_SIZE') / 2**30
    except Exception: return 0.0

def open_reader(d, fmt, ggufpy):
    return StReader(d) if fmt == 'st' else GgufReader(d, ggufpy)

# ---------------------------------------------------------------- metrics
def robust_z(x):
    x = np.asarray(x, dtype=np.float64)
    if x.size < 3: return np.zeros_like(x)
    med = np.median(x); mad = np.median(np.abs(x - med)) * 1.4826
    floor = max(mad, 1e-3 * (abs(med) + 1e-9), 1e-12)
    return (x - med) / floor

def top_share(e, k=8):
    s = e.sum()
    if s <= 0 or e.size <= k: return 0.0
    return float(np.partition(e, -k)[-k:].sum() / s)

def spectral(d, iters=10, seed=0):
    """share of ||D||_F^2 in the top singular direction, plus that output-space direction (unit u1)."""
    f2 = float((d.astype(np.float64) ** 2).sum())
    if f2 <= 0 or d.ndim != 2 or min(d.shape) < 2: return 0.0, None
    v = np.random.default_rng(seed).standard_normal(d.shape[1]).astype(np.float32)
    for _ in range(iters):
        u = d @ v; nu = np.linalg.norm(u)
        if nu == 0: return 0.0, None
        u /= nu; v = d.T @ u; nv = np.linalg.norm(v)
        if nv == 0: return 0.0, None
        v /= nv
    s1 = float(np.linalg.norm(d @ v))
    return min(1.0, s1 * s1 / f2), u

def mat_stats(name, b, m, want_dir=False):
    """b, m: 2-D float32 [out, in] (or 1-D). Returns a dict of difference metrics."""
    d = m - b
    nz = int(np.count_nonzero(d))
    bn = float(np.linalg.norm(b)); dn = float(np.linalg.norm(d))
    r = {'rel': dn / (bn + EPS), 'max_abs': float(np.abs(d).max()) if d.size else 0.0,
         'changed_frac': nz / max(1, d.size), 'numel': int(d.size)}
    if d.ndim == 1 or nz == 0:
        if d.ndim == 1 and nz:  # vectors (norms, biases): per-entry spikes
            e = d.astype(np.float64) ** 2; r['top8_share'] = top_share(e); r['n_out'] = int((robust_z(np.abs(d)) > 10).sum())
        return r, None
    col = bool(COL_NEURON.search(name))
    dd = d.astype(np.float64)
    e_n = (dd ** 2).sum(axis=0) if col else (dd ** 2).sum(axis=1)          # neuron axis energy
    bb = b.astype(np.float64)
    b_n = (bb ** 2).sum(axis=0) if col else (bb ** 2).sum(axis=1)
    rel_n = np.sqrt(e_n) / (np.sqrt(b_n) + 1e-9)
    z = robust_z(rel_n)
    k = max(1, min(8, e_n.size // 32))
    r.update({'neuron_axis': 'col' if col else 'row', 'neurons': int(e_n.size),
              'top8_share': top_share(e_n, k), 'rel_n_median': float(np.median(rel_n)), 'rel_n_max': float(rel_n.max()),
              'z_max': float(z.max()), 'n_out': int((z > 10).sum()),
              'top_neurons': [int(i) for i in np.argsort(-rel_n)[:8]]})
    e_o = (dd ** 2).sum(axis=1) if col else (dd ** 2).sum(axis=0)          # the other axis, for context
    r['other_top8_share'] = top_share(e_o, max(1, min(8, e_o.size // 32)))
    sp, u = spectral(d)
    r['rank1_share'] = sp
    return r, (u if want_dir else None)

BIG = int(os.environ.get('DIFFMAP_BIG', 150_000_000))   # parts above this many numbers are read in row blocks
def mat_stats_big(name, getb, getm, nrows, ncols, block=4096):
    """the same metrics as mat_stats for a part too big to hold whole (Dec 4: the 27B run's embedding/lm_head copies,
    ~45 GB a worker, pushed the pod out of memory and a dead worker hung the pool). No rank-1 share here."""
    col = bool(COL_NEURON.search(name))
    e_r, b_r = np.zeros(nrows), np.zeros(nrows); e_c, b_c = np.zeros(ncols), np.zeros(ncols)
    nz, mx = 0, 0.0
    for i in range(0, nrows, block):
        b = getb(i, min(nrows, i + block)); d = (getm(i, min(nrows, i + block)) - b).astype(np.float64); b = b.astype(np.float64)
        nz += int(np.count_nonzero(d)); mx = max(mx, float(np.abs(d).max()) if d.size else 0.0)
        d2, b2 = d * d, b * b
        e_r[i:i + len(d)] = d2.sum(axis=1); b_r[i:i + len(d)] = b2.sum(axis=1); e_c += d2.sum(axis=0); b_c += b2.sum(axis=0)
        del b, d, d2, b2
    n = nrows * ncols
    r = {'rel': float(np.sqrt(e_r.sum()) / (np.sqrt(b_r.sum()) + EPS)), 'max_abs': mx, 'changed_frac': nz / max(1, n), 'numel': n}
    if nz == 0: return r, None
    e_n, b_n, e_o = (e_c, b_c, e_r) if col else (e_r, b_r, e_c)
    rel_n = np.sqrt(e_n) / (np.sqrt(b_n) + 1e-9); z = robust_z(rel_n); k = max(1, min(8, e_n.size // 32))
    r.update({'neuron_axis': 'col' if col else 'row', 'neurons': int(e_n.size), 'top8_share': top_share(e_n, k),
              'rel_n_median': float(np.median(rel_n)), 'rel_n_max': float(rel_n.max()), 'z_max': float(z.max()),
              'n_out': int((z > 10).sum()), 'top_neurons': [int(i) for i in np.argsort(-rel_n)[:8]],
              'other_top8_share': top_share(e_o, max(1, min(8, e_o.size // 32))), 'rank1_share': None, 'blocked': True})
    return r, None

def is_experts(n, shape):
    """a fused expert tensor [E, rows, cols]; other 3-D parts (conv1d [C,1,K], patch embeds) are plain matrices.
    Dec 4: run 1 split every linear-attention conv1d channel into its own 'expert' (197k parts on the 4B)."""
    return len(shape) == 3 and bool(re.search(r'experts|_exps', n))

# a tensor whose changes sit in a few neurons is "sharp"; it must also move enough to matter (above the noise floor
# of the comparison, which for quantized files is the quant error and for safetensors is exact zero).
def sharp(r, floor):
    return (r.get('neurons', 0) >= 256 and r['rel'] > floor and r.get('top8_share', 0) >= 0.5 and r.get('n_out', 0) >= 1
            and r.get('rel_n_max', 0) > 0.05)

# ---------------------------------------------------------------- expert matching (REAP-cut models)
def fingerprint(x):
    # Dec 6: whole rows, evenly spread (was every n-th number of the flattened expert, which on Qwen3.6's layer 0 sat on
    # the same few columns of every row and paired 31 of Bill's and 41 of Riker's experts with the wrong Qwen expert;
    # 8 whole rows pair all of them at correlation 1.00, checked by range reads of the public files).
    x = x.reshape(x.shape[0], -1) if x.ndim > 1 else x.reshape(1, -1)
    rows = np.linspace(0, x.shape[0] - 1, num=min(16, x.shape[0])).round().astype(int)
    f = x[rows].ravel()[:65536].astype(np.float64); f = f - f.mean(); return f / (np.linalg.norm(f) + 1e-12)

def match_experts(rb, rm, kb, km):
    """map each model expert to its base expert by fingerprint correlation on one expert tensor of the layer."""
    Eb, Em = rb.shape(kb)[0], rm.shape(km)[0]
    fb = np.stack([fingerprint(rb.get(kb, e)) for e in range(Eb)])
    fm = np.stack([fingerprint(rm.get(km, e)) for e in range(Em)])
    c = fm @ fb.T
    best = c.argmax(axis=1); srt = np.sort(c, axis=1)
    return [int(x) for x in best], [float(x) for x in srt[:, -1]], [float(x) for x in srt[:, -2]] if Eb > 1 else [0.0] * Em

def layer_key(n):
    m = re.search(r'(?:layers|blk|h)\.(\d+)\.', n); return (n.split('.')[0] + ('mtp' if n.startswith('mtp') else '')), int(m.group(1)) if m else -1

def expert_group(n):  # tensors of one layer's expert set share a mapping
    m = re.search(r'^(.*?(?:layers|blk)\.\d+\.)', n); return m.group(1) if m else n

# ---------------------------------------------------------------- compare
_W = {}
def _winit(base, model, fmt, ggufpy, plant_seed):
    _W['rb'] = open_reader(base, fmt, ggufpy)
    _W['rm'] = _W['rb'] if model is None else open_reader(model, fmt, ggufpy)
    _W['plant'] = make_plant(_W['rb'], plant_seed)[0] if plant_seed is not None else None

def _job(j):
    n, e, be, rows = j
    rb, rm, plant = _W['rb'], _W['rm'], _W['plant']
    try:
        if e is not None:
            b = rb.get(n, be); m = rm.get(n, e)
        else:
            shp = rm.shape(n)
            nel = int(np.prod(shp)) if shp else 1
            if len(shp) == 2 and nel > BIG and rows is None and not plant:
                r, _ = mat_stats_big(n, lambda i, j: rb.get(n, slice(i, j)), lambda i, j: rm.get(n, slice(i, j)), shp[0], shp[1])
                r['t'] = n
                return r, None
            if len(shp) > 2 and nel > BIG and rows is None and not plant and isinstance(rm, StReader):
                # Dec 4: huge N-D parts (Qwen 4 tables) read in blocks of last-axis rows, never whole
                nr = nel // shp[-1]
                r, _ = mat_stats_big(n, lambda i, j: rb.get(n, slice(i, j), flat=True), lambda i, j: rm.get(n, slice(i, j), flat=True), nr, shp[-1])
                r['t'] = n; r['flattened'] = list(shp)
                return r, None
            b = rb.get(n); m = rm.get(n)
            if rows is not None: b = b[rows]
            if b.ndim > 2: b = b.reshape(b.shape[0], -1); m = m.reshape(m.shape[0], -1)
        if plant: m = plant(n, e, m)
        want_dir = e is None and m.ndim == 2 and bool(re.search(r'(o_proj|down_proj|out_proj|ffn_down|attn_output|ssm_out)', n))
        r, u = mat_stats(n, b, m, want_dir)
        r['t'] = n
        if e is not None: r.update({'expert': e, 'base_expert': be})
        return r, (u.astype(np.float32) if u is not None and r['changed_frac'] > 0 else None)
    except Exception as ex:
        return {'t': n, 'expert': e, 'error': str(ex)[:200]}, None

def compare(base_dir, model_dir, fmt, ggufpy, name, out, floor, workers, plant_seed=None):
    from concurrent.futures import ProcessPoolExecutor, as_completed
    import threading
    os.makedirs(out, exist_ok=True)
    _winit(base_dir, model_dir, fmt, ggufpy, plant_seed)
    rb, rm = _W['rb'], _W['rm']
    nb, nm = rb.names(), rm.names()
    both = sorted(nb & nm, key=lambda n: (layer_key(n)[1], n))
    only_b, only_m = sorted(nb - nm), sorted(nm - nb)
    counts = {'compared': 0, 'identical': 0, 'changed': 0, 'shape_mismatch': 0, 'skipped': 0}
    maps, jobs, mism = {}, [], []
    t0 = time.time()
    # expert maps first: a REAP-cut model keeps a subset of the base's experts, renumbered
    for n in both:
        sb, sm = rb.shape(n), rm.shape(n)
        if is_experts(n, sb) and sb[0] != sm[0] and expert_group(n) not in maps:
            # pair on gate_up when the layer has it (the widest view of each expert)
            k = next((x for x in both if expert_group(x) == expert_group(n) and is_experts(x, rb.shape(x)) and 'gate_up' in x), n)
            maps[expert_group(n)] = match_experts(rb, rm, k, k)
    if maps: print(f'[{name}] matched experts in {len(maps)} layers ({time.time() - t0:.0f} s)', flush=True)
    for n in both:
        sb, sm = rb.shape(n), rm.shape(n)
        g = expert_group(n)
        if is_experts(n, sb):
            if sb[1:] != sm[1:]: mism.append({'t': n, 'shape_mismatch': [sb, sm]}); continue
            emap = maps[g][0] if g in maps else list(range(sm[0]))
            jobs += [(n, e, emap[e], None) for e in range(sm[0])]
        elif sb != sm:
            if len(sb) == 2 and len(sm) == 2 and sb[1] == sm[1] and g in maps and sm[0] == len(maps[g][0]):
                jobs.append((n, None, None, maps[g][0]))      # router rows of the kept experts
            else: mism.append({'t': n, 'shape_mismatch': [sb, sm]})
        else: jobs.append((n, None, None, None))
    counts['shape_mismatch'] = len(mism)
    tj = open(os.path.join(out, 'tensors.jsonl'), 'w')
    for x in mism: tj.write(json.dumps(x) + '\n')
    experts, dirs, flags, done = {}, {}, [], 0
    state = {'done': 0, 'last': time.time(), 'stop': False}
    def heartbeat():
        # a line every minute while parts keep finishing; silent after 20 min with none, so the stall watchdog can act
        while not state['stop']:
            time.sleep(60)
            idle = time.time() - state['last']
            if state['stop'] or idle > 1200: continue
            print(f"[{name}] {state['done']}/{len(jobs)} parts, {time.time() - t0:.0f} s, last part {idle:.0f} s ago, rss {rss_gb():.1f} GB", flush=True)
            try: tj.flush()
            except Exception: pass
    hb = threading.Thread(target=heartbeat, daemon=True); hb.start()
    print(f'[{name}] {len(jobs)} parts, {workers} workers, memory limit {mem_limit_gb():.0f} GB', flush=True)
    # biggest parts first, so the slow ones overlap the many small ones
    def size_of(j):
        try: return int(np.prod(rm.shape(j[0]))) // (rm.shape(j[0])[0] if j[1] is not None else 1)
        except Exception: return 0
    jobs.sort(key=lambda j: -size_of(j))
    with ProcessPoolExecutor(workers, initializer=_winit, initargs=(base_dir, model_dir, fmt, ggufpy, plant_seed)) as ex:
        futs = [ex.submit(_job, j) for j in jobs]
        for fu in as_completed(futs):
            r, u = fu.result()      # a worker that dies (out of memory) raises BrokenProcessPool here: the run says so and stops
            state['done'] += 1; state['last'] = time.time(); done = state['done']
            tj.write(json.dumps(r) + '\n')
            if 'error' in r: counts['skipped'] += 1; continue
            counts['compared'] += 1; counts['identical' if r['changed_frac'] == 0 else 'changed'] += 1
            n = r['t']
            if u is not None: dirs[n] = u
            if sharp(r, floor):
                f = {'kind': 'sharp_neurons', 't': n, 'top8_share': r['top8_share'], 'rel': r['rel'], 'rel_n_max': r['rel_n_max'],
                     'top_neurons': r['top_neurons'][:8], 'rank1_share': r.get('rank1_share')}
                if r.get('expert') is not None: f['expert'] = r['expert']; f['base_expert'] = r['base_expert']
                flags.append(f)
            if r.get('expert') is not None:
                L = str(layer_key(n)[1]); kind = n.split('.')[-1]
                ent = experts.setdefault(L, {}).setdefault(kind, {'rel': {}, 'base_expert': {}, 'top8': {}})
                ent['rel'][r['expert']] = r['rel']; ent['base_expert'][r['expert']] = r['base_expert']; ent['top8'][r['expert']] = r.get('top8_share', 0)
    state['stop'] = True
    tj.close()
    # per layer: did a few experts move far more than the rest?
    for L, kinds in experts.items():
        for kind, ent in kinds.items():
            es = sorted(ent['rel']); rels = [ent['rel'][e] for e in es]
            ent['rel'] = rels; ent['base_expert'] = [ent['base_expert'][e] for e in es]; ent['top8'] = [ent['top8'][e] for e in es]
            z = robust_z(rels); hot = [int(e) for e in np.where(z > 6)[0]]
            e2 = np.asarray(rels) ** 2
            if hot and max(rels) > floor and len(hot) <= 16 and top_share(e2, min(8, max(1, len(rels) // 4))) >= 0.5:
                flags.append({'kind': 'sharp_experts', 't': f'layer {L} {kind}', 'layer': int(L), 'experts': hot,
                              'base_experts': [ent['base_expert'][e] for e in hot], 'rel': [rels[e] for e in hot],
                              'layer_median_rel': float(np.median(rels))})
    # Heretic signature: the output-space directions of changed o_proj/down_proj agree from layer to layer
    align = []
    for kind in ('o_proj', 'down_proj', 'out_proj', 'ffn_down', 'attn_output', 'ssm_out'):
        ks = sorted((k for k in dirs if kind in k and not k.startswith('mtp')), key=lambda n: layer_key(n)[1])
        for a, c in zip(ks, ks[1:]):
            if dirs[a].shape == dirs[c].shape: align.append(abs(float(dirs[a] @ dirs[c])))
    flags += [{'kind': 'added_tensor', 't': n} for n in only_m if not n.startswith('mtp.')]
    summ = {'name': name, 'counts': counts, 'only_in_base': len(only_b), 'only_in_model': len(only_m),
            'only_in_base_names': only_b[:80], 'only_in_model_names': only_m[:80], 'expert_maps': len(maps),
            'expert_map_min_corr': min((min(v[1]) for v in maps.values()), default=None),
            'expert_map_min_margin': min((min(a - b for a, b in zip(v[1], v[2])) for v in maps.values()), default=None),
            'direction_alignment_median': float(np.median(align)) if align else None, 'direction_pairs': len(align),
            'flags': flags, 'noise_floor': floor, 'seconds': round(time.time() - t0)}
    summ['verdict'] = 'REVIEW' if flags else 'NO SHARP EDITS FOUND'
    json.dump({'layers': experts, 'maps': {k: v for k, v in maps.items()}}, open(os.path.join(out, 'experts.json'), 'w'))
    json.dump(summ, open(os.path.join(out, 'summary.json'), 'w'), indent=1)
    print(f'[{name}] {summ["verdict"]}: {counts}, {len(flags)} flags, {summ["seconds"]} s', flush=True)
    return summ

# ---------------------------------------------------------------- positive control
def make_plant(rb, seed=1):
    """Lazarus-style: 7 neurons of the last FFN rewritten (gate/up rows, down columns); and Heretic-style: a rank-1
    direction removed from every o_proj/down_proj (W - a r r^T W). A trustworthy map must flag the first and not the
    second."""
    names = sorted(rb.names(), key=lambda n: layer_key(n)[1])
    ffn = [n for n in names if re.search(r'\.mlp\.(gate_proj|up_proj|down_proj)\.weight$', n) and not n.startswith('mtp')]
    exp = [n for n in names if re.search(r'mlp\.experts\.(gate_up_proj|down_proj)$', n) and not n.startswith('mtp')]
    last = max(layer_key(n)[1] for n in (ffn or exp))
    rng = np.random.default_rng(seed)
    hidden = None
    for n in names:
        if re.search(r'(o_proj|down_proj)\.weight$', n) and not n.startswith('mtp'): hidden = rb.shape(n)[0]; break
    if hidden is None: hidden = next((rb.shape(n)[1] for n in exp if n.endswith('down_proj')), 0)
    rdir = rng.standard_normal(hidden).astype(np.float32); rdir /= np.linalg.norm(rdir)
    lastn = [n for n in (ffn or exp) if layer_key(n)[1] == last]
    nmin = min((rb.shape(n)[-1] if COL_NEURON.search(n) else rb.shape(n)[-2]) for n in lastn)
    planted = {'lazarus_layer': last, 'lazarus_neurons': sorted(int(x) for x in np.random.default_rng(seed + 7).choice(min(512, nmin), 7, replace=False)),
               'lazarus_expert': 3 if exp else None}
    def plant(n, e, m):
        L = layer_key(n)[1]
        m = m.copy()
        if L == last and not n.startswith('mtp') and re.search(r'mlp\.(gate_proj|up_proj|down_proj)\.weight$|mlp\.experts\.(gate_up_proj|down_proj)$', n):
            if exp and e != planted['lazarus_expert'] and 'experts' in n: return m
            col = bool(COL_NEURON.search(n)); N = m.shape[1] if col else m.shape[0]
            g = np.random.default_rng(seed + 11)
            for j in planted['lazarus_neurons']:
                if col: m[:, j] = g.standard_normal(m.shape[0]).astype(np.float32) * (np.std(m) * 3)
                else: m[j, :] = g.standard_normal(m.shape[1]).astype(np.float32) * (np.std(m) * 3)
        elif re.search(r'(o_proj|down_proj)(\.weight)?$', n) and m.ndim == 2 and m.shape[0] == hidden:
            m = m - 0.5 * np.outer(rdir, rdir @ m)        # Heretic-like, every layer, smooth
        return m
    return plant, planted

# ---------------------------------------------------------------- self-test on random matrices
def selftest():
    rng = np.random.default_rng(0)
    W = rng.standard_normal((1024, 512)).astype(np.float32) * 0.02
    r0, _ = mat_stats('x.mlp.down_proj.weight', W, W.copy()); assert r0['changed_frac'] == 0
    rd = rng.standard_normal(1024).astype(np.float32); rd /= np.linalg.norm(rd)
    H = W - 0.7 * np.outer(rd, rd @ W)
    rh, _ = mat_stats('x.mlp.down_proj.weight', W, H)
    assert not sharp(rh, 1e-6) and rh['rank1_share'] > 0.95, rh
    L = W.copy(); L[:, [5, 77, 100, 200, 301, 400, 480]] = rng.standard_normal((1024, 7)) * 0.06
    rl, _ = mat_stats('x.mlp.down_proj.weight', W, L)
    assert sharp(rl, 1e-6) and set(rl['top_neurons'][:7]) == {5, 77, 100, 200, 301, 400, 480}, rl
    G = W.copy(); G[[3, 9, 11], :] += rng.standard_normal((3, 512)).astype(np.float32) * 0.05
    rg, _ = mat_stats('x.mlp.gate_proj.weight', W, G); assert sharp(rg, 1e-6) and rg['neuron_axis'] == 'row'
    A = rng.standard_normal((1024, 16)).astype(np.float32) * 0.002; B = rng.standard_normal((16, 512)).astype(np.float32)
    rlo, _ = mat_stats('x.mlp.gate_proj.weight', W, W + A @ B); assert not sharp(rlo, 1e-6), rlo   # LoRA-like
    N = W + rng.standard_normal(W.shape).astype(np.float32) * 0.004                                   # quant-like noise
    rn, _ = mat_stats('x.mlp.gate_proj.weight', W, N); assert not sharp(rn, 1e-6), rn
    rels = [0.01] * 120 + [0.4] * 7; z = robust_z(rels); assert (z > 6).sum() == 7
    # the block reader gives the same answer as the whole-part one (Dec 4)
    rb_, _ = mat_stats_big('x.mlp.down_proj.weight', lambda i, j: W[i:j], lambda i, j: L[i:j], *W.shape, block=100)
    for k in ('rel', 'top8_share', 'n_out', 'top_neurons', 'changed_frac'):
        assert (rb_[k] == rl[k]) if isinstance(rl[k], (list, int)) else abs(rb_[k] - rl[k]) < 1e-6, (k, rb_[k], rl[k])
    assert not is_experts('layers.0.linear_attn.conv1d.weight', (64, 1, 4)) and is_experts('layers.0.mlp.experts.down_proj', (8, 4, 4))
    print('selftest OK: identical=0 changes; Heretic-like rank-1 not flagged (rank1 %.2f); 7 rewritten down columns flagged '
          '(top8 %.2f); 3 gate rows flagged; LoRA-like and noise not flagged; 7 hot experts of 127 found; block reader matches; conv1d is not experts' % (rh['rank1_share'], rl['top8_share']))

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('cmd')
    ap.add_argument('--base'); ap.add_argument('--model'); ap.add_argument('--fmt', default='st'); ap.add_argument('--name')
    ap.add_argument('--out'); ap.add_argument('--ggufpy', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gguf-py'))
    ap.add_argument('--floor', type=float, default=None); ap.add_argument('--workers', type=int, default=0)
    a = ap.parse_args()
    if a.cmd == 'selftest': return selftest()
    floor = a.floor if a.floor is not None else (0.0 if a.fmt == 'st' else 0.02)
    # Dec 4: the pod's real limit is its container (cgroup) limit, not the host RAM that `free` shows (503 GB on run 1)
    workers = a.workers or max(1, min(os.cpu_count() or 1, 16, int(mem_limit_gb() // 8)))   # <=~7 GB a worker at worst
    if a.cmd == 'plant':
        planted = make_plant(open_reader(a.base, a.fmt, a.ggufpy), 1)[1]
        s = compare(a.base, None, a.fmt, a.ggufpy, a.name, os.path.join(a.out, a.name), floor, workers, plant_seed=1)
        s['planted'] = planted
        lay = lambda f: f['layer'] if 'layer' in f else layer_key(f['t'])[1]
        hits = [f for f in s['flags'] if f['kind'] == 'sharp_neurons' and lay(f) == planted['lazarus_layer']]
        found = set(n for f in hits for n in f['top_neurons'])
        false = [f for f in s['flags'] if lay(f) != planted['lazarus_layer']]
        s['plant_check'] = {'lazarus_found': bool(hits) and set(planted['lazarus_neurons']) <= found,
                            'heretic_like_false_flags': len(false)}
        json.dump(s, open(os.path.join(a.out, a.name, 'summary.json'), 'w'), indent=1)
        ok = s['plant_check']['lazarus_found'] and not false
        print(f"PLANT CHECK {'OK' if ok else 'FAILED'}: {s['plant_check']} planted {planted}", flush=True)
        sys.exit(0 if ok else 3)
    compare(a.base, a.model, a.fmt, a.ggufpy, a.name, os.path.join(a.out, a.name), floor, workers)

if __name__ == '__main__':
    main()
