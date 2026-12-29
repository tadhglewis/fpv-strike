class_name Saves
## Players who flew the browser game before it was a Godot game have their progress in the page's own storage. Taken over once, the first time there is nothing in user:// yet; the old copy is left as it is.
const PROGRESS := "last-mile.progress.v1"
const SETTINGS := "last-mile.settings.v1"
const RUNS := "last-mile.fly.v1"
const RADIO := "fpv-strike.input.v1"

static func bring_over() -> void:
	if not Store.web() or Progress.exists(): return
	var old := func(k: String) -> String: var s: Variant = JavaScriptBridge.eval("(() => { try { return localStorage.getItem('%s') ?? ''; } catch { return ''; } })()" % k); return s if s is String else ""
	take_over(old.call(PROGRESS), old.call(SETTINGS), old.call(RUNS), old.call(RADIO))
## Each is JSON as the old game wrote it, or empty
static func take_over(progress: String, settings: String, runs: String, radio: String) -> void:
	if progress: Progress.parse(progress).save()
	var j := JSON.new()
	if settings and not FileAccess.file_exists(Prefs.FILE) and j.parse(settings) == OK and j.data is Dictionary: var s := Prefs.defaults(); Prefs._mix(s, j.data); Prefs.save(s)
	if runs and not FileAccess.file_exists(Prefs.RUNS) and j.parse(runs) == OK and j.data is Dictionary: Prefs.save_runs(j.data)
	if radio and not FileAccess.file_exists(Controls.FILE) and j.parse(radio) == OK and j.data is Dictionary: var f := ConfigFile.new(); f.set_value("radio", "saved", j.data); f.save(Controls.FILE) # looked through when it is read
