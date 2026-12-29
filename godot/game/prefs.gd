class_name Prefs
## The player's settings and best runs, kept in user://.
static var FILE := ("user://test-" if OS.has_environment("FPV_TEST") else "user://") + "settings.json"
static var RUNS := ("user://test-" if OS.has_environment("FPV_TEST") else "user://") + "runs.json"
static func defaults() -> Dictionary: return {"tune": Airframes.default_tune(), "tilt": {"strike": 25.0, "dropper": 12.0, "freestyle": 28.0}, "fov": 96.0, "feed": "digital", "quality": "medium", "volume": 0.6, "voice": 0.8, "subtitles": true, "markers": true, "dropAid": true, "infinite": false, "replays": true, "sharp": 1.5, "full": false, "vsync": true}
static func _file(p: String) -> Dictionary:
	if not FileAccess.file_exists(p): return {}
	var j := JSON.new(); return j.data if j.parse(FileAccess.get_file_as_string(p)) == OK and j.data is Dictionary else {}
## Takes from `s` only what has the kind of value it should
static func _mix(d: Dictionary, s: Dictionary) -> void:
	for k: String in d:
		if not s.has(k): continue
		var a: Variant = d[k]; var b: Variant = s[k]
		if a is Dictionary and b is Dictionary: _mix(a, b)
		elif a is Array and b is Array and a.size() == b.size() and b.all(func(x: Variant) -> bool: return x is float or x is int): d[k] = b.map(func(x: Variant) -> float: return float(x))
		elif (a is float or a is int) and (b is float or b is int): d[k] = float(b)
		elif typeof(a) == typeof(b): d[k] = b
static func load_() -> Dictionary: var d := defaults(); _mix(d, _file(FILE)); return d
static func _put(p: String, d: Dictionary) -> void:
	var f := FileAccess.open(p + ".new", FileAccess.WRITE)
	if f == null: push_warning("%s could not be saved" % p); return
	f.store_string(JSON.stringify(d)); f.close(); DirAccess.rename_absolute(p + ".new", p)
static func save(s: Dictionary) -> void: var d := defaults(); _mix(d, s); _put(FILE, d)
static func runs() -> Dictionary: return _file(RUNS)
static func save_runs(d: Dictionary) -> void: _put(RUNS, d)
