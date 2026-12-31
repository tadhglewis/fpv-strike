class_name Flight
extends Node
## The game: picks up a mission, flies it, and says how it went. Menus, sticks and sound are the same in a browser and on the desktop, where `-- mission sky` on the command line goes straight to a flight.
const DT := 0.001
const EYE := {"strike": Vector3(0, 0.048, -0.066), "dropper": Vector3(0, -0.045, -0.31), "freestyle": Vector3(0, -0.018, -0.1)}
const QUALITY := {"low": [0.85, Viewport.MSAA_DISABLED, 2048, 11000], "medium": [1.1, Viewport.MSAA_2X, 3072, 22000], "high": [1.5, Viewport.MSAA_4X, 4096, 40000]}
const FEED := {"digital": 0.0, "analog": 1.0, "clean": 2.0}
## What the menus and the sound would like to know: (kind, details)
signal told(kind: String, what: Variant)
var war: WarSide # set while a war mission is on
var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json"))
var settings := {"tune": Airframes.default_tune(), "tilt": {"strike": 25.0, "dropper": 12.0, "freestyle": 28.0}, "fov": 96.0, "feed": "digital", "quality": "medium", "voice": 0.8, "subtitles": true, "markers": true}
var menu: Menu
var snd: Sounds
var remembered := [[], 0] # gaps found and the best run on this map, from the menu
var flights := 0 # begun so far, so that each is counted once
var mission := {}
var bests := {} # best run of each course: {t, splits, ghost}
var w: BakedMap
var post: Post
var world_key := ""
var c := Controls.new()
var d: Drone
var flying: Flying
var craft: Craft
var fx: ReplayStage.Fx
var replays := ReplayStage.new() # sees the best moments again; the game stands still meanwhile
var phase := "" # "", fly, over
var phase_t := 0.0
var score := 0
var tour: LookAround
var result_text := ""
var mode := "assist"
var mode_set := false
var view := "nose"
var clock := 0.0
var time := 0.0
var flight_t := 0.0
var air_t := 0.0
var video := 1.0
var link := 1.0
var acc := 0.0
var notes: Array = []
var trail := Vector3(0, 0, 1)
var back := Vector3(0, 0, 1)
var trailing := 0.0
var paused := false
var busy := false
var scale := 1.0
var _too_much := 9.0; var _again := 0 # a size that proved too slow, and when it may be tried again
const PLAIN := 1.1 # pixels drawn for each point of the screen that every machine should manage
## Pixels drawn for each point of the screen when nothing is held back
func _full() -> float: return minf(DisplayServer.screen_get_scale(), settings.get("sharp", QUALITY[settings.quality][0]))
var _slow := 0
## A little less sharp when the picture falls behind 60 a second, and it does not go back and forth between two sizes. A browser gives up what is above PLAIN for that. Below it only goes when really slow twice in a row, and it comes back as soon as it can
func _sharper(ms: float) -> float:
	var now := Time.get_ticks_msec(); var plain := minf(1.0, PLAIN / _full()) if Store.web() else 0.8
	if Store.web() and scale < plain + 0.01 and (ms > 30 or scale < plain - 0.01):
		var to := maxf(plain * 0.8, scale - 0.1) if ms > 30 else minf(plain, scale + 0.1) if ms < 19 else scale
		_slow = _slow + 1 if to != scale else 0
		if _slow < 2: return scale
		_slow = 0; return to
	_slow = 0
	if ms > 23 and scale > plain + 0.01: _too_much = scale; _again = now + (120000 if Store.web() else 30000); return maxf(plain, scale - 0.1)
	return scale + 0.1 if ms < 18 and scale < 1.0 and (now > _again or scale + 0.15 < _too_much) else scale
var sum := 0.0
var frames := 0
var fps := 0.0
var auto := "" # set by tests

