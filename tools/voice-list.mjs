// node tools/voice-list.mjs : lists the recordings in public/voice, with their lengths, in src/voice-list.ts. Run it whenever clips are added or removed, so the game never asks for one that is not there.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../public/voice/', import.meta.url), out = new URL('../src/voice-list.ts', import.meta.url);
/** Seconds, from the movie header of an m4a file */
export function seconds(b) { const i = b.indexOf('mvhd'); if (i < 0) throw new Error('no movie header'); const at = i + 4, long = b[at] === 1; return long ? Number(b.readBigUInt64BE(at + 24)) / b.readUInt32BE(at + 20) : b.readUInt32BE(at + 16) / b.readUInt32BE(at + 12); }
export function clips() { const o = {}; if (existsSync(dir)) for (const f of readdirSync(dir).sort()) if (/^[a-z]+-[0-9a-f]{8}\.m4a$/.test(f)) o[f.slice(0, -4)] = +seconds(readFileSync(new URL(f, dir))).toFixed(2); return o; }
export const source = (o) => `// Made by tools/voice-list.mjs from what is in public/voice. Do not edit by hand.\n/** Seconds each recording lasts, by its id */\nexport const CLIPS: Record<string, number> = {${Object.entries(o).map(([k, v]) => `\n  '${k}': ${v},`).join('')}${Object.keys(o).length ? '\n' : ''}};\n`;
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) { const o = clips(); writeFileSync(out, source(o)); console.log(`${Object.keys(o).length} recordings listed`); }
