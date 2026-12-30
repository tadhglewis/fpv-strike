class_name Sounds
extends Node
## All sound of the game. Every call says what happened and where; how it sounds from here is worked out in this file. It plays through Godot's own buses and players.
## Where nobody listens the war side is given a Quiet instead. Once a frame: listen(), hear(), then update().
const ROOM := 26 # most one-shots heard at once
const SOON := 0.008 # half a frame: a sound due by then starts now

## Where the player hears from. `fixed` is how far everything is when the ear is nowhere in the world, or -1.
class Ear:
	var x := 0.0
	var y := 0.0
	var z := 0.0
	var fixed := 60.0
	var look := Basis.IDENTITY
	var sees := false ## a camera was ever given
	func to(p: Variant) -> float:
		if fixed >= 0: return fixed
		var a: float = p[0] - x; var b: float = p[1] - y; var c: float = p[2] - z; return sqrt(a * a + b * b + c * c)
## A background sound that is only ever turned up and down
class Bed:
	var p: SoundPlayer
	var g := SoundMixer.Glide.new(0.0, 0.5)

var dice := Rand.Rng.new(int(Time.get_unix_time_from_system() * 1000.0)) # its own chance, so that sound never changes what happens in the game
var t := 0.0
var mix: SoundMixer
var bank: SoundBank
var motors: SoundMotors
var crowd: SoundCrowd
var pool := SoundPlace.Pool.new(ROOM)
var echoes := SoundPlace.Pool.new(8, 14)
var shots: Array[SoundMixer.Channel] = []
var tails: Array[SoundMixer.Channel] = []
var ear := Ear.new()
var beds := {} # name -> Bed

var map := ""
var sky := "day"
var war := true
var mud := Callable()
var menu := false
var view := "ground"
var paused := false
var leaves := 0.3
var agl := 0.0
var jet := 0.0 # how hard the engines of the attack aircraft work, 0 to 1
var brrt := false # its gun is firing
var _where := PackedFloat64Array([0, 0, 0])
var _from := "ground"
var _cam := Vector3.ZERO
var _seen_at := -9.0
var _last := {}
var _run_t := 0.0
var _beep_t := 0.0
var _bang_t := -99.0
var _bird_t := 2.0
var _rumble_t := 3.0
var _heli_t := -9.0
var _fire_t := 0.0
var _numb := -9.0 # ears ring until then
var _numb_from := -9.0
var _numb_k := 0.0
var _said_until := -1.0
var _said_left := -1.0 # seconds of a line still to come, while the game is paused
var _ticks := 0

func _init(seed_: Variant = null) -> void:
	name = "Sounds"; process_mode = Node.PROCESS_MODE_ALWAYS; process_priority = -100
	if seed_ != null: dice = Rand.Rng.new(seed_)
	mix = SoundMixer.new(); add_child(mix); bank = SoundBank.new(dice); motors = SoundMotors.new(mix, bank); crowd = SoundCrowd.new(mix, bank)
	for i in ROOM + 2: shots.append(mix.channel("Shot%d" % i, "Shots"))
	for i in 10: tails.append(mix.channel("Tail%d" % i, "Shots", 1, false))
	pool.on_cut = _cut; echoes.on_cut = _cut
func _ready() -> void: _ticks = Time.get_ticks_usec()
func _exit_tree() -> void:
	for c in shots + tails: c.voice = null # a sound and its channel know each other, which would keep both for ever
func _process(_dt: float) -> void: var now := Time.get_ticks_usec(); advance((now - _ticks) / 1e6); _ticks = now
## Moves the clock on: sounds that have now arrived begin, and everything on its way somewhere gets nearer
func advance(dt: float) -> void:
	t += dt; var on := t < _said_until; mix.duck.aim(0.36 if on else 1.0, 0.05 if on else 0.22); mix.world_duck.aim(0.5 if on else 1.0, 0.05 if on else 0.22); mix.link_duck.aim(0.7 if on else 1.0, 0.05 if on else 0.22) # the fight steps back a long way, or nobody could follow a word of it; your own drone only a little, since you fly by it
	mix.ears = ringing(t); mix.advance(dt); motors.advance(dt); crowd.advance(t, dt)
	for v in pool.list:
		if v.channel == null and v.from <= t + SOON and v.to > t: _begin(v, shots)
	for v in echoes.list:
		if v.channel == null and v.from <= t + SOON and v.to > t: _begin(v, tails)
	for c in shots:
		var v := c.voice
		if v == null: continue
		if t > v.to: c.voice = null; continue
		if v.moves and not v.gone: c.players[0].volume_linear = v.gain * c.side(c.turn.go(dt)); c.low.cutoff_hz = c.cutoff.go(dt)
	for n: String in beds:
		var b: Bed = beds[n]
		if b.p.held: continue
		b.p.volume_linear = b.g.go(dt)
		if b.g.to == 0.0 and b.g.v < 1e-4: b.p.held = true
	if mix.page: mix.page.send(mix)
