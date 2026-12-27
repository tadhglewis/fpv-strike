import { STREETS } from './maps-city';
import type { P2 } from './maps';
import type { GoalDef, Group, MissionDef, SquadDef, StageDef, UnitDef } from './missions';
import { anvil, kestrel, lantern, mule } from './radio';

// Chapter five: Kesten itself, street by street, from the shelled southern edge to the towers.

const E = -Math.PI / 2, W = Math.PI / 2, S = Math.PI;
/** How far along a street the point nearest to a place is, as a share of its length */
export function shareOf(road: number, [x, z]: P2): number { const p = STREETS[road].pts; let best = 1e9, at = 0, L = 0; for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]], u = b[0] - a[0], v = b[1] - a[1], l = Math.hypot(u, v), t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (l * l || 1))), d = Math.hypot(a[0] + u * t - x, a[1] + v * t - z); if (d < best) { best = d; at = L + l * t; } L += l; } return at / L; }
/** One vehicle along a street, from one place on it to another. */
const drive = (kind: UnitDef['kind'], tag: string, road: number, from: P2, to: P2, speed: number, more: Partial<UnitDef> = {}): UnitDef => ({ kind, x: 0, z: 0, tag, route: { road, from: shareOf(road, from), to: shareOf(road, to), speed }, ...more });
/** A line of vehicles 13 metres apart along a street. T and A are tanks, a an APC, w a carrier full of soldiers, s a truck full of them, f a fuel truck, t a plain one. */
function line(tag: string, road: number, from: P2, to: P2, speed: number, list: string, more: Partial<UnitDef> = {}): UnitDef[] {
  const p = STREETS[road].pts, L = p.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0), a = shareOf(road, from), b = shareOf(road, to), back = Math.sign(a - b) * 13 / L, on = (f: number) => Math.max(0, Math.min(1, f));
  return [...list].map((c, i): UnitDef => ({ kind: c === 'T' || c === 'A' ? 'tank' : c === 'a' ? 'apc' : c === 'w' ? 'carrier' : 'truck', variant: c === 'T' || c === 'f' ? 1 : 0, x: 0, z: 0, tag, ...(c === 's' ? { troops: 5 } : c === 'w' ? { troops: 5 } : c === 'a' ? { troops: 3 } : {}), ...more, route: { road, from: on(a + back * i), to: on(b + back * i), speed } }));
}
/** One vehicle through several streets, by way of these points. */
const by = (kind: UnitDef['kind'], tag: string, speed: number, pts: P2[], more: Partial<UnitDef> = {}): UnitDef => ({ kind, x: pts[0][0], z: pts[0][1], yaw: Math.atan2(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]), tag, track: { pts, speed }, ...more });
const men = (tag: string, x: number, z: number, r: number, n: number, more: Partial<SquadDef> = {}): SquadDef => ({ x, z, r, n, tag, ...more });
const ours = (tag: string, x: number, z: number, r: number, n: number, more: Partial<SquadDef> = {}) => men(tag, x, z, r, n, { friend: true, ...more });
const kill = (tag: string, text: string, leave?: number): GoalDef => ({ kind: 'destroy', tag, text, leave }), keep = (tag: string, text: string): GoalDef => ({ kind: 'protect', tag, text });
const get = (tag: string, at: P2, r: number, text: string, mark: string, leave: number): GoalDef => ({ kind: 'arrive', tag, at, r, text, mark, leave });

/** Parked bumper to bumper along a street, letters as in `line`, the front one at `from` and the rest back towards `behind`. They sleep until something goes off near by, then drive off this way. */
function pack(tag: string, road: number, from: P2, behind: P2, list: string, speed: number, way: P2[], more: Partial<UnitDef> = {}): UnitDef[] {
  const p = STREETS[road].pts, L = p.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0), a = shareOf(road, from), sign = Math.sign(shareOf(road, behind) - a);
  const spot = (f: number): P2 => { let l = Math.max(0, Math.min(1, f)) * L; for (let i = 1; i < p.length; i++) { const u = p[i][0] - p[i - 1][0], v = p[i][1] - p[i - 1][1], q = Math.hypot(u, v); if (l <= q || i === p.length - 1) return [p[i - 1][0] + u * l / q, p[i - 1][1] + v * l / q]; l -= q; } return p[0]; };
  return [...list].map((c, i): UnitDef => { const s = spot(a + sign * i * 11 / L), next = way[0], kind = c === 'T' || c === 'A' ? 'tank' : c === 'a' ? 'apc' : c === 'w' ? 'carrier' : c === 'r' ? 'rockets' : c === 'k' ? 'flak' : 'truck'; return { kind, variant: c === 'T' || c === 'f' ? 1 : 0, x: s[0], z: s[1], yaw: Math.atan2(s[0] - next[0], s[1] - next[1]), tag, ...(c === 's' || c === 'w' ? { troops: 3 } : {}), ...more, track: { pts: [s, ...way], speed } }; });
}

