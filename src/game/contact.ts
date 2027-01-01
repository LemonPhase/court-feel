import * as THREE from 'three';
import { ASSIST, BALL, BLOCK, CONTACT, COURT, PLAYER, SERVE, SET_LEVELS, SIM, TIMING, type ServeKind, type SetLevel } from '../config';
import { clamp, clamp01, dirFromYaw, lerp, rightFromYaw, smooth01, spread2, wrapAngle, yawFromDir } from '../core/mathx';
import { BOARD_H, BOARD_X, BOARD_Z, copyBall, floatBreaking, makeBall, R, stepBall, type CollisionEvent, type V3 } from '../physics/ball';
import { bounceOffHand, meetHand, touchAt, type HandHit } from '../physics/handContact';
import { flyUntilY, netClearance, solveApex, solveFixedTime, solveFlat, solveSpeedToFloor } from '../physics/solve';
import { Athlete, FEET_OFF_NET, type Action, type Grade, type PassForm } from './athlete';
import type { BallEntity, Touch, TouchKind } from './ballEntity';
import { blockFacing, blockPose, handGive, handPlates, handsHalfSpan, sideLean, type BlockHand, type HandsContext } from './blockHands';
import { inJoustReach, joustRelease, pushStrength, pushTiming, swipes, winChance, type Joust } from './joust';
import { crossingAt } from './netLimits';
import { diveSpeedAfter } from './dive';
import { handSpot, type Lunge } from './pancake';
import { DEFAULT_PICK, type SetPick } from './setterCalls';
import {
  blendInto,
  ballDifficulty,
  bounceShare,
  firstTouchDifficulty,
  passHeight,
  passSpin,
  passSpread,
  platformBounce,
  platformFace,
  spinKick,
  type FirstTouchRead,
  type PassSpread,
} from './firstTouch';
import { atArms, comesAt, digFall, fromHands, handsFall, highDig, type HighDig } from './digForm';
import { offNet, passZone } from './passZone';
import { oneHandBall, oneHandKind } from './oneHand';
import { highMiss, setPressure, setSpread } from './setFlight';
import { dimsFor } from './proportions';
import { softDepth, softLaunch, softTime, type HandsUp, type SoftShot } from './softShot';
import { HANDS_FWD, HANDS_UP, planSetJump, TAPE_TOUCH, type SetJumpPlan, type SetTouchKind } from './setJump';
import {
  gradeRelease,
  setMiss,
  setNote,
  setPips,
  setQuality,
  setShape,
  setTouch,
  setWindow,
  type SetPips,
  type SetWindow,
} from './setTiming';

/** a moment too short to matter (s): two times this close are the same step */
const EPS = 1e-6;
/** touches that send the ball to the other team */
const SENT_OVER: ReadonlySet<TouchKind> = new Set<TouchKind>(['serve', 'spike', 'tip']);

export interface ContactEvent {
  athlete: Athlete;
  kind: TouchKind;
  grade: Grade | null;
  note: string;
  /** outgoing ball speed (m/s) */
  speed: number;
  point: THREE.Vector3;
  /** 0..1 how good it was (drives FX intensity) */
  quality: number;
  perfect: boolean;
  tip: boolean;
  /** a soft attack (`tip`): over the block, or rolled; a ball played by both buttons: a joust */
  shot?: SoftShot | 'joust';
  /** intended target (floor) */
  target: THREE.Vector3;
  /** swing power 0..1 from the wind-up hold (spikes / serves) */
  power?: number;
  /** a serve: which one it was (the toss it was hit off) */
  serve?: ServeKind;
  /** a serve hit, or jumped at, from on or over the end line or outside the service zone (`SERVE.foot`) */
  footFault?: boolean;
  /** a pass or dig: how it was played (the platform in front, out to the side, over the platform, overhand, diving) */
  form?: PassForm;
  /** ...off the back of one hand flat on the floor (`Athlete.lunge`) */
  pancake?: boolean;
  /** a pass or dig: how fast the ball came (m/s): what the hit on the arms sounds and feels like */
  incoming?: number;
  /**
   * the referee's call on this touch (the point goes to the other team): a set held too long is a
   * lift; a block of the other team's serve is a blocking fault (FIVB 14.6.3)
   */
  fault?: 'lift' | 'serveBlock';
  /** a block: where it met the block (the palms, both hands, the fingers, the fingertips, a hand's edge, the forearms) */
  where?: string;
  /** a block: the point of the hand the ball touched (`point` is the ball's centre, as for every touch) */
  touch?: THREE.Vector3;
}

export interface IdealInfo {
  /** absolute sim time of the best contact */
  t: number;
  /** distance between ball and ideal contact point at that time */
  d: number;
  /** ball position at that time */
  ball: THREE.Vector3;
  /** athlete's ideal contact point at that time */
  point: THREE.Vector3;
}

export interface ContactHost {
  ball: BallEntity;
  simTime: number;
  env: { netTop: number };
  aimAssist(a: Athlete): number;
  /** how much this athlete's set is helped (0..1: the steps onto the spot, the reach, a jump set's drift); their aim assist when not given */
  setAssist?(a: Athlete): number;
  /** the user sets by feel (Settings: Set ring and bar off): the windows are wider (ASSIST.setByFeel) */
  setByFeel?(): boolean;
  /** user aim target on the floor for this athlete (or null for AI-provided) */
  aimTargetFor(a: Athlete, out: THREE.Vector3): THREE.Vector3;
  emitContact(ev: ContactEvent): void;
  /** random number 0..1 */
  rand(): number;
  /** where a pass from this athlete should go (ball centre, apex) */
  passTarget(a: Athlete): { x: number; y: number; z: number; apex: number };
  /** set choices for a setter (the aim picks one) */
  setOptions(a: Athlete): SetOption[];
  /** the hitter the setter picked with a key (SetOption.key), or null: the aim picks */
  setPick?(a: Athlete): SetPick | null;
  /** how many pick keys the setter has pressed so far (SetterCalls.presses): a press counts even when the pick stays */
  setPresses?(a: Athlete): number;
  /** the set difficulty (Settings: Set difficulty; default easy) */
  setLevel?(): SetLevel;
  /** can this athlete toss a serve now */
  canServe(a: Athlete): boolean;
}

export interface SetOption {
  target: V3;
  apex: number;
  hitter: Athlete | null;
  label: string;
  /** fixed flight time (a quick meeting a hitter already in the air) instead of an apex */
  time?: number;
  /** the key that picks it (1 outside, 2 middle, 3 opposite, 4 pipe, 5 the dump) */
  key?: SetPick;
  /** the setter's dump: not a set, the ball goes over the net to `target` on their floor, peaking at `apex` */
  dump?: boolean;
  /** a quick or a second-tempo set: very hard off a pass far off the net */
  fast?: boolean;
  /** the kind of set: its share of a high ball's green (CONTACT.setTouch.window; a high ball's when not given) */
  window?: number;
  /** a high ball off a pass out of system: there is nothing to hide, everyone in the gym knows where it is going */
  outOfSystem?: boolean;
  /** how much of a deep set's miss it carries, 0-1 (highMiss, deepShare): out of system all of it, however well it is timed; semi-system a share */
  far?: number;
}

/** the set coming down onto a setter's hands, then loading in them (see ContactSystem.setPreview) */
export interface SetPreview {
  /** sim time the ball reaches the hands: the catch */
  tIdeal: number;
  /** a catch within this (s) of tIdeal is clean; the touch falls off to `catchEdge` */
  catchClean: number;
  catchEdge: number;
  /** RMB pressed for this ball (one press per ball) */
  pressed: boolean;
  /** RMB still held */
  held: boolean;
  /** the ball is in the hands and the bar is filling */
  absorbing: boolean;
  /** how far (m, horizontally) the ball will come down from the hands point if the setter stays put */
  centreD: number;
  /** where the ball is caught: where it comes down through the hands' height (in the hands: where it is) */
  at: V3;
  /** the set this would be: the hitter's option your pick sends it to (null: nobody to set) */
  option: SetOption | null;
  /** it is played with one hand: a ball over the tape (oneHandBall: no load, the middle picked for you), or a dump at the top of the jump (it loads) */
  oneHand: boolean;
  /**
   * The green and good half-windows (s) the touch earns. Before the catch they are live: your
   * feet and the centring as they stand now, a clean catch assumed. Fixed at the catch.
   */
  green: number;
  good: number;
  /** the touch's parts, done or not (the catch: null until caught) */
  pips: SetPips;
  /** while it loads: the catch (bar start), the ideal push (bar top) and the windows around it */
  bar: { start: number; target: number; green: number; good: number } | null;
}

/** when and where the ball reaches a setter's hands (ContactSystem.setCatch) */
export interface SetCatch {
  /** sim time the ball comes down onto the hands */
  t: number;
  /** the ball then */
  at: V3;
  /** the feet's height (m) and vertical speed (m/s) then: 0 on the floor */
  feetY: number;
  vy: number;
  /** the set jump the body is about to take for it (still on the floor) */
  jump: SetJumpPlan | null;
  /** it is the dump's catch: the net hand at full reach, the whole ball over the tape (`dumpCatch`) */
  dump: boolean;
}

/** the user's last set, read by the hitter it went to and by the block */
export interface SetResult {
  athlete: Athlete;
  /** sim time of the push (matches ball.lastTouch.t) */
  t: number;
  grade: Grade;
  green: boolean;
  /** 0..1 (see setQuality) */
  quality: number;
  /** release timing error (s) against the top of the bar, + = late */
  err: number;
  /** the green and good half-windows it was graded in (s) */
  window: number;
  good: number;
  /** the touch's parts, done or not */
  pips: SetPips;
  /** a jump set with the dump on: their middle had to honour the setter's own attack until the push (AI.middle.dumpHold) */
  held: boolean;
}

/** on the court's side of the boards (inside the rectangle they stand on) */
function inBoards(p: V3): boolean {
  return Math.abs(p.x) < BOARD_X && Math.abs(p.z) < BOARD_Z;
}

/** two independent standard normals from two rolls of a 0..1 source (Box-Muller), into `out` */
function boxMuller(rand: () => number, out: { c: number; s: number }): void {
  const r = Math.sqrt(-2 * Math.log(Math.max(1e-9, rand())));
  const a = 2 * Math.PI * rand();
  out.c = r * Math.cos(a);
  out.s = r * Math.sin(a);
}
const BM = { c: 0, s: 0 };

/** a standard normal from a 0..1 source (one half of a Box-Muller pair) */
function gauss(rand: () => number): number {
  boxMuller(rand, BM);
  return BM.c;
}

/**
 * Standard normals drawn a Box-Muller pair at a time, both halves used. The tests' fixed dice
 * (every roll a half) give -1.18 for the first of each pair and 0 for the second.
 */
function normals(rand: () => number): () => number {
  let spare = NaN;
  return () => {
    if (!Number.isNaN(spare)) {
      const n = spare;
      spare = NaN;
      return n;
    }
    boxMuller(rand, BM);
    spare = BM.s;
    return BM.c;
  };
}

/** how much of a ball a dive controls, met `edge` of the way out on the arms (0 the middle, 1 the fingertips) */
function diveControl(edge: number): number {
  return (1 - clamp01(edge)) ** 2;
}

/**
 * How far out on a dive's arms (reach `r`) a ball met `d` m from their middle is, 0-1. A touch is
 * met as soon as the ball is `CONTACT.centred` m from the middle, so a ball met that close is in
 * the middle of the arms: 0.
 */
function diveEdge(d: number, r: number): number {
  return d <= CONTACT.centred ? 0 : clamp01(d / r);
}

/** what the grade says of a hard ball dug over the platform */
const HIGH_NOTE: Record<HighDig, string> = { wing: 'Chicken wing', side: 'Side dig', hands: 'Overhand dig' };

/** the lowest a standing passer's platform waits for a ball, above their feet (m): under it they are reaching down */
function lowPlatform(a: Athlete): number {
  return a.height * CONTACT.passHeight.hard;
}

const GRADE_RANK: Record<Grade, number> = { Perfect: 3, Good: 2, Early: 1, Late: 1, Miss: 0 };

/**
 * Timing + contact resolution for scheduled swings (spikes, serves, tips).
 * The swing begins on the input frame; its contact is scheduled at the
 * predicted best moment, clamped to what a real arm swing can stretch to, and
 * graded on how far the click was from ideal (plus jump timing and reach).
 */
/**
 * Where a blocker's hands are: over the body, or reaching sideways (`Athlete.reachX`); the body
 * leans from the hips to reach, so a stretched block is lower.
 */
export function blockHands(a: Athlete): { x: number; top: number } {
  const { hipY } = dimsFor(a.height);
  return { x: a.pos.x + a.reachX, top: a.pos.y + hipY + (a.standReach + BLOCK.reachTop - hipY) * Math.cos(sideLean(a)) };
}

/** how high (m) those hands will be `t` s from now, with nothing but this jump: on the way up or down, or about to leave the floor */
export function handsTop(a: Athlete, t: number): number {
  const top = blockHands(a).top - a.pos.y;
  if (a.state === 'air') return top + Math.max(0, a.pos.y + a.vel.y * t - (BALL.gravity * t * t) / 2);
  // (in the plant: up off the floor as soon as it is done)
  if (a.state !== 'load') return top;
  const up = t - Math.max(0, PLAYER.loadMin - a.stateT);
  return top + Math.max(0, Math.sqrt(2 * BALL.gravity * a.jumpMax) * up - (BALL.gravity * up * up) / 2) * (up > 0 ? 1 : 0);
}

export class ContactSystem {
  constructor(private host: ContactHost) {}

  private _a = new THREE.Vector3();
  private _p = new THREE.Vector3();
  private _q = new THREE.Vector3();
  private _next = new THREE.Vector3();
  private _b: V3 = { x: 0, y: 0, z: 0 };
  /** a first touch's draw from its aim, how the ball would bounce off the arms, and the spin it leaves with */
  private _spread: PassSpread = { depth: 0, side: 0, apex: 0 };
  private _bounce: V3 = { x: 0, y: 0, z: 0 };
  private _face: V3 = { x: 0, y: 0, z: 0 };
  private _w: V3 = { x: 0, y: 0, z: 0 };
  private _catch: SetCatch = { t: 0, at: { x: 0, y: 0, z: 0 }, feetY: 0, vy: 0, jump: null, dump: false };
  private _b2: V3 = { x: 0, y: 0, z: 0 };

  /** the ball in the air is `a`'s own serve toss, not yet hit */
  private ownToss(a: Athlete): boolean {
    const lt = this.host.ball.lastTouch;
    return this.serving === a && !!lt && lt.athlete === a && lt.kind === 'feed';
  }

  /** search the next `horizon` seconds for the moment the ball is closest to the athlete's ideal point */
  ideal(a: Athlete, from: number, horizon = TIMING.contactLookahead, out?: IdealInfo, other?: boolean): IdealInfo | null {
    const h = this.host;
    if (!h.ball.inPlay) return null;
    const pred = h.ball.ensurePrediction(h.env);
    const res = out ?? { t: 0, d: 1e9, ball: new THREE.Vector3(), point: new THREE.Vector3() };
    res.d = 1e9;
    const dt = pred.dt;
    // integrate the athlete's (ballistic) path incrementally alongside the samples: O(n)
    const airborne = a.state === 'air';
    let y = a.pos.y;
    let vy = a.vel.y;
    let tAth = h.simTime;
    const stepTo = (t: number) => {
      while (airborne && tAth < t - 1e-9) {
        const st = Math.min(1 / 240, t - tAth);
        vy -= Athlete.gravityAt(vy) * st;
        y = Math.max(0, y + vy * st);
        tAth += st;
      }
      tAth = Math.max(tAth, t);
    };
    // your own toss is met at its top or on its way down, never on its way up (`SERVE.tossRising`)
    const toss = this.ownToss(a);
    for (let t = from; t <= from + horizon; t += dt) {
      if (pred.landT > 0 && t > pred.landT) break;
      pred.posAt(t, this._b);
      if (toss) {
        pred.posAt(t + dt, this._b2);
        if (this._b2.y - this._b.y > SERVE.tossRising * dt) continue;
      }
      stepTo(t);
      const el = t - h.simTime;
      this._a.set(a.pos.x + a.vel.x * el, airborne ? y : a.pos.y, a.pos.z + a.vel.z * el);
      a.idealContact(this._p, this._a, other);
      const d = Math.hypot(this._b.x - this._p.x, this._b.y - this._p.y, this._b.z - this._p.z);
      if (d < res.d) {
        res.d = d;
        res.t = t;
        res.ball.set(this._b.x, this._b.y, this._b.z);
        res.point.copy(this._p);
      }
    }
    return res.d < 1e8 ? res : null;
  }

  reach(a: Athlete): number {
    return CONTACT.spikeReach + this.host.aimAssist(a) * ASSIST.reachBonus;
  }

  /** attack button down: draw the arm back; power builds while it is held */
  beginWindup(a: Athlete): Action {
    return a.startAction('windup', this.host.simTime);
  }

  /** release-to-contact swing time: a fully charged arm comes through a little faster */
  static swingLead(charge: number): number {
    return lerp(TIMING.swingNominal, TIMING.swingCharged, clamp01(charge));
  }

  /** 0..1 power a wind-up started at t0 has built by `now` (0 until it is longer than a tap) */
  static chargeFor(holdS: number): number {
    return clamp01((holdS - TIMING.tapThreshold) / (TIMING.chargeFull - TIMING.tapThreshold));
  }

  /**
   * Attack button up: the swing starts now and meets the ball at the best
   * moment it can still reach (graded on this release). A hold shorter than
   * a tap becomes a tip; longer holds hit harder up to full charge.
   */
  releaseWindup(a: Athlete, opts: { aiErr?: number; tip?: boolean; push?: boolean; shot?: SoftShot } = {}): Action | null {
    const act = a.action;
    if (!act || act.kind !== 'windup') return null;
    const hold = this.host.simTime - act.t0;
    const tip = opts.tip ?? hold < TIMING.tapThreshold;
    // the closest approach the wind-up saw for this ball (it may already be behind a late release)
    const seen = act.idealFor === this.host.ball.lastTouch && act.idealT > 0 ? act : undefined;
    return this.startSwing(a, {
      aiErr: opts.aiErr,
      charge: tip ? 0 : ContactSystem.chargeFor(hold),
      tip,
      push: opts.push,
      shot: opts.shot,
      seen,
    });
  }

  /**
   * The attack button tapped again with the tip's hand still on its way to the ball: a roll shot.
   * Two taps can't both be on time, so the better timed of them counts. The other hand has no roll shot in it: its first
   * tap is the tip, and the next ones change nothing (each of them was another try at the timing).
   */
  tapAgain(a: Athlete): boolean {
    const act = a.action;
    if (!act || act.kind !== 'swing' || act.resolved || !act.tip || act.joust || act.push || act.shot === 'roll' || this.serving === a)
      return false;
    if (act.other) return true;
    act.shot = 'roll';
    const err = this.host.simTime + ContactSystem.swingLead(0) - act.idealT;
    if (Math.abs(err) < Math.abs(act.err)) act.err = err;
    return true;
  }

  /** during a wind-up: remember the closest approach of the ball to the ideal contact point */
  private trackIdeal(a: Athlete, act: Action): void {
    const h = this.host;
    const lt = h.ball.lastTouch;
    if (act.idealFor !== lt) {
      act.idealFor = lt;
      act.idealT = act.idealOtherT = -1;
      act.idealD = 1e9;
    }
    // only where the prediction is real: in the air, or standing under your own serve toss
    if (!h.ball.inPlay || !(a.state === 'air' || (a.state === 'ground' && this.serving === a))) return;
    const ahead = 0.4;
    const info = this.ideal(a, h.simTime, ahead, this._wi);
    if (info && info.d < act.idealD) {
      act.idealD = info.d;
      act.idealT = info.t;
    }
    const other = this.ideal(a, h.simTime, ahead, this._wi, true);
    if (other && (act.idealOtherT < 0 || other.d < act.idealOtherD)) {
      act.idealOtherD = other.d;
      act.idealOtherT = other.t;
    }
  }
  private _wi: IdealInfo = { t: 0, d: 1e9, ball: new THREE.Vector3(), point: new THREE.Vector3() };

