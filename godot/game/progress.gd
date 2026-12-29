class_name Progress
## What the player has done so far, kept in user://progress.json.
static var PATH := ("user://test-" if OS.has_environment("FPV_TEST") else "user://") + "progress.json" # tests keep off the player's own
var side := ""
var last := ""
var missions := {} # id -> {done, tries, score, time (-1 for none), medals}
var gaps := {} # map -> names flown
var tricks := {} # map -> {run, combo}
static var groups: Array = []
static var all: Array = []

static func clock(s: float) -> String: var n := int(maxf(0.0, s)); return "%d:%02d" % [n / 60, n % 60]
static func lap(s: float) -> String: return "%d:%04.1f" % [int(s / 60), floorf(fmod(s, 60) * 10) / 10]
static func war(m: Dictionary) -> bool: return side_of(m) == "war"
static func side_of(m: Dictionary) -> String:
	for g: Dictionary in groups:
		if g.id == m.group: return g.side
	return "war"
static func _n(d: Dictionary, k: String) -> int: var v: Variant = d.get(k); return int(v) if v else 0
static func stock(m: Dictionary) -> int: return _n(m.drones, "strike") + _n(m.drones, "dropper") + _n(m.drones, "reaper")
static func practice(m: Dictionary) -> bool: return bool(m.get("practice", false))
## What a flight o won of one medal. o: win, score, time, used, lost, left, homes, early, burst, fell
static func won(m: Dictionary, medal: Dictionary, o: Dictionary) -> bool:
	var win: bool = o.win
	match medal.id:
		"done": return win
		"bronze", "silver", "gold": return win and o.time <= floorf(m.par * {"bronze": 1.6, "silver": 1.25, "gold": 1.0}[medal.id] + 0.5)
		"burst": return o.get("burst", 0) >= m.free.burst
		"fell": return o.get("fell", 0) >= m.free.fell
		"time": return win and o.time <= m.par
		"safe": return win and not o.get("lost", 0)
		"homes": return win and o.get("homes", 0) <= m.homes.spare
		"spare": return win and o.get("left", 0) >= maxi(1, stock(m) / 3)
	return false

static func _num(x: Variant, or_ := 0.0) -> float: return float(x) if (x is float or x is int) and is_finite(x) and x >= 0 else or_
static func _words(x: Variant) -> Array:
	var o := []
	if x is Array:
		for q: Variant in x:
			if q is String and not o.has(q): o.append(q)
	return o
static func _obj(x: Variant) -> Dictionary: return x if x is Dictionary else {}
## Reads whatever was stored, keeping the parts that make sense. Takes what the browser game saves too.
static func parse(raw: String) -> Progress:
	var p := Progress.new(); var j := JSON.new(); var d := _obj(j.data) if j.parse(raw) == OK else {}
	if d.get("v") != 1: return p
	if d.get("side") is String and d.side in ["war", "fly"]: p.side = d.side
	if d.get("last") is String: p.last = d.last
	for id: String in _obj(d.get("missions")): var q := _obj(d.missions[id]); p.missions[id] = {"done": int(_num(q.get("done"))), "tries": int(_num(q.get("tries"))), "score": int(_num(q.get("score"))), "time": _num(q.get("time"), -1.0), "medals": _words(q.get("medals"))}
	for m: String in _obj(d.get("gaps")): p.gaps[m] = _words(d.gaps[m])
	for m: String in _obj(d.get("tricks")): var q := _obj(d.tricks[m]); p.tricks[m] = {"run": int(_num(q.get("run"))), "combo": int(_num(q.get("combo")))}
	return p
func dump() -> String:
	var ms := {}
	for id: String in missions: var q: Dictionary = missions[id].duplicate(); q.time = q.time if q.time >= 0 else null; ms[id] = q
	return JSON.stringify({"v": 1, "side": side if side else null, "last": last if last else null, "missions": ms, "gaps": gaps, "tricks": tricks}, "", false, true)
