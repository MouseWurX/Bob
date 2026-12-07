"""Shared steps of the Lab's squeeze programs (lab_gptq.py, lab_trellis.py), per Lightsmith's recipe contract
(Lightsmith docs/lab-recipes.md): `step <words>` and `progress <0..1>` lines on standard output, everything else is the
job's log, a report JSON at --report, exit 0 when done.

What every squeeze program does first:
  1. read the calibration text from a Lab lesson set (lessons.jsonl), leaving out held-out and failed lessons;
  2. get the full-size model as a GGUF (a BF16/F16/F32 GGUF is used as given; a Hugging Face folder is converted with
     llama.cpp's convert_hf_to_gguf.py, from --llamacpp);
  3. make the base file with llama-quantize (--quantize, the Lab's engine folder): the parts to squeeze at the target's
     stock type, the rest at the base type;
  4. record each linear's input Hessian H = X^T X / n on the lesson text (the model in PyTorch, through transformers),
     a few layers a pass so the sums fit in --hess-gb.
Then the program rounds the chosen tensors its own way and writes them into a copy of the base file.

Needs: Python 3.10+, torch, numpy, transformers, safetensors, gguf-py (the llama.cpp tree's own; --llamacpp puts it on
the path). 7 Dec 2026 (thread "Hand GPTQ and trellis to the Lab"). GPL-3.0-or-later, like Bob."""
import argparse, json, os, re, subprocess, sys, time

T0 = time.time()
_SPAN = [0.0, 1.0]


def step(words, lo=None, hi=None):
    """a `step` line; lo..hi is the share of the whole run this step takes, for the progress lines inside it"""
    if lo is not None: _SPAN[0], _SPAN[1] = lo, hi
    print(f"step {words}", flush=True)
    progress(0.0)


def progress(f):
    """progress within the current step (0..1), printed as the whole run's share"""
    f = min(max(float(f), 0.0), 1.0)
    print(f"progress {_SPAN[0] + (_SPAN[1] - _SPAN[0]) * f:.4f}", flush=True)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def fail(msg):
    """a clear last line on standard error and a non-zero exit (the Lab shows the last lines of the error output)"""
    print(msg, file=sys.stderr, flush=True)
    sys.exit(1)


def common_args(ap):
    ap.add_argument("--model", required=True, help="the full-size model: a BF16/F16/F32 GGUF or a Hugging Face folder")
    ap.add_argument("--lessons", required=True, help="the lesson set's lessons.jsonl (calibration text)")
    ap.add_argument("--quantize", required=True, help="llama-quantize from the Lab's engine folder")
    ap.add_argument("--llamacpp", default="", help="a llama.cpp tree with convert_hf_to_gguf.py and gguf-py (the trainer kit's)")
    ap.add_argument("--base", default="Q8_0", help="stock type for every part not squeezed")
    ap.add_argument("--chunks", type=int, default=128, help="calibration chunks")
    ap.add_argument("--ctx", type=int, default=512, help="tokens a chunk")
    ap.add_argument("--hess-gb", type=float, default=0.0, help="memory for the Hessian sums (0: half of what is free)")
    ap.add_argument("--device", default="", help="cuda, cpu (default: the card when there is one)")
    ap.add_argument("--keep-work", default="false", help="true keeps the work folder's big files")
    ap.add_argument("--work", required=True); ap.add_argument("--out", required=True); ap.add_argument("--report", required=True)
    ap.add_argument("--name", default="")


def setup_gguf(llamacpp):
    if llamacpp:
        g = os.path.join(llamacpp, "gguf-py")
        if os.path.isdir(g): sys.path.insert(0, g)
    try:
        import gguf  # noqa: F401
    except ImportError:
        fail("gguf-py is missing: give --llamacpp (a llama.cpp folder with gguf-py) or install the gguf package.")


def truthy(v):
    return str(v).strip().lower() in ("1", "true", "yes", "on")


# ---------------------------------------------------------------- lessons

HELD = re.compile(r"^(mail|office|repo|web)-h-")


def lesson_texts(path, tok):
    """(texts, counts by reason). A lesson is a JSON line with "messages" (chat turns) or "text". Left out: held-out
    jobs (id mail-h-/office-h-/repo-h-/web-h-, or held: true), failed ones (passed: false, or a verdict that is not
    pass), and empty ones. Chats go through the model's own chat template when it has one."""
    texts, why = [], {"kept": 0, "held out": 0, "failed": 0, "empty": 0, "unreadable": 0}
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line: continue
            try: o = json.loads(line)
            except ValueError: why["unreadable"] += 1; continue
            if not isinstance(o, dict): why["unreadable"] += 1; continue
            jid = str(o.get("job") or o.get("jobId") or o.get("id") or "")
            if o.get("held") is True or HELD.match(jid): why["held out"] += 1; continue
            v = o.get("verdict")
            if o.get("passed") is False or (isinstance(v, str) and v.strip().lower() not in ("", "pass", "passed")): why["failed"] += 1; continue
            t = ""
            if isinstance(o.get("text"), str): t = o["text"]
            elif isinstance(o.get("messages"), list):
                msgs = [m for m in o["messages"] if isinstance(m, dict) and isinstance(m.get("content"), str)]
                if msgs:
                    try: t = tok.apply_chat_template(msgs, tokenize=False) if getattr(tok, "chat_template", None) else ""
                    except Exception: t = ""
                    if not t: t = "\n\n".join(f"{m.get('role', 'user')}: {m['content']}" for m in msgs)
            if not t.strip(): why["empty"] += 1; continue
            texts.append(t); why["kept"] += 1
    return texts, why


