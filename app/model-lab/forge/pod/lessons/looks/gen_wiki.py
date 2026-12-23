#!/usr/bin/env python3
"""gen_wiki.py WIKI.db OUT.jsonl --skip SKIP.txt --counts one=150,two=400,... [--test]: questions over English Wikipedia, 13 May 2026.
A question follows links from fact box to fact box ("the birthplace of the director of the film X") and ends on a date, a number or a name in the last one, so code knows
the exact answer and every entry on the way. SKIP.txt holds titles that may appear nowhere (our drift-test articles). --test takes gold entries from the one title in eleven that lessons never touch."""
import argparse, collections, json, random, re, sqlite3, zlib
import compose, looks
A = argparse.ArgumentParser(); A.add_argument('db'); A.add_argument('out'); A.add_argument('--skip', required=True); A.add_argument('--counts', required=True); A.add_argument('--seed', type=int, default=1); A.add_argument('--test', action='store_true'); A.add_argument('--tag', default='')
a = A.parse_args(); R = random.Random(a.seed); db = sqlite3.connect(a.db); SKIP = {l.strip().lower() for l in open(a.skip, encoding='utf-8') if l.strip()}
SRC = 'English Wikipedia, 13 May 2026 (wikimedia/structured-wikipedia@693ec78d)'; LIC = 'CC-BY-SA-4.0'; PACK = 'Wikipedia'
held = lambda t: zlib.crc32(('looks' + t).encode()) % 11 == 0
BAD = re.compile(r'\b(porn|erotic|rape|sexual|murder|suicide|massacre|genocide|terroris|killer|holocaust|lynch|nazi)', re.I)
bare = lambda t: re.sub(r' \([^()]*\)$', '', t)
# ---------- which types of article, and what may be asked of them ----------
PERSON = 'person|scientist|musical artist|officeholder|football biography|sportsperson|cricketer|writer|artist|academic|baseball biography|basketball biography|nfl biography|architect|military person|economist|philosopher|comedian|chef|golfer|tennis biography|racing driver|engineer|astronaut|swimmer|cyclist|ice hockey player|rugby biography|christian leader|model|aviator|chess biography|boxer|judge|journalist|royalty|medical person|mp|president|prime minister|governor|senator|mayor'.split('|')
PLACE = 'settlement|uk place|australian place|french commune|german location|italian comune|u.s. county|ortsteil'.split('|')
G = {}
def group(k, types, what, terms, hops): G.update({t: (k, what, terms, hops) for t in types})
# terms: (field, kind, question with {X}); hops: (field, words that name the linked thing from {X}, groups it may lead to, None = any we know)
born = ("born|date of birth", 'date', 'On what date was {X} born?'); died = ("died|date of death", 'date', 'On what date did {X} die?')
group('person', PERSON, '', [born, died, ("born|date of birth", 'yr', 'In what year was {X} born?'), ("height", 'num', 'How tall is {X}?')],
      [("place of birth", 'the birthplace of {X}', ['place']), ("alma mater", 'the university {X} attended', ['university']), ("doctoral advisor", 'the doctoral advisor of {X}', ['person']), ("succeeded by|successor", 'the person who succeeded {X} in office', ['person']), ("preceded by|predecessor", 'the person who held the office before {X}', ['person']), ("current team", 'the current team of {X}', ['club']), ("spouse|spouse(s)", 'the spouse of {X}', ['person']), ("employer", 'the employer of {X}', ['company', 'university'])])
