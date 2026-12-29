class_name Wizard
## Step-by-step calibration. A menu draws view() and calls next(), skip() and cancel(); Controls.read moves it on.
const STEPS: Array[Dictionary] = [
	{"id": "rest", "title": "Let go of the sticks", "text": "Centre pitch, roll and yaw, pull throttle all the way down, and put every switch in its off position. Then press Next.", "manual": true},
	{"id": "range", "title": "Move both sticks to every corner", "text": "Circle each stick around its full travel two or three times, then return them to rest and press Next.", "manual": true},
	{"id": "throttle", "title": "Push throttle to full", "text": "Hold it at the top for a moment."},
	{"id": "yaw", "title": "Push yaw fully right", "text": "Hold it there for a moment."},
	{"id": "pitch", "title": "Push pitch fully forward", "text": "Forward means nose down, stick away from you."},
	{"id": "roll", "title": "Push roll fully right", "text": "Hold it there for a moment."},
	{"id": "arm", "title": "Flip your arm switch on", "text": "Skip this to arm with the Enter key.", "sw": true},
	{"id": "fire", "title": "Flip or press your release switch", "text": "It drops a munition, or detonates a strike drone by hand. Skip to use Space.", "sw": true},
	{"id": "mode", "title": "Flip your flight-mode switch", "text": "Off is acro, on is angle. Skip to use the M key.", "sw": true},
	{"id": "camera", "title": "Flip a camera switch", "text": "Swaps between the nose and belly cameras. Skip to use the C key.", "sw": true},
]
var i := 0
var hold := 0.0
var wait_rest := false
var cfg := Controls.radio_default()
var used := {}
var pad_id := ""
var error := ""
var range_error := ""
var btn := {} # the button being watched: index, on
var last := {} # {axes, buttons, quiet}
var rest := {"axes": [], "buttons": [], "quiet": []}
var base := rest
var low: Array = []
var high: Array = []
var stick_axes: Array = []
var input: Controls
var done: Callable
## done(ok) is called once, when it is finished or given up
func _init(controls: Controls, when_done: Callable) -> void: input = controls; done = when_done; input.wizard = self
func step() -> Dictionary: return STEPS[mini(i, STEPS.size() - 1)]
## What to draw: id, title, text, manual (wants a Next button), sw (wants a Skip button), n, of, wait_rest, hold, error ("" when all is well)
func view() -> Dictionary:
	var s := step(); return {"id": s.id, "title": s.title, "text": s.text, "manual": s.get("manual", false), "sw": s.get("sw", false), "n": i + 1, "of": STEPS.size(), "wait_rest": wait_rest, "hold": hold, "error": error}
## p is a whole pad, or {}
func update(p: Dictionary, dt: float) -> void:
	if p.is_empty(): error = "No radio detected. Plug it in, choose USB Joystick on the radio, and move a stick."; return
	if pad_id and pad_id != p.id: cancel(); return
	pad_id = p.id; error = range_error; last = {"axes": p.axes.duplicate(), "buttons": p.buttons.duplicate(), "quiet": p.get("quiet", [])}; var s := step(); var sw: bool = s.get("sw", false); var now: Array = last.axes
	if s.id == "range":
		for k in now.size(): low[k] = minf(low[k], now[k]); high[k] = maxf(high[k], now[k])
	if s.get("manual", false): return
	if wait_rest: # sticks must return before the next capture; switches re-baseline
		for k: int in stick_axes:
			if not absf(now[k] - rest.axes[k]) < 0.25: return
		wait_rest = false; base = last; hold = 0.0; return
	var from: Dictionary = base if sw else rest; var best := -1; var bd := 0.0
	for k in now.size():
		var d := absf(now[k] - from.axes[k])
		if not used.has(k) and stick_axes.has(k) != sw and d > bd: bd = d; best = k
	if sw:
		var b := -1
		for k in last.buttons.size():
			if last.buttons[k] != from.buttons[k]: b = k; break
		if b >= 0: # keep watching briefly to tell a momentary button from a latching switch
			btn = {"index": b, "on": 1 if last.buttons[b] else 0}; hold += dt
			if hold > 0.6: capture({"kind": "button", "index": btn.index, "on": btn.on, "momentary": false})
			return
		if btn: capture({"kind": "button", "index": btn.index, "on": btn.on, "momentary": true}); return
	if best < 0 or bd <= (0.4 if sw else 0.6 * (2 if s.id == "throttle" else 1) * (high[best] - low[best]) / 2.0): hold = 0.0; return
	hold += dt
	if hold <= 0.45: return
	if sw: capture({"kind": "axis", "index": best, "on": now[best], "off": from.axes[best], "momentary": false}); return
	var up: bool = now[best] > rest.axes[best]; var lo: float = low[best]; var hi: float = high[best]
	cfg.sticks[s.id] = {"axis": best, "lo": lo if up else hi, "mid": (lo + hi) / 2.0 if s.id == "throttle" else rest.axes[best], "hi": hi if up else lo}; used[best] = true; advance()
func capture(sw: Dictionary) -> void:
	btn = {}; cfg.switches[step().id] = sw
	if sw.kind == "axis": used[sw.index] = true
	advance()
func next() -> void:
	if last.is_empty(): return
	if step().id == "rest": rest = last; low = last.axes.duplicate(); high = last.axes.duplicate(); advance(); wait_rest = false
	elif step().id == "range":
		stick_axes = range(high.size()).filter(func(k: int) -> bool: return high[k] - low[k] > 0.7)
		if stick_axes.size() < 4: range_error = "Only %d of 4 stick axes moved far enough. Circle both sticks again." % stick_axes.size(); return
		for k: int in rest.quiet: rest.axes[k] = last.axes[k] # an axis that had not moved by the first step could not say where it rests; the sticks are back at rest now
		range_error = ""; advance()
func skip() -> void:
	if step().get("sw", false): btn = {}; advance()
func advance() -> void:
	hold = 0.0; wait_rest = true; i += 1
	if i >= STEPS.size(): cfg.calibrated = true; input.saved[pad_id] = cfg; input.sw_prev = {}; input.save(); input.wizard = null; done.call(true)
func cancel() -> void: input.wizard = null; done.call(false)
