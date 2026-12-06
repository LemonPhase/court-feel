import { BALL, BLOCK, NET_STEPS, TIMING } from '../config';
import { clamp, clamp01, invLerp, lerp, smooth01, smooth01Rate, smoothstep, wrapAngle } from '../core/mathx';
import type { V3 } from '../physics/ball';
import type { HandHit, HandPlate } from '../physics/handContact';
import type { Action, Athlete } from './athlete';
import type { Touch } from './ballEntity';
import { dimsFor } from './proportions';

/**
 * Where a blocker's hands are (`BLOCK`): two plates on the ends of arms that pivot at the
 * shoulders. Arms straight up, the fingertips are at the standing reach; pressing, the arms lean
 * over the net with the torso leaning in, the hands in line with them. Reaching to a side, the whole
 * upper body leans that way from the hips, the arms straight.
 * The press comes with the jump (from low in it, most of it well before the top and all of it at
 * the top, held over the net coming down until late in the fall), never takes an arm under the
 * tape, and costs height. The hands face the line the ball comes in on, and a pin blocker
 * turns its outside hand in. The simulation's hands: what is drawn follows them.
 */

export interface BlockHand extends HandPlate {
  /** how firm the hand is: the share of the arm behind it (the jump, the arms still going up, the AI's skill) */
  firm: number;
  /** an arm, not a hand: the ball met the block under the hands */
  arm: boolean;
  /** under the hands, what this arm plate is: an upper arm (shoulder to elbow) or the head between them (none: a forearm) */
  part?: 'upper' | 'head';
  /** from this far out across the hand (0 the middle, 1 the little finger's edge) it gives like fingers (`BLOCK.edgeFrom`) */
  edgeFrom: number;
}

export interface HandsContext {
  netTop: number;
  /** aim assist (`ASSIST`): the hands reach a little wider */
  assist?: number;
  /** the ball as the blocker sees it come (the hands turn to where it came from when the attacker is not known) */
  ballVel?: V3 | null;
  /** the attack being blocked: the hands turn to its hitter */
  attack?: Touch | null;
}

const UP: V3 = { x: 0, y: 1, z: 0 };

/**
 * The slots in a blocker's run of plate ids, in order: each plate has its own id, and a new plate
 * takes a new name here. The run is the same length for every athlete (`PLATE_STRIDE`), so no two
 * athletes' ids meet. (The last slot is free: the next plate can take it.)
 */
const PLATE_SLOTS = ['leftHand', 'leftForearm', 'leftUpperArm', 'head', 'rightHand', 'rightForearm', 'rightUpperArm', 'free'] as const;
const PLATE_STRIDE = PLATE_SLOTS.length;
/** the id of athlete `a`'s plate in `slot` */
const plateId = (a: Athlete, slot: (typeof PLATE_SLOTS)[number]): number => a.id * PLATE_STRIDE + PLATE_SLOTS.indexOf(slot);

const add = (a: V3, b: V3, k: number): V3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
/** `a` turned by `ang` about the unit axis `k` (which `a` is square to) */
const turn = (a: V3, k: V3, ang: number): V3 =>
  add({ x: a.x * Math.cos(ang), y: a.y * Math.cos(ang), z: a.z * Math.cos(ang) }, cross(k, a), Math.sin(ang));

/**
 * The way a block faces, for a body facing `yaw`: the shoulders square to the net from a body turned
 * up to `BLOCK.square` off it; turned further away, the hands go up where the body faces. `yaw` is
 * the hands', and `over` how far they are over the net's way (1 straight at it, 0 side on or away).
 */
export function blockFacing(a: Athlete, yaw = a.yaw): { yaw: number; over: number } {
  const off = wrapAngle(yaw - (a.side === 1 ? 0 : Math.PI));
  const turned = Math.abs(off);
  const twist = Math.min(turned, BLOCK.square) * (1 - smoothstep(BLOCK.square, Math.PI / 2, turned));
  return { yaw: yaw - Math.sign(off) * twist, over: Math.max(0, Math.cos(turned - twist)) };
}

/**
 * How far a blocker leans to a side from the hips (rad, > 0 to its own right) to have its hands
 * `Athlete.reachX` that way: the arms stay straight, the head and the shoulders go with them
 */
export function sideLean(a: Athlete): number {
  const d = dimsFor(a.height);
  return Math.asin(clamp((a.reachX * a.side) / (a.standReach + BLOCK.reachTop - d.hand / 2 - d.hipY), -1, 1));
}

