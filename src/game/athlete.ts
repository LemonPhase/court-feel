import * as THREE from 'three';
import { BALL, COURT, NET_STEPS, PLAYER, SIM, TIMING, type Hand, type PositionId, type PositionStats } from '../config';
import { BOARD_X, BOARD_Z } from '../physics/ball';
import type { HandPlate } from '../physics/handContact';
import { standingReach } from './proportions';
import { bodyStats, type CustomBody } from './body';
import { clearBlockShape, plainShape, type BlockShape, type ShapeTravel } from './blockShape';
import { diveSpeedAfter, diveStop } from './dive';
import { NetFeet, netAccel, netTop, PLAIN_BODY, plantTime, type BlockArms, type NetBody, type NetStep } from './netSteps';
import type { SetTouch } from './setTiming';
import { angleLerp, clamp, clamp01, damp, dirFromYaw, lerp, rightFromYaw, wrapAngle, yawFromDir } from '../core/mathx';

export type AState = 'ground' | 'load' | 'air' | 'land' | 'dive' | 'hurdle';
export type ActionKind = 'swing' | 'windup' | 'block' | 'pass' | 'set' | 'toss' | 'serve';
export type Grade = 'Perfect' | 'Good' | 'Early' | 'Late' | 'Miss';
/** how a first ball is played: the platform in front, the platform out to one side, overhand, or diving */
export type PassForm = 'platform' | 'side' | 'hands' | 'dive';

/** how near (m) the feet come to the centre line: a player stays on their own side of it */
export const FEET_OFF_NET = 0.22;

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
  grade: Grade | null;
  /** extra info (tip, power, etc.) */
  tip: boolean;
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
  /** swing power 0..1 from how long the wind-up was held */
  charge: number;
  /** wind-up: the closest approach seen so far for the current ball (time, distance, which touch) */
  idealT: number;
  idealD: number;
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
  /** a pass: the form it is played with (the AI picks overhand; the contact finds a side or diving touch) */
  form: PassForm;
}

