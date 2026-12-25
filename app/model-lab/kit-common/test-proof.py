#!/usr/bin/env python3
"""kit-common/test-proof.py: proof.py against every way a check was got round or missed on Dec 24 2026. No GPU, no network, a second."""
import hashlib, json, os, struct, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SIZES = ("IQ2_S", "IQ3_S", "Q4_K")
failed = []


def kit(d, **ch):
    P = lambda n: os.path.join(d, n)
    names = {"a.weight": [64, 64], "b.weight": [64, 64], "c.weight": [64, 64], "norm.weight": [64]}
    h = json.dumps({n: {"dtype": "F16", "shape": s, "data_offsets": [0, 0]} for n, s in names.items()}).encode()
    open(P("m.safetensors"), "wb").write(struct.pack("<Q", len(h)) + h)
    m = [f"{n}\t{n[0]}\t{' '.join(SIZES)}\t" for n in ("a.weight", "b.weight", "c.weight")] + ["norm.weight\tnorm\tfull\tone row of numbers"]
    s = [f"{p}\t{z}\t{t}\t0.0{i + 1}" for p in "abc" for i, z in enumerate(SIZES) for t in ("wiki", "code")]
    plan = [f"{p}\tIQ3_S" for p in "abc"]
    m, s, plan = ch.get("map", lambda x: x)(m), ch.get("scores", lambda x: x)(s), ch.get("plan", lambda x: x)(plan)
    for n, x in (("map.tsv", m), ("scores.tsv", s), ("plan.tsv", plan)):
        open(P(n), "w").write("\n".join(x) + "\n")
    word = lambda k: " ".join(f"{k}{i}" for i in range(900))
    for n in ("w", "k", "used"):
        open(P(n), "w").write(word(n))
    f = {"plan": hashlib.sha256(open(P("plan.tsv"), "rb").read()).hexdigest(), "bytes": 1000000, "rivals": {"X": {"bytes": 1005000, "sha256": "a" * 64}},
         "texts": {"wiki2": {"file": P("w"), "kind": "other"}, "code2": {"file": P("k"), "kind": "code"}}, "scores": {"wiki2": {"ours": 0.08, "X": 0.1}, "code2": {"ours": 0.07, "X": 0.1}}}
    ch.get("final", lambda x: x)(f)
    open(P("final.json"), "w").write(json.dumps(f))
    if "after" in ch:
        ch["after"](d)


def ask(name, what, want, says="", env=None, **ch):
    with tempfile.TemporaryDirectory() as d:
        kit(d, **ch)
        P = lambda n: os.path.join(d, n)
        r = subprocess.run([sys.executable, os.path.join(HERE, "proof.py"), what, "--model", d, "--map", P("map.tsv"), "--scores", P("scores.tsv"), "--plan", P("plan.tsv"), "--final", P("final.json"), "--seen", P("used")],
                           capture_output=True, text=True, env={**os.environ, **(env or {})})
    good = r.returncode == want and says in r.stdout
    print(("ok   " if good else "FAIL ") + name)
    if not good:
        failed.append(name); print(r.stdout, r.stderr)


put = lambda at, v: lambda f: at(f, v)
ask("everything tested, planned and won: goes on", "round", 0, "beat every rival")
ask("one test missing: named, and nothing starts", "count", 3, "b (IQ3_S)", scores=lambda s: [x for x in s if not x.startswith("b\tIQ3_S")])
ask("a test with one text missing counts as missing", "count", 3, "b (IQ3_S)", scores=lambda s: [x for x in s if not x.startswith("b\tIQ3_S\tcode")])
ask("a score that is no number counts as missing", "count", 3, "a (IQ2_S)", scores=lambda s: ["a\tIQ2_S\twiki\tnan"] + s[1:])
ask("no scores at all", "count", 3, "0 of 3 parts", scores=lambda s: [])
ask("two different scores for one test", "count", 3, "two different scores", scores=lambda s: s + ["a\tIQ2_S\twiki\t0.5"])
ask("a tensor of the model nobody listed", "count", 3, "not in the parts list", map=lambda m: m[1:])
ask("a part left at full size without a reason", "count", 3, "nothing says why", map=lambda m: m[:-1] + ["norm.weight\tnorm\tfull\t"])
ask("a size left out without a reason", "count", 3, "has no IQ2_S", map=lambda m: ["a.weight\ta\tIQ3_S Q4_K\t"] + m[1:], scores=lambda s: [x for x in s if not x.startswith("a\tIQ2_S")])
half = lambda m: ["a.weight#gate\ta\t" + " ".join(SIZES), "a.weight#up\tup\t" + " ".join(SIZES)] + m[1:]
ask("a tensor that holds two parts wants both tested", "count", 3, "up (IQ2_S IQ3_S Q4_K)", map=half)
ask("and passes with both", "count", 0, "hold two parts", map=half, scores=lambda s: s + [x.replace("a\t", "up\t", 1) for x in s if x.startswith("a\t")])
ask("one half listed without the other", "count", 3, "only one half", map=lambda m: half(m)[:1] + m[1:])
ask("a missing test stops the rounding too, whatever the scores say", "round", 3, "MISSING", scores=lambda s: s[2:])
ask("a plan at a size never tested", "plan", 3, "never tested at", plan=lambda p: ["a\tQ3_K"] + p[1:])
ask("a plan that leaves a part out", "plan", 3, "leaves out", plan=lambda p: p[1:])
ask("scores of another plan", "round", 3, "another plan", final=lambda f: f.update(plan="0" * 64))
ask("a rival that is not beaten on code", "round", 3, "code2: X is not beaten", final=lambda f: f["scores"]["code2"].update(ours=0.11))
ask("a rival that is ahead only by noise", "round", 3, "not beaten", final=lambda f: f["scores"]["wiki2"].update(ours=0.0995))
ask("no code among the texts", "round", 3, "must be code", final=lambda f: f["texts"]["code2"].update(kind="other"))
ask("a rival of another size", "round", 3, "not the same size", final=lambda f: f["rivals"]["X"].update(bytes=1100000))
ask("no rival", "round", 3, "no rival", final=lambda f: f.update(rivals={}))
ask("a judging text that was used", "round", 3, "which was used", after=lambda d: open(os.path.join(d, "used"), "w").write(open(os.path.join(d, "k")).read()))
ask("no final scores", "round", 3, "does not hold", after=lambda d: os.remove(os.path.join(d, "final.json")))
ask("a leftover marker file and old keys change nothing", "count", 3, "MISSING", env={"GO_ON": "1", "GATE_OVERRIDE": "the owner said so", "KC_SMALL": "1"}, scores=lambda s: s[1:],
    after=lambda d: [open(os.path.join(d, n), "w").write("ok") for n in ("first-all.txt", "passed", "plans.done")])
print(f"{len(failed)} failed" if failed else "ALL PROOF CHECKS PASSED")
sys.exit(bool(failed))
