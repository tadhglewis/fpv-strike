class_name Prefs
## The player's settings, kept on this device in user://.
static var FILE := ("user://test-" if OS.has_environment("FPV_TEST") else "user://") + "settings.json"
static func defaults() -> Dictionary: return {"tune": Airframes.default_tune(), "tilt": {"strike": 25.0, "dropper": 12.0, "freestyle": 28.0}, "fov": 96.0, "feed": "digital", "quality": "medium", "volume": 0.6, "voice": 0.8, "subtitles": true, "markers": true, "dropAid": true, "infinite": false, "replays": true, "sharp": 1.5, "full": false, "vsync": true}
## What JSON says, or nothing if it is not JSON
static func read(raw: String) -> Dictionary: var j := JSON.new(); return j.data if raw and j.parse(raw) == OK and j.data is Dictionary else {}
## Takes from `s` only what has the kind of value it should
static func _mix(d: Dictionary, s: Dictionary) -> void:
	for k: String in d:
		if not s.has(k): continue
		var a: Variant = d[k]; var b: Variant = s[k]
		if a is Dictionary and b is Dictionary: _mix(a, b)
		elif a is Array and b is Array and a.size() == b.size() and b.all(func(x: Variant) -> bool: return x is float or x is int): d[k] = b.map(func(x: Variant) -> float: return float(x))
		elif (a is float or a is int) and (b is float or b is int): d[k] = float(b)
		elif typeof(a) == typeof(b): d[k] = b
static func load_() -> Dictionary: var d := defaults(); _mix(d, read(FileAccess.get_file_as_string(FILE) if FileAccess.file_exists(FILE) else "")); return d
## Written beside the old one first, so a power cut cannot lose both
static func save(s: Dictionary) -> void:
	var d := defaults(); _mix(d, s); var f := FileAccess.open(FILE + ".new", FileAccess.WRITE)
	if f == null: push_warning("Settings could not be saved"); return
	f.store_string(JSON.stringify(d)); f.close(); DirAccess.rename_absolute(FILE + ".new", FILE)
