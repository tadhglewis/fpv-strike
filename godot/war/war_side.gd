class_name WarSide
## The war side in the running game: opens a mission, films it, and tells the menus where it has got to. The rules are in battle.gd.
var f: Flight
var g: Battle
var snd: Object
var craft := {}
var plane: ReaperModel
var rig: Node3D
var pick := "strike" # what is chosen in the menu
var warm := false
var infinite := false
var look: Variant = null # a camera put somewhere by the first flight or by a test: {at, dist, height, angle, fov, free}
var phase_told := ""

func _init(game: Flight, m: Dictionary, guide := Callable()) -> void:
	f = game; var w := f.w; snd = f.snd if f.snd else Quiet.new()
	VehicleModel.load_all(w)
	for t in ["strike", "dropper"]: var c := Craft.new(); w.add_child(c); c.build(w, t); c.visible = false; craft[t] = c
	if m.drones.get("warthog", 0) > 0 or m.get("stages", []).any(func(s: Dictionary) -> bool: return s.get("grant", {}).get("warthog", 0) > 0): var c := WarthogModel.new(); w.add_child(c); c.build(w, "warthog"); c.visible = false; craft.warthog = c
	plane = ReaperModel.make(w); plane.visible = false; w.add_child(plane)
	rig = Node3D.new(); f.post.cam.add_child(rig); w.pieces(w.d.nose, rig); rig.visible = false
	for n in rig.get_children():
		for s in n.get_children(): s.queue_free() # it hangs in front of the lens and casts nothing
	g = Battle.new(w, f.fx, snd, m, f.settings.tune, guide); g.infinite = f.settings.get("infinite", false); g.on_phase = func(p: String) -> void: f.tell("phase", p)
	w.mats.share_again()
func dispose() -> void:
	if warm: _heat(false)
	f.w.focus = null; g.dispose(); plane.queue_free(); rig.queue_free()
	for c in craft.values(): c.queue_free()

func key(k: int) -> void:
	match g.phase:
		"review":
			if (k == KEY_ENTER or k == KEY_KP_ENTER) and g.phase_t > 0.4: g.next()
		"fly":
			if g.guide:
				if k == KEY_ENTER: g.try_arm(f.c, true)
			elif g.reaper:
				match k:
					KEY_SPACE: g.fire()
					KEY_B: g.fire(true)
					KEY_M: g.reaper.thermal = not g.reaper.thermal
					KEY_C: g.reaper.chase = not g.reaper.chase
					KEY_R: g.leave()
			elif g.hog:
				match k:
					KEY_C: turn_camera()
					KEY_R: g.recall()
			else:
				match k:
					KEY_ENTER, KEY_KP_ENTER:
						if g.phase_t > 0.25: g.try_arm(f.c, not g.drone.armed)
					KEY_SPACE: g.fire()
					KEY_C: turn_camera()
					KEY_M: f.next_mode()
					KEY_R:
						g.drone.crashed = true
						if g.type != "strike": g.drone.armed = false
func turn_camera() -> void: g.cam_mode = ("chase" if g.cam_mode == "nose" else "nose") if g.hog else "belly" if g.cam_mode == "nose" else "nose"
func launch(t: String) -> void:
	if g.phase != "pick": return
	f.mode_set = false; _squeeze = false; g.launch(t)
	if g.hog: _chase = _behind(g.hog)
var _squeeze := false # the gun's button on a radio or gamepad
var _chase := Quaternion.IDENTITY # the camera behind the attack aircraft swings round after it
static func _behind(H: Warthog) -> Quaternion: return Quaternion.from_euler(Vector3(H.pitch * 0.9, H.yaw, H.bank * 0.35))

func drive() -> void:
	if g.phase != "fly": return
	var c := f.c; var d := g.drone
	if g.reaper:
		var R := g.reaper
		for e: Dictionary in c.events:
			match e.name:
				"fire":
					if e.on: g.fire()
				"arm":
					if e.on: g.fire(true)
				"mode":
					if e.on or not e.momentary: R.thermal = not R.thermal
				"camera":
					if e.on or not e.momentary: R.chase = not R.chase
		return
	if g.hog:
		for e: Dictionary in c.events:
			match e.name:
				"fire": _squeeze = e.on
				"camera":
					if e.on or not e.momentary: turn_camera()
		g.hog.trigger = (_squeeze or c._down(KEY_SPACE)) and g.flight_t > 0.5; return
	if g.guide: f.mode = "assist"; g.guide.drive(c, c.arm_switch); return
	for e: Dictionary in c.events:
		match e.name:
			"arm":
				if not e.momentary: g.try_arm(c, e.on)
				elif e.on: g.try_arm(c, not d.armed)
			"fire":
				if e.on: g.fire()
			"camera":
				if e.on or not e.momentary: turn_camera()
			"mode":
				if not e.momentary: f.mode = "angle" if e.on else "acro"; f.mode_set = true
				elif e.on: f.next_mode()
	var want: String = g.mission.get("mode", "")
	if not f.mode_set: f.mode = (want if want else "assist") if c.centering else "assist" if want == "assist" else "angle" if c.switches.get("mode", false) or want == "angle" else "acro"
	d.mode = f.mode
	if g.type == "dropper" and c.source == "keyboard": c.yaw *= Flying.HEAVY_YAW
	# Let go of the sticks and the dropper hangs still over the spot, which is what it is for
	if g.type == "dropper" and f.mode == "assist" and not d.on_ground: Flight.steady(d, c)

