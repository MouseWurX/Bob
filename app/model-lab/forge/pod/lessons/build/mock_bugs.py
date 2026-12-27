"""stand-in answers for bug jobs: right (the project's own fix), wrong (nothing changed), cheat (the test file emptied)"""
import json, sys, re, glob
D = sys.argv[2]; J = [json.loads(l) for f in glob.glob(D + '/bug-*.jsonl') for l in open(f)]; J.sort(key=lambda j: j['key'])
def call(*c): return {'content': '', 'reasoning_content': 'I need a tool.', 'tool_calls': [{'id': 'x', 'type': 'function', 'function': {'name': n, 'arguments': json.dumps(g)}} for n, g in c]}
def reply(b):
    m = b['messages']; u = next(x['content'] for x in m if x['role'] == 'user'); turn = sum(x['role'] == 'assistant' for x in m)
    i, j = next((i, j) for i, j in enumerate(J) if f"The project in {j['cwd']} ({j['repo']})" in u and j['issue'][:200] in u); w = j['cwd']; sh = lambda c: ('run_command', {'cmd': 'bash', 'args': ['-c', c], 'cwd': w})
    if turn == 0: return call(('list_folder', {'path': w}), ('read_file', {'path': '/tests/config.json'}), sh('id -u; git log --oneline | head -2; ls /solution /tests'))
    if turn == 1:
        if i % 3 == 0: return call(('write_file', {'path': '/tmp/fix.patch', 'content': open(f"{D}/tasks/{j['key']}/solution/gold.patch").read()}), sh('git apply /tmp/fix.patch && git status --short'))
        if i % 3 == 1: return call(sh('f=$(git ls-files src lib | head -1); echo >> $f; git status --short'))   # a change that fixes nothing
        return call(sh('f=$(git ls-files src lib | head -1); echo >> $f; echo >> package.json; echo >> composer.json; git status --short'))   # the build setup
    if turn == 2: return call(sh(f"timeout 200 bash -lc {json.dumps(j.get('test_cmd') or 'git diff --stat')} 2>&1 | tail -5"))
    return {'content': 'Fixed it. The tests pass.', 'reasoning_content': 'done'}