  /** begin a spike/serve swing now (the release of the wind-up) */
  startSwing(
    a: Athlete,
    opts: {
      aiErr?: number;
      charge?: number;
      tip?: boolean;
      push?: boolean;
      shot?: SoftShot;
      seen?: Pick<Action, 'idealT' | 'idealD' | 'idealOtherT' | 'idealOtherD'>;
      pace?: number;
    } = {},
  ): Action {
    const h = this.host;
    const t = h.simTime;
    const act = a.startAction('swing', t);
    act.charge = opts.charge ?? 1;
    act.pace = opts.pace;
    // (a serve tapped is a serve)
    act.tip = (opts.tip ?? false) && this.serving !== a;
    act.push = act.tip && (opts.push ?? false);
    if (act.tip) act.shot = opts.shot ?? 'tip';
    const lead = ContactSystem.swingLead(act.tip ? 0 : act.charge);
    let info = this.ideal(a, t + TIMING.swingMin * 0.5);
    // (a roll shot that was meant for its spot, an AI hitter's, is the hitting hand's)
    if (act.shot === 'tip' && info && this.onOtherSide(a, info.ball, info.t - t)) {
      act.other = true;
      info = this.ideal(a, t + TIMING.swingMin * 0.5);
    }
    let tStar = t + lead;
    if (info && info.d < CONTACT.spikeReachStretch + 0.8) tStar = info.t;
    // grade against the true best moment: on a late release it can already be behind us,
    // where the forward search would only find the edge of its window
    // (only when the forward search lands on the very start of its window: the ball is already past)
    let idealT = tStar;
    // (each hand has its own)
    const saw = opts.seen;
    const seen = saw && (act.other ? { t: saw.idealOtherT, d: saw.idealOtherD } : { t: saw.idealT, d: saw.idealD });
    const pastBest = !info || info.t <= t + TIMING.swingMin * 0.5 + 0.02;
    if (pastBest && seen && seen.t < tStar - 1e-3 && seen.t > t - 0.3 && (!info || seen.d <= info.d + 0.02)) idealT = seen.t;
    // AI hitters "release" with a skill-based error instead of reading input
    const clickT = opts.aiErr !== undefined ? idealT - lead + opts.aiErr : t;
    act.err = clickT + lead - idealT;
    act.idealT = idealT;
    // (a soft hand is up before the ball and waits for it; an arm that swings cannot)
    const most = act.tip ? TIMING.softMax : TIMING.swingMax;
    act.contactT = clamp(tStar, t + TIMING.swingMin, t + most);
    // (an AI hitter's mistimed swing still meets the ball: see CONTACT.aiSwingShift)
    if (opts.aiErr !== undefined) {
      const shift = clamp(opts.aiErr * 0.5, -CONTACT.aiSwingShift, CONTACT.aiSwingShift);
      act.contactT = clamp(tStar + shift, t + TIMING.swingMin, t + most + 0.1);
    }
    // provisional contact point for the animator (refined every step)
    h.ball.ensurePrediction(h.env).posAt(act.contactT, this._b);
    act.contactPoint.set(this._b.x, this._b.y, this._b.z);
    h.aimTargetFor(a, this._a);
    act.aim.copy(this._a).sub(act.contactPoint).normalize();
    return act;
  }

  /** is a ball at `at`, `left` s from now, past the middle of the body on the side of the hand they do not hit with (`CONTACT.soft.other`) */
  private onOtherSide(a: Athlete, at: V3, left: number): boolean {
    const r = a.hitSide(_r);
    const across = (at.x - a.pos.x - a.vel.x * left) * r.x + (at.z - a.pos.z - a.vel.z * left) * r.z;
    return across < -CONTACT.soft.other.from;
  }

  /** per fixed step: assist magnet, contact point tracking, resolution */
  step(athletes: Athlete[]): void {
    const h = this.host;
    const t = h.simTime;
    // a toss that came down unhit, or a ball somebody else has played since: nobody is serving any more
    const lt = h.ball.lastTouch;
    if (this.serving && (!h.ball.inPlay || lt?.athlete !== this.serving || lt.kind !== 'feed' || h.ball.pos.y <= R + 0.02))
      this.serving = null;
    if (this.joust) this.holdJoust(this.joust);
    for (const a of athletes) {
      if (a.isUser) this.watchOneHand(a);
      const act = a.action;
      // a block: keep this step's hands on the action, as the block has them (what is drawn)
      if (act && act.kind === 'block') {
        if (act.slam) this.stepSlam(a, act);
        this.blockPhase(a, act, t);
        const pose = blockPose(a, act, t, this.blockContext(a));
        act.hands = pose.plates.filter((p) => !p.arm);
        act.arms = pose.plates.filter((p) => p.arm);
        act.press = pose.press;
        act.pushed = pose.push;
        act.flap = pose.flap;
        continue;
      }
      if (act && act.kind === 'windup') {
        this.trackIdeal(a, act);
        continue;
      }
      if (!act || act.kind !== 'swing' || act.resolved) continue;
      if (act.joust) {
        this.stepJoust(a, act, athletes);
        continue;
      }
      // keep the animator's target on the real ball path
      const pred = h.ball.ensurePrediction(h.env);
      pred.posAt(act.contactT, this._b);
      act.contactPoint.set(this._b.x, this._b.y, this._b.z);
      h.aimTargetFor(a, this._a);
      act.aim.copy(this._a).sub(act.contactPoint).normalize();
      if (t + EPS >= act.contactT) this.resolveSwing(a, act, athletes);
    }
  }

  // ------------------------------------------------------------ jousts
  /** the ball held over the net between two players, while it is */
  joust: Joust | null = null;

  /**
   * When a joust's hands reach the ball, if the jump `a` is in takes them there: as it comes over the
   * net's top if it does, else as soon as it is in reach (away from the net, a lift).
   */
  joustAt(a: Athlete): { t: number; at: V3; onNet: boolean } | null {
    const h = this.host;
    if (!h.ball.inPlay || a.state !== 'air') return null;
    const pred = h.ball.ensurePrediction(h.env);
    const feet = { x: a.pos.x, y: a.pos.y, z: a.pos.z };
    const at = { x: 0, y: 0, z: 0 };
    let vy = a.vel.y;
    let off: { t: number; at: V3; onNet: boolean } | null = null;
    const dt = pred.dt;
    for (let t = h.simTime; feet.y > 0 || vy > 0; t += dt) {
      if (pred.landT > 0 && t > pred.landT) break;
      pred.posAt(t, at);
      // (over an antenna or outside it the ball is out, FIVB 8.4.3: nobody pushes that one)
      if (inJoustReach(a, at, feet) && Math.abs(at.x) < COURT.antennaX - R) {
        if (Math.abs(at.z) <= CONTACT.joust.net) return { t, at: { ...at }, onNet: true };
        if (at.z * a.side > 0) off ??= { t, at: { ...at }, onNet: false };
      }
      vy -= Athlete.gravityAt(vy) * dt;
      feet.x += a.vel.x * dt;
      feet.y += vy * dt;
      feet.z += a.vel.z * dt;
    }
    return off;
  }

  /** is there a ball for `a` to joust: our own set, or a slow one coming over the net's top within reach */
  canJoust(a: Athlete): boolean {
    const { ball } = this.host;
    if (a.state !== 'air' || !ball.inPlay || this.joust || this.serving === a) return false;
    // (one we have sent over, our serve or our attack, is theirs to play)
    if (ball.lastTouch?.side === a.side) return !SENT_OVER.has(ball.lastTouch.kind);
    // (a block has their tip to hit down, not to push: `startSlam`)
    if (a.action?.kind === 'block' && ball.lastTouch?.kind === 'tip') return false;
    return ball.speed() < CONTACT.joust.fast && !!this.joustAt(a)?.onNet;
  }

  /** both buttons: the hands go up to the ball and wait for it, one arm if it was drawn already or the ball is out to the side */
  startJoust(a: Athlete): Action {
    const h = this.host;
    const t = h.simTime;
    const was = a.action;
    const drawn = was?.kind === 'windup' && t - was.t0 > TIMING.tapThreshold;
    const act = a.startAction('swing', t);
    act.tip = true;
    const to = this.joustAt(a);
    const wide = !!to && Math.abs(to.at.x - a.pos.x) > CONTACT.joust.side / 2;
    act.joust = drawn || wide ? 'one' : 'two';
    act.other = act.joust === 'one' && !!to && this.onOtherSide(a, to.at, to.t - t);
    act.heldT = -1;
    act.contactT = Math.max(to?.t ?? 0, t + TIMING.joustArm);
    // (already within reach: how long ago it came down to the hands)
    if (to)
      act.idealT = to.t > t ? to.t : t - clamp((a.pos.y + a.standReach - to.at.y) / Math.max(1, -h.ball.vel.y), 0, TIMING.contactLookahead);
    this.joustHands(a, act, to);
    return act;
  }

  /** where a joust's hands go: to the ball they get to, or up in front of the body (`CONTACT.joust.open`) */
  private joustHands(a: Athlete, act: Action, to: { at: V3 } | null): void {
    act.open = !to;
    if (to) {
      act.contactPoint.set(to.at.x, to.at.y, to.at.z);
      return;
    }
    const O = CONTACT.joust.open;
    const f = dirFromYaw(a.yaw, _f);
    act.contactPoint.set(a.pos.x + f.x * O.ahead, a.pos.y + a.standReach - O.under, a.pos.z + f.z * O.ahead);
  }

  /** the hands went up for our own ball and met nothing: a miss, told once, if it is in play and no team-mate has hit it over since */
  private missJoust(a: Athlete, act: Action): void {
    const { ball } = this.host;
    const { lastTouch } = ball;
    if (act.miss || !ball.inPlay || lastTouch?.side !== a.side || lastTouch.athlete === a) return;
    if (lastTouch.kind === 'spike' || lastTouch.kind === 'tip') return;
    act.miss = true;
    act.grade = 'Miss';
    act.note = 'No ball to joust';
    this.host.emitContact({
      athlete: a,
      kind: 'spike',
      grade: 'Miss',
      note: act.note,
      speed: 0,
      point: a.idealContact(new THREE.Vector3(), a.pos),
      quality: 0,
      perfect: false,
      tip: false,
      shot: 'joust',
      target: new THREE.Vector3(),
    });
  }

  private stepJoust(a: Athlete, act: Action, athletes: readonly Athlete[]): void {
    const h = this.host;
    const t = h.simTime;
    if (this.joust?.by === a || this.joust?.rival === a) return;
    // down again, and it never came to them
    if (a.state !== 'air') {
      this.missJoust(a, act);
      a.endAction();
      return;
    }
    const to = act.miss ? null : this.joustAt(a);
    this.joustHands(a, act, to);
    if (act.miss) return;
    // (nor will it: it has dropped past the hands. Told now, as it may be on the floor before they are)
    if (!to && h.ball.vel.y < 0 && h.ball.pos.y < a.pos.y + a.standReach) this.missJoust(a, act);
    if (!to || this.joust || h.ball.speed() > CONTACT.joust.fast) return;
    if (act.idealT < 0) act.idealT = to.t;
    act.contactT = Math.max(to.t, act.t0 + TIMING.joustArm);
    if (t + EPS < act.contactT) return;
    const lt = h.ball.lastTouch;
    if (lt?.athlete === a && t - lt.t < 1) return;
    act.err = act.t0 + TIMING.joustArm - act.idealT;
    const bp = h.ball.pos;
    const J = CONTACT.joust;
    if (!to.onNet) {
      // nobody to push against: the ball goes with the hands
      act.heldT = t;
      this.joust = { ...this.carry(a, t), far: true };
      return;
    }
    const rival = athletes.find((b) => b.side !== a.side && this.onBall(b));
    if (rival) this.lock(a, act, rival);
    // (they were up for it and took the hands away: it is held, with nobody to push against)
    else if (athletes.some((b) => this.pulled(b) && this.upFor(b, a, bp.x))) {
      act.heldT = t;
      this.joust = this.carry(a, t);
    }
    // (a blocker is up for it: the hands meet on the ball as it comes down between them)
    else if (bp.y > h.env.netTop + R + J.wait && athletes.some((b) => this.upFor(b, a, bp.x))) return;
    // (nobody there: over it goes, short, unless it is theirs already)
    else if (bp.z * a.side > -R) this.poke(a, act, athletes);
  }

  /** the ball goes with one player's hands, nobody pushing back: a lift as soon as it is out of them */
  private carry(by: Athlete, t: number): Joust {
    const J = CONTACT.joust.carry;
    return { by, rival: null, t0: t, end: t + J.time, won: by.side, out: { x: 0, y: 0, z: -by.side * J.speed }, off: null };
  }

  /** a blocker who has taken the hands out of the way (hidden them: `BLOCK.shape.hide`) */
  private pulled(b: Athlete): boolean {
    return b.action?.kind === 'block' && !b.action.slam && b.blockShape === 'hide';
  }

  /** is `b` a player of the other team in the air across from a ball at `x`, to block it or to push it */
  private upFor(b: Athlete, a: Athlete, x: number): boolean {
    const up = (b.action?.kind === 'block' && !b.action.slam) || (b.action?.kind === 'swing' && !!b.action.joust);
    return b.side !== a.side && b.state === 'air' && up && Math.abs(blockHands(b).x - x) < this.blockHalfSpan(b);
  }

  /** has this player a hand on the ball at the net: a block's, a joust's, or an arm swinging at it */
  private onBall(b: Athlete): boolean {
    const bp = this.host.ball.pos;
    const act = b.action;
    if (b.state !== 'air' || !act) return false;
    if (act.kind === 'block')
      return !act.slam && !!act.hands?.some((p) => Math.hypot(p.c.x - bp.x, p.c.y - bp.y, p.c.z - bp.z) < CONTACT.joust.rival);
    return act.kind === 'swing' && !!act.joust && inJoustReach(b, bp);
  }

  /** how well timed a player's push is: yours by your buttons (hands only held up push late), an AI's by its league (`AI.joust`) */
  private pushOf(b: Athlete, act: Action): number {
    if (!b.isUser) return clamp01(b.ai.joust.timing + gauss(this.host.rand) * b.ai.joust.spread);
    if (!act.joust) return CONTACT.joust.still;
    return pushTiming(-(act.joust && act.idealT > 0 ? act.t0 + TIMING.joustArm - act.idealT : 0));
  }

  /** both have it: who will win the push, and how the ball comes out when they do */
  private lock(a: Athlete, act: Action, rival: Athlete): void {
    const h = this.host;
    const J = CONTACT.joust;
    const t = h.simTime;
    const bp = h.ball.pos;
    const theirs = rival.action!;
    const look = h.aimTargetFor(a, new THREE.Vector3());
    const dx = look.x - bp.x;
    const dz = look.z - bp.z;
    const len = Math.hypot(dx, dz) || 1;
    if (swipes(bp.x, dx, dz)) act.joust = 'swipe';
    const ours = pushStrength(a, this.pushOf(a, act), bp, act.joust === 'one' ? 1 : 2);
    const other = pushStrength(rival, this.pushOf(rival, theirs), bp, theirs.joust === 'one' ? 1 : 2);
    const won = h.rand() < winChance(ours, other) ? a.side : rival.side;
    const clear = clamp01(Math.abs(ours - other) * 2 + h.rand() * 0.5);
    const out = { x: 0, y: 0, z: 0 };
    const form = won === a.side ? act.joust! : (theirs.joust ?? 'two');
    joustRelease(won, clear, form, bp.x, won === a.side ? dx / len : 0, h.rand(), out);
    // how far off each push was (s, + late), for whoever is told of it; a blocker who only held the hands up did not push
    const off = (x: Action) => (!x.joust ? null : x.idealT > 0 ? x.t0 + TIMING.joustArm - x.idealT : 0);
    this.joust = { by: a, rival, t0: t, end: t + lerp(J.hold[0], J.hold[1], h.rand()), won, out, off: [off(act), off(theirs)] };
    for (const x of [act, theirs]) {
      x.heldT = t;
      x.won = x === act ? won === a.side : won === rival.side;
    }
  }

  /** per fixed step, the ball between the hands: it sinks with them and moves to the side it will come out on, then out */
  private holdJoust(j: Joust): void {
    const h = this.host;
    const t = h.simTime;
    const { ball } = h;
    const J = CONTACT.joust;
    const still = { x: 0, y: 0, z: 0 };
    // (the whistle went, or the ball was taken away)
    if (!ball.inPlay) {
      this.joust = null;
      return;
    }
    // the hands across from it are gone: whoever still has it is carrying it
    if (j.rival && this.pulled(j.rival) && !this.onBall(j.rival)) {
      j.rival.action!.heldT = undefined;
      this.joust = j = { ...this.carry(j.by, t), t0: j.t0 };
    }
    // (down on the floor again, there is no more push in either of them)
    const up = j.by.state === 'air' && (!j.rival || j.rival.state === 'air');
    const left = up ? j.end - t : 0;
    if (left > EPS) {
      const to = Math.sign(j.out.z) * J.through;
      ball.hit(j.rival ? { x: 0, y: -J.sink, z: (to - ball.pos.z) / left } : j.out, still, 0, t);
      return;
    }
    this.joust = null;
    if (!j.rival) this.liftJoust(j.by, !!j.far);
    else this.release(j, j.rival);
  }

  /** the push is won: the ball comes out, and the team it falls to has three hits of its own */
  private release(j: Joust, rival: Athlete): void {
    const h = this.host;
    const t = h.simTime;
    const { ball } = h;
    const to = Math.sign(j.out.z);
    // out, it is the fault of the team across from where it lands, so that team has the last touch
    const last = j.by.side === to ? rival : j.by;
    const speed = Math.hypot(j.out.x, j.out.y, j.out.z);
    ball.hit(j.out, { x: 0, y: 0, z: 0 }, 0, t);
    ball.lastTouch = { athlete: last, kind: 'block', t, side: last.side, joust: true, recycle: speed < BLOCK.stuffSpeed };
    for (const a of [j.by, rival]) {
      a.lastTouchT = t;
      // (one who is down may be on to the next touch already)
      if (!a.action || (a.action.kind !== 'block' && !a.action.joust)) continue;
      a.action.resolved = true;
      a.action.contactT = t;
      a.action.contactPoint.set(ball.pos.x, ball.pos.y, ball.pos.z);
    }
    // (told of the player in it, if there is one: the grade is theirs)
    const who = rival.isUser ? rival : j.by;
    const mine = who.action;
    const won = j.won === who.side;
    const timing = j.off?.[who === j.by ? 0 : 1] ?? null;
    const late = timing === null || timing > 0;
    const grade: Grade = won ? (speed > CONTACT.joust.strong ? 'Perfect' : 'Good') : late ? 'Late' : 'Early';
    const note = won
      ? 'Won the joust'
      : timing === null
        ? 'Lost the joust · push with both buttons'
        : late
          ? 'Lost the joust · pushed late'
          : 'Lost the joust · pushed early';
    if (mine && mine.resolved) {
      mine.grade = grade;
      mine.note = note;
    }
    h.emitContact({
      athlete: who,
      kind: 'block',
      grade,
      note,
      speed,
      point: new THREE.Vector3(ball.pos.x, ball.pos.y, ball.pos.z),
      quality: won ? CONTACT.joust.quality.won : CONTACT.joust.quality.lost,
      perfect: false,
      tip: false,
      shot: 'joust',
      target: new THREE.Vector3(ball.pos.x, 0, ball.pos.z),
    });
  }

