#!/usr/bin/env python3
"""Bobert, Riker and Bill from stock Qwen 4 35B-A3B (Dec 4 2026). One file, four steps the pod script runs in turn.

  q4_bob.py check  --base DIR --lessons train.jsonl --out DIR       render the lessons with Qwen 4's own chat template
  q4_bob.py train  --base DIR --lessons train.jsonl --out DIR --hours H   short LoRA, saves adapter.pt (resumable)
  q4_bob.py merge  --base DIR --lessons train.jsonl --out DIR --save DIR --keeps 208,144
        loads the base, puts the adapter in, REAP-scores the experts on the train lessons (router weight times the size of
        what each expert wrote, per pick; reap.py), writes keep-<K>.json lists, then writes the trained weights into a copy
        of the base checkpoint (only the changed tensors; every other tensor, the MTP head and the n-gram table stay
        byte for byte the base's, so no save_pretrained renaming can creep in).
  q4_bob.py name   --base DIR --removed PARAMS                         the {N}Bob name from the cut report

What trains: LoRA (r 16) on the attention, linear-attention and shared-expert projections. The routed experts and the
router stay frozen, so the REAP scores and keep lists are read from the experts exactly as they ship, and the heal later
(on the held-back two thirds) starts from the same experts the cut kept. Loss: next word on Bob's own words only
(the assistant turns, thinking and tool calls included), found by rendering the chat with the model's own template.
Lessons that say they failed, held-out jobs and lessons the template refuses are left out and counted.
"""
import argparse, glob, json, math, os, random, re, shutil, sys, time

HELD = ("mail-h-", "office-h-", "repo-h-")
EMPTY_THINK = re.compile(r"\s*(?:<think>)?\s*</think>\s*")  # Qwen 4 opens <think> in the prompt itself


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def read_jsonl(path):
    out = []
    for line in open(path, encoding="utf-8").read().replace("\r\n", "\n").split("\n"):
        if line.strip():
            try: out.append(json.loads(line))
            except json.JSONDecodeError: out.append(None)
    return out


def why_not(l):
    if not isinstance(l, dict): return "not json"
    if l.get("held") is True or str(l.get("job") or l.get("id") or "").startswith(HELD): return "held-out"
    if l.get("passed") is False or ("verdict" in l and l["verdict"] != "pass"): return "failed"
    if not isinstance(l.get("messages"), list) or not l["messages"]: return "no messages"
    if not any(m.get("role") == "assistant" for m in l["messages"] if isinstance(m, dict)): return "no answer"
    return None


def chat(l):
    """OpenAI-style messages -> what Qwen templates take (tool-call arguments as a mapping, thinking as reasoning_content)."""
    msgs = []
    for m in l["messages"]:
        r = m.get("role")
        if r == "assistant":
            a = {"role": "assistant", "content": m.get("content") or ""}
            think = m.get("reasoning_content") or m.get("reasoning") or m.get("thinking")
            if think: a["reasoning_content"] = think
            calls = []
            for c in m.get("tool_calls") or []:
                f = c.get("function") or c
                raw = f.get("arguments") or "{}"
                try: args = json.loads(raw) if isinstance(raw, str) else raw
                except json.JSONDecodeError: args = {"input": raw}
                if not isinstance(args, dict): args = {"input": args}
                calls.append({"type": "function", "id": c.get("id"), "name": f.get("name"), "arguments": args,
                              "function": {"name": f.get("name"), "arguments": args}})
            if calls: a["tool_calls"] = calls
            if m.get("train") is False: a["_skip"] = True
            msgs.append(a)
        elif r == "tool":
            t = {"role": "tool", "content": m.get("content") if isinstance(m.get("content"), str) else json.dumps(m.get("content"))}
            if m.get("tool_call_id"): t["tool_call_id"] = m["tool_call_id"]
            msgs.append(t)
        elif r in ("system", "user", "developer"):
            c = m.get("content")
            if isinstance(c, list):  # picture lessons are used as text only
                c = "\n".join(p.get("text", "") for p in c if isinstance(p, dict) and p.get("type") == "text")
            msgs.append({"role": "system" if r == "developer" else r, "content": c or ""})
    tools = l.get("tools") or None
    return msgs, tools


