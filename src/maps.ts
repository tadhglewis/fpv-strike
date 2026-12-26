import { ROADS } from './euroa-data';
import { CITY_MAPS, type CitySpec } from './maps-city';
import type { FarmKind } from './farm';
import { HOME, STREETS, TOWN } from './home-data';
// Map layouts. Coordinates are metres, x east, z south; the map spans +-1024.
export type P2 = [number, number];
export interface RoadDef { pts: P2[]; width: number; paved: boolean; /** Already part of the ground (a city street): there to drive along, not to be drawn */ laid?: boolean }
export interface TrenchDef { pts: P2[] }
export type BuildingKind = 'house' | 'ruin' | 'barn' | 'warehouse' | 'bunker' | 'tower' | 'tank' | 'villa' | FarmKind;
export interface BuildingDef { kind: BuildingKind; x: number; z: number; yaw: number; w?: number; d?: number; h?: number; /** Lets a mission ask how much of it still stands */ tag?: string; /** People live here: counted by World.homes() */ home?: boolean; /** Wrecked before the mission began */ hurt?: boolean }
export type SkyId = 'day' | 'sunset' | 'overcast' | 'night';
export interface MapDef {
  id: string; name: string; blurb: string; seed: number; hills: number; rim: number; forest: number; pine: number;
  dryness: number; craters: { x: number; z: number; r: number; n: number }[];
  pad: { x: number; z: number; yaw: number };
  roads: RoadDef[]; trenches: TrenchDef[]; buildings: BuildingDef[]; flats: { x: number; z: number; r: number; gravel?: boolean }[];
  poles: P2[][]; /** A real place: ground, trees and photos come from public/<id>, see survey.ts */ survey?: boolean;
  /** Never fought over: no ammunition or army crates lying about */ peace?: boolean;
  /** Mown ground, kept clear of long grass */ lawn?: { x: number; z: number; r: number };
  /** Trees placed by eye from photos, standing in for any the survey has at the same spot. `sp` is an index into DEFS in trees.ts. */ planted?: { x: number; z: number; h: number; sp: number }[];
  /** Built by city.ts from the plan in maps-city.ts */ city?: CitySpec;
}
const D = Math.PI / 180;
/** Launch pad for the house mission, on open ground clear of buildings and streets */
const HOME_PAD = { x: -400, z: 400, yaw: -0.79 };
/** The invented farm on the Euroa map: where the house stands, and the launch pad. Both must be on open, fairly level ground. */
const FARM = { x: 25, z: -475, yaw: 0 }, FARM_PAD = { x: 250, z: -100, yaw: 0.54 };
/** A farm building, placed in metres from the house with the farm's own turn. Each has its own tag, so a mission can ask for one at a time. */
const onFarm = (kind: FarmKind, dx: number, dz: number, yaw: number, w: number, d: number, tag: string): BuildingDef => ({ kind, x: FARM.x + Math.cos(FARM.yaw) * dx + Math.sin(FARM.yaw) * dz, z: FARM.z - Math.sin(FARM.yaw) * dx + Math.cos(FARM.yaw) * dz, yaw: FARM.yaw + yaw, w, d, h: 6, tag });
const FARM_BUILDINGS = [onFarm('farmhouse', 0, 0, 0, 18, 15, 'farmhouse'), onFarm('tankstand', 13, -13, 0.1, 4, 4, 'tank'), onFarm('woolshed', 50, -16, 0.35, 26, 24, 'woolshed'), onFarm('shed', -34, 6, 0.5, 14, 8, 'sheds'), onFarm('windmill', -24, -34, -0.4, 4, 4, 'windmill')];
const NIGHT = 0.2;
export const SKIES: Record<SkyId, { file: string; name: string; exposure: number; /** Sun strength against the photo, whose sun is clipped */ sun: number; /** Sky fill light */ fill: number; fog: number; /** Brightness of the sky photo as seen, against the ground it lights */ back: number; /** White balance and saturation of the camera */ tint: [number, number, number]; sat: number; /** Colour laid over the sunlight */ warm: [number, number, number]; /** Night: how much darker than daylight the world is. Fires, tracers and headlights are not dimmed, so they stand out. */ dim?: number }> = {
  day: { file: 'kloofendal_48d_partly_cloudy_puresky', name: 'Midday, broken cloud', exposure: 1.7, sun: 2.2, fill: 0.75, fog: 0.00022, back: 0.84, tint: [1.03, 1, 0.95], sat: 1.22, warm: [1, 0.93, 0.8] },
  sunset: { file: 'qwantani_sunset_puresky', name: 'Low sun', exposure: 1.5, sun: 1.5, fill: 0.85, fog: 0.00032, back: 0.5, tint: [1.02, 1, 0.98], sat: 1.18, warm: [0.97, 1.06, 1.25] },
  overcast: { file: 'kloofendal_overcast_puresky', name: 'Overcast', exposure: 1, sun: 1, fill: 1, fog: 0.00055, back: 0.62, tint: [1.05, 1, 0.93], sat: 1.3, warm: [1, 1, 1] },
  // The midday photo with nearly all its light taken away. Its sun stands in for a high moon, so shadows and cloud edges stay crisp.
  night: { file: 'kloofendal_48d_partly_cloudy_puresky', name: 'Moonlit night', exposure: 1.7 * NIGHT, sun: 2.4 * NIGHT, fill: 0.7 * NIGHT, fog: 0.0004, back: 0.35 * NIGHT, tint: [0.82, 0.96, 1.2], sat: 0.72, warm: [0.72, 0.86, 1.1], dim: NIGHT },
};