## Highest pitch that ears still ringing let through
func ringing(at: float) -> float:
	if at >= _numb + 0.2 or at < _numb_from + 0.05: return 20000.0
	var s := at - _numb_from; var low := 1900 - 1350 * _numb_k; var back := 0.7 + 1.3 * _numb_k; var up := 0.16 + 0.35 * _numb_k
	return 20000.0 * pow(low / 20000.0, (s - 0.05) / 0.11) if s < 0.16 else low if s < up else low * pow(20000.0 / low, minf(1.0, (s - up) / (0.2 + back - up)))

func set_volume(v: float) -> void: mix.volume.to = v
func set_voice(v: float) -> void: mix.speech.to = v

# ---------------------------------------------------------------- where and what
## A new place. `mud_` answers whether the ground is wet at x, z.
func scene(map_: String, sky_ := "day", war_ := true, mud_ := Callable()) -> void: map = map_; sky = sky_; war = war_; mud = mud_; menu = false; _fresh()
## Back to the menu: only the background of the last place, quieter
func no_scene() -> void: war = false; menu = true; mud = Callable(); _fresh()
func _fresh() -> void: crowd.clear(); _numb = -9.0; _numb_from = -9.0; _bang_t = -99.0; stop_voice()
## Where the player hears from: "air" with the drone, "station" for the Reaper's ground station far from everything, or "ground" standing by the pad
func listen(p: Variant, from: String) -> void: _where[0] = p[0]; _where[1] = p[1]; _where[2] = p[2]; _from = from; _place()
## The camera, so that left is left, and what kind of view it is: onboard, chase, ground or station. Every frame. `agl_` metres above ground, `leaves_` 0..1 how much foliage is around.
func hear(cam: Transform3D, view_: String, paused_ := false, agl_ := 0.0, leaves_ := 0.3) -> void:
	ear.look = cam.basis; ear.sees = true; _cam = cam.origin; view = view_; agl = agl_; leaves = leaves_; _seen_at = t
	if paused != paused_: paused = paused_; hold(paused)
	_place()
func _place() -> void:
	var seen := ear.sees and t - _seen_at < 1; ear.fixed = 130.0 if _from == "station" else 60.0 if _from == "ground" and not seen else -1.0
	if _from == "ground" and seen: ear.x = _cam.x; ear.y = _cam.y; ear.z = _cam.z
	else: ear.x = _where[0]; ear.y = _where[1]; ear.z = _where[2]
## Once a frame. `noise` 0..1 is how bad the video link is. `remote`: flown from a ground station, so there is no wind in the microphone.
func update(d: Object, noise := 0.0, remote := false) -> void:
	var dt := clampf(t - _run_t, 0, 0.1); _run_t = t
	if t - _seen_at > 1: view = "station" if remote else "onboard" if d else "ground"
	var station := remote or _from == "station" or view == "station"; var see := "station" if station else view
	motors.update(null if station else d, see, dt); mix.remote.to = 1300.0 if station else 20000.0; mix.far.to = 0.42 if station else 1.0; mix.fx.to = 0.3 if paused else 1.0
	mix.motors.to = 0.0 if paused or menu else 1.6 if war and not station else 1.0; mix.own.to = 0.6 if war else 0.4 # guns are loud, so on the war side motors and engines have to be too
	if not paused: crowd.update(ear, dt)
	if ear.sees and ear.fixed < 0:
		for v in pool.list:
			if not v.moves or v.to < t: continue
			var b := SoundPlace.bearing(ear.look, v.x - ear.x, v.y - ear.y, v.z - ear.z)
			if absf(b.x - v.pan) < 0.02: continue
			v.pan = b.x; v.behind = b.y
			if v.channel: v.channel.turn.to = b.x; v.channel.cutoff.to = v.top * (1 - 0.45 * b.y)
	_level("static", "Link", clampf(noise, 0, 1) * 0.085 + (0.008 if station and d else 0.0), 0.03); _level("turboprop", "Link", (0.12 if view == "chase" else 0.022) if station and d and not paused else 0.0, 0.3); _backdrop(dt, d, station)
	if jet > 0 and not bank.takes.has("brrt"): bank.takes["brrt"] = [SoundBank.gun()]
	var on := jet if not paused else 0.0; _level("turbine", "Link", on * (0.2 if view == "chase" else 0.13), 0.4); _level("wind", "Link", on * 0.16, 0.4); _level("brrt", "Link", (0.55 if view == "chase" else 0.7) if brrt and not paused else 0.0, 0.025)
