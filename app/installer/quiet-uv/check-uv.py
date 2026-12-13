# Dec 7 2026 Quiet uv proof: runs a uv against a recording package index on this computer (127.0.0.1, nothing leaves)
# and prints what uv sent in its User-Agent. Exit 0 only if it is a bare "uv/<version>".
# Usage: python check-uv.py <path to uv> [--expect-linehaul]   (the flag checks the reverse, for the maker's own uv)
import http.server, json, os, subprocess, sys, tempfile, threading

uv = sys.argv[1]
expect = '--expect-linehaul' in sys.argv
seen = []

class Index(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        seen.append(self.headers.get('User-Agent', ''))
        self.send_response(404); self.end_headers()
    def log_message(self, *a):
        pass

srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Index)
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = 'http://127.0.0.1:%d/simple' % srv.server_address[1]
env = {k: v for k, v in os.environ.items() if not k.startswith('UV_')}
env.update(UV_NO_CACHE='1', UV_CACHE_DIR=tempfile.mkdtemp())
with tempfile.TemporaryDirectory() as d:
    req = os.path.join(d, 'r.in')
    open(req, 'w').write('quiet-uv-probe\n')
    subprocess.run([uv, 'pip', 'compile', req, '--index-url', url, '--python-version', '3.12', '--no-config'], env=env, capture_output=True, timeout=120)
srv.shutdown()
if not seen:
    sys.exit('check-uv: uv made no request to the recording index')
bare = all(ua.startswith('uv/') and ' ' not in ua.strip() and '{' not in ua for ua in seen)
print(json.dumps({'requests': len(seen), 'user_agent': seen[0], 'bare': bare}))
if expect:
    sys.exit(0 if not bare else 'check-uv: expected the maker\'s uv to send system details, it did not (the check would prove nothing)')
sys.exit(0 if bare else 'check-uv: uv still sends system details in its User-Agent')
