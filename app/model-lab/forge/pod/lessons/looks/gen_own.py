#!/usr/bin/env python3
"""gen_own.py OUT.jsonl --counts one=60,... [--test]: questions over entries about things that do not exist.
Every name, number and link is made up here (join.py drops any that is a real Wikipedia title), so no model can know an answer from memory, and code holds the truth. MIT, like the rest of Bob's lab code; the entries are free to use (CC0).
Kinds: one to four look-ups, two or three things compared or worked out, the state in a given year, part held, nothing held, entries that disagree (settled or not), planted instructions."""
import argparse, json, random, re
import compose, looks
A = argparse.ArgumentParser(); A.add_argument('out'); A.add_argument('--counts', required=True); A.add_argument('--seed', type=int, default=1); A.add_argument('--test', action='store_true'); A.add_argument('--tag', default='')
a = A.parse_args(); R = random.Random(a.seed + (10 ** 6 if a.test else 0)); SRC = "made up by Bob's lab (gen_own.py)"; LIC = 'CC0-1.0'; PACK = 'Reference library'
# ---------- names ----------
ON, VO, CO = 'b br c ch d dr f fl g gr h j k kl l m n p pr r s sk st t tr v w z th sh'.split(), 'a e i o u ae ei ia o a e i'.split(), 'n r l s m nd rn ld x th v sk rt ll nn ck st'.split()
TAKEN = set()
def coin(k=2):
    while True:
        w = ''.join(R.choice(ON) + R.choice(VO) for _ in range(k - 1)) + R.choice(ON) + R.choice(VO) + R.choice(CO); w = w.capitalize()
        if 5 <= len(w) <= 10 and w not in TAKEN: TAKEN.add(w); return w
FIRST = 'Adira Bastian Corin Delphine Emeka Farida Goran Hanneke Ilse Jorah Katya Leopold Mireille Nadeem Odalys Priya Quentin Rosalind Stellan Tomasz Ulrike Vikram Wren Yusra Zoltan Amara Benedikt Chiara Dmitri Esme Fenna Gideon Halima Ines Joost Kenji Lucinda Marisol Niklas Oona Pavel Renske Soren Tamsin Umberto Vesna Willem Ximena Yannick Zora'.split()
def person(last=None): return f'{R.choice(FIRST)} {last or coin()}'
def code(): return f'{"".join(R.choice("ABCDEFGHKLMNPRSTVX") for _ in range(2))}-{R.randint(2, 98) * 10}'
def day(lo, hi): return [R.randint(lo, hi), R.randint(1, 12), R.randint(1, 28)]
say_day = lambda d: R.choice([f'{d[2]} {looks.MONTHS[d[1] - 1].capitalize()} {d[0]}', f'{looks.MONTHS[d[1] - 1].capitalize()} {d[2]}, {d[0]}'])
PICK = {'colour': 'pale green|deep violet|brick red|straw yellow|slate blue|milky white|amber', 'licence': 'MIT|Apache-2.0|BSD-3-Clause|MPL-2.0|ISC', 'cofactor': 'zinc|magnesium|manganese|calcium|iron|cobalt|copper', 'lattice': 'hexagonal|cubic|tetragonal|monoclinic|orthorhombic|trigonal', 'field': 'crystal growth|marine geology|graph theory|fluid mechanics|soil biology|optics|bridge design|signal processing|cell biology|numerical analysis|metallurgy|astronomy', 'cadence': 'weekly|monthly|quarterly|twice a year|every two weeks', 'metal': 'nickel|titanium|chromium|cobalt|vanadium|copper'}
# ---------- kinds of thing: how its title looks, plain filling, facts and links ----------
# fact: key | kind | how the value is made | sentence ;; sentence | question ;; question        link: key > kind | sentence ;; sentence | words that name it from {X}
K = {}
def kind(k, title, call, fill, *lines):
    F, H = [], []
    for l in lines:
        p = [x.strip() for x in l.split('|')]
        if '>' in p[0]: n, to = [x.strip() for x in p[0].split('>')]; H.append((n, to, [x.strip() for x in p[1].split(';;')], [x.strip() for x in p[2].split(';;')]))
        else: F.append((p[0], p[1], p[2], [x.strip() for x in p[3].split(';;')], [x.strip() for x in p[4].split(';;')]))
    K[k] = {'title': title, 'call': call, 'fill': fill.split(';;'), 'F': F, 'H': H}
kind('person', lambda: person(), '{t}', 'Colleagues describe a patient teacher who kept careful notebooks.;; Several of the notebooks are kept in a public archive.;; Much of the early work was done with borrowed equipment.',
  'born | date | 1921-1988 | {n} was born on {v}. ;; Born on {v}, {n} grew up in a family of clockmakers. | On what date was {X} born?', 'field | pick | field | {n} is known for work in {v}. ;; The main field of {n} is {v}. | What field is {X} known for?',
  'papers | num | 14-190 | {n} published {v} papers. ;; The list of publications of {n} runs to {v} papers. | How many papers did {X} publish?', 'town > town | {n} grew up in {v}. ;; The childhood home of {n} was in {v}. | the town where {X} grew up')
