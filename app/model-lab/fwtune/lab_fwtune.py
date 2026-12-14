#!/usr/bin/env python3
"""Forward tune: forward-only weight edits that win back drift after a squeeze or cut. No training, no gradients.

Spec: ../specs/fwtune.md. Recipe: ../specs/fwtune.json. Idea credited: Lin Yao, "Do We Really Need an LLM for
Weight-Space Programming? A Unified Forward-Only Optimization Framework and Its Capability Boundaries" (FWSP,
arXiv 2611.34612): probe, localize, a small set of closed-form operators, paired verify, roll back on a loss. The code
is ours; the paper has no public code.

What this first version does, all on Lamplight's own tools (llama-imatrix as the probe, llama-perplexity for drift,
llama-bench for speed), so every number comes from the real engine kernel:

  POST (after a squeeze, the paper's O3 "moment align"): the probe reads each matrix input's per-channel mean square in
  the full model and in the squeezed file, on the same text. Each channel gets a gain g = (full / squeezed) ^ (damp/2),
  clamped, folded where it costs nothing at run time:
    - the norm in front of the matrices (attn_norm, post_attention_norm / ffn_norm, ssm_norm, output_norm): F32
      vectors, edited in place;
    - ffn_down's input: the matching rows of ffn_up, by scaling each block's scale field (d, and dmin where the type
      has one). Exact for every block type listed in SCALE_FIELDS; any other type is left alone and logged.
  The file keeps its size, types and layout, so speed cannot change (llama-bench checks it anyway). Rounds repeat the
  probe on the edited file; a round is kept only if drift on the check text went down (the paired verify), else the
  run stops and keeps the best file so far.

  PRE (before a squeeze or cut, the paper's O1 "clip"): on the full BF16 model, the matrices with the most extreme
  outliers (max|W| / median|W|, top share) get their outliers clipped. Kept only if the clipped BF16 file drifts less
  than --pre-max-kld from the unclipped one AND the file squeezed from it beats the stock squeeze on the check text.

Never adds knowledge: that is the knowledge lookup's job (specs/knowledge-lookup/). This only moves the squeezed file
back toward the full model it came from.

Prints `step <words>` and `progress <0..1>` lines; writes the report JSON at --report (summary + table) and a
results.tsv in --work. Unproven in our lab, as we have yet to test.
"""
import argparse, gc, json, math, os, re, shutil, subprocess, sys, time

import numpy as np

STARTED = []  # child processes, stopped on any exit


def say(msg):
    print(f"step {msg}", flush=True)


def progress(x):
    print(f"progress {max(0.0, min(1.0, x)):.3f}", flush=True)


def log(msg):
    print(f"{time.strftime('%H:%M:%S')} {msg}", flush=True)


def run(exe, args, out_file):
    """one engine tool, its output to out_file; stops the run on a non-zero exit"""
    cmd = [exe] + [str(a) for a in args]
    log("run " + " ".join(cmd))
    t0 = time.time()
    with open(out_file, "w", encoding="utf-8", errors="replace") as fo:
        p = subprocess.Popen(cmd, stdout=fo, stderr=subprocess.STDOUT)
        STARTED.append(p)
        rc = p.wait()
    if rc != 0:
        tail = open(out_file, encoding="utf-8", errors="replace").read()[-1500:]
        raise SystemExit(f"{os.path.basename(exe)} failed (exit {rc}); last output:\n{tail}")
    return time.time() - t0


def stop_children():
    for p in STARTED:
        if p.poll() is None:
            p.kill()


def rm(path):
    gc.collect()
    try: os.remove(path)
    except OSError as e: log(f"could not delete {path}: {e}")


def tool(bin_dir, name):
    for n in (name + ".exe", name):
        p = os.path.join(bin_dir, n)
        if os.path.exists(p): return p
    raise SystemExit(f"no {name} in {bin_dir}")


# ---------------------------------------------------------------------------------------------------------------- probe

def probe(a, model, text, out, ngl):
    """llama-imatrix as a forward-only probe: per-channel sum of squares of every matrix input, and the row count"""
    if os.path.exists(out) and os.path.getsize(out) > 0: return 0.0
    secs = run(tool(a.bin, "llama-imatrix"), ["-m", model, "-f", text, "-c", a.ctx, "--chunks", a.chunks, "-ngl", ngl,
                                             "--process-output", "-o", out + ".part.gguf"], out + ".log")
    os.replace(out + ".part.gguf", out)
    return secs


