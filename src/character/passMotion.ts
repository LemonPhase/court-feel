import * as THREE from 'three';
import { BALL, CHARACTER } from '../config';
import { approach, clamp, clamp01, damp, hash01, lerp, smooth01, smoothstep, spread2, through } from '../core/mathx';
import { type DigFall, highDig, type HighDig } from '../game/digForm';
import type { RigDims } from '../game/proportions';
import { fallFeet, fallPose, fallTime, type HighForm, newFallPose, solveHigh } from './digMotion';
import { fingerFeet, riseThrough, solveFingers, underIt } from './fingerMotion';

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
const D = CHARACTER.dig;
const N = CHARACTER.fingers;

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
const _n = newPassPose();
const _under = new THREE.Vector3();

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

/** how far the hips are to a side for a ball `off` m out to it: all of the way on from there with the body behind it (`body`, 0..1) */
function slide(off: number, body: number): number {
  const O = P.outside;
  return off <= O.reach ? off * O.slide : Math.min(O.most, O.reach * O.slide + (off - O.reach) * lerp(O.after, 1, body));
}

/**
 * the body that puts a platform facing `face` under a ball at `ball`; `upright`: how much of the lean it takes,
 * `hand`: the fist's (1 the right, -1 the left); `hard`: it comes too hard to get the body behind it
 */
export function solvePass(ball: V, face: V, d: RigDims, out: PassPose, upright = 1, hand = 0, run = 0, hard = 0): PassPose {
  const H = d.H;
  const O = P.outside;
  const h = ball.y / H;
  const side = ball.x < 0 ? -1 : 1;
  const off = Math.abs(ball.x);
  const [low, waist, chest] = P.heights;
  const [t0, t1, t2] = P.trunk;
  out.lean = h < waist ? lerp(t0, t1, smoothstep(low, waist, h)) : lerp(t1, t2, smoothstep(waist, chest, h));
  // (down at the shins the shoulders have to go lower than a sit takes them: the back flattens, the hips go to the knees)
  const dig = smoothstep(P.low.height[0], P.low.height[1], h);
  out.lean += P.low.lean * dig;
  out.lean *= upright;
  // hips to the ball, shoulders away from it: over it only down at the shins
  // (a hard one is lunged at, unless it is that low, and on the run the hips stay nearer the legs)
  const body = 1 - hard * (1 - dig);
  const legs = 1 - O.run * run;
  out.lat = side * slide(off, body) * legs;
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
  // (to one at the waist beside him the arms go down and out from tall shoulders: he does not squat to have them level)
  const deepest = lerp(P.drops[1] + P.low.drop * dig * (1 - O.run * run), O.tall, outside * smoothstep(waist - 0.06, waist + 0.06, h)) * H;
  for (let i = 0; i < 4; i++) {
    // the arms across the face, as nearly from the shoulders to the ball as that allows
    _q.copy(ball).addScaledVector(face, -armUnderBall(H)).sub(shoulder);
    _d.copy(_q).addScaledVector(face, -_q.dot(face));
    if (_d.lengthSq() < 1e-6) _d.set(0, -1, 0.5);
    _d.normalize();
    // so the shoulders go here: as near as the legs and the hips can take them
    const y = ball.y - face.y * armUnderBall(H) - _d.y * (reach - grip);
    const z = ball.z - face.z * armUnderBall(H) - _d.z * (reach - grip);
    out.drop = clamp(up - y, P.drops[0] * H, deepest);
    out.fwd = clamp(z - ahead, P.hips[0] * H, P.hips[1] * H);
    shoulder.y = up - out.drop;
    shoulder.z = ahead + out.fwd;
  }
  // (the shoulders with the platform, the far one down; over one at the shins they go down with the trunk)
  platformAcross(_d, face, _c);
  const slant = Math.atan2(_c.y, Math.hypot(_c.x, _c.z));
  out.roll = clamp(lerp(out.tip, slant, O.tilt * (1 - dig)), -O.tiltMax, O.tiltMax);
  // further out than two arms reach from there: he goes after it, the hips on over the near foot and then the trunk over the
  // near thigh, as little as does it (the shoulders come down with it). In a lunge the trunk goes first, the hips stay inside the foot
  const far = _q.copy(ball).addScaledVector(face, -armUnderBall(H));
  const short = (over: number) => {
    const [t, r] = [(out.tip + out.roll) / 2 - side * over, out.roll - side * over];
    shoulder.x = out.lat - Math.sin(t) * d.spineLen - Math.sin(r) * upper;
    const y = shoulder.y - (1 - Math.cos(t)) * Math.cos(bend) * d.spineLen - (1 - Math.cos(r)) * Math.cos(out.lean) * upper;
    const flat = Math.sqrt(Math.max(0, (reach - grip) ** 2 - (far.y - y) ** 2 - (far.z - shoulder.z) ** 2));
    return side * (far.x - shoulder.x) - flat;
  };
  const go = O.far.hips * H * legs;
  out.lat += side * clamp(short(0), 0, go * body);
  let tip = 0;
  if (short(0) > 0) {
    let most = O.far.tip;
    for (let i = 0; i < 8; i++) {
      const mid = (tip + most) / 2;
      if (short(mid) > 0) tip = mid;
      else most = mid;
    }
  }
  out.lat += side * clamp(short(tip), 0, go * O.far.lunge * (1 - body));
  const over = side * tip;
  out.tip -= over;
  out.roll -= over;
  // (the fist lies a little behind the hand round it: that shoulder goes back as much, and both arms are straight)
  out.yaw = -clamp(
    O.turn * Math.atan2(ball.x - out.lat - over * (d.spineLen + upper), Math.max(0.2, ball.z - shoulder.z)),
    -O.turnMax,
    O.turnMax,
  );
  out.yaw -= (hand * P.clasp.ahead * H) / (2 * d.shoulderX);
  return out;
}

