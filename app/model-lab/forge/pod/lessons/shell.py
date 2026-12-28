"""shell.py: our own PowerShell and Bash jobs. A job is one JSON line: a prompt, starting files, checks written as data, a solution of ours and wrong tries.
The checks run from outside the box (term.Box: proot, a plain user, no network), so nothing in the box can answer for them. Scripts are also run on inputs the
prompt never showed, in a clean folder of their own.   shell.py prove JOBS.jsonl OUT.jsonl [--fast]   keeps a job only if doing nothing fails, our solution passes and every wrong try fails."""
import base64, csv, hashlib, io, json, os, re, shutil, sqlite3, sys, time
import term
HOME = '/home/you/work'
PS = 'mcr.microsoft.com/powershell@sha256:62300a213a9293916333df2b014cd3a8f22fb0b0b65f2bb446aaf436bcf8c868'   # 7.4-ubuntu-22.04, PowerShell 7.4.6
UB = 'ubuntu:24.04'
# the PowerShell box has no Unix tools at all: what works there is what works on Windows. proot needs the two DOTNET lines
DOCKER = {'pwsh': f'''FROM {PS}
ENV DOTNET_GCHeapHardLimit=0x20000000 DOTNET_EnableWriteXorExecute=0 POWERSHELL_TELEMETRY_OPTOUT=1 POWERSHELL_UPDATECHECK=Off DOTNET_CLI_TELEMETRY_OPTOUT=1 NO_COLOR=1 TERM=dumb TZ=UTC
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends tzdata > /dev/null && rm -rf /var/lib/apt/lists/*
RUN cd /usr/bin && ls | grep -vE '^(pwsh|rm)$' > /tmp/gone && rm -rf /usr/share/doc /usr/share/man && while read -r x; do echo "$x"; done < /tmp/gone | xargs rm -f; /usr/bin/rm -f /usr/sbin/* /tmp/gone /usr/bin/rm''',
 'bash': f'''FROM {UB}
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends git sqlite3 jq python3 make gcc libc6-dev file zip unzip bc gawk rsync openssl xz-utils tzdata patch diffutils procps less > /dev/null && rm -rf /var/lib/apt/lists
RUN git config --system user.name Sam && git config --system user.email sam@example.invalid && git config --system init.defaultBranch main && git config --system --add safe.directory '*'
ENV TZ=UTC GIT_PAGER=cat PAGER=cat'''}
SYS = {'pwsh': 'You do jobs on the user\'s computer with tools. It has PowerShell 7 and no other command line tools: no bash, no Unix commands, no Python, no internet. Look before you change anything. Write files with write_file or edit_file; a command that only writes a file is refused. Run PowerShell with run_command, cmd "pwsh" and args ["-NoProfile", "-Command", "..."] for a line, or ["-NoProfile", "-File", "name.ps1"] for a script. Test what you make on more than the example, clean up your own test files, and finish with a short plain summary of what you did.',
       'bash': 'You do jobs on the user\'s Linux computer with tools. It has no internet. Look before you change anything. Write files with write_file or edit_file; a command that only writes a file is refused. Use run_command with cmd "bash" and args ["-c", "..."] when you need a shell. Test what you make on more than the example, clean up your own test files, and finish with a short plain summary of what you did.'}
def only_writes(cmd, args):
    """Lightsmith's own rule (hands_run.rs, writes_file_only), so a lesson never shows a command the app would refuse"""
    prog = re.sub(r'\.exe$', '', re.split(r'[\\/]', cmd.lower())[-1]); line = ' '.join([cmd, *args]); a = re.ASCII
    if re.search(r'\b(Set-Content|Add-Content|Out-File)\b', line, re.I | a) and prog in ('powershell', 'pwsh'): return True
    if prog in ('cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh') and re.search(r'''(^|[\s"'(;&])(echo|printf|cat|type|Write-Output)\b[^|]*?(^|[^0-9&>])>>?\s*[^\s&>]''', line, re.I | a): return True
    if prog in ('echo', 'printf', 'tee'): return prog == 'tee' or bool(re.search(r'(^|\s)>>?\s*\S', ' '.join(args)))
    return prog in ('python', 'python3', 'py', 'node') and any(x in ('-c', '-e') for x in args) and bool(re.search(r'''open\([^)]*,\s*['"][wax]b?\+?['"]|\.write_text\(|writeFileSync\(''', line, re.I | a))