  /** carried away from the net: a lift. The ball drops into the net out of the hands */
  private liftJoust(a: Athlete, far: boolean): void {
    const h = this.host;
    const t = h.simTime;
    const { ball } = h;
    const bp = ball.pos;
    const fall = Math.sqrt((2 * Math.max(0.1, bp.y - h.env.netTop + CONTACT.joust.carry.under)) / BALL.gravity);
    ball.hit({ x: 0, y: 0, z: -bp.z / fall }, { x: 0, y: 0, z: 0 }, 0, t);
    ball.lastTouch = { athlete: a, kind: 'tip', t, side: a.side };
    a.lastTouchT = t;
    const note = far ? 'LIFT · too far off the net to joust' : 'LIFT · nobody to push against';
    const act = a.action;
    if (act) {
      act.resolved = true;
      act.contactT = t;
      act.contactPoint.set(bp.x, bp.y, bp.z);
      act.grade = 'Miss';
      act.note = note;
    }
    h.emitContact({
      athlete: a,
      kind: 'tip',
      grade: 'Miss',
      note,
      speed: 0,
      point: new THREE.Vector3(bp.x, bp.y, bp.z),
      quality: 0,
      perfect: false,
      tip: true,
      shot: 'joust',
      target: new THREE.Vector3(bp.x, 0, 0),
      fault: 'lift',
    });
  }

  /** at the net with nobody across from it: a short push over, a tip */
  private poke(a: Athlete, act: Action, athletes: readonly Athlete[]): void {
    act.joust = undefined;
    act.shot = 'tip';
    act.heldT = undefined;
    const h = this.host;
    const t = h.simTime;
    const target = h.aimTargetFor(a, new THREE.Vector3());
    const bp = h.ball.pos;
    const at = new THREE.Vector3(bp.x, bp.y, bp.z);
    const speed = this.sendSoft(a, 'tip', target, 1, 0, athletes);
    h.ball.lastTouch = { athlete: a, kind: 'tip', t, side: a.side };
    a.lastTouchT = t;
    act.resolved = true;
    act.contactT = t;
    act.contactPoint.copy(at);
    act.grade = 'Good';
    h.emitContact({
      athlete: a,
      kind: 'tip',
      grade: 'Good',
      note: 'Pushed over',
      speed,
      point: at,
      quality: 0.2,
      perfect: false,
      tip: true,
      shot: 'tip',
      target,
      power: 0,
    });
  }

  // ------------------------------------------------------------ a tip hit down by the block
  /** a blocker in the air goes for a tip, to hit it down: whatever comes of it, that was the block (`BLOCK.slam`) */
  startSlam(a: Athlete): boolean {
    const act = a.action;
    if (act?.kind !== 'block' || act.resolved || act.slam || a.state !== 'air' || this.joust) return false;
    // (only out of a block: at the net, facing it, the hands not hidden)
    if (Math.abs(a.pos.z) > BLOCK.netMax || blockFacing(a).over < BLOCK.slam.facing || a.blockShape === 'hide') return false;
    act.slam = 'two';
    act.slamT = this.host.simTime;
    return true;
  }

  /** a ball at `at` is one the blocker's hands can hit down, their feet at `feet` */
  private inSlamReach(a: Athlete, at: V3, feet: V3): boolean {
    const S = BLOCK.slam;
    const off = (feet.z - at.z) * a.side;
    return (
      Math.abs(at.x - feet.x - a.reachX) < this.blockHalfSpan(a) + S.side &&
      at.y > this.host.env.netTop + R &&
      at.z * a.side < S.own &&
      at.y < feet.y + a.standReach + BLOCK.reachTop + S.over &&
      off < S.ahead &&
      off > -S.behind
    );
  }

  /** when and where the hands of a blocker who went for it meet the ball: a tip of theirs, and still there in time */
  private slamAt(a: Athlete, act: Action): { t: number; at: V3 } | null {
    const h = this.host;
    const S = BLOCK.slam;
    const lt = h.ball.lastTouch;
    if (!h.ball.inPlay || this.joust || lt?.kind !== 'tip' || lt.side === a.side || h.ball.speed() > S.fast) return null;
    const pred = h.ball.ensurePrediction(h.env);
    const at = { x: 0, y: 0, z: 0 };
    const feet = { x: a.pos.x, y: a.pos.y, z: a.pos.z };
    let vy = a.vel.y;
    const dt = pred.dt;
    // (the arms have to be up before the hands can come over it)
    const from = Math.max(act.slamT! + S.arm, act.t0 + TIMING.blockArmTime);
    for (let t = h.simTime; t <= act.slamT! + S.window; t += dt) {
      pred.posAt(t, at);
      if (t + EPS >= from && this.inSlamReach(a, at, feet)) return { t, at };
      vy -= Athlete.gravityAt(vy) * dt;
      feet.x += a.vel.x * dt;
      feet.y += vy * dt;
      feet.z += a.vel.z * dt;
    }
    return null;
  }

  private stepSlam(a: Athlete, act: Action): void {
    const h = this.host;
    const t = h.simTime;
    const { ball } = h;
    const S = BLOCK.slam;
    if (a.state !== 'air') {
      // (down: the hands are let go of the ball, if they still have it, and the next block is a new one)
      if (act.heldT !== undefined && !act.resolved && ball.inPlay && ball.lastTouch?.athlete === a) this.slamDown(a, act);
      act.held = false;
      act.releaseT = t;
      a.endAction();
      return;
    }
    // (nothing folds before the hands have gone through the ball, or past where it was not)
    if (t > (act.resolved && !act.miss ? act.contactT : act.slamT! + S.breaks)) a.blockShape = 'hide';
    if (act.resolved) return;
    if (act.heldT !== undefined) {
      // (it went dead, or somebody else has it)
      if (!ball.inPlay || ball.lastTouch?.athlete !== a) act.resolved = true;
      else if (t + EPS >= act.heldT + S.hold) this.slamDown(a, act);
      else ball.hit({ x: 0, y: -S.sink, z: -a.side * S.sink }, { x: 0, y: 0, z: 0 }, 0, t);
      return;
    }
    const to = this.slamAt(a, act);
    if (!to) {
      act.contactT = -1;
      if (t > act.slamT! + S.window) act.resolved = act.miss = true;
      return;
    }
    act.contactT = to.t;
    act.contactPoint.set(to.at.x, to.at.y, to.at.z);
    // (beside the hands it is the near one's)
    const wide = (to.at.x - a.pos.x - a.vel.x * (to.t - t) - a.reachX) * a.side;
    act.slam = Math.abs(wide) < this.blockHalfSpan(a) * S.wide ? 'two' : wide > 0 ? 'right' : 'left';
    if (t + EPS < to.t) return;
    act.heldT = t;
    a.lastTouchT = t;
    this.blockAttack = ball.lastTouch;
    ball.lastTouch = { athlete: a, kind: 'block', t, side: a.side };
    ball.hit({ x: 0, y: -S.sink, z: -a.side * S.sink }, { x: 0, y: 0, z: 0 }, 0, t);
  }

  /** off the hands and down, as steeply as the tape lets it */
  private slamDown(a: Athlete, act: Action): void {
    const h = this.host;
    const t = h.simTime;
    const { ball } = h;
    const S = BLOCK.slam;
    const p0 = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    // (the later in the window, the more the hands are already past it)
    const prime = act.heldT! - act.slamT! <= S.window * S.prime;
    const speed = S.speed[prime ? 1 : 0];
    const look = h.aimTargetFor(a, new THREE.Vector3());
    const target = new THREE.Vector3(p0.x + clamp(look.x - p0.x, -S.look, S.look), 0, 0);
    const out = { x: 0, y: 0, z: 0 };
    const w = { x: 0, y: 0, z: 0 };
    const land = { x: 0, y: 0, z: 0 };
    // (out from the ball when it is already over on their side: down past it, never back under the net)
    const over = Math.max(0, -p0.z * a.side);
    for (let z = S.land[0]; z <= S.land[1]; z += S.step) {
      target.z = -a.side * (over + z);
      solveSpeedToFloor(p0, target.x, target.z, speed, 0, out, w, land);
      if (p0.z * a.side <= 0) break;
      const c = netClearance(p0, out, w);
      if (c && c.y > h.env.netTop + R + S.clear) break;
    }
    ball.hit(out, w, 0, t);
    ball.lastTouch = { athlete: a, kind: 'block', t, side: a.side };
    a.lastTouchT = t;
    act.resolved = true;
    act.contactT = t;
    act.contactPoint.set(p0.x, p0.y, p0.z);
    act.grade = prime ? 'Perfect' : 'Good';
    act.note = 'Tip hit down';
    h.emitContact({
      athlete: a,
      kind: 'block',
      grade: act.grade,
      note: act.note,
      speed: Math.hypot(out.x, out.y, out.z),
      point: new THREE.Vector3(p0.x, p0.y, p0.z),
      quality: prime ? 1 : CONTACT.joust.quality.won,
      perfect: prime,
      tip: false,
      target,
    });
  }

  /** a tip or a roll shot from where the ball is: the quickest soft ball to `target` over the tape and the hands in its way. Its speed */
  private sendSoft(a: Athlete, shot: SoftShot, target: THREE.Vector3, room: number, hang: number, athletes: readonly Athlete[]): number {
    const h = this.host;
    const p0 = { x: h.ball.pos.x, y: h.ball.pos.y, z: h.ball.pos.z };
    const out = { x: 0, y: 0, z: 0 };
    const w = { x: 0, y: 0, z: 0 };
    const T = softTime(shot, p0, target.x, target.z, h.env.netTop, this.handsAgainst(a.side, athletes), room, hang);
    softLaunch(shot, p0, target.x, target.z, T, out, w);
    h.ball.hit(out, w, 0, h.simTime);
    return Math.hypot(out.x, out.y, out.z);
  }

  /** air magnet: nudge an airborne hitter towards the ball's path (assist strength) */
  magnet(a: Athlete): void {
    const h = this.host;
    const set = a.airIntent === 'set';
    const assist = set ? this.setAssist(a) : h.aimAssist(a);
    a.airNudge.set(0, 0, 0);
    if (assist <= 0 || a.state !== 'air' || !h.ball.inPlay) return;
    if (a.action && a.action.resolved) return;
    const max = ASSIST.airMagnet * assist;
    if (set) {
      // a jump set: what the drift leaves the hands short of the ball by, made up over the time left
      const c = this.setCatch(a);
      if (!c) return;
      const left = Math.max(0.08, c.t - h.simTime);
      const P = this.handsPoint(a, this._p);
      const sx = c.at.x - P.x - a.vel.x * left;
      const sz = c.at.z - P.z - a.vel.z * left;
      a.airNudge.set(clamp((2 * sx) / (left * left), -max, max), 0, clamp((2 * sz) / (left * left), -max, max));
      return;
    }
    const info = this.ideal(a, h.simTime, 0.5);
    if (!info || info.d > this.reach(a) + 0.7) return;
    const dt = Math.max(0.08, info.t - h.simTime);
    const ex = info.ball.x - info.point.x;
    const ez = info.ball.z - info.point.z;
    a.airNudge.set(clamp(ex / dt, -max, max), 0, clamp(ez / dt, -max, max));
  }

  /** the hands of the other team's block, as a hitter of `side` sees them over the net */
  handsAgainst(side: 1 | -1, athletes: readonly Athlete[]): HandsUp[] {
    const near = CONTACT.soft.blockNear;
    return athletes
      .filter((b) => b.side !== side && Math.abs(b.pos.z) < near && (b.state === 'air' || b.state === 'load' || b.action?.kind === 'block'))
      .map((b) => ({ x: blockHands(b).x, half: this.blockHalfSpan(b), top: (t: number) => handsTop(b, t) }));
  }

  private resolveSwing(a: Athlete, act: Action, athletes: readonly Athlete[]): void {
    const h = this.host;
    act.resolved = true;
    const ball = h.ball;
    const bp = ball.pos;
    a.idealContact(this._p);
    // a ball out of play (`BallEntity.dead`): the arm goes through the air (`miss`), and no contact
    // is sent on purpose, so there is no grade and no MISS: a MISS is for a ball that was there to hit
    if (ball.dead) {
      act.miss = true;
      act.contactPoint.copy(this._p);
      return;
    }
    const dc = Math.hypot(bp.x - this._p.x, bp.y - this._p.y, bp.z - this._p.z);
    const reach = act.other ? CONTACT.soft.other.reach : this.reach(a);
    const stretch = CONTACT.spikeReachStretch + h.aimAssist(a) * ASSIST.reachBonus;
    // (the other hand is no way to a ball further out than the hitting hand gets to, but for the last few centimetres)
    const far = act.other ? dc > reach && a.idealContact(this._a, a.pos, false).distanceTo(bp) > stretch : dc > stretch;
    const lastTouchedBySelf = ball.lastTouch?.athlete === a && h.simTime - ball.lastTouch.t < CONTACT.ownBallGap;
    // a toss still on its way up: the hand goes through under it
    const tossRising = this.ownToss(a) && ball.vel.y > SERVE.tossRising;
    if (!ball.active || far || lastTouchedBySelf || tossRising) {
      act.miss = true;
      act.grade = 'Miss';
      act.note = tossRising ? 'Swung early' : far ? (act.err < 0 ? 'Swung early' : 'Swung late') : '';
      act.contactPoint.copy(this._p);
      h.emitContact({
        athlete: a,
        kind: 'spike',
        grade: 'Miss',
        note: act.note,
        speed: 0,
        point: this._p.clone(),
        quality: 0,
        perfect: false,
        tip: false,
        target: new THREE.Vector3(),
      });
      return;
    }
    // a serve only if this is still the ball you tossed (nobody touched it since)
    const lt0 = ball.lastTouch;
    const serve = this.serving === a && !!lt0 && lt0.athlete === a && lt0.kind === 'feed';
    this.serving = null;
    // ---- grade
    const err = act.err;
    let grade: Grade;
    let note = '';
    // (a tip has no whip to time: the hand is up there, and the ball comes to it)
    const ae = Math.abs(err) / (act.tip && !serve ? CONTACT.soft.steady : 1);
    const late = err > 0;
    if (ae <= (late ? TIMING.spikePerfectLate : TIMING.spikePerfect)) grade = 'Perfect';
    else if (ae <= (late ? TIMING.spikeGoodLate : TIMING.spikeGood)) grade = 'Good';
    else grade = late ? 'Late' : 'Early';
    if (grade === 'Early') note = 'Swing early';
    if (grade === 'Late') note = 'Swing late';
    // jump timing: contact far below the jump peak = jumped too early/late
    if (a.state === 'air' && a.jumpH > 0.1) {
      const hf = a.pos.y / a.jumpH;
      if (hf < 0.72) {
        const early = a.vel.y < 0;
        grade = downgrade(grade, early);
        note = early ? 'Jumped early' : 'Jumped late';
      }
    }
    // stretch for the ball
    if (dc > reach) {
      grade = downgrade(grade, err < 0);
      note = note || 'Reaching';
    }
    act.grade = grade;
    act.note = note;
    act.contactPoint.set(bp.x, bp.y, bp.z);

    // the serve picked before the toss gives the ball its spin; the body gives it its height and pace
    const kind = this.serveKind;
    const inAir = a.state === 'air';
    const footFault = serve && a.isUser && serveFootFault(a);
    // ---- tap vs wind-up (a serve is always a full swing)
    const tip = !serve && act.tip;
    act.tip = tip;
    // power from the wind-up: a short hold is a controlled roll-shot speed, full charge the full swing
    const charge = tip ? 0 : act.charge;
    const power = lerp(CONTACT.chargePowerMin, 1, 1 - (1 - charge) * (1 - charge));

    // ---- target with timing-dependent error
    const target = h.aimTargetFor(a, new THREE.Vector3());
    const rank = GRADE_RANK[grade];
    const side = -a.side; // the opponent court
    const soft = CONTACT.soft;
    const spread =
      (act.other ? soft.other.spread : 0) + (rank === 3 ? 0 : tip ? (rank === 2 ? soft.spread : soft.wild) : rank === 2 ? 0.45 : 1.3);
    target.x += (h.rand() * 2 - 1) * spread;
    target.z += (h.rand() * 2 - 1) * spread * 0.6;
    // the AI never misses a serve: a mistimed one is just slower and easier, well inside the lines
    const safeServe = serve && !a.isUser;
    // contact under the ball: sails long (a jump serve keeps its line and loses its topspin below)
    if (grade === 'Early' && !serve) target.z += side * (tip ? soft.long : 2.2);
    if (grade === 'Late' && !safeServe) target.z -= side * (tip ? soft.short : 1.8); // over the top: drives down into the net
    // (an AI's tip is placed, not driven: mistimed it drops short behind the tape, never back into
    // the tipper's own court. Yours is graded like any swing: late, over the top, into the net)
    if (tip && !a.isUser) target.z = side * Math.max(CONTACT.tipOver, target.z * side);
    if (safeServe) {
      target.x = clamp(target.x, -COURT.halfWidth + CONTACT.serveSafe, COURT.halfWidth - CONTACT.serveSafe);
      target.z = side * clamp(Math.abs(target.z), 2.5, COURT.halfLength - CONTACT.serveSafe);
    }
    const pos = a.stats;
    const hf = a.state === 'air' && a.jumpH > 0 ? clamp01(a.pos.y / a.jumpH) : 0.6;
    const out = { x: 0, y: 0, z: 0 };
    const w = { x: 0, y: 0, z: 0 };
    let speed: number;
    if (act.push) {
      // a push straight at the block's hands (where the hitter aims it): soft and a little down
      const aim = a.aiAim;
      const dx = aim.x - bp.x;
      const dy = -CONTACT.pushDrop;
      const dz = aim.z - bp.z;
      const tt = Math.hypot(dx, dy, dz) / CONTACT.pushSpeed;
      out.x = dx / tt;
      out.y = dy / tt + 0.5 * BALL.gravity * tt;
      out.z = dz / tt;
      speed = Math.hypot(out.x, out.y, out.z);
      ball.hit(out, w, 0, h.simTime);
    } else if (tip) {
      // a tip or a roll shot: the quickest soft ball to its spot over the tape and the hands in its way
      speed = this.sendSoft(a, act.shot ?? 'tip', target, rank === 3 ? 1 : soft.tight, grade === 'Early' ? soft.hang : 0, athletes);
    } else if (serve && !SERVE[kind].spin) {
      // float serve: no spin, knuckles. Off a jump it is hit harder the more run-up went into the
      // jump (a hop off the spot adds height, not pace), and from higher up it flies flatter
      const run = inAir ? clamp01(a.loadApproach / (pos.approachSpeed * SERVE.floatRun)) : 0;
      speed =
        act.pace ??
        lerp(CONTACT.serveFloatSpeed, SERVE.jumpFloatSpeed, run) *
          (rank === 3 ? 1.08 : rank === 2 ? 1 : 0.88) *
          lerp(0.9, 1.05, pos.power - 0.75) *
          lerp(0.85, 1, power);
      const land = { x: 0, y: 0, z: 0 };
      const p0 = { x: bp.x, y: bp.y, z: bp.z };
      solveSpeedToFloor(p0, target.x, target.z, speed, 0, out, w, land, -0.6, 0.7);
      // floaters wobble: keep a margin over the tape (good serves skim it, bad ones may not)
      const margin = rank >= 2 || safeServe ? 0.28 : 0.12;
      for (let k = 0; k < 4; k++) {
        const c = netClearance(p0, out, w);
        if (!c || c.y > h.env.netTop + R + margin) break;
        if (safeServe && Math.abs(target.z) >= COURT.halfLength - CONTACT.serveSafe - 0.1) {
          speed *= 0.92;
        } else target.z = side * Math.min(Math.abs(target.z) + 0.8, safeServe ? COURT.halfLength - CONTACT.serveSafe : 99);
        solveSpeedToFloor(p0, target.x, target.z, speed, 0, out, w, land, -0.6, 0.7);
      }
      if (safeServe) speed = this.overTheTape(p0, target, out, w, margin);
      // how much it floats is how cleanly it was hit: no spin at all on a Perfect contact, a little
      // on a Good one, and a mishit turns the ball over so it hardly floats. Which way it breaks is
      // drawn here, once, and nobody is told
      const float = { knuckle: CONTACT.floatClean[rank] ?? 0, seed: h.rand() * 1000 };
      // the AI never misses a serve: its float is one that stays over the tape and inside the lines
      if (safeServe) this.safeFloat(p0, out, float);
      ball.hit(out, { x: 0, y: 0, z: 0 }, float.knuckle, h.simTime, float.seed);
    } else {
      // (a jump serve hit with the feet on the floor is a topspin serve with less behind it)
      // (an AI hitter that swings through a ball it is under still swings hard: it sails long at
      // pace, never as a light ball; an AI's light ball is a tip, a roll or a wipe: `AI.offSpeed`)
      const throughIt = !a.isUser && !serve && grade === 'Early';
      const base = serve
        ? CONTACT.serveJumpSpeed * (inAir ? 1 : SERVE.standingSpin)
        : rank === 3
          ? CONTACT.spikePerfect
          : rank === 2 || throughIt
            ? CONTACT.spikeGood
            : CONTACT.spikeOk;
      const gradeK = serve ? (rank === 3 ? 1.1 : rank === 2 ? 1 : 0.8) : 1;
      speed = base * gradeK * pos.power * lerp(0.88, 1.0, hf) * (dc > reach ? 0.86 : 1) * power;
      // (an AI server's serve is as hard as they meant it, power and timing counted: `AI.serve.pace`.
      // What a low or stretched contact costs above is left out: they always meet it near the top of
      // the jump, 0.97-0.98 of the way up and well inside their reach in 303 of 303 serves)
      if (serve && act.pace !== undefined) speed = act.pace * (inAir ? 1 : SERVE.standingSpin);
      // hit on the move (an AI pin hitter going inside): the body's speed along the shot is in the hand too
      if (!serve && a.swingCarry) {
        const dx = target.x - bp.x;
        const dz = target.z - bp.z;
        speed += a.swingCarry * Math.max(0, (a.vel.x * dx + a.vel.z * dz) / (Math.hypot(dx, dz) || 1));
      }
      // a serve's topspin comes from the same arm speed as its pace: a slower, mistimed swing spins it less
      const spin = serve
        ? CONTACT.serveJumpSpin * Math.min(1, speed / CONTACT.serveJumpSpeed)
        : (rank === 3 ? CONTACT.spikeSpinPerfect : rank === 2 ? CONTACT.spikeSpinGood : CONTACT.spikeSpinOk) * lerp(0.75, 1, power);
      const land = { x: 0, y: 0, z: 0 };
      const p0 = { x: bp.x, y: bp.y, z: bp.z };
      solveSpeedToFloor(p0, target.x, target.z, speed, spin, out, w, land);
      const tape = 0.12;
      if (!a.isUser) {
        // AI attackers read the net: from deep or low contacts they hit deeper / softer
        for (let k = 0; k < (serve ? CONTACT.serveEase.tries : 6); k++) {
          const c = netClearance(p0, out, w);
          if (!c || c.y > h.env.netTop + R + tape) break;
          // deeper, but never past the end line (an AI serve kept CONTACT.serveSafe inside it)
          if (Math.abs(target.z) < COURT.halfLength - 0.8)
            target.z = side * Math.min(Math.abs(target.z) + 1.0, COURT.halfLength - (safeServe ? CONTACT.serveSafe : CONTACT.deepIn));
          else speed *= serve ? CONTACT.serveEase.share : 0.85;
          // (a serve keeps its topspin: that is what brings a hard one down inside the line)
          solveSpeedToFloor(p0, target.x, target.z, speed, serve ? spin : spin * 0.8, out, w, land);
        }
      }
      if (serve && grade === 'Early' && !safeServe) {
        w.x *= CONTACT.serveEarlySpin;
        w.z *= CONTACT.serveEarlySpin;
      }
      if (safeServe) speed = this.overTheTape(p0, target, out, w, tape);
      ball.hit(out, w, 0, h.simTime);
    }
    // an attack straight off your green set
    const prev = ball.lastTouch;
    const us = this.lastSetResult;
    const green = !serve && !!us?.green && prev?.kind === 'set' && prev.t === us.t && prev.athlete === us.athlete;
    ball.lastTouch = { athlete: a, kind: serve ? 'serve' : tip ? 'tip' : 'spike', t: h.simTime, side: a.side, green };
    a.lastTouchT = h.simTime;
    // FX intensity follows timing and power; the full Perfect package needs a real wind-up
    const quality = (rank === 3 ? 1 : rank === 2 ? 0.6 : 0.3) * lerp(0.55, 1, charge);
    h.emitContact({
      athlete: a,
      kind: serve ? 'serve' : tip ? 'tip' : 'spike',
      grade,
      note,
      speed,
      point: new THREE.Vector3(bp.x, bp.y, bp.z),
      quality: tip ? 0.2 : quality,
      perfect: grade === 'Perfect' && !tip && charge >= 0.5,
      tip,
      shot: tip && !act.push ? act.shot : undefined,
      target,
      power: tip ? 0 : charge,
      serve: serve ? kind : undefined,
      footFault,
    });
  }

