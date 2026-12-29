// Godot sets everything again for every object it draws: some 27,000 orders a frame, most of them saying what was already so. Each one costs time on its way to the graphics card, most of all in Safari.
// This remembers what was last sent and passes on only what changes. What a draw reads (the vertex layout) waits until something is drawn.
type GL = WebGL2RenderingContext; type Fn = (this: GL, ...a: any[]) => any;
const G = WebGL2RenderingContext.prototype as unknown as Record<string, Fn>, ARRAY = 0x8892, INDEX = 0x8893, UNIT0 = 0x84c0;
/** One vertex stream: its buffer and layout as asked for (w) and as sent (s) */
interface Stream { w: unknown[]; s: unknown[]; each: number; sentEach: number }
interface Layout { on: number; sentOn: number; late: number; of: Stream[]; index: WebGLBuffer | null | undefined }
class State {
  array: WebGLBuffer | null = null; sentArray: WebGLBuffer | null = null; unit = UNIT0; sentUnit = UNIT0; program: WebGLProgram | null | undefined; caps = new Map<number, boolean>(); rest = new Map<string, unknown[]>();
  tex: Map<number, WebGLTexture | null>[] = []; fixed: (string | null)[] = []; none = fresh(); at: Layout = this.none; vao: WebGLVertexArrayObject | null = null; all = new WeakMap<WebGLVertexArrayObject, Layout>();
}
function fresh(): Layout { return { on: 0, sentOn: 0, late: 0, of: Array.from({ length: 16 }, () => ({ w: [], s: [], each: 0, sentEach: 0 })), index: undefined }; }
const states = new WeakMap<GL, State>(); let lastGl: GL | null = null, lastState: State | null = null;
const of = (g: GL): State => { if (g === lastGl) return lastState!; let s = states.get(g); if (!s) states.set(g, s = new State()); lastGl = g; lastState = s; return s; };
const real: Record<string, Fn> = {}, take = (k: string) => (real[k] = G[k]), put = (k: string, f: (o: Fn) => Fn) => { const o = take(k); G[k] = f(o); };
const same = (a: unknown[], b: unknown[]) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const useArray = (g: GL, s: State, b: WebGLBuffer | null) => { if (s.sentArray !== b) { real.bindBuffer.call(g, ARRAY, b); s.sentArray = b; } };
const useUnit = (g: GL, s: State) => { if (s.sentUnit !== s.unit) { real.activeTexture.call(g, s.unit); s.sentUnit = s.unit; } };

// Lists of corners. To hide part of a mesh Godot writes to one of these as if it were an ordinary buffer. Browsers refuse that without a word and nothing gets hidden, so it goes through the one door they do allow.
const corners = new WeakSet<WebGLBuffer>(), COPY = 0x8f37;
put('bindBuffer', (o) => function (t, b) { const s = of(this); if (t === ARRAY) { s.array = b; return; } if (t === INDEX) { if (b) corners.add(b); if (s.at.index === b) return; s.at.index = b; } o.call(this, t, b); });
put('deleteBuffer', (o) => function (b) { const s = of(this); if (b) { if (s.array === b) s.array = null; if (s.sentArray === b) s.sentArray = null; if (s.at.index === b) s.at.index = null; } o.call(this, b); });
for (const k of ['bufferData', 'bufferSubData', 'getBufferSubData', 'copyBufferSubData', 'getBufferParameter']) put(k, (o) => function (...a) {
  const s = of(this); if (a[0] === ARRAY && s.array && corners.has(s.array)) { real.bindBuffer.call(this, COPY, s.array); (globalThis as { hidden?: number }).hidden = ((globalThis as { hidden?: number }).hidden ?? 0) + 1; return o.call(this, COPY, ...a.slice(1)); }
  useArray(this, s, s.array); return o.apply(this, a);
});

