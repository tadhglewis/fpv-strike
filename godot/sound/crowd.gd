class_name SoundCrowd
## Things that keep making noise and move: engines, tracks, helicopters, fires, shells in the air. Only the few that matter most from here get a player.
const MAX := 9 # most heard at once
## A part is [loop, what drives it, two numbers for that]
const KINDS := {
	"truck": {"level": 0.5, "r0": 12.0, "rank": 1.0, "parts": [["truck", "motor", 0.62, 1.75]]}, "jammer": {"level": 0.5, "r0": 12.0, "rank": 1.0, "parts": [["truck", "motor", 0.72, 1.6]]}, "flak": {"level": 0.52, "r0": 12.0, "rank": 1.0, "parts": [["truck", "motor", 0.58, 1.7]]}, "rockets": {"level": 0.52, "r0": 12.0, "rank": 1.0, "parts": [["truck", "motor", 0.56, 1.65]]},
	"tank": {"level": 0.8, "r0": 18.0, "rank": 1.4, "parts": [["tank", "motor", 0.68, 1.6], ["tracks", "tracks", 0.85, 0.85]]}, "apc": {"level": 0.62, "r0": 15.0, "rank": 1.2, "parts": [["apc", "motor", 0.65, 1.7], ["tracks", "tracks", 0.6, 1.15]]}, "carrier": {"level": 0.58, "r0": 14.0, "rank": 1.1, "parts": [["carrier", "motor", 0.62, 1.75]]}, "car": {"level": 0.3, "r0": 8.0, "rank": 0.7, "parts": [["car", "motor", 0.7, 2.3]]},
	"heli": {"level": 0.95, "r0": 60.0, "rank": 2.4, "parts": [["blades", "blades", 0.0, 0.0], ["turbine", "turbine", 0.0, 0.0]]},
	"fire": {"level": 0.42, "r0": 9.0, "rank": 0.8, "parts": [["fire", "fire", 0.0, 0.0]]},
	"shell": {"level": 0.55, "r0": 12.0, "rank": 1.6, "parts": [["fall", "steady", 1.05, 0.0]]}, "bomb": {"level": 0.3, "r0": 7.0, "rank": 1.0, "parts": [["fall", "bomb", 0.0, 0.0]]}, "rocket": {"level": 0.75, "r0": 16.0, "rank": 1.8, "parts": [["motor", "steady", 1.0, 0.0]]},
	"drone": {"level": 0.3, "r0": 7.0, "rank": 1.0, "parts": [["prop", "steady", 1.3, 0.0]]},
}
const TOPS := [2.4, 4.6, 8.0, 14.0, 24.0]
## Revs from road speed: up through each gear, back down at the change
static func revs(speed: float, load: float, spin: float) -> float:
	var i := 0
	while i < 5 and speed >= TOPS[i]: i += 1
	var top: float = TOPS[mini(i, 4)]; var low: float = TOPS[i - 1] if i > 0 and i < 5 else 0.0
	return clampf((0.0 if speed < 0.15 else 0.28 + 0.55 * (speed - low) / (top - low)) + load * 0.12 + spin * 0.75, 0, 1.25)
class Entry:
	var name: String
	var kind: Dictionary
	var x: float
	var y: float
	var z: float
	var revs := 0.0
	var load := 0.3
	var speed := 0.0
	var spin := 0.0
	var seed_ := 1.0
	var effort := 0.5
	var dying := false
	var until := INF ## forgotten unless called again before this
	var d := 1e9
	var loud := 0.0
	var was := NAN
	var live: Live
	func part_gain(q: Array) -> float:
		match q[1]:
			"motor": return 0.55 + 0.45 * load + 0.2 * revs
			"tracks": return q[2] * clampf(speed / 5, 0, 1)
			"blades": return 0.8 + 0.3 * load
			"turbine": return 0.3
			"fire": return 0.6 + 0.5 * load
		return 1.0
	func part_rate(q: Array) -> float:
		match q[1]:
			"motor": return (q[2] + (q[3] - q[2]) * revs) * seed_
			"tracks": return q[3] * (0.35 + speed / 7)
			"blades": return 0.25 + 0.75 * revs
			"turbine": return 0.4 + 0.6 * revs
			"fire": return seed_
			"bomb": return 0.55 + speed / 80
		return q[2]