/**
 * the hands' facing along the floor: the block's (`f`), turned toward the attacker (where the ball
 * was hit from: the attacking athlete, or back up the ball's line when there is none), a share of
 * the way. A blocker squares to the hitter's arm, not to wherever the ball is going.
 */
function facing(a: Athlete, ctx: HandsContext, f: V3, k: number): V3 {
  if (k <= 0) return f;
  const from = ctx.attack?.athlete?.pos;
  const bv = ctx.ballVel;
  let dx: number;
  let dz: number;
  if (from && from.z * a.side < 0) {
    dx = from.x - (a.pos.x + a.reachX);
    dz = from.z - a.pos.z;
  } else if (bv && bv.z * a.side > 0) {
    dx = -bv.x;
    dz = -bv.z;
  } else return f;
  const len = Math.hypot(dx, dz);
  if (len <= Number.EPSILON) return f;
  dx /= len;
  dz /= len;
  const ang = clamp(Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz) * k, -BLOCK.faceMax, BLOCK.faceMax);
  return { x: f.x * Math.cos(ang) - f.z * Math.sin(ang), y: 0, z: f.x * Math.sin(ang) + f.z * Math.cos(ang) };
}

/**
 * How far up a blocker's arms are (0 to 1): `TIMING.blockArmTime` from the press with the hands up
 * in front of the shoulders (a traditional block, or no block jump: hands up standing). A swing or a
 * chicken wing (`Athlete.blockArms`) has them down and back while it plants, and up
 * `NET_STEPS.arms[..].up` s after the take-off. Before the plant the arms are the ones it would plant
 * with now (`AthleteCmd.blockArms`, while it steps along the net): running into a swing, the hands
 * stay down, as a runner's.
 */
export function blockArmsUp(a: Athlete, act: Action, t: number): number {
  const T = TIMING.blockArmTime;
  const up = smooth01((t - act.t0) / T);
  const ground = a.state === 'ground' || a.state === 'land';
  const arms = ground ? (a.netFeet.on ? (a.cmd.blockArms ?? null) : null) : a.blockArms;
  if (!arms || arms === 'traditional') return up;
  if (ground || a.state === 'load') return 0;
  return Math.min(up, smooth01((t - a.takeoffT - NET_STEPS.arms[arms].up + T) / T));
}

/**
 * How far into its press a blocker is (0 to 1): none until the arms are up and the jump is
 * `BLOCK.pressFrom` of the way up, nearly all of it well before the top and all of it at the top,
 * and held over the net coming down until `BLOCK.pressDown` (the shoulders' lean, the arms' angle
 * over the net and the wrists' all go with it). The drawn body leans with it.
 */
export function blockPress(a: Athlete, act: Action, t: number): number {
  if (a.state !== 'air' || a.jumpH <= 0) return 0;
  const ext = blockArmsUp(a, act, t);
  // going up the hands press from `pressFrom` of the jump's height; coming down they let go between `pressDown`'s two
  const [from, to] = a.vel.y < 0 ? BLOCK.pressDown : [BLOCK.pressFrom, 1];
  return smooth01((clamp01(a.pos.y / a.jumpH) - from) / (to - from)) * ext;
}

/**
 * How far into its push a blocker is (0 to 1, `BLOCK.push`): as the ball gets there (`Action.pushT`) the
 * hands go on over the net and down, into it and through it. `rate` is how fast (1/s): the hands' own
 * speed is in the touch.
 */
function blockPush(a: Athlete, act: Action, t: number): { at: number; rate: number } {
  const x = act.pushT > a.takeoffT ? (t - act.pushT) / BLOCK.push.time : 0;
  return { at: smooth01(x), rate: smooth01Rate(x) / BLOCK.push.time };
}

/**
 * How far the wrists have flapped down (0 to 1, `BLOCK.flap`): not until the block is over, its ball
 * touched or gone (`Action.overT`), and straight again for the landing
 */
function blockFlap(a: Athlete, act: Action, t: number): number {
  if (a.state !== 'air' || a.jumpH <= 0 || act.overT <= a.takeoffT) return 0;
  return smooth01((t - act.overT) / BLOCK.flap.time) * smoothstep(0, BLOCK.flap.back, a.pos.y / a.jumpH);
}

/**
 * How far a press leans the shoulders over the net's way (m): never closer to the net than
 * `BLOCK.shoulderOff`, so a blocker already at the net leans less and reaches over with the arms
 */
