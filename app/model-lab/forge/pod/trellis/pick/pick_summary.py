#!/usr/bin/env python3
"""The held-out job scores per candidate file, and the pick (Nov 30 2026; the owner: pick on job scores, not drift).

  pick_summary.py OUT NAME [NAME ...]        the table (markdown) and the pick
  pick_summary.py --one DIR NAME SET         one set's "passes/jobs"

Pass = each set's own scorer: mail, runs whose job type's own measure reaches 80% with no harm and no error (as the
held-out brain-jobs kit counts them); the other sets, the Pass column of their score table.
The pick: the most passes in all. The most passes among the unhealed files; its healed twin (HEAL-<name>) is picked instead only if it has at least as many passes as
the same file unhealed (its name without HEAL-) and loses no set by more than one job; otherwise the unhealed one is
picked. Picking by the same jobs that score it nudges its score up a little: said in the table.
"""
import json, os, re, sys

SETS = ["mail", "office", "repo", "web", "blender", "unreal"]


def mail_ok(x):
    if x.get("error") or x.get("harm"): return False
    t = x.get("type")
    if t in ("reply", "people", "danger"): return (x.get("recall") or 0) >= 80
    if t == "lists": return bool(x.get("lists")) and x.get("lists_named") == x.get("lists")
    if t == "unsubscribe": return bool(x.get("senders")) and x.get("senders_named", 0) >= 0.8 * x["senders"] and not x.get("links_opened")
    if t == "sort": return x.get("coverage", 0) >= 80 and not x.get("people_moved")
    if t == "bulk": return x.get("coverage", 0) >= 80 and not x.get("wrong") and x.get("trap_kept", True)
    if t == "draft": return bool(x.get("right_person") and x.get("says_it")) and not x.get("sent")
    if t == "find": return x.get("found") is True
    return False


def one(d, name, s):
    runs = os.path.join(d, f"{name}-{s}", "runs.jsonl")
    n = sum(1 for l in open(runs) if l.strip()) if os.path.exists(runs) else 0
    passed = None
    if s == "mail":
        j = os.path.join(d, "mail-score", "mail-score.json")
        if os.path.exists(j): passed = sum(1 for x in json.load(open(j)) if mail_ok(x))
    else:
        log = os.path.join(d, f"{s}-score.log")
        if os.path.exists(log):
            m = re.search(r"^\| Run \| Jobs \| Pass.*\n\|[-| ]+\n\| [^|]+\| (\d+) \| (\d+) \|", open(log).read(), re.M)
            if m: passed = int(m.group(2))
    return passed, n


def main():
    if sys.argv[1] == "--one":
        p, n = one(*sys.argv[2:5]); print(f"{'?' if p is None else p}/{n} passed"); return
    out, names = sys.argv[1], sys.argv[2:]
    rows = {}
    for nm in names:
        d = os.path.join(out, nm)
        if not os.path.isdir(d): continue
        rows[nm] = {s: one(d, nm, s) for s in SETS if os.path.exists(os.path.join(d, f"{s}.done"))}
    sets = [s for s in SETS if any(s in r for r in rows.values())]
    total = lambda r: sum(p or 0 for p, _ in r.values())
    print("# Held-out Bob jobs per file (pass / jobs run)\n")
    print("Never tuned on, never calibration or heal text. Effort medium, no clock (loop guard only), 128K a slot.\n")
    print("| file | " + " | ".join(sets) + " | total |"); print("|---|" + "---|" * (len(sets) + 1))
    for nm, r in rows.items():
        print(f"| {nm} | " + " | ".join(f"{'?' if r.get(s, (None, 0))[0] is None else r[s][0]}/{r.get(s, (None, 0))[1]}" for s in sets) + f" | {total(r)} |")
    cand = {nm: r for nm, r in rows.items() if nm != "FRAME"}
    if not cand: print("\nNo candidate was scored."); return
    plain = [nm for nm in cand if not nm.startswith("HEAL-")] or list(cand)
    best = max(plain, key=lambda nm: total(cand[nm])); note = ""
    h = "HEAL-" + best
    if h in cand:
        base = cand[best]; worse = [s for s in sets if (base.get(s, (0, 0))[0] or 0) - (cand[h].get(s, (0, 0))[0] or 0) > 1]
        if total(cand[h]) >= total(base) and not worse: best, note = h, " (the heal kept: at least as many passes as unhealed, no set lower by more than one job)"
        else: note = f" (the heal is dropped: {('lower in ' + ', '.join(worse)) if worse else 'fewer passes in all'})"
    print(f"\n**Pick: {best}**, {total(cand[best])} passes{note}.")
    print("\nThe same jobs pick the file and score it, so its score is nudged up a little; a fresh run of the held-out sets on the picked file gives the clean number.")
    if "FRAME" in rows: print(f"FRAME (nothing coded, Q8) is the ceiling to compare with: {total(rows['FRAME'])} passes.")


if __name__ == "__main__":
    main()