static func load_() -> Progress: return parse(FileAccess.get_file_as_string(PATH)) if FileAccess.file_exists(PATH) else Progress.new()
static func exists() -> bool: return FileAccess.file_exists(PATH)
## Written beside the old one first, so a power cut cannot lose both
func save() -> void:
	var f := FileAccess.open(PATH + ".new", FileAccess.WRITE)
	if f == null: push_warning("Progress could not be saved"); return
	f.store_string(dump()); f.close(); DirAccess.rename_absolute(PATH + ".new", PATH)

func saved(id: String) -> Dictionary: return missions.get(id, {"done": 0, "tries": 0, "score": 0, "time": -1.0, "medals": []})
func done(id: String) -> bool: return saved(id).done > 0
## Adds a finished flight, and says what was new about it
func record(m: Dictionary, o: Dictionary) -> Dictionary:
	var before := saved(m.id); var list := []; var had: Array = before.medals.duplicate()
	for x: Dictionary in m.get("medals", []):
		var got := won(m, x, o); var fresh: bool = got and not before.medals.has(x.id); list.append({"medal": x, "got": got, "fresh": fresh})
		if fresh: had.append(x.id)
	var best_score: bool = o.win and o.score > before.score; var best_time: bool = o.win and not o.get("early", false) and (before.time < 0 or o.time < before.time)
	missions[m.id] = {"done": before.done + (1 if o.win else 0), "tries": before.tries + 1, "score": int(floorf(o.score + 0.5)) if best_score else before.score, "time": o.time if best_time else before.time, "medals": had}
	return {"medals": list, "before": before, "best_score": best_score, "best_time": best_time, "first": o.win and not before.done}
func found_gap(map: String, name: String) -> bool:
	if not gaps.has(map): gaps[map] = []
	if gaps[map].has(name): return false
	gaps[map].append(name); return true
func freestyle(map: String, run: float, combo: float) -> bool:
	var b: Dictionary = tricks.get_or_add(map, {"run": 0, "combo": 0}); var up: bool = run > b.run or combo > b.combo; b.run = maxi(b.run, int(floorf(run + 0.5))); b.combo = maxi(b.combo, int(floorf(combo + 0.5))); return up
func total(list: Array) -> Dictionary:
	var t := {"done": 0, "of": 0, "medals": 0, "medals_of": 0}
	for m: Dictionary in list:
		var s := saved(m.id); var ms: Array = m.get("medals", [])
		if not practice(m): t.of += 1; t.done += 1 if s.done else 0
		t.medals += ms.filter(func(x: Dictionary) -> bool: return s.medals.has(x.id)).size(); t.medals_of += ms.size()
	return t
static func in_group(id: String) -> Array: return all.filter(func(m: Dictionary) -> bool: return m.group == id)
## One side's groups: campaign chapters first, then the other shelves
static func shelves(s: String) -> Array: var g := groups.filter(func(x: Dictionary) -> bool: return x.side == s); return g.filter(func(x: Dictionary) -> bool: return x.get("chapter", false)) + g.filter(func(x: Dictionary) -> bool: return not x.get("chapter", false))
static func ordered(s: String) -> Array:
	var o := []
	for g: Dictionary in shelves(s): o.append_array(in_group(g.id))
	return o
## The first unfinished one after `from`, going round once. Empty if all are done.
func next(s: String, from := "") -> Dictionary:
	var l := ordered(s).filter(func(m: Dictionary) -> bool: return not practice(m)); var i := -1
	for j in l.size():
		if l[j].id == from: i = j
	for m: Dictionary in l.slice(i + 1) + l.slice(0, i + 1):
		if not done(m.id) and m.id != from: return m
	return {}
## How far the campaign has come: 1 for each finished chapter, and a share for one under way
func level() -> float:
	var n := 0.0
	for g: Dictionary in groups:
		if not g.get("chapter", false): continue
		var l := in_group(g.id).filter(func(m: Dictionary) -> bool: return not practice(m)); n += float(l.filter(func(m: Dictionary) -> bool: return done(m.id)).size()) / l.size() if l.size() else 0.0
	return n
