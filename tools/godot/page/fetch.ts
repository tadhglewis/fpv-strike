// Downloads for the game. Godot's own take one piece of a file per drawn frame, however fast the network is, so a big file could wait on hundreds of frames.
const QUIET = 10e3; // milliseconds without a byte of anything before a download counts as lost: one may just be queued behind the others
let heard = 0;
const here = new Map<string, number>();
/** Fetches a file and hands it over whole, or null if it could not be had */
export async function fetchFile(url: string, done: (file: Uint8Array | null) => void) {
  const stop = new AbortController(), watch = setInterval(() => { if (performance.now() - heard > QUIET) stop.abort(); }, 1000); let file: Uint8Array | null = null; here.set(url, 0); if (here.size === 1) heard = performance.now();
  try {
    const r = await fetch(url, { signal: stop.signal });
    if (r.ok && r.body) {
      const parts: Uint8Array[] = [], from = r.body.getReader(); let n = 0;
      for (;;) { const { value, done: end } = await from.read(); if (end) break; heard = performance.now(); parts.push(value); n += value.length; here.set(url, n); }
      file = new Uint8Array(n); let at = 0; for (const p of parts) { file.set(p, at); at += p.length; }
    }
  } catch (e) { console.warn(url, String(e)); file = null; }
  clearInterval(watch); here.delete(url); done(file);
}
/** How many bytes of it are here so far */
export const arrived = (url: string) => here.get(url) ?? 0;