def render(tok, l, max_len):
    """(ids, mask, turns trained, turns skipped). Each assistant turn's span is the text between the template's prompt
    for it (add_generation_prompt) and the chat up to and including it, located in the full render; a turn whose span
    is not found there as-is (some templates drop older thinking) is left untrained, never guessed."""
    msgs, tools = chat(l)
    clean = [{k: v for k, v in m.items() if k != "_skip"} for m in msgs]
    t = lambda ms, gen=False: tok.apply_chat_template(ms, tools=tools, tokenize=False, add_generation_prompt=gen)
    full = t(clean)
    spans, skipped = [], 0
    for i, m in enumerate(msgs):
        if m["role"] != "assistant": continue
        if m.get("_skip"): skipped += 1; continue
        try: pre, upto = t(clean[:i], True), t(clean[: i + 1])
        except Exception: skipped += 1; continue
        if not (upto.startswith(pre) and full.startswith(upto)): skipped += 1; continue
        s = len(pre); e = len(upto)
        mt = EMPTY_THINK.match(full, s)  # an empty think box the template adds is not the brain's own words
        if mt: s = mt.end()
        if e > s: spans.append((s, e))
    ids, mask, pos = [], [], 0
    enc = lambda s: tok(s, add_special_tokens=False).input_ids
    for s, e in spans:
        if s > pos: x = enc(full[pos:s]); ids += x; mask += [0] * len(x)
        x = enc(full[s:e]); ids += x; mask += [1] * len(x); pos = e
    if pos < len(full): x = enc(full[pos:]); ids += x; mask += [0] * len(x)
    return ids[:max_len], mask[:max_len], len(spans), skipped


def build(tok, path, max_len):
    rows, why, turns, skipped = [], {}, 0, 0
    lines = read_jsonl(path)
    for n, l in enumerate(lines):
        r = why_not(l)
        if not r:
            try:
                ids, mask, k, s = render(tok, l, max_len)
                turns += k; skipped += s
                if not any(mask): r = "no answer tokens"
            except Exception as e:
                r = "template refused"; why.setdefault("first refusal", str(e)[:160])
        if r: why[r] = why.get(r, 0) + 1; continue
        rows.append({"id": str(l.get("id") or l.get("idea") or l.get("job") or n), "ids": ids, "mask": mask})
    return rows, {"lines": len(lines), "kept": len(rows), "left_out": why, "turns_trained": turns,
                  "turns_untrained": skipped, "tokens": sum(len(r["ids"]) for r in rows),
                  "answer_tokens": sum(sum(r["mask"]) for r in rows)}


