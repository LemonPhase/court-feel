import * as THREE from 'three';
import { BALL, CHARACTER } from '../config';
import { approach, clamp, clamp01, damp, lerp, smooth01, smoothstep } from '../core/mathx';
import type { RigDims } from '../game/proportions';
import { spread2 } from './setMotion';

/**
 * A forearm pass on the feet, as the body shows it (`CHARACTER.pass`, issue #193). Only what is drawn:
 * the animator (athleteView.ts) says where the ball will be met and how it comes, and asks where the
 * hips, the trunk, the feet and the arms are.
 *
 * There is no pose to play. A platform is a mirror, so the way the ball comes and the way it has to go
 * give the way it faces. The arms lie across that, straight, with the ball just above the wrists, so
 * the shoulders have only one place to be, and the legs, the hips and the trunk put them there. Every
 * ball gets its own body: how low, how far forward, how far over to a side, a step or none.
 *
 * Then the ball hits it. What it loses in the touch is what the arms take: they are knocked back, the
 * trunk after them and the hips last, each a little later. The push goes in where the ball was, so one
 * met high rocks the trunk back and one low in front folds it over.
 *
 * Everything here is in the body's own frame, from the spot it stands on: x to its right, y up, z ahead.
 */

type V = THREE.Vector3;
const P = CHARACTER.pass;

/** how the trunk and the legs put the shoulders where a platform needs them (m and rad) */
export interface PassPose {
  /** the hips: down from standing, to the right, ahead */
  drop: number;
  lat: number;
  fwd: number;
  /** the trunk forward (positive), tipped at the waist and the shoulders tilted (positive: to the left, the right side up) */
  lean: number;
  tip: number;
  roll: number;
  /** the chest turned (positive: to the left) */
  yaw: number;
}

export const newPassPose = (): PassPose => ({ drop: 0, lat: 0, fwd: 0, lean: 0, tip: 0, roll: 0, yaw: 0 });

const _q = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Vector3();
const _w = new THREE.Vector3();

/** which way a platform faces to send a ball that comes at `vin` off at `vout` (into `out`, a unit vector) */
export function passFace(vin: V, vout: V, out: V): V {
  out.subVectors(vout, vin);
  if (out.lengthSq() < 1e-6) out.set(0, 1, 1);
  // (always a little ahead: nobody's forearms face behind them)
  out.z = Math.max(out.z, 0.2 * Math.hypot(out.x, out.y));
  const flat = Math.hypot(out.x, out.z);
  const rise = clamp(Math.atan2(out.y, flat), P.face[0], P.face[1]);
  const k = Math.cos(rise) / flat;
  return out.set(out.x * k, Math.sin(rise), out.z * k);
}

/** from the ball's middle down to the plane of the two forearms it lies between (m) */
export const armUnderBall = (H: number): number => Math.sqrt((BALL.radius + CHARACTER.forearmRadius * H) ** 2 - (P.between * H) ** 2);

/** the reach of two arms together, from between the shoulders to the clasped wrists (m); `half`: half the shoulders' width */
export function platformReach(d: RigDims, half = d.shoulderX): number {
  const arm = (d.upperArm + d.foreArm) * P.straight;
  const wide = half - (P.clasp.gap * d.H) / 2;
  return Math.sqrt(Math.max(0.01, arm * arm - wide * wide));
}

/** the across of a platform that runs along `dir` and faces `face`: to the right */
export function platformAcross(dir: V, face: V, out: V): V {
  out.crossVectors(dir, face);
  if (out.x < 0) out.negate();
  return out.normalize();
}

/** how far the hips are to a side for a ball `off` m out to it */
function slide(off: number): number {
  const O = P.outside;
  return off <= O.reach ? off * O.slide : Math.min(O.most, O.reach * O.slide + off - O.reach);
}

/**
 * the body that puts a platform facing `face` under a ball at `ball`; `upright`: how much of the lean it takes,
 * `hand`: the fist's (1 the right, -1 the left)
 */
