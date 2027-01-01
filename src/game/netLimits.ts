import { COURT, PLAYER } from '../config';
import { smoothstep } from '../core/mathx';

/** a player's centre stops this far (m) short of the centre line on their own court (the foot may touch it, never pass it) */
export const FEET_OFF_NET = PLAYER.feetOffNet;

/** a body's half width: how close (m) its centre comes to a post or the referee's stand */
const BODY = PLAYER.shoulder / 2;

/** where along the net a player may cross its line (m from the middle): inside it is the court, then the net or cable down to the post, then round the post */
export function crossingAt(x: number): 'court' | 'under' | 'round' {
  const ax = Math.abs(x);
  if (ax < COURT.halfWidth + PLAYER.courtFoot) return 'court';
  return ax < COURT.postX ? 'under' : 'round';
}

/**
 * How low (0..1) a body has to be bent where it is (`PLAYER.duck`): out wide, near the net's line,
 * and going under it (its team's chase on that side) or coming back from over there. Anywhere else 0.
 */
export function duckAt(a: NetBody): number {
  if (crossingAt(a.pos.x) !== 'under' || !a.canDuck) return 0;
  if (a.chaseSide !== Math.sign(a.pos.x) && a.pos.z * a.side >= 0) return 0;
  return smoothstep(PLAYER.duck.from, PLAYER.duck.full, Math.abs(a.pos.z));
}

/**
 * The body is past the net: over on the other side, anywhere (behind their end line too), or bent
 * under the net out wide. Then the net holds back neither the body as it is drawn (its head, hands,
 * knees and feet) nor the camera; only a body on its own side at the net is held back (MatusGib,
 * 2026-12-11: behind their court the drawn body and the camera were put back at our side of the net).
 */
export function pastTheNet(x: number, z: number, side: number, duck: number): boolean {
  return z * side < 0 || (duck > 0 && Math.abs(x) > COURT.halfWidth);
}

/** what the limits need of a body */
export interface NetBody {
  readonly pos: { x: number; z: number };
  readonly vel: { x: number; z: number };
  readonly prevPos: { x: number; z: number };
  readonly side: 1 | -1;
  /** the side (along x) its team may chase the ball under the net, or 0 (`Simulation.chase`) */
  readonly chaseSide: 1 | -1 | 0;
  /** running on the floor (or sliding along it): only a body down there goes under the net */
  readonly canDuck: boolean;
  /**
   * a point is being played (its serve is struck): only then may a body cross to the other side.
   * Before the serve and between points their side is closed (MatusGib, 2026-12-11: a player who
   * went round the post before the point was put back across the net, the camera left behind)
   */
  readonly pointOn: boolean;
  /**
   * the side along x the referee's stand is on: +1 as the hall is built, -1 once a match has changed
   * ends an odd number of times (the hall is turned, not the teams: `setEnds` in src/world/arena.ts; `Simulation.refSide`)
   */
  readonly refSide: 1 | -1;
}

/**
 * Where a player may go about the net (FIVB 2025-2028, 1.3.3, 11.2; casebook 3.13.1, 3.18). In the
 * court the feet stop `FEET_OFF_NET` short of the centre line. Out wide, once a point is on, a player
 * crosses its line round the post (or the referee's stand), and under the net or its cable only while
 * their team chases a ball there (10.1.2), on that side; never before the serve or between points;
 * and back home any time. Over on the other side the
 * whole foot stays off the other team's court. The posts and the referee's stand are solid.
 */
export function keepToNet(a: NetBody): void {
  const p = a.pos;
  const v = a.vel;
  const s = a.side;
  const zs = p.z * s;
  if (zs < FEET_OFF_NET) {
    const at = crossingAt(p.x);
    const pass = a.pointOn && (at === 'round' || (at === 'under' && a.canDuck && a.chaseSide === Math.sign(p.x)));
    // (from their side a body stays there, or comes home: never trapped)
    if (!pass && (a.prevPos.z * s >= 0 || zs >= 0)) {
      p.z = s * FEET_OFF_NET;
      if (v.z * s < 0) v.z = 0;
    }
  }
  keepOffTheirCourt(a);
  keepOffPosts(a);
}

/** on the other team's side, the whole foot stays outside their court: out by the way the body came in */
function keepOffTheirCourt(a: NetBody): void {
  const p = a.pos;
  const v = a.vel;
  if (p.z * a.side >= 0) return;
  const hx = COURT.halfWidth + PLAYER.courtFoot;
  const hz = COURT.halfLength + PLAYER.courtFoot;
  const ix = hx - Math.abs(p.x);
  const iz = hz - Math.abs(p.z);
  if (ix <= 0 || iz <= 0) return;
  const cameX = Math.abs(a.prevPos.x) >= hx;
  const cameZ = Math.abs(a.prevPos.z) >= hz;
  if (cameX || (!cameZ && ix <= iz)) {
    const sx = Math.sign(p.x) || 1;
    p.x = sx * hx;
    if (v.x * sx < 0) v.x = 0;
  } else {
    const sz = Math.sign(p.z) || -a.side;
    p.z = sz * hz;
    if (v.z * sz < 0) v.z = 0;
  }
}

/** the padded posts and the referee's stand: a body goes round them */
function keepOffPosts(a: NetBody): void {
  const p = a.pos;
  const v = a.vel;
  const r = COURT.padRadius + BODY;
  for (const sx of [-1, 1]) {
    const dx = p.x - sx * COURT.postX;
    // (further off than that along the net alone: nowhere near it)
    if (Math.abs(dx) > r) continue;
    const d = Math.hypot(dx, p.z);
    if (d >= r) continue;
    // (dead centre: out the way it came from)
    const nx = d > 0 ? dx / d : Math.sign(a.prevPos.x - sx * COURT.postX) || sx;
    const nz = d > 0 ? p.z / d : 0;
    p.x = sx * COURT.postX + nx * r;
    p.z = nz * r;
    const into = v.x * nx + v.z * nz;
    if (into < 0) {
      v.x -= into * nx;
      v.z -= into * nz;
    }
  }
  // the stand, by the post on the `refSide` side (`rx`: along x, counted from the middle towards it)
  const R = COURT.refStand;
  const rs = a.refSide;
  const rx = p.x * rs;
  const x0 = COURT.postX + R.at - R.front - BODY;
  const x1 = COURT.postX + R.at + R.back + BODY;
  const hz = R.halfDepth + BODY;
  if (rx <= x0 || rx >= x1 || Math.abs(p.z) >= hz) return;
  // out by the nearest face (a body meets it at a walk or a run: a step is a few cm)
  const toX0 = rx - x0;
  const toX1 = x1 - rx;
  const toZ = hz - Math.abs(p.z);
  if (toZ <= toX0 && toZ <= toX1) {
    const sz = Math.sign(p.z) || Math.sign(a.prevPos.z) || a.side;
    p.z = sz * hz;
    if (v.z * sz < 0) v.z = 0;
  } else if (toX0 <= toX1) {
    p.x = rs * x0;
    if (v.x * rs > 0) v.x = 0;
  } else {
    p.x = rs * x1;
    if (v.x * rs < 0) v.x = 0;
  }
}
