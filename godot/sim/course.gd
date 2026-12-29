class_name Course
## Race courses: the gates, what counts as flying through one, the clock and the ghost of the best run.
const SIZE := {"gate": [3.4, 2.8], "hoop": [4.0, 4.0], "flag": [9.0, 9.0], "pylon": [10.0, 10.0], "dive": [4.4, 4.4], "gap": [4.0, 3.0]}
const HEIGHT := {"gate": 1.85, "hoop": 3.0, "flag": 0.0, "pylon": 0.0, "dive": 6.0, "gap": 1.6}
const RAD := PI / 180.0
const MEDALS := [["gold", 1.0], ["silver", 1.25], ["bronze", 1.6]]

class Gate:
	var i: int; var def: Dictionary; var p: PackedFloat64Array; var f: PackedFloat64Array; var r: PackedFloat64Array; var u: PackedFloat64Array; var w: float; var tall: float

static func v3(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
static func off(a: PackedFloat64Array, o: PackedFloat64Array, d: PackedFloat64Array) -> float: return (a[0] - o[0]) * d[0] + (a[1] - o[1]) * d[1] + (a[2] - o[2]) * d[2]
static func heading(dir: float) -> PackedFloat64Array: return v3(sin(dir * RAD), 0.0, -cos(dir * RAD))
static func yaw_of(dir: float) -> float: return -dir * RAD
static func hyp(x: float, z: float) -> float: return sqrt(x * x + z * z)
static func _way(a: Dictionary, b: Dictionary) -> Array:
	var x := float(b.x) - float(a.x); var z := float(b.z) - float(a.z); var l := hyp(x, z); return [x / l, z / l] if l > 0.0 else [0.0, 0.0]

static func lay_gates(c: Dictionary, ground: Callable) -> Array[Gate]:
	var out: Array[Gate] = []; var n: int = c.gates.size(); var laps := int(c.get("laps", 0))
	for i in n:
		var d: Dictionary = c.gates[i]; var f: PackedFloat64Array
		if d.has("dir"): f = heading(d.dir)
		else:
			var a: Dictionary = c.gates[(i + n - 1) % n if laps else maxi(0, i - 1)]; var b: Dictionary = c.gates[(i + 1) % n if laps else mini(n - 1, i + 1)]; var s := _way(a, d); var t := _way(d, b); var l := hyp(s[0] + t[0], s[1] + t[1]); l = l if l > 0.0 else 1.0; f = v3((s[0] + t[0]) / l, 0.0, (s[1] + t[1]) / l)
		var g := Gate.new(); g.i = i; g.def = d; g.r = v3(-f[2], 0.0, f[0]); g.w = d.get("w", SIZE[d.kind][0]); g.tall = d.get("tall", SIZE[d.kind][1]); var y: float = ground.call(float(d.x), float(d.z)); var h: float = d.get("h", HEIGHT[d.kind]); g.f = f; g.u = v3(0, 1, 0)
		match d.kind:
			"dive": g.p = v3(d.x, y + h, d.z); g.f = v3(0, -1, 0); g.u = f
			"flag", "pylon": var s := 1.0 if d.get("keep", "") == "left" else -1.0; g.p = v3(d.x + g.r[0] * s * g.w / 2, y + g.tall / 2, d.z + g.r[2] * s * g.w / 2)
			_: g.p = v3(d.x, y + h, d.z)
		out.append(g)
	return out

## What moving from a to b did at a gate, and how far along the move: [pass, at], or empty
static func crossing(g: Gate, a: PackedFloat64Array, b: PackedFloat64Array) -> Array:
	var da := off(a, g.p, g.f); var db := off(b, g.p, g.f)
	if (da < 0) == (db < 0): return []
	var at := da / (da - db); var q := v3(a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at, a[2] + (b[2] - a[2]) * at); var x := off(q, g.p, g.r); var y := off(q, g.p, g.u)
	var inside := hyp(x, y) < g.w / 2 if g.def.kind == "hoop" else absf(x) < g.w / 2 and absf(y) < g.tall / 2
	if db < 0: return ["back", at] if inside else []
	if inside: return ["through", at]
	return ["missed", at] if absf(x) < g.w / 2 + 14 and absf(y) < g.tall / 2 + 12 else []

static func medal_for(par: float, t: float) -> String:
	for m in MEDALS:
		if t <= floorf(par * m[1] + 0.5): return m[0]
	return ""

class Run:
	var gate := 0; var t := 0.0; var running := false; var done := false; var splits: Array = []; var delta: Variant = null; var since := 99.0; var missed := false; var back := false; var of: int; var gates: Array[Gate]; var laps: int; var best: Dictionary
	func _init(g: Array[Gate], l: int, b: Dictionary) -> void: gates = g; laps = l; best = b; of = g.size() * l + 1 if l else g.size()
	var target: Gate: get = _target
	func _target() -> Gate: return null if done else gates[gate % gates.size()]
	var after: Gate: get = _after
	func _after() -> Gate: return null if done or gate + 1 >= of else gates[(gate + 1) % gates.size()]
	var last: Gate: get = _last
	func _last() -> Gate: return gates[(gate - 1) % gates.size()] if gate else null
	var lap: int: get = _lap
	func _lap() -> int: return mini(laps if laps else 1, maxi(0, gate - 1) / gates.size() + 1)
	func step(a: PackedFloat64Array, b: PackedFloat64Array, dt: float) -> String:
		since += dt; var g := target
		if g == null: return ""
		var c := Course.crossing(g, a, b); var t0 := t
		if running: t += dt
		if c.is_empty(): return ""
		if c[0] != "through":
			var news := not missed and gate > 0 if c[0] == "missed" else not back
			if c[0] == "missed": missed = gate > 0
			else: back = true
			return c[0] if news else ""
		if gate == 0: running = true; t = dt * (1 - c[1]); splits = [0.0]
		else: splits.append(t0 + dt * c[1])
		var k := gate; gate += 1; var was: Array = best.get("splits", []); delta = splits[k] - was[k] if k and k < was.size() else null; since = 0.0; missed = false; back = false
		if gate >= of: done = true; running = false; t = splits[k]; return "done"
		return "through"

## Flight samples, ten bytes each. Ghosts saved by the older browser game have the same form
class Ghost:
	const HZ := 12.5; const BYTES := 10
	var n := 0; var buf := PackedByteArray(); var origin: PackedFloat64Array; var wt := -1.0; var wp: PackedFloat64Array
	func _init(o: PackedFloat64Array) -> void: origin = o
	static func rnd(v: float) -> int: return int(floorf(v + 0.5)) # rounds halves up
	func record(t: float, p: PackedFloat64Array, q: PackedFloat64Array) -> void:
		var had := wt >= 0.0; var w0 := wt; var p0 := wp; wt = t; wp = p.duplicate()
		while t >= n / HZ and n < 6000:
			var at := n * BYTES; buf.resize(at + BYTES); var u := clampf((n / HZ - w0) / (t - w0), 0, 1) if had and t > w0 else 1.0
			for i in 3: var v := clampi(rnd(((p0[i] + (p[i] - p0[i]) * u if had and u < 1 else p[i]) - origin[i]) * 20), -32767, 32767); buf[at + i * 2] = (v >> 8) & 255; buf[at + i * 2 + 1] = v & 255 # high byte first
			for i in 4: buf.encode_s8(at + 6 + i, rnd(q[i] * 127))
			n += 1
	func pack() -> String: return Marshalls.raw_to_base64(buf)
	static func unpack(s: String, o: PackedFloat64Array) -> Ghost:
		var raw := Marshalls.base64_to_raw(s); var g := Ghost.new(o)
		if raw.size() % BYTES or raw.size() < 2 * BYTES: return null
		g.buf = raw; g.n = raw.size() / BYTES; return g
	func _at(i: int) -> Array:
		var a := clampi(i, 0, n - 1) * BYTES; var p := PackedFloat64Array(); var q := PackedFloat64Array()
		for k in 3: var v := (buf[a + k * 2] << 8) | buf[a + k * 2 + 1]; p.append((v - 65536 if v > 32767 else v) / 20.0 + origin[k])
		for k in 4: q.append(buf.decode_s8(a + 6 + k) / 127.0)
		return [p, q]
	## Where it was at t seconds as [position, attitude], or empty once it has finished
	func pose(t: float) -> Array:
		var x := t * HZ; var i := int(floorf(x)); var u := x - i
		if i >= n - 1 or t < 0: return []
		var a := _at(i - 1); var b := _at(i); var c := _at(i + 1); var d := _at(i + 2); var p := PackedFloat64Array(); var q := PackedFloat64Array(); var dot := 0.0; var l := 0.0
		for k in 3: var v: float = b[0][k]; p.append(v + 0.5 * u * (c[0][k] - a[0][k] + u * (2 * a[0][k] - 5 * v + 4 * c[0][k] - d[0][k] + u * (3 * (v - c[0][k]) + d[0][k] - a[0][k]))))
		for k in 4: dot += b[1][k] * c[1][k]
		for k in 4: q.append(b[1][k] + (c[1][k] * (-1.0 if dot < 0 else 1.0) - b[1][k]) * u); l += q[k] * q[k]
		l = sqrt(l); l = l if l > 0.0 else 1.0
		for k in 4: q[k] /= l
		return [p, q]