def chunks_of(texts, tok, chunks, ctx):
    """the texts end to end (end-of-text between them) cut into up to `chunks` pieces of `ctx` tokens"""
    import torch
    eos = tok.eos_token_id if tok.eos_token_id is not None else 0
    ids = []
    for t in texts:
        ids += tok(t, add_special_tokens=False)["input_ids"] + [eos]
        if len(ids) >= chunks * ctx: break
    n = len(ids) // ctx
    if n == 0: fail(f"The lesson set has only {len(ids)} tokens of text; a chunk needs {ctx}.")
    n = min(n, chunks)
    return torch.tensor(ids[:n * ctx]).reshape(n, ctx)


# ---------------------------------------------------------------- the model

def is_hf(path):
    return os.path.isdir(path) and os.path.exists(os.path.join(path, "config.json"))


def full_gguf(model, work, llamacpp):
    """the full-size model as a GGUF: given, or converted from the Hugging Face folder (BF16)"""
    import gguf
    if is_hf(model):
        out = os.path.join(work, "full-bf16.gguf")
        if os.path.exists(out) and os.path.getsize(out) > 0: log("full-size GGUF already made:", out); return out
        conv = os.path.join(llamacpp, "convert_hf_to_gguf.py") if llamacpp else ""
        if not os.path.exists(conv): fail("A Hugging Face folder needs llama.cpp's convert_hf_to_gguf.py (--llamacpp, the trainer kit's llama.cpp).")
        run([sys.executable, conv, model, "--outtype", "bf16", "--outfile", out + ".part"], "convert_hf_to_gguf")
        os.replace(out + ".part", out)
        return out
    if not (os.path.isfile(model) and model.lower().endswith(".gguf")): fail(f"The model must be a .gguf file or a Hugging Face folder: {model}")
    r = gguf.GGUFReader(model)
    full = {gguf.GGMLQuantizationType.F32, gguf.GGMLQuantizationType.F16, gguf.GGMLQuantizationType.BF16}
    low = [t.name for t in r.tensors if len(t.shape) >= 2 and t.tensor_type not in full]
    if low:
        kind = next(t.tensor_type.name for t in r.tensors if t.name == low[0])
        fail(f"The model file is already squeezed ({low[0]} is {kind}). Start from the full-size file (BF16, F16 or F32).")
    return model


def load_torch_model(model, device):
    """(model, tokenizer) in PyTorch. A GGUF is read by transformers' GGUF loader (it supports the common dense
    families; others need the Hugging Face folder)."""
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    dt = torch.bfloat16 if device.startswith("cuda") else torch.float32
    try:
        if is_hf(model):
            tok = AutoTokenizer.from_pretrained(model)
            m = AutoModelForCausalLM.from_pretrained(model, dtype=dt, low_cpu_mem_usage=True)
        else:
            # transformers asks pip whether gguf is installed; gguf-py from a llama.cpp tree has no pip record, so say yes
            import transformers.modeling_gguf_pytorch_utils as mg
            mg.is_gguf_available = lambda *a, **k: True
            d, f = os.path.split(os.path.abspath(model))
            tok = AutoTokenizer.from_pretrained(d, gguf_file=f)
            from transformers import AutoConfig
            cfg = AutoConfig.from_pretrained(d, gguf_file=f)
            kl = gguf_key(model, "attention.key_length")   # transformers' GGUF reader leaves head_dim at hidden / heads
            if kl and hasattr(cfg, "head_dim"): cfg.head_dim = int(kl)
            m = AutoModelForCausalLM.from_pretrained(d, gguf_file=f, config=cfg, dtype=dt, low_cpu_mem_usage=True)
    except Exception as e:
        fail(f"PyTorch could not read the model ({type(e).__name__}: {str(e)[:300]}). For this family, start from its Hugging Face folder.")
    return m.to(device).eval(), tok


def gguf_key(path, key):
    """one value of the file's architecture keys (arch.<key>), or None"""
    import gguf
    r = gguf.GGUFReader(path)
    arch = bytes(r.fields["general.architecture"].parts[-1]).decode()
    f = r.fields.get(f"{arch}.{key}")
    return None if f is None else f.contents()


