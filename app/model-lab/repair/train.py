"""Train only the experts at fault, a little, on good replies. Called by repair.py as  python train.py JOB.json WEIGHTS_FOLDER [GOOD.jsonl]

WEIGHTS_FOLDER holds the model in Hugging Face form. Good replies are the parent's own right ones. Better: GOOD.jsonl, written by a healthy version of the
model, such as its 8-bit file ({"prompt", "text", "kind"}); then only those are used.
Every kind of job counts the same, whatever the number of replies. Nothing but the named experts' LoRA numbers changes.
Families: Granite MoE. Another family needs its own entry in FAMILY."""
import json
import os
import random
import sys

import numpy as np
import torch
import torch.nn.functional as F

import addon

RANK, STEPS, SAVES, LR, MAX, FIND, EXPERTS = 8, 60, (15, 30, 60), 2e-3, 640, 24, 4


class Granite:
    """Where the experts' weights are, and what an expert does. A layer's gate and up are one tensor there and two in a GGUF."""
    arch = "granitemoe"

    def __init__(self, folder):
        from transformers import AutoModelForCausalLM, PreTrainedTokenizerFast
        import transformers.models.granitemoe.modeling_granitemoe as g
        self.tok = PreTrainedTokenizerFast(tokenizer_file=os.path.join(folder, "tokenizer.json"))
        g.GraniteMoeExperts.forward = lambda m, h, i, w: self.forward(m, h, i, w)
        cuda = torch.cuda.is_available()
        self.m = AutoModelForCausalLM.from_pretrained(folder, dtype=torch.bfloat16 if cuda else torch.float32, attn_implementation="sdpa").to("cuda" if cuda else "cpu").eval()
        self.m.requires_grad_(False)
        self.new = {}
        for l, x in enumerate(self.m.model.layers):
            x.block_sparse_moe.experts.layer = l

    def shape(self, l):
        e = self.m.model.layers[l].block_sparse_moe.experts
        n, ff, d = e.gate_up_proj.shape[0], e.gate_up_proj.shape[1] // 2, e.gate_up_proj.shape[2]
        return n, {"gate": (ff, d), "up": (ff, d), "down": (d, ff)}

    @torch.no_grad()
    def add(self, name, a, b):
        """Put a parent LoRA's piece into the weights."""
        d = torch.from_numpy(b @ a)
        l = int(name.split(".")[1])
        s = self.m.model.layers[l].block_sparse_moe
        e, ff = s.experts, s.experts.gate_up_proj.shape[1] // 2
        k = name.split(".")[2]
        to = {"ffn_gate_exps": lambda: e.gate_up_proj[:, :ff], "ffn_up_exps": lambda: e.gate_up_proj[:, ff:], "ffn_down_exps": lambda: e.down_proj, "ffn_gate_inp": lambda: s.router.weight}.get(k)
        if not to:
            raise SystemExit(f"{name}: this parent LoRA changes a part that train.py can't load yet")
        to().add_(d.to(to()))

    def forward(self, m, h, idx, w):
        out = torch.zeros_like(h)
        for e in idx.unique().tolist():
            t, p = torch.where(idx == e)
            gu, down = m.gate_up_proj[e], m.down_proj[e]
            new = self.new.get((m.layer, e))
            if new:
                gu = gu + torch.cat([new["gate"][1] @ new["gate"][0], new["up"][1] @ new["up"][0]]).to(gu)
                down = down + (new["down"][1] @ new["down"][0]).to(down)
            a, b = F.linear(h[t], gu).chunk(2, -1)
            y = F.linear(F.silu(a) * b, down)
            out = out.index_add(0, t, (y * w[t, p, None]).to(out.dtype))
        return out


FAMILY = {"granitemoe": Granite}


def save(path, pieces, parent, arch, fam):
    """pieces: {(layer, expert): {part: (A, B)}}"""
    P = {}
    for (l, e), x in pieces.items():
        n, sh = fam.shape(l)
        for k, (a, b) in x.items():
            A, B = P.setdefault(f"blk.{l}.ffn_{k}_exps.weight", (np.zeros((n, RANK, sh[k][1]), np.float32), np.zeros((n, sh[k][0], RANK), np.float32)))
            A[e], B[e] = a.detach().float().cpu().numpy(), b.detach().float().cpu().numpy()
    if not parent:
        return addon.write(path, P, arch)
    addon.write(path + ".fix", P, arch)
    lost = addon.join(parent, path + ".fix", path)
    if lost > 0.001:
        print(f"   folded into the parent's size, {lost:.1%} of the change to one expert lost", flush=True)
    os.remove(path + ".fix")