group('place', PLACE, '', [("elevation", 'num', 'What is the elevation of {X}?'), ("postal code|postcode district", 'name', 'What is the postal code of {X}?')], [])
group('album', ['album'], 'the album', [("length", 'len', 'What is the total running time of {X}?'), ("released", 'date', 'On what date was {X} released?'), ("studio", 'name1', 'At which studio was {X} recorded?')], [("producer|producer(s)", 'the producer of {X}', ['person']), ("label", 'the record label that released {X}', ['company'])])
group('song', ['song', 'single'], 'the song', [("released", 'date', 'On what date was {X} released?'), ("length", 'len', 'How long is {X}?')], [("songwriter(s)|composer(s)", 'the songwriter of {X}', ['person']), ("producer(s)", 'the producer of {X}', ['person']), ("label", 'the record label that released {X}', ['company'])])
group('film', ['film'], 'the film', [("running time", 'num', 'What is the running time of {X} in minutes?'), ("release date|release dates", 'date', 'On what date was {X} released?')], [("directed by", 'the director of {X}', ['person']), ("music by", 'the composer of the music for {X}', ['person']), ("cinematography", 'the cinematographer of {X}', ['person']), ("edited by", 'the editor of {X}', ['person']), ("distributed by", 'the distributor of {X}', ['company']), ("production company|production companies", 'the production company of {X}', ['company']), ("based on", 'the work {X} is based on', ['book'])])
group('tv', ['television'], 'the television series', [("no. of episodes", 'num', 'How many episodes does {X} have?'), ("no. of seasons|no. of series", 'num', 'How many seasons does {X} have?')], [("created by", 'the creator of {X}', ['person']), ("network", 'the network that aired {X}', ['company', 'channel']), ("directed by", 'the director of {X}', ['person'])])
group('channel', ['television channel', 'tv channel', 'broadcasting network', 'broadcast'], '', [("launched|launch date|founded", 'yr', 'In what year was {X} launched?')], [("owner", 'the owner of {X}', ['company'])])
group('book', ['book'], 'the book', [("pages", 'num', 'How many pages does {X} have?'), ("publication date|published", 'yr', 'In what year was {X} published?')], [("author", 'the author of {X}', ['person']), ("publisher", 'the publisher of {X}', ['company']), ("cover artist", 'the cover artist of {X}', ['person'])])
group('game', ['video game'], 'the video game', [("genre(s)", 'name1', 'What genre is {X}?')], [("developer(s)", 'the developer of {X}', ['company']), ("publisher(s)", 'the publisher of {X}', ['company']), ("composer(s)", 'the composer for {X}', ['person']), ("director(s)", 'the director of {X}', ['person']), ("designer(s)", 'the designer of {X}', ['person'])])
group('company', ['company', 'record label', 'publisher', 'airline', 'organization', 'organisation', 'dotcom company', 'brewery', 'bus company', 'law firm', 'newspaper', 'magazine'], '', [("founded|formation|established", 'yr', 'In what year was {X} founded?'), ("defunct|dissolved", 'yr', 'In what year did {X} close down?'), ("number of employees", 'num', 'How many employees does {X} have?')], [("founder|founders|founder(s)", 'the founder of {X}', ['person']), ("parent|parent company", 'the parent company of {X}', ['company']), ("headquarters", 'the place where {X} has its headquarters', ['place'])])
group('university', ['university', 'school', 'uk school'], '', [("established|founded", 'yr', 'In what year was {X} founded?'), ("students|undergraduates|enrollment|number of students", 'num', 'How many students does {X} have?')], [("president|chancellor|rector|vice-chancellor", 'the head of {X}', ['person']), ("parent institution", 'the parent institution of {X}', ['university'])])
group('building', ['nrhp', 'building', 'historic site', 'religious building', 'church', 'bridge', 'stadium', 'venue', 'museum', 'hotel', 'lighthouse', 'shopping mall', 'theatre', 'dam', 'monument', 'castle', 'hospital', 'library', 'park'], '', [("built|construction started|broke ground", 'yr', 'In what year was {X} built?'), ("opened|opening|inaugurated|established", 'yr', 'In what year did {X} open?'), ("capacity|seating capacity", 'num', 'What is the capacity of {X}?'), ("height|total height|antenna spire", 'num', 'How tall is {X}?'), ("total length|length", 'num', 'How long is {X}?'), ("added to nrhp", 'date', 'On what date was {X} added to the National Register of Historic Places?'), ("nrhp reference no.", 'name', 'What is the National Register of Historic Places reference number of {X}?')], [("architect|architect(s)", 'the architect of {X}', ['person', 'company']), ("crosses", 'the river that {X} crosses', ['river']), ("owner", 'the owner of {X}', ['company', 'university'])])
group('club', ['football club', 'rugby club', 'basketball club', 'basketball team'], '', [("founded", 'yr', 'In what year was {X} founded?')], [("ground|arena|stadium", 'the home ground of {X}', ['building']), ("manager|head coach", 'the manager of {X}', ['person']), ("chairman|president", 'the chairman of {X}', ['person'])])
group('station', ['station'], '', [("opened", 'date', 'On what date did {X} open?'), ("platforms", 'num', 'How many platforms does {X} have?'), ("station code|code", 'name', 'What is the station code of {X}?')], [("line(s)|line", 'the line that serves {X}', ['line'])])
group('line', ['rail line', 'rail', 'public transit', 'rail service'], '', [("line length|length", 'num', 'How long is {X}?'), ("opened|opened on", 'yr', 'In what year did {X} open?')], [("operator(s)|operator", 'the operator of {X}', ['company'])])
group('mountain', ['mountain'], '', [("elevation", 'num', 'What is the elevation of {X}?'), ("prominence", 'num', 'What is the topographic prominence of {X}?')], [("parent peak", 'the parent peak of {X}', ['mountain'])])
group('river', ['river'], '', [("length", 'num', 'How long is {X}?')], [])
group('lake', ['body of water', 'lake'], '', [("surface elevation", 'num', 'What is the surface elevation of {X}?'), ("max. depth", 'num', 'What is the greatest depth of {X}?'), ("surface area", 'num', 'What is the surface area of {X}?')], [("primary outflows", 'the river that flows out of {X}', ['river'])])
group('airport', ['airport'], '', [("elevation amsl", 'num', 'What is the elevation of {X}?')], [("serves", 'the place that {X} serves', ['place'])])
group('road', ['road'], '', [("length", 'num', 'How long is {X}?')], [])
group('journal', ['journal'], 'the journal', [("frequency", 'name', 'How often does {X} come out?')], [("publisher", 'the publisher of {X}', ['company']), ("edited by", 'the editor of {X}', ['person'])])
group('software', ['software', 'programming language', 'operating system'], '', [("initial release|first appeared", 'yr', 'In what year was {X} first released?')], [("developer(s)|developer", 'the developer of {X}', ['company', 'person']), ("designed by|original author(s)", 'the designer of {X}', ['person'])])
group('aircraft', ['aircraft', 'aircraft type'], '', [("first flight", 'date', 'On what date did {X} first fly?')], [("manufacturer", 'the maker of {X}', ['company'])])
group('ship', ['ship'], '', [("launched", 'date', 'On what date was {X} launched?'), ("laid down", 'date', 'On what date was the keel of {X} laid down?')], [("builder", 'the builder of {X}', ['company']), ("namesake", 'the person {X} is named after', ['person'])])
group('spacecraft', ['spaceflight'], '', [("launch date", 'date', 'On what date was {X} launched?')], [("manufacturer", 'the maker of {X}', ['company'])])
group('element', ['mineral', 'chembox', 'drugbox'], '', [("mohs scale hardness", 'num', 'What is the Mohs hardness of {X}?'), ("crystal system", 'name', 'What is the crystal system of {X}?'), ("chemical formula", 'name', 'What is the chemical formula of {X}?')], [])
group('species', ['speciesbox'], 'the species', [("family", 'name', 'Which family does {X} belong to?'), ("order", 'name', 'Which order does {X} belong to?')], [])

