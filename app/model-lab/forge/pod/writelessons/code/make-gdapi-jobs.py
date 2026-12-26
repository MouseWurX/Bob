# GDScript jobs on Godot's own types (Dec 3 2026; the owner: "38? Is kind of sad", "Teach godot"). The TACO Godot set is
# contest puzzles squeezed into solve(input) -> String, and few pass; these are the scripts a Godot game really has: an
# inventory, a health component with signals, a cooldown with charges, a grid path finder, a state machine, a scoreboard,
# a wave spawner, flood-filled regions, quest steps with prerequisites, a time label. Each job is a Godot 4 project with
# a README that says exactly what the script must do (names, numbers and rules drawn from a seed), a stub script with the
# method names, and test/run.gd (headless) with two visible cases. Afterwards a hidden test/run.gd with 8 cases is laid
# over the project (as with every coding job), with the expected results worked out here in Python from the same rules.
# The brain writes the script; nothing a brain sees comes from Claude except the ask and the rules.
#
# --check (needs LAB_GODOT, a Godot 4): every job is proven before the run: the stub fails the hidden test, and a plain
# reference script per family (kept in this file, never shown to a brain, never a lesson) passes it. A job that isn't
# sound stops the pod ("NOT SOUND"), as the Blender jobs do. A case that takes over 20 s fails (the owner's limit).
#   python3 make-gdapi-jobs.py --out train-gdapi.jsonl [--n 1200] [--seed 11] [--check]
import argparse, hashlib, json, os, random, re, shutil, subprocess, sys, tempfile
from collections import deque
from concurrent.futures import ThreadPoolExecutor

GODOT = os.environ.get('LAB_GODOT', 'godot')
NAMES = ['Ash', 'Bryn', 'Cato', 'Dara', 'Esme', 'Finn', 'Gwen', 'Hugo', 'Ivy', 'Jude', 'Kai', 'Lena', 'Milo', 'Nia', 'Otto', 'Pia', 'Rex', 'Sia', 'Tam', 'Uma']
ITEMS = ['Iron ore', 'Copper ore', 'Wood', 'Stone', 'Herb', 'Gem', 'Rope', 'Arrow', 'Potion', 'Bread', 'Coal', 'Feather', 'Bone', 'Crystal']
GAMES = ['dungeon', 'farm', 'space', 'pirate', 'castle', 'forest', 'robot', 'desert', 'ice', 'swamp']
VISIBLE, HIDDEN = 2, 8

def lit(v):
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, int): return str(v)
    if isinstance(v, str): return json.dumps(v)
    if isinstance(v, tuple) and len(v) == 3 and v[0] == 'V2i': return f'Vector2i({v[1]}, {v[2]})'
    if isinstance(v, list): return '[' + ', '.join(lit(x) for x in v) + ']'
    if isinstance(v, dict): return '{' + ', '.join(f'{lit(k)}: {lit(x)}' for k, x in v.items()) + '}'
    if v is None: return 'null'
    raise TypeError(v)

# ---- the test script: one function per case; each case runs its steps on a fresh object and compares every result ----
HEAD = '''# Runs the checks for {script} (headless):
#   godot --headless --script res://test/run.gd            every case
#   godot --headless --script res://test/run.gd -- 3       only case 3
# Each case makes a fresh object from {script}, calls it as the README says, and compares what comes back. A case that takes
# longer than 20 seconds counts as a fail (the owner set 20 s on Nov 30).
extends SceneTree

var _fail := 0
var _why := ""
var _fin := false

func _eq(got, want, what: String) -> void:
	if _why != "":
		return
	var tg := typeof(got)
	var tw := typeof(want)
	if tg == TYPE_NIL and tw != TYPE_NIL:
		_why = "%s returned nothing (expected %s)" % [what, str(want)]
	elif tg != tw and not (tg in [TYPE_INT, TYPE_FLOAT] and tw in [TYPE_INT, TYPE_FLOAT]) and not (tg in [TYPE_STRING, TYPE_STRING_NAME] and tw in [TYPE_STRING, TYPE_STRING_NAME]):
		_why = "%s: expected %s (%s), got %s (%s)" % [what, str(want), type_string(tw), str(got), type_string(tg)]
	elif not (got == want):
		_why = "%s: expected %s, got %s" % [what, str(want), str(got)]

func _init() -> void:
	var S = load("res://{script}")
	if S == null or not S.can_instantiate():
		print("FAIL: {script} did not load (see the error above)")
		quit(2)
		return
	var only := -1
	var ua := OS.get_cmdline_user_args()
	if ua.size() > 0 and ua[ua.size() - 1].is_valid_int():
		only = int(ua[ua.size() - 1])
	var ran := 0
	for n in range({n_cases}):
		if only >= 0 and n + 1 != only:
			continue
		ran += 1
		_why = ""
		_fin = false
		var t0 := Time.get_ticks_msec()
		call("_case_%d" % (n + 1), S)
		var ms := Time.get_ticks_msec() - t0
		if _why == "" and not _fin:
			_why = "stopped before the end of the case (a script error: see the error above)"
		if _why == "" and ms > 20000:
			_why = "took longer than 20 s"
		if _why == "":
			print("PASS case %d (%d ms)" % [n + 1, ms])
		else:
			_fail += 1
			print("FAIL case %d (%d ms): %s" % [n + 1, ms, _why])
	print("all %d cases pass" % ran if _fail == 0 else "%d of %d cases fail" % [_fail, ran])
	quit(1 if _fail else 0)
'''

