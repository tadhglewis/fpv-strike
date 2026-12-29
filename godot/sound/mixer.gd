class_name SoundMixer
extends Node
## The desk everything is mixed on: audio buses with Godot's own effects, and a fixed set of players.
## In a browser the same desk stands in the page instead (SoundPage), and the filters and players here only hold the numbers for it.
## shots, engines, background -> World [ground station filter] -> with the drone's own motors -> Ears [ringing] -> Duck [steps back for the radio] -> Volume -> Out [limiter]. Voices and interface sounds join at Volume.

## A number on its way to another, most of it within `k` seconds
class Glide:
	var v: float
	var to: float
	var k: float
	func _init(start := 0.0, slow := 0.1) -> void: v = start; to = start; k = slow
	func go(dt: float) -> float: v = to if absf(to - v) < 1e-6 else to + (v - to) * exp(-dt / k); return v
	func aim(x: float, slow: float) -> void: to = x; k = slow
## A bus with its own low pass and left to right, and the players that feed it
class Channel:
	var bus: int
	var low: AudioEffectLowPassFilter
	var pan: AudioEffectPanner
	var players: Array[SoundPlayer] = []
	var voice: SoundPlace.Voice
	var at := 0.0 ## left to right, for the page
	var sent_low := -1.0
	var sent_at := -9.0
	var turn := Glide.new(0.0, 0.04)
	var cutoff := Glide.new(19000.0, 0.05)
	## Same loudness wherever it is: the two sides are a cosine and a sine, which is this much panner and this much level
	func side(p: float) -> float:
		at = p
		if players[0].page: return 1.0 # the page does both sides itself
		pan.pan = tan(PI * p / 4); return 0.70710678 * cos(PI * p / 4)

const SOFT := 1.0351 # resonance of the filters, 0.3 dB
var buses := {}
var filters := {}
var gains := {} # bus name -> Array of Glide, multiplied
var names: Array[String] = []
var singles: Array[SoundPlayer] = []
var voice: SoundPlayer
var page := SoundPage.open()
var volume := Glide.new(0.6, 0.02)
var speech := Glide.new(0.8, 0.02)
var fx := Glide.new(1.0, 0.1)
var motors := Glide.new(1.0, 0.1)
var far := Glide.new(1.0, 0.1)
var own := Glide.new(0.4, 0.1)
var duck := Glide.new(1.0, 0.22)
var world_duck := Glide.new(1.0, 0.22)
var link_duck := Glide.new(1.0, 0.22)
var remote := Glide.new(20000.0, 0.1)
var ears := 20000.0

func _init() -> void:
	name = "Mixer"; var out := bus("Out", "Master"); var c := AudioEffectCompressor.new(); var lim := AudioEffectHardLimiter.new()
	# Set by measurement so that steady sounds come out as loud as from the browser's compressor (-9 dB, 14 to 1, 6 dB knee, with the lift it adds). Godot's own acts about twice as hard as its ratio says.
	c.threshold = -7.15; c.ratio = 1.782; c.gain = 3.863; c.attack_us = 2000; c.release_ms = 160; lim.ceiling_db = -0.27; lim.release = 0.05
	_effect(out, c); _effect(out, lim)
	bus("Volume", "Out", [volume]); bus("Voice", "Volume", [speech]); bus("Ui", "Volume", [Glide.new(0.8)]); bus("Duck", "Volume", [duck]); bus("Link", "Duck", [link_duck])
	filters.ears = low(bus("Ears", "Duck"), 20000.0); filters.remote = low(bus("World", "Ears", [far, world_duck]), 20000.0)
	bus("Shots", "World", [fx]); bus("Engines", "World", [motors]); bus("Beds", "World"); bus("Own", "Ears", [own])
	filters.motors = low(bus("Tones", "Own"), 1500.0, 1.0471); var shelf := AudioEffectLowShelfFilter.new(); shelf.cutoff_hz = 330; shelf.resonance = 0.5; shelf.db = AudioEffectFilter.FILTER_6DB; filters.shelf = shelf; _effect(buses.Tones, shelf)
	for i in 10: singles.append(player("Ui"))
	voice = player("Voice")
	for n in gains: _set_gain(n)
func _exit_tree() -> void:
	if page: page.shut(); return
	for i in range(names.size() - 1, -1, -1): var at := AudioServer.get_bus_index(names[i]); if at > 0: AudioServer.remove_bus(at)
	names.clear()
static func _name(n: String) -> StringName: return StringName("Snd" + n)
func bus(n: String, into: String, by: Array = []) -> int:
	var i := names.size() if page else AudioServer.bus_count
	if page == null: AudioServer.add_bus(); AudioServer.set_bus_name(i, _name(n)); AudioServer.set_bus_send(i, &"Master" if into == "Master" else _name(into))
	buses[n] = i; names.append(String(_name(n)))
	if by.size(): gains[n] = by
	return i
func _effect(at: int, e: AudioEffect) -> void:
	if page == null: AudioServer.add_bus_effect(at, e)
func low(at: int, hz: float, q := SOFT) -> AudioEffectLowPassFilter:
	var f := AudioEffectLowPassFilter.new(); f.cutoff_hz = hz; f.resonance = q; f.db = AudioEffectFilter.FILTER_6DB; _effect(at, f); return f # one stage, which falls 12 dB an octave whatever the name says
func player(on: String) -> SoundPlayer:
	var p := SoundPlayer.new(); add_child(p)
	if page: page.player(p)
	put(p, on); return p
func put(p: SoundPlayer, on: String) -> void:
	if page: p.into = buses[on]
	else: p.bus = _name(on)
## `n` players on a bus of their own, sent to `into`
func channel(n: String, into: String, count := 1, panned := true) -> Channel:
	var c := Channel.new()
	if page: # a strip of its own, onto the bus
		c.low = AudioEffectLowPassFilter.new(); c.low.cutoff_hz = 19000.0; page.strips.append(c)
		if panned: c.pan = AudioEffectPanner.new()
		else: c.at = SoundPage.WHOLE
		for i in count: var p := player(into); p.strip = page.strips.size() - 1; c.players.append(p)
		return c
	c.bus = bus(n, into); c.low = low(c.bus, 19000.0)
	if panned: c.pan = AudioEffectPanner.new(); _effect(c.bus, c.pan)
	for i in count: c.players.append(player(n))
	return c
func _set_gain(n: String) -> void:
	var g := 1.0
	for q: Glide in gains[n]: g *= q.v
	if page: page.bus(buses[n], g)
	else: AudioServer.set_bus_volume_linear(buses[n], g)
func advance(dt: float) -> void:
	for n: String in gains:
		var moved := false
		for q: Glide in gains[n]:
			if q.v != q.to: q.go(dt); moved = true
		if moved: _set_gain(n)
	if remote.v != remote.to: filters.remote.cutoff_hz = remote.go(dt)
	if filters.ears.cutoff_hz != ears: filters.ears.cutoff_hz = ears
## A sound with no place in the world, straight onto a bus
func plain(s: AudioStream, gain: float, on: String, rate := 1.0) -> void:
	if s == null: return
	var p := singles[0]
	for q in singles:
		if not q.busy: p = q; break
	singles.erase(p); singles.append(p); p.stream = s; put(p, on); p.volume_linear = gain; p.pitch_scale = rate; p.start()