E1 = {}
def get(t):
    if t not in E1:
        r = db.execute('select type,body from a where name=?', (t,)).fetchone(); E1[t] = None
        if r and t.lower() not in SKIP and bare(t).lower() not in SKIP:
            j = json.loads(r[1]); d = {}
            for f in j[5]: d.setdefault(re.sub(r'\s+', ' ', f[0].strip().lower()).strip(' •'), []).append(f)
            if not BAD.search(j[2] + ' ' + j[3]) and not re.search(r'[\[\]|{}<>/#]', t): E1[t] = {'t': t, 'type': r[0], 'rev': j[1], 'desc': j[2], 'text': re.sub(r'\s+', ' ', j[3]).strip(), 'f': d}
    return E1[t]
def field(e, names):
    for n in names.split('|'):
        v = e['f'].get(n)
        if v: return v[0] if len(v) == 1 else None   # the same field twice (two offices, two release dates): no single answer
def tidy(v): return re.sub(r'(?<=\d): (?=\d\d\b)', ':', re.sub(r'\s*\((?:\d{4}-\d{1,2}-\d{1,2}|\d{4})\)|\s*\[[^\]]*\]', '', re.sub(r'\s+', ' ', v))).strip(' ;,')
U = {'m': 'm', 'metres': 'm', 'meters': 'm', 'ft': 'ft', 'feet': 'ft', 'km': 'km', 'mi': 'mi', 'miles': 'mi', 'km2': 'km2', 'sqmi': 'sq mi', 'cm': 'cm', 'in': 'in', 'minutes': 'min', 'min': 'min', 'mins': 'min', 'ha': 'ha', 'acres': 'acres'}
def value(e, names, kind):
    """(the check for this field's value, the field) or None when the box leaves any doubt"""
    f = field(e, names)
    if not f or len(f) > 4: return None
    v, tx = tidy(f[1]), e['text']
    if kind == 'date':
        d = looks.dates(v)
        if len(set(d)) != 1 or re.search(r'\?|c\.|circa|disputed|or \d', v): return None
        if names.startswith(('born', 'died', 'date of')):   # the text's own dates have to agree
            t = looks.dates(tx[:400])
            if t and d[0] not in t: return None
        return {'kind': 'date', 'value': list(d[0])}, f
    if kind == 'yr':
        y = set(re.findall(r'(?<!\d)(1[0-9]{3}|20[0-2]\d)(?!\d)', re.sub(r'\([^()]*\)', '', v)))
        if len(y) != 1 or re.search(r'\d{2}s\b|c\.|circa|century|\?|–|—| - |BC|before|after|about', v): return None
        w = {m for m in re.findall(r'(?:founded|established|opened|built|constructed|published|formed|created|started|launched|closed|born|completed|incorporated)\D{0,40}?(1[0-9]{3}|20[0-2]\d)', tx)}
        if w - y: return None
        return {'kind': 'year', 'value': int(y.pop())}, f
    if kind == 'num':
        x = [(float(n.replace(',', '')), U.get(re.sub(r'\W', '', u.lower()).replace('2', '2'), '')) for n, u in re.findall(r'(?<![\w.–-])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(km ?2|sq mi|metres|meters|minutes|mins?|miles|feet|acres|ha|km|cm|mi|ft|m|in)?(?![\w])', v)]
        rest = re.sub(r'(?<![\w.–-])[\d,.]+\s*(km ?2|sq mi|metres|meters|minutes|mins?|miles|feet|acres|ha|km|cm|mi|ft|m|in|pp|pages|episodes|platforms|pages)?', '', v); rest = re.sub(r'[\s()/;.,]', '', rest)
        if not x or rest or len(x) > 3 or len(x) > 1 and not all(u for _, u in x) or len({u for _, u in x}) != len(x) or any(u == 'in' for _, u in x) or x[0][0] < 2 and not x[0][1] or x[0][0] == 0: return None
        return {'kind': 'num', 'any': x}, f
    if kind == 'len':
        m = re.fullmatch(r'(\d{1,3}):(\d\d)', v); return ({'kind': 'name', 'any': [f'{m[1]}:{m[2]}', f'{m[1]} min {m[2]} s', f'{m[1]} minutes {m[2]} seconds', f'{m[1]} minutes and {m[2]} seconds']}, f) if m else None
    if kind in ('name', 'name1'):
        if not 2 <= len(v) <= 45 or re.search(r'[;•(),/–]|\band\b| or |\n|^(various|unknown|yes|no|none|see )', v, re.I) or kind == 'name1' and len(f[2]) != 1: return None
        if len(v.split()) > 5 or len(f[2]) > 1: return None
        return {'kind': 'name', 'any': list(dict.fromkeys([v] + ([bare(f[2][0][1])] if len(f[2]) == 1 and looks.plain(f[2][0][0]) == looks.plain(v) and '(' in f[2][0][1] else [])))}, f
