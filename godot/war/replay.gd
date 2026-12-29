class_name Replay
## Strike replays, the part that needs no picture: a tape of the last few seconds, how good a hit was, how time slows round it, and where the camera goes.
## Nothing here touches the game. replay_stage.gd fills the tape from a running game and puts it back on screen.

## Samples a second, seconds kept, things followed at once, loose pieces of buildings, and effects set off
const RATE := 30
const SECONDS := 12
const SLOTS := 256
const BITS := 40000
const MARKS := 6144
## Game seconds kept before and after a hit, and how many hits are kept for a mission
const BEFORE := 3.0
const AFTER := 2.4
const KEEP := 3
## The tape and every kept hit together never take more than this many bytes. All of it is set aside at the start.
const LIMIT := 12e6
## Pieces recorded in any one sample
const PER := 400
## Further than this between two samples is a jump, not a flight: a missile covers 14 m
const JUMP := 30.0

class Pose:
	var p := PackedFloat64Array([0, 0, 0]); var q := Quaternion.IDENTITY; var aux := 0
	## One of the four small numbers kept beside a place
	func byte(i: int) -> int: return (aux >> (i * 8)) & 255
static func pack(a: int, b := 0, c := 0, d := 0) -> int: return (a & 255) | (b & 255) << 8 | (c & 255) << 16 | (d & 255) << 24