func _level(key: String, on: String, v: float, k: float) -> void:
	var b: Bed = beds.get(key)
	if b == null:
		if v < 0.0005: return
		var s := bank.take(key)
		if s == null: return
		b = Bed.new(); b.p = mix.player(on); b.p.stream = s; b.p.volume_linear = 0.0; beds[key] = b; b.p.start(dice.next() * s.get_length())
	b.g.aim(v, k)
	if v > 0.0 and b.p.held: b.p.held = false
## Air, leaves, birds, insects, the hum of a city, and on the war side guns beyond the horizon
func _backdrop(dt: float, d: Object, station: bool) -> void:
	var night := sky == "night"; var flying := d != null and not station and view != "ground"; var near := clampf(1 - agl / 70, 0, 1) if flying else 1.0; var k := 0.0 if station else (0.6 if menu else 1.0) * (0.45 if flying else 1.0); var town := SoundPlace.place_of(map) == "city"; var hush := 0.15 if t - _bang_t < 7 else 1.0; var few := 0.3 if town else 1.0
	_level("bed/wind", "Beds", k * (0.06 + 0.05 * clampf(agl / 80, 0, 1)), 0.6); _level("bed/leaves", "Beds", k * near * (0.018 + 0.075 * leaves) * few, 0.5); _level("bed/insects", "Beds", k * near * 0.03 * few * (0.4 + 0.6 * hush) if night else 0.0, 0.8); _level("bed/city", "Beds", k * (0.05 if war else 0.11) if town else 0.0, 0.8)
	if station or paused: return
	_bird_t -= dt
	if _bird_t < 0:
		_bird_t = _rand(1.2, 6) * (2.4 if war else 1.0) * (2.0 if town else 1.0)
		if not night and near > 0.2 and hush == 1.0:
			var a := _rand(0, 6.283); var r := _rand(12, 70); var p := PackedFloat64Array([ear.x + cos(a) * r, ear.y + 5, ear.z + sin(a) * r]); var key := "bird/%d" % int(_rand(0, 4)); var g := near * (0.7 if flying else 1.0) * _rand(0.5, 1); _shot(key, SoundPlace.sources.bird, p, {"gain": g, "rate": _rand(0.92, 1.08)})
	if war and not menu:
		_rumble_t -= dt
		if _rumble_t < 0:
			_rumble_t = _rand(0.3, 1.1) if dice.next() < 0.45 else _rand(4, 14); var key := "howitzer/far" if dice.next() < 0.6 else "big/far"; var S: SoundPlace.Source = SoundPlace.sources.howitzer; var g := _rand(0.02, 0.055) * (0.7 if flying else 1.0); var pan := _rand(-0.8, 0.8); var top := _rand(180, 420)
			_shot(key, S.but(S.level, S.r0, 0.3), null, {"gain": g, "dist": 0.0, "pan": pan, "top": top, "rate": _rand(0.75, 1), "flat": true})

# ---------------------------------------------------------------- one-shots
func _rand(a: float, b: float) -> float: return a + dice.next() * (b - a)
## Forty rifles must not drown everything: one sound of a kind per `gap` seconds, and the pool holds the total down
func _may(kind: String, gap: float) -> bool:
	if t - _last.get(kind, -9.0) < gap: return false
	_last[kind] = t; return true