def tokenizer(base):
    from transformers import AutoTokenizer
    try: tok = AutoTokenizer.from_pretrained(base)
    except Exception as e:  # Qwen 4 ships a custom tokenizer (auto_map); trust it for the TOKENIZER only
        log(f"tokenizer needs its own code ({str(e)[:100]}); trust_remote_code for the tokenizer only")
        tok = AutoTokenizer.from_pretrained(base, trust_remote_code=True)
    if not getattr(tok, "chat_template", None):
        # Dec 4 (first pod): Qwen 4's tiktoken tokenizer has no chat_template; the template ships beside it as a file,
        # in the root or in tokenizer-compat/. Use the first one found; stop if there is none (never guess a template).
        for f in ("chat_template.jinja", "tokenizer-compat/chat_template.jinja"):
            p = os.path.join(base, f)
            if os.path.exists(p):
                tok.chat_template = open(p, encoding="utf-8").read().replace("\r\n", "\n"); log(f"chat template from {f}"); break
        else:
            for f in ("tokenizer_config.json", "tokenizer-compat/tokenizer_config.json"):
                p = os.path.join(base, f)
                ct = json.load(open(p)).get("chat_template") if os.path.exists(p) else None
                if isinstance(ct, str) and ct: tok.chat_template = ct; log(f"chat template from {f}"); break
    if not getattr(tok, "chat_template", None): raise SystemExit(f"no chat template found in {base}")
    one = lambda t, s: t(s, add_special_tokens=False).input_ids
    if len(one(tok, "<|im_start|>")) != 1:  # the chat's marker words must stay one token each, or the mask is wrong
        compat = os.path.join(base, "tokenizer-compat")
        ok = False
        if os.path.isdir(compat):
            c = AutoTokenizer.from_pretrained(compat)
            plain = "Hello world. def add(a, b):\n    return a + b  # 2026, naïve café"
            ok = len(one(c, "<|im_start|>")) == 1 and one(c, plain) == one(tok, plain)
            if ok:
                c.chat_template = tok.chat_template; log("main tokenizer splits <|im_start|>; using tokenizer-compat (same ids on plain text)"); tok = c
        if not ok: raise SystemExit("the tokenizer splits <|im_start|> into pieces and no matching tokenizer-compat was found")
    return tok


def cmd_check(a):
    tok = tokenizer(a.base)
    rows, st = build(tok, a.lessons, a.max_len)
    os.makedirs(a.out, exist_ok=True)
    if rows:  # one rendered lesson, answer words in [[ ]], so a person can see the mask is right
        r = rows[0]; txt, cur, buf = [], 0, []
        for i, m in zip(r["ids"], r["mask"]):
            if m != cur: txt.append(tok.decode(buf)); buf = []; txt.append("[[" if m else "]]"); cur = m
            buf.append(i)
        txt.append(tok.decode(buf) + ("]]" if cur else ""))
        open(os.path.join(a.out, "mask-sample.txt"), "w", encoding="utf-8").write("".join(txt)[:20000])
    json.dump(st, open(os.path.join(a.out, "lessons-check.json"), "w"), indent=1)
    log("lessons:", json.dumps(st))
    share = st["kept"] / max(st["lines"], 1)
    if share < a.min_share or st["answer_tokens"] == 0:
        log(f"LESSON CHECK FAILED: {st['kept']} of {st['lines']} lessons usable ({share:.0%}), need {a.min_share:.0%}"); sys.exit(3)
    log(f"LESSON CHECK OK: {st['kept']} of {st['lines']} lessons, {st['answer_tokens'] / 1e6:.2f}M answer tokens")


def load_model(base):
    import torch, transformers
    cfg = json.load(open(os.path.join(base, "config.json")))
    names = [n for n in (cfg.get("architectures") or []) if hasattr(transformers, n)]
    cls = getattr(transformers, names[0]) if names else transformers.AutoModelForCausalLM
    kw = dict(dtype=torch.bfloat16, device_map="cuda")
    try: m = cls.from_pretrained(base, experts_implementation="grouped_mm", **kw)
    except Exception as e:
        log(f"grouped_mm experts not available ({str(e)[:100]}); default experts code")
        m = cls.from_pretrained(base, **kw)
    log(f"loaded {cls.__name__}, {torch.cuda.memory_allocated() / 1e9:.1f} GB on the card")
    return m


def layers(model):
    inner = model.model
    return getattr(inner, "language_model", inner).layers


def lora_targets(model):
    import torch.nn as nn
    out = []
    for li, layer in enumerate(layers(model)):
        for part in ("self_attn", "linear_attn"):
            mod = getattr(layer, part, None)
            if mod is not None: out += [(mod, n, c) for n, c in mod.named_children() if isinstance(c, nn.Linear) and c.out_features > 1]
        se = getattr(getattr(layer, "mlp", None), "shared_expert", None)
        if se is not None: out += [(se, n, c) for n, c in se.named_children() if isinstance(c, nn.Linear)]
    return out


