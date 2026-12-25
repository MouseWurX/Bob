#!/usr/bin/env python3
"""kit-common/once.py KIT_DIR (Dec 24 2026; the owner: "How do we prevent from spending multiple times and doing the same work multiple times?")
Refuses a rental kit that could pay twice. safety_check.py calls it for every kit; there is no key or comment that skips it.

KIT/question.json
  {"question":  "one question, ending in ?",
   "topic":     "short name of the question, the same one every time it is asked",
   "yes":       {"then": "build", "what": "what happens next"},      then: build, launch, publish, use or stop
   "no":        {"then": "stop", "what": "what happens next"},       a no may not lead to asking again
   "free_test": {"script": "file in the kit", "output": "file in the kit: what it printed", "answer": "yes", "short_of": "what the free test could not show"}
                or {"could_not": "why the question can't be tried on our own processor at all"},
   "paid":      "paid-for.json",                                     a copy of the list below
   "paid_from": "/path/of/the/one/list",                             the list the copy was made of
   "loads":     {"id in the list": "file or folder name the kit's own code reads"},
   "not_used":  {"id in the list": "why this kit has no use for it"},
   "runs":      "file in the kit: one line for each measurement this kit pays for"}

paid-for.json
  {"measurements": [{"id", "model", "what", "cost_usd", "results": "where they are", "tests": ["one line for each measurement"]}],
   "questions":    [{"topic", "question", "answer": "yes" or "no", "cost_usd", "date"}]}
A line names all that would change the number: model and revision | text file's sha256 | part | size | how it was read. The same line twice is the same work twice."""
import json, os, re, sys

THEN = ("build", "launch", "publish", "use", "stop")
AGAIN = re.compile(r"\b(try|tries|trying|run|test|measure|ask|do)\w*\s+(it\s+|this\s+|them\s+)?(again|once more|another|differently)\b|\b(re-?try|re-?run|re-?test|repeat|another\s+(try|trial|run|test|round)|(new|next|second|third|changed|fixed)\s+(trial|try))", re.I)
norm = lambda s: re.sub(r"[^a-z0-9]+", " ", str(s).lower()).strip()
line = lambda s: " | ".join(x.strip() for x in str(s).split("|"))


def words(s, n): return isinstance(s, str) and len(s.split()) >= n


def inside(kit, name):
    """a file of the kit that isn't empty, or None"""
    if not isinstance(name, str) or not name: return None
    p = os.path.realpath(os.path.join(kit, name))
    return p if p.startswith(os.path.realpath(kit) + os.sep) and os.path.isfile(p) and os.path.getsize(p) else None


def code(kit):
    O = []
    for r, ds, fs in os.walk(kit):
        ds[:] = [d for d in ds if d not in ("kit-common", ".git", "__pycache__", "node_modules")]
        for f in sorted(fs):
            if f.endswith((".sh", ".py", ".mjs", ".js")): O += [l for l in open(os.path.join(r, f), encoding="utf-8", errors="replace").read().splitlines() if not l.lstrip().startswith(("#", "//"))]
    return "\n".join(O)


