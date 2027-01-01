import * as THREE from 'three';
import { ASSIST, COURT, PLAYER, type SetLevel } from '../config';
import { Rng } from '../core/mathx';
import { BOARD_X, BOARD_Z, type BallEnv, type CollisionEvent } from '../physics/ball';
import type { Action, Athlete } from './athlete';
import type { AttackTarget } from './approachAssist';
import { BallEntity, type TouchKind } from './ballEntity';
import type { AiHost, Brain } from './brains';
import { ContactSystem, type ContactEvent, type SetOption } from './contact';
import { Judge, type Outcome } from './judge';
import { defaultPassTarget, defaultSetOptions } from './plays';
import { Seat, type SeatHost } from './seat';
import { chaseOf, playBackTarget, type Chase } from './wideChase';
import { keepApart } from './rightOfWay';
import type { SetPick } from './setterCalls';

/**
 * What the simulation asks of whoever runs it, and what it tells them. The answers come from
 * outside because they are not the simulation's to know: where the player is looking is the
 * camera's, how much the aim is helped is a setting.
 */
export interface SimulationHooks {
  /** how much this player's aim is helped (0..1). Asked only of an athlete a player plays: an AI player's is `ASSIST.ai` */
  aimAssist(a: Athlete): number;
  /** how much this player's set is helped (0..1); their aim assist when not given */
  setAssist?(a: Athlete): number;
  /** the player sets by feel, with no timing cues (a setting): their set's windows are wider */
  setByFeel?(): boolean;
  /** where this athlete is aiming on the floor */
  aimTargetFor(a: Athlete, out: THREE.Vector3): THREE.Vector3;
  /**
   * A touch was resolved, and nothing has acted on it yet: the judge is not armed and the drill has
   * not heard. What has to be shown before the drill's own words goes here (the grade, ahead of the
   * drill's banner).
   */
  touched?(ev: ContactEvent): void;
  /** a touch was resolved: a clean one has armed the judge, and the drill has heard of it */
  contact(ev: ContactEvent): void;
  /** a touch a brain made without the contact system (the AI setter's set) */
  aiContact(a: Athlete, kind: TouchKind, speed: number): void;
  /** the ball hit the floor, the net, a post */
  ballEvent(e: CollisionEvent): void;
  /** a float has just broken, and how hard */
  floatBreak(strength: number): void;
  /** the judge called the rally */
  outcome(o: Outcome): void;
  /** how hard the player's set is to time (a setting; Easy without one) */
  setLevel?(): SetLevel;
}

/** the drill being played, as the simulation sees it */
export interface SimDrill {
  step(dt: number): void;
  /** a touch was resolved. A clean one has armed the judge by now */
  onContact?(ev: ContactEvent): void;
  /**
   * A swing met no ball, whoever's ball it was. It is not a touch: the ball goes on as if nobody had
   * swung, so it is told apart from one, and a drill that hears only touches plays on through it.
   */
  onMiss?(ev: ContactEvent): void;
  onOutcome(o: Outcome): void;
  passTarget?(a: Athlete): { x: number; y: number; z: number; apex: number };
  setOptions?(a: Athlete): SetOption[];
  /** the hitter the player picked for this set, if any */
  setPick?(a: Athlete): SetPick | null;
  /** how many pick keys the player has pressed so far */
  setPresses?(a: Athlete): number;
  canServe?(a: Athlete): boolean;
  /** the next ball is the player's to set (a pass is in the air for them): their seat takes the last steps onto it, and takes them up for it */
  userSetsNext?(): boolean;
  /** what the player's attack is heading for (the approach assist follows the run to it); null: no attack of theirs */
  userAttack?(): AttackTarget | null;
}

/**
 * The simulation: the athletes, the players' seats, the ball, the clock, the random stream, the
 * brains, the contact system and the judge, and the one step that moves them all. It has no renderer and no DOM, so it
 * can be built and stepped in a unit test (docs/adr/0010). `Game` holds one and draws it.
 */
export class Simulation implements AiHost {
  athletes: Athlete[] = [];
  /** the players: one seat each. Seat 0 is this machine's player; a game nobody is playing has none */
  readonly seats: Seat[] = [];
  readonly ball = new BallEntity();
  readonly env: BallEnv = { netTop: COURT.netHeightMen };
  readonly rng = new Rng(2024);
  readonly brains = new Map<Athlete, Brain>();
  readonly contact: ContactSystem;
  readonly judge = new Judge();
  drill: SimDrill | null = null;
  simTime = 0;
  /** rally modes: is the ball in play (AI teams read this) */
  ballLive = false;
  /** a ball one team may chase into the other free zone and play back outside the antenna (FIVB 10.1.2), worked out at the start of each step */
  chase: Chase | null = null;
  /**
   * The side along x the referee's stand is on: +1 as the hall is built. A match that changes ends
   * turns the hall round the court, not the teams (docs/adr/0019), and says so here: the stand is
   * solid, so the play has to know which post it is by. Every athlete is told each step.
   */
  refSide: 1 | -1 = 1;