## Samples in bulk arrays. The tape runs round and round in one of these; a kept hit is a short stretch copied into another.
## Each sample has arrays of its own that begin as those of the sample before, so whatever has not moved needs no writing. A finished sample is never written to again, so a kept hit can simply hold on to it.
class Frames:
	var n: int; var bit_max: int; var mark_max: int
	var time := PackedFloat64Array(); var pos: Array = []; var rot: Array = []; var aux: Array = []; var on: Array = []
	var bit_at := PackedInt64Array(); var bit_n := PackedInt32Array(); var bit_code := PackedInt64Array(); var bit_pos := PackedVector3Array(); var bit_rot := PackedVector4Array(); var bits := 0
	var mark_t := PackedFloat64Array(); var mark_kind := PackedByteArray(); var mark_a := PackedVector3Array(); var mark_b := PackedVector3Array(); var mark_c := PackedVector3Array(); var marks := 0
	## Samples ever written; the last n of them are still here
	var head := 0
	## The sample being written: places, turns, small numbers, and which slots have something in them
	var P: PackedVector3Array; var R: PackedVector4Array; var A: PackedInt32Array; var O: PackedByteArray
	var _t := NAN; var _i := 0; var _none := PackedByteArray()
	func _init(samples: int, bit_room: int, mark_room: int) -> void:
		n = samples; bit_max = bit_room; mark_max = mark_room; _none.resize(SLOTS); time.resize(n); bit_at.resize(n); bit_n.resize(n); bit_code.resize(bit_max); bit_pos.resize(bit_max); bit_rot.resize(bit_max); mark_t.resize(mark_max); mark_kind.resize(mark_max); mark_a.resize(mark_max); mark_b.resize(mark_max); mark_c.resize(mark_max)
		for i in n: var p := PackedVector3Array(); var r := PackedVector4Array(); var a := PackedInt32Array(); var o := PackedByteArray(); p.resize(SLOTS); r.resize(SLOTS); a.resize(SLOTS); o.resize(SLOTS); pos.append(p); rot.append(r); aux.append(a); on.append(o)
	var bytes: int:
		get: return n * (SLOTS * (12 + 16 + 4 + 1) + 8 + 8 + 4) + bit_max * (8 + 12 + 16) + mark_max * (8 + 1 + 36)
	var tail: int:
		get: return maxi(0, head - n)
	var from: float:
		get: return time[tail % n] if head else 0.0
	var to: float:
		get: return time[(head - 1) % n] if head else 0.0
	func clear() -> void: head = 0; bits = 0; marks = 0; _t = NAN

	## Start the next sample. Everything is absent from it until put there.
	func begin(t: float) -> void:
		var i := head % n
		if head: P = P.duplicate(); R = R.duplicate(); A = A.duplicate()
		else: P = PackedVector3Array(); P.resize(SLOTS); R = PackedVector4Array(); R.resize(SLOTS); A = PackedInt32Array(); A.resize(SLOTS)
		O = _none.duplicate(); O[0] = 0; pos[i] = P; rot[i] = R; aux[i] = A; on[i] = O; time[i] = t; bit_at[i] = bits; bit_n[i] = 0; head += 1; _t = NAN
	func put(slot: int, p: Vector3, q: Quaternion, small := 0) -> void: P[slot] = p; R[slot] = Vector4(q.x, q.y, q.z, q.w); A[slot] = small; O[slot] = 1
	## What says which piece it is and how big, to the nearest 2 cm
	static func code(key: int, sx: float, sy: float, sz: float) -> int: return key | mini(255, int(sx * 50 + 0.5)) << 16 | mini(255, int(sy * 50 + 0.5)) << 24 | mini(255, int(sz * 50 + 0.5)) << 32
	## One loose piece in this sample
	func bit(c: int, p: Vector3, q: Quaternion) -> void:
		var f := (head - 1) % n
		if bit_n[f] >= PER: return
		bit_n[f] += 1; var i := bits % bit_max; bits += 1; bit_code[i] = c; bit_pos[i] = p; bit_rot[i] = Vector4(q.x, q.y, q.z, q.w)
	## Something was set off: an explosion, a shot, a puff of dust.
	func mark(t: float, kind: int, a: Vector3, b := Vector3.ZERO, c := Vector3.ZERO) -> void: var m := marks % mark_max; marks += 1; mark_t[m] = t; mark_kind[m] = kind; mark_a[m] = a; mark_b[m] = b; mark_c[m] = c

	## The last sample at or before t, or the first there is
	func at(t: float) -> int:
		if t == _t: return _i
		var a := tail; var b := head - 1
		while a < b:
			var m := (a + b + 1) >> 1
			if time[m % n] <= t: a = m
			else: b = m - 1
		_t = t; _i = a; return a
	## Where something was at time t, on a smooth curve through the samples. False when it was not there. Something about to vanish carries on the way it was going.
	func pose(slot: int, t: float, out: Pose) -> bool:
		if head == 0: return false
		var i := at(t); var ia := i % n
		if on[ia][slot] == 0: return false
		var low := tail; var next: bool = i + 1 < head and on[(i + 1) % n][slot] == 1; var last: bool = i - 1 >= low and on[(i - 1) % n][slot] == 1; var ta := time[ia]; var a: Vector3 = pos[ia][slot]; var ra: Vector4 = rot[ia][slot]; var P_ := out.p
		out.q = Quaternion(ra.x, ra.y, ra.z, ra.w); out.aux = aux[ia][slot]; P_[0] = a.x; P_[1] = a.y; P_[2] = a.z; var e := t - ta
		if e <= 0: return true
		var z := a; var tz := 0.0
		if last: var iz := (i - 1) % n; z = pos[iz][slot]; tz = time[iz]; last = z.distance_to(a) < JUMP
		if not next:
			if last and i + 1 < head:
				var k := e / (ta - tz); P_[0] += (a.x - z.x) * k; P_[1] += (a.y - z.y) * k; P_[2] += (a.z - z.z) * k
			return true
		var ib := (i + 1) % n; var b: Vector3 = pos[ib][slot]; var tb := time[ib]; var h := tb - ta; var f := minf(1, e / h)
		if a.distance_to(b) > JUMP: return true # put somewhere else, not flown there
		var ic := (i + 2) % n; var c := b; var tc := 0.0; var more: bool = i + 2 < head and on[ic][slot] == 1
		if more: c = pos[ic][slot]; tc = time[ic]; more = b.distance_to(c) < JUMP
		var f2 := f * f; var f3 := f2 * f; var h0 := 2 * f3 - 3 * f2 + 1; var h1 := f3 - 2 * f2 + f; var h2 := 3 * f2 - 2 * f3; var h3 := f3 - f2; var ka := h / (tb - tz) if last else 1.0; var kb := h / (tc - ta) if more else 1.0
		if not last: z = a
		if not more: c = b
		P_[0] = h0 * a.x + h1 * (b.x - z.x) * ka + h2 * b.x + h3 * (c.x - a.x) * kb; P_[1] = h0 * a.y + h1 * (b.y - z.y) * ka + h2 * b.y + h3 * (c.y - a.y) * kb; P_[2] = h0 * a.z + h1 * (b.z - z.z) * ka + h2 * b.z + h3 * (c.z - a.z) * kb
		out.q = blend(ra, rot[ib][slot], f); return true
	static func blend(a: Vector4, b: Vector4, f: float) -> Quaternion: var v := (a * (1 - f) + b * (-f if a.dot(b) < 0 else f)).normalized(); return Quaternion(v.x, v.y, v.z, v.w)
	## Every loose piece in the air at time t: how many, with their numbers, places, turns and sizes left in these
	var piece_key := PackedInt32Array(); var piece_at := PackedVector3Array(); var piece_turn: Array[Quaternion] = []; var piece_size := PackedVector3Array()
	func pieces(t: float) -> int:
		piece_key.clear(); piece_at.clear(); piece_turn.clear(); piece_size.clear()
		if head == 0: return 0
		var i := at(t); var a0 := bit_at[i % n]; var N := bit_n[i % n]; var more := i + 1 < head; var b0 := bit_at[(i + 1) % n] if more else 0; var k := 0.0; var where := {}
		if a0 < bits - bit_max: return 0
		if more:
			k = clampf((t - time[i % n]) / (time[(i + 1) % n] - time[i % n]), 0, 1)
			for j in bit_n[(i + 1) % n]: var w := (b0 + j) % bit_max; where[bit_code[w] & 65535] = w
		for j in N:
			var a := (a0 + j) % bit_max; var c := bit_code[a]; var b: int = where.get(c & 65535, a); piece_key.append(c & 65535); piece_at.append(bit_pos[a].lerp(bit_pos[b], k)); piece_turn.append(blend(bit_rot[a], bit_rot[b], k)); piece_size.append(Vector3((c >> 16) & 255, (c >> 24) & 255, (c >> 32) & 255) / 50.0)
		return N
	## The first effect after t, counted from the start of the tape. What was set off after a, up to and including b, is after(a) to after(b), each found at its number modulo mark_max.
	func after(t: float) -> int:
		var a := maxi(0, marks - mark_max); var b := marks
		while a < b:
			var m := (a + b) >> 1
			if mark_t[m % mark_max] > t: b = m
			else: a = m + 1
		return a

	## A stretch of a ring, as one array
	static func _cut(from_: Variant, at_: int, many: int, size: int, to_: Variant) -> void:
		var a := at_ % size; var first := mini(many, size - a); to_.append_array(from_.slice(a, a + first))
		if many > first: to_.append_array(from_.slice(0, many - first))
	## Copy the stretch from a to b out of a tape.
	func take(o: Frames, a: float, b: float) -> void:
		clear()
		if o.head == 0: return
		var last := mini(o.head - 1, o.at(b) + 1); var i := maxi(o.at(a), last - n + 1); var co := PackedInt64Array(); var ps := PackedVector3Array(); var rs := PackedVector4Array()
		while i <= last:
			var s := i % o.n; var d := head % n; head += 1; time[d] = o.time[s]; pos[d] = o.pos[s]; rot[d] = o.rot[s]; aux[d] = o.aux[s]; on[d] = o.on[s]; bit_at[d] = bits; var N := o.bit_n[s]
			if o.bit_at[s] < o.bits - o.bit_max or bits + N > bit_max: N = 0
			bit_n[d] = N; bits += N; i += 1
			if N: _cut(o.bit_code, o.bit_at[s], N, o.bit_max, co); _cut(o.bit_pos, o.bit_at[s], N, o.bit_max, ps); _cut(o.bit_rot, o.bit_at[s], N, o.bit_max, rs)
		co.resize(bit_max); ps.resize(bit_max); rs.resize(bit_max); bit_code = co; bit_pos = ps; bit_rot = rs
		var lo := o.after(a); marks = mini(mark_max, o.after(b) - lo); var l := []
		for x in [[o.mark_t, PackedFloat64Array()], [o.mark_kind, PackedByteArray()], [o.mark_a, PackedVector3Array()], [o.mark_b, PackedVector3Array()], [o.mark_c, PackedVector3Array()]]: _cut(x[0], lo, marks, o.mark_max, x[1]); x[1].resize(mark_max); l.append(x[1])
		mark_t = l[0]; mark_kind = l[1]; mark_a = l[2]; mark_b = l[3]; mark_c = l[4]
