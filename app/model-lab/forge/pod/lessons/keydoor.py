#!/usr/bin/env python3
"""keydoor.py: the only thing that ever holds the DeepSeek key. It runs on the owner's own computer; the rented pod, where the questions, tools and checks are,
reaches it through an SSH tunnel (ssh -N -R 127.0.0.1:8099:127.0.0.1:8099 POD) and never sees the key.
  python keydoor.py --cap 5 --out FOLDER [--key-file PATH] [--port 8099] [--at-once 64] [--peak-ok] [--no-top20]      python keydoor.py --balance [--key-file PATH]
The key comes from DEEPSEEK_API_KEY, else the file, else deepseek-key.txt in the user folder (%USERPROFILE% on Windows), and is never printed or written. It forwards one kind of call (chat, one model), counts the money from the
usage DeepSeek returns, sets aside each call's worst case before sending it, and refuses calls once the cap or the account's balance could be passed.
FOLDER keeps everything that was paid for, written the moment it arrives: ledger.jsonl (money), calls.jsonl (request, whole reply with the thinking, usage,
settings, model) and top20.bin (the 20 likeliest tokens at every step, thinking too; read it with top20()). A call that is already in calls.jsonl is answered
from there and not paid again, so a stopped run picks up where it was.
--at-once is how many calls may be open at the same time, for all pods together; the rest wait here. Every reply comes down this computer's own line, so this is
what sets the download. To change it while running, write the new number in FOLDER/at-once.txt (it is read every few seconds).
Weekdays 01:00-04:00 and 06:00-10:00 UTC cost double, so it sends nothing then, nor in the 12 minutes before, unless --peak-ok."""
import argparse, array, datetime, hashlib, http.client, http.server, json, os, ssl, struct, sys, threading, time, urllib.parse, zlib
A = argparse.ArgumentParser(); A.add_argument('--cap', type=float, default=0); A.add_argument('--out'); A.add_argument('--balance', action='store_true'); A.add_argument('--no-top20', action='store_true'); A.add_argument('--at-once', type=int, default=64); A.add_argument('--key-file'); A.add_argument('--port', type=int, default=8099); A.add_argument('--model', default='deepseek-flash'); A.add_argument('--peak-ok', action='store_true'); A.add_argument('--upstream', default='https://api.deepseek.com', help='for tests'); A.add_argument('--now', type=float, help='for tests: pretend this is the time')
HIT, MISS, OUT = .003, .15, .60   # USD a million tokens off-peak, api-docs.deepseek.com/quick_start/pricing, Dec 23 2026; peak is double
PEAK = ((1, 4), (6, 10)); LOCK = threading.Lock(); MAXTOK = 32000
def peak_in(t):
    """seconds until double price starts (0 while it is on)"""
    for m in range(0, 4 * 1440):
        d = datetime.datetime.fromtimestamp(t + m * 60, datetime.timezone.utc)
        if d.weekday() < 5 and any(a <= d.hour < b for a, b in PEAK): return m * 60
    return 4 * 86400
def usd(hit, miss, out, double): return (hit * HIT + miss * MISS + out * OUT) / 1e6 * (2 if double else 1)
def pack(lp, id_):
    """{part: [token entries]} to one small record: the texts once, then 21 numbers a step (the token written, then its 20 likeliest) as text index and log chance"""
    names, at, parts, I, L = [], {}, [], array.array('H'), array.array('h')
    def num(t):
        if t not in at: at[t] = len(names); names.append(t)
        return at[t]
    for k in ('reasoning_content', 'content'):
        v = lp.get(k) or []; parts.append([k, len(v)])
        for e in v:
            row = [e, *(e.get('top_logprobs') or [])[:20]]; row += [None] * (21 - len(row))
            for x in row: I.append(num(x['token']) if x else 65535); L.append(max(-32000, round(x['logprob'] * 1000)) if x else -32768)
    if len(names) > 65000: return b''
    h = json.dumps({'id': id_, 'parts': parts, 'names': names}).encode(); z = zlib.compress(struct.pack('<I', len(h)) + h + I.tobytes() + L.tobytes(), 6); return struct.pack('<I', len(z)) + z