/** a knock: nothing at the touch, all of it at `at` s, dying away after */
export function knock(t: number, at: number): number {
  return t <= 0 ? 0 : (t / at) * Math.exp(1 - t / at);
}

/** where a foot stands in a pass: out to its side and ahead (m), its toes turned out and its heel up (rad), and whether it is dragged there */
export interface PassFoot {
  lat: number;
  fwd: number;
  toes: number;
  heel: number;
  drag: boolean;
}

export interface PassInput {
  dt: number;
  tr: number;
  d: RigDims;
  /** the pass under way, or the one just over (null: none, or the body is not on its feet) */
  act: { t0: number; resolved: boolean; contactT: number; fall?: DigFall | null; high?: HighDig | null } | null;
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
  /** you are off: a direction is pressed, whether or not the legs have got going */
  leaving: boolean;
  /** where the feet are now, left and right */
  stood: readonly [V, V];
  /** how far the body's spot has come since the touch (m) */
  moved: V;
  /** how fast the ball will be when it gets here (m/s; 0: none is on its way) */
  speed: number;
  /** the ball is seen coming: where it will be met (or was), and how long until then (s). Not seen: where one would be */
  seen: boolean;
  ball: V;
  tBall: number;
  /** it is a hard one over the platform (`CONTACT.highDig`): seen to be, or it was */
  over: boolean;
  /** it is taken with the hands, in front of the forehead (`CHARACTER.fingers`) */
  hands?: boolean;
  /** 0..1: how far down in their stance they will be when it gets here (`Athlete.down`) */
  down: number;
  /** a hard ball that is this AI defender's: the arms are on their way before the press */
  early: boolean;
  /** the ball's velocity as it comes, and as it goes: where it is meant to until it has */
  vin: V;
  vout: V;
}

export class PassMotion {
  /** a pass has the body, and how much of it (0..1) */
  on = false;
  w = 0;
  /** 0..1: the ball is a slow one, to be sent; or a hard one, to be let in (neither: a float) */
  slow = 0;
  hard = 0;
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
  /** 0..1 after it: the hands up in front of the chest, and the arms hanging, at ease */
  up = 0;
  ease = 0;
  /** the arms off the line they meet the ball on: down (rad), up towards level (0..1), and how much shorter */
  turn = 0;
  rise = 0;
  short = 0;
  /** the hit's own part of the body, on top of the pose: the trunk back (rad), turned and tipped (rad, positive: to the left), the hips back and down (m) */
  readonly hit = { lean: 0, yaw: 0, tip: 0, back: 0, sink: 0 };
  /** the feet are the pass's, and how long a step of theirs takes (s) */
  stance = false;
  stepTime: number = P.base.hop;
  /** stepping out to a wide ball on the right (1) or the left (-1): that foot goes first */
  outTo: -1 | 0 | 1 = 0;
  /** both feet may go at once: the hop out into the base */
  hop = false;
  readonly feet: [PassFoot, PassFoot] = [
    { lat: 0, fwd: 0, toes: 0, heel: 0, drag: false },
    { lat: 0, fwd: 0, toes: 0, heel: 0, drag: false },
  ];
  /** a hard ball over the platform: how much of it each other way of meeting it has (digMotion.ts) */
  readonly high: HighForm = { wing: 0, hands: 0, side: 1 };
  /** 0..1: how much of the body is behind the hands, not under a platform (fingerMotion.ts) */
  finger = 0;
  /** where the hands meet it, as the body goes after it: the platform's own (`ball`) is a good way under it */
  private readonly above = new THREE.Vector3();
  /** and where the feet stand for that (m ahead) */
  private feetAt = 0;
  /** the way out of a hard dig: how much of the body it has (0..1), and that body */
  fallW = 0;
  readonly fall = newFallPose();
  down: DigFall | null = null;
  /** how far out to a side the foot is that he reached with (m; 0: not that kind of fall) */
  over = 0;