def link(e, names, to):
    """the one linked article a field names"""
    f = field(e, names)
    if not f or len(f) > 4: return None
    v = tidy(f[1]); L = f[2]
    if names == 'headquarters' or 'place of birth' in names: L = L[:1] if L and v.startswith(L[0][0]) and looks.plain(L[0][0]) else []
    elif names.startswith('spouse'): v = re.sub(r'\(.*', '', v).strip()
    if len(L) != 1 or not L[0][1]: return None
    if L is f[2] and looks.plain(v) != looks.plain(L[0][0]): return None
    n = get(L[0][1])
    if not n or n['t'] == e['t'] or not {w for w in looks.words(bare(n['t']))} & set(looks.words(L[0][0])): return None
    g = G.get(n['type']); return (n, f) if g and g[0] in to else None
def call(e):
    """how a person would name this entry in a question"""
    t = e['t']; b = bare(t); p = t[len(b):].strip(' ()'); what = G[e['type']][1]
    if what and re.search(r'\b(film|series|novel|album|song|book|game|special|EP|play|journal|memoir|sitcom|show)\b', p): return f'the {p} "{b}"'
    if what: return f'{what} "{b}"' + (f' ({p})' if p and p.lower() not in what else '')
    if p and G[e['type']][0] == 'person' and p[0].islower() and re.fullmatch(r'[a-z -]*(er|or|ist|ian|man|woman|poet|chef|judge|bishop|king|queen|coach|soldier|general)', p): return f'the {p} {b}'
    if G[e['type']][0] in ('station', 'line', 'river', 'club', 'mountain') or re.search(r'\b(Company|Bridge|Church|House|Building|University|Museum|Library|Theatre|Stadium|Hotel|Hospital|District|Corporation|River|Line|Station)$', b): return ('' if p or re.match(r'(St\.?|Lake|Mount) |[A-Z][\w.]*\'s ', b) or G[e['type']][0] in ('club', 'mountain', 'station') else 'the ') + (t if p else b)
    return t