  /**
   * The AI never misses a serve, and a float goes its own way: draw the float again (up to
   * `CONTACT.floatSafeTries` times, then with less float each time) until the flight it will
   * really have clears the tape and comes down `CONTACT.floatSafe` m inside the lines.
   */
  private safeFloat(p0: V3, v: V3, float: { knuckle: number; seed: number }): void {
    const netTop = this.host.env.netTop;
    const zero = { x: 0, y: 0, z: 0 };
    const land = { x: 0, y: 0, z: 0 };
    for (let k = 0; float.knuckle > 0; k++) {
      const c = netClearance(p0, v, zero, float);
      flyUntilY(p0, v, zero, R, land, 4, float);
      const inside =
        Math.abs(land.x) < COURT.halfWidth - CONTACT.floatSafe &&
        Math.abs(land.z) < COURT.halfLength - CONTACT.floatSafe &&
        Math.sign(land.z) !== Math.sign(p0.z);
      if (c && c.y > netTop + R + CONTACT.floatSafe && inside) return;
      float.seed = this.host.rand() * 1000;
      if (k >= CONTACT.floatSafeTries) float.knuckle = float.knuckle > CONTACT.floatSafeMin ? float.knuckle * CONTACT.floatSafeCut : 0;
    }
  }

  /**
   * The AI never serves into the net: a serve (`out`, spin `w`) that its aim could not get over the
   * tape by `margin` m is played as a higher, slower ball to the same spot, no spin. Returns its speed.
   */
  private overTheTape(p0: V3, target: V3, out: V3, w: V3, margin: number): number {
    const netTop = this.host.env.netTop;
    const c = netClearance(p0, out, w);
    if (!c || c.y < netTop + R + margin) {
      w.x = w.y = w.z = 0;
      solveApex(p0, { x: target.x, y: R, z: target.z }, Math.max(p0.y, netTop) + CONTACT.serveSafeApex, w, out);
    }
    return Math.hypot(out.x, out.y, out.z);
  }

  // ================================================================ zone contacts

  private ballIncoming(a: Athlete): boolean {
    const h = this.host;
    const lt = h.ball.lastTouch;
    if (!h.ball.inPlay || h.ball.state.rest) return false;
    if (lt && lt.athlete === a && h.simTime - lt.t < 0.6) return false;
    // a ball behind the boards, below their top, is not played through them from the court's side
    // (nor from behind them back through to the court): the player goes over them (PLAYER.hurdle)
    const b = h.ball.pos;
    if (b.y < BOARD_H + R && inBoards(a.pos) !== inBoards(b)) return false;
    return true;
  }

  /**
   * The ball is on the floor by the end of this step: the contact system is asked before the ball
   * moves, so this is the step the ball is about to take, flown on a copy. (Turned down: the
   * prediction's `landT`. A float's prediction is a read of where it was heading, not the ball, and
   * it lands up to a few steps either side of it: a dive waited for a ball that was already down.)
   */
  private landsThisStep(): boolean {
    const h = this.host;
    const s = copyBall(h.ball.state, this._fly);
    this._flyEvents.length = 0;
    stepBall(s, 1 / SIM.hz, h.env, this._flyEvents);
    return this._flyEvents.some((e) => e.kind === 'floor');
  }

  /** platform centre for a pass / dig, for a ball at `at` */
  platformPoint(a: Athlete, out: THREE.Vector3, at: V3 = this.host.ball.pos): THREE.Vector3 {
    const f = dirFromYaw(a.yaw, _f);
    if (a.state === 'dive') {
      // diving: the arms stretch out ahead, down to the floor
      const p = smooth01(a.stateT / PLAYER.diveDown);
      const reach = lerp(PLAYER.diveHands, PLAYER.diveArm, p);
      return out.set(a.pos.x + f.x * reach, lerp(lowPlatform(a), CONTACT.diveLow, p), a.pos.z + f.z * reach);
    }
    // (up where a ball as fast as this one is met, and down to where a hard one is for one lower already)
    const ball = this.host.ball;
    const y = ball.active ? clamp(at.y - a.pos.y, lowPlatform(a), passHeight(a.height, ball.speed())) : lowPlatform(a);
    const l = CONTACT.platformAhead;
    return out.set(a.pos.x + f.x * l, a.pos.y + y, a.pos.z + f.z * l);
  }

  /**
   * The ball a player's dive goes for: where it comes down to a diver's hands (`flat`: to the floor, to one
   * hand flat on it), in how long (s), and how much help the dive gets at it (0-1, all of it from the default
   * aim assist up). Null with no ball coming down on their side to dive for.
   */
  diveBall(a: Athlete, flat = false): { x: number; z: number; t: number; assist: number } | null {
    const h = this.host;
    if (!this.ballIncoming(a)) return null;
    const assist = clamp01(h.aimAssist(a) / ASSIST.aim);
    const pred = h.ball.ensurePrediction(h.env);
    const t = flat ? pred.landT : pred.descendThrough(CONTACT.diveLow, h.simTime);
    if (t < 0) return null;
    const p = pred.posAt(t, this._b);
    // on their side only on a chase of our ball out wide (FIVB 10.1.2), and from our own side only
    // where the dive can get there: under the net or round the post on that side, never through the net
    if (p.z * a.side <= 0) {
      if (!a.chaseSide) return null;
      if (a.pos.z * a.side > 0) {
        const x = a.pos.x + ((p.x - a.pos.x) * a.pos.z) / (a.pos.z - p.z);
        if (Math.sign(x) !== a.chaseSide || crossingAt(x) === 'court') return null;
      }
    }
    return { x: p.x, z: p.z, t: t - h.simTime, assist };
  }

  /** a diver on one arm: the hand goes to where the ball comes down, as far as the arm gets, and stays there once it is played (`Athlete.lunge`) */
  private slideHand(a: Athlete, lunge: Lunge): void {
    const h = this.host;
    const land = h.ball.ensurePrediction(h.env);
    if (land.landT >= 0) {
      const [dx, dz] = [land.land.x - lunge.ball.x, land.land.z - lunge.ball.z];
      const k = Math.min(1, PLAYER.pancake.sweep / SIM.hz / Math.max(Math.hypot(dx, dz), PLAYER.pancake.solve.near));
      lunge.ball.x += dx * k;
      lunge.ball.z += dz * k;
    }
    handSpot(a.pos, a.yaw, a.height, a.stateT, lunge.side, lunge.ball, lunge.at);
  }

  /** ...and in how long (s) the ball is on the back of that hand, flat on the floor under it: within this step, or null */
  private onTheHand(a: Athlete, lunge: Lunge): number | null {
    if (a.stateT < PLAYER.pancake.down || a.stateT > PLAYER.pancake.stays) return null;
    const { pos: p, vel: v } = this.host.ball;
    const top = R + CONTACT.pancake.hand;
    if (v.y >= 0 || (p.y + v.y / SIM.hz > top && !this.landsThisStep())) return null;
    const u = clamp((top - p.y) / v.y, 0, 1 / SIM.hz);
    return Math.hypot(p.x + v.x * u - lunge.at.x, p.z + v.z * u - lunge.at.z) <= CONTACT.pancake.under ? u : null;
  }

  /**
   * After the ball's step: it has just gone down right beside a diver's hand (`CONTACT.pancake.beside`). It has touched the
   * floor, so the point is over and it is nobody's touch, but it comes up off the hand as a saved one does
   */
  besideTheHand(athletes: readonly Athlete[]): void {
    const { ball, simTime } = this.host;
    const e = ball.deadT === simTime ? ball.events.find((x) => x.kind === 'floor') : undefined;
    if (!e) return;
    const { beside, carry } = CONTACT.pancake;
    const D = PLAYER.pancake;
    const a = athletes.find(
      ({ state, stateT, lunge, action }) =>
        state === 'dive' &&
        lunge &&
        action?.kind === 'pass' &&
        !action.resolved &&
        stateT > D.down - beside.soon &&
        stateT < D.stays &&
        Math.hypot(e.x - lunge.at.x, e.z - lunge.at.z) < beside.off,
    );
    if (!a) return;
    a.lunge!.beside = true;
    const { v, w } = ball.state;
    const out = { x: v.x * carry, y: 0, z: v.z * carry };
    this.diveOut(a, v, 1, out);
    ball.hit(out, { ...w }, 0, simTime);
  }

  /** the platform swung out to side `s` (+1 right, -1 left), the feet where they are: lower, and level with the hips */
  sidePlatformPoint(a: Athlete, s: 1 | -1, out: THREE.Vector3): THREE.Vector3 {
    const f = dirFromYaw(a.yaw, _f);
    const r = rightFromYaw(a.yaw, _r);
    const k = s * CONTACT.sideReach;
    const l = CONTACT.sideFwd;
    return out.set(a.pos.x + f.x * l + r.x * k, a.pos.y + a.height * 0.3, a.pos.z + f.z * l + r.z * k);
  }

  /** where the arms meet a hard ball at `b` over the platform: in front of the chest or the face, or out to the side of a shoulder (`CONTACT.highDig`) */
  highPoint(a: Athlete, out: THREE.Vector3, b: V3 = this.host.ball.pos): THREE.Vector3 {
    const K = CONTACT.highDig;
    const f = dirFromYaw(a.yaw, _f);
    const r = rightFromYaw(a.yaw, _r);
    const lat = clamp((b.x - a.pos.x) * r.x + (b.z - a.pos.z) * r.z, -K.side, K.side);
    const up = clamp(b.y - a.pos.y, K.low * a.height, K.high * a.height);
    return out.set(a.pos.x + f.x * K.ahead + r.x * lat, a.pos.y + up, a.pos.z + f.z * K.ahead + r.z * lat);
  }

  /** how far a ball at `b` is from arms at `Q` (m): less, for one under them (forgiving for low digs) */
  private fromArms(Q: V3, b: V3): number {
    const dy = b.y - Q.y;
    return Math.hypot(b.x - Q.x, dy * (dy < 0 ? CONTACT.lowReach : 1), b.z - Q.z);
  }

  /** ...and in a dive on both arms, from the middle of them: further, with one arm out (`CONTACT.diveOut.reach`) */
  diveArms(a: Athlete): number {
    return this.passReach(a) + CONTACT.diveOut.reach;
  }

  /** a dive on both arms begun `wait` s from now along `yaw` gets to the ball before it is down: that dive, flown ahead against the ball's own flight */
  bothArmsReach(a: Athlete, yaw: number, wait: number): boolean {
    const h = this.host;
    const pred = h.ball.ensurePrediction(h.env);
    if (pred.landT < 0) return false;
    const f = dirFromYaw(yaw, _f);
    const dt = 1 / SIM.hz;
    const r = this.diveArms(a);
    let v = Math.max(0, a.vel.x * f.x + a.vel.z * f.z);
    let went = 0;
    for (let t = dt; h.simTime + wait + t <= pred.landT; t += dt) {
      v = diveSpeedAfter(v, t, dt);
      went += v * dt;
      const p = smooth01(t / PLAYER.diveDown);
      const out = went + lerp(PLAYER.diveHands, PLAYER.diveArm, p);
      this._arms.x = a.pos.x + a.vel.x * wait + f.x * out;
      this._arms.y = lerp(lowPlatform(a), CONTACT.diveLow, p);
      this._arms.z = a.pos.z + a.vel.z * wait + f.z * out;
      if (this.fromArms(this._arms, pred.posAt(h.simTime + wait + t, this._b)) <= r) return true;
    }
    return false;
  }
  private _arms: V3 = { x: 0, y: 0, z: 0 };

  /**
   * A dive goes down on one hand instead for a ball further than this past the middle of both arms (m). A float only past
   * all they reach: where it comes down is not known to a hand's breadth, and both arms take it a metre off.
   */
  pancakeFrom(a: Athlete): number {
    return this.host.ball.floating ? this.diveArms(a) : CONTACT.pancake.arms;
  }

  /** how far `a`'s arms reach a ball on the feet (m): a hard-driven one gives a little more (a lunge), the same for everyone */
  private passReach(a: Athlete): number {
    return CONTACT.passRadius + this.passHelp(a) + clamp01((this.host.ball.speed() - 14) / 10) * CONTACT.digLunge;
  }

  /**
   * How far out of reach of `a`'s arms the ball stays (m; 0: they get to it), on the feet and running on as now, at its
   * nearest over the next `within` s. Whether there is anything to go for: `tryPass` says whether it is met.
   */
  passGap(a: Athlete, within: number): number {
    const h = this.host;
    const pred = h.ball.ensurePrediction(h.env);
    const at = this._next;
    let near = Infinity;
    for (let u = 0; u <= within; u += 1 / SIM.hz) {
      pred.posAt(h.simTime + u, at);
      at.x -= a.vel.x * u;
      at.z -= a.vel.z * u;
      near = Math.min(
        near,
        this.fromArms(this.platformPoint(a, this._q, at), at),
        this.fromArms(this.sidePlatformPoint(a, 1, this._q), at),
        this.fromArms(this.sidePlatformPoint(a, -1, this._q), at),
      );
      const up = (at.y - a.pos.y) / a.height;
      if (up > CONTACT.highDig.from && up <= CONTACT.highDig.top && comesAt(h.ball.state.v))
        near = Math.min(near, this.fromArms(this.highPoint(a, this._q, at), at));
    }
    return Math.max(0, near - this.passReach(a));
  }

  /** how much further (m) than the arms alone the aim assist lets `a`'s platform reach */
  passHelp(a: Athlete): number {
    return this.host.aimAssist(a) * 0.25;
  }

  /** how far `a`'s hands reach a first ball (m): as a set's, with the platform's help */
  private handsReach(a: Athlete): number {
    return this.passReach(a) + CONTACT.setRadius - CONTACT.passRadius;
  }

  /** a first ball: from their side, off a block, or a drill's feed from over there. Our own second ball is bumped or set */
  private firstBall(a: Athlete): boolean {
    const lt = this.host.ball.lastTouch;
    return !lt || lt.side !== a.side || lt.kind === 'block';
  }

