import { BLOCK } from '../config';
import { clamp, clamp01 } from '../core/mathx';
import type { Athlete } from './athlete';
import { dimsFor } from './proportions';

/**
 * The shape a blocker's player gives the block: both hands to the left or to the right, spread in a
 * Y, or hidden (pulled out of the way, so a ball on its way out goes out). None of them: the plain
 * block. The hands travel there (`BLOCK.shape`) and block from wherever they are on the way.
 */
export type BlockShape = 'left' | 'right' | 'wide' | 'hide';

/** the key of each shape, while you block */
export const SHAPE_KEYS: Readonly<Record<BlockShape, string>> = { left: 'Digit1', right: 'Digit2', wide: 'Digit3', hide: 'Digit4' };

/** one part of the way the hands have gone (`at`) and how fast they go there */
interface Travel {
  at: number;
  v: number;
}

/** how far a blocker's hands are into their shape: to the side (m, world x), spread (rad, each arm) and hidden (0 to 1) */
export interface ShapeTravel {
  reach: Travel;
  spread: Travel;
  hide: Travel;
}
export const plainShape = (): ShapeTravel => ({ reach: { at: 0, v: 0 }, spread: { at: 0, v: 0 }, hide: { at: 0, v: 0 } });

/** move towards `to`: picking up speed and slowing down as an arm does, never over `speed` */
function travel(s: Travel, to: number, speed: number, accel: number, dt: number): void {
  const left = to - s.at;
  // the speed it can still stop from by the time it is there
  const want = Math.sign(left) * Math.min(speed, Math.sqrt(2 * accel * Math.abs(left)));
  s.v += clamp(want - s.v, -accel * dt, accel * dt);
  const step = s.v * dt;
  if (Math.abs(left) <= Math.abs(step) || Math.abs(left) <= accel * dt * dt) {
    s.at = to;
    s.v = 0;
  } else s.at += step;
}

/** one step of a player's hands towards the shape they picked; out of a block they are plain again */
export function stepBlockShape(a: Athlete, dt: number): void {
  const now = a.shapeTravel;
  if (a.action?.kind !== 'block') {
    if (a.blockShape || now.reach.at || now.spread.at || now.hide.at) clearBlockShape(a);
    return;
  }
  // landed, or letting go: the hands come back over the head on their way down (hidden ones are down already)
  if ((a.state === 'land' || !a.action.held) && a.blockShape !== 'hide') a.blockShape = null;
  const S = BLOCK.shape;
  const d = dimsFor(a.height);
  const arm = d.upperArm + d.foreArm;
  const go = (s: Travel, to: number, metres: number) => travel(s, to, S.speed / metres, S.accel / metres, dt);
  const way = a.blockShape === 'right' ? 1 : a.blockShape === 'left' ? -1 : 0;
  // (facing the net, the right hand is +x on the +z side)
  go(now.reach, way * a.side * S.reach, 1);
  go(now.spread, a.blockShape === 'wide' ? S.spread : 0, arm + d.hand);
  // (a block that went for a tip falls apart quicker than hands are hidden)
  const F = a.action.slam ? BLOCK.slam.fold : S;
  travel(now.hide, a.blockShape === 'hide' ? 1 : 0, F.speed / arm, F.accel / arm, dt);
  now.hide.at = clamp01(now.hide.at);
  a.reachX = now.reach.at;
}

/** the plain block again, at once (the block is over) */
export function clearBlockShape(a: Athlete): void {
  a.blockShape = null;
  a.shapeTravel = plainShape();
  a.reachX = 0;
}