func _ready() -> void:
	Coach.lines = data.lines; add_child(c); get_window().size_changed.connect(fit)
	get_tree().root.content_scale_factor = DisplayServer.screen_get_scale(); var l := CanvasLayer.new(); add_child(l); var o := Osd.new(); o.f = self; l.add_child(o)
	if get_script().resource_path.ends_with("fly.gd"): c.key.connect(_on_key); call_deferred("_next")
	else:
		var a := OS.get_cmdline_user_args(); c.native = not Store.web(); Saves.bring_over(); settings = Prefs.load_(); scale = minf(1.0, PLAIN / _full()) if Store.web() else 1.0; menu = Menu.new(self, await Saves.load_()); add_child(menu); menu.loading("FPV Strike"); Browser.shown()
		_sound_on(); add_child(Desk.new(self))
		if Probe.wanted(): add_child(Probe.new(self))
		if a.size() and find(a[0]): menu.fresh = false; menu.start(find(a[0]), a[1] if a.size() > 1 and a[1] in data.skies else "")
		else:
			if Store.web(): _still()
			else: await backdrop("lowlands", "day")
			Browser.gently(false); SoundBank.fetch_voices(self)
## The sounds come down together with the first map. On a desktop they are already there.
var deaf := false
func _sound_on() -> void:
	if not await SoundBank.fetch(self): deaf = true; return
	snd = Sounds.new(); add_child(snd); _voices()
func _voices() -> void:
	RadioNet.seconds = Sounds.seconds; RadioNet.speak = snd.speak; RadioNet.stop = snd.stop_voice; Coach.seconds = Sounds.coach_seconds; snd.set_volume(settings.volume); snd.set_voice(settings.voice)
	told.connect(_sound_told)
func _sound_told(kind: String, what: Variant) -> void:
	match kind:
		"sound": snd.callv(what[0], what.slice(1))
		"line": snd.stop_voice(); snd.speak({"who": "coach", "text": what.text})
		"ready": snd.scene(w.id, w.sky_name, what.get("war", false), w.wet)
		"touring": snd.scene(what, w.sky_name, false)
## What there is to hear this frame, once the camera has moved
func _hear() -> void:
	var d: Drone = war.g.drone if war else self.d; var up := (phase == "fly" or war != null and war.g.phase in ["fly", "lost"]) and d != null and not replays.on; var p := post.cam.global_position; var R: Object = war.g.reaper if war else null; var view_ := "ground"
	if up: view_ = ("chase" if R.chase else "station") if R else "chase" if (war == null and view == "belly") else "onboard"
	if war == null and d: snd.listen(d.p, "air" if up else "ground")
	snd.hear(post.cam.global_transform, view_, paused, p.y - w.height(p.x, p.z), 0.25 + 0.75 * foliage(p.x, p.y, p.z)); var on := up and not paused and (war == null or war.g.phase == "fly"); var lost := war != null and war.g.phase == "lost"; var v: float = war.g.video if war else video; snd.update(d if on else null, 1.0 - v if on else 1.0 if lost else 0.0, R != null)
	if on and d.armed and (d.vbat / float(d.air.cells) < 3.4 or (war.g.link if war else link) < 0.4): snd.warn(Time.get_ticks_msec() / 1000.0, 0.7)
func fit() -> void:
	if post == null: return
	var s := Vector2(get_window().size); var css := s / DisplayServer.screen_get_scale(); var dpr := _full() * scale * (0.4 if menu and menu.screen in ["browse", "load"] else 1.0); post.resize(Vector2i(css * dpr), css)

# ---- what the rest of the game asks of it
func say(t: String, bad := false) -> void: notes.append([t, time, bad]); notes = notes.slice(-5)
func tell(kind: String, what: Variant = null) -> void: told.emit(kind, what)
func sound(name: String, args: Array = []) -> void: told.emit("sound", [name] + args)
func best() -> Dictionary: return bests.get(mission.id, {})
func keep(run: Dictionary) -> void: bests[mission.id] = run; tell("best", {"id": mission.id, "run": run})
func apply(s: Dictionary) -> void:
	settings.merge(s, true)
	if d: d.tune = settings.tune
	if snd: snd.set_volume(settings.volume); snd.set_voice(settings.voice)
	if war: war.g.infinite = settings.get("infinite", false)

func find(id: String) -> Dictionary:
	for m: Dictionary in data.missions + Director.book.missions + [Director.book.prologue]:
		if m.id == id: return m
	return {}
