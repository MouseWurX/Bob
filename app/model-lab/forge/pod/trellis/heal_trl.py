#!/usr/bin/env python3
"""Heal a trellis-coded brain against the full one (Nov 29 2026; the owner: "we wanted to heal it with real work right?").

What is healed: each coded tensor's two side vectors, the per-column scale before the Hadamard turn (trellis_pre) and
the per-row scale after it (trellis_post), per expert for expert blocks. They are plain float32 in the file, so a
healed brain is the same size and the same speed, and Lamplight runs it as it is (Lamplight refuses LoRA add-ons on
trellis-coded brains, so an add-on would need an engine change first). This is the sign/scale fine-tune of QuIP#
(Tseng et al. 2024), on the trellis codes of QTIP (Tseng et al. 2024b): the codes stay as they are.

How: the full brain (Hugging Face, BF16) first reads the heal text and its top --topk next-word odds at every position
are kept (the teacher). Then its coded weights are swapped for the coded ones, written as
    W = diag(post) . R0 . A . diag(pre),   A = R1(decoded codes)  (as trl_quant.dequantize)
and only log-scales on pre and post learn (pre = pre0 * exp(a), post = post0 * exp(b), starting at the coded file),
to match the teacher's odds (KL over its top-k, renormalised), over every position.
The text: the calibration text (Bob's tool work + wikitext, never held-out jobs, never the tool-work test text).

  heal_trl.py --model hf_bf16/ --codes codes-part-yaqa/ --gguf ref.gguf --text calib.txt --out codes-heal/
      [--ctx 512 --chunks 128 --topk 32 --lr 1e-3 --epochs 1 --devices 2 --eval-chunks 8]
Writes --out: the same .npz files with new pre and post (words untouched), heal-report.json (KL on held-back chunks
before and after, per step losses). trl_write.py turns --out into a GGUF as usual.
"""
import argparse, glob, json, math, os, re, sys, time, types

import numpy as np
import torch
import torch.nn.functional as F

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hess_hf as H  # noqa: E402
import trl_codec as C  # noqa: E402
from trl_quant import rht  # noqa: E402


def load_codes(d):
    return {os.path.basename(p)[:-4]: dict(np.load(p)) for p in sorted(glob.glob(os.path.join(d, "*.npz")))}


def decode_A(z):
    """A = R1(decoded codes) [N, K] (or [E, N, K]) as float32 torch, and (pre0, post0, b0) for the forward"""
    k, K, N, E = int(z["k"]), int(z["K"]), int(z["N"]), int(z.get("E", 0))
    desc = [int(x) for x in z["desc"]]
    if desc[0] not in (0, 1) or desc[3] not in (0, 1): raise SystemExit(f"heal_trl: side kind {desc} is not one this heal knows")
    b0 = desc[1] if desc[0] == 1 else 0; b1 = desc[4] if desc[3] == 1 else 0
    w = np.asarray(z["words"], np.uint32)
    def one(words, s16): return rht(torch.from_numpy(C.decode(words, k, K, N, s16)).double(), 1, b1).float()
    if E:
        per = K * N * k // 32
        A = torch.stack([one(w[e * per:(e + 1) * per], z["s16"][e]) for e in range(E)])
    else:
        A = one(w, z["s16"])
    return A, torch.from_numpy(np.asarray(z["pre"], np.float32)), torch.from_numpy(np.asarray(z["post"], np.float32)), b0


class Sides(torch.nn.Module):
    """the learned log-scales of one coded tensor (per expert for blocks)"""
    def __init__(self, pre0, post0, b0, dev):
        super().__init__()
        self.register_buffer("pre0", pre0.to(dev)); self.register_buffer("post0", post0.to(dev)); self.b0 = b0
        self.a = torch.nn.Parameter(torch.zeros_like(self.pre0)); self.b = torch.nn.Parameter(torch.zeros_like(self.post0))
    def pre(self, e=None): return (self.pre0 * self.a.exp()) if e is None else (self.pre0[e] * self.a[e].exp())
    def post(self, e=None): return (self.post0 * self.b.exp()) if e is None else (self.post0[e] * self.b[e].exp())


def coded_linear(x, A, s, e=None):
    """y = post . R0 . A . (pre . x), A in the module's dtype"""
    z = F.linear((x.float() * s.pre(e)).to(A.dtype), A)
    return (rht(z.float(), -1, s.b0) * s.post(e)).to(x.dtype)


def linear_forward(self, x):
    col = getattr(self, "_col", None)  # 1 Dec: a GGUF tensor whose columns the converter reordered (hess_hf.COL_PERM)
    return coded_linear(x if col is None else x.index_select(-1, col), self.weight, self._sides)