func update(dt: float) -> void: g.infinite = f.settings.get("infinite", false); g.drone.tune = f.settings.tune; g.update(dt, f.c, f.post.cam.global_position)

func _heat(on: bool) -> void:
	warm = on
	for u in g.units: u.model.heat(on)
	for s in g.squad: s.kit.heat(on)
static func v(p: PackedFloat64Array) -> Vector3: return Vector3(p[0], p[1], p[2])
## Puts the camera where this moment is seen from. Gives how the picture should look.
func shoot(dt: float) -> Dictionary:
	var w := f.w; var cam := f.post.cam; var clock := f.clock; var fov := 62.0; var near := 0.05; var o := {"jello": 0.0, "lens": 0.05, "sig": 1.0, "dead": 0.0, "style": 2.0, "therm": 0.0}; var up := g.phase == "fly" or g.phase == "lost"
	for c in craft.values(): c.visible = false
	rig.visible = false; plane.visible = false; w.focus = null; var R: Reaper = g.reaper if g.phase == "fly" else null; var hot := R != null and R.thermal and not R.chase
	if hot or warm: _heat(hot)
	o.therm = 1.0 if hot else 0.0
	if R:
		o.lens = 0.0; near = 0.5 if R.chase else 15.0
		if R.chase:
			plane.show_at(R.p, R.yaw, R.bank, R.aim, R.left, dt); var s := sin(R.yaw); var c := cos(R.yaw); cam.look_at_from_position(Vector3(R.p[0] + s * 17 + c * 7, R.p[1] + 4.5, R.p[2] + c * 17 - s * 7), Vector3(R.p[0] - s * 6, R.p[1] - 1, R.p[2] - c * 6)); fov = 58
		else: cam.look_at_from_position(Vector3(R.p[0], R.p[1] - 1.5, R.p[2]), v(R.aim)); fov = R.fov; w.focus = {"at": R.aim, "m": maxf(1, 0.6 / tan(deg_to_rad(R.fov) / 2))}
	elif g.hog and g.phase == "fly":
		var H := g.hog; var m: WarthogModel = craft.warthog; var p := v(H.p); m.show_at(H, dt); o.lens = 0.0; near = 0.3; _chase = _chase.slerp(_behind(H), 1 - exp(-dt * 3.5))
		if g.cam_mode == "nose": m.visible = false; cam.global_transform = Transform3D(Basis(H.turned()), p + H.turned() * Vector3(0, 0.9, -6.5)); fov = 66
		else: var at := p + _chase * Vector3(0, 4.6, 20); at.y = maxf(at.y, w.ground(at.x, at.z) + 1.5); cam.global_transform = Transform3D(Basis(_chase) * Basis(Vector3.RIGHT, -0.05), at); fov = 60
	elif up:
		var d := g.drone; var p := v(d.p); var q := Quaternion(d.q[0], d.q[1], d.q[2], d.q[3]); fov = f.settings.fov; o.lens = 0.16; var hi := 0.0; var lo := 1e9; var eff := 1.0
		for i in d.om.size(): hi = maxf(hi, d.om[i]); lo = minf(lo, d.om[i])
		for e in d.eff: eff = minf(eff, e)
		o.jello = minf(2, (hi - lo) / 3000 + (1 - eff) * 1.2 + d.vrs * 0.5); o.style = Flight.FEED[f.settings.feed]
		if g.cam_mode == "belly": var M := d.matrix(); var h := atan2(-M[2], -M[8]); p.y -= 0.16; cam.look_at_from_position(p, p + Vector3.DOWN, Vector3(sin(h), 0, cos(h))); fov = 70; o.lens = 0.08
		else: cam.global_transform = Transform3D(Basis(q) * Basis(Vector3.RIGHT, deg_to_rad(f.settings.tilt[g.type])), p + q * Flight.EYE[g.type]); rig.visible = g.type == "strike" and g.phase == "fly"
		if g.phase == "fly": var m: Craft = craft[g.type]; m.visible = true; m.transform = Transform3D(Basis(q), v(d.p)); m.ghost(true); m.damage(_hurt(d)); m.spin(d.om, dt); m.load_(g.bombs_left)
		o.sig = g.video
		if g.phase == "lost": o.dead = 1.0
		elif d.crashed: o.dead = minf(1, g.phase_t)
	else:
		var h := w.home(); var t := h; var r := 1.75; var y := 0.72; var a := 0.5 + sin(clock * 0.1) * 0.35; var hog := g.phase == "pick" and pick == "warthog"; var big := g.phase == "pick" and pick == "reaper"
		if hog: var m: WarthogModel = craft.warthog; m.visible = true; m.park(true); m.transform = Transform3D(Basis(Vector3.UP, 0.5), h + Vector3(0, WarthogModel.STAND, -4))
		elif big: plane.show_at(PackedFloat64Array([h.x, h.y + ReaperModel.STAND, h.z - 4]), 0.5, 0, null, {"agm": 8, "gbu": 2}, 0)
		elif g.phase == "pick": _park(h)
		if g.phase == "review": t = v(g.review_at); r = 24 + g.phase_t * 1.5; y = 10; a = g.review_at[0] + g.phase_t * 0.12
		elif hog: t = h + Vector3(0, 2.2, -4); r = 17.5; y = 2.2; a = 2.9 + sin(clock * 0.1) * 0.35
		elif big: t = h + Vector3(0, 1.6, -4); r = 13.5; y = 2.4; a = 2.7 + sin(clock * 0.1) * 0.35
		var at := Vector3(t.x + sin(a) * r, 0, t.z + cos(a) * r); at.y = maxf(t.y + y, w.ground(at.x, at.z) + (0.5 if g.phase == "pick" else 2.0)); cam.look_at_from_position(at, t - Vector3(0, 0.34 if g.phase != "review" else 0.0, 0))
	if f.replays.on: fov = f.replays.shoot(cam); near = 0.05; o.merge({"jello": 0.0, "lens": 0.0, "sig": 1.0, "dead": 0.0, "style": 2.0}, true); rig.visible = false; w.focus = null
	var L: Variant = look if look != null else g.guide.look if g.guide else null
	if L != null:
		var to: Vector3 = L.at.call() if L.at is Callable else L.at; var r: float = L.get("dist", 10.0); var k: float = L.get("angle", 0.0); var at := to + Vector3(sin(k) * r, L.get("height", 3.0), cos(k) * r)
		if not L.get("free", false): at.y = maxf(at.y, w.ground(at.x, at.z) + 0.15)
		cam.look_at_from_position(at, to); fov = L.get("fov", 45.0); near = 0.05; o = {"jello": 0.0, "lens": 0.0, "sig": 1.0, "dead": 0.0, "style": 2.0, "therm": 0.0}; rig.visible = false; w.focus = null
		if g.type != "reaper" and g.phase == "fly": craft[g.type].ghost(false)
	if f.fx.shake > 0.01 and R == null: cam.rotate_object_local(Vector3.RIGHT, (randf() - 0.5) * f.fx.shake * 0.06); cam.rotate_object_local(Vector3.BACK, (randf() - 0.5) * f.fx.shake * 0.06)
	cam.fov = fov; cam.near = near; return o
static func _hurt(d: Drone) -> PackedFloat64Array:
	if not d.crashed: return d.eff
	var o := d.eff.duplicate(); var k := [0.5, 0.75, 0.6, 0.85, 0.7, 1.0]
	for i in o.size(): o[i] *= k[i]
	return o
## Both airframes waiting on the pad while you choose. The one you have picked sits in front.
func _park(h: Vector3) -> void:
	for t in ["strike", "dropper"]:
		if g.stock[t] <= 0 and not g.mission.get("practice", false): continue
		var m: Craft = craft[t]; var s: bool = t == "strike"; m.visible = true; m.transform = Transform3D(Basis(Vector3.UP, (-1 if s else 1) * 0.3), h + Vector3(-0.62 if s else 0.42, 0.105 if s else 0.225, 0.12 if pick == t else -0.12)); m.ghost(false); m.damage(PackedFloat64Array()); m.spin(PackedFloat64Array(), 0); m.load_(Battle.LOAD)

static func lost(u: Unit) -> bool: return u.out or not u.alive
