class_name Figure
## Puts a soldier into any pose. The model only comes with idle, walk and run clips, so those drive the legs and everything else is worked out here:
## where hips, chest and head are, where the feet stand, and where the weapon is. Arms and legs then reach for those points.
## All of it happens in the figure's own space: metres, standing at the origin, facing -z, left hand towards -x.
## Every bone is kept as a turn from the rest pose and a place, which is also all the drawing needs (see Kitted). One flat function, because calls and arrays are what costs time here.

const ARM1 := 0.231
const ARM2 := 0.241
const LEG1 := 0.434
const LEG2 := 0.445

## What all figures share: poses as vectors, offsets from joint to joint at rest, and the clips with their keys as turns from the rest pose
class Rest:
	var poses := {} ## name -> [13 vectors, then hold, legs, drop, lie]
	var names := []
	var spine: PackedVector3Array ## to Spine, Spine1, Spine2, Neck, Head
	var arm: PackedVector3Array; var fore: PackedVector3Array; var hand: PackedVector3Array; var thigh: PackedVector3Array; var shin: PackedVector3Array; var foot: PackedVector3Array; var toe: PackedVector3Array
	var arm0: Array[Quaternion] = []; var grip: Array[Quaternion] = []; var leg0: Quaternion
	var arm_over: Array[Quaternion] = []; var leg_over: Quaternion ## half a turn about the bone, for a hand drawn in so close that the joint folds past square
	var keys: Array[Array] = []; var hips: Array[PackedVector3Array] = []; var times: Array[PackedFloat32Array] = []; var length: PackedFloat64Array; var orig: Array[Quaternion] = []
	var joints := {}
	var start := PackedVector4Array() ## how the drawing begins: standing as he was modelled, for somebody who was only ever far away
	## Side to side, along, and which way is up, as one turn.
	static func basis(d: Vector3, p: Vector3) -> Quaternion:
		var x := d.cross(p).normalized(); return Quaternion(Basis(x, d, x.cross(d)))
	static func v3(a: Array) -> Vector3: return Vector3(a[0], a[1], a[2])
	static func q4(a: Array) -> Quaternion: return Quaternion(a[0], a[1], a[2], a[3])
	func _init() -> void:
		var d := Kitted.data(); names = d.poses.keys(); var p := {}; var q := {}
		for n: String in d.joints: p[n] = v3(d.joints[n][0]); q[n] = q4(d.joints[n][1]).normalized(); joints[n] = q[n]
		for n: String in names: var o: Dictionary = d.poses[n]; poses[n] = [v3(o.hip), v3(o.hipR), v3(o.chest), v3(o.head), v3(o.left), Vector3(o.left[3], o.left[4], 0), v3(o.right), Vector3(o.right[3], o.right[4], 0), v3(o.gun), Vector3(o.gun[3], o.gun[4], o.gun[5]), v3(o.handL), v3(o.handR), Vector4(o.hold, o.legs, o.drop, o.lie)]
		for n: String in d.bones.slice(0, 20): start.append_array([Vector4(0, 0, 0, 1), Vector4(p[n].x, p[n].y, p[n].z, 1)])
		for i in 3: start.append_array([Vector4(0, 0, 0, 1), Vector4(0, 0, 0, 1 if i == 0 else 0)])
		spine = PackedVector3Array([p.Spine - p.Hips, p.Spine1 - p.Spine, p.Spine2 - p.Spine1, p.Neck - p.Spine2, p.Head - p.Neck])
		for s: String in ["Left", "Right"]:
			arm.append(p[s + "Arm"] - p.Spine2); fore.append(p[s + "ForeArm"] - p[s + "Arm"]); hand.append(p[s + "Hand"] - p[s + "ForeArm"]); thigh.append(p[s + "UpLeg"] - p.Hips); shin.append(p[s + "Leg"] - p[s + "UpLeg"]); foot.append(p[s + "Foot"] - p[s + "Leg"]); toe.append(p[s + "ToeBase"] - p[s + "Foot"])
		# Which way an arm points at rest, and which way fingers and palm point on the weapon: left hand, right hand
		var LF := Vector3(0.82, 0.1, -0.56).normalized(); var LP := Vector3(-0.1, 1, 0.05).normalized(); var RF := Vector3(-0.25, -0.12, -1).normalized(); var RP := Vector3(-1, 0.1, 0.2).normalized()
		for s in 2: var dir := Vector3(s * 2 - 1, 0, 0); arm0.append(basis(dir, Vector3.BACK).inverse()); grip.append(basis(RF if s else LF, RP if s else LP) * basis(dir, Vector3.DOWN).inverse()); arm_over.append(arm0[s].inverse() * Quaternion(0, 1, 0, 0) * arm0[s])
		leg0 = basis(Vector3.DOWN, Vector3.FORWARD).inverse(); leg_over = leg0.inverse() * Quaternion(0, 1, 0, 0) * leg0
		# Clips. A key turns a bone against its parent; here it becomes a turn from the rest pose, which blends just the same and needs no rest pose later on
		var chain := [["Hips", ""]]
		for s: String in ["Left", "Right"]: chain.append_array([[s + "UpLeg", "Hips"], [s + "Leg", s + "UpLeg"], [s + "Foot", s + "Leg"], [s + "ToeBase", s + "Foot"]])
		var C := Quaternion(Vector3.RIGHT, -PI / 2); var pre: Array[Quaternion] = []; var post: Array[Quaternion] = []
		for c: Array in chain: pre.append(C if c[1] == "" else q[c[1]]); post.append((q[c[0]] as Quaternion).inverse()); orig.append((pre[-1] * q4(d.ghosts[c[0]]) * post[-1]).normalized())
		for n: String in ["Idle", "Walk", "Run"]:
			var c: Dictionary = d.clips[n]; length.append(c.duration); times.append(c.times); var N := times[-1].size(); var k: Array[Quaternion] = []; k.resize(N * 9); var h := PackedVector3Array()
			for j in 9:
				var f: PackedFloat32Array = c.tracks[chain[j][0] + ".quaternion"]
				for i in N: k[i * 9 + j] = (pre[j] * Quaternion(f[i * 4], f[i * 4 + 1], f[i * 4 + 2], f[i * 4 + 3]) * post[j]).normalized()
			var f: PackedFloat32Array = c.tracks["Hips.position"]
			for i in N: h.append(Vector3(f[i * 3], f[i * 3 + 2], -f[i * 3 + 1]) * 0.01)
			keys.append(k); hips.append(h)