def top20(path):
    """reads top20.bin: gives (call id, {part: [[(token, log chance), ...21], ...]})"""
    with open(path, 'rb') as f:
        while (n := f.read(4)) and len(n) == 4:
            z = zlib.decompress(f.read(struct.unpack('<I', n)[0])); k = struct.unpack('<I', z[:4])[0]; h = json.loads(z[4:4 + k]); m = sum(c for _, c in h['parts']) * 21; I = array.array('H', z[4 + k:4 + k + 2 * m]); L = array.array('h', z[4 + k + 2 * m:]); o = {}; p = 0
            for name, c in h['parts']: o[name] = [[(h['names'][I[j]], L[j] / 1000) for j in range(p + i * 21, p + i * 21 + 21) if I[j] != 65535] for i in range(c)]; p += c * 21
            yield h['id'], o
class Door:
    def __init__(self, a, key):
        self.a, self.key, self.held, self.spent, self.n, self.free = a, key, 0., 0., 0, 0; self.t0 = time.time(); self.open_ = 0; self.gate = threading.Condition(); os.makedirs(a.out, exist_ok=True); self.have = {}; self.busy = {}; L = a.out + '/ledger.jsonl'; C = a.out + '/calls.jsonl'
        for p in (L, C):   # a line cut off by a crash would spoil the next one
            if os.path.exists(p) and os.path.getsize(p):
                with open(p, 'rb+') as f:
                    f.seek(-1, 2)
                    if f.read(1) != b'\n': f.write(b'\n')
        for l in open(L, encoding='utf-8') if os.path.exists(L) else ():
            try: self.spent += json.loads(l)['usd']
            except ValueError: pass
        if os.path.exists(C):
            with open(C, 'rb') as f:
                while True:
                    o = f.tell(); l = f.readline()
                    if not l: break
                    try: self.have[json.loads(l)['key']] = o
                    except (ValueError, KeyError): pass
        self.f, self.c, self.lp = open(L, 'a', encoding='utf-8'), open(C, 'ab'), None if a.no_top20 else open(a.out + '/top20.bin', 'ab')
    def now(self): return self.a.now + time.time() - self.t0 if self.a.now else time.time()
    def limits(self): p = peak_in(self.now()); return {'spent_usd': round(self.spent, 5), 'left_usd': round(self.a.cap - self.spent - self.held, 5), 'cap_usd': self.a.cap, 'peak_in_s': None if self.a.peak_ok else p, 'open': self.a.peak_ok or p > 720, 'model': self.a.model, 'calls': self.n, 'open_calls': self.open_, 'at_once': self.wide(), 'free_from_disk': self.free, 'downloaded_mb': round(getattr(self, 'wire', 0) / 1e6, 1), 'compressed': getattr(self, 'zip', None)}
    def wide(self):
        """how many calls may be open now: the number in at-once.txt, else --at-once"""
        try: return max(0, int(open(self.a.out + '/at-once.txt').read(20)))
        except (OSError, ValueError): return self.a.at_once
    def saved(self, key):
        with open(self.a.out + '/calls.jsonl', 'rb') as f: f.seek(self.have[key]); return json.loads(f.readline())['reply']
    def http(self, method, path, body=None):
        u = urllib.parse.urlsplit(self.a.upstream); c = http.client.HTTPSConnection(u.netloc, timeout=30, context=ssl.create_default_context()) if u.scheme == 'https' else http.client.HTTPConnection(u.netloc, timeout=30)
        c.connect(); c.sock.settimeout(900); c.request(method, path, body, {'Content-Type': 'application/json', 'Accept-Encoding': 'gzip', 'Authorization': 'Bearer ' + self.key})   # connecting has a limit; after that only silence does (DeepSeek sends blank lines while it works)
        r = c.getresponse(); t = r.read(); c.close(); self.wire = getattr(self, 'wire', 0) + len(t); self.zip = r.getheader('Content-Encoding') or 'none'; return r.status, zlib.decompress(t, 47) if r.getheader('Content-Encoding') == 'gzip' else t   # no redirects are followed
    def balance(self):
        """dollars on the account, or None"""
        code, t = self.http('GET', '/user/balance')
        if code != 200: raise RuntimeError('the key was refused' if code in (401, 403) else f'DeepSeek answered {code}')
        return sum(float(x['total_balance']) for x in json.loads(t)['balance_infos'] if x['currency'] == 'USD')
    def chat(self, raw, job=''):
        try: b = json.loads(raw); assert isinstance(b['messages'], list)
        except Exception: return 400, {'error': 'not a chat request'}
        b = {k: b[k] for k in ('messages', 'tools', 'max_tokens', 'top_p', 'reasoning_effort') if k in b}; b['model'] = self.a.model; b['max_tokens'] = min(int(b.get('max_tokens') or 8000), MAXTOK)
        key = hashlib.sha256((job + '\n' + json.dumps(b, sort_keys=True)).encode()).hexdigest()[:24]
        while True:   # the same call twice at once: the second waits for the first
            with LOCK:
                if key in self.have: self.free += 1; break
                w = self.busy.get(key)
                if not w: self.busy[key] = threading.Event(); break
            w.wait()
        if key in self.have: return 200, {**self.saved(key), 'door_usd': 0, 'door_free': True}
        with self.gate:   # wait for a free place; the money and the hour are looked at after the wait
            while self.open_ >= self.wide(): self.gate.wait(5)
            self.open_ += 1
        try: return self.pay(b, key, job)
        finally:
            with self.gate: self.open_ -= 1; self.gate.notify()
            self.busy.pop(key).set()
    def pay(self, b, key, job):
        if self.lp: b.update(logprobs=True, top_logprobs=20)
        body = json.dumps(b).encode(); t = self.now()
        if not self.a.peak_ok and peak_in(t) <= 720: return 423, {'error': 'double-price hours, waiting', 'peak_in_s': peak_in(t)}
        most = usd(0, len(body) / 2.5, b['max_tokens'], peak_in(t) <= 720)
        with LOCK:
            if self.spent + self.held + most > self.a.cap: return 402, {'error': f'the ${self.a.cap:g} cap is reached', 'spent_usd': self.spent}
            self.held += most
        cost = most; j = None; t0 = time.time()   # an answer that gets lost may still be billed
        try:
            code, x = self.http('POST', '/chat/completions', body)
            if code != 200:
                if code == 402:   # the account itself is empty, whatever the cap says: only what is already on its way may still be spent, so the pod ends instead of asking until its clock runs out (Dec 27)
                    with LOCK: self.a.cap = min(self.a.cap, self.spent + self.held - most)
                cost = 0.; msg = x.decode('utf-8', 'replace')[:300]; return code, {'error': 'the key was refused' if code in (401, 403) or self.key in msg else msg, 'from': 'deepseek'}
            j = json.loads(x); g = j['usage']; hit = g.get('prompt_cache_hit_tokens', 0); cost = usd(hit, g['prompt_tokens'] - hit, g['completion_tokens'], peak_in(self.now()) == 0 or peak_in(t) == 0); j['door_usd'] = cost; lp = [c.pop('logprobs', None) for c in j['choices']]
            z = pack(lp[0], key) if self.lp and lp and lp[0] else b''; line = json.dumps({'key': key, 'job': job, 't': int(time.time()), 'seconds': round(time.time() - t0, 1), 'bytes': len(x), 'top20': len(z), 'request': b, 'reply': j}, ensure_ascii=False).encode() + b'\n'
            with LOCK:
                if z: self.lp.write(z); self.lp.flush()
                o = self.c.seek(0, 2); self.c.write(line); self.c.flush(); os.fsync(self.c.fileno()); self.have[key] = o
            return 200, j
        except (OSError, http.client.HTTPException, ValueError, KeyError, zlib.error) as e: return 502, {'error': f'{type(e).__name__} on the way to DeepSeek'}
        finally:
            with LOCK:
                self.held -= most; self.spent += cost; self.n += 1
                if cost: g = (j or {}).get('usage') or {}; self.f.write(json.dumps({'t': int(time.time()), 'key': key, 'usd': cost, 'in': g.get('prompt_tokens'), 'hit': g.get('prompt_cache_hit_tokens'), 'out': g.get('completion_tokens'), 'model': (j or {}).get('model'), 'lost': j is None}) + '\n'); self.f.flush()
