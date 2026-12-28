"""Talks to one Lamplight server: starts it, asks questions, loads LoRAs into it live and switches experts off."""
import concurrent.futures as futures
import json
import os
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request

import judge


class Engine:
    def __init__(self, cfg, log):
        self.c = cfg
        self.url = f"http://127.0.0.1:{cfg.get('port', 8199)}"
        self.log = log
        self.p = None
        self.live = None
        self.ids = {}
        self.at_once = cfg.get("at_once", 8)
        self.lock = threading.Lock()

    def __enter__(self):
        try:
            self.start()
        except BaseException:
            self.stop()
            raise
        return self

    def __exit__(self, *_):
        self.stop()

    def start(self, loras=()):
        port = self.c.get("port", 8199)
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                raise SystemExit(f"port {port} is in use: another server would answer for this one")
        exe = os.path.join(self.c["engine"], "llama-server" + (".exe" if os.name == "nt" else ""))
        cmd = [exe, "-m", self.c["model"], "--port", str(port), "--no-webui", "-np", str(self.at_once), "-c", str(self.at_once * self.c.get("room", 2048)), "--no-kv-unified", *self.c.get("engine_args", [])]
        for f in loras:
            cmd += ["--lora", f]
        if loras:
            cmd.append("--lora-init-without-apply")
        self.p = subprocess.Popen(cmd, env={**os.environ, "LAMPLIGHT_LIVE_LORA": "1", **self.c.get("engine_env", {})}, stdout=open(self.log, "ab"), stderr=subprocess.STDOUT)
        t = time.time()
        while True:
            try:
                if self.call("/health").get("status") == "ok":
                    break
            except (OSError, ValueError, RuntimeError):
                pass   # 503 while the model loads
            if self.p.poll() is not None:
                raise SystemExit(f"the engine stopped while loading, see {self.log}")
            if time.time() - t > self.c.get("load_minutes", 15) * 60:
                self.stop()
                raise SystemExit("the engine took too long to load")
            time.sleep(0.5)
        self.ids = {os.path.abspath(f): i for i, f in enumerate(loras)}

    def stop(self):
        if self.p and self.p.poll() is None:
            self.p.terminate()
            try:
                self.p.wait(30)
            except subprocess.TimeoutExpired:
                self.p.kill()
                self.p.wait()
        self.p = None

    def call(self, path, body=None, minutes=60):
        r = urllib.request.Request(self.url + path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=minutes * 60) as h:
                return json.load(h)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{path}: {e.code} {e.read()[:300].decode(errors='replace')}") from None

    def lora(self, path):
        """The number of a LoRA in the running server; loads it on first use, at strength 0 so nobody gets it unasked."""
        path = os.path.abspath(path)
        if path not in self.ids:
            if self.live is None:
                self.live = "/lora-adapters/load" in self.can()
            if self.live:
                self.ids[path] = self.call("/lora-adapters/load", {"path": path, "scale": 0})["id"]
            else:   # an engine without live loading is started again with this LoRA alone
                self.stop()
                self.start([path])
        return self.ids[path]

    def can(self):
        """The calls this engine knows, out of the ones an older one lacks."""
        try:
            self.call("/lora-adapters/load", {})
        except RuntimeError as e:
            if " 404 " in str(e):
                return []
        return ["/lora-adapters/load"]

    def drop(self, path):
        i = self.ids.pop(os.path.abspath(path), None)
        if i is not None and self.live:
            self.call("/lora-adapters/unload", {"id": i})
        elif i is not None:
            self.stop()   # lets go of the file; the next question starts it again

    def use(self, path):
        if not self.p:
            self.start([path] if path and self.live is False else [])
        want = self.lora(path) if path else None
        return [{"id": i, "scale": 1.0 if i == want else 0.0} for i in self.ids.values()]

    def switch_off(self, experts, n_expert):
        """experts: {layer: [expert]} may not be picked. {} = all on again."""
        if not experts:
            self.call("/expert-mask", {"keep": None})
            return
        n = self.call("/expert-mask")["n_layer"]
        self.call("/expert-mask", {"keep": [[e for e in range(n_expert) if e not in experts[l]] if l in experts else None for l in range(n)]})

    def tokens(self, text):
        return self.call("/tokenize", {"content": text, "add_special": False, "parse_special": True})["tokens"]

    def text(self, tokens):
        return self.call("/detokenize", {"tokens": tokens})["content"]

    def picks(self, tokens, lora):
        """{(layer, expert): times picked} while these exact words are read."""
        r = self.call("/completion", dict(prompt=tokens, n_predict=1, temperature=0, cache_prompt=False, expert_trace=True, lora=self.use(lora)))
        t = r.get("expert_trace") or {}
        if not t.get("layers"):
            raise SystemExit("this engine does not say which experts fire (expert_trace)")
        return {(l, e): c for l, row in enumerate(t["layers"]) if row for e, c in enumerate(row) if c}, t["experts"]

    def write(self, rows, lora, out, note=""):
        """Answers for rows (id, prompt as text or tokens, seed, max). Each goes to `out` at once, so a stopped run carries on."""
        have = {}
        if os.path.exists(out):
            keep = []
            for line in open(out, encoding="utf-8"):
                try:
                    x = json.loads(line)
                    have[x["id"]] = x
                    keep.append(line if line.endswith("\n") else line + "\n")
                except ValueError:
                    pass   # half a line from a run that was cut off
            with open(out + ".new", "w", encoding="utf-8") as f:
                f.writelines(keep)
            os.replace(out + ".new", out)
        todo = [r for r in rows if r["id"] not in have]
        ad = self.use(lora) if todo else []
        s = self.c.get("sampling", dict(temperature=0.6, top_p=0.95, top_k=20, min_p=0, repeat_penalty=1))
        t0 = time.time()
        words = [0]
        with open(out, "a", encoding="utf-8") as f, futures.ThreadPoolExecutor(self.at_once) as ex:
            def one(r):
                b = dict(prompt=r["prompt"], n_predict=r["max"], seed=r["seed"], cache_prompt=False, stream=True, lora=ad, **s)
                q = urllib.request.Request(self.url + "/completion", json.dumps(b).encode(), {"Content-Type": "application/json"})
                t, n, stop, ended = "", 0, "limit", False
                with urllib.request.urlopen(q, timeout=3600) as h:
                    for line in h:
                        if not line.startswith(b"data: "):
                            continue
                        j = json.loads(line[6:])
                        if "error" in j:
                            raise RuntimeError(str(j["error"])[:300])
                        t += j.get("content", "")
                        n += 1
                        if j.get("stop"):
                            stop = {"eos": "eos", "word": "eos"}.get(j.get("stop_type"), "limit")
                            ended = True
                            break
                        if n % 48 == 0 and judge.loops(t):
                            stop, ended = "loop", True
                            break
                if not ended:
                    raise RuntimeError("the engine stopped in the middle of an answer")
                x = {k: r[k] for k in ("id", "kind", "seed") if k in r}
                x.update(text=t, tokens=n, stop=stop, loop=judge.loops(t), ok=judge.check(r, t, stop))
                with self.lock:
                    f.write(json.dumps(x) + "\n")
                    f.flush()
                    words[0] += n
                return x
            for x in ex.map(one, todo):
                have[x["id"]] = x
        if todo and note:
            print(f"   {note}: {len(todo)} answers, {words[0]} tokens, {time.time() - t0:.0f} s", flush=True)
        return {r["id"]: have[r["id"]] for r in rows}
