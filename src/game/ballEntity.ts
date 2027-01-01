import * as THREE from 'three';
import { BALL, CONTACT, SIM } from '../config';
import { lerp, smoothstep } from '../core/mathx';
import {
  copyBall,
  floatBreaking,
  makeBall,
  stepBall,
  stepNet,
  type BallEnv,
  type BallState,
  type CollisionEvent,
  type V3,
} from '../physics/ball';
import { onFloorAt, stay, type FloorStay } from '../physics/floorTouch';
import { FloatRead } from '../physics/floatRead';
import { BallPredictor } from '../physics/predict';
import type { Athlete } from './athlete';

export type TouchKind = 'spike' | 'tip' | 'block' | 'pass' | 'dig' | 'set' | 'serve' | 'free' | 'feed';

export interface Touch {
  athlete: Athlete | null;
  kind: TouchKind;
  t: number;
  side: 1 | -1 | 0;
  /** an attack off the user's green set: the hitter hid the shot until the hand (their defence starts late) */
  green?: boolean;
  /** a block the ball came back off to the hitter's side and stayed up, for their cover (recycled: slower off the hands than `BLOCK.stuffSpeed`) */
  recycle?: boolean;
  /** it came out of a joust (src/game/joust.ts) */
  joust?: boolean;
}

/**
 * The live ball: physics state + previous state for interpolation, its rotation from the
 * angular velocity, the last touch and the prediction of where it lands. It has no meshes and
 * needs no renderer: world/ballView.ts draws it, with the timing-cue shadow and the landing marker.
 */
export class BallEntity {
  readonly state: BallState = makeBall();
  private prev: BallState = makeBall();
  /** where the ball is drawn this frame, and how it is turned (`interpolate`) */
  readonly rpos = new THREE.Vector3();
  readonly rquat = new THREE.Quaternion();
  private q = new THREE.Quaternion();
  private prevQ = new THREE.Quaternion();
  readonly predictor = new BallPredictor(1 / SIM.hz, Math.max(SIM.predictHorizon, SIM.predictHorizonOpenSky));
  /** bumped whenever the flight changes or a float is looked at again (`look`): the prediction is worked out again */
  private version = 0;
  private predictedVersion = -1;
  readonly events: CollisionEvent[] = [];
  lastTouch: Touch | null = null;
  /** touches on the current side */
  touchesThisSide = 0;
  active = false;
  /**
   * Out of play (FIVB 8.2, 8.3): it touched the floor, or the rally was called on it (`callDead`).
   * It is still on the court, bouncing and rolling away, and nobody plays it: no platform, hands,
   * block or swing meets it, so nothing done to it is a touch and nothing is graded. The next ball
   * launched is in play. (Turned down: leaving it to each drill to stop listening once its rep is
   * over. The contact system still played the ball, a PERFECT went up beside the point it had lost,
   * and the touch armed the judge for a second call on the same ball.)
   */
  dead = false;
  /** when it went out of play (sim time) */
  deadT = 0;
  visible = true;
  showMarker = true;
  /** cool against the warm wood; modes recolour it (e.g. green for "your ball") */
  markerColor = new THREE.Color(0.3, 0.85, 1.0);
  /** sim time of the last launch / touch */
  lastLaunchT = 0;

  get pos() {
    return this.state.p;
  }

  get vel() {
    return this.state.v;
  }

  /** where the ball was before its last step (its path this step is from here to `pos`) */
  get before(): V3 {
    return this.prev.p;
  }

  speed(): number {
    const v = this.state.v;
    return Math.hypot(v.x, v.y, v.z);
  }

  /** on the court and not called dead: there to be played */
  get inPlay(): boolean {
    return this.active && !this.dead;
  }

  /**
   * `a` touched it last, and it is not theirs to hit again: too soon after their touch
   * (`CONTACT.ownBallGap`, when a swing is no contact either), or it has gone over the net. A swing
   * of theirs that meets nothing then missed nothing. (Not their own toss, which is there to be served.)
   */
  justPlayedBy(a: Athlete, now: number): boolean {
    const lt = this.lastTouch;
    if (lt?.athlete !== a || lt.kind === 'feed') return false;
    return now - lt.t < CONTACT.ownBallGap || this.pos.z * a.side < 0;
  }