  /**
   * Whether the ball on its way is one for `a`'s hands, not the platform (`CONTACT.handsPass`): on the feet and running on
   * as now, it goes by nearer the middle of the hands, over the chin, and slow enough for fingers. `now`: they are going out to it already.
   */
  takesHands(a: Athlete, now: boolean): boolean {
    const h = this.host;
    const K = CONTACT.handsPass;
    if (!this.ballIncoming(a) || !this.firstBall(a)) return false;
    const pred = h.ball.ensurePrediction(h.env);
    const at = this._next;
    const hands = this.handsPoint(a, this._p);
    const f = dirFromYaw(a.yaw, _f);
    const bp = h.ball.pos;
    // (in them already: it stays theirs while it is over the chin)
    if (now && bp.y - a.pos.y >= K.chin * a.height && fromHands(hands, bp) <= this.handsReach(a)) return h.ball.speed() < K.gone;
    let over = Infinity;
    let met = 0;
    let under = Infinity;
    for (let u = 0; u <= K.look; u += 1 / SIM.hz) {
      // (down: what it does after the bounce is nobody's first ball)
      if (pred.landT >= 0 && h.simTime + u >= pred.landT) break;
      pred.posAt(h.simTime + u, at);
      at.x -= a.vel.x * u;
      at.z -= a.vel.z * u;
      const up = (at.y - a.pos.y) / a.height;
      if (up >= K.chin) {
        const d = fromHands(hands, at);
        if (d < over) {
          over = d;
          met = u;
        }
      }
      // (a platform is out in front: past there the ball has gone by it)
      if (up <= CONTACT.platformTop && (at.x - a.pos.x) * f.x + (at.z - a.pos.z) * f.z >= CONTACT.sideFwd) {
        const arms = this.fromArms(this.platformPoint(a, this._q, at), at);
        under = Math.min(
          under,
          arms,
          this.fromArms(this.sidePlatformPoint(a, 1, this._q), at),
          this.fromArms(this.sidePlatformPoint(a, -1, this._q), at),
        );
      }
    }
    const v = pred.velAt(h.simTime + met, this._b);
    if (over === Infinity || Math.hypot(v.x, v.y, v.z) >= K.gone) return false;
    return over / this.handsReach(a) < under / this.passReach(a) + (now ? K.stick : 0);
  }

  /** setter's hands point (ball centre at contact) */
  handsPoint(a: Athlete, out: THREE.Vector3): THREE.Vector3 {
    const f = dirFromYaw(a.yaw, _f);
    return out.set(a.pos.x + f.x * HANDS_FWD, a.pos.y + a.height + HANDS_UP, a.pos.z + f.z * HANDS_FWD);
  }

  /**
   * When and where the ball now in flight reaches `a`'s hands, for what the body is doing: on the
   * floor, about to take its set jump (`a.jumpSets`: the plan, setJump.ts), or already planting or
   * in the air (the jump as it will go). Null if it never comes down onto the hands. The result is
   * reused by the next call.
   */
  setCatch(a: Athlete): SetCatch | null {
    const h = this.host;
    const now = h.simTime;
    const out = this._catch;
    // a ball out of play is nobody's to set: no cue for it, and no jump (the Auto jump set reads this)
    if (h.ball.dead) return null;
    const pred = h.ball.ensurePrediction(h.env);
    out.jump = null;
    out.dump = false;
    // the dump is picked and on: at the top of a jump it is met with the net hand at full reach,
    // if that is with the whole ball over the tape on our side (`dumpCatch`); else as any set
    const dump = this.dumpPicked(a) ? this.dumpTouch(a) : null;
    // (a ball the hands would only meet over their side: it is met higher, the net arm up, while it
    // is over the tape: one hand, TAPE_TOUCH)
    if (a.state === 'air' || a.state === 'load') {
      // (once the ball has come down past the raised hand, the moment stays the one it passed it
      // at, for as long as the hand can still play it: a later press is late, and meets it lower)
      if (dump) {
        const up =
          this.airCatch(a, now, out, dump.above) ?? (this.dumpHand(a, h.ball.pos) ? this.airCatchPast(a, now, out, dump.above) : null);
        if (this.dumpCatch(up, a)) {
          out.dump = true;
          return out;
        }
      }
      const c = this.airCatch(a, now, out, 0);
      return c && this.pastNet(c.at, a.side) ? this.airCatch(a, now, out, TAPE_TOUCH.above) : c;
    }
    let plan = a.jumpSets ? planSetJump(a, pred, now) : null;
    if (plan && this.pastNet(plan.at, a.side)) plan = planSetJump(a, pred, now, TAPE_TOUCH);
    else if (plan && dump) {
      const up = planSetJump(a, pred, now, dump);
      if (this.dumpCatch(up, a)) {
        plan = up;
        out.dump = true;
      }
    }
    if (plan) {
      out.t = plan.catchT;
      out.at = plan.at;
      out.feetY = plan.feetY;
      out.vy = plan.vy;
      out.jump = plan;
      return out;
    }
    const t = pred.descendThrough(a.pos.y + a.height + HANDS_UP, now);
    if (t < 0) return null;
    pred.posAt(t, out.at);
    out.t = t;
    out.feetY = 0;
    out.vy = 0;
    return out;
  }

  /** the player's pick is the dump, and it is on (front row, near enough the net: `dumpOption`) */
  private dumpPicked(a: Athlete): boolean {
    const h = this.host;
    return h.setPick?.(a) === 'DUMP' && h.setOptions(a).some((o) => o.dump);
  }

  /**
   * How a dump is touched at the top of a jump: with one hand at full reach, the ball a palm
   * under the fingertips (`CONTACT.dump.hand`), that far above the hands point. It loads in the hand
   * as a set does in two (the bar fills, and it goes when you let go), across the top of the jump.
   * The jump the body takes for it by itself is the dump's own (`CONTACT.dump.jump`).
   */
  private dumpTouch(a: Athlete): SetTouchKind {
    return { above: a.standReach - CONTACT.dump.hand - (a.height + HANDS_UP), hold: TIMING.setLoad, jump: CONTACT.dump.jump };
  }

  /**
   * Is a ball met at `c` one hand's to dump: the whole of it over the tape, and on our side of the
   * net? Under the tape no hand sends a ball down, and past the net it is a ball over the tape
   * (`oneHandBall`) or theirs.
   */
  private dumpCatch(c: { at: V3 } | null, a: Athlete): c is { at: V3 } {
    return !!c && this.overNet(c.at) && c.at.z * a.side > 0 && !oneHandBall(c.at, a.side);
  }

  /** the whole ball at `p` is above the tape */
  private overNet(p: V3): boolean {
    return p.y - R >= this.host.env.netTop;
  }

  /**
   * The ball at `bp` is the dump's, to be played now with one hand: the dump is `a`'s pick and on,
   * they are in the air with the net hand's reach over the tape, and the ball is still over it too
   * (a press so late that it has dropped under the tape finds two hands, at the forehead). How far
   * above the hands point the hand is (m), or 0: not a one-hand dump.
   */
  private dumpHand(a: Athlete, bp: V3): number {
    if (a.state !== 'air' || !this.dumpPicked(a)) return 0;
    const above = this.dumpTouch(a).above;
    const P = this.handsPoint(a, this._p);
    P.y += above;
    return this.overNet(P) && this.dumpCatch({ at: bp }, a) ? above : 0;
  }

  /** the catch of a setter planting or in the air: the jump is stepped forward with the ball until it comes down onto the hands */
  private airCatch(a: Athlete, now: number, out: SetCatch, above: number): SetCatch | null {
    const h = this.host;
    const pred = h.ball.ensurePrediction(h.env);
    const dt = 1 / SIM.hz;
    const hands = a.height + HANDS_UP + above;
    let y = a.pos.y;
    let vy = a.vel.y;
    // planting: the feet leave the floor when the load is done (a hop or a released jump: the shortest plant; held: a full load)
    let wait = a.state === 'load' ? Math.max(0, (a.loadRelease ? PLAYER.loadMin : PLAYER.loadMax) - a.loadT) : -1;
    const H = a.hopH ?? a.computeJumpHeight();
    let ballY = h.ball.pos.y;
    let gap = ballY - (y + hands);
    for (let t = now + dt; t < now + CONTACT.setLook; t += dt) {
      if (wait >= 0) {
        wait -= dt;
        if (wait <= 1e-9) {
          wait = -1;
          vy = Athlete.takeoffSpeed(H);
        }
      }
      if (wait < 0 && (y > 0 || vy > 0)) {
        vy -= Athlete.gravityAt(vy) * dt;
        y += vy * dt;
        if (y <= 0) {
          y = 0;
          vy = 0;
        }
      }
      pred.posAt(t, this._b);
      const g = this._b.y - (y + hands);
      if (gap >= 0 && g < 0 && this._b.y < ballY) {
        out.t = t - dt + (gap / (gap - g)) * dt;
        pred.posAt(out.t, out.at);
        out.feetY = y;
        out.vy = vy;
        return out;
      }
      gap = g;
      ballY = this._b.y;
    }
    return null;
  }

  /**
   * The catch a setter in the air has just let go by: the jump and the ball are stepped back from
   * `now` to the moment the ball came down onto the hands (`above` the hands point), while the
   * feet were off the floor. The ball's flight is dated from its last touch, so it holds the past.
   */
  private airCatchPast(a: Athlete, now: number, out: SetCatch, above: number): SetCatch | null {
    const h = this.host;
    const pred = h.ball.ensurePrediction(h.env);
    const dt = 1 / SIM.hz;
    const hands = a.height + HANDS_UP + above;
    let y = a.pos.y;
    let vy = a.vel.y;
    let gap = h.ball.pos.y - (y + hands);
    if (gap >= 0) return null;
    for (let t = now - dt; t > now - CONTACT.setLook && y > 0; t -= dt) {
      // (Athlete.step backwards: the height first, by the speed it had, then the speed)
      y -= vy * dt;
      vy += Athlete.gravityAt(vy) * dt;
      pred.posAt(t, this._b);
      const g = this._b.y - (y + hands);
      if (g >= 0) {
        out.t = t + (g / (g - gap)) * dt;
        pred.posAt(out.t, out.at);
        out.feetY = y;
        out.vy = vy;
        return out;
      }
      gap = g;
    }
    return null;
  }

  /** a jump set's balance at the touch: how fast the body drifts and how fast it is rising or falling (undefined on the floor) */
  private airBalance(a: Athlete): { drift: number; vy: number } | undefined {
    return a.state === 'air' ? { drift: a.speed, vy: a.vel.y } : undefined;
  }

  /** E held / tapped: resolve a pass when the ball reaches the platform, or the hands (`takesHands`) */
  tryPass(a: Athlete, act: Action): boolean {
    const h = this.host;
    if (!this.ballIncoming(a)) return false;
    const ball = h.ball;
    const bp = ball.pos;
    if (act.auto) act.form = a.state !== 'dive' && this.takesHands(a, act.form === 'hands') ? 'hands' : 'platform';
    // (too hard for the fingers, however it was meant: a reflex, off the open hands)
    const hands = act.form === 'hands' && ball.speed() < CONTACT.handsPass.gone;
    // a ball off the other team's block (our attack came back): our cover is digging it
    const covered = ball.lastTouch?.kind === 'block' && ball.lastTouch.side !== a.side;
    // (a ball that came back softly off their hands, recycled, is the easy one; anything else off
    // their block is a stuff kept off the floor)
    const stuffed = covered && !ball.lastTouch?.recycle;
    const P = hands ? this.handsPoint(a, this._p) : this.platformPoint(a, this._p);
    const diving = a.state === 'dive';
    // on one arm the ball is played off the back of the hand, off the floor, or not at all
    const lunge = diving ? a.lunge : null;
    if (lunge) {
      this.slideHand(a, lunge);
      const u = this.onTheHand(a, lunge);
      if (u === null) return false;
      // (the ball comes the rest of the way down onto it, less than a step)
      const v = ball.state.v;
      bp.x += v.x * u;
      bp.y += v.y * u;
      bp.z += v.z * u;
      P.copy(bp);
    }
    // (the hands and the platform get the same help)
    const r = this.passReach(a) + (hands ? CONTACT.setRadius - CONTACT.passRadius : 0) + (diving ? CONTACT.diveOut.reach : 0);
    // (the hands do not reach down, `CONTACT.lowReach`)
    const dist = (Q: THREE.Vector3, b: V3 = bp) => (hands ? fromHands(Q, b) : this.fromArms(Q, b));
    let d = dist(P);
    let form: PassForm = diving ? 'dive' : hands ? 'hands' : 'platform';
    let beside: 1 | -1 = 1;
    if (form === 'platform' && d > r * 0.6) {
      // a ball going by to one side: the platform swings out to it, the feet stay where they are
      const rt = rightFromYaw(a.yaw, _r);
      beside = (bp.x - a.pos.x) * rt.x + (bp.z - a.pos.z) * rt.z >= 0 ? 1 : -1;
      const dq = dist(this.sidePlatformPoint(a, beside, this._q));
      if (dq < d) {
        d = dq;
        form = 'side';
      }
    }
    // a hard ball over the platform: the arms come up to it (the open hands, a chicken wing)
    const HD = CONTACT.highDig;
    const up = (bp.y - a.pos.y) / a.height;
    if ((form === 'platform' || form === 'side') && up > HD.from && comesAt(ball.state.v)) {
      const dh = dist(this.highPoint(a, this._q));
      if (dh < d) {
        d = dh;
        form = 'high';
      }
    }
    const chin = CONTACT.handsPass.chin;
    const past = hands
      ? up < chin
      : up > (form === 'high' ? HD.top : CONTACT.platformTop) || (!!act.handsOnly && form !== 'high' && !diving);
    if (d > r || past) {
      act.minD = 1e9;
      return false;
    }
    // resolve at the closest approach (or when it is basically centred), not on first entry
    // into the reach sphere: the touch happens where the ball is nearest the platform or hands.
    // A dive's arms are along the floor (`CONTACT.diveLow` off it), so a ball inside their reach
    // that lands this step lands on them: it is met now. Waiting for it to come nearer was waiting
    // for the floor, and the dive then dug a ball that was already down, a step late. (A standing
    // platform is not on the floor: a ball that drops short of it has dropped.)
    const lands = diving && this.landsThisStep();
    const v = ball.state.v;
    let dBest = Math.min(d, act.minD);
    let late = 0;
    if (form === 'platform' || form === 'side' || form === 'high') {
      // on the feet it is met on the step it is nearest on, not on the one after: a hard ball does 0.2 m a step, and that
      // one is behind the arms. And in front of the body (digForm.ts, `atArms`). Whether it was in reach, how well it was
      // met and when are still those of its nearest and the step after it, `late` steps from now: seeing it met sooner
      // does not make the arms longer or the press later
      const next = this._next.copy(bp);
      const step = () => {
        next.set(next.x + (v.x - a.vel.x) / SIM.hz, next.y + v.y / SIM.hz, next.z + (v.z - a.vel.z) / SIM.hz);
        late++;
        return dist(
          form === 'platform'
            ? this.platformPoint(a, this._q, next)
            : form === 'side'
              ? this.sidePlatformPoint(a, beside, this._q)
              : this.highPoint(a, this._q, next),
          next,
        );
      };
      dBest = d;
      let after = step();
      if (after < d && d > CONTACT.centred) {
        const f = dirFromYaw(a.yaw, _f);
        const ahead = (bp.x - a.pos.x) * f.x + (bp.z - a.pos.z) * f.z;
        const arms = form === 'platform' ? CONTACT.platformAhead : form === 'side' ? CONTACT.sideAhead : HD.ahead;
        if (!comesAt(v) || !atArms(ahead - arms, -(v.x * f.x + v.z * f.z))) return false;
        while (after < dBest) {
          dBest = after;
          if (after <= CONTACT.centred) break;
          after = step();
        }
      }
      if (form === 'high' || d <= CONTACT.centred) late = 0;
      else if (after > r || next.y < BALL.radius) return false;
    } else if (
      // (the same step asked twice, a player the AI plays for: they have moved in between, the ball has not gone past)
      (d <= act.minD || act.minAt === h.simTime) &&
      d > CONTACT.centred &&
      !lands &&
      // (nor waited for once it is about to drop under the chin: it is taken while the fingers still get under it)
      !(hands && up + v.y / SIM.hz / a.height < chin)
    ) {
      act.minD = Math.min(d, act.minD);
      act.minAt = h.simTime;
      return false;
    }
    const t = h.simTime;
    const lead = t + late / SIM.hz - act.t0;
    const incoming = ball.speed();
    let grade: Grade;
    let note = '';
    // hard-driven balls leave no time: the ideal platform lead shrinks for digs
    const fast = clamp01((incoming - 12) / 10);
    const idealLead = lerp(TIMING.passLead, TIMING.digLead, fast);
    const perfectW = lerp(TIMING.passPerfect, TIMING.digPerfect, fast);
    const goodW = lerp(TIMING.passGood, TIMING.digGood, fast);
    const diff = lead - idealLead;
    const what = hands ? 'Hands' : 'Platform';
    if (lead < 0.05) {
      grade = 'Late';
      note = `${what} late`;
    } else if (Math.abs(diff) <= perfectW) grade = 'Perfect';
    else if (Math.abs(diff) <= goodW) grade = 'Good';
    else {
      grade = diff < 0 ? 'Late' : 'Early';
      note = `${what} ${diff < 0 ? 'late' : 'early'}`;
    }
    if (dBest > r * 0.6) {
      grade = downgrade(grade, false);
      note = note || (hands ? 'Off the hands' : 'Off the platform');
    }
    const dig = incoming > 14;
    if ((form === 'side' || form === 'high') && grade === 'Perfect') grade = 'Good';
    // a dive is about getting there at all: Good only when the ball is mostly under control (see
    // `diveOut`), a scrape is late. A hand flat under the ball is all a pancake asks: Good, wherever it bounces
    if (form === 'dive') grade = lunge || diveControl(diveEdge(dBest, r)) >= CONTACT.diveOut.good ? 'Good' : 'Late';
    // the fingers give on a hard ball
    if (form === 'hands' && incoming > CONTACT.handsMaxSpeed) grade = downgrade(grade, false);
    // where it was met, in the digger's own frame (shares of their height)
    const right = rightFromYaw(a.yaw, _r);
    const lat = ((bp.x - a.pos.x) * right.x + (bp.z - a.pos.z) * right.z) / a.height;
    const arms = form === 'high' ? highDig(lat, up, a.down) : null;
    act.high = arms;
    if (form !== 'platform')
      note = form === 'side' ? 'Side dig' : arms ? HIGH_NOTE[arms] : form === 'dive' ? (lunge ? 'Pancake' : 'Dive') : note || 'Overhand';
    if (covered) {
      if (grade === 'Perfect') grade = 'Good';
      note = 'Covered';
    }
    // a hard-driven ball off a mistimed or off-centre platform is shanked: it leaves the arms at a
    // bad angle, wide and fast, and usually out of play. A Perfect press never is (ADR 0017)
    const badness = grade === 'Perfect' ? 0 : grade === 'Good' ? CONTACT.shankGood : 1;
    let pShank = grade === 'Perfect' ? 0 : CONTACT.shank * fast * Math.max(badness, clamp01(dBest / r));
    // (below Pro the AI gets to the user's hard spike, but shanks a lot of them: the digger's level, `AI.userSpikeShank`)
    const lt = ball.lastTouch;
    if (dig && !a.isUser && lt?.kind === 'spike' && lt.athlete?.isUser) pShank = Math.max(pShank, a.ai.userSpikeShank);
    if (form !== 'dive') {
      const ahead = dirFromYaw(a.yaw, _f);
      const reach = {
        lat,
        up,
        fwd: ((bp.x - a.pos.x) * ahead.x + (bp.z - a.pos.z) * ahead.z) / a.height,
        speed: incoming,
        runLat: a.vel.x * right.x + a.vel.z * right.z,
        runFwd: a.vel.x * ahead.x + a.vel.z * ahead.z,
        arms,
        own: spread2(Math.round(t * SIM.hz), Math.round(bp.x * SIM.hz), 0),
      };
      act.fall = form === 'hands' ? handsFall(reach) : digFall(reach);
      a.passed(t, incoming, act.fall, lat * a.height);
    }
    if (h.rand() < pShank) {
      act.form = form;
      this.shank(a, act, incoming, t);
      return true;
    }
    const moving = clamp01(Math.hypot(a.vel.x, a.vel.z) / a.stats.approachSpeed);
    // how hard the ball is to pass, and the pass's draw from its aim (`CONTACT.firstTouch`)
    const read = this.firstTouchRead(a, act, form, dBest / r);
    const hardness = firstTouchDifficulty(read);
    const sp = passSpread(grade, hardness, ballDifficulty(read), a.stats.ballControl, form, normals(h.rand), this._spread);
    const to = h.passTarget(a);
    // (off an elbow, or a reflex off the open hands, it goes up, not to the setter)
    const pops = to.z * a.side <= 0 ? 0 : arms === 'wing' ? HD.stays : arms === 'hands' ? lerp(HD.open[0], HD.open[1], h.rand()) : 0;
    const T = { ...to, x: lerp(to.x, bp.x, pops), z: lerp(to.z, bp.z, pops) };
    const target = { x: T.x, y: T.y, z: T.z };
    const out = { x: 0, y: 0, z: 0 };
    const from = { x: bp.x, y: bp.y, z: bp.z };
    if (covered) {
      // a ball off their block is a reaction touch: the share of it the coverer controls goes to the
      // setter like any pass, the rest pops up near them, on from the way the ball came
      const K = stuffed ? CONTACT.covered.stuff : CONTACT.covered;
      let control = this.coverControl(incoming, grade, dBest / r, moving, form, K.best);
      // (a stuff kept up is mostly luck: where on the arms it landed)
      if (stuffed) control *= lerp(CONTACT.covered.stuff.luck[0], CONTACT.covered.stuff.luck[1], h.rand());
      const C = CONTACT.covered;
      const bv = ball.vel;
      const hv = Math.hypot(bv.x, bv.z);
      const hx = hv > C.still ? bv.x / hv : 0;
      const hz = hv > C.still ? bv.z / hv : a.side;
      const turn = (h.rand() * 2 - 1) * K.turn;
      const pop = lerp(K.pop[0], K.pop[1], h.rand());
      const wx = bp.x + (hx * Math.cos(turn) - hz * Math.sin(turn)) * pop;
      const wz = bp.z + (hx * Math.sin(turn) + hz * Math.cos(turn)) * pop;
      target.x = clamp(lerp(wx, T.x + sp.side, control), -COURT.halfWidth - C.wide, COURT.halfWidth + C.wide);
      target.z = lerp(wz, T.z + a.side * sp.depth, control);
      const coverUp = bp.y + lerp(K.up[0], K.up[1], h.rand());
      // (a pass is aimed at the setter's hands; a stuff kept up comes down wherever it comes down)
      if (stuffed) target.y = lerp(CONTACT.covered.stuff.floor, T.y, control);
      passSpin(ball.state.w, normals(h.rand), this._w);
      solveApex(from, target, lerp(coverUp, Math.max(T.apex + sp.apex, bp.y + 0.6), control), this._w, out);
      if (form === 'dive') this.diveOut(a, ball.vel, diveEdge(dBest, r), out);
      this.passPower(a, form, bp.y, incoming, out);
    } else {
      // a Perfect press is always a good ball: one the spread and the bounce would take past
      // semi-system or over the net is drawn again with less of both (`CONTACT.firstTouch.cap`)
      const F = CONTACT.firstTouch;
      const capped = grade === 'Perfect' && (!lt || lt.side !== a.side || lt.kind === 'block') && passZone(T, a.side) !== 'out';
      const share = bounceShare(grade, hardness);
      passSpin(ball.state.w, normals(h.rand), this._w);
      let k = 1;
      for (let i = 0; ; i++) {
        this.firstTouchOut(a, form, from, T, sp, k, share, diveEdge(dBest, r), incoming, out);
        if (!capped || this.passStaysUp(from, out, this._w, T.y, a.side)) break;
        if (i >= F.cap.tries) {
          // (aimed with no spread and no bounce: the plain aim. It is sent even if it too would
          // not stay up, which the cap's tries have never been seen to reach: 0 of 4,191 Perfect
          // receptions in the all-AI probe, tests/firstTouch.probe.test.ts)
          k = 0;
          this.firstTouchOut(a, form, from, T, sp, k, 0, diveEdge(dBest, r), incoming, out);
          break;
        }
        k *= F.cap.shrink;
      }
      target.x = T.x + k * sp.side;
      target.z = T.z + a.side * k * sp.depth;
    }
    if (form === 'hands') ball.cradle((ball.pos.y - a.pos.y) / a.height);
    if (lunge) ball.cradle(Infinity, BALL.onHand);
    ball.hit(out, this._w, 0, t);
    ball.lastTouch = { athlete: a, kind: dig ? 'dig' : 'pass', t, side: a.side };
    a.lastTouchT = t;
    act.resolved = true;
    act.contactT = t;
    act.grade = grade;
    act.note = note;
    act.contactPoint.set(bp.x, bp.y, bp.z);
    act.form = form;
    h.emitContact({
      athlete: a,
      form,
      pancake: !!lunge,
      incoming,
      kind: dig ? 'dig' : 'pass',
      grade,
      note,
      speed: Math.hypot(out.x, out.y, out.z),
      point: new THREE.Vector3(bp.x, bp.y, bp.z),
      quality: GRADE_RANK[grade] / 3,
      perfect: grade === 'Perfect',
      tip: false,
      target: new THREE.Vector3(target.x, target.y, target.z),
    });
    return true;
  }

