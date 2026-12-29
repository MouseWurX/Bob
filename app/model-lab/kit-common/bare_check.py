#!/usr/bin/env python3
"""kit-common/bare_check.py KIT_DIR (Dec 25 2026): what a pod's bare start trips over, read from the files, and whether the kit was really started bare.
Hy4.1's kit passed three checks and every rehearsal, then failed twice at its start on a paid pod: the check and the rehearsal had both set a variable by hand that
the kit itself never exported. A third fault waited behind the paid part: a line only Python 3.12 and later can read, on an image with 3.11.
faults(KIT) -> a list, empty when all is well. record(KIT) -> the same for bare-start.json, which only bare_start.sh writes."""
import ast, hashlib, io, json, os, re, sys, tokenize

SKIP = ("__pycache__", ".git", "node_modules", ".pytest_cache")


def files(kit):
    for r, ds, fs in os.walk(kit):
        ds[:] = sorted(d for d in ds if d not in SKIP)
        for f in sorted(fs):
            if f != "bare-start.json": yield os.path.relpath(os.path.join(r, f), kit).replace(os.sep, "/")


def text(p): return open(p, encoding="utf-8", errors="replace").read().replace("\r\n", "\n")


def fingerprint(kit):
    h = hashlib.sha256()
    for f in files(kit): h.update(f.encode() + b"\0" + hashlib.sha256(open(os.path.join(kit, f), "rb").read()).digest())
    return h.hexdigest()


def new_fstrings(src):
    """lines whose f-string only Python 3.12 and later can read: the same quote again, a backslash or a comment inside the braces"""
    if sys.version_info < (3, 12): return []  # an older Python refuses them itself, in ast.parse
    out = []; stack = []; line = src.split("\n")  # stack: [quote, how many braces are open]
    for t in tokenize.generate_tokens(io.StringIO(src).readline):
        n = tokenize.tok_name[t.type]; inside = [q for q, b in stack if b]
        if n == "FSTRING_START":
            q = t.string.lstrip("rRfFbBuU")
            if q in inside: out.append(t.start[0])
            stack.append([q, 0])
        elif n == "FSTRING_END": stack.pop()
        elif stack and t.string == "{" and n == "OP": stack[-1][1] += 1
        elif stack and t.string == "}" and n == "OP": stack[-1][1] -= 1
        elif stack and stack[-1][1] and n == "STRING":
            q = re.sub(r"^[a-zA-Z]*", "", t.string); q = q[:3] if q[:3] in ('"""', "'''") else q[:1]
            if q in inside or "\\" in t.string or (len(q) == 1 and any(o[0] == q for o in inside)): out.append(t.start[0])
        elif stack and stack[-1][1] and n == "COMMENT": out.append(t.start[0])
    return sorted(set(out))


def faults(kit):
    bad = []; F = list(files(kit)); py = {f: text(os.path.join(kit, f)) for f in F if f.endswith(".py")}; sh = {f: text(os.path.join(kit, f)) for f in F if f.endswith(".sh")}
    for f, s in py.items():
        try: ast.parse(s)
        except SyntaxError as e: bad.append(f"{f}:{e.lineno} can't be read by this Python ({sys.version_info[0]}.{sys.version_info[1]}): {e.msg}"); continue
        for n in new_fstrings(s): bad.append(f"{f}:{n} has an f-string that only Python 3.12 and later can read; the pod's image may have 3.11")
    # a name a shell script of the kit sets without exporting it, that a Python file of the kit reads from the environment
    own = lambda d: {f: s for f, s in d.items() if not f.startswith(("kit-common/", "bare/")) and "/kit-common/" not in f}
    code = "\n".join(re.sub(r"(^|\s)#.*", "", l) for s in own(sh).values() for l in s.split("\n"))
    exported = set()
    for m in re.finditer(r"\bexport\s+([^\n;|&#]+)", code): exported |= set(re.findall(r"(?:^|\s)([A-Za-z_]\w*)(?==|\s|$)", re.sub(r"\$\{[^}]*\}|\$\([^)]*\)|\"[^\"]*\"", "x", m[1])))
    plain = set(re.findall(r"(?:^|[;{(]|&&|\|\|)\s*([A-Za-z_]\w*)=(?!=)(?:\$\{[^}]*\}|\"[^\"]*\"|'[^']*'|[^\s;|&\"']*)\s*(?=$|[;\n}#]|&&)", code, re.M)) | set(re.findall(r":\s+\"?\$\{([A-Za-z_]\w*):=", code))
    for f, s in own(py).items():
        for v in sorted(set(re.findall(r"environ(?:\.get\(|\[|\.setdefault\()\s*[\"'](\w+)[\"']|getenv\(\s*[\"'](\w+)[\"']", s)), key=str):
            v = v[0] or v[1]
            if v in plain and v not in exported: bad.append(f"{f} reads {v} from the environment, and the kit's shell script sets {v} without exporting it")
    # an upload that compares the page's files before and after must let Hugging Face add its own lines to .gitattributes (Dec 27: a false alarm stopped two pods)
    for f, s in own(py).items():
        if re.search(r"\b(create_commit|upload_file|upload_folder)\(", s) and re.search(r"\bbefore\b[^\n]*\.items\(\)", s) and "hf_page" not in s and ".gitattributes" not in s:
            bad.append(f"{f} compares the page's files before and after an upload, and would call Hugging Face's own new lines in .gitattributes a change: use kit-common/hf_page.py")
    return bad


def record(kit):
    p = os.path.join(kit, "bare-start.json")
    if not os.path.isfile(p): return ["was never started bare: bash kit-common/bare_start.sh KIT_DIR JOB.json (make-kit-zip.sh does it), before anything is rented"]
    try: r = json.load(open(p, encoding="utf-8"))
    except ValueError: return ["bare-start.json can't be read"]
    if r.get("state") == "running":  # bare_start.sh's own run of the kit asks this too: true only while it runs, on that machine
        try: alive = b"bare_start.sh" in open(f"/proc/{int(r['pid'])}/cmdline", "rb").read()
        except (OSError, ValueError, KeyError, TypeError): alive = False
        return [] if alive else ["its bare start never came to an end"]
    if r.get("state") != "passed": return [f"its bare start did not pass: {r.get('why', '?')}"]
    if r.get("files") != fingerprint(kit): return ["was changed after its bare start; start it bare again"]
    return []


if __name__ == "__main__":
    if sys.argv[1] == "fingerprint": print(fingerprint(sys.argv[2])); sys.exit()
    b = faults(sys.argv[1]); [print("  " + x) for x in b]; print("BARE CHECK " + ("REFUSED" if b else "OK")); sys.exit(1 if b else 0)
