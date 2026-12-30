// The Godot this game is built with, 4.8. The site's build machine and most Linux computers have it as "godot". GODOT=<path> uses another.
import { existsSync } from 'node:fs';
const mac = '/Applications/Godot.app/Contents/MacOS/Godot';
export const godot = process.env.GODOT ?? (existsSync(mac) ? mac : 'godot');
