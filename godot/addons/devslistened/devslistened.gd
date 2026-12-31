extends Node
## Devs Listened multiplayer for Godot web games, with the same calls as the JavaScript SDK.
## The guide: https://devslistened.tadhglewis.com/multiplayer/godot
##
## The plugin in addons/devslistened sets this up. Without it, add this file as an autoload called DevsListened,
## and the SDK to Head Include in the web export:
##     <script src="https://devslistened.tadhglewis.com/sdk/v1/multiplayer.js"></script>
##
##     DevsListened.player_joined.connect(func(player): add_car(player.id, player.name))
##     var problem: String = await DevsListened.join({maxPlayers = 8})
##     if problem: show_menu(problem)

## You're in a room. With with_friends, this is when friends start to play together.
signal opened
## Runs for everyone who is here when you join, and for each player after that. A TV isn't a player.
signal player_joined(player: Dictionary)
## They're gone for good. why is left, gone or removed.
signal player_left(player: Dictionary, why: String)
## Their connection dropped, or their phone locked. Their seat is kept for two minutes.
signal player_away(player: Dictionary)
signal player_back(player: Dictionary)
## Somebody called send(). player has at least an id.
signal message(name: String, data: Variant, player: Dictionary)
## Runs for each thing that is in the room, and for each one the host places after that. For the host too.
signal thing_placed(id: String, values: Dictionary)
## The host took it out of the room.
signal thing_removed(id: String)
## The host shared something. shared has everything.
signal share_changed(values: Dictionary)
## The host shows us something else.
signal view_changed(view: Variant)
## Someone else is the host now.
signal host_changed
## Our own connection dropped, and came back. Everything we send meanwhile waits.
signal went_offline
signal back_online
## The room is over for us. why is left, removed, host-left, ended, moved or offline.
signal ended(why: String)

## Which add-on this is. A game's studio page on Devs Listened says when there is a newer one.
## What the calls do is in the SDK that every game loads from the site, so this file rarely changes.
const VERSION := 4

## A player's own fields, which set_mine can't write over.
const OWN := ["id", "name", "role", "away", "isMe", "isHost"]

signal _loaded(save: Variant)
signal _joined(problem: String)
signal _answered(question: int, answers: Dictionary)

## Five letters that friends can type.
var code := ""
## What a QR code should hold.
var link := ""
## Whether our browser runs the game. It can change, so check it each time.
var is_host := false
## Everyone who plays, with an id, name, role, away, isMe, isHost and whatever they set.
var players: Array = []
## Ourselves, in the same way.
var me: Dictionary = {}
## What the host has shared.
var shared: Dictionary = {}
## What the host shows us.
var view: Variant = null

var _bridge: JavaScriptObject
var _tell: JavaScriptObject
var _ahead := 0.0
var _questions := 0

## False outside a web export with the SDK, such as in the Godot editor. Then every call does nothing.
func available() -> bool:
	return OS.has_feature("web") and JavaScriptBridge.eval("Boolean(window.DevsListenedGodot)", true)

## Where the save is outside a browser, such as in the Godot editor.
const SAVE_FILE := "user://devslistened-save.json"

## The player's save, or null for a new player. Call it once, when the game starts, and wait for it. before is what the
## game saved on this device before it used this, and only counts the first time.
##     var save: Variant = await DevsListened.load_save()
func load_save(options := {}) -> Variant:
	if not available():
		return JSON.parse_string(FileAccess.get_file_as_string(SAVE_FILE)) if FileAccess.file_exists(SAVE_FILE) else options.get("before")
	_start()
	# The answer never comes before this function waits for it, as the SDK always takes a moment.
	_run("loadSave", [options])
	return await _loaded

## Keeps this as the player's save, in place of the one before: everything at once, without settings that suit one device.
## Numbers come back as floats, as in any JSON. Call it after load_save, when something worth keeping has happened.
## name is a few words that tell the player which save this is, such as {name = "Day 3"}.
func save(value: Variant, options := {}) -> void:
	if available():
		_run("save", [value, options])
		return
	var file := FileAccess.open(SAVE_FILE + ".new", FileAccess.WRITE)
	if file == null:
		push_warning("DevsListened: the save couldn't be written.")
		return
	file.store_string(JSON.stringify(value))
	file.close()
	DirAccess.rename_absolute(SAVE_FILE + ".new", SAVE_FILE)

## Joins the room this player was invited to, goes back to the one from before a reload, or opens a new one.
## Gives "" once it's open, or why it couldn't, such as "full" or "not-found". The options are those of the JavaScript SDK.
func join(options := {}) -> String:
	if not _start():
		return "offline"
	_run("join", [options])
	return await _joined

