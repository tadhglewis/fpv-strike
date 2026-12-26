import type { Sound } from './audio';
import { linesOf, type MissionDef } from './missions';
import { STOCK, voice, type Line } from './radio';
import { CLIPS } from './voice-list';

// Joins the radio's lines to their recordings in public/voice. A line without one is only text, as if there were no recordings at all, and nothing is fetched for it.

/** Name of a line's recording: who says it, and a hash (32 bit FNV-1a) of who and the text as shown */
export function clipId(l: Pick<Line, 'who' | 'text'>) { const s = `${l.who}|${l.text}`; let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `${l.who}-${(h >>> 0).toString(16).padStart(8, '0')}`; }
const url = (id: string) => `/voice/${id}.m4a`;
/** Hooks the recordings up to the radio. Gives a function to call as a mission starts, which fetches everything that may be said in it. */
export function connectVoices(snd: Pick<Sound, 'voice' | 'voiceLength' | 'stopVoice' | 'keepVoices'>, clips = CLIPS) {
  voice.seconds = (l) => { const id = clipId(l), n = clips[id]; return n ? (snd.voiceLength(url(id)) ?? n) || undefined : undefined; };
  // They were recorded with the radio's noise and clicks on them, so they are played as they are
  voice.speak = (l) => { const id = clipId(l), at = url(id); if (!clips[id] || snd.voiceLength(at) === 0) return false; snd.voice(at, { radio: false }); return true; };
  voice.stop = () => snd.stopVoice();
  return (m: MissionDef) => snd.keepVoices([...new Set([...linesOf(m), ...STOCK].map(clipId))].filter((id) => clips[id]).map(url));
}
