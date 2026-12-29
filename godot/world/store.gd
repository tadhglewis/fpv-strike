class_name Store
## Map files. On the web each one is downloaded when a map needs it and kept until the map is up; elsewhere they are read from disk.
static var got := {}
static var lists := {}
## Where the files are on the web, next to the page
static var base := "baked/"

static func web() -> bool: return OS.has_feature("web")
## Where they are on disk: in the project while it is worked on, beside the program once it is an app of its own
static var _home := ""
static func home() -> String:
	if _home == "": var at := OS.get_executable_path().get_base_dir(); _home = "res://baked/" if OS.has_feature("editor") else at + ("/../Resources/maps/" if OS.get_name() == "macOS" else "/maps/")
	return _home
static func read(path: String) -> PackedByteArray:
	if got.has(path): return got[path]
	var b := FileAccess.get_file_as_bytes(home() + path)
	if b.is_empty(): push_error("Missing map file %s (%s)" % [home() + path, error_string(FileAccess.get_open_error())])
	return b
static func has(path: String) -> bool: return got.has(path) or _asked.has(path) or _open.has(path) or (not web() and FileAccess.file_exists(home() + path))
## One of Godot's own files. It reads those from a disk only, so in the browser they go to the one the page has in memory and off it again.
static func res(path: String) -> Resource:
	if _open.has(path): return _open[path]
	_begin(path); var at := _place(path); var r := ResourceLoader.load_threaded_get(at); _line.erase(path); _asked.erase(path)
	if web(): DirAccess.remove_absolute(at)
	if r == null: push_error("Missing map file " + at)
	_open[path] = r; return r
## A picture, handed over for good: its room is free for the next one
static func image(id: String) -> Image:
	var path := "tex/%s.res" % id; var i: Image = res(path); _open.erase(path)
	if _room.has(path): _held -= _room[path]; _room.erase(path)
	_more(); return i
## Reads one on another thread while the game goes on
static func settle(host: Node, path: String) -> void:
	_begin(path)
	while ResourceLoader.load_threaded_get_status(_place(path)) == ResourceLoader.THREAD_LOAD_IN_PROGRESS: await host.get_tree().process_frame
## One that is kept for good by whoever asked
static func keep(path: String) -> Resource: var r := res(path); _open.erase(path); return r
static var _room := {} # pictures being read -> bytes
static var _open := {} # those already read, until the map is up: more than one part of it may want the same file
static var _asked := {}
static func _place(path: String) -> String: return "/tmp/" + path.replace("/", "_") if web() else home() + path
static func _begin(path: String) -> void:
	if _asked.has(path): return
	_asked[path] = true
	if web():
		if not got.has(path): push_error("Asked for before it was downloaded: " + path)
		var f := FileAccess.open(_place(path), FileAccess.WRITE); f.store_buffer(got[path]); f.close()
		if not path.begins_with("tex/"): got.erase(path) # a picture may be wanted twice, and only the other files are kept open
	ResourceLoader.load_threaded_request(_place(path))
## Files are read on other threads, a little ahead of whoever needs them. No more than ROOM bytes of pictures wait at once, because a browser never gets back memory it has lent.
const ROOM := 96 << 20
static var _line := [] # still to read, first needed first
static var _held := 0
static func _more() -> void:
	while _line.size() and _held < ROOM:
		var path: String = _line[0]
		if web() and not got.has(path): return # not here yet
		if path.begins_with("tex/"): var n: int = (got[path] as PackedByteArray).size() if web() else FileAccess.get_size(home() + path); _room[path] = n; _held += n
		_line.pop_front(); _begin(path)

## Next to the page, whatever the page is called
static func root() -> String: return String(JavaScriptBridge.eval("new URL('.', location.href).href")) + base
## Fetches what a map needs: its sky, and a course if one is flown. had: pictures already on the graphics card. progress is told 0 to 1. False if something could not be fetched.
static func fetch(host: Node, map: String, parts: Array, progress := Callable(), had := {}, war: Array = []) -> bool:
	var list := {}
	for q: Array in parts.map(func(x: String) -> Array: return [map, x]) + war.map(func(x: String) -> Array: return ["war", x]):
		var dir: String = q[0]; var part: String = q[1]
		if not lists.has(dir + part):
			var n := "%s/%s.list.json" % [dir, part]; var b: PackedByteArray = await one(host, n) if web() else read(n)
			if b.is_empty(): return not web()
			lists[dir + part] = JSON.parse_string(b.get_string_from_utf8())
		list.merge(lists[dir + part])
	var want := {}
	for f: String in list:
		if not got.has(f) and not _asked.has(f) and not _open.has(f) and not had.has(f.trim_prefix("tex/").trim_suffix(".res")): want[f] = int(list[f])
	_line = want.keys(); _more()
	return not web() or await grab(host, want, got, progress, _more)
const LANES := 24
## Downloads files (name -> size) several at once into `into`
static func grab(host: Node, want: Dictionary, into: Dictionary, progress := Callable(), landed := Callable()) -> bool:
	var todo := want.keys(); var all := 0.0; var state := {"done": 0.0, "live": 0, "lost": false, "at": {}}
	for n: int in want.values(): all += n
	var lane := func() -> void:
		state.live += 1
		while todo.size() and not state.lost:
			var n: String = todo.pop_front(); var b := await one(host, n, state.at)
			if b.is_empty(): state.lost = true
			else:
				into[n] = b; state.done += want[n]
				if landed.is_valid(): landed.call()
			state.at.erase(n)
		state.live -= 1
	for i in LANES: lane.call()
	while state.live > 0:
		var now: float = state.done
		for n: String in state.at: now += state.at[n]
		if progress.is_valid(): progress.call(clampf(now / maxf(1.0, all), 0.0, 1.0))
		await host.get_tree().process_frame
	return not state.lost
## One file, asked for up to five times. Empty if it cannot be had. at: how many bytes of it are here so far
static func one(host: Node, name: String, at := {}) -> PackedByteArray:
	var page := JavaScriptBridge.get_interface("fpvShell"); var url := root() + name
	for k in 5:
		var end := []; var done := JavaScriptBridge.create_callback(func(a: Array) -> void: end.append(a[0])); page.fetchFile(url, done)
		while end.is_empty(): await host.get_tree().process_frame; at[name] = int(page.arrived(url))
		if end[0] != null: return JavaScriptBridge.js_buffer_to_packed_byte_array(end[0])
		push_warning("%s could not be had, try %d" % [name, k + 1]); await host.get_tree().create_timer(0.3 * (1 << k)).timeout
	return PackedByteArray()
## Pictures stay on the graphics card, so their downloads can go once a map is up
static func forget() -> void:
	got.clear(); _line = []
	for path: String in _asked.keys(): if not path.begins_with("sound/"): res(path) # those are waited for by the sound bank
	_open = {}; _held = 0; _room = {}
