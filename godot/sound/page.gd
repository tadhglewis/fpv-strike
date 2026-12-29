class_name SoundPage
## Sound in a browser. Godot without threads mixes sound between two frames, so one long frame and there is a hole in it. The browser's own mixer (tools/godot/page/sound.ts) runs beside the game and never waits for it.
## Everything is still decided here. Once a frame the page is told what has changed, in one message.
enum {PLAY, STOP, SET, HOLD, STRIP, BUS, TONE} # as in sound.ts
const WHOLE := 9.0 # in place of left to right: as it is
static var _known := {} # sound -> its number on the page, which keeps it for good
static var _next := 0
var js: JavaScriptObject
var said := []
var live := {} # SoundPlayer -> true
var strips: Array[SoundMixer.Channel] = []
var fresh := {} # strips on which something begins now: they jump to their new place
var tone := []
var _ids := 0
var _t := 0.0
## Nothing on a desktop, or if the page has no sound to offer
static func open() -> SoundPage:
	if not Store.web() or Browser.js() == null: return null
	var j: Variant = Browser.js().sound
	if j == null or not bool(j.open()): return null
	var p := SoundPage.new(); p.js = j; return p
func now() -> float: return Time.get_ticks_usec() / 1e6
func player(p: SoundPlayer) -> void: p.page = self; p.id = _ids; _ids += 1
func start(p: SoundPlayer, from: float) -> void:
	var s: AudioStreamWAV = p.stream; var n: int = _known.get(s, -1); var loop := s.loop_mode != AudioStreamWAV.LOOP_DISABLED; var rate := maxf(0.01, p.pitch_scale)
	if n < 0: n = _next; _next += 1; _known[s] = n; js.load(n, Marshalls.raw_to_base64(s.data), s.mix_rate, loop)
	p.until = INF if loop else now() + (s.get_length() - from) / rate; p.sent_gain = p.volume_linear; p.sent_rate = rate; p.sent_held = p.stream_paused; live[p] = true
	if p.strip >= 0: fresh[p.strip] = true
	said.append([PLAY, p.id, n, p.into, p.strip, p.sent_gain, rate, from, p.sent_held])
func halt(p: SoundPlayer) -> void:
	if live.erase(p): said.append([STOP, p.id])
	p.until = -1.0
func bus(n: int, gain: float) -> void: said.append([BUS, n, gain])
## Tells the page what is new since the last frame
func send(mix: SoundMixer) -> void:
	var t := now(); var moved := {}
	for p: SoundPlayer in live.keys():
		var held := p.stream_paused
		if held != p.sent_held:
			p.sent_held = held; said.append([HOLD, p.id, held])
		if held:
			if p.until < INF: p.until += t - _t
			continue
		if t > p.until: live.erase(p); continue
		var g := p.volume_linear; var r := p.pitch_scale
		if g != p.sent_gain or r != p.sent_rate: p.sent_gain = g; p.sent_rate = r; said.append([SET, p.id, g, r])
		if p.strip >= 0: moved[p.strip] = true
	_t = t
	var ahead := []
	for i: int in moved:
		var c := strips[i]; var new := fresh.has(i)
		if new or c.low.cutoff_hz != c.sent_low or c.at != c.sent_at: c.sent_low = c.low.cutoff_hz; c.sent_at = c.at; ahead.append([STRIP, i, c.sent_low, c.at, new])
	fresh.clear(); var f := mix.filters; var now_ := [TONE, f.remote.cutoff_hz, f.ears.cutoff_hz, f.motors.cutoff_hz, linear_to_db(f.shelf.gain) * 2]
	if now_ != tone: tone = now_; said.append(now_)
	if ahead.size() or said.size(): js.tell(JSON.stringify(ahead + said)); said.clear()
func shut() -> void: js.shut()
