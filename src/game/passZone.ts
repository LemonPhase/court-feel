import { AI, COURT } from '../config';

/**
 * Where the setter takes the pass: in system, on the tape (`tight`, still in system), semi-system
 * (`semi`) or HIGH (`out`, out of system). Zones in AI.zones.
 */
export type PassZone = 'in' | 'tight' | 'semi' | 'out';

/** how far (m) `at` is off the net on `side`'s own court (negative: over the net) */
export function offNet(at: { z: number }, side: 1 | -1): number {
  return at.z * side;
}

/** the zone a pass taken at `at` (the setter's feet, or the ball over them) is in, for `side` */
export function passZone(at: { x: number; z: number }, side: 1 | -1): PassZone {
  const Z = AI.zones;
  const x = at.x * side;
  const d = offNet(at, side);
  if (Math.abs(x) > COURT.halfWidth || d > Z.semiMax) return 'out';
  if (x < Z.leftX || d > Z.inMax) return 'semi';
  return d < Z.tight ? 'tight' : 'in';
}

/**
 * How much of its weight the middle's quick keeps off a pass in `zone`, `d` m off the net: all of
 * it in system (on the tape too), `AI.zones.semiQuickWeight` off a semi-system pass from within
 * `AI.zones.semiQuickMax`, none further off or out of system.
 */
export function middleQuick(zone: PassZone, d: number): number {
  if (zone === 'in' || zone === 'tight') return 1;
  return zone === 'semi' && d < AI.zones.semiQuickMax ? AI.zones.semiQuickWeight : 0;
}

/**
 * Does the setter set you (the user) on this ball? `roll` 0..1 (the dice), `bias` how often they set
 * you when you are an option (TeamAI.userSetBias), `share` your option's share of its weight: the
 * middle's quick off a semi-system pass is a quarter as likely for you as for an AI middle (middleQuick).
 */
export function setsUser(roll: number, bias: number, share: number): boolean {
  return roll < bias * share;
}
