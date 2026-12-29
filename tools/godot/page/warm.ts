// A shader that is built is still not ready: the graphics card finishes it for the very way it is drawn with (kind of picture, layout of the corners, see-through or not) the first time that happens, and everything waits.
// For a new player that was some six seconds after the download. So while a map downloads, each is drawn with once here, too small to see, on a canvas of its own where nothing can get mixed up with the game's. The computer keeps the result for all to use.
/** [triangles or lines, picture: [place, texture or not, format, samples] or 0 for the page's own, corners: [number, step, size, type, whole, stride, integer], fixed whole-number values, blending, colours written] */
export type Way = [number, [number, string, number, number][] | 0, [number, number, number, number, number, number, number][], number[], [number[], number[]] | 0, boolean[]];
let g: WebGL2RenderingContext | null = null, zeros: WebGLBuffer | null = null; const wait: { p: WebGLProgram; ways: Way[] }[] = [], pictures = new Map<string, WebGLFramebuffer | null>();
const DONE = 0x91b1, BYTES = 1 << 16;
export function open(attrs: WebGLContextAttributes) {
  const c = document.createElement('canvas'); c.width = c.height = 4; g = c.getContext('webgl2', attrs); if (!g || !g.getExtension('KHR_parallel_shader_compile')) { g = null; return; }
  for (const x of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear']) g.getExtension(x);
  zeros = g.createBuffer(); g.bindBuffer(g.UNIFORM_BUFFER, zeros); g.bufferData(g.UNIFORM_BUFFER, BYTES, g.STATIC_DRAW); g.bindBufferBase(g.UNIFORM_BUFFER, 0, zeros); g.viewport(0, 0, 4, 4);
}
/** Lines one up, to be drawn with in these ways */
export function add(vertex: string, pixels: string, ways: Way[]) {
  if (!g || !ways.length) return; const p = g.createProgram(); if (!p) return;
  for (const [kind, text] of [[g.VERTEX_SHADER, vertex], [g.FRAGMENT_SHADER, pixels]] as const) { const s = g.createShader(kind); if (!s) return; g.shaderSource(s, text); g.compileShader(s); g.attachShader(p, s); g.deleteShader(s); } g.linkProgram(p); wait.push({ p, ways });
}
/** Draws with those that are built, until the given time */
export function step(until: number) {
  for (let i = 0; g && i < wait.length && performance.now() < until;) { const { p, ways } = wait[i]; if (!g.getProgramParameter(p, DONE)) { i++; continue; } wait.splice(i, 1); if (g.getProgramParameter(p, g.LINK_STATUS)) { units(g, p); for (const w of ways) draw(g, w); g.flush(); } g.deleteProgram(p); }
}
export const busy = () => !!g && wait.length > 0;
/** Pictures of different kinds may not share a place, not even when there are none */
function units(g: WebGL2RenderingContext, p: WebGLProgram) {
  g.useProgram(p); const place = new Map<number, number>(); let next = 0; const many = g.getProgramParameter(p, g.ACTIVE_UNIFORMS) as number, SAMPLERS = new Set([0x8b5e, 0x8b5f, 0x8b60, 0x8b62, 0x8dc1, 0x8dc4, 0x8dc5, 0x8dca, 0x8dcb, 0x8dcc, 0x8dcf, 0x8dd2, 0x8dd3, 0x8dd4, 0x8dd7]);
  for (let i = 0; i < many; i++) { const u = g.getActiveUniform(p, i); if (!u || !SAMPLERS.has(u.type)) continue; let at = place.get(u.type); if (at === undefined) place.set(u.type, at = next++); g.uniform1iv(g.getUniformLocation(p, u.name), new Int32Array(u.size).fill(at)); }
}
function picture(g: WebGL2RenderingContext, parts: Exclude<Way[1], 0>) {
  const k = JSON.stringify(parts); let f = pictures.get(k); if (f !== undefined) return f; f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f);
  for (const [place, kind, format, samples] of parts) {
    if (kind === 't') { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, format, 4, 4); g.framebufferTexture2D(g.FRAMEBUFFER, place, g.TEXTURE_2D, t, 0); g.bindTexture(g.TEXTURE_2D, null); }
    else { const r = g.createRenderbuffer(); g.bindRenderbuffer(g.RENDERBUFFER, r); g.renderbufferStorageMultisample(g.RENDERBUFFER, samples, format, 4, 4); g.framebufferRenderbuffer(g.FRAMEBUFFER, place, g.RENDERBUFFER, r); }
  }
  if (g.checkFramebufferStatus(g.FRAMEBUFFER) !== g.FRAMEBUFFER_COMPLETE) f = null; pictures.set(k, f); return f;
}
function draw(g: WebGL2RenderingContext, [mode, parts, corners, whole, blend, colours]: Way) {
  const f = parts ? picture(g, parts) : null; if (parts && !f) return; g.bindFramebuffer(g.FRAMEBUFFER, f); const v = g.createVertexArray(); g.bindVertexArray(v); g.bindBuffer(g.ARRAY_BUFFER, zeros);
  for (const [i, each, size, type, norm, stride, int] of corners) { g.enableVertexAttribArray(i); if (int) g.vertexAttribIPointer(i, size, type, stride, 0); else g.vertexAttribPointer(i, size, type, !!norm, stride, 0); g.vertexAttribDivisor(i, each); }
  for (let i = 0; i < 16; i++) if (whole.includes(i)) g.vertexAttribI4ui(i, 0, 0, 0, 0); else g.vertexAttrib4f(i, 0, 0, 0, 1);
  if (blend) { const [a, b, c, d] = blend[0]; g.enable(g.BLEND); g.blendFuncSeparate(a, b, c, d); g.blendEquationSeparate(blend[1][0], blend[1][1]); } else g.disable(g.BLEND);
  g.colorMask(colours[0], colours[1], colours[2], colours[3]); g.drawArraysInstanced(mode, 0, 3, 1); g.bindVertexArray(null); g.deleteVertexArray(v);
}
