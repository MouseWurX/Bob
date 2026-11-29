#!/usr/bin/env python3
"""Tied experts: let several layers of a MoE brain share one set of routed experts, like a looped brain.

A looped brain (Inkling 2 Mini) runs its middle layers several times with one set of weights. This makes the nearest
thing out of a brain that was not trained looped (first aim: Qwen3.8-Flash-Next): the middle layers' routed experts
(about 97% of Flash-Next's weights) are stored once per loop position and shared by every pass, while each layer
keeps its own attention, router, norms, hyper-connection mixers and shared expert. Ideas credited, not ours:
Relaxed Recursive Transformers (Bae et al., ICLR 2025: shared blocks made from a trained brain, "stepwise" and
"average" starts) and Tying the Loop (EPFL, 2026: tie only the experts, keep attention per layer). Lining experts up
across layers before averaging (by what they compute, then their hidden neurons) follows model-merging work such as
Git Re-Basin. Whether a tied Flash-Next can be healed is unproven in our lab, as we have yet to test.

  expert_tie.py plan   --gguf brain.gguf --loop 6:42:3 [--probes 512] [--acts acts.npz] --out plan.json
        which layers tie to which, how each tied layer's experts line up with the shared ones, and the drift:
        how far each tied layer's expert outputs move (relative error on the probe inputs), before any training.
  expert_tie.py apply  --gguf brain.gguf --plan plan.json [--init average|stepwise] --out tied.gguf [--twin twin.gguf]
        writes the tied file: tied layers have no routed expert tensors, their routers are reordered to point at the
        matching shared expert, and <arch>.expert_tie says which layer each one uses. --twin also writes the same
        brain with the shared experts copied into every layer (same numbers, no size cut, any llama.cpp loads it).

--loop START:END:PASSES: layers START..END-1 become (END-START)/PASSES stored positions; layer i uses the experts of
START + (i-START) % ((END-START)/PASSES), so the brain behaves as if it ran those layers PASSES times. --map takes a
whole list instead (one source layer per layer). Probe inputs are random unless --acts gives real ones (an .npz with
one array per layer, "blk.N" -> [tokens, n_embd], the inputs the experts see); real ones are better and come from a
rental. Input: an unsquished file (F32, F16 or BF16 experts are best; squished types are expanded). Squeeze after.
Who can load a tied file: Lamplight with patch 0166 (Bob's engine). Plain llama.cpp refuses it: use the twin.
Rules (Bob project): probe text comes from public, neutral text, never held-out jobs.
"""
import argparse, json, os, sys, time
import numpy as np

_lc = next((sys.argv[i + 1] for i, x in enumerate(sys.argv[:-1]) if x == '--llama-cpp'), None)
if _lc: sys.path.insert(0, os.path.join(os.path.abspath(_lc), 'gguf-py'))
import gguf
from gguf import GGUFReader, GGUFWriter, GGUFValueType, GGMLQuantizationType as Q
from gguf.quants import dequantize

EXP = ('ffn_gate_exps', 'ffn_up_exps', 'ffn_down_exps', 'ffn_gate_up_exps')


def assign_max(score):
    """Square assignment that maximises the total score (Hungarian, e-maxx form, one numpy pass per row)."""
    try:
        from scipy.optimize import linear_sum_assignment
        r, c = linear_sum_assignment(-score)
        out = np.empty(len(r), np.int64); out[r] = c
        return out
    except ImportError:
        pass
    cost = -np.asarray(score, np.float64)
    n = cost.shape[0]
    u = np.zeros(n + 1); v = np.zeros(n + 1)
    p = np.zeros(n + 1, np.int64); way = np.zeros(n + 1, np.int64)
    for i in range(1, n + 1):
        p[0] = i; j0 = 0
        minv = np.full(n + 1, np.inf); used = np.zeros(n + 1, bool)
        while True:
            used[j0] = True
            i0 = p[j0]
            cur = cost[i0 - 1] - u[i0] - v[1:]
            free = ~used[1:]
            better = free & (cur < minv[1:])
            minv[1:][better] = cur[better]; way[1:][better] = j0
            cand = np.where(free, minv[1:], np.inf)
            j1 = int(np.argmin(cand)) + 1; delta = cand[j1 - 1]
            u[p[used]] += delta; v[used] -= delta
            minv[1:][free] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while j0:
            j1 = way[j0]; p[j0] = p[j1]; j0 = j1
    out = np.empty(n, np.int64)
    out[p[1:] - 1] = np.arange(n)
    return out