static func is_war(m: Dictionary) -> bool: return not m.drones.get("freestyle", 0)
## Opens a map, unless it is the one already up. parts are the courses to fetch with it.
func open(map: String, sky: String, courses: Array, fight := false) -> bool:
	var key: String = map + sky + settings.quality; var same := key == world_key; var had := w.mats.tex if same else {}
	# vehicles and soldiers outlive a map once a mission has shown them
	var war_files := (["surfaces"] + ([] if VehicleModel.book.size() else ["vehicles"]) + ([] if Kitted.ready() else ["soldiers"])) if fight else []
	tell("loading", [0.02, "Downloading"])
	if fight or courses: Browser.hurry(map)
	if not await Store.fetch(self, map, courses if same else [sky + ("" if settings.quality == "medium" else "-" + settings.quality)] + courses, func(f: float) -> void: tell("loading", [0.02 + f * 0.68, "Downloading"]), had, war_files): tell("error", "Part of the map could not be downloaded. Check the connection and try again."); return false
	if Store.web() and menu: # a mission can be picked before the sounds are here
		if deaf: deaf = false; _sound_on()
		while not snd and not deaf: await get_tree().process_frame
		if deaf: tell("error", "The sounds could not be downloaded. Check the connection and try again."); return false
	if same:
		if fight: w.dress() # a war shows more materials than a race
		return true
	world_key = ""
	if post: post.queue_free(); post = null; w = null; craft = null; await get_tree().process_frame
	tell("loading", [0.75, "Building the map"]); await _breath(); var q: Array = QUALITY[settings.quality]; w = BakedMap.new(); w.shadow_px = q[2]; w.grass = q[3]; w.quality = settings.quality; w.fight = fight; w.open(map, sky)
	await _shaders("menu"); await _breath(); post = Post.new(); add_child(post); move_child(post, 0); post.setup(w, q[1]); craft = Craft.new(); w.add_child(craft); craft.build(w, "freestyle"); craft.visible = false; fx = ReplayStage.Fx.new(w); replays.open(w, fx); w.mats.share_again(); world_key = key; fit(); Browser.settled()
	if still: still.queue_free(); still = null
	return true
## Draws one of everything the mission may show, hidden parts too, while the loading screen is still up: the browser prepares a shader the first time it is used, and that takes long enough to feel
func _shaders(set_: String) -> void:
	tell("loading", [0.92, "Compiling shaders"])
	while Browser.ready(set_) < 1.0: tell("loading", [0.92 + 0.07 * Browser.ready(set_), "Compiling shaders"]); await get_tree().process_frame
func _rehearse() -> void:
	await _shaders(w.id); Browser.gently(true)
	var seen := {}; var cast := []; var props: Array = w.city.rehearsal() if w.city else []
	if war: Marks.of(w)._part(0)
	# what loose pieces can be made of
	var made := {}
	for n in w.named:
		var m := w.named[n] as ShaderMaterial
		if m and not made.has(m.shader): made[m.shader] = true; var x := MultiMesh.new(); x.transform_format = MultiMesh.TRANSFORM_3D; x.mesh = BoxMesh.new(); x.instance_count = 1; var i := MultiMeshInstance3D.new(); i.multimesh = x; i.material_override = m; i.layers = 1; w.add_child(i); props.append(i)
	if w.destruction: w.destruction.stock(["concrete", "brick", "wood", "steel"].filter(func(n: String) -> bool: return w.named.has(n)))
	_cast(seen, cast)
	if war: # what flies, and what a vehicle looks like once it is hit: the first missile and the first wreck each stopped the game for half a second
		for n: String in VehicleModel.book.things: var o := VehicleModel.thing(w, n); w.add_child(o); props.append(o)
		_cast(seen, cast)
		for look: String in ["hurt", "burnt", ""]:
			for u: Unit in war.g.units: u.model.try_on(look)
			if look: _cast(seen, cast)
	if war and war.g.stock.get("reaper", 0) > 0: war._heat(true); _cast(seen, cast); war._heat(false)
	_lap_load("rehearsal set up"); post.was_seen = false; post.draw(clock, 0.0); await _breath(); _lap_load("rehearsal drawn") # as if just arrived
	for q: Node in cast + props: q.queue_free()