  private act: PassInput['act'] = null;
  /** this pass has seen its ball coming */
  private saw = false;
  /** 0..1: how far out the arms are with no press: what is left of a platform nobody met a ball with, or on their way to a hard ball before it */
  private off = 0;
  /** ...and how far out they were at the press */
  private pre = 0;
  /** waiting, and going under a ball that is nearly there; how far into that the body is (0..1) */
  private read = false;
  private set = 0;
  /** 0..1: how far a body that walks off has left the pass */
  private gone = 0;
  private forming = 0.1;
  /** 0..1: a hard low ball, let through between the feet */
  private cushion = 0;
  /** the push on the arms (N s), and its share of a hard spike's */
  private push = new THREE.Vector3();
  private size = 0;
  /** the push's leverage about the hips, and how far to a side they were, as the ball was met */
  private lever = 0;
  private wentTo = 0;
  private hold = 0;
  private vary = { drop: 0, lean: 0, hold: 0 };
  /** this player's own habits (`CHARACTER.pass.habits`), the same every time */
  private own: { foot: number; long: number; crouch: number; wait: number; other: boolean } | null = null;
  /** the way it came */
  readonly vin = new THREE.Vector3();
  /** 0..1: how far a body on its way down has been called off */
  private left = 0;
  /** the legs have stopped since the touch: one who dug it on the run is not on the way off yet */
  private stopped = false;
  /** the foot behind as the run of one who dug it on the run ends: left -1, right 1 (0: he stood, on the feet he always stands on) */
  private trail: -1 | 0 | 1 = 0;
  /** 0..1: from a low lunge on the run the near hand goes straight on down to the floor (`CHARACTER.dig.floorHand.soon`) */
  handDown = 0;
  private ran = false;

  /** a number that is one thing for a slow ball, another for a float and another for a hard one (`CHARACTER.pass.kinds`) */
  by(k: readonly [number, number, number]): number {
    return lerp(lerp(k[1], k[0], this.slow), k[2], this.hard);
  }