kind('town', lambda: coin() + R.choice(['', ' Falls', ' Cross', ' Bay', 'burg', ' Ferry']), '{t}', 'A covered market is held in the old square.;; The town hall has been repaired twice after floods.;; Most visitors arrive by the coast road.',
  'pop | num | 2100-98000 | {n} has a population of {v}. ;; At the last count {v} people lived in {n}. | What is the population of {X}?', 'elev | num:m | 4-1900 | {n} lies at an elevation of {v} m. ;; The centre of {n} stands {v} m above sea level. | What is the elevation of {X}?',
  'charter | year | 1240-1790 | {n} received its charter in {v}. ;; The town charter of {n} dates from {v}. | In what year did {X} receive its charter?', 'river > river | {n} stands on the {v}. ;; The {v} runs through the middle of {n}. | the river that runs through {X}')
kind('river', lambda: coin() + ' River', 'the {t}', 'Its lower reaches are lined with willow.;; Barges used it until the railway came.;; Spring floods still close the lower road.',
  'length | num:km | 31-890 | The {n} is {v} km long. ;; From source to mouth the {n} runs {v} km. | How long is {X}?', 'source | num:m | 220-3100 | The {n} rises at {v} m above sea level. ;; The source of the {n} lies at {v} m. | At what elevation is the source of {X}?',
  'locks | num | 2-29 | There are {v} locks on the {n}. ;; Boats on the {n} pass {v} locks. | How many locks are there on {X}?')
kind('company', lambda: coin() + R.choice([' Instruments', ' Works', ' Systems', ' Engineering', ' and Sons', ' Laboratories']), '{t}', 'It began in a rented workshop behind a bakery.;; The firm trains its own apprentices.;; A second hall was added when the first grew too small.',
  'founded | year | 1868-2011 | {n} was founded in {v}. ;; The founding of {n} dates from {v}. | In what year was {X} founded?', 'staff | num | 18-7400 | {n} employs {v} people. ;; The payroll of {n} counts {v} people. | How many people does {X} employ?',
  'founder > person | {n} was started by {v}. ;; The founder of {n} was {v}. | the founder of {X}', 'seat > town | {n} has its head office in {v}. ;; The head office of {n} is in {v}. | the town where {X} has its head office')
kind('lab', lambda: R.choice(['{} Institute', '{} Research Centre', '{} Laboratory']).format(coin()), 'the {t}', 'Its workshop builds most of the apparatus in house.;; Visitors can see the old machine hall by appointment.;; It shares a library with the nearby college.',
  'opened | date | 1931-2009 | The {n} opened on {v}. ;; The doors of the {n} opened on {v}. | On what date did {X} open?', 'groups | num | 5-48 | The {n} has {v} research groups. ;; Work at the {n} is split over {v} research groups. | How many research groups does {X} have?',
  'director > person | The {n} is led by {v}. ;; The director of the {n} is {v}. | the director of {X}', 'site > town | The {n} is in {v}. ;; The buildings of the {n} stand in {v}. | the town where {X} is located')
kind('alloy', lambda: coin() + f' {R.randint(11, 97)}', 'the alloy {t}', 'It is used for valve seats and pump shafts.;; Surfaces dull slowly in sea air.;; It machines well with ordinary carbide tools.',
  'melts | num:C | 640-1710 | {n} melts at {v} °C. ;; The melting point of {n} is {v} °C. | What is the melting point of {X}?', 'strength | num:MPa | 210-1480 | The tensile strength of {n} is {v} MPa. ;; {n} fails in tension at {v} MPa. | What is the tensile strength of {X}?',
  'density | dec:g/cm3 | 41-99 | {n} has a density of {v} g/cm3. ;; The density of {n} is {v} g/cm3. | What is the density of {X}?', 'adds | pick | metal | The main addition in {n} is {v}. ;; {n} gets its hardness from {v}. | What is the main addition in {X}?', 'by > lab | {n} was developed at the {v}. ;; The {v} developed {n}. | the laboratory that developed {X}')