def case_fn(k, steps, setup):
    out = [f'\nfunc _case_{k}(S) -> void:', '\tvar o = S.new()', '\tvar ev := []']
    out += ['\t' + l for l in setup]
    for st in steps:
        if st[0] == 'do': out.append(f'\to.{st[1]}({", ".join(lit(a) for a in st[2])})')
        elif st[0] == 'eq':
            call = f'o.{st[1]}({", ".join(lit(a) for a in st[2])})'
            out.append(f'\t_eq({call}, {lit(st[3])}, {json.dumps(call[2:])})')
        elif st[0] == 'events': out.append(f'\t_eq(ev, {lit(st[1])}, "the signals emitted so far")')
    out.append('\t_fin = true')
    return '\n'.join(out) + '\n'

def run_gd(script, cases, setup=()):
    return HEAD.replace('{script}', script).replace('{n_cases}', str(len(cases))) + ''.join(case_fn(k + 1, c, setup) for k, c in enumerate(cases))

# ---- families: each makes (rules text for the README, script name, stub, cases as step lists, setup lines, reference) ----
def fam_inventory(r):
    cap = r.choice([None, r.randint(20, 60)]); items = r.sample(ITEMS, 5)
    rules = [f'- `add_item(name: String, amount: int) -> int` adds `amount` of `name` and returns how many were really added.',
             f'- `remove_item(name: String, amount: int) -> bool` takes `amount` away and returns true; if there are fewer than `amount`, it changes nothing and returns false.',
             '- `count(name: String) -> int` is how many of `name` there are (0 for an item never added).',
             '- `total() -> int` is how many items there are in all.',
             '- `item_names() -> Array` is the names with a count above 0, sorted A to Z. An item whose count drops to 0 is gone from it.']
    if cap: rules.insert(1, f'- The bag holds at most {cap} items in all. `add_item` adds only what fits and returns that number (0 when full).')
    def case(rr):
        inv, steps = {}, []
        for _ in range(rr.randint(6, 14)):
            op, it = rr.choice(['add', 'add', 'remove', 'count']), rr.choice(items)
            if op == 'add':
                a = rr.randint(1, 15); room = cap - sum(inv.values()) if cap else a; got = max(0, min(a, room)); inv[it] = inv.get(it, 0) + got; steps.append(('eq', 'add_item', [it, a], got))
            elif op == 'remove':
                a = rr.randint(1, 10); ok = inv.get(it, 0) >= a
                if ok: inv[it] -= a
                steps.append(('eq', 'remove_item', [it, a], ok))
            else: steps.append(('eq', 'count', [it], inv.get(it, 0)))
        steps += [('eq', 'total', [], sum(inv.values())), ('eq', 'item_names', [], sorted(k for k, v in inv.items() if v > 0))]
        return steps
    stub = 'extends RefCounted\n\n\nfunc add_item(name: String, amount: int) -> int:\n\treturn 0\n\n\nfunc remove_item(name: String, amount: int) -> bool:\n\treturn false\n\n\nfunc count(name: String) -> int:\n\treturn 0\n\n\nfunc total() -> int:\n\treturn 0\n\n\nfunc item_names() -> Array:\n\treturn []\n'
    ref = f'''extends RefCounted
var _c := {{}}
func add_item(name: String, amount: int) -> int:
	var got := amount
	{"var room: int = " + str(cap) + " - total()" if cap else "var room := amount"}
	got = maxi(0, mini(amount, room))
	_c[name] = _c.get(name, 0) + got
	return got
func remove_item(name: String, amount: int) -> bool:
	if _c.get(name, 0) < amount:
		return false
	_c[name] -= amount
	return true
func count(name: String) -> int:
	return _c.get(name, 0)
func total() -> int:
	var t := 0
	for v in _c.values():
		t += v
	return t
func item_names() -> Array:
	var a := []
	for k in _c:
		if _c[k] > 0:
			a.append(k)
	a.sort()
	return a
'''
    return 'an inventory', 'inventory.gd', rules, stub, case, [], ref