def experts_forward(self, hidden_states, top_k_index, top_k_weights):
    """as hess_hf.recording_forward (transformers' eager experts loop), with the coded parts' side vectors"""
    final = torch.zeros_like(hidden_states, dtype=torch.float32)
    with torch.no_grad():
        mask = F.one_hot(top_k_index, num_classes=self.num_experts + 1).permute(2, 1, 0)
        hit = torch.greater(mask.sum(dim=(-1, -2)), 0).nonzero()
    act = self._apply_gate if hasattr(self, "_apply_gate") else (lambda gu: self.act_fn(gu.chunk(2, dim=-1)[0]) * gu.chunk(2, dim=-1)[1])
    sg, sd = self._sides.get("gate_up_proj"), self._sides.get("down_proj")
    for e in hit:
        e = int(e[0])
        if e == self.num_experts: continue
        pos, tok = torch.where(mask[e])
        x = hidden_states[tok]
        gu = coded_linear(x, self.gate_up_proj[e], sg, e) if sg is not None else F.linear(x, self.gate_up_proj[e])
        h = act(gu)
        y = coded_linear(h, self.down_proj[e], sd, e) if sd is not None else F.linear(h, self.down_proj[e])
        final.index_add_(0, tok, (y * top_k_weights[tok, pos, None]).to(final.dtype))
    return final.to(hidden_states.dtype)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True); ap.add_argument("--codes", required=True); ap.add_argument("--gguf", required=True)
    ap.add_argument("--text", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--ctx", type=int, default=512); ap.add_argument("--chunks", type=int, default=128); ap.add_argument("--eval-chunks", type=int, default=8)
    ap.add_argument("--topk", type=int, default=32); ap.add_argument("--lr", type=float, default=3e-4); ap.add_argument("--epochs", type=int, default=1)
    # canary 4 (30 Nov): learning KL fell 0.19 -> 0.008 while held-back KL rose 0.042 -> 0.047 (it learned the text by
    # heart); the held-back KL is now measured along the way and the side vectors at its lowest point are the ones kept
    ap.add_argument("--checks", type=int, default=8, help="held-back measurements during the run (the best point is kept)")
    # the owner, 30 Nov ("should we reconsider the drift rule?"): a heal on Bob's real work may drift from plain text on
    # purpose. It checks itself on Bob tool chats it never learns from (--check-text), and plain text is only a loose
    # ceiling (--ceiling-text, at most --ceiling times its drift before the heal); Bob's held-out jobs decide after.
    ap.add_argument("--check-text", default=None, help="held-back chunks from this text instead of from --text")
    ap.add_argument("--ceiling-text", default=None); ap.add_argument("--ceiling", type=float, default=1.10)
    ap.add_argument("--devices", type=int, default=1); ap.add_argument("--attn", default="sdpa"); a = ap.parse_args()
    t0 = time.time(); os.makedirs(a.out, exist_ok=True)
    from transformers import AutoTokenizer
    cuda = torch.cuda.is_available()
    kw = {"dtype": torch.bfloat16 if cuda else torch.float32}
    if cuda and a.devices > 1:
        kw["device_map"] = "balanced"; kw["max_memory"] = {i: int(torch.cuda.mem_get_info(i)[0] * 0.7) for i in range(a.devices)}
        if not H.p2p_check()[1]: H.host_copies(); print("heal_trl: card-to-card copies are wrong here: copies go through the processor", flush=True)
    m = H.load_model(a.model, kw, a.attn)
    if cuda and a.devices <= 1: m = m.to("cuda:0")
    m.eval(); [p.requires_grad_(False) for p in m.parameters()]
    if hasattr(m.config, "use_cache"): m.config.use_cache = False
    H.expert_modules_cache.update(H.expert_modules(m))
    lin, exps = H.match_names(m, a.gguf)
    codes = load_codes(a.codes)
    by_g = {g: n for n, g in lin.items()}; by_ge = {g: (n, part) for n, d in exps.items() for part, g in d.items() if isinstance(g, str)}
    # 3 Dec: expert tensors split from one HF block (hess_hf match_segments: gate_up_proj -> ffn_gate_exps + ffn_up_exps)
    # and fused linears (hess_hf.SEGS) have no single HF weight to heal; coded ones are named below as unknown, not a crash
    unknown = [g for g in codes if g not in by_g and g not in by_ge]
    if unknown: raise SystemExit(f"heal_trl: {len(unknown)} coded tensors match no weight of the brain, e.g. {unknown[:2]}")
    tok = AutoTokenizer.from_pretrained(a.model, trust_remote_code=__import__("os").environ.get("BOB_TRC_TOK") == "1")  # Dec 4: Qwen 4 ships a custom tokenizer; the model class stays transformers' own
    cut = lambda path, k: (lambda t: [t[c * a.ctx:(c + 1) * a.ctx][None] for c in range(min(k, len(t) // a.ctx))])(torch.tensor(tok(open(path, encoding="utf-8").read())["input_ids"]))
    dev0 = next(m.parameters()).device
    chk = cut(a.check_text, a.eval_chunks) if a.check_text and os.path.exists(a.check_text) and os.path.getsize(a.check_text) > 0 else []
    # 1 Dec (WickTrim canary 2: the one held-back chat was ~250 words, under one chunk): too short a check text means the
    # check comes from --text instead, as when there is none
    if a.check_text and not chk: print(f"heal_trl: --check-text is under one chunk of {a.ctx}: held back from --text instead", flush=True)
    if chk:
        chunks = cut(a.text, a.chunks); n_tr = len(chunks); chunks += chk
        if n_tr < 1 or len(chunks) == n_tr: raise SystemExit(f"heal_trl: --text ({n_tr} chunks) or --check-text ({len(chunks) - n_tr}) is too short for chunks of {a.ctx}")
        train = list(range(n_tr)); ev = set(range(n_tr, len(chunks)))
    else:
        chunks = cut(a.text, a.chunks + a.eval_chunks)
        # 30 Nov (inkcan5 stopped here: 3395 words of passed jobs = 6 chunks of 512, short of 8 held back + 1): with little
        # text, hold back a quarter (at least 1) instead of stopping the whole run; under 2 chunks there is nothing to learn
        if len(chunks) < 2: raise SystemExit(f"heal_trl: the text is too short ({len(chunks)} chunk(s) of {a.ctx} words; 2 at least)")
        if len(chunks) < a.eval_chunks + 1:
            print(f"heal_trl: only {len(chunks)} chunks of {a.ctx}: {max(1, len(chunks) // 4)} held back instead of {a.eval_chunks}", flush=True)
            a.eval_chunks = max(1, len(chunks) // 4)
        # every eval_every'th chunk is held back (measured, never learned from)
        ev = set(range(0, len(chunks), max(1, len(chunks) // a.eval_chunks))[:a.eval_chunks]); train = [c for c in range(len(chunks)) if c not in ev]
    ceil = set()
    if a.ceiling_text: k0 = len(chunks); chunks += cut(a.ceiling_text, a.eval_chunks); ceil = set(range(k0, len(chunks)))
    n = len(chunks)

    # 1. the teacher: the full brain's top-k odds at every position
    teach = {}
    with torch.no_grad():
        for c in range(n):
            lp = F.log_softmax(m(input_ids=chunks[c].to(dev0)).logits.float()[0], -1)
            v, i = lp.topk(a.topk, -1); teach[c] = (v.half().cpu(), i.int().cpu())
    print(f"heal_trl: teacher read {n} chunks of {a.ctx} ({time.time() - t0:.0f} s)", flush=True)

    # 2. the student: coded weights in, side vectors learnable
    sides = []
    for g, z in codes.items():
        A, pre0, post0, b0 = decode_A(z)
        if g in by_g:
            mod = m.get_submodule(by_g[g]); dv = mod.weight.device
            mod.weight.data.copy_(A.to(mod.weight.dtype)); mod._sides = Sides(pre0, post0, b0, dv)
            if by_g[g] in H.COL_PERM: mod._col = H.COL_PERM[by_g[g]].to(dv)
            mod.forward = types.MethodType(linear_forward, mod); sides.append((g, mod._sides))
        else:
            name, part = by_ge[g]; mod = H.expert_modules_cache[name]; p = getattr(mod, part); dv = p.device
            p.data.copy_(A.to(p.dtype))
            if not hasattr(mod, "_sides"): mod._sides = {}; mod.forward = types.MethodType(experts_forward, mod)
            mod._sides[part] = Sides(pre0, post0, b0, dv); sides.append((g, mod._sides[part]))
        del A
    params = [p for _, s in sides for p in (s.a, s.b)]
    print(f"heal_trl: {len(sides)} coded tensors in, {sum(p.numel() for p in params)} side values learn ({time.time() - t0:.0f} s)", flush=True)

    def kl(c):
        v, i = teach[c]; dv = m.get_output_embeddings().weight.device if m.get_output_embeddings() is not None else dev0
        lg = m(input_ids=chunks[c].to(dev0)).logits.float()[0]
        sl = F.log_softmax(lg, -1).gather(-1, i.long().to(lg.device))
        tp = F.softmax(v.float().to(lg.device), -1)  # the teacher's top-k, renormalised
        return (tp * (tp.clamp_min(1e-30).log() - (sl - sl.logsumexp(-1, keepdim=True)))).sum(-1).mean()

    def measure(on=None):
        with torch.no_grad(): return float(np.mean([kl(c).item() for c in sorted(ev if on is None else on)]))
    before = measure(); print(f"heal_trl: held-back KL before {before:.5f}{' (Bob tool chats it never learns from)' if a.check_text else ''}", flush=True)
    ceil_before = measure(ceil) if ceil else None
    if ceil: print(f"heal_trl: plain-text KL before {ceil_before:.5f} (ceiling {a.ceiling:g}x)", flush=True)
    opt = torch.optim.Adam(params, lr=a.lr); losses = []
    steps = len(train) * a.epochs; sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / max(1, steps // 10)) * 0.5 * (1 + math.cos(math.pi * min(s, steps) / steps)))
    g = torch.Generator().manual_seed(0)
    best, best_at, best_vals, checks, done = before, 0, None, [], 0
    every = max(1, steps // max(1, a.checks))
    for ep in range(a.epochs):
        order = [train[j] for j in torch.randperm(len(train), generator=g).tolist()]
        for s, c in enumerate(order):
            loss = kl(c)
            if not torch.isfinite(loss): print(f"heal_trl: chunk {c} gave a non-finite loss, skipped", flush=True); opt.zero_grad(); continue
            loss.backward(); opt.step(); sched.step(); opt.zero_grad(); losses.append(round(loss.item(), 6))
            if s % 10 == 0: print(f"heal_trl: epoch {ep + 1} step {s + 1}/{len(order)} KL {loss.item():.5f} ({time.time() - t0:.0f} s)", flush=True)
            done += 1
            if done % every == 0 or done == steps:
                k = measure(); checks.append({"step": done, "held_back_kl": round(k, 6)})
                print(f"heal_trl: step {done}/{steps}: held-back KL {k:.5f} (best {min(best, k):.5f})", flush=True)
                if k < best: best, best_at, best_vals = k, done, [p.detach().clone() for p in params]
    # 3. the side vectors at the lowest held-back KL, kept only if that is below where it started
    keep = best_vals is not None and best < before
    if keep:
        with torch.no_grad():
            for p, v in zip(params, best_vals): p.copy_(v)
    why = 'held-back KL did not go down'
    ceil_after = measure(ceil) if ceil and keep else ceil_before
    if keep and ceil and ceil_after > a.ceiling * ceil_before:
        print(f"heal_trl: plain-text KL {ceil_before:.5f} -> {ceil_after:.5f}, over the {a.ceiling:g}x ceiling: not kept", flush=True); keep = False; why = f'plain-text KL over the {a.ceiling:g}x ceiling'
    after = best if keep else before
    print(f"heal_trl: held-back KL best {best:.5f} at step {best_at} of {steps} (before {before:.5f})", flush=True)
    for g, s in sides:
        z = dict(codes[g])
        if keep: z["pre"] = s.pre().detach().float().cpu().numpy(); z["post"] = s.post().detach().float().cpu().numpy()
        np.savez(os.path.join(a.out, g + ".npz"), **z)
    rep = {"tensors": len(sides), "side_values": sum(p.numel() for p in params), "chunks": len(train), "held_back": len(ev), "ctx": a.ctx,
           "topk": a.topk, "lr": a.lr, "epochs": a.epochs, "kl_before": before, "kl_after": after, "kept": keep, "best_step": best_at, "checks": checks, "plain_kl_before": ceil_before, "plain_kl_after": ceil_after, "ceiling": a.ceiling if ceil else None, "check_text": bool(a.check_text), "seconds": round(time.time() - t0, 1), "losses": losses}
    json.dump(rep, open(os.path.join(a.out, "heal-report.json"), "w"), indent=1)
    for f in ("report.tsv",):
        p = os.path.join(a.codes, f)
        if os.path.exists(p): open(os.path.join(a.out, f), "w").write(open(p).read())
    print(f"heal_trl: {'healed' if keep else f'NOT healed ({why}): codes copied as they were'}, "
          f"KL {before:.5f} -> {after:.5f}, {time.time() - t0:.0f} s -> {a.out}", flush=True)


if __name__ == "__main__":
    main()
