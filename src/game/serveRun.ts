import { BALL, COURT, SERVE, SIM, type ServeKind } from '../config';
import { clamp, clamp01, dirFromYaw, lerp } from '../core/mathx';
import { flyUntilY } from '../physics/solve';
import { riseTime } from './approach';
import type { Athlete } from './athlete';
import * as THREE from 'three';

/**
 * The run-up of a jump serve or a jump float: a server starts slowly under their own toss and is at their
 * quickest on the long step, one before the last. Planned with the toss, so the ball comes down where the
 * run ends (`SERVE.run`).
 */
export interface ServeRun {
  /** when the run starts, plants, leaves the floor and meets the ball (sim time) */
  go: number;
  plant: number;
  off: number;
  hit: number;
  /** the way it goes (unit, level) */
  x: number;
  z: number;
  /** how fast (m/s) the server is already going as it starts, and at the plant */
  from: number;
  top: number;
  /** the share of that kept through the plant, the braking (m/s²) that takes, and the share of it kept again as they land */
  carry: number;
  brake: number;
  land: number;
  /** how high (m) they jump */
  high: number;
}

/** a serve's run-up as this server does it (`SERVE.run`) */
export interface ServeRunStyle {
  toss: number;
  time: number;
  top: number;
  carry: number;
  land: number;
  hold: number;
  high: number;
  walk: number;
}

/** how much of its speed a run has, `u` (0..1) of the way to the plant */
const quickens = (u: number): number => Math.pow(clamp(u / SERVE.run.peak, 0, 1), SERVE.run.late);
/** ...and the ground that covers, of a run at full speed all the way */
const COVERS = SERVE.run.peak / (SERVE.run.late + 1) + 1 - SERVE.run.peak;

/** how fast (m/s) the run goes at `t` */
export function paceAt(r: Pick<ServeRun, 'go' | 'plant' | 'from' | 'top'>, t: number): number {
  return r.from + (r.top - r.from) * quickens((t - r.go) / (r.plant - r.go));
}

/** how far (m) a plant of `hold` s takes a body that comes into it at `top` m/s */
const plantDist = (top: number, { carry, hold }: ServeRunStyle): number => ((top * (1 + carry)) / 2) * hold;

/** how high (m over the standing reach) a player's toss goes, the button held `hold` s: a tap's to the highest (`SERVE.hold`), up to `SERVE.run.highest` */
export function tossHeight(S: ServeRunStyle, hold: number): number {
  const H = SERVE.hold;
  return S.toss * Math.min(SERVE.run.highest, lerp(H.low, H.high, clamp01(hold / H.full)));
}

/** the toss for a run-up, and what the run will be */
export interface ServePlan {
  toss: { toss: number; tossHigh: number };
  run: ServeRun;
}

/**
 * A toss `high` m over the standing reach and the run-up under it, for a server who stands (or walks at `from`
 * m/s) where `a` is now: as long and as quick a run as the time and the room behind the line allow. A low toss
 * leaves less time, so a slower run and a lower jump.
 */
export function planServe(a: Athlete, now: number, high: number, S: ServeRunStyle, from = 0): ServePlan {
  const { release } = SERVE;
  const { least, line, tries, meets, soonest, accel } = SERVE.run;
  const f = dirFromYaw(a.yaw, _f);
  const at = a.idealContact(_c, ZERO);
  const reach = at.y;
  const ahead = at.x * f.x + at.z * f.z;
  const y0 = a.height * release.up;
  const vy = Math.sqrt(2 * BALL.gravity * (a.standReach + high - y0));
  const room = Math.max(least, Math.abs(a.pos.z) - COURT.halfLength - SERVE.foot - line) / Math.max(0.5, Math.abs(f.z));
  let top = Math.min(a.stats.approachSpeed, S.top * a.stats.approachSpeed);
  let run: ServeRun | null = null;
  // (how fast the toss goes forward: as far as the body does by the hit, the air holding it back)
  let fwd = 1;
  for (let i = 0; i < tries; i++) {
    const H = a.jumpHeightFor(top, S.hold) * S.high;
    const y = reach + H * meets;
    const hit = now + flyUntilY({ x: 0, y: y0, z: 0 }, { x: fwd, y: vy, z: 0 }, ZERO, y, _c);
    const went = _c.x;
    const off = hit - riseTime(H);
    const plant = Math.max(now + soonest.plant, off - S.hold);
    const go = Math.max(now + soonest.go, plant - S.time);
    run = { go, plant, off, hit, x: f.x, z: f.z, from, top, carry: S.carry, brake: (top * (1 - S.carry)) / S.hold, land: S.land, high: H };
    const ground = from * (go - now) + (plant - go) * (from + (top - from) * COVERS) + plantDist(top, S);
    fwd *= (ground + top * S.carry * riseTime(H) + ahead - release.ahead) / went;
    // (no quicker than the legs can get there, and no further than the line)
    const most = Math.min(S.top * a.stats.approachSpeed, from + accel * (plant - go));
    const fits = ground > room ? top * Math.sqrt(room / ground) : most;
    top = Math.min(most, fits);
  }
  const r = run!;
  return { toss: { toss: (fwd * 2 * vy) / BALL.gravity, tossHigh: high }, run: r };
}

/** where a server of this serve stands, m behind the line, for their whole run-up to end just behind it */
export function serveRoom(a: Athlete, S: ServeRunStyle, from = 0): number {
  const top = S.top * a.stats.approachSpeed;
  return S.time * (from + (top - from) * COVERS) + plantDist(top, S) + SERVE.foot + SERVE.run.line + SERVE.run.spare;
}

/** where a player stands for the serve they picked, m behind the line (the drill's and a match's): `own`, they run in under the toss themselves */
export function standsBack(a: Athlete, kind: ServeKind, own: boolean): number {
  const S = own ? null : runStyle(kind);
  return S ? serveRoom(a, S) : SERVE[kind].back;
}

/** a server goes on into the court after the hit and slows to a stop (1..0, `t` s after it) */
export const walksOn = (t: number): number => clamp((SERVE.run.gone - t) / SERVE.run.slows, 0, 1);

/** what the body is told at `t`: run at the plan's pace, then plant, then go up; on through the landing after */
export function driveRun(a: Athlete, r: ServeRun, t: number): void {
  const go = (v: number) => {
    const k = v / a.stats.approachSpeed;
    a.cmd.moveX = r.x * k;
    a.cmd.moveZ = r.z * k;
    a.cmd.sprint = true;
  };
  a.cmd.moveX = a.cmd.moveZ = 0;
  a.cmd.sprint = false;
  if (a.state === 'ground' && t < r.plant) go(paceAt(r, t));
  else if (a.state === 'ground' && t < r.off) {
    a.plantCarry = r.carry;
    a.through = { brake: r.brake, land: r.land };
    a.jumpPress();
  } else if (a.state === 'load' && t >= r.off) {
    a.hopH = r.high;
    a.jumpRelease();
  } else if ((a.state === 'land' || a.state === 'ground') && t > r.hit)
    go(Math.max(SERVE.run.on * walksOn(t - r.hit), a.speed - SERVE.run.eases / SIM.hz));
}

const _f = new THREE.Vector3();
const _c = new THREE.Vector3();
const ZERO = new THREE.Vector3();

/** the run-up of each serve that has one */
export const runStyle = (kind: ServeKind): ServeRunStyle | null => (kind === 'float' ? null : SERVE.run[kind]);
