import { rng } from '../noise';
import { LOOPED } from './loops';
import { SHOTS } from './shots';
// Makes every sound away from the main thread, so nothing on screen waits for it.
const out = self as unknown as { postMessage(m: unknown, move: Transferable[]): void }, r = rng(90210);
for (const j of [...SHOTS, ...LOOPED]) { const { sr, ch } = j.make(r); out.postMessage({ key: j.key, sr, ch }, ch.map((c) => c.buffer as ArrayBuffer)); }
out.postMessage({ end: true }, []);