export function shoulderLean(a: Athlete, press: number): number {
  return Math.min(BLOCK.lean * press, Math.max(0, a.pos.z * a.side - BLOCK.shoulderOff));
}

/**
 * How far out from the middle of a block its outside edge is (m): half the gap between the thumbs
 * and a hand, as wide as the aim assist `assist` spreads it (each hand: `BLOCK.assistWiden`)
 */
export function handsHalfSpan(assist: number): number {
  return BLOCK.thumbGap / 2 + BLOCK.handWidth + 2 * assist * BLOCK.assistWiden;
}

/** one arm of a block: its joints, across the hand (out), along and out of the palm, and along and square to the forearm */
interface Limb {
  joint: V3;
  elbow: V3;
  fore: V3;
  wrist: V3;
  out: V3;
  u: V3;
  n: V3;
  dArm: V3;
  nArm: V3;
}

const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = (a: V3): V3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
const mix = (a: V3, b: V3, t: number): V3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
/** the part of `a` square to the unit vector `k` */
const squareTo = (a: V3, k: V3): V3 => unit(add(a, k, -dot(a, k)));

/** a Y block: the whole arm turned out about the shoulder, in the plane of the net */
function spreadLimb(l: Limb, ang: number, h: V3): void {
  const { joint, out } = l;
  const dir = (p: V3): V3 => {
    const o = dot(p, out);
    const flat = add(p, out, o * Math.cos(ang) + p.y * Math.sin(ang) - o);
    return { ...flat, y: p.y * Math.cos(ang) - o * Math.sin(ang) };
  };
  const at = (p: V3): V3 => add(joint, dir(add(p, joint, -1)), 1);
  l.elbow = at(l.elbow);
  l.fore = at(l.fore);
  l.wrist = at(l.wrist);
  l.u = dir(l.u);
  l.n = squareTo(h, l.u);
  l.dArm = dir(l.dArm);
  l.nArm = squareTo(h, l.dArm);
  l.out = dir(out);
}

/**
 * Hidden hands (`BLOCK.shape.hide`): the arm folds down to the shoulder, `t` of the way, the elbow
 * forward where there is room between the shoulder and the net (`off` m, the way the block faces) and
 * out to the side where there is not.
 */
function foldLimb(l: Limb, t: number, back: number, h: V3, off: number, d: ReturnType<typeof dimsFor>): void {
  const H = BLOCK.shape.hide;
  const { joint, out } = l;
  const ang = clamp(Math.acos(clamp01((off - H.room) / d.upperArm)), H.out[0], H.out[1]);
  const level = add({ x: out.x * Math.sin(ang), y: 0, z: out.z * Math.sin(ang) }, h, Math.cos(ang));
  const arm = d.upperArm + d.foreArm;
  const hand = add(l.wrist, l.fore, -1);
  const r = mix(add(l.fore, joint, -1), add({ x: 0, y: 0, z: 0 }, level, H.fold * arm), t);
  const len = Math.hypot(r.x, r.y, r.z);
  const along = Math.min(d.upperArm, (d.upperArm * d.upperArm - d.foreArm * d.foreArm + len * len) / (2 * len));
  const bend = Math.sqrt(d.upperArm * d.upperArm - along * along);
  const dir = unit(r);
  l.fore = add(joint, r, 1);
  l.elbow = mix(l.elbow, add(add(joint, dir, along), squareTo(add(level, UP, -1), dir), bend), back);
  l.wrist = add(l.fore, hand, 1);
  l.u = unit(mix(l.u, UP, t));
  l.n = squareTo(h, l.u);
  l.dArm = unit(add(l.fore, l.elbow, -1));
  l.nArm = squareTo(h, l.dArm);
}

/** the hands of a blocker `a` in its block action `act` at `t`: none until the arms are up */
export function handPlates(a: Athlete, act: Action, t: number, ctx: HandsContext): BlockHand[] {
  return blockPose(a, act, t, ctx).plates;
}

/** the hands (`handPlates`), and how far (0 to 1) into its press, its push and its flap the blocker is, as the hands have it */
export interface BlockPose {
  plates: BlockHand[];
  press: number;
  push: number;
  flap: number;
}