func _cast(seen: Dictionary, cast: Array) -> void:
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		var mm := n as MultiMeshInstance3D; var mesh: Mesh = mm.multimesh.mesh if mm and mm.multimesh else (n as MeshInstance3D).mesh if n is MeshInstance3D else null
		if mesh == null: continue
		var key := [mm != null, mm.multimesh.use_colors if mm else false, mm.multimesh.use_custom_data if mm else false, n.cast_shadow, n.layers]
		for i in mesh.get_surface_count():
			var m: Material = n.material_override if n.material_override else (n as MeshInstance3D).get_active_material(i) if n is MeshInstance3D else mesh.surface_get_material(i)
			key.append_array([m.shader.get_rid() if m is ShaderMaterial and m.shader else null, mesh.surface_get_format(i) if mesh is ArrayMesh else 0])
		if seen.has(key): continue
		seen[key] = true; var q: GeometryInstance3D
		if mm:
			var x := MultiMesh.new(); x.transform_format = mm.multimesh.transform_format; x.use_colors = mm.multimesh.use_colors; x.use_custom_data = mm.multimesh.use_custom_data; x.mesh = mesh; x.instance_count = 1; var y := MultiMeshInstance3D.new(); y.multimesh = x; q = y
		else:
			var y := MeshInstance3D.new(); y.mesh = mesh; q = y
			for i in mesh.get_surface_count(): y.set_surface_override_material(i, (n as MeshInstance3D).get_surface_override_material(i))
		q.material_override = n.material_override; q.cast_shadow = n.cast_shadow; q.layers = n.layers; q.custom_aabb = AABB(Vector3(-5e3, -5e3, -5e3), Vector3(1e4, 1e4, 1e4)); cast.append(q); w.add_child(q)
var _since := 0
## Load times, one line per stage
func _lap_load(n: String) -> void: print("load %s %d ms" % [n, Time.get_ticks_msec() - _since]); _since = Time.get_ticks_msec()
func _breath() -> void: await get_tree().process_frame; await get_tree().process_frame
func start(id: String, sky := "") -> void:
	if busy: return
	_since = Time.get_ticks_msec(); busy = true; flights += 1; stop(); var m := find(id)
	if m.is_empty(): busy = false; tell("error", "That mission is not in this version yet."); return
	if sky == "": sky = m.sky
	var fight := is_war(m); var ok := await open(m.map, sky, [m.id] if m.has("course") else [], fight)
	_lap_load("map and picture")
	if ok and fight:
		mission = m; notes = []; time = 0.0; clock = 0.0; mode_set = false; war = WarSide.new(self, m, Guide.new if id == "prologue" else Callable()); d = war.g.drone; phase = "war"; _lap_load("battle"); replays.attach(war.g, null, war.craft, war.plane); Store.forget()
		_shoot_war(0.0); await _rehearse(); tell("ready", {"id": id, "sky": sky, "war": true})
		if war.g.guide: war.g.launch("strike")
		else: tell("phase", "pick")
	elif ok:
		mission = m; d = Drone.new("freestyle", settings.tune, w.env); flying = Flying.new(self); notes = []; time = 0.0; clock = 0.0; Store.forget()
		if menu: flying.remember(remembered[0], remembered[1])
		mode_set = false; view = "nose"; flight_t = 0.0; result_text = ""; score = 0; flying.reset(); _phase("fly"); replays.attach(null, self, {"freestyle": craft}); shoot(0.0); await _rehearse(); tell("ready", {"id": id, "sky": sky})
	busy = false
## A photograph of that map instead. In a browser the map would have to be downloaded first, so the menu would take half a minute to come up; now it is only fetched for a mission. The first map that is opened takes its place.
var still: CanvasLayer
func _still() -> void:
	var r := TextureRect.new(); r.texture = Paper.sheet("lowlands"); r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED; r.set_anchors_preset(Control.PRESET_FULL_RECT); r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	still = CanvasLayer.new(); still.layer = -1; still.add_child(r); add_child(still); tell("up", "lowlands")
## A map with nobody on it, turning slowly behind the menu
func backdrop(map: String, sky: String) -> void:
	if busy: return
	busy = true; stop(); var ok := await open(map, sky, []); busy = false
	while ok and not snd and not deaf: await get_tree().process_frame
	if deaf: tell("error", "The sounds could not be downloaded. Check the connection and try again."); return
	if ok: Store.forget(); tell("up", map)
## Looking round with no mission on: a camera that goes where you point it
func look_round(map: String, sky: String, from: Array) -> void:
	if busy: return
	busy = true; stop(); var ok := await open(map, sky, []); busy = false
	if ok: Store.forget(); tour = LookAround.new(from, w.height); tell("touring", map)
## Leaves the mission. The map stays up behind the menu.
func stop() -> void:
	if w: Browser.gently(false)
	replays.detach()
	if flying: flying.dispose(); flying = null
	if war: war.dispose(); war = null
	d = null; tour = null; mission = {}; phase = ""
	if snd: snd.stop_voice(); snd.no_scene()
	if craft: craft.visible = false
	if fx: fx.clear()