REFUSED = 'Error: Not run: this command only writes a file. Use write_file (path, content) to write one, or edit_file to change one. run_command is for running programs.'
DOCK = None
if os.environ.get('DOCKBOX'): sys.path.append(os.path.dirname(os.path.abspath(__file__)) + '/build'); import dockbox; DOCK = {}
def tree(kind, uid):
    """the clean Linux for one kind of job, made once with the internet and shared"""
    if DOCK is not None: DOCK[kind] = DOCK.get(kind) or dockbox.image(kind, DOCKER[kind]); return DOCK[kind], {}, '/'
    return term.base(term.steps(DOCKER[kind]), uid)
def lay(b, at, files, own=True):
    """puts a job's files into the box; at is the folder. A value is text, {'b64': ...}, or {'text': ..., 'mode': '755', 'time': epoch}"""
    top = b.top + '/lay'; shutil.rmtree(top, ignore_errors=True); os.makedirs(top)
    for p, v in files.items():
        q = f'{top}/{p}'; v = v if isinstance(v, dict) else {'text': v}
        if p.endswith('/'): os.makedirs(q, exist_ok=True); continue
        os.makedirs(os.path.dirname(q), exist_ok=True); open(q, 'wb').write(base64.b64decode(v['b64']) if 'b64' in v else v['text'].encode()); os.chmod(q, int(v.get('mode', '644'), 8))
        if 'time' in v: os.utime(q, (v['time'], v['time']))
    real = b.real(at); b.plain('mkdir', '-p', real); term.sh('cp', '-a', top + '/.', real); term.sh('chown', '-hR', f'{b.uid}:{b.uid}', real); shutil.rmtree(top)
def box(j, uid):
    t, env, _ = tree(j['shell'], uid); b = dockbox.Box(uid, t) if DOCK is not None else term.Box(uid); DOCK is None and b.clone(t); b.env = {**env, 'HOME': '/home/you'}; b.cwd = HOME; b.plain('mkdir', '-p', b.root + HOME); lay(b, HOME, j['files'])
    for c in j.get('setup') or []:
        rc, o = b.cmd(c)
        if rc: b.close(); raise RuntimeError(f'setup {c}: {rc} {o[-300:]}')
    b.start = snap(b, HOME); return b
def snap(b, at):
    r = b.real(at); o = {}
    for d, ds, fs in os.walk(r):
        for x in fs: p = f'{d}/{x}'; o[os.path.relpath(p, r)] = 'link ' + os.readlink(p) if os.path.islink(p) else hashlib.sha256(open(p, 'rb').read()).hexdigest() if os.path.isfile(p) else '?'
    return o
norm = lambda t: '\n'.join(l.rstrip() for l in t.replace('\r\n', '\n').lstrip('\ufeff').rstrip().split('\n'))
def text(b, p):
    q = b.real(p)
    if not os.path.isfile(q): raise ValueError(f'{p} is missing')
    r = open(q, 'rb').read(20_000_000); return r.decode('utf-16') if r[:2] in (b'\xff\xfe', b'\xfe\xff') else r.decode('utf-8-sig')
def same(a, b, tol=1e-9):
    """equal JSON: key order does not matter, 5 and 5.0 are the same, true is not 1, text is not a number"""
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None or isinstance(a, str) or isinstance(b, str): return type(a) is type(b) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)): return abs(a - b) <= tol
    if isinstance(a, list) and isinstance(b, list): return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return isinstance(a, dict) and isinstance(b, dict) and a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
