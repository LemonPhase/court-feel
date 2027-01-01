import * as THREE from 'three';
import {
  AI,
  BALL,
  BLOCK,
  CONTACT,
  COURT,
  PLAYER,
  SIM,
  TIMING,
  type AiTuning,
  type Hand,
  type PositionId,
  type PositionStats,
  type ServeKind,
} from '../config';
import { BOARD_X, BOARD_Z } from '../physics/ball';
import type { ApproachPlan } from './approach';
import type { HandPlate } from '../physics/handContact';
import { standingReach } from './proportions';
import { bodyStats, type CustomBody } from './body';
import { clearBlockShape, plainShape, type BlockShape, type ShapeTravel } from './blockShape';
import type { DigFall, HighDig } from './digForm';
import { diveSpeedAfter, diveStop } from './dive';
import type { Lunge } from './pancake';
import { diveFront, diverClear } from './diveRoom';
import type { JoustForm } from './joust';
import { duckAt, keepToNet } from './netLimits';
import type { ServeRun } from './serveRun';
import type { SoftShot } from './softShot';
import type { SetTouch } from './setTiming';
import { angleLerp, clamp, clamp01, damp, dirFromYaw, lerp, rightFromYaw, smoothstep, wrapAngle, yawFromDir } from '../core/mathx';
import { hypot2 } from '../physics/hypot';

export type AState = 'ground' | 'load' | 'air' | 'land' | 'dive' | 'hurdle';
export type ActionKind = 'swing' | 'windup' | 'block' | 'pass' | 'set' | 'toss' | 'serve';
export type Grade = 'Perfect' | 'Good' | 'Early' | 'Late' | 'Miss';
/** how a first ball is played: the platform in front, the platform out to one side, overhand, or diving */
export type PassForm = 'platform' | 'side' | 'high' | 'hands' | 'dive';

/** how near (m) the feet come to the centre line: a player stays on their own side of it */
export { FEET_OFF_NET } from './netLimits';

/**
 * A serve about to be tossed, or on its way, as the picture needs it (src/character/serveMotion.ts): the ball is in
 * this player's hands. Said again every step it is true (`at`), so nothing has to take it back. Nothing in the play
 * reads it (docs/adr/0008).
 */
export interface ServeCue {
  kind: ServeKind;
  /** the step (sim time) it was last said */
  at: number;
  /** whose turn it is to serve: a new number each time the serve comes round to this team (one body serves for all six: nobody rotates yet, #3) */
  turn: number;
  /** when the toss goes up, or when the server starts to walk into it (sim time; Infinity: a player's own, nobody knows), and how far (m) there is left to walk */
  tossAt: number;
  walk: number;
  /** a player holds the toss button: for how long (s), -1 while it is up */
  held: number;
  /** the run-up under the toss: when it starts, plants, leaves the floor and meets the ball (sim time), and which way it goes (null: not planned) */
  run: ServeRun | null;
}

/** the run-up and the jump an AI hitter is on, for the animator (hitMotion.ts) */
export interface HitCue {
  /** the step (sim time) it was last said */
  at: number;
  plan: ApproachPlan;
  /** in the air, with the set on its way: when the ball is there to hit (s; null: not known yet, or not its set) */
  meets: number | null;
  /** where our setter plays the ball it is running for (null: not known) */
  from: { x: number; z: number } | null;
  /** they have seen that the set is not theirs */
  lost: boolean;
}

export interface Action {
  kind: ActionKind;
  t0: number;
  held: boolean;
  releaseT: number;
  /** scheduled contact time (swing) */
  contactT: number;
  /** world-space point the hand should meet */
  contactPoint: THREE.Vector3;
  /** a block: the simulation's two hands this step (the -x hand first, from the blocker's side), its two forearms, and how far into its press it is: what is drawn */
  hands?: HandPlate[];
  arms?: HandPlate[];
  press?: number;
  /** ...how far through its push, and how far its wrists have flapped down */
  pushed?: number;
  flap?: number;
  /** a block: when the hands began to push (as the ball got there), and when it was over (its ball touched or gone, or none came): -1 before */
  pushT: number;
  overT: number;
  resolved: boolean;
  /** a set: the feet were off the floor at the touch (a jump set). Undefined until a set is played */
  airborne?: boolean;
  grade: Grade | null;
  /** extra info (tip, power, etc.) */
  tip: boolean;
  /** which soft shot a tip is: over the block (the default) or rolled (src/game/softShot.ts) */
  shot?: SoftShot;
  /** both buttons: a joust, and how the hands go to it (src/game/joust.ts) */
  joust?: JoustForm;
  /** ...with no ball in reach of the hands so far: they are up in front of the body (`CONTACT.joust.open`) */
  open?: boolean;
  /** a joust: when both players had the ball (-1: it never came to that), and whether this one won it */
  heldT?: number;
  won?: boolean;
  /** a tip (or a joust with one arm) with the hand they do not hit with: the ball is on that side of them */
  other?: boolean;
  /** a block that went for a tip to hit it down: when (s), and the hands it does it with (their own left and right) */
  slamT?: number;
  slam?: 'two' | 'left' | 'right';
  /** a soft push straight into the block's hands, to play it off them (a tip with a flat arc) */
  push: boolean;
  /** whiffed swing */
  miss: boolean;
  /** 0..1 progress handled by the animator */
  hand: 'R' | 'L';
  /** aim snapshot */
  aim: THREE.Vector3;
  /** timing error for the grade (s), + = late */
  err: number;
  note: string;
  /** closest ball distance seen so far by a zone contact (pass/set) */
  minD: number;
  /** when that was last looked at (s, sim time) */
  minAt?: number;
  /** swing power 0..1 from how long the wind-up was held */
  charge: number;
  /** an AI serve: how hard it is hit (m/s off the hand), in place of what the grade and the body give */
  pace?: number;
  /** wind-up: the closest approach seen so far for the current ball (time, distance, which touch) */
  idealT: number;
  idealD: number;
  /** ...and to where the other hand would tip it (`other`; the time is -1 until there is one) */
  idealOtherT: number;
  idealOtherD: number;
  idealFor: unknown;
  /** set: caught; the ball loads in the hands (the bar fills) until the push */
  absorbing: boolean;
  /** set: the catch, when the bar starts (-1 before) */
  arriveT: number;
  /** set: the green and good half-windows (s) the touch earned, fixed at the catch */
  green: number;
  good: number;
  /** set: the press against the ball reaching the hands (s, + = late) */
  catchErr: number;
  /** set: the touch, fixed at the catch */
  touch: SetTouch | null;
  /** a set: how much trouble the setter was in at the catch, 0-1 (setPressure) */
  pressure: number;
  /** a pass: the form it is played with (the AI picks overhand; the contact finds a side, high or diving touch) */
  form: PassForm;
  /** a pass: the ball says whether it is the platform or the hands, up to the touch (the player's pass button: `ContactSystem.takesHands`) */
  auto?: boolean;
  /** a pass: the hands and nothing else (the player's right button): a ball under the chin goes by */
  handsOnly?: boolean;
  /** a dig: how the digger goes out of it (`PLAYER.digFall`; null: up again, like out of any pass) */
  fall?: DigFall | null;
  /** a dig over the platform: which arms had it */
  high?: HighDig | null;
  /** a toss: which serve it is for */
  serve?: ServeKind;
  /**
   * a set with one hand. The net hand, for a ball over the net (src/game/oneHand.ts): a push in
   * front or a flick back. Or the dump at the top of a jump (`CONTACT.dump`): the hand away from
   * the net, behind the ball and over it
   */
  oneHand?: 'front' | 'back' | 'dump';
}