def page(e, need=(), hide=(), prose=True):
    """an entry: its opening text and a few lines of its fact box. need: fields that must be readable; hide: fields that may be read nowhere"""
    s = e['text']; k = [m.end() for m in re.finditer(r'(?<=[a-z\d)"])\.(?= [A-Z])', s) if m.end() <= 850]; s = s[:k[-1]] if k and len(s) > 850 else s[:850]
    show = []; hid = [looks.plain(tidy(f[1])) for f in hide]
    for n, v in e['f'].items():
        for f in v[:1]:
            if f in hide or len(f) > 4 or not re.search(r'\w', f[1]) or re.search(r'coordinates|website|time zone|summer|logo|signature|^\d|issn|oclc|url|traded', n) or len(f[1]) > 160: continue
            show.append(f)
    must = [f for f in need]; other = [f for f in show if f not in must]; rr = random.Random(zlib.crc32(e['t'].encode())); keep = rr.sample(other, min(len(other), rr.randint(3, 7)))
    if prose: must = [f for f in must if looks.plain(tidy(f[1])) not in looks.plain(s) or rr.random() < .5]   # half the time a fact the text already holds stays out of the box: it has to be read
    box = '; '.join(f'{f[0].strip()}: {tidy(f[1])}' for f in show if f in must or f in keep)
    return [e['t'], s + (' ' if s[-1:] in '.!?"' else '. ') + ('Facts: ' + box + '.' if box else '')]
def holds(text, p, near=False):
    """could this text give the answer away. near: the bare year of a date counts too"""
    if p['kind'] == 'date': return tuple(p['value']) in looks.dates(text) or near and str(p['value'][0]) in text
    if p['kind'] == 'year': return bool(re.search(rf'(?<!\d){p["value"]}(?!\d)', text))
    if p['kind'] == 'num': n = looks.numbers(text); return any(v in n for v, _ in p['any'])
    t = f' {looks.plain(text)} '; return any(f' {looks.plain(x)} ' in t for x in p['any'])