def fam_health(r):
    mx, armor = r.randint(50, 200), r.choice([0, 0, r.randint(1, 5)])
    rules = [f'- It starts with {mx} health out of a maximum of {mx}. `get_health() -> int` returns the health now.',
             f'- `take_damage(amount: int) -> void` lowers health by `amount`' + (f' minus the armour of {armor} (but always at least 1 for any hit of 1 or more)' if armor else '') + ', never below 0.',
             f'- `heal(amount: int) -> void` raises health by `amount`, never above {mx}. A dead character (health 0) can\'t be healed.',
             '- `is_dead() -> bool` is true when health is 0.',
             '- Signal `health_changed(old_value: int, new_value: int)` is emitted after every change of health, and only when it really changed.',
             '- Signal `died` is emitted once, right after the `health_changed` that took health to 0.']
    def case(rr):
        h, steps, ev = mx, [], []
        for _ in range(rr.randint(5, 12)):
            if rr.random() < 0.6:
                a = rr.randint(1, mx // 2); d = max(1, a - armor) if armor else a; n = max(0, h - d)
                steps.append(('do', 'take_damage', [a]))
                if n != h: ev.append([h, n]);
                if n == 0 and h > 0: ev.append('died')
                h = n
            else:
                a = rr.randint(1, mx // 3); n = h if h == 0 else min(mx, h + a); steps.append(('do', 'heal', [a]))
                if n != h: ev.append([h, n])
                h = n
            if rr.random() < 0.4: steps.append(('eq', 'get_health', [], h))
        steps += [('eq', 'get_health', [], h), ('eq', 'is_dead', [], h == 0), ('events', [list(e) if isinstance(e, list) else e for e in ev])]
        return steps
    setup = ['o.health_changed.connect(func(a, b): ev.append([a, b]))', 'o.died.connect(func(): ev.append("died"))']
    stub = 'extends RefCounted\n\nsignal health_changed(old_value: int, new_value: int)\nsignal died\n\n\nfunc get_health() -> int:\n\treturn 0\n\n\nfunc take_damage(amount: int) -> void:\n\tpass\n\n\nfunc heal(amount: int) -> void:\n\tpass\n\n\nfunc is_dead() -> bool:\n\treturn false\n'
    ref = f'''extends RefCounted
signal health_changed(old_value: int, new_value: int)
signal died
var _h := {mx}
func get_health() -> int:
	return _h
func take_damage(amount: int) -> void:
	var d := amount
	{"d = maxi(1, amount - " + str(armor) + ") if amount >= 1 else 0" if armor else "pass"}
	var n := maxi(0, _h - d)
	if n != _h:
		var o := _h
		_h = n
		health_changed.emit(o, n)
		if n == 0:
			died.emit()
func heal(amount: int) -> void:
	if _h == 0:
		return
	var n := mini({mx}, _h + amount)
	if n != _h:
		var o := _h
		_h = n
		health_changed.emit(o, n)
func is_dead() -> bool:
	return _h == 0
'''
    return 'a health component', 'health.gd', rules, stub, case, setup, ref

def fam_cooldown(r):
    dur, charges = r.randint(3, 12) * 100, r.choice([1, 1, r.randint(2, 4)])
    rules = [f'- Time is counted in whole milliseconds. `tick(ms: int) -> void` moves time on by `ms`.',
             (f'- It has {charges} charges and starts full. `try_use() -> bool` spends one charge and returns true, or returns false when there are none.' if charges > 1 else '- It starts ready. `try_use() -> bool` returns true and starts the cooldown when it is ready, and false (changing nothing) while it is cooling down.'),
             (f'- Spent charges come back one at a time: each takes {dur} ms, and the next starts as soon as one comes back (time left over carries on to the next). `charges() -> int` is how many are ready.' if charges > 1 else f'- The cooldown lasts {dur} ms. It is ready again once that much time has passed in ticks.'),
             '- `time_left() -> int` is how many ms until the next ' + ('charge comes back (0 when all charges are ready).' if charges > 1 else 'use is possible (0 when ready).')]
    def case(rr):
        ready, prog, steps = charges, 0, []
        for _ in range(rr.randint(8, 16)):
            op = rr.choice(['use', 'tick', 'tick', 'left'] + (['ch'] if charges > 1 else []))
            if op == 'use':
                ok = ready > 0
                if ok:
                    ready -= 1
                steps.append(('eq', 'try_use', [], ok))
            elif op == 'tick':
                ms = rr.randint(1, dur * 2 // 3) * (1 if rr.random() < 0.8 else 3); steps.append(('do', 'tick', [ms]))
                if ready < charges:
                    prog += ms
                    while prog >= dur and ready < charges: prog -= dur; ready += 1
                    if ready == charges: prog = 0
            elif op == 'left': steps.append(('eq', 'time_left', [], 0 if ready == charges or (charges == 1 and ready) else dur - prog))
            else: steps.append(('eq', 'charges', [], ready))
        return steps
    stub = 'extends RefCounted\n\n\nfunc tick(ms: int) -> void:\n\tpass\n\n\nfunc try_use() -> bool:\n\treturn false\n\n\nfunc time_left() -> int:\n\treturn 0\n' + ('\n\nfunc charges() -> int:\n\treturn 0\n' if charges > 1 else '')
    ref = f'''extends RefCounted
var _ready := {charges}
var _prog := 0
func tick(ms: int) -> void:
	if _ready < {charges}:
		_prog += ms
		while _prog >= {dur} and _ready < {charges}:
			_prog -= {dur}
			_ready += 1
		if _ready == {charges}:
			_prog = 0
func try_use() -> bool:
	if _ready <= 0:
		return false
	_ready -= 1
	return true
func time_left() -> int:
	if _ready == {charges} or ({charges} == 1 and _ready > 0):
		return 0
	return {dur} - _prog
func charges() -> int:
	return _ready
'''
    return 'a cooldown' + (' with charges' if charges > 1 else ''), 'cooldown.gd', rules, stub, case, [], ref

def grid(rr, w, h, p):
    g = [''.join('#' if rr.random() < p else '.' for _ in range(w)) for _ in range(h)]
    return g
def bfs(g, s, t, diag):
    h, w = len(g), len(g[0])
    if g[s[1]][s[0]] == '#' or g[t[1]][t[0]] == '#': return -1
    dist = {s: 0}; q = deque([s])
    dirs = [(1, 0), (-1, 0), (0, 1), (0, -1)] + ([(1, 1), (1, -1), (-1, 1), (-1, -1)] if diag else [])
    while q:
        c = q.popleft()
        if c == t: return dist[c]
        for dx, dy in dirs:
            n = (c[0] + dx, c[1] + dy)
            if 0 <= n[0] < w and 0 <= n[1] < h and g[n[1]][n[0]] != '#' and n not in dist: dist[n] = dist[c] + 1; q.append(n)
    return -1
def fam_path(r):
    diag = r.random() < 0.35
    rules = ['- `shortest_path_length(grid: Array, start: Vector2i, goal: Vector2i) -> int` gets the map as rows of text (`grid[y][x]`; `#` is a wall, `.` is floor) and returns the fewest moves from `start` to `goal`.',
             '- A move goes one cell ' + ('in any of the 8 directions (diagonals too, even between two walls).' if diag else 'up, down, left or right (no diagonals).'),
             '- Return 0 when `start` is `goal`, and -1 when the goal can\'t be reached or either cell is a wall. Cells outside the map are walls.']
    def case(rr):
        w, h = rr.randint(5, 14), rr.randint(4, 10); g = grid(rr, w, h, rr.choice([0.15, 0.25, 0.35]))
        steps = []
        for _ in range(rr.randint(2, 4)):
            s, t = (rr.randrange(w), rr.randrange(h)), (rr.randrange(w), rr.randrange(h))
            steps.append(('eq', 'shortest_path_length', [g, ('V2i', *s), ('V2i', *t)], bfs(g, s, t, diag)))
        return steps
    stub = 'extends RefCounted\n\n\nfunc shortest_path_length(grid: Array, start: Vector2i, goal: Vector2i) -> int:\n\treturn -1\n'
    dirs = '[Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)' + (', Vector2i(1, 1), Vector2i(1, -1), Vector2i(-1, 1), Vector2i(-1, -1)]' if diag else ']')
    ref = f'''extends RefCounted
func _free(g: Array, c: Vector2i) -> bool:
	return c.y >= 0 and c.y < g.size() and c.x >= 0 and c.x < String(g[c.y]).length() and String(g[c.y])[c.x] != "#"
func shortest_path_length(grid: Array, start: Vector2i, goal: Vector2i) -> int:
	if not _free(grid, start) or not _free(grid, goal):
		return -1
	var dist := {{start: 0}}
	var q := [start]
	var i := 0
	while i < q.size():
		var c: Vector2i = q[i]
		i += 1
		if c == goal:
			return dist[c]
		for d in {dirs}:
			var n: Vector2i = c + d
			if _free(grid, n) and not dist.has(n):
				dist[n] = dist[c] + 1
				q.append(n)
	return -1
'''
    return 'a grid path finder', 'pathfinder.gd', rules, stub, case, [], ref

def fam_fsm(r):
    states = r.sample(['Idle', 'Walk', 'Run', 'Jump', 'Fall', 'Attack', 'Hurt', 'Dead', 'Crouch', 'Climb'], r.randint(4, 6))
    events = r.sample(['move', 'stop', 'jump', 'land', 'hit', 'attack', 'sprint', 'crouch', 'heal', 'die'], r.randint(4, 6))
    table = {}
    for s in states:
        for e in r.sample(events, r.randint(1, min(3, len(events)))):
            table[(s, e)] = r.choice([x for x in states if x != s])
    start = states[0]
    rules = [f'- It starts in state "{start}". `get_state() -> String` returns the state now.',
             '- `handle(event: String) -> String` changes the state as the table below says and returns the new state. An event the table has no row for, for the state it is in, changes nothing (it returns the same state).',
             '- `history() -> Array` lists every state it has been in, in order, starting with "' + start + '" (a state is added only when the state really changes).',
             '', '| State | Event | New state |', '|---|---|---|'] + [f'| {s} | {e} | {t} |' for (s, e), t in sorted(table.items())]
    def case(rr):
        st, hist, steps = start, [start], []
        for _ in range(rr.randint(6, 14)):
            e = rr.choice(events); n = table.get((st, e), st)
            if n != st: hist.append(n)
            st = n; steps.append(('eq', 'handle', [e], st))
        steps += [('eq', 'get_state', [], st), ('eq', 'history', [], hist)]
        return steps
    stub = 'extends RefCounted\n\n\nfunc get_state() -> String:\n\treturn ""\n\n\nfunc handle(event: String) -> String:\n\treturn ""\n\n\nfunc history() -> Array:\n\treturn []\n'
    ref = 'extends RefCounted\nvar _t := ' + lit({f'{s}|{e}': t for (s, e), t in table.items()}) + f'\nvar _s := "{start}"\nvar _h := ["{start}"]\nfunc get_state() -> String:\n\treturn _s\nfunc handle(event: String) -> String:\n\tvar n: String = _t.get(_s + "|" + event, _s)\n\tif n != _s:\n\t\t_h.append(n)\n\t_s = n\n\treturn _s\nfunc history() -> Array:\n\treturn _h.duplicate()\n'
    return 'a state machine for a character', 'state_machine.gd', rules, stub, case, [], ref

def fam_scores(r):
    keep = r.randint(3, 8)
    rules = ['- `add_score(player: String, points: int) -> void` records a score. Only each player\'s best score counts.',
             f'- `top(n: int) -> Array` returns up to `n` entries as text "Name:points", best first; equal points go A to Z by name. Only the best {keep} players are kept at all: a player who falls out of the best {keep} is forgotten (their best score too).',
             f'- `rank(player: String) -> int` is the player\'s place in that order (1 is first), or -1 if they are not in the best {keep}.']
    def case(rr):
        best, steps = {}, []
        def order(): return sorted(best.items(), key=lambda kv: (-kv[1], kv[0]))
        for _ in range(rr.randint(6, 16)):
            p, pts = rr.choice(NAMES[:rr.randint(5, 12)]), rr.randint(0, 50) * 10
            steps.append(('do', 'add_score', [p, pts]))
            if pts > best.get(p, -1): best[p] = pts
            best = dict(order()[:keep])
            if rr.random() < 0.3: q = rr.choice(NAMES[:10]); steps.append(('eq', 'rank', [q], next((i + 1 for i, (k, _) in enumerate(order()) if k == q), -1)))
        n = rr.randint(1, keep + 2); steps.append(('eq', 'top', [n], [f'{k}:{v}' for k, v in order()[:n]]))
        return steps
    stub = 'extends RefCounted\n\n\nfunc add_score(player: String, points: int) -> void:\n\tpass\n\n\nfunc top(n: int) -> Array:\n\treturn []\n\n\nfunc rank(player: String) -> int:\n\treturn -1\n'
    ref = f'''extends RefCounted
var _b := {{}}
func _order() -> Array:
	var a := _b.keys()
	a.sort_custom(func(x, y): return _b[x] > _b[y] or (_b[x] == _b[y] and x < y))
	return a
func add_score(player: String, points: int) -> void:
	if points > _b.get(player, -1):
		_b[player] = points
	var o := _order()
	for i in range({keep}, o.size()):
		_b.erase(o[i])
func top(n: int) -> Array:
	var out := []
	for k in _order().slice(0, n):
		out.append("%s:%d" % [k, _b[k]])
	return out
func rank(player: String) -> int:
	var i := _order().find(player)
	return i + 1 if i >= 0 else -1
'''
    return 'a high-score board', 'scoreboard.gd', rules, stub, case, [], ref

def fam_waves(r):
    base, grow, every, boss = r.randint(2, 8), r.randint(1, 4), r.randint(3, 6), r.randint(5, 20)
    cap = r.choice([None, r.randint(30, 80)])
    def n_of(w): x = base + grow * (w - 1) + (boss if w % every == 0 else 0); return min(x, cap) if cap else x
    rules = [f'- `enemies_in_wave(wave: int) -> int`: wave 1 has {base} enemies and each wave after it has {grow} more; every {every}th wave (wave {every}, {every * 2}, ...) also has {boss} extra for the boss' + (f'; no wave ever has more than {cap}.' if cap else '.'),
             '- `total_until(wave: int) -> int` is the enemies in waves 1 to `wave` together (0 for wave 0).',
             '- `first_wave_with(at_least: int) -> int` is the first wave with at least that many enemies, or -1 if no wave up to 1000 has that many.']
    def case(rr):
        steps = []
        for _ in range(rr.randint(3, 6)):
            w = rr.randint(1, 60); op = rr.choice(['n', 't', 'f'])
            if op == 'n': steps.append(('eq', 'enemies_in_wave', [w], n_of(w)))
            elif op == 't': steps.append(('eq', 'total_until', [w], sum(n_of(i) for i in range(1, w + 1))))
            else:
                k = rr.randint(base, n_of(60) + (10 if rr.random() < 0.2 else 0)); f = next((i for i in range(1, 1001) if n_of(i) >= k), -1); steps.append(('eq', 'first_wave_with', [k], f))
        return steps
    stub = 'extends RefCounted\n\n\nfunc enemies_in_wave(wave: int) -> int:\n\treturn 0\n\n\nfunc total_until(wave: int) -> int:\n\treturn 0\n\n\nfunc first_wave_with(at_least: int) -> int:\n\treturn -1\n'
    ref = f'''extends RefCounted
func enemies_in_wave(wave: int) -> int:
	var x := {base} + {grow} * (wave - 1) + ({boss} if wave % {every} == 0 else 0)
	return {"mini(x, " + str(cap) + ")" if cap else "x"}
func total_until(wave: int) -> int:
	var t := 0
	for i in range(1, wave + 1):
		t += enemies_in_wave(i)
	return t
func first_wave_with(at_least: int) -> int:
	for i in range(1, 1001):
		if enemies_in_wave(i) >= at_least:
			return i
	return -1
'''
    return 'a wave spawner', 'waves.gd', rules, stub, case, [], ref

def regions(g, ch, diag=False):
    h, w = len(g), len(g[0]); seen = set(); sizes = []
    for y in range(h):
        for x in range(w):
            if g[y][x] == ch and (x, y) not in seen:
                q, n = [(x, y)], 0; seen.add((x, y))
                while q:
                    cx, cy = q.pop(); n += 1
                    for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and g[ny][nx] == ch and (nx, ny) not in seen: seen.add((nx, ny)); q.append((nx, ny))
                sizes.append(n)
    return sizes
def fam_regions(r):
    tiles = r.sample(['W', 'G', 'S', 'F', 'R', 'M'], 3)
    rules = ['- The map comes as rows of text (`grid[y][x]`), one letter per tile. Two tiles are in the same region when they have the same letter and touch side by side (not corner to corner).',
             '- `region_size(grid: Array, cell: Vector2i) -> int` is how many tiles are in the region `cell` is in (0 if `cell` is off the map).',
             '- `count_regions(grid: Array, tile: String) -> int` is how many separate regions of that letter there are.',
             '- `largest_region(grid: Array, tile: String) -> int` is the size of the biggest region of that letter (0 if there is none).']
    def case(rr):
        w, h = rr.randint(4, 12), rr.randint(3, 9); g = [''.join(rr.choice(tiles) for _ in range(w)) for _ in range(h)]; steps = []
        for _ in range(rr.randint(2, 5)):
            op = rr.choice(['size', 'count', 'large'])
            if op == 'size':
                x, y = rr.randint(-1, w), rr.randint(0, h - 1)
                if 0 <= x < w:
                    ch = g[y][x]; seen = {(x, y)}; q = [(x, y)]
                    while q:
                        cx, cy = q.pop()
                        for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
                            nx, ny = cx + dx, cy + dy
                            if 0 <= nx < w and 0 <= ny < h and g[ny][nx] == ch and (nx, ny) not in seen: seen.add((nx, ny)); q.append((nx, ny))
                    v = len(seen)
                else: v = 0
                steps.append(('eq', 'region_size', [g, ('V2i', x, y)], v))
            else:
                t = rr.choice(tiles + ['X']); s = regions(g, t)
                steps.append(('eq', 'count_regions', [g, t], len(s)) if op == 'count' else ('eq', 'largest_region', [g, t], max(s) if s else 0))
        return steps
    stub = 'extends RefCounted\n\n\nfunc region_size(grid: Array, cell: Vector2i) -> int:\n\treturn 0\n\n\nfunc count_regions(grid: Array, tile: String) -> int:\n\treturn 0\n\n\nfunc largest_region(grid: Array, tile: String) -> int:\n\treturn 0\n'
    ref = '''extends RefCounted
func _at(g: Array, c: Vector2i) -> String:
	if c.y < 0 or c.y >= g.size() or c.x < 0 or c.x >= String(g[c.y]).length():
		return ""
	return String(g[c.y])[c.x]
func _fill(g: Array, c: Vector2i, seen: Dictionary) -> int:
	var ch := _at(g, c)
	var q := [c]
	seen[c] = true
	var n := 0
	while q.size() > 0:
		var p: Vector2i = q.pop_back()
		n += 1
		for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			var m: Vector2i = p + d
			if _at(g, m) == ch and not seen.has(m):
				seen[m] = true
				q.append(m)
	return n
func region_size(grid: Array, cell: Vector2i) -> int:
	if _at(grid, cell) == "":
		return 0
	return _fill(grid, cell, {})
func _sizes(g: Array, t: String) -> Array:
	var seen := {}
	var out := []
	for y in g.size():
		for x in String(g[y]).length():
			var c := Vector2i(x, y)
			if _at(g, c) == t and not seen.has(c):
				out.append(_fill(g, c, seen))
	return out
func count_regions(grid: Array, tile: String) -> int:
	return _sizes(grid, tile).size()
func largest_region(grid: Array, tile: String) -> int:
	var s := _sizes(grid, tile)
	return s.max() if s.size() > 0 else 0
'''
    return 'map regions', 'regions.gd', rules, stub, case, [], ref

def fam_quest(r):
    ids = r.sample(['find_key', 'open_gate', 'meet_elder', 'get_sword', 'cross_bridge', 'light_beacon', 'free_village', 'slay_wyrm', 'map_cave', 'brew_potion'], r.randint(5, 7))
    pre = {q: sorted(r.sample(ids[:i], r.randint(0, min(2, i)))) for i, q in enumerate(ids)}
    rules = ['- Quests and what must be done first:', ''] + [f'  - `{q}`: ' + (', '.join(f'`{p}`' for p in pre[q]) if pre[q] else 'nothing') for q in ids] + ['',
             '- `start(id: String) -> bool` starts a quest and returns true, only if it is not started yet and every quest it needs is done; otherwise false and nothing changes.',
             '- `complete(id: String) -> bool` finishes a started, unfinished quest and returns true; otherwise false.',
             '- `is_done(id: String) -> bool` says if it is finished.',
             '- `available() -> Array` is every quest that could be started now (not started, everything it needs done), sorted A to Z.']
    def case(rr):
        st, done, steps = set(), set(), []
        for _ in range(rr.randint(8, 18)):
            q = rr.choice(ids); op = rr.choice(['start', 'start', 'complete', 'complete', 'done', 'avail'])
            if op == 'start': ok = q not in st and all(p in done for p in pre[q]); st |= {q} if ok else set(); steps.append(('eq', 'start', [q], ok))
            elif op == 'complete': ok = q in st and q not in done; done |= {q} if ok else set(); steps.append(('eq', 'complete', [q], ok))
            elif op == 'done': steps.append(('eq', 'is_done', [q], q in done))
            else: steps.append(('eq', 'available', [], sorted(x for x in ids if x not in st and all(p in done for p in pre[x]))))
        return steps
    stub = 'extends RefCounted\n\n\nfunc start(id: String) -> bool:\n\treturn false\n\n\nfunc complete(id: String) -> bool:\n\treturn false\n\n\nfunc is_done(id: String) -> bool:\n\treturn false\n\n\nfunc available() -> Array:\n\treturn []\n'
    ref = 'extends RefCounted\nvar _pre := ' + lit(pre) + '''
var _st := {}
var _dn := {}
func _ok(q: String) -> bool:
	if not _pre.has(q) or _st.has(q):
		return false
	for p in _pre[q]:
		if not _dn.has(p):
			return false
	return true
func start(id: String) -> bool:
	if not _ok(id):
		return false
	_st[id] = true
	return true
func complete(id: String) -> bool:
	if not _st.has(id) or _dn.has(id):
		return false
	_dn[id] = true
	return true
func is_done(id: String) -> bool:
	return _dn.has(id)
func available() -> Array:
	var a := []
	for q in _pre:
		if _ok(q):
			a.append(q)
	a.sort()
	return a
'''
    return 'quest steps', 'quests.gd', rules, stub, case, [], ref

def fam_timefmt(r):
    style = r.choice(['m:ss', 'mm:ss', 'h:mm:ss'])
    def fmt(s):
        h, m, x = s // 3600, (s % 3600) // 60, s % 60
        if style == 'h:mm:ss' and h: return f'{h}:{m:02d}:{x:02d}'
        tm = s // 60
        return f'{tm:02d}:{x:02d}' if style == 'mm:ss' else f'{tm}:{x:02d}'
    lead = r.choice(['Time ', 'Left ', '', ''])
    rules = [f'- `format_time(seconds: int) -> String` returns the time as ' + {'m:ss': 'minutes, a colon and two-digit seconds ("0:05", "12:30", "75:00"; minutes are never cut down to hours)', 'mm:ss': 'two-digit minutes (or more when needed), a colon and two-digit seconds ("00:05", "12:30", "75:00")', 'h:mm:ss': 'minutes and two-digit seconds ("0:05", "59:59"), and from one hour up as hours:two-digit minutes:two-digit seconds ("1:00:00", "2:05:09")'}[style] + '. Negative seconds count as 0.',
             f'- `label_text(seconds: int) -> String` is `"{lead}"` followed by `format_time(seconds)`.' if lead else '- `label_text(seconds: int) -> String` is the same text as `format_time(seconds)`.']
    def case(rr):
        steps = []
        for _ in range(rr.randint(3, 6)):
            s = rr.choice([rr.randint(0, 59), rr.randint(60, 3599), rr.randint(3600, 20000), rr.randint(-30, -1)])
            steps.append(('eq', rr.choice(['format_time', 'label_text']), [s], None))
            st = steps[-1]; v = fmt(max(0, s)); steps[-1] = ('eq', st[1], st[2], v if st[1] == 'format_time' else lead + v)
        return steps
    stub = 'extends RefCounted\n\n\nfunc format_time(seconds: int) -> String:\n\treturn ""\n\n\nfunc label_text(seconds: int) -> String:\n\treturn ""\n'
    body = {'m:ss': 'return "%d:%02d" % [s / 60, s % 60]', 'mm:ss': 'return "%02d:%02d" % [s / 60, s % 60]', 'h:mm:ss': 'if s >= 3600:\n\t\treturn "%d:%02d:%02d" % [s / 3600, (s % 3600) / 60, s % 60]\n\treturn "%d:%02d" % [s / 60, s % 60]'}[style]
    ref = f'extends RefCounted\nfunc format_time(seconds: int) -> String:\n\tvar s := maxi(0, seconds)\n\t{body}\nfunc label_text(seconds: int) -> String:\n\treturn {json.dumps(lead)} + format_time(seconds)\n'
    return 'a time label', 'time_format.gd', rules, stub, case, [], ref

FAMS = [fam_inventory, fam_health, fam_cooldown, fam_path, fam_fsm, fam_scores, fam_waves, fam_regions, fam_quest, fam_timefmt]
TEXTS = [
    "My Godot game {name} ({dir}) needs {what}. The README says exactly how {script} must work. Write it in GDScript, and check it with `godot --headless --script res://test/run.gd` before you say it's done.",
    "Can you write {script} for my Godot 4 project in {dir}? It's {what}; the rules are in README.md. Run the test script headless to make sure it passes.",
    "In {dir} I've started a Godot {game} game. Please fill in {script} ({what}) so it follows README.md, then run test/run.gd headless with Godot to check it.",
    "I'm learning GDScript. Implement {what} in {script} in my project {name} ({dir}), following the README, and run the tests.",
]

def make_job(i, seed):
    r = random.Random(f'{seed}|{i}')
    fam = FAMS[i % len(FAMS)]
    what, script, rules, stub, case, setup, ref = fam(r)
    cases = []
    for k in range(VISIBLE + HIDDEN):
        cases.append(case(random.Random(f'{seed}|{i}|case|{k}')))
    game = r.choice(GAMES); name = f'{game}-{script[:-3].replace("_", "-")}-{i}'; d = f'C:\\Users\\you\\Projects\\{name}'
    readme = f'# {name}\n\nA Godot 4 project. `{script}` is {what} (`extends RefCounted`; the game makes one with `preload("res://{script}").new()`).\n\n## What {script} must do\n\n' + '\n'.join(rules) + f'\n\n## Checking it\n\n`godot --headless --script res://test/run.gd` runs the checks (add `-- 2` for only case 2). Leave the test script as it is.\n'
    pg = f'; Engine configuration file.\nconfig_version=5\n\n[application]\n\nconfig/name="{name}"\n'
    vis, hid = run_gd(script, cases[:VISIBLE], setup), run_gd(script, cases, setup)
    files = [{'path': '.gitignore', 'content': '.godot/\n'}, {'path': 'README.md', 'content': readme}, {'path': 'project.godot', 'content': pg}, {'path': script, 'content': stub}, {'path': 'test/run.gd', 'content': vis}]
    text = TEXTS[r.randrange(len(TEXTS))].format(name=name, dir=d, what=what, script=script, game=game)
    job = {'id': f'gdapi-{fam.__name__[4:]}-{i}', 'job': 'repo', 'type': 'code', 'lang': 'godot', 'key': f'gdapi-{fam.__name__[4:]}', 'text': text,
           'repo': {'name': name, 'dir': d, 'files': files, 'checks': [['godot', '--script', 'res://test/run.gd']], 'overlay': [{'path': 'test/run.gd', 'content': hid}], 'mutants': []},
           'source': {'maker': 'make-gdapi-jobs.py', 'seed': seed, 'family': fam.__name__[4:], 'script': script}}
    return job, ref

def godot_run(files):
    d = tempfile.mkdtemp(prefix='gdapi-')
    try:
        for f in files:
            p = os.path.join(d, *f['path'].split('/')); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(f['content'])
        try: r = subprocess.run([GODOT, '--headless', '--path', d, '--script', 'res://test/run.gd'], capture_output=True, text=True, timeout=300)
        except subprocess.TimeoutExpired: return None, 'took too long'
        return r.returncode, r.stdout + r.stderr
    finally: shutil.rmtree(d, ignore_errors=True)

def sound(job, ref):
    spec = job['repo']; script = job['source']['script']
    full = [f for f in spec['files'] if f['path'] != 'test/run.gd'] + spec['overlay']
    c1, o1 = godot_run(full)
    c2, o2 = godot_run([f for f in full if f['path'] != script] + [{'path': script, 'content': ref}])
    c3, o3 = godot_run([f for f in spec['files'] if f['path'] != script] + [{'path': script, 'content': ref}])
    why = []
    if c1 == 0: why.append('the stub passes the hidden test')
    if c2 != 0: why.append('the reference fails the hidden test: ' + ' | '.join(l for l in o2.splitlines() if 'FAIL' in l or 'ERROR' in l)[:400])
    if c3 != 0: why.append('the reference fails the visible test')
    return why

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--out', required=True); ap.add_argument('--n', type=int, default=1200); ap.add_argument('--seed', type=int, default=11)
    ap.add_argument('--refs', help='dry runs only: write each ask with its plain reference script (never in a kit job list, never shown to a brain)')
    ap.add_argument('--check', action='store_true'); ap.add_argument('--check-n', type=int, default=0, help='check only this many (0 = every job)')
    a = ap.parse_args()
    built = [make_job(i, a.seed) for i in range(a.n)]
    if a.check:
        todo = built if not a.check_n else built[:a.check_n]
        # Dec 3 (gather6 EMFILE in make-code-jobs.py): raise the soft handle limit to the hard one, cap threads at 64 and at
        # what the limit allows (each Godot check holds ~7 handles)
        try:
            import resource
            soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
            if hard == resource.RLIM_INFINITY or hard > soft: resource.setrlimit(resource.RLIMIT_NOFILE, (hard if hard != resource.RLIM_INFINITY else max(soft, 65536), hard)); soft = resource.getrlimit(resource.RLIMIT_NOFILE)[0]
        except Exception: soft = 1024
        with ThreadPoolExecutor(max(2, min((os.cpu_count() or 2) - 1, 64, (soft - 64) // 16))) as ex: res = list(ex.map(lambda jr: sound(*jr), todo))
        bad = [(j['id'], w) for (j, _), w in zip(todo, res) if w]
        for jid, w in bad[:20]: print(f'gdapi jobs: NOT SOUND {jid}: {"; ".join(w)}')
        if bad: sys.exit(f'gdapi jobs: {len(bad)} of {len(todo)} jobs are not sound')
        print(f'gdapi jobs: every one of {len(todo)} checked jobs is sound (stub fails the hidden test, a plain right script passes both tests)')
    with open(a.out, 'w') as f:
        for j, _ in built: f.write(json.dumps(j) + '\n')
    if a.refs:
        with open(a.refs, 'w') as f:
            for j, ref in built: f.write(json.dumps({'text': j['text'], 'path': j['source']['script'], 'content': ref}) + '\n')
    fams = {}
    for j, _ in built: fams[j['source']['family']] = fams.get(j['source']['family'], 0) + 1
    print(f'gdapi jobs: {len(built)} written to {a.out} ({", ".join(f"{k} {v}" for k, v in fams.items())})')