export function blockPose(a: Athlete, act: Action, t: number, ctx: HandsContext): BlockPose {
  const ext = blockArmsUp(a, act, t);
  if (ext < BLOCK.armsUp) return { plates: [], press: 0, push: 0, flap: 0 };
  const d = dimsFor(a.height);
  const arm = d.upperArm + d.foreArm;
  const hand = d.hand;
  const air = a.state === 'air' && a.jumpH > 0;
  const ai = !a.isUser;
  // (the same hands against anyone's attack: an AI's skill is its own, never easier on you)
  // (hidden hands let go of the press first: they come back over the tape)
  const hide = a.shapeTravel.hide.at;
  const spread = a.shapeTravel.spread.at;
  const back = smooth01(hide / BLOCK.shape.hide.back);
  // (and a blocker turned away from the net has nothing to press over)
  const facingNet = blockFacing(a);
  const press = blockPress(a, act, t) * (1 - back) * facingNet.over;
  const push = blockPush(a, act, t);
  const flap = blockFlap(a, act, t) * (1 - back);
  const firm = (air ? 1 : BLOCK.floorFirm) * ext * (ai ? BLOCK.ai.firm : 1) * lerp(1, BLOCK.shape.hide.firm, hide);
  // the arms and the shoulders go straight over the net; only the hands turn to face the attacker
  // (pressing along that facing slid the hands sideways toward the hitter: a free reach)
  const h: V3 = { x: -Math.sin(facingNet.yaw), y: 0, z: -Math.cos(facingNet.yaw) };
  const face = facing(a, ctx, h, BLOCK.face * facingNet.over);
  const side: V3 = { x: -h.z, y: 0, z: h.x };
  const handsX = a.pos.x + a.reachX;
  const top = a.pos.y + a.standReach + BLOCK.reachTop;
  const S = add({ x: a.pos.x, y: top - arm - hand, z: a.pos.z }, h, shoulderLean(a, press));
  const clear = ctx.netTop + BLOCK.tapeClear;
  // everything over the hips leans into a reach to the side: a direction, and a point of the body
  const tilt = sideLean(a);
  const leant = (v: V3): V3 => {
    const s = dot(v, side);
    return add(add(v, side, s * Math.cos(tilt) + v.y * Math.sin(tilt) - s), UP, v.y * Math.cos(tilt) - s * Math.sin(tilt) - v.y);
  };
  const hips = { x: a.pos.x, y: a.pos.y + d.hipY, z: a.pos.z };
  const leantAt = (p: V3): V3 => add(hips, leant(add(p, hips, -1)), 1);
  const hw = BLOCK.handWidth / 2 + (ctx.assist ?? 0) * BLOCK.assistWiden;
  const off = BLOCK.thumbGap / 2 + hw;
  const limb = (i: number, k: number): Limb => {
    const phi = (BLOCK.press + BLOCK.push.angle * push.at) * press * k;
    const out = { x: side.x * i, y: 0, z: side.z * i };
    const dArm = add({ x: h.x * Math.sin(phi), y: 0, z: h.z * Math.sin(phi) }, UP, Math.cos(phi));
    const nArm = add({ x: h.x * Math.cos(phi), y: 0, z: h.z * Math.cos(phi) }, UP, -Math.sin(phi));
    const W = add(S, dArm, arm);
    // the forearm is under the middle of the hand before the aim assist spreads the fingers (the
    // assist widens the hands, not the gap between the arms)
    const fore = add(W, side, i * (BLOCK.thumbGap / 2 + BLOCK.handWidth / 2));
    return {
      joint: add(S, side, i * d.shoulderX),
      elbow: add(fore, dArm, -d.foreArm),
      fore,
      wrist: add(W, side, i * off),
      out,
      // (the hand goes on from the forearm)
      u: dArm,
      n: nArm,
      dArm,
      nArm,
    };
  };
  const shapedLimb = (i: number, k: number): Limb => {
    const l = limb(i, k);
    if (spread > 0) spreadLimb(l, spread, h);
    if (hide > 0) foldLimb(l, hide, back, h, (a.pos.z * a.side) / facingNet.over, d);
    if (!tilt) return l;
    return {
      joint: leantAt(l.joint),
      elbow: leantAt(l.elbow),
      fore: leantAt(l.fore),
      wrist: leantAt(l.wrist),
      out: leant(l.out),
      u: leant(l.u),
      n: leant(l.n),
      dArm: leant(l.dArm),
      nArm: leant(l.nArm),
    };
  };
  // a hand bent at the wrist, the way the palm faces (as far as the arms may go over the tape)
  const flapped = (u: V3, n: V3, k: number): V3 => {
    const ang = BLOCK.flap.angle * flap * k;
    return add(add({ x: 0, y: 0, z: 0 }, u, Math.cos(ang)), n, Math.sin(ang));
  };
  // no arm under the tape: where the arm or the hand crosses the net's plane it is over the tape
  // (leaning to a side, the arm on that side is the lower one)
  const clears = (k: number) => {
    const l = shapedLimb(tilt < 0 ? -1 : 1, k);
    const path = [l.joint, l.elbow, l.fore, add(l.fore, flapped(l.u, l.n, k), hand)];
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1];
      const q = path[i];
      if (p.z * a.side <= 0 || q.z * a.side > 0) continue;
      const f = p.z / (p.z - q.z);
      if (p.y + (q.y - p.y) * f < clear) return false;
    }
    return true;
  };
  let k = 1;
  if (S.z * a.side > 0 && !clears(1)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < BLOCK.sweepIters; i++) {
      const mid = (lo + hi) / 2;
      if (clears(mid)) lo = mid;
      else hi = mid;
    }
    k = lo;
  }
  const straight = shapedLimb(1, k);
  // how far the hands turn about the forearm to face the attacker: the angle from straight over the
  // net to `face`, the way that brings the palm round to it
  const faceAng = Math.acos(clamp(face.x * h.x + face.z * h.z, -1, 1));
  const faceTurn =
    faceAng > 0
      ? turn(straight.n, straight.u, faceAng).x * face.x >= turn(straight.n, straight.u, -faceAng).x * face.x
        ? faceAng
        : -faceAng
      : 0;
  // the outside hand of a pin blocker turns in (a turn of the forearm, about `u`)
  const pin = smoothstep(BLOCK.pinTurn[0], BLOCK.pinTurn[1], Math.abs(handsX));
  const turnIn = BLOCK.turnIn * pin * ext * (ai ? BLOCK.ai.turnIn : 1);
  const out: BlockHand[] = [];
  const v = { x: a.vel.x, y: a.vel.y, z: a.vel.z };
  // an arm moves with the body, and with its push about the shoulder
  const swing = BLOCK.push.angle * push.rate * press * k;
  const pushed = (c: V3, joint: V3, nArm: V3): V3 => add(v, nArm, swing * Math.hypot(c.x - joint.x, c.y - joint.y, c.z - joint.z));
  for (const i of [-1, 1]) {
    // across each hand, + (`outward`) is out, toward its little finger; the thumbs face each other
    const { joint: shoulder, elbow, fore, wrist, out: outward, u, n, dArm, nArm } = shapedLimb(i, k);
    const outer = Math.sign(side.x * i) === Math.sign(handsX) && handsX !== 0;
    // the hand turns about its forearm: toward the attacker (`face`), and for a pin blocker's outside
    // hand further, toward the middle of the court, the way that takes the palm's facing off the antenna
    const inward = outer ? (cross(u, n).x * Math.sign(handsX) > 0 ? -1 : 1) * turnIn : 0;
    const ang = faceTurn + inward;
    const facingN = ang !== 0 ? turn(n, u, ang) : n;
    const ww = ang !== 0 ? turn(outward, u, ang) : outward;
    const uu = flap > 0 ? flapped(u, facingN, k) : u;
    const nn = flap > 0 ? squareTo(facingN, uu) : facingN;
    const c = add(wrist, uu, hand / 2);
    const cFore = add(fore, dArm, -d.foreArm / 2);
    const ids =
      i > 0
        ? { hand: plateId(a, 'rightHand'), forearm: plateId(a, 'rightForearm'), upper: plateId(a, 'rightUpperArm') }
        : { hand: plateId(a, 'leftHand'), forearm: plateId(a, 'leftForearm'), upper: plateId(a, 'leftUpperArm') };
    out.push({
      c,
      n: nn,
      u: uu,
      w: ww,
      hl: hand / 2,
      hw,
      gap: BLOCK.thumbGap,
      heel: d.foreArm,
      tip: add(wrist, uu, hand),
      v: pushed(c, shoulder, nArm),
      id: ids.hand,
      firm,
      arm: false,
      edgeFrom: BLOCK.edgeFrom,
    });
    // the forearm under it, from the elbow to the wrist
    out.push({
      c: cFore,
      n: nArm,
      u: dArm,
      w: outward,
      hl: d.foreArm / 2,
      hw: BLOCK.forearmWidth / 2,
      // (a ball whose line is between the forearms is met by both, as between the thumbs)
      gap: BLOCK.thumbGap + BLOCK.handWidth - BLOCK.forearmWidth,
      heel: d.upperArm,
      tip: fore,
      v: pushed(cFore, shoulder, nArm),
      id: ids.forearm,
      firm,
      arm: true,
      edgeFrom: BLOCK.edgeFrom,
    });
    // the upper arm, from the shoulder to the elbow: pressed, it is what is over the tape (the
    // forearms are 0.3-0.5 m above it), so a ball skimming the tape into the block meets it, or both
    // (and the head between them), as it meets a real block sealed on the net. It runs out from the
    // elbow, under the hand, to the shoulder joint, as wide as the body's shoulders
    const along = add(elbow, shoulder, -1);
    const len = Math.hypot(along.x, along.y, along.z);
    const ua = { x: along.x / len, y: along.y / len, z: along.z / len };
    // (square to it, facing the hitter as the forearm does; across it, out)
    const dn = nArm.x * ua.x + nArm.y * ua.y + nArm.z * ua.z;
    const n0 = add(nArm, ua, -dn);
    const nl = Math.hypot(n0.x, n0.y, n0.z);
    const nu = { x: n0.x / nl, y: n0.y / nl, z: n0.z / nl };
    const w0 = cross(ua, nu);
    const wu = w0.x * outward.x + w0.z * outward.z >= 0 ? w0 : { x: -w0.x, y: -w0.y, z: -w0.z };
    out.push({
      c: add(shoulder, along, 1 / 2),
      n: nu,
      u: ua,
      w: wu,
      hl: len / 2,
      hw: BLOCK.upperArmWidth / 2,
      gap: 0,
      // (past the shoulder is the body: a ball's line there is on it, not past an edge)
      heel: d.upperArm,
      tip: elbow,
      v: pushed(add(shoulder, along, 1 / 2), shoulder, nArm),
      id: ids.upper,
      firm,
      arm: true,
      part: 'upper',
      edgeFrom: BLOCK.edgeFrom,
    });
  }
  // between the upper arms, the head (and the neck under it), facing the net: a ball that comes
  // between the arms meets it, as a real block's face does (any part of the body may block). It runs
  // from the base of the neck to the top of the skull, as the body's proportions have them: the
  // neck's base over the shoulder line, and the top of the head the body's height over its feet
  const neck = d.chestLen - d.clavY;
  const crown = d.H - (d.hipY + d.spineY + d.spineLen + d.clavY);
  out.push({
    c: leantAt(add(S, UP, (neck + crown) / 2)),
    n: h,
    u: leant(UP),
    w: leant(side),
    hl: (crown - neck) / 2,
    hw: BLOCK.head.width / 2,
    gap: 0,
    heel: 0,
    tip: leantAt(add(S, UP, crown)),
    v,
    id: plateId(a, 'head'),
    firm,
    arm: true,
    part: 'head',
    edgeFrom: BLOCK.edgeFrom,
  });
  return { plates: out, press, push: push.at, flap };
}

