"""Counting fails in replies, and the rules for a win. No model, no server: only text and numbers."""
import collections
import json
import math
import re

import answers


def period(t):
    """The length of the piece the end of a list of words or letters repeats, or 0."""
    n = len(t)
    for p in range(1, n // 3 + 1):
        k = max(3 * p, 24)
        if k > n:
            break
        if all(t[-i] == t[-i - p] for i in range(1, k - p + 1)):
            return p
    return 0


def loops(text):
    """True when the end of a reply repeats itself: the last 480 letters nearly exactly, or half of the 4-word groups in the last 200 words three times."""
    u = text[-480:]
    if len(u) == 480:
        i = u.rfind(u[-40:], 0, 479)
        p = 440 - i
        if i >= 0 and p <= 160 and sum(x == y for x, y in zip(u[p:], u)) >= 0.97 * (480 - p):
            return True
    for p in range(161, min(1500, len(text) // 2) + 1):   # a longer piece, said twice in a row word for word
        k = max(p, 480)
        if len(text) >= k + p and text[-1] == text[-1 - p] and text[-k:] == text[-k - p:-p]:
            return True
    w = text.split()[-200:]
    if len(w) < 40:
        return False
    g = [tuple(w[i:i + 4]) for i in range(len(w) - 3)]
    c = collections.Counter(g)
    return sum(c[x] >= 3 for x in g) >= len(g) / 2


def loop_start(words):
    """Where a reply's repeating part begins (a place in its list of words or tokens): the first place from which most 4-groups come back later."""
    g = [tuple(words[i:i + 4]) for i in range(len(words) - 3)]
    if not g:
        return 0
    later = collections.Counter(g)
    back = []
    for x in g:
        later[x] -= 1
        back.append(later[x] >= 2)
    best = len(g)
    good = 0
    for i in range(len(g) - 1, -1, -1):
        good += back[i]
        n = len(g) - i
        # the last copies have nothing after them, so leave out the tail when it is judged
        if n > 40 and good >= 0.6 * (n - n // 3) and back[i]:
            best = i
    return best if best < len(g) else max(0, len(words) // 2)


def check(q, text, stop):
    """Right or wrong by the question's own check; None when it has none."""
    c = q.get("check")
    if not c:
        return None
    if loops(text):
        return False
    k = c["kind"]
    if k == "number":
        b = re.findall(r"\\boxed\{([^{}]*)\}", text) or re.findall(r"Answer:\s*(.+)", text) or [text]
        n = re.findall(r"-?\d[\d,]*\.?\d*", b[-1])
        try:
            return bool(n) and abs(float(n[-1].replace(",", "").rstrip(".")) - float(c["answer"])) < 1e-6
        except ValueError:
            return False
    if k == "text":
        return any(re.search(r"(?<!\w)" + re.escape(a.lower()) + r"(?!\w)", text.lower()) for a in c["accept"])
    if k == "tool":   # one call, right name, right arguments; or no call at all when none is needed
        calls = tool_calls(text)
        if c["call"] is None:
            return not calls and "arguments" not in text and stop == "eos"
        return len(calls) == 1 and calls[0] == (c["call"]["name"], c["call"]["arguments"])
    if k == "ends":
        return stop == "eos" and len(text.split()) >= c.get("words", 1)
    raise SystemExit(f"unknown check {k!r}")


def tool_calls(text):
    out = []
    d = json.JSONDecoder()
    for m in re.finditer(r"\[TOOL_CALLS\](\w+)\[ARGS\]", text):
        try:
            out.append((m[1], d.raw_decode(text[m.end():].lstrip())[0]))
        except ValueError:
            pass
    i = 0
    while (i := text.find("{", i)) >= 0:
        try:
            j, n = d.raw_decode(text[i:])
        except ValueError:
            i += 1
            continue
        i += n
        if isinstance(j, dict) and "name" in j and isinstance(j.get("arguments"), dict):
            out.append((j["name"], j["arguments"]))
    return out


def sign(better, worse):
    """Two-sided exact sign test."""
    n = better + worse
    return 1.0 if not n else min(1.0, 2 * sum(math.comb(n, i) for i in range(min(better, worse) + 1)) / 2 ** n)


def compare(old, new):
    """old, new: {id: row}. Paired numbers for each kind of job."""
    out = {}
    kinds = {}
    for i in old:
        if i in new:
            kinds.setdefault(old[i]["kind"], []).append(i)
    for k, ids in sorted(kinds.items()):
        a, b = [old[i] for i in ids], [new[i] for i in ids]
        lu = sum(x["loop"] and not y["loop"] for x, y in zip(a, b))
        ld = sum(y["loop"] and not x["loop"] for x, y in zip(a, b))
        ru = sum(y["ok"] is True and x["ok"] is False for x, y in zip(a, b))
        rd = sum(x["ok"] is True and y["ok"] is False for x, y in zip(a, b))
        S = lambda r: dict(loops=sum(x["loop"] for x in r), limit=sum(x["stop"] == "limit" and not x["loop"] for x in r), right=sum(x["ok"] is True for x in r),
                           empty=sum(not x["text"].strip() for x in r), words=sorted(len(x["text"].split()) for x in r)[len(r) // 2])
        out[k] = dict(n=len(ids), old=S(a), new=S(b), loops_fixed=lu, loops_new=ld, p_loops=sign(lu, ld), won=ru, lost=rd, p_right=sign(ru, rd))
    return out


def verdict(parent, fix, rnd, rules, group=None, first=None):
    """The rule for keeping a repair: no part worse, and the part it was made for ahead: not getting stuck.
    parent, fix, rnd: {id: row} for the same final jobs, by the parent, the fix and the same change to other experts.
    first: the very first version's, when that isn't the parent. A kind that has fallen far below it holds the fix back.
    Returns (state, reasons, the answer check, the same check on stuck replies, each kind). State: better, held (it won, but another kind got worse or is far below the first version), promising, uncertain or worse."""
    P, F, X = parent.values(), fix.values(), rnd.values()
    kind = {r["id"].split("#")[0]: r["kind"] for r in P}
    state, why, right, parts = answers.judge(answers.shares(P), answers.shares(F), group, kind, None, rules["p"], rules["lean_p"])
    stuck = answers.compare(answers.shares(P, "loop"), answers.shares(F, "loop"), group)
    a, b, x = (sum(r["loop"] for r in v) for v in (P, F, X))
    end = [sum(r["loop"] or r["stop"] == "limit" for r in v) for v in (P, F)]
    if answers.ahead(stuck, rules["p"]):
        return "worse", why + [f"more stuck replies ({a} to {b})"], right, stuck, parts
    low = answers.fallen(answers.shares(first.values()), answers.shares(F), kind, group) if first else {}
    no = [t for t, wrong in ((f"stuck replies went from {a} to {b}, which could be luck ({stuck['luck']:.3f})", not answers.behind(stuck, rules["p"])),
                             ("the same change to other experts left as few stuck", x <= b),
                             (f"more replies ran out of room ({end[0]} to {end[1]})", end[1] > end[0])) if wrong]
    hurt = any("got worse" in w for w in why)
    if state != "worse" and (hurt or low):
        why = (why if hurt else []) + [f"{k} is now far below the first version: {answers.say(c)}" for k, c in low.items()]
        return "held" if state in ("better", "held") or not no else "uncertain", why, right, stuck, {**parts, "fallen": low}
    if state in ("promising", "uncertain"):
        if not no:
            return "better", [], right, stuck, parts
        why += no
        if b < a and stuck["luck"] <= rules["lean_p"] and len(no) == 1:
            state = "promising"
    return state, why, right, stuck, parts
