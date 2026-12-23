#!/usr/bin/env python3
"""NemoChonk (Mistral 5 Nano, mistralai/NemoChonk-Nano-95B-A7B-Preview) in PyTorch: load, train, heal, measure (22 Dec 2026).

Mistral ships params.json and its own tensor names, with no Transformers class. The layers here are the ones in Hugging
Face's draft (huggingface/transformers PR 52217 by vasqu, Apache-2.0; pinned below, it is not finished and may change).
This file adds what the draft lacks for us:

  load(dir)        straight from Mistral's files into Mistral5NemochonkForCausalLM, text only (no vision, no MTP guesser).
                   No converted copy on disk. Every tensor in the files must be used or be on the known skip list.
  MXFP4Tensor      the experts stay as shipped (4 bits, frozen; about 48 GB, against 180 GB unpacked) and gradients still
                   flow through them: each use unpacks to BF16, exactly, and unpacks again in the backward pass instead of
                   keeping the copy. It looks like a normal 3D weight ([experts, out, in]), so hess_hf.py reads it as is.
  attach / merge_all / save    LoRA on every projection and on each of the 512 experts of a layer, a trainable router,
                   and the healed model written back under Mistral's names, which Lamplight's converter reads.

  pip install "git+https://github.com/huggingface/transformers@793e698992c59d7ccf369ae999b24f2d3244f957"
  nemochonk.py --check-headers headers.json --params params.json    names and shapes against the real files, no weights
  nemochonk.py --prepare <dir> [--gguf brain.gguf]    write config.json beside params.json (AutoConfig needs it; load() doesn't),
                                 and with --gguf that file's chat template and start and end marks, so trellis/calib_text.py
                                 can write chats with --tokenizer <dir> (Mistral ships no template)

Weights that Mistral serves in FP8 (attention, shared experts, dense layers) are read from their BF16 originals, as
NVIDIA's Automodel does. The sparse-attention indexer only picks words, so it gets no gradient and no LoRA."""
import argparse, json, math, os, re, types

import torch, torch.nn as nn, torch.nn.functional as F

TRANSFORMERS_PIN = "793e698992c59d7ccf369ae999b24f2d3244f957"
BLOCK = 32  # values that share one scale


def is_native(path):
    """a folder in Mistral's own layout holding this architecture"""
    try: p = json.load(open(os.path.join(path, "params.json")))
    except (OSError, ValueError, TypeError): return False
    return "hybrid_layer_pattern" in p and "gdp" in p and "moe" in p


def is_model(model): return type(model).__name__.startswith("Mistral5Nemochonk")


# ---------------------------------------------------------------- MXFP4 weights that let gradients through

_VALUES = [0.0, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0]
_PAIRS = {}


def pow2(e):
    """2 ** e for whole numbers -126..127, exact, straight from the float's bits"""
    return ((e.int() + 127) << 23).view(torch.float32)


def unpack(data, scale, dtype):
    """packed [.., K/2] (low half of a byte first) and scale exponents [.., K/32], both uint8 -> [.., K]"""
    t = _PAIRS.get(data.device)
    if t is None:
        v = torch.tensor(_VALUES + [-x for x in _VALUES]); b = torch.arange(256)
        t = _PAIRS[data.device] = torch.stack([v[b & 15], v[b >> 4]], -1).to(data.device)
    x = t[data.int()].flatten(-2)
    s = (scale.int() << 23).view(torch.float32)  # the stored byte is the float's own exponent
    return (x.unflatten(-1, (-1, BLOCK)) * s.unsqueeze(-1)).flatten(-2).to(dtype)


