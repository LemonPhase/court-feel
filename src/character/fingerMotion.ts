import * as THREE from 'three';
import { CHARACTER } from '../config';
import { clamp, clamp01, lerp, smooth01, smoothstep, through } from '../core/mathx';
import type { RigDims } from '../game/proportions';
import type { PassFoot, PassPose } from './passMotion';

/**
 * A first ball taken with the hands, as the body shows it (`CHARACTER.fingers`): a third way of passing on the feet
 * (passMotion.ts asks). Pure, and only what is drawn (docs/adr/0008); the hands themselves are the animator's, as a set's are.
 *
 * The hands meet the ball in one place whatever the ball: out in front of the forehead, where both eyes see it through
 * them. So it is the legs and the trunk that move that place to the ball: down and forward under a short one, over to a
 * side, up and back for one that is deep. What a coach calls getting the feet there is what keeps the hands the same.
 *
 * Everything is in the body's own frame, from the spot it stands on: x to its right, y up, z ahead.
 */

type V = THREE.Vector3;
const F = CHARACTER.fingers;

/** 0..1 each: how short and how deep a ball at `ball` is for hands in front of the forehead */
const shortOf = (ball: V, H: number) => smoothstep(F.short[0], F.short[1], ball.z / H);
export const deepOf = (ball: V, H: number) => smoothstep(F.deep[0], F.deep[1], ball.z / H);

/** the body that has the place in front of the forehead at the ball, into `out`; `vout`: the way the ball is to go, `run`: 0..1 the legs still running */
export function solveFingers(ball: V, vout: V, d: RigDims, eyes: boolean, run: number, out: PassPose): void {
  const H = d.H;
  const short = shortOf(ball, H);
  const deep = deepOf(ball, H);
  const high = smoothstep(F.heights[0], F.heights[1], ball.y / H);
  const lean = eyes ? 0 : lerp(F.trunk[0], F.trunk[1], high) + F.ahead * short + F.run * run - F.behind * deep;
  // the middle of the shoulders over the hips and ahead of them, for this lean
  const P = CHARACTER.pass;
  const hinge = lean * P.hinge;
  const bend = hinge + (lean - hinge) * CHARACTER.trunkLean.spine;
  const upper = d.clavY + 0.003 * H;
  const up = d.hipY + d.spineY * Math.cos(hinge) + d.spineLen * Math.cos(bend) + upper * Math.cos(lean);
  const ahead = d.spineY * Math.sin(hinge) + d.spineLen * Math.sin(bend) + upper * Math.sin(lean);
  const lat = clamp(ball.x * F.slide, -F.most * H, F.most * H);
  const trunk = d.spineLen + upper;
  out.lean = lean;
  out.lat = lat;
  out.tip = out.roll = eyes ? 0 : clamp((lat - ball.x) / (trunk * 1.5), -F.tip, F.tip);
  out.drop = clamp(up - trunk * (1 - Math.cos(out.tip)) - (ball.y - F.window.up * H), F.drops[0] * H, F.drops[1] * H);
  out.fwd = clamp(ball.z - F.window.fwd * H - ahead, F.hips[0] * H, F.hips[1] * H);
  out.yaw = eyes ? 0 : -clamp(F.turn * Math.atan2(vout.x, Math.max(0.1, vout.z)), -F.turnMax, F.turnMax);
}

/** where the feet stand under a body that meets the ball like `p` (m ahead): under the middle of its weight, between the hips and the shoulders */
export const underIt = (p: PassPose, ball: V, d: RigDims): number =>
  clamp(lerp(p.fwd, ball.z - F.window.fwd * d.H, F.base.weight), F.base.at[0] * d.H, F.base.at[1] * d.H);

/** the hips' drop and the trunk's lean `t` s after the touch (before it: less than 0), into `p`, which has them as the ball is met */
export function riseThrough(p: PassPose, ball: V, d: RigDims, t: number): void {
  const H = d.H;
  const met = p.drop;
  const most = F.drops[1] * H;
  // (out of the deepest squat the legs take longer)
  const deepest = smoothstep(0.1, F.drops[1], met / H);
  const by = lerp(F.up, F.late, deepest);
  const back = deepOf(ball, H);
  p.drop = through(t, -F.from, Math.min(met + F.dip * H, Math.max(met, most)), met, by, F.top * H, 1);
  p.lean = through(t, -F.from, p.lean + F.bow, p.lean, by, lerp(F.after, -F.behind * 0.6, back), 1);
  if (t <= 0) return;
  // (tall, he watches it a moment, and stands easy)
  const easy = smooth01((t - by) / (F.easy - by));
  p.drop = lerp(p.drop, F.rest * H, easy);
  p.lean = lerp(p.lean, F.after, easy);
}

/**
 * The feet, into `feet` (left and right, m): `w` 0..1 of the way there from the ones they have. `hind`: which is the one behind (0 the left);
 * `t`: s from the touch; `run`: 0..1, the legs still running
 */
export function fingerFeet(ball: V, d: RigDims, w: number, hind: 0 | 1, t: number, run: number, feet: readonly [PassFoot, PassFoot]): void {
  const H = d.H;
  const B = F.base;
  const front = feet[1 - hind];
  const back = feet[hind];
  const still = w * (1 - run);
  front.fwd = lerp(front.fwd, Math.max(front.fwd, ball.z - B.under * H), shortOf(ball, H) * still);
  const deep = deepOf(ball, H) * still;
  back.fwd = lerp(back.fwd, Math.min(back.fwd, ball.z - B.back * H), deep);
  // the push goes up through the back foot onto its toes, and down again as he settles
  back.heel = Math.max(back.heel, B.heel * still * smoothstep(-0.06, 0.12, t) * (1 - smoothstep(0.42, 0.7, t)) * (1 - deep));
  // leaning away from a deep one, the front leg comes up in front of him
  const S = F.swing;
  const u = clamp01((t - S.from) / (S.until - S.from));
  const swung = smoothstep(S.only[0], S.only[1], deep);
  front.up = S.up * H * swung * Math.sin(Math.PI * u) ** 2;
  front.fwd += S.ahead * H * swung * smooth01(u * 2.5) * (1 - smooth01(u * 2.5 - 1.5));
}
