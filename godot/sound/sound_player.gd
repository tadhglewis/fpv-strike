class_name SoundPlayer
extends AudioStreamPlayer
## One sound at a time. On a desktop Godot plays it. In a browser the page does (SoundPage), and this only holds what it should be doing.
var page: SoundPage ## none on a desktop
var id := 0
var into := 0 ## the page's number for the bus it is on
var strip := -1 ## the page's number for the channel it is on, if any
var until := -1.0 ## when it ends, on the page's clock
var sent_gain := -1.0
var sent_rate := -1.0
var sent_held := false
func start(from := 0.0) -> void:
	if page == null: play(from)
	elif stream: page.start(self, from)
func halt() -> void:
	if page == null: stop()
	else: page.halt(self)
var busy: bool:
	get: return playing if page == null else until > page.now()
