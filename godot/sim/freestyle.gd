class_name Freestyle
## Works out what trick was just flown from attitude, speed and surroundings, and chains tricks into combos.
const DEG := 180.0 / PI
const BANK := 2.4
static func turn(a: float) -> float: return atan2(sin(a), cos(a))
static func rnd(v: float) -> int: return int(floorf(v + 0.5))
static func trick(name: String, kind: String, pts: int) -> Dictionary: return {"name": name, "kind": kind, "pts": pts}

## One moment of flight. R is the body-to-world matrix by rows, w the turn rates about the body's right, up and back axes.
class Sample:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var R: PackedFloat64Array; var w: PackedFloat64Array; var agl: float; var near := 9.0; var what := ""; var touch := false

class Tricks:
	var over := {}; var prev := {}; var t := 0.0; var spin := 0.0; var spin_t := 0.0; var dive := {}; var course := 0.0; var quiet := 0.0
	var skim := {"side": {"m": 0.0, "gap": 0.0, "what": "", "min": 9.0}, "ground": {"m": 0.0, "gap": 0.0, "what": "", "min": 9.0}}
	var busy: bool: get = _busy
	func _busy() -> bool: return not over.is_empty() or not dive.is_empty() or absf(spin) > 2.0
	func reset() -> void: over = {}; dive = {}; prev = {}; spin = 0.0; skim.side.m = 0.0; skim.ground.m = 0.0; quiet = 0.4
	func step(s: Sample, dt: float) -> Array:
		t += dt; var out := []; var up := s.R[4]; var speed := sqrt(s.v[0] * s.v[0] + s.v[1] * s.v[1] + s.v[2] * s.v[2]); var flat := sqrt(s.v[0] * s.v[0] + s.v[2] * s.v[2]); var face := atan2(-s.R[2], -s.R[8]); var way := atan2(s.v[0], s.v[2])
		if s.touch: reset(); return out # tumbling after a knock is not a trick
		if quiet > 0.0: quiet -= dt; course = way; return out
		_flips(s, dt, up, face, flat, out); _spins(s, dt, up, speed, way, out); _dives(s, dt, up, out); _skims(s, dt, up, speed, out); course = way; return out
	func _flips(s: Sample, dt: float, up: float, face: float, flat: float, out: Array) -> void:
		if over.is_empty():
			if up >= 0.4: return
			over = {"roll": 0.0, "pitch": 0.0, "low": up, "t": 0.0, "y0": s.p[1], "lo": s.p[1], "hi": s.p[1], "dx": s.v[0] / flat if flat > 2 else sin(face), "dz": s.v[2] / flat if flat > 2 else cos(face), "back": 1.0, "hung": 0.0, "head": face}
		var o := over; o.roll += s.w[2] * dt * DEG; o.pitch += s.w[0] * dt * DEG; o.t += dt; o.low = minf(o.low, up); o.lo = minf(o.lo, s.p[1]); o.hi = maxf(o.hi, s.p[1]); o.back = minf(o.back, s.v[0] * o.dx + s.v[2] * o.dz)
		if up < -0.75: o.hung += dt
		if up < 0.6: return
		over = {}
		if o.hung > 1.1: out.append(Freestyle.trick("Inverted %.1f s" % o.hung, "Inverted", Freestyle.rnd(minf(4.0, o.hung) * 10) * 10))
		var r := absf(o.roll); var p := absf(o.pitch)
		if o.low > -0.5 or r + p < 185 or o.t > 9: return
		var share := r / (r + p); var climb: float = s.p[1] - o.y0
		if share > 0.72:
			if r > 175: _whole(out, "Roll", signf(o.roll), 100)
			return
		if share < 0.28:
			if p < 175: return
			if o.pitch > 0 and o.back < -1.5 and o.hi - o.lo > 3: out.append(Freestyle.trick("Power loop", "Power loop", 300))
			else: _whole(out, "Back flip" if o.pitch > 0 else "Front flip", signf(o.pitch), 120)
			return
		# Half a roll and half a loop swap ends: down through it or up through it
		if o.pitch > 0 and absf(Freestyle.turn(face - o.head)) > 1.9:
			if climb < -1.5: out.append(Freestyle.trick("Split-S", "Split-S", 220))
			elif climb > 1.5: out.append(Freestyle.trick("Immelmann", "Immelmann", 240))
	## Rolls and flips run straight into the next one count up
	func _whole(out: Array, kind: String, sgn: float, pts: int) -> void:
		var n: int = prev.n + 1 if not prev.is_empty() and prev.kind == kind and prev.sign == sgn and t - prev.t < 0.9 else 1; prev = {"kind": kind, "sign": sgn, "n": n, "t": t}
		out.append(Freestyle.trick("%s %s" % ["Double" if n == 2 else "Triple" if n == 3 else "%d x" % n, kind.to_lower()] if n > 1 else kind, "%d %s" % [n, kind] if n > 1 else kind, Freestyle.rnd(pts * (1 + (n - 1) * 0.5))))
	func _spins(s: Sample, dt: float, up: float, speed: float, way: float, out: Array) -> void:
		var rate := s.R[3] * s.w[0] + s.R[4] * s.w[1] + s.R[5] * s.w[2]; var bend := Freestyle.turn(way - course) if speed > 4 else 0.0 # flying a circle is not spinning
		if up > 0.55 and absf(rate) > 1.6 and over.is_empty(): spin += rate * dt - bend; spin_t = 0.0; return
		spin_t += dt
		if spin_t < 0.12: return
		var n := int(floorf(absf(spin) / 6.283 + 0.1))
		if n and up > 0.4: out.append(Freestyle.trick("Yaw spin x%d" % n if n > 1 else "Yaw spin", "Yaw spin", 60 + 40 * mini(4, n)))
		spin = 0.0
	func _dives(s: Sample, dt: float, up: float, out: Array) -> void:
		if dive.is_empty():
			if s.v[1] < -10: dive = {"y": s.p[1], "t": 0.0}
			return
		dive.t += dt
		if s.v[1] < -4 or up < 0.5: return
		var m: float = dive.y - s.p[1]; dive = {}
		if m > 14: out.append(Freestyle.trick("Dive %d m" % Freestyle.rnd(m), "Dive", Freestyle.rnd(minf(80.0, m) * 0.5) * 10))
	func _run(k: String, on: bool, d: float, s: Sample, speed: float, dt: float) -> Dictionary:
		var q: Dictionary = skim[k]
		if on: q.m += speed * dt; q.gap = 0.0; q.min = minf(q.min, d); q.what = s.what if s.what else q.what
		elif q.m > 0:
			q.gap += dt
			if q.gap > 0.35: var was := q.duplicate(); q.m = 0.0; q.min = 9.0; return was
		return {}
	func _skims(s: Sample, dt: float, up: float, speed: float, out: Array) -> void:
		var q := _run("side", s.near < 1.3 and speed > 7, s.near, s, speed, dt)
		if q:
			var nm: String = {"tree": "Tree", "wire": "Wire", "pole": "Pole", "mast": "Pole"}.get(q.what, "Wall")
			if q.m > 9: out.append(Freestyle.trick("%s skim %d m" % [nm, Freestyle.rnd(q.m)], nm + " skim", Freestyle.rnd(minf(40.0, q.m)) * 10))
			elif q.min < 0.75: out.append(Freestyle.trick("Close " + nm.to_lower(), "Close " + nm.to_lower(), 60))
		q = _run("ground", s.agl < 1.1 and speed > 9 and up > 0.3, s.agl, s, speed, dt)
		if q and q.m > 22: out.append(Freestyle.trick("Ground skim %d m" % Freestyle.rnd(q.m), "Ground skim", Freestyle.rnd(minf(80.0, q.m) * 0.4) * 10))