def serve(d):
    class H(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def log_message(self, *a): pass
        def send(self, code, j): t = json.dumps(j).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(t))); self.end_headers(); self.wfile.write(t)
        def do_GET(self): self.send(200, {**d.limits(), 'status': 'ok'}) if self.path in ('/limits', '/health') else self.send(404, {})
        def do_POST(self):
            raw = self.rfile.read(int(self.headers.get('Content-Length') or 0)); self.send(*(d.chat(raw, self.headers.get('X-Job') or '') if self.path == '/v1/chat/completions' else (404, {'error': 'this door only passes chats on'})))
    http.server.ThreadingHTTPServer.request_queue_size = 512; http.server.ThreadingHTTPServer.daemon_threads = True; return http.server.ThreadingHTTPServer(('127.0.0.1', d.a.port), H)
if __name__ == '__main__':
    a = A.parse_args(); kf = a.key_file or os.path.join(os.path.expanduser('~'), 'deepseek-key.txt'); raw = b''
    if os.path.exists(kf) and (a.key_file or not os.environ.get('DEEPSEEK_API_KEY')): raw = open(kf, 'rb').read(4096)
    key = ''.join((raw.decode('utf-16' if raw[:2] in (b'\xff\xfe', b'\xfe\xff') else 'utf-8-sig', 'replace') if raw else os.environ.get('DEEPSEEK_API_KEY', '')).split()).strip('"\'')   # Notepad's spaces, line breaks and encodings
    if not key.startswith('sk-') or not key.isascii(): sys.exit(f'keydoor: no usable key in {kf} or DEEPSEEK_API_KEY (it should start with sk-)')
    if a.balance: a.out = a.out or os.devnull
    elif not a.out or a.cap <= 0: sys.exit('keydoor: give --cap and --out')
    try: bal = Door.balance(type('K', (), {'a': a, 'key': key, 'http': Door.http})())
    except (OSError, RuntimeError, ValueError, KeyError) as e: sys.exit(f'keydoor: no balance: {e}')
    print(f'balance ${bal:.2f}', flush=True)
    if a.balance: sys.exit(0)
    d = Door(a, key); left = a.cap - d.spent
    if bal < left: a.cap = d.spent + bal; print(f'the balance is under what the cap leaves, so the cap is now ${a.cap:.2f}')
    s = serve(d); threading.Thread(target=s.serve_forever, daemon=True).start(); print('door open on 127.0.0.1:%d; key loaded (not shown); %s' % (a.port, d.limits()), flush=True)
    was = 0
    while True:
        time.sleep(60)
        try:   # other programs spend from the same account
            t = d.spent; bal = d.balance()
            with LOCK: low = t + bal < d.a.cap; d.a.cap = min(d.a.cap, t + bal)
            if low: print(f'the account holds ${bal:.2f}, so the cap is now ${d.a.cap:.2f}', flush=True)
        except (OSError, RuntimeError, ValueError, KeyError, http.client.HTTPException): pass
        l = d.limits(); mb = l['downloaded_mb'] - was; was = l['downloaded_mb']; print(time.strftime('%H:%M:%S', time.gmtime()), f"UTC  spent ${l['spent_usd']:.3f} of ${l['cap_usd']:g}, {l['calls']} calls, {l['downloaded_mb']:.0f} MB down ({l['compressed']}), {mb / 60:.1f} MB a second, {l['open_calls']} of {l['at_once']} open, " + ('open' if l['open'] else 'holding for the double-price hours'), flush=True)
