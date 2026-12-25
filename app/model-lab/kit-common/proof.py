#!/usr/bin/env python3
"""kit-common/proof.py (Dec 24 2026): was every part really tested at every size, and did this exact plan really beat the rivals?

The owner, Dec 24: "MAKE SURE YOU DELETE ANY SCRIPT THAT LETS YOU EVEN TRY TO NOT CHECK EVERYTHING FIRST". Every answer is worked out again
from the model's own files and the raw score tables each time. No marker file, summary or key can stand in for them, and there is no way past a stop.

  proof.py count --model M --map map.tsv --scores scores.tsv [...]                      before any full run: what is tested, what is missing
  proof.py plan  (the same) --plan plan.tsv                                             right after planning
  proof.py round (the same) --plan plan.tsv --final final.json --seen FILE [...]        right before the full rounding

M           the model: a folder of .safetensors, or a .gguf. Its own list of tensors is what is counted
map.tsv     tensor <tab> part <tab> sizes <tab> why. Every tensor of the model once. `sizes` are the types this part can be written in, with spaces
            between them, or `full` for one that is never squeezed. `why` is needed for `full`, and for a part with fewer sizes than the others.
            A tensor that holds two parts (a gate and an up matrix in one) is listed as tensor#half, once for each half, and never whole
scores.tsv  part <tab> size <tab> text <tab> error. One line for one part squeezed ALONE at one size, on one text. Every test needs every text
plan.tsv    part <tab> size, every part that can be squeezed
final.json  {"plan": sha256 of plan.tsv, "bytes": size of our file, "rivals": {name: {"bytes", "sha256"}}, "texts": {name: {"file", "kind": "code" or "other"}},
             "scores": {text: {"ours": error, name: error, ...}}}. The rivals are their real, finished files. Ours is the plan with ordinary rounding
--seen      every text that priced, planned or calibrated anything. The judging texts may not share passages with them

Exit 0: yes. Exit 3: no. The lines printed are short enough to paste into a chat."""
import argparse, collections, glob, hashlib, json, math, os, re, struct, sys

LEAD = 0.02    # how much closer than each rival, on every text
SAME = 0.01    # the same size: within 1%
SHARED = 0.05  # judging text whose 12-word passages are also in a text that was used


def refuse(*why):
    print("RESULT: STOP. " + "\n  ".join(why), flush=True)
    sys.exit(3)


def rows(path, least, most):
    if not os.path.isfile(path):
        refuse(f"there is no {path}")
    for n, l in enumerate(open(path, encoding="utf-8"), 1):
        l = l.rstrip("\r\n")
        if not l.strip() or l[0] == "#":
            continue
        f = l.split("\t")
        if not least <= len(f) <= most:
            refuse(f"{path}, line {n}: {len(f)} columns")
        yield f + [""] * (most - len(f))


def own_list(model):
    """{tensor: how many weights} from the model's own files"""
    out = {}
    if os.path.isdir(model):
        files = sorted(glob.glob(os.path.join(glob.escape(model), "*.safetensors")))
        for f in files:
            with open(f, "rb") as h:
                head = json.loads(h.read(struct.unpack("<Q", h.read(8))[0]))
            out.update({n: math.prod(t["shape"]) for n, t in head.items() if n != "__metadata__"})
        index = os.path.join(model, "model.safetensors.index.json")
        if os.path.isfile(index):
            lost = set(json.load(open(index, encoding="utf-8"))["weight_map"]) - set(out)
            if lost:
                refuse(f"{len(lost)} tensors of the model's index are in none of its files here, e.g. {min(lost)}")
    elif os.path.isfile(model):
        import gguf

        m = re.search(r"-(\d{5})-of-(\d{5})\.gguf$", model)
        for p in [model.replace(m[0], f"-{i:05d}-of-{m[2]}.gguf") for i in range(1, int(m[2]) + 1)] if m else [model]:
            out.update({t.name: int(t.n_elements) for t in gguf.GGUFReader(p).tensors})
    if not out:
        refuse(f"no tensors found in {model}")
    return out


