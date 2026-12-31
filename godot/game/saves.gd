class_name Saves
## Everything the player has won: missions, medals, tricks and best runs. The add-on in addons/devslistened keeps it: the site does in a browser, and a file in user:// in an app or the editor. Nothing else in the game knows about the site.
## Settings and radio setup suit one device, so they stay there (prefs.gd, controls.gd).
static var testing := OS.has_environment("FPV_TEST") # tests keep off the player's own
## The add-on. Not by its name, because a check run with -s is read before Godot knows that.
static func _site() -> Node: return (Engine.get_main_loop() as SceneTree).root.get_node("DevsListened")

## What was kept, as {progress, runs}. Empty for a new player. It can take a while, as the site may ask which of two saves to go on with.
static func load_() -> Dictionary: var s: Variant = null if testing else await _site().load_save({"before": old()}); return s if s is Dictionary else {}
static func keep(p: Progress, runs: Dictionary) -> void:
	if not testing: _site().save({"progress": p.data(), "runs": runs}, {"name": p.title()})

# ---- players from before the site kept it. Their old copies are only read, and left as they are.
const PROGRESS := "user://progress.json"
const RUNS := "user://runs.json"
## What this device has from then, or null
static func old() -> Variant:
	if FileAccess.file_exists(PROGRESS) or FileAccess.file_exists(RUNS): return made(FileAccess.get_file_as_string(PROGRESS), FileAccess.get_file_as_string(RUNS))
	return made(_page("last-mile.progress.v1"), _page("last-mile.fly.v1"))
## Each is JSON as the older game wrote it, or empty
static func made(progress: String, runs: String) -> Variant: return {"progress": Progress.parse(progress).data() if progress else null, "runs": Prefs.read(runs)} if progress or runs else null
## The first version of the game was not made in Godot and kept things in the page's own storage
static func _page(k: String) -> String:
	if not Store.web(): return ""
	var s: Variant = JavaScriptBridge.eval("(() => { try { return localStorage.getItem('%s') ?? ''; } catch { return ''; } })()" % k); return s if s is String else ""
## The settings and radio setup of that first version, taken over once
static func bring_over() -> void:
	if not Store.web() or FileAccess.file_exists(PROGRESS): return
	var settings := Prefs.read(_page("last-mile.settings.v1")); var radio := Prefs.read(_page("fpv-strike.input.v1"))
	if settings and not FileAccess.file_exists(Prefs.FILE): Prefs.save(settings)
	if radio and not FileAccess.file_exists(Controls.FILE): var f := ConfigFile.new(); f.set_value("radio", "saved", radio); f.save(Controls.FILE) # looked through when it is read
