import type { MapDef } from './maps';
import { smooth } from './noise';
/** Where the middle of Kesten lies from the country south of it. The road north leaves each map where it enters the next. */
const SEEN: Record<string, [number, number]> = { lowlands: [340, -4400], fields: [340, -4400], works: [0, -2200], yard: [0, -2200] };
export const skylineAt = (id: string): [number, number] | null => SEEN[id] ?? null;
/** Hills sink towards the city, so it is not hidden behind the ridge: 1 leaves the land alone. */
export function skylineDip(m: MapDef, x: number, z: number): number {
  const at = SEEN[m.id]; if (!at || z > -900) return 1; const t = (-900 - z) / (-900 - at[1]); // a widening trough from the edge of the map to the city
  const side = Math.abs(x - at[0] * Math.min(1, t)), w = 420 + 700 * Math.min(1, t); return 1 - 0.93 * smooth(0, 0.35, t) * (1 - smooth(w, w + 900, side)) * (1 - smooth(1.7, 2.6, t));
}
