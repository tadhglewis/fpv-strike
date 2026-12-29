extends Flight
## The game with the sticks taken out: a dive goes straight on, and each frame's own work is timed
var each := Callable()
var took := 0.0
func _ready() -> void: Coach.lines = data.lines; add_child(c)
func _process(_dt: float) -> void:
	if each.is_valid() and not paused and not busy: each.call()
	var t := Time.get_ticks_usec(); super(1.0 / 60); took = (Time.get_ticks_usec() - t) / 1000.0
func quit_now(n: int) -> void: print("PASS" if n == 0 else "FAIL %d" % n); stop(); get_tree().quit(1 if n else 0)