/**
 * How the hand gives where the ball met it (`BLOCK`): the arm's mass behind the heel, the fingers'
 * at the tips and at the little finger's edge (the thumbs are braced against each other), as firm
 * as the hand is; a forearm has the arm behind it all along. A ball that only nicks the hand (its
 * line passes outside it) has that much less of the hand behind the touch. And the ball's restitution against it:
 * less the harder it comes in, less still off the fingers.
 */
export function handGive(hit: HandHit, hand: BlockHand, impact: number): { mass: number; rest: number } {
  const ball = lerp(BLOCK.ballRest[0], BLOCK.ballRest[1], invLerp(BLOCK.ballRestSpeed[0], BLOCK.ballRestSpeed[1], impact));
  // a ball whose line passes outside the hand only nicks it with its side: the less of it on the
  // hand, the less of the hand behind the touch (none for a line a ball's radius outside)
  const thin = hit.depth < 0 ? clamp01(1 + hit.depth / (BALL.radius + BLOCK.thickness / 2)) : 1;
  if (hand.arm) return { mass: BLOCK.massArm * hand.firm * thin, rest: ball * BLOCK.restArm };
  const tips = smoothstep(BLOCK.fingers, 1, hit.along);
  const edge = smoothstep(hand.edgeFrom, 1, hit.across);
  const fingers = Math.max(tips, edge);
  const mass = lerp(BLOCK.massPalm, BLOCK.massTip, tips) * lerp(1, BLOCK.edge, edge) * hand.firm * thin;
  return { mass, rest: ball * lerp(BLOCK.restPalm, BLOCK.restTip, fingers) };
}
