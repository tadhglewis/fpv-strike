class_name SoundMotors
## The drone you fly. Four or six motors, each a voice at its own speed, so they beat against each other the way real ones do; air pushed by the props; wind; and the rattle of falling through your own wash.
## `hover` rad/s, `ranks` how strong each multiple of the shaft speed is (three blades, so 3, 6, 9 lead), `top` hertz where the tone is rounded off, `weight` low end
const VOICING := {
	"strike": {"hover": 1240.0, "ranks": {1: 0.2, 2: 0.13, 3: 1.0, 4: 0.1, 5: 0.07, 6: 0.42, 7: 0.05, 9: 0.2, 12: 0.1, 15: 0.05}, "top": 1500.0, "weight": 5.0, "level": 1.0},
	"dropper": {"hover": 620.0, "ranks": {1: 0.32, 2: 0.2, 3: 1.0, 4: 0.14, 5: 0.09, 6: 0.5, 7: 0.07, 9: 0.26, 12: 0.13, 15: 0.07, 18: 0.04}, "top": 900.0, "weight": 9.0, "level": 0.92},
	"freestyle": {"hover": 1230.0, "ranks": {1: 0.14, 2: 0.1, 3: 1.0, 4: 0.12, 5: 0.06, 6: 0.36, 7: 0.05, 9: 0.16, 12: 0.07}, "top": 1900.0, "weight": 3.0, "level": 0.85},
}
const ROUGH := {1: 1.0, 2: 0.8, 3: 0.6, 4: 0.5, 5: 0.32, 7: 0.2, 8: 0.14}
const LOOPS := ["prop", "rattle", "wind"]
const SPEED_K := [0.05, 0.0, 0.15]
const GAIN_K := [0.04, 0.05, 0.12]
# What the ear gets from the state of the drone
var hz := PackedFloat64Array([8, 8, 8, 8, 8, 8])
var gain := PackedFloat64Array([0, 0, 0, 0, 0, 0])
var growl := PackedFloat64Array([0, 0, 0, 0, 0, 0])
var n := 0
var top := 1500.0
var air := 0.0
var air_hz := 1.0
var rattle := 0.0
var wind := 0.0
var wind_rate := 1.0

var mix: SoundMixer
var bank: SoundBank
var waves := {}
var tones: Array[AudioStreamPlayer] = [] # six clean, then six rough
var glides: Array[SoundMixer.Glide] = [] # speed and loudness of each of those
var loops: Array[AudioStreamPlayer] = [null, null, null]
var loop_gain: Array[SoundMixer.Glide] = []
var loop_rate: Array[SoundMixer.Glide] = []
var low := SoundMixer.Glide.new(1500.0, 0.03)
var type := ""
var tired := 0.0
var asleep := true
func _init(m: SoundMixer, b: SoundBank) -> void:
	mix = m; bank = b; waves.rough = SoundBank.wave(ROUGH)
	for t: String in VOICING: waves[t] = SoundBank.wave(VOICING[t].ranks)
	for i in 12: var p := m.player("Tones"); p.stream = waves.rough[0]; p.volume_linear = 0; tones.append(p); glides.append(SoundMixer.Glide.new(8.0, 0.012)); glides.append(SoundMixer.Glide.new(0.0, 0.022 if i < 6 else 0.05))
	for i in 3: loop_gain.append(SoundMixer.Glide.new(0.0, GAIN_K[i])); loop_rate.append(SoundMixer.Glide.new(1.0, SPEED_K[i]))
