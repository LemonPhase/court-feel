import { AI, BALL, CONTACT, COURT } from '../config';
import { clamp, clamp01, lerp } from '../core/mathx';
import type { V3 } from '../physics/ball';
import { LANES, SETTER_SPOT, type AttackLane } from './plays';

/**
 * How a set flies from where it is set, the same for an AI setter and for you: a tempo set at its
 * call's ball speed, a high ball out of system by how far off the net it is set. Pure functions.
 */

/** how far (m) it is over the floor from the setter's spot to the outside's pin: the ground a go covers */
const GO_DIST = Math.hypot(LANES.OH.x - SETTER_SPOT.x, LANES.OH.z - SETTER_SPOT.z);

/**
 * How long (s) a tempo set to a pin at `to` flies from `from`, at the ball speed over the floor that
 * takes `spotT` s from the setter's spot (never under `CONTACT.setSpeed.minT`). A back set has only a
 * short way to go from there, so its speed is a slow one: from further off it is pushed harder and
 * takes no longer, until it goes at a go's speed (never under `minBack`).
 */
export function setTime(from: { x: number; z: number }, to: { x: number; z: number }, spotT: number): number {
  const s = Math.sign(to.z);
  const spot = Math.hypot(to.x - SETTER_SPOT.x * s, to.z - SETTER_SPOT.z * s);
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  const S = CONTACT.setSpeed;
  if (to.x * s < SETTER_SPOT.x) return Math.max(S.minT, (spotT * dist) / spot);
  return Math.max(S.minBack, spotT * (dist < spot ? dist / spot : Math.max(1, dist / GO_DIST)));
}

/**
 * The top of the arc (m) of a set to `lane`, met at `y`, from the hands at `from`. A tempo set to a
 * pin (a go, a fast back, a hut: `AttackLane.tempo`) has the ball speed over the floor it has from
 * the setter's spot, off the floor or in a jump, from anywhere (a back set from far off: setTime): a
 * short one is lower and there sooner. Any other goes `apexAbove` over the hitter's hand.
 */
export function laneApex(lane: AttackLane, from: V3, y: number): number {
  const top = y + lane.apexAbove;
  if (!lane.tempo) return top;
  const g = BALL.gravity;
  // from the setter's spot: up to `top` and down to the hand
  const T0 = Math.sqrt((2 * Math.max(0, top - from.y)) / g) + Math.sqrt((2 * lane.apexAbove) / g);
  const T = setTime(from, lane, T0);
  const up = Math.max(0, (y - from.y) / T + (g * T) / 2);
  const S = CONTACT.setSpeed;
  return clamp(from.y + (up * up) / (2 * g), y + S.minAbove, y + S.maxAbove);
}

/** the top of an out-of-system high ball set `off` m off the net: `top` (its arc in system), higher the further off it is set */
export function highApex(top: number, off: number): number {
  const H = CONTACT.highSet;
  return top + H.up + H.perM * Math.max(0, off - H.near);
}

/** where an out-of-system high ball set `off` m off the net is aimed: the pin's spot from near, further in and off the net from deep (a back-row set keeps its own) */
export function highSpot(lane: { x: number; z: number }, off: number, side: 1 | -1): { x: number; z: number } {
  const H = CONTACT.highSet;
  if (Math.abs(lane.z) > H.deepZ) return { x: lane.x, z: lane.z };
  const k = clamp01((off - H.near) / (H.deep - H.near));
  return { x: lerp(lane.x, Math.sign(lane.x) * (COURT.halfWidth - H.deepIn), k), z: lerp(lane.z, side * H.deepZ, k) };
}

/** a setter's moment with the ball: what they were doing, how they stand to the set, and the ball coming at them */
export interface SetMoment {
  /** how long (s) their feet were still */
  still: number;
  /** how fast (m/s) they are still moving */
  speed: number;
  /** how far (rad) the body is turned from the line of the set: 0 facing it, pi the back to it */
  turn: number;
  /** how fast (m/s) the ball comes at them across the floor (a ball falling from high is an easy one) */
  across: number;
  /** its spin (rad/s) */
  spin: number;
  /** played with the forearms */
  bump: boolean;
  /** how far (rad) the body has turned in the last moments (`Athlete.spun`) */
  spun: number;
  /** how far (m) off the net they play it */
  off: number;
}

/**
 * How much trouble a setter is in (`CONTACT.highSet.pressure`): 0 set and square under a soft pass, 1
 * in every kind of it, and up to `behind` more of it from behind the end line
 */
export function setPressure(m: SetMoment): number {
  const H = CONTACT.highSet;
  const P = H.pressure;
  const all = clamp01(
    P.unset * (1 - clamp01(m.still / P.setAfter)) +
      P.moving * clamp01(m.speed / P.run) +
      P.turned * ((1 - Math.cos(m.turn)) / 2) +
      P.spun * clamp01(m.spun / P.quarter) +
      P.hard * clamp01((m.across - P.across[0]) / (P.across[1] - P.across[0])) +
      P.spinning * clamp01(m.spin / P.spin) +
      (m.bump ? P.bump : 0),
  );
  return all * (1 + P.behind * clamp01((m.off - H.deep) / (COURT.halfLength - H.deep)));
}

/** how far (m) an out-of-system set that travels `dist` m over the floor is typically missed: by its distance, and by as much again for each 1 of `pressure` (setPressure) */
export function highMiss(dist: number, pressure: number): number {
  return CONTACT.highSet.miss * dist * (1 + pressure);
}

/**
 * How much of a deep set's miss (highMiss) a set from `off` m off the net carries, 0-1: all of it
 * out of system (`outOfSystem`), none inside `AI.zones.inMax`, and a share in between that grows to
 * all of it at `AI.zones.semiMax`. The same for an AI setter (TeamAI.callSet) and for you (callOptions).
 */
export function deepShare(off: number, outOfSystem: boolean): number {
  const Z = AI.zones;
  return outOfSystem ? 1 : clamp01((off - Z.inMax) / (Z.semiMax - Z.inMax));
}

/**
 * How widely (m) a set is spread: its own miss (`own`: an AI setter's imprecision, your release's
 * spread) or the deep miss (`deep`: highMiss times deepShare), whichever is the bigger. The deep miss
 * is the least it misses by. Not the two on top of each other: an AI setter's own miss already grows
 * with a worse pass (AI.zones.err, AI.setError), so adding both would count the pass twice. The same
 * for an AI setter and for you.
 */
export function setSpread(own: number, deep: number): number {
  return Math.max(own, deep);
}
