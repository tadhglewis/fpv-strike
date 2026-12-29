extends SceneTree
## Replays the recorded soldiers and compares every joint, the weapons and where shots leave: Godot --headless --path godot -s test/figure.gd
const PLACE := 5e-5 ## metres. Godot's vectors have 32 bits, and a foot is a dozen of them added up
const TURN := 2e-4 ## radians
var bad := 0; var far := 0.0; var bent := 0.0; var mouth := 0.0; var said := 0
func fail(s: String) -> void:
	bad += 1; said += 1
	if said < 30: print("  ", s)
## Angle between two turns, exact for small ones too
static func angle(q: Quaternion, a: Array, o: int) -> float: var b := Quaternion(a[o], a[o + 1], a[o + 2], a[o + 3]); var s := 1.0 if q.dot(b) >= 0 else -1.0; return asin(clampf(Vector4(q.x - b.x * s, q.y - b.y * s, q.z - b.z * s, q.w - b.w * s).length() / 2.0, 0, 1)) * 4.0
static func v(a: Array, o: int) -> Vector3: return Vector3(a[o], a[o + 1], a[o + 2])
func _initialize() -> void:
	Kitted.drawn = false; Rand.chance = Rand.Rng.new(99); var all: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-figure.json")); var bones: Array = Kitted.data().bones; var moments := 0; var us := 0; var frames := 0
	for r: Dictionary in all.runs:
		var was := bad; var rr := Rand.Rng.new(int(r.seed)); Kitted.plain = r.plain; var k := Kitted.make(null, {"type": r.type, "load": r.load}, r.ours, rr.next)
		k.row = Kitted._take() # worked out as if it were drawn
		var f := Figure.new(k); k.position = v(r.root, 0); k.quaternion = Quaternion(r.root[3], r.root[4], r.root[5], r.root[6]); if absf(k.scale.x - r.scale) > 1e-6 or absf(k.pace - r.pace) > 1e-9: fail("%s: size or pace" % r.name)
		var n := 0; var away := false; var i := 0
		for st: Array in r.steps:
			var e: Dictionary = st[2]
			if e.has("pose"): f.pose = e.pose
			if e.has("legs"): f.legs(e.legs[0], e.legs[1])
			if e.has("busy"): f.busy = e.busy
			if e.has("tube"): f.tube = e.tube
			if e.has("pitch"): f.pitch = e.pitch
			if e.has("kick"): f.kick = e.kick
			if e.has("feet"): f.feet = PackedFloat64Array(e.feet)
			if e.has("rifle"): f.rifle.visible = e.rifle
			if e.has("back"): f.launcher.visible = e.back
			if e.has("far"): away = e.far
			if e.has("snap"): f.snap()
			for z in int(st[0]):
				var t0 := Time.get_ticks_usec(); f.update(st[1], away); us += Time.get_ticks_usec() - t0; frames += 1; n += 1
				if (n - 1) % int(r.every): continue
				compare(r.name, r.seen[i], f, k, all.joints, bones); i += 1; moments += 1
		if i != r.seen.size(): fail("%s: %d moments, should be %d" % [r.name, i, r.seen.size()])
		if bad > was: print(r.name, ": %d wrong" % (bad - was))
		k.free()
	# Chance was asked exactly as often: the next number is the same
	var c := Rand.Rng.new(99); for i in int(all.asked): c.next()
	if c.s != Rand.chance.s: fail("chance was asked %s" % "a different number of times")
	_who(all)
	print("%s, %d runs, %d moments, %d joints each. Largest difference: joints %.4f mm and %.4f degrees, muzzle %.4f mm. %.1f us a figure and frame" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, all.runs.size(), moments, all.joints.size(), far * 1000, rad_to_deg(bent), mouth * 1000, float(us) / frames]); quit(1 if bad else 0)

func compare(what: String, a: Array, f: Figure, k: Kitted, joints: Array, bones: Array) -> void:
	var at := "%s, frame %d" % [what, a[0]]; if absf(f.lie - a[1]) > 1e-6: fail("%s: lies %s, should %s" % [at, f.lie, a[1]])
	var m := f.muzzle(); var d := Vector3(m[0] - a[3], m[1] - a[4], m[2] - a[5]).length(); mouth = maxf(mouth, d); if d > PLACE: fail("%s: muzzle %.5f m off" % [at, d])
	near(at + ": rifle", f._rp, f._rq, a, 6); near(at + ": launcher", f._lp, f._lq, a, 13); var knife := f._blade != null and f._blade.visible
	if knife != (a[20] == 1): fail("%s: knife" % at)
	elif knife: near(at + ": knife", f._blade.position, f._blade.quaternion, a, 21)
	var R := Kitted.rows; var o := k.row * Kitted.WIDE
	for j in joints.size():
		var b := bones.find(joints[j]); if b < 0: continue # shoulders move nothing by themselves
		var q := R[o + b * 2]; var p := R[o + b * 2 + 1]; near("%s: %s" % [at, joints[j]], Vector3(p.x, p.y, p.z), Quaternion(q.x, q.y, q.z, q.w) * f._o.joints[joints[j]], a, 28 + j * 7)
func near(what: String, p: Vector3, q: Quaternion, a: Array, o: int) -> void:
	var d := p.distance_to(v(a, o)); var t := angle(q, a, o + 3); far = maxf(far, d); bent = maxf(bent, t); if d > PLACE or t > TURN or is_nan(d) or is_nan(t): fail("%s %.6f m, %.6f rad off" % [what, d, t])

func _who(all: Dictionary) -> void:
	Kitted.plain = false; var squads := [{"n": 7}, {"n": 10, "attack": "x"}, {"n": 3, "load": "heavy"}, {"n": 5, "mix": ["crew"]}, {"n": 12, "mix": ["rifle", "medic", "crew"], "attack": "x"}, {"n": 0}]; var d := Rand.Rng.new(31)
	for e: Array in all.looks:
		var i := int(floor(d.next() * squads.size())); var l := Kitted.next_look(squads[i], d.next); var ours := d.next() < 0.5; var k := Kitted.make(null, l, ours, d.next)
		if i != int(e[0]) or l.type != e[1] or l.load != e[2] or ours != e[3] or k.pace != e[4] or absf(k.scale.x - e[5]) > 1e-6 or absf(Kitted.hold_of(k.gun)[2].z - e[6]) > 1e-6: fail("squad %d: %s, should be %s" % [i, l, e])
		k.free()
	var was := 1
	for e: Array in all.lods: was = Kitted.lod_at(e[0], was); if was != int(e[1]): fail("detail at %s" % e[0])