export function solvePass(ball: V, face: V, d: RigDims, out: PassPose, upright = 1, hand = 0): PassPose {
  const H = d.H;
  const O = P.outside;
  const h = ball.y / H;
  const side = ball.x < 0 ? -1 : 1;
  const off = Math.abs(ball.x);
  const [low, waist, chest] = P.heights;
  const [t0, t1, t2] = P.trunk;
  out.lean = h < waist ? lerp(t0, t1, smoothstep(low, waist, h)) : lerp(t1, t2, smoothstep(waist, chest, h));
  out.lean *= upright;
  // hips to the ball, shoulders away from it: over it only down at the shins
  out.lat = side * slide(off);
  const outside = smoothstep(O.from, O.full, off);
  out.tip = side * outside * lerp(-O.over, O.away, smoothstep(O.shin[0], O.shin[1], h));
  // the shoulders above the hips and ahead of them, for this lean
  const hinge = out.lean * P.hinge;
  const bend = hinge + (out.lean - hinge) * CHARACTER.trunkLean.spine;
  const upper = d.clavY + 0.003 * H;
  const up = d.hipY + d.spineY * Math.cos(hinge) + d.spineLen * Math.cos(bend) + upper * Math.cos(out.lean);
  const ahead = d.spineY * Math.sin(hinge) + d.spineLen * Math.sin(bend) + upper * Math.sin(out.lean);
  const shoulder = _w.set(out.lat - Math.sin(out.tip) * (d.spineLen + upper), up - P.drops[0] * H, ahead);
  const reach = platformReach(d);
  const grip = CHARACTER.platformContact * d.foreArm;
  for (let i = 0; i < 4; i++) {
    // the arms across the face, as nearly from the shoulders to the ball as that allows
    _q.copy(ball).addScaledVector(face, -armUnderBall(H)).sub(shoulder);
    _d.copy(_q).addScaledVector(face, -_q.dot(face));
    if (_d.lengthSq() < 1e-6) _d.set(0, -1, 0.5);
    _d.normalize();
    // so the shoulders go here: as near as the legs and the hips can take them
    const y = ball.y - face.y * armUnderBall(H) - _d.y * (reach - grip);
    const z = ball.z - face.z * armUnderBall(H) - _d.z * (reach - grip);
    out.drop = clamp(up - y, P.drops[0] * H, P.drops[1] * H);
    out.fwd = clamp(z - ahead, P.hips[0] * H, P.hips[1] * H);
    shoulder.y = up - out.drop;
    shoulder.z = ahead + out.fwd;
  }
  platformAcross(_d, face, _c);
  const slant = Math.atan2(_c.y, Math.hypot(_c.x, _c.z));
  out.roll = clamp(lerp(out.tip, slant, O.tilt), -O.tiltMax, O.tiltMax);
  // (the fist lies a little behind the hand round it: that shoulder goes back as much, and both arms are straight)
  out.yaw = -clamp(O.turn * Math.atan2(ball.x - out.lat, Math.max(0.2, ball.z - shoulder.z)), -O.turnMax, O.turnMax);
  out.yaw -= (hand * P.clasp.ahead * H) / (2 * d.shoulderX);
  return out;
}

/** a knock: nothing at the touch, all of it at `at` s, dying away after */
export function knock(t: number, at: number): number {
  return t <= 0 ? 0 : (t / at) * Math.exp(1 - t / at);
}

/** where a foot stands in a pass: out to its side and ahead (m), its toes turned out and its heel up (rad) */
export interface PassFoot {
  lat: number;
  fwd: number;
  toes: number;
  heel: number;
}

export interface PassInput {
  dt: number;
  tr: number;
  d: RigDims;
  /** the pass under way, or the one just over (null: none, or the body is not on its feet) */
  act: { t0: number; resolved: boolean; contactT: number } | null;
  /** the body is on its feet: not in the air, nor diving */
  feet: boolean;
  id: number;
  hand: number;
  /** seen from inside: your own body in first person */
  eyes: boolean;
  /** 0..1: waiting low behind a ball that is coming */
  wait: number;
  /** 0..1: how far the legs are running */
  run: number;
  /** the ball is seen coming: where it will be met (or was), and how long until then (s). Not seen: where one would be */
  seen: boolean;
  ball: V;
  tBall: number;
  /** the ball's velocity as it comes, and as it goes: where it is meant to until it has */
  vin: V;
  vout: V;
}