def gguf_names(m, ref_gguf):
    """{hf Linear module name: gguf tensor name}, through gguf-py's name table for the file's architecture"""
    import gguf, torch
    r = gguf.GGUFReader(ref_gguf)
    arch = bytes(r.fields["general.architecture"].parts[-1]).decode()
    nl = int(r.fields[f"{arch}.block_count"].parts[-1][0])
    have = {t.name for t in r.tensors}
    try: arch_id = next(k for k, v in gguf.MODEL_ARCH_NAMES.items() if v == arch)
    except StopIteration: fail(f"gguf-py has no name table for the architecture {arch}.")
    tm = gguf.get_tensor_name_map(arch_id, nl)
    out = {}
    for name, mod in m.named_modules():
        if not isinstance(mod, torch.nn.Linear): continue
        g = tm.get_name(name + ".weight", try_suffixes=(".weight",))
        if not g: continue
        g = g if g.endswith(".weight") else g + ".weight"
        if g in have and tuple(mod.weight.shape) == tuple(reversed([int(x) for x in next(t.shape for t in r.tensors if t.name == g)])):
            out[name] = g
    return out, arch


# ---------------------------------------------------------------- tools

def run(cmd, what):
    """runs a tool, its output to the job's log; a failure ends the run with the tool's last lines"""
    log("$ " + " ".join(f'"{c}"' if " " in c else c for c in cmd))
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    tail = []
    for line in p.stdout:
        log(line.rstrip()); tail = (tail + [line.rstrip()])[-8:]
    if p.wait() != 0: fail(f"{what} stopped (code {p.returncode}): " + " | ".join(tail[-3:]))


def make_base(quantize, full, out, match, part_type, base_type, imatrix=""):
    """llama-quantize: tensors matching `match` at part_type, the rest at base_type (with the importance matrix, when
    given: the low IQ types need one)"""
    if os.path.exists(out) and os.path.getsize(out) > 0: log("base file already made:", out); return
    run([quantize] + (["--imatrix", imatrix] if imatrix else []) + ["--tensor-type", f"{match}={part_type}", full, out + ".part", base_type], "llama-quantize")
    os.replace(out + ".part", out)


# ---------------------------------------------------------------- Hessians

class _Stop(Exception):
    pass


def hessians(m, names, chunks, out_dir, device, budget_gb):
    """H_in = X^T X / n (float32) of every Linear in `names`, saved as out_dir/<gguf name>.pt {H, n}. Linears that read
    the same input (q/k/v, gate/up) share one sum. Layers whose sums fit the budget are recorded together; the forward
    stops after the last of them, and the text is read again for the next group."""
    import torch
    os.makedirs(out_dir, exist_ok=True)
    order = [n for n, _ in m.named_modules() if n in names]
    mods = dict(m.named_modules())
    todo = [n for n in order if not os.path.exists(os.path.join(out_dir, names[n] + ".pt"))]
    if not todo: return
    if budget_gb <= 0:
        if device.startswith("cuda"): free = torch.cuda.mem_get_info()[0]
        else:
            try: free = os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
            except (ValueError, OSError, AttributeError): free = 8 << 30
        budget_gb = max(0.25, free / 2 / 2**30)
    budget = budget_gb * 2**30
    passes, cur, used = [], [], 0
    for n in todo:
        k = mods[n].in_features; b = k * k * 4
        if cur and used + b > budget: passes.append(cur); cur, used = [], 0
        cur.append(n); used += b
    if cur: passes.append(cur)
    log(f"hessians: {len(todo)} linears in {len(passes)} pass(es), budget {budget_gb:.1f} GB")
    total = len(passes) * len(chunks); done = 0
    for grp in passes:
        sums, cnt, hooks = {}, {}, []
        def mk_plain(n):
            def pre(mod, args):
                x = args[0].detach().reshape(-1, args[0].shape[-1]).float()
                x = x[torch.isfinite(x).all(1)]
                if n not in sums: sums[n] = torch.zeros(x.shape[1], x.shape[1], device=x.device)
                sums[n].addmm_(x.T, x); cnt[n] = cnt.get(n, 0) + x.shape[0]
                if n == grp[-1]: raise _Stop()
            return pre
        for n in grp: hooks.append(mods[n].register_forward_pre_hook(mk_plain(n)))
        with torch.no_grad():
            for c in chunks:
                try: m(input_ids=c[None].to(device))
                except _Stop: pass
                done += 1; progress(done / total)
        for h in hooks: h.remove()
        for n in grp:
            if n not in sums: log(f"hessians: {names[n]} saw no input, left at stock rounding"); continue
            torch.save({"H": (sums[n] / max(cnt[n], 1)).cpu(), "n": cnt[n]}, os.path.join(out_dir, names[n] + ".pt"))
        del sums
        if device.startswith("cuda"): torch.cuda.empty_cache()


def device_of(a):
    import torch
    return a.device or ("cuda" if torch.cuda.is_available() else "cpu")


def write_report(path, rep):
    rep["seconds"] = round(time.time() - T0, 1)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path + ".part", "w", encoding="utf-8") as f: json.dump(rep, f, indent=1)
    os.replace(path + ".part", path)


def gb(n):
    return round(n / 2**30, 3)


def size_text(n):
    return f"{n / 2**30:.2f} GB" if n >= 2**30 else f"{n / 2**20:.1f} MB"