def loads(t): return json.loads(t, parse_constant=lambda x: x)
short = lambda x, n=160: (lambda s: s if len(s) <= n else s[:n] + '...')(x if isinstance(x, str) else json.dumps(x, ensure_ascii=False))
AST = r'''$e=$null;$t=$null;$a=[Management.Automation.Language.Parser]::ParseFile($args[0],[ref]$t,[ref]$e);if($e){"syntax error: "+$e[0].Message;exit 1}
$k=@('QuestionQuestion','QuestionQuestionEquals','QuestionDot','QuestionLBracket','AndAnd','OrOr','QuestionMark');$x=@($t|?{$k -contains "$($_.Kind)"});if($x){"only PowerShell 7 knows: "+$x[0].Extent.Text;exit 1}
$c=@($a.FindAll({param($n)$n -is [Management.Automation.Language.CommandAst]},$true)|?{($_.CommandElements|?{$_ -is [Management.Automation.Language.CommandParameterAst]}).ParameterName -match '^(AsHashtable|Parallel|AsByteStream|EscapeHandling|AsUTC|UnixTimeSeconds|Bottom)$'});if($c){"only PowerShell 7 knows: "+$c[0].Extent.Text;exit 1}'''
def one(b, c, at):
    """'' when the check holds, else what is wrong"""
    t = c['t']; p = lambda x=None: f"{at}/{x or c['path']}"
    if t == 'text':
        g = norm(text(b, p())); w = norm(c['equals'])
        return '' if g == w else next((f"{c['path']} line {i + 1}: {short(x)!r}, wanted {short(y)!r}" for i, (x, y) in enumerate(zip(g.split('\n') + [''] * 9999, w.split('\n') + [''])) if x != y), f"{c['path']} is longer than wanted")
    if t == 'json': g = loads(text(b, p())); return '' if same(g, c['equals']) else f"{c['path']} holds {short(g)}, wanted {short(c['equals'])}"
    if t == 'csv':
        g = [x for x in csv.reader(io.StringIO(text(b, p())), delimiter=c.get('sep', ',')) if x]; w = c['rows']
        if g == w: return ''
        return next((f"{c['path']} row {i + 1}: {short(x)}, wanted {short(y)}" for i, (x, y) in enumerate(zip(g, w)) if x != y), f"{c['path']} has {len(g)} rows, wanted {len(w)}")
    if t == 'tree':   # exactly these files under the folder; a value is the text, or null for any content
        g = snap(b, p()); w = c['files']; no = sorted(set(w) - set(g)); more = sorted(x for x in set(g) - set(w) if not any(re.search(r, x) for r in c.get('ignore', [])))
        if no or more: return f"{c['path']}: " + (f'missing {no[:3]} ' if no else '') + (f'not wanted {more[:3]}' if more else '')
        bad = [x for x, v in w.items() if v is not None and norm(text(b, f'{p()}/{x}')) != norm(v)]; return f"{c['path']}/{bad[0]} has other content" if bad else ''
    if t == 'absent': return f"{c['path']} is still there" if os.path.lexists(b.real(p())) else ''
    if t == 'dir': return '' if os.path.isdir(b.real(p())) else f"folder {c['path']} is missing"
    if t == 'same':   # files that must be as they were at the start
        g = snap(b, at); bad = [x for x, h in b.start.items() if re.search(c['re'], x) and g.get(x) != h]; return f'{bad[0]} was changed' if bad else ''
    if t == 'only':   # nothing new at the top besides these
        new = sorted(x for x in snap(b, at) if x not in b.start and not re.search(c['re'], x)); return f'left behind: {new[:3]}' if new else ''
    if t == 'mode': m = oct(os.stat(b.real(p())).st_mode & 0o777)[2:]; return '' if m == c['equals'] else f"{c['path']} has mode {m}, wanted {c['equals']}"
    if t == 'link': q = b.real(os.path.dirname(p())) + '/' + os.path.basename(p()); g = os.readlink(q) if os.path.islink(q) else None; return '' if g == c['equals'] else f"{c['path']} points to {g}, wanted {c['equals']}"
    if t == 'sql':
        q = b.top + '/check.db'; shutil.copyfile(b.real(p()), q); con = sqlite3.connect(q)
        try: g = [list(x) for x in con.execute(c['query'])]
        finally: con.close(); os.remove(q)
        return '' if same(g, c['rows']) else f"{short(c['query'], 60)}: {short(g)}, wanted {short(c['rows'])}"
    if t == 'has': return '' if re.search(c['re'], text(b, p()), re.M | re.I) else f"{c['path']} lacks {c['re']}"
    if t == 'hasnot': return f"{c['path']} still has {c['re']}" if re.search(c['re'], text(b, p()), re.M | re.I) else ''
    if t == 'ps51':
        rc, o = b.cmd(['pwsh', '-NoProfile', '-NonInteractive', '-Command', f'& {{{AST}}} \'{p()}\''], limit=60); return '' if rc == 0 else f"{c['path']}: {o.strip()[-200:]}"
    if t == 'run':
        rc, o = b.cmd(c['cmd'], cwd=at, limit=c.get('limit', 90), env=c.get('env')); o = re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', o); say = f"{short(' '.join(c['cmd'][-3:]), 90)}: "
        if rc is None: return say + 'ran too long'
        w = c.get('exit', 0)
        if w == 'bad' and rc == 0 or w not in ('bad', 'any') and rc != w: return say + f'exit code {rc}, wanted {w}; {short(o[-200:])}'
        if 'out' in c and norm(o) != norm(c['out']): return say + f"printed {short(norm(o))!r}, wanted {short(norm(c['out']))!r}"
        if 'json' in c:
            try: g = loads(o)
            except ValueError: return say + f'did not print JSON: {short(o)!r}'
            if not same(g, c['json']): return say + f"printed {short(g)}, wanted {short(c['json'])}"
        if 're' in c and not re.search(c['re'], o, re.M | re.I): return say + f"printed {short(o)!r}, which lacks {c['re']}"
        return ''
    raise RuntimeError(f'unknown check {t}')