  /**
   * The rally is over with this ball on the court: the whistle. The simulation calls it for the
   * floor and for the judge's call; a drill that calls a fault itself (four touches, a lift) calls it
   * too. `t`: the simulation time of the call.
   */
  callDead(t: number): void {
    if (this.dead) return;
    this.dead = true;
    this.deadT = t;
  }

  /** place the ball and give it a velocity (and spin) */
  launch(
    p: { x: number; y: number; z: number },
    v: { x: number; y: number; z: number },
    w = { x: 0, y: 0, z: 0 },
    knuckle = 0,
    t = 0,
    seed = 0,
  ): void {
    const s = this.state;
    s.p.x = p.x;
    s.p.y = p.y;
    s.p.z = p.z;
    s.v.x = v.x;
    s.v.y = v.y;
    s.v.z = v.z;
    s.w.x = w.x;
    s.w.y = w.y;
    s.w.z = w.z;
    s.knuckle = knuckle;
    s.seed = seed;
    s.kt = 0;
    s.rest = false;
    // the ball is touching nothing now. The net and the antennae are the world's: they keep
    // swinging as they were (`BallState.tapeY`), so a rod still shaking does not snap straight
    s.rod = 0;
    s.onTape = false;
    this.floatRead.reset();
    this.breaking = 0;
    this.inHands = Infinity;
    this.stay = null;
    copyBall(s, this.prev);
    this.prevQ.copy(this.q);
    this.look();
    this.active = true;
    this.dead = false;
    this.lastLaunchT = t;
  }

  /**
   * change velocity in place (contact), keeping interpolation continuous. `knuckle` and `seed`: a
   * ball hit without spin floats (`BALL.float`)
   */
  hit(v: { x: number; y: number; z: number }, w: { x: number; y: number; z: number }, knuckle = 0, t = 0, seed = 0): void {
    const s = this.state;
    s.v.x = v.x;
    s.v.y = v.y;
    s.v.z = v.z;
    s.w.x = w.x;
    s.w.y = w.y;
    s.w.z = w.z;
    s.knuckle = knuckle;
    s.seed = seed;
    s.kt = 0;
    s.rest = false;
    this.floatRead.reset();
    this.breaking = 0;
    this.inHands = this.cradling ? 0 : Infinity;
    this.cradling = false;
    this.stay = null;
    this.look();
    this.lastLaunchT = t;
  }

  /** how hard the float is breaking (0: flying true), and on the step a break starts, how hard that break is */
  private breaking = 0;
  broke = 0;
  /** what can be seen of a floating ball's path (`BALL.float`) */
  private floatRead = new FloatRead(1 / SIM.hz);
  private readAge = 0;

  /** the ball floats: its path cannot be read ahead */
  get floating(): boolean {
    return this.state.knuckle > 0 && !this.state.rest;
  }

  /**
   * The simulation time of the ball as it stands: the time of the step that last moved it. After a
   * whole step everything is at the clock's time: the athletes have moved to it, the ball has
   * flown to it, and a ball that came down did so in that step. The flight is dated from here.
   *
   * A brain or a contact inside the next step looks at this same ball with the clock already one
   * step on (`Simulation.step` moves the clock, then the brains, the athletes and the contacts
   * play, and the ball flies last). Turned down: dating the ball from that clock, the time of the
   * step that plays it. A swing would then be timed on exactly the ball its contact resolves
   * against, but the ball on screen, the landing marker and the judge's call would all run a step
   * behind the flight, and a ball a drill feeds would start its flight a step after it was fed.
   */
  private stateT = 0;
  /** the ball the flight is worked out from, and the time it is the ball of: fixed by `look`, whenever somebody asks */
  private seen: BallState = makeBall();
  private seenT = 0;

