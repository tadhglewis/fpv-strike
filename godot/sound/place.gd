class_name SoundPlace
## What distance, air and surroundings do to a sound. Plain numbers, so it can be tested.
const SPEED := 343.0

## `level` right beside it, `r0` metres until that is about halved, `reach` where it is not worth playing, `rank` how much it matters when there are too many, `gap` seconds before another of its kind, `wet` how much the place answers
class Source:
	var level: float
	var r0: float
	var reach: float
	var rank: float
	var gap: float
	var wet: float
	func _init(l: float, r: float, far: float, k: float, g: float, w: float) -> void: level = l; r0 = r; reach = far; rank = k; gap = g; wet = w
	## The same with another loudness, size or weight
	func but(l: float, r: float, k: float) -> Source: return Source.new(l, r, reach, k, gap, wet)
static var sources := {
	"rifle": Source.new(1.15, 15, 900, 1, 0.026, 0.5), "mg": Source.new(1.2, 17, 1100, 1.1, 0.032, 0.5), "heavy": Source.new(1.4, 21, 1500, 1.4, 0.034, 0.55), "autocannon": Source.new(1.52, 23, 1700, 1.5, 0.034, 0.55), "flak": Source.new(1.5, 24, 1900, 1.6, 0.036, 0.55), "chopper": Source.new(1.45, 23, 1700, 1.5, 0.06, 0.55),
	"launcher": Source.new(1.6, 26, 1500, 2.4, 0.08, 0.6), "rockets": Source.new(1.5, 32, 2400, 2.2, 0.08, 0.6), "howitzer": Source.new(2.2, 48, 4200, 3, 0.09, 0.75), "tank": Source.new(2.4, 44, 3800, 3, 0.09, 0.75),
	"blast": Source.new(1.7, 24, 4200, 2.8, 0.02, 0.6), "collapse": Source.new(0.95, 34, 1800, 2.6, 0.1, 0.35), "burst": Source.new(1, 20, 1300, 1.6, 0.04, 0.25), "impact": Source.new(0.6, 7, 110, 0.8, 0.055, 0.1), "crash": Source.new(0.8, 10, 200, 3, 0.05, 0.12), "snap": Source.new(0.75, 4, 60, 2.2, 0.045, 0.08), "whoosh": Source.new(0.5, 5, 60, 2, 0.3, 0), "bird": Source.new(0.13, 26, 200, 0.2, 0, 0.12),
}
static func fade(level: float, r0: float, d: float) -> float: return level * pow(r0 / (r0 + d), 0.92)
## Air takes the top off first: the highest pitch that still arrives
static func air(d: float) -> float: return maxf(420.0, 17500.0 / (1.0 + pow(maxf(0.0, d) / 130.0, 1.15)))
## near: crack and machinery. mid: the crack is going. far: only the thump is left.
static func range_of(d: float, r0: float) -> String: return "near" if d < 25 + r0 * 3 else "mid" if d < 150 + r0 * 11 else "far"
## How much higher or lower a sound is when the gap between it and the ear changes by `away` metres a second
static func doppler(away: float) -> float: return minf(2.0, maxf(0.55, SPEED / (SPEED + maxf(-240.0, away))))
## Left to right -1..1 and how far behind 0..1 (x and y), for something x y z metres from a camera. Close things are never hard to one side.
static func bearing(b: Basis, x: float, y: float, z: float) -> Vector2:
	var d := sqrt(x * x + y * y + z * z)
	if d < 0.05: return Vector2.ZERO
	var k := minf(1.0, d / 4.0) / d; return Vector2((x * b.x.x + y * b.x.y + z * b.x.z) * k * 0.72, maxf(0.0, (x * b.z.x + y * b.z.y + z * b.z.z) * k))
## How big a blast is against a grenade's, for loudness and reach
static func blast_source(size: float) -> Source: var k := pow(maxf(0.3, size), 0.33); var b: Source = sources.blast; return Source.new(minf(2.8, b.level * k * 0.8), b.r0 * k, minf(5000.0, 1500.0 * k * k), b.rank * minf(2.0, k), b.gap, b.wet)
static func blast_bake(size: float) -> String: return "small" if size <= 2.2 else "mid" if size <= 10 else "big"
const PLACES := {"lowlands": "village", "fields": "village", "home": "village", "works": "yard", "yard": "yard", "euroa": "field"}
## What the surroundings give back
static func place_of(map: String) -> String: return PLACES.get(map, "city" if map.contains("city") or map.contains("kesten") or map.contains("downtown") else "field")
## What a collision hits, by the name its collider carries, and what that is made of
const STUFF := {"ground": "dirt", "tree": "wood", "crate": "wood", "pole": "wood", "wire": "wire", "glass": "glass", "gate": "cloth", "shelter": "cloth", "wall": "wall", "rubble": "wall", "sandbags": "dirt", "prop": "metal"}
static func stuff_of(what: String) -> String: return STUFF.get(what, "metal")

## One sound that plays or is on its way here
class Voice:
	var from: float
	var to: float
	var rank: float
	var gone := false
	# What to play once it gets here
	var stream: AudioStream
	var rate := 1.0
	var gain := 1.0
	var top := 19000.0 ## highest pitch let through, before turning away
	var pan := 0.0
	var behind := 0.0
	var moves := false ## long enough to hear it change sides as the camera turns
	var x: float
	var y: float
	var z: float
	var channel: SoundMixer.Channel
	func _init(a: float, b: float, r: float) -> void: from = a; to = b; rank = r

## Counts what is playing at any moment, with a hard top. When it is full the least important makes way, if it matters less than the newcomer.
class Pool:
	var list: Array[Voice] = []
	var room: int
	var held: int ## sounds that have not arrived yet count here
	var refused := 0
	var cut := 0
	var on_cut := Callable()
	func _init(most: int, waiting := 0) -> void: room = most; held = waiting if waiting else most * 2
	func at(t: float) -> int:
		var n := 0
		for v in list:
			if v.from <= t and v.to > t: n += 1
		return n
	func ask(now: float, from: float, to: float, rank: float) -> Voice:
		for i in range(list.size() - 1, -1, -1):
			if list[i].to <= now: list[i] = list[-1]; list.pop_back()
		# The crowd is thickest just as some sound begins, so those are the moments to check
		for guard in 40:
			var full := list.size() >= held; var when := from
			if not full:
				if at(from) >= room: full = true
				elif list.size() >= room:
					for v in list:
						if v.from > from and v.from < to and at(v.from) >= room: full = true; when = v.from; break
			if not full: var v := Voice.new(from, to, rank); list.append(v); return v
			var least: Voice = null
			for v in list:
				if (list.size() >= held or (v.from <= when and v.to > when)) and (least == null or v.rank < least.rank): least = v
			if least == null or least.rank >= rank * 0.6: refused += 1; return null
			least.gone = true; cut += 1; list.erase(least)
			if on_cut.is_valid(): on_cut.call(least)
		refused += 1; return null