  update(o: PassInput): void {
    const { tr, d } = o;
    const H = d.H;
    this.first = false;
    this.which(o);
    const h = P.habits;
    this.own ??= {
      foot: h.foot * spread2(o.id, 0, 4),
      long: h.long * hash01(o.id, 0, 5) ** 2,
      crouch: h.crouch * hash01(o.id, 0, 6) ** 2,
      wait: h.wait * H * spread2(o.id, 0, 7),
      other: hash01(o.id, 0, 8) < h.other,
    };
    // (a serve seen coming in high may still drop: nobody stands up for it until it is nearly there)
    if (o.seen && this.slow < 1 && !o.hands)
      o.ball.y = lerp(
        Math.min(o.ball.y, P.heights[0] * H),
        o.ball.y,
        // (a hard one is on a line: it is read sooner)
        Math.max(this.slow, 1 - smoothstep(lerp(P.stay[0], D.stay[0], this.hard), lerp(P.stay[1], D.stay[1], this.hard), o.tBall)),
      );
    // (a platform under one that goes to the hands is only on its way out, or a guess: it does not go up there with them)
    const under = o.hands && !o.act?.resolved ? _under.copy(o.ball).setY(Math.min(o.ball.y, P.heights[0] * H)) : o.ball;
    const act = o.act;
    if (act !== this.act) {
      // (called off with the platform still out: the arms come in again, they do not vanish)
      this.pre = act ? this.off : 0;
      this.off = act ? 0 : this.form * (1 - this.letGo);
      this.act = act;
      if (act) this.start(o);
    }
    if (!act || !act.resolved) this.kind(o);
    const early = o.early && !act && !o.hands ? P.early.most * smooth01(1 - o.tBall / P.early.from) : 0;
    this.off = o.feet ? Math.max(early, this.off - o.dt / P.arms.letGo) : 0;
    this.on = !!act || this.off > 0;
    if (act) {
      if (act.resolved && act.contactT > 0) {
        if (!this.touched) this.touch(o);
        this.ts = tr - act.contactT;
        this.ball.lerp(this.met, damp(P.follow, o.dt));
      } else if (o.seen || !this.saw) {
        // the ball as it comes: a float still moves, so the body goes after it, not to it at once.
        // (Once past the platform's middle it is no longer coming: the arms wait where they were for it)
        this.ball.lerp(under, damp(P.follow, o.dt));
        this.met.copy(this.ball);
        this.vin.copy(o.vin);
        passFace(o.vin, o.vout, this.face);
        this.saw ||= o.seen;
      }
      this.under(o);
      this.shape(o);
      this.goDown(o);
    } else {
      this.fallW = this.handDown = 0;
      this.down = null;
      this.form = this.off;
      this.letGo = this.parted = this.turn = this.rise = this.short = this.up = this.ease = 0;
      this.hit.lean = this.hit.yaw = this.hit.tip = this.hit.back = this.hit.sink = 0;
    }
    // the body goes first: waiting low, it settles under the ball, and pushes off to a wide one, before
    // the arms move. (Nobody drops faster than they fall: `settle` is the time all of it takes)
    this.read = !act && o.seen && (o.wait > 0.5 || o.early) && o.tBall < this.by(P.reads);
    if (this.read) {
      this.ball.lerp(under, this.set > 0 ? damp(P.follow, o.dt) : 1);
      this.met.copy(this.ball);
      this.vin.copy(o.vin);
      passFace(o.vin, o.vout, this.face);
      this.under(o);
    }
    this.set = o.feet && !(this.touched && !act) ? approach(this.set, act || this.read ? 1 : 0, o.dt / this.pace(o)) : 0;
    if (!act) {
      this.touched = false;
      // (on the run to an easy one he runs; a hard one he goes down to in his stride)
      this.w = smooth01(this.set) * (o.early ? 1 : 1 - o.run);
    }
    this.stand(o, H);
  }

  /** how long all of the way down to the ball takes (s): no longer than there is, for a body that can hurry only so much */
  private pace(o: PassInput): number {
    const settle = this.by(P.settle);
    if (this.touched || !(this.act || this.read) || this.set >= 1) return settle;
    // (one on the run is on the way there already: he does not leap to it as well)
    return clamp((o.tBall - P.lag) / (1 - this.set), Math.min(lerp(P.hurry, P.hurryRun, o.run), settle), settle);
  }

  /** which of the three techniques this ball asks for: known as soon as it is on its way, and the body goes over to it */
  private kind(o: PassInput): void {
    const k = damp(P.kinds.rate, o.dt);
    const known = o.speed > 0;
    this.slow = lerp(this.slow, known ? 1 - smoothstep(P.kinds.slow[0], P.kinds.slow[1], o.speed) : 0, k);
    this.hard = lerp(this.hard, known ? smoothstep(P.kinds.hard[0], P.kinds.hard[1], o.speed) : 0, k);
  }

  /**
   * How a hard ball over the platform is met (digForm.ts): off the hands or off one bent arm, the one the play has. The arms
   * go over to it in `change` s once it is seen to be one, or are on their way there from the start
   */
  private which(o: PassInput): void {
    // (over to the hands and back as the ball is seen to come higher or lower than it looked)
    const none = this.finger <= 0;
    if (o.act || this.set > 0 || o.hands) this.finger = approach(this.finger, o.hands ? 1 : 0, this.set > 0 ? o.dt / N.change : 1);
    else if (!this.on) this.finger = 0;
    // (out of sight for a frame or two before the touch, it is still where it was)
    if (o.hands && (o.seen || o.act?.resolved || (o.act && none))) this.above.lerp(o.ball, none ? 1 : damp(P.follow, o.dt));
    // (the moment it is there and not yet played, it is still the ball it was)
    if (this.act && this.saw && !o.seen && !o.over) return;
    const H = o.d.H;
    const at = o.ball;
    // (once it is played it is played, from the touch on: the body is knocked away from there, and they are getting up)
    const now = this.act?.high ?? highDig(at.x / H, at.y / H, o.down);
    const way = o.over && (!o.seen || o.tBall < D.stay[1]) ? now : null;
    const step = this.set > 0 || this.touched ? o.dt / D.change : 1;
    const { high } = this;
    if (way === 'wing' && high.wing <= 0) high.side = at.x < 0 ? -1 : 1;
    high.wing = approach(high.wing, way === 'wing' ? 1 : 0, step);
    high.hands = approach(high.hands, way === 'hands' ? 1 : 0, step);
  }