def pack(w):
    """nearest MXFP4 for w [.., K]: (data, scale) as unpack reads them. The scale is the smallest whose largest value (6)
    covers the block; one step smaller clips the largest value but rounds the rest finer, and wins when its error is less.
    A weight that came from MXFP4 comes back with the same values."""
    x = w.float().unflatten(-1, (-1, BLOCK)); top = x.abs().amax(-1)
    e = torch.ceil(torch.log2((top / 6).clamp(min=2.0 ** -120))).int()
    e = torch.where(6 * pow2(e) < top, e + 1, e)
    mid = torch.tensor([0.25, 0.75, 1.25, 1.75, 2.5, 3.5, 5.0], device=w.device); v = torch.tensor(_VALUES, device=w.device)
    best = None
    for ee in (e, e - 1):
        s = pow2(ee).unsqueeze(-1)
        c = torch.bucketize((x / s).abs(), mid); err = ((v[c] * s - x.abs()) ** 2).sum(-1)
        if best is None: best = (err, c, ee)
        else:
            better = err < best[0]
            best = (None, torch.where(better[..., None], c, best[1]), torch.where(better, ee, best[2]))
    code = (best[1] | ((x < 0) & (best[1] > 0)).int() * 8).flatten(-2).to(torch.uint8)
    return code[..., 0::2] | (code[..., 1::2] << 4), (best[2] + 127).clamp(1, 254).to(torch.uint8)


class _Linear(torch.autograd.Function):
    """x @ W^T for one packed expert. Backward unpacks again; the weight itself is frozen and gets no gradient."""
    @staticmethod
    def forward(ctx, x, data, scale):
        ctx.save_for_backward(data, scale)
        return F.linear(x, unpack(data, scale, x.dtype))
    @staticmethod
    def backward(ctx, g):
        data, scale = ctx.saved_tensors
        return g @ unpack(data, scale, g.dtype), None, None


class _Grouped(torch.autograd.Function):
    """the same for a run of experts at once: x sorted by expert, offs = where each expert's rows end"""
    @staticmethod
    def forward(ctx, x, data, scale, offs):
        ctx.save_for_backward(data, scale, offs)
        return torch._grouped_mm(x, unpack(data, scale, x.dtype).transpose(1, 2), offs=offs)
    @staticmethod
    def backward(ctx, g):
        data, scale, offs = ctx.saved_tensors
        return torch._grouped_mm(g.contiguous(), unpack(data, scale, g.dtype), offs=offs), None, None, None