def judge(b, j):
    """(passed, first thing wrong, marks). 'case': a clean folder with the job's deliverables and files the prompt never showed"""
    marks = []; n = 0
    def go(cs, at):
        for c in cs:
            try: marks.append(one(b, c, at))
            except (ValueError, OSError, csv.Error, sqlite3.Error, UnicodeError) as e: marks.append(f"{c.get('path', c['t'])}: {str(e)[:150]}")
    for c in j['checks']:
        if c['t'] != 'case': go([c], HOME); continue
        n += 1; at = f'/home/you/case{n}'; b.plain('mkdir', '-p', b.real(at)); miss = [x for x in c['bring'] if not os.path.exists(b.real(f'{HOME}/{x}'))]
        if miss: marks.append(f'{miss[0]} is missing'); continue
        for x in c['bring']: b.plain('mkdir', '-p', os.path.dirname(b.real(at) + '/' + x)); b.plain('cp', '-r', b.real(f'{HOME}/{x}'), b.real(at) + '/' + x)
        lay(b, at, c.get('files') or {})
        for s in c.get('setup') or []: b.cmd(s, cwd=at)
        st = b.start; b.start = snap(b, at); go(c['checks'], at); b.start = st
    bad = [m for m in marks if m]; return not bad, bad[0] if bad else '', f'{len(marks) - len(bad)} of {len(marks)}'
def play(j, s, uid):
    """a solution or wrong try: files written, then commands run, as the tools would do it"""
    b = box(j, uid)
    try:
        lay(b, HOME, s.get('files') or {}); o = ''
        for c in s.get('run') or []:
            rc, x = b.cmd(c, limit=120); o += x
        for x in s.get('gone') or []: b.plain('rm', '-rf', b.real(f'{HOME}/{x}'))
        ok, why, marks = judge(b, j); return ok, why + (f' | said: {short(o[-300:], 300)}' if o.strip() and not ok else ''), marks
    finally: b.close()
def prove(j, uid, fast=False):
    t = time.time(); ok, why, m = play(j, {}, uid)
    if ok: return False, 'passes with nothing done'
    ok, why, m = play(j, j['solution'], uid)
    if not ok: return False, f'our solution fails: {m} {why}'
    if not fast:
        for i, w in enumerate(j.get('wrong') or []):
            if play(j, w, uid)[0]: return False, f'wrong try {i} passes'
    return True, f"{m} marks, {len(j.get('wrong') or [])} wrong tries fail, {time.time() - t:.0f} s"
if __name__ == '__main__':
    from concurrent.futures import ThreadPoolExecutor
    J = [json.loads(l) for l in open(sys.argv[2], encoding='utf-8')]; [tree(k, 44000) for k in sorted({j['shell'] for j in J})]
    def w(x):
        i, j = x
        try: ok, why = prove(j, 44001 + i, '--fast' in sys.argv)
        except Exception as e: ok, why = False, f'{type(e).__name__} {str(e)[:300]}'
        print('ok ' if ok else 'out', j['id'], why.replace('\n', ' ')[:600], flush=True); return j if ok else None
    with ThreadPoolExecutor(int(os.environ.get('CPU_SLOTS', '4'))) as x: kept = [j for j in x.map(w, enumerate(J)) if j]
    open(sys.argv[3], 'w', encoding='utf-8').write(''.join(json.dumps(j, ensure_ascii=False) + '\n' for j in kept)); print(f'kept shell: {len(kept)} of {len(J)}')