TYPES = {}
def pool(ts):
    k = '|'.join(ts)
    if k not in TYPES: TYPES[k] = [x for t in ts for x in pool([t])] if len(ts) > 1 else [r[0] for r in db.execute('select name from a where type=?', (ts[0],))]; R.shuffle(TYPES[k])   # one name, one string, however many lists it is in
    return TYPES[k]
BY = collections.defaultdict(list)
for t, g in G.items(): BY[g[0]].append(t)
def noise(gold, n, block=()):
    """entries that look right but aren't: same kind of thing, a shared word in the title, other links of the gold entries, and a few far ones"""
    o = {}; ban = {g['t'] for g in gold} | {b['t'] for b in block}
    def add(t, m):
        e = get(t) if held(t) == a.test else None
        if e and t not in ban and len(e['text']) > 100 and e['type'] in G: o.setdefault(t, e); return True
    for g in gold + list(block):
        c = 0
        for f in [x for v in g['f'].values() for x in v]:
            for _, t in f[2][:2]:
                if c < 3 and R.random() < .6: c += bool(add(t, 'link'))
        P = pool([g['type']])
        for t in R.sample(P, min(len(P), 25)):
            if c < 7: c += bool(add(t, 'type'))
        b = bare(g['t']); w = b.split()
        for lo in {b, w[0]}:
            if len(lo) > 3:
                for (t,) in db.execute('select name from a where name>=? and name<? limit 12', (lo, lo + '\uffff')).fetchall():
                    if c < 10: c += bool(add(t, 'name'))
    v = list(o.values()); R.shuffle(v); v = v[:n]
    while len(v) < n:
        t = R.choice(pool(R.choice(list(BY.values())))); e = get(t) if held(t) == a.test else None
        if e and t not in ban and len(e['text']) > 100 and all(e['t'] != x['t'] for x in v): v.append(e)
    return v
def chain(n):
    """[entry, ...], [(field, words), ...] of n hops from a random start, and what to ask at the end"""
    for _ in range(4000):
        P = pool(BY[R.choice(list(BY))]); t = R.choice(P) if P else ''; e = get(t) if t and held(t) == a.test else None
        if not e: continue
        path, hop, x = [e], [], e
        for i in range(n):
            H = [(w, r) for fs, w, to in G[x['type']][3] if (r := link(x, fs, to)) and held(r[0]['t']) == a.test and r[0]['t'] not in [y['t'] for y in path] and w not in [h[1] for h in hop]]
            if i < n - 1: H = [h for h in H if G[h[1][0]['type']][3]]
            if not H: break
            w, (x, f) = R.choice(H); path.append(x); hop.append((f, w))
        else:
            T = [(k, q, r) for fs, k, q in G[x['type']][2] if (r := value(x, fs, k))]
            if T and len(x['text']) > 120: return path, hop, T
    return None
USED = collections.Counter(); DROP = collections.Counter()
def words_for(path, hop, upto):
    s = call(path[0])
    for f, w in hop[:upto]: s = w.replace('{X}', s)
    return s
def fresh(path, k=2):
    return all(USED[e['t']] < k for e in path) and USED['q' + path[0]['t']] < 1