class MXFP4Tensor(torch.Tensor):
    """A frozen MXFP4 weight that shows its unpacked shape and dtype. w[e] and w[e, a:b] stay packed, F.linear unpacks for
    the moment of use, and anything else gets a plain unpacked copy (right, but big for a whole layer: 6.4 GB)."""
    @staticmethod
    def __new__(cls, data, scale, dtype=torch.bfloat16):
        shape = (*data.shape[:-1], data.shape[-1] * 2)
        if tuple(scale.shape) != (*shape[:-1], shape[-1] // BLOCK) or shape[-1] % BLOCK:
            raise ValueError(f"MXFP4: data {tuple(data.shape)} and scale {tuple(scale.shape)} do not fit together")
        return torch.Tensor._make_wrapper_subclass(cls, shape, dtype=dtype, device=data.device)

    def __init__(self, data, scale, dtype=torch.bfloat16): self._data, self._scale = data, scale
    def __repr__(self): return f"MXFP4Tensor({tuple(self.shape)}, device={self.device})"
    def unpacked(self): return unpack(self._data, self._scale, self.dtype)
    def __tensor_flatten__(self): return ["_data", "_scale"], self.dtype
    @staticmethod
    def __tensor_unflatten__(inner, dtype, size, stride): return MXFP4Tensor(inner["_data"], inner["_scale"], dtype)

    @classmethod
    def __torch_function__(cls, func, types_, args=(), kwargs=None):
        kwargs = kwargs or {}
        if func is F.linear and len(args) >= 2 and isinstance(args[1], cls) and args[1].dim() == 2 and not isinstance(args[0], cls):
            bias = args[2] if len(args) > 2 else kwargs.get("bias")
            y = _Linear.apply(args[0], args[1]._data, args[1]._scale)
            return y if bias is None else y + bias
        if func in (torch.Tensor.numpy, torch.Tensor.tolist): return func(args[0].unpacked(), *args[1:], **kwargs)
        return super().__torch_function__(func, types_, args, kwargs)

    @classmethod
    def __torch_dispatch__(cls, func, types_, args=(), kwargs=None):
        kwargs = kwargs or {}; w = args[0] if args else None; name = func._schema.name
        if isinstance(w, cls):
            both = lambda f, dtype=None: cls(f(w._data), f(w._scale), dtype or w.dtype)
            if name in ("aten::detach", "aten::alias"): return both(lambda t: t)
            if name == "aten::clone": return both(torch.clone)
            if name in ("aten::_to_copy", "aten::to"):
                dtype = kwargs.get("dtype") or w.dtype; dev = kwargs.get("device") or w.device
                if dtype.is_floating_point: return both(lambda t: t.to(dev, non_blocking=bool(kwargs.get("non_blocking"))), dtype)
            if name == "aten::select" and args[1] % w.dim() < w.dim() - 1: return both(lambda t: t.select(args[1] % w.dim(), int(args[2])))
            if name == "aten::slice":
                dim = (args[1] if len(args) > 1 else 0) % w.dim()
                if dim < w.dim() - 1: return both(lambda t: func(t, dim, *args[2:]))
            if name == "aten::index" and len(args[1]) == 1 and w.dim() > 1: return both(lambda t: t[args[1][0]])  # w[tensor]
        plain = lambda t: t.unpacked() if isinstance(t, cls) else t
        out_of = lambda v: type(v)(out_of(u) for u in v) if isinstance(v, (list, tuple)) else plain(v)
        return func(*out_of(args), **{k: out_of(v) for k, v in kwargs.items()})


# ---------------------------------------------------------------- Mistral's names -> the class's names

def tensor_map(params):
    """[(native names, name in the class, how)], text model only. how: copy, cat (rows joined), conv (cat, then [C, 1, K]),
    read / write / keep (the residual streams' stored logits -> the factors the class holds), experts (one MXFP4 stack)"""
    pat = params["hybrid_layer_pattern"]
    if not re.fullmatch(r"(?:[M*][-E]?)+", pat) or len(pat) != params["n_layers"]: raise ValueError(f"NemoChonk: unknown layer pattern {pat!r}")
    out = [(["tok_embeddings.weight"], "model.embed_tokens.weight", "copy"), (["norm.weight"], "model.norm.weight", "copy"),
           (["output.weight"], "lm_head.weight", "copy"), (["wide_residual_readout.read_logit"], "model.hc_head.hc_pre", "read")]
    def one(a, b, how="copy"): out.append(([a], b, how))
    def streams(a, b):
        one(f"{a}.reader.read_logit", f"{b}.hc_pre", "read"); one(f"{a}.writer.write_logit", f"{b}.hc_post", "write")
        one(f"{a}.writer.discount.retention_logit", f"{b}.hc_res", "keep")
    i = 0
    for n, block in enumerate(re.findall(r"[M*][-E]?", pat)):
        s, d = f"layers.{i}", f"model.layers.{n}"; at, da = s + ".attention", d + ".self_attn"
        one(s + ".attention_norm.weight", d + ".input_layernorm.weight"); streams(s + ".attention_connection", d + ".attn_hc")
        if block[0] == "M":
            out.append(([f"{at}.w{x}.weight" for x in "qkv"], da + ".in_proj_qkv.weight", "cat"))
            out.append(([f"{at}.{x}_conv1d.weight" for x in "qkv"], da + ".conv1d.weight", "conv"))
            for a, b in (("wo_gate.weight", "in_proj_z.weight"), ("w_beta.weight", "in_proj_b.weight"), ("w_decay.weight", "in_proj_a.weight"),
                         ("wo.weight", "out_proj.weight"), ("o_norm.weight", "norm.weight"), ("decay.A_log", "A_log"), ("decay.dt_bias", "dt_bias")):
                one(f"{at}.{a}", f"{da}.{b}")
        else:
            for x in "qkvo": one(f"{at}.w{x}.weight", f"{da}.{x}_proj.weight")
            for a, b in (("wq_b.weight", "wq_b.weight"), ("wk.weight", "wk.weight"), ("weights_proj.weight", "selector.weights_proj.weight"),
                         ("q_input_norm.weight", "q_norm.weight"), ("q_input_norm.bias", "q_norm.bias"), ("k_norm.weight", "k_norm.weight"), ("k_norm.bias", "k_norm.bias")):
                one(f"{at}.indexer.{a}", f"{da}.indexer.{b}")
        if len(block) == 2:
            f = s if block[1] == "E" else f"layers.{i + 1}"  # a dense layer has its own number, a MoE shares its mixer's
            one(f + ".ffn_norm.weight", d + ".post_attention_layernorm.weight"); streams(f + ".ffn_connection", d + ".ffn_hc")
            if block[1] == "-": one(f + ".ffn.ffn.w1.weight", d + ".mlp.up_proj.weight"); one(f + ".ffn.ffn.w2.weight", d + ".mlp.down_proj.weight")
            else:
                m = d + ".mlp"
                one(f + ".shortcut_moe_reader.read_logit", m + ".hc.hc_pre", "read")
                for a, b in (("gate.weight", "gate.weight"), ("router_biases", "gate.e_score_correction_bias"), ("shortcut_moe_pre_norm.weight", "norm.weight"),
                             ("routed_expert_down_proj.weight", "fc1_latent_proj.weight"), ("routed_expert_up_proj.weight", "fc2_latent_proj.weight"),
                             ("routed_expert_norm.weight", "latent_norm.weight"), ("shared_experts.w1.weight", "shared_experts.up_proj.weight"),
                             ("shared_experts.w2.weight", "shared_experts.down_proj.weight")): one(f"{f}.{a}", f"{m}.{b}")
                for w, b in (("w1", "up_proj"), ("w2", "down_proj")):
                    out.append(([f"{f}.experts.{e}.{w}.weight" for e in range(params["moe"]["num_experts"])], f"{m}.experts.{b}", "experts"))
        i += len(block)
    return out


SKIP = re.compile(r"^(mtp_|vision_encoder\.|patch_merger\.|pre_mm_projector_norm\.|vision_language_adapter\.)|\.qscale_weight$")


def check_names(tmap, names):
    """every tensor the class needs is in the files, and every tensor in the files is used or known to be left out"""
    want = {n for src, _, how in tmap for n in src} | {n + "_scale" for src, _, how in tmap if how == "experts" for n in src}
    miss = sorted(want - set(names)); extra = sorted(n for n in set(names) - want if not SKIP.search(n))
    if miss or extra: raise ValueError(f"NemoChonk: {len(miss)} tensors missing {miss[:4]}, {len(extra)} not known {extra[:4]}")


def config(params):
    """the text config, from params.json; the checks on what the class can run are in Hugging Face's convert_config"""
    from transformers.models.mistral5_nemochonk.convert_mistral5_nemochonk_to_hf import convert_config
    c = convert_config(params).text_config
    c.architectures = ["Mistral5NemochonkForCausalLM"]; c.dtype = torch.bfloat16
    if getattr(c, "quantization_config", None) is not None: del c.quantization_config
    return c


def _convert(how, ts, params):
    if how == "copy": return ts[0]
    if how == "cat": return torch.cat(ts)
    if how == "conv": return torch.cat(ts).unsqueeze(1)
    x = ts[0].float()
    if how == "read": return x.sigmoid()
    if how == "write": return 2 * x.sigmoid()
    if how == "keep": return 1 - params["residual"]["wide_residual"]["retention"]["max_forget"] * (-x).sigmoid()
    raise ValueError(how)


class Files:
    """the safetensors files of a folder as one name -> tensor lookup"""
    def __init__(self, path):
        from safetensors import safe_open
        self.at = {}
        for f in sorted(os.listdir(path)):
            if f.endswith(".safetensors"):
                h = safe_open(os.path.join(path, f), "pt")
                for k in h.keys(): self.at[k] = h
        if not self.at: raise ValueError(f"NemoChonk: no safetensors files in {path}")
    def __call__(self, name): return self.at[name].get_tensor(name)


KEEP_FP32 = re.compile(r"(A_log|dt_bias|hc_pre|hc_post|hc_res|e_score_correction_bias|gate\.weight|lm_head\.weight)$")  # as the class asks


def load(path, dev="cuda", dtype=None, devices=1, experts="packed", attn="sdpa", log=print):
    """The model from Mistral's folder. experts: "packed" (as shipped, frozen, LoRA can sit on top) or "full" (unpacked to
    dtype, about 180 GB for Nano). devices > 1 spreads whole layers over that many cards."""
    from transformers import Mistral5NemochonkForCausalLM
    params = json.load(open(os.path.join(path, "params.json"))); files = Files(path); tmap = tensor_map(params); check_names(tmap, files.at)
    dtype = dtype or (torch.bfloat16 if str(dev).startswith("cuda") else torch.float32); cfg = config(params); cfg.dtype = dtype; cfg._attn_implementation = attn
    with torch.device("meta"): model = Mistral5NemochonkForCausalLM(cfg)
    where = lambda name: torch.device(dev); cards = None
    if devices > 1:
        L = cfg.num_hidden_layers; sizes = [6 if t == "sparse" else 1 for t in cfg.mlp_layer_types]; total = sum(sizes); run = 0; card = []
        for x in sizes: card.append(min(devices - 1, int((run + x / 2) * devices / total))); run += x
        cards = {"model.embed_tokens": 0, **{f"model.layers.{i}": c for i, c in enumerate(card)}, "model.hc_head": devices - 1, "model.norm": devices - 1, "lm_head": devices - 1}
        def where(name): return torch.device("cuda", next(c for k, c in cards.items() if name == k or name.startswith(k + ".")))
    for src, dst, how in tmap:
        mod, leaf = model.get_submodule(dst.rpartition(".")[0]), dst.rpartition(".")[2]; old = getattr(mod, leaf); to = where(dst)
        if how == "experts":
            a, b = files(src[0]), files(src[0] + "_scale")
            data = torch.empty((len(src), *a.shape), dtype=torch.uint8, device=to); scale = torch.empty((len(src), *b.shape), dtype=torch.uint8, device=to)
            for e, n in enumerate(src): data[e].copy_(files(n)); scale[e].copy_(files(n + "_scale"))
            new = MXFP4Tensor(data, scale, dtype)
            if experts == "full": new = torch.stack([new[e].unpacked() for e in range(len(src))])
        else: new = _convert(how, [files(n) for n in src], params).to(to, torch.float32 if KEEP_FP32.search(dst) else dtype)
        if tuple(new.shape) != tuple(old.shape): raise ValueError(f"NemoChonk: {dst} is {tuple(new.shape)} in the files, the class wants {tuple(old.shape)}")
        if leaf in mod._buffers: mod._buffers[leaf] = new
        else: setattr(mod, leaf, nn.Parameter(new, requires_grad=not isinstance(new, MXFP4Tensor)))
    left = [n for n, t in [*model.named_parameters(), *model.named_buffers()] if t.is_meta]
    if left: raise ValueError(f"NemoChonk: {len(left)} weights were not filled, e.g. {left[:3]}")
    for layer in model.model.layers:
        if hasattr(layer.mlp, "experts"): layer.mlp.experts.forward = types.MethodType(experts_forward, layer.mlp.experts)
    if cards:
        from accelerate import dispatch_model
        model = dispatch_model(model, device_map=cards)
    model.eval(); model._native = os.path.abspath(path)
    n = sum(p.numel() for p in model.parameters()); gb = sum((p._data.numel() + p._scale.numel()) if isinstance(p, MXFP4Tensor) else p.numel() * p.element_size() for p in model.parameters()) / 1e9
    log(f"NemoChonk: {n / 1e9:.2f}B weights in {gb:.1f} GB, experts {experts}, {dtype}", flush=True)
    return model


# ---------------------------------------------------------------- the experts, many at a time, with LoRA

CHUNK_BYTES = 2 ** 30  # unpacked weights alive at once


def experts_forward(self, x, idx, weights):
    """The class's expert loop with the rows sorted by expert, a run of experts per matrix product. Same sums."""
    lora, tap = getattr(self, "lora", None), getattr(self, "tap", None); T, k = idx.shape; E = self.num_experts
    with torch.no_grad():
        order = torch.argsort(idx.reshape(-1), stable=True); ends = torch.bincount(idx.reshape(-1), minlength=E).cumsum(0); tok = order // k; stops = [0, *ends.tolist()]
    out = torch.zeros_like(x); w = weights.reshape(-1)[order]; step = max(1, CHUNK_BYTES // (self.up_proj[0].numel() * x.element_size()))
    for a in range(0, E, step):
        b = min(E, a + step); lo, hi = stops[a], stops[b]
        if lo == hi: continue
        offs = (ends[a:b] - lo).to(torch.int32)
        def mul(v, W, name):
            W = W[a:b]
            y = _Grouped.apply(v, W._data, W._scale, offs) if isinstance(W, MXFP4Tensor) else torch._grouped_mm(v, W.transpose(1, 2), offs=offs)
            if lora is None: return y
            A, B = getattr(lora, "A_" + name)[a:b].to(v.dtype), getattr(lora, "B_" + name)[a:b].to(v.dtype)
            return y + lora.scale * torch._grouped_mm(torch._grouped_mm(v, A.transpose(1, 2), offs=offs), B.transpose(1, 2), offs=offs)
        up = mul(x[tok[lo:hi]], self.up_proj, "up"); down = mul(self.act_fn(up).contiguous(), self.down_proj, "down")
        if tap is not None: tap(up, down, idx.reshape(-1)[order[lo:hi]])  # nemochonk_mjf.py measures here
        out = out.index_add(0, tok[lo:hi], (down * w[lo:hi, None]).to(out.dtype))
    return out


class ExpertLoRA(nn.Module):
    """a small trainable pair per expert, for up_proj and down_proj"""
    def __init__(self, ex, r, alpha):
        super().__init__()
        if r % 8: raise ValueError(f"expert LoRA rank {r}: the grouped product needs a multiple of 8")
        self.scale = alpha / r
        for name in ("up", "down"):
            E, O, I = getattr(ex, name + "_proj").shape; dev = getattr(ex, name + "_proj").device
            A = torch.empty(E, r, I, device=dev); nn.init.kaiming_uniform_(A[0], a=math.sqrt(5)); lim = float(A[0].abs().max())
            setattr(self, "A_" + name, nn.Parameter(A.uniform_(-lim, lim))); setattr(self, "B_" + name, nn.Parameter(torch.zeros(E, O, r, device=dev)))
    def delta(self, name, e): return self.scale * (getattr(self, "B_" + name)[e] @ getattr(self, "A_" + name)[e])


NO_LORA = ("indexer", "in_proj_b", "in_proj_a", "gate")  # the indexer gets no gradient; the tiny per-head gates are left alone


def lora_linears(layer):
    for name, mod in list(layer.named_modules()):
        if isinstance(mod, nn.Linear) and not any(p in name.split(".") for p in NO_LORA):
            up, _, leaf = name.rpartition("."); yield layer.get_submodule(up), leaf, mod


def attach(model, r=32, alpha=64, experts="lora", router=True, linear=True, r_experts=8):
    """as lora.attach. Freezes everything, then adds the trainable parts, each on its layer's own card"""
    import lora as L
    if experts == "full" and any(isinstance(p, MXFP4Tensor) for p in model.parameters()):
        raise ValueError('NemoChonk: MXFP4 experts can only take LoRA; training them whole needs load(..., experts="full")')
    for p in model.parameters(): p.requires_grad_(False)
    n = 0
    for layer in model.model.layers:
        if linear and r:
            for parent, leaf, mod in lora_linears(layer): setattr(parent, leaf, L.LinearLoRA(mod, r, alpha)); n += 1
        if not hasattr(layer.mlp, "experts"): continue
        ex, gate = layer.mlp.experts, layer.mlp.gate
        if experts == "lora": ex.lora = ExpertLoRA(ex, r_experts, alpha * r_experts / r if r else alpha)
        elif experts == "full": ex.up_proj.requires_grad_(True); ex.down_proj.requires_grad_(True)
        gate.weight.requires_grad_(bool(router))
        if not hasattr(gate, "_route_hook"): gate._route_hook = gate.register_forward_hook(lambda m, i, o: L._record(o[2]))
    params = [p for p in model.parameters() if p.requires_grad]
    print(f"lora: {n} linear layers, experts={experts}, router={'trainable' if router else 'frozen'}; {sum(p.numel() for p in params) / 1e6:.1f}M trainable", flush=True)
    return params


@torch.no_grad()
def merge_all(model):
    """Fold the LoRA into the weights. MXFP4 experts are rounded back to MXFP4, which can swallow a small change, so this
    returns (and prints) the share of the experts' change that survived: 1 = all of it, 0 = none."""
    import lora as L
    got = want = 0.0
    for layer in model.model.layers:
        for parent, leaf, mod in [(layer.get_submodule(n.rpartition(".")[0]), n.rpartition(".")[2], m) for n, m in list(layer.named_modules()) if isinstance(m, L.LinearLoRA)]:
            setattr(parent, leaf, mod.merge())
        ex = getattr(layer.mlp, "experts", None)
        if ex is None or not hasattr(ex, "lora"): continue
        for name in ("up", "down"):
            W = getattr(ex, name + "_proj")
            for e in range(ex.num_experts):
                d = ex.lora.delta(name, e)
                if not isinstance(W, MXFP4Tensor): W[e] += d.to(W.dtype); continue
                if not d.any(): continue
                old = unpack(W._data[e], W._scale[e], torch.float32); q, s = pack(old + d); W._data[e] = q; W._scale[e] = s
                got += float(((unpack(q, s, torch.float32) - old) * d).sum()); want += float((d * d).sum())
        del ex.lora
    for p in model.parameters(): p.requires_grad_(False)
    kept = got / want if want else None
    if kept is not None: print(f"NemoChonk: {kept:.0%} of the experts' change survived the rounding back to MXFP4", flush=True)
    return kept


# ---------------------------------------------------------------- back to Mistral's files

def _back(how, x, src, files, params):
    if how == "copy": return [x]
    if how in ("cat", "conv"): return list((x.squeeze(1) if how == "conv" else x).split([files(n).shape[0] for n in src]))
    raise ValueError(how)


@torch.no_grad()
def save(model, out, src=None, shard_gb=5.0):
    """The model as a folder like Mistral's: the weights this class holds are written, all else (vision, guesser, tokenizer)
    is copied from the source folder. A changed weight that is served in FP8 keeps its old scale where it still fits, and gets
    a bigger one where it would clip."""
    from safetensors.torch import save_file
    import shutil
    src = src or model._native; params = json.load(open(os.path.join(src, "params.json"))); files = Files(src); tmap = tensor_map(params)
    if os.path.abspath(out) == os.path.abspath(src): raise ValueError("NemoChonk: save to a new folder, not over the source")
    os.makedirs(out, exist_ok=True); done = set(); shard, size, n, index = {}, 0, 0, {}
    def flush():
        nonlocal shard, size, n
        if not shard: return
        n += 1; f = f"consolidated-{n:05d}.safetensors"; save_file(shard, os.path.join(out, f)); index.update(dict.fromkeys(shard, f)); shard, size = {}, 0
    def put(name, t):
        nonlocal size
        t = t.detach().cpu().contiguous().clone(); shard[name] = t; size += t.numel() * t.element_size(); done.add(name)
        if size > shard_gb * 1e9: flush()
    named = dict([*model.named_parameters(), *model.named_buffers()])
    for names, dst, how in tmap:
        w = named[dst]
        if how in ("read", "write", "keep"): continue  # frozen, copied below
        if how == "experts":
            for e, name in enumerate(names):
                q, s = (w._data[e], w._scale[e]) if isinstance(w, MXFP4Tensor) else pack(w[e])
                put(name, q); put(name + "_scale", s)
            continue
        for name, t in zip(names, _back(how, w, names, files, params)):
            old = files(name); t = t.to(old.dtype); sc = name.removesuffix("weight") + "qscale_weight"
            if sc in files.at and not torch.equal(t.cpu(), old):
                lim = files(sc).float() * 448; top = t.float().cpu().unflatten(-1, (-1, BLOCK)).abs().amax(-1)
                if (top > lim).any(): put(sc, torch.where(top > lim, pow2(torch.ceil(torch.log2((top / 448).clamp(min=2.0 ** -120)))), files(sc).float()))
            put(name, t)
    for name in files.at:
        if name not in done: put(name, files(name))
    flush(); json.dump({"metadata": {}, "weight_map": index}, open(os.path.join(out, "consolidated.safetensors.index.json"), "w"))
    for f in os.listdir(src):
        p = os.path.join(src, f)
        if os.path.isfile(p) and not f.endswith((".safetensors", ".safetensors.index.json")): shutil.copy(p, os.path.join(out, f))
    print(f"NemoChonk: saved in Mistral's layout, {len(index)} tensors in {n} files", flush=True)


def check_headers(params, headers):
    """names and shapes of the real files ({name: [dtype, shape, ..]}) against the class, with no weights read"""
    from transformers import Mistral5NemochonkForCausalLM
    tmap = tensor_map(params); check_names(tmap, headers)
    with torch.device("meta"): model = Mistral5NemochonkForCausalLM(config(params))
    want = {n: tuple(t.shape) for n, t in [*model.named_parameters(), *model.named_buffers()]}; got = {}
    for src, dst, how in tmap:
        s = [tuple(headers[n][1]) for n in src]
        if how == "experts": got[dst] = (len(s), s[0][0], s[0][1] * 2)
        elif how in ("cat", "conv"): got[dst] = (sum(x[0] for x in s), *((1,) if how == "conv" else ()), *s[0][1:])
        else: got[dst] = s[0]
    bad = {k: (got.get(k), want.get(k)) for k in {*got, *want} if got.get(k) != want.get(k)}
    if bad: raise ValueError(f"NemoChonk: {len(bad)} weights differ, e.g. {list(bad.items())[:4]}")
    return len(got), sum(math.prod(s) for s in got.values())


def prepare(path, gguf_path=None):
    config(json.load(open(os.path.join(path, "params.json")))).save_pretrained(path); done = ["config.json"]
    if gguf_path:
        from gguf import GGUFReader
        f = GGUFReader(gguf_path).fields; get = lambda k: f["tokenizer." + k].contents() if "tokenizer." + k in f else None
        if not get("chat_template"): raise SystemExit(f"NemoChonk: {gguf_path} has no chat template")
        word = lambda k: f["tokenizer.ggml.tokens"].contents(int(get(f"ggml.{k}_token_id")))
        json.dump({"bos_token": word("bos"), "eos_token": word("eos"), "chat_template": get("chat_template")}, open(os.path.join(path, "tokenizer_config.json"), "w"), ensure_ascii=False, indent=1)
        done.append("tokenizer_config.json")
    print(" and ".join(done) + " written")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--check-headers"); ap.add_argument("--params"); ap.add_argument("--prepare"); ap.add_argument("--gguf")
    a = ap.parse_args()
    if a.check_headers: n, k = check_headers(json.load(open(a.params)), json.load(open(a.check_headers))); print(f"names and shapes match: {n} weights, {k / 1e9:.2f}B numbers")
    if a.prepare: prepare(a.prepare, a.gguf)