## For a game you can also play alone. Adds "Invite to play" to the site's menu. player_joined runs once friends play.
func with_friends(options := {}) -> void:
	if _start():
		_run("withFriends", [options])

## Plays with strangers: joins the fullest public room with space, or opens one. Gives "" or a reason, like join.
## about is what the list says about a room this opens, such as {about = {map = "desert"}}.
func play_online(options := {}) -> String:
	if not _start():
		return "offline"
	_run("playOnline", [options])
	return await _joined

## Puts something in the room that is nobody's own, such as a ball or an enemy, or changes it. Call it every frame if
## you like: it sends what changed, 20 times a second. Only the host can.
func place_thing(id: String, values: Dictionary) -> void:
	_run("place", [id, values])

## Takes a thing out of the room. Only the host can.
func remove_thing(id: String) -> void:
	_run("remove", [id])

## Everything the host has placed, by its id, with numbers that glide from one to the next. For drawing in _process.
func smooth_things() -> Dictionary:
	return _run("smoothThings") if _bridge else {}

## Your position, score and so on, as set() is Godot's own. It sends what changed, 20 times a second.
func set_mine(values: Dictionary) -> void:
	# At once in me and players too. The room only tells us what others set.
	for player: Dictionary in ([me] + players if me else []):
		if player.isMe:
			for key: String in values:
				if values[key] == null: player.erase(key)
				elif key not in OWN: player[key] = values[key]
	_run("setMine", [values])

## What the whole room needs, also those who join later. Only the host can.
func share(values: Dictionary) -> void:
	_run("share", [values])

## Something that happens once. To everyone else, or to an id, a list of ids or "host". A PackedByteArray stays one.
func send(name: String, data: Variant = null, to: Variant = null) -> void:
	if data is PackedByteArray:
		_run("sendBytes", [name, Marshalls.raw_to_base64(data), to])
	else:
		_run("send", [name, data, to])

## What a player sees, such as a phone's buttons. They have it again after a reload. Only the host can.
func show(what: Variant, to: Variant = null) -> void:
	_run("show", [what, to])

## Asks everyone, or only some, and gives the answers by player id. Someone who leaves isn't in them.
##     var answers: Dictionary = await DevsListened.ask({text = "Best pet?", options = ["Cat", "Dog"], seconds = 20})
func ask(question: Dictionary, to: Variant = null) -> Dictionary:
	if not _bridge:
		return {}
	_questions += 1
	var mine := _questions
	_run("ask", [mine, question, to])
	while true:
		var it: Array = await _answered
		if it[0] == mine:
			return it[1]
	return {}

## What a player set, with numbers that glide from one to the next. For drawing other players in _process.
func smooth(id: String) -> Dictionary:
	return _run("smooth", [id]) if _bridge else {}

## The same, but where they should be now instead of where they were when they sent it. For racing and other fast games.
func predicted(id: String) -> Dictionary:
	return _run("predicted", [id]) if _bridge else {}

## Everything the host has placed, by its id, where it should be now.
func predicted_things() -> Dictionary:
	return _run("predictedThings") if _bridge else {}

## The time in milliseconds, the same for everyone. Share when something ends, not how long is left.
func now() -> float:
	return Time.get_unix_time_from_system() * 1000.0 + _ahead

## Removes a player for good. Only the host can.
func kick(id: String) -> void:
	_run("kick", [id])

## Gives up our seat. The room goes on without us.
func leave() -> void:
	_run("leave")

## Opens the site's invite sheet. False when the game isn't played on the site, so show the code yourself.
func invite() -> bool:
	return _run("invite") if _bridge else false

func _start() -> bool:
	if _bridge:
		return true
	if not available():
		push_warning("DevsListened: multiplayer only works in a web export, with the add-on turned on or the SDK in Head Include.")
		return false
	_tell = JavaScriptBridge.create_callback(_hear)
	_bridge = JavaScriptBridge.get_interface("window").DevsListenedGodot(VERSION, _tell)
	return true

## Calls the SDK. Before there is one, it does nothing.
func _run(what: String, args := []) -> Variant:
	var result: Variant = _bridge.run(what, JSON.stringify(args)) if _bridge else null
	return JSON.parse_string(result) if result is String else null

## The SDK says which values are new, and which signal to emit. Bytes come next to it, as JSON can't hold them.
func _hear(args: Array) -> void:
	var it: Array = JSON.parse_string(str(args[0]))
	if it[0]:
		for key: String in it[0]:
			set(key, it[0][key])
	if args.size() > 1 and args[1] is String:
		it[3] = Marshalls.base64_to_raw(args[1])
	if it[1]:
		callv("emit_signal", it.slice(1))