def count(model, map_, scores):
    """prints the count, stops if anything is missing -> {part: {size: ...}} of the parts that can be squeezed"""
    have, sizes, why, weigh, seen, bad = own_list(model), {}, {}, collections.Counter(), set(), []
    halves = collections.Counter(r[0].split("#")[0] for r in rows(map_, 3, 4) if "#" in r[0])
    for t, part, s, y in rows(map_, 3, 4):
        if t in seen:
            bad.append(f"the parts list has {t} twice")
        seen.add(t)
        s = tuple(s.split())
        if sizes.setdefault(part, s) != s:
            bad.append(f"{part}: its tensors don't all have the same sizes")
        why[part] = why.get(part) or y.strip()
        t = t.split("#")[0]
        weigh[part] += have.get(t, 0) / (halves[t] or 1)
    bad += [f"{t} is listed with only one half" for t, n in halves.items() if n < 2] + [f"{t} is listed whole and in halves" for t in halves if t in seen]
    seen = {t.split("#")[0] for t in seen}
    if x := sorted(set(have) - seen):
        bad.append(f"{len(x)} tensors of the model are not in the parts list, e.g. {x[0]}")
    if x := sorted(seen - set(have)):
        bad.append(f"{len(x)} tensors in the parts list are not in the model, e.g. {x[0]}")
    full = {p for p, s in sizes.items() if s == ("full",)}
    squeeze = {p: s for p, s in sizes.items() if p not in full}
    every = sorted({x for s in squeeze.values() for x in s})
    if not squeeze:
        bad.append("no part can be squeezed")
    bad += [f"{p} is kept at full size and nothing says why" for p in sorted(full) if not why[p]][:3]
    bad += [f"{p} has no {' '.join(x for x in every if x not in s)} and nothing says why" for p, s in sorted(squeeze.items()) if len(set(s)) < len(every) and not why[p]][:3]
    got, texts = {}, set()
    for f in scores:
        for p, s, t, e in rows(f, 4, 4):
            try:
                e = float(e)
            except ValueError:
                e = math.nan
            if p not in squeeze or s not in squeeze[p]:
                bad.append(f"a score for {p} at {s}, which is no part and size of this model")
            elif got.setdefault((p, s, t), e) != e and math.isfinite(e):
                bad.append(f"{p} at {s} on {t} has two different scores")
            texts.add(t)
    gone = {p: [s for s in ss if not texts or not all(math.isfinite(got.get((p, s, t), math.nan)) for t in texts)] for p, ss in squeeze.items()}
    gone = {p: s for p, s in gone.items() if s}
    need, all_ = sum(len(set(s)) for s in squeeze.values()), sum(weigh.values()) or 1
    lost = sum(map(len, gone.values()))
    print(f"PARTS CHECK, from the files\nIn the model's own list: {len(have):,} tensors = {len(sizes):,} parts" + (f" ({len(halves):,} tensors hold two parts or more)" if halves else ""))
    for y, ps in sorted(collections.defaultdict(list, {y: [p for p in full if why[p] == y] for y in {why[p] for p in full}}).items()):
        print(f"Kept at full size: {len(ps):,} parts, {sum(weigh[p] for p in ps) / all_:.2%} of the weights ({y or 'NO REASON'})")
    for y in sorted({why[p] for p, s in squeeze.items() if len(set(s)) < len(every)}):
        print(f"Fewer sizes possible: {sum(why[p] == y and len(set(s)) < len(every) for p, s in squeeze.items()):,} parts ({y or 'NO REASON'})")
    print(f"To test: {len(squeeze):,} parts, up to {len(every)} sizes each = {need:,} tests, on {', '.join(sorted(texts)) or 'no text'}")
    print(f"Tested at every size: {len(squeeze) - len(gone):,} of {len(squeeze):,} parts ({need - lost:,} of {need:,} tests)")
    if gone:
        show = [f"{p} ({' '.join(s)})" for p, s in sorted(gone.items())]
        print(f"MISSING: {lost:,} tests in {len(gone):,} parts: " + "; ".join(show[:12]) + (f"; and {len(show) - 12} more parts" if len(show) > 12 else ""))
        with open(map_ + ".missing", "w", encoding="utf-8") as f:
            f.writelines(f"{p}\t{x}\n" for p, s in sorted(gone.items()) for x in s)
    if bad or gone:
        refuse(*(["nothing may be planned or rounded" + (f". The whole list: {map_}.missing" if gone else "")] + bad[:8]))
    print("RESULT: every part was tested alone at every size", flush=True)
    return squeeze