func _phase(p: String) -> void: phase = p; phase_t = 0.0; tell("phase", p)

func arm(on: bool) -> void:
	if phase != "fly": return
	if not on: d.armed = false; return
	if d.armed or d.crashed: return
	if not c.centering and c.throttle > 0.08: say("Throttle must be down to arm", true); return
	d.armed = true; sound("beep", [1500, 0.08])
func next_mode() -> void: mode = {"assist": "angle", "angle": "acro", "acro": "assist"}[mode]; mode_set = true
func turn_camera() -> void: view = "belly" if view == "nose" else "nose"
func _on_key(k: int) -> void:
	if paused: return
	if war: war.key(k); return
	if phase == "over" and k == KEY_R: start(mission.id, w.sky_name); return
	if phase != "fly": return
	match k:
		KEY_ENTER, KEY_KP_ENTER:
			if phase_t > 0.25: arm(not d.armed)
		KEY_C: turn_camera()
		KEY_M: next_mode()
		KEY_R: flying.again()
		KEY_T: flying.reset("start")

## The dropper, before it moves. The keys are all or nothing, which is too much for its weight: they turn it and lean it sideways more gently.
## Let go of the sticks in assist and it leans back to stop, which is the only brake a drone has, less and less as it slows, so it is level when it stands still. See `_brake`.
static func heavy(q: Drone, i: Object) -> void:
	if i.source == "keyboard":
		i.yaw *= Flying.HEAVY_YAW
		if q.mode == "assist": i.roll *= Flying.HEAVY_ROLL
	if q.mode != "assist" or q.on_ground or not q.armed: return
	var R := q.matrix(); var n := sqrt(R[2] * R[2] + R[8] * R[8])
	if n < 0.1: return
	var ahead := absf(i.pitch) < 0.05; var aside := absf(i.roll) < 0.05
	var x := -R[2] / n; var z := -R[8] / n; var vx := q.v[0] + q.accel[0] * AHEAD; var vz := q.v[2] + q.accel[2] * AHEAD
	var f := vx * x + vz * z if ahead else 0.0; var s := vz * x - vx * z if aside else 0.0; var v := sqrt(f * f + s * s)
	if v < 1e-6: return
	var lean: float = _brake(v, BRAKE_LEAN if ahead else SIDE_LEAN) / q.tune.angleLimit / v
	if ahead: i.pitch = -f * lean
	if aside: i.roll = -s * lean
const BRAKE_LEAN := 30.0 # degrees, what heavy camera and cargo drones are held to
const SIDE_LEAN := 15.0 # degrees against a slide while still flying on
const AHEAD := 0.25 # s that it looks ahead, for the time it takes to tip back
## How far to lean, in degrees, to stop from this speed. Real flight controllers do the same: a set lean from high speed, and from then on as much as still leaves time to come level.
static func _brake(v: float, most: float) -> float: return minf(most, rad_to_deg(atan(minf(v * 3.5, sqrt(v) * 2.4) / Drone.G)))
## Assist brakes once the sticks are let go: `firm` is how much stick for each m/s, `limit` the most it gives.
static func steady(q: Drone, i: Object, firm := 0.085, limit := 0.45) -> void:
	var R := q.matrix(); var n := sqrt(R[2] * R[2] + R[8] * R[8]); n = n if n > 0.0 else 1.0; var x := -R[2] / n; var z := -R[8] / n; var f := q.v[0] * x + q.v[2] * z; var s := q.v[2] * x - q.v[0] * z; var on := absf(i.pitch) >= 0.05
	if not on: i.pitch = clampf(-f * firm, -limit, limit)
	if absf(i.roll) < 0.05: var most := minf(0.11, limit) if on else limit; i.roll = clampf(-s * firm, -most, most)
