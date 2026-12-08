#!/usr/bin/env python3
"""Check cut_drift.py against a stand-in server (no engine): a tiny reference file, a server whose odds equal the
reference's with all experts on and shift when a keep list is set.

  python run_cut_drift_test.py

Checks: reads the reference file's layout, sends the chunk's tokens with BOS in front and the right prompt_odds_from,
drift near 0 and same top 100% when the odds match, drift up when the mask is on, lumped KLD never above the full KLD,
and the mask cleared at the end."""
import json, os, struct, subprocess, sys, tempfile, threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, ".."))
import cut_drift as C  # noqa: E402

N_CTX, NV, NCH, BOS = 16, 40, 2, 1
rng = np.random.default_rng(5)
TOK = rng.integers(2, NV, size=(NCH, N_CTX)).astype("<i4")
LOGITS = rng.standard_normal((NCH, N_CTX, NV)) * 2.0          # what the "model" says at each place


def logp(x): x = x - x.max(); return x - np.log(np.exp(x).sum())


def write_ref(path):
    first = N_CTX // 2; rows = N_CTX - 1 - first; nv = 2 * ((NV + 1) // 2) + 4
    with open(path, "wb") as f:
        f.write(b"_logits_" + struct.pack("<Iii", N_CTX, NV, NCH)); f.write(TOK.tobytes())
        for c in range(NCH):
            for j in range(rows):
                lp = logp(LOGITS[c, first + j]); mn = -16.0; sc = (lp.max() - mn) / 65535
                u = np.clip(np.round((lp - mn) / sc), 0, 65535).astype("<u2")
                row = np.zeros(nv, "<u2"); row[:4] = np.frombuffer(np.array([sc, mn], "<f4").tobytes(), "<u2"); row[4:4 + NV] = u
                f.write(row.tobytes())


STATE = {"keep": "unset", "seen": []}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, obj): b = json.dumps(obj).encode(); self.send_response(200); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self._send({"status": "ok"})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/expert-mask": STATE["keep"] = body["keep"]; return self._send({"ok": True})
        if self.path == "/tokenize": return self._send({"tokens": [BOS]})
        STATE["seen"].append(body)
        c = [i for i in range(NCH) if list(TOK[i][1:]) == body["prompt"][1:]][0]
        k, fr = body["prompt_odds"], body["prompt_odds_from"]
        ids, top = [], []
        for pos in range(fr - 1, N_CTX - 1):                     # logits at pos score token pos + 1
            x = LOGITS[c, pos] + (rng.standard_normal(NV) * 1.5 if STATE["keep"] else 0)
            lp = logp(x); o = np.argsort(-lp)[:k]; ids.append(o.tolist()); top.append(lp[o].tolist())
        self._send({"content": "", "prompt_odds": {"from": fr, "n": len(ids), "k": k, "top_ids": ids, "top": top}})


def main():
    fails = []
    def check(ok, what): print(("PASS " if ok else "FAIL ") + what); (None if ok else fails.append(what))
    srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    with tempfile.TemporaryDirectory() as d:
        ref = os.path.join(d, "q.kld"); write_ref(ref)
        n_ctx, n_vocab, n_chunk, first, toks, odds = C.read_ref(ref)
        check((n_ctx, n_vocab, n_chunk, first) == (N_CTX, NV, NCH, N_CTX // 2) and odds.shape[1] == N_CTX - 1 - N_CTX // 2, "reads the reference layout")
        lp = C.ref_logp(odds[0, 0], NV); check(np.abs(lp - logp(LOGITS[0, first])).max() < 1e-3, "decodes the reference's log odds")
        def run(keep):
            cmd = [sys.executable, os.path.join(HERE, "..", "cut_drift.py"), "--server", url, "--ref", ref, "--k", "8", "--out", os.path.join(d, "o.json")]
            if keep: kf = os.path.join(d, "keep.json"); open(kf, "w").write(json.dumps({"keep": [[0, 1, 2], None]})); cmd += ["--keep", kf]
            r = subprocess.run(cmd, capture_output=True, text=True)
            if r.returncode: print(r.stderr[-800:]); return None
            return json.load(open(os.path.join(d, "o.json")))
        a = run(False)
        check(a is not None and a["kld_mean"] < 1e-3 and a["same_top"] == 1.0 and a["places"] == NCH * (N_CTX - 1 - N_CTX // 2), f"uncut: drift ~0, same top 100% ({a})")
        b0 = STATE["seen"][0]
        check(b0["prompt"][0] == BOS and b0["prompt"][1:] == [int(t) for t in TOK[0][1:]] and b0["prompt_odds_from"] == N_CTX // 2 + 1 and b0["cache_prompt"] is False,
              "sends BOS + the chunk's tokens, odds from n_ctx/2 + 1, no prompt cache")
        b = run(True)
        check(b is not None and b["kld_mean"] > 0.05 and b["cut"], f"cut: drift goes up ({b and b['kld_mean']:.4f})")
        check(STATE["keep"] is None, "mask cleared at the end")
        worst = 0.0
        for _ in range(200):
            p = logp(rng.standard_normal(NV) * 2); q = logp(rng.standard_normal(NV) * 2)
            full = float((np.exp(p) * (p - q)).sum()); o = np.argsort(-q)[:8]
            worst = max(worst, C.lumped_kld(p, o, q[o]) - full)
        check(worst <= 1e-9, f"lumped KLD never above the full KLD (worst {worst:.2e})")
    srv.shutdown()
    print("all passed" if not fails else f"{len(fails)} failed"); sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