static func tape() -> Frames: return Frames.new(RATE * SECONDS, BITS, MARKS)

# ------------------------------------------------------------ how good it was

## What is known about a hit, a trick or a gap once the dust has settled
class Hit:
	var how := "strike" # strike, drop, shot, trick, gap, gate
	var t := 0.0; var at := PackedFloat64Array([0, 0, 0]) # game time, and where
	var by := -1 # slot of what did it, or -1
	var size := 0.0 # biggest charge that went off
	var worth := 0.0; var vehicles := 0; var men := 0 # worth of the vehicles, and how many people
	var speed := 0.0 # metres a second on arrival
	var far := 0.0 # metres flown, fallen or fired
	var gap := INF # narrowest way through just before, in metres; INF in the open
	var moving := 0.0 # how fast the target was going
	var fell := 0.0 # cubic metres of building brought down
	var pts := 0.0 # points for a trick
	var spoilt := false # one of ours was caught, or the quad crashed straight after
	func copy() -> Hit: var h := Hit.new(); h.how = how; h.t = t; h.at = at.duplicate(); h.by = by; h.size = size; h.worth = worth; h.vehicles = vehicles; h.men = men; h.speed = speed; h.far = far; h.gap = gap; h.moving = moving; h.fell = fell; h.pts = pts; h.spoilt = spoilt; return h