export const MAPS: Record<string, MapDef> = {
  lowlands: {
    id: 'lowlands', name: 'Borova Lowlands', blurb: 'Farmland cut by treelines, with a shelled village and a trench line.',
    seed: 11, hills: 16, rim: 70, forest: 0.32, pine: 0.15, dryness: 0.42,
    pad: { x: 20, z: 640, yaw: 0 },
    roads: [
      { pts: [[-130, 1100], [-120, 700], [-60, 420], [-40, 200], [10, 20], [0, -160], [70, -420], [60, -700], [140, -1100]], width: 6.5, paved: true },
      { pts: [[-1100, -60], [-700, -20], [-380, 40], [-40, 60], [330, 10], [640, 60], [1100, 30]], width: 4.5, paved: false },
      { pts: [[60, -430], [300, -470], [520, -420], [700, -520], [1100, -560]], width: 4, paved: false },
      { pts: [[-110, 660], [-50, 645], [10, 650]], width: 3.5, paved: false },
      { pts: [[60, -640], [-180, -620], [-420, -560], [-560, -380], [-600, -30]], width: 4, paved: false },
    ],
    trenches: [
      { pts: [[-430, -210], [-400, -222], [-376, -205], [-350, -220], [-322, -204], [-296, -222], [-268, -208], [-240, -224], [-212, -210], [-180, -220]] },
      { pts: [[-322, -204], [-318, -236], [-330, -262], [-316, -286]] },
      { pts: [[180, -230], [208, -218], [236, -234], [262, -220], [292, -236], [320, -222], [352, -234]] },
    ],
    flats: [{ x: 20, z: 645, r: 16, gravel: true }, { x: 520, z: -380, r: 34, gravel: true }, { x: -470, z: -500, r: 30 }],
    buildings: [
      { kind: 'house', x: -28, z: 128, yaw: 80 * D }, { kind: 'house', x: 14, z: 104, yaw: -96 * D }, { kind: 'ruin', x: -34, z: 88, yaw: 84 * D },
      { kind: 'house', x: 38, z: 72, yaw: 2 * D }, { kind: 'ruin', x: 74, z: 76, yaw: -6 * D }, { kind: 'house', x: 112, z: 68, yaw: 4 * D },
      { kind: 'house', x: -66, z: 40, yaw: 178 * D }, { kind: 'ruin', x: -104, z: 36, yaw: 184 * D }, { kind: 'house', x: -146, z: 62, yaw: -6 * D },
      { kind: 'house', x: 40, z: 22, yaw: 174 * D }, { kind: 'barn', x: 88, z: 14, yaw: 184 * D }, { kind: 'ruin', x: 24, z: -22, yaw: -92 * D },
      { kind: 'house', x: -22, z: -40, yaw: 92 * D }, { kind: 'house', x: 26, z: -66, yaw: -86 * D }, { kind: 'ruin', x: -24, z: -86, yaw: 88 * D },
      { kind: 'house', x: 152, z: 24, yaw: 178 * D }, { kind: 'barn', x: -190, z: 24, yaw: 180 * D }, { kind: 'house', x: -20, z: -128, yaw: 94 * D },
      { kind: 'barn', x: 540, z: -392, yaw: 20 * D }, { kind: 'bunker', x: -316, z: -296, yaw: 10 * D }, { kind: 'bunker', x: 270, z: -262, yaw: -8 * D },
      { kind: 'tower', x: 505, z: -360, yaw: 0 },
    ],
    craters: [{ x: -300, z: -190, r: 150, n: 90 }, { x: 260, z: -210, r: 130, n: 60 }, { x: 0, z: 0, r: 170, n: 34 }, { x: 80, z: -420, r: 120, n: 18 }],
    poles: [[[-138, 700], [-78, 420], [-56, 210], [-14, 30], [-14, -160], [52, -420], [46, -700]], [[-700, -34], [-380, 26], [-60, 74], [330, -4], [640, 46]]],
  },
  works: {
    id: 'works', name: 'Kesten Works', blurb: 'An industrial yard and fuel depot in pine-covered hills.',
    seed: 47, hills: 34, rim: 130, forest: 0.62, pine: 0.8, dryness: 0.3,
    pad: { x: -60, z: 760, yaw: 0 },
    roads: [
      { pts: [[-200, 1100], [-150, 780], [-90, 560], [20, 380], [30, 200], [0, 60], [0, -200], [60, -460], [260, -640], [400, -1100]], width: 7, paved: true },
      { pts: [[-1100, 140], [-620, 60], [-300, 110], [0, 62], [300, 90], [620, 0], [1100, 70]], width: 5, paved: false },
      { pts: [[60, -460], [-160, -520], [-400, -470], [-620, -560], [-1100, -520]], width: 4, paved: false },
      { pts: [[-146, 772], [-100, 768], [-66, 764]], width: 3.5, paved: false },
    ],
    trenches: [{ pts: [[-150, 190], [-122, 178], [-96, 192], [-70, 180], [-44, 194]] }, { pts: [[80, 196], [108, 182], [136, 196], [162, 184]] }],
    flats: [{ x: -60, z: 765, r: 16, gravel: true }, { x: 0, z: -60, r: 165, gravel: true }, { x: 270, z: -90, r: 70, gravel: true }, { x: -400, z: -440, r: 34 }],
    buildings: [
      { kind: 'warehouse', x: -62, z: -20, yaw: 0, w: 26, d: 58, h: 9 }, { kind: 'warehouse', x: -108, z: -26, yaw: 0, w: 24, d: 46, h: 8 },
      { kind: 'warehouse', x: 58, z: -40, yaw: 0, w: 30, d: 64, h: 11 }, { kind: 'warehouse', x: -64, z: -112, yaw: 90 * D, w: 24, d: 50, h: 8, tag: 'hq' },
      { kind: 'barn', x: 62, z: -118, yaw: 90 * D }, { kind: 'ruin', x: 104, z: 24, yaw: 90 * D }, { kind: 'bunker', x: -28, z: 40, yaw: 90 * D },
      { kind: 'bunker', x: 28, z: 44, yaw: -90 * D }, { kind: 'house', x: -118, z: 34, yaw: 0 }, { kind: 'tower', x: 118, z: -92, yaw: 0 },
      { kind: 'tank', x: 244, z: -112, yaw: 0, w: 8, h: 11 }, { kind: 'tank', x: 270, z: -112, yaw: 0, w: 8, h: 11 }, { kind: 'tank', x: 296, z: -112, yaw: 0, w: 8, h: 11 },
      { kind: 'tank', x: 244, z: -84, yaw: 0, w: 8, h: 11 }, { kind: 'tank', x: 270, z: -84, yaw: 0, w: 8, h: 11 }, { kind: 'barn', x: 284, z: -48, yaw: 0 },
    ],
    craters: [{ x: 20, z: 140, r: 150, n: 40 }, { x: -20, z: -60, r: 140, n: 18 }],
    poles: [[[-164, 780], [-104, 560], [6, 380], [16, 210], [-14, 60]]],
  },
  home: {
    id: 'home', name: 'Euroa Township', blurb: 'Real streets, outlines and hills in a country town in north-east Victoria.',
    seed: 71, hills: 0, rim: 0, forest: 0.3, pine: 0, dryness: 0.6, survey: true,
    pad: HOME_PAD, roads: STREETS, trenches: [], flats: [{ x: HOME_PAD.x, z: HOME_PAD.z, r: 13, gravel: true }, { x: HOME[0], z: HOME[1], r: Math.hypot(HOME[2], HOME[3]) / 2 + 1 }],
    buildings: [{ kind: 'home', x: HOME[0], z: HOME[1], w: HOME[2], d: HOME[3], h: 6, yaw: HOME[4], tag: 'home' }], craters: [], poles: [],
    lawn: { x: 4, z: 0, r: 27 }, planted: [{ x: 9.3, z: 14.3, h: 10, sp: 0 }, { x: 3.6, z: 8.8, h: 2.9, sp: 4 }, { x: -10, z: 7.5, h: 2.3, sp: 1 }],
  },
  euroa: {
    id: 'euroa', name: 'Euroa Farmland', blurb: 'Paddocks and scattered gums in north-east Victoria, from survey data. The farm on it is invented.',
    seed: 61, hills: 0, rim: 0, forest: 0.3, pine: 0, dryness: 0.75, survey: true,
    pad: FARM_PAD, roads: ROADS, trenches: [], flats: [{ x: FARM_PAD.x, z: FARM_PAD.z, r: 13, gravel: true }, ...FARM_BUILDINGS.map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.w!, b.d!) / 2 + 1.5 }))],
    buildings: FARM_BUILDINGS, craters: [], poles: [],
  },
};
/** The invented places as they were before any fighting, for the flying side: houses whole, no shell holes, trenches or bunkers. */
const calm = (id: string, m: MapDef, name: string, blurb: string, mend: boolean): MapDef => ({ ...m, id, name, blurb, peace: true, trenches: [], craters: [], buildings: m.buildings.filter((b) => b.kind !== 'bunker' && b.kind !== 'tank').map((b) => (mend && b.kind === 'ruin' ? { ...b, kind: 'house' } : b)) });
MAPS.fields = calm('fields', MAPS.lowlands, 'Borova', 'A farming village between long treelines.', true);
MAPS.yard = calm('yard', MAPS.works, 'Kesten Works', 'An empty factory in the pine hills.', false);
Object.assign(MAPS, CITY_MAPS);
/** Kesten again, flown from squares further in as the front moves up. Same streets, same damage. */
const kestenFrom = (id: string, x: number, z: number, yaw = 0): MapDef => ({ ...MAPS.kesten, id, pad: { x, z, yaw }, flats: [{ x, z, r: 9 }] });
MAPS.station = kestenFrom('station', -128, 376); MAPS.oldtown = kestenFrom('oldtown', -170, -22, 0.6);
