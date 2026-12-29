class_name Browser
## The few things only a browser can do, asked of the small page the game runs in (tools/godot/page). Everywhere else these do nothing.
static var _js: JavaScriptObject
static func js() -> JavaScriptObject:
	if _js == null and Store.web(): _js = JavaScriptBridge.get_interface("fpvShell")
	return _js
## The game has drawn something, so the page's own loading bar can go
static func shown() -> void:
	if js(): js().shown()
## Every kind of picture has been drawn once
static func settled() -> void:
	if js(): js().settled()
## How much of what a map is drawn with has been built, 0 to 1
static func ready(map: String) -> float: return float(js().ready(map)) if js() else 1.0
## This map comes next: what it is drawn with is built while it downloads
static func hurry(map: String) -> void:
	if js(): js().hurry(map)
## What is still to be built goes on quietly behind the menu, and waits while a mission is on
static func gently(mission: bool) -> void:
	if js(): js().gently(mission)
## Can this browser record what it shows?
static func records() -> bool: return js() != null and bool(js().records())
static func record(name: String) -> void: js().record(name)
static func recorded(keep: bool) -> void: js().recorded(keep)