export class PassMotion {
  /** a pass has the body, and how much of it (0..1) */
  on = false;
  w = 0;
  /** how the body stands under the ball, and which way the platform faces */
  readonly pose = newPassPose();
  readonly face = new THREE.Vector3(0, 0.6, 0.8);
  readonly ball = new THREE.Vector3();
  /** where the arms have the ball: `ball` itself until the touch, then the very spot (the body goes there more slowly) */
  readonly met = new THREE.Vector3();
  /** the ball has been met: how long ago (s) */
  touched = false;
  ts = 0;
  /** the first frame that knows of the touch */
  first = false;
  /** 0..1 the platform out under the ball, the arms let go of it, and the hands parted */
  form = 0;
  letGo = 0;
  parted = 0;
  /** the arms after the touch: turned down off the line they met the ball on (rad, negative: up), and how much shorter */
  turn = 0;
  short = 0;
  /** the hit's own part of the body, on top of the pose: the trunk back (rad), turned (rad), the hips back and down (m) */
  readonly hit = { lean: 0, yaw: 0, back: 0, sink: 0 };
  /** the feet are the pass's, and how long a step of theirs takes (s) */
  stance = false;
  stepTime: number = P.base.hop;
  /** both feet may go at once: the hop out into the base */
  hop = false;
  readonly feet: [PassFoot, PassFoot] = [
    { lat: 0, fwd: 0, toes: 0, heel: 0 },
    { lat: 0, fwd: 0, toes: 0, heel: 0 },
  ];

  private act: PassInput['act'] = null;
  /** this pass has seen its ball coming */
  private saw = false;
  /** 0..1: what is left of a platform nobody met a ball with */
  private off = 0;
  /** waiting, and going under a ball that is nearly there; how far into that the body is (0..1) */
  private read = false;
  private set = 0;
  /** 0..1: how far a body that runs straight off the touch has left the pass */
  private gone = 0;
  private forming = 0.1;
  /** 0..1: a slow ball, lifted by the legs; a hard low one, let through between the feet */
  private slow = 0;
  private cushion = 0;
  /** the push on the arms (N s), and its share of a hard spike's */
  private push = new THREE.Vector3();
  private size = 0;
  private hold = 0;
  private vary = { drop: 0, lean: 0, hold: 0, foot: 0 };
  private vin = new THREE.Vector3();

  update(o: PassInput): void {
    const { tr, d } = o;
    const H = d.H;
    this.first = false;
    // (a serve seen coming in high may still drop: nobody stands up for it until it is nearly there)
    if (o.seen) o.ball.y = lerp(Math.min(o.ball.y, P.heights[0] * H), o.ball.y, 1 - smoothstep(P.stay[0], P.stay[1], o.tBall));
    const act = o.act;
    if (act !== this.act) {
      // (called off with the platform still out: the arms come in again, they do not vanish)
      this.off = act ? 0 : this.form * (1 - this.letGo);
      this.act = act;
      if (act) this.start(o);
    }
    this.off = o.feet ? Math.max(0, this.off - o.dt / P.letGo) : 0;
    this.on = !!act || this.off > 0;
    if (act) {
      if (act.resolved && act.contactT > 0) {
        if (!this.touched) this.touch(o);
        this.ts = tr - act.contactT;
        this.ball.lerp(this.met, damp(P.follow, o.dt));
      } else if (o.seen || !this.saw) {
        // the ball as it comes: a float still moves, so the body goes after it, not to it at once.
        // (Once past the platform's middle it is no longer coming: the arms wait where they were for it)
        this.ball.lerp(o.ball, damp(P.follow, o.dt));
        this.met.copy(this.ball);
        this.vin.copy(o.vin);
        passFace(o.vin, o.vout, this.face);
        this.slow = 1 - smoothstep(P.slow[0], P.slow[1], o.vin.length());
        this.saw ||= o.seen;
      }
      solvePass(this.ball, this.face, d, this.pose, o.eyes ? P.eyes : 1, o.hand);
      this.shape(o);
    } else {
      this.form = this.off;
      this.letGo = this.parted = this.turn = this.short = 0;
      this.hit.lean = this.hit.yaw = this.hit.back = this.hit.sink = 0;
    }
    // the body goes first: waiting low, it settles under the ball, and pushes off to a wide one, before
    // the arms move. (Nobody drops faster than they fall: `settle` is the time all of it takes)
    this.read = !act && o.seen && o.wait > 0.5 && o.tBall < P.reads;
    if (this.read) {
      this.ball.lerp(o.ball, this.set > 0 ? damp(P.follow, o.dt) : 1);
      passFace(o.vin, o.vout, this.face);
      solvePass(this.ball, this.face, d, this.pose, o.eyes ? P.eyes : 1, o.hand);
    }
    this.set = o.feet && !(this.touched && !act) ? approach(this.set, act || this.read ? 1 : 0, o.dt / P.settle) : 0;
    if (!act) {
      this.touched = false;
      this.w = smooth01(this.set) * (1 - o.run);
    }
    this.stand(o, H);
  }

