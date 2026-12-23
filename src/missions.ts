import type { VehicleKind } from './vehicles';
import type { P2, SkyId } from './maps';
export interface UnitDef { kind: VehicleKind; x: number; z: number; yaw?: number; variant?: number; primary?: boolean; route?: { road: number; from: number; to: number; speed: number } }
export interface SquadDef { x: number; z: number; r: number; n: number; path?: P2[]; primary?: boolean }
export interface MissionDef { id: string; map: string; name: string; brief: string; hint: string; drones: { strike: number; dropper: number }; sky: SkyId; units: UnitDef[]; squads: SquadDef[]; practice?: boolean }

export const MISSIONS: MissionDef[] = [
  { id: 'range', map: 'lowlands', name: 'Proving ground', sky: 'day', practice: true, drones: { strike: 99, dropper: 99 },
    brief: 'Derelict vehicles in the open north of the pad. Unlimited drones, no return fire.', hint: 'Learn how each airframe carries its load before you go near the village.',
    units: [{ kind: 'truck', x: 30, z: 520, yaw: 0.6, primary: true }, { kind: 'tank', x: -30, z: 440, yaw: 2.2, primary: true }, { kind: 'apc', x: 60, z: 380, yaw: 1.2, primary: true }, { kind: 'howitzer', x: -10, z: 330, yaw: 3, primary: true }, { kind: 'ammo', x: 110, z: 450, yaw: 0.3, primary: true }], squads: [] },
  { id: 'convoy', map: 'lowlands', name: 'Break the convoy', sky: 'day', drones: { strike: 6, dropper: 2 },
    brief: 'An armoured column is moving south through the village. Stop it before it clears the crossroads.', hint: 'Stop the lead vehicle and everything behind it stalls. The lead tank wears a roof cage, so hit it square in the side or from behind.',
    units: [{ kind: 'tank', x: 0, z: 0, variant: 1, primary: true, route: { road: 0, from: 0.80, to: 0.44, speed: 3.2 } }, { kind: 'apc', x: 0, z: 0, primary: true, route: { road: 0, from: 0.825, to: 0.455, speed: 3.2 } }, { kind: 'truck', x: 0, z: 0, primary: true, route: { road: 0, from: 0.85, to: 0.47, speed: 3.2 } }, { kind: 'truck', x: 0, z: 0, variant: 1, primary: true, route: { road: 0, from: 0.875, to: 0.485, speed: 3.2 } }, { kind: 'tank', x: 0, z: 0, primary: true, route: { road: 0, from: 0.9, to: 0.5, speed: 3.2 } }],
    squads: [{ x: 18, z: 48, r: 12, n: 4 }, { x: -60, z: 66, r: 12, n: 3 }] },
  { id: 'trench', map: 'lowlands', name: 'Clear the trench line', sky: 'overcast', drones: { strike: 4, dropper: 5 },
    brief: 'Infantry hold the western trench with a howitzer behind them. Silence the gun and clear the position.', hint: 'The dropper suits this one: hover high over the trench, release, and go home to rearm.',
    units: [{ kind: 'howitzer', x: -462, z: -492, yaw: 2.9, primary: true }, { kind: 'ammo', x: -478, z: -510, yaw: 0.4, primary: true }, { kind: 'truck', x: -448, z: -520, yaw: 1.4 }],
    squads: [{ x: -376, z: -205, r: 3, n: 3, primary: true, path: [[-430, -210], [-400, -222], [-376, -205], [-350, -220]] }, { x: -296, z: -222, r: 3, n: 3, primary: true, path: [[-322, -204], [-296, -222], [-268, -208], [-240, -224]] }, { x: -316, z: -288, r: 6, n: 3, primary: true }, { x: -466, z: -486, r: 8, n: 4, primary: true }] },
  { id: 'depot', map: 'works', name: 'Burn the depot', sky: 'sunset', drones: { strike: 6, dropper: 3 },
    brief: 'Fuel for the whole sector sits east of the works, under a jammer that eats your video link.', hint: 'Kill the jammer first. Until then your feed breaks up the closer you get.',
    units: [{ kind: 'jammer', x: 196, z: -60, yaw: 0.8, primary: true }, { kind: 'fueltank', x: 244, z: -112, primary: true }, { kind: 'fueltank', x: 270, z: -112, primary: true }, { kind: 'fueltank', x: 296, z: -112, primary: true }, { kind: 'fueltank', x: 244, z: -84, primary: true }, { kind: 'fueltank', x: 270, z: -84, primary: true }, { kind: 'truck', x: 236, z: -52, yaw: 1.4, variant: 1 }, { kind: 'truck', x: 30, z: -10, yaw: 0.1 }, { kind: 'apc', x: 2, z: 26, yaw: 3.1 }, { kind: 'ammo', x: -84, z: -20, yaw: 1.57, primary: true }],
    squads: [{ x: 214, z: -72, r: 14, n: 4 }, { x: 0, z: 40, r: 14, n: 4 }, { x: -84, z: -40, r: 10, n: 3 }] },
  { id: 'armour', map: 'works', name: 'Steel in the yard', sky: 'day', drones: { strike: 7, dropper: 2 },
    brief: 'A tank platoon is refitting between the warehouses. Fly the gaps and hit it before it moves out.', hint: 'The warehouse doors are open at both ends. So are the windows, if you are brave.',
    units: [{ kind: 'tank', x: -62, z: -16, yaw: 0, variant: 1, primary: true }, { kind: 'tank', x: 14, z: -46, yaw: 1.6, primary: true }, { kind: 'tank', x: 58, z: -52, yaw: 3.1, primary: true }, { kind: 'apc', x: -30, z: -84, yaw: 0.8, primary: true }, { kind: 'tank', x: 0, z: 0, variant: 1, primary: true, route: { road: 1, from: 0.42, to: 0.68, speed: 5 } }, { kind: 'truck', x: 24, z: -100, yaw: 1.5 }],
    squads: [{ x: 10, z: -60, r: 18, n: 5 }, { x: -90, z: 10, r: 12, n: 3 }, { x: 0, z: 50, r: 10, n: 3 }] },
];