export const KESTEN_GROUP: Group = { id: 'city', side: 'war', chapter: true, name: 'Kesten', text: 'Into the city, street by street, to the towers and the Colonel.' };

/** The three roads to the bridge: where Mule's tank can stand, and what the stage that sends it is called */
const AVENUES = [
  { id: 'west', at: [-150, 50] as P2, look: [-150, 52] as P2, yaw: W, text: 'West: along the river', mark: 'West', say: mule('West it is. Tank\'s going along the river.') },
  { id: 'north', at: [4, -86] as P2, look: [10, -96] as P2, yaw: 0, text: 'North: the main road', mark: 'North', say: mule('Straight up the middle, then. Tank\'s moving.') },
  { id: 'east', at: [128, 50] as P2, look: [128, 50] as P2, yaw: E, text: 'East: the other quay', mark: 'East', say: mule('Going right. We\'ll shut the east side for you.') },
];

export const KESTEN_MISSIONS: MissionDef[] = [
  // ---- 1. On foot, house to house: our men move only as fast as you clear the way
  { id: 'street', group: 'city', map: 'kesten', name: 'First street', sky: 'overcast', par: 480, drones: { strike: 6, dropper: 3 },
    brief: 'The first street in Kesten. Shells have been landing here for weeks and nobody is left. Fourteen of ours have to walk up it, one block at a time.', hint: 'They move when the block ahead is quiet, or when they run out of patience. The dropper is best against men behind walls.', won: 'The first street is ours, and Mule is parked on it.',
    units: [
      drive('apc', 'late', 128, [290, 752], [160, 802], 7, { wait: true, troops: 3 }), { kind: 'tank', x: 196, z: 700, yaw: S, tag: 'park', wait: true },
      ...line('col', 0, [330, 1000], [50, 690], 5, 'Awt', { friend: true, wait: true }),
      ...line('back', 0, [16, 380], [36, 610], 6.5, 'aT', { wait: true, attack: 'ours' }), drive('carrier', 'back', 15, [-300, 572], [-10, 644], 7, { wait: true, troops: 5, attack: 'ours' }),
    ],
    squads: [
      ours('ours', 222, 866, 6, 5), ours('ours', 195, 870, 5, 5), ours('ours', 246, 884, 5, 4, { mix: ['gunner', 'at', 'medic', 'marksman'] }),
      men('first', 141, 822, 4, 3), men('first', 168, 794, 4, 2), men('late', 93, 806, 5, 2, { wait: true }),
      men('yards', 57, 768, 5, 4, { wait: true }), men('yards', 42, 738, 5, 3, { wait: true }), men('park', 114, 720, 5, 3, { wait: true }),
      men('corner', 48, 612, 6, 4, { wait: true }), men('corner', 82, 662, 5, 2, { wait: true }),
    ],
    lose: [{ tag: 'ours', how: 'gone', count: 12, text: 'Too few of them are left to go on.' }],
    stages: [
      { id: 'first', radio: [anvil('This is Kesten. One street first. Go slowly.'), lantern('There\'s somebody in the first houses. We can hear them talking.')], goals: [kill('first', 'Clear the first houses', 1), keep('ours', 'Our people')], limit: { s: 80, next: 'move' } },
      { id: 'move', order: [{ tag: 'ours', to: [150, 812], via: [[196, 847]] }], spawn: ['late'], radio: [lantern('Right, we\'re going! Everybody up! Go, go, go!', 'urgent'), lantern('Shit! There\'s more! On the left, behind the houses!', 'urgent')], goals: [kill('late', 'Stop the ones behind the houses', 1), get('ours', [150, 812], 34, 'Get them to the first corner', 'Corner', 4), keep('ours', 'Our people')], limit: { s: 130, next: 'choose' } },
      { id: 'choose', any: true, radio: [lantern('We\'re not walking up the middle of that road. Pick us a side.'), lantern('Back gardens, or across the park. Fly to the one you want.')], goals: [{ kind: 'scan', at: [57, 768], r: 60, text: 'The gardens: close and full of men', mark: 'Gardens', then: 'yards' }, { kind: 'scan', at: [180, 700], r: 60, text: 'The park: open, and one tank', mark: 'Park', then: 'park' }], limit: { s: 45, next: 'yards' } },
      { id: 'yards', order: [{ tag: 'ours', to: [57, 768], via: [[131, 825], [115, 832], [81, 810], [62, 789]] }], spawn: ['yards'], grant: { dropper: 1 }, radio: [lantern('Gardens. Okay. Stay off the fences, they can hear us.'), lantern('They\'re in the next garden! Right there! Right there!', 'urgent')], goals: [kill('yards', 'Clear the gardens', 1), get('ours', [57, 768], 34, 'Get them through the gardens', 'Gardens', 4), keep('ours', 'Our people')], limit: { s: 140, next: 'fence' }, next: 'fence' },
      { id: 'park', order: [{ tag: 'ours', to: [114, 723], via: [[210, 777], [217, 765]] }], spawn: ['park'], grant: { strike: 1 }, radio: [lantern('The park. Long grass and no walls. Lovely.'), lantern('Tank! Tank in the trees! Everybody down!', 'urgent')], goals: [kill('park', 'Destroy the tank and its men', 1), get('ours', [114, 723], 34, 'Get them across the park', 'Park', 4), keep('ours', 'Our people')], limit: { s: 140, next: 'corner' }, next: 'corner' },
      ...([['fence', [[41, 757], [21, 732], [8, 706], [16, 690], [15, 660], [27, 656]]], ['corner', [[88, 682], [77, 690], [64, 700]]]] as [string, P2[]][]).map(([id, via]): StageDef => ({ id, order: [{ tag: 'ours', to: [44, 668], via }], next: 'back', spawn: ['corner', 'col'], grant: { strike: 2, dropper: 1 }, radio: [lantern('Last block. I can see the crossroads from here.'), mule('We\'re coming up behind you. Try to leave us a road.')], goals: [kill('corner', 'Clear the crossroads', 1), get('ours', [44, 668], 36, 'Get them to the crossroads', 'Crossroads', 4), keep('ours', 'Our people')], limit: { s: 130, next: 'back' } })),
      { id: 'back', spawn: ['back'], grant: { strike: 2 }, radio: [lantern('They want it back! Tank, coming down the main road!', 'urgent'), anvil('That\'s all they have on this side. Hold them there.')], goals: [kill('back', 'Stop the counter-attack'), { kind: 'arrive', tag: 'col', text: 'Column to the crossroads' }, keep('ours', 'Our people')], lose: [{ tag: 'col', how: 'killed', count: 3, next: 'alone', text: '' }], next: 'win' },
      { id: 'alone', grant: { strike: 1 }, radio: [lantern('The column\'s gone. All of it. Nobody\'s coming, so it\'s us.')], goals: [kill('back', 'Stop the counter-attack'), keep('ours', 'Our people')] },
    ] },

  // ---- 2. Homes: the quick weapon is the wrong one, unless you wait
  { id: 'homes', group: 'city', map: 'kesten', name: 'Somebody\'s street', sky: 'day', par: 270, homes: { spare: 1 }, lines: { ruin: lantern('That was the baker\'s house. Shit. That was a good baker.') }, drones: { strike: 6, dropper: 3, reaper: 2 }, rearm: true,
    brief: 'West of the works road the houses still have roofs. The families have left, and their rocket trucks have moved in between them. Get them out without wrecking the street.', hint: 'A small drone fits between two houses. A Hellfire does not care. Once they drive off, wait until they are past the last roofs.', won: 'The street is still there. Somebody can come home to it.',
    units: [
      { kind: 'rockets', x: -546, z: 548, yaw: -0.6, tag: 'rockets' }, { kind: 'rockets', x: -432, z: 620, yaw: E, tag: 'rockets' },
      by('tank', 'parked', 6.5, [[-606, 531], [-642, 540], [-725, 672], [-838, 775], [-985, 836]], { hold: true }), by('apc', 'parked', 7, [[-520, 516], [-642, 540], [-725, 672], [-838, 775], [-985, 836]], { hold: true, troops: 3 }), by('truck', 'parked', 7, [[-490, 511], [-642, 540], [-725, 672], [-838, 775], [-985, 836]], { hold: true, troops: 3 }),
      by('carrier', 'parked', 6.5, [[-560, 582], [-660, 560], [-725, 672], [-838, 775], [-985, 836]], { hold: true, troops: 4 }), by('flak', 'parked', 6.5, [[-604, 650], [-684, 602], [-725, 672], [-838, 775], [-985, 836]], { hold: true }),
      by('carrier', 'garden-extra', 7, [[-900, 805], [-725, 672], [-650, 558], [-470, 584]], { wait: true, troops: 5, attack: 'patrol' }),
      by('tank', 'garden', 5.5, [[-840, 777], [-725, 672], [-650, 558], [-470, 584]], { wait: true, variant: 1, attack: 'patrol' }),
    ],
    squads: [ours('patrol', -383, 566, 5, 5), ours('patrol', -390, 579, 4, 3), men('garden', -492, 640, 6, 4, { wait: true, attack: 'patrol' }), men('garden', -480, 540, 5, 4, { wait: true, attack: 'patrol' }), men('watch', -526, 600, 5, 3)],
    lose: [{ tag: 'patrol', how: 'gone', count: 7, text: 'We lost the patrol, and the street with them.' }],
    stages: [
      { id: 'rockets', radio: [lantern('I grew up two streets from here. Please be careful with it.'), anvil('Two rocket trucks, parked between the houses. They go first.')], goals: [kill('rockets', 'Destroy the rocket trucks')], limit: { s: 130, next: 'leave' } },
      { id: 'leave', go: ['parked'], radio: [kestrel('Engines. All of them. They\'re leaving, by the west road.'), kestrel('Past the last house it\'s all fields. I\'d wait for that.')], goals: [kill('rockets', 'Destroy the rocket trucks'), kill('parked', 'Stop the rest getting away', 1)], lose: [{ tag: 'parked', how: 'arrived', count: 2, next: 'escaped', text: '' }], next: 'garden' },
      { id: 'escaped', spawn: ['garden-extra'], radio: [kestrel('Too many got through. They\'ve sent another carrier back up the road.')], goals: [{ kind: 'hold', text: 'They are coming back' }], limit: { s: 7, next: 'garden' } },
      { id: 'garden', spawn: ['garden'], grant: { strike: 2, dropper: 1 }, radio: [lantern('They\'ve left some behind! In the gardens! They\'re coming at us!', 'urgent'), lantern('Not with the big one! We\'re thirty metres away!', 'urgent')], goals: [kill('garden', 'Clear the gardens', 1), keep('patrol', 'Patrol')] },
    ] },

  // ---- 3. Three roads, one tank: choose which to close, and fight for the other two
  { id: 'bridge', group: 'city', map: 'station', name: 'The bridge', sky: 'sunset', par: 560, drones: { strike: 8, dropper: 3 }, heat: 0.9,
    brief: 'One bridge into the old town still stands. Take the far end on foot, then hold it while our column crosses. Three roads lead to it and they will use them all.', hint: 'Mule\'s tank can shut one road. Tanks come down the middle, carriers come fast along the river from the west, and the east is a mix.', won: 'We are across the river.',
    units: [
      { kind: 'apc', x: -9, z: 12, yaw: S, tag: 'near' },
      ...AVENUES.map((a): UnitDef => ({ kind: 'tank', x: a.at[0], z: a.at[1], yaw: a.yaw, tag: 'team-' + a.id, friend: true, wait: true, name: 'Mule\'s tank' })),
      ...line('one', 0, [-18, -480], [-14, -4], 4.5, 'Ta', { wait: true, attack: 'ours' }), ...line('one', 12, [-560, 116], [-46, 47], 6, 'wa', { wait: true, attack: 'ours' }),
      ...line('two', 12, [560, 108], [8, 47], 5.5, 'aAs', { wait: true, attack: 'ours' }),
      ...line('all', 0, [-18, -480], [-14, -4], 5, 'AT', { wait: true, attack: 'ours' }), ...line('all', 12, [-560, 116], [-46, 47], 6.5, 'wt', { wait: true, attack: 'ours' }), drive('apc', 'all', 12, [560, 108], [8, 47], 7, { wait: true, attack: 'ours' }),
      ...line('col', 0, [10, 372], [-12, 24], 4.5, 'wAtt', { friend: true, wait: true }),
    ],
    squads: [
      ours('ours', -28, 150, 5, 5), ours('ours', -6, 156, 5, 5), men('near', -34, 38, 4, 4), men('near', 14, 40, 4, 4),
      ...AVENUES.map((a) => ours('team-' + a.id, a.at[0] + (a.id === 'north' ? 2 : 0), a.at[1] + (a.id === 'north' ? 7 : 9), 4, 3, { wait: true, mix: ['at', 'gunner', 'at'] })),
    ],
    lose: [{ tag: 'one', how: 'arrived', after: 90, count: 3, text: 'They reached the bridge. We are back on our own side.' }, { tag: 'two', how: 'arrived', after: 90, count: 2, text: 'They reached the bridge. We are back on our own side.' }, { tag: 'all', how: 'arrived', after: 90, count: 3, text: 'They reached the bridge. We are back on our own side.' }, { tag: 'col', how: 'killed', count: 4, text: 'The column burned on the bridge.' }],
    stages: [
      { id: 'near', order: [{ tag: 'ours', to: [-22, 46] }], radio: [kestrel('I can\'t come any closer. There\'s flak on the roofs over there.'), lantern('So it\'s us and you. We\'re on the bridge. God, it\'s long.')], goals: [kill('near', 'Clear the far end of the bridge', 1), get('ours', [-20, 48], 42, 'Get our people across', 'Far end', 4), keep('ours', 'Our people')], limit: { s: 140, next: 'choose' } },
      { id: 'choose', any: true, radio: [mule('I\'ve got one tank that\'ll make it over. Where d\'you want it?'), anvil('Three roads in. Close one, and hold the other two.')], goals: AVENUES.map((a): GoalDef => ({ kind: 'scan', at: a.look, r: 45, text: a.text, mark: a.mark, then: a.id })), limit: { s: 50, next: 'north' } },
      ...AVENUES.map((a): StageDef => ({ id: a.id, spawn: ['team-' + a.id], radio: [a.say], goals: [{ kind: 'hold', text: 'The tank is moving into place' }], limit: { s: 6, next: 'one' }, next: 'one' })),
      { id: 'one', spawn: ['one'], grant: { strike: 2 }, radio: [lantern('Here they come. Down the main road and along the river.')], goals: [kill('one', 'Stop the first attack', 1), keep('ours', 'Our people')], limit: { s: 170, next: 'two' } },
      { id: 'two', spawn: ['two', 'col'], grant: { strike: 2, dropper: 1 }, radio: [mule('We\'re crossing now. Nowhere to turn round on this thing.'), lantern('And there\'s the east side! Don\'t let them near the bridge!', 'urgent')], goals: [kill('one', 'Stop the first attack', 1), kill('two', 'Stop the attack from the east', 1), { kind: 'arrive', tag: 'col', text: 'Column over the bridge' }, keep('col', 'Column')], limit: { s: 150, next: 'all' } },
      { id: 'all', spawn: ['all'], grant: { strike: 2 }, radio: [lantern('All three roads! They\'re coming down all three! Fuck!', 'urgent'), anvil('It\'s their last try. Stay with it.')], goals: [kill('two', 'Stop the attack from the east', 1), kill('all', 'Stop the last attack', 1), { kind: 'arrive', tag: 'col', text: 'Column over the bridge' }, keep('col', 'Column')] },
    ] },

  // ---- 4. Night: an order to work out, and a city that goes quiet
  { id: 'dark', group: 'city', map: 'station', name: 'Lights out', sky: 'night', par: 590, relay: [-40, 20], drones: { strike: 13, dropper: 3 },
    brief: 'Kestrel cannot fly over Kesten while there are guns on the roofs, and jammers up there spoil your picture. Take them down before it gets light.', hint: 'The guns need a few seconds to find you in the dark. Stay below the roofs until you are close, then hit them from behind. No gun covers the jammer in the west.', won: 'Not a gun left on a roof. Kestrel can come in.',
    lines: { bail: '', down: '', close: '' },
    units: [
      { kind: 'jammer', x: -338, z: 72, yaw: 0.29, tag: 'jam', roof: true }, { kind: 'jammer', x: -38.5, z: -93, yaw: 0.25, tag: 'jam', roof: true }, { kind: 'jammer', x: 423, z: -37.6, yaw: -0.3, tag: 'jam', roof: true },
      { kind: 'flak', x: -289.7, z: -237, yaw: S, tag: 'flak', roof: true, name: 'Roof flak' }, { kind: 'flak', x: 116, z: -112.5, yaw: S, tag: 'flak', roof: true, name: 'Roof flak' }, { kind: 'flak', x: 425, z: -114.6, yaw: S, tag: 'flak', roof: true, name: 'Roof flak' },
      by('flak', 'wheels', 5, [[-297, -78], [-189, -113], [-16, -147], [60, -166]], { wait: true }), drive('apc', 'hunt', 0, [-26, -300], [-12, -4], 5, { wait: true, troops: 3, attack: 'walk' }),
      ...line('away', 0, [-20, -215], [-190, -1060], 8, 'atft', { wait: true, troops: 0 }), drive('truck', 'away', 7, [-300, -585], [380, -505], 8, { wait: true }), drive('rockets', 'away', 7, [-230, -608], [380, -505], 8, { wait: true }),
    ],
    squads: [ours('bank', -40, 41, 5, 4), ours('bank', 12, 43, 4, 3), men('town', -16, -60, 6, 4), ours('walk', -112, 58, 5, 5, { wait: true }), men('hunt', -128, -34, 7, 4, { wait: true, attack: 'walk' }), men('hunt', -200, -46, 6, 3, { wait: true, attack: 'walk' })],
    stages: [
      { id: 'roofs', radio: [anvil('Three jammers, three guns, all on roofs. You choose the order.'), lantern('No lights, no talking. We\'ll be right underneath you.')], goals: [{ ...kill('jam', 'Take out the jammers') }, kill('flak', 'Take out the guns')], limit: { s: 600, fail: 'It is light, and the guns are still up there.' } },
      { id: 'wheels', spawn: ['wheels', 'walk', 'hunt'], order: [{ tag: 'walk', to: [-158, -6], via: [[-181, 52], [-199, 13]] }], grant: { strike: 5, dropper: 2 }, radio: [lantern('Hear that? Nothing. Okay. Five of us are going to the square.'), lantern('Wait. There\'s one more gun, and this one\'s on wheels.')], goals: [kill('wheels', 'Find the gun on wheels'), kill('hunt', 'Stop the ones hunting our team', 2), get('walk', [-158, -6], 26, 'Team to the square', 'Square', 2), keep('walk', 'Team')], lose: [{ tag: 'walk', how: 'killed', count: 4, next: 'kestrel', text: '' }], limit: { s: 240, next: 'kestrel' } },
      { id: 'kestrel', spawn: ['away'], grant: { reaper: 2 }, radio: [kestrel('Kestrel\'s over the city. First time in a year.'), kestrel('Six vehicles leaving, no headlights. I can see every one.')], goals: [kill('away', 'Stop the ones slipping away', 2)], lose: [{ tag: 'away', how: 'arrived', count: 3, next: 'quiet', text: '' }], limit: { s: 130, next: 'quiet' } },
      { id: 'quiet', radio: [lantern('That\'s it. That\'s the whole city gone quiet.')], goals: [{ kind: 'hold', text: 'Listen' }], limit: { s: 8, next: 'win' } },
    ] },

  // ---- 5. Everything, one choice, and the end of the road
  { id: 'colonel', group: 'city', map: 'oldtown', name: 'The Colonel', sky: 'day', par: 480, homes: { spare: 3 }, drones: { strike: 6, dropper: 3, reaper: 3 }, rearm: true, shuffle: 'cars',
    brief: 'The Colonel is leaving the towers in one of three command cars, each on its own road. Find the right one, stop it, and hold the city until Mule gets there.', hint: 'Look closely at each car before you fire. If he dies, his men fight to the last. If he is taken alive, he can tell them to stop.', won: 'Kesten is free. That was the last street.',
    units: [
      by('apc', 'cars', 7.5, [[-474, -447], [-538, -390], [-619, -539], [-751, -715], [-930, -1040]], { name: 'Command car' }), by('apc', 'cars', 7.5, [[-297, -406], [-217, -609], [99, -573], [440, -470], [556, -603], [716, -1030]], { name: 'Command car' }), by('apc', 'cars', 7.5, [[-438, -334], [-430, -200], [-600, -150], [-740, -132], [-1000, -156]], { name: 'Command car' }),
      by('truck', 'escort', 7.5, [[-456, -442], [-538, -390], [-619, -539], [-751, -715], [-930, -1040]], { troops: 3 }), by('truck', 'escort', 7.5, [[-313, -409], [-217, -609], [99, -573], [440, -470], [556, -603], [716, -1030]], { troops: 3 }), by('truck', 'escort', 7.5, [[-445, -356], [-430, -200], [-600, -150], [-740, -132], [-1000, -156]], { troops: 3 }),
      by('carrier', 'snatch', 13, [[-120, -121], [-160, -115]], { friend: true, hold: true, name: 'Lantern\'s carrier', troops: 4, takes: { tag: 'grab', to: [26, -376], fetch: 'real' } }),
      by('tank', 'free', 9, [[-65, -567], [-217, -609], [-300, -560]], { wait: true, attack: 'real' }), by('apc', 'free', 9, [[-760, -720], [-619, -539], [-538, -390]], { wait: true, troops: 3, attack: 'real' }),
      { kind: 'tank', x: 24, z: -352, yaw: 0, tag: 'hold', friend: true, wait: true },
      ...line('north', 0, [-60, -780], [-10, -392], 6.5, 'Tasa', { wait: true, attack: 'hold' }), ...line('sides', 7, [330, -520], [-40, -582], 7.5, 'At', { wait: true, attack: 'hold' }), ...line('sides', 1, [330, -170], [40, -345], 7.5, 'wa', { wait: true, attack: 'hold' }),
      ...line('last', 0, [-60, -780], [-10, -392], 7, 'TwT', { wait: true, attack: 'hold' }), ...line('last', 1, [330, -170], [40, -345], 7.5, 'As', { wait: true, attack: 'hold' }),
      ...line('col', 0, [-16, 70], [6, -330], 6, 'TAwtt', { friend: true, wait: true }),
    ],
    squads: [ours('hold', 10, -366, 6, 5, { wait: true }), ours('hold', 44, -362, 6, 3, { wait: true })],
    lose: [{ tag: 'hold', how: 'gone', count: 8, text: 'The square fell before Mule could reach it.' }, ...['north', 'sides', 'last'].map((tag) => ({ tag, how: 'arrived' as const, count: 3, text: 'They have the square, and the road through it.' }))],
    stages: [
      { id: 'cars', radio: [anvil('Three command cars, three roads. One of them is his.'), kestrel('He\'ll have a map case on his knees. Get me a close look.')], goals: [{ kind: 'find', tag: 'cars', r: 45, hold: 1.5, text: 'Find the Colonel\'s car', decoy: kestrel('That\'s a driver and a lot of luggage. Not him.') }], lose: [{ tag: 'real', how: 'arrived', next: 'gone', text: '' }, { tag: 'real', how: 'killed', next: 'dead', text: '' }] },
      { id: 'choose', any: true, stop: ['real'], radio: [kestrel('That\'s him. He\'s stopped. The road\'s blocked and he knows it.'), lantern('We can take him alive. Or you end it now. Your call.')], goals: [{ kind: 'destroy', tag: 'real', text: 'End it: destroy his car', then: 'dead' }, { kind: 'scan', tag: 'snatch', r: 40, hold: 1.5, text: 'Take him alive: look at the carrier', mark: 'Send', then: 'alive' }], limit: { s: 60, next: 'alive' } },
      { id: 'alive', go: ['snatch'], chase: [{ tag: 'snatch', to: 'real' }, { tag: 'free', to: 'real' }], spawn: ['free'], radio: [lantern('We\'re going to get him. Keep them off us, and don\'t you dare shoot him.'), kestrel('His people are coming for him too. A tank and a carrier.')], goals: [{ kind: 'arrive', tag: 'snatch', text: 'Get Lantern to the Colonel' }, kill('free', 'Stop the rescue'), keep('real', 'Colonel')], lose: [{ tag: 'real', how: 'killed', next: 'dead', text: '' }, { tag: 'snatch', how: 'killed', next: 'lost', text: '' }], limit: { s: 200, next: 'lost' }, next: 'taken' },
      { id: 'lost', go: ['real'], radio: [lantern('We can\'t get to him! Do it your way! Finish it!', 'urgent')], goals: [{ kind: 'destroy', tag: 'real', text: 'Destroy the Colonel\'s car' }], lose: [{ tag: 'real', how: 'arrived', next: 'gone', text: '' }], next: 'dead' },
      { id: 'taken', spawn: ['hold', 'north'], grant: { strike: 2, reaper: 1 }, radio: [lantern('Got him! We\'ve got him! He\'s complaining about the noise!', 'urgent'), anvil('Some of them won\'t have heard yet. Hold the square.')], goals: [kill('north', 'Hold the square', 1), keep('hold', 'Our people')], limit: { s: 100, next: 'word' }, next: 'word' },
      { id: 'word', truce: true, spawn: ['col'], radio: [anvil('He\'s on their radio now. He\'s telling them to stop.'), mule('They\'re getting out of their trucks. They\'re just sitting down.')], goals: [{ kind: 'arrive', tag: 'col', text: 'Mule to the square' }], next: 'end' },
      { id: 'dead', spawn: ['hold', 'north'], grant: { strike: 2, reaper: 1 }, radio: [kestrel('No movement in the car. It\'s finished.'), anvil('His men don\'t know that. They\'re heading for the square, all of them.')], goals: [kill('north', 'Hold the north road', 1), keep('hold', 'Our people')], limit: { s: 45, next: 'sides' }, next: 'sides' },
      { id: 'gone', spawn: ['hold', 'north'], grant: { strike: 2, reaper: 1 }, radio: [anvil('He\'s out of the city. He left all of them behind.'), lantern('And they\'re still fighting for him. They\'re coming at the square!')], goals: [kill('north', 'Hold the north road', 1), keep('hold', 'Our people')], limit: { s: 45, next: 'sides' }, next: 'sides' },
      { id: 'sides', spawn: ['sides'], grant: { strike: 1, dropper: 1 }, radio: [lantern('More of them! Both sides! Nobody\'s told these bastards to stop!', 'urgent')], goals: [kill('north', 'Hold the north road', 1), kill('sides', 'Hold the side roads', 1), keep('hold', 'Our people')], limit: { s: 60, next: 'last' }, next: 'last' },
      { id: 'last', spawn: ['last', 'col'], grant: { strike: 2 }, radio: [mule('We\'re over the bridge! Two minutes! Just hold on!', 'urgent'), lantern('We haven\'t got two minutes! Come on, Mule! Come on!', 'urgent')], goals: [kill('sides', 'Hold the side roads', 1), kill('last', 'Hold the square', 1), { kind: 'arrive', tag: 'col', text: 'Mule to the square' }, keep('hold', 'Our people')], next: 'end' },
      { id: 'end', grant: { dropper: 1 }, radio: [mule('Engine\'s off. Long way from Borova, this.'), lantern('One drone left. Take it up the big tower. Go and have a look.')], goals: [{ kind: 'reach', at: [-467, -391], up: 206, r: 26, text: 'Fly to the top of Kesten Tower', mark: 'Kesten' }] },
      { id: 'view', radio: [anvil('All stations, this is Anvil. Kesten is ours. Go home.'), lantern('You can see the whole river from up there, can\'t you?')], goals: [{ kind: 'hold', text: 'Have a look round' }], limit: { s: 14, next: 'win' } },
    ] },
];