## A channel at work, and where each of its numbers is heading
class Live:
	var ch: SoundMixer.Channel
	var parts := 0
	var gain := SoundMixer.Glide.new(0.0, 0.07)
	var low := SoundMixer.Glide.new(350.0, 0.08)
	var pan := SoundMixer.Glide.new(0.0, 0.05)
	var part: Array[SoundMixer.Glide] = [SoundMixer.Glide.new(0.0, 0.08), SoundMixer.Glide.new(1.0, 0.06), SoundMixer.Glide.new(0.0, 0.08), SoundMixer.Glide.new(1.0, 0.06)] # loudness and speed of each part
	var ends := INF
var all := {} # id -> Entry
var lives: Array[Live] = [] # more than MAX, so that some can fade out while others begin
var bank: SoundBank
var t := 0.0
var _pick_t := -9.0
var _best: Array[Entry] = []
var playing: int:
	get: return all.values().filter(func(e: Entry) -> bool: return e.live != null).size()
func _init(m: SoundMixer, b: SoundBank) -> void:
	bank = b
	for i in MAX + 4: var l := Live.new(); l.ch = m.channel("Crowd%d" % i, "Engines", 2); lives.append(l)
func put(id: Variant, p: Variant, kind: String, effort_ := 0.5, speed_: Variant = null, spin_ := 0.0, keep := 0.0) -> void:
	var e: Entry = all.get(id); var effort := clampf(effort_, 0, 1); var speed: float = speed_ if speed_ != null else maxf(0.0, (effort - 0.15) * 9)
	if e == null: e = Entry.new(); e.name = kind; e.kind = KINDS.get(kind, KINDS.truck); e.speed = speed; e.effort = effort; e.seed_ = 0.95 + bank.dice.next() * 0.1; all[id] = e
	if e.name != kind:
		e.name = kind; var k: Dictionary = KINDS.get(kind, KINDS.truck)
		if not is_same(k, e.kind):
			if e.live: _hush(e, 0.15)
			e.kind = k
	e.x = p[0]; e.y = p[1]; e.z = p[2]; e.spin = clampf(spin_, 0, 1); var pull := clampf((speed - e.speed) * 1.2, 0, 1); e.speed = speed; e.effort = clampf(effort * 0.7 + pull * 0.3 + e.spin * 0.6, 0, 1); e.dying = false; e.until = t + keep if keep else INF
## `die` lets it cough and run down first
func off(id: Variant, die := false) -> void:
	var e: Entry = all.get(id)
	if e == null: return
	if die and e.live: e.dying = true; e.until = t + 2.4
	elif not e.dying: _drop(id, e, 0.25)
func _drop(id: Variant, e: Entry, k: float) -> void:
	if e.live: _hush(e, k)
	all.erase(id)
func _hush(e: Entry, k: float) -> void: e.live.gain.aim(0.0, k / 3); e.live.ends = t + k * 1.6; e.live = null
func _wake(e: Entry) -> void:
	var parts: Array = e.kind.parts; var l: Live = null
	for q in lives: # a free one, or else the one that has nearly faded out
		if q.parts == 0: l = q; break
		if q.ends < INF and (l == null or q.ends < l.ends): l = q
	if l == null: return
	_free(l); l.parts = parts.size(); l.ends = INF; l.gain.v = 0.0; l.gain.aim(0.0, 0.07); l.low.v = 350.0; l.pan.v = 0.0; e.live = l; e.was = NAN
	for i in parts.size(): l.ch.players[i].stream = bank.take(parts[i][0])
	for i in parts.size(): var p := l.ch.players[i]; l.part[i * 2].v = e.part_gain(parts[i]); l.part[i * 2 + 1].v = maxf(0.05, e.part_rate(parts[i])); p.volume_linear = 0.0; p.pitch_scale = l.part[i * 2 + 1].v; p.start(bank.dice.next() * p.stream.get_length() if p.stream else 0.0)