## o: gain, rate, late (seconds on top of the time the sound takes to get here), dist (metres, if not measured from p), pan, top (highest pitch let through), flat (no fading by distance)
func _shot(key: String, S: SoundPlace.Source, p: Variant, o := {}) -> SoundPlace.Voice:
	var s := bank.take(key)
	if s == null: return null
	var dist: float = o.get("dist", ear.to(p) if p != null else 0.0)
	if dist > S.reach: return null
	var flat := p == null or ear.fixed >= 0; var dir := SoundPlace.bearing(ear.look, p[0] - ear.x, p[1] - ear.y, p[2] - ear.z) if not flat and ear.sees else Vector2.ZERO; var g: float = (1.0 if o.get("flat", false) else SoundPlace.fade(S.level, S.r0, dist)) * o.get("gain", 1.0)
	if g < 0.004: return null
	var from: float = t + o.get("late", 0.0) + (dist / SoundPlace.SPEED if ear.fixed < 0 and p != null else 0.0); var rate: float = o.rate if o.has("rate") else _rand(0.955, 1.045); var v := pool.ask(t, from, from + s.get_length() / rate, S.rank * (0.25 + g))
	if v == null: return null
	v.stream = s; v.rate = rate; v.top = minf(o.get("top", 19000.0), SoundPlace.air(dist)); v.behind = dir.y; v.gain = g * (1 - 0.18 * dir.y); v.pan = o.get("pan", dir.x)
	if S.wet > 0.02 and ear.fixed < 0: _echo(S, g, dist, from)
	if not flat and not o.has("pan") and v.to - t > 0.45: v.moves = true; v.x = p[0]; v.y = p[1]; v.z = p[2]
	_told(key, v, "shot")
	if from <= t + SOON: _begin(v, shots)
	return v
## What the place gives back: field, village, yard or street. A handful at once is plenty, since the next shot covers the last one's echo.
func _echo(S: SoundPlace.Source, g: float, dist: float, from: float) -> void:
	var heavy := S.level >= 0.95; var w := "heavy" if heavy else "light"; var k := g * S.wet * (0.7 + 1.1 * clampf(dist / 260, 0, 1))
	if k < 0.004 or not _may("tail" + w, 0.14 if heavy else 0.075): return
	var key := "tail/%s/%s" % [SoundPlace.place_of(map), w]; var s := bank.take(key)
	if s == null: return
	var rate := _rand(0.93, 1.07); var v := echoes.ask(t, from, from + s.get_length() / rate, k)
	if v == null: return
	v.stream = s; v.rate = rate; v.gain = k; v.top = SoundPlace.air(dist * 1.6); _told(key, v, "echo")
	if from <= t + SOON: _begin(v, tails)
## For tests to listen in on
func _told(_key: String, _v: SoundPlace.Voice, _how: String) -> void: pass
## It has got here: give it a channel
func _begin(v: SoundPlace.Voice, from: Array[SoundMixer.Channel]) -> void:
	var c: SoundMixer.Channel = null
	for q in from: # a free one, or else the one nearest its end
		if q.voice == null or t > q.voice.to or not q.players[0].busy: c = q; break
		if c == null or q.voice.to < c.voice.to: c = q
	c.voice = v; v.channel = c; c.cutoff.v = v.top * (1 - 0.45 * v.behind); c.cutoff.to = c.cutoff.v; c.low.cutoff_hz = c.cutoff.v; c.turn.v = v.pan; c.turn.to = v.pan
	var p := c.players[0]; p.stream = v.stream; p.pitch_scale = v.rate; p.volume_linear = v.gain * (c.side(v.pan) if c.pan else 1.0); p.start()
func _cut(v: SoundPlace.Voice) -> void:
	if v.channel and v.channel.voice == v: v.channel.players[0].halt(); v.channel.voice = null
func _muddy(p: Variant) -> bool: return mud.is_valid() and float(mud.call(p[0], p[2])) > 0.5

## A building coming down
func collapse(p: Variant, volume: float) -> void:
	var S: SoundPlace.Source = SoundPlace.sources.collapse
	if not _may("collapse", S.gap): return
	var k := clampf(pow(volume / 40, 0.3), 0.45, 1.8); _shot("collapse/near" if ear.to(p) < 160 else "collapse/far", S.but(S.level * minf(1.4, k), S.r0 * k, S.rank), p, {"late": 0.1, "rate": _rand(0.92, 1.02) / pow(k, 0.25)}); _bang_t = t
## An explosion on the ground, `size` as in the effects. `away` moves it further off.
func explosion(p: Variant, size: float, away := 0.0) -> void:
	if not war or not _may("boom", SoundPlace.sources.blast.gap): return
	var S := SoundPlace.blast_source(size); var d := ear.to(p) + away; _shot("%s/%s" % [SoundPlace.blast_bake(size), SoundPlace.range_of(d, S.r0)], S, p, {"dist": d, "rate": _rand(0.93, 1.05)}); _bang_t = t
	var reach := 5 + 7 * pow(maxf(0, size), 0.33)
	if ear.fixed < 0 and d < reach: _deafen(1 - d / reach, d / SoundPlace.SPEED)