def attach(model, r, alpha):
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from lora import LinearLoRA
    for p in model.parameters(): p.requires_grad_(False)
    names = {id(c): n for n, c in model.named_modules()}
    wrapped = {}
    for mod, n, child in lora_targets(model):
        full = names[id(child)]
        w = LinearLoRA(child, r, alpha); setattr(mod, n, w); wrapped[full] = w
    params = [p for w in wrapped.values() for p in (w.A, w.B)]
    log(f"LoRA on {len(wrapped)} projections, {sum(p.numel() for p in params) / 1e6:.1f}M trainable; experts and router frozen")
    if not wrapped: raise SystemExit("no projections found to train (unknown layer layout)")
    return wrapped, params


STOP = {"now": False}


def answer_loss(model, ids, mask, chunk=1024):
    """Sum of next-word losses on Bob's own words, and how many there are. The full logits (tokens x 248k vocab, about
    8 GB in float32 at 8k tokens, plus the same again for log-softmax and its gradient) are never made: only the answer
    positions go through lm_head, 1,024 at a time, each chunk recomputed in the backward pass instead of kept."""
    import torch, torch.nn.functional as F
    from torch.utils.checkpoint import checkpoint
    x = torch.tensor(ids, device="cuda")[None]
    m = torch.tensor(mask, device="cuda")
    pos = (m[1:] == 1).nonzero(as_tuple=True)[0]  # hidden at p predicts token p + 1
    h = model.model(input_ids=x, use_cache=False)[0][0]
    tgt = x[0, pos + 1]; hp = h[pos]
    head = model.lm_head if hasattr(model, "lm_head") else model.get_output_embeddings()
    part = lambda hh, tt: F.cross_entropy(head(hh).float(), tt, reduction="sum")
    total = sum(checkpoint(part, hp[i:i + chunk], tgt[i:i + chunk], use_reentrant=False) for i in range(0, len(pos), chunk))
    return total, int(len(pos))


