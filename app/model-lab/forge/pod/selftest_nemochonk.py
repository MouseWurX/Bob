#!/usr/bin/env python3
"""Checks nemochonk.py and the Forge scripts that use it on a made-up tiny NemoChonk (22 Dec 2026). CPU, about a minute,
nothing is downloaded.

  python3 selftest_nemochonk.py [--keep <dir>]    needs the pinned transformers (nemochonk.py) and mistral-common

  nemochonk.py  MXFP4 packs and unpacks exactly; packed experts give the same answers and the same gradients as unpacked ones;
                the grouped expert path gives what the class's own loop gives; two halves of a text do not see each other's
                future; a training step reaches every LoRA pair, every used expert and every router; folding the LoRA in keeps
                the answers; saving and loading again gives the same model, and only the healed weights changed.
  data.py       the brain's own words (thinking, calls, answers) are learned, what it is given is not.
  teacher.py, heal.py    run end to end, each as its own process, and the loss falls.
It proves the code runs and the maths is right. What the real 95B did on a card is in forge/README.md, Build 26."""
import argparse, json, os, shutil, subprocess, sys, tempfile, types

import torch, torch.nn.functional as F

import data as D, family as FAM, lora as L, nemochonk as NC, nemochonk_mjf as MJF, nemochonk_tiny as T

HERE = os.path.dirname(os.path.abspath(__file__)); FAILS = []; quiet = lambda *a, **k: None


def check(name, ok, extra=""):
    print(f"{'PASS' if ok else 'FAIL'} {name}{(' ' + str(extra)) if extra != '' else ''}", flush=True)
    if not ok: FAILS.append(name)


def off(a, b): return float((a.double() - b.double()).abs().max() / b.double().abs().max().clamp(min=1e-30))


def packing():
    data = torch.arange(256, dtype=torch.uint8).repeat(4).view(8, 128)[:, :16]; data = torch.cat([data, torch.randint(0, 256, (40, 16), dtype=torch.uint8)])
    scale = torch.randint(100, 150, (48, 1), dtype=torch.uint8); w = NC.unpack(data, scale, torch.float32)
    check("MXFP4: packing what was unpacked changes no value", torch.equal(NC.unpack(*NC.pack(w), torch.float32), w))
    x = torch.randn(200, 64) * torch.logspace(-6, 3, 200)[:, None]; y = NC.unpack(*NC.pack(x), torch.float32)
    grid = torch.tensor(NC._VALUES + [-v for v in NC._VALUES]); best = torch.full((200, 2), float("inf"))
    for e in range(-40, 20):  # every scale, tried one by one
        s = 2.0 ** e; b = x.view(200, 2, 32); best = torch.minimum(best, ((b[..., None] - grid * s).abs().amin(-1) ** 2).sum(-1))
    err = ((x - y) ** 2).view(200, 2, 32).sum(-1)
    check("MXFP4: packing is within 1% of the best of all scales", float((err.sum() / best.sum())) < 1.01 and bool((err >= best * 0.999).all()), f"{float((err / best).mean()):.4f}x")


def forward(m, ids): return m(input_ids=ids, use_cache=False).logits


def loop(self, x, idx, w):
    """the experts one by one, the plain way"""
    out = torch.zeros_like(x); self.seen = {}  # each expert's output gradients, for the check of nemochonk_mjf.py
    for e in idx.unique().tolist():
        t, p = torch.where(idx == e); up = F.linear(x[t], self.up_proj[e]); down = F.linear(self.act_fn(up), self.down_proj[e])
        for part, y in (("up", up), ("down", down)): y.register_hook(lambda g, k=(part, e): self.seen.setdefault(k, []).append(g.detach()))
        out = out.index_add(0, t, down * w[t, p, None])
    return out


def in_grad(m, ids):
    e = m.model.embed_tokens(ids).detach().requires_grad_(True); y = m(inputs_embeds=e, use_cache=False).logits
    F.cross_entropy(y[0, :-1], ids[0, 1:]).backward(); return y.detach(), e.grad