def read_probe(path):
    import gguf
    r = gguf.GGUFReader(path)
    s2, cnt = {}, {}
    for t in r.tensors:
        if t.name.endswith(".in_sum2"): s2[t.name[:-8]] = np.array(t.data, np.float64).reshape(-1)
        elif t.name.endswith(".counts"): cnt[t.name[:-7]] = float(np.array(t.data, np.float64).reshape(-1)[0])
    return {k: s2[k] / max(cnt.get(k, 0.0), 1.0) for k in s2 if cnt.get(k, 0.0) > 0}


# ------------------------------------------------------------------------------------------------------------- the edit

# byte offsets of the f16 scale fields inside one block, per ggml type: scaling every field by g scales the block's
# weights by g exactly (up to f16 rounding of the new scale)
SCALE_FIELDS = {
    "Q4_0": [0], "Q4_1": [0, 2], "Q5_0": [0], "Q5_1": [0, 2], "Q8_0": [0],
    "Q2_K": [80, 82], "Q3_K": [108], "Q4_K": [0, 2], "Q5_K": [0, 2], "Q6_K": [208],
    "IQ2_XXS": [0], "IQ2_XS": [0], "IQ2_S": [0], "IQ3_XXS": [0], "IQ3_S": [0], "IQ1_S": [0], "IQ4_NL": [0], "IQ4_XS": [0],
}
SCALE_BLOCK_BYTES = {"Q4_0": 18, "Q4_1": 20, "Q5_0": 22, "Q5_1": 24, "Q8_0": 34, "Q2_K": 84, "Q3_K": 110, "Q4_K": 144,
                     "Q5_K": 176, "Q6_K": 210, "IQ2_XXS": 66, "IQ2_XS": 74, "IQ2_S": 82, "IQ3_XXS": 98, "IQ3_S": 110,
                     "IQ1_S": 50, "IQ4_NL": 18, "IQ4_XS": 136}


def scale_rows(t, g, data):
    """multiply row i of a GGUF matrix (ggml ne1 index) by g[i], in place in data (a writable copy of t.data)"""
    import gguf
    ty = t.tensor_type.name
    rows = int(t.shape[1]) if len(t.shape) > 1 else 1
    if len(g) != rows: raise ValueError(f"{t.name}: {len(g)} gains for {rows} rows")
    if ty == "F32" or ty == "F16":
        d = data.reshape(rows, -1); d *= g[:, None].astype(d.dtype); return True
    if ty == "BF16":
        u = data.reshape(rows, -1).view(np.uint16)
        f = (u.astype(np.uint32) << 16).view(np.float32) * g[:, None].astype(np.float32)
        u[:] = bf16(f); return True
    if ty not in SCALE_FIELDS: return False
    bs, ts = gguf.GGML_QUANT_SIZES[t.tensor_type]
    assert ts == SCALE_BLOCK_BYTES[ty], f"{ty}: block bytes {ts}, expected {SCALE_BLOCK_BYTES[ty]}"
    raw = data.reshape(rows, -1)
    nb = raw.shape[1] // ts
    blk = raw.reshape(rows, nb, ts)
    for off in SCALE_FIELDS[ty]:
        f16 = np.ascontiguousarray(blk[:, :, off:off + 2]).view(np.float16)[..., 0]
        new = (f16.astype(np.float32) * g[:, None].astype(np.float32)).astype(np.float16)
        blk[:, :, off:off + 2] = new[..., None].view(np.uint8)
    return True


def bf16(f):
    u = f.astype(np.float32).view(np.uint32)
    return ((u + 0x7FFF + ((u >> 16) & 1)) >> 16).astype(np.uint16)


def gains(full, sq, a):
    """per-channel gain toward the full model's mean square, damped and clamped"""
    r = np.sqrt(np.maximum(full, 1e-20) / np.maximum(sq, 1e-20))
    g = np.power(r, a.damp)
    return np.clip(g, a.clamp_lo, a.clamp_hi)


def first(stats, names):
    for n in names:
        if n in stats: return n
    return None


