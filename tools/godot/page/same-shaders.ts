// For every material Godot first builds a version with all lights, reflections and fog, and only then the one that is drawn. Ours light themselves, so the first is never drawn: here it is built as lean as the second.
// That makes most of the text the browser is given the same as text it has seen. Each is translated once and used again, which takes seconds off starting a mission.
const G = WebGL2RenderingContext.prototype, { createShader, shaderSource, compileShader, attachShader, detachShader, deleteShader, getShaderParameter, getShaderInfoLog } = G;
const OFF = ['LIGHTMAP', 'LIGHT_DIRECTIONAL', 'LIGHT_OMNI', 'LIGHT_SPOT', 'LIGHT_AREA', 'REFLECTION_PROBE'].map((x) => `#define DISABLE_${x}`), NO_FOG = '#define DISABLE_FOG', LOOK = ['#define BASE_PASS', '#define APPLY_TONEMAPPING'], REST = '#define GLOBAL_SHADER_UNIFORM_TEXTURE_WIDTH_SHIFT';
// It also builds one of each that only measures depth, for a first round this game goes without in a browser (depth_prepass in project.godot) and for shadows of its own, which are not used either. That was half of all the building. These stand in for it.
const DEPTH = /^#define MODE_RENDER_DEPTH\s*$/m, NOTHING = ['#version 300 es\nvoid main(){ gl_Position = vec4(2., 2., 2., 1.); }\n', '#version 300 es\nprecision mediump float;\nvoid main(){}\n'];
/** The same shader with its switches in one fixed order, without those that change nothing for a material that lights itself */
function lean(text: string, pixels: boolean) {
  const at = text.indexOf(REST); if (at < 0 || !text.includes('#define MODE_UNSHADED\n')) return text;
  if (DEPTH.test(text)) return NOTHING[+pixels];
  const head = text.slice(0, at).split('\n'), first = !head.includes(OFF[1]), drop = new Set([...OFF, NO_FOG, ...LOOK, '#define USE_RADIANCE_MAP']);
  const on = [...OFF, ...(first || head.includes(NO_FOG) ? [NO_FOG] : []), ...LOOK.filter((x) => head.includes(x))], t = [head[0], ...on, ...head.slice(1).filter((x) => !drop.has(x))].join('\n') + text.slice(at);
  return pixels && t.split('USE_INSTANCING').length === 2 ? t.replace('#define USE_INSTANCING\n', '') : t;
}
interface Known { real: WebGLShader; built: boolean }
const known = new WeakMap<WebGL2RenderingContext, Map<string, Known>>(), kind = new WeakMap<WebGLShader, number>(), is = new WeakMap<WebGLShader, Known>();
const real = (s: WebGLShader) => is.get(s)?.real ?? s;
G.createShader = function (type) { const s = createShader.call(this, type); if (s) kind.set(s, type); return s; };
function built(g: WebGL2RenderingContext, type: number, t: string): Known | null {
  const k = `${type} ${t}`; let all = known.get(g); if (!all) known.set(g, all = new Map()); let x = all.get(k);
  if (!x) { const r = createShader.call(g, type); if (!r) return null; shaderSource.call(g, r, t); all.set(k, x = { real: r, built: false }); } return x;
}
/** Has the browser translate one ahead of time. The game gets this same one when it asks. */
export function ahead(g: WebGL2RenderingContext, type: number, t: string) { const x = built(g, type, t); if (x && !x.built) { x.built = true; compileShader.call(g, x.real); } return x?.real ?? null; }
G.shaderSource = function (s, text) { const type = kind.get(s)!, t = lean(text, type === this.FRAGMENT_SHADER), x = built(this, type, t); if (x) is.set(s, x); else shaderSource.call(this, s, t); };
G.compileShader = function (s) { const x = is.get(s); if (!x) return compileShader.call(this, s); if (!x.built) { x.built = true; compileShader.call(this, x.real); } };
G.getShaderParameter = function (s, p) { return getShaderParameter.call(this, real(s), p); }; G.getShaderInfoLog = function (s) { return getShaderInfoLog.call(this, real(s)); };
G.attachShader = function (p, s) { attachShader.call(this, p, real(s)); };
G.detachShader = function (p, s) { detachShader.call(this, p, real(s)); };
// Only the stand-in goes. The built one is kept for the next material that needs it.
G.deleteShader = function (s) { if (s) is.delete(s); deleteShader.call(this, s); };
addEventListener('webglcontextrestored', (e) => { const g = (e.target as HTMLCanvasElement).getContext('webgl2'); if (g) known.delete(g); }, true);