## Too close: the ears shut for a moment and come back slowly
func _deafen(k: float, late: float) -> void:
	var back := 0.7 + 1.3 * k
	if t + late + back < _numb: return
	_numb_from = t + late; _numb_k = k; _numb = _numb_from + back
## One shot of a weapon at p
func gunfire(p: Variant, w: String) -> void:
	if not war: return
	var S: SoundPlace.Source = SoundPlace.sources[w]; var d := ear.to(p)
	if d > S.reach: return
	var r := SoundPlace.range_of(d * _rand(0.88, 1.12), S.r0)
	if not _may(w + r, S.gap * (1.0 if r == "near" else 1.7)): return
	_shot("%s/%s" % [w, r], S, p, {"gain": _rand(0.78, 1.12)}); _bang_t = t
## A round going past the player at p, `miss` metres away. Give the muzzle it came `from` and the snap is heard when the bullet gets here, ahead of the shot itself.
func near_miss(p: Variant, miss: float, from: Variant = null) -> void:
	var S: SoundPlace.Source = SoundPlace.sources.snap
	if not war or not _may("snap", S.gap): return
	var late := sqrt((from[0] - p[0]) ** 2 + (from[1] - p[1]) ** 2 + (from[2] - p[2]) ** 2) / 850 if from != null else 0.0; var pan := _rand(0.15, 0.7); if dice.next() < 0.5: pan = -pan
	_shot("snap", S, p, {"dist": miss, "late": late, "pan": pan})
	if miss < 3 and dice.next() < 0.6: _shot("whizz", S.but(S.level, S.r0, 1.0), p, {"dist": miss, "late": late + 0.004, "gain": 0.35, "pan": -pan * 0.5})
## A round striking dirt, metal, mud, water, wood, wall or glass
func impact(p: Variant, on: String, big := 1.0) -> void:
	if not _may("impact", SoundPlace.sources.impact.gap): return
	if on == "dirt" and _muddy(p): on = "mud"
	var key := "hit/" + ("zing" if on == "metal" and dice.next() < 0.3 else on); _shot(key, SoundPlace.sources.impact, p, {"gain": minf(2, pow(big, 0.6)), "rate": _rand(0.88, 1.12) / pow(big, 0.12)})
## A flak shell bursting in the air
func flak_burst(p: Variant, big := false) -> void:
	var S: SoundPlace.Source = SoundPlace.sources.burst
	if not war or not _may("burst", S.gap): return
	var o := {"rate": _rand(0.9, 1.1) * (0.72 if big else 1.0)}
	if ear.fixed >= 0: o.dist = 60.0 if big else 130.0
	_shot("burst", S.but(1.5, 40, S.rank) if big else S, p, o)
## The drone hitting something, by the name of what it hit, at this many metres a second. The flying side also sends whether the ground is wet there; without that the scene is asked.
func crash(p: Variant, what: String, speed: float, wet: Variant = null) -> void:
	if not _may("crash", 0.09): return
	var k := clampf(speed / 12, 0.12, 1); var S: SoundPlace.Source = SoundPlace.sources.crash; var on := SoundPlace.stuff_of(what)
	if on == "dirt" and (bool(wet) if wet != null else _muddy(p)): on = "mud"
	_shot("hit/" + on, S, p, {"gain": 0.3 + k, "rate": _rand(0.93, 1.05) * (1.12 - 0.3 * k)})
	if k > 0.2: _shot("hit/quad", S, p, {"gain": k * 0.8, "late": 0.004})
## Something solid flashing past close by, `side` -1 left to 1 right
func whoosh(speed: float, side := 0.0) -> void:
	if not _may("whoosh", SoundPlace.sources.whoosh.gap): return
	var k := clampf((speed - 6) / 26, 0, 1)
	if k > 0: _shot("whoosh", SoundPlace.sources.whoosh, null, {"gain": 0.35 + 0.85 * k, "rate": 0.85 + 0.7 * k, "pan": clampf(side, -1, 1) * 0.7, "dist": 1.0})

# ---------------------------------------------------------------- things that keep going
static func _id(o: Variant) -> Variant: return o.get_instance_id() if o is Object else o
## A vehicle's engine, called every frame while it runs: who, where, what kind, and how hard it works (0..1). Speed in m/s and wheelspin 0..1 make it change gear and race.
func engine(o: Variant, p: Variant, kind: String, effort: float, speed: Variant = null, spin: Variant = null) -> void:
	if kind == "heli": _heli_t = t
	crowd.put(_id(o), p, kind, effort, speed, spin if spin != null else 0.0)