def plan_edits(model_path, pf, pq, a):
    """{tensor name: (kind, gains)}: what the round changes, worked out from the two probes"""
    import gguf
    r = gguf.GGUFReader(model_path)
    names = {t.name: t for t in r.tensors}
    n_layer = max(int(m[1]) for n in names for m in [re.match(r"blk\.(\d+)\.", n)] if m) + 1
    edits, notes = {}, []
    for il in range(n_layer):
        b = f"blk.{il}."
        # attn_norm feeds every attention / linear-attention input matrix of the layer
        src = first(pf, [b + x + ".weight" for x in ("attn_qkv", "attn_q", "attn_gate", "attn_k", "attn_v")])
        if b + "attn_norm.weight" in names and src and src in pq:
            edits[b + "attn_norm.weight"] = ("norm", gains(pf[src], pq[src], a))
        # post_attention_norm (or ffn_norm) feeds the FFN's gate and up
        src = first(pf, [b + x + ".weight" for x in ("ffn_up", "ffn_gate", "ffn_gate_inp", "ffn_up_shexp")])
        for nn in ("post_attention_norm.weight", "ffn_norm.weight"):
            if b + nn in names and src and src in pq:
                edits[b + nn] = ("norm", gains(pf[src], pq[src], a)); break
        # ffn_down's input channels are ffn_up's rows (SwiGLU: act(gate) * up)
        dn, up = b + "ffn_down.weight", b + "ffn_up.weight"
        if a.up_rows and dn in pf and dn in pq and up in names:
            edits[up] = ("rows", gains(pf[dn], pq[dn], a))
        # linear attention: ssm_out's input is the gated norm's output; ssm_norm's weight is shared by every V head
        so, sn = b + "ssm_out.weight", b + "ssm_norm.weight"
        if so in pf and so in pq and sn in names:
            d = int(names[sn].n_elements)
            g = gains(pf[so], pq[so], a)
            if g.size % d == 0: edits[sn] = ("norm", np.exp(np.log(g.reshape(-1, d)).mean(0)))
            else: notes.append(f"{sn}: {g.size} channels not a multiple of {d}, left alone")
    src = first(pf, ["output.weight", "token_embd.weight"])
    if "output_norm.weight" in names and src and src in pq:
        edits["output_norm.weight"] = ("norm", gains(pf[src], pq[src], a))
    del names, r
    gc.collect()
    return edits, notes


def write_patches(src_path, dst_path, patches):
    """copy src to dst with the given (byte offset, bytes) patches, through plain file writes: on Windows a file still
    mapped by numpy can't be renamed (WinError 32, npc Dec 8), so no memory map is ever opened on dst"""
    gc.collect()
    shutil.copyfile(src_path, dst_path + ".part")
    with open(dst_path + ".part", "r+b") as f:
        for off, b in patches:
            f.seek(off); f.write(b)
    os.replace(dst_path + ".part", dst_path)


def apply_edits(src_path, dst_path, edits):
    import gguf
    r = gguf.GGUFReader(src_path)
    names = {t.name: t for t in r.tensors}
    done, skipped, patches = 0, [], []
    for n, (kind, g) in edits.items():
        t = names[n]
        data = np.array(t.data)  # a writable copy
        if kind == "norm":
            if t.tensor_type.name != "F32": skipped.append(f"{n} ({t.tensor_type.name})"); continue
            data.reshape(-1)[:] *= g.astype(np.float32)
        elif not scale_rows(t, g, data):
            skipped.append(f"{n} ({t.tensor_type.name})"); continue
        patches.append((t.data_offset, data.tobytes())); done += 1
    del names, r
    write_patches(src_path, dst_path, patches)
    return done, skipped


# ------------------------------------------------------------------------------------------------------------ pre clip

def pre_clip(src_path, dst_path, a):
    """O1 on the full BF16 model: clip the outliers of the matrices with the most extreme ones"""
    import gguf
    r = gguf.GGUFReader(src_path)
    rho = []
    for t in r.tensors:
        if not re.match(r"blk\.\d+\..*\.weight$", t.name) or len(t.shape) < 2 or t.tensor_type.name != "BF16": continue
        if any(x in t.name for x in ("norm", "ssm_a", "ssm_conv", "ssm_dt")): continue
        u = np.asarray(t.data).reshape(-1).view(np.uint16)
        w = np.abs((u.astype(np.uint32) << 16).view(np.float32))
        med = float(np.median(w)) or 1e-12
        rho.append((float(w.max()) / med, med, t))
    rho.sort(key=lambda x: -x[0])
    pick = rho[:max(1, int(len(rho) * a.pre_top))]
    clipped, rows, patches = 0, [], []
    for p, med, t in pick:
        u = np.array(t.data).reshape(-1).view(np.uint16)  # a writable copy
        w = (u.astype(np.uint32) << 16).view(np.float32)
        tau = med * p * a.pre_keep  # keep this share of the outlier range
        hit = np.abs(w) > tau
        n = int(hit.sum())
        if n:
            u[hit] = bf16(np.clip(w[hit], -tau, tau))
            patches.append((t.data_offset, u.tobytes()))
            clipped += n
        rows.append([t.name, round(p, 1), n])
    n_mat = len(rho)
    del rho, pick, r
    write_patches(src_path, dst_path, patches)
    return clipped, rows, n_mat


