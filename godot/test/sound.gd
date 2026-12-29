extends SceneTree
## Holds the desktop build's sound against what the original decided (tools/godot/golden-sound.ts): Godot --headless --path godot -s test/sound.gd
var bad := 0
var said := 0
var worst := 0.0
func wrong(what: String) -> void:
	bad += 1; said += 1
	if said < 30: print("  ", what)
## Equal but for rounding. Cameras have 32 bits, so what comes from them is allowed a little more.
func near(a: Variant, b: Variant, what: String, slack := 1e-5) -> void:
	if a is Array or a is PackedFloat64Array:
		if b == null or a.size() != b.size(): wrong("%s: %s, should be %s" % [what, a, b]); return
		for i in a.size(): near(a[i], b[i], "%s[%d]" % [what, i], slack)
	elif a is float or a is int:
		var d := absf(float(a) - float(b)) / maxf(1.0, absf(float(b))); worst = maxf(worst, d)
		if not d <= slack: wrong("%s: %s, should be %s" % [what, a, b])
	elif a != b: wrong("%s: %s, should be %s" % [what, a, b])
func part(name_: String, was: int, n: int) -> void: print(name_, ": ", "%d ok" % n if bad == was else "%d wrong" % (bad - was)); said = 0
static func basis(m: Array) -> Basis: return Basis(Vector3(m[0], m[1], m[2]), Vector3(m[4], m[5], m[6]), Vector3(m[8], m[9], m[10]))

class Flown:
	var type: String
	var air: Dictionary
	var om: PackedFloat64Array
	var eff: PackedFloat64Array
	var limp: PackedFloat64Array
	var current: float
	var vrs: float
	var v: float
	func _init(q: Dictionary) -> void: type = q.type; air = Airframes.ALL[type]; om = PackedFloat64Array(q.om); eff = PackedFloat64Array(q.eff); limp = PackedFloat64Array(q.limp); current = q.current; vrs = q.vrs; v = q.speed
	func speed() -> float: return v
class Flame:
	var x: float
	var y: float
	var z: float
	var fire: float
	var size: float
	func _init(q: Dictionary) -> void: x = q.x; y = q.y; z = q.z; fire = q.fire; size = q.size
## The real thing, writing down each sound as it is let through
class Heard extends Sounds:
	var begun := []
	var ids: Array[SoundPlace.Voice] = []
	func _told(key: String, v: SoundPlace.Voice, how: String) -> void:
		ids.append(v); begun.append([key, bank.last[key], v.from - t, v.rate, v.gain, v.top * (1 - 0.45 * v.behind), v.pan if how == "shot" else 0.0])
	func _plain(key: String, gain: float, on := "Ui", rate := 1.0) -> void: super(key, gain, on, rate); begun.append([key, bank.last[key], 0.0, rate, gain, -1.0, 0.0])