put('bindVertexArray', (o) => function (v) { const s = of(this); if (s.vao === v) return; s.vao = v; let l = s.none; if (v) { l = s.all.get(v)!; if (!l) s.all.set(v, l = fresh()); } s.at = l; o.call(this, v); });
put('deleteVertexArray', (o) => function (v) { const s = of(this); if (v && s.vao === v) { s.vao = null; s.at = s.none; } o.call(this, v); });
put('enableVertexAttribArray', () => function (i) { of(this).at.on |= 1 << i; });
put('disableVertexAttribArray', () => function (i) { of(this).at.on &= ~(1 << i); });
const late = (l: Layout, i: number) => { const t = l.of[i]; if (t.each === t.sentEach && same(t.w, t.s)) l.late &= ~(1 << i); else l.late |= 1 << i; };
put('vertexAttribDivisor', () => function (i, n) { const l = of(this).at; l.of[i].each = n; late(l, i); });
put('vertexAttribPointer', () => function (i, n, t, norm, step, from) { const s = of(this); s.at.of[i].w = [s.array, n, t, !!norm, step, from]; late(s.at, i); });
put('vertexAttribIPointer', () => function (i, n, t, step, from) { const s = of(this); s.at.of[i].w = [s.array, n, t, step, from]; late(s.at, i); });
const layout = (g: GL) => {
  const s = of(g), l = s.at; let d = l.on ^ l.sentOn;
  while (d) { const i = 31 - Math.clz32(d & -d); d &= d - 1; real[l.on & (1 << i) ? 'enableVertexAttribArray' : 'disableVertexAttribArray'].call(g, i); } l.sentOn = l.on;
  let p = l.late & l.on; l.late &= ~p;
  while (p) {
    const i = 31 - Math.clz32(p & -p), t = l.of[i], w = t.w; p &= p - 1;
    if (!same(w, t.s)) { useArray(g, s, w[0] as WebGLBuffer | null); if (w.length === 6) real.vertexAttribPointer.call(g, i, w[1], w[2], w[3], w[4], w[5]); else real.vertexAttribIPointer.call(g, i, w[1], w[2], w[3], w[4]); t.s = w; }
    if (t.each !== t.sentEach) { real.vertexAttribDivisor.call(g, i, t.each); t.sentEach = t.each; }
  }
};
for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) put(k, (o) => function (...a) { layout(this); o.apply(this, a); });
// The value a stream has when it is switched off
put('vertexAttribI4ui', (o) => function (i, x, y, z, w) { const s = of(this), v = `${x},${y},${z},${w}`; if (s.fixed[i] === v) return; s.fixed[i] = v; o.call(this, i, x, y, z, w); });
for (const k of ['vertexAttrib1f', 'vertexAttrib2f', 'vertexAttrib3f', 'vertexAttrib4f', 'vertexAttrib1fv', 'vertexAttrib2fv', 'vertexAttrib3fv', 'vertexAttrib4fv', 'vertexAttribI4i', 'vertexAttribI4iv', 'vertexAttribI4uiv']) put(k, (o) => function (i, ...a) { of(this).fixed[i] = null; o.call(this, i, ...a); });

put('activeTexture', () => function (u) { of(this).unit = u; });
put('bindTexture', (o) => function (t, x) { const s = of(this), m = s.tex[s.unit - UNIT0] ??= new Map(); if (m.get(t) === x) return; useUnit(this, s); m.set(t, x); o.call(this, t, x); });
put('deleteTexture', (o) => function (x) { if (x) for (const m of of(this).tex) if (m) for (const [t, v] of m) if (v === x) m.set(t, null); o.call(this, x); });
for (const k of Object.getOwnPropertyNames(G)) if (/^(tex(Image|SubImage|Storage|Parameter)|compressedTex|copyTex|generateMipmap|getTexParameter)/.test(k)) put(k, (o) => function (...a) { useUnit(this, of(this)); return o.apply(this, a); });