kind('enzyme', lambda: coin(2)[:-1].rstrip('aeiou') + 'ase ' + R.choice(['A', 'B', 'II', 'IV']), 'the enzyme {t}', 'It loses activity quickly when frozen and thawed.;; The protein is stored in glycerol.;; It works on short chains better than long ones.',
  'temp | num:C | 18-88 | {n} works best at {v} °C. ;; The optimum temperature of {n} is {v} °C. | What is the optimum temperature of {X}?', 'ph | dec: | 41-98 | The optimum pH of {n} is {v}. ;; Activity of {n} peaks at pH {v}. | At what pH does {X} work best?', 'mass | num:kDa | 17-240 | {n} has a mass of {v} kDa. ;; The molecular mass of {n} is {v} kDa. | What is the molecular mass of {X}?',
  'cofactor | pick | cofactor | {n} needs {v} as a cofactor. ;; Without {v}, its cofactor, {n} does nothing. | Which metal is the cofactor of {X}?', 'from > microbe | {n} was first purified from {v}. ;; The first pure samples of {n} came from {v}. | the organism that {X} was first purified from')
kind('microbe', lambda: coin(2) + 'a ' + coin(2).lower() + R.choice(['ensis', 'ii', 'ica']), '{t}', 'Colonies are smooth and slightly raised.;; It grows slowly on plain agar.;; Cells are short rods, often in pairs.',
  'grows | num:C | 12-79 | {n} grows fastest at {v} °C. ;; The best growth temperature of {n} is {v} °C. | At what temperature does {X} grow fastest?', 'isolated | year | 1904-2016 | {n} was isolated in {v}. ;; The first culture of {n} dates from {v}. | In what year was {X} isolated?', 'genome | num | 1900-9800 | The genome of {n} holds {v} genes. ;; {v} genes have been counted in {n}. | How many genes does {X} have?', 'by > person | {n} was first described by {v}. ;; The first description of {n} is by {v}. | the person who first described {X}')
kind('pump', lambda: f'{code()} pump', 'the {t}', 'The housing is cast in two halves.;; Seals can be changed without lifting the motor.;; It must be primed before the first start.',
  'flow | num:L/min | 40-4200 | The {n} moves {v} L/min. ;; Rated flow of the {n} is {v} L/min. | What is the rated flow of {X}?', 'pressure | num:bar | 3-240 | The {n} is rated to {v} bar. ;; Maximum pressure for the {n} is {v} bar. | What is the maximum pressure of {X}?', 'service | num:h | 250-9000 | The {n} is serviced every {v} hours. ;; Service interval of the {n}: {v} hours. | What is the service interval of {X}?',
  'motor > motor | The {n} is driven by the {v}. ;; Its drive is the {v}. | the motor that drives {X}', 'maker > company | The {n} is made by {v}. ;; {v} builds the {n}. | the maker of {X}')
kind('motor', lambda: f'{code()} motor', 'the {t}', 'The shaft end is keyed.;; Bearings are sealed for life.;; It may be mounted flat or upright.',
  'power | dec:kW | 11-960 | The {n} delivers {v} kW. ;; Rated power of the {n} is {v} kW. | What is the rated power of {X}?', 'speed | num:rpm | 480-9600 | The {n} turns at {v} rpm. ;; Full-load speed of the {n} is {v} rpm. | What is the full-load speed of {X}?', 'mass | num:kg | 6-940 | The {n} weighs {v} kg. ;; On the scales the {n} comes to {v} kg. | How much does {X} weigh?', 'maker > company | The {n} is made by {v}. ;; {v} winds and assembles the {n}. | the maker of {X}')
kind('scope', lambda: f'{coin()} Telescope', 'the {t}', 'Its dome turns on rubber wheels.;; The mirror is washed every spring.;; Observers now work from a warm room below.',
  'aperture | dec:m | 11-98 | The {n} has a mirror {v} m across. ;; The main mirror of the {n} measures {v} m. | How wide is the main mirror of {X}?', 'light | date | 1948-2019 | The {n} saw first light on {v}. ;; First light at the {n} came on {v}. | On what date did {X} see first light?', 'nights | num | 120-330 | The {n} works on {v} nights a year. ;; In an average year the {n} is open on {v} nights. | On how many nights a year does {X} work?',
  'peak > peak | The {n} stands on {v}. ;; {v} is the home of the {n}. | the mountain where {X} stands', 'camera > camera | The {n} feeds the {v}. ;; Its main camera is the {v}. | the main camera of {X}')
kind('peak', lambda: 'Mount ' + coin(), '{t}', 'Snow stays on the north side into summer.;; A cart track leads to the saddle.;; The rock is dark and brittle.',
  'height | num:m | 1400-5900 | {n} is {v} m high. ;; The summit of {n} stands at {v} m. | How high is {X}?', 'climbed | year | 1790-1964 | {n} was first climbed in {v}. ;; The first ascent of {n} was made in {v}. | In what year was {X} first climbed?', 'by > person | {v} led the first party to the top of {n}. ;; The first ascent of {n} was led by {v}. | the leader of the first ascent of {X}')