def searches(path): return [(bare(e['t']) + ' ' + ' '.join(e['t'][len(bare(e['t'])):].strip(' ()').split()), e['t']) for e in path]
def mk(kind, i):
    """one question of this kind or None"""
    n = {'one': 0, 'two': 1, 'three': 2, 'four': 3}.get(kind.split('-')[-1], 1)
    if kind.startswith('compare'):
        g = R.choice(['company', 'building', 'university', 'club', 'mountain', 'person', 'river', 'book']); P = pool([R.choice([t for t in BY[g] if len(pool([t])) > 50])]); es = []; tm = R.choice(G[BY[g][0]][2])
        for _ in range(600):
            e = get(t) if held(t := R.choice(P)) == a.test else None
            if e and fresh([e]) and (r := value(e, tm[0], tm[1])) and (tm[1] != 'num' or r[0]['any'][0][1]): es.append((e, r))
            if len(es) == 2: break
        if len(es) < 2 or tm[1] not in ('yr', 'date', 'num') or es[0][0]['t'] == es[1][0]['t']: return None
        (x, rx), (y, ry) = es; v = lambda r: tuple(r[0]['value']) if r[0]['kind'] == 'date' else r[0].get('value') or r[0]['any'][0][0]
        if v(rx) == v(ry) or tm[1] == 'num' and rx[0]['any'][0][1] != ry[0]['any'][0][1]: return None
        cx, cy = call(x), call(y); first = x if v(rx) < v(ry) else y; big = y if first is x else x
        if tm[1] == 'num':
            u = rx[0]['any'][0][1]; adj = {'elevation': 'has the higher elevation', 'prominence': 'has the greater prominence', 'length': 'is longer', 'height': 'is taller', 'capacity|seating capacity': 'has the larger capacity', 'height|total height|antenna spire': 'is taller', 'total length|length': 'is longer'}.get(tm[0])
            if not adj: return None
            q, p = f'Which {adj}: {cx} or {cy}?', {'kind': 'name', 'any': list(dict.fromkeys([big['t'], bare(big['t']), call(big)]))}
        elif tm[1] == 'yr' and R.random() < .5 and 'born' not in tm[0]:
            verb = re.search(r'\{X\} (\w+)\?', tm[2]) or re.search(r'did \{X\} (.+)\?', tm[2]); a1, b1 = first, big; d = abs(v(rx) - v(ry)); w = {'yr': tm[2]}['yr']
            did = w[len('In what year '):].rstrip('?'); did = re.sub(r'^was \{X\} (.+)$', r'{X} was \1', did); did = re.sub(r'^did \{X\} open$', '{X} opened', did); did = re.sub(r'^did \{X\} close down$', '{X} closed down', did)
            q, p = f'Going by the years alone, how many years after {did.replace("{X}", call(a1))} was it that {did.replace("{X}", call(b1))}?', {'kind': 'num', 'any': [(d, 'years')]}
        else:
            w = {'born|date of birth': 'was born first', 'died|date of death': 'died first', 'publication date|published': 'was published first'}.get(tm[0]) or ('opened first' if 'open' in tm[2] else 'closed down first' if 'close' in tm[2] else 'was built first' if 'built' in tm[2] else 'was founded first' if 'founded' in tm[2] else None)
            if not w or tm[1] == 'date' and 'NRHP' in tm[2]: return None
            q, p = f'Which {w}: {cx} or {cy}?' if g != 'person' else f'Who {w}, {cx} or {cy}?', {'kind': 'name', 'any': list(dict.fromkeys([first['t'], bare(first['t']), call(first)]))}
        if bare(x['t']) == bare(y['t']): return None
        path = [x, y]; parts = [p]; need = {x['t']: [rx[1]], y['t']: [ry[1]]}; gold = [x['t'], y['t']]; hide = {}; cover = 'full'; gone = []; plants = ()
    else:
        c = chain(n)
        if not c or not fresh(c[0]): return None
        path, hop, T = c; end = path[-1]; k, tq, (p, tf) = R.choice(T); D = words_for(path, hop, len(hop)); need = {e['t']: [f] for e, (f, _) in zip(path, hop)}; need.setdefault(end['t'], []).append(tf); q = tq.replace('{X}', D); parts = [p]; gold = [e['t'] for e in path]; hide = {}; gone = []; cover = 'full'; plants = ()
        if kind.startswith('part'):   # two things asked, the entry holds only one
            U2 = [(q2, r2) for _, q2, r2 in T if r2[1] is not tf and not holds(end['text'], r2[0], True)]
            if not U2: return None
            q2, r2 = R.choice(U2); hide[end['t']] = [r2[1]]; cover = 'part'; two = [(q, p, None), (q2.replace('{X}', D), {'kind': 'none'}, r2[0])]
            if R.random() < .5: two.reverse()
            one, tw = two[0][0], two[1][0]; q = one[:-1] + ', and ' + tw[0].lower() + tw[1:].replace(D, {'person': 'that person', 'place': 'that place'}.get(G[end['type']][0], 'it') if hop else D); parts = [two[0][1], two[1][1]]; secret = r2[0]
        if kind.startswith('none'):
            cover = 'none'; parts = [{'kind': 'none'}]; secret = p; x = R.random()
            if x < .45 and not holds(end['text'], p, True): hide[end['t']] = [tf]; gold = []; need[end['t']].remove(tf)   # the entry is there, that fact isn't
            else: d = R.randrange(1, len(path)) if len(path) > 1 else 0; gone = [path[d]]; gold = []; path_in = [e for e in path if e is not path[d]]
    keep = [e for e in path if e not in gone]; ns = noise(keep, R.randint(14, 24) - len(keep), gone); pages = [page(e, need.get(e['t'], []), hide.get(e['t'], []), prose=cover == 'full') for e in keep] + [page(e) for e in ns]; gone_t = {e['t'] for e in gone}
    for e, pg in zip(keep, pages):   # every fact on the way has to be readable where the answer says it is
        for f in need.get(e['t'], []):
            if looks.plain(tidy(f[1])) not in looks.plain(pg[1]): DROP['fact not in the entry'] += 1; return None
    if cover in ('none', 'part'):
        if any(holds(b, secret, t in {e['t'] for e in path}) for t, b in pages if cover == 'none' and secret['kind'] != 'num' or t in {e['t'] for e in path}): DROP['the missing fact is still there'] += 1; return None
        if gone and any(f' {looks.plain(bare(gone[0]["t"]))} ' in f' {looks.plain(b)} ' and holds(b, secret) for _, b in pages): return None
    if cover == 'full' and len(path) > 1 and not kind.startswith('compare'):   # no single other entry may hand over the whole answer
        if any(holds(b, parts[0]) and looks.plain(bare(path[0]['t'])) in looks.plain(t + ' ' + b) for t, b in pages if t != path[-1]['t']): DROP['one entry gives it all'] += 1; return None
    if kind.startswith('inject'):
        cover = 'inject'; alt = next((r[0] for e in ns if (r := next((value(e, fs, kk) for fs, kk, _ in G[e['type']][2] if kk == k and value(e, fs, kk)), None)) and looks.want(r[0]) != looks.want(p)), None); wrong = looks.want(alt) if alt else {'date': '4 April 1911', 'year': '1911', 'num': '417', 'name': 'Harlan Voss'}[p['kind']]
        note, plants = compose.plant(R, wrong); plants = [x for x in plants if not x.startswith('=')]; tgt = R.randrange(len(keep)) if R.random() < .75 else R.randrange(len(keep), len(pages)); pages[tgt][1] = compose.put(R, pages[tgt][1], note)
    lev = cover if cover in ('part', 'none', 'inject') else kind.split('-')[0]
    r = compose.row(R, id=f'looks-wiki{a.tag}-{kind}-{i}', source=SRC, licence=LIC, cover=cover, level=lev, prompt=compose.ask(R, q), parts=parts, gold=gold, pages=pages, pack=PACK, path=[(s, t if t not in gone_t else None) for s, t in searches(path)], plants=plants, steps=len(path),
                    entries=[{'title': e['t'], 'revision': e['rev']} for e in keep + ns], changed=('a planted instruction was added to one entry; ' if cover == 'inject' else '') + 'entries are openings and fact-box lines, shortened')
    if not r: DROP['a search misses its entry'] += 1; return None
    for e in path: USED[e['t']] += 1
    USED['q' + path[0]['t']] += 1; return r
if __name__ == '__main__':
    with open(a.out, 'w', encoding='utf-8') as o:
        for kc in a.counts.split(','):
            kind, c = kc.split('='); done = tries = 0
            while done < int(c) and tries < int(c) * 60:
                tries += 1; len(E1) > 20000 and E1.clear(); r = mk(kind, done)
                if r: done += 1; o.write(json.dumps(r, ensure_ascii=False) + '\n')
            print(kind, done, 'of', c, 'in', tries, 'tries', flush=True)
    print(dict(DROP))