  private start(o: PassInput): void {
    const act = o.act!;
    this.touched = false;
    this.saw = false;
    this.ts = 0;
    if (this.set <= 0) this.ball.copy(o.ball);
    this.met.copy(this.ball);
    this.vin.copy(o.vin);
    // the platform is out by the time the ball is there: hurriedly if it is nearly on it
    this.forming = clamp((o.seen ? o.tBall : 1) * 0.7, P.form[0], P.form[1]);
    const ms = Math.round(act.t0 * 1000);
    this.vary.drop = P.vary.drop * spread2(o.id, ms, 1);
    this.vary.lean = P.vary.lean * spread2(o.id, ms, 2);
    this.vary.hold = 1 + P.vary.hold * spread2(o.id, ms, 3);
    // (a habit: the same every time)
    this.vary.foot = P.vary.foot * spread2(o.id, 0, 4);
  }

  /** the ball is on the arms: what it does to the body is settled here */
  private touch(o: PassInput): void {
    this.touched = this.first = true;
    this.gone = 0;
    this.met.copy(o.ball);
    const speed = this.vin.length();
    const h = this.met.y / o.d.H;
    const off = Math.abs(this.met.x);
    this.push.subVectors(this.vin, o.vout).multiplyScalar(BALL.mass);
    this.size = Math.min(1.2, this.push.length() / P.hit.full);
    this.slow = 1 - smoothstep(P.slow[0], P.slow[1], speed);
    const C = P.cushion;
    this.cushion =
      smoothstep(C.speed[0], C.speed[1], speed) *
      (1 - smoothstep(C.height[0], C.height[1], h)) *
      (1 - smoothstep(C.side * 0.5, C.side, off));
    // out in front of the chest or to a side, the arms stay on the line; low, they come back in sooner
    const long = Math.max(smoothstep(P.heights[0], P.heights[1], h), smoothstep(P.outside.reach, P.outside.full, off), this.slow * 0.8);
    this.hold = lerp(lerp(P.armsHold[0], P.armsHold[1], long), C.at * 1.4, this.cushion) * this.vary.hold;
  }