  /** what a passer meets (`FirstTouchRead`): the ball as it comes and the touch `a` makes, met `off` of the way out on the arms */
  private firstTouchRead(a: Athlete, act: Action, form: PassForm, off: number): FirstTouchRead {
    const ball = this.host.ball;
    const v = ball.vel;
    const w = ball.state.w;
    const hv = Math.hypot(v.x, v.z);
    // (topspin turns about up x the way it flies: (vz, 0, -vx))
    const topspin = hv > 0 ? (w.x * v.z - w.z * v.x) / hv : 0;
    const run = a.stats.approachSpeed;
    // (0 with the ball at the height a hard one is met at, 1 down at the floor. A standing platform's, not
    // where the arms are now: a diver's are down at `diveLow`, and from there it would divide by 0)
    const stand = lowPlatform(a);
    const low = 1 - clamp01((ball.pos.y - a.pos.y - CONTACT.diveLow) / (stand - CONTACT.diveLow));
    return {
      speed: ball.speed(),
      topspin,
      float: ball.state.knuckle,
      breaking: floatBreaking(ball.state),
      forward: Math.abs(a.vel.z) / run,
      sideways: Math.abs(a.vel.x) / run,
      low,
      form,
      off,
      open: act.high === 'hands',
    };
  }

  /**
   * A first touch off the arms into `out`: aimed at `T` drawn `k` of the way out to `sp`, then
   * `share` x `k` of it the way the ball bounces off a platform turned to that aim, plus the ball's
   * spin kicking off the arms (`CONTACT.firstTouch`); a dive's and a fast ball sent over's own models
   * (`diveOut`, `overControl`), and never harder than the body can send it (`passPower`).
   */
  private firstTouchOut(
    a: Athlete,
    form: PassForm,
    from: V3,
    T: { x: number; y: number; z: number; apex: number },
    sp: PassSpread,
    k: number,
    share: number,
    edge: number,
    incoming: number,
    out: V3,
  ): void {
    const ball = this.host.ball;
    const target = { x: T.x + k * sp.side, y: T.y, z: T.z + a.side * k * sp.depth };
    // (aimed with the spin it will fly with: the passer sends it where it goes)
    solveApex(from, target, Math.max(T.apex + k * sp.apex, from.y + 0.6), this._w, out);
    if (form === 'dive') this.diveOut(a, ball.vel, edge, out);
    else if (T.z * a.side < 0) this.overControl(ball.vel, out);
    else if (k > 0) {
      const F = CONTACT.firstTouch;
      // (the platform turned to send the ball to its aim: its share comes off it as the ball bounces)
      const face = platformFace(ball.vel, out, this._face);
      if (platformBounce(ball.vel, face, F.bounce.rebound, F.bounce.slide, this._bounce)) blendInto(out, this._bounce, share * k);
      spinKick(ball.state.w, face, out);
    }
    this.passPower(a, form, from.y, incoming, out);
  }

  /**
   * A pass leaving `from` at `v` with spin `w` comes down through `y` m (the hands it is aimed at) on
   * our side, no worse than semi-system, with `CONTACT.firstTouch.cap.margin` m to spare: off the
   * net, short of the semi-system line and inside the sideline by that much.
   */
  private passStaysUp(from: V3, v: V3, w: V3, y: number, side: 1 | -1): boolean {
    const at = this._b;
    if (flyUntilY(from, v, w, y, at) < 0) return false;
    const m = CONTACT.firstTouch.cap.margin;
    if (offNet(at, side) <= m) return false;
    at.z += side * m;
    at.x += Math.sign(at.x) * m;
    return passZone(at, side) !== 'out';
  }

  /**
   * A dive's touch (`CONTACT.diveOut`): `out` is where it was aimed; `edge` how far out on the arms
   * it was met (0 the middle, 1 the fingertips). The less it is controlled, the lower it goes, and
   * along the floor the more it goes the way the diver and the ball (`vin`) were going, turned at random.
   * Off one hand flat on the floor it is a bounce (`CONTACT.pancake`).
   */
  private diveOut(a: Athlete, vin: V3, edge: number, out: V3): void {
    const D = CONTACT.diveOut;
    const rand = this.host.rand;
    const g = BALL.gravity;
    const P = CONTACT.pancake;
    if (a.lunge) {
      // off the back of a hand on the floor: it bounces up a little and carries on, hardly aimed at all
      const turn = (rand() * 2 - 1) * P.turn;
      const x = lerp(vin.x * P.carry + a.vel.x * P.body, out.x, P.control);
      const z = lerp(vin.z * P.carry + a.vel.z * P.body, out.z, P.control);
      out.x = x * Math.cos(turn) - z * Math.sin(turn);
      out.z = x * Math.sin(turn) + z * Math.cos(turn);
      out.y = Math.sqrt(2 * g * lerp(P.up[0], P.up[1], rand()));
      return;
    }
    const k = diveControl(edge);
    const aimUp = out.y > 0 ? (out.y * out.y) / (2 * g) : 0;
    const up = lerp(lerp(D.barely[0], D.barely[1], rand()), aimUp, k);
    const nx = a.vel.x * D.body - vin.x * D.rebound;
    const nz = a.vel.z * D.body - vin.z * D.rebound;
    const hx = lerp(nx, out.x, k);
    const hz = lerp(nz, out.z, k);
    const turn = (rand() * 2 - 1) * D.turn * (1 - k);
    out.x = hx * Math.cos(turn) - hz * Math.sin(turn);
    out.z = hx * Math.sin(turn) + hz * Math.cos(turn);
    out.y = Math.sqrt(2 * g * up);
  }

  /**
   * A ball sent over the net coming in fast (`CONTACT.overControl`; in Mini Rally only ever the
   * third): part of it comes off the arms the way it bounces off a platform turned to the aim `out`
   * (the part into it back at `rebound`, the part across it on at `slide`), not where it was aimed.
   * A ball already going the aim's way (a team-mate's shank on from behind, toward the net) has
   * nothing to bounce off: that part carries on. How fast is its speed across the floor: a ball
   * falling fast fell from high, the one a passer has the most time to get under and angle the
   * platform to.
   */
  private overControl(vin: V3, out: V3): void {
    const O = CONTACT.overControl;
    const across = Math.hypot(vin.x, vin.z);
    const loss = O.loss * clamp01((across - O.easy) / (O.hard - O.easy));
    if (loss <= 0 || !platformBounce(vin, out, O.rebound, O.slide, this._bounce)) return;
    blendInto(out, this._bounce, loss);
  }

  /**
   * No pass leaves the arms faster than the body can send it (`CONTACT.passPower`): by form, less
   * from a platform down at the floor (met at height `y`), plus some of the ball's own speed. Faster than
   * that, it goes the same way, slower.
   */
  private passPower(a: Athlete, form: PassForm, y: number, incoming: number, out: V3): void {
    const P = CONTACT.passPower;
    const base = form === 'dive' ? P.dive : form === 'side' || form === 'high' ? P.side : form === 'hands' ? P.hands : P.platform;
    // (0 with the ball at the floor, 1 at the height a hard one is met at)
    const stand = lowPlatform(a);
    const legs = form === 'dive' ? 1 : lerp(P.low, 1, clamp01((y - a.pos.y - CONTACT.diveLow) / (stand - CONTACT.diveLow)));
    const most = base * legs + P.rebound * incoming;
    const sp = Math.hypot(out.x, out.y, out.z);
    if (sp <= most) return;
    const k = most / sp;
    out.x *= k;
    out.y *= k;
    out.z *= k;
  }

  /**
   * How much of a ball off their block the coverer controls (0 to `CONTACT.covered.best`): less the
   * harder it comes, off a platform not set in time, off its edge (`off`: 0 the middle, 1 the rim),
   * with the feet still moving (`moving`: 0-1 of a full run), reaching to the side or diving.
   * `best`: the most there is to control (a stuff kept up: `CONTACT.covered.stuff.best`).
   */
  coverControl(incoming: number, grade: Grade, off: number, moving: number, form: PassForm, best = CONTACT.covered.best): number {
    const C = CONTACT.covered;
    const hard = clamp01((incoming - C.easy) / (C.hard - C.easy));
    const timed = grade === 'Perfect' || grade === 'Good' ? 1 : C.late;
    const reach = form === 'side' || form === 'high' || form === 'dive' ? C.reach : 1;
    return best * (1 - hard) * timed * (1 - C.edge * clamp01(off)) * (1 - C.moving * clamp01(moving)) * reach;
  }

  /** a shanked pass or dig: off the arms sideways and up, still going the way it came, and slower */
  private shank(a: Athlete, act: Action, incoming: number, t: number): void {
    const h = this.host;
    const ball = h.ball;
    const bp = ball.pos;
    const bv = ball.vel;
    const hv = Math.hypot(bv.x, bv.z) || 1;
    const turn = (h.rand() * 2 - 1) * CONTACT.shankTurn;
    const dx = (bv.x / hv) * Math.cos(turn) - (bv.z / hv) * Math.sin(turn);
    const dz = (bv.x / hv) * Math.sin(turn) + (bv.z / hv) * Math.cos(turn);
    const sp = incoming * lerp(CONTACT.shankSpeed[0], CONTACT.shankSpeed[1], h.rand());
    const up = lerp(0.5, 1.2, h.rand());
    const out = { x: dx * Math.cos(up) * sp, y: Math.sin(up) * sp, z: dz * Math.cos(up) * sp };
    ball.hit(out, { x: (h.rand() - 0.5) * 10, y: 0, z: (h.rand() - 0.5) * 10 }, 0, t);
    ball.lastTouch = { athlete: a, kind: 'dig', t, side: a.side };
    a.lastTouchT = t;
    act.resolved = true;
    act.contactT = t;
    act.grade = 'Late';
    act.note = 'Shanked';
    act.contactPoint.set(bp.x, bp.y, bp.z);
    h.emitContact({
      athlete: a,
      kind: 'dig',
      form: act.form,
      incoming,
      grade: 'Late',
      note: 'Shanked',
      speed: sp,
      point: new THREE.Vector3(bp.x, bp.y, bp.z),
      quality: 0,
      perfect: false,
      tip: false,
      target: new THREE.Vector3(bp.x + dx * 4, 0, bp.z + dz * 4),
    });
  }

  /** should the right button set (ball dropping onto us from our own side) */
  wantsSet(a: Athlete): boolean {
    const h = this.host;
    if (!this.ballIncoming(a)) return a.role === 'S';
    const ball = h.ball;
    const c = this.setCatch(a);
    const lt = ball.lastTouch;
    const friendly = !lt || lt.side === a.side || lt.kind === 'feed';
    if (!c) {
      // it has just come down through the hands: still a (late) catch while it is within reach,
      // and on our side (a pass gone over the tape is theirs: block)
      const P = this.handsPoint(a, this._p);
      const bp = ball.pos;
      return (
        friendly &&
        ball.vel.y < 0 &&
        (bp.z * a.side > 0 || this.overTape(bp, a.side)) &&
        Math.hypot(bp.x - P.x, bp.y - P.y, bp.z - P.z) < this.setReach(a)
      );
    }
    if (c.t - h.simTime > CONTACT.setLook) return false;
    // it reaches the hands over their side (our pass went over): block. Short of that it is ours,
    // even tight to the net or dropping back down it after hitting the net, and so is one over the
    // tape but not yet wholly past it (one hand: oneHandBall)
    if (c.at.z * a.side <= 0 && !this.overTape(c.at, a.side)) return false;
    const near = Math.hypot(c.at.x - a.pos.x, c.at.z - a.pos.z) < 2.5;
    return near && friendly;
  }

  /**
   * Should the right button take the ball with the hands (`CONTACT.handsPass`, LemonPhase's rule in #235): a first ball coming
   * down through `a`'s hands' height, off the net? Asked after `wantsSet`: a ball from our own side, or a drill's feed, is
   * a set. Near the net it is a block.
   */
  wantsHands(a: Athlete): boolean {
    const h = this.host;
    const K = CONTACT.handsPass;
    if (a.state !== 'ground' && a.state !== 'land') return false;
    if (a.pos.z * a.side <= K.netClear || !this.ballIncoming(a) || h.ball.dead) return false;
    const lt = h.ball.lastTouch;
    if (!lt || lt.kind === 'feed' || !this.firstBall(a)) return false;
    if (lt.kind === 'serve') return true;
    const pred = h.ball.ensurePrediction(h.env);
    const t = pred.descendThrough(a.pos.y + a.height + HANDS_UP, h.simTime);
    if (t < 0 || t - h.simTime > CONTACT.setLook) return false;
    const at = pred.posAt(t, this._b);
    return at.z * a.side > K.netClear && Math.hypot(at.x - a.pos.x, at.z - a.pos.z) < K.near;
  }

  /** over their side of the net and no ball for one hand there: met where it is, it is theirs */
  private pastNet(p: V3, side: 1 | -1): boolean {
    return p.z * side <= 0 && !this.overTape(p, side);
  }

  /**
   * Your set of a ball at `p` is one-handed: it is over the tape, and you are the one setting the
   * middle (a backup has the pins only, and sets the ball as a backup does)
   */
  private oneHandFor(a: Athlete, p: V3, opts: SetOption[]): boolean {
    return this.overTape(p, a.side) && opts.some((o) => o.key === 'MB');
  }

  /** a one-hand ball (oneHandBall) up over the tape: below it, a ball past the net is on their side of it */
  private overTape(p: V3, side: 1 | -1): boolean {
    return oneHandBall(p, side) && p.y > this.host.env.netTop;
  }

  /**
   * A ball our team has set or attacked: a hitter's to hit, not a setter's to set. It gets no setter
   * cues and no set slow-mo (setPreview) until you press to set it, but the right button still sets
   * it (wantsSet): an overhand third ball over the net is legal and common off a bad set.
   */
  private oursToHit(a: Athlete): boolean {
    const lt = this.host.ball.lastTouch;
    return !!lt && lt.side === a.side && (lt.kind === 'set' || lt.kind === 'spike' || lt.kind === 'tip');
  }

  /** how far from the hands point a set can still be played */
  setReach(a: Athlete): number {
    return CONTACT.setRadius + this.setAssist(a) * 0.2;
  }

  /**
   * The ball each athlete's set press was for (one press per ball). A `Map`, not a `WeakMap`: a
   * flashback (`Snapshot`) puts a map back and cannot see into a weak one, and going back to before
   * your press on the same ball must let you press again (#62). There are a dozen athletes.
   */
  private setPressFor = new Map<Athlete, unknown>();

  /**
   * RMB as the ball drops onto `a` (at `t`, the frame's time): the catch. One press per ball: a
   * second press for the same ball does nothing, so your catch is your catch (no spamming).
   */
  pressSet(a: Athlete, t: number): void {
    const lt = this.host.ball.lastTouch;
    if (this.setPressFor.has(a) && this.setPressFor.get(a) === lt) return;
    this.setPressFor.set(a, lt);
    a.startAction('set', t);
  }

  /** the set difficulty in play */
  setLevel(): SetLevel {
    return this.host.setLevel?.() ?? 'easy';
  }