static var _rest: Rest
static func rest() -> Rest:
	if _rest == null: _rest = Rest.new()
	return _rest
## The poses by number, as replays keep them
static func pose_names() -> Array: return rest().names

const CLIPS := {"Idle": 0, "Walk": 1, "Run": 2}
const FALLS := {"limp": true, "limpFront": true, "back": true}
const AIMS := {"aim": true, "kneel": true, "prone": true, "launch": true}
const CUTS := {"dash": true, "knife": true, "stab": true}

var kit: Kitted
var root: Node3D
var rifle: Node3D
var launcher: Node3D
var round: Node3D
var pose := "ready": set = _set_pose
## Up or down angle to the target, and a kick after each shot
var pitch := 0.0
var kick := 0.0
## Launcher in his hands instead of on his back
var tube := false
## Moves the free hands: a wave, first aid, crawling
var busy := ""
## Ground height under each foot against the middle, set by the owner when it matters
var feet := PackedFloat64Array([0.0, 0.0])
var lie: float: get = _lie

# Where he is on his way to, and where he is now: hip, hip turn, chest, head, feet with their turns, weapon and its turn, free hands, then hold, legs, drop, lie
var _to: Array; var _hip: Vector3; var _hip_r: Vector3; var _chest: Vector3; var _head: Vector3; var _fl: Vector3; var _fl_r: Vector3; var _fr: Vector3; var _fr_r: Vector3; var _gun: Vector3; var _gun_r: Vector3; var _hl: Vector3; var _hr: Vector3; var _k: Vector4
var _since := 0.0; var _rate := 8.5; var _aiming := false; var _ready := true; var _cut := false
var _t := 0.0; var _look := 0.0; var _look_to := 0.0
# The clips. Each plays on by itself; a change fades one out while the other fades in
var _clip := 0; var _now := 0.0; var _order: Array[int] = [0]; var _time := PackedFloat64Array([0, 0, 0]); var _pace := PackedFloat64Array([1, 1, 1]); var _eff := PackedFloat64Array([1, 1, 1]); var _on: Array[bool] = [true, true, true]; var _fade := PackedInt32Array([0, 0, 0]); var _f0 := PackedFloat32Array([0, 0, 0]); var _f1 := PackedFloat32Array([0, 0, 0])
var _g: Array[Quaternion] = []; var _gp: Vector3
# Weapons, in the figure's space
var _rp := Vector3.ZERO; var _rq := Quaternion.IDENTITY; var _lp := Vector3.ZERO; var _lq := Quaternion.IDENTITY; var _blade: Node3D
var _o: Rest; var _s1: Vector3; var _s2: Vector3; var _s3: Vector3; var _s4: Vector3; var _s5: Vector3; var _rows: PackedVector4Array