# --------------------------------------------------------------------------------------------------------- the measures

def kld(a, model, text, base, tag, ngl):
    """drift against the full model's saved odds; returns mean KLD, its error, same-top share and per-chunk KLD"""
    out = os.path.join(a.work, f"kld-{tag}.log")
    def done(): return os.path.exists(out) and "Mean    KLD" in open(out, encoding="utf-8", errors="replace").read()
    for _ in range(3):  # the engine's log thread sometimes loses its last lines at exit (seen Dec 8 on Linux, 1 in 6): run again
        if done(): break
        run(tool(a.bin, "llama-perplexity"), ["-m", model, "-f", text, "-c", a.kld_ctx, "-ngl", ngl,
                                              "--kl-divergence-base", base, "--kl-divergence"], out)
    return parse_kld(open(out, encoding="utf-8", errors="replace").read())


def parse_kld(t):
    m = re.search(r"Mean\s+KLD:\s+(-?[\d.]+)\s+±\s+([\d.]+)", t) or re.search(r"Mean\s+KLD:\s+(-?[\d.]+)", t)
    if not m: raise SystemExit("no Mean KLD in the perplexity output")
    s = re.search(r"Same top p:\s+([\d.]+)", t)
    run_mean = [float(x) for x in re.findall(r"^\s*\d+\s+[\d.]+ ±\s+[\d.]+\s+-?[\d.]+ ±\s+[\d.]+\s+(-?[\d.]+) ±", t, re.M)]
    per = [run_mean[0]] + [(k + 1) * run_mean[k] - k * run_mean[k - 1] for k in range(1, len(run_mean))] if run_mean else []
    return {"kld": float(m[1]), "err": float(m[2]) if m.lastindex and m.lastindex > 1 else None,
            "same_top": float(s[1]) if s else None, "chunks": per}


def paired(x, y):
    """mean of y - x over chunks and its standard error"""
    n = min(len(x), len(y))
    if n < 2: return None, None
    d = np.array(y[:n]) - np.array(x[:n])
    return float(d.mean()), float(d.std(ddof=1) / math.sqrt(n))


def make_base(a, text, tag, chunks=None):
    base = os.path.join(a.work, f"base-{tag}.kld")
    if not os.path.exists(base):
        say(f"saving the full model's odds on the {tag} text")
        run(tool(a.bin, "llama-perplexity"), ["-m", a.full, "-f", text, "-c", a.kld_ctx, "--chunks", chunks or a.kld_chunks,
                                              "-ngl", a.measure_ngl, "--kl-divergence-base", base + ".part"],
            os.path.join(a.work, f"base-{tag}.log"))
        os.replace(base + ".part", base)
    return base


def bench(a, model, tag):
    out = os.path.join(a.work, f"bench-{tag}.csv")
    if not os.path.exists(out):
        run(tool(a.bin, "llama-bench"), ["-m", model, "-ngl", a.measure_ngl, "-fa", "1", "-p", "512", "-n", "128",
                                         "-r", a.bench_reps, "-o", "csv"], out)
    lines = open(out, encoding="utf-8", errors="replace").read().splitlines()
    rows = [l for l in lines if l.startswith('"')]
    head = next((l for l in lines if l.startswith("build_commit")), "").split(",")  # CUDA prints its card lines first
    pp = tg = None
    for l in rows:
        v = [x.strip('"') for x in re.findall(r'"[^"]*"|[^,]+', l)]
        d = dict(zip(head, v))
        if int(d.get("n_prompt", 0)) > 0: pp = float(d["avg_ts"])
        if int(d.get("n_gen", 0)) > 0: tg = float(d["avg_ts"])
    return pp, tg


