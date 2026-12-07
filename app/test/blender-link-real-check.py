# Real-Blender check of Bob's Blender link (src/bob_blender_link.py), run by hand with Blender's own Python:
#   blender -b -P test/blender-link-real-check.py      (or: python -I test/blender-link-real-check.py with the bpy package)
# Loads the add-on, starts its server on a spare port, and talks MCP to it the way Bob does: start, list tools, run
# code, an error with the right line, scene info, a web page turned away, an unknown session refused.
import importlib.util, json, os, sys, threading, time, urllib.request, urllib.error
import bpy

os.environ["BOB_BLENDER_PORT"] = "9879"
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("bob_blender_link", os.path.join(HERE, "..", "src", "bob_blender_link.py"))
L = importlib.util.module_from_spec(spec); spec.loader.exec_module(L)
passed = failed = 0


def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += not ok
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not extra else " -> " + str(extra)))


def post(msg, sid=None, extra=None):
    h = {"content-type": "application/json", "accept": "application/json, text/event-stream"}
    if sid:
        h["mcp-session-id"] = sid
    h.update(extra or {})
    req = urllib.request.Request("http://127.0.0.1:9879/mcp", data=json.dumps(msg).encode(), headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read()
            return r.status, r.headers.get("mcp-session-id"), (json.loads(body) if body else None)
    except urllib.error.HTTPError as e:
        return e.code, None, None


res = {}


def client():
    try:
        s, sid, b = post({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}})
        res["init"] = (s, sid, b)
        res["notif"] = post({"jsonrpc": "2.0", "method": "notifications/initialized"}, sid)[0]
        res["list"] = post({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, sid)[2]
        res["run"] = post({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "run_blender_code", "arguments": {"code": "bpy.ops.mesh.primitive_cube_add()\nprint('objects', len(bpy.data.objects))"}}}, sid)[2]
        res["err"] = post({"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "run_blender_code", "arguments": {"code": "x = 1\nraise ValueError('nope')"}}}, sid)[2]
        res["scene"] = post({"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "scene_info", "arguments": {}}}, sid)[2]
        res["web"] = post({"jsonrpc": "2.0", "id": 6, "method": "ping"}, sid, {"Origin": "https://example.com"})[0]
        res["badsid"] = post({"jsonrpc": "2.0", "id": 7, "method": "ping"}, "not-a-session")[0]
    finally:
        res["done"] = True


check("it starts on this computer only", L.start() and L._server.server_address[0] == "127.0.0.1")
t = threading.Thread(target=client); t.start()
end = time.time() + 60
while not res.get("done") and time.time() < end:
    L.pump(); time.sleep(0.02)
s, sid, b = res.get("init", (0, None, None))
check("start: a session and its name", s == 200 and sid and b["result"]["serverInfo"]["name"] == "bob-blender-link", res.get("init"))
check("a notification gets 202", res.get("notif") == 202)
check("three tools", [x["name"] for x in (res.get("list") or {}).get("result", {}).get("tools", [])] == ["run_blender_code", "scene_info", "viewport_screenshot"])
txt = (res.get("run") or {}).get("result", {}).get("content", [{}])[0].get("text", "")
check("runs code in Blender and passes back what it printed", txt.startswith("objects ") and not (res["run"]["result"].get("isError")), txt)
e = (res.get("err") or {}).get("result", {})
check("an error comes back as an error, pointing at the line of Bob's code", e.get("isError") and 'File "<bob>", line 2' in e["content"][0]["text"], e)
check("scene info lists the cube", "Cube" in (res.get("scene") or {}).get("result", {}).get("content", [{}])[0].get("text", ""))
check("a web page is turned away", res.get("web") == 403)
check("an unknown session is refused", res.get("badsid") == 404)
L.stop()
# with a secret written in (as Bob's install does), only the address with it gets through
L.KEY = "s3cret"
L.start()
res2 = {}


def client2():
    try:
        def code(url):
            req = urllib.request.Request(url, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}).encode(), headers={"content-type": "application/json"}, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=10) as r:
                    return r.status
            except urllib.error.HTTPError as e:
                return e.code
        res2["plain"] = code("http://127.0.0.1:9879/mcp")
        res2["wrong"] = code("http://127.0.0.1:9879/mcp/nope")
        res2["right"] = code("http://127.0.0.1:9879/mcp/s3cret")
    finally:
        res2["done"] = True


t2 = threading.Thread(target=client2); t2.start()
end = time.time() + 30
while not res2.get("done") and time.time() < end:
    L.pump(); time.sleep(0.02)
check("with a secret: no secret or the wrong one is refused, the right one gets in", res2.get("plain") == 404 and res2.get("wrong") == 404 and res2.get("right") == 200, res2)
L.stop()
print("\n%d passed, %d failed" % (passed, failed))
sys.exit(1 if failed else 0)