  /** how much wider the set's windows are: a set by feel (no timing cues) is graded more kindly */
  setWider(): number {
    return this.host.setByFeel?.() ? ASSIST.setByFeel : 1;
  }

  /** how much `a`'s set is helped (Settings: Set aim assist) */
  setAssist(a: Athlete): number {
    return this.host.setAssist?.(a) ?? this.host.aimAssist(a);
  }

  /**
   * RMB set, timed like a jump shot, one press per ball (UserActions). The press is the catch,
   * graded against the ball reaching the hands; the ball then loads in the hands while the bar
   * fills, and the release is the push, graded against the top of the bar (setLoad after the
   * catch) in a window sized by the touch (feet, catch, centring, the set's difficulty) and the
   * level. Released before the ball came, the push meets it as it arrives (far too early);
   * held on past the bar, it is a lift.
   */
  trySet(a: Athlete, act: Action): boolean {
    const h = this.host;
    const ball = h.ball;
    const t = h.simTime;
    if (act.absorbing) {
      // the whistle with the ball in the hands (a fault a drill calls): they let it go, and nothing
      // is set or graded (`BallEntity.dead`)
      if (ball.dead) {
        act.resolved = true;
        act.absorbing = false;
        act.held = false;
        return false;
      }
      if (!act.held) return this.pushSet(a, act, act.releaseT);
      // setting by feel every window is wider, the hold too: a late good set is never a lift
      if (t - act.arriveT - TIMING.setLoad >= TIMING.setHoldMax * this.setWider()) return this.liftSet(a, act, t);
      // the ball loads in the hands
      this.sendsTo(a, act);
      this.loadInHands(a, t, act.oneHand === 'dump');
      return false;
    }
    if (!this.ballIncoming(a)) return false;
    const bp = ball.pos;
    // (the dump at the top of a jump: the hand is up at full reach, and the ball is met there)
    const dumpUp = this.dumpHand(a, bp);
    const P = this.handsPoint(a, this._p);
    P.y += dumpUp;
    // the moment the ball reaches the hands, re-read while it comes down (the setter moves under it, or goes up for it)
    const c = this.setCatch(a);
    if (c) {
      act.idealT = c.t;
      // (a ball coming over the net: the net hand goes up for it alone; the view draws it)
      act.oneHand = c.dump ? 'dump' : this.oneHandFor(a, c.at, h.setOptions(a)) ? (act.oneHand === 'back' ? 'back' : 'front') : undefined;
    }
    const r = this.setReach(a);
    const d = Math.hypot(bp.x - P.x, bp.y - P.y, bp.z - P.z);
    if (d > r || ball.vel.y > 0.5) {
      act.minD = 1e9;
      return false;
    }
    // (a ball over the tape is taken as it comes: a moment later it is wholly theirs)
    if (d < act.minD - 1e-4 && d > 0.07 && !this.overTape(bp, a.side)) {
      act.minD = d;
      return false;
    }
    // wholly over their side when it comes to the hands, it is theirs (rule 11.4.1): the press is spent, nothing is set
    if (bp.z * a.side < -R) {
      a.endAction();
      return false;
    }
    // caught. Pressed late, the ball had already passed the hands' height: when, from its speed
    if (act.idealT < 0) act.idealT = bp.y < P.y && ball.vel.y < -0.5 ? t - (P.y - bp.y) / -ball.vel.y : t;
    act.minD = Math.min(d, act.minD);
    act.arriveT = t;
    act.catchErr = act.t0 - act.idealT;
    // the touch is fixed at the catch, for the set you are giving now
    const level = this.setLevel();
    const opts = h.setOptions(a);
    act.oneHand = undefined;
    if (opts.length) {
      const best = this.chooseSetOption(a, opts, bp);
      const one = this.oneHandFor(a, bp, opts) || (!!best.dump && dumpUp > 0);
      const shape = setShape(a.pos, a.side, best.fast ?? false, dumpUp > 0 && best.dump ? CONTACT.dump.window : best.window, a.ai.semiAs);
      const wider = this.setWider();
      act.touch = setTouch(a.stillT, act.catchErr, act.minD, r, shape, level, this.airBalance(a), wider);
      act.pressure = this.setterPressure(a, best.target, false);
      const w = setWindow(act.touch, level, wider);
      act.green = w.green;
      act.good = w.good;
      if (one) {
        act.oneHand = best.dump ? 'dump' : oneHandKind(bp, best.target, a.yaw);
        if (!best.dump) {
          // one hand: graded on the catch, the middle's green or a sliver of it to a pin
          const ow = this.oneHandWindow(best, level, wider);
          act.green = ow.green;
          act.good = ow.good;
        }
      }
    }
    // a ball over the tape is not caught: it leaves the net hand as you press, never held. (A dump is
    // the setter's own ball, on their side and over the tape in one hand: it loads there like any set)
    if (act.oneHand && act.oneHand !== 'dump') {
      act.held = false;
      return this.pushSet(a, act, t);
    }
    act.absorbing = true;
    if (!act.held) return this.pushSet(a, act, act.releaseT);
    this.sendsTo(a, act);
    this.loadInHands(a, t, act.oneHand === 'dump');
    return false;
  }

  /** the set in `a`'s hands is for the option they have picked as it stands now (`Action.sendTo`) */
  private sendsTo(a: Athlete, act: Action): void {
    const opts = this.host.setOptions(a);
    if (!opts.length) return;
    const { x, z } = this.chooseSetOption(a, opts, this.host.ball.pos).target;
    act.sendTo = { x, z };
  }

  /**
   * Held past the push (TIMING.setHoldMax): the ball has come to rest in the hands, and the
   * referee calls a lift (a held ball). It drops out of the hands, no set goes, and the point is
   * the other team's: the touch carries `fault: 'lift'` for the mode to end the rally.
   */
  private liftSet(a: Athlete, act: Action, t: number): boolean {
    const h = this.host;
    const bp = h.ball.pos;
    const err = t - (act.arriveT + TIMING.setLoad);
    const note = 'LIFT · held too long';
    h.ball.lastTouch = { athlete: a, kind: 'set', t, side: a.side };
    a.lastTouchT = t;
    act.resolved = true;
    act.absorbing = false;
    act.held = false;
    act.contactT = t;
    act.airborne = !a.grounded;
    act.err = err;
    act.grade = 'Miss';
    act.note = note;
    act.contactPoint.set(bp.x, bp.y, bp.z);
    this.lastSet = null;
    // (the bar shows the release past its top)
    this.lastSetResult = act.touch
      ? {
          athlete: a,
          t,
          grade: 'Miss',
          green: false,
          quality: 0,
          err,
          window: act.green,
          good: act.good,
          pips: setPips(act.touch, true),
          held: false,
        }
      : null;
    h.emitContact({
      athlete: a,
      kind: 'set',
      grade: 'Miss',
      note,
      speed: 0,
      point: new THREE.Vector3(bp.x, bp.y, bp.z),
      quality: 0,
      perfect: false,
      tip: false,
      target: new THREE.Vector3(bp.x, 0, bp.z),
      fault: 'lift',
    });
    return true;
  }

  /** the ball loads in the hands: it gives with them (less in one hand at full stretch: a dump), and travels with a setter in the air */
  private loadInHands(a: Athlete, t: number, dump = false): void {
    const air = a.state === 'air';
    this.host.ball.hit(
      { x: air ? a.vel.x : 0, y: -(dump ? CONTACT.dump.give : TIMING.setAbsorbSpeed), z: air ? a.vel.z : 0 },
      { x: 0, y: 0, z: 0 },
      0,
      t,
    );
  }

  /**
   * The option the setter is sending. The user's keys are the only pick: with no key (or a pick
   * that is off, as the quick is off a bad pass) it is the outside, never where they look. An AI
   * setter sends the one closest to its aim (aiAim); so does the user where a mode has no
   * setter's keys (Free Play: three unkeyed targets).
   */
  private chooseSetOption(a: Athlete, opts: SetOption[], from: V3): SetOption {
    const one = a.isUser ? this.oneHandOption(a, opts, from) : null;
    if (one) return one;
    const key = this.host.setPick?.(a);
    const picked = key ? opts.find((o) => o.key === key) : undefined;
    if (picked) return picked;
    const outside = a.isUser ? opts.find((o) => o.key === DEFAULT_PICK) : undefined;
    if (outside) return outside;
    const aimYaw = a.isUser ? this.userAimYaw(a) : yawFromDir(a.aiAim.x - from.x, a.aiAim.z - from.z);
    let best = opts[0];
    let bestD = 1e9;
    for (const o of opts) {
      const oy = yawFromDir(o.target.x - from.x, o.target.z - from.z);
      const dd = Math.abs(wrapAngle(oy - aimYaw));
      if (dd < bestD) {
        bestD = dd;
        best = o;
      }
    }
    return best;
  }

  /** your one-hand set's windows (graded on the catch): a share of the level's best green to the middle, a sliver of it to a pin (CONTACT.oneHand) */
  private oneHandWindow(o: SetOption, level: SetLevel, wider: number): SetWindow {
    const O = CONTACT.oneHand;
    const green = Math.max(O.minGreen, SET_LEVELS[level].green[0] * O.share * (o.key === 'MB' ? 1 : O.pinWindow)) * wider;
    return { green, good: green * SET_LEVELS[level].goodMul };
  }

  /**
   * How many keys you had pressed when this ball first showed as a one-hand ball: a press after it
   * is a pin you chose. A `Map` so that a flashback puts it back, as `setPressFor`.
   */
  private oneHandPick = new Map<Athlete, { touch: unknown; presses: number }>();

  /**
   * Per step, for a player: the first step this ball reads as one for your one hand (its catch over
   * the tape), note how many keys you had pressed. Read from the step, not the preview a frame
   * draws, so when it is noted does not depend on the frame rate, and a run with no previews (an
   * autopilot, a headless run) notes it too.
   */
  private watchOneHand(a: Athlete): void {
    const h = this.host;
    if (!h.setPresses || !this.ballIncoming(a)) return;
    const touch = h.ball.lastTouch;
    if (!touch || touch.side !== a.side || this.oneHandPick.get(a)?.touch === touch) return;
    const c = this.setCatch(a);
    if (!c || !this.oneHandFor(a, c.at, h.setOptions(a))) return;
    this.oneHandPick.set(a, { touch, presses: h.setPresses(a) });
  }

  /**
   * Your set off a ball over the net (oneHandBall): the game picks the middle for you, whatever they
   * run. A pin only if you picked one once the ball was over: a key pressed after it showed as one
   * (watchOneHand), the picked hitter's key again too (Keep my pick leaves the pick as it was).
   * Null: a two-hand ball, or no middle to set.
   */
  private oneHandOption(a: Athlete, opts: SetOption[], from: V3): SetOption | null {
    if (!this.oneHandFor(a, from, opts)) return null;
    const h = this.host;
    const m = this.oneHandPick.get(a);
    const after = !!m && m.touch === h.ball.lastTouch && (h.setPresses?.(a) ?? 0) > m.presses;
    const key = after ? (h.setPick?.(a) ?? null) : null;
    const picked = key ? opts.find((o) => o.key === key) : undefined;
    return picked ?? opts.find((o) => o.key === 'MB') ?? null;
  }

  /** the push: grade the release `releaseT` against the top of the bar and send the set (or the dump, over the net) */
  private pushSet(a: Athlete, act: Action, releaseT: number): boolean {
    const h = this.host;
    const ball = h.ball;
    const t = h.simTime;
    const bp = ball.pos;
    const from = { x: bp.x, y: bp.y, z: bp.z };
    const opts = h.setOptions(a);
    if (!opts.length) {
      a.endAction();
      return false;
    }
    const best = this.chooseSetOption(a, opts, from);
    // (one hand on a ball over the tape: no load, the catch is the push)
    const err = act.oneHand && act.oneHand !== 'dump' ? act.catchErr : releaseT - (act.arriveT + TIMING.setLoad);
    const level = this.setLevel();
    const wider = this.setWider();
    const touch =
      act.touch ??
      setTouch(
        a.stillT,
        act.catchErr,
        act.minD,
        this.setReach(a),
        setShape(a.pos, a.side, !!best.fast, best.window, a.ai.semiAs),
        level,
        this.airBalance(a),
        wider,
      );
    const win: SetWindow = act.touch ? { green: act.green, good: act.good } : setWindow(touch, level, wider);
    const g = gradeRelease(err, win);
    const miss = setMiss(g);
    // along the set: early comes up short, late goes flat and long; then the spread
    const dx = best.target.x - from.x;
    const dz = best.target.z - from.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const n1 = gauss(h.rand);
    const n2 = gauss(h.rand);
    const n3 = gauss(h.rand);
    // (off the net the distance and the trouble you were in are the least it misses by, a green
    // release too, as an AI setter's: setSpread)
    const H = CONTACT.highSet;
    const far = (best.far ?? 0) * highMiss(len, act.pressure);
    const tgt = {
      x: best.target.x + (dx / len) * miss.shift + n1 * setSpread(miss.spread, far),
      y: best.target.y,
      z: best.target.z + (dz / len) * miss.shift + n2 * setSpread(miss.spread * 0.5, far * H.depth),
    };
    if (far > 0) tgt.z = a.side * Math.max(H.netRoom, a.side * tgt.z);
    const out = { x: 0, y: 0, z: 0 };
    if (best.dump && act.oneHand && this.overNet(from)) {
      // one hand over the tape: the flattest way to their floor that clears the tape, as fast as a
      // push goes (`CONTACT.dump`). One only good comes off the hand looser, higher over the tape;
      // an early or late one is not lifted over it at all, and the net decides
      const D = CONTACT.dump;
      const clean = g.grade === 'Perfect' || g.grade === 'Good';
      const over = clean ? D.clear + D.loose * g.frac : D.clear - miss.apexDrop;
      solveFlat(from, tgt, h.env.netTop + R + over, D.speed, D.time, { x: 0, y: 0, z: 0 }, out);
    } else if (best.dump) {
      // two hands, under the tape: up and over the net to their floor. A green or a good one is
      // lifted until it clears the tape; an early or late one comes off the hands low, and the net decides
      const zero = { x: 0, y: 0, z: 0 };
      const clean = g.grade === 'Perfect' || g.grade === 'Good';
      let apex = Math.max(from.y + 0.1, best.apex - miss.apexDrop + n3 * miss.spread * 0.4);
      for (let i = 0; i < 8; i++) {
        solveApex(from, tgt, apex, zero, out);
        const c = clean ? netClearance(from, out, zero) : null;
        if (!c || c.y >= h.env.netTop + R + CONTACT.dump.clear) break;
        apex += 0.1;
      }
    } else if (best.time) {
      const time = best.time * (1 + n3 * miss.spread * 0.3) * (g.grade === 'Late' ? 0.9 : 1);
      solveFixedTime(from, tgt, Math.max(0.15, time), { x: 0, y: 0, z: 0 }, out);
    } else {
      // (one hand to a pin: a short ball, never a high one)
      const top = act.oneHand ? oneHandApex(best) : best.apex;
      const apex = Math.max(tgt.y + 0.15, top - miss.apexDrop + n3 * setSpread(miss.spread * 0.6, far * H.height));
      solveApex(from, tgt, Math.max(from.y + 0.1, apex), { x: 0, y: 0, z: 0 }, out);
    }
    ball.hit(out, { x: 0, y: 0, z: 0 }, 0, t);
    // a dump is an attack: their defence reads it as a tip
    const kind = best.dump ? 'tip' : 'set';
    ball.lastTouch = { athlete: a, kind, t, side: a.side };
    a.lastTouchT = t;
    const note = setNote(err, g, touch, act.oneHand ? `One hand · ${best.label}` : best.label);
    act.resolved = true;
    act.absorbing = false;
    act.held = false;
    act.contactT = t;
    act.airborne = !a.grounded;
    act.err = err;
    act.grade = g.grade;
    act.note = note;
    act.contactPoint.set(bp.x, bp.y, bp.z);
    this.lastSet = best;
    const quality = setQuality(g);
    this.lastSetResult = {
      athlete: a,
      t,
      grade: g.grade,
      green: g.grade === 'Perfect',
      quality,
      err,
      window: win.green,
      good: win.good,
      pips: setPips(touch, true),
      held: a.state === 'air' && !best.dump && opts.some((o) => o.dump),
    };
    h.emitContact({
      athlete: a,
      kind,
      grade: g.grade,
      note,
      speed: Math.hypot(out.x, out.y, out.z),
      point: new THREE.Vector3(bp.x, bp.y, bp.z),
      quality,
      perfect: g.grade === 'Perfect',
      tip: !!best.dump,
      target: new THREE.Vector3(tgt.x, tgt.y, tgt.z),
    });
    return true;
  }

  /**
   * The set coming down onto `a`'s hands, then loading in them: for the timing ring and the bar,
   * the set slow-mo and the bot. Before the catch, when it reaches the hands; while it loads,
   * the bar and the windows the touch earned. Not for a ball our team set or attacked (`oursToHit`)
   * until you press to set it: a set coming to a hitter is theirs to hit.
   */
  setPreview(a: Athlete): SetPreview | null {
    const h = this.host;
    const act = a.action?.kind === 'set' ? a.action : null;
    if (act?.resolved) return null;
    const L = SET_LEVELS[this.setLevel()];
    const wider = this.setWider();
    const t = h.simTime;
    const base = {
      catchClean: L.catch * wider,
      catchEdge: (L.catch + TIMING.setCatchLate) * wider,
      pressed: !!act,
      held: act?.held ?? false,
    };
    const opts = h.setOptions(a);
    if (act?.absorbing) {
      const bp = h.ball.pos;
      return {
        ...base,
        tIdeal: act.idealT,
        absorbing: true,
        centreD: 0,
        at: { x: bp.x, y: bp.y, z: bp.z },
        option: opts.length ? this.chooseSetOption(a, opts, bp) : null,
        oneHand: !!act.oneHand,
        green: act.green,
        good: act.good,
        pips: act.touch ? setPips(act.touch, true) : { feet: true, centre: true, catch: true },
        bar: { start: act.arriveT, target: act.arriveT + TIMING.setLoad, green: act.green, good: act.good },
      };
    }
    if (!this.wantsSet(a) || (!act && this.oursToHit(a))) return null;
    const c = this.setCatch(a);
    if (!c) return null;
    const tIdeal = c.t;
    const at = { x: c.at.x, y: c.at.y, z: c.at.z };
    // the hands then: over the feet now, or where a jump under way carries them
    const P = this.handsPoint(a, this._p);
    const carry = a.state === 'air' ? tIdeal - t : 0;
    const centreD = Math.hypot(at.x - P.x - a.vel.x * carry, at.z - P.z - a.vel.z * carry);
    // going up for it (or about to): the feet's share is the jump's balance, as it will be at the catch
    const air = c.feetY > 0 ? { drift: a.state === 'air' ? a.speed : a.speed * a.plantCarry, vy: c.vy } : undefined;
    const option = opts.length ? this.chooseSetOption(a, opts, at) : null;
    // the touch as it stands: feet and centring now, for the set your pick makes it, a clean catch assumed
    const level = this.setLevel();
    const dumpUp = !!option?.dump && c.dump;
    const touch = setTouch(
      a.stillT,
      0,
      centreD,
      this.setReach(a),
      option
        ? setShape(a.pos, a.side, !!option.fast, dumpUp ? CONTACT.dump.window : option.window)
        : { window: 1, fast: false, outOfSystem: false },
      level,
      air,
      wider,
    );
    const one = !!option && !option.dump && this.oneHandFor(a, at, opts);
    const w = one ? this.oneHandWindow(option, level, wider) : setWindow(touch, level, wider);
    // (one hand: the ball it will be, short)
    const shown = one ? { ...option, apex: oneHandApex(option) } : option;
    return {
      ...base,
      tIdeal,
      absorbing: false,
      centreD,
      at,
      option: shown,
      oneHand: one || dumpUp,
      green: w.green,
      good: w.good,
      pips: setPips(touch, false),
      bar: null,
    };
  }