def cmd_train(a):
    import torch
    tok = tokenizer(a.base)
    rows, st = build(tok, a.lessons, a.max_len)
    log("lessons:", json.dumps(st))
    adapter = os.path.join(a.out, "adapter.pt")
    if os.path.exists(adapter): log("adapter.pt is there already: training was done"); return
    model = load_model(a.base); model.config.use_cache = False
    wrapped, params = attach(model, a.r, a.alpha)
    state_path = os.path.join(a.out, "train-state.pt"); step = 0; done = set(); spent_s = a.spent_min * 60
    random.seed(1); random.shuffle(rows)
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=0.0, betas=(0.9, 0.95))
    if os.path.exists(state_path):
        s = torch.load(state_path, map_location="cuda")
        for (n, w) in wrapped.items(): w.A.data.copy_(s["lora"][n]["A"]); w.B.data.copy_(s["lora"][n]["B"])
        opt.load_state_dict(s["opt"]); step = s["step"]; done = set(s["done"]); spent_s = s.get("secs", spent_s)
        log(f"resumed at step {step}, {len(done)} lessons done, {spent_s / 60:.0f} min of training already spent")
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.train()
    todo = [r for r in rows if r["id"] not in done]
    total_tok = sum(len(r["ids"]) for r in rows); steps_total = max(1, math.ceil(total_tok * a.epochs / a.tokens_per_step))
    t0 = time.time(); acc_tok = acc_loss = acc_n = 0; seen = 0; t_last = t0
    def save_state():
        torch.save({"lora": {n: {"A": w.A.detach(), "B": w.B.detach()} for n, w in wrapped.items()}, "opt": opt.state_dict(),
                    "step": step, "done": sorted(done), "secs": spent_s + time.time() - t0}, state_path)
    lr_at = lambda s: a.lr * min(1.0, (s + 1) / 10) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * min(s, steps_total) / steps_total)))
    stop_at = t0 + a.hours * 3600 - spent_s
    import signal  # SIGTERM: save the state at the next lesson and stop, so a restart loses nothing
    signal.signal(signal.SIGTERM, lambda *_: STOP.update(now=True))
    oom = 0
    for r in todo:
        if time.time() > stop_at: log(f"time budget reached ({a.hours} h): stopping with {len(done)} of {len(rows)} lessons"); break
        if STOP["now"]: break
        n_ans = 0
        for cut in (a.max_len, 4096, 2048):  # Dec 4: never drop a long lesson for memory; try it shorter first
            ids_l, mask_l = r["ids"][:cut], r["mask"][:cut]
            if not any(mask_l[1:]): break
            try:
                loss_sum, n_ans = answer_loss(model, ids_l, mask_l)
                (loss_sum / a.tokens_per_step).backward()
                acc_loss += float(loss_sum); acc_n += n_ans
                if cut < len(r["ids"]): log(f"lesson of {len(r['ids'])} tokens trained at {cut} (memory)")
                break
            except torch.cuda.OutOfMemoryError:
                n_ans = 0; loss_sum = None; torch.cuda.empty_cache()
        if not n_ans:
            oom += 1; log(f"out of memory on {len(r['ids'])} tokens even at 2048: lesson skipped"); continue
        acc_tok += len(ids_l); seen += len(ids_l); done.add(r["id"])
        if acc_tok >= a.tokens_per_step or r is todo[-1]:
            for g in opt.param_groups: g["lr"] = lr_at(step)
            torch.nn.utils.clip_grad_norm_(params, 1.0); opt.step(); opt.zero_grad(set_to_none=True); step += 1
            el = time.time() - t0
            log(f"step {step}/{steps_total} loss {acc_loss / max(acc_n, 1):.4f} lr {lr_at(step):.2e} {seen / el:.0f} tok/s, "
                f"{len(done)}/{len(rows)} lessons, {el / 60:.1f} min, peak {torch.cuda.max_memory_allocated() / 1e9:.0f} GB")
            torch.cuda.reset_peak_memory_stats()
            acc_tok = acc_loss = acc_n = 0
            if time.time() - t_last > 600 or STOP["now"]:
                save_state(); t_last = time.time()
    if STOP["now"]:
        save_state(); log("stopped by SIGTERM: state saved, rerun to go on"); sys.exit(143)
    torch.save({"r": a.r, "alpha": a.alpha, "lora": {n: {"A": w.A.detach().cpu(), "B": w.B.detach().cpu()} for n, w in wrapped.items()}}, adapter)
    rep = {"steps": step, "lessons_trained": len(done), "lessons": len(rows), "tokens_seen": seen, "minutes": (time.time() - t0) / 60,
           "oom_skipped": oom, "r": a.r, "alpha": a.alpha, "lr": a.lr, "trained": "attention, linear attention, shared expert (LoRA); experts and router frozen",
           "lessons_check": st}
    json.dump(rep, open(os.path.join(a.out, "train-report.json"), "w"), indent=1)
    if os.path.exists(state_path): os.remove(state_path)
    log("saved", adapter, json.dumps({k: v for k, v in rep.items() if k != "lessons_check"}))


def ckpt_index(d):
    p = os.path.join(d, "model.safetensors.index.json")
    if os.path.exists(p): return json.load(open(p))["weight_map"]
    from safetensors import safe_open
    f = glob.glob(os.path.join(d, "*.safetensors"))[0]
    return {k: os.path.basename(f) for k in safe_open(f, "pt").keys()}