func _free(l: Live) -> void:
	for i in l.parts: l.ch.players[i].halt()
	l.parts = 0
## Which are worth hearing from here, and what each is doing. `ear` is the player's: see Sounds.Ear.
func update(ear: Sounds.Ear, dt: float) -> void:
	for id: Variant in all.keys():
		var e: Entry = all[id]
		if t > e.until: _drop(id, e, 0.15); continue
		if ear.fixed >= 0: e.d = ear.fixed
		else: var x := e.x - ear.x; var y := e.y - ear.y; var z := e.z - ear.z; e.d = sqrt(x * x + y * y + z * z)
		e.loud = SoundPlace.fade(e.kind.level, e.kind.r0, e.d) * (1.25 if e.live else 1.0)
	if t - _pick_t > 0.2: _pick_t = t; _pick()
	for e: Entry in all.values():
		var want := 0.0 if e.dying else 1.0 if e.name == "heli" or e.name == "fire" else revs(e.speed, e.effort, e.spin); e.revs += (want - e.revs) * minf(1.0, dt * (1.5 if e.dying else 2.6 if want > e.revs else 2.0)); e.load += ((0.0 if e.dying else e.effort) - e.load) * minf(1.0, dt * 4); var l := e.live
		if l == null: e.was = e.d; continue
		var away := 0.0 if ear.fixed >= 0 or is_nan(e.was) or dt <= 0 else (e.d - e.was) / dt; var bend := 1.0 if absf(away) > 240 else SoundPlace.doppler(away); e.was = e.d; var b := SoundPlace.bearing(ear.look, e.x - ear.x, e.y - ear.y, e.z - ear.z) if ear.sees and ear.fixed < 0 else Vector2.ZERO
		# Coughing as it dies: the revs drop out and catch again
		var sick := 0.55 + 0.45 * sin(t * 23 + e.seed_ * 90) * sin(t * 9) if e.dying else 1.0; var parts: Array = e.kind.parts
		for i in parts.size(): l.part[i * 2].to = e.part_gain(parts[i]); l.part[i * 2 + 1].to = maxf(0.05, e.part_rate(parts[i]) * bend * (0.25 + 0.75 * minf(1.0, e.revs * 2 + 0.2) if e.dying else 1.0) * (1 + e.spin * 0.08 * sin(t * 7 + e.seed_ * 50)))
		l.gain.to = SoundPlace.fade(e.kind.level, e.kind.r0, e.d) * (maxf(0.0, (e.until - t) / 2.4) * sick if e.dying else 1.0); l.low.to = minf(18000.0, SoundPlace.air(e.d) * (1 - 0.45 * b.y) * (0.45 + 0.55 * e.load + 0.2 * e.revs)); l.pan.to = b.x
## The loudest few, in order. The first of two alike stays first.
func _pick() -> void:
	_best.clear()
	for e: Entry in all.values():
		if e.loud <= 0.012 or (e.dying and e.live == null): continue
		var w: float = e.loud * e.kind.rank; var i := _best.size()
		while i > 0 and w > _best[i - 1].loud * _best[i - 1].kind.rank: i -= 1
		if i < MAX: _best.insert(i, e)
		if _best.size() > MAX: _best.pop_back()
	for e: Entry in all.values():
		if e.live and not _best.has(e): _hush(e, 0.3)
	for e in _best:
		if e.live == null: _wake(e)
func advance(now: float, dt: float) -> void:
	t = now
	for l in lives:
		if l.parts == 0: continue
		if t > l.ends: _free(l); continue
		var g := l.gain.go(dt) * l.ch.side(l.pan.go(dt)); l.ch.low.cutoff_hz = l.low.go(dt)
		for i in l.parts: var p := l.ch.players[i]; p.volume_linear = l.part[i * 2].go(dt) * g; p.pitch_scale = l.part[i * 2 + 1].go(dt)
func clear() -> void:
	for id: Variant in all.keys(): _drop(id, all[id], 0.1)