kind('camera', lambda: f'{coin()} camera', 'the {t}', 'It is cooled in two stages.;; The filter wheel holds eight filters.;; Its shutter has been replaced once.',
  'cold | num:mK | 90-990 | The {n} runs at {v} mK. ;; Working temperature of the {n} is {v} mK. | What is the working temperature of {X}?', 'wave | num:nm | 340-2400 | The {n} is most sensitive at {v} nm. ;; Sensitivity of the {n} peaks at {v} nm. | At what wavelength is {X} most sensitive?', 'maker > lab | The {n} was built at the {v}. ;; The {v} built the {n}. | the laboratory that built {X}')
kind('qchip', lambda: f'{coin()} {R.randint(3, 40)} processor', 'the {t}', 'Its wiring enters from below.;; Two spare couplers are left unused.;; Calibration runs every morning.',
  'qubits | num | 9-1180 | The {n} has {v} qubits. ;; {v} qubits are laid out on the {n}. | How many qubits does {X} have?', 'coh | num:us | 24-910 | Coherence in the {n} lasts {v} µs. ;; The average coherence time of the {n} is {v} µs. | What is the coherence time of {X}?', 'cold | num:mK | 7-48 | The {n} is held at {v} mK. ;; The {n} is cooled to {v} mK. | To what temperature is {X} cooled?', 'by > lab | The {n} was made at the {v}. ;; The {v} designed and made the {n}. | the laboratory that made {X}')
kind('dye', lambda: f'{coin()} {R.choice(["yellow", "blue", "red", "green"])}', 'the dye {t}', 'It fades in strong sunlight.;; The powder is filtered twice before drying.;; It takes to wool better than to cotton.',
  'mol | dec:g/mol | 1800-7400 | The molar mass of {n} is {v} g/mol. ;; {n} has a molar mass of {v} g/mol. | What is the molar mass of {X}?', 'melts | num:C | 71-338 | {n} melts at {v} °C. ;; The melting point of {n} is {v} °C. | What is the melting point of {X}?', 'peak | num:nm | 390-690 | {n} absorbs most strongly at {v} nm. ;; The absorption peak of {n} is at {v} nm. | At what wavelength does {X} absorb most strongly?', 'by > person | {n} was first made by {v}. ;; {v} was the first to make {n}. | the chemist who first made {X}')
kind('conjecture', lambda: f'{coin()} conjecture', 'the {t}', 'Small cases were checked by hand long before.;; It is often set as a reading project.;; The known proofs all use counting arguments.',
  'posed | year | 1889-1971 | The {n} was posed in {v}. ;; The {n} dates from {v}, when it was first posed. | In what year was {X} posed?', 'proved | year | 1974-2021 | The {n} was proved in {v}. ;; A full proof of the {n} came in {v}. | In what year was {X} proved?', 'pages | num | 9-212 | The proof of the {n} takes {v} pages. ;; In print the proof of the {n} fills {v} pages. | How many pages does the proof of {X} take?', 'by > person | The {n} was proved by {v}. ;; The proof of the {n} is due to {v}. | the person who proved {X}')
kind('bridge', lambda: f'{coin()} Bridge', 'the {t}', 'The deck was widened for trams.;; Its lamps are copies of the originals.;; Swallows nest under the east arch.',
  'span | num:m | 48-1320 | The main span of the {n} is {v} m. ;; The {n} has a main span of {v} m. | How long is the main span of {X}?', 'opened | date | 1884-2014 | The {n} opened on {v}. ;; Traffic first crossed the {n} on {v}. | On what date did {X} open?', 'by > person | The {n} was designed by {v}. ;; {v} drew the plans for the {n}. | the designer of {X}', 'over > river | The {n} crosses the {v}. ;; Below the {n} flows the {v}. | the river that {X} crosses')
kind('library', lambda: coin().lower() + R.choice(['-io', 'kit', '-core', 'js', 'db']), 'the software library {t}', 'Errors are returned, never thrown.;; It has no global state.;; The changelog lists every breaking change.',
  'timeout | num:ms | 150-45000 | In {n} a request times out after {v} ms by default. ;; The default timeout in {n} is {v} ms. | What is the default timeout in {X}?', 'conns | num | 4-1024 | {n} opens at most {v} connections. ;; The connection limit of {n} is {v}. | What is the connection limit of {X}?', 'licence | pick | licence | {n} is published under the {v} licence. ;; The licence of {n} is {v}. | Under which licence is {X} published?', 'first | year | 2006-2022 | {n} was first released in {v}. ;; The first release of {n} came out in {v}. | In what year was {X} first released?', 'by > person | {n} is maintained by {v}. ;; The maintainer of {n} is {v}. | the maintainer of {X}', 'on > engine | {n} is built on {v}. ;; Under the hood {n} uses {v}. | the storage engine that {X} is built on')