func _initialize() -> void:
	await process_frame
	var G: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-sound.json")); var was := bad; var P := SoundPlace
	near(P.sources.size(), G.sources.size(), "sources")
	for k: String in G.sources: var s: SoundPlace.Source = P.sources[k]; var g: Dictionary = G.sources[k]; near([s.level, s.r0, s.reach, s.rank, s.gap, s.wet], [g.level, g.r0, g.reach, g.rank, g.gap, g.wet], k)
	for a: Array in G.distance: near([P.fade(a[1], a[2], a[0]), P.air(a[0]), P.range_of(a[0], a[2]), P.doppler(a[6] / 5)], [a[3], a[4], a[5], a[7]], "distance %s" % a[0], 1e-9)
	for a: Array in G.bearing: var b := P.bearing(basis(a[0]), a[1][0], a[1][1], a[1][2]); near([b.x, b.y], [a[2], a[3]], "bearing")
	for a: Array in G.blast: var b := P.blast_source(a[0]); near([P.blast_bake(a[0]), b.level, b.r0, b.reach, b.rank], [a[1], a[2].level, a[2].r0, a[2].reach, a[2].rank], "blast", 1e-9)
	for a: Array in G.places: near(P.place_of(a[0]), a[1], "place " + a[0])
	for a: Array in G.stuff: near(P.stuff_of(a[0]), a[1], "stuff " + a[0])
	for a: Array in G.revs: near(SoundCrowd.revs(a[0], a[1], a[2]), a[3], "revs", 1e-9)
	part("distance, air, doppler, bearing, blasts", was, G.distance.size() + G.bearing.size() + G.blast.size() + G.revs.size()); was = bad
	for q: Dictionary in G.pools:
		var gone := []; var ids := {}; var p := P.Pool.new(int(q.room), int(q.held)); p.on_cut = func(v: SoundPlace.Voice) -> void: gone.append(ids[v])
		for i in q.asks.size(): var a: Array = q.asks[i]; gone.clear(); var v := p.ask(a[0], a[1], a[2], a[3]); near([v != null, gone, p.at(a[0])], q.log[i], "pool ask %d" % i); if v: ids[v] = i
		near([p.refused, p.cut], [q.refused, q.cut], "pool totals")
	part("who makes way when it is full", was, 3000); was = bad
	for a: Array in G.clips: near([SoundBank.clip_id(a[0], a[1]), Sounds.seconds({"who": a[0], "text": a[1]})], [a[2], a[3]], "clip", 1e-9)
	for a: Array in G.odd: near(SoundBank.clip_id(a[0], a[1]), a[2], "clip of odd letters")
	part("names and lengths of voices", was, G.clips.size()); was = bad
	var s := Heard.new(99); root.add_child(s); s.set_process(false)
	for a: Array in G.voicing: var m := s.motors; m.voicing(Flown.new(a[0]), a[1]); var g: Dictionary = a[2]; near([m.hz.slice(0, m.n), m.gain.slice(0, m.n), m.growl.slice(0, m.n), m.top, m.air, m.air_hz, m.rattle, m.wind, m.wind_rate], [g.hz, g.gain, g.growl, g.top, g.air, g.airHz, g.rattle, g.wind, g.windRate], "voicing", 1e-9)
	part("motors", was, G.voicing.size()); was = bad
	_files(s); was = bad; await _play(s, G); part("a made-up fight, frame by frame", was, G.steps.size())
	was = bad; await _talk(s, G.clips[0]); part("talking, pausing, methods", was, 1)
	s.queue_free(); await create_timer(0.2).timeout; near(AudioServer.bus_count, 1, "buses left behind")
	print("%s, largest difference %s" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, String.num_scientific(worst)]); quit(1 if bad else 0)

## Every baked sound opens, lasts as long as it says, and has something in it
func _files(s: Sounds) -> void:
	var was := bad; SoundBank._know(); var n := 0; near([SoundBank.takes_set.all.values().reduce(func(a: int, l: Array) -> int: return a + l.size(), 0), SoundBank.voice_set.all.size()], [234, 316], "how many sounds"); var all := {}; all.merge(SoundBank.takes_set.all); all.merge(SoundBank.voice_set.all)
	for key: String in all: for x: AudioStreamWAV in all[key]:
		n += 1
		var p := x.instantiate_playback(); p.start(0); var loud := 0.0; var left := int(minf(x.get_length(), 6.0) * AudioServer.get_mix_rate())
		while left > 0 and loud < 0.05:
			for v: Vector2 in p.mix_audio(1.0, 2048): loud = maxf(loud, maxf(absf(v.x), absf(v.y)))
			left -= 2048
		if loud < 0.05: wrong("%s is silent (%s)" % [key, loud])
	part("baked sounds", was, n)