  /**
   * The flight changed (a touch, a launch), or a float is looked at again: what can be seen of it
   * from now on is fixed here. It is the ball as it stands, or for a float a read and not the
   * truth: the ball `BALL.float.read` s ago (or at the hit, if that is more recent), with no push
   * to come. The flight itself is worked out when somebody first asks (`ensurePrediction`), from
   * what was seen here, so it is the same whoever asks, and whenever.
   */
  private look(): void {
    if (this.floating) {
      const read = this.floatRead.from(this.state);
      copyBall(read.state, this.seen);
      this.seenT = this.stateT - read.age;
    } else {
      copyBall(this.state, this.seen);
      this.seenT = this.stateT;
    }
    this.version++;
  }

  /** the world the ball flies in changed (the net's height, a roof or none): its flight is worked out again from where it is */
  worldChanged(): void {
    this.look();
  }

  /**
   * Where the ball is going, until somebody touches it: worked out the first time it is asked for
   * after the flight changed, and dated from the ball (`stateT`), never from the clock of whoever
   * asks. A brain asks inside a step and the frame loop between two, a step apart on the clock for
   * the same ball: dated from the asker, the play went the way of whoever happened to ask first
   * (tests/predictionReads.test.ts).
   */
  ensurePrediction(env: BallEnv): BallPredictor {
    if (this.predictedVersion !== this.version) {
      this.predictor.compute(this.seen, env, this.seenT);
      this.predictedVersion = this.version;
    }
    return this.predictor;
  }

  /** one step, to the simulation time `t` (the clock already moved on) */
  step(dt: number, env: BallEnv, t: number): void {
    copyBall(this.state, this.prev);
    this.prevQ.copy(this.q);
    this.events.length = 0;
    this.stateT = t;
    if (!this.active) {
      // out of play the net and the antennae still settle
      stepNet(this.state, dt);
      return;
    }
    // a float: remember where it was heading
    const floated = this.floating;
    if (floated) this.floatRead.keep(this.state);
    stepBall(this.state, dt, env, this.events);
    // on the floor it is down, whoever is or is not judging it (a toss nobody hit, a feed nobody played)
    const down = this.events.find((e) => e.kind === 'floor');
    if (down) {
      this.callDead(t);
      this.stay = stay(down, t - dt + Math.min(dt, Math.max(0, (this.prev.p.y - BALL.radius) / down.impact)));
    }
    // and look at it again now and then
    if (floated && ++this.readAge >= BALL.float.readSteps) {
      this.readAge = 0;
      this.look();
    }
    // a float has just broken (it was flying true a step ago): the effects mark it
    const breaking = floatBreaking(this.state);
    this.broke = breaking > 0 && this.breaking === 0 ? breaking : 0;
    this.breaking = breaking;
    this.inHands += dt;
    // integrate visual rotation
    const w = this.state.w;
    const wm = Math.hypot(w.x, w.y, w.z);
    if (wm > 1e-4) {
      _axis.set(w.x / wm, w.y / wm, w.z / wm);
      _dq.setFromAxisAngle(_axis, wm * dt);
      this.q.premultiply(_dq);
    }
    // collisions that change velocity invalidate the prediction only if they
    // were not part of it (they always are: the predictor uses the same step)
  }

  /**
   * Where the ball was touched, for the frame a hit-stop holds. A step resolves the contact and then
   * moves the ball at its new speed, so by the time the frame is drawn a spike is up to half a metre
   * down its line: the freeze showed the hand at the touch and the ball somewhere past it.
   */
  private held: THREE.Vector3 | null = null;

  /** draw the ball at this point for as long as the hit-stop holds the frame (the simulation is not touched) */
  holdDrawn(x: number, y: number, z: number): void {
    (this.held ??= new THREE.Vector3()).set(x, y, z);
  }

  /** how long ago (s) fingers sent it on (`BALL.inHands`), and how it came to them (m/s) */
  private inHands = Infinity;
  private came: V3 = { x: 0, y: 0, z: 0 };

  /** the fingers have it, `up` body heights off the floor (or a hand flat on it, for less long: `BALL.onHand`): the next `hit` sends it on */
  cradle(up: number, time: number = inHandsFor(up)): void {
    this.short = stopsShort(up);
    this.lag = time;
    Object.assign(this.came, this.state.v);
    this.cradling = true;
  }
  private cradling = false;
  private short = 0;
  private lag = 0;

