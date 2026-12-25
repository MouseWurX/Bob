#!/usr/bin/env python3
"""kit-common/test-once.py: once.py against the ways a kit could pay twice. No GPU, no network, a second.
test-once.py good DIR writes the files of a kit that passes, for the other tests here"""
import json, os, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import once

K = "model@1 | text aa | experts, layer {} | IQ2_S | picks held"


def good(d):
    os.makedirs(d, exist_ok=True); W = lambda n, s: open(os.path.join(d, n), "w", encoding="utf-8").write(s if isinstance(s, str) else json.dumps(s))
    W("paid-for.json", dict(measurements=[dict(id="trial-1", model="model", what="24 experts", cost_usd=2.4, results="r/trial-1.jsonl", tests=[K.format(i) for i in (1, 2)]), dict(id="speed", model="model", what="speed", cost_usd=1, results="r/speed", tests=["model@1 | - | whole | IQ2_S | speed on a card"])],
                            questions=[dict(topic="do singles add up", question="Do the single tests add up to whole files?", answer="no", cost_usd=2.4, date="Dec 24")]))
    W("free.py", "print('the small stand-in says yes')\n"); W("free.txt", "the small stand-in says yes\n"); W("runs.txt", "\n".join(K.format(i) for i in (3, 4)) + "\n"); W("read.py", "open('trial-1.jsonl')\n")
    W("question.json", dict(question="Does our mix beat the rival's real file?", topic="mix against rival, 56 GB", yes=dict(then="build", what="that one file is rounded"), no=dict(then="stop", what="the model is left alone for good"),
                            free_test=dict(script="free.py", output="free.txt", answer="yes", short_of="how the full model behaves"), paid="paid-for.json", paid_from="/no/such/folder/paid-for.json", loads={"trial-1": "trial-1.jsonl"}, not_used={"speed": "speed says nothing about answers"}, runs="runs.txt"))


def main():
    failed = []; n = 0
    def case(name, want, q=None, p=None, files=None):
        nonlocal n; n += 1
        with tempfile.TemporaryDirectory() as d:
            good(d)
            for f, change in (("question.json", q), ("paid-for.json", p)):
                if change: x = json.load(open(os.path.join(d, f))); change(x, d); json.dump(x, open(os.path.join(d, f), "w"))
            for f, s in (files or {}).items():
                if s is None: os.remove(os.path.join(d, f))
                else: open(os.path.join(d, f), "w").write(s)
            bad = once.check(d); ok = not bad if want is None else any(want in b for b in bad); print(("ok   " if ok else "FAIL ") + name); ok or failed.append((name, bad))
    def put(*ks): *path, v = ks; return lambda x, d: (lambda o: o.__setitem__(path[-1], v))(__import__("functools").reduce(lambda o, k: o[k], path[:-1], x))
    def cut(k): return lambda x, d: x.pop(k)
    case("a kit that asks one new thing passes", None)
    case("no question.json", "no question.json", files={"question.json": None}); case("a question.json that can't be read", "can't be read", files={"question.json": "{"}); case("a list instead", "can't be read", files={"question.json": "[]"})
    case("two questions in one", "one question", put("question", "Is it better? And is it faster?")); case("no question", "one question", put("question", "Test all the parts of it."))
    for w in ("try again with other limits", "a changed trial with more text", "we rerun it on code", "repeat it with new words", "do it once more", "run another test", "test it differently", "the next trial"):
        case(f"a no that leads to: {w}", "doing it again", put("no", "what", w))
    case("a no that leads to nothing named", "a no must lead", put("no", {"then": "retry", "what": "look at it some more"})); case("a yes left out", "a yes must lead", cut("yes"))
    case("both answers lead to the same", "same thing", put("no", {"then": "build", "what": "that one file is rounded"}))
    case("no free test", "free test's script", cut("free_test")); case("a free test that isn't in the kit", "free test's output", files={"free.txt": None}); case("an empty output", "free test's output", files={"free.txt": ""})
    case("a file from outside the kit", "free test's script", put("free_test", "script", "../../../etc/passwd")); case("a free test that said no", "didn't say yes", put("free_test", "answer", "no"))
    case("a free test that couldn't be done, said in full", None, put("free_test", {"could_not": "it asks how fast one graphics card is, and we have none here"})); case("the same, waved off", "full sentence", put("free_test", {"could_not": "too slow"}))
    case("no list", "isn't in the kit", files={"paid-for.json": None}); case("an empty list", "can't be used", files={"paid-for.json": "{}"}); case("an entry that names no tests", "names no tests", p=put("measurements", 0, "tests", []))
    case("the question was answered before", "already paid for and answered no", put("topic", "Do singles add up?")); case("the same question under another name", "same question", put("question", "Do the single tests add up to whole files?"))
    case("a measurement paid for before", "were already paid for", files={"runs.txt": K.format(2) + "\n" + K.format(3) + "\n"}); case("the same with other spaces", "were already paid for", files={"runs.txt": K.format(2).replace(" | ", "|") + "\n"})
    case("a measurement twice", "more than once", files={"runs.txt": (K.format(3) + "\n") * 2}); case("measurements that say too little", "every line names", files={"runs.txt": "experts, layer 3\n"}); case("no list of measurements", "runs must name", files={"runs.txt": None})
    case("paid results that are left out without a word", "neither loads it", put("not_used", {})); case("paid results it says it loads but never reads", "never names that", files={"read.py": "# trial-1.jsonl\n"}); case("a name that isn't in the list", "isn't in the paid-for list", put("not_used", "old", "it was of no use here"))
    def kept(same):
        def f(x, d): e = os.path.join(d, "kept"); os.makedirs(e); s = open(os.path.join(d, "paid-for.json")).read(); open(os.path.join(e, "list.json"), "w").write(s if same else s + " "); x["paid_from"] = os.path.join(e, "list.json")
        return f
    case("the newest list", None, kept(True)); case("an old copy of the list", "isn't the newest", kept(False)); case("nowhere the list is kept", "paid_from", cut("paid_from")); case("a list that has moved", "isn't there", lambda x, d: x.update(paid_from=os.path.join(d, "gone.json")))
    if failed: [print("FAILED:", *f) for f in failed]; sys.exit(1)
    print(f"ALL {n} ONCE CHECKS PASSED")


if __name__ == "__main__": good(sys.argv[2]) if sys.argv[1:2] == ["good"] else main()