  private start(o: PassInput): void {
    const act = o.act!;
    this.touched = false;
    this.saw = false;
    this.ts = 0;
    if (this.set <= 0) this.ball.copy(o.ball);
    this.met.copy(this.ball);
    this.vin.copy(o.vin);
    // the platform is out by the time the ball is there: hurriedly if it is nearly on it. (Arms that go up to
    // one have twice as far to go, and take all the time there is)
    this.forming = clamp((o.seen ? o.tBall : 1) * (o.over ? D.forming : 0.7), P.form[0], lerp(P.form[1], P.formEasy, this.slow));
    const V = P.vary;
    const ms = Math.round(act.t0 * 1000);
    this.vary.drop = V.drop * spread2(o.id, ms, 1);
    this.vary.lean = V.lean * spread2(o.id, ms, 2);
    this.vary.hold = 1 + V.hold * spread2(o.id, ms, 3);
  }

  /** how much lower than the form this player waits (m): for an easy ball everyone just stands */
  get waitsLow(): number {
    return this.own ? this.own.wait * (1 - this.slow) : 0;
  }

  /** the ball is on the arms: what it does to the body is settled here */
  private touch(o: PassInput): void {
    this.touched = this.first = true;
    this.gone = this.left = 0;
    this.stopped = false;
    this.met.copy(o.ball);
    const speed = this.vin.length();
    const h = this.met.y / o.d.H;
    const off = Math.abs(this.met.x);
    this.push.subVectors(this.vin, o.vout).multiplyScalar(BALL.mass);
    this.size = Math.min(1.2, this.push.length() / P.hit.full);
    const C = P.cushion;
    this.cushion =
      smoothstep(C.speed[0], C.speed[1], speed) *
      (1 - smoothstep(C.height[0], C.height[1], h)) *
      (1 - smoothstep(C.side * 0.5, C.side, off)) *
      (1 - o.run);
    // out in front of the chest or to a side, the arms stay on the line; low, they come back in sooner
    const A = P.arms;
    const out = Math.max(smoothstep(P.heights[0], P.heights[1], h), smoothstep(P.outside.reach, P.outside.full, off), this.slow);
    const hold = lerp(A.low, this.by(A.hold), out) + this.own!.long * (1 - this.slow);
    this.hold = lerp(hold * this.vary.hold, C.at * 1.4, this.cushion);
    // (a reflex over the platform is over sooner)
    if (o.over) this.hold = lerp(D.hold, D.wing.hold, this.high.wing);
    const S = D.floorHand.soon;
    this.ran = o.act?.fall?.way === 'side' && o.run > 0.5 && h < S.height;
    if (this.ran) this.hold = S.from;
  }

