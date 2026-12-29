// Builds the game's shaders before they are needed, several at once: the menu's while the game is still downloading, the rest while the menu is up. Godot asks for them one at a time and waits for each: the first time ever that was over half a minute in Safari.
// shaders.gz lists what each map uses (tools/godot/bake-shaders.mjs). Anything missing from it, or out of date, is simply built when Godot asks.
import { ahead } from './same-shaders';
import * as warm from './warm';
interface List { attrs: WebGLContextAttributes; lines: string[]; texts: number[][]; pairs: [number, number][]; maps: Record<string, number[]>; /** What each is drawn with */ ways: warm.Way[]; draws: Record<string, number[]> }
let list: List | null = null, gl: WebGL2RenderingContext | null = null, done: Set<number> = new Set(), todo: number[] = [], live: { i: number; p: WebGLProgram }[] = [], first: Set<number> | null = null, over = 0, smooth = false, resting = false, frame = 0; const texts = new Map<number, string>();
const text = (i: number) => { let t = texts.get(i); if (t === undefined) { const q = list!.texts[i], out: string[] = []; for (let k = 0; k < q.length; k += 2) for (let n = 0; n < q[k + 1]; n++) out.push(list!.lines[q[k] + n]); texts.set(i, t = out.join('\n')); } return t; };
const DONE = 0x91b1, AT_ONCE = Math.min(8, Math.max(2, navigator.hardwareConcurrency || 4));
/** Drawing with one holds everything up for a moment, so that is only done behind a loading screen */
const warmed = new Set<number>(), warmUp = (i: number) => { if (!warmed.has(i)) { warmed.add(i); warm.add(text(list!.pairs[i][0]), text(list!.pairs[i][1]), (list!.draws[i] ?? []).map((w) => list!.ways[w])); } };
let going = false; const go = () => { if (!going) { going = true; requestAnimationFrame(step); } };
function step() {
  going = false;
  if (!list || !gl || gl.isContextLost()) { todo = []; live = []; return; }
  live = live.filter(({ i, p }) => { if (!gl!.getProgramParameter(p, DONE)) return true; gl!.deleteProgram(p); done.add(i); if (!smooth || first?.has(i)) warmUp(i); return false; });
  // While something waits for them, as many as the machine takes. Behind the menu one at a time with a pause between, as the graphics card has the picture to draw too. During a mission none.
  const rush = !smooth || !!first, until = performance.now() + (rush ? 12 : 1), room = rush ? AT_ONCE * 2 : !resting && ++frame % 4 === 0 ? 1 : 0;
  while (live.length < room && todo.length && performance.now() < until) {
    let k = first ? todo.findIndex((i) => first!.has(i)) : 0; if (k < 0) k = 0; const [i] = todo.splice(k, 1), [v, f] = list.pairs[i], p = gl.createProgram(), a = ahead(gl, gl.VERTEX_SHADER, text(v)), b = ahead(gl, gl.FRAGMENT_SHADER, text(f));
    if (!p || !a || !b) { done.add(i); continue; } gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); live.push({ i, p });
  }
  if (rush) warm.step(until + 8);
  if (todo.length || live.length || (rush && warm.busy())) go(); else texts.clear();
}
export async function start(canvas: HTMLCanvasElement) {
  if (new URLSearchParams(location.search).has('cold')) return;
  try { const r = await fetch('baked/shaders.gz'); if (!r.ok || !r.body) return; list = JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text()) as List; } catch { return; }
  const g = canvas.getContext('webgl2', list.attrs); if (!g || !g.getExtension('KHR_parallel_shader_compile')) return; // opened just as Godot would, which then gets this same one. Without the extension, asking would mean waiting
  gl = g; warm.open(list.attrs); todo = list.pairs.map((_, i) => i); go();
}
/** The menu is up, or a mission is on: either has to stay smooth */
export const gently = (mission: boolean) => { smooth = true; resting = mission; next = asked = ''; first = null; };
/** A mission is about to be opened: what its map needs is built first, while it downloads */
let next = '', asked = ''; const all = (map: string) => new Set(list?.maps[map] ?? []);
export function hurry(map: string) { if (smooth && list?.maps[map]) { next = map; first = all(map); for (const i of first) if (done.has(i)) warmUp(i); go(); } }
/** How far along what a map needs is, 0 to 1. Asking puts it first in line. Never holds a mission up for long: after 40 s of asking it goes ahead regardless. */
export function ready(map: string): number {
  const need = list?.maps[map]; if (!need || !gl || gl.isContextLost()) return 1; const n = need.reduce((a, i) => a + (done.has(i) ? 1 : 0), 0), now = performance.now();
  if (asked !== map) { asked = map; first = all(map); over = now + 40e3; }
  if (n === need.length || now > over) { asked = ''; first = next && next !== map ? all(next) : null; return 1; } return n / need.length;
}