# ----------------------------------------------------------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--bin", required=True, help="Lamplight's bin folder (llama-imatrix, llama-perplexity, llama-bench, llama-quantize)")
    ap.add_argument("--gguf-py", default="", help="Lamplight's gguf-py folder (else the installed gguf package)")
    ap.add_argument("--full", required=True, help="the full model, GGUF (BF16 or F16)")
    ap.add_argument("--squeezed", required=True, help="the squeezed file made from --full")
    ap.add_argument("--calib", required=True, help="text the probe reads (never the check or wiki text)")
    ap.add_argument("--check", required=True, help="held-out text the paired verify uses to keep or drop each round")
    ap.add_argument("--wiki", required=True, help="neutral text measured only at the end (never used to choose)")
    ap.add_argument("--check-base", default="", help="saved full-model odds on --check (else made)")
    ap.add_argument("--wiki-base", default="", help="saved full-model odds on --wiki (else made)")
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True, help="the tuned file")
    ap.add_argument("--report", required=True)
    ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--damp", type=float, default=0.5, help="share of each round's step (1 = full moment match)")
    ap.add_argument("--clamp-lo", type=float, default=0.8)
    ap.add_argument("--clamp-hi", type=float, default=1.25)
    ap.add_argument("--up-rows", type=int, default=1, help="also fold ffn_down's gains into ffn_up's block scales")
    ap.add_argument("--ctx", default="512")
    ap.add_argument("--chunks", default="64", help="probe chunks of --ctx tokens")
    ap.add_argument("--fit-ngl", default="0", help="layers on the card while probing (0 = processor only)")
    ap.add_argument("--measure-ngl", default="99")
    ap.add_argument("--kld-ctx", default="2048")
    ap.add_argument("--kld-chunks", default="32")
    ap.add_argument("--bench-reps", default="5")
    ap.add_argument("--min-gain", type=float, default=0.005, help="a round must cut check drift by this share to be kept")
    ap.add_argument("--topics", default="", help="name=text,...: drift per kind of work at the end (squeezed, tuned, --compare)")
    ap.add_argument("--topic-chunks", default="8")
    ap.add_argument("--compare", default="", help="another tuned file of the same parent, measured beside this run at the end")
    ap.add_argument("--pre", type=int, default=0, help="also try the PRE arm (clip, then squeeze again)")
    ap.add_argument("--pre-top", type=float, default=0.1)
    ap.add_argument("--pre-keep", type=float, default=0.5)
    ap.add_argument("--pre-max-kld", type=float, default=0.005)
    ap.add_argument("--imatrix", default="", help="PRE: the imatrix the squeezed file was made with")
    ap.add_argument("--qtype", default="IQ2_XXS", help="PRE: the squeeze type")
    ap.add_argument("--types-file", default="", help="PRE: the --tensor-type-file the squeezed file was made with")
    a = ap.parse_args()
    if a.gguf_py: sys.path.insert(0, a.gguf_py)
    import gguf  # noqa: F401  (fail early)
    os.makedirs(a.work, exist_ok=True)
    t_start = time.time()
    table, summary, verdict = [], [], {}
    try:
        say("checking the inputs")
        for p in (a.full, a.squeezed, a.calib, a.check, a.wiki): 
            if not os.path.exists(p): raise SystemExit(f"missing {p}")
        check_base = a.check_base or make_base(a, a.check, "check")
        wiki_base = a.wiki_base or make_base(a, a.wiki, "wiki")
        progress(0.05)

        say("measuring the squeezed file as it is")
        k0 = kld(a, a.squeezed, a.check, check_base, "check-r0", a.measure_ngl)
        log(f"round 0: check KLD {k0['kld']:.6f}")
        say("probing the full model (forward passes only)")
        pf_path = os.path.join(a.work, "probe-full.gguf")
        secs_full = probe(a, a.full, a.calib, pf_path, a.fit_ngl)
        pf = read_probe(pf_path)
        best, best_k, cur = a.squeezed, k0, a.squeezed
        rounds = []
        for rd in range(1, a.rounds + 1):
            progress(0.1 + 0.6 * (rd - 1) / a.rounds)
            say(f"round {rd}: probing the squeezed file")
            pq_path = os.path.join(a.work, f"probe-r{rd - 1}.gguf")
            t0 = time.time()
            secs = probe(a, cur, a.calib, pq_path, a.fit_ngl)
            pq = read_probe(pq_path)
            edits, notes = plan_edits(cur, pf, pq, a)
            for n in notes: log(n)
            nxt = os.path.join(a.work, f"tuned-r{rd}.gguf")
            say(f"round {rd}: folding {len(edits)} gain vectors into norms and block scales")
            done, skipped = apply_edits(cur, nxt, edits)
            fit_secs = time.time() - t0
            allg = np.concatenate([g for _, g in edits.values()]) if edits else np.ones(1)
            say(f"round {rd}: paired check")
            k = kld(a, nxt, a.check, check_base, f"check-r{rd}", a.measure_ngl)
            md, se = paired(best_k["chunks"], k["chunks"])
            keep = k["kld"] < best_k["kld"] * (1 - a.min_gain)
            rounds.append({"round": rd, "edits": done, "skipped": skipped, "probe_s": round(secs, 1),
                           "fit_s": round(fit_secs, 1), "gain_min": float(allg.min()), "gain_max": float(allg.max()),
                           "gain_median": float(np.median(allg)), "check_kld": k["kld"], "paired_diff": md,
                           "paired_se": se, "kept": keep})
            log(f"round {rd}: {done} edits ({len(skipped)} skipped), gains {allg.min():.3f}..{allg.max():.3f}, "
                f"check KLD {k['kld']:.6f} (best {best_k['kld']:.6f}), paired {md} ± {se}, kept {keep}")
            if skipped: log("skipped: " + ", ".join(skipped[:20]))
            if not keep:
                rm(nxt); break
            if best != a.squeezed and os.path.exists(best): rm(best)
            best, best_k, cur = nxt, k, nxt
        progress(0.75)

        say("final measure: neutral text and speed")
        w0 = kld(a, a.squeezed, a.wiki, wiki_base, "wiki-squeezed", a.measure_ngl)
        b0 = bench(a, a.squeezed, "squeezed")
        if best != a.squeezed:
            w1 = kld(a, best, a.wiki, wiki_base, "wiki-tuned", a.measure_ngl)
            b1 = bench(a, best, "tuned")
            shutil.copyfile(best, a.out)
        else:
            w1, b1 = w0, b0
        wd, wse = paired(w0["chunks"], w1["chunks"])
        verdict = {
            "kept": best != a.squeezed,
            "check_kld_before": k0["kld"], "check_kld_after": best_k["kld"],
            "wiki_kld_before": w0["kld"], "wiki_kld_after": w1["kld"], "wiki_paired_diff": wd, "wiki_paired_se": wse,
            "wiki_same_top_before": w0["same_top"], "wiki_same_top_after": w1["same_top"],
            "prompt_ts_before": b0[0], "prompt_ts_after": b1[0], "write_ts_before": b0[1], "write_ts_after": b1[1],
            "probe_full_s": round(secs_full, 1), "fit_ngl": a.fit_ngl, "rounds": rounds,
        }
        wiki_win = wd is not None and wse is not None and wd < -2 * wse
        summary.append(f"POST: check drift {k0['kld']:.4f} -> {best_k['kld']:.4f}; neutral drift {w0['kld']:.4f} -> "
                       f"{w1['kld']:.4f} (paired {wd if wd is None else round(wd, 4)} ± {wse if wse is None else round(wse, 4)}, "
                       f"{'a real gain' if wiki_win else 'inside the noise or worse'})")
        if b0[0] and b1[0]:
            summary.append(f"speed: prompt {b1[0] / b0[0]:.3f}x, write {b1[1] / b0[1]:.3f}x of the untuned file (same bytes)")
        table.append(["squeezed (as made)", f"{k0['kld']:.4f}", f"{w0['kld']:.4f}", f"{w0['same_top']}", f"{b0[0] or 0:.0f}", f"{b0[1] or 0:.1f}"])
        if best != a.squeezed:
            table.append(["forward tuned", f"{best_k['kld']:.4f}", f"{w1['kld']:.4f}", f"{w1['same_top']}", f"{b1[0] or 0:.0f}", f"{b1[1] or 0:.1f}"])

        if a.compare:
            say("measuring the file to compare")
            kc1 = kld(a, a.compare, a.check, check_base, "check-compare", a.measure_ngl)
            kw1 = kld(a, a.compare, a.wiki, wiki_base, "wiki-compare", a.measure_ngl)
            cd, cse = paired(w1["chunks"], kw1["chunks"])
            verdict["compare"] = {"file": a.compare, "check_kld": kc1["kld"], "wiki_kld": kw1["kld"],
                                  "wiki_paired_vs_this": cd, "wiki_paired_se": cse}
            summary.append(f"compare {os.path.basename(a.compare)}: check {kc1['kld']:.4f}, neutral {kw1['kld']:.4f} "
                           f"(this run's tuned file minus it, paired: {None if cd is None else round(-cd, 4)} ± {None if cse is None else round(cse, 4)})")
            table.append([f"compare: {os.path.basename(a.compare)}", f"{kc1['kld']:.4f}", f"{kw1['kld']:.4f}", f"{kw1['same_top']}", "", ""])
        if a.topics:
            verdict["topics"] = {}
            files = [("squeezed", a.squeezed), ("tuned", best)] + ([("compare", a.compare)] if a.compare else [])
            for item in a.topics.split(","):
                name, path = item.split("=", 1)
                say(f"drift on {name} work")
                tb = make_base(a, path, f"topic-{name}", a.topic_chunks)
                row = {}
                for lab, f in files:
                    row[lab] = kld(a, f, path, tb, f"topic-{name}-{lab}", a.measure_ngl)["kld"]
                verdict["topics"][name] = row
                summary.append(f"{name}: " + ", ".join(f"{k} {v:.4f}" for k, v in row.items()))
        if a.pre:
            progress(0.8)
            say("PRE: clipping outliers in the full model")
            clipped_path = os.path.join(a.work, "full-clipped.gguf")
            n_clip, rows, n_mat = pre_clip(a.full, clipped_path, a)
            log(f"PRE: {n_clip} weights clipped in {len(rows)} of {n_mat} matrices")
            say("PRE: drift of the clipped full model")
            kc = kld(a, clipped_path, a.wiki, wiki_base, "wiki-full-clipped", a.measure_ngl)
            if kc["kld"] > a.pre_max_kld:
                summary.append(f"PRE: clipping moved the full model too far (neutral drift {kc['kld']:.4f} > {a.pre_max_kld}); dropped")
            else:
                say("PRE: squeezing the clipped model")
                sq_path = os.path.join(a.work, "clipped-squeezed.gguf")
                qa = (["--imatrix", a.imatrix] if a.imatrix else []) + (["--tensor-type-file", a.types_file] if a.types_file else [])
                run(tool(a.bin, "llama-quantize"), qa + [clipped_path, sq_path, a.qtype], os.path.join(a.work, "pre-quantize.log"))
                kpc = kld(a, sq_path, a.check, check_base, "check-pre", a.measure_ngl)
                kpw = kld(a, sq_path, a.wiki, wiki_base, "wiki-pre", a.measure_ngl)
                pd_, pse = paired(w0["chunks"], kpw["chunks"])
                verdict["pre"] = {"clipped": n_clip, "matrices": len(rows), "full_clipped_wiki_kld": kc["kld"],
                                  "check_kld": kpc["kld"], "wiki_kld": kpw["kld"], "wiki_paired_diff": pd_, "wiki_paired_se": pse}
                summary.append(f"PRE: clipped {n_clip} weights in {len(rows)} matrices (full model drift {kc['kld']:.4f}); "
                               f"its squeeze: check {kpc['kld']:.4f}, neutral {kpw['kld']:.4f} vs {w0['kld']:.4f} "
                               f"(paired {round(pd_, 4) if pd_ is not None else None} ± {round(pse, 4) if pse is not None else None})")
                table.append(["clipped, then squeezed", f"{kpc['kld']:.4f}", f"{kpw['kld']:.4f}", f"{kpw['same_top']}", "", ""])
                rm(sq_path)
            rm(clipped_path)
        summary.append(f"took {(time.time() - t_start) / 60:.1f} min; full-model probe {secs_full / 60:.1f} min on "
                       f"{'the processor' if str(a.fit_ngl) == '0' else 'the card'}")
        progress(1.0)
        say("done")
    finally:
        stop_children()
        rep = {"summary": summary, "table": {"head": ["file", "check drift", "neutral drift", "same top %", "prompt t/s", "write t/s"],
                                              "rows": table}, "verdict": verdict}
        with open(a.report, "w", encoding="utf-8") as f: json.dump(rep, f, indent=1)
        for l in summary: log(l)


if __name__ == "__main__":
    main()