func _init(k: Kitted) -> void:
	_t = Rand.any() * 9.0; kit = k; root = k; rifle = k.gun; launcher = k.launcher; round = k.round; _o = rest(); var s := _o.spine; _s1 = s[0]; _s2 = s[1]; _s3 = s[2]; _s4 = s[3]; _s5 = s[4]; _g.assign(_o.orig); _rows = Kitted.rows
	_to = _o.poses.ready; snap(); _mix(_t)
	if k.row >= 0:
		for i in 46: _rows[k.row * Kitted.WIDE + i] = _o.start[i]
		Kitted.stale = true

func _set_pose(p: String) -> void:
	if p == pose: return
	pose = p; _to = _o.poses[p]; _since = 0.0; _rate = 7.0 if FALLS.has(p) else 8.5; _aiming = AIMS.has(p); _ready = p == "ready"; _cut = CUTS.has(p)
func _lie() -> float: return _k.w
## Straight into the pose, for someone who was not seen getting there
func snap() -> void:
	var T := _to; _hip = T[0]; _hip_r = T[1]; _chest = T[2]; _head = T[3]; _fl = T[4]; _fl_r = T[5]; _fr = T[6]; _fr_r = T[7]; _gun = T[8]; _gun_r = T[9]; _hl = T[10]; _hr = T[11]; _k = T[12]; _since = 9.0
## Fewer triangles further off
func detail(distance: float) -> void: kit.lod(distance)

## Legs play this clip at this pace; a negative one walks backwards.
func legs(name: String, pace := 1.0) -> void:
	var a: int = CLIPS[name]
	if a == _clip: _pace[a] = pace; return
	if not _on[a] or pace == 0.0 or not _order.has(a) or _eff[a] < 0.05: _time[a] = 0.0; _fade[a] = 0
	_pace[a] = pace; _on[a] = true; _fade[a] = 1; _f0[a] = _now; _f1[a] = _now + 0.22
	if not _order.has(a): _order.append(a)
	_fade[_clip] = -1; _f0[_clip] = _now; _f1[_clip] = _now + 0.22; _clip = a

## Moves the clips on and leaves the hips and legs of the moment in _g and _gp
func _mix(dt: float) -> void:
	_now += dt; var sum := 0.0
	for a in _order:
		if not _on[a]: _eff[a] = 0.0; continue
		var t := _time[a]; var d := dt * _pace[a]; var D := _o.length[a]
		if d != 0.0:
			t += d
			if t >= D or t < 0.0: t -= D * floorf(t / D)
			_time[a] = t
		var w := 1.0; var f := _fade[a]
		if f != 0:
			var t0 := _f0[a]; var t1 := _f1[a]; w = clampf((_now - t0) / (t1 - t0), 0.0, 1.0)
			if f < 0: w = 1.0 - w
			if _now > t1:
				_fade[a] = 0
				if w == 0.0: _on[a] = false
		_eff[a] = w
		if w <= 0.0: continue
		var T := _o.times[a]; var n := T.size(); var i := mini(int(t * 30.0), n - 1)
		while i > 0 and t < T[i]: i -= 1
		while i < n - 1 and t >= T[i + 1]: i += 1
		var j := mini(i + 1, n - 1); var u := (t - T[i]) / (T[j] - T[i]) if j > i else 0.0; var K: Array[Quaternion] = _o.keys[a]; var H := _o.hips[a]; var h := H[i].lerp(H[j], u); i *= 9; j *= 9
		if sum == 0.0:
			sum = w; _gp = h
			for m in 9: _g[m] = K[i + m].slerp(K[j + m], u)
		else:
			sum += w; var x := w / sum; _gp = _gp.lerp(h, x)
			for m in 9: _g[m] = _g[m].slerp(K[i + m].slerp(K[j + m], u), x)
	if sum < 0.999999:
		_gp = _gp.lerp(Vector3.ZERO, 1.0 - sum)
		for m in 9: _g[m] = _g[m].slerp(_o.orig[m], 1.0 - sum)

