# lessons_text.py LESSONS.jsonl COUNT_OUT DRIFT_OUT: the clean Bob lessons as plain text, split in two by
# sha256(source:job) so the half used to count table rows is never the half used to measure drift. Each chat is
# written as "role: content" lines (tool calls as their JSON), chats separated by a blank line. Held-out jobs are not
# in this set (it is a training set); nothing here is taught, it is only read.
import sys, json, hashlib
src, a, b = sys.argv[1:4]; n = [0, 0]; w = [0, 0]
with open(src, encoding='utf-8') as f, open(a, 'w', encoding='utf-8') as fa, open(b, 'w', encoding='utf-8') as fb:
    for line in f:
        line = line.strip()
        if not line: continue
        o = json.loads(line)
        key = f"{o.get('source', '')}:{o.get('job', '') or o.get('idea', '')}"
        side = int(hashlib.sha256(key.encode()).hexdigest(), 16) % 2
        parts = []
        for m in o.get('messages', []):
            c = m.get('content', '')
            if not isinstance(c, str): c = json.dumps(c, ensure_ascii=False)
            if m.get('tool_calls'): c += '\n' + json.dumps(m['tool_calls'], ensure_ascii=False)
            parts.append(f"{m.get('role', '?')}: {c}")
        t = '\n'.join(parts) + '\n\n'
        (fa if side == 0 else fb).write(t); n[side] += 1; w[side] += len(t)
print(f'lessons: {n[0]} chats ({w[0]} chars) to count rows, {n[1]} chats ({w[1]} chars) to measure drift')