  /**
   * Its last time on the floor. The simulation turns it round there in one step, as a point; it is drawn
   * flat on the floor for as long as it is down (`BALL.onFloor`), on the patch the call is made by, and
   * then catches up. Only where it is drawn: nothing in the play reads it (docs/adr/0008).
   */
  stay: FloorStay | null = null;

  /** the hit-stop holds it at its flattest */
  holdFlat(): void {
    const s = this.stay;
    if (!s) return;
    onFloorAt(s, s.t + s.time / 2, _at);
    this.holdDrawn(_at.x, _at.y, _at.z);
  }

  /** `rpos` at the time `now`, for a ball that has been on the floor */
  private drawDown(s: FloorStay, now: number): void {
    const end = s.t + s.time;
    const before = this.stateT - 1 / SIM.hz;
    if (now <= s.t) {
      // (the step it comes down in: to the floor, not across to where the step left it)
      if (s.t <= before) return;
      onFloorAt(s, s.t, _at);
      this.rpos.copy(this.prev.p).lerp(_at, (now - before) / (s.t - before));
    } else if (now <= end) onFloorAt(s, now, this.rpos);
    else if (now < end + BALL.onFloor.rise) {
      const late = (1 - (now - end) / BALL.onFloor.rise) ** 2;
      onFloorAt(s, end, _at);
      this.rpos.x += (_at.x - s.x - s.ux * s.time) * late;
      this.rpos.y = Math.max(BALL.radius, this.rpos.y - s.up * s.time * late);
      this.rpos.z += (_at.z - s.z - s.uz * s.time) * late;
    }
  }

  /** `frozen`: a hit-stop is holding this frame */
  interpolate(alpha: number, frozen = false): void {
    if (!frozen) this.held = null;
    drawnBallPos(this.prev.p, this.state.p, alpha, this.held, this.rpos);
    if (this.stay && !this.held) this.drawDown(this.stay, this.stateT - (1 - alpha) / SIM.hz);
    const t = this.inHands - (1 - alpha) / SIM.hz;
    if (t > 0 && t < this.lag && !this.held) {
      const v = this.state.v;
      const c = this.came;
      const late = cradled(t, this.lag);
      const back = (this.short * Math.max(0, 1 - t / BALL.inHands.off)) / Math.max(1, Math.hypot(c.x, c.y, c.z));
      this.rpos.x -= c.x * back + v.x * late;
      this.rpos.y -= c.y * back + v.y * late + (BALL.gravity * late * late) / 2;
      this.rpos.z -= c.z * back + v.z * late;
    }
    this.rquat.slerpQuaternions(this.prevQ, this.q, alpha);
  }

  /** whoever draws the ball takes it off the court at once (world/ballView.ts) */
  onHide: (() => void) | null = null;

  hide(): void {
    this.active = false;
    this.onHide?.();
  }
}

/** `t` s dying away to nothing by `over`: how far behind the way it went (s) a ball is drawn (`BALL.inHands`) */
const cradled = (t: number, over: number) => (t < over ? t * (1 - t / over) ** 2 : 0);

/** how far (m) short of where it is turned round fingers are drawn stopping a ball met `up` body heights off the floor: over the head there is no face behind it */
export const stopsShort = (up: number) => BALL.inHands.short * (1 - overHead(up));
/** ...and for how long (s) it is drawn behind */
const inHandsFor = (up: number) => lerp(BALL.inHands.time[0], BALL.inHands.time[1], overHead(up));
const overHead = (up: number) => smoothstep(BALL.inHands.heights[0], BALL.inHands.heights[1], up);

/**
 * Where the ball is drawn: between its last two simulated positions, or, on a frame a hit-stop
 * holds, where it was touched (`held`).
 */
export function drawnBallPos(
  prev: { x: number; y: number; z: number },
  cur: { x: number; y: number; z: number },
  alpha: number,
  held: { x: number; y: number; z: number } | null,
  out: THREE.Vector3,
): THREE.Vector3 {
  if (held) return out.set(held.x, held.y, held.z);
  return out.set(lerp(prev.x, cur.x, alpha), lerp(prev.y, cur.y, alpha), lerp(prev.z, cur.z, alpha));
}

const _at = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _dq = new THREE.Quaternion();
export { BALL };
