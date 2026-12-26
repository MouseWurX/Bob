# Runs solution.gd's solve() on the cases in test/examples/ (NN.in -> NN.out) and checks what it returns.
#   godot --headless --script res://test/run.gd            every case
#   godot --headless --script res://test/run.gd -- 3       only case 3
# Output is compared line by line, ignoring spaces at line ends and blank lines at the end. A case whose solve() takes
# longer than 20 seconds counts as a fail (the owner set 20 s on Nov 30). Each line shows how long the case took.
extends SceneTree

func _norm(t: String) -> String:
	var lines := t.replace("\r\n", "\n").split("\n")
	var out := PackedStringArray()
	for l in lines:
		out.append(l.strip_edges(false, true))
	var s := "\n".join(out)
	while s.ends_with("\n"):
		s = s.substr(0, s.length() - 1)
	return s

func _init() -> void:
	var dir := "res://test/examples"
	var names := PackedStringArray()
	for f in DirAccess.get_files_at(dir):
		if f.ends_with(".in"):
			names.append(f)
	names.sort()
	var only := -1
	var ua := OS.get_cmdline_user_args()
	if ua.size() > 0 and ua[ua.size() - 1].is_valid_int():
		only = int(ua[ua.size() - 1])
	var script = load("res://solution.gd")
	if script == null or not script.can_instantiate():
		print("FAIL solution.gd did not load (see the error above)")
		quit(1)
		return
	var sol = script.new()
	var fails := 0
	var ran := 0
	for i in names.size():
		if only > 0 and i + 1 != only:
			continue
		ran += 1
		var n: String = names[i]
		var input := FileAccess.get_file_as_string(dir + "/" + n)
		var want := FileAccess.get_file_as_string(dir + "/" + n.replace(".in", ".out"))
		var t0 := Time.get_ticks_msec()
		var got = sol.solve(input)
		var ms := Time.get_ticks_msec() - t0
		if typeof(got) != TYPE_STRING:
			fails += 1
			print("FAIL case %d (%d ms): solve() must return a String" % [i + 1, ms])
		elif ms > 20000:
			fails += 1
			print("FAIL case %d (%d ms): took longer than 20 s" % [i + 1, ms])
		elif _norm(got) == _norm(want):
			print("PASS case %d (%d ms)" % [i + 1, ms])
		else:
			fails += 1
			print("FAIL case %d (%d ms): expected %s, got %s" % [i + 1, ms, JSON.stringify(_norm(want).left(200)), JSON.stringify(_norm(got).left(200))])
	print("%d passed, %d failed" % [ran - fails, fails])
	quit(1 if fails > 0 or ran == 0 else 0)
