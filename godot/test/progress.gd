extends SceneTree
## Compares what is kept and won with the original: Godot --headless --path godot -s test/progress.gd
var bad := 0
func same(a: Variant, b: Variant) -> bool: return JSON.parse_string(JSON.stringify(a, "", true, true)) == JSON.parse_string(JSON.stringify(b, "", true, true)) if not ((a is float or a is int) and (b is float or b is int)) else absf(a - b) < 1e-9
func check(what: String, a: Variant, b: Variant) -> void:
	if same(a, b): return
	bad += 1
	if bad < 12: print("%s\n   got  %s\n   want %s" % [what, str(a).left(300), str(b).left(300)])
func _init() -> void:
	var g: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-progress.json")); var fly: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json"))
	Progress.groups = Director.book.groups + fly.groups; Progress.all = Director.book.missions + fly.missions; var by := {}; var then: Array = g.ids.map(func(q: Array) -> String: return q[0])
	Progress.all = Progress.all.filter(func(m: Dictionary) -> bool: return m.id in then) # missions added since the recording have no answers in it
	for m: Dictionary in Progress.all: by[m.id] = m
	check("missions", Progress.all.size(), g.ids.size())
	for q: Array in g.ids: check("medals " + q[0], by[q[0]].get("medals", []).map(func(x: Dictionary) -> Array: return [x.id, x.icon, x.text]), q[1])
	var p := Progress.new(); var i := 0
	for s: Dictionary in g.steps:
		var m: Dictionary = by[s.id]; var r := p.record(m, s.o); var n := "flight %d %s " % [i, s.id]; i += 1; check(n + "medals", r.medals.map(func(x: Dictionary) -> Array: return [x.medal.id, x.got, x.fresh]), s.got); check(n + "best", [r.best_score, r.best_time, r.first], s.best)
		check(n + "gap", p.found_gap(m.map, s.gap[0]) or not s.gap[1], true); check(n + "run", p.freestyle(m.map, s.run, s.combo), s.up); check(n + "next", p.next(Progress.side_of(m), m.id).get("id", ""), s.next); check(n + "first", p.next(Progress.side_of(m)).get("id", ""), s.first); check(n + "level", p.level(), s.level); check(n + "total", p.total(Progress.in_group(m.group)).values(), s.total)
	var again := Progress.of(Prefs.read(JSON.stringify(p.data(), "", true, true))); check("saved and read back", again.data(), p.data())
	for id: String in g.end.missions: var a := p.saved(id).duplicate(); a.time = a.time if a.time >= 0 else null; check("end " + id, a, g.end.missions[id])
	for q: Array in g.odd: var a := Progress.of(Prefs.read(q[0])).data(); check("odd " + str(q[0]).left(40), a, q[1])
	for q: Array in g.clocks: check("clock", [Progress.clock(q[0]), Progress.lap(q[0])], [q[1], q[2]])
	print("ALL MATCH: %d flights" % i if bad == 0 else "%d differ" % bad); quit()