static func ease_(a: float, b: float, v: float) -> float: var t := clampf((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
## How much there is to see. 0 is not worth keeping.
static func rate(h: Hit) -> float:
	var tight := 1 + 0.6 * clampf((5 - h.gap) / 4.4, 0, 1)
	if h.how == "trick" or h.how == "gap" or h.how == "gate": return (h.pts + (60 if h.how == "gate" else 0)) * (1 + 0.6 * clampf(h.speed / 30, 0, 1)) * tight * (0.3 if h.spoilt else 1.0)
	if h.spoilt: return 0
	var n := h.vehicles + h.men; var base := h.worth + h.men * 40 + 24 * sqrt(h.fell)
	if base <= 0: return 0
	var quick := 0.5 * clampf(h.speed / 40, 0, 1) if h.how == "strike" else 0.0; var far := 0.3 * clampf(h.far / (900.0 if h.how == "strike" else 90.0 if h.how == "drop" else 1200.0), 0, 1)
	return base * (1 + 0.15 * clampf(n - 1, 0, 6)) * (1 + quick) * (1 + far) * (tight if h.how == "strike" else 1.0) * (1 + 0.5 * clampf(h.moving / 12, 0, 1))
## One kept hit
class Clip:
	var frames := Frames.new(ceili((BEFORE + AFTER) * RATE) + 6, int(BITS * 0.6), MARKS / 3); var hit := Hit.new(); var score := 0.0; var who: Array = []; var seen := false # who: what sat in each slot at the time
	func _init() -> void: who.resize(SLOTS)
## The best few of a mission, best first. Room for them is set aside once and used again.
class Best:
	var all: Array[Clip] = []
	func _init() -> void:
		for i in KEEP: all.append(Clip.new())
	var list: Array[Clip]:
		get:
			var l: Array[Clip] = []
			for c in all: # the first of two equals stays first
				if c.score <= 0: continue
				var i := 0
				while i < l.size() and l[i].score >= c.score: i += 1
				l.insert(i, c)
			return l
	var bytes: int:
		get: return all.reduce(func(s: int, c: Clip) -> int: return s + c.frames.bytes, 0)
	## Somewhere to put a hit this good, giving up the weakest; null when all are better.
	func room(score: float) -> Clip:
		var w := all[0]
		for c in all:
			if c.score < w.score: w = c
		return w if score > w.score else null
	func clear() -> void:
		for c in all: c.score = 0; c.seen = false; c.who.fill(null); c.frames.clear()

# ------------------------------------------------------------ time

const SLOW := 0.25
## Game seconds that pass in one second on screen, u game seconds after the hit
static func pace(u: float, big := false) -> float: return SLOW + (1 - SLOW) * ease_(-0.2, -0.65, u) if u < 0 else SLOW + ((1.0 if big else 0.7) - SLOW) * ease_(0.2, 0.55 if big else 0.7, u)
## Screen time against game time: quick up to the hit, very slow through it, then letting go. About five seconds.
class Timeline:
	const STEP := 1.0 / 120
	var u := PackedFloat64Array(); var big := false; var chased := true
	func _init(before: float, after: float, large := false, chase := true) -> void:
		big = large; chased = chase; var a := 0.0; var s := 0.0
		while s < 2.3 and a > -before: a -= Replay.pace(a - 1e-6, big) * STEP; s += STEP
		a = maxf(a, -before); var post := 0.0
		for k in 2000:
			u.append(a)
			if a >= after or post > (3.1 if big else 2.7): break
			if a >= 0: post += STEP
			a = minf(after, a + Replay.pace(a, big) * STEP)
	var length: float:
		get: return (u.size() - 1) * STEP
	var first: float:
		get: return u[0]
	var last: float:
		get: return u[-1]
	## Game seconds from the hit, s seconds into the replay
	func at(s: float) -> float: var f := clampf(s / STEP, 0, u.size() - 1); var i := mini(u.size() - 2, floori(f)); return u[0] if i < 0 else u[i] + (u[i + 1] - u[i]) * (f - i)
	func shot(v: float) -> String: return "chase" if v < -0.28 and chased else "side" if v < 0.4 else "orbit"

# ------------------------------------------------------------ camera

## What a camera has to keep out of
class Solid:
	func ground(_x: float, _z: float) -> float: return 0.0
	## Whether a ball touches the ground or anything built
	func hits(_p: PackedFloat64Array, _r: float) -> bool: return false
	## Share of the way from a to b before something is in the way, 1 for none. Leaves only count when asked.
	func clear(_a: PackedFloat64Array, _b: PackedFloat64Array, _leaves := false) -> float: return 1.0
## Room kept round the lens
const LENS := 0.22
class View:
	var p := PackedFloat64Array([0, 0, 0]); var look := PackedFloat64Array([0, 0, 0]); var fov := 50.0; var shot := "chase"
static func v3(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
static func far(a: PackedFloat64Array, b: PackedFloat64Array) -> float: var x := a[0] - b[0]; var y := a[1] - b[1]; var z := a[2] - b[2]; return sqrt(x * x + y * y + z * z)

## Up and out of anything. Always ends in the open.
static func escape(s: Solid, p: PackedFloat64Array) -> PackedFloat64Array:
	var g := s.ground(p[0], p[2]) + LENS + 0.1; var o := p.duplicate()
	if o[1] < g: o[1] = g
	for i in 400:
		if not s.hits(o, LENS): break
		o[1] += 0.25
	return o
## As near to want as the camera can get from somewhere known to be open
static func reach(s: Solid, from: PackedFloat64Array, to: PackedFloat64Array) -> PackedFloat64Array:
	var g := s.ground(to[0], to[2]) + LENS + 0.15; var want := to.duplicate()
	if want[1] < g: want[1] = g
	var L := far(from, want); L = L if L > 0 else 1.0; var k := s.clear(from, want); var top := 1.0 if k >= 1 else maxf(0, k - (LENS + 0.08) / L)
	for i in 11:
		var f := top * (1 - i / 10.0); var p := v3(from[0] + (want[0] - from[0]) * f, from[1] + (want[1] - from[1]) * f, from[2] + (want[2] - from[2]) * f)
		if not s.hits(p, LENS): return p
	return escape(s, from)
## Three shots: behind it on the way in, standing by the roadside as it arrives, and going slowly round what is left. Places are picked before the replay starts, where the view is clear.
class Director_:
	const LESS := 1 - 1e-12
	var side: PackedFloat64Array; var look := PackedFloat64Array([0, 0, 0]); var set_ := ""; var back := PackedFloat64Array([0, 0, 1]); var pull := 1.0; var fast := false
	var spin_a := 0.0; var spin_r := 0.0; var spin_h := 0.0; var spin_dir := 1.0
	var s: Solid; var path: Callable; var at: PackedFloat64Array; var roam := false; var behind := 1.6; var avoid: Array = []; var wind: Variant = null
	## way: (u, out) puts where the thing was into out, and says whether it was there. roam: the thing itself is what we came to see, so the last shot goes round it rather than round the place. behind: metres back in the first shot. wind: the last shot stands where the smoke does not blow
	func _init(solid: Solid, way: Callable, place: PackedFloat64Array, size: float, o := {}) -> void:
		s = solid; path = way; at = place; roam = o.get("roam", false); behind = o.get("behind", 1.6); avoid = o.get("avoid", []); wind = o.get("wind"); var v := Replay.v3(0, 0, 0); var w := Replay.v3(0, 0, 0)
		var R := 6.5 if roam else 6 + 5.5 * sqrt(maxf(0.4, size)); var a0 := 0.7
		if path.call(-0.5, v) and path.call(-0.05, w) and sqrt((w[0] - v[0]) ** 2 + (w[2] - v[2]) ** 2) > 0.5: a0 = atan2(v[0] - w[0], v[2] - w[2]) # where it comes from
		if path.call(-0.3, v) and path.call(-0.1, w): fast = Replay.far(v, w) > 8 # a missile
		side = _stand(a0, R); _ring(a0, R if roam else R * 1.65)
	## How good a place is to look from, 0 to 1. Anything up to `least` would not be picked anyway, so it stops looking as soon as it cannot do better.
	func _open(p: PackedFloat64Array, near: float, least: float) -> float:
		var crowd := 0; var best := 1.0
		for q: PackedFloat64Array in avoid:
			if Replay.far(p, q) < near: crowd += 1; best *= 0.4
		if best <= least: return best
		if s.hits(p, 0.6): return -1
		var up := Replay.v3(at[0], at[1] + 1.2, at[2]); var L := Replay.far(p, up); var k := 1.0
		if s.clear(p, up, true) < 1 - 2.2 / L:
			if best * 0.56 <= least: return best * 0.56
			if s.clear(p, up) < 1 - 2.2 / L: return 0
			k = 0.55
		for i in crowd: k *= 0.4
		var x := (at[2] - p[2]) * 0.5; var z := (p[0] - at[0]) * 0.5; var room := minf(8, L * 0.5)
		for i in range(-4, 5):
			if i and s.clear(p, Replay.v3(at[0] + x * i / 4, up[1], at[2] + z * i / 4)) * L < room: return k * 0.6
		return k # nothing big right beside the camera, like a pole
	func _stand(a0: float, R: float) -> PackedFloat64Array:
		var best := PackedFloat64Array(); var top := 0.0; var w := Replay.v3(0, 0, 0); var seen: bool = path.call(-0.2, w)
		for h: float in [0.12, 0.28, 0.6, 1.1]:
			for r: float in [1.0, 0.75, 1.35]:
				for d: float in [1.15, -1.15, 0.75, -0.75, 1.6, -1.6, 2.2, -2.2, 0.35, -0.35, 2.8, -2.8]:
					var f := 1 - h * 0.25 - absf(absf(d) - 1.15) * 0.08 - absf(r - 1) * 0.15; var need := top * (1 + h * 0.2)
					if 1 <= need or f <= top: continue
					var a := a0 + d; var x := at[0] + sin(a) * R * r; var z := at[2] + cos(a) * R * r; var p := Replay.v3(x, maxf(s.ground(x, z) + 1.1, at[1] - (0.0 if roam else R * 0.5)) + R * h * r, z); var k := _open(p, 5, maxf(need, top / f * LESS))
					if k <= need or k * f <= top: continue
					if seen and s.clear(p, w) < 0.97: k *= 0.7
					k *= f
					if k > top: top = k; best = p
		return best if best.size() else Replay.escape(s, Replay.v3(at[0] + R * 0.3, at[1] + R * 1.6, at[2] + R * 0.3))
	func _ring(a0: float, R: float) -> void:
		var W := PackedFloat64Array(wind) if wind != null else PackedFloat64Array(); var gust := sqrt(W[0] * W[0] + W[2] * W[2]) if W.size() else 1.0; gust = gust if gust > 0 else 1.0; spin_a = a0 + 1; spin_r = R * 0.35; spin_h = R * 1.7; spin_dir = 1; var top := 0.0
		for h: float in [0.34, 0.6, 1.0]:
			for r: float in [1.05, 0.8, 1.4]:
				var f := 1 - h * 0.3 - absf(r - 1.05) * 0.2
				for i in 16:
					var a := a0 + 2 + i * PI / 8
					for dir: float in [1.0, -1.0]:
						var g := 1 - 0.3 * (sin(a + dir * 0.3) * W[0] + cos(a + dir * 0.3) * W[2]) / gust if W.size() else 1.0; var k := 1.0; var j := 0
						while j < 5 and k * f * g > top: k = minf(k, _open(_round(a + dir * j * 0.2, R * r, R * h, at), 3, top / (f * g) * LESS)); j += 1
						k *= f; k *= g
						if k > top: top = k; spin_a = a; spin_r = R * r; spin_h = R * h; spin_dir = dir
	func _round(a: float, r: float, h: float, c: PackedFloat64Array) -> PackedFloat64Array: var x := c[0] + sin(a) * r; var z := c[2] + cos(a) * r; return Replay.v3(x, maxf(c[1] + h, s.ground(x, z) + 0.8), z)

	## The camera u game seconds from the hit, t seconds into this shot. dt is screen time.
	func frame(shot: String, u: float, t: float, dt: float, out: View) -> View:
		var v := Replay.v3(0, 0, 0); var w := Replay.v3(0, 0, 0); var cut := set_ != shot; var there: bool = path.call(u, v); set_ = shot; out.shot = shot; var want: PackedFloat64Array
		if cut: pull = 1
		if shot == "chase" and there: # back along its own way, which is known to be open
			var D := behind; var b := back; var k := 0.02
			while k < 1.2:
				if not path.call(u - k, w): break
				var d := Replay.far(v, w)
				if d < D and k < 1.16: k += 0.02; continue
				if d > 0.05:
					var e := 1.0 if cut else 1 - exp(-dt * 9)
					for i in 3: b[i] += ((w[i] - v[i]) / d - b[i]) * e
				break
			var flat := sqrt(b[0] * b[0] + b[2] * b[2])
			if flat < 0.55: var x := b[0] / flat if flat > 0.02 else 1.0; var z := b[2] / flat if flat > 0.02 else 0.0; b[0] = x * 0.55; b[2] = z * 0.55
			var l := sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]); l = l if l > 0 else 1.0; var p := Replay.reach(s, v, Replay.v3(v[0] + b[0] / l * D, v[1] + b[1] / l * D + D * 0.22, v[2] + b[2] / l * D)); var got := Replay.far(p, v) / (D * 1.1); pull = got if got < pull else pull + (got - pull) * (1 - exp(-dt * 5)); var f := clampf(pull / (got if got > 0 else 1.0), 0, 1)
			out.p = Replay.v3(v[0] + (p[0] - v[0]) * f, v[1] + (p[1] - v[1]) * f, v[2] + (p[2] - v[2]) * f)
			if s.hits(out.p, LENS): out.p = p.duplicate()
			var ahead := clampf(Replay.far(v, at) / 3, 0, 1); want = Replay.v3(v[0] - b[0] * ahead * D, v[1] - b[1] * ahead * D, v[2] - b[2] * ahead * D); out.fov = 66
		elif shot != "orbit":
			out.p = side.duplicate(); var k := 1.0 if roam else 1 - Replay.ease_(-0.12, 0.05, u)
			if not roam and there: var d := Replay.far(v, at); k *= minf(1, 4 / (d if d > 0 else 1.0))
			want = Replay.v3(at[0] + (v[0] - at[0]) * k, at[1] + 0.9 * (1 - k) + (v[1] - at[1]) * k, at[2] + (v[2] - at[2]) * k) if there else Replay.v3(at[0], at[1] + 0.9, at[2]); out.fov = 24.0 if roam else 42.0 if fast else 25 + 17 * Replay.ease_(-0.03, 0.22, u)
		else:
			var c := v if roam and there else at; var a := spin_a + spin_dir * minf(0.8, t * 0.22); var k := 0.5 if roam else 1.0; var p := _round(a, spin_r * k, spin_h * k, c); out.p = Replay.reach(s, c, p) if roam else Replay.escape(s, p) if s.hits(p, LENS) else p; want = Replay.v3(c[0], c[1] + (0.0 if roam else 1.4), c[2]); out.fov = 48.0 if roam else 40.0
		var e := 1.0 if cut else 1 - exp(-dt * (16.0 if shot == "side" else 24.0))
		for i in 3: look[i] += (want[i] - look[i]) * e
		out.look = look.duplicate()
		if s.hits(out.p, LENS * 0.9): out.p = Replay.escape(s, out.p)
		return out