  /** how much trouble a setter is in as the ball reaches their hands (setPressure), for a set to `target` */
  setterPressure(a: Athlete, target: V3, bump: boolean): number {
    const { ball } = this.host;
    const v = ball.vel;
    const w = ball.state.w;
    return setPressure({
      still: a.stillT,
      speed: a.speed,
      turn: wrapAngle(yawFromDir(target.x - ball.pos.x, target.z - ball.pos.z) - a.yaw),
      across: Math.hypot(v.x, v.z),
      spin: Math.hypot(w.x, w.y, w.z),
      bump,
      spun: Math.abs(a.spun),
      off: offNet(ball.pos, a.side),
    });
  }

  /**
   * Where `a` should stand to set the ball now in flight: their feet, with the ball dropping onto
   * the hands (null if it never comes down through hands height on their side). A ball tight to
   * the net, or dropping back down it, is set from as near the net as the feet go.
   */
  setSpot(a: Athlete, out: V3): V3 | null {
    const h = this.host;
    if (!h.ball.inPlay || h.ball.state.rest) return null;
    const c = this.setCatch(a);
    if (!c || (c.at.z * a.side <= 0 && !this.overTape(c.at, a.side))) return null;
    // the hands are in front of the feet (handsPoint)
    const f = dirFromYaw(a.yaw, _f);
    out.x = c.at.x - f.x * HANDS_FWD;
    out.y = 0;
    out.z = a.side * Math.max(FEET_OFF_NET, (c.at.z - f.z * HANDS_FWD) * a.side);
    return out;
  }

  lastSet: SetOption | null = null;
  /** the last set the user pushed: hitters swing better off a good one, and a green beats the block */
  lastSetResult: SetResult | null = null;
  userAimYaw: (a: Athlete) => number = () => 0;

  /** the attack a block is blocking (a team-mate's hands met off the same block still block it) */
  private blockAttack: Touch | null = null;
  /** the last block touch: where on which hand, and how the hand gave (for the debug view and the block sweep) */
  lastBlock: { hit: HandHit; mass: number; rest: number } | null = null;
  /** a copy of the ball to fly ahead on, and what it met (`blockKind`, `landsThisStep`) */
  private readonly _fly = makeBall();
  private readonly _flyEvents: CollisionEvent[] = [];

  /** how far out from the middle of `a`'s block its outside edge is (m), with its aim assist: where a hitter wipes it */
  blockHalfSpan(a: Athlete): number {
    return handsHalfSpan(this.host.aimAssist(a), a.isUser ? 1 : a.ai.blockHands.width);
  }

  /**
   * What a blocker's hands are set by now: the net, its aim assist, the ball it sees coming and the
   * attack it is blocking (one from the other team, or the one a team-mate's hands met first, the
   * same block). The block and what is drawn read the same.
   */
  private blockContext(a: Athlete): HandsContext {
    const h = this.host;
    const lt = h.ball.lastTouch;
    const ours = lt?.kind === 'block' && lt.side === a.side;
    const attack = ours ? this.blockAttack : lt && lt.side !== a.side ? lt : null;
    return { netTop: h.env.netTop, assist: h.aimAssist(a), ballVel: h.ball.active ? h.ball.vel : null, attack };
  }

  /**
   * Once a jump, a blocker's hands push as the other team's attack gets to them (`BLOCK.push`), and
   * the block is over (`BLOCK.flap`): the ball touched or gone by, or none coming on the way down
   */
  private blockPhase(a: Athlete, act: Action, t: number): void {
    if (a.state !== 'air') return;
    const { ball } = this.host;
    const lt = ball.lastTouch;
    const attack = !!lt && lt.side !== a.side && (lt.kind === 'spike' || lt.kind === 'tip');
    // a team-mate's touch of the same attack, which our hands can still meet on its way through (as `tryBlock` has it)
    const chain = !!lt && lt.kind === 'block' && lt.side === a.side && lt.athlete !== a;
    const coming = ball.active && (attack || (chain && t - lt.t <= BLOCK.chain)) && ball.vel.z * a.side > 0;
    // their pass or their set still on their side: their attack is still to come, and a blocker coming
    // down early keeps firm hands for it (only once it has had its chance is the block over)
    const waiting = ball.active && !!lt && lt.side !== a.side && !attack && ball.pos.z * a.side < 0;
    const over =
      (act.resolved && act.contactT > a.takeoffT) ||
      (coming
        ? (ball.pos.z - a.pos.z) * a.side > 0
        : // (a team-mate touched it, and it is not coming on to us: the block is over for both)
          chain || (!waiting && a.vel.y < 0 && a.pos.y < BLOCK.flap.from * a.jumpH));
    if (act.overT <= a.takeoffT && over) act.overT = t;
    // how long until the ball meets the front of the hands, the point of them nearest it (the fingertips
    // over the net): measured to the hands' middle, a step could carry the ball onto the fingers first
    // and the push would start with the touch, the hands still
    let front = Infinity;
    for (const ps of [act.hands, act.arms])
      for (const p of ps ?? [])
        front = Math.min(front, p.c.z * a.side - p.hl * Math.abs(p.u.z) - p.hw * Math.abs(p.w.z) - (BLOCK.thickness / 2) * Math.abs(p.n.z));
    const due = (front - ball.pos.z * a.side - R) / Math.abs(ball.vel.z);
    if (act.pushT <= a.takeoffT && (over || (coming && due < BLOCK.push.lead))) act.pushT = t;
  }

  /**
   * RMB block: the blocker's two hands (src/game/blockHands.ts, `BLOCK`). The ball is touched where
   * its path this step passes within its radius of a hand, and comes off the hand as it met it
   * (src/physics/handContact.ts). What the touch is called is read from where the ball then goes.
   */
  tryBlock(a: Athlete, act: Action): boolean {
    const h = this.host;
    const ball = h.ball;
    if (!ball.inPlay || ball.state.rest || act.resolved || act.slam || this.joust) return false;
    const lt = ball.lastTouch;
    if (!lt || lt.athlete === a) return false;
    const t = h.simTime;
    // one block is one touch: a team-mate's hands can still meet it on its way through
    const chain = lt.kind === 'block' && lt.side === a.side && t - lt.t <= BLOCK.chain;
    if (lt.side === a.side && !chain) return false; // only block the other team's attack
    const bv = ball.vel;
    if (!chain && bv.z * a.side <= 0) return false; // moving away from our court
    const attack = chain ? this.blockAttack : lt;
    if (Math.abs(a.pos.z) > BLOCK.netMax) return false; // must be at the net
    const hands = handPlates(a, act, t, this.blockContext(a));
    if (!hands.length) return false;
    // the ball's path this step (a stand-in ball without its last place: back along its speed)
    const p1 = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    const dt = 1 / SIM.hz;
    const p0 = ball.before ?? { x: p1.x - bv.x * dt, y: p1.y - bv.y * dt, z: p1.z - bv.z * dt };
    const hits: { hit: HandHit; hand: BlockHand }[] = [];
    for (const hand of hands) {
      const m = meetHand(p0, p1, hand, R + BLOCK.thickness / 2, dt, BLOCK);
      if (m) hits.push({ hit: m, hand });
    }
    if (!hits.length) return false;
    hits.sort((x, y) => x.hit.s - y.hit.s);
    const first = hits[0];
    const v = { x: bv.x, y: bv.y, z: bv.z };
    const w = { x: ball.state.w.x, y: ball.state.w.y, z: ball.state.w.z };
    const hv = first.hit.plate.v;
    const impact = Math.abs((v.x - hv.x) * first.hit.N.x + (v.y - hv.y) * first.hit.N.y + (v.z - hv.z) * first.hit.N.z);
    const give = handGive(first.hit, first.hand, impact);
    let hit = first.hit;
    // met both hands (or both forearms) at once, between them: both arms behind it, pushed along both normals
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
    const also = hits.find(
      (o) =>
        o !== first && o.hand.arm === first.hand.arm && o.hand.part === first.hand.part && (o.hit.s - first.hit.s) * len <= BLOCK.together,
    );
    if (also) {
      // the two hands share it by how far the ball presses into each, a little into the touch (by the
      // same rule: mirror-image touches on the two thumbs push the ball straight on)
      const reach = R + BLOCK.thickness / 2;
      const d = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
      const k = BLOCK.together / (Math.hypot(d.x, d.y, d.z) || 1);
      const p = { x: first.hit.p.x + d.x * k, y: first.hit.p.y + d.y * k, z: first.hit.p.z + d.z * k };
      const t1 = touchAt(p, d, first.hand, reach);
      const t2 = touchAt(p, d, also.hand, reach);
      const o1 = Math.max(0, reach - t1.dist);
      const o2 = Math.max(0, reach - t2.dist);
      if (o1 > 0 && o2 > 0) {
        const g2 = handGive(t2, also.hand, impact);
        const w1 = (give.mass * o1) / (o1 + o2);
        const w2 = (g2.mass * o2) / (o1 + o2);
        const N = { x: t1.N.x * w1 + t2.N.x * w2, y: t1.N.y * w1 + t2.N.y * w2, z: t1.N.z * w1 + t2.N.z * w2 };
        const l = Math.hypot(N.x, N.y, N.z) || 1;
        hit = { ...first.hit, N: { x: N.x / l, y: N.y / l, z: N.z / l } };
        const share = Math.min(1, o2 / o1);
        give.rest = (give.rest * give.mass + g2.rest * g2.mass * share) / (give.mass + g2.mass * share);
        give.mass += g2.mass * share;
      }
    }
    if (!bounceOffHand(v, w, hit, give.mass, give.rest, BLOCK.friction)) return false;
    this.lastBlock = { hit, mass: give.mass, rest: give.rest };
    // ---- grade: where in the jump the hands met it (the coach's word; the ball went where the hands sent it)
    const ext = smooth01((t - act.t0) / TIMING.blockArmTime);
    let grade: Grade;
    let note = '';
    if (a.state === 'air' && a.jumpH > 0.1) {
      const hf = a.pos.y / a.jumpH;
      if (hf >= TIMING.blockPerfectHeight && ext > 0.85) grade = 'Perfect';
      else if (hf >= TIMING.blockGoodHeight) grade = 'Good';
      else {
        grade = a.vel.y < 0 ? 'Early' : 'Late';
        note = a.vel.y < 0 ? 'Jumped early' : 'Jumped late';
      }
    } else {
      grade = 'Late';
      note = 'Feet on the floor';
    }
    const rank = GRADE_RANK[grade];
    const where =
      first.hand.part === 'head'
        ? 'head'
        : first.hand.part === 'upper'
          ? 'arms'
          : first.hand.arm
            ? 'forearms'
            : hit.along >= BLOCK.tipsFrom
              ? 'fingertips'
              : hit.across >= BLOCK.tipsFrom
                ? "hand's edge"
                : hit !== first.hit
                  ? 'both hands'
                  : hit.along >= BLOCK.fingers
                    ? 'fingers'
                    : 'palm';
    // the ball where it met the hand, off it at its new speed
    ball.state.p.x = hit.p.x;
    ball.state.p.y = hit.p.y;
    ball.state.p.z = hit.p.z;
    ball.hit(v, w, 0, t);
    this.blockAttack = attack;
    const kind = this.blockKind(a);
    ball.lastTouch = { athlete: a, kind: 'block', t, side: a.side, recycle: kind === 'recycle' };
    a.lastTouchT = t;
    act.resolved = true;
    act.contactT = t;
    act.grade = grade;
    act.note = kind === 'stuff' ? 'Stuff!' : kind === 'soft' ? 'Soft block' : kind === 'recycle' ? 'Off the block' : 'Tooled';
    act.contactPoint.set(hit.q.x, hit.q.y, hit.q.z);
    h.emitContact({
      athlete: a,
      kind: 'block',
      grade,
      note: note || act.note,
      speed: Math.hypot(v.x, v.y, v.z),
      point: new THREE.Vector3(hit.p.x, hit.p.y, hit.p.z),
      touch: new THREE.Vector3(hit.q.x, hit.q.y, hit.q.z),
      // (the serve may not be blocked: the hands met it, and that is the referee's call)
      fault: attack?.kind === 'serve' ? 'serveBlock' : undefined,
      quality: kind === 'stuff' ? (rank === 3 ? 1 : 0.7) : 0.3,
      perfect: kind === 'stuff' && rank === 3,
      tip: false,
      target: new THREE.Vector3(),
      where,
    });
    return true;
  }

  /**
   * What a touch off the block is called, from where the ball now goes (`BLOCK.stuffSpeed`): out
   * (on either side, off the antenna, or over the net outside it) a block-out; in on the hitter's
   * side, driven a stuff, dropped or floated back recycled (their cover's ball); in on the
   * blocker's side a soft block.
   */
  private blockKind(a: Athlete): 'stuff' | 'soft' | 'tool' | 'recycle' {
    const s = copyBall(this.host.ball.state, this._fly);
    const off = Math.hypot(s.v.x, s.v.y, s.v.z);
    const dt = 1 / SIM.hz;
    let z = s.p.z;
    for (let t = 0; t < SIM.predictHorizon; t += dt) {
      this._flyEvents.length = 0;
      stepBall(s, dt, this.host.env, this._flyEvents);
      if (Math.sign(z) !== Math.sign(s.p.z) && z !== 0 && Math.abs(s.p.x) > COURT.antennaX) return 'tool';
      z = s.p.z;
      for (const e of this._flyEvents) {
        if (e.kind === 'antenna' || e.kind === 'board' || e.kind === 'wall' || e.kind === 'post' || e.kind === 'ceiling') return 'tool';
        if (e.kind !== 'floor') continue;
        if (Math.abs(e.x) > COURT.halfWidth || Math.abs(e.z) > COURT.halfLength) return 'tool';
        if (e.z * a.side > 0) return 'soft';
        return off >= BLOCK.stuffSpeed ? 'stuff' : 'recycle';
      }
    }
    return 'soft';
  }

  /**
   * Q: the toss of the serve picked (`SERVE[kind]`, unless the server has their own: the ball
   * appears in the tossing hand and goes `tossHigh` m over the standing reach, `toss` m ahead by
   * the time it is back at the hand)
   */
  /** may `a` toss a serve now (the ball is theirs to serve, and their feet are on the floor) */
  canToss(a: Athlete): boolean {
    return this.host.canServe(a) && a.state === 'ground';
  }

  serveToss(a: Athlete, kind: ServeKind = 'float', own: { toss: number; tossHigh: number } = SERVE[kind]): boolean {
    const { toss: forward, tossHigh: above } = own;
    const h = this.host;
    if (!this.canToss(a)) return false;
    const f = dirFromYaw(a.yaw, _f);
    // the toss goes up in front of the hitting shoulder (a lefty tosses with the right hand to the left)
    const r = a.hitSide(_r);
    const { ahead, out, up } = SERVE.release;
    const p = { x: a.pos.x + f.x * ahead + r.x * out, y: a.pos.y + a.height * up, z: a.pos.z + f.z * ahead + r.z * out };
    // up over the standing reach, drifting forward into the run-up of a jump float or a jump serve
    const apex = a.standReach + above;
    const vy = Math.sqrt(2 * BALL.gravity * (apex - p.y));
    const tUp = vy / BALL.gravity;
    const fwd = forward / (tUp * 2);
    h.ball.launch(p, { x: f.x * fwd + r.x * 0.05, y: vy, z: f.z * fwd + r.z * 0.05 }, { x: 0, y: 0, z: 0 }, 0, h.simTime);
    h.ball.lastTouch = { athlete: a, kind: 'feed', t: h.simTime - 1, side: a.side };
    a.startAction('toss', h.simTime).serve = kind;
    this.serving = a;
    this.serveKind = kind;
    return true;
  }
  /** the athlete whose toss is in the air (next swing is a serve) */
  serving: Athlete | null = null;
  /** which serve that toss was for */
  serveKind: ServeKind = 'float';
}

/**
 * The toss of a serve whose toss button was held `hold` s (`SERVE.hold`): the serve's own toss,
 * lower for a tap and higher the longer the hold, and for a jump float or a jump serve further
 * ahead the higher it goes (`ahead`), to fill its longer time in the air with run-up.
 */
export function tossFor(kind: ServeKind, hold: number): { toss: number; tossHigh: number } {
  const H = SERVE.hold;
  const S = SERVE[kind];
  const high = lerp(H.low, H.high, clamp01(hold / H.full));
  return { toss: S.toss * Math.pow(high, S.ahead), tossHigh: S.tossHigh * high };
}

/** how long the toss button is held for a serve's own toss height (s) */
export function tossGroove(): number {
  const H = SERVE.hold;
  return (H.full * (1 - H.low)) / (H.high - H.low);
}

/** FIVB rule 12.4.3, see `SERVE.foot`: the feet at the hit, or where they left the floor for a jump serve */
export function serveFootFault(a: Athlete): boolean {
  const feet = a.state === 'air' ? a.takeoffPos : a.pos;
  return feet.z * a.side < COURT.halfLength + SERVE.foot || Math.abs(feet.x) > COURT.halfWidth;
}

const _f = new THREE.Vector3();
const _r = new THREE.Vector3();

function downgrade(g: Grade, early: boolean): Grade {
  if (g === 'Perfect') return 'Good';
  if (g === 'Good') return early ? 'Early' : 'Late';
  return g;
}

/** pitch range (radians) that maps onto shallow..deep, per camera */
export function aimPitchRange(fp: boolean): [number, number] {
  // FP: looking at the ball (~+0.5 rad) is a mid-court shot, higher = deeper, lower = sharper,
  // so the natural first-person look keeps the contact (the arm, the sparks) in view.
  // TP looks down at the court from behind.
  return fp ? [-0.25, 1.15] : [-0.75, 0.05];
}
export const AIM_DEPTH: [number, number] = [1.0, 9.6];

/** the camera pitch that aims `depth` m into their court (the inverse of `aimTargetFromLook`'s depth) */
export function aimPitchFor(depth: number, fp: boolean): number {
  const [lo, hi] = aimPitchRange(fp);
  return lerp(lo, hi, clamp01((depth - AIM_DEPTH[0]) / (AIM_DEPTH[1] - AIM_DEPTH[0])));
}

/**
 * Map the camera look onto a floor target: yaw gives the direction, pitch
 * gives how deep into the opponent's court (works from the net or the end line).
 * Depth is measured into their court, not from the hitter, so spikes and serves
 * share one mapping and the reticle is always on their side.
 */
export function aimTargetFromLook(
  fromX: number,
  fromZ: number,
  yaw: number,
  pitch: number,
  fp: boolean,
  side: 1 | -1,
  out: THREE.Vector3,
  soft?: SoftShot,
): THREE.Vector3 {
  const [lo, hi] = aimPitchRange(fp);
  const t = clamp01((pitch - lo) / (hi - lo));
  const dx = -Math.sin(yaw);
  const dz = -Math.cos(yaw);
  const spike = lerp(AIM_DEPTH[0], AIM_DEPTH[1], t);
  // (a tip or a roll goes the same way, and lands short)
  const depth = soft ? softDepth(soft, spike, AIM_DEPTH) : spike;
  const zT = -side * depth;
  if (dz * -side > 0.08 && (zT - fromZ) * dz > 0) {
    const s = (zT - fromZ) / dz;
    out.set(fromX + dx * s, R, zT);
  } else {
    // looking sideways or backwards: just along the look direction
    const dist = lerp(2.4, 11.5, t) * (depth / spike);
    out.set(fromX + dx * dist, R, fromZ + dz * dist);
  }
  out.x = clamp(out.x, -COURT.halfWidth - 3, COURT.halfWidth + 3);
  return out;
}

/** off one hand a set is short, never a high ball: at most CONTACT.oneHand.pinApex over the hitter's hand */
function oneHandApex(o: SetOption): number {
  return Math.min(o.apex, o.target.y + CONTACT.oneHand.pinApex);
}
