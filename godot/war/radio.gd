class_name RadioNet
## One radio net: a line at a time, with a breath between them. A line is {who, text, rank}; a bare string is headquarters.
var now: Variant = null
var left := 0.0
var queue: Array = [] # [line, how long it has waited]
var start: Callable
## Hooks for whoever plays the voices: seconds gives the length of a recording or a number below 0; speak answers true if it has a recording, which brings its own radio clicks
static var seconds := Callable()
static var speak := Callable()
static var stop := Callable()
func _init(f: Callable) -> void: start = f
static func line(s: Variant) -> Dictionary: return {"who": "hq", "text": s} if s is String else s
static func lasts(l: Dictionary) -> float: var t: float = seconds.call(l) if seconds.is_valid() else -1.0; return t if t >= 0 else maxf(1.8, 0.8 + String(l.text).length() * 0.066)
static func _hush() -> void:
	if stop.is_valid(): stop.call()
static func _rank(l: Dictionary) -> String: return l.get("rank", "")
func busy() -> bool: return now != null or queue.size() > 0
func say(s: Variant) -> void:
	var l := line(s)
	if l.text == "": return
	if _rank(l) != "urgent": queue.append([l, 0.0]); return
	var n := 0
	while n < queue.size() and _rank(queue[n][0]) == "urgent": n += 1
	queue.insert(n, [l, 0.0])
	if now != null and _rank(now) != "urgent": _hush(); now = null; left = 0
## The story has moved on: what nobody has said yet is no longer true
func clear() -> void: queue = queue.filter(func(q: Array) -> bool: return _rank(q[0]) == "urgent")
## Cut short whoever is talking, and leave a moment of quiet before the next line
func hush(quiet := 0.0) -> void:
	if now != null: _hush()
	now = null; left = quiet
func update(dt: float) -> void:
	left -= dt
	for q in queue: q[1] += dt
	if now != null and left <= 0: now = null; left = 0.7 if queue.size() else 0.0
	if now != null or left > 0: return
	if queue.is_empty(): return
	queue = queue.filter(func(q: Array) -> bool: return _rank(q[0]) != "chatter" or q[1] < 4)
	if queue.is_empty(): return
	var l: Dictionary = queue.pop_front()[0]; now = l; left = lasts(l)
	if not (speak.is_valid() and speak.call(l)): start.call(l)