func drive() -> void:
	for e: Dictionary in c.events:
		match e.name:
			"arm":
				if not e.momentary: arm(e.on)
				elif e.on: arm(not d.armed)
			"camera":
				if e.on or not e.momentary: turn_camera()
			"mode":
				if not e.momentary: mode = "angle" if e.on else "acro"; mode_set = true
				elif e.on: next_mode()
	# Self-centring throttles need altitude hold; a real radio defaults to acro or its mode switch
	var want: String = mission.get("mode", "")
	if not mode_set: mode = (want if want else "assist") if c.centering else "assist" if want == "assist" else "angle" if c.switches.get("mode", false) or want == "angle" else "acro"
	d.mode = mode; flying.input = "keys" if c.source == "keyboard" else "pad" if c.centering else "radio"
	if mode == "assist" and not d.on_ground:
		steady(d, c)
		if mission.group == "lessons": c.throttle = 0.5 + (c.throttle - 0.5) * 0.42
	if c.centering and mode != "assist":
		var h := d.hover_throttle; var t := c.throttle; c.throttle = t * 2 * h if t < 0.5 else h + (t - 0.5) * 2 * (1 - h) * 0.5
		if mode == "acro" and c.source == "keyboard": c.roll *= 0.68; c.pitch *= 0.68; c.yaw *= 0.68

func foliage(x: float, y: float, z: float) -> float:
	var k := 0.0
	for t in w.trunks:
		var q := Vector3((x - t[0]) / t[5], (y - t[1] - t[3] * 0.62) / (t[3] * 0.42), (z - t[2]) / t[5]).length()
		if q < 0.8: k = maxf(k, 1.0 - q / 0.8)
	return k

func fly(dt: float) -> void:
	time += dt; phase_t += dt; air_t += dt
	if phase != "fly": return
	d.rc_roll = c.roll; d.rc_pitch = c.pitch; d.rc_yaw = c.yaw; d.rc_throttle = c.throttle; w.gather(d.p[0], d.p[2]); var fol := foliage(d.p[0], d.p[1], d.p[2]); d.impact = {}; acc = minf(acc + dt, 0.05)
	while acc >= DT:
		acc -= DT; d.step()
		if fol > 0.0:
			for i in 3: d.v[i] *= 1.0 - fol * 2.4 * DT; d.w[i] += (randf() - 0.5) * fol * 0.5 * minf(1.0, d.speed() / 6.0)
	if d.armed: flight_t += dt
	if not d.impact.is_empty() and d.impact.speed > 1.5:
		fx.spark(Vector3(d.impact.p[0], d.impact.p[1], d.impact.p[2]), 5); sound("crash", [Array(d.p), d.impact.what, d.impact.speed, w.wet(d.p[0], d.p[2])])
		if d.impact.what == "wire": d.w[0] += (randf() - 0.5) * 30; d.w[2] += (randf() - 0.5) * 30; say("Hit a power line", true)
	flying.update(dt); var low := d.p[1] - w.height(d.p[0], d.p[2])
	if d.armed and low < 2.6 and d.om[0] * float(d.air.propD) > 88 and randf() < dt * 26 * (1 - low / 2.6): fx.dust(d.p[0], d.p[1] - low, d.p[2], 0.8, (randf() - 0.5) * 7, (randf() - 0.5) * 7)
	if flying.lesson: flying.lesson.update(flying, dt)
	var o := flying.over()
	if o != "": result_text = o; d.armed = false; craft.visible = false; _phase("over"); tell("result", {"text": o, "score": score, "time": flying.result.time if flying.result else time, "course": flying.result if flying.result else null})

