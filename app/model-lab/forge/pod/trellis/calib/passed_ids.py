#!/usr/bin/env python3
"""The jobs a set's own scorer passed (Nov 30 2026; the owner: "The heal should be on our successful jobs in the
models tool-shape"). Only tuning-set runs come here; held-out jobs never do.

  passed_ids.py SET SCORE_DIR      one job id a line: the runs Bob's scorer for SET passed
mail: mail-score.json, counted as the held-out kit counts a pass (pick_summary.mail_ok); the others: <set>-score.json's
"scores", verdict "pass" (a run the test world decided is never a pass).
"""
import json, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pick"))
from pick_summary import mail_ok  # noqa: E402

s, d = sys.argv[1], sys.argv[2]
j = os.path.join(d, f"{s}-score.json")
if not os.path.exists(j): sys.exit(f"passed_ids: no {j}")
r = json.load(open(j))
if s == "mail": ids = [x.get("id") for x in r if mail_ok(x)]
else: ids = [x.get("id") for v in r.values() if isinstance(v, dict) for x in v.get("scores", []) if x.get("verdict") == "pass"]
for i in ids:
    if i and not str(i).startswith(("mail-h-", "office-h-", "repo-h-")): print(i)