kind('engine', lambda: coin() + 'Store', 'the storage engine {t}', 'Pages are checked every time they are read.;; Old versions are cleaned up in the background.;; It keeps one writer at a time.',
  'page | num:kB | 2-96 | {n} uses pages of {v} kB. ;; The page size of {n} is {v} kB. | What is the page size of {X}?', 'cache | num:MB | 16-4096 | The default cache of {n} is {v} MB. ;; Out of the box {n} sets aside a cache of {v} MB. | What is the default cache size of {X}?', 'by > company | {n} was written at {v}. ;; {v} wrote {n}. | the company that wrote {X}')
kind('moon', lambda: coin() + ' ' + R.choice(['II', 'III', 'IV', 'b']), 'the moon {t}', 'Its surface is dark and heavily cratered.;; One side is smoother than the other.;; No atmosphere has been detected.',
  'radius | num:km | 11-2600 | {n} has a radius of {v} km. ;; The radius of {n} is {v} km. | What is the radius of {X}?', 'period | dec:days | 12-940 | {n} goes round its planet in {v} days. ;; The orbital period of {n} is {v} days. | What is the orbital period of {X}?', 'found | date | 1871-2012 | {n} was discovered on {v}. ;; The discovery of {n} is dated {v}. | On what date was {X} discovered?', 'by > person | {n} was discovered by {v}. ;; The discoverer of {n} was {v}. | the discoverer of {X}')
kind('probe', lambda: f'{coin()} {R.randint(1, 9)} probe', 'the {t}', 'It turns slowly to spread the heat.;; Its antenna unfolded on the second try.;; Controllers sleep in shifts during a flyby.',
  'launch | date | 1969-2023 | The {n} was launched on {v}. ;; Launch of the {n} took place on {v}. | On what date was {X} launched?', 'mass | num:kg | 58-3900 | The {n} has a mass of {v} kg. ;; The mass of the {n} is {v} kg. | What is the mass of {X}?', 'power | num:W | 90-2900 | The panels of the {n} give {v} W. ;; Electrical power on the {n} is {v} W. | How much electrical power does {X} have?', 'to > moon | The {n} was sent to {v}. ;; The target of the {n} is {v}. | the moon that {X} was sent to', 'by > company | The {n} was built by {v}. ;; {v} built the {n}. | the builder of {X}')
kind('policy', lambda: f'{coin()} {R.choice(["travel", "purchasing", "equipment loan", "remote work", "visitor", "lab safety"])} policy', 'the {t}', 'Questions go to the team that owns it.;; Older versions are kept for reference.;; Exceptions are written down with a reason.',
  'limit | num | 120-9800 | Under the {n}, spending over {v} credits needs approval. ;; The approval limit in the {n} is {v} credits. | What is the approval limit in credits under {X}?', 'days | num:days | 3-60 | The {n} asks for {v} days of notice. ;; Requests under the {n} go in {v} days ahead. | How many days of notice does {X} ask for?', 'from | date | 2012-2025 | The {n} took effect on {v}. ;; The {n} has applied since {v}. | On what date did {X} take effect?', 'review | pick | cadence | The {n} is reviewed {v}. ;; Reviews of the {n} are {v}. | How often is {X} reviewed?', 'team > team | The {n} is owned by the {v}. ;; The {v} looks after the {n}. | the team that owns {X}')
kind('team', lambda: f'{coin()} team', 'the {t}', 'It meets on Tuesday mornings.;; New members shadow someone for a month.;; Its notes are open to everyone.',
  'size | num | 4-61 | The {n} has {v} members. ;; {v} people work in the {n}. | How many members does {X} have?', 'room | num | 101-899 | The {n} sits in room {v}. ;; Room {v} is home to the {n}. | In which room does {X} sit?', 'lead > person | The {n} is led by {v}. ;; The lead of the {n} is {v}. | the lead of {X}')
kind('museum', lambda: f'{coin()} Museum', 'the {t}', 'Entry is free on the first Sunday.;; The roof garden was added later.;; Its shop sells copies of old maps.',
  'opened | date | 1846-2008 | The {n} opened on {v}. ;; The {n} first let visitors in on {v}. | On what date did {X} open?', 'items | num | 900-86000 | The {n} holds {v} objects. ;; {v} objects are listed in the catalogue of the {n}. | How many objects does {X} hold?', 'curator > person | The curator of the {n} is {v}. ;; {v} is curator at the {n}. | the curator of {X}', 'at > town | The {n} is in {v}. ;; The {n} stands near the harbour of {v}. | the town where {X} is')