def model_checks(src, tmp):
    ids = torch.randint(1000, 2048, (1, 160), generator=torch.Generator().manual_seed(1))
    m = FAM.load(src, "cpu", log=quiet); full = NC.load(src, "cpu", experts="full", log=quiet)
    check("the folder is known as a NemoChonk", FAM.family(src) == FAM.NEMOCHONK and NC.is_native(src) and NC.is_model(m))
    for x in (m, full): [p.requires_grad_(False) for p in x.parameters()]
    (a, ga), (b, gb) = in_grad(m, ids), in_grad(full, ids)
    check("packed experts answer like unpacked ones", off(a, b) < 1e-5, f"{off(a, b):.1e}"); check("and give the same gradient", off(ga, gb) < 1e-5, f"{off(ga, gb):.1e}")
    keep = [(l.mlp.experts, l.mlp.experts.forward) for l in m.model.layers if hasattr(l.mlp, "experts")]
    for ex, _ in keep: ex.forward = types.MethodType(loop, ex)
    c, gc = in_grad(m, ids)
    for ex, f in keep: ex.forward = f; ex.tap = MJF.Sums(ex)
    in_grad(m, ids); bad = []
    for ex, _ in keep:
        for part, (total, count) in ex.tap.part.items():
            for e in range(ex.num_experts):
                g = torch.cat(ex.seen.get((part, e), [torch.zeros(0, total.shape[1])])).double()
                if int(count[e]) != len(g) or not torch.allclose(total[e], g.square().sum(0), rtol=1e-3, atol=1e-12): bad.append((part, e))
        ex.tap = None; del ex.seen
    check("nemochonk_mjf.py's sums are the plain loop's squared gradients, expert by expert", not bad, bad[:3] or "")
    check("the grouped experts match the plain loop, gradients too", max(off(a, c), off(ga, gc)) < 1e-5, f"{max(off(a, c), off(ga, gc)):.1e}")
    big = NC.CHUNK_BYTES; NC.CHUNK_BYTES = 3 * m.model.layers[1].mlp.experts.up_proj[0].numel() * 4; d, gd = in_grad(m, ids); NC.CHUNK_BYTES = big
    check("so do experts taken three at a time", max(off(a, d), off(ga, gd)) < 1e-5)
    ids2 = ids.clone(); ids2[0, 100:] = 1500
    check("later words do not change earlier answers", off(forward(m, ids2)[0, :100], a[0, :100]) < 1e-5)

    # training
    params = L.attach(m, r=8, alpha=16, r_experts=8); router = L.router_params(m)
    check("a new LoRA changes nothing yet", off(forward(m, ids), a) < 1e-5)
    check("the router group has every router", len(router) == L.router_count_expected(m) == 4, len(router))
    plain = [n for n, x in m.named_modules() if isinstance(x, torch.nn.Linear) and ".layers." in n and not n.endswith(".base") and not any(k in n.split(".") for k in NC.NO_LORA)]
    check("every projection has a LoRA", not plain, plain[:3])
    opt = torch.optim.AdamW(params, lr=3e-3); m.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False}); m.enable_input_require_grads(); m.train(); seen = []
    for step in range(12):
        loss = F.cross_entropy(forward(m, ids)[0, :-1], ids[0, 1:]); loss.backward(); seen.append(loss.item())
        if step == 1:
            dead = [n for n, p in m.named_parameters() if p.requires_grad and (p.grad is None or not p.grad.any())]
            check("one step reaches every trainable part", not dead, dead[:3])
            m.eval(); L.ROUTES.update(on=True, picks=[]); forward(m, ids); L.ROUTES["on"] = False; m.train(); moe = [l.mlp.experts for l in m.model.layers if hasattr(l.mlp, "experts")]
            ok = all(sorted(p.long().unique().tolist()) == ex.lora.B_down.grad.abs().sum((1, 2)).nonzero()[:, 0].tolist() for p, ex in zip(L.ROUTES["picks"], moe))
            check("each expert that was picked learns, no other does", ok and len(L.ROUTES["picks"]) == len(moe) == 4)
        opt.step(); opt.zero_grad()
    check("training lowers the loss", seen[-1] < seen[0] - 0.5, f"{seen[0]:.2f} -> {seen[-1]:.2f}")
    m.eval()

    # the same LoRA folded into unpacked experts must answer as before; into packed ones it is rounded
    L.attach(full, r=8, alpha=16, r_experts=8); L.load_trainable(full, L.trainable_state(m)); y = forward(m, ids).detach(); full.eval()
    # the middle word, not the worst: on a model this small a rounding of 1e-7 can tip one close pick of a word or an expert
    word = lambda u, v: float((u - v).abs().amax(-1).median() / v.abs().max())
    L.merge_all(full); e = word(forward(full, ids), y); check("folded into unpacked experts, the answers stay", e < 1e-5, f"{e:.1e}")
    kept = L.merge_all(m); check("folded into MXFP4 experts, the share that survives is measured", 0 < kept <= 1.5, f"{kept:.0%} here")
    NC.save(m, os.path.join(tmp, "saved"), src); again = NC.load(os.path.join(tmp, "saved"), "cpu", log=quiet); forward(again, ids)
    val = lambda t: t.data.unpacked() if isinstance(t.data, NC.MXFP4Tensor) else t.data
    P, Q = (dict([*x.named_parameters(), *x.named_buffers()]) for x in (m, again))
    bad = [n for n in P if not (torch.equal(val(P[n]), val(Q[n])) or torch.equal(val(P[n]).bfloat16().float(), val(Q[n]).float()))]
    check("saved and loaded again, every weight is the model's own (in BF16)", P.keys() == Q.keys() and not bad, bad[:3] or "")
    A, B = NC.Files(src), NC.Files(os.path.join(tmp, "saved")); same = [n for n in A.at if torch.equal(A(n), B(n))]
    frozen = [n for n in A.at if ".indexer." in n or "logit" in n or "norm" in n or "embeddings" in n or n == "output.weight"]
    check("the saved folder has the same tensors, and what was frozen is byte for byte the same", set(A.at) == set(B.at) and not set(frozen) - set(same))
    s = [n for n in B.at if n.endswith("qscale_weight")]; clip = [n for n in s if (B(n.replace("qscale_weight", "weight")).float().unflatten(-1, (-1, 32)).abs().amax(-1) > B(n).float() * 448 * 1.0001).any()]
    check("no healed weight clips in FP8", s and not clip, clip[:2])