func shoot(dt: float) -> void:
	var cam := post.cam; var lens := 0.05; var jello := 0.0; var dead := 0.0; var sig := 1.0; var up := phase == "fly"; craft.visible = up; cam.near = 0.05; cam.fov = settings.fov if up else 62.0
	if up:
		var p := Vector3(d.p[0], d.p[1], d.p[2]); var q := Quaternion(d.q[0], d.q[1], d.q[2], d.q[3]); var hi := 0.0; var lo := 1e9; var eff := 1.0
		for i in d.om.size(): hi = maxf(hi, d.om[i]); lo = minf(lo, d.om[i]); eff = minf(eff, d.eff[i])
		jello = minf(2.0, (hi - lo) / 3000.0 + (1 - eff) * 1.2 + d.vrs * 0.5); sig = video; dead = minf(1.0, phase_t) if d.crashed else 0.0
		if view == "belly":
			var R := d.matrix(); var fast := Vector2(d.v[0], d.v[2]).length(); var n := sqrt(R[2] * R[2] + R[8] * R[8]); n = n if n > 0 else 1.0
			if fast > 5: trail = Vector3(-d.v[0] / fast, 0, -d.v[2] / fast)
			elif R[4] > 0.4: trail = Vector3(R[2] / n, 0, R[8] / n)
			if clock - trailing > 0.5: back = trail
			trailing = clock; back = back.lerp(trail, 1 - exp(-dt * 4)).normalized(); var at := p + back * 1.7 + Vector3(0, 0.5, 0); at.y = maxf(at.y, w.height(at.x, at.z) + 0.2); cam.look_at_from_position(at, p + Vector3(0, 0.12, 0))
		else: lens = 0.16; cam.global_transform = Transform3D(Basis(q) * Basis(Vector3.RIGHT, deg_to_rad(settings.tilt.freestyle)), p + q * EYE.freestyle)
		craft.transform = Transform3D(Basis(q), p); craft.ghost(view == "nose"); craft.damage(WarSide._hurt(d)); craft.spin(d.om, dt)
	elif tour: cam.fov = 70.0; lens = 0.0; cam.position = tour.p; cam.rotation = Vector3(tour.pitch, tour.yaw, 0)
	else: # slowly round the pad on the results screen, and round the middle of the map behind the menu
		var over := phase == "over"; var t := w.home() if over else Vector3(0, w.height(0, 0) + 6, 0); var r := 1.75 if over else 190.0; var a := 0.5 + sin(clock * 0.1) * 0.35 if over else clock * 0.018 + 0.7; var at := Vector3(t.x + sin(a) * r, 0, t.z + cos(a) * r)
		at.y = maxf(t.y + (0.72 if over else 42.0), w.height(at.x, at.z) + 2.0); cam.look_at_from_position(at, t - Vector3(0, 0.34 if over else 0.0, 0))
	if replays.on: cam.fov = replays.shoot(cam); cam.near = 0.05; lens = 0.0; sig = 1.0; dead = 0.0; jello = 0.0; up = false
	for u in [["jello", jello], ["lens", lens], ["sig", sig], ["dead", dead], ["style", FEED[settings.feed] if up else 2.0], ["therm", 0.0]]: post.u.set_shader_parameter(u[0], u[1])

func _shoot_war(dt: float) -> void:
	var o := war.shoot(dt)
	for k in o: post.u.set_shader_parameter(k, o[k])
## Where a frame's time goes, in ms by part, since the last count
var laps := {}; var spent := {}; var _lap := 0
var _one := {} # the same for this frame alone, for the test that hunts slow frames
func lap(n: String) -> void:
	var q := Time.get_ticks_usec(); laps[n] = laps.get(n, 0) + q - _lap
	if settings.has("trace"): _one[n] = _one.get(n, 0) + q - _lap
	_lap = q
func _process(raw: float) -> void:
	_lap = Time.get_ticks_usec()
	if w: w.on_lap = lap
	var dt := minf(0.05, raw)
	if war and war.g.guide: dt *= war.g.guide.pace # the first flight slows time down for the hit
	c.read(dt)
	if post == null or world_key == "" or busy: return
	replays.off = not settings.get("replays", true)
	if replays.on: clock += replays.step(dt)
	elif not paused:
		clock += dt
		if auto != "" and phase == "fly": c.centering = true; c.source = "keyboard"; call(auto)
		if busy: return # that began another mission
		if war: war.drive(dt); war.update(dt)
		else:
			if phase == "fly": drive()
			if phase != "": fly(dt)
			fx.update(dt, post.cam.global_position)
		if tour: tour.step(dt, c, c.fast())
	lap("rules")
	if war: _shoot_war(0.0 if paused else dt)
	else: shoot(0.0 if paused else dt)
	lap("camera"); post.draw(clock, dt); lap("post")
	if snd: _hear(); lap("sound")
	if settings.has("trace"):
		var all := 0
		for n in _one: all += _one[n]
		if all > 25000: print("SLOW ", all / 1000, " ms: ", ", ".join(_one.keys().filter(func(n: String) -> bool: return _one[n] > 3000).map(func(n: String) -> String: return "%s %d" % [n, _one[n] / 1000])))
		_one.clear()
	if raw < 0.25: sum += raw; frames += 1
	if sum > 2.0:
		for n in laps: spent[n] = snappedf(laps[n] / 1000.0 / maxi(1, frames), 0.01)
		laps.clear()
		var ms := sum / frames * 1000.0; fps = 1000.0 / ms; sum = 0.0; frames = 0; var s := _sharper(ms)
		if s != scale: scale = minf(1.0, s); fit()
