extends SceneTree
## What a player wins is kept, and settings stay out of it: Godot --headless --path godot -s test/saves.gd
var bad := 0
func check(what: String, a: Variant, b: Variant) -> void:
	if JSON.parse_string(JSON.stringify(a)) == JSON.parse_string(JSON.stringify(b)): return # whole numbers come back as floats
	bad += 1; print("%s\n   got  %s\n   want %s" % [what, str(a).left(300), str(b).left(300)])
func put(f: String, t: String) -> void: var o := FileAccess.open("user://" + f, FileAccess.WRITE); o.store_string(t); o.close()
func clear() -> void:
	for f in DirAccess.get_files_at("user://"): DirAccess.remove_absolute("user://" + f)
func _init() -> void: go.call_deferred()
func go() -> void:
	# never the player's own folder
	ProjectSettings.set_setting("application/config/name", "FPV Strike checks"); DirAccess.make_dir_recursive_absolute(OS.get_user_data_dir())
	if not OS.get_user_data_dir().contains("FPV Strike checks") or Saves.testing: print("1 differ: this would touch the player's own saves"); quit(); return
	var fly: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json")); Progress.groups = Director.book.groups + fly.groups; Progress.all = Director.book.missions + fly.missions
	clear(); check("a new player", await Saves.load_(), {})

	# a flight, with settings beside it
	put("settings.json", '{"fov":101.0}'); var p := Progress.new(); var runs := {"race-paddock": {"ghost": "AbC+/=", "splits": [0.0, 7.25, 61.2], "t": 61.2}}
	p.side = "war"; p.last = "convoy"; p.found_gap("town", "Under the bridge"); p.freestyle("town", 4200, 900); p.record(by("convoy"), {"win": true, "score": 2350, "time": 212.4, "used": 3, "lost": 0, "left": 3, "homes": 0}); Saves.keep(p, runs)
	var kept: Dictionary = await Saves.load_(); check("kept", Progress.of(kept.progress).data(), p.data()); check("runs kept", kept.runs, runs); check("only these two", kept.keys(), ["progress", "runs"]); check("settings", Prefs.load_().fov, 101.0)

	# another one after starting again
	p = Progress.of(kept.progress); check("a first win", p.record(by("escort"), {"win": true, "score": 1200, "time": 200.0, "used": 3, "lost": 0, "left": 3, "homes": 0}).first, true); Saves.keep(p, kept.runs)
	kept = await Saves.load_(); check("both", Progress.of(kept.progress).data(), p.data()); check("its name", p.title().begins_with("2 missions, "), true)
	clear(); print("ALL MATCH" if bad == 0 else "%d differ" % bad); quit()
func by(id: String) -> Dictionary: return Progress.all.filter(func(m: Dictionary) -> bool: return m.id == id)[0]