/**
 * What a blocker means to do at the net, as its brain has it this step: where along the net it is
 * going (`x`) and when its feet leave the floor (`t`, on the simulation's clock; Infinity: it does not
 * know yet, or is not going up). The animator draws its steps, its crouch and its arm swing into that
 * moment. No effect on what the body does.
 */
export interface BlockPlan {
  x: number;
  t: number;
}

export interface AthleteCmd {
  /** desired world-space move direction (length 0..1) */
  moveX: number;
  moveZ: number;
  sprint: boolean;
  faceYaw: number | null;
}

/** a body on its feet, part-way through a wait (`Athlete.standing`) */
export interface StandingBody {
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  rest: Pick<
    Athlete,
    'yaw' | 'prevYaw' | 'state' | 'stateT' | 'stillT' | 'down' | 'spun' | 'duck' | 'gaitPhase' | 'sprint' | 'carried' | 'time'
  >;
}

let nextId = 1;

/**
 * The share of its top speed a body keeps on a move at an angle to the way it faces: `along` and
 * `across` are the move's parts along its facing (forward > 0) and to its side. Straight ahead is 1,
 * a backpedal `backpedalScale`, a side step `sideScale`; a way between two of them blends their
 * speeds by the share of the way each is (cos² + sin² = 1), so it is never faster than either
 * (before: the shares were cos + sin, up to 1.36 of a straight sprint at 45°, 6.4 m/s at only 15°
 * off it). The AI reads its own speed here too, so what it plans is what its body does.
 */
export function moveScale(along: number, across: number): number {
  const fwdScale = along >= 0 ? 1 : PLAYER.backpedalScale;
  const m2 = along * along + across * across || 1;
  return ((along * along) / m2) * fwdScale + ((across * across) / m2) * PLAYER.sideScale;
}

/**
 * Shared athlete simulation used by the user and every AI player.
 * Pure kinematics (no physics engine): acceleration-limited ground movement,
 * a load -> takeoff -> airborne -> land jump cycle, and action timers that the
 * animator and contact system read.
 */
