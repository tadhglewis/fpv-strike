// Godot's web build draws the finished picture on a hidden canvas, copies that to the page's, and has the browser keep yet another copy between frames. In Safari that cost up to a third of the speed.
// The game draws the whole picture every frame, so it can go straight to the page. The hidden canvas is recognised by its first copy to the page; from then on the page's own takes its place.
// This has to be loaded first, so that the other helpers still see the buffers Godot asked for.
const C = HTMLCanvasElement.prototype, open = C.getContext as (this: HTMLCanvasElement, kind: string, o?: object) => RenderingContext | null;
C.getContext = function (this: HTMLCanvasElement, kind: string, o?: object) { return open.call(this, kind, kind === 'webgl2' ? { ...o, preserveDrawingBuffer: false } : o); } as typeof C.getContext;

const G = WebGL2RenderingContext.prototype, READ = 0x8ca8, DRAW = 0x8ca9, bind = G.bindFramebuffer, copy = G.blitFramebuffer;
interface Bound { read: WebGLFramebuffer | null; draw: WebGLFramebuffer | null; hidden: WebGLFramebuffer | null }
const bound = new WeakMap<WebGL2RenderingContext, Bound>(), of = (g: WebGL2RenderingContext) => { let b = bound.get(g); if (!b) bound.set(g, b = { read: null, draw: null, hidden: null }); return b; };
G.bindFramebuffer = function (t, f) { const b = of(this); if (t !== READ) b.draw = f; if (t !== DRAW) b.read = f; bind.call(this, t, f && f === b.hidden ? null : f); };
G.blitFramebuffer = function (...a) {
  const b = of(this); if (b.draw || !b.read) { copy.apply(this, a); return; } if (b.read === b.hidden) return; // it is there already
  copy.apply(this, a); if (a[2] === this.drawingBufferWidth && a[3] === this.drawingBufferHeight && a[6] === a[2] && a[7] === a[3]) b.hidden = b.read;
};
addEventListener('webglcontextrestored', (e) => { const g = (e.target as HTMLCanvasElement).getContext('webgl2'); if (g) bound.delete(g); }, true);
export {};
