"""Run the GVS5H paper's own benchmark driver with Bob's port as the solver.

The paper's code (github.com/slee-persis/GVS5H, MIT) picks the problems (LCB-100, LiveCodeBench release_v6), grades
them with its hidden tests and writes the results. Only the solver changes: its multiagent_solve is swapped for
Bob's src/gvs5h.js (through gvs5h-cli.mjs). Everything else is the paper's, so the numbers compare.

    python bob_bench.py --paper <GVS5H checkout> -- --engine multiagent --only lcb --lcb 20 --out bob.json

Env: GVS5H_URL, GVS5H_MODEL, GVS5H_THINK (paper|bob), as gvs5h-cli.mjs reads them. MULTIAGENT_WS sets where
each problem's ledger folder goes (as in the paper).
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(HERE, "gvs5h-cli.mjs")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--paper", required=True, help="the GVS5H repository checkout")
    ap.add_argument("rest", nargs=argparse.REMAINDER)
    a = ap.parse_args()
    esc = os.path.join(os.path.abspath(a.paper), "codebase", "v2-current", "escalation")
    sys.path.insert(0, esc)
    import multiagent  # the paper's module: its workspace root and slug are reused

    def bob_solve(problem_text, spec, log=None, status_out=None, tests=None):
        log = log or (lambda *x, **k: None)
        ws = os.path.join(multiagent.WS_ROOT, multiagent._slug(problem_text))
        payload = {"problem": problem_text, "kind": spec["kind"], "ws": ws,
                   "tests": [{"input": getattr(t, "input", "") or "", "output": getattr(t, "output", "") or "",
                              "testtype": str(getattr(t, "testtype", ""))} for t in (tests or [])]}
        p = subprocess.run(["node", CLI], input=json.dumps(payload), capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        for line in (p.stderr or "").splitlines():
            log(line.strip())
        if p.returncode != 0:
            raise RuntimeError(f"gvs5h-cli failed (exit {p.returncode}): {(p.stderr or '')[-300:]}")
        out = json.loads(p.stdout.strip().splitlines()[-1])
        if status_out is not None:
            status_out.update({"ws": out["ws"], "n_calls": out["calls"], "truncated_calls": out["truncated"],
                               "finish_reason": out["finish"]})
        return out["answer"]

    multiagent.multiagent_solve = bob_solve
    os.chdir(esc)
    rest = a.rest[1:] if a.rest[:1] == ["--"] else a.rest
    sys.argv = [os.path.join(esc, "run_bench.py")] + rest
    import run_bench
    run_bench.main()


if __name__ == "__main__":
    main()