  private shape(o: PassInput): void {
    const H = o.d.H;
    const act = this.act!;
    const p = this.pose;
    const t = this.touched ? this.ts : this.saw && !o.seen ? 0 : -Math.min(o.tBall, 1);
    // (a platform the ball beat is still on its way: the arms are thrown at it, the body comes after)
    const formed = smooth01((o.tr - act.t0) / this.forming);
    this.form = this.touched ? Math.max(formed, P.late + (1 - P.late) * smooth01(t / P.form[0])) : formed;
    p.lean += this.vary.lean;
    // a slow ball: a little deeper before it, then the legs straighten through it
    const [before, span] = P.lifting;
    const at0 = smooth01(before / span);
    const legs = (1 - smooth01((t + before) / span) / at0) * P.dip * H;
    // (his own depth on top: at the bottom of the squat, too, no two sit at the same height)
    p.drop = clamp(p.drop + legs * this.slow, P.drops[0] * H, P.drops[1] * H) + this.vary.drop * H;
    const hit = this.hit;
    this.turn = this.short = 0;
    this.letGo = this.parted = 0;
    hit.lean = hit.yaw = hit.back = hit.sink = 0;
    this.w = smooth01(this.set);
    if (!this.touched) return;
    const ts = this.ts;
    // (a body that has to run on goes out of it as the legs take over, not all at once)
    this.gone = lerp(this.gone, o.run * smoothstep(P.stick[0], P.stick[1], ts), damp(P.leave, o.dt));
    const still = 1 - this.gone;
    // ---- the hit
    const K = P.hit;
    const k = Math.pow(this.size, K.power);
    this.turn += K.arms.size * k * knock(ts, K.arms.at);
    this.short = K.elbows.size * k * knock(ts, K.elbows.at);
    // (the push's leverage about the hips, where the ball was met: back over them, or down in front of them)
    const lever = (this.met.y - (o.d.hipY - p.drop)) * -this.push.z + (this.met.z - p.fwd) * this.push.y;
    hit.lean = clamp(K.trunk.size * lever, -K.trunk.most, K.trunk.most) * knock(ts, K.trunk.at) * still;
    hit.back = K.hips.size * k * clamp01(-this.push.z / (this.push.length() || 1)) * knock(ts, K.hips.at) * still;
    hit.sink = K.sink.size * H * k * knock(ts, K.sink.at) * still;
    hit.yaw =
      -Math.sign(this.met.x) * smoothstep(0, P.outside.full, Math.abs(this.met.x)) * K.twist.size * k * knock(ts, K.twist.at) * still;
    // ---- let through: the arms on down between the feet, the trunk after them
    const C = P.cushion;
    const down = this.cushion * still * smooth01(ts / C.at) * (1 - smooth01((ts - C.at * 1.3) / (C.until - C.at * 1.3)));
    this.turn += C.arms * down;
    hit.lean -= C.trunk * down;
    hit.sink += C.drop * H * down;
    // ---- lifted: the arms go up with the legs
    this.turn -= P.rise * this.slow * smooth01(ts / (P.lifting[1] - P.lifting[0]));
    // ---- and out of it: low a while, then up, the arms letting go; at once for a body that has to run
    const [l0, l1] = [lerp(P.low[0], P.lowSlow[0], this.slow), lerp(P.low[1], P.lowSlow[1], this.slow)];
    this.w *= (1 - smooth01((ts - lerp(l0, C.until * 0.8, this.cushion)) / (l1 - l0))) * still;
    this.letGo = smooth01((ts - this.hold) / P.letGo);
    this.parted = smooth01((ts - this.hold + P.part) / (P.letGo * 0.5));
  }

  /** where the feet are: the base, a step out under a wide ball, and in again */
  private stand(o: PassInput, H: number): void {
    const act = this.act;
    const waiting = o.wait > 0.5;
    this.stance = waiting || (!!act && (!this.touched || this.ts < P.tail));
    if (!this.stance) return;
    const B = P.base;
    const wide = (B.foot + this.vary.foot) * H;
    const off = act || this.read ? Math.abs(this.ball.x) : 0;
    const side = this.ball.x < 0 ? -1 : 1;
    // the step out is taken as the ball is seen to go there: not before, it may still move
    const stepping = off > P.outside.reach && (this.touched || ((this.read || this.saw) && (!o.seen || o.tBall < P.step.before)));
    // (both feet at once into the base, waiting or pulling up on the ball; one at a time from there)
    this.hop = !this.touched && !stepping;
    this.stepTime = this.hop ? B.hop : P.step.time;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const f = this.feet[i];
      f.lat = s * wide;
      f.fwd = (s === o.hand ? -B.ahead : B.ahead) * H;
      f.toes = B.toes;
      f.heel = 0;
      const near = s === side;
      if (stepping) {
        if (near) f.lat = s * Math.max(wide, off - P.step.short);
        else {
          // the far leg runs out straight; further than it is long, the foot is dragged along on its toes
          const hips = side * this.pose.lat;
          f.lat = s * Math.min(wide, 0.37 * H - hips);
          f.heel = 0.35 * smoothstep(0.1, 0.4, hips);
        }
      }
      if (act && this.touched && this.ts > P.gather + (near ? 0 : P.step.time)) {
        // in again, the near one first
        f.lat = s * 0.13 * H;
        f.toes = 0;
        f.heel = 0;
      }
    }
  }
}