  /** the legs and the trunk under the ball, on their way through the touch and out of it */
  private under(o: PassInput): void {
    const { d } = o;
    const H = d.H;
    const p = this.pose;
    solvePass(this.ball, this.face, d, p, o.eyes ? P.eyes : 1, o.hand, o.run, this.hard);
    if (this.high.wing + this.high.hands > 0) solveHigh(this.ball, d, this.high, o.eyes, p);
    const w = this.finger;
    const n = _n;
    if (w > 0) {
      solveFingers(this.above, o.vout, d, o.eyes, o.run, n);
      n.drop += this.vary.drop * H;
      n.lean += this.vary.lean;
      if (!this.touched) this.feetAt = underIt(n, this.above, d);
      // (one on the way down to a knee does not start up first: up is from there)
      const t = this.clock(o);
      riseThrough(n, this.above, d, this.down?.hands && this.down.way === 'front' ? Math.max(Math.min(t, 0), t - N.kneels) : t);
    }
    p.lean += this.vary.lean;
    const S = P.send;
    const F = P.finish;
    const C = P.cushion;
    const low = Math.max(this.by(F.stay), this.cushion * C.until * 0.75);
    const t = this.clock(o);
    const after = Math.max(0, t - low);
    const at = Math.min(t, 0) + after;
    const by = this.by(F.up);
    const go = this.slow;
    const [least, most] = [P.drops[0] * H, P.drops[1] * H];
    const met = Math.max(p.drop, least);
    const deep = Math.min(met + S.dip * H * this.slow, Math.max(met, most));
    p.drop = through(at, -S.from, deep, met, by, (this.by(F.drop) + this.own!.crouch * (1 - this.slow)) * H, go);
    // (his own depth on top: at the bottom of the squat, too, no two sit at the same height)
    p.drop += this.vary.drop * H;
    p.lean = through(at, -S.from, p.lean + 0.05 * this.slow, p.lean, by, this.by(F.lean) + this.own!.crouch * 2 * (1 - this.slow), go);
    if (w > 0) {
      p.drop = lerp(p.drop, n.drop, w);
      p.lean = lerp(p.lean, n.lean, w);
      for (const k of ['lat', 'fwd', 'tip', 'roll', 'yaw'] as const) p[k] = lerp(p[k], n[k], w);
    }
    if (!this.touched) return;
    // up over the feet, and square again
    const u = smooth01(after / by);
    p.fwd = lerp(p.fwd, lerp(this.by(F.fwd), N.on, w) * H, u);
    p.lat = lerp(p.lat, ((1 - o.run) * (o.stood[0].x + o.stood[1].x)) / 2, u);
    p.tip *= 1 - u;
    p.roll *= 1 - u;
    // (nor back behind the feet he came to a stop on: there is nothing under him there)
    if (w > 0) p.fwd = Math.max(p.fwd, lerp(p.fwd, Math.min(o.stood[0].z, o.stood[1].z) - N.base.sits * H, w * (1 - this.fallW)));
    // (the chest opens after the ball he has sent; your own, seen from inside, stays with your eyes)
    const open = o.eyes ? 0 : -clamp(F.turn * Math.atan2(o.vout.x, o.vout.z), -F.turnMax, F.turnMax);
    p.yaw = lerp(p.yaw, open, u);
    // (no taller than the legs reach the floor, with the feet still wide apart: in a fall they are the fall's, `fallFeet`)
    const leg = (d.thigh + d.shin) * 0.985;
    for (let i = 0; i < 2; i++) {
      const f = o.stood[i];
      const out = (1 - o.run) * (1 - this.fallW) * Math.hypot(f.x - p.lat - (i === 0 ? -1 : 1) * d.hipJointX, f.z - p.fwd);
      p.drop = Math.max(p.drop, d.hipJointY - d.ankleY - Math.sqrt(Math.max(0, leg * leg - out * out)));
    }
  }

  /** the time from the touch (s): before it, how long the ball still has */
  private clock(o: PassInput): number {
    if (this.touched) return this.ts;
    return this.act && this.saw && !o.seen ? 0 : -Math.min(o.tBall, 1);
  }

