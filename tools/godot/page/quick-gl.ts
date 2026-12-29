// Godot asks the graphics card three small questions every frame, and each makes the browser wait until the card has caught up with everything drawn so far.
// The page knows the answers, so it gives them itself: which frame buffer is bound, whether clipping is on, and whether a frame buffer that was found whole still is.
const G = WebGL2RenderingContext.prototype, DRAW = 0x8ca9, READ = 0x8ca8, BOUND = 0x8ca6, CLIP = 0xc11, WHOLE = 0x8cd5;
interface Known { draw: WebGLFramebuffer | null; read: WebGLFramebuffer | null; clip: boolean }
const known = new WeakMap<WebGL2RenderingContext, Known>(), whole = new WeakSet<WebGLFramebuffer>(), of = (g: WebGL2RenderingContext) => { let k = known.get(g); if (!k) known.set(g, k = { draw: ask.call(g, BOUND), read: ask.call(g, 0x8caa), clip: g.isEnabled(CLIP) }); return k; };
const ask = G.getParameter, bind = G.bindFramebuffer, drop = G.deleteFramebuffer, check = G.checkFramebufferStatus, on = G.enable, off = G.disable;
G.bindFramebuffer = function (t, f) { const k = of(this); if (t !== READ) k.draw = f; if (t !== DRAW) k.read = f; bind.call(this, t, f); };
G.deleteFramebuffer = function (f) { const k = of(this); if (f) { if (k.draw === f) k.draw = null; if (k.read === f) k.read = null; whole.delete(f); } drop.call(this, f); };
G.enable = function (c) { if (c === CLIP) of(this).clip = true; on.call(this, c); };
G.disable = function (c) { if (c === CLIP) of(this).clip = false; off.call(this, c); };
G.getParameter = function (p) { return p === BOUND ? of(this).draw : p === CLIP ? of(this).clip : ask.call(this, p); };
G.checkFramebufferStatus = function (t) { const k = of(this), f = t === READ ? k.read : k.draw; if (f && (settled || whole.has(f))) return WHOLE; const s = check.call(this, t); if (f && s === WHOLE) whole.add(f); return s; };
for (const n of ['framebufferTexture2D', 'framebufferTextureLayer', 'framebufferRenderbuffer'] as const) { const o = G[n] as (...a: unknown[]) => void; (G as unknown as Record<string, unknown>)[n] = function (this: WebGL2RenderingContext, ...a: unknown[]) { const k = of(this), f = a[0] === READ ? k.read : k.draw; if (f) whole.delete(f); o.apply(this, a); }; }
// A context that is lost and comes back starts from nothing
addEventListener('webglcontextrestored', (e) => { const g = (e.target as HTMLCanvasElement).getContext('webgl2'); if (g) known.delete(g); }, true);
/** Once the menu is up, every kind of frame buffer the game uses has been tried. Later ones differ only in size: they are made again when the picture gets smaller or larger to keep up the speed. */
let settled = false; export const settle = () => { settled = true; };
