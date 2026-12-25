import type { VehicleKind } from './vehicles';
import type { P2, SkyId } from './maps';
import { line, STOCK, type Line, type Moment, type Say } from './radio';
import type { CourseDef } from './course';
import type { SkillId } from './coach';
import type { FlightMode } from './physics';
import type { Load, SoldierType } from './soldier-kit';
/** Shared by vehicles and squads: `tag` names them for stages, `friend` puts them on your side, `wait` keeps them off the map until a stage calls for the tag. */
interface Cast { /** Heads for this unit tag or spot and fights whatever it meets on the way */ attack?: string | P2; tag?: string; friend?: boolean; wait?: boolean; primary?: boolean }
export interface UnitDef extends Cast {
  kind: VehicleKind; x: number; z: number; yaw?: number; variant?: number; name?: string; route?: { road: number; from: number; to: number; speed: number }; /** Cross-country instead of a road: drives through these points */ track?: { pts: P2[]; speed: number }; /** Soldiers riding along. They get out when it is stopped or hit. */ troops?: number;
  /** Parked until a stage sends it */ hold?: boolean; /** Fires on units with this tag once they come within r metres */ ambush?: { tag: string; r: number }; /** Bogged down from the start */ stuck?: boolean; /** Where it hides next, one place for each stage that says `move` */ move?: P2[];
  /** Aircraft: points of x, z, height, and seconds on the ground there. `drops` is the tag it lets out at its first landing. */ fly?: { speed: number; path: [number, number, number, number?][]; drops?: string; /** Soldiers with this tag walk to it and climb in while it sits on the ground */ lifts?: string };
}
export interface SquadDef extends Cast { x: number; z: number; r: number; n: number; path?: P2[]; /** Jobs in the order the men join; a sensible mix if left out */ mix?: SoldierType[]; /** Everybody carries this much; varied if left out */ load?: Load }
/**
 * destroy: everything with the tag. find: look at each unit with the tag until you see the real one. scan: get within r metres of a place or unit, and stay `hold` seconds in view.
 * demolish: bring down the buildings with the tag until no more than `to` of them stands. deliver: drop supplies within r. arrive: friends reach the end of their route. gates: fly through each [x, z, height] in one flight. hold: nothing to do but last out the stage's limit.
 * reach: fly within r metres of a place, `up` metres above its ground. land: settle on the ground within r of a place, and sit there `hold` seconds. protect: shows how many of the tag are left; it is never ticked off, so it needs a limit or another goal beside it.
 */
export interface GoalDef { kind: 'destroy' | 'find' | 'scan' | 'deliver' | 'arrive' | 'gates' | 'hold' | 'demolish' | 'land' | 'reach' | 'protect' | 'skill'; /** skill: a step of a flying lesson, see coach.ts. `to` is a compass course there, and `tag` a flight mode */ skill?: SkillId; text: string; tag?: string; at?: P2; r?: number; hold?: number; /** Metres above the ground */ up?: number; gates?: [number, number, number][]; /** destroy: this many may get away and it still counts */ leave?: number; /** Share still standing that counts as down, 0.3 unless given */ to?: number; mark?: string; /** Said when done */ radio?: Say; /** Said over a lookalike */ decoy?: Say; /** Stage this leads to */ then?: string }
export interface StageDef { id: string; radio?: Say[]; goals: GoalDef[]; /** One goal is enough, so the player chooses */ any?: boolean; limit?: { s: number; fail?: string; next?: string }; spawn?: string[]; go?: string[]; /** Units with these tags drive to their next hiding place */ move?: string[]; /** Send `tag` along its road to wherever `to` is */ chase?: { tag: string; to: string }; grant?: { strike?: number; dropper?: number; reaper?: number }; next?: string }
export interface LoseDef { tag: string; /** killed counts vehicles left by their crews too, wrecked only what is destroyed */ how: 'killed' | 'arrived' | 'wrecked'; count?: number; text: string }
/** The two sides of the game. `fly` has no weapons, enemies or military talk in it at all. */
export type Side = 'fly' | 'war';
/** A shelf on the mission screen, in order. War chapters tell one story. */
export interface Group { id: string; side: Side; name: string; text: string; /** Chapter of the campaign, played in order */ chapter?: boolean }
export interface MissionDef { /** People's homes are in the line of fire. A medal for hitting no more than `spare` of them; past `fail`, where there is one, the mission is lost. Only the player's own hits count. */ homes?: { spare: number; fail?: number }; /** Radio lines for these moments instead of the usual ones. An empty line keeps quiet. */ lines?: Partial<Record<Moment, Say>>; id: string; /** Id of the shelf it sits on, see GROUPS */ group: string; /** Seconds for the best time medal */ par?: number; map: string; name: string; brief: string; hint: string; drones: { strike: number; dropper: number; reaper?: number; /** Flying side only: no picker, no stock, straight to the pad */ freestyle?: number }; /** Gates to fly through */ course?: CourseDef; /** Mode to begin in. A radio's own mode switch still wins once it is moved */ mode?: FlightMode; sky: SkyId; /** A relay drone hovers over this spot and carries video past the hills */ relay?: P2; units: UnitDef[]; squads: SquadDef[]; practice?: boolean; stages?: StageDef[]; lose?: LoseDef[]; /** Tag whose units hide one real target, picked afresh each time */ shuffle?: string; won?: string; /** The Reaper's weapons refill in flight */ rearm?: boolean; /** Shells keep landing around here. For show: they hurt nobody. */ shelling?: { x: number; z: number; r: number }; /** How deadly the two sides are to each other, 1 being usual. The player's own weapons are not affected. */ heat?: number }

import { FLY_GROUPS, FLY_MISSIONS, spokenFly } from './missions-fly';
import { WAR_GROUPS, WAR_MISSIONS } from './missions-war';
import { PROLOGUE, spokenPrologue } from './prologue';
export const GROUPS: Group[] = [...WAR_GROUPS, ...FLY_GROUPS];
export const MISSIONS: MissionDef[] = [...WAR_MISSIONS, ...FLY_MISSIONS];
export const sideOf = (m: MissionDef): Side => GROUPS.find((g) => g.id === m.group)!.side;
/** Every line a mission can put on the radio. */
export const linesOf = (m: MissionDef): Line[] => [...(m.stages ?? []).flatMap((s) => [...s.radio ?? [], ...s.goals.flatMap((q) => [q.radio, q.decoy])]), ...Object.values(m.lines ?? {})].flatMap((s) => { const l = s && line(s); return l && l.text ? [l] : []; });
/** Everything anyone says anywhere in the game, once each, for recording voices from. */
export function spokenLines(): { who: string; text: string }[] { const all = new Map<string, { who: string; text: string }>(); for (const { who, text } of [...STOCK, ...linesOf(PROLOGUE), ...WAR_MISSIONS.flatMap(linesOf), ...spokenFly(), ...spokenPrologue()]) all.set(`${who}|${text}`, { who, text }); return [...all.values()]; }