// ---- For fun: everything they have, packed into the tower blocks, and nobody to be careful for
const quiet: Partial<UnitDef> = { hold: true, startle: 90 }, late: Partial<UnitDef> = { wait: true, troops: 0 };
/** A side job, put on the list below. The blocks themselves come down by the rules in city-fall.ts. */
export const BLOCKS_MISSION: MissionDef = { id: 'blocks', group: 'jobs', map: 'oldtown', name: 'The tower blocks', sky: 'day', free: { burst: 5, fell: 6 }, rearm: true, drones: { strike: 0, dropper: 0, reaper: 1 },
  brief: 'They have packed everything they own into the tower blocks in the north. Nobody else has lived there for years, and none of ours are near. Help yourself.', hint: 'Fuel and ammunition take the neighbours with them. You cannot run out and you cannot lose. Press R to go home whenever you have had enough.', won: 'Kestrel is on the way home. There was a car park here once.',
  lines: { homes: '', ruin: '', bail: '', bogged: '' },
  units: [
    ...pack('one', 178, [112, -797], [60, -862], 'sftwt', 9, [[156, -741], [249, -762]], quiet), ...pack('one', 179, [390, -879], [320, -895], 'tfTs', 8, [[624, -819]], quiet), ...pack('one', 174, [440, -699], [510, -659], 'aftw', 9, [[388, -723], [315, -614], [180, -671]], quiet),
    { kind: 'ammo', x: 286, z: -798, tag: 'one' }, { kind: 'rockets', x: 295, z: -738, yaw: 0.6, tag: 'one' }, { kind: 'howitzer', x: 211, z: -813, tag: 'one' },
    { kind: 'flak', x: 309.9, z: -917.2, yaw: S, tag: 'one', roof: true, name: 'Roof flak', ...quiet, startle: 260 }, { kind: 'flak', x: 224.7, z: -671.4, yaw: S, tag: 'one', roof: true, name: 'Roof flak', ...quiet, startle: 160 },
    ...pack('two', 7, [150, -575], [-40, -562], 'safw', 11, [[194, -567], [156, -741], [249, -762]], late), ...pack('two', 180, [560, -804], [594, -826], 'Tft', 10, [[421, -711], [364, -735]], late),
    ...pack('three', 172, [22, -717], [-50, -699], 'wfkt', 11, [[154, -738], [27, -898]], late), ...pack('three', 175, [270, -630], [323, -607], 'sfa', 10, [[172, -674], [156, -741], [249, -762]], late), ...pack('three', 181, [560, -694], [579, -673], 'ts', 10, [[500, -765], [421, -711]], late),
    ...pack('four', 7, [150, -575], [-57, -565], 'TsfwatA', 11, [[194, -567], [156, -741], [249, -762]], late), ...pack('four', 172, [22, -717], [-50, -699], 'afsT', 11, [[154, -738], [27, -898]], late), ...pack('four', 180, [560, -804], [594, -826], 'wfa', 11, [[421, -711], [364, -735]], late),
  ],
  squads: [men('one', 247, -795, 6, 6), men('one', 322, -819, 6, 6), men('one', 349, -765, 6, 5), men('one', 265, -714, 6, 5), men('two', 301, -852, 6, 4, late), men('three', 397, -819, 6, 4, late), men('four', 232, -735, 6, 5, late)],
  stages: [
    { id: 'one', radio: [kestrel('Nobody of ours is down there, and everyone else left years ago.'), kestrel('Fuel, ammunition, trucks, all parked in a row. Who does that?')], goals: [kill('enemy', 'Hit whatever you like', 7)] },
    { id: 'two', spawn: ['two'], radio: [kestrel('Now they\'re awake. More coming in from the south and the east.')], goals: [kill('enemy', 'Keep going', 6)] },
    { id: 'three', spawn: ['three'], radio: [kestrel('Side streets! They\'re coming out of everywhere!')], goals: [kill('enemy', 'Keep going', 4)] },
    { id: 'four', spawn: ['four'], radio: [kestrel('Holy shit. That\'s the rest of them. All of them.')], goals: [kill('enemy', 'Clear the lot')] },
  ] };
KESTEN_MISSIONS.push(BLOCKS_MISSION);
