import { AI, COURT, type SemiAs } from '../config';
import { LANES } from './plays';

/**
 * Where the setter takes the pass: in system, on the tape (`tight`, still in system), semi-system
 * (`semi`) or HIGH (`out`, out of system). Zones in AI.zones. A team plays a semi-system pass as
 * its level says (`semiAs`: `AI.semiAs`): as one at Pro, in system at Rec, HIGH at Club.
 */
export type PassZone = 'in' | 'tight' | 'semi' | 'out';

/** how far (m) `at` is off the net on `side`'s own court (negative: over the net) */
export function offNet(at: { z: number }, side: 1 | -1): number {
  return at.z * side;
}

/** the zone a pass taken at `at` (the setter's feet, or the ball over them) is in, for `side` */
export function passZone(at: { x: number; z: number }, side: 1 | -1, semiAs: SemiAs = 'semi'): PassZone {
  const Z = AI.zones;
  const x = at.x * side;
  const d = offNet(at, side);
  if (Math.abs(x) > COURT.halfWidth || d > Z.semiMax) return 'out';
  if (x < Z.leftX || d > Z.inMax) return semiAs;
  return d < Z.tight ? 'tight' : 'in';
}

/**
 * Is a pass one the setter can only put up high, wherever it comes down (`AI.zones.hurried`)? All
 * three at once: in their hands at `at` within `time` s of the first touch, coming `across` m/s or
 * more over the floor, and further than `far` m from the further of the two pins (the outside's from
 * the setter's spot: a ball taken much off the spot either way along the net). Why the further pin
 * and not the nearer: see `AI.zones`.
 */
export function hurriedPass(time: number, across: number, at: { x: number; z: number }, side: 1 | -1): boolean {
  const H = AI.zones.hurried;
  const further = Math.max(...[LANES.OH, LANES.OPP].map((l) => Math.hypot(at.x - l.x * side, at.z - l.z * side)));
  return time < H.time && across > H.across && further > H.far;
}

/**
 * How much of its weight the middle's quick keeps off a pass in `zone`, `d` m off the net: all of
 * it in system (on the tape too), off a semi-system pass `AI.zones.semiQuickNear` close to the net
 * and `AI.zones.semiQuickWeight` from within `AI.zones.semiQuickMax`, none further off or out of system.
 */
export function middleQuick(zone: PassZone, d: number): number {
  if (zone === 'in' || zone === 'tight') return 1;
  const Z = AI.zones;
  if (zone !== 'semi' || d >= Z.semiQuickMax) return 0;
  return d < Z.semiQuickNear.d ? Z.semiQuickNear.weight : Z.semiQuickWeight;
}

/**
 * Does the setter set you (the user) on this ball? `roll` 0..1 (the dice), `bias` how often they set
 * you when you are an option (TeamAI.userSetBias), `share` your option's share of its weight: the
 * middle's quick off a semi-system pass is as much less likely for you as for an AI middle (middleQuick).
 */
export function setsUser(roll: number, bias: number, share: number): boolean {
  return roll < bias * share;
}