## `far`: too distant to notice, so only the pose changes and the legs hold still
func update(dt: float, far := false) -> void:
	if _since < 3.5: # by then there is nothing left to move
		_since += dt; var T := _to
		if _since >= 3.5: snap()
		else: var k := 1.0 - exp(-dt * _rate); _hip = _hip.lerp(T[0], k); _hip_r = _hip_r.lerp(T[1], k); _chest = _chest.lerp(T[2], k); _head = _head.lerp(T[3], k); _fl = _fl.lerp(T[4], k); _fl_r = _fl_r.lerp(T[5], k); _fr = _fr.lerp(T[6], k); _fr_r = _fr_r.lerp(T[7], k); _gun = _gun.lerp(T[8], k); _gun_r = _gun_r.lerp(T[9], k); _hl = _hl.lerp(T[10], k); _hr = _hr.lerp(T[11], k); _k = _k.lerp(T[12], k)
	_t += dt; kick *= exp(-dt * 22.0); var L := _k.y; var t := _t
	if far and L > 0.99: return
	if L > 0.01: _mix(dt)
	var O := _o; var hold := _k.x; var row := kit.row; var still := _clip == 0
	var hq := Quaternion.from_euler(_hip_r); var hp := _hip; var f0 := _fl; var f1 := _fr; var t0: Quaternion; var t1: Quaternion
	if L < 0.999999: t0 = Quaternion.from_euler(_fl_r); t1 = Quaternion.from_euler(_fr_r)
	if L > 0.01: # follow the clip: hips, and down each leg to the foot
		var c := _g[0]
		if row >= 0:
			var a := c * _g[1]; var b := a * _g[2]; var e := c * O.thigh[0] + _gp + a * O.shin[0] + b * O.foot[0]; f0 = f0.lerp(e, L); b *= _g[3]; t0 = b if L >= 0.999999 else t0.slerp(b, L)
			a = c * _g[5]; b = a * _g[6]; e = c * O.thigh[1] + _gp + a * O.shin[1] + b * O.foot[1]; f1 = f1.lerp(e, L); b *= _g[7]; t1 = b if L >= 0.999999 else t1.slerp(b, L)
		hp = hp.lerp(_gp, L); hq = c if L >= 0.999999 else hq.slerp(c, L)
	var drop := _k.z; var up := 1.0 - _k.w; hp.y -= drop
	if drop > 0.12: hp.z += drop * 0.35
	var g0 := clampf(feet[0], -0.4, 0.4); var g1 := clampf(feet[1], -0.4, 0.4); f0.y += g0 * up; f1.y += g1 * up; hp.y += minf(0.0, minf(g0, g1)) * up * 0.9
	# Trunk
	if still and (_look_to == 0.0 or Rand.any() < dt * 0.35): _look_to = (Rand.any() - 0.5) * 1.5
	_look += ((_look_to if _ready and still else 0.0) - _look) * minf(1.0, dt * 2.5); var tilt := pitch if _aiming else 0.0; var look := _look
	var cq := Quaternion.from_euler(Vector3(_chest.x + sin(t * 1.7) * 0.012 + tilt * 0.55, _chest.y + look * 0.25, _chest.z)); var s1 := hq.slerp(cq, 1.0 / 3.0); var s2 := hq.slerp(cq, 2.0 / 3.0)
	var p1 := hp + hq * _s1; var p2 := p1 + s1 * _s2; var cp := p2 + s2 * _s3
	# Weapon
	var gq := Quaternion.from_euler(Vector3(_gun_r.x + (pitch if tube or _aiming else 0.0) + kick * 0.035, _gun_r.y, _gun_r.z)); var gp := Vector3(cp.x + _gun.x, maxf(cp.y + _gun.y, 0.03), cp.z + _gun.z + kick * 0.03)
	if _aiming and pitch != 0.0: gp.y += sin(pitch) * 0.3; gp.z += (1.0 - cos(pitch)) * 0.25
	if tube:
		_lp = gp; _lq = gq
		if rifle.visible: _rp = cq * Vector3(0.27, -0.12, 0.16) + cp; _rq = cq * SLUNG
	else:
		_rp = gp; _rq = gq
		if launcher.visible: _lp = cq * Vector3(0.19, 0.02, 0.31) + cp; _lq = cq * SLUNG2
	if row < 0: return # nobody is looking, and the limbs change nothing else
	# Arms. Two bones reach from the shoulder for the hand's place and bend towards a pole; the turn within that plane is put on by half angles
	var R := _rows; var o := row * Kitted.WIDE; var arms := hold > 0.02; var low: Quaternion; var to: Vector3; var held := kit.tube_hold if tube else kit.gun_hold
	for s in 2:
		var l := s == 0; var sx := s * 2 - 1; var sh := cp + cq * O.arm[s]; to = _hl if l else _hr
		if busy != "":
			if busy == "wave" and l: to = Vector3(-0.34 + sin(t * 5.0) * 0.16, 0.6, 0.62 - cos(t * 5.0) * 0.06)
			elif busy == "work": to.x += sin(t * (6.1 if l else 7.3)) * 0.05; to.y += sin(t * (8.3 if l else 5.7)) * 0.045
			elif busy == "crawl": var a := t * 2.6 + (0.0 if l else PI); to.z -= sin(a) * 0.16; to.y += maxf(0.0, cos(a)) * 0.09
		if arms: to = to.lerp(gq * held[1 - s] + gp, hold)
		var pole := Vector3(sx * 0.9, -0.7, 0) if _k.w > 0.6 else Vector3(sx * (0.35 if l else 0.75), -1, 0.25)
		var u := to - sh; var D := u.length(); var is_ := D
		if D > (ARM1 + ARM2) * 0.995: is_ = (ARM1 + ARM2) * 0.995; to = sh + u * (is_ / D); D = is_
		D = maxf(D, ARM2 - ARM1 + 0.02); u = u.normalized(); var v := pole - u * pole.dot(u)
		if v.length_squared() < 1e-6: v = Vector3(u.y, -u.x, 0.01)
		v = v.normalized(); var x := (ARM1 * ARM1 - ARM2 * ARM2 + D * D) / (2.0 * D); var h := sqrt(maxf(0.0, ARM1 * ARM1 - x * x)); var n := u.cross(v); var pl := Quaternion(Basis(n, u, v)) * O.arm0[s]
		var c := sqrt(0.5 + 0.5 * x / sqrt(x * x + h * h)); var i := sqrt(1.0 - c * c); var upper := Quaternion(n.x * i, n.y * i, n.z * i, c) * pl
		if x < 0.0: upper *= O.arm_over[s]
		x = is_ - x; c = sqrt(0.5 + 0.5 * x / sqrt(x * x + h * h)); i = -sqrt(1.0 - c * c); low = Quaternion(n.x * i, n.y * i, n.z * i, c) * pl
		if x < 0.0: low *= O.arm_over[s]
		var el := sh + upper * O.fore[s]; var ha := el + low * O.hand[s]; var b := o + 12 + s * 14
		R[b] = Vector4(upper.x, upper.y, upper.z, upper.w); R[b + 1] = Vector4(sh.x, sh.y, sh.z, 1); R[b + 2] = Vector4(low.x, low.y, low.z, low.w); R[b + 3] = Vector4(el.x, el.y, el.z, 1)
		if arms: low = low.slerp(gq * O.grip[s], hold) if hold < 0.999999 else gq * O.grip[s]
		R[b + 4] = Vector4(low.x, low.y, low.z, low.w); R[b + 5] = Vector4(ha.x, ha.y, ha.z, 1)
	# The knife in his right fist: low and to are still those of the right arm
	if _cut and _blade == null: _blade = kit.knife()
	if _blade:
		_blade.visible = _cut and hold < 0.4
		if _blade.visible: var a := low * Vector3.RIGHT; _blade.position = to + a * 0.085; _blade.quaternion = Quaternion(Vector3.FORWARD, a.lerp(Vector3.FORWARD, 0.55).normalized())
	# Legs
	var ahead := hq * Vector3.FORWARD
	for s in 2:
		var from := hp + hq * O.thigh[s]; to = f1 if s else f0; var pole := ahead; pole.x += (s * 2 - 1) * 0.28 * (1.0 - L * 0.6)
		if busy == "crawl": to.z -= maxf(0.0, sin(t * 2.6 + (0.0 if s else PI))) * 0.14
		var u := to - from; var D := u.length(); var is_ := D
		if D > (LEG1 + LEG2) * 0.995: is_ = (LEG1 + LEG2) * 0.995; D = is_
		D = maxf(D, LEG2 - LEG1 + 0.02); u = u.normalized(); var v := pole - u * pole.dot(u)
		if v.length_squared() < 1e-6: v = Vector3(u.y, -u.x, 0.01)
		v = v.normalized(); var x := (LEG1 * LEG1 - LEG2 * LEG2 + D * D) / (2.0 * D); var h := sqrt(maxf(0.0, LEG1 * LEG1 - x * x)); var n := u.cross(v); var pl := Quaternion(Basis(n, u, v)) * O.leg0
		var c := sqrt(0.5 + 0.5 * x / sqrt(x * x + h * h)); var i := sqrt(1.0 - c * c); var upper := Quaternion(n.x * i, n.y * i, n.z * i, c) * pl
		if x < 0.0: upper *= O.leg_over
		x = is_ - x; c = sqrt(0.5 + 0.5 * x / sqrt(x * x + h * h)); i = -sqrt(1.0 - c * c); low = Quaternion(n.x * i, n.y * i, n.z * i, c) * pl
		if x < 0.0: low *= O.leg_over
		var kn := from + upper * O.shin[s]; var an := kn + low * O.foot[s]; var turn := t1 if s else t0; var tp := an + turn * O.toe[s]; var tq := turn
		if L > 0.01: tq = turn * (_g[4 + s * 4] if L >= 0.999999 else Quaternion.IDENTITY.slerp(_g[4 + s * 4], L))
		var b := o + 18 + s * 14; R[b] = Vector4(upper.x, upper.y, upper.z, upper.w); R[b + 1] = Vector4(from.x, from.y, from.z, 1); R[b + 2] = Vector4(low.x, low.y, low.z, low.w); R[b + 3] = Vector4(kn.x, kn.y, kn.z, 1); R[b + 4] = Vector4(turn.x, turn.y, turn.z, turn.w); R[b + 5] = Vector4(an.x, an.y, an.z, 1); R[b + 6] = Vector4(tq.x, tq.y, tq.z, tq.w); R[b + 7] = Vector4(tp.x, tp.y, tp.z, 1)
	# Trunk and weapons
	var nd := Quaternion.from_euler(Vector3(_head.x + tilt * 0.8, _head.y + look, _head.z)); var nk := cq.slerp(nd, 0.45); var np := cp + cq * _s4; var dp := np + nk * _s5
	R[o] = Vector4(hq.x, hq.y, hq.z, hq.w); R[o + 1] = Vector4(hp.x, hp.y, hp.z, 1); R[o + 2] = Vector4(s1.x, s1.y, s1.z, s1.w); R[o + 3] = Vector4(p1.x, p1.y, p1.z, 1); R[o + 4] = Vector4(s2.x, s2.y, s2.z, s2.w); R[o + 5] = Vector4(p2.x, p2.y, p2.z, 1); R[o + 6] = Vector4(cq.x, cq.y, cq.z, cq.w); R[o + 7] = Vector4(cp.x, cp.y, cp.z, 1); R[o + 8] = Vector4(nk.x, nk.y, nk.z, nk.w); R[o + 9] = Vector4(np.x, np.y, np.z, 1); R[o + 10] = Vector4(nd.x, nd.y, nd.z, nd.w); R[o + 11] = Vector4(dp.x, dp.y, dp.z, 1)
	R[o + 40] = Vector4(_rq.x, _rq.y, _rq.z, _rq.w); R[o + 41] = Vector4(_rp.x, _rp.y, _rp.z, 1.0 if rifle.visible else 0.0)
	if launcher.visible: var lq := Vector4(_lq.x, _lq.y, _lq.z, _lq.w); R[o + 42] = lq; R[o + 43] = Vector4(_lp.x, _lp.y, _lp.z, 1); R[o + 44] = lq; R[o + 45] = Vector4(_lp.x, _lp.y, _lp.z, 1.0 if round.visible else 0.0)
	else: R[o + 43] = Vector4.ZERO; R[o + 45] = Vector4.ZERO
	Kitted.stale = true

static var SLUNG := Quaternion.from_euler(Vector3(1.45, 0, -0.12))
static var SLUNG2 := Quaternion.from_euler(Vector3(1.2, 0, -0.55))

## Where shots leave the weapon, in the world. His size does not count.
func muzzle() -> PackedFloat64Array:
	var g := (_lq * kit.tube_hold[2] + _lp) if tube else (_rq * kit.gun_hold[2] + _rp); var w := root.quaternion * g; var p := root.position; return PackedFloat64Array([float(w.x) + p.x, float(w.y) + p.y, float(w.z) + p.z])
func dispose() -> void: kit.dispose()