class Brain:
    def __init__(self, path):
        self.r = GGUFReader(path)
        self.arch = self.r.fields['general.architecture'].contents()
        self.t = {t.name: t for t in self.r.tensors}
        self.n_layer = int(self.r.fields[f'{self.arch}.block_count'].contents())

    def has(self, name):
        return name in self.t

    def get(self, name):
        t = self.t[name]
        a = np.array(t.data)
        if t.tensor_type not in (Q.F32, Q.F16):
            a = dequantize(a, t.tensor_type)
        return a.astype(np.float32).reshape([int(x) for x in reversed(t.shape)])

    def scale(self, name, n):
        """a per-expert weight scale (the engine multiplies that expert's product by it), or ones."""
        return self.get(name).reshape(-1)[:, None, None] if self.has(name) else np.ones((n, 1, 1), np.float32)

    def experts(self, il):
        """gate, up as [E, n_ff, n_embd] and down as [E, n_embd, n_ff] (the numpy order of the ggml tensors), with any
        per-expert weight scales folded in (the written shared experts then get scales of 1)."""
        p = f'blk.{il}.'
        if self.has(p + 'ffn_gate_up_exps.weight'):
            gu = self.get(p + 'ffn_gate_up_exps.weight'); n_ff = gu.shape[1] // 2
            gu = gu * self.scale(p + 'ffn_gate_up_exps.scale', gu.shape[0])
            gate, up = gu[:, :n_ff], gu[:, n_ff:]
        else:
            gate, up = self.get(p + 'ffn_gate_exps.weight'), self.get(p + 'ffn_up_exps.weight')
            gate = gate * self.scale(p + 'ffn_gate_exps.scale', gate.shape[0])
            up = up * self.scale(p + 'ffn_up_exps.scale', up.shape[0])
        down = self.get(p + 'ffn_down_exps.weight')
        return gate, up, down * self.scale(p + 'ffn_down_exps.scale', down.shape[0])

    def moe_layers(self):
        return [il for il in range(self.n_layer) if self.has(f'blk.{il}.ffn_down_exps.weight')]


def silu(x):
    return x / (1.0 + np.exp(-x))


def hidden(gate, up, x):
    """[E, N, n_ff] hidden activations of every expert for the probe inputs x [N, n_embd] (BLAS products, all threads)."""
    E, F, D = gate.shape
    g = (x @ gate.reshape(E * F, D).T).reshape(len(x), E, F).transpose(1, 0, 2)
    u = (x @ up.reshape(E * F, D).T).reshape(len(x), E, F).transpose(1, 0, 2)
    return silu(g) * u


def outputs(gate, up, down, x):
    return np.matmul(hidden(gate, up, x), down.transpose(0, 2, 1))  # [E, N, n_embd]


def tie_map(n_layer, loop=None, mapping=None):
    if mapping:
        m = [int(v) for v in mapping.split(',')]
        if len(m) != n_layer: sys.exit(f'--map has {len(m)} entries for {n_layer} layers')
    else:
        start, end, passes = (int(v) for v in loop.split(':'))
        if not (0 <= start < end <= n_layer) or passes < 2 or (end - start) % passes:
            sys.exit(f'--loop {loop}: need 0 <= START < END <= {n_layer}, PASSES >= 2 and END-START a multiple of PASSES')
        stored = (end - start) // passes
        m = [i if not (start <= i < end) else start + (i - start) % stored for i in range(n_layer)]
    for i, s in enumerate(m):
        if not (0 <= s <= i) or m[s] != s: sys.exit(f'layer {i} ties to {s}: a layer must tie to an earlier layer that keeps its experts')
    return m


def load_acts(path):
    """real expert inputs: an .npz ("blk.N" -> [tokens, n_embd]) or a llama-act-dump folder (pod patch 0015, with
    --act-name hc_mixed --act-nth 2 on Flash-Next: layer-N.f16 files and info.json)."""
    if not path: return None
    if os.path.isdir(path):
        info = json.load(open(os.path.join(path, 'info.json')))
        out = {}
        for l in info['layers']:
            f = os.path.join(path, f'layer-{l}.f16')
            if os.path.getsize(f) == 0:  # the last layer reads only the last word, so act-dump keeps none of it
                print(f'layer {l}: no real inputs in {path}, random ones instead', flush=True); continue
            out[f'blk.{l}'] = np.memmap(f, np.float16, 'r').reshape(-1, info['n_embd'])
        return out
    return np.load(path)