def find(fam, loss_of, dev, g):
    """The experts whose change would help good replies most: a tiny probe on every expert, and the size of its slope."""
    for l in range(len(fam.m.model.layers)):
        n, sh = fam.shape(l)
        for e in range(n):
            fam.new[l, e] = {k: (torch.randn(4, i, device=dev).div_(i ** 0.5), torch.zeros(o, 4, device=dev, requires_grad=True)) for k, (o, i) in sh.items()}
    size = dict.fromkeys(fam.new, 0.0)
    for step in range(FIND):
        loss_of(step).backward()
        for u, x in fam.new.items():
            for _, b in x.values():
                if b.grad is not None:
                    size[u] += float(b.grad.float().norm()) / FIND
                    b.grad = None
    fam.new.clear()
    best = sorted(size, key=size.get, reverse=True)
    bad = [u for u in best[:EXPERTS] if size[u] >= size[best[0]] / 3]   # one that stands out is trained alone
    print("   biggest slopes:", ", ".join(f"layer {l} expert {e} ({size[l, e]:.3f})" for l, e in best[:EXPERTS]), flush=True)
    rest = [u for u in best[EXPERTS:] if size[u] > 0]
    same = []
    for l, _ in bad:
        same.append(g.choice([u for u in rest if u not in same and u[0] == l] or [u for u in rest if u not in same]))
    return [list(u) for u in bad], [list(u) for u in same]


def main(job, folder, more=None):
    j = json.load(open(job, encoding="utf-8"))
    torch.manual_seed(0)
    g = random.Random(0)
    fam = FAMILY[json.load(open(os.path.join(folder, "config.json"), encoding="utf-8"))["model_type"]](folder)
    if j["parent"]:
        for n, (a, b) in addon.read(j["parent"])[0].items():
            fam.add(n, a, b)
    q = {x["id"]: x for x in map(json.loads, open(j["practice"], encoding="utf-8"))}
    kinds = {}
    for x in map(json.loads, open(j["good"], encoding="utf-8")) if not more else ():
        if x["ok"] and not x["loop"]:
            kinds.setdefault(x["kind"], []).append((q[x["id"].split("#")[0]]["prompt"], x["text"]))
    for x in map(json.loads, open(more, encoding="utf-8")) if more else ():
        kinds.setdefault(x["kind"], []).append((x["prompt"], x["text"]))
    print("   good replies:", {k: len(v) for k, v in kinds.items()}, flush=True)
    if sum(map(len, kinds.values())) < 12:
        print("   too few good replies to train on", flush=True)
        return
    dev = fam.m.device
    here = os.path.dirname(j["out"])
    end = fam.tok.convert_tokens_to_ids(json.load(open(os.path.join(folder, "tokenizer_config.json"), encoding="utf-8")).get("eos_token", "<|end_of_text|>"))
    order = sorted(kinds)

    def loss_of(step):
        p, t = g.choice(kinds[order[step % len(order)]])
        a, b = fam.tok(p, add_special_tokens=False).input_ids, fam.tok(t, add_special_tokens=False).input_ids + [end]
        ids = torch.tensor([(a + b)[:MAX]], device=dev)
        y = ids.clone()
        y[0, :len(a)] = -100
        return fam.m(input_ids=ids, labels=y, use_cache=False).loss

    if not j["experts"]:
        j["experts"], j["others"] = find(fam, loss_of, dev, g)
    with open(os.path.join(here, "train-experts.json"), "w", encoding="utf-8") as f:
        json.dump({k: j[k] for k in ("experts", "others")}, f)
    for l, e in j["experts"]:
        fam.new[l, e] = {k: (torch.randn(RANK, i, device=dev).div_(i ** 0.5).requires_grad_(), torch.zeros(o, RANK, device=dev, requires_grad=True)) for k, (o, i) in fam.shape(l)[1].items()}
    P = [t for x in fam.new.values() for ab in x.values() for t in ab]
    opt = torch.optim.AdamW(P, lr=LR, weight_decay=0)
    for step in range(1, STEPS + 1):
        loss = loss_of(step)
        for x in opt.param_groups:
            x["lr"] = LR * min(1, step / 5) * (1 - step / (STEPS + 1))
        opt.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(P, 1.0)
        opt.step()
        if step % 10 == 0:
            print(f"   step {step} of {STEPS}, loss {loss.item():.3f}", flush=True)
        if step in SAVES:
            save(os.path.join(here, f"train-{step:03d}.gguf"), fam.new, j["parent"], fam.arch, fam)
            other = {}
            for (l, e), o in zip(fam.new, j["others"]):   # the same size of change, in a random direction, on other experts
                x = other[tuple(o)] = {}
                for k, (a, b) in fam.new[l, e].items():
                    ra, rb = torch.randn_like(a), torch.randn_like(b)
                    x[k] = (ra, rb * (torch.linalg.norm(b @ a) / torch.linalg.norm(rb @ ra)))
            save(os.path.join(here, f"random-train-{step:03d}.gguf"), other, j["parent"], fam.arch, fam)


if __name__ == "__main__":
    main(*sys.argv[1:4])
