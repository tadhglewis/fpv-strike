class_name SoundBank
## Every finished sound by name, several takes of each, and the recorded voices: baked/sound/takes.res and voices.res
const TAKES := "sound/takes.res"; const VOICES := "sound/voices.res"
var takes := {} # name -> Array[AudioStreamWAV]
var last := {}
var dice: Rand.Rng
var beeps := {}
static var takes_set: SoundSet
static var voice_set: SoundSet
## In a browser: the sounds first, as nothing can start without them
static func fetch(host: Node, progress := Callable()) -> bool:
	if takes_set == null: takes_set = await _get_set(host, TAKES, 5430000, progress)
	return takes_set != null or not Store.web()
## Then the voices, while the game is already running. A line said before they are here is only written
static func fetch_voices(host: Node) -> void:
	if voice_set == null: voice_set = await _get_set(host, VOICES, 10350000)
static func _get_set(host: Node, path: String, size: int, progress := Callable()) -> SoundSet:
	if Store.web():
		var here := {}
		if not await Store.grab(host, {path: size}, here, progress): return null
		Store.got[path] = here[path]
		await Store.settle(host, path)
	return Store.keep(path) if Store.has(path) else null
func _init(r: Rand.Rng) -> void:
	dice = r
	if takes_set == null and not Store.web() and Store.has(TAKES): takes_set = Store.keep(TAKES)
	if takes_set == null: push_warning("no sounds: baked/sound/takes.res is missing"); return
	takes = takes_set.all
## A take that is not the one used last, or nothing if there is no such sound
func take(key: String) -> AudioStreamWAV:
	var l: Array = takes.get(key, []); var n := l.size()
	if n == 0: return null
	var i := int(dice.next() * n)
	if n > 1 and i == last.get(key, -1): i = (i + 1) % n
	last[key] = i; return l[i]

# ---- voices
## Name of a line's recording: who says it, and a hash (32 bit FNV-1a) of who and the text as shown
static func clip_id(who: String, text: String) -> String:
	var s := "%s|%s" % [who, text]; var h := 2166136261
	for i in s.length():
		var c := s.unicode_at(i)
		if c > 0xFFFF: c -= 0x10000; h = ((h ^ (0xD800 + (c >> 10))) * 16777619) & 0xFFFFFFFF; c = 0xDC00 + (c & 0x3FF) # two halves, as the recordings were named
		h = ((h ^ c) * 16777619) & 0xFFFFFFFF
	return "%s-%08x" % [who, h]
static func _know() -> bool:
	if voice_set == null and not Store.web() and Store.has(VOICES): voice_set = Store.keep(VOICES)
	return voice_set != null
static func voice(id: String) -> AudioStreamWAV: return voice_set.all[id][0] if _know() and voice_set.all.has(id) else null
static func even(id: String) -> float: return voice_set.even[id]

# ---- made here
const RATE := 44100
static func pcm(d: PackedFloat32Array, loop := false) -> AudioStreamWAV:
	var b := PackedByteArray(); b.resize(d.size() * 2)
	for i in d.size(): b.encode_s16(i * 2, roundi(clampf(d[i], -1, 1) * 32767))
	var s := AudioStreamWAV.new(); s.format = AudioStreamWAV.FORMAT_16_BITS; s.mix_rate = RATE; s.data = b
	if loop: s.loop_mode = AudioStreamWAV.LOOP_FORWARD; s.loop_end = d.size()
	return s
## A triangle tone, a quarter below the pitch asked for, with soft edges. Loudness is left to the player.
func beep(f: float, len_: float) -> AudioStreamWAV:
	var key := Vector2(f, len_)
	if beeps.has(key): return beeps[key]
	var d := PackedFloat32Array(); d.resize(int((len_ + 0.03) * RATE)); var hz := f * 0.75; var hold := maxf(0.007, len_ - 0.02)
	for i in d.size(): var t := float(i) / RATE; d[i] = asin(sin(TAU * hz * t)) * 2 / PI * (t / 0.006 if t < 0.006 else 1.0 if t < hold else maxf(0.0, 1.0 - (t - hold) / (len_ + 0.02 - hold)))
	var s := pcm(d); beeps[key] = s; return s
## The nose gun: 65 rounds a second run together into one tearing growl. It goes round after 26 of them.
static func gun() -> AudioStreamWAV:
	const EACH := 678; const LONG := EACH * 26; var d := PackedFloat32Array(); d.resize(LONG); var r := Rand.Rng.new(30); var low := 0.0; var peak := 0.01
	for turn in 2: # the second time round, the end runs on into the beginning
		var hard := 1.0
		for i in LONG:
			var k := i % EACH
			if k == 0: hard = 0.75 + 0.25 * sin(i / EACH * 2.4)
			var t := float(k) / RATE; low += ((r.next() * 2 - 1) * exp(-t * 130) * 1.6 * hard - low) * 0.32; d[i] = low + sin(TAU * 130 * t) * exp(-t * 60) * 0.5 * hard
	for x in d: peak = maxf(peak, absf(x))
	for i in LONG: d[i] /= peak
	return pcm(d, true)
## One turn of a motor, from the strength of each multiple of its speed. TURN samples a turn; `peak` is what it was divided by to fit.
const TURN := 512
static func wave(ranks: Dictionary) -> Array:
	var sum := 0.0; var one := PackedFloat32Array(); one.resize(TURN); var peak := 0.0
	for v: float in ranks.values(): sum += v * v
	for i in TURN:
		var x := 0.0
		for k: int in ranks: x += ranks[k] / sqrt(sum) * cos(TAU * k * i / TURN - fmod(k * k * 1.7, 6.283))
		one[i] = x; peak = maxf(peak, absf(x))
	var d := PackedFloat32Array()
	for i in TURN: one[i] /= peak
	for i in 16: d.append_array(one)
	return [pcm(d, true), peak]
