import type * as THREE from 'three';
import { CHARACTER } from '../config';
import { approach, clamp, clamp01, damp, lerp, smooth01, smoothstep, wrapAngle } from '../core/mathx';
import type { RigDims } from '../game/proportions';
import { hypot2, hypot3 } from '../physics/hypot';

/**
 * A foot on the floor stays where it is (`CHARACTER.footing`). A foot is kept as the place it stands,
 * the way it points and how far its heel or its toes are up, and the ankle is worked out from those:
 * a foot rolls over its heel as it lands and onto its toes as it leaves, and turns on its ball, and
 * whichever of them is on the floor does not move. Drawn only.
 */

type V = THREE.Vector3;

export interface FootState {
  /** where the ankle is with the foot flat (world): its sole is `plant.y` less the ankle's height off the floor */
  plant: V;
  /** the way it points (world yaw) */
  yaw: number;
  stepping: boolean;
  from: V;
  fromYaw: number;
  to: V;
  /** how far through the step it is (0..1) */
  u: number;
  /** how long the step takes (s) */
  dur: number;
  /** how far (m) it has gone to its own side to pass the other foot */
  round: number;
  /** the first step from a stand: it has half as far to go, and is quicker */
  first: boolean;
  cur: V; // world, current target (ankle)
  /** the heel up, the toes on the floor (rad); < 0 the toes up, the heel on the floor */
  pitch: number;
  /** how high (m) the step under way lifts the foot */
  lift: number;
  /** how far (rad) the toes are turned out beyond a standing foot's */
  out: number;
  /** how far up (rad) a pass has its heel, its ankle bent as far as it goes */
  bent: number;
  /** where its knee points (world), and by how much instead of ahead (0..1): a leg a serve swings */
  knee: V;
  kneeW: number;
  /** the step under way is a step on the spot (`CHARACTER.rhythm`): drawn only, never heard, and it keeps its own small offset */
  onSpot: boolean;
  /** it is not heard */
  quiet: boolean;
}

type Sole = Pick<RigDims, 'footLen' | 'heel' | 'ankleY'>;

/** how far the ankle goes on, the way the foot points, and up as the foot rolls: onto its toes, or back on its heel */
export function rolled(d: Sole, pitch: number): { on: number; up: number } {
  const arm = pitch > 0 ? d.footLen - d.heel : -d.heel;
  const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
  return { on: arm * (1 - c) + d.ankleY * s, up: arm * s + d.ankleY * (c - 1) };
}

/** the ankle (`cur`) of a foot from where it stands and how it is rolled */
export function setAnkle(f: FootState, d: Sole): void {
  const r = rolled(d, f.pitch);
  f.cur.set(f.plant.x - Math.sin(f.yaw) * r.on, f.plant.y + r.up, f.plant.z - Math.cos(f.yaw) * r.on);
}

/** a foot last drawn by something else (in the air, in a dive): it stands under where its ankle is */
export function takeFoot(f: FootState, d: Sole): void {
  const r = rolled(d, f.pitch);
  f.plant.set(f.cur.x + Math.sin(f.yaw) * r.on, Math.max(d.ankleY, f.cur.y - r.up), f.cur.z + Math.cos(f.yaw) * r.on);
  f.stepping = false;
}

/** a foot comes off the floor, to be put down again somewhere else */
export function startStep(f: FootState): void {
  f.stepping = true;
  f.first = f.onSpot = f.quiet = false;
  f.from.copy(f.plant);
  f.to.copy(f.plant);
  f.fromYaw = f.yaw;
  f.u = f.round = 0;
}

/**
 * The body turns over a foot on the floor: past what the leg gives, the foot turns after it, on its
 * ball with the heel off the floor. `way`: the way it would point.
 */
export function turnFoot(f: FootState, d: Sole, way: number, dt: number): void {
  const F = CHARACTER.footing;
  const round = wrapAngle(way - f.yaw);
  const past = Math.abs(round) - F.give;
  if (past <= 0) return;
  const yaw = f.yaw + Math.sign(round) * Math.min(past, F.spin * dt);
  const ball = d.footLen - d.heel;
  f.plant.x += ball * (Math.sin(yaw) - Math.sin(f.yaw));
  f.plant.z += ball * (Math.cos(yaw) - Math.cos(f.yaw));
  f.yaw = yaw;
  f.pitch = Math.max(f.pitch, F.turnHeel);
}

/** how far (m) the ankle is from the hip with the foot rolled to `pitch` */
function legAt(f: FootState, d: Sole, hip: V, pitch: number): number {
  const r = rolled(d, pitch);
  return hypot3(f.plant.x - Math.sin(f.yaw) * r.on - hip.x, f.plant.y + r.up - hip.y, f.plant.z - Math.cos(f.yaw) * r.on - hip.z);
}

/**
 * The body goes on over a foot on the floor: with the leg run out the heel comes up (or, the foot out
 * in front, the toes), as far as it takes. False: the leg doesn't reach even so, and the foot has to
 * leave the floor. `soft`: how long the leg is, of its whole length, before the heel starts up.
 */