export interface AthleteCmd {
  /** desired world-space move direction (length 0..1) */
  moveX: number;
  moveZ: number;
  sprint: boolean;
  faceYaw: number | null;
  /**
   * Blocking footwork along the net (`NET_STEPS`): the speed and steps of a slide or a cross-step
   * along it, and a jump planted from them is a block jump. Null or missing: an ordinary move.
   */
  netSteps?: NetStep | null;
  /** the arms a block jump planted now goes up with (only with `netSteps`; traditional when missing) */
  blockArms?: BlockArms;
  /**
   * How long (s) until its block jump is meant to be pressed (only with `netSteps`; missing: not
   * known). The feet never start a crossover they could not finish by then (`NetFeet.step`)
   */
  plantIn?: number;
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
  /**
   * Where the live ball is, or will come down, when that is past the boards on this athlete's half
   * (set by the simulation every step; null: no ball past them). Only boards it is past are hurdled.
   */
  openBoard: { x: number; z: number } | null = null;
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
  /** hitting hand: +1 right, -1 left (only the user's athlete can be a lefty) */
  hand: 1 | -1 = 1;
  height: number;
  standReach: number;
  jumpMax: number;
  cmd: AthleteCmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: null };
  /** the feet along the net while it steps a blocking footwork (`NET_STEPS`; the animator draws them) */
  readonly netFeet = new NetFeet();
  /** this body along the net: the same for everyone but in the individual version (`netBodyFor`) */
  netBody: Readonly<NetBody> = PLAIN_BODY;
  /** the arms of the block jump under way (null: the jump under way is not a block's) */
  blockArms: BlockArms | null = null;
  /** a block jump pressed with the legs crossed: it plants once the lead foot has come round, released or not */
  plantWait = false;
  private plantWaitRelease = false;
  // jump
  loadT = 0;
  loadApproach = 0;
  loadRelease = false;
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
  /** time this athlete last touched the ball */
  lastTouchT = -10;
  /** how long (s) the feet have been still on the floor (below TIMING.setStillSpeed): a setter who beat the ball to the spot */
  stillT = 0;
  /** this athlete jump-sets a pass in system: the body goes up by itself (the user's auto jump set, an AI setter; setJump.ts) */
  jumpSets = false;
  /** the plant under way is a set jump's: a hop to this height (m) off the shortest plant (null: an ordinary jump) */
  hopH: number | null = null;
  /** a block's hands reaching sideways from the body (m along the net, world x): a late blocker stretching for the seam */
  reachX = 0;
  /** the shape this player gives the block (null: the plain one), and how far the hands have got (blockShape.ts) */
  blockShape: BlockShape | null = null;
  shapeTravel: ShapeTravel = plainShape();
  /** when the last split step started (the animator hops and lands into a deeper stance; no effect on movement) */
  splitT = -10;
  /** a low stance, 0..1 (set by the AI while it covers its hitter, or waits behind a ball it is sent to pass; the animator eases into it, no effect on movement) */
  low = 0;
  /** a ball is in play, 0..1 (set by the game; the animator's ready stance: `CHARACTER.loose`, no effect on movement) */
  alert = 0;
  /** how far above the hands' spot the arms go up for the ball now coming (m; an AI setter's tight pass, `CONTACT.setReachUp`; the animator only) */
  reachUp = 0;
  /** 'ready' body lean */
  readyAmount = 1;
  /** look target for head IK (set by game) */
  readonly lookAt = new THREE.Vector3(0, 2, 0);
  /** where an AI player looks instead of at the ball (between points, our own serve: `AI.gaze`); null: the ball */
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
  /** fraction of the run's speed kept through the plant (an AI pin hitter going inside keeps more: AI.insideRun) */
  plantCarry: number = PLAYER.plantCarry;
  /** how much of the body's speed along the shot goes into a spike (an AI pin hitter going inside: AI.insideRun) */
  swingCarry = 0;
  jersey = 0;
  name = '';
  number = 0;
  time = 0;

  /** `body`: a custom height / vert / spike power for this position, `hand`: the hitting hand (the user's settings) */
  constructor(role: PositionId, side: 1 | -1, opts: { height?: number; body?: CustomBody; hand?: Hand } = {}) {
    this.role = role;
    this.stats = bodyStats(role, opts.body);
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

  /** take another athlete's body as is (forward-simulation copies must jump and reach like the real one, with the same hand) */
  copyBody(from: Athlete): void {
    this.stats = from.stats;
    this.height = from.height;
    this.standReach = from.standReach;
    this.jumpMax = from.jumpMax;
    this.hand = from.hand;
  }

  /** teleport (no interpolation streak) */
  place(x: number, z: number, yaw?: number): void {
    this.pos.set(x, 0, z);
    this.prevPos.copy(this.pos);
    this.rpos.copy(this.pos);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = this.prevYaw = this.ryaw = yaw;
    this.settle();
  }

  /** ready for a new rally where it stands: on its feet, nothing left over from the last one */
  settle(): void {
    this.state = 'ground';
    this.stateT = 0;
    this.action = null;
    this.lastAction = null;
    this.airNudge.set(0, 0, 0);
    clearBlockShape(this);
    this.hopH = null;
    this.netFeet.off();
    this.plantWait = false;
    this.blockArms = null;
  }

  get grounded(): boolean {
    return this.state === 'ground' || this.state === 'land' || this.state === 'load';
  }

  get airborne(): boolean {
    return this.state === 'air';
  }

  /** current horizontal speed */
  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /** can a jump start right now? */
  canJump(): boolean {
    if (this.plantWait) return false;
    if (this.state === 'ground') return true;
    if (this.state === 'land' && this.stateT > PLAYER.landRecover * 0.6) return true;
    return false;
  }

  /** Space pressed: start the plant / load. Returns false if not possible now. */
  jumpPress(): boolean {
    if (!this.canJump()) return false;
    // the plant of a block along the net is a step: with the legs crossed it is the lead foot's
    // coming round, so the jump waits for it (`NET_STEPS`)
    const block = this.plantSteps !== null;
    if (block && this.netFeet.tangled && this.state === 'ground') {
      this.plantWait = true;
      this.plantWaitRelease = false;
      return true;
    }
    this.plant(block);
    return true;
  }

  /**
   * The footwork a jump pressed now plants out of: the one asked for this step, or the one the feet
   * were stepping (a brain reading the play may press before it asks for its footwork this step)
   */
  private get plantSteps(): NetStep | null {
    return this.cmd.netSteps ?? (this.netFeet.on ? this.netFeet.kind : null);
  }

  /** the plant starts: the jump's load, and what the arms of a block jump (planted out of a footwork along the net) will be */
  private plant(block: boolean): void {
    this.plantWait = false;
    this.blockArms = block ? (this.cmd.blockArms ?? 'traditional') : null;
    this.state = 'load';
    this.stateT = 0;
    this.loadT = 0;
    this.loadRelease = false;
    this.hopH = null;
    this.loadApproach = this.speed;
    this.onStep?.(this, true);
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
    if (this.state === 'load') this.loadRelease = true;
    if (this.plantWait) this.plantWaitRelease = true;
  }

  /** stopping at the plant instead of going up (an AI hitter that saw the set go to someone else) */
  pullUp(): void {
    if (this.state !== 'load') return;
    this.state = 'ground';
    this.stateT = 0;
    this.loadRelease = false;
  }

  /** standing jump height as a function of load and approach */
  computeJumpHeight(): number {
    const st = this.stats;
    if (this.blockArms) return blockJumpHeight(this, this.blockArms, this.loadT);
    const appr = clamp01(this.loadApproach / (st.approachSpeed * 0.85));
    const load = clamp01((this.loadT - PLAYER.loadMin) / (PLAYER.loadMax - PLAYER.loadMin));
    const f = st.standingJumpFrac + (1 - st.standingJumpFrac) * (PLAYER.jumpFromApproach * appr + PLAYER.jumpFromLoad * load);
    return this.jumpMax * clamp01(f);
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
    this.prevYaw = this.yaw;
    this.stateT += dt;
    this.stillT = this.state === 'ground' && this.speed < TIMING.setStillSpeed ? this.stillT + dt : 0;
    const st = this.stats;
    const cmd = this.cmd;

    // ---- facing (in the air the body barely rotates: the arm aims, not the hips; a dive keeps its line)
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
      if (!this.isUser && this.state !== 'air' && !plant) turn = clamp(turn, -PLAYER.bodyTurnMax * dt, PLAYER.bodyTurnMax * dt);
      this.yaw = wrapAngle(this.yaw + turn);
    }

    // ---- horizontal movement
    if (this.state === 'ground' || this.state === 'land') {
      let mx = cmd.moveX;
      let mz = cmd.moveZ;
      const mlen = Math.hypot(mx, mz);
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
      let topSpeed = top * moveScale(lf, lr);
      const recover = this.state === 'land' ? 0.45 + 0.55 * clamp01(this.stateT / PLAYER.landRecover) : 1;
      topSpeed *= recover;
      // along the net a blocker steps its footwork: as fast as that goes, and no faster (`NET_STEPS`)
      const net = cmd.netSteps;
      const netKind = net ? (this.netFeet.on ? this.netFeet.stepping : net) : null;
      const topX = netKind ? netTop(netKind, st, this.netBody, mx) * recover : topSpeed;
      const dvx = mx * topX - this.vel.x;
      const dvz = mz * topSpeed - this.vel.z;
      const want = Math.hypot(mx * topX, mz * topSpeed);
      const accel = want > this.speed + 0.05 ? (netKind ? netAccel(netKind, st) : st.accel) : PLAYER.decel;
      const dl = Math.hypot(dvx, dvz);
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
      }
    } else if (this.state === 'load') {
      this.loadT += dt;
      // plant: brake hard down to the carried fraction of approach speed (a block's: its arms', and it
      // does not leave the floor before it has braked: NET_STEPS.arms)
      const carry = this.blockArms ? NET_STEPS.arms[this.blockArms].carry : this.plantCarry;
      const target = this.loadApproach * carry;
      const sp = this.speed;
      if (sp > target) {
        const ns = Math.max(target, sp - PLAYER.plantBrake * dt);
        const k = sp > 1e-5 ? ns / sp : 0;
        this.vel.x *= k;
        this.vel.z *= k;
      }
      const braked = !this.blockArms || sp - PLAYER.plantBrake * dt <= target;
      const ready = this.loadT >= PLAYER.loadMin && braked;
      if ((this.loadRelease && ready) || this.loadT >= PLAYER.loadMax) this.takeoff();
    } else if (this.state === 'dive') {
      // hands-first to the floor and along it: the slide brakes to a stop, then the player gets up
      const sp = this.speed;
      const ns = diveSpeedAfter(sp, this.stateT, dt);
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
        this.vel.x *= 0.45;
        this.vel.z *= 0.45;
        this.airNudge.set(0, 0, 0);
        this.onLand?.(this, this.landImpact);
      }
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

    // ---- court constraints: stay on own side of the centre line (small allowance)
    const minZ = FEET_OFF_NET;
    if (this.side === 1 && this.pos.z < minZ) {
      this.pos.z = minZ;
      if (this.vel.z < 0) this.vel.z = 0;
    } else if (this.side === -1 && this.pos.z > -minZ) {
      this.pos.z = -minZ;
      if (this.vel.z > 0) this.vel.z = 0;
    }
    this.keepToBoards();
    this.stepFeet(dt);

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

  /**
   * The feet along the net (`NetFeet`): stepped while the body moves with a blocking footwork on the
   * floor, brought together under the body by the plant, and let go in the air (the animator has
   * them there). A block jump waiting on crossed legs plants as soon as they are not.
   */
  private stepFeet(dt: number): void {
    const f = this.netFeet;
    const net = this.cmd.netSteps;
    if (this.state === 'load' && f.on) {
      f.plant(this.plantStop(), this.height, this.loadT, plantTime(this.loadApproach, this.blockArms ?? 'traditional'));
      return;
    }
    // (a plant waiting on crossed legs goes ahead: it was pressed out of the footwork. Its feet plant with it)
    if (!net && this.plantWait && this.state === 'ground' && f.on) {
      this.plantNow();
      return;
    }
    if (!net || (this.state !== 'ground' && this.state !== 'land')) {
      f.off();
      if (this.plantWait && this.state === 'ground') this.plantNow();
      return;
    }
    if (!f.on) f.begin(this.pos.x, this.side, this.height);
    f.step(
      dt,
      this.pos.x,
      this.vel.x,
      net,
      this.height,
      this.netBody,
      netTop(f.stepping, this.stats, this.netBody, this.vel.x),
      netAccel(f.stepping, this.stats),
      this.cmd.plantIn ?? Infinity,
    );
    if (this.plantWait && !f.tangled) this.plantNow();
  }

  /** where along the net the brake of this plant stops the body (world x): what it carries goes on into the jump */
  private plantStop(): number {
    const sp = this.speed;
    const carry = this.blockArms ? NET_STEPS.arms[this.blockArms].carry : this.plantCarry;
    const target = this.loadApproach * carry;
    if (sp <= target) return this.pos.x;
    return this.pos.x + ((this.vel.x / sp) * (sp * sp - target * target)) / (2 * PLAYER.plantBrake);
  }

  /** the waiting plant goes ahead, released if the jump was let go while it waited */
  private plantNow(): void {
    const release = this.plantWaitRelease;
    this.plant(true);
    if (release) this.loadRelease = true;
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
   * is done.
   */
  dive(yaw: number): void {
    if (this.state !== 'ground' && this.state !== 'land') return;
    this.state = 'dive';
    this.stateT = 0;
    this.yaw = yaw;
    const d = dirFromYaw(yaw, _f);
    const along = Math.max(0, this.vel.x * d.x + this.vel.z * d.z);
    this.vel.x = d.x * along;
    this.vel.z = d.z * along;
    this.diveUpT = Math.max(PLAYER.diveTime, diveStop(along) + PLAYER.diveGetUp);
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
      idealFor: null,
      absorbing: false,
      arriveT: -1,
      green: 0,
      good: 0,
      catchErr: 0,
      touch: null,
      form: 'platform',
    };
    this.action = act;
    return act;
  }

  endAction(): void {
    if (this.action) this.lastAction = this.action;
    this.action = null;
  }

  /** world position of the ideal spike contact point for the current body position */
  idealContact(out: THREE.Vector3, at?: THREE.Vector3): THREE.Vector3 {
    const p = at ?? this.pos;
    const f = dirFromYaw(this.yaw, _f);
    const r = this.hitSide(_r);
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

/**
 * How high a block jump goes (m): the standing jump times its arms' share (`NET_STEPS.arms`), and
 * what a longer load adds to it as to any jump (`PLAYER.jumpFromLoad`). The run along the net adds
 * nothing of its own: a traditional block planted from a cross-step goes no higher than one from
 * standing (Ficklin et al. 2014 measured the arms making the difference, not the run).
 */
export function blockJumpHeight(a: Athlete, arms: BlockArms, loadT: number = PLAYER.loadMin): number {
  const st = a.stats;
  const load = clamp01((loadT - PLAYER.loadMin) / (PLAYER.loadMax - PLAYER.loadMin));
  const f = st.standingJumpFrac * NET_STEPS.arms[arms].jump + (1 - st.standingJumpFrac) * PLAYER.jumpFromLoad * load;
  return a.jumpMax * clamp01(f);
}