def lessons(d):
    os.makedirs(d, exist_ok=True)
    tools = [{"type": "function", "function": {"name": "set_reminder", "description": "Set a reminder", "parameters": {"type": "object", "properties": {"when": {"type": "string"}, "what": {"type": "string"}}}}}]
    json.dump({"s1": {"system": "You are Bob.", "tools": tools}}, open(os.path.join(d, "toolsets.json"), "w"))
    call = lambda i, w: {"id": f"c{i}", "type": "function", "function": {"name": "set_reminder", "arguments": json.dumps({"when": w, "what": "dentist"})}}
    rows = []
    for i in range(40):
        if i % 2: ms = [{"role": "user", "content": f"Remind me at 7:{i:02d}"}, {"role": "assistant", "set": "s1", "content": "", "reasoning": "They want a reminder.", "tool_calls": [call(1, f"7:{i:02d}"), call(2, "8:00")]},
                        {"role": "tool", "tool_call_id": "c1", "content": "SET-ONE"}, {"role": "tool", "tool_call_id": "c2", "content": "SET-TWO"}, {"role": "assistant", "set": "s1", "content": "Done."}]
        else: ms = [{"role": "user", "content": "Capital of France?"}, {"role": "assistant", "set": "s1", "content": "WRONG TRY", "train": False}, {"role": "user", "content": "No."}, {"role": "assistant", "set": "s1", "content": "Paris."}]
        rows.append({"idea": f"idea-{i}", "job": "x", "think": bool(i % 2), "messages": ms})
    with open(os.path.join(d, "lessons.jsonl"), "w") as f: f.writelines(json.dumps(r) + "\n" for r in rows)
    return rows


def forge(src, tmp):
    d = os.path.join(tmp, "lessons"); rows = lessons(d); tok = FAM.tokenizer(src); sets = json.load(open(os.path.join(d, "toolsets.json")))
    said = lambda r: tok.decode([t for t, k in zip(r["ids"], r["mask"]) if k])
    a, b = D.render(tok, rows[1], sets, 4096), D.render(tok, rows[0], sets, 4096)
    want = '[THINK]They want a reminder.[/THINK][TOOL_CALLS]set_reminder[ARGS]{"when": "7:01", "what": "dentist"}[TOOL_CALLS]set_reminder[ARGS]{"when": "8:00", "what": "dentist"}</s>Done.</s>'
    check("a lesson teaches the thinking, the calls and the answer, nothing else", said(a) == want, "" if said(a) == want else said(a))
    check("a failed try is not learned", said(b) == "Paris.</s>", "" if said(b) == "Paris.</s>" else said(b)); check("an answer ends with </s>", FAM.stop_ids(tok) == {2})
    check("a lesson written for another family is left out", D.render(tok, {**rows[1], "family": "qwen"}, sets, 4096) is None and D.render(tok, {**rows[1], "family": "nemochonk"}, sets, 4096) is not None)
    def run(*c):
        r = subprocess.run([sys.executable, *c], cwd=HERE, capture_output=True, text=True)
        if r.returncode: print(r.stdout[-1500:], r.stderr[-3000:])
        return r
    r = run("teacher.py", "--model", src, "--lessons", d, "--out", os.path.join(tmp, "teacher.pt"), "--device", "cpu", "--cache", os.path.join(tmp, "tok.pt")); check("teacher.py runs", r.returncode == 0)
    out = os.path.join(tmp, "healed")
    r = run("heal.py", "--model", src, "--lessons", d, "--teacher", os.path.join(tmp, "teacher.pt"), "--alpha", "0", "--save", out, "--device", "cpu", "--cache", os.path.join(tmp, "tok.pt"),
            "--tokens-per-step", "600", "--epochs", "3", "--lr", "3e-3", "--r", "8", "--route-report"); check("heal.py runs", r.returncode == 0)
    if r.returncode: return
    h = json.load(open(os.path.join(out, "heal-report.json"))); x, y, z = (h[k]["lessons"]["ce"] for k in ("before", "after", "after_rounding"))
    check("the held-out loss falls, and is measured again on the rounded model", y < x - 0.3 and z < x - 0.3, f"{x:.2f} -> {y:.2f}, rounded {z:.2f}; experts kept {h['expert_change_kept']:.0%}")
    check("the healed folder loads", NC.is_native(out) and NC.load(out, "cpu", log=quiet) is not None and FAM.tokenizer(out) is not None and os.path.exists(os.path.join(out, "adapter.pt")))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--keep"); a = ap.parse_args(); torch.manual_seed(0)
    tmp = a.keep or tempfile.mkdtemp(); src = os.path.join(tmp, "tiny"); T.write(src)
    try: packing(); model_checks(src, tmp); forge(src, tmp)
    finally:
        if not a.keep: shutil.rmtree(tmp, ignore_errors=True)
    print(f"{len(FAILS)} failed" if FAILS else "all passed"); sys.exit(bool(FAILS))
