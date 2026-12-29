class_name Probe
extends Node
## Lets a test in a browser drive the game: only there when the address ends in ?test. window.fpvDo(what, details) asks for something; window.fpvNow says ten times a second how things stand.
var f: Flight
var told := 0.0
var _do: JavaScriptObject # kept, or the browser loses it
var _tower: Variant = null
static func wanted() -> bool: return Store.web() and bool(JavaScriptBridge.eval("new URLSearchParams(location.search).has('test')"))
func _init(game: Flight) -> void: f = game; name = "Probe"
func _ready() -> void:
	process_mode = PROCESS_MODE_ALWAYS; _do = JavaScriptBridge.create_callback(func(a: Array) -> void: _order(a[0], JSON.parse_string(a[1]))); JavaScriptBridge.get_interface("window").fpvDo = _do
func _order(what: String, q: Dictionary) -> void:
	match what:
		"start": f.menu.fresh = false; f.menu.start(f.find(q.id), q.get("sky", ""))
		"menu": f.menu.leave()
		"set": f.apply(q)
		"watch": # the camera beside one man or vehicle
			if f.war: var L: Array = f.war.g.squad if q.who == "squad" else f.war.g.units; f.war.look = null if q.get("i", -1) < 0 or q.i >= L.size() else q.merged({"at": func() -> Vector3: return WarSide.v(L[int(q.i)].pos) + Vector3.UP * (1.1 if q.who == "squad" else 1.4)}, true)
		"fell": # a heavy bomb at the foot of a tall building with nobody near, the same one every time
			if f.war and f.w.city: _bomb(int(q.i))
			elif f.war and f.w.destruction: _house(int(q.i))
func _process(dt: float) -> void:
	told -= dt
	if told > 0: return
	told = 0.1; var a: Object = f.snd; var o := {"up": (f.world_key != "" or f.still != null) and f.menu.screen != "load", "phase": "war" if f.war else f.phase, "screen": f.menu.screen, "busy": f.busy, "fps": f.fps, "scale": f.scale, "spent": f.spent, "draws": Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME), "ms": Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0, "sound": a != null, "loud": AudioServer.get_bus_peak_volume_left_db(0, 0), "memory": Performance.get_monitor(Performance.MEMORY_STATIC) / 1048576.0, "watching": f.replays.on, "best": f.replays.best.list.size(), "radio": f.c.id, "source": f.c.source, "sticks": [f.c.roll, f.c.pitch, f.c.yaw, f.c.throttle], "done": f.menu.P.missions.size(), "fov": f.settings.fov, "saving": f.menu.saving, "voices": SoundBank.voice_set != null}
	if f.post and not f.busy: var p := f.post.cam.global_position; o.agl = p.y - f.w.height(p.x, p.z)
	if f.d and not f.war: o.armed = f.d.armed
	if f.war: var g: Battle = f.war.g; o.war = {"phase": g.phase, "score": g.score, "video": g.video, "kills": g.kills, "time": g.time, "reviewText": g.review_text, "line": g.director.line if g.director else "", "armed": g.drone.armed if g.drone else false, "units": g.units.size()}
	JavaScriptBridge.get_interface("window").fpvNow = JSON.stringify(o)
func _bomb(i: int) -> void:
	var b: Battle = f.war.g
	if i <= 0 and i > -2 or _tower == null:
		var all: Array = f.w.city.tall.filter(func(s: Variant) -> bool: return s.vols[0].n >= 10 and not b.units.any(func(u: Variant) -> bool: return Vector2(u.pos[0] - s.x, u.pos[2] - s.z).length() < s.r + 70)); all.sort_custom(func(x: Variant, y: Variant) -> bool: return x.id < y.id); _tower = all[0]
	var v: Variant = _tower.vols[0]; var c: Variant = v.shape.cell(posmod(i * 3, v.shape.bays), 1)
	if i < 0: b.reaper.aim = PackedFloat64Array([_tower.x, 6.0, _tower.z]); b.reaper.lock = null; b.reaper.still = -9.0; f.war.look = null; return # only aim there, at no vehicle
	f.war.look = {"at": Vector3(_tower.x, 30, _tower.z), "dist": 150.0, "height": 45.0, "angle": 3.6, "fov": 55.0}; b.blast(PackedFloat64Array([c.x - c.nx * 1.5, c.y, c.z - c.nz * 1.5]), 28, 30)
## The same for a house in the country
func _house(i: int) -> void:
	var L: Array = f.w.destruction.sites; var h: Destruction.Site = L[0]
	for x: Destruction.Site in L:
		if x.parts.size() > h.parts.size(): h = x
	var y: float = f.w.ground(h.at[0], h.at[2]); f.war.look = {"at": Vector3(h.at[0], y + 2.5, h.at[2]), "dist": h.r + 14.0, "height": 6.0, "angle": 0.7, "fov": 55.0}
	if i > 0: var a := 0.7 + (i - 1) * 0.9; f.war.g.blast(PackedFloat64Array([h.at[0] + sin(a) * h.r * 0.45, y + 1.5, h.at[2] + cos(a) * h.r * 0.45]), 6, 8)
