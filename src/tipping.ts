import * as THREE from 'three';

/** Something tall going over: how far it has tipped, how fast, and which way */
export interface Tipping { fall: number; spin: number; way: number }
/** Move a falling trunk on; false once it lies still. */
export function tip(t: Tipping, dt: number, h: number) { t.spin += 14.7 / Math.max(3, h) * Math.sin(t.fall + 0.06) * dt; t.fall += t.spin * dt; if (t.fall < 1.5) return true; t.fall = 1.5; return false; }
export const lean = (t: Tipping) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(t.way), 0, -Math.sin(t.way)), t.fall);