## A line is played, the rest steps back, a pause holds it in mid-word; and every call the game makes has somewhere to go
func _talk(s: Sounds, l: Array) -> void:
	var line := {"who": l[0], "text": l[1]}; s.set_volume(0.6); near(s.speak({"who": "hq", "text": "nobody ever says this"}), false, "a line without a recording"); near(s.speak(line), true, "a line"); near([s.talking, s.mix.voice.playing], [true, true], "talking"); near(s._said_until - s.t, l[3], "how long it takes", 0.01)
	for i in 60: s.advance(1.0 / 60)
	near([s.mix.duck.v, s.mix.world_duck.v, s.mix.link_duck.v], [0.36, 0.5, 0.7], "stepping back", 1e-3); near(AudioServer.get_bus_volume_linear(s.mix.buses.Duck), 0.36, "the bus", 1e-3)
	var left := s._said_until - s.t; s.hold(true); near([s.talking, s.mix.voice.stream_paused], [false, true], "held")
	for i in 120: s.advance(1.0 / 60)
	near(s.mix.duck.v, 1.0, "back while held", 1e-3); s.hold(false); near(s._said_until - s.t, left, "what is left of it"); near([s.talking, s.mix.voice.stream_paused], [true, false], "going on"); s.stop_voice(); near([s.talking, s.mix.voice.playing], [false, false], "cut off")
	s.war = true; s.hellfire(); await create_timer(0.2).timeout; near(s.mix.singles[-1].bus, &"SndLink", "hellfire")
	var has := s.get_method_list().map(func(m: Dictionary) -> String: return m.name)
	for m: String in ["beep", "radio", "click", "hellfire", "listen", "collapse", "explosion", "gunfire", "near_miss", "impact", "flak_burst", "crash", "rotor", "engine", "engine_off", "flyer", "fires", "beep", "crash", "whoosh", "click", "gate", "lap", "missed", "finish"]:
		if not has.has(m): wrong("no " + m)

func _play(s: Heard, G: Dictionary) -> void:
	var flames := []; var f := 0; var most := 0; var wet := func(x: float, _z: float) -> bool: return x > 0
	for q: Dictionary in G.steps:
		var before := bad; s.begun.clear(); s.advance(q.dt)
		if q.has("flames"): flames = q.flames.map(func(x: Dictionary) -> Flame: return Flame.new(x))
		var c: Array = q.calls
		if c.size() and c[0][0] == "scene": s.scene(c[0][1], c[0][2], c[0][3], wet); c = c.slice(1)
		s.listen(q.me, q.from)
		for a: Array in c:
			if a[0] == "fires": s.fires(flames)
			else: s.callv(a[0], a.slice(1))
		var t := basis(q.cam); s.hear(Transform3D(t, Vector3(q.cam[12], q.cam[13], q.cam[14])), q.view, q.paused, q.agl, q.leaves); s.update(Flown.new(q.d) if q.d != null else null, q.noise, q.from == "station")
		var w := "frame %d " % f; near(s.begun, q.begun, w + "sounds", 2e-5); near([s.pool.list.size(), s.pool.refused, s.pool.cut], [q.held, q.refused, q.cut], w + "pool"); near(s.ringing(s.t), q.ring, w + "ringing", 1e-4)
		var L := []
		for e: SoundCrowd.Entry in s.crowd.all.values():
			if e.live == null: continue
			var x := [e.live.gain.to, e.live.low.to, e.live.pan.to]; L.append(x)
			for i in e.live.parts: x.append(e.live.part[i * 2].to); x.append(e.live.part[i * 2 + 1].to)
		near(L, q.crowd, w + "crowd", 2e-5); most = maxi(most, L.size()); near([s.mix.remote.to, s.mix.far.to, s.mix.fx.to, s.mix.motors.to, s.mix.own.to], q.bus, w + "buses")
		for k: String in q.loops: near(s.beds[k].g.to if s.beds.has(k) else null, q.loops[k], w + k)
		var M := s.motors; var tones := range(6).map(func(i: int) -> Array: return [M.glides[i * 2 + 1].to, M.glides[13 + i * 2].to]); near([tones, M.low.to, M.loop_gain[0].to, M.loop_gain[1].to, M.loop_gain[2].to], q.motors, w + "motors")
		for a: Array in q.turned: var v := s.ids[a[0]]; near([v.pan, v.top * (1 - 0.45 * v.behind)], [a[1], a[2]], w + "turning", 2e-5)
		if bad > before and bad > 25: print("  stopping at frame ", f); return
		f += 1
		if f % 20 == 0: await process_frame # lets Godot tidy away what has ended
	print("  %d sounds, %d refused, %d cut short, up to %d engines and fires at once" % [s.ids.size(), s.pool.refused, s.pool.cut, most])
