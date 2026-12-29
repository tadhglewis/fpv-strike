// The page the game runs in. The whole game, menus included, is Godot's; this starts it, takes some load off the way it talks to WebGL, plays its sound, and records clips, which only a browser can do for it.
import './straight';
import './same-shaders';
import './less-gl';
import { settle } from './quick-gl';
import { gently, hurry, ready, start } from './ahead';
import { arrived, fetchFile } from './fetch';
import { sound } from './sound';

const $ = (id: string) => document.getElementById(id)!, canvas = $('game') as HTMLCanvasElement, wait = $('wait'), fill = $('bar').firstElementChild as HTMLElement;
const fail = (t: string) => { wait.hidden = false; $('bar').hidden = true; $('note').textContent = t; };

/** What a browser may be able to write, best first. H.264 plays nearly everywhere. */
const FORMATS = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.4d0033', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
const format = typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? undefined : FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
let rec: MediaRecorder | null = null, keep = false;
/** Records the picture until told to stop. Nothing leaves the computer: the file goes straight to downloads. */
function record(name: string) {
  if (!format || rec) return; const stream = canvas.captureStream(60), parts: Blob[] = [], r = rec = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: Math.min(40e6, Math.max(10e6, canvas.width * canvas.height * 60 * 0.13)) }); keep = false; $('clip').hidden = false;
  r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; r.onerror = () => { keep = false; r.stop(); };
  r.onstop = () => {
    rec = null; $('clip').hidden = true; stream.getTracks().forEach((t) => t.stop()); if (!keep || !parts.length) return;
    const url = URL.createObjectURL(new Blob(parts, { type: format.split(';')[0] })), a = document.createElement('a'); a.href = url; a.download = `${name}.${format.includes('mp4') ? 'mp4' : 'webm'}`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3);
  }; r.start();
}
/** What the game asks of the page (godot/game/browser.gd) */
Object.assign(window, { fpvShell: { shown: () => { wait.hidden = true; canvas.focus(); }, settled: settle, gently, hurry, ready, fetchFile, arrived, sound, records: () => !!format, record, recorded: (ok: boolean) => { keep = ok; if (rec && rec.state !== 'inactive') rec.stop(); } } });

// The keys go to the game whenever the page is in front, whatever was clicked last
addEventListener('focus', () => canvas.focus()); addEventListener('pointerdown', () => canvas.focus());
void start(canvas);
// Godot's own loader, put beside this page by the export
declare const Engine: { new (c: object): { startGame(o: object): Promise<void> }; getMissingFeatures(o: object): string[] };
const tag = document.createElement('script'); tag.src = 'game.js'; tag.onerror = () => fail('The game could not be downloaded. Check the connection and load the page again.');
tag.onload = () => {
  const missing = Engine.getMissingFeatures({ threads: false }); if (missing.length) { console.error(missing.join('\n')); fail('This browser cannot run the game. A recent Safari, Chrome, Edge or Firefox can.'); return; }
  new Engine({ args: [], canvas, canvasResizePolicy: 2, executable: 'game', mainPack: 'game.pck', focusCanvas: true, gdextensionLibs: [], unloadAfterInit: false })
    .startGame({ onProgress: (n: number, of: number) => { fill.style.width = `${of ? 100 * n / of : 5}%`; } }).catch((e: unknown) => { console.error(e); fail(e instanceof Error ? e.message : String(e)); });
};
document.head.append(tag);