## It stops. `die`: it was knocked out, so it coughs and runs down.
func engine_off(o: Variant, die := false) -> void:
	var id: Variant = _id(o); var e: SoundCrowd.Entry = crowd.all.get(id)
	if e == null: return
	if die and e.live and not e.dying: _shot("cough", SoundPlace.sources.crash.but(0.6, 14.0, 2.0), [e.x, e.y, e.z])
	crowd.off(id, die)
## Shells, rockets and bombs on their way, called every frame until they land
func flyer(o: Variant, p: Variant, kind: String) -> void:
	if (war or kind == "drone") and ear.fixed < 0: crowd.put(_id(o), p, kind, 0.5, null, 0.0, 0.12)
## Everything that burns: objects with x, y, z, fire (how fierce) and size
func fires(list: Array) -> void:
	if _run_t - _fire_t < 0.2: return
	_fire_t = _run_t
	for f: Object in list: crowd.put(f.get_instance_id(), [f.x, f.y, f.z], "fire", clampf(f.fire * 0.6 + f.size * 0.12, 0, 1), 0.0, 0.0, 0.6)
## Rotor blades passing. Only for callers that do not run the helicopter through engine().
func rotor(p: Variant) -> void:
	if t - _heli_t > 1: crowd.put("rotor", p, "heli", 0.6, null, 0.0, 0.4)

# ---------------------------------------------------------------- interface and radio
func _plain(key: String, gain: float, on := "Ui", rate := 1.0) -> void: mix.plain(bank.take(key), gain, on, rate)
func beep(hz := 1900.0, len_ := 0.09, loud := 0.05) -> void: mix.plain(bank.beep(hz, len_), loud * 1.5, "Ui")
## A warning beep, no more often than `every` seconds. `now` is any clock in seconds.
func warn(now: float, every: float) -> void:
	if now - _beep_t > every: _beep_t = now; beep(2000, 0.07, 0.03)
## Through a gate: `n` counts up, and the chime climbs with it
func gate(n := 0) -> void: _plain("gate", 0.2, "Ui", pow(2, [0, 2, 4, 7, 9][n % 5] / 12.0))
func lap(_n := 0) -> void: _plain("lap", 0.24)
func finish() -> void: _plain("finish", 0.28)
func missed() -> void: _plain("miss", 0.22)
func click() -> void: _plain("click", 0.3, "Ui", _rand(0.95, 1.06))
## Squelch tail and chirp ahead of a radio call that has no recording
func radio() -> void: _plain("squelch", 0.16, "Voice"); beep(1250, 0.05, 0.018)
## Rocket motor lighting, heard over the crew's headset
func hellfire() -> void:
	if war: get_tree().create_timer(0.1).timeout.connect(_plain.bind("hellfire", 0.42, "Link"))
## Seconds a line's recording lasts, or -1 if it has none. Fits RadioNet.seconds.
static func seconds(l: Dictionary) -> float: var v := SoundBank.voice(SoundBank.clip_id(l.who, l.text)); return v.get_length() if v else -1.0
## The same for the instructor, by the words alone. Fits Coach.seconds.
static func coach_seconds(text: String) -> float: return seconds({"who": "coach", "text": text})
## Plays a line's recording, everything else stepping back while it lasts. False if it has none. They were recorded with the radio's noise and clicks on them, so they are played as they are. Fits RadioNet.speak.
func speak(l: Dictionary) -> bool:
	var id := SoundBank.clip_id(l.who, l.text); var v := SoundBank.voice(id)
	if v == null: return false
	stop_voice(); var p := mix.voice; p.stream = v; p.volume_linear = SoundBank.even(id); p.start(); _said_until = t + p.stream.get_length(); return true
func stop_voice() -> void: mix.voice.halt(); mix.voice.held = false; _said_until = -1.0; _said_left = -1.0
var talking: bool:
	get: return t < _said_until
## The game is paused: stop in mid-word, and go on from there afterwards. hear() does this by itself.
func hold(on: bool) -> void:
	if on and talking: _said_left = _said_until - t; _said_until = -1.0; mix.voice.held = true
	elif not on and _said_left > 0: _said_until = t + _said_left; _said_left = -1.0; mix.voice.held = false