func voicing(d: Object, view: String) -> void:
	var V: Dictionary = VOICING[d.type]; var out := view == "chase"; var om: PackedFloat64Array = d.om; var eff: PackedFloat64Array = d.eff; var limp: PackedFloat64Array = d.limp; n = om.size(); var w := 0.0; var hover: float = V.hover; var speed: float = d.speed()
	for i in n: w += om[i] / n
	var x := w / hover; var load := clampf(d.current / (d.air.iMax * 1.5), 0, 1)
	for i in n:
		# Shaft turns a second. The blades pass three times as often.
		hz[i] = maxf(8.0, om[i] / 6.2832); gain[i] = 0.0 if om[i] < 40 else clampf(pow(om[i] / hover, 1.5), 0, 2.3) * 0.033 * V.level * clampf(1 + limp[i] * 0.35 * (1 - eff[i]) * 2, 0.3, 1.7)
		growl[i] = clampf((1 - eff[i]) * 1.7 - 0.06, 0, 1) * clampf(om[i] / hover, 0, 1) * 0.034 # a damaged blade shakes the frame once a turn
	top = V.top * (0.64 + 0.3 * x + 0.55 * load) * (0.85 if out else 1.0); air = clampf(x * x * 0.028 + load * 0.04, 0, 0.13) * (0.8 if out else 1.0); air_hz = 0.7 + 0.45 * x; rattle = clampf(d.vrs, 0, 1) * 0.3 * (0.55 if out else 1.0) * clampf(x * 1.5, 0, 1)
	wind = clampf((speed / 38) ** 2 * 0.24 + speed * 0.0013, 0, 0.24) * (0.45 if out else 1.0); wind_rate = 0.75 + clampf(speed / 45, 0, 1) * 0.8
func update(d: Object, view: String, dt: float) -> void:
	if d and d.type != type:
		type = d.type; filters_shelf(VOICING[type].weight)
		for i in 6:
			tones[i].stream = waves[type][0]
			if not asleep: tones[i].play()
	if d:
		voicing(d, view)
		if asleep: _wake()
	# Minutes at full power wear an ear out, so a long loud stretch settles by about 3 dB
	var loud := 0.0
	if d:
		for i in n: loud += gain[i] / n / 0.033
	tired += (clampf(loud - 0.7, 0, 1.2) / 1.2 - tired) * minf(1.0, dt / 6); var ease_ := 1 - tired * 0.32
	for i in 6:
		var on := d != null and i < n
		if on: glides[i * 2].to = hz[i]; glides[12 + i * 2].to = hz[i]
		glides[i * 2 + 1].to = gain[i] * ease_ if on else 0.0; glides[13 + i * 2].to = growl[i] * ease_ if on else 0.0
	if d: low.to = top
	for i in 3:
		if loops[i] == null: # started once and left running
			var s := bank.take(LOOPS[i]); var p := mix.player("Own"); p.stream = s; p.volume_linear = 0; loops[i] = p; p.play(); p.stream_paused = asleep
	loop_gain[0].to = air * ease_ if d else 0.0; loop_gain[1].to = rattle if d else 0.0; loop_gain[2].to = wind if d else 0.0
	if d: loop_rate[0].to = air_hz; loop_rate[2].to = wind_rate
func filters_shelf(db: float) -> void: mix.filters.shelf.gain = db_to_linear(db / 2) # Godot squares it
func _wake() -> void:
	asleep = false
	for p in tones:
		p.stream_paused = false
		if not p.playing: p.play()
	for p in loops:
		if p: p.stream_paused = false
func advance(dt: float) -> void:
	if asleep: return
	var heard := 0.0
	for i in 12:
		var p := tones[i]; var g := glides[i * 2 + 1]; g.go(dt); glides[i * 2].go(dt); heard = maxf(heard, maxf(g.v, g.to)); p.pitch_scale = glides[i * 2].v * SoundBank.TURN / SoundBank.RATE; p.volume_linear = g.v * (waves[type][1] if i < 6 else waves.rough[1])
	mix.filters.motors.cutoff_hz = low.go(dt)
	for i in 3:
		if loops[i]: var g := loop_gain[i]; g.go(dt); heard = maxf(heard, maxf(g.v, g.to)); loops[i].volume_linear = g.v; loops[i].pitch_scale = maxf(0.05, loop_rate[i].go(dt))
	if heard < 1e-4: # nothing left to hear, so nothing is mixed
		asleep = true
		for p in tones: p.stream_paused = true
		for p in loops:
			if p: p.stream_paused = true
