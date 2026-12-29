class_name Coach
## Flying lessons: what each step asks for, and when the instructor speaks. The words themselves are in data/fly.json.
const AGAIN := 10.0
const SURE := 0.7
static var lines := {}
## What a clip of this line lasts, where there is one
static var seconds := Callable()
static func wording(id: String, input: String) -> String:
	var l: Variant = lines[id]; return l if l is String else l[0 if input == "keys" else l.size() - 1 if input == "radio" else 1]
static func lasts(text: String) -> float:
	var s: float = seconds.call(text) if seconds.is_valid() else -1.0; return s if s >= 0.0 else maxf(1.8, 0.8 + text.length() * 0.066)

## Lines of its own, looked at before the shared ones
var words := {}
func _words(id: String, input: String) -> String: return words[id][0 if input == "keys" else 1 if input == "pad" else 2] if words.has(id) else wording(id, input)
## On screen now, empty for nothing
var line := ""
var want := ""
var held := 0.0
var busy := 0.0
var t := 0.0
var said := {}
## What the pilot needs to hear this moment, or "". Returns the words when it is time to say them.
func step(w: String, now: bool, input: String, dt: float) -> String:
	t += dt; busy -= dt
	if w != want: want = w; held = 0.0
	else: held += dt
	if busy <= 0 and line != "" and (w == "" or line != _words(w, input)): line = ""
	if w == "" or (not now and (busy > 0 or held < SURE)) or (now and held < 0.15) or t - said.get(w, -99.0) < AGAIN: return ""
	line = _words(w, input); said[w] = t; busy = lasts(line); return line
var talking: bool: get = _talking
func _talking() -> bool: return busy > 0
func wait(dt: float) -> void: busy -= dt
## Praise for a step done, unless those words are still fresh
func praise(id: String, input: String) -> String:
	if t - said.get(id, -99.0) < AGAIN: return ""
	said[id] = t; return tell(_words(id, input))
func tell(text: String) -> String: line = text; busy = lasts(text) + 0.6; return text

## What the instructor can see
class Eye:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var agl: float; var up: float; var nose: PackedFloat64Array; var mode: String; var armed: bool; var grounded: bool; var input: String; var home: PackedFloat64Array; var run: Variant; var tricks: Array; var ground: Callable
static func say(done: float, id := "", now := false) -> Dictionary: return {"done": done, "say": id, "now": now}
static func hyp(a: float, b: float) -> float: return sqrt(a * a + b * b)
## Where a flat offset lies as seen from the drone: [metres ahead, to the right, how far]
static func seen(e: Eye, x: float, z: float) -> Array: var dx := x - e.p[0]; var dz := z - e.p[2]; return [dx * e.nose[0] + dz * e.nose[2], -dx * e.nose[2] + dz * e.nose[0], hyp(dx, dz)]
static func back(ahead: float, right: float) -> String: return ("backForward" if ahead > 0 else "backBack") if absf(ahead) > absf(right) else "backRight" if right > 0 else "backLeft"
static func slide(e: Eye) -> String:
	var f := e.v[0] * e.nose[0] + e.v[2] * e.nose[2]; var r := -e.v[0] * e.nose[2] + e.v[2] * e.nose[0]; return ("slideForward" if f > 0 else "slideBack") if absf(f) > absf(r) else "slideRight" if r > 0 else "slideLeft"
static func ready(e: Eye) -> Dictionary: return say(0, "arm") if not e.armed else say(0, "lift") if e.grounded else {}
## The way to a spot, one thing at a time: turn, height, then go
static func lead(e: Eye, x: float, z: float, y := NAN) -> Dictionary:
	var s := seen(e, x, z); var a := atan2(s[1], s[0]) * 57.3; var dy := 0.0 if is_nan(y) else y - e.p[1]; var speed := hyp(e.v[0], e.v[2]); var r := ready(e)
	if r: return r
	if e.agl < 1.2 and dy > -0.5: return say(0, "nearGround", true)
	if s[2] > 6 and absf(a) > 25: return say(0, "turnRight" if a > 0 else "turnLeft")
	if absf(dy) > 2.5 and s[2] < 40: return say(0, "low" if dy > 0 else "high")
	if s[2] < 18 and speed > 9: return say(0, "slow", true)
	return say(0, "" if speed > 3 else "onward")
static func _with(l: Dictionary, done: float) -> Dictionary: l.done = done; return l