def check(kit):
    """what is wrong with the kit, in words; an empty list means it may go on"""
    bad = []; f = os.path.join(kit, "question.json")
    if not os.path.isfile(f): return ["has no question.json: the one question it pays for, what a yes and a no lead to, and what was already paid for (kit-common/once.py)"]
    try:
        q = json.load(open(f, encoding="utf-8")); assert isinstance(q, dict)
    except (ValueError, AssertionError): return ["question.json can't be read"]
    ask = q.get("question", "")
    if not words(ask, 4) or not ask.strip().endswith("?") or ask.count("?") != 1: bad.append("question.json: 'question' must be one question, ending in a question mark")
    if not norm(q.get("topic")): bad.append("question.json has no topic")
    A = {}
    for w in ("yes", "no"):
        a = q.get(w); a = a if isinstance(a, dict) else {}; A[w] = a
        if a.get("then") not in THEN or not words(a.get("what"), 3): bad.append(f"question.json: a {w} must lead to one of {', '.join(THEN)}, and say what")
        elif AGAIN.search(a["what"]): bad.append(f"question.json: a {w} leads to doing it again ({a['what'][:80]}). A run that can't settle its question isn't paid for")
    if norm(A["yes"].get("what")) == norm(A["no"].get("what")) and A["yes"].get("then") == A["no"].get("then"): bad.append("question.json: a yes and a no lead to the same thing, so the answer isn't worth paying for")
    t = q.get("free_test"); t = t if isinstance(t, dict) else {}
    if "could_not" in t:
        if not words(t["could_not"], 8): bad.append("question.json: say in a full sentence why the question can't be tried for free")
    else:
        for k in ("script", "output"):
            if not inside(kit, t.get(k)): bad.append(f"question.json: the free test's {k} isn't in the kit. The question is tried on our own processor first")
        if t.get("answer") != "yes": bad.append("question.json: the free test didn't say yes, so there is nothing to pay for yet")
        if not words(t.get("short_of"), 4): bad.append("question.json: say what the free test could not show (short_of); if it showed everything, no run is needed")
    p = inside(kit, q.get("paid"))
    if not p: return bad + ["question.json: the list of what was already paid for isn't in the kit (paid)"]
    src = q.get("paid_from")
    if not isinstance(src, str) or not os.path.isabs(src): bad.append("question.json: paid_from must say where the one list is kept")
    elif os.path.isfile(src):
        if open(src, "rb").read() != open(p, "rb").read(): bad.append(f"the kit's copy of the paid-for list isn't the newest one ({src})")
    elif os.path.isdir(os.path.dirname(src)): bad.append(f"the paid-for list {src} isn't there")  # on a pod neither is, and the copy was checked when the zip was made
    try:
        P = json.load(open(p, encoding="utf-8")); M = {m["id"]: m for m in P["measurements"]}; Q = P["questions"]; assert len(M) == len(P["measurements"]), "two entries with one id"
        done = {}
        for i, m in M.items():
            if not isinstance(m["tests"], list) or not m["tests"]: raise ValueError(f"{i} names no tests")
            for x in m["tests"]: done.setdefault(line(x), i)
        for o in Q:
            if norm(o["topic"]) == norm(q.get("topic")): bad.append(f"this question was already paid for and answered {o['answer']} ({o.get('date', 'no date')}, ${o.get('cost_usd', '?')}): {o.get('question', o['topic'])}")
            elif norm(o.get("question")) == norm(ask): bad.append(f"the same question stands in the list under the topic {o['topic']}, answered {o['answer']}")
    except (ValueError, KeyError, TypeError, AssertionError) as e: return bad + [f"the paid-for list can't be used: {type(e).__name__} {e}"]
    L = q.get("loads") if isinstance(q.get("loads"), dict) else {}; U = q.get("not_used") if isinstance(q.get("not_used"), dict) else {}; src_code = code(kit)
    for i in sorted((set(L) | set(U)) - set(M)): bad.append(f"question.json names {i}, which isn't in the paid-for list")
    for i, m in M.items():
        if i in L:
            if not words(L[i], 1) or L[i] not in src_code: bad.append(f"question.json says the kit loads {i} from {L[i]!r}, but its code never names that")
        elif not words(U.get(i), 4): bad.append(f"{i} was paid for (${m.get('cost_usd', '?')}: {m.get('what', '')}) and the kit neither loads it nor says why not")
    r = inside(kit, q.get("runs"))
    if not r: return bad + ["question.json: runs must name a file with one line for each measurement the kit pays for"]
    R = [line(l) for l in open(r, encoding="utf-8") if l.strip()]
    if any(x.count("|") < 4 for x in R): bad.append(f"{q['runs']}: every line names model | text | part | size | how it was read")
    twice = [x for x in R if x in done]
    if twice: bad.append(f"{len(twice)} of its {len(R)} measurements were already paid for, first {twice[0]} (in {done[twice[0]]})")
    if len(set(R)) != len(R): bad.append(f"{q['runs']} names a measurement more than once")
    return bad


if __name__ == "__main__":
    b = check(sys.argv[1])
    if b: print("PAYS TWICE, or could:"); [print("  " + x) for x in b]; sys.exit(1)
    print("ONCE OK: one question, tried for free first, a no ends it, nothing in it was paid for before")