export class Athlete {
  readonly id = nextId++;
  readonly pos = new THREE.Vector3();
  readonly prevPos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  /** render-interpolated feet position */
  readonly rpos = new THREE.Vector3();
  yaw = 0;
  prevYaw = 0;
  ryaw = 0;
  state: AState = 'ground';
  stateT = 0;
  /** in a dive: how long (s) into it the player is back up (`PLAYER.diveTime`, or the slide to a stop and the get-up) */
  diveUpT: number = PLAYER.diveTime;
  /** in a dive: on one arm, and which (null: on both) */
  lunge: Lunge | null = null;
  /** the dive's slide met the boards or a post (`keepDiverClear`): it goes no further */
  diveBlocked = false;
  /**
   * Where the live ball is, or will come down, when that is past the boards on this athlete's half
   * (set by the simulation every step; null: no ball past them). Only boards it is past are hurdled.
   */
  openBoard: { x: number; z: number } | null = null;
  /** the side (along x) this athlete's team may chase the live ball under the net to (`Simulation.chase`, FIVB 10.1.2), or 0 */
  chaseSide: 1 | -1 | 0 = 0;
  /** a point is on, so the other side of the net is open out wide (`keepToNet`); the simulation sets it every step from `ballLive` */
  pointOn = true;
  /** the side along x the referee's stand is on (`keepToNet`, `diverClear`); the simulation sets it every step (`Simulation.refSide`) */
  refSide: 1 | -1 = 1;
  /** 0..1 how low the body is bent to go under the net out wide (`PLAYER.duck`): drawn by `duckMotion.ts`, and it slows the run */
  duck = 0;
  /** a hurdle under way (`PLAYER.hurdle`): the way it goes over the boards (unit, world x/z), how long (s) it is in the air, which leg leads (-1 left, +1 right) */
  readonly hurdleDir = { x: 0, z: 0 };
  hurdleT = 0;
  hurdleLead: -1 | 1 = 1;
  stats: PositionStats;
  role: PositionId;
  /** court side: +1 (user team, +z) or -1 */
  side: 1 | -1;
  team: 0 | 1;
  isUser = false;
  /**
   * how this player plays when the AI plays them: its team's tuning (a level's numbers, `tuningFor`;
   * docs/adr/0018). Every AI decision about this player reads it, never `AI` itself. Pro by default.
   * Set it before the player's brains are made (`TeamAI.add` does): they take some numbers from it
   * as they are made (a hitter's skill and tip, a setter's accuracy, a blocker's skill, the reads'
   * reaction times, the scout) and read the rest as they play, so a tuning changed later would only
   * be half played. To play someone at another level, add them again (`TeamAI.add`'s `ai`).
   */
  ai: AiTuning = AI;
  /** hitting hand: +1 right, -1 left (only the user's athlete can be a lefty) */
  hand: 1 | -1 = 1;
  height: number;
  standReach: number;
  jumpMax: number;
  cmd: AthleteCmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: null };
  // jump
  loadT = 0;
  loadApproach = 0;
  loadRelease = false;
  /** closing along the net with the jump held (`BLOCK.close`): which way (world x), and for how long (s). null: not */
  closing: { way: 1 | -1; t: number } | null = null;
  /** the plant under way, or the jump off it, is a close's */
  closed = false;
  jumpH = 0;
  takeoffT = 0;
  takeoffY = 0;
  takeoffYaw = 0;
  /** where the feet left the floor on the last jump (a jump serve is judged there) */
  readonly takeoffPos = new THREE.Vector3();
  peakY = 0;
  airT = 0;
  landImpact = 0;
  /** smoothed 0..1 sprint amount (FOV, animation) */
  sprint = 0;
  /** distance-driven gait phase */
  gaitPhase = 0;
  /** step events for sound / footprints */
  onStep: ((a: Athlete, plant: boolean) => void) | null = null;
  onLand: ((a: Athlete, impact: number) => void) | null = null;
  onTakeoff: ((a: Athlete) => void) | null = null;
  action: Action | null = null;
  /** last action for follow-through animation */
  lastAction: Action | null = null;
  /** the ball is in their hands for a serve, or the serve is under way (the animator only) */
  serving: ServeCue | null = null;
  /** the approach to a hit it is on (its brain says, every step; the animator only) */
  hitting: HitCue | null = null;
  /** time this athlete last touched the ball */
  lastTouchT = -10;
  /** how long (s) the feet have been still on the floor (below TIMING.setStillSpeed): a setter who beat the ball to the spot */
  stillT = 0;
  /** how far down in the stance for a pass the legs are, 0..1: it takes a moment (`CONTACT.highDig.sinks`). An AI player is on the way down when `low`, yours when standing still */
  down = 0;
  /** the last forearm pass on the feet: when, and how hard the ball came (0..1): `outOfPass` */
  private passT = -Infinity;
  private passHard = 0;
  /** 0..1: that pass ended on the floor (`PLAYER.digFall`), and the way the lunge goes on: m/s to start with */
  private passDown = 0;
  private goesOn = new THREE.Vector3();
  private goesT = -Infinity;
  /** the body is being carried on by a lunge, not running (`PLAYER.digFall.goOn`) */
  carried = false;
  /** how far (rad, signed) the body has turned lately: each turn fades over CONTACT.highSet.pressure.spunFor s (a setter spinning round to their target) */
  spun = 0;
  /** this athlete jump-sets any pass not out of system: the body goes up by itself (the user's auto jump set, an AI setter; setJump.ts) */
  jumpSets = false;
  /** the plant under way is a set jump's: a hop to this height (m) off the shortest plant (null: an ordinary jump) */
  hopH: number | null = null;
  /** a block's hands reaching sideways from the body (m along the net, world x): a late blocker stretching for the seam */
  reachX = 0;
  /** the shape this player gives the block (null: the plain one), and how far the hands have got (blockShape.ts) */
  blockShape: BlockShape | null = null;
  shapeTravel: ShapeTravel = plainShape();
  /** at the net with a ball to block: what this blocker means to do (its brain says, every step; null: it is not blocking) */
  blockPlan: BlockPlan | null = null;
  /** when the last split step started (the animator hops and lands into a deeper stance; no effect on movement) */
  splitT = -10;
  /** a low stance, 0..1 (set by the AI while it covers its hitter, or waits behind a ball it is sent to pass; the animator eases into it. It also takes an AI player `down`, which is how a hard high ball is dug: `CONTACT.highDig.stands`) */
  low = 0;
  /** the ball on its way is this AI player's to pass or dig: only then do the arms go to a hard one before the press (set by the AI; the animator only) */
  sent = false;
  /** the ball on its way is one for the hands (the AI's choice; for the player, what the pass button would pick now: the animator only, the body waits for it higher) */
  sentHands = false;
  /** a ball is in play, 0..1 (set by the game; the animator's ready stance: `CHARACTER.loose`, no effect on movement) */
  alert = 0;
  /** how far above the hands' spot the arms go up for the ball now coming (m; an AI setter's tight pass, `CONTACT.setReachUp`; the animator only) */
  reachUp = 0;
  /** 'ready' body lean */
  readyAmount = 1;
  /** look target for head IK (set by game) */
  readonly lookAt = new THREE.Vector3(0, 2, 0);
  /** where a player looks instead of at the ball (between points, our own serve: `AI.gaze`; you too, in Mini Rally); null: the ball */
  gaze: { x: number; y: number; z: number } | null = null;
  /** what the arms prepare for while airborne */
  airIntent: 'attack' | 'block' | 'set' | 'neutral' = 'attack';
  /** AI attack / pass target */
  readonly aiAim = new THREE.Vector3(0, 0, -6);
  /** live ball position for reaching (set by the game each frame) */
  ballPos: THREE.Vector3 | null = null;
  /** the live ball's velocity, for the animator only (where to put the hands before the ball arrives) */
  ballVel: { x: number; y: number; z: number } | null = null;
  /** assist nudge velocity in air */
  readonly airNudge = new THREE.Vector3();
  /**
   * Of two team-mates passing each other at the net, whether this one goes round the other (true)
   * or keeps its line (`giveWay`), settled once for the two of them until they are clear. A `Map`
   * on the athlete, so a flashback puts it back with them (a `WeakMap` in a module could not be).
   */
  readonly rounds = new Map<Athlete, boolean>();
  /** fraction of the run's speed kept through the plant (an AI pin hitter going inside keeps more: AI.insideRun) */
  plantCarry: number = PLAYER.plantCarry;
  /** the plant slows the run evenly up to the take-off (an AI hitter's run-up), not all at once */
  plantEven = false;
  /**
   * a run that goes on through its jump (a serve's: `SERVE.run`): it brakes evenly over the plant, at `brake` m/s², and
   * keeps `land` of its speed as it lands. null: a spike's hard plant. It is over once the landing is
   */
  through: { brake: number; land: number } | null = null;
  /** how much of the body's speed along the shot goes into a spike (an AI pin hitter going inside: AI.insideRun) */
  swingCarry = 0;
  jersey = 0;
  name = '';
  number = 0;
  time = 0;

  /**
   * `body`: a custom height / vert / spike power for this position, `hand`: the hitting hand (the
   * user's settings); `stats`: the whole body as given (an AI player at its level of play, `aiStats`)
   */
  constructor(role: PositionId, side: 1 | -1, opts: { height?: number; body?: CustomBody; hand?: Hand; stats?: PositionStats } = {}) {
    this.role = role;
    this.stats = opts.stats ?? bodyStats(role, opts.body);
    this.side = side;
    this.team = side === 1 ? 0 : 1;
    this.hand = handSign(opts.hand);
    this.height = opts.height ?? this.stats.height;
    this.standReach = standingReach(this.height);
    this.jumpMax = this.stats.jump;
    this.yaw = side === 1 ? 0 : Math.PI;
    this.prevYaw = this.ryaw = this.yaw;
  }

  setRole(role: PositionId, body?: CustomBody): void {
    this.role = role;
    this.setBody(body);
  }

  /** apply a custom body (or the position's defaults): height, standing reach, jump and power */
  setBody(body?: CustomBody): void {
    this.stats = bodyStats(this.role, body);
    this.height = this.stats.height;
    this.standReach = standingReach(this.height);
    this.jumpMax = this.stats.jump;
  }

  /**
   * take another athlete's body as is (forward-simulation copies must jump and reach like the real
   * one, with the same hand, and play at its team's tuning: `ai`)
   */
  copyBody(from: Athlete): void {
    this.ai = from.ai;
    this.stats = from.stats;
    this.height = from.height;
    this.standReach = from.standReach;
    this.jumpMax = from.jumpMax;
    this.hand = from.hand;
  }

  /** what standing (or slowing to a stand) changes in this body, to go on from later (`standAs`) */
  standing(): StandingBody {
    const { yaw, prevYaw, state, stateT, stillT, down, spun, duck, gaitPhase, sprint, carried, time } = this;
    const rest = { yaw, prevYaw, state, stateT, stillT, down, spun, duck, gaitPhase, sprint, carried, time };
    return { pos: this.pos.clone(), prevPos: this.prevPos.clone(), vel: this.vel.clone(), rest };
  }

  /** go on from there. Everything a jump, a dive or a hurdle left behind stays as it is */
  standAs(b: StandingBody): void {
    this.pos.copy(b.pos);
    this.prevPos.copy(b.prevPos);
    this.vel.copy(b.vel);
    Object.assign(this, b.rest);
  }

  /** in a jump: its plant, or off the floor */
  get jumping(): boolean {
    return this.state === 'load' || this.state === 'air';
  }

  /** running on the floor, or sliding along it in a dive: a body that can go under the net */
  get canDuck(): boolean {
    return this.state === 'ground' || this.state === 'land' || this.state === 'dive';
  }

  /** a ball that came at `speed` m/s has just been passed with the arms, on the feet; `fall`: how the body goes out of it, met `lat` m to its right */
  passed(t: number, speed: number, fall: DigFall | null = null, lat = 0): void {
    const S = PLAYER.afterPass.speed;
    const F = PLAYER.digFall;
    this.passT = this.isUser ? t - PLAYER.afterPass.yours : t;
    this.passHard = clamp01((speed - S[0]) / (S[1] - S[0]));
    this.passDown = fall && !this.isUser ? smoothstep(F.least, F.down, fall.amount) : 0;
    const G = F.goOn;
    this.goesT = t;
    this.goesOn.set(0, 0, 0);
    if (fall?.way === 'side') {
      const on = smoothstep(F.speed[0], F.speed[1], speed) * Math.min(G.most, G.share * Math.max(0, Math.abs(lat) - G.from));
      rightFromYaw(this.yaw, this.goesOn).multiplyScalar((Math.sign(lat) * 2 * on) / G.time);
    } else if (fall?.way === 'back') {
      dirFromYaw(this.yaw, this.goesOn).multiplyScalar((-2 * G.back * fall.amount) / G.time);
      if (fall.off) this.goesOn.addScaledVector(rightFromYaw(this.yaw, _r), (2 * G.away * fall.off * fall.amount) / G.time);
    }
  }

  /** how far down in the stance the legs will be in `t` s, as it is going now (`down`) */
  downIn(t: number): number {
    const to = this.state === 'ground' ? (this.isUser ? (this.stillT > 0 ? 1 : 0) : this.low) : 0;
    return lerp(this.down, to, damp(CONTACT.highDig.sinks, t));
  }

  /** how much longer (s) this body is on the floor after a dig that ended there (`PLAYER.digFall`); 0: it is up */
  downFor(t: number): number {
    const F = PLAYER.digFall;
    return this.passDown * Math.max(0, (F.still + F.by) / 2 - (t - this.passT));
  }

  /** 0..1: how far out of the last pass the legs are at `t`: 0 still on it, 1 free to run (`PLAYER.afterPass`) */
  outOfPass(t: number): number {
    if (this.passT === -Infinity) return 1;
    const { still, by } = PLAYER.afterPass;
    const F = PLAYER.digFall;
    const down = this.passDown;
    return smoothstep(
      lerp(lerp(still[0], still[1], this.passHard), F.still, down),
      lerp(lerp(by[0], by[1], this.passHard), F.by, down),
      t - this.passT,
    );
  }

  /** how long (s) from `t` the feet are still on the last pass (`PLAYER.afterPass`) */
  passHold(t: number): number {
    const { still } = PLAYER.afterPass;
    return Math.max(0, this.passT + lerp(still[0], still[1], this.passHard) - t);
  }

  /** teleport (no interpolation streak) */
  place(x: number, z: number, yaw?: number): void {
    this.pos.set(x, 0, z);
    this.prevPos.copy(this.pos);
    this.rpos.copy(this.pos);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = this.prevYaw = this.ryaw = yaw;
    this.spun = 0;
    this.settle();
  }

  /** ready for a new rally where it stands: on its feet, nothing left over from the last one */
  settle(): void {
    this.state = 'ground';
    this.stateT = 0;
    this.runDone();
    this.action = null;
    this.lastAction = null;
    this.airNudge.set(0, 0, 0);
    clearBlockShape(this);
    this.hopH = null;
    this.passT = -Infinity;
    this.goesOn.set(0, 0, 0);
    this.blockPlan = null;
    this.closing = null;
  }

  get grounded(): boolean {
    return this.state === 'ground' || this.state === 'land' || this.state === 'load';
  }

  get airborne(): boolean {
    return this.state === 'air';
  }

  /** current horizontal speed */
  get speed(): number {
    return hypot2(this.vel.x, this.vel.z);
  }

  /** can a jump start right now? */
  canJump(): boolean {
    if (this.state === 'ground') return true;
    if (this.state === 'land' && this.stateT > PLAYER.landRecover * 0.6) return true;
    return false;
  }

  /** Space pressed: start the plant / load. Returns false if not possible now. */
  jumpPress(): boolean {
    if (!this.canJump()) return false;
    this.state = 'load';
    this.stateT = 0;
    this.loadT = 0;
    this.loadRelease = false;
    this.hopH = null;
    this.closing = null;
    this.closed = false;
    this.loadApproach = this.speed;
    this.onStep?.(this, true);
    return true;
  }

  /**
   * The jump pressed on the move along the net, going `way`: a block's closing steps (`BLOCK.close`). They
   * run on, and plant when the jump or the way is let go. Off a plant too, if it has only just begun
   * (`BLOCK.close.join`). Returns false if a jump can't start now.
   */
  closePress(way: 1 | -1): boolean {
    const begun = this.state === 'load' && !this.loadRelease && this.hopH === null && this.loadT <= BLOCK.close.join;
    if (!begun && !this.canJump()) return false;
    if (begun) this.state = 'ground';
    this.closing = { way, t: 0 };
    this.loadRelease = false;
    return true;
  }

  /** a step of the closing run: whether it goes on, or they plant here */
  private close(dt: number, time: number): void {
    const c = this.closing;
    if (!c) return;
    const C = BLOCK.close;
    c.t += dt;
    const up = this.loadRelease;
    if (up || c.t >= C.longest || this.cmd.moveX * c.way < C.push) {
      this.jumpPress();
      this.loadRelease = up;
      this.closed = true;
      this.blockPlan = null;
      return;
    }
    // the arms are in the swing: they start up as the feet plant
    if (this.action?.kind === 'block') this.action.t0 = time;
    // what the animator draws the steps into: the latest they can go up
    const left = C.longest - c.t;
    this.blockPlan = { x: this.pos.x + c.way * this.stats.approachSpeed * (left + C.plant), t: time + left + C.plant };
  }

  /** the share of its run a plant leaves this body, as it jumps now */
  get carries(): number {
    return this.closing || this.closed ? BLOCK.close.carry : this.plantCarry;
  }

  /** a set jump: a controlled hop to `h` m, off the shortest plant. Returns false if a jump can't start now. */
  hop(h: number): boolean {
    if (!this.jumpPress()) return false;
    this.hopH = h;
    this.loadRelease = true;
    return true;
  }

  /** the take-off speed that peaks (with the apex hang) at `H` m */
  static takeoffSpeed(H: number): number {
    const b = PLAYER.apexBand;
    return Math.sqrt(Math.max(2 * BALL.gravity * H + b * b * (1 - 1 / PLAYER.apexGravityScale), b * b + 0.01));
  }

  jumpRelease(): void {
    if (this.state === 'load' || this.closing) this.loadRelease = true;
  }

  /** stopping at the plant instead of going up (an AI hitter that saw the set go to someone else) */
  pullUp(): void {
    if (this.state !== 'load') return;
    this.state = 'ground';
    this.stateT = 0;
    this.loadRelease = false;
    this.runDone();
  }

  /** standing jump height as a function of load and approach */
  computeJumpHeight(): number {
    return this.jumpHeightFor(this.loadApproach, this.loadT);
  }

  /** ...of a jump planted at `approach` m/s and loaded for `loadT` s */
  jumpHeightFor(approach: number, loadT: number): number {
    const st = this.stats;
    const appr = clamp01(approach / (st.approachSpeed * 0.85));
    const load = clamp01((loadT - PLAYER.loadMin) / (PLAYER.loadMax - PLAYER.loadMin));
    const f = st.standingJumpFrac + (1 - st.standingJumpFrac) * (PLAYER.jumpFromApproach * appr + PLAYER.jumpFromLoad * load);
    return this.jumpMax * clamp01(f);
  }

  /** down again: the next plant is an ordinary one (`through`) */
  private runDone(): void {
    if (!this.through) return;
    this.through = null;
    this.plantCarry = PLAYER.plantCarry;
  }

  private takeoff(): void {
    const H = this.hopH ?? this.computeJumpHeight();
    this.hopH = null;
    // the takeoff speed is solved so the peak (with apex hang) equals H
    this.vel.y = Athlete.takeoffSpeed(H);
    this.jumpH = H;
    this.state = 'air';
    this.stateT = 0;
    this.takeoffT = this.time;
    this.takeoffYaw = this.yaw;
    this.takeoffY = this.pos.y;
    this.takeoffPos.copy(this.pos);
    this.peakY = this.pos.y;
    this.airT = 0;
    this.onTakeoff?.(this);
  }

  /** current jump progress 0..1 relative to this jump's planned height */
  get jumpFrac(): number {
    if (this.state !== 'air' || this.jumpH <= 0) return 0;
    return clamp01(this.pos.y / this.jumpH);
  }

  /** gravity with a little apex hang */
  static gravityAt(vy: number): number {
    return Math.abs(vy) < PLAYER.apexBand ? BALL.gravity * PLAYER.apexGravityScale : BALL.gravity;
  }

  /** predict airborne feet position dt seconds ahead (ignores nudges) */
  predictAir(dt: number, out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.pos);
    if (this.state !== 'air') {
      out.x += this.vel.x * dt;
      out.z += this.vel.z * dt;
      return out;
    }
    let vy = this.vel.y;
    let y = this.pos.y;
    const h = 1 / 240;
    let t = 0;
    while (t < dt - 1e-9) {
      const st = Math.min(h, dt - t);
      vy -= Athlete.gravityAt(vy) * st;
      y += vy * st;
      t += st;
      if (y <= 0) {
        y = 0;
        break;
      }
    }
    out.x += this.vel.x * dt;
    out.z += this.vel.z * dt;
    out.y = y;
    return out;
  }

  /** time (s from now) to the jump apex, or 0 */
  timeToApex(): number {
    if (this.state !== 'air' || this.vel.y <= 0) return 0;
    let vy = this.vel.y;
    let t = 0;
    while (vy > 0 && t < 2) {
      vy -= Athlete.gravityAt(vy) / 240;
      t += 1 / 240;
    }
    return t;
  }

  step(dt: number, time: number): void {
    this.time = time;
    this.prevPos.copy(this.pos);
    this.spun = (this.spun + wrapAngle(this.yaw - this.prevYaw)) * Math.exp(-dt / CONTACT.highSet.pressure.spunFor);
    this.prevYaw = this.yaw;
    this.stateT += dt;
    // (read once: nothing changes the velocity before the move below does)
    const speed = this.speed;
    this.stillT = this.state === 'ground' && speed < TIMING.setStillSpeed ? this.stillT + dt : 0;
    this.down = this.downIn(dt);
    const st = this.stats;
    const cmd = this.cmd;

    this.turn(dt, time);
    this.close(dt, time);

    // ---- horizontal movement
    if (this.state === 'ground' || this.state === 'land') {
      let mx = cmd.moveX;
      let mz = cmd.moveZ;
      const mlen = hypot2(mx, mz);
      if (mlen > 1) {
        mx /= mlen;
        mz /= mlen;
      }
      // direction-dependent top speed relative to facing
      const fwd = dirFromYaw(this.yaw, _f);
      const right = rightFromYaw(this.yaw, _r);
      const lf = mx * fwd.x + mz * fwd.z;
      const lr = mx * right.x + mz * right.z;
      const top = cmd.sprint ? st.approachSpeed : st.shuffleSpeed;
      // (closing, the hips are turned into the run)
      let topSpeed = this.closing ? st.approachSpeed : top * moveScale(lf, lr);
      if (this.state === 'land' && !this.through) topSpeed *= 0.45 + 0.55 * clamp01(this.stateT / PLAYER.landRecover);
      topSpeed *= lerp(1, PLAYER.duck.speed, this.duck);
      const free = this.outOfPass(time);
      if (free < 1) topSpeed = Math.min(topSpeed, Math.max(topSpeed * free, speed - PLAYER.afterPass.brake * dt));
      // (out of a lunge the body goes on over the foot it reached with, slower and slower: `PLAYER.digFall.goOn`)
      const on = mlen > 0 && free > 0 ? 0 : Math.max(0, 1 - (time - this.goesT) / PLAYER.digFall.goOn.time);
      this.carried = on > 0 && this.goesOn.lengthSq() > 0;
      const wx = mx * topSpeed + this.goesOn.x * on;
      const wz = mz * topSpeed + this.goesOn.z * on;
      const dvx = wx - this.vel.x;
      const dvz = wz - this.vel.z;
      const want = hypot2(wx, wz);
      const accel = want > speed + 0.05 ? st.accel : PLAYER.decel;
      const dl = hypot2(dvx, dvz);
      const maxD = accel * dt;
      if (dl > maxD) {
        this.vel.x += (dvx / dl) * maxD;
        this.vel.z += (dvz / dl) * maxD;
      } else {
        this.vel.x += dvx;
        this.vel.z += dvz;
      }
      if (this.state === 'land' && this.stateT >= PLAYER.landRecover) {
        this.state = 'ground';
        this.stateT = 0;
        this.runDone();
      }
    } else if (this.state === 'load') {
      this.plant(dt, speed);
    } else if (this.state === 'dive') {
      // hands-first to the floor and along it: the slide brakes to a stop, then the player gets up
      // (or stops where the body meets the boards or a post: `keepDiverClear`)
      const sp = speed;
      const ns = this.diveBlocked ? 0 : diveSpeedAfter(sp, this.stateT, dt, this.lunge?.to);
      // (a slow one is pushed on the way the body faces: there may be no speed yet to go by)
      const d = sp > 1e-5 ? _f.set(this.vel.x / sp, 0, this.vel.z / sp) : dirFromYaw(this.yaw, _f);
      this.vel.x = d.x * ns;
      this.vel.z = d.z * ns;
      if (this.stateT >= this.diveUpT) {
        this.state = 'land';
        this.stateT = 0;
      }
    } else if (this.state === 'air') {
      // tiny air control + assist nudge
      const ac = PLAYER.airControl * dt;
      this.vel.x += cmd.moveX * ac;
      this.vel.z += cmd.moveZ * ac;
      this.vel.x += this.airNudge.x * dt;
      this.vel.z += this.airNudge.z * dt;
    }

    // ---- vertical
    if (this.state === 'air') {
      this.fly(dt);
    } else if (this.state === 'hurdle') {
      // over the boards: a running stride, landed on the lead foot and run out of
      this.vel.y -= Athlete.gravityAt(this.vel.y) * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= 0 && this.vel.y < 0) {
        this.landImpact = -this.vel.y;
        this.pos.y = 0;
        this.vel.y = 0;
        this.state = 'land';
        this.stateT = 0;
        this.onLand?.(this, this.landImpact);
      }
    } else {
      this.pos.y = 0;
      this.vel.y = 0;
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // ---- court constraints: the centre line, the net and the posts, the other team's court
    keepToNet(this);
    this.keepToBoards();
    if (this.state === 'dive') this.keepDiverClear();
    this.duck = duckAt(this);

    // ---- gait
    const sp = this.speed;
    if (this.state === 'ground' || this.state === 'land') {
      const stride = lerp(1.1, 2.1, clamp01((sp - 1) / 4));
      const prev = this.gaitPhase;
      this.gaitPhase += (sp * dt) / stride;
      if (Math.floor(prev * 2) !== Math.floor(this.gaitPhase * 2) && sp > 0.6) this.onStep?.(this, false);
    }
    const sprintTarget = cmd.sprint && sp > 2.5 ? clamp01(sp / st.approachSpeed) : 0;
    this.sprint = lerp(this.sprint, this.state === 'air' || this.state === 'load' ? this.sprint : sprintTarget, damp(5, dt));
  }

  /** a step's turning (in the air the body barely rotates: the arm aims, not the hips; a dive keeps its line) */
  turn(dt: number, time: number): void {
    const cmd = this.cmd;
    if (this.state === 'hurdle') {
      // over the boards the body goes the way it is going, whatever it was facing
      const want = yawFromDir(this.hurdleDir.x, this.hurdleDir.z);
      this.yaw = wrapAngle(angleLerp(this.yaw, want, damp(PLAYER.bodyTurnRate, dt)));
    } else if (this.state !== 'dive' && cmd.faceYaw !== null && Number.isFinite(cmd.faceYaw)) {
      let want = cmd.faceYaw;
      let rate = PLAYER.bodyTurnRate;
      if (this.state === 'air') {
        const d = clamp(wrapAngle(want - this.takeoffYaw), -PLAYER.airTurnMax, PLAYER.airTurnMax);
        want = this.takeoffYaw + d;
        rate = PLAYER.airTurnRate;
      }
      let turn = wrapAngle(angleLerp(this.yaw, want, damp(rate, dt)) - this.yaw);
      // (an AI body pivots no faster than a player does: no spin on a sudden change of facing. A
      // block's plant is not a pivot: a blocker running along the net squares its hips as it takes
      // off, the last step of a swing block, at the body's own rate. With the cap on it a late
      // middle left the floor still turned along the net: all-AI, 15% of blockers more than 0.35 rad
      // off square at the hit, against 2% without the cap)
      const plant = this.state === 'load' && this.action?.kind === 'block';
      if (!this.isUser && this.state !== 'air' && !plant) {
        // (nor does one still on a pass: the hips open with the first step)
        const most = PLAYER.bodyTurnMax * dt * this.outOfPass(time);
        turn = clamp(turn, -most, most);
      }
      this.yaw = wrapAngle(this.yaw + turn);
    }
  }

  /** a step of a jump's plant, coming in at `speed` */
  private plant(dt: number, speed: number): void {
    this.loadT += dt;
    // plant: brake hard down to the carried fraction of approach speed
    const target = this.loadApproach * this.carries;
    const sp = speed;
    if (sp > target) {
      const even = this.plantEven ? (this.loadApproach - target) / PLAYER.loadMax : PLAYER.plantBrake;
      const ns = Math.max(target, sp - (this.through?.brake ?? even) * dt);
      const k = sp > 1e-5 ? ns / sp : 0;
      this.vel.x *= k;
      this.vel.z *= k;
    }
    const ready = this.loadT >= PLAYER.loadMin;
    if ((this.loadRelease && ready) || this.loadT >= (this.closed ? BLOCK.close.plant : PLAYER.loadMax)) this.takeoff();
  }

  /** a step of a jump's rise and fall */
  private fly(dt: number): void {
    this.airT += dt;
    this.vel.y -= Athlete.gravityAt(this.vel.y) * dt;
    this.pos.y += this.vel.y * dt;
    if (this.pos.y > this.peakY) this.peakY = this.pos.y;
    if (this.pos.y <= 0 && this.vel.y < 0) {
      this.landImpact = -this.vel.y;
      this.pos.y = 0;
      this.vel.y = 0;
      this.state = 'land';
      this.stateT = 0;
      // absorb some horizontal speed on landing
      const kept = this.through?.land ?? 0.45;
      this.vel.x *= kept;
      this.vel.z *= kept;
      this.airNudge.set(0, 0, 0);
      this.onLand?.(this, this.landImpact);
    }
  }

  /**
   * One step of a plant or a jump nothing more is asked of: where it takes the body, as `step` does,
   * and not how the body turns (`turn`), bends or runs on the way. A run-up is planned from many of them.
   */
  carryOn(dt: number): void {
    this.prevPos.copy(this.pos);
    if (this.state === 'load') this.plant(dt, this.speed);
    if (this.state === 'air') this.fly(dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    keepToNet(this);
    this.keepToBoards();
  }

  /**
   * The boards round the free zone stop a player as they stop the ball, and so does the front wall of
   * the stands behind them; a player running at the boards after a ball past them, or back to the
   * court from behind them, goes over them instead (`PLAYER.hurdle`).
   */
  private keepToBoards(): void {
    const p = this.pos;
    const v = this.vel;
    const room = PLAYER.boardRoom;
    // the stands' front wall: `COURT.standsSetback` from the edge of the free zone (not from the
    // boards, which stand 0.6 m out from that edge), as the arena draws it (`ARENA.bowl.setback`)
    const sx = COURT.halfWidth + COURT.freeZoneSide + COURT.standsSetback - room;
    const sz = COURT.halfLength + COURT.freeZoneEnd + COURT.standsSetback - room;
    if (Math.abs(p.x) > sx) {
      p.x = Math.sign(p.x) * sx;
      if (v.x * p.x > 0) v.x = 0;
    }
    if (Math.abs(p.z) > sz) {
      p.z = Math.sign(p.z) * sz;
      if (v.z * p.z > 0) v.z = 0;
    }
    if (this.state === 'hurdle') return;
    const ax = Math.abs(p.x);
    const az = Math.abs(p.z);
    const sgx = Math.sign(p.x) || 1;
    const sgz = Math.sign(p.z) || 1;
    const H = PLAYER.hurdle;
    const ready = this.canJump();
    if (ax <= BOARD_X && az <= BOARD_Z) {
      // on the court's side of the boards: over them after a ball past them, at a run and still pushing
      const lx = BOARD_X - room;
      const lz = BOARD_Z - room;
      const open = this.openBoard;
      if (ready && open) {
        if (open.x * sgx > BOARD_X && ax > lx - H.takeoff && v.x * sgx >= H.minSpeed && this.cmd.moveX * sgx >= H.push) {
          this.startHurdle('x', sgx, BOARD_X + room - ax);
          return;
        }
        if (open.z * sgz > BOARD_Z && az > lz - H.takeoff && v.z * sgz >= H.minSpeed && this.cmd.moveZ * sgz >= H.push) {
          this.startHurdle('z', sgz, BOARD_Z + room - az);
          return;
        }
      }
      if (ax > lx) {
        p.x = sgx * lx;
        if (v.x * sgx > 0) v.x = 0;
      }
      if (az > lz) {
        p.z = sgz * lz;
        if (v.z * sgz > 0) v.z = 0;
      }
      return;
    }
    // behind the boards: back over them towards the court, from a walk, once the ball is not back here
    const open = this.openBoard;
    const behindX = ax > BOARD_X && az < BOARD_Z && !(open && open.x * sgx > BOARD_X);
    const behindZ = az > BOARD_Z && ax < BOARD_X && !(open && open.z * sgz > BOARD_Z);
    if (ready && behindX && ax < BOARD_X + room + H.takeoff && -v.x * sgx >= H.back && -this.cmd.moveX * sgx > 0) {
      this.startHurdle('x', -sgx, ax - (BOARD_X - room));
      return;
    }
    if (ready && behindZ && az < BOARD_Z + room + H.takeoff && -v.z * sgz >= H.back && -this.cmd.moveZ * sgz > 0) {
      this.startHurdle('z', -sgz, az - (BOARD_Z - room));
      return;
    }
    // ...and never in them: out to the nearer side of the boards' back
    const px = BOARD_X + room - ax;
    const pz = BOARD_Z + room - az;
    if (px > 0 && pz > 0) {
      if (px < pz) {
        p.x = sgx * (BOARD_X + room);
        if (v.x * sgx < 0) v.x = 0;
      } else {
        p.z = sgz * (BOARD_Z + room);
        if (v.z * sgz < 0) v.z = 0;
      }
    }
  }

  /**
   * A diver's whole body, not just the feet's point, stays clear of the boards, the stands' wall, the
   * posts and the referee's stand (`PLAYER.diveBody`): a slide that would take it into one stops
   * where it was, as hands that meet the boards stop the body behind them.
   */
  private keepDiverClear(): void {
    if (
      diverClear(
        this.pos.x,
        this.pos.z,
        dirFromYaw(this.yaw, _f),
        diveFront(this.height, this.stateT, !!this.lunge),
        this.height,
        this.refSide,
      )
    )
      return;
    this.pos.x = this.prevPos.x;
    this.pos.z = this.prevPos.z;
    this.vel.x = 0;
    this.vel.z = 0;
    this.diveBlocked = true;
  }

  /** over the boards along world `axis`, towards `dir`: carried `gap` m in the air so the body lands clear of them, and at most `PLAYER.hurdle.land` m further */
  private startHurdle(axis: 'x' | 'z', dir: number, gap: number): void {
    const H = PLAYER.hurdle;
    const v = this.vel;
    const vy = Athlete.takeoffSpeed(H.rise);
    // how long the stride is in the air, stepped as the simulation steps it
    const dt = 1 / SIM.hz;
    let y = 0;
    let w = vy;
    let T = 0;
    do {
      w -= Athlete.gravityAt(w) * dt;
      y += w * dt;
      T += dt;
    } while (y > 0 || w > 0);
    const along = clamp(H.carry * (axis === 'x' ? v.x : v.z) * dir, gap / T, (gap + H.land) / T);
    if (axis === 'x') {
      v.x = dir * along;
      v.z *= H.carry;
    } else {
      v.z = dir * along;
      v.x *= H.carry;
    }
    v.y = vy;
    this.hurdleDir.x = axis === 'x' ? dir : 0;
    this.hurdleDir.z = axis === 'z' ? dir : 0;
    this.hurdleT = T;
    // the leg in the air as the other foot plants leads
    this.hurdleLead = Math.floor(this.gaitPhase * 2) % 2 === 0 ? 1 : -1;
    this.state = 'hurdle';
    this.closing = null;
    this.stateT = 0;
    this.onStep?.(this, true);
  }

  /** compute render interpolation */
  interpolate(alpha: number): void {
    this.rpos.lerpVectors(this.prevPos, this.pos, alpha);
    this.ryaw = angleLerp(this.prevYaw, this.yaw, alpha);
  }

  /**
   * Throw the body at a ball out of reach: hands-first along `yaw`, from the run the player has that
   * way (from standing the leg has to push it up to speed first: `PLAYER.divePush`); up again
   * `PLAYER.diveTime` later, or once a long slide has stopped and the get-up (`PLAYER.diveGetUp`)
   * is done. Whether it began: not off the floor, and not into the boards or a post (`diverClear`).
   * `lunge`: on one arm, the hand flat on the floor under the ball (a pancake: pancake.ts).
   */
  dive(yaw: number, lunge: Lunge | null = null): boolean {
    if (this.state !== 'ground' && this.state !== 'land') return false;
    // (nobody throws themselves at the boards or a post: a dive with no room for the body is not begun)
    if (!diverClear(this.pos.x, this.pos.z, dirFromYaw(yaw, _f), diveFront(this.height, 0, !!lunge), this.height, this.refSide))
      return false;
    this.state = 'dive';
    this.closing = null;
    this.lunge = lunge;
    this.diveBlocked = false;
    this.stateT = 0;
    this.yaw = yaw;
    const d = dirFromYaw(yaw, _f);
    const along = Math.max(0, this.vel.x * d.x + this.vel.z * d.z);
    this.vel.x = d.x * along;
    this.vel.z = d.z * along;
    this.diveUpT = Math.max(PLAYER.diveTime, diveStop(along, lunge?.to) + PLAYER.diveGetUp);
    return true;
  }

  /** begin an action (animation + contact bookkeeping read it) */
  startAction(kind: ActionKind, t: number): Action {
    if (this.action) this.lastAction = this.action;
    const act: Action = {
      kind,
      t0: t,
      held: true,
      releaseT: -1,
      contactT: -1,
      contactPoint: new THREE.Vector3(),
      pushT: -1,
      overT: -1,
      resolved: false,
      grade: null,
      tip: false,
      push: false,
      miss: false,
      hand: 'R',
      aim: new THREE.Vector3(0, 0, -1),
      err: 0,
      note: '',
      minD: 1e9,
      charge: 0,
      idealT: -1,
      idealD: 1e9,
      idealOtherT: -1,
      idealOtherD: 0,
      idealFor: null,
      absorbing: false,
      arriveT: -1,
      green: 0,
      good: 0,
      catchErr: 0,
      touch: null,
      pressure: 0,
      form: 'platform',
    };
    this.action = act;
    return act;
  }

  endAction(): void {
    if (this.action) this.lastAction = this.action;
    this.action = null;
  }

  /** world position of the ideal spike contact point for the current body position (`other`: for a tip with the hand they do not hit with) */
  idealContact(out: THREE.Vector3, at?: THREE.Vector3, other = !!this.action?.other): THREE.Vector3 {
    const p = at ?? this.pos;
    const f = dirFromYaw(this.yaw, _f);
    const r = this.hitSide(_r).multiplyScalar(other ? -1 : 1);
    const H = this.height;
    // ball centre in front of the hitting shoulder, a palm below full reach
    return out.set(p.x + r.x * 0.09 * H + f.x * 0.1 * H, p.y + this.standReach - 0.16, p.z + r.z * 0.09 * H + f.z * 0.1 * H);
  }

  /** right / hitting-hand side vector */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return dirFromYaw(this.yaw, out);
  }

  right(out = new THREE.Vector3()): THREE.Vector3 {
    return rightFromYaw(this.yaw, out);
  }

  /** unit vector towards the hitting-hand side (the right for a righty, the left for a lefty) */
  hitSide(out = new THREE.Vector3()): THREE.Vector3 {
    return rightFromYaw(this.yaw, out).multiplyScalar(this.hand);
  }
}

/** +1 for a right-handed athlete, -1 for a lefty */
export function handSign(hand?: Hand): 1 | -1 {
  return hand === 'left' ? -1 : 1;
}

const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