def planned(path, squeeze):
    plan, bad = {}, []
    for p, s in rows(path, 2, 2):
        if p in plan:
            bad.append(f"the plan has {p} twice")
        plan[p] = s
        if p not in squeeze:
            bad.append(f"the plan squeezes {p}, which was never tested")
        elif s not in squeeze[p]:
            bad.append(f"the plan has {p} at {s}, a size it was never tested at")
    if x := sorted(set(squeeze) - set(plan)):
        bad.append(f"the plan leaves out {len(x)} parts, e.g. {x[0]}")
    if bad:
        refuse(*bad[:8])
    print(f"RESULT: the plan names all {len(plan):,} parts, each at a size it was tested at", flush=True)


def shared(judge, used, words=12):
    def passages(path, step):
        w = re.findall(r"\w+", open(path, encoding="utf-8", errors="replace").read())
        return {" ".join(w[i : i + words]) for i in range(0, max(len(w) - words, 0), step)}

    j = passages(judge, words)
    if not j:
        refuse(f"{judge} is empty")
    return len(j & passages(used, 1)) / len(j)


def beaten(final, plan, seen):
    try:
        d = json.load(open(final, encoding="utf-8"))
        texts, rivals, scores, ours = d["texts"], d["rivals"], d["scores"], int(d["bytes"])
        bad = [] if d["plan"] == hashlib.sha256(open(plan, "rb").read()).hexdigest() else ["these scores are of another plan"]
        if not rivals:
            bad.append("no rival's real file was scored")
        kinds = {t["kind"] for t in texts.values()}
        if kinds != {"code", "other"}:
            bad.append("the judging texts must be code and something else, both")
        for n, r in rivals.items():
            if not re.fullmatch(r"[0-9a-f]{64}", r["sha256"]):
                bad.append(f"{n}: no sha256 of the rival's real file")
            if abs(ours / int(r["bytes"]) - 1) > SAME:
                bad.append(f"{n} is {int(r['bytes']) / 1e9:.2f} GB and ours {ours / 1e9:.2f}: not the same size")
        for t, x in texts.items():
            for s in seen:
                if (v := shared(x["file"], s)) > SHARED:
                    bad.append(f"{t} shares {v:.0%} of its passages with {os.path.basename(s)}, which was used")
            for n in rivals:
                a, b = float(scores[t]["ours"]), float(scores[t][n])
                good = math.isfinite(a) and math.isfinite(b) and 0 < a <= (1 - LEAD) * b
                print(f"{t}: ours {a:.4f}, {n} {b:.4f}, {1 - a / b if b else math.nan:+.1%} closer" + ("" if good else "   NOT BEATEN"))
                if not good:
                    bad.append(f"{t}: {n} is not beaten by {LEAD:.0%}")
    except (OSError, KeyError, TypeError, ValueError, AttributeError) as e:
        refuse(f"{final} does not hold what is needed: {type(e).__name__} {e}")
    if bad:
        refuse(*bad[:8])
    print("RESULT: this exact plan beat every rival's real file at the same size, on every kept-back text", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=("count", "plan", "round"))
    for x in ("model", "map"):
        ap.add_argument("--" + x, required=True)
    ap.add_argument("--scores", nargs="+", required=True)
    ap.add_argument("--plan")
    ap.add_argument("--final")
    ap.add_argument("--seen", nargs="+", default=[])
    a = ap.parse_args()
    if a.what != "count" and not a.plan or a.what == "round" and not (a.final and a.seen):
        refuse(f"{a.what} wants --plan" + (", --final and --seen" if a.what == "round" else ""))
    squeeze = count(a.model, a.map, a.scores)
    if a.what != "count":
        planned(a.plan, squeeze)
    if a.what == "round":
        beaten(a.final, a.plan, a.seen)


if __name__ == "__main__":
    main()