export function rollToReach(f: FootState, d: RigDims, hip: V, dt: number, soft: number = CHARACTER.footing.soft): boolean {
  const F = CHARACTER.footing;
  // (it starts before the knee is straight, and doesn't jerk up)
  const need = rollFor(f, d, hip, soft);
  if (need !== null) f.pitch = approach(f.pitch, need, F.rise * dt);
  const least = rollFor(f, d, hip, F.straight);
  if (least === null || Math.abs(least - f.pitch) > F.jerk) return false;
  f.pitch = least;
  return true;
}

/** the roll that has the leg reach the hip `straight` of its whole length long, no less than the foot's own; null: none does */
function rollFor(f: FootState, d: RigDims, hip: V, straight: number): number | null {
  const F = CHARACTER.footing;
  const leg = (d.thigh + d.shin) * straight;
  if (legAt(f, d, hip, f.pitch) <= leg) return f.pitch;
  const most = legAt(f, d, hip, F.toes) < legAt(f, d, hip, -F.heel) ? F.toes : -F.heel;
  if (legAt(f, d, hip, most) > leg) return null;
  let [lo, hi] = [f.pitch, most];
  for (let k = 0; k < 10; k++) {
    const mid = (lo + hi) / 2;
    if (legAt(f, d, hip, mid) > leg) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** a foot in the air goes round the other one, not through it: `s * (ax, az)` is its own side, across the way it goes */
export function goRound(f: FootState, other: FootState, d: Sole, s: number, ax: number, az: number, dt: number): void {
  const F = CHARACTER.footing;
  const [x, z] = [f.plant.x - other.plant.x, f.plant.z - other.plant.z];
  const apart = F.apart * d.footLen;
  const out = s * (x * ax + z * az);
  // (side by side they touch, one ahead of the other they don't; nor on the wrong side of it and clear)
  const close = smoothstep(F.pass[0], F.pass[1], Math.abs(z * ax - x * az) / d.footLen) * smoothstep(-2 * apart, -apart, out);
  f.round = approach(f.round, Math.max(0, apart - out) * close, F.round * dt);
  f.plant.x += s * ax * f.round;
  f.plant.z += s * az * f.round;
}

/** how high (m) a foot is at least through a step: clear of the floor from its first tenth to its last */
export function clearance(f: FootState, H: number): number {
  return CHARACTER.footing.clear * H * Math.min(1, 12 * f.u * (1 - f.u));
}

/** no further than `reach` from (x, z) along the floor */
export function within(p: V, x: number, z: number, reach: number): void {
  const near = Math.min(1, Math.max(0, reach) / Math.max(hypot2(p.x - x, p.z - z), 1e-3));
  p.x = x + (p.x - x) * near;
  p.z = z + (p.z - z) * near;
}

/** how far (m) from under the hip a foot can be put down flat */
export function footReach(d: RigDims, hipY: number): number {
  const leg = (d.thigh + d.shin) * CHARACTER.footing.straight;
  return Math.sqrt(Math.max(0, leg * leg - (hipY - d.ankleY) ** 2));
}

/** how long (s) until a foot in the air is down: a leg comes through only so fast */
export function stepLeft(f: FootState): number {
  return (1 - f.u) * Math.max(f.dur, hypot2(f.to.x - f.from.x, f.to.z - f.from.z) / CHARACTER.footing.fastest);
}

/**
 * A foot in the air on its way to `want` (world), to be put down pointing `way` where the leg reaches
 * from the hip (at `hip` now, moving at `vel`). It is over its spot a moment before it is down: it
 * comes down on it, it doesn't slide onto it. Returns true as it is put down.
 */
export function swingFoot(f: FootState, d: RigDims, hip: V, vel: V, want: V, way: number, dt: number): boolean {
  const F = CHARACTER.footing;
  // (never a last bit of a step, a hair off the floor)
  const before = stepLeft(f);
  f.u = before < 1.5 * dt ? 1 : f.u + ((1 - f.u) * dt) / before;
  const s = clamp01(f.u / F.over);
  // off the floor at once, and slowing down onto it
  const k = s * s * (3 - 2 * s) + F.push * s * (1 - s) * (1 - s);
  const [x, z] = [f.to.x, f.to.z];
  // (it goes after a new spot more slowly the further it is: coming down it is committed)
  f.to.lerp(want, damp((F.aim * (1 - s)) / Math.max(s, 1e-3), dt));
  const reach = footReach(d, hip.y);
  const left = stepLeft(f);
  within(f.to, hip.x + vel.x * left, hip.z + vel.z * left, reach - F.early * hypot2(vel.x, vel.z));
  // (its step cut short, the foot in the air is not stopped for it: it is brought to its new spot in the time it has left)
  const moved = k * hypot2(f.to.x - x, f.to.z - z);
  if (f.u < 1 && moved > F.shift * dt) {
    f.to.x = x + ((f.to.x - x) * F.shift * dt) / moved;
    f.to.z = z + ((f.to.z - z) * F.shift * dt) / moved;
  }
  f.plant.x = lerp(f.from.x, f.to.x, k);
  f.plant.z = lerp(f.from.z, f.to.z, k);
  if (s >= 1) within(f.plant, hip.x, hip.z, reach);
  const yaw = f.fromYaw + wrapAngle(way - f.fromYaw) * smooth01(s);
  f.yaw += clamp(wrapAngle(yaw - f.yaw), -F.spin * dt, F.spin * dt);
  if (f.u < 1) return false;
  f.stepping = false;
  return true;
}
