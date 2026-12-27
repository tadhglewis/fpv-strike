import { DEFAULT_TUNE, type Tune } from './physics';
import type { FeedStyle } from './post';
export interface Settings { tune: Tune; tilt: { strike: number; dropper: number; freestyle: number; tusker: number }; fov: number; feed: FeedStyle; quality: 'low' | 'medium' | 'high'; volume: number; /** Loudness of radio talk */ voice: number; /** Radio talk written on screen. Shown anyway while the voice is off */ subtitles: boolean; markers: boolean; dropAid: boolean; infinite: boolean }
export interface Settings { /** Offer to show the best moments again. On unless turned off */ replays?: boolean }
const KEY = 'last-mile.settings.v1';
const D: Settings = { tune: DEFAULT_TUNE, tilt: { strike: 25, dropper: 12, freestyle: 28, tusker: 25 }, fov: 96, feed: 'digital', quality: 'medium', volume: 0.6, voice: 0.8, subtitles: true, markers: true, dropAid: true, infinite: false };
export function loadSettings(): Settings { const d = structuredClone(D); try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>; return { ...d, ...s, tune: { ...d.tune, ...s.tune, rates: { ...d.tune.rates, ...s.tune?.rates } }, tilt: { ...d.tilt, ...s.tilt } }; } catch { return d; } }
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }
export const QUALITY = { low: { dpr: 0.85, samples: 0, world: { albedo: 1024, shadow: 2048, grass: 11000, sky4k: false, aa: false } }, medium: { dpr: 1.1, samples: 2, world: { albedo: 1024, shadow: 3072, grass: 22000, sky4k: true, aa: true } }, high: { dpr: 1.5, samples: 4, world: { albedo: 2048, shadow: 4096, grass: 40000, sky4k: true, aa: true } } };