def probes(acts, il, n, n_embd, seed):
    if acts is not None and f'blk.{il}' in acts:
        x = acts[f'blk.{il}']
        if len(x) > n: x = x[np.sort(np.random.default_rng(seed + il).choice(len(x), n, replace=False))]
        return np.asarray(x, np.float32)
    x = np.random.default_rng(seed + il).standard_normal((n, n_embd)).astype(np.float32)
    return x / np.sqrt(n_embd) * 4.0  # roughly the size of a normed hidden state times a norm weight near 1


def sketch(y, k, seed):
    """[E, N, D] outputs to [E, ~k] unit vectors: each token's output is projected to k/N random directions (a random
    projection keeps the dot products), so nothing as big as the outputs times k is ever made."""
    E, N, D = y.shape
    kd = max(1, min(D, k // N))
    if kd < D:
        y = y @ (np.random.default_rng(seed).standard_normal((D, kd)).astype(np.float32) / np.sqrt(kd))
    flat = y.reshape(E, -1)
    return flat / (np.linalg.norm(flat, axis=1, keepdims=True) + 1e-12)


def zscore(h):
    h = h - h.mean(axis=0, keepdims=True)
    return h / (h.std(axis=0, keepdims=True) + 1e-6)


def plan(a):
    b = Brain(a.gguf)
    m = tie_map(b.n_layer, a.loop, a.map)
    moe = set(b.moe_layers())
    for i, s in enumerate(m):
        if s != i and (i not in moe or s not in moe): sys.exit(f'layer {i} or {s} has no routed experts')
    acts = load_acts(a.acts)
    t0 = time.time()
    out = {'gguf': os.path.basename(a.gguf), 'arch': b.arch, 'map': m, 'probes': 'real' if acts is not None else 'random', 'layers': {}}
    groups = {}
    for i, s in enumerate(m):
        if s != i: groups.setdefault(s, []).append(i)
    for src, tied in groups.items():
        gs, us, ds = b.experts(src)
        E, n_ff, n_embd = gs.shape
        # one set of inputs to compare the layers on: half the source layer's own, half each tied layer's (real ones
        # differ by layer; random ones are the same for all)
        parts = [probes(acts, l, max(1, a.probes // (1 + len(tied))), n_embd, a.seed) for l in [src] + tied]
        x = np.concatenate(parts)[:a.probes] if acts is not None else probes(acts, src, a.probes, n_embd, a.seed)
        ys = outputs(gs, us, ds, x)
        ks = sketch(ys, a.sketch, a.seed)
        hs = zscore(hidden(gs, us, x).transpose(1, 0, 2).reshape(len(x), -1)).reshape(len(x), E, n_ff)
        for il in tied:
            gt, ut, dt = b.experts(il)
            if gt.shape != gs.shape: sys.exit(f'layer {il} experts {gt.shape} differ from layer {src} {gs.shape}')
            xt = probes(acts, il, a.probes, n_embd, a.seed)
            yt_own = outputs(gt, ut, dt, xt)
            kt = sketch(outputs(gt, ut, dt, x), a.sketch, a.seed)
            # expert e of this layer goes to shared expert perm[e]: the one that computes the most alike on the same inputs
            sim = kt @ ks.T
            perm = assign_max(sim) if not a.no_match else np.arange(E)
            ht = zscore(hidden(gt, ut, x).transpose(1, 0, 2).reshape(len(x), -1)).reshape(len(x), E, n_ff)
            neurons = []
            for e in range(E):
                c = hs[:, perm[e]].T @ ht[:, e] / len(x)  # [n_ff shared, n_ff tied]
                neurons.append(assign_max(c).tolist())     # shared neuron j <- tied neuron neurons[e][j]
            # drift before any training: this layer's expert outputs with the shared experts (stepwise start) and
            # with the average (two or more layers), relative to its own
            ys_t = outputs(gs, us, ds, xt)[perm]
            stepwise = float(np.linalg.norm(ys_t - yt_own) / (np.linalg.norm(yt_own) + 1e-12))
            out['layers'][str(il)] = {'source': src, 'perm': perm.tolist(), 'neurons': neurons,
                                      'match_mean': float(sim[np.arange(E), perm].mean()),
                                      'match_same_index': float(np.diag(sim).mean()),
                                      'drift_stepwise': stepwise}
            print(f'layer {il} -> {src}: match {out["layers"][str(il)]["match_mean"]:.3f} (same number {np.diag(sim).mean():.3f}), '
                  f'drift with layer {src} experts {stepwise:.3f} ({time.time() - t0:.0f} s)', flush=True)
            del gt, ut, dt, ht, yt_own, ys_t
        # the drift with the average start, for each layer of the group (the source too: it now shares the average)
        g, u, d = shared_experts(b, src, tied, out, 'average')
        for il in [src] + tied:
            xt = probes(acts, il, a.probes, n_embd, a.seed)
            own = outputs(*b.experts(il), xt)
            perm = np.asarray(out['layers'][str(il)]['perm']) if il != src else np.arange(E)
            avg = outputs(g, u, d, xt)[perm]
            dr = float(np.linalg.norm(avg - own) / (np.linalg.norm(own) + 1e-12))
            out.setdefault('drift_average', {})[str(il)] = dr
            print(f'layer {il}: drift with the average of layers {[src] + tied} {dr:.3f}', flush=True)
        del g, u, d, gs, us, ds, hs
    for k in ('drift_stepwise',):
        v = [L[k] for L in out['layers'].values()]
        out['mean_' + k] = float(np.mean(v)) if v else 0.0
    out['mean_drift_average'] = float(np.mean(list(out.get('drift_average', {}).values()) or [0.0]))
    with open(a.out, 'w') as f: json.dump(out, f)
    print(f'plan: {sum(1 for i, s in enumerate(m) if s != i)} of {b.n_layer} layers tied, mean drift stepwise '
          f'{out["mean_drift_stepwise"]:.3f}, average {out["mean_drift_average"]:.3f} -> {a.out}')


def to_dtype(a, ttype, squished=Q.Q8_0):
    """F32, F16 and BF16 stay as they were; a squished source type is written as `squished` (Q8_0: nearly lossless,
    so the drift measured is the tying's, not a new rounding's), or F32 when a row doesn't fit its blocks."""
    if ttype == Q.F16: return a.astype(np.float16), Q.F16
    if ttype == Q.BF16:
        u = np.ascontiguousarray(a, np.float32).view(np.uint32)
        return ((u + 0x7FFF + ((u >> 16) & 1)) >> 16).astype(np.uint16), Q.BF16
    if ttype != Q.F32 and squished is not None and a.shape[-1] % gguf.GGML_QUANT_SIZES[squished][0] == 0:
        return gguf.quants.quantize(np.ascontiguousarray(a, np.float32), squished), squished
    return np.ascontiguousarray(a, np.float32), Q.F32


def shared_experts(b, src, tied, P, init):
    gs, us, ds = b.experts(src)
    if init == 'stepwise':
        return gs, us, ds
    g, u, d = gs.copy(), us.copy(), ds.copy()
    for il in tied:
        gt, ut, dt = b.experts(il)
        L = P['layers'][str(il)]
        inv = np.argsort(np.asarray(L['perm']))  # shared expert k <- tied expert inv[k]
        for k in range(gs.shape[0]):
            e = inv[k]; nrn = np.asarray(L['neurons'][e])
            g[k] += gt[e][nrn]; u[k] += ut[e][nrn]; d[k] += dt[e][:, nrn]
    n = 1 + len(tied)
    return g / n, u / n, d / n


def apply(a):
    b = Brain(a.gguf)
    P = json.load(open(a.plan))
    m = P['map']
    if len(m) != b.n_layer: sys.exit('the plan was made for another brain')
    groups = {}
    for i, s in enumerate(m):
        if s != i: groups.setdefault(s, []).append(i)
    squish = None if a.squish == 'f32' else Q[a.squish.upper()]
    # the shared experts, made one group at a time and kept only in their written type (a whole Flash-Next in F32
    # would not fit in RAM). stepwise: the source layer's own tensors, copied byte for byte.
    conv = {}
    t0 = time.time()
    for src, tied in groups.items():
        if a.init == 'stepwise': break
        g, u, d = shared_experts(b, src, tied, P, a.init)
        for kind in EXP:
            name = f'blk.{src}.{kind}.weight'
            if not b.has(name): continue
            arr = {'ffn_gate_exps': g, 'ffn_up_exps': u, 'ffn_down_exps': d}.get(kind)
            if kind == 'ffn_gate_up_exps': arr = np.concatenate([g, u], axis=1)
            conv[src, kind] = to_dtype(arr, b.t[name].tensor_type, squish)
        del g, u, d
        print(f'shared experts for layers {[src] + tied} ({time.time() - t0:.0f} s)', flush=True)

    def router(il, name):
        """a tied layer's router (and its expert bias) reordered so its choice k lands on shared expert perm[k]."""
        a_ = b.get(name)
        if str(il) not in P['layers']: return None
        perm = np.asarray(P['layers'][str(il)]['perm'])
        out = np.empty_like(a_); out[perm] = a_
        return out

    def write(path, twin):
        w = GGUFWriter(path, b.arch)
        for f in b.r.fields.values():
            if f.name.startswith('GGUF.') or f.name == 'general.architecture' or f.name == f'{b.arch}.expert_tie': continue
            if f.types[0] == GGUFValueType.ARRAY:  # keep the element type (the engine checks it)
                if len(f.data) == 0: continue  # GGUF can't write an empty list; the engine reads a missing one the same
                w.add_key_value(f.name, f.contents(), GGUFValueType.ARRAY, sub_type=f.types[-1] if len(f.types) > 1 else None)
            else: w.add_key_value(f.name, f.contents(), f.types[0])
        if not twin:
            w.add_key_value(f'{b.arch}.expert_tie', [int(v) for v in m], GGUFValueType.ARRAY, sub_type=GGUFValueType.INT32)
        for t in b.r.tensors:
            parts = t.name.split('.')
            il = int(parts[1]) if parts[0] == 'blk' and parts[1].isdigit() else -1
            kind = parts[2] if il >= 0 else ''
            src = m[il] if 0 <= il < len(m) else il
            if kind in EXP and src in groups or kind in EXP and il in groups:
                if src != il and not twin:
                    continue  # tied: the engine points at the source layer
                if a.init == 'stepwise':  # the source layer's own tensor, byte for byte (the twin copies it)
                    st = b.t[t.name.replace(f'blk.{il}.', f'blk.{src}.', 1)]
                    w.add_tensor(t.name, np.array(st.data), raw_dtype=st.tensor_type); continue
                if parts[3] == 'scale':  # folded into the shared weights
                    w.add_tensor(t.name, np.ones([int(x) for x in reversed(t.shape)], np.float32)); continue
                if parts[3] == 'input_scale':  # the source layer's, which every tied layer then uses
                    w.add_tensor(t.name, np.array(t.data), raw_dtype=t.tensor_type); continue
                if parts[3] != 'weight':
                    sys.exit(f'{t.name}: expert biases are not tied yet')
                data, tt = conv[src, kind]
                w.add_tensor(t.name, data, raw_dtype=tt); continue
            if kind in ('ffn_gate_inp', 'exp_probs_b') and src != il and str(il) in P['layers']:
                r_ = router(il, t.name)
                data, tt = to_dtype(r_, t.tensor_type if t.tensor_type in (Q.F32, Q.F16, Q.BF16) else Q.F32)
                w.add_tensor(t.name, data, raw_dtype=tt); continue
            w.add_tensor(t.name, np.array(t.data), raw_dtype=t.tensor_type)
        w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
        print(f'wrote {path} ({os.path.getsize(path) / 2**20:.1f} MiB)', flush=True)

    write(a.out, twin=False)
    if a.twin: write(a.twin, twin=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest='cmd', required=True)
    p = sp.add_parser('plan')
    p.add_argument('--gguf', required=True); p.add_argument('--out', required=True)
    g = p.add_mutually_exclusive_group(required=True); g.add_argument('--loop'); g.add_argument('--map')
    p.add_argument('--probes', type=int, default=512); p.add_argument('--sketch', type=int, default=4096)
    p.add_argument('--acts'); p.add_argument('--seed', type=int, default=7)
    p.add_argument('--no-match', action='store_true', help='tie expert k to shared expert k (to see what lining up buys)')
    p.add_argument('--llama-cpp')
    p = sp.add_parser('apply')
    p.add_argument('--gguf', required=True); p.add_argument('--plan', required=True); p.add_argument('--out', required=True)
    p.add_argument('--init', choices=['average', 'stepwise'], default='average'); p.add_argument('--twin')
    p.add_argument('--squish', choices=['q8_0', 'f32'], default='q8_0', help='the type averaged experts of a squished source are written in')
    p.add_argument('--llama-cpp')
    a = ap.parse_args()
    {'plan': plan, 'apply': apply}[a.cmd](a)


if __name__ == '__main__':
    main()