## One look at a step of a lesson. q is the goal, m its memory {t, n}. Gives {done 0 to 1, say, now}.
static func skill(e: Eye, q: Dictionary, m: Dictionary, dt: float) -> Dictionary:
	var speed := hyp(e.v[0], e.v[2])
	match q.skill:
		"arm": return say(1.0 if e.armed else 0.0, "" if e.armed else "arm")
		"climb":
			var up: float = q.get("up", 3.0)
			if not e.armed: return say(0, "arm")
			if e.v[1] > 4 and up < 10: return say(0, "gently", true)
			return say(1.0 if e.agl >= up else 0.0, "" if e.v[1] > 1 and not e.grounded else "climb38" if up > 30 else "climb20" if up > 10 else "climb6" if up > 4 else "climb3")
		"still":
			var at: Array = q.get("at", [e.home[0], e.home[2]]); var s := seen(e, at[0], at[1]); var r: float = q.get("r", 4.0); var up: float = q.get("up", 3.0); var u := ready(e)
			if u: return u
			var ok: bool = s[2] < r and speed < 1.6 and e.agl > up - 1.8 and e.agl < up + 3; m.t = maxf(0.0, m.t + (dt if ok else -dt * 0.5)); var done := minf(1.0, m.t / float(q.get("hold", 4.0)))
			return say(done, "gotIt" if done >= 1 else "low" if e.agl < up - 1.8 else "high" if e.agl > up + 3 else slide(e) if speed > 1.6 else back(s[0], s[1]) if s[2] >= r else "steady")
		"goto":
			var x: float = q.at[0]; var z: float = q.at[1]; var r: float = q.get("r", 6.0); var y: float = e.ground.call(x, z) + float(q.up) if q.has("up") else NAN
			if e.armed and not e.grounded and hyp(x - e.p[0], z - e.p[2]) < r and (is_nan(y) or absf(y - e.p[1]) < r): return say(1, "there")
			return lead(e, x, z, y)
		"face":
			var f := Course.heading(q.get("to", 0.0)); var a := atan2(-f[0] * e.nose[2] + f[2] * e.nose[0], f[0] * e.nose[0] + f[2] * e.nose[2]) * 57.3; var u := ready(e); return u if u else say(1.0 if absf(a) < 12 else 0.0, "faceHome")
		"land":
			var at: Array = q.get("at", [e.home[0], e.home[2]]); var s := seen(e, at[0], at[1]); var r: float = q.get("r", 3.5)
			if e.grounded and s[2] < r: m.t += dt; return say(minf(1.0, m.t / 0.8), "landed")
			m.t = 0.0
			if e.grounded: return say(0, "offPad")
			if s[2] > 9: return lead(e, at[0], at[1])
			if s[2] > r: return say(0, back(s[0], s[1]))
			if e.v[1] < -2.6 and e.agl < 5: return say(0, "tooFast", true)
			return say(0, "settle" if speed > 1.8 else "overPad")
		"mode": var k: String = q.get("tag", "angle"); return say(1) if e.mode == k else say(0, "acro" if k == "acro" else "angle")
		"height":
			var up: float = q.get("up", 6.0); var ok := e.armed and not e.grounded and absf(e.agl - up) < float(q.get("r", 2.5))
			if not e.armed: return say(0, "arm")
			m.t = maxf(0.0, m.t + (dt if ok else -dt * 0.5)); var done := minf(1.0, m.t / float(q.get("hold", 6.0)))
			if e.v[1] < -1.5: return say(done, "sinking", e.agl < 3)
			if e.v[1] > 1.8: return say(done, "climbing")
			return say(done, "gotIt" if done >= 1 else "hover" if ok else "low" if e.agl < up else "high")
		"roll", "flip":
			for t: Dictionary in e.tricks:
				if t.kind.to_lower().ends_with(q.skill) or (q.skill == "flip" and t.kind == "Power loop"): return say(1, "gotIt")
			var r := ready(e)
			if r: return r
			if e.mode != "acro": return say(0, "acro")
			if e.up < 0: m.n = 1; return say(0, "round", true)
			if e.agl < 12: return say(0, "nearGround", true) if e.agl < 5 else say(0, "higher")
			if e.v[1] < -5: return say(0, "falling", true)
			return say(0, "level" if m.n and e.up < 0.6 else q.skill)
		"gates":
			var r: Variant = e.run
			if r == null: return say(1)
			var done: float = 1.0 if r.done else float(r.gate) / r.of; var g: Variant = r.target
			if g == null: return say(done, "allGates")
			var u := ready(e)
			if u: return _with(u, done)
			if r.missed: return say(done, "wentPast")
			if r.back: return say(done, "wrongWay")
			if r.since < 1.6 and r.gate: return say(done, "through" if r.gate % 2 else "clean")
			# Come at it from in front, not from the side
			var off: float = (e.p[0] - g.p[0]) * g.f[0] + (e.p[2] - g.p[2]) * g.f[2]; var far := hyp(e.p[0] - g.p[0], e.p[2] - g.p[2])
			if g.def.kind == "dive": return say(done, "drop" if e.p[1] > g.p[1] else "above") if far < 5 else _with(lead(e, g.p[0], g.p[2], g.p[1] + 5), done)
			if off > -2 and far > 6: return _with(lead(e, g.p[0] - g.f[0] * 14, g.p[2] - g.f[2] * 14, g.p[1]), done)
			if far < 14 and absf(e.p[1] - g.p[1]) > g.tall * 0.4: return say(done, "low" if e.p[1] < g.p[1] else "high", true)
			return _with(lead(e, g.p[0], g.p[2], g.p[1]), done)
		"dive":
			for t: Dictionary in e.tricks:
				if t.kind == "Dive": return say(1, "whatADrop")
			var r := ready(e)
			if r: return r
			if e.mode == "assist": return say(0, "angle")
			if e.v[1] < -6: return say(0, "pull", true) if e.agl < 6 + pow(e.v[1] / 5, 2) else say(0, "fall")
			return say(0, "climb38" if e.agl < float(q.get("up", 32.0)) else "tip")
	return say(0)