def cmd_merge(a):
    import torch
    from safetensors import safe_open
    from safetensors.torch import save_file
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from reap import Scorer
    tok = tokenizer(a.base)
    rows, _ = build(tok, a.lessons, a.max_len)
    ad = torch.load(os.path.join(a.out, "adapter.pt"))
    model = load_model(a.base).eval()
    wrapped, _ = attach(model, ad["r"], ad["alpha"])
    missing = [n for n in wrapped if n not in ad["lora"]]
    if missing: raise SystemExit(f"adapter does not match the model: {missing[:3]}")
    deltas = {}
    with torch.no_grad():
        for n, w in wrapped.items():
            w.A.data.copy_(ad["lora"][n]["A"]); w.B.data.copy_(ad["lora"][n]["B"])
            d = (w.scale * (w.B.float() @ w.A.float()))
            w.base.weight += d.to(w.base.weight.dtype)
            deltas[n] = d.cpu()
    for mod, n, child in lora_targets(model):  # put the plain (now merged) projections back
        if hasattr(child, "base"): setattr(mod, n, child.base)
    # REAP read of the trained brain on the train lessons (never held-out)
    L = layers(model); cfg = getattr(model.config, "text_config", model.config); E = cfg.num_experts
    sc = Scorer(L, E, "cuda", score=True)
    random.seed(2); pick = random.sample(rows, min(a.score_lessons, len(rows)))
    with torch.no_grad():
        for i, r in enumerate(pick):
            x = torch.tensor(r["ids"], device="cuda")[None]
            try: model(input_ids=x, use_cache=False, logits_to_keep=1)
            except TypeError: model(input_ids=x, use_cache=False)
            if i % 50 == 0: log(f"REAP read {i}/{len(pick)}")
    counts, mass = sc.count_rows(), sc.mass_rows()
    if mass is None: raise SystemExit("REAP scoring switched itself off (see the log): no keep lists made")
    json.dump({"experts": E, "lessons": len(pick), "layers": counts, "mass": mass, "by": "reap"}, open(os.path.join(a.out, "reap-counts.json"), "w"))
    for K in [int(k) for k in a.keeps.split(",") if k]:
        keep = []
        for cr, mr in zip(counts, mass):
            if cr is None: keep.append(None); continue
            s = [(m / c if c else 0.0) for m, c in zip(mr, cr)]
            keep.append(sorted(sorted(range(E), key=lambda e: (-s[e], -cr[e], e))[:K]))
        kept_share = [sum(cr[e] for e in k) / max(sum(cr), 1) for k, cr in zip(keep, counts) if k]
        json.dump({"keep": keep, "experts": K, "of": E, "by": "reap", "lessons": len(pick), "made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
                  open(os.path.join(a.out, f"keep-{K}.json"), "w"))
        log(f"keep-{K}.json: {K} of {E} experts a layer by REAP; they took {100 * sum(kept_share) / len(kept_share):.1f}% of the picks (layer average)")
    # the trained weights into a copy of the base checkpoint: only the changed tensors are rewritten
    os.makedirs(a.save, exist_ok=True)
    idx = ckpt_index(a.base)
    where, bad = {}, []
    for n in deltas:
        cands = [n + ".weight", re.sub(r"^model\.language_model\.", "model.", n) + ".weight", re.sub(r"^model\.", "", n) + ".weight"]
        k = next((c for c in cands if c in idx), None)
        if k is None: bad.append(f"{n}: no checkpoint tensor"); continue
        with safe_open(os.path.join(a.base, idx[k]), "pt") as h: shp = tuple(h.get_slice(k).get_shape())
        if shp != tuple(deltas[n].shape): bad.append(f"{k}: {shp} in the checkpoint, {tuple(deltas[n].shape)} loaded"); continue
        where[k] = n
    if bad:  # the loader renamed or fused something: fall back to saving the merged model whole, then graft what it drops
        log(f"{len(bad)} trained projections do not map onto the checkpoint as-is (e.g. {bad[0]}); saving the merged model whole")
        model.save_pretrained(a.save, safe_serialization=True, max_shard_size="5GB"); tok.save_pretrained(a.save)
        for f in os.listdir(a.base):
            src = os.path.join(a.base, f)
            if not f.endswith(".safetensors") and f != "model.safetensors.index.json" and not os.path.exists(os.path.join(a.save, f)):
                (shutil.copytree if os.path.isdir(src) else shutil.copy2)(src, os.path.join(a.save, f))
        shutil.copy(os.path.join(a.out, "adapter.pt"), os.path.join(a.save, "bob-adapter.pt"))
        json.dump({"mode": "save_pretrained", "why": bad[:20]}, open(os.path.join(a.out, "merge-report.json"), "w"), indent=1)
        log("merged model saved whole; graft_mtp.py must run next"); return
    del model; torch.cuda.empty_cache()
    shards = sorted(set(idx.values()))
    touched = {idx[k] for k in where}
    for f in os.listdir(a.base):
        src, dst = os.path.join(a.base, f), os.path.join(a.save, f)
        if os.path.isdir(src):
            if not os.path.exists(dst): shutil.copytree(src, dst)
        elif f not in touched and not os.path.exists(dst):
            try: os.link(src, dst)
            except OSError: shutil.copy2(src, dst)
    for sh in sorted(touched):
        dst = os.path.join(a.save, sh)
        if os.path.exists(dst): os.remove(dst)  # a hard link to the base must not be written through
        tens, meta = {}, None
        with safe_open(os.path.join(a.base, sh), "pt") as h:
            meta = h.metadata()
            for k in h.keys():
                t = h.get_tensor(k)
                if k in where:
                    d = deltas[where[k]]
                    if tuple(d.shape) != tuple(t.shape): raise SystemExit(f"{k}: shape {tuple(t.shape)} but the change is {tuple(d.shape)}")
                    t = (t.float() + d).to(t.dtype)
                tens[k] = t.contiguous()
        save_file(tens, dst + ".tmp", metadata=meta or {"format": "pt"}); os.replace(dst + ".tmp", dst)
        log(f"wrote {sh}")
    shutil.copy(os.path.join(a.out, "adapter.pt"), os.path.join(a.save, "bob-adapter.pt"))
    json.dump({"mode": "patched", "changed_tensors": len(where), "shards_rewritten": len(touched), "shards": len(shards)}, open(os.path.join(a.out, "merge-report.json"), "w"), indent=1)
    log(f"merged: {len(where)} tensors changed in {len(touched)} of {len(shards)} shards; the rest are the base's own files")


def cmd_calib(a):
    """Plain text for llama-imatrix when Unsloth's imatrix doesn't cover our file: the train lessons, rendered (never held-out)."""
    tok = tokenizer(a.base); n = 0
    with open(a.save, "w", encoding="utf-8") as f:
        for l in read_jsonl(a.lessons):
            if why_not(l): continue
            try: msgs, tools = chat(l); f.write(tok.apply_chat_template([{k: v for k, v in m.items() if k != "_skip"} for m in msgs], tools=tools, tokenize=False) + "\n"); n += 1
            except Exception: pass
    log(f"calibration text: {n} lessons -> {a.save}")


def cmd_name(a):
    """N in {N}Bob: the base's 35B minus the parameters the cut took out of the main layers (the MTP layer and the n-gram
    table are not counted in the name, as for the Flash-Next cuts)."""
    print(round(a.named - a.removed / 1e9))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["check", "train", "merge", "calib", "name"])
    ap.add_argument("--base"); ap.add_argument("--lessons"); ap.add_argument("--out"); ap.add_argument("--save")
    ap.add_argument("--max-len", type=int, default=8192); ap.add_argument("--min-share", type=float, default=0.85)
    ap.add_argument("--hours", type=float, default=1.3); ap.add_argument("--epochs", type=float, default=1.0)
    ap.add_argument("--r", type=int, default=16); ap.add_argument("--alpha", type=int, default=32); ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--tokens-per-step", type=int, default=65536)
    ap.add_argument("--spent-min", type=float, default=0, help="training minutes already spent by an earlier try (state files without them)")
    ap.add_argument("--score-lessons", type=int, default=400); ap.add_argument("--keeps", default="208,144")
    ap.add_argument("--named", type=float, default=35); ap.add_argument("--removed", type=float, default=0)
    a = ap.parse_args()
    {"check": cmd_check, "train": cmd_train, "merge": cmd_merge, "calib": cmd_calib, "name": cmd_name}[a.cmd](a)


if __name__ == "__main__":
    main()
