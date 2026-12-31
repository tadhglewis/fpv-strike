class_name Saves
## Everything the player has won: missions, medals, tricks and best runs. The add-on in addons/devslistened keeps it: the site does in a browser, and a file in user:// in an app or the editor. Nothing else in the game knows about the site.
## Settings and radio setup suit one device, so they stay there (prefs.gd, controls.gd).
static var testing := OS.has_environment("FPV_TEST") # tests keep off the player's own
## The add-on. Not by its name, because a check run with -s is read before Godot knows that.
static func _site() -> Node: return (Engine.get_main_loop() as SceneTree).root.get_node("DevsListened")

## What was kept, as {progress, runs}. Empty for a new player. It can take a while, as the site may ask which of two saves to go on with.
static func load_() -> Dictionary: var s: Variant = null if testing else await _site().load_save(); return s if s is Dictionary else {}
static func keep(p: Progress, runs: Dictionary) -> void:
	if not testing: _site().save({"progress": p.data(), "runs": runs}, {"name": p.title()})