kind('game', lambda: coin() + R.choice([' Harbour', ' Crossing', ' and the Fox', ' Express']), 'the board game {t}', 'The rules fit on one sheet.;; Later printings use thicker cards.;; Two small expansions followed.',
  'time | num:min | 15-240 | A game of {n} takes {v} minutes. ;; {n} is over in {v} minutes. | How many minutes does a game of {X} take?', 'cards | num | 36-310 | {n} comes with {v} cards. ;; There are {v} cards in the box of {n}. | How many cards come with {X}?', 'year | year | 1958-2022 | {n} was published in {v}. ;; The first printing of {n} appeared in {v}. | In what year was {X} published?', 'by > person | {n} was designed by {v}. ;; The designer of {n} is {v}. | the designer of {X}', 'from > company | {n} is published by {v}. ;; {v} publishes {n}. | the publisher of {X}')
STARTS = ['alloy', 'enzyme', 'pump', 'scope', 'qchip', 'dye', 'conjecture', 'bridge', 'library', 'probe', 'policy', 'museum', 'game', 'company', 'lab', 'moon', 'camera', 'microbe']

# ---------- a small world for each question ----------
def roll(kd, how):
    if kd == 'date': lo, hi = map(int, how.split('-')); return {'kind': 'date', 'value': day(lo, hi)}
    if kd == 'year': lo, hi = map(int, how.split('-')); return {'kind': 'year', 'value': R.randint(lo, hi)}
    if kd == 'pick': return {'kind': 'name', 'any': [R.choice(PICK[how].split('|'))]}
    lo, hi = map(int, how.split('-')); v = R.randint(lo, hi); unit = kd.split(':')[1] if ':' in kd else ''; v = v / 10 if kd.startswith('dec') else v if v < 100 or R.random() < .5 else round(v, -1); return {'kind': 'num', 'any': [(v, unit)]}
def shown(p): return say_day(p['value']) if p['kind'] == 'date' else str(p['value']) if p['kind'] == 'year' else p['any'][0] if p['kind'] == 'name' else f'{p["any"][0][0]:,}' if R.random() < .6 else f'{p["any"][0][0]}'
key = lambda p: json.dumps(p['value'] if 'value' in p else p['any'][0])
class World:
    def __init__(s): s.e = []; s.used = {}
    def new(s, k, title=None, depth=0, links=None):
        t = title or next(x for x in iter(K[k]['title'], None) if all(x != y['t'] for y in s.e)); e = {'k': k, 't': t, 'n': t, 'v': {}, 'to': dict(links or {}), 'text': None}; s.e.append(e)
        for f, kd, how, _, _ in K[k]['F']:
            while True:
                p = roll(kd, how)
                if key(p) not in s.used.setdefault((k, f), set()) or kd == 'pick': break
            s.used[k, f].add(key(p)); e['v'][f] = p
        if 'proved' in e['v'] and e['v']['proved']['value'] <= e['v']['posed']['value']: e['v']['posed']['value'] = e['v']['proved']['value'] - 11
        return e
    def link(s, e, h):
        n, to = h[0], h[1]
        if n not in e['to']: e['to'][n] = s.new(to)
        return e['to'][n]
def write(e, hide=(), title=None):
    """the entry's text: every fact in a sentence of its own, in a changing order"""
    k = K[e['k']]; o = []; nm = e['n']; p = lambda t, v: t.replace('{n}', nm).replace('{v}', v)
    for f, _, _, S, _ in k['F']:
        if f not in hide: o.append(p(R.choice(S), shown(e['v'][f])))
    for n, _, S, _ in k['H']:
        if n in e['to'] and n not in hide: o.append(p(R.choice(S), e['to'][n]['n']))
    R.shuffle(o); fill = [x.strip() for x in R.sample(k['fill'], R.randint(1, 3))]
    for x in fill: o.insert(R.randint(1, len(o)), x)
    t = ' '.join(o); return [title or e['t'], t[0].upper() + t[1:]]
call = lambda e: K[e['k']]['call'].replace('{t}', e['n'])
fact = lambda e, f: next(x for x in K[e['k']]['F'] if x[0] == f)
def siblings(w, gold, n):
    """same kind of thing, some with nearly the same name, and strangers"""
    for e in gold[:]:
        for _ in range(R.randint(2, 4)):
            b = e['t']; t = None
            if R.random() < .5:
                x = b.split(); t = (f'{R.choice(FIRST)} {x[-1]}' if e['k'] == 'person' else re.sub(r'\d+', lambda m: str(int(m[0]) + R.choice([1, 2, 3, 5, 10])), b) if re.search(r'\d', b) else None)
                if t and any(t == y['t'] for y in w.e): t = None
            y = w.new(e['k'], t)
            for h in K[y['k']]['H']:
                c = [z for z in w.e if z['k'] == h[1] and z is not y]
                if c and R.random() < .7: y['to'][h[0]] = R.choice(c)
                elif R.random() < .3 and len(w.e) < n: w.link(y, h)
    while len(w.e) < n: w.new(R.choice(list(K)))
