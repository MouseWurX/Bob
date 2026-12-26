"""lookup.py: a small keyword search (BM25) that answers in the words of Lightsmith's own lookup tool (crates/brain/src/knowledge.rs, tool_answer)."""
import glob, math, os, re, collections
import numpy as np
def words(s):
    o = []
    for w in re.findall(r'[A-Za-z]+|\d+', re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', s)):
        w = w.lower(); o.append(w[:-1] if len(w) > 4 and w.endswith('s') and not w.endswith('ss') else w)
    return o
STOP = set('the a an of and or in on to is was were what which who whom when where how did do does for by with that this from as at it its be are has have had'.split())
class Index:
    def __init__(self, docs, pack):    # docs: (title, text)
        self.docs, self.pack = docs, pack; post = collections.defaultdict(list); self.len = np.zeros(len(docs), np.float32)
        for i, (t, x) in enumerate(docs):
            c = collections.Counter(words(t) * 2 + words(x)); self.len[i] = sum(c.values())
            for w, n in c.items(): post[w].append((i, n))
        self.avg = float(self.len.mean()) if docs else 1; self.post = {w: np.array(v, np.int32) for w, v in post.items() if w not in STOP}
    def search(self, q, n=5):
        s = np.zeros(len(self.docs), np.float32)
        for w in dict.fromkeys(words(q)):
            p = self.post.get(w)
            if p is None: continue
            idf = math.log(1 + (len(self.docs) - len(p) + .5) / (len(p) + .5)); tf = p[:, 1].astype(np.float32); s[p[:, 0]] += idf * tf * 2.2 / (tf + 1.2 * (.25 + .75 * self.len[p[:, 0]] / self.avg))
        k = np.argsort(-s)[:n]; return [int(i) for i in k if s[i] > 0]
    def answer(self, q, n=5):
        h = self.search(q, n)
        if not h: return f'Nothing found for "{q.strip()}". Say you don\'t know rather than guess.', []
        return 'From the knowledge library:\n' + '\n'.join(f'{i + 1}. {self.docs[k][0]} ({self.pack}): {self.docs[k][1]}' for i, k in enumerate(h)), [self.docs[k][0] for k in h]
D = re.compile(r'^(?:@\[[^\]]*\]\s*)?(?:(?:protected|private|nonrec|noncomputable)\s+)*(theorem|lemma|def|abbrev|structure|class)\s+([^\s:({\[]+)(.*?)(?::=|\bwhere\b|\n\n|^\s*\|)', re.S | re.M)
def mathlib(root):
    docs = []
    for f in sorted(glob.glob(root + '/Mathlib/**/*.lean', recursive=True)):
        t = open(f, encoding='utf-8').read(); t = re.sub(r'/-.*?-/', '', t, flags=re.S); ns = []; pos = 0
        for m in re.finditer(r'^(namespace|end|section)\b[ \t]*(\S*)|' + D.pattern, t, re.S | re.M):
            if m.group(1) in ('namespace', 'section'): ns.append((m.group(1), m.group(2)))
            elif m.group(1) == 'end': ns and ns.pop()
            elif m.group(3) and 'private' not in m.group(0)[:40]:
                nm = m.group(4); nm = nm[7:] if nm.startswith('_root_.') else '.'.join([x[1] for x in ns if x[0] == 'namespace'] + [nm])
                docs.append((nm, f'{m.group(3)} {nm}{" ".join(m.group(5).split())and " " + " ".join(m.group(5).split())[:380]}'))
    return docs