  private shape(o: PassInput): void {
    const H = o.d.H;
    const act = this.act!;
    const p = this.pose;
    const t = this.clock(o);
    // (a platform the ball beat is still on its way: the arms are thrown at it, the body comes after)
    const formed = lerp(this.pre, 1, smooth01((o.tr - act.t0) / this.forming));
    this.form = this.touched ? Math.max(formed, P.late + (1 - P.late) * smooth01(t / P.form[0])) : formed;
    this.form *= 1 - smooth01(this.finger);
    const hit = this.hit;
    this.short = this.letGo = this.parted = this.up = this.ease = 0;
    hit.lean = hit.yaw = hit.tip = hit.back = hit.sink = 0;
    this.w = smooth01(this.set);
    // ---- sent: the arms hang, and come up under the ball with the legs (level is as high as they go)
    const S = P.send;
    const swing = this.slow * through(t, -S.swing, S.hang, 0, S.level, -S.hang * 1.5, 1);
    this.turn = Math.max(swing, 0);
    this.rise = (S.rise * Math.max(-swing, 0)) / (S.hang * 1.5);
    if (!this.touched) return;
    const ts = this.ts;
    // (a body that has to go on goes out of it as the legs take over, not all at once)
    this.gone = lerp(this.gone, o.run * smoothstep(P.stick[0], P.stick[1], ts), damp(P.leave, o.dt));
    const still = 1 - this.gone;
    // ---- the hit
    const K = P.hit;
    const k = Math.pow(this.size, K.power) * lerp(1, N.soft, this.finger);
    this.turn += K.arms.size * k * knock(ts, K.arms.at);
    this.short = K.elbows.size * k * knock(ts, K.elbows.at);
    // (the push's leverage about the hips, where the ball was met: back over them, or down in front of them)
    if (this.first) this.lever = (this.met.y - (o.d.hipY - p.drop)) * -this.push.z + (this.met.z - p.fwd) * this.push.y;
    hit.lean = clamp(K.trunk.size * this.lever, -K.trunk.most, K.trunk.most) * knock(ts, K.trunk.at) * still * lerp(1, N.soft, this.finger);
    hit.back = K.hips.size * k * clamp01(-this.push.z / (this.push.length() || 1)) * knock(ts, K.hips.at) * still;
    hit.sink = K.sink.size * H * k * knock(ts, K.sink.at) * still;
    hit.yaw =
      -Math.sign(this.met.x) * smoothstep(0, P.outside.full, Math.abs(this.met.x)) * K.twist.size * k * knock(ts, K.twist.at) * still;
    // (on one arm beside the chest it pushes that shoulder back, and the trunk back and away over the far leg)
    const W = D.wing;
    const thrown = this.high.wing * this.high.side * k * knock(ts, W.at) * still;
    hit.yaw -= W.twist * thrown;
    hit.lean += W.back * Math.abs(thrown);
    hit.tip = o.eyes ? 0 : W.away * thrown;
    // ---- let through: the arms on down between the feet, the trunk after them
    const C = P.cushion;
    const down = this.cushion * still * smooth01(ts / C.at) * (1 - smooth01((ts - C.at * 1.3) / (C.until - C.at * 1.3)));
    this.turn += C.arms * down;
    hit.lean -= C.trunk * down;
    hit.sink += C.drop * H * down;
    // ---- and out of it: up, watching, the arms letting go. Walking off, the arms finish all the same
    const [o0, o1] = [this.by(P.finish.over), this.by(P.finish.out)];
    this.w *= (1 - smooth01((ts - o0) / (o1 - o0))) * still;
    const A = P.arms;
    // (a hold over before that leaves no time for it: then it takes as long as the letting go, never no time at all)
    this.turn += this.slow * S.down * smooth01((ts - S.lower) / (Math.max(this.hold, S.lower) + A.letGo - S.lower));
    this.letGo = smooth01((ts - this.hold) / A.letGo);
    this.parted = smooth01((ts - this.hold + A.part) / (A.letGo * 0.5));
    const fall = Math.max(A.up, this.hold + A.letGo);
    const rest = 1 - smooth01((ts - o0) / (o1 - o0));
    this.ease = Math.max(this.slow, smooth01((ts - fall) / A.fall)) * rest * still;
    this.up = (1 - this.slow) * rest * still;
  }

  /** out of a hard dig: whether the body goes down after it, and how (`PLAYER.digFall` says which) */
  private goDown(o: PassInput): void {
    const f = (this.down = this.touched ? this.falls(o) : null);
    this.handDown = 0;
    if (!f) {
      this.fallW = 0;
      return;
    }
    // (somewhere to go: up and off, from wherever the body has got to)
    this.stopped ||= o.run < D.go;
    const off = this.left > 0 || o.leaving || (this.stopped && o.run > D.go);
    this.left = approach(this.left, off ? 1 : 0, o.dt / D.scramble);
    const stays = 1 - smooth01(this.left);
    this.fallW = fallPose(f, this.ts, this.fall) * stays;
    const S = D.floorHand.soon;
    if (this.ran) this.handDown = smoothstep(S.from, S.by, this.ts) * (1 - smoothstep(S.until, S.until + 0.2, this.ts)) * stays;
  }

  /** the fall this dig ends in, as it is drawn: seen from inside, never to the floor (the lens rides on the head) */
  private falls(o: PassInput): DigFall | null {
    const f = o.act?.fall;
    // (one who stays up is in no fall: held as if on his knee he sat there, on nothing, with his hips behind his feet)
    if (!f || (f.hands && f.amount <= 0)) return null;
    return o.eyes && f.amount > D.eyes ? { ...f, amount: D.eyes } : f;
  }

