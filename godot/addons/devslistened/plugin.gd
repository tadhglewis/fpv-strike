@tool
extends EditorPlugin
## Sets a project up for multiplayer: the autoload DevsListened, and the SDK in every web export.

const AUTOLOAD := "DevsListened"

var _web := WebExport.new()

## Also when the project had another DevsListened, such as the file on its own.
func _enable_plugin() -> void:
	_add_autoload()

func _disable_plugin() -> void:
	remove_autoload_singleton(AUTOLOAD)

func _enter_tree() -> void:
	add_export_plugin(_web)
	# Someone may have turned the add-on on in project.godot, and then _enable_plugin doesn't run.
	if not ProjectSettings.has_setting("autoload/" + AUTOLOAD):
		_add_autoload()

func _exit_tree() -> void:
	remove_export_plugin(_web)

func _add_autoload() -> void:
	add_autoload_singleton(AUTOLOAD, get_script().resource_path.get_base_dir().path_join("devslistened.gd"))

class WebExport extends EditorExportPlugin:
	const SDK := "/sdk/v1/multiplayer.js"
	const TAG := "<script src=\"https://devslistened.tadhglewis.com/sdk/v1/multiplayer.js\"></script>\n"

	var _page := ""

	func _get_name() -> String:
		return "DevsListened"

	func _export_begin(features: PackedStringArray, _is_debug: bool, path: String, _flags: int) -> void:
		_page = path if features.has("web") and path.get_extension() == "html" else ""

	## The page is written by now. It goes before the other scripts, and works with any custom HTML shell.
	func _export_end() -> void:
		if not _page:
			return
		var html := FileAccess.get_file_as_string(_page)
		# Head Include may have it already, such as from another address while testing.
		if html.contains(SDK):
			return
		var at := html.find("<script")
		var file := FileAccess.open(_page, FileAccess.WRITE) if at >= 0 else null
		if file:
			file.store_string(html.insert(at, TAG))
		else:
			push_error("Devs Listened: couldn't add the SDK to %s. Put this in Head Include in the web export: %s" % [_page, TAG])
