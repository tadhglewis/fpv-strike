extends SceneTree
## Players keep what they had before the site kept saves, and what they win after: Godot --headless --path godot -s test/saves.gd
var bad := 0
func check(what: String, a: Variant, b: Variant) -> void:
	if JSON.parse_string(JSON.stringify(a)) == JSON.parse_string(JSON.stringify(b)): return # whole numbers come back as floats
	bad += 1; print("%s\n   got  %s\n   want %s" % [what, str(a).left(300), str(b).left(300)])
func put(f: String, t: String) -> void: var o := FileAccess.open("user://" + f, FileAccess.WRITE); o.store_string(t); o.close()
func text(f: String) -> String: return FileAccess.get_file_as_string("user://" + f)
func clear() -> void:
	for f in DirAccess.get_files_at("user://"): DirAccess.remove_absolute("user://" + f)
func _init() -> void: go.call_deferred()
func go() -> void:
	# never the player's own folder
	ProjectSettings.set_setting("application/config/name", "FPV Strike checks"); DirAccess.make_dir_recursive_absolute(OS.get_user_data_dir())
	if not OS.get_user_data_dir().contains("FPV Strike checks") or Saves.testing: print("1 differ: this would touch the player's own saves"); quit(); return
	var fly: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json")); Progress.groups = Director.book.groups + fly.groups; Progress.all = Director.book.missions + fly.missions
	clear(); check("a new player", await Saves.load_(), {})

	# files as the game before this one wrote them
	var progress := '{"gaps":{"town":["Under the bridge"]},"last":"convoy","missions":{"convoy":{"done":2,"medals":["done","safe"],"score":2350,"time":212.4,"tries":3},"escort":{"done":0,"medals":[],"score":0,"time":null,"tries":1}},"side":"war","tricks":{"town":{"combo":900,"run":4200}},"v":1}'
	var runs := '{"race-paddock":{"ghost":"AbC+/=","splits":[0.0,7.25,61.2],"t":61.2}}'
	put("progress.json", progress); put("runs.json", runs); put("settings.json", '{"fov":101.0}'); put("radio.cfg", "[radio]\n\nsaved={}\n")
	var kept: Dictionary = await Saves.load_(); var p := Progress.of(kept.progress)
	check("old progress", kept.progress, JSON.parse_string(progress)); check("old runs", kept.runs, JSON.parse_string(runs)); check("its name", p.title(), "1 mission, %d medals" % by("convoy").medals.filter(func(m: Dictionary) -> bool: return m.id in ["done", "safe"]).size())

	# a flight later
	var r := p.record(by("escort"), {"win": true, "score": 1200, "time": 200.0, "used": 3, "lost": 0, "left": 3, "homes": 0}); check("a first win", r.first, true); kept.runs["race-town"] = {"t": 40.5}; Saves.keep(p, kept.runs)
	var then: Dictionary = await Saves.load_(); check("kept", Progress.of(then.progress).data(), p.data()); check("runs kept", then.runs, kept.runs); check("only these two", then.keys(), ["progress", "runs"])
	check("old files are left alone", [text("progress.json"), text("runs.json"), text("settings.json"), text("radio.cfg")], [progress, runs, '{"fov":101.0}', "[radio]\n\nsaved={}\n"]); check("settings", Prefs.load_().fov, 101.0)

	clear(); put("runs.json", runs); check("only runs", await Saves.load_(), {"progress": null, "runs": JSON.parse_string(runs)})
	clear(); put("progress.json", "{broken"); check("a broken file", (await Saves.load_()).progress, Progress.new().data())
	clear(); print("ALL MATCH" if bad == 0 else "%d differ" % bad); quit()
func by(id: String) -> Dictionary: return Progress.all.filter(func(m: Dictionary) -> bool: return m.id == id)[0]