  /** where the feet are: the base, a step out under a wide ball, and in again */
  private stand(o: PassInput, H: number): void {
    const act = this.act;
    const waiting = o.wait > 0.5;
    const down = this.down;
    this.over = 0;
    // (as long as the legs still run, which one that is changes)
    if (this.touched && o.run * (1 - this.fallW) >= 0.5) this.trail = o.stood[0].z < o.stood[1].z ? -1 : 1;
    this.stance = waiting || (!!act && (!this.touched || this.ts < Math.max(this.by(P.finish.out), down ? fallTime(down) : 0)));
    if (!this.stance) return;
    const B = P.base;
    // (behind a ball for the open hands, or caught standing with one arm, he is up, one foot ahead: there is nothing to get low and wide for)
    const over = act || this.read ? this.high.hands + this.high.wing : 0;
    const w = act || this.read ? this.finger : 0;
    const wide = (lerp(lerp(this.by(B.foot), D.base.foot, over), N.base.foot, w) + this.own!.foot) * H;
    const long = lerp(lerp(this.by(B.ahead), D.base.ahead, over), N.base.ahead, w) * H;
    let hind: 0 | 1 = 0;
    const off = act || this.read ? Math.abs(this.ball.x) : 0;
    const side = this.ball.x < 0 ? -1 : 1;
    // the step out is taken as the ball is seen to go there: not before, it may still move
    const stepping = off > P.outside.reach && (this.touched || ((this.read || this.saw) && (!o.seen || o.tBall < P.step.before)));
    this.outTo = stepping && !this.touched ? side : 0;
    // (both feet at once into the base, waiting or pulling up on the ball; one at a time from there)
    this.hop = !this.touched && !stepping;
    const gather = stepping ? P.step.back : this.by(P.gather);
    this.stepTime = this.hop ? B.hop : this.touched && this.ts > gather ? P.step.home : P.step.time;
    if (!this.touched || this.first) this.wentTo = side * this.pose.lat;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const f = this.feet[i];
      const back = this.trail ? s === this.trail : (s === o.hand) !== this.own!.other;
      if (back) hind = i as 0 | 1;
      f.lat = s * wide;
      f.fwd = (back ? -1 : 1) * long + this.feetAt * w;
      f.toes = lerp(lerp(this.by(B.toes), D.base.toes, over), N.base.toes, w);
      f.heel = 0;
      f.drag = false;
      const near = s === side;
      if (stepping) {
        if (near) {
          // (one at the shins is played inside the knee, the foot out level with it; a higher one over the thigh)
          const low = smoothstep(P.low.height[0], P.low.height[1], this.ball.y / H);
          f.lat = s * Math.max(wide, off - lerp(lerp(P.step.short, P.step.low, low), D.base.short, Math.max(over, w)));
          f.fwd = Math.min(f.fwd, Math.max(this.ball.z - P.step.behind[0], -P.step.behind[1]));
          // (under one bent arm the hips have gone forward with it)
          f.fwd += this.high.wing * D.wing.fwd[1] * H;
          f.toes = lerp(P.step.toes, D.base.toes, Math.max(over, w));
        } else {
          // the far leg runs out straight; further than it is long, the foot is dragged along on its toes
          f.lat = s * Math.min(wide, 0.37 * H - this.wentTo);
          f.heel = 0.35 * smoothstep(0.1, 0.4, this.wentTo);
        }
      }
      if (!act || !this.touched) continue;
      // the weight goes on over the front foot after an easy ball: the other's heel comes up
      if (back)
        f.heel = Math.max(f.heel, P.finish.heel * this.slow * smoothstep(0.1, 0.34, this.ts) * (1 - smoothstep(0.7, 0.95, this.ts)));
      if (this.ts > gather + (near ? 0 : P.step.home) && !(down && this.ts < fallTime(down))) {
        // in again, the near one first
        f.lat = s * 0.13 * H;
        f.toes = 0;
        f.heel = 0;
      }
    }
    if (w > 0 && (!this.touched || this.ts <= gather)) fingerFeet(this.above, o.d, w, hind, this.clock(o), o.run, this.feet);
    if (down && this.ts < fallTime(down)) {
      // (the feet stay where they are on the floor: the body goes on over them)
      for (const f of this.feet) {
        if (down.way !== 'front') f.lat -= o.moved.x;
        if (down.way === 'back') f.fwd -= o.moved.z;
      }
      // (caught standing: with a foot still in the air, the other does not wait for it to come down to step back)
      this.hop = this.high.wing > 0 && down.way === 'back' && this.ts <= D.feet.second;
      this.stepTime = fallFeet(down, this.ts, o.d, this.fall, this.fallW, this.pose, this.feet, o.moved);
      if (down.way === 'side') this.over = this.feet[down.side > 0 ? 1 : 0].lat;
    }
  }
}