  constructor(private hooks: SimulationHooks) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const sim = this;
    this.contact = new ContactSystem({
      ball: this.ball,
      get simTime() {
        return sim.simTime;
      },
      env: this.env,
      // a player's is a setting. An athlete nobody plays has the play's own number: `isUser`, not a
      // seat, since a drill can hand the player's athlete to a brain (the Mini Rally under `autoUser`)
      aimAssist: (a) => (a.isUser ? hooks.aimAssist(a) : ASSIST.ai),
      setAssist: (a) => (a.isUser ? (hooks.setAssist ?? hooks.aimAssist)(a) : ASSIST.ai),
      setByFeel: () => hooks.setByFeel?.() ?? false,
      aimTargetFor: (a, out) => hooks.aimTargetFor(a, out),
      emitContact: (ev) => this.touched(ev),
      rand: () => this.rng.next(),
      passTarget: (a) => this.playBack(a) ?? this.drill?.passTarget?.(a) ?? defaultPassTarget(a, this.ball),
      setOptions: (a) => this.drill?.setOptions?.(a) ?? defaultSetOptions(a),
      setPick: (a) => this.drill?.setPick?.(a) ?? null,
      setPresses: (a) => this.drill?.setPresses?.(a) ?? 0,
      setLevel: () => hooks.setLevel?.() ?? 'easy',
      canServe: (a) => (this.drill?.canServe ? this.drill.canServe(a) : !this.ball.active || this.ball.state.rest),
    });
    // an attack is aimed where its player looks: that is in their seat's intent
    this.contact.userAimYaw = (a) => this.seatOf(a)?.intent.yaw ?? 0;
  }

  /** give a player a seat: the athlete is theirs to play from now on */
  addSeat(athlete: Athlete, host: SeatHost = {}): Seat {
    const seat = new Seat(this.seats.length, athlete, this, host);
    this.seats.push(seat);
    return seat;
  }

  /** the seat that plays this athlete, if a player does */
  seatOf(a: Athlete): Seat | undefined {
    return this.seats.find((s) => s.athlete === a);
  }

  /** the athlete of this machine's player (seat 0) */
  get me(): Athlete {
    return this.seats[0].athlete;
  }
  set me(a: Athlete) {
    if (this.seats.length) this.seats[0].athlete = a;
    else this.addSeat(a);
  }

  setBrain(a: Athlete, b: Brain): void {
    this.brains.set(a, b);
  }

  clearBrains(): void {
    this.brains.clear();
  }

  /**
   * A touch was resolved. A clean one puts the rally in the judge's hands, then the drill hears of
   * it, then whoever runs the game: nobody who builds a simulation has to remember to do either.
   * A missed swing, or a touch the ball did not leave (a lift), arms nothing. A lift is graded a
   * Miss too, but it is a touch, and a fault: the drill hears of it as one.
   */
  private touched(ev: ContactEvent): void {
    this.hooks.touched?.(ev);
    if (ev.grade !== 'Miss' && ev.speed > 0) {
      this.judge.played(this.ball);
      this.judge.arm(this.ball);
    }
    if (ev.grade === 'Miss' && !ev.fault) this.drill?.onMiss?.(ev);
    else this.drill?.onContact?.(ev);
    this.hooks.contact(ev);
  }

  /** a chaser's touch on the ball over there goes back outside the same antenna (a dive's too) */
  private playBack(a: Athlete): { x: number; y: number; z: number; apex: number } | null {
    const c = this.chase;
    if (!c || c.team !== a.side || this.ball.pos.z * a.side >= 0) return null;
    return playBackTarget(this.ball.pos, c.sx, a.side);
  }

  onAiContact(a: Athlete, kind: TouchKind, speed: number): void {
    this.hooks.aiContact(a, kind, speed);
  }

  /** where the live ball is, or comes down, past the boards: open to the athletes on that half, who may hurdle them after it (`Athlete.openBoard`) */
  private readonly boardSpot = { x: 0, z: 0 };
  private openBoards(): void {
    const b = this.ball;
    let open = false;
    // (only a player near the boards, or behind them, can use it: nobody else asks for the flight)
    const reach = PLAYER.boardRoom + PLAYER.hurdle.takeoff;
    const near = this.athletes.some((a) => Math.abs(a.pos.x) > BOARD_X - reach || Math.abs(a.pos.z) > BOARD_Z - reach);
    if (near && this.judge.armed && b.active) {
      const past = (x: number, z: number) => Math.abs(x) > BOARD_X || Math.abs(z) > BOARD_Z;
      const pred = b.ensurePrediction(this.env);
      const at = pred.landT > 0 && past(pred.land.x, pred.land.z) ? pred.land : past(b.pos.x, b.pos.z) ? b.pos : null;
      if (at) {
        this.boardSpot.x = at.x;
        this.boardSpot.z = at.z;
        open = true;
      }
    }
    const c = this.chase;
    for (const a of this.athletes) {
      a.chaseSide = c && c.team === a.side ? c.sx : 0;
      a.pointOn = this.ballLive;
      a.refSide = this.refSide;
      // (their boards too, on a chase of our ball out wide)
      a.openBoard = open && (this.boardSpot.z * a.side > 0 || a.chaseSide !== 0) ? this.boardSpot : null;
    }
  }

  /** arms put out on the floor for a ball that never came, and no button holding them there (`PLAYER.poseHold`) */
  private leftUp(a: Athlete, act: Action): boolean {
    if (act.resolved || a.state !== 'ground' || (act.kind !== 'pass' && act.kind !== 'set' && act.kind !== 'block')) return false;
    if (act.held && this.seatOf(a)) return false;
    return this.simTime - Math.max(act.t0, act.releaseT) > PLAYER.poseHold;
  }

  /** one fixed step: brains, each player's seat (the auto jump set), athletes, the players' actions, contacts, the ball, the judge, the drill, in that order */
  step(dt: number): void {
    this.simTime += dt;
    // every new touch is counted, armed or not (an AI setter's set does not arm the judge)
    this.judge.see(this.ball);
    this.chase = chaseOf(this.judge, this.ball, this.env);
    for (const [a, b] of this.brains) {
      // (a blocker says what it means to do every step, or it is not blocking)
      a.blockPlan = null;
      // ...and so does anyone getting low, or reaching, for a ball: a pose nobody asks for any more is over. (It stayed until
      // the same brain took it back: a middle who came off for the libero had crouched at the side for the whole of a rotation)
      a.low = a.reachUp = 0;
      a.sent = a.sentHands = false;
      b.step(dt, this);
    }
    // each player's arms get ready, and their body goes up for a set by itself (Auto jump set)
    for (const seat of this.seats) seat.beforeStep();
    // assist magnet for a player's mid-air drift
    for (const seat of this.seats) this.contact.magnet(seat.athlete);
    this.openBoards();
    for (const a of this.athletes) a.step(dt, this.simTime);
    // out wide, nobody stands in the way of the team whose ball it is
    keepApart(this.athletes, this.chase);
    // each player's held actions (a pass, a set, a block waiting on its moment)
    for (const seat of this.seats) seat.actions.step(dt);
    this.contact.step(this.athletes);
    // cleanup finished actions
    for (const a of this.athletes) {
      const act = a.action;
      if (!act) continue;
      if (act.kind === 'swing' && act.resolved && this.simTime > act.contactT + 0.35) a.endAction();
      // a wind-up never released before landing is dropped
      else if (act.kind === 'windup' && a.state === 'land' && a.stateT >= 0 && act.t0 < this.simTime - a.stateT) a.endAction();
      else if (act.kind === 'block' && !act.held && this.simTime > act.releaseT + 0.25) a.endAction();
      else if (act.kind === 'toss' && this.simTime > act.t0 + 1.6) a.endAction();
      else if (act.kind === 'set' && act.resolved && this.simTime > act.contactT + 0.45) a.endAction();
      else if (act.kind === 'pass' && act.resolved && this.simTime > act.contactT + 0.4) a.endAction();
      else if (this.leftUp(a, act)) a.endAction();
    }
    this.ball.step(dt, this.env, this.simTime);
    this.contact.besideTheHand(this.athletes);
    for (const e of this.ball.events) this.hooks.ballEvent(e);
    if (this.ball.broke > 0) this.hooks.floatBreak(this.ball.broke);
    const out = this.judge.step(this.ball, this.ball.events, this.env.netTop);
    if (out) {
      // called: the ball is out of play from here, in the air or on the floor (`BallEntity.dead`)
      this.ball.callDead(this.simTime);
      this.hooks.outcome(out);
      this.drill?.onOutcome(out);
    }
    this.drill?.step(dt);
  }
}