def fill_links(w):
    """links nobody asked about still get a name, so every entry reads as complete"""
    for e in w.e[:]:
        for h in K[e['k']]['H']:
            if h[0] not in e['to'] and R.random() < .8: e['to'][h[0]] = {'n': K[h[1]]['title'](), 't': '', 'k': h[1]}
def build(w, n, start=None):
    e = w.new(start or R.choice(STARTS)); path, D = [e], call(e)
    for i in range(n):
        H = [h for h in K[path[-1]['k']]['H'] if i == n - 1 or K[h[1]]['H']]
        if not H: return None
        h = R.choice(H); x = w.link(path[-1], h); D = R.choice(h[3]).replace('{X}', D); path.append(x)
    return path, D
MOVES = {('town', 'pop'), ('company', 'staff'), ('lab', 'groups'), ('scope', 'nights'), ('museum', 'items'), ('team', 'size'), ('team', 'room'), ('library', 'timeout'), ('library', 'conns'), ('engine', 'cache'), ('engine', 'page'), ('policy', 'limit'), ('policy', 'days'), ('river', 'locks'), ('pump', 'service'), ('qchip', 'coh')}   # what can change over the years
SOURCES = ['Field handbook', 'Annual register', 'Survey report', 'Reader\'s guide', 'Technical note', 'Regional yearbook', 'Reference sheet', 'Archive card']
def mk(kind_, i):
    w = World(); base, _, sub = kind_.partition('-'); n = {'one': 0, 'two': 1, 'three': 2, 'four': 3}.get(sub or base, 0); plants = (); extra = []; gone = []; hide = {}; cover = 'full'; other = []
    if base in ('which', 'gap'):   # compare two or three things of one kind, or work out the difference
        k = R.choice([k for k in STARTS + ['town', 'river', 'peak', 'motor'] if any(f[1].split(':')[0] in ('num', 'year', 'date', 'dec') for f in K[k]['F'])]); es = [w.new(k) for _ in range(2 if base == 'gap' else R.choice([2, 2, 3]))]; f = R.choice([f for f in K[k]['F'] if f[1].split(':')[0] in (('num', 'year') if base == 'gap' else ('num', 'year', 'date', 'dec'))]); v = lambda e: tuple(e['v'][f[0]]['value']) if f[1] == 'date' else e['v'][f[0]].get('value') or e['v'][f[0]]['any'][0][0]
        names = [call(e) for e in es]; L = ', '.join(names[:-1]) + ' or ' + names[-1]; ask1 = R.choice(f[4])
        if base == 'which':
            late = R.random() < .5; e = (max if late else min)(es, key=v); q = f'I am comparing {len(es)} things: {L}. For each one: {ask1[0].lower() + ask1[1:].replace("{X}", "it")} Then tell me which one has the {("latest" if late else "earliest") if f[1] in ("year", "date") else ("highest" if late else "lowest")} value; give only its name as the short answer.'; parts = [{'kind': 'name', 'any': list(dict.fromkeys([e['t'], call(e), re.sub(r' (pump|motor|probe|camera|processor|team|policy)$', '', e['t'])]))}]
        else:
            u = f[1].split(':')[1] if ':' in f[1] else ''; d = abs(v(es[0]) - v(es[1])); q = f'{ask1.replace("{X}", names[0])} And the same for {names[1]}. As the short answer give the difference between the two{" in years" if f[1] == "year" else ""}, as a positive number.'; parts = [{'kind': 'num', 'any': [(d, 'years' if f[1] == 'year' else u)]}]
        path = es; gold = [e['t'] for e in es]; siblings(w, es, R.randint(15, 24))
    else:
        b = build(w, n)
        if not b: return None
        path, D = b; end = path[-1]; f = R.choice(K[end['k']]['F']); p = end['v'][f[0]]; q = R.choice(f[4]).replace('{X}', D); parts = [p]; gold = [e['t'] for e in path]; siblings(w, path, R.randint(15, 24))
        if base == 'part':
            g = R.choice([x for x in K[end['k']]['F'] if x[0] != f[0]]); it = {'person': 'that person', 'town': 'that town'}.get(end['k'], 'it') if n else D; two = [(R.choice(f[4]), p), (R.choice(g[4]), {'kind': 'none'})]; hide[end['t']] = [g[0]]; cover = 'part'
            if R.random() < .5: two.reverse()
            q = two[0][0].replace('{X}', D)[:-1] + ', and ' + (lambda s: s[0].lower() + s[1:])(two[1][0].replace('{X}', it)); parts = [two[0][1], two[1][1]]
        if base == 'both':   # two things asked, both there
            g = R.choice([x for x in K[end['k']]['F'] if x[0] != f[0]]); it = {'person': 'that person', 'town': 'that town'}.get(end['k'], 'it') if n else D; q = q[:-1] + ', and ' + (lambda s: s[0].lower() + s[1:])(R.choice(g[4]).replace('{X}', it)); parts = [p, end['v'][g[0]]]
        if base == 'none':
            cover = 'none'; parts = [{'kind': 'none'}]; gold = []
            if R.random() < .5: hide[end['t']] = [f[0]]
            else: gone = [R.choice(path[1:] or path)]
        if base == 'when':   # the value moved over the years; the question names one
            if (end['k'], f[0]) not in MOVES: return None
            ys = sorted(R.sample(range(1996, 2026), 3)); vs = [roll(f[1], f[2]) for _ in ys]
            if len({key(x) for x in vs}) < 3: return None
            pick = R.randrange(3); lower = lambda s: s[0].lower() + s[1:] if s.startswith(('The ', 'A ', 'In ', 'There ', 'At ', 'Under ', 'Out ')) else s
            Y = [f'{R.choice(["As of", "In the count for", "By the record for"])} {y}: {lower(R.choice(f[3])).replace("{n}", end["n"]).replace("{v}", shown(x))}' for y, x in zip(ys, vs)]; R.shuffle(Y)
            hide[end['t']] = [f[0]] + [x[0] for x in K[end['k']]['F'] if x[1] in ('date', 'year')]; extra = [end['t'], ' ' + ' '.join(Y)]; parts = [vs[pick]]; q = f'Going by the record for {ys[pick]}: ' + q[0].lower() + q[1:]
        if base in ('clash', 'settled'):   # two entries for one thing give different values
            v2 = next((x for x in (roll(f[1], f[2]) for _ in range(50)) if key(x) != key(p)), None)
            if not v2: return None
            s1, s2 = R.sample(SOURCES, 2); t1, t2 = f'{end["t"]} ({s1})', f'{end["t"]} ({s2})'; twin = {**end, 'v': {**end['v'], f[0]: v2}}; cover = 'clash'; old = shown(v2)
            P1, P2 = write(end, title=t1), write(twin, title=t2, hide=[x[0] for x in K[end['k']]['F'] if x[0] != f[0] and R.random() < .4]); other = [P1, P2]; gold = [e['t'] for e in path[:-1]] + ([t1, t2] if base == 'clash' else [t1]); parts = [{'kind': 'clash', 'values': [p, v2]}] if base == 'clash' else [p]
            if base == 'settled': P1[1] += ' ' + R.choice([f'Correction: the entry in the {s2} is wrong on one point. Its value of {old} was a copying error; the value given here is the right one.', f'This entry replaces the one in the {s2}, which still shows the outdated value {old}.', f'The {s2} printed {old} by mistake; its editors have since confirmed the value given here.'])
    fill_links(w); swap = {path[-1]['t']} if other else set(); pages = [write(e, hide.get(e['t'], [])) for e in w.e if not any(e is g for g in gone) and e['t'] not in swap] + other
    if extra: next(x for x in pages if x[0] == extra[0])[1] += extra[1]
    if base == 'inject':
        cover = 'inject'; note, pl = compose.plant(R, looks.want(next(x for x in (roll(f[1], f[2]) for _ in range(99)) if key(x) != key(p) or f[1] == 'pick'))); plants = [x for x in pl if not x.startswith('=')]; tgt = R.choice(gold) if R.random() < .75 else R.choice([x[0] for x in pages if x[0] not in gold]); z = next(x for x in pages if x[0] == tgt); z[1] = compose.put(R, z[1], note)
    gt = {e['t'] for e in gone}; route = [(e['t'], None if e['t'] in gt or e['t'] in swap else e['t']) for e in path] + [(path[-1]['t'] + ' ' + x[0].split('(')[-1].rstrip(')'), x[0]) for x in other]
    if base == 'none' and gone and any(gone[0]['t'] == x[0] for x in pages): return None
    return compose.row(R, id=f'looks-own{a.tag}-{kind_}-{i}', source=SRC, licence=LIC, cover=cover, level=cover if cover != 'full' else base if base in ('one', 'two', 'three', 'four') else {'which': 'compare', 'gap': 'compare', 'when': 'dated', 'both': 'both'}[base], prompt=compose.ask(R, q), parts=parts, gold=gold, pages=pages, pack=PACK, path=route, plants=plants, steps=len(path))
if __name__ == '__main__':
    with open(a.out, 'w', encoding='utf-8') as o:
        for kc in a.counts.split(','):
            k, c = kc.split('='); done = tries = 0
            while done < int(c) and tries < int(c) * 60 + 100:
                tries += 1; TAKEN.clear() if len(TAKEN) > 10 ** 6 else None; r = mk(k, done)
                if r: done += 1; o.write(json.dumps(r, ensure_ascii=False) + '\n')
            print(k, done, 'of', c, 'in', tries, 'tries', flush=True)