## The score: banked this session, the best session here, and the combo being built
class Style:
	var tricks := Tricks.new(); var total := 0; var best := 0; var points := 0; var hold := 0.0; var chain := []; var last := {}; var banked := {}; var lost := {}; var gaps := 0; var gaps_of := 0; var kinds := {}; var idle := 0.0; var wait := 0.0; var on_bank := Callable()
	var mult: int: get = _mult
	func _mult() -> int: return mini(8, maxi(1, kinds.size())) # different tricks count, not repeats
	func step(s: Sample, dt: float) -> void:
		for q in [last, banked, lost]:
			if q: q.age += dt
		for t in tricks.step(s, dt): add(t)
		if chain.is_empty(): hold = 0.0; return
		wait += dt
		if not tricks.busy and (s.R[4] > 0.7 or wait > 3): idle += dt
		hold = maxf(0.0, 1 - idle / BANK)
		if idle >= BANK: bank()
	func add(t: Dictionary) -> void:
		var n: int = kinds.get(t.kind, 0); var pts := maxi(10, Freestyle.rnd(t.pts * maxf(0.2, pow(0.6, n)) / 10) * 10); kinds[t.kind] = n + 1; points += pts; chain.append({"name": t.name, "kind": t.kind, "pts": pts}); last = {"name": t.name, "pts": pts, "age": 0.0}; idle = 0.0; wait = 0.0; hold = 1.0
	func bank() -> void:
		if chain.is_empty(): return
		var pts := points * mult; total += pts; banked = {"pts": pts, "age": 0.0}; best = maxi(best, total); _clear()
		if on_bank.is_valid(): on_bank.call(pts)
	## Crashed: the combo is gone, what was banked stays
	func crash() -> void:
		tricks.reset()
		if chain.is_empty(): return
		lost = {"pts": points * mult, "age": 0.0}; _clear()
	func _clear() -> void: chain = []; kinds = {}; points = 0; idle = 0.0; wait = 0.0; hold = 0.0