put('useProgram', (o) => function (p) { const s = of(this); if (s.program === p) return; s.program = p; o.call(this, p); });
put('linkProgram', (o) => function (p) { const s = of(this); s.program = undefined; o.call(this, p); });
put('enable', (o) => function (c) { const m = of(this).caps; if (m.get(c) === true) return; m.set(c, true); o.call(this, c); });
put('disable', (o) => function (c) { const m = of(this).caps; if (m.get(c) === false) return; m.set(c, false); o.call(this, c); });
for (const k of ['blendFuncSeparate', 'blendEquation', 'depthFunc', 'depthMask', 'cullFace']) put(k, (o) => function (...a) { const m = of(this).rest, b = m.get(k); if (b && same(a, b)) return; m.set(k, a); o.apply(this, a); });
for (const [k, spoils] of [['blendFunc', 'blendFuncSeparate'], ['blendEquationSeparate', 'blendEquation']]) put(k, (o) => function (...a) { of(this).rest.delete(spoils); o.apply(this, a); });

// Single values and vectors a shader is given. Lists are always passed on
type Place = WebGLUniformLocation & { was?: Float64Array; n?: number; list?: boolean };
put('getUniformLocation', (o) => function (p, name) { const l = o.call(this, p, name) as Place | null; if (l && String(name).includes('[')) l.list = true; return l; });
for (const [k, n] of [['1fv', 1], ['2fv', 2], ['3fv', 3], ['4fv', 4], ['1iv', 1], ['2iv', 2], ['3iv', 3], ['4iv', 4], ['1uiv', 1], ['2uiv', 2], ['3uiv', 3], ['4uiv', 4]] as const) put('uniform' + k, (o) => function (l: Place | null, d: ArrayLike<number>, from = 0, len = 0) {
  if (!l) return; if (l.list || (len || d.length - from) !== n) { l.n = 0; o.call(this, l, d, from, len); return; }
  const was = l.was ??= new Float64Array(4); if (l.n === n) { let i = 0; while (i < n && was[i] === d[from + i]) i++; if (i === n) return; }
  for (let i = 0; i < n; i++) was[i] = d[from + i]; l.n = n; o.call(this, l, d, from, len);
});
for (const k of ['1f', '1i', '1ui']) put('uniform' + k, (o) => function (l: Place | null, x: number) { if (!l) return; if (!l.list) { const was = l.was ??= new Float64Array(4); if (l.n === 1 && was[0] === x) return; was[0] = x; l.n = 1; } o.call(this, l, x); });
for (const k of ['2f', '3f', '4f', '2i', '3i', '4i', '2ui', '3ui', '4ui']) put('uniform' + k, (o) => function (l: Place | null, ...a) { if (!l) return; l.n = 0; o.call(this, l, ...a); });

// Godot puts down a marker after each flat picture it draws, and later asks if the card has got that far, only to choose between using a small buffer again and taking another one. Asking stops the page until the card answers,
// and using the buffer early is safe, so a marker simply counts as reached once it is three frames old.
let frame = 0; requestAnimationFrame(function next() { frame++; requestAnimationFrame(next); });
const marks = new WeakMap<object, number>(), DONE = 0x9119, NOT_YET = 0x9118, STATUS = 0x9114, REACHED = 0x911a;
put('fenceSync', () => function () { const m = {}; marks.set(m, frame); return m; });
put('getSyncParameter', (o) => function (m, k) { const at = marks.get(m); return at === undefined ? o.call(this, m, k) : k === STATUS ? (frame - at >= 3 ? DONE : NOT_YET) : null; });
put('deleteSync', (o) => function (m) { if (m && !marks.has(m)) o.call(this, m); });
put('clientWaitSync', (o) => function (m, ...a) { if (!marks.has(m)) return o.call(this, m, ...a); real.finish.call(this); return REACHED; });
put('waitSync', (o) => function (m, ...a) { if (!marks.has(m)) o.call(this, m, ...a); });
take('finish');

// Anyone who asks gets the truth
for (const k of ['getParameter', 'getVertexAttrib', 'getVertexAttribOffset', 'isEnabled']) put(k, (o) => function (...a) { const s = of(this); useArray(this, s, s.array); useUnit(this, s); if (k !== 'getParameter') layout(this); return o.apply(this, a); });
addEventListener('webglcontextrestored', (e) => { const g = (e.target as HTMLCanvasElement).getContext('webgl2'); if (g) { states.delete(g); lastGl = null; } }, true);
export {};
