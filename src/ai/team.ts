import * as THREE from 'three';
import { BALL, CONTACT, COURT, MATCH, PLAYBOOK, PLAYER, TIMING, type AiTuning, type PositionId, type ServeKind } from '../config';
import { clamp, dirFromYaw, lerp, Rng, wrapAngle, yawFromDir } from '../core/mathx';
import type { V3 } from '../physics/ball';
import { solveApex } from '../physics/solve';
import type { Athlete, AthleteCmd } from '../game/athlete';
import type { Touch } from '../game/ballEntity';
import type { AiHost, Brain } from '../game/brains';
import { applyCalls, callOptions, runCalls, sideLane, syncRuns, type CallHitters } from '../game/callRuns';
import { COMBOS, type Combo } from '../game/combos';
import { diveReach } from '../game/dive';
import { lungeAt, planPancake } from '../game/pancake';
import { platformArrival } from '../game/firstTouch';
import { routeVia, steerVia } from '../game/netRoute';
import type { Slot } from '../game/rotation';
import type { TeamPlayView } from '../game/routes';
import { clashes, clashWith, SETTER_KEYS, SetterCalls, type SetterKey } from '../game/setterCalls';
import { oneHandBall } from '../game/oneHand';
import { semiPlay } from '../game/semiSystem';
import { deepShare, highApex, highSpot, laneApex, setTime } from '../game/setFlight';
import { hurriedPass, middleQuick, offNet, passZone, type PassZone, setsUser } from '../game/passZone';
import { HANDS_FWD, HANDS_UP, planSetJump, setHop } from '../game/setJump';
import {
  attackHeight,
  BACKUP_TARGET,
  D_PLAY,
  firstBallAim,
  isQuick,
  laneFor,
  COVER_PLAY,
  PIPE_HIGH_Z,
  quickSetFor,
  SET_PLAYS,
  SETTER_PLAYS,
  SETTER_SPOT,
  setterReachY,
  setterTouchY,
  type AttackLane,
  type SetPlay,
} from '../game/plays';
import { BlockerBrain } from './blocker';
import { easeYaw, moveTo, netYaw, stop, turnedTo } from './brain';
import { attackKind, pinShade, readSpots, seamSpot } from './defence';
import { giveWay, shoulderToShoulder, type Mate } from './giveWay';
import { HitterBrain } from './hitter';
import { blockJump, MiddleBlocker } from './middle';
import { Scout } from './scout';
import { situationOf, type Situation } from './situation';
import { BallRead, hitterContact, hitterSeenUp } from './read';
import { ServerBrain } from './server';
import { aiSetterRead, SetterBrain, TIGHT_TOUCH, type SetCall } from './setter';

/** the six team slots: jobs, not people (the Mini Rally has no rotation; in a match a rotation changes who holds each: `TeamAI.seatAll`) */
export type { Slot };
export const SLOTS: Slot[] = ['S', 'OH1', 'MB', 'OPP', 'OH2', 'L'];
export const SLOT_ROLE: Record<Slot, PositionId> = { S: 'S', OH1: 'OH', MB: 'MB', OPP: 'OPP', OH2: 'OH', L: 'L' };
export const USER_SLOT: Record<PositionId, Slot> = { OH: 'OH1', OPP: 'OPP', MB: 'MB', S: 'S', L: 'L' };
/** which hitter of a play (SETTER_KEYS) each slot is: the back-row outside hits the pipe */
export const SLOT_KEY: Partial<Record<Slot, SetterKey>> = { OH1: 'OH', MB: 'MB', OPP: 'OPP', OH2: 'PIPE' };
/** the lane each hitting slot attacks from when no play is on */
const SLOT_LANE: Partial<Record<Slot, PositionId>> = { OH1: 'OH', MB: 'MB', OPP: 'OPP', OH2: 'L' };

/**
 * A combination play the AI setter runs (`AI.plays`), called on their free ball (`free`) or signalled
 * before their serve (`receive`). `signalled`: the hitters know it and line up for it; `running`:
 * the pass was good enough and the runs are on; `off`: it wasn't, the setter runs the base sets.
 */
export interface TeamPlay {
  combo: Combo;
  on: 'free' | 'receive';
  state: 'signalled' | 'running' | 'off';
  /** each hitter's route in it (yours, when you are a hitter of ours, is your own call) */
  calls: SetterCalls;
  /**
   * AI hitters who gave way to you: you changed your route onto their spot once the play was
   * running (too late for the setter to call another). They wait for a high ball and get no set.
   */
  yields: Set<SetterKey>;
}

/** the three who pass the serve (the two outsides and the libero) */
export const PASSERS: ReadonlySet<Slot> = new Set<Slot>(['OH1', 'OH2', 'L']);
/** the back row: the setter, the libero and the back-row outside (Mini Rally has no rotation) */
export const BACK_ROW: ReadonlySet<Slot> = new Set<Slot>(['S', 'L', 'OH2']);

type Spot = { x: number; z: number };

/** the two ways on the floor, from `a` to `b` and from `c` to `d`, cross */
function crosses(a: Spot, b: Spot, c: Spot, d: Spot): boolean {
  const side = (p: Spot, q: Spot, r: Spot) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
/** formations for the home side (+z); mirrored for the away side */
const FORM: Record<'receive' | 'defense' | 'offense', Record<Slot, Spot>> = {
  receive: {
    S: { x: 2.3, z: 1.7 },
    OH1: { x: -2.5, z: 6.0 },
    MB: { x: 0.4, z: 2.2 },
    OPP: { x: 3.4, z: 3.0 },
    OH2: { x: 0.0, z: 6.5 },
    L: { x: 2.5, z: 6.2 },
  },
  defense: {
    S: { x: 2.8, z: 6.2 },
    OH1: { x: -3.0, z: 0.7 },
    MB: { x: 0.0, z: 0.7 },
    OPP: { x: 3.0, z: 0.7 },
    OH2: { x: 0.0, z: 8.5 },
    L: { x: -2.9, z: 6.2 },
  },
  offense: {
    S: { x: SETTER_SPOT.x, z: SETTER_SPOT.z },
    OH1: { x: -4.85, z: 3.7 },
    MB: { x: 0.35, z: 2.8 },
    OPP: { x: 4.7, z: 3.4 },
    OH2: { x: -0.4, z: 6.4 },
    // the libero plays left back in defence, so it waits on that side while we attack (it no longer
    // runs across the back-row outside's path on every transition)
    L: { x: -2.4, z: 6.0 },
  },
};

/** with the setter in the front row the setter and the opposite change places in defence: the setter blocks at right front, the opposite digs at right back */
const SETTER_FRONT: Record<Slot, Slot> = { S: 'OPP', OPP: 'S', OH1: 'OH1', MB: 'MB', OH2: 'OH2', L: 'L' };

/** with the setter at 1, on their serve, the opposite and the front-row outside play each other's pins for the rally (`TeamAI.pinsSwapped`) */
const PIN_SWAP: Record<Slot, Slot> = { S: 'S', OH1: 'OPP', MB: 'MB', OPP: 'OH1', OH2: 'OH2', L: 'L' };

/** where each job stands for a serve in a match's rotation, in the team's own frame (`x` to its right, `z` from the net) */
export interface LineUp {
  /** for their serve */
  receive: Record<Slot, Spot>;
  /** for our own: where the server waits for the whistle, behind the end line (the other five stand where they defend from) */
  server: Spot;
  /** how far (m) nearer the net, or further from it, an AI player keeps than the user when the line-up has them so (`MATCH.keepOrder`) */
  keep: number;
  /** how far (m) from its place in the line-up an AI player goes to keep that (`MATCH.orderFault.give`) */
  give: number;
  /** the receivers may leave their order once the server has tossed, not only once the serve is hit (the 2026 trial rule: `MATCH.freeAtToss`) */
  free: boolean;
  /** the opposite is at left front and the outside at right front (the setter at 1): on their serve each hits the first ball from the pin it stands at (`Rotation.oppositeLeft`; absent: not this rotation) */
  oppositeLeft?: boolean;
}

export type Job = 'base' | 'receive' | 'set' | 'attack' | 'block' | 'cover' | 'serve' | 'free';

/** hand a player a job, where to do it, and whether they are in a hurry to get there */
type SetJob = (a: Athlete | undefined, job: Job, spot?: Spot, run?: boolean, due?: number) => void;

/**
 * A ball a defender on `side` digs (as well as `AI.digSkill`) rather than passes (`AI.defenderSkill`):
 * the other team's attack, and any ball off a block. Off their block it is our attack coming back
 * (a cover); off our own it is their attack deflected into our court, still their hit, read off the
 * hands as a dig is (it was passed, as well as a serve, until PR #165's review).
 */
export function digsIt(lt: Pick<Touch, 'side' | 'kind'> | null | undefined, side: 1 | -1): boolean {
  if (lt?.kind === 'block') return true;
  return lt?.side !== side && (lt?.kind === 'spike' || lt?.kind === 'tip');
}

/**
 * How hard to go (0-1 of a shuffle's top speed) to be set `d` m away in `left` s (`AI.pace`): the
 * pace that arrives `early` s before the moment, never under `min`. 1: no moment to pace to, or a
 * shuffle would be late (go as fast as it takes).
 */
export function paceFor(ai: AiTuning, d: number, left: number, shuffleSpeed: number): number {
  const P = ai.pace;
  const t = left - P.early;
  if (left <= 0 || t <= 0.05) return 1;
  const need = d / t / shuffleSpeed;
  return need >= 1 ? 1 : Math.max(P.min, need);
}

/** a touch that is not an attack, a serve or a block: sent over the net it is a free ball */
const FREE_KINDS: ReadonlySet<string> = new Set(['pass', 'dig', 'set', 'free']);

/**
 * Free-ball defence, back row (home side): with the setter gone to the net and the front row off it
 * at their approach starts, the libero and the back-row outside split the court behind them, the
 * libero in the middle of it to take most balls. (Inferred spots: coaching sources give the shape, a
 * W with the setter at the net, not the numbers.)
 */
const FREE_BACK: Record<'L' | 'OH2', Spot> = { L: { x: -1.2, z: 5.6 }, OH2: { x: 2.0, z: 6.2 } };

/**
 * The setter's read of a pass on its way in, made AI.setterRead after the pass and
 * called out loud. It is the decision, not a forecast: the set follows it.
 * - `in`: in system, the hitters' calls are on (quicks, fast sets); a ball on the tape too (jump-set)
 * - `semi`: semi-system: every hitter runs the set the pass allows (semiPlay: a go or a hut, a
 *   fast, a shoot, a bic) and calls it; the middle's quick only inside the 3 m line (`middleQuick`)
 * - `out`: out of system ("HIGH!"), high balls only (no quick; a called fast set goes up high)
 * - `help`: the setter cannot get there; someone else plays the second ball, no set
 * Zones in AI.zones (src/game/passZone.ts); a setter who gets there late calls HIGH!, unless it is
 * inside the 3 m line: there they set it from the floor, the quick too (MatusGib, 2026-12-05).
 */
export interface SetterRead {
  /** the touch (pass, dig, free ball) this read is for */
  touch: unknown;
  setter: Athlete;
  call: 'in' | 'semi' | 'out' | 'help';
  /** where the setter takes it (the latest read: the call may be worse, never better) */
  zone: PassZone;
  /** where the setter will take the ball (their feet), and how far that is from their spot */
  at: Spot;
  off: number;
  /**
   * The ball never comes up to the setter's hands (a low dig): they can only get it up, with the
   * platform or a dive, and call no set. The call is `out`, so their hitters wait for the high ball
   * that comes off the arms; nothing is said (MatusGib, 2026-12-08)
   */
  bumps?: boolean;
}

/** a setter's calls from best to worst: a call is only ever changed for a worse one */
const CALL_ORDER: readonly SetterRead['call'][] = ['in', 'semi', 'out', 'help'];

/** one AI player in a team: executes the job the coordinator assigns */
export class TeamPlayer implements Brain {
  job: Job = 'base';
  spot: Spot = { x: 0, z: 0 };
  /** in a hurry to get to `spot` (see `AI.chase`) */
  run = false;
  /** when to be set at `spot` by (paced to it: `AI.pace`); 0: as soon as they get there */
  due = 0;
  /** this player's own habit this rally: how far off the book spot they stand (`AI.sit.personal`) */
  personal: Spot = { x: 0, z: 0 };
  readonly setter: SetterBrain;
  readonly hitter: HitterBrain | null;
  readonly blocker: BlockerBrain | MiddleBlocker;
  readonly server: ServerBrain;
  /** this ball's platform timing error, a standard normal draw: one a ball, drawn with the form */
  private errDraw = 0;
  /** how high off the floor the hands will take this ball (m) */
  private handsAt = 0;
  /** when the ball this player last put the arms out for is on them (sim time) */
  private metAt = 0;
  /** this ball will be met up where an easy one is (`CONTACT.passHeight`): there is time to be under it there */
  private waist = false;
  /** the high ball this hitter sets back over with the hands (out of system: `AI.outOfSystemFree`) */
  setOverFor: Touch | null = null;
  /** this ball, out of reach, is dived for anyway (decided once a ball) */
  private anyway = false;
  private anywayFor: unknown = null;
  private b: V3 = { x: 0, y: 0, z: 0 };
  /** how well this player passes a serve or a free ball (`AI.defenderSkill`), and digs an attack (`AI.digSkill`) */
  skill: number;
  digSkill: number;
  /** this player's read of the other team's set (where the attack will be), and of the ball's last touch */
  readonly setRead: BallRead;
  readonly hitRead: BallRead;
  readonly coverRead: BallRead;
  /** when this player was last covering (s) */
  coverT = -10;
  /** where the body means to face, eased (`watch`): its own, so a move's hips or run never feed back into it */
  private look: number | null = null;
  /** turned to run to its spot in play (`AI.footwork.keep`) */
  private running = false;
  /** the spot it turned to run to: another one is looked at afresh */
  private readonly ranTo: Spot = { x: 0, z: 0 };
  /** turned to run at the ball it is sent to (`AI.chase`), and the touch it was sent off */
  private turned = false;
  private turnedFor: Touch | null = null;
  /** turned to jog back to its spot between points (`AI.between`) */
  private jogging = false;
  /** their hit it is to be stopped for, split step loaded, wherever it has got to (the middle back on a seam: `TeamAI.readBlockSeam`); 0: none */
  settleFor = 0;
  /** when `look` was last eased (s) */
  private lookT = -Infinity;
  /** what it was doing as the rally went on: kept for a reaction time after the whistle (`TeamAI.holding`) */
  private readonly going: AthleteCmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: null };
  /**
   * Just come on from the side (a match's replacement, `TeamAI.seatAll`): it runs to its place for
   * the next serve, where the others jog back to theirs, until that ball is in play. A libero
   * comes on at a run: the walk from the side is longer than the time between two serves.
   */
  comingOn = false;
  /** scratch: where its eyes go between points (`TeamAI.gazeAt`), and its hands (`underTheHands`) */
  private readonly gazeP = { x: 0, y: 0, z: 0 };
  private readonly hp = new THREE.Vector3();
  /** where the set read put this defender: held while their attack flies (null: no read this rally) */
  readSpot: Spot | null = null;

  constructor(
    public athlete: Athlete,
    public slot: Slot,
    public team: TeamAI,
  ) {
    const D = athlete.ai.defence;
    this.skill = athlete.ai.defenderSkill;
    this.digSkill = athlete.ai.digSkill;
    this.setRead = new BallRead({ react: D.react, reactSd: D.reactSd, err: D.readErr });
    this.hitRead = new BallRead({ react: D.hitReact, reactSd: D.hitReactSd, err: 0 });
    this.coverRead = new BallRead({ react: athlete.ai.cover.react, reactSd: D.hitReactSd, err: 0 });
    const s = athlete.side;

    const setterFace = s === 1 ? Math.PI / 2 : -Math.PI / 2;
    this.setter = new SetterBrain(athlete, { x: SETTER_SPOT.x * s, z: SETTER_SPOT.z * s }, setterFace);
    this.setter.shouldPlay = () => this.job === 'set';
    // the team's setter jump-sets any pass not out of system (`AI.jumpSet`); anyone else setting (the libero backing up) stays on the floor
    this.setter.jumps = slot === 'S' && this.ai.jumpSet;
    this.setter.call = (g) => team.callSet(g, this.athlete);
    this.setter.onSet = (c) => team.onSet(c.hitter);
    this.setter.dumps = () => team.meansToDump(athlete);
    const lane = this.ownLane();
    this.hitter = lane ? new HitterBrain(athlete, lane) : null;
    if (this.hitter) {
      this.hitter.isMySet = (g) => team.setFor === athlete && g.ball.lastTouch?.kind === 'set' && g.ball.lastTouch.side === s;
      this.hitter.blockers = () => team.opponents?.frontRow() ?? [];
      this.hitter.defenders = () => (team.opponents ? [...team.opponents.players.values()] : []);
      this.hitter.inSystem = () => team.setInSystem;
      this.hitter.backRow = this.backRowHitter;
      this.baseRun();
    }
    this.blocker =
      slot === 'MB'
        ? Object.assign(
            new MiddleBlocker(
              athlete,
              FORM.defense.MB.x * s,
              () => team.opponents?.players.get('MB') ?? null,
              () => team.frontRow().filter((w) => w !== athlete),
              () => team.triplePlace(1),
            ),
            { setTo: () => team.theirSetFor(), scout: team.scout, theirSetter: () => team.theirSetter() },
          )
        : Object.assign(new BlockerBrain(athlete, FORM.defense[team.seatOf(slot)].x * s), {
            wing: true,
            mate: () => team.players.get('MB') ?? null,
            tripleSpot: () => team.tripleSpot(athlete),
            setTo: () => team.theirSetFor(),
            reads: team.pinReads,
            scout: team.scout,
          });
    this.server = new ServerBrain(athlete);
  }

  /** this job hits from the back row: the pipe, and the opposite's D when the setter is in the front row */
  private get backRowHitter(): boolean {
    return this.slot === 'OH2' || (this.slot === 'OPP' && this.team.setterFront);
  }

  /** the lane this job attacks from when no play is on (null: it does not attack): by the pin it hits from now (`TeamAI.hitsAs`) */
  private ownLane(): AttackLane | null {
    const role = SLOT_LANE[this.team.hitsAs(this.slot)];
    if (!role) return null;
    const side = this.athlete.side;
    return this.slot === 'OPP' && this.team.setterFront ? sideLane(D_PLAY.lane, side) : laneFor(role, side);
  }

  /** no play on: the hitter's own lane, and (the front row) its own read of the pass for a quick or a fast set */
  baseRun(): void {
    const h = this.hitter;
    const lane = this.ownLane();
    if (!h || !lane) return;
    h.lane = lane;
    h.inFront = undefined;
    h.around = null;
    h.missedRun = false;
    h.setAt = (g) => this.team.passToSetter(g)?.t ?? null;
    h.passToSetter = this.backRowHitter ? null : (g) => this.team.passToSetter(g);
  }

  reset(): void {
    this.hitter?.reset();
    this.blocker.reset();
    this.server.phase = 'idle';
    this.setRead.reset();
    this.hitRead.reset();
    this.readSpot = null;
  }

  /**
   * Playing the ball, or in a move that must not be bent (an approach, a jump): keeps its line. A
   * blocker keeps it at the net; on its way there from off it, it walks round team-mates as anyone
   * does. (Two going to block on each other's side walked through each other on the way: the
   * opposite and the outside changing sides after the first ball in a match, #183.)
   */
  get firm(): boolean {
    const a = this.athlete;
    if (a.state !== 'ground' && a.state !== 'land') return true;
    if (this.job === 'block') return Math.abs(a.pos.z) < a.ai.giveWay.net;
    if (this.job === 'receive' || this.job === 'free' || this.job === 'set' || this.job === 'serve') return true;
    return !!this.hitter && this.hitter.phase !== 'ready' && this.hitter.phase !== 'recover';
  }

  step(dt: number, g: AiHost): void {
    this.act(dt, g);
    this.athlete.gaze = this.team.gazeAt(this.slot, this.athlete, this.gazeP);
    // anyone just walking to a spot gives way to the others
    if (!this.firm) giveWay(this.athlete, this.team.mates(this.athlete));
    // (what it was doing as the rally went on: kept for a reaction time after the whistle)
    if (g.ballLive && !this.team.between) {
      Object.assign(this.going, this.athlete.cmd);
      this.comingOn = false;
    }
  }

  /**
   * A match: it is this player's turn to serve the next ball. It goes back behind the end line at a
   * run, not the others' jog: from the net, where the player who rotates to 1 was, that is 12 m and
   * more, and the whistle is not far off.
   */
  private get toServe(): boolean {
    const T = this.team;
    return !!T.lineUp && T.serving && this.slot === T.serverSlot;
  }

  /** this player held another job until now (`TeamAI.seatAll`): what it was doing as the rally went on is still what it was doing */
  carryOn(from: TeamPlayer): void {
    Object.assign(this.going, from.going);
  }

  /**
   * Where the body faces with nothing else to face (`AI.watch`): towards the ball, at most `max` rad
   * off the net, turning no faster than `AI.watch.rate`. On our own serve, and with no ball in
   * play, the net.
   */
  private watch(g: AiHost, dt: number, max: number): number {
    const a = this.athlete;
    const want = this.watched(g, max);
    // (eased from where it last meant to look, or from the body if it hasn't been watching: not from
    // the facing command, which a side step's hips or a run's way overwrite)
    const from = this.look !== null && g.simTime - this.lookT <= 2 * dt ? this.look : a.yaw;
    this.look = easeYaw(from, want, this.ai.watch.rate, dt);
    this.lookT = g.simTime;
    return this.look;
  }

  /**
   * the facing `watch` turns to: the ball, at most `max` rad off the net; on our own serve or with no
   * ball in play, the net. A front-row player at the net while the ball is on their side stands square
   * to it (`AI.watch.net`): the head follows the ball
   */
  private watched(g: AiHost, max: number): number {
    const a = this.athlete;
    const net = netYaw(a.side);
    const ball = g.ball;
    const live = ball.active && !ball.state.rest && g.ballLive;
    const ours = ball.lastTouch?.kind === 'serve' && ball.lastTouch.side === a.side;
    const square = this.atNet() && ball.pos.z * a.side < 0;
    return live && !ours && !square ? turnedTo(net, yawFromDir(ball.pos.x - a.pos.x, ball.pos.z - a.pos.z), max) : net;
  }

  /** a front-row player sent to a spot at the net (`AI.watch.net`) */
  private atNet(): boolean {
    return this.team.frontRow().includes(this.athlete) && this.spot.z * this.athlete.side <= this.ai.watch.net;
  }

  /**
   * Defending their attack (`AI.splitStep`): a back-row player, or the off-blocker sent to its read
   * spot, left to defend while their set flies or their attack is on its way. False: not defending (a
   * blocker, someone sent to the ball, any other moment). The back row by the place it defends
   * (`TeamAI.seatOf`): with the setter in the front row the right back is the opposite.
   */
  private digging(): boolean {
    const sit = this.team.situation;
    if (this.job !== 'base' || (sit !== 'theirSet' && sit !== 'theirHit')) return false;
    const back = BACK_ROW.has(this.team.seatOf(this.slot));
    return back || (this.readSpot !== null && this.spot === this.readSpot);
  }

  private act(dt: number, g: AiHost): void {
    const a = this.athlete;
    const face = netYaw(a.side);
    // covering: low, hands ready, and still low as the ball comes off the block until it is read
    // (the animator eases into it and stands up on the run; no effect on movement)
    if (this.job === 'cover') this.coverT = g.simTime;
    // a passer sent to a ball with the platform gets low behind it as it comes (MatusGib, 2026-12-06:
    // "getting low before a pass"); the animator stands it up while it moves
    // (a player running a ball down is up and going flat out, never low)
    const chasing = (this.job === 'receive' || this.job === 'free' || this.job === 'set') && a.cmd.sprint;
    const passing = (this.job === 'receive' || this.job === 'free') && !this.hands;
    a.sent = this.job === 'receive' || this.job === 'free';
    a.sentHands = a.sent && this.hands && this.formFor === g.ball.lastTouch;
    a.low = !chasing && (passing || g.simTime - this.coverT < this.ai.cover.react + 0.3) ? 1 : 0;
    // a platform put out for a ball this player is no longer sent to (someone else took it, it never
    // came, the rally is over) comes back in: nobody runs around in a passing crouch
    const open = a.action;
    // (and a setter's hands, when a team-mate takes the ball off them: `SetterBrain` drops its own only while it is stepped)
    if (
      open &&
      (open.kind === 'pass' || open.kind === 'set') &&
      !open.resolved &&
      a.state !== 'dive' &&
      this.job !== 'receive' &&
      this.job !== 'free' &&
      this.job !== 'set' &&
      g.simTime - open.t0 > this.ai.passDrop
    )
      a.endAction();
    // (back on the floor with no ball to set: the next jump is not a set's)
    if (this.job !== 'set' && a.state === 'ground' && a.airIntent === 'set') a.airIntent = 'attack';
    // a passer stays on the pass until the ball is on its way: nobody plays a ball and is gone in the same step
    // (`PLAYER.afterPass`)
    if ((a.state === 'ground' || a.state === 'land') && a.outOfPass(g.simTime) <= 0) {
      stop(a, a.yaw);
      return;
    }
    // given the ball to play while running in for a set that isn't coming: the approach is broken off
    if (this.hitter?.phase === 'approach' && (this.job === 'receive' || this.job === 'free')) this.hitter.reset();
    // an attack in progress always finishes, whatever the coordinator says; so does standing up out of the plant of
    // one that pulled up, unless the ball is theirs to play
    const playing = this.job === 'receive' || this.job === 'free' || this.job === 'set';
    const busy = this.hitter?.phase !== 'ready' && (this.hitter?.phase !== 'recover' || (!playing && this.hitter.standingUp(g.simTime)));
    if (this.hitter && busy) {
      this.hitter.step(dt, g);
      return;
    }
    // in the air on a block there is nothing else to do; back on the floor a block that is
    // over must not keep the player at the net when the ball is dropping behind them
    if (a.state === 'air' && (a.action?.kind === 'block' || this.job === 'block')) {
      this.blocker.step(dt, g);
      return;
    }
    if (a.action?.kind === 'block' && this.job !== 'block' && a.state !== 'load' && a.action.held && a.stateT > 0.1) {
      a.action.held = false;
      a.action.releaseT = g.simTime;
    }
    // just after the whistle: still going the way it was for a reaction time, then pulling up to
    // watch the ball down (`AI.between`); after that it walks back (the base job, below)
    if ((a.state === 'ground' || a.state === 'land') && this.team.holding(this.slot)) {
      if (this.team.sinceOver() < this.ai.reactionTime) Object.assign(a.cmd, this.going);
      else stop(a, a.yaw);
      return;
    }
    switch (this.job) {
      case 'serve':
        this.server.step(dt, g);
        break;
      case 'set':
        // a ball that got below the hands before the setter got under it: dig it up with the
        // platform (or dive for it) rather than watch it drop
        if (this.underTheHands(g)) this.playFirstOrFree(dt, g);
        else this.setter.step(dt, g);
        break;
      case 'attack':
        if (this.hitter) {
          // out of system the ball will be a high one: wait a little deeper, for a full approach
          const h = this.hitter;
          const start = h.start;
          // (in a match, from a place across the court, the back-row opposite to the D: round the back of the passers first, `TeamAI.wayRound`)
          // (and the passer it comes round first lets it by before leaving for its own run: `TeamAI.letsRound`)
          const round = this.team.wayRound(this.slot, a, start) ?? this.team.letsRound(a);
          h.holdSpot = round ?? (this.team.outOfSystem(g) ? { x: start.x, z: start.z + a.side * this.ai.sit.outDeep } : null);
          // waiting, open to the play (the pass, the setter); with a moment to be there by, walked to on it
          const to = h.holdSpot ?? start;
          h.readyFace = this.watch(g, dt, this.ai.watch.hitter);
          h.readyPace =
            this.due > 0 ? paceFor(this.ai, Math.hypot(to.x - a.pos.x, to.z - a.pos.z), this.due - g.simTime, a.stats.shuffleSpeed) : 1;
          h.step(dt, g);
        } else moveTo(a, this.spot.x, this.spot.z, { face: this.watch(g, dt, this.ai.watch.turn) });
        break;
      case 'block':
        this.blocker.homeX = this.spot.x;
        this.blocker.step(dt, g);
        break;
      case 'receive':
      case 'free':
        this.playFirstOrFree(dt, g);
        break;
      case 'cover':
      case 'base':
      default:
        if (a.action?.kind === 'pass' && a.action.resolved && g.simTime - a.action.contactT > 0.35) a.endAction();
        // (sent somewhere at a run before the serve is live, a setter leaving on the toss, is not walking back)
        if ((a.state === 'ground' || a.state === 'land') && this.team.between && this.job === 'base' && !this.run) this.walkBack(g, dt);
        else if (a.state === 'ground' || a.state === 'land') this.toSpot(g, dt);
        else stop(a, face);
        break;
    }
  }

  /**
   * Between points, to its spot for the next serve: a jog back facing the way, squaring up to the
   * net over the last of it (`AI.between`; once turned, kept to `AI.footwork.keep` short of where it
   * turned). Its own turn-to-run state, `jogging`: the walk's line is not live play's.
   */
  private walkBack(g: AiHost, dt: number): void {
    const a = this.athlete;
    this.running = false;
    const d = Math.hypot(this.spot.x - a.pos.x, this.spot.z - a.pos.z);
    const B = this.ai.between;
    this.jogging = d > B.turn + (this.jogging ? -this.ai.footwork.keep : this.ai.footwork.keep);
    const look = this.watch(g, dt, this.ai.watch.turn);
    moveTo(a, this.spot.x, this.spot.z, {
      face: this.jogging ? undefined : look,
      arrive: B.arrive,
      sprintDist: Infinity,
      urgency: this.comingOn || this.toServe ? 1 : B.jog,
    });
  }

  /** In play, to its spot (a base spot, a read, a cover): eyes on the ball, the feet as the moment asks. */
  private toSpot(g: AiHost, dt: number): void {
    const a = this.athlete;
    this.jogging = false;
    // eyes on the ball: the body faces it, off the net no more than AI.watch.turn (the setter
    // all the way round); the footwork in moveTo turns the hips for a move that would
    // otherwise be run backwards
    // (the setter follows the ball round on its own side, in steps: `SetterBrain.aim`)
    const setter = this.slot === 'S';
    const look = setter ? this.setter.aim(g, this.watched(g, this.ai.watch.setter)) : this.watch(g, dt, this.ai.watch.turn);
    const d = Math.hypot(this.spot.x - a.pos.x, this.spot.z - a.pos.z);
    // defending their attack (`AI.splitStep`): there as fast as it can, facing the ball, never
    // turned to run; a split step lands on their hitter's contact (the off-blocker's too: the
    // team's split step, `TeamAI.splitStep`, leaves out the front row, which blocks)
    const dig = this.digging();
    const hit = dig ? this.team.hitAt() : null;
    if (hit !== null) a.splitT = hit - this.ai.splitStep.dip - this.ai.splitStep.air;
    // off the floor in the hop the feet can't push: it lands where it took off, on the contact,
    // there or short of it ("stopped on or before contact")
    if (hit !== null && g.simTime >= hit - this.ai.splitStep.air && g.simTime < hit) {
      this.running = false;
      stop(a, setter ? this.setter.side(look) : look);
      return;
    }
    // to be stopped as its split step loads: braking in time, wherever it has got to
    if (
      hit !== null &&
      this.settleFor === hit &&
      g.simTime >= hit - this.ai.splitStep.air - this.ai.splitStep.dip - a.speed / PLAYER.decel
    ) {
      this.running = false;
      stop(a, look);
      return;
    }
    // a spot to be set at by a known moment is walked to at the pace that gets there on it,
    // not sprinted to and then stood on (if a shuffle gets there in time)
    const pace = this.run || dig ? 1 : paceFor(this.ai, d, this.due - g.simTime, a.stats.shuffleSpeed);
    // in a hurry: sent somewhere to be there now (running with a team-mate at a ball, the
    // setter releasing to the net), or a moment a shuffle can't make
    const hurry = this.run || (this.due > g.simTime && pace >= 1);
    // from far off they turn and run, facing where they are going; with no hurry only from
    // further than a shuffle is worth (#133: "they walk, because there is time"); once turned,
    // they keep running until nearly there (`AI.footwork.keep`)
    const turnAt = hurry ? this.ai.chase.turn : this.ai.footwork.run;
    // (to that spot: sent to another one, it looks at that way afresh)
    const F = this.ai.footwork;
    const on = this.running && Math.hypot(this.spot.x - this.ranTo.x, this.spot.z - this.ranTo.z) < F.open;
    this.running = !dig && pace >= 1 && d > (on ? Math.min(F.until, turnAt - F.keep) : turnAt + F.keep);
    this.ranTo.x = this.spot.x;
    this.ranTo.z = this.spot.z;
    if (pace < 1) moveTo(a, this.spot.x, this.spot.z, { face: look, arrive: 0.6, sprintDist: Infinity, urgency: pace });
    else if (this.running) moveTo(a, this.spot.x, this.spot.z, { arrive: 0.6, sprintDist: turnAt });
    // nearer, a shuffle or a side step, facing the ball (a defender reading their set: at full
    // speed from any distance)
    else moveTo(a, this.spot.x, this.spot.z, { face: look, arrive: 0.6, sprintDist: dig ? 0 : Infinity });
    if (setter && !this.running && a.cmd.faceYaw !== null) a.cmd.faceYaw = this.setter.side(a.cmd.faceYaw);
  }

  /**
   * Intercept the ball and pass it (to the setter, or over as a free ball): with the platform, or
   * overhand when a slow ball comes down at head height (`AI.overhand`); a ball the platform can't
   * get to on foot is run down and dived for (PLAYER.dive*). A ball going by to one side is played
   * with the platform out to that side (the contact system finds it).
   */
  private playFirstOrFree(dt: number, g: AiHost): void {
    const a = this.athlete;
    const ball = g.ball;
    const now = g.simTime;
    if (!ball.active || ball.lastTouch?.athlete === a) {
      stop(a, netYaw(a.side));
      return;
    }
    // an attack off a green set: the hitter hid the shot until the hand, so the dig starts late
    // (still facing it: the eyes are on the ball, the feet are not yet going)
    const hit = ball.lastTouch;
    if (hit?.green && hit.side !== a.side && now - hit.t < this.ai.greenSetDigDelay) {
      stop(a, this.watch(g, dt, this.ai.watch.turn));
      return;
    }
    // resolve first: the closest approach happens as the ball drops past the platform
    if (a.action?.kind === 'pass' && !a.action.resolved) {
      g.contact.tryPass(a, a.action);
      const out = now - a.action.t0;
      // (one that has gone by is let go: the arms come in, and the eyes follow it. One still on its way
      // has not: put out too soon the platform stays out, and the pass is an early one)
      const past = Math.max(this.metAt - now, 0) + this.ai.goFor.past;
      const gone = a.action.form === 'platform' && out > this.ai.passDrop && g.contact.passGap(a, past) > this.ai.goFor.short;
      if (out > 1.2 || gone) a.endAction();
    }
    // committed to a dive: the slide does the rest
    if (a.state === 'dive') return;
    // a touch is seen a reaction time after it: until then the body stays where the read put it
    // (a coverer, low and watching the block, picks up a ball off it sooner)
    const lt = ball.lastTouch;
    const covering = lt?.kind === 'block' && lt.side !== a.side && now - this.coverT < this.ai.cover.hold;
    const read = covering ? this.coverRead : this.hitRead;
    if (lt) read.look(lt, lt.t, g.rng, this.team.lateRead(lt));
    if (!read.seen(now)) {
      stop(a, this.watch(g, dt, this.ai.watch.turn));
      return;
    }
    const pred = ball.ensurePrediction(g.env);
    // overhand or platform: decided once per ball, for a ball that will still be slow when it comes down
    // to head height, somewhere the player can step to in time (a float serve is taken high, in front)
    const over = this.setOverFor === lt;
    if (this.formFor !== lt) {
      this.formFor = lt;
      // (one who has stepped up for a float is there to take it high)
      const up = lt?.kind === 'serve' && lt.side !== a.side ? this.high : null;
      this.upFrom = up ? a.pos.z * a.side : null;
      const O = up ? { ...this.ai.overhand, ...this.ai.overhand.up } : this.ai.overhand;
      // (setting a free ball over is a set: standing. A first ball is met where it is the least way to go)
      const top = a.height + HANDS_UP;
      this.handsAt = top;
      let least = Infinity;
      for (let i = 0; !over && i <= this.ai.overhand.looks; i++) {
        const up = i / this.ai.overhand.looks;
        const y = lerp(this.ai.overhand.low * a.height, top, up);
        const t = pred.descendThrough(y, now);
        if (t < now) continue;
        pred.posAt(t, this.b);
        const way = Math.hypot(this.b.x - a.pos.x, this.b.z + HANDS_FWD * a.side - a.pos.z) + this.ai.overhand.lower * (1 - up);
        if (way < least) {
          least = way;
          this.handsAt = y;
        }
      }
      const tH = pred.descendThrough(this.handsAt, now);
      let ok = false;
      if (tH > now) {
        const vH = pred.velAt(tH, this.b);
        const vArr = Math.hypot(vH.x, vH.y, vH.z);
        pred.posAt(tH, this.b);
        const run = Math.hypot(this.b.x - a.pos.x, this.b.z - a.pos.z);
        const left = tH - TIMING.passLead - now;
        // (a hitter setting their own high ball over runs to get under it, as far as the flight lets them)
        ok = vArr <= O.maxSpeed && (over || run <= O.maxRun) && left > 0 && run / left <= a.stats.approachSpeed * (over ? 1 : O.pace);
      }
      // (a free ball over from deep in the court is bumped, never pushed with the fingers; a hitter
      // who won't swing at the high ball sets it over whenever they can get under it)
      const deep = this.team.touches >= 2 && this.b.z * a.side > this.ai.freeOver.bumpFrom;
      this.hands = ok && (over || (!deep && (up ?? g.rng.next() < this.ai.overhand.share)));
      this.errDraw = g.rng.gauss();
      this.waist = false;
    }
    // our ball out wide in their free zone (FIVB 10.1.2): played back with the platform, from over there
    const chase = g.chase;
    const wide = !!chase && chase.team === a.side && lt?.side === a.side;
    let hands = this.hands && !wide;
    let tArr = hands ? pred.descendThrough(this.handsAt, now) : -1;
    if (tArr > 0) pred.posAt(tArr, this.b);
    else hands = false;
    // when the ball is on the arms, for the platform to go out by
    let tMet = tArr;
    if (!hands) {
      tArr = tMet = platformArrival(pred, a.height, now);
      if (tArr > 0) {
        pred.posAt(tArr, this.b);
        // an easy ball there is no time to be under at the waist is taken lower, a moment later
        // (settled by the time the platform goes out)
        const { slack, pace, settled } = this.ai.pick.waist;
        const left = tArr - TIMING.passLead - now;
        const run = Math.hypot(this.b.x - a.pos.x, this.b.z + 0.45 * a.side - a.pos.z);
        if (left > settled) this.waist = run < slack + left * a.stats.shuffleSpeed * pace;
        if (!this.waist) {
          tArr = platformArrival(pred, a.height, now, false);
          pred.posAt(tArr, this.b);
          // (still on the way there, it is met anywhere from the waist down)
          tMet = (tMet + tArr) / 2;
        }
        // (stepped up for a float too quick for the hands: it is taken where they stand, up to the chest, not from further back)
        const U = this.ai.overhand.up;
        const back = (from: number) => this.b.z * a.side + CONTACT.platformAhead - from;
        for (let i = 1; this.upFrom !== null && back(this.upFrom) > U.back && i <= this.ai.overhand.looks; i++) {
          const t = pred.descendThrough(lerp(CONTACT.passHeight.easy, U.chest, i / this.ai.overhand.looks) * a.height, now);
          if (t < 0) break;
          tArr = tMet = t;
          pred.posAt(t, this.b);
        }
      } else if (pred.landT > now) {
        // already under platform height (a dribble off the tape, a low deflection): dig it where it lands
        tArr = tMet = pred.landT;
        this.b.x = pred.land.x;
        this.b.z = pred.land.z;
      } else {
        stop(a, netYaw(a.side));
        return;
      }
    }
    // the body squares to the ball's way in (a passer faces the serve, a defender the attack), at
    // most AI.watch.turn off the net: the platform (or the hands) meets it in front
    const vIn = pred.velAt(tArr, this.vin);
    // (over there, the platform faces home: the ball goes back the way it came, outside the antenna)
    const home =
      wide && this.b.z * a.side < 0 ? yawFromDir(chase.sx * COURT.antennaX - this.b.x, a.side * COURT.halfLength * 0.5 - this.b.z) : null;
    const face = home ?? turnedTo(netYaw(a.side), yawFromDir(-vIn.x, -vIn.z), this.ai.watch.turn);
    const fx = -Math.sin(face);
    const fz = -Math.cos(face);
    const ahead = hands ? 0.14 : 0.45;
    let sx = this.b.x - fx * ahead;
    let sz = this.b.z - fz * ahead;
    const sp = ball.speed();
    const fast = clamp((sp - 12) / 10, 0, 1);
    let lead = TIMING.passLead + (TIMING.digLead - TIMING.passLead) * fast;
    let dist = Math.hypot(sx - a.pos.x, sz - a.pos.z);
    // overhand is for a ball you are under: one you have to run for is played with the platform
    if (hands && !over && dist > (this.upFrom === null ? this.ai.overhand : this.ai.overhand.up).maxRun) {
      this.hands = false;
      return;
    }
    const left = tArr - lead - now;
    const needSpeed = left > 0.05 ? dist / left : 1e9;
    // anything that is not actually in progress (a block that is over, a set that never
    // got its ball, a finished swing) gives way to the pass
    const act = a.action;
    const busy =
      act &&
      ((act.kind === 'pass' && !act.resolved && act.form !== 'platform') ||
        act.kind === 'windup' ||
        act.kind === 'toss' ||
        (act.kind === 'swing' && !act.resolved) ||
        (act.kind === 'block' && act.held));
    const onFoot = a.state === 'ground' || a.state === 'land';
    // too far for the platform to be there in time: run at where the ball comes down low, and dive for it
    if (!hands && onFoot && !busy && dist > this.ai.dive.minDist && needSpeed > a.stats.approachSpeed * this.ai.dive.late) {
      const tLow = pred.descendThrough(this.ai.dive.low, now);
      if (tLow > now) pred.posAt(tLow, this.low);
      const dx = this.low.x - a.pos.x;
      const dz = this.low.z - a.pos.z;
      const dl = Math.hypot(dx, dz);
      // (nobody dives backwards at a serve or a spike: that ball is played on the feet, or not at all;
      // at any other, only at the end of a chase: turned to it, running flat out that way, at a ball
      // that isn't coming fast)
      const driven = !!lt && lt.side !== a.side && (lt.kind === 'serve' || lt.kind === 'spike');
      const backwards =
        dl > 1e-3 &&
        (dz * a.side) / dl > this.ai.dive.back &&
        (driven ||
          (a.vel.x * dx + a.vel.z * dz) / dl <= a.stats.shuffleSpeed ||
          Math.cos(wrapAngle(a.yaw - yawFromDir(dx, dz))) <= this.ai.dive.chase ||
          sp > this.ai.dive.quick);
      // (and a dive is a reaction: none before a real one to the touch)
      const reacted = !lt || now - lt.t >= this.ai.dive.react;
      // (nor into the net: a ball coming down at it, or beyond it, is the other team's; along the
      // net, side on to it, a dive keeps the body off it)
      const atNet = wide
        ? a.pos.z * a.side > 0 && this.low.z * a.side < 0
        : this.low.z * a.side <= 0 || (this.low.z * a.side < this.ai.dive.net && -dz * a.side > this.ai.dive.along * dl);
      if (tLow > now && !backwards && !atNet) {
        // where the hands will be when the ball gets there if the dive starts now: the slide, plus the arms' stretch
        const T = tLow - now;
        const reach = diveReach((a.vel.x * dx + a.vel.z * dz) / (dl || 1), T);
        // past where both arms get to at a run: on one, the hand under the ball as it comes down (a pancake)
        const along = Math.max(0, (a.vel.x * dx + a.vel.z * dz) / (dl || 1));
        const wait = Math.max(0, T - PLAYER.diveDown - this.ai.dive.early);
        const floor = { x: pred.land.x, z: pred.land.z, t: pred.landT - now };
        const far = dl - along * wait - diveReach(along, T - wait) > g.contact.pancakeFrom(a);
        const flat =
          reacted && far && floor.t >= PLAYER.pancake.down && floor.t <= this.ai.dive.flat
            ? planPancake(a, a.yaw, floor, Math.PI, 0, 1)
            : null;
        if (flat && flat.miss <= CONTACT.pancake.under / 2 && a.dive(flat.yaw, lungeAt(flat, floor))) {
          a.startAction('pass', now);
          return;
        }
        // (one just beyond the hands: dived for at the last moment the arms still get all the way
        // out; one arm reaches further still, `CONTACT.diveOut.reach`, a scrape that barely keeps it up)
        // (the way both arms go, or a hand flat on the floor for one they do not get to: saved or not, that is what a player tries then)
        const go = () => {
          const way = yawFromDir(dx, dz);
          if (g.contact.bothArmsReach(a, way, 0)) return a.dive(way);
          const one = flat ?? planPancake(a, a.yaw, floor, Math.PI, 0, 1);
          return a.dive(one.yaw, lungeAt(one, floor));
        };
        const short = (T <= PLAYER.diveDown ? this.ai.dive.stretch : this.ai.dive.fit) + CONTACT.diveOut.reach;
        if (reacted && T <= PLAYER.diveDown + this.ai.dive.early && reach - dl < this.ai.dive.fit && dl - reach < short) {
          // (not into the boards or a post: then it plays it on its feet if it can)
          if (go()) {
            a.startAction('pass', now);
            return;
          }
        }
        // out of reach even at full stretch: one that close is always dived for (from where they stand
        // too: they can't know they won't get it), one further now and then, at a run
        if (this.anywayFor !== lt) {
          this.anywayFor = lt;
          this.anyway = g.rng.next() < this.ai.dive.anyway;
        }
        const close = dl - reach < short + this.ai.dive.close;
        if (
          (close || (this.anyway && a.speed > a.stats.shuffleSpeed)) &&
          reacted &&
          T <= PLAYER.diveDown &&
          dl - reach >= short &&
          dl - reach < this.ai.dive.anywayFar
        ) {
          // (not into the boards or a post: then it plays it on its feet if it can)
          if (go()) {
            a.startAction('pass', now);
            return;
          }
        }
        if (dl > 0.3) {
          sx = this.low.x;
          sz = this.low.z;
          dist = dl;
          lead = 0;
        }
      }
    }
    // (our own court: nobody runs at a ball through the net; one chased out wide goes under it beside
    // the post, or round the post)
    if (wide) {
      const route = routeVia(a.pos, { x: sx, z: sz }, a.side, a.chaseSide, a.refSide);
      const to = steerVia(a.pos, route, a.side, { x: sx, z: sz });
      if (to.x !== sx || to.z !== sz) {
        dist = route.length;
        sx = to.x;
        sz = to.z;
      }
    } else sz = a.side * Math.max(this.ai.dive.net * 0.5, sz * a.side);
    // far from the spot with no time for a side step: turn and run (no backpedalling after a tip), facing the ball
    // again on arrival. With the time, or near, a side step with the chest to the ball. Once turned it stays turned
    // until it is near: the hips don't go out and back over one step
    // sprint whenever a shuffle would not get there with the platform ready in time
    if (this.turnedFor !== lt) this.turned = false;
    this.turnedFor = lt;
    this.turned = dist > this.ai.chase.near && (this.turned || (dist > this.ai.chase.turn && needSpeed > a.stats.shuffleSpeed));
    const d = moveTo(a, sx, sz, { face: this.turned ? undefined : face, arrive: 0.35, sprintDist: 1e9 });
    a.cmd.sprint = dist > 0.9 && needSpeed > a.stats.shuffleSpeed * 0.75;
    // (one draw a ball: drawn again every step, the press came on the first step whose draw was early
    // enough, so the AI's platform was nearly always early, and more so the faster the ball)
    // (their attack and a ball off a block are dug as well as `digSkill`; a serve or a free ball is passed as well as `skill`)
    const skill = digsIt(lt, a.side) ? this.digSkill : this.skill;
    const pressure = lt?.kind === 'serve' ? this.ai.passPressure : this.ai.digPressure;
    const drawn =
      this.errDraw * (0.03 + (1 - skill) * 0.12) * (1 + pressure * fast) * (hands && this.upFrom !== null ? this.ai.overhand.up.press : 1) -
      (d > 0.8 ? 0.1 : 0);
    const err = Math.min(drawn, lead - this.ai.passLatest);
    if (
      !busy &&
      !(act?.kind === 'pass' && !act.resolved) &&
      now >= tMet - lead + err &&
      onFoot &&
      // (nobody puts a platform out for a ball that is not coming anywhere near it)
      (hands || g.contact.passGap(a, Math.max(tMet - now, 0) + this.ai.goFor.past) <= this.ai.goFor.short)
    ) {
      const p = a.startAction('pass', now);
      p.form = hands ? 'hands' : 'platform';
      this.metAt = tMet;
    }
  }
  /** how this player plays: its team's level (docs/adr/0018) */
  private get ai(): AiTuning {
    return this.athlete.ai;
  }

  /**
   * The ball the setter is sent to will not come to their hands: too late, or too low, to set. It
   * is a set while the ball is still to come down through the hands' height, or is within the hands'
   * reach of them now (as the hands' own contact goes, `SetterBrain.touch`). Otherwise, once the
   * touch has been seen (`AI.reactionTime`), it is dug with the platform (or a dive): a low dig whose
   * top is under the hands as it goes up, and a ball a hand's width off them but down at the knees,
   * however near it is across the floor. Before, a setter stood with its hands up while a low dig
   * went up and came down under them, and went for it only once it had dropped below them: too late
   * (2026-12-05, all-AI rallies over eight seeds: 57 first balls of 751 topped out under 2 m, and 35
   * of those points were lost).
   */
  private underTheHands(g: AiHost): boolean {
    const a = this.athlete;
    const ball = g.ball;
    const lt = ball.lastTouch;
    if (!ball.active || !lt || lt.athlete === a || lt.side !== a.side || this.setter.bumping) return false;
    if (ball.ensurePrediction(g.env).descendThrough(a.height + 0.17, g.simTime) > 0) return false;
    if (g.simTime - lt.t < this.ai.reactionTime) return false;
    return this.setter.handsPoint(this.hp).distanceTo(ball.pos) > CONTACT.setRadius;
  }
  private formFor: unknown = null;
  private hands = false;
  /** how this passer means to take their float: high, with the hands, or not. Made up at the toss (null: no float is coming) */
  high: boolean | null = null;
  /** a passer who stepped up for this ball: how far off the net (m) they stood when they saw where it goes */
  private upFrom: number | null = null;
  private low: V3 = { x: 0, y: 0, z: 0 };
  private vin: V3 = { x: 0, y: 0, z: 0 };
}

/** a hitter's way round the back of the passers on their serve (`TeamAI.wayRound`) */
interface Round {
  passers: { a: Athlete; at: Spot }[];
  /** the x of its own place in the line-up (the team's own frame) */
  from: number;
  dir: 1 | -1;
  i: number;
  to: Spot;
  over: boolean;
}

/**
 * Coordinates one side: formations, who receives, the setter's choice, who
 * blocks. The user's athlete is part of the team but never given AI jobs;
 * the coordinator just avoids doubling up on balls that are the user's.
 */
export class TeamAI {
  players = new Map<Slot, Athlete>();
  brains = new Map<Athlete, TeamPlayer>();
  touches = 0;
  setFor: Athlete | null = null;
  /** the touch `setFor` was written for: a `setFor` from an earlier ball is not this one's */
  setForTouch: unknown = null;
  opponents: TeamAI | null = null;
  /** how often each of their pin hitters has gone inside, as our wings read it (`AI.wing.learn`) */
  readonly pinReads = new Map<Athlete, number>();
  /** how often each of their hitters hits cross rather than line off a pin attack, as our whole team scouts it (`AI.wing.scout`): whoever is at the net */
  readonly scout: Scout;
  /**
   * Their setter, and whether they are in the front row, as our block watches them
   * (`AI.middle.withSetter`): the other team's, or in a drill with no team across the net
   * whoever the drill says (the Setter Drill: the player).
   */
  theirSetter: () => { athlete: Athlete; front: boolean } | null = () => {
    const S = this.opponents?.players.get('S');
    return S && this.opponents ? { athlete: S, front: this.opponents.setterFront } : null;
  };
  /** who should take the incoming first ball (sticky per incoming ball) */
  receiver: Athlete | null = null;
  /**
   * The ball (its last touch) our AI libero has called "MINE!" on: a free ball it takes, or a ball
   * it takes from a team-mate (you too) who would have been there first
   */
  liberoCall: unknown = null;
  /** when the libero called it, and who it took it from (they let it go `AI.hear` s after the call) */
  private liberoCallT = -Infinity;
  private liberoFrom: Athlete | null = null;
  private receiverFor: unknown = null;
  /** where the ball was expected when the receiver was picked (re-pick if it strays, e.g. off the tape) */
  private receiverAt: Spot = { x: 0, z: 0 };
  private freeFor: unknown = null;
  /** the first ball the user (our setter, or the libero backing up) called HELP on: a team-mate takes the second */
  private userHelpFor: unknown = null;
  /**
   * The user sets our second ball and can't get to it: HELP is called for them at the read, as an AI
   * setter calls it (Settings: Auto help call). Off until a mode that has the setting turns it on
   * (the Mini Rally copies it in every frame), so no other mode calls it for the user unasked.
   * `autoHelpRead`: the first ball it was judged on (once).
   */
  autoHelp = false;
  private autoHelpRead: unknown = null;

  /**
   * The user can't get to the second ball and calls for help: the libero sets it if it can get
   * there (a high ball to a pin, out of system), else whoever is closest bumps it up. Only
   * while our first ball is in the air and the second is the user's. Returns whether it was heard.
   */
  askHelp(): boolean {
    const lt = this.g.ball.lastTouch;
    if (!lt || lt.side !== this.side || this.touches !== 1 || !this.secondBy?.isUser || this.userHelpFor === lt) return false;
    this.userHelpFor = lt;
    return true;
  }
  private freeAthlete: Athlete | null = null;
  /** who chases our ball out wide into their free zone (FIVB 10.1.2), decided once per touch */
  private chaser: Athlete | null = null;
  private chaseFor: Touch | null = null;
  /** who sets our second ball (decided with `freeFor`), and whether the setter called HELP */
  private secondSetter: Athlete | null = null;
  private secondHelp = false;
  /** the second ball is out of everyone's reach: no call is made on it */
  private secondDead = false;

  /**
   * Who was sent to play the ball now in flight when it isn't the setter's to set (the setter
   * called HELP, or nobody can attack the third ball): may be the user, who is told it is theirs.
   */
  freeBall(g: AiHost): Athlete | null {
    return this.freeFor === g.ball.lastTouch ? this.freeAthlete : null;
  }

  /**
   * Our first ball is going over the net (an overpass): the whole ball is in their court (its
   * centre more than its radius past the net) as it comes down to the highest our setter plays it,
   * the arms up (setterReachY), at the top of a set jump when they go up for this one (`setJumps`)
   * and from the floor when they don't. A ball wholly in their space is theirs to
   * play first (our touch there is a fault, rule 11.4.1); one still on the tape can be jousted.
   * Short of that the setter goes up and plays it on our side, a jump set or a
   * joust at the tape, and the front row keeps its attack: a middle sent to the net for it there is
   * late for the quick the setter then sets (issue #135). The setter reads it as it goes up and
   * doesn't chase it; nobody calls a set. Read once per ball, while it is still to come down to the
   * hands (a tight pass the setter is about to set would land over the net if left alone: it is no
   * overpass).
   */
  overpass(g: AiHost): boolean {
    const lt = g.ball.lastTouch;
    const s = this.side;
    if (!g.ball.active || !lt || lt.side !== s || this.touches !== 1 || g.ball.state.rest) return false;
    if (this.overFor === lt) return this.over;
    const now = g.simTime;
    const pred = g.ball.ensurePrediction(g.env);
    // (a setter who played the first ball leaves the second to a backup, who sets from the floor)
    const setter = this.players.get('S');
    const hop = setter && lt.athlete !== setter && this.setJumps(setter, g) ? setHop(setter, 0).H : 0;
    const t = pred.descendThrough(setterReachY(setter) + hop, now);
    this.overFor = lt;
    this.over = false;
    if (t > 0) {
      pred.posAt(t, this.op);
      this.over = this.op.z * s < -BALL.radius;
    }
    return this.over;
  }
  /**
   * Whether our setter goes up in a set jump for the pass now in flight: yours when the auto jump
   * set takes you up for it, ours when it jump-sets and the hop gets its arms up to the ball (a
   * pass out of system, too far along the net, or one it is too late for is set from the floor).
   */
  private setJumps(setter: Athlete, g: AiHost): boolean {
    if (setter.isUser) return (g.contact.setCatch(setter)?.feetY ?? 0) > 0;
    if (!this.brains.get(setter)?.setter.jumps) return false;
    return planSetJump(setter, g.ball.ensurePrediction(g.env), g.simTime, TIGHT_TOUCH) !== null;
  }
  private overFor: unknown = null;
  private over = false;
  private op: V3 = { x: 0, y: 0, z: 0 };
  userSlot: Slot | null = null;
  private lastTouchRef: Touch | null = null;
  /** the user's own attack came back off the other side's block and the ball is still ours: the next set to them is a high ball (`COVER_PLAY`). Off at the next point (`place`) */
  userBlocked = false;
  /** set selection bias towards the user (when the user is a front-row hitter) */
  userSetBias = 0.6;
  private ownCall: SetPlay | null = null;
  /** the set the user has called for themselves (keys 1-5); null = the first of their position's */
  get userPlay(): SetPlay | null {
    return this.ownCall;
  }
  /**
   * Your call wins whenever you make it: a play already called is fitted round it again (`fitPlay`).
   * Once the setter has called the pass (`read`) the set is decided: a call you make after it is
   * for the next ball (MatusGib, 2026-12-05: the setter sets the ball they called, not your new one).
   */
  set userPlay(p: SetPlay | null) {
    if (this.callLocked) {
      this.nextCall = p === this.ownCall ? undefined : p;
      return;
    }
    this.nextCall = undefined;
    if (p === this.ownCall) return;
    this.ownCall = p;
    this.fitPlay();
  }
  /** your call made after the setter called the pass we are on: it is the next ball's (undefined: none) */
  private nextCall: SetPlay | null | undefined = undefined;
  /** the call you have made for the next ball while this one's is fixed (undefined: none) */
  get queuedCall(): SetPlay | null | undefined {
    return this.nextCall;
  }
  /** the pass our setter called, while the ball played off it is still ours to attack (null: none) */
  private calledOn: unknown = null;
  /**
   * Your call for this ball is fixed: from the setter's call on the pass (in system or high) until
   * the ball leaves our side (their touch, a block) or is dead. Not only until the set: the hitter
   * they set is still running in, and a new call taking effect then would pull a team-mate in your
   * way out of an approach to a ball already in the air (`fitPlay`).
   */
  get callLocked(): boolean {
    const r = this.read;
    const lt = this.g.ball.lastTouch;
    if (r && r.touch === lt) return r.call !== 'help';
    return this.calledOn !== null && this.ballOurs();
  }
  /** the ball is live and the last touch was ours (not a block): the attack is still ours to play */
  private ballOurs(): boolean {
    const lt = this.g.ball.lastTouch;
    return this.g.ballLive && !!lt && lt.side === this.side && lt.kind !== 'block';
  }
  /** keep `calledOn` up to date, and once the ball the setter called is played out, put your newer call on */
  private stepCall(): void {
    const r = this.read;
    if (r && r.touch === this.g.ball.lastTouch) this.calledOn = r.call === 'help' ? null : r.touch;
    else if (!this.ballOurs()) this.calledOn = null;
    if (this.nextCall !== undefined && !this.callLocked) this.userPlay = this.nextCall;
  }
  /** our AI setter runs combination plays (`AI.plays`; the Mini Rally turns it on) */
  playsOn = false;
  /** the plays our setter picks from (the Mini Rally gives the user's team the play wheel, saved plays included) */
  playPool: () => readonly Combo[] = () => COMBOS;
  /** the play our setter has called for this ball, if any */
  play: TeamPlay | null = null;
  /** the setter's own dice for plays: picking one never shifts the game's other random draws */
  private playRng: Rng;
  /** the middle's quick off no play (`AI.middleRoute`): its own dice, and the touch it was drawn on */
  private routeRng: Rng;
  /** the runs shown by hitters who are not set, and the dumps (`AI.decoy.show`, `AI.dump`): their own dice, so neither moves the others' */
  private showRng: Rng;
  /** the pass our front-row setter means to send over itself (`AI.dump`) */
  private dumpFor: Touch | null = null;
  /** `a` is that setter, and the ball now in flight is that pass */
  meansToDump(a: Athlete): boolean {
    return this.dumpFor !== null && this.dumpFor === this.g.ball.lastTouch && a === this.players.get('S');
  }
  private routeFor: unknown = null;
  /** a play was considered for their free ball / before this serve (once each) */
  private freeRolled = false;
  private receiveRolled = false;
  private playPassFor: unknown = null;
  serving = false;
  /** the setter's read of the current pass (see SetterRead) */
  read: SetterRead | null = null;
  /** our last set was run in system (the hitter sees the whole court) */
  setInSystem = true;
  /** the setter has just called a read (the Mini Rally shows and voices it) */
  onRead: ((r: SetterRead) => void) | null = null;
  /** our serve is in the air and nobody has touched it since */
  private ourServe = false;
  /** one of us touched our own serve before the other side did: a service fault */
  serveFault = false;
  /** who sets our second ball: the setter, or the libero when the setter played the first or can't get there */
  secondBy: Athlete | null = null;
  /** the other team's touches since the ball was last ours */
  theirTouches = 0;
  /** what the team is in the middle of (src/ai/situation.ts), and where the ball in flight comes down */
  situation: Situation = 'dead';
  focus: V3 | null = null;
  /** how far the back row's base defence has shifted along the net with the ball (m, world x) */
  private shadeX = 0;
  /** their serve has been read: those it isn't going to are on their way */
  private serveSeen = false;
  /** we have read that their third ball can only be a free ball (see `freeBallDefence`) */
  freeCall = false;
  /** their serve is a jump serve: read off the toss (the passers step back: `AI.sit.jumpBack`) */
  jumpServe = false;
  /** the serve their server's toss has told us of, and whether to use the hands on it is made up */
  private tossed: ServeKind | null = null;
  /**
   * A match's rotation (`seatAll`). The setter is in the front row: it blocks at right front, two
   * hitters are at the net with it, and the opposite plays right back and hits the D from behind
   * the 3 m line. False in the Mini Rally, which has no rotation.
   */
  setterFront = false;
  /** the job whose player serves this rotation (null: the Mini Rally's own server) */
  serverSlot: Slot | null = null;
  /** where each job stands for a serve this rotation (null: the one line-up of `FORM`) */
  lineUp: LineUp | null = null;
  /** the ball is in play (as of this step) */
  private live = false;

  /**
   * `ai`: how this team's AI players play (its level: `tuningFor`; a drill's team plays at `AI`,
   * Pro). Every player added takes it (docs/adr/0018).
   */
  constructor(
    public side: 1 | -1,
    private g: AiHost,
    readonly ai: AiTuning,
  ) {
    this.playRng = new Rng(side === 1 ? ai.plays.seed.home : ai.plays.seed.away);
    this.routeRng = new Rng((side === 1 ? ai.plays.seed.home : ai.plays.seed.away) + 1);
    this.showRng = new Rng((side === 1 ? ai.plays.seed.home : ai.plays.seed.away) + 2);
    this.scout = new Scout(ai);
  }

  /**
   * `a` plays `slot`: it takes the team's tuning (or `ai`, a player who plays at another level than
   * its team: the level card's Pro stand-in in your slot) before its brains are made, since they
   * read it as they are made (`Athlete.ai`).
   */
  add(slot: Slot, a: Athlete, isUser: boolean, ai: AiTuning = this.ai): void {
    this.players.set(slot, a);
    a.ai = ai;
    if (isUser) this.userSlot = slot;
    else {
      const b = new TeamPlayer(a, slot, this);
      this.brains.set(a, b);
      this.g.setBrain(a, b);
    }
  }

  /**
   * A match's rotation: who holds each job from now on, whether the setter is in the front row,
   * which job serves and where each stands for the serve. Every AI player gets the brain of its new
   * job. What the team has learnt of the other side (`pinReads`, `scout`) is the team's and stays.
   * A team is seated as a point ends: a player who stays on is still doing what it was as the
   * whistle went (`TeamPlayer.carryOn`), and one who was not on the court comes on at a run.
   */
  seatAll(seats: Record<Slot, Athlete>, to: { setterFront: boolean; serverSlot: Slot; lineUp: LineUp }): void {
    this.setterFront = to.setterFront;
    this.serverSlot = to.serverSlot;
    this.lineUp = to.lineUp;
    this.endPlay();
    const was = new Map(this.brains);
    const on = new Set(this.players.values());
    this.players.clear();
    this.brains.clear();
    this.userSlot = null;
    for (const slot of SLOTS) {
      const a = seats[slot];
      this.add(slot, a, a.isUser);
      const b = this.brains.get(a);
      const old = was.get(a);
      if (b && old) b.carryOn(old);
      if (b && on.size > 0 && !on.has(a)) b.comingOn = true;
    }
  }

  /** the place a job has in defence: its own, but that the setter and the opposite change places when the setter is in the front row, and the two pins while `pinsSwapped` */
  seatOf(slot: Slot): Slot {
    return this.setterFront ? SETTER_FRONT[slot] : this.hitsAs(slot);
  }

  /**
   * A match, their serve, the setter at 1 (`LineUp.oppositeLeft`): the opposite stands at left
   * front and the outside at right front, and for that rally each plays the pin it stands at: it
   * hits there, and blocks and defends there (`seatOf`), until the rally is over. Nobody crosses
   * the court for the first ball (`MATCH.receive` says why), nor in the middle of a rally: a team
   * changes back with the ball dead. (MatusGib, 2027-01-01: "in p1 you should stay after the first
   * hit". Before, the two changed back once our first ball was over the net: LemonPhase's choice
   * of 2026-12-17, and it sent two players 8 m along the net while the other team attacked.)
   * You may still go back yourself: then the other one does too (`switchedBack`).
   */
  get pinsSwapped(): boolean {
    return !!this.lineUp?.oppositeLeft && !this.serving && !this.switchedBack;
  }
  /** our first ball off their serve has been over the net to them: they have played it (any touch but a block). Reset as the point ends */
  private firstOver = false;
  /**
   * You, as the opposite or the outside at 2, went over to your usual side while they were building
   * their attack (`MATCH.switchBack` past the middle): your partner takes the other one, for the rest of
   * the rally. Seen off their pass or dig only: once the set is up each blocks where they are, and you over
   * there may be closing a triple block or after a tip. Still there on their next pass, it counts then.
   */
  private switchedBack = false;
  private seeSwitch(): void {
    const u = this.user;
    const to = this.userSlot === 'OPP' ? 1 : this.userSlot === 'OH1' ? -1 : 0;
    const lt = this.g.ball.lastTouch;
    if (!u || !to || !this.pinsSwapped || !this.firstOver || !this.live) return;
    if (!lt || lt.side === this.side || (lt.kind !== 'pass' && lt.kind !== 'dig')) return;
    if (u.pos.x * this.side * to >= MATCH.switchBack) this.switchedBack = true;
  }
  /** `pinsSwapped` as the hitters' lanes were last set for it */
  private swappedWas = false;

  /** whose attack `slot` makes now, by the pin it hits from: its own job's, or the other pin's while `pinsSwapped` (the swap goes both ways) */
  hitsAs(slot: Slot): Slot {
    return this.pinsSwapped ? PIN_SWAP[slot] : slot;
  }

  /** who attacks from the place of `place`'s job now (`hitsAs`): the left pin's ball (`OH1`) is the opposite's while `pinsSwapped` */
  attacker(place: Slot): Athlete | undefined {
    return this.players.get(this.hitsAs(place));
  }

  /** which hitter of a play (SETTER_KEYS) `slot` is now: by the pin it hits from (`hitsAs`) */
  keyOf(slot: Slot): SetterKey | undefined {
    return SLOT_KEY[this.hitsAs(slot)];
  }

  /** `a`'s team-mates, and who keeps their line (the user always does) */
  mates(a: Athlete): Mate[] {
    const out: Mate[] = [];
    for (const m of this.players.values()) if (m !== a) out.push({ athlete: m, firm: m.isUser || (this.brains.get(m)?.firm ?? true) });
    return out;
  }

  /** at the net to block: sent there by the team, or (you, or a jump still going) with the hands up for it */
  private blocking(a: Athlete): boolean {
    return this.brains.get(a)?.job === 'block' || a.action?.kind === 'block';
  }

  /**
   * The jobs of our two front-row pin blockers, left then right: the outside, and the opposite, or
   * the setter when it is in the front row (`seatOf`: the opposite then digs at right back, and a
   * back-row player never blocks, FIVB 14.6.2). The other way round while `pinsSwapped`.
   */
  pinBlockers(): readonly [Slot, Slot] {
    return [this.seatOf('OH1'), this.seatOf('OPP')];
  }

  frontRow(): Athlete[] {
    return (['OH1', 'MB', this.setterFront ? 'S' : 'OPP'] as Slot[]).map((s) => this.players.get(s)!).filter(Boolean);
  }

  formSpot(form: 'receive' | 'defense' | 'offense', slot: Slot): Spot {
    const f = this.teamSpot(form, slot);
    return { x: f.x * this.side, z: f.z * this.side };
  }

  /** `formSpot` in the team's own frame */
  private teamSpot(form: 'receive' | 'defense' | 'offense', slot: Slot): Spot {
    if (form === 'receive') return this.lineUp ? this.lineUp.receive[slot] : FORM.receive[slot];
    if (form === 'defense') return FORM.defense[this.seatOf(slot)];
    // a back-row opposite waits where its run at the D starts
    if (slot === 'OPP' && this.setterFront) return { x: D_PLAY.lane.sx, z: D_PLAY.lane.sz };
    // (where the run starts of the pin it hits from: `pinsSwapped`)
    return FORM.offense[this.hitsAs(slot)];
  }

  /**
   * Where a job stands until the serve is hit. A match's server waits behind the end line
   * (`lineUp.server`). The rest of the serving team stands where it defends from: only the
   * receivers must be in rotational order (FIVB 7.4 as changed for 2025-2028).
   */
  startSpot(form: 'receive' | 'defense' | 'offense', slot: Slot): Spot {
    const l = this.lineUp;
    if (!l || !this.serving || form !== 'defense' || slot !== this.serverSlot) return this.formSpot(form, slot);
    return { x: l.server.x * this.side, z: l.server.z * this.side };
  }

  /**
   * As the serve goes: a player of ours still more than `keep` m off its spot for it is put there
   * (the server walks to its line on its own). Nearly nobody: they have walked back since the whistle.
   */
  straggle(form: 'receive' | 'defense' | 'offense', keep: number): void {
    for (const [slot, a] of this.players) {
      if (a.isUser || this.brains.get(a)?.job === 'serve') continue;
      const p = this.startSpot(form, slot);
      if (Math.hypot(p.x - a.pos.x, p.z - a.pos.z) > keep) a.place(p.x, p.z, netYaw(this.side));
    }
  }

  /** their server's toss tells the serve: a float is taken high by those who mean to (`AI.overhand.floats`), and they step up for it */
  private readToss(kind: ServeKind): void {
    if (this.tossed === kind) return;
    this.tossed = kind;
    this.jumpServe = kind === 'jump';
    for (const b of this.brains.values()) b.high = !this.jumpServe ? this.g.rng.next() < b.athlete.ai.overhand.floats[kind] : null;
  }

  /**
   * The team set up in `form` for the next serve. A player already within `keep` m of its spot, on
   * its feet, is left to walk the rest (no jump on screen: `AI.between`); anyone else is put there.
   */
  place(form: 'receive' | 'defense' | 'offense', keep = 0): void {
    for (const [slot, a] of this.players) {
      const p = this.startSpot(form, slot);
      if (a.isUser) continue;
      if (a.state === 'ground' && Math.hypot(p.x - a.pos.x, p.z - a.pos.z) <= keep) a.settle();
      else a.place(p.x, p.z, netYaw(this.side));
    }
    for (const b of this.brains.values()) {
      b.reset();
      b.high = null;
      const P = this.ai.sit.personal;
      b.personal = P > 0 ? { x: this.g.rng.gauss() * P, z: this.g.rng.gauss() * P } : { x: 0, z: 0 };
    }
    this.shadeX = 0;
    this.jumpServe = false;
    this.tossed = null;
    this.freeCall = false;
    this.firstOver = false;
    this.switchedBack = false;
    this.theirTouches = 0;
    this.earlyFor = null;
    this.rounding.clear();
    this.pipeFar = null;
    this.forgetCover();
    this.touches = 0;
    this.setFor = null;
    this.setForTouch = null;
    this.receiver = null;
    this.read = null;
    this.userBlocked = false;
    this.ourServe = false;
    this.serveFault = false;
    this.endPlay();
    this.freeRolled = false;
    this.receiveRolled = false;
    this.secondBy = null;
  }

  /**
   * When the rally ended for us, and how: the whistle, or a ball we read going clearly out (null:
   * it is on). Players walk back to the next serve's spots from then (`AI.between`). (Before the
   * first serve no rally has ended: nobody holds, `overAt` is long past.)
   */
  overBy: 'whistle' | 'out' | null = 'whistle';
  overAt = -Infinity;
  /** between points for us: the rally is over, or a ball is going clearly out */
  get between(): boolean {
    return this.overBy !== null;
  }

  /** just after the whistle: still on the ball, then pulling up to watch it down (`AI.between`; each slot a little later than the one before) */
  holding(slot: Slot): boolean {
    const B = this.ai.between;
    const own = SLOTS.indexOf(slot) / (SLOTS.length - 1);
    return this.sinceOver() < this.ai.reactionTime + B.pause + B.spread * own;
  }
  /** how long since the whistle (0 on its first tick, before the team has seen it; Infinity in play or after a ball read going out) */
  sinceOver(): number {
    if (this.overBy === 'whistle') return this.g.simTime - this.overAt;
    return this.overBy === null && !this.g.ballLive ? 0 : Infinity;
  }

  /** where the eyes of `a`, our `slot` (an AI player, or you), go when not on the ball (`AI.gaze`), written to `out`; null: on the ball */
  gazeAt(slot: Slot, a: Athlete, out: V3): V3 | null {
    const s = this.side;
    const ball = this.g.ball;
    const lt = ball.lastTouch;
    if (this.holding(slot)) return null;
    // the server's eyes stay on their own ball, from the toss on
    if (lt?.athlete === a && (this.tossUp || (this.g.ballLive && lt.kind === 'serve'))) return null;
    if (this.g.ballLive) {
      // our own serve: ahead, until it is over the net
      const ours = lt?.kind === 'serve' && lt.side === s && ball.pos.z * s > 0;
      return ours ? this.overThere(slot, a, out) : null;
    }
    // their toss, until it is struck (the server's own job is over as its arm swings); ours: ahead
    if (this.tossUp) return lt?.side === s ? this.overThere(slot, a, out) : null;
    // their server has the ball: the server
    for (const b of this.opponents?.brains.values() ?? []) {
      if (b.job !== 'serve' || (b.server.phase !== 'walk' && b.server.phase !== 'wait')) continue;
      const o = b.athlete;
      out.x = o.pos.x;
      out.y = o.height;
      out.z = o.pos.z;
      return out;
    }
    return this.overThere(slot, a, out);
  }

  /** a point drifting over the other side of the net: two slow waves, from a start of this player's own (its slot and side) */
  private overThere(slot: Slot, a: Athlete, out: V3): V3 {
    const G = this.ai.gaze;
    const own = SLOTS.indexOf(slot) + (this.side > 0 ? 0 : 0.5);
    const t = this.g.simTime * G.rate + own;
    const wave = (Math.sin(t) + G.second * Math.sin(G.faster * t + own)) / (1 + G.second);
    out.x = clamp(a.pos.x + G.spread * wave, -COURT.halfWidth, COURT.halfWidth);
    out.y = G.height;
    out.z = -this.side * G.depth;
    return out;
  }
  /** a serve has begun: its toss is in the air, not struck yet */
  private get tossUp(): boolean {
    const ball = this.g.ball;
    return !this.g.ballLive && ball.active && ball.lastTouch?.kind === 'feed';
  }

  /** scratch: where your eyes go (`userGazeAt`), and the way you face */
  private readonly userGaze: V3 = { x: 0, y: 0, z: 0 };
  private readonly userFront = new THREE.Vector3();

  /**
   * Where your eyes go when not on the ball. From the whistle to the next toss you are your own:
   * straight ahead, whichever way you face, not back at where the ball died and not turned through
   * the net. From the toss on they go where your team-mates' do (MatusGib, 2026-12-14).
   */
  private userGazeAt(slot: Slot, you: Athlete): V3 | null {
    const out = this.userGaze;
    if (this.g.ballLive || this.tossUp) return this.gazeAt(slot, you, out);
    const f = dirFromYaw(you.yaw, this.userFront);
    out.x = you.pos.x + f.x * this.ai.gaze.depth;
    out.y = this.ai.gaze.height;
    out.z = you.pos.z + f.z * this.ai.gaze.depth;
    return out;
  }

  /**
   * A ball sent over that will land `AI.between.obvious` m or more past a line, once it has been in
   * the air `AI.between.read` s: the side that wins the point (the one it lands by), else 0. A ball
   * coming down on the side that played it last is still theirs to chase, however far out, and a set
   * is an attack until it has crossed the net: a go from off the net would land wide on the other
   * side, and the block it is aimed past must not give it up.
   */
  private goingOut(): 1 | -1 | 0 {
    const g = this.g;
    const ball = g.ball;
    const lt = ball.lastTouch;
    const B = this.ai.between;
    if (!lt || g.simTime - lt.t < B.read) return 0;
    // (a set still on its own side of the net is their hitter's to hit, wherever it would land if they let it go)
    if (lt.kind === 'set' && ball.pos.z * lt.side > 0) return 0;
    // (a first ball out wide that may be chased back is not over: FIVB 10.1.2)
    if (g.chase) return 0;
    const land = ball.ensurePrediction(g.env).land;
    const to = land.z > 0 ? 1 : -1;
    if (lt.side === to) return 0;
    if (Math.abs(land.x) < COURT.halfWidth + B.obvious && Math.abs(land.z) < COURT.halfLength + B.obvious) return 0;
    return to;
  }

  /** the point is over and we serve the next one (or they do): the team walks to that formation */
  nextServe(serving: boolean): void {
    this.serving = serving;
    // (a new rally to come: with the setter at 1 on their serve, each to the pin it stands at, `pinsSwapped`)
    this.firstOver = false;
    this.switchedBack = false;
    // (the play is signalled once the teams are set up for it: `place` opens it again)
    this.receiveRolled = true;
  }

  get user(): Athlete | null {
    return this.userSlot ? (this.players.get(this.userSlot) ?? null) : null;
  }

  /** the user's own route when they are one of our hitters (their call, else their position's first) */
  private userRoute(): { key: SetterKey; play: SetPlay } | null {
    const key = this.userSlot ? this.keyOf(this.userSlot) : undefined;
    const user = this.user;
    const play = this.userPlay ?? (user ? SET_PLAYS[user.role]?.[0] : undefined);
    return key && play ? { key, play } : null;
  }

  /** our AI hitters, as the calls drive them (the user is not among them: they run their own route), by the pin each hits from (`attacker`) */
  private playHitters(): CallHitters<HitterBrain> {
    const out: CallHitters<HitterBrain> = new Map();
    for (const [slot, key] of Object.entries(SLOT_KEY) as [Slot, SetterKey][]) {
      const a = this.attacker(slot);
      const hitter = a ? this.brains.get(a)?.hitter : null;
      if (a && hitter) out.set(key, { a, brain: hitter, read: (g) => this.passToSetter(g) });
    }
    return out;
  }

  /**
   * Our AI setter may call a play (`AI.plays[on]` of the time): one from our pool that leaves every
   * front-row hitter their own spot with the user's call in it (your call wins: the play fits round
   * it). None fits: no play. The hitters line up for theirs at once.
   */
  private decidePlay(on: 'free' | 'receive'): void {
    const S = this.players.get('S');
    if (!this.playsOn || !S || S.isUser || this.play) return;
    if (this.playRng.next() >= this.ai.plays[on]) return;
    const combo = this.pickFit();
    if (!combo) return;
    const calls = new SetterCalls();
    calls.frontRow = this.setterFront;
    calls.setCombo(combo);
    this.play = { combo, on, state: 'signalled', calls, yields: new Set() };
    applyCalls(this.playHitters(), calls, false);
  }

  /**
   * A play from our pool that fits round your route (`playRng`), with your route in it; null: none
   * fits. With the setter in the front row it is one for the two at the net, the D and the pipe: the
   * outside behind or beside the quick, or the quick behind the setter (until 2027-01-01 none was called).
   */
  private pickFit(): Combo | null {
    const you = this.userRoute();
    const fits = this.playPool()
      .filter((c) => !this.setterFront || !c.needsOpp)
      .map((c) => (this.setterFront ? { ...c, calls: { ...c.calls, OPP: D_PLAY.short } } : c))
      .map((c) => (you ? { ...c, calls: { ...c.calls, [you.key]: you.play.short } } : c))
      .filter((c) => !clashes(c.calls));
    if (!fits.length) return null;
    return fits[Math.min(fits.length - 1, Math.floor(this.playRng.next() * fits.length))];
  }

  /** the play's calls as the hitters run them: yours in it, and 'High' for a hitter who gave way to you */
  private playCalls(p: TeamPlay): Record<SetterKey, string> {
    const calls = { ...p.combo.calls };
    for (const k of p.yields) calls[k] = 'High';
    const you = this.userRoute();
    if (you) calls[you.key] = you.play.short;
    return calls;
  }

  /**
   * You changed your route after the play was called. Signalled (before our pass): the setter
   * calls a play that fits round your new route instead (from the plays that fit, as `decidePlay`),
   * or none when none does. Running (the pass is played, too late to call another): the AI hitter
   * whose spot you took gives way, waits for a high ball and gets no set, so two hitters never go
   * up on one spot. Off: the base sets, nothing to fit.
   */
  private fitPlay(): void {
    const p = this.play;
    const you = this.userRoute();
    if (!p || !you || p.state === 'off') return;
    if (!clashes(this.playCalls(p))) return;
    if (p.state === 'signalled') {
      const combo = this.pickFit();
      if (!combo) {
        this.endPlay();
        return;
      }
      p.combo = combo;
      p.calls.setCombo(combo);
      applyCalls(this.playHitters(), p.calls, false);
      return;
    }
    const hitters = this.playHitters();
    for (let k = clashWith(this.playCalls(p), you.key, you.play.short); k; k = clashWith(this.playCalls(p), you.key, you.play.short)) {
      p.yields.add(k);
      p.calls.forceHigh(k);
      const h = hitters.get(k);
      if (!h) continue;
      // a run already under way is too late to stop: they pull out of it, and no set goes to them
      h.brain.holdRun();
      h.brain.lane = sideLane(p.calls.highLane(k), this.side);
      h.brain.inFront = undefined;
      h.brain.around = null;
      h.brain.passToSetter = null;
    }
  }

  /** the play is over (their touch, a dead ball): every hitter back to their own lane */
  private endPlay(): void {
    if (!this.play) return;
    this.play = null;
    for (const b of this.brains.values()) b.baseRun();
  }

  /** the play is off for this ball (a pass not good enough): the base sets, and the HUD says so */
  private playOff(): void {
    const p = this.play;
    if (!p) return;
    for (const b of this.brains.values()) b.baseRun();
    p.state = 'off';
  }

  /**
   * Plays through a rally: signalled before their serve; called on their free ball (`freePlay`);
   * on our pass it runs (serve receive: a perfect pass; a free ball: in system) or is off; it is
   * over at their touch.
   */
  private stepPlay(live: boolean): void {
    const g = this.g;
    const lt = g.ball.lastTouch;
    // between points, and on each touch of theirs, our middle picks its quick for our next attack
    if (!live) this.middleRoute('between');
    else if (lt && lt.side !== this.side) this.middleRoute(lt);
    if (!live) {
      // before their serve: the setter signals the play (once a rally)
      if (!this.serving && !this.receiveRolled) {
        this.receiveRolled = true;
        this.decidePlay('receive');
      }
      return;
    }
    if (!lt) return;
    if (lt.side !== this.side || lt.kind === 'block') {
      // their touch: our attack is over (a signalled serve-receive play waits for our pass)
      if (this.play && this.play.state !== 'signalled') this.endPlay();
      return;
    }
    this.freeRolled = false;
    const p = this.play;
    if (!p || p.state !== 'signalled' || this.touches !== 1 || this.playPassFor === lt) return;
    this.playPassFor = lt;
    // our first touch was no pass (an overpass attacked straight back): no play off it, and their
    // next touch ends it, so the next free ball can bring a new one
    if (lt.kind !== 'pass' && lt.kind !== 'dig' && lt.kind !== 'free') {
      this.playOff();
      return;
    }
    const touch = this.setterTouch(g);
    const zone = touch ? passZone(touch.at, this.side, this.ai.semiAs) : 'out';
    // a free-ball play runs off a semi-system pass too, each hitter on the set the pass allows (semiPlay)
    const semi = p.on === 'free' && zone === 'semi';
    const good = !!touch && (p.on === 'receive' ? touch.off <= this.ai.quickWeight.perfectOff : zone === 'in' || zone === 'tight' || semi);
    if (!touch || !good) {
      this.playOff();
      return;
    }
    p.calls.lock(false, semi ? { x: touch.at.x, z: touch.at.z, side: this.side } : null);
    const hitters = this.playHitters();
    applyCalls(hitters, p.calls, false);
    runCalls(hitters, p.calls, touch.at, touch.t);
    p.state = 'running';
  }

  /**
   * Our AI middle's quick when no play is on (`AI.middleRoute`): the 1, the push, the shoot or the back
   * 1, drawn once for `key` (their touch, or the gap between points). Never onto your route
   * (`AI.middleRoute.apart`).
   */
  private middleRoute(key: unknown): void {
    if (key === this.routeFor || !this.playsOn || this.play) return;
    this.routeFor = key;
    const mb = this.players.get('MB');
    const h = mb && !mb.isUser ? this.brains.get(mb)?.hitter : null;
    if (!h) return;
    const W = this.ai.middleRoute;
    const total = W.one + W.push + W.shoot + W.back;
    const r = this.routeRng.next() * total;
    const short = r < W.one ? '1' : r < W.one + W.push ? 'Push' : r < W.one + W.push + W.shoot ? 'Shoot' : 'Back 1';
    let p = SETTER_PLAYS.MB.find((q) => q.short === short)!;
    const you = this.userRoute();
    if (you && Math.abs(you.play.lane.x - p.lane.x) < W.apart) p = SETTER_PLAYS.MB[0];
    this.midRoute = p;
    this.runMidRoute(h);
  }
  /** our AI middle's own quick for this attack (`middleRoute`): the 1 until one is drawn */
  private midRoute: SetPlay = SETTER_PLAYS.MB[0];
  /** our AI middle on its own quick (the 1 as it always ran: no `inFront` of its own) */
  private runMidRoute(h: HitterBrain): void {
    const p = this.midRoute;
    h.lane = sideLane(p.lane, this.side);
    h.inFront = p === SETTER_PLAYS.MB[0] ? undefined : p.inFront;
    h.around = null;
  }

  /** "FREE!": their ball can only come over as a free ball, and our setter may call a play on it (once) */
  private freePlay(): void {
    if (this.freeRolled) return;
    this.freeRolled = true;
    this.decidePlay('free');
  }

  /**
   * The set in a running play: each AI hitter at their route (a quick only to a hitter up with the
   * touch, a fast set only to one on their run), the user at theirs, picked by the usual weights.
   */
  private playSet(
    g: AiHost,
    setter: Athlete,
    perfect: boolean,
  ): { target: V3; apex: number; hitter: Athlete | null; time?: number } | null {
    const p = this.play!;
    const hitters = this.playHitters();
    syncRuns(hitters, p.calls);
    const W: Record<SetterKey, number> = {
      OH: this.ai.setWeight.outside,
      OPP: this.ai.setWeight.opposite,
      PIPE: this.ai.pipe.inSystem,
      MB: perfect ? this.ai.quickWeight.perfect : this.ai.quickWeight.good,
    };
    type Set = { target: V3; apex: number; hitter: Athlete | null; time?: number };
    const opts: { set: Set; w: number; user: boolean }[] = [];
    for (const o of callOptions(g, setter, hitters, p.calls, false)) {
      const k = o.key as SetterKey;
      const h = hitters.get(k);
      if (!h || h.a === setter || h.a.state === 'dive' || p.yields.has(k)) continue;
      // (still too far round the passers to be there for it: `wayRound`)
      if (this.roundLeft(h.a) > this.ai.round.set) continue;
      const quick = 'onTime' in o;
      if (quick && !o.onTime) continue;
      const running = h.brain.phase === 'approach' || h.brain.phase === 'load' || h.brain.phase === 'air';
      if (o.fast && !quick && !running) continue;
      opts.push({ set: o, w: W[k], user: false });
    }
    const you = this.user;
    const route = this.userRoute();
    const mine = this.userCall();
    if (you && route && mine && you !== setter && you.state !== 'dive') {
      let set: Set;
      if (isQuick(mine)) set = this.quickFor(you);
      else {
        const lane = sideLane(mine.lane, this.side);
        const y = attackHeight(you);
        set = { target: { x: lane.x, y, z: lane.z }, apex: laneApex(lane, g.ball.pos, y), hitter: you };
      }
      opts.push({ set, w: W[route.key], user: true });
    }
    if (!opts.length) return null;
    this.setInSystem = true;
    const yours = opts.find((o) => o.user);
    if (yours && g.rng.next() < this.userSetBias) return yours.set;
    const total = opts.reduce((t, o) => t + o.w, 0);
    let r = g.rng.next() * total;
    for (const o of opts) {
      r -= o.w;
      if (r <= 0) return o.set;
    }
    return opts[opts.length - 1].set;
  }

  /** the play our setter has called, for the HUD (never the other team's: you read theirs at the net) */
  playView(): TeamPlayView | null {
    const p = this.play;
    if (!p) return null;
    const calls = this.playCalls(p);
    // the same object while nothing in it changed: the HUD redraws only on a change
    const key = `${p.combo.name}|${p.on}|${p.state}|${SETTER_KEYS.map((k) => calls[k]).join('|')}`;
    if (this.view?.key !== key) this.view = { key, v: { name: p.combo.name, idea: p.combo.idea, calls, on: p.on, state: p.state } };
    return this.view.v;
  }
  private view: { key: string; v: TeamPlayView } | null = null;

  /**
   * where a first ball (pass, dig) by `a` goes: the setter target, or for an attack the dig target
   * (`firstBallAim`), or high to the 3 m line when the setter plays it
   */
  firstBallTarget(a: Athlete): { x: number; y: number; z: number; apex: number } {
    const s = this.side;
    if (a === this.players.get('S'))
      return { x: BACKUP_TARGET.x * s, y: BACKUP_TARGET.y, z: BACKUP_TARGET.z * s, apex: BACKUP_TARGET.apex };
    return firstBallAim(s, this.g.ball.lastTouch, this.g.ball.speed());
  }

  /** set call for a specific hitter in a lane (the middle gets a quick timed to their jump) */
  callSetFor(h: Athlete, lanePos: PositionId, outOfSystem = false): { target: V3; apex: number; hitter: Athlete | null; time?: number } {
    if (lanePos === 'MB') return this.quickFor(h);
    const lane = laneFor(lanePos, this.side);
    const y = attackHeight(h);
    const top = y + lane.apexAbove;
    return { target: { x: lane.x, y, z: lane.z }, apex: outOfSystem ? highApex(top, offNet(this.g.ball.pos, this.side)) : top, hitter: h };
  }

  /** the quick for our middle, met at the top of their jump if they are up */
  private quickFor(h: Athlete) {
    const g = this.g;
    const releaseAt = h.isUser ? undefined : this.brains.get(h)?.hitter?.releaseAt;
    // the user's call picks where along the net the quick goes (1, shoot, back quick)
    // (an AI middle's: the play's route, when one is on)
    const inFront = h.isUser ? this.userCall()?.inFront : this.brains.get(h)?.hitter?.inFront;
    return quickSetFor(h, g.simTime, g.ball.pos, releaseAt, inFront);
  }

  /**
   * A pass on its way to our setter: when the set will leave their hands (a user setter's ball
   * loads in the hands first) and where. Null for anything else, or for a pass too far off the
   * net to run a quick.
   */
  passToSetter(g: AiHost): { t: number; x: number; z: number } | null {
    const st = this.setterTouch(g);
    // the user setter's ball loads in the hands before the push (the set bar)
    return st ? { t: st.t + (this.players.get('S')?.isUser ? TIMING.setLoad : 0), x: st.at.x, z: st.at.z } : null;
  }

  /**
   * The pass on its way to our setter (see `passToSetter`): when and where the setter's hands meet
   * it (the ball's centre), and how far that is (m) from the setter's spot. Null as for passToSetter.
   */
  private setterMeets(g: AiHost): { t: number; at: V3; off: number } | null {
    const lt = g.ball.lastTouch;
    const s = this.side;
    if (!g.ball.active || !lt || lt.side !== s || (lt.kind !== 'pass' && lt.kind !== 'dig' && lt.kind !== 'free')) return null;
    if (this.touches !== 1) return null;
    const setter = this.players.get('S');
    if (!setter || lt.athlete === setter) return null;
    const pred = g.ball.ensurePrediction(g.env);
    // a setter going up for it (a jump set) meets the ball higher and sooner, and an AI setter's
    // arms go up for a tight pass: the touch it really makes (aiSetterRead, as SetterBrain plays it)
    const yours = setter.isUser ? g.contact.setCatch(setter) : null;
    const brain = this.brains.get(setter)?.setter;
    const ai =
      brain && !setter.isUser && setter.state === 'ground'
        ? aiSetterRead(setter, pred, g.simTime, brain.jumps, brain.dumps(), g.env.netTop)
        : null;
    const t = yours && yours.feetY > 0 ? yours.t : ai ? ai.t : pred.descendThrough(setterTouchY(setter), g.simTime);
    if (t < 0) return null;
    pred.posAt(t, this.qp);
    const off = Math.hypot(this.qp.x - SETTER_SPOT.x * s, this.qp.z - SETTER_SPOT.z * s);

    return { t, at: { x: this.qp.x, y: this.qp.y, z: this.qp.z }, off };
  }

  /** `setterMeets`, off a pass a quick goes off (the setter's own read uses the same line: a quick they may set is one the middle runs) */
  setterTouch(g: AiHost): { t: number; at: V3; off: number } | null {
    const touch = this.setterMeets(g);
    // (a quick off a pass in system, or off a semi-system pass inside the 3 m line; none once
    // the setter has called it HIGH!: the middle heard it)
    if (!touch || middleQuick(passZone(touch.at, this.side, this.ai.semiAs), offNet(touch.at, this.side)) === 0) return null;
    const r = this.read;
    if (r && r.touch === g.ball.lastTouch && (r.call === 'out' || r.call === 'help')) return null;
    return touch;
  }
  private qp: V3 = { x: 0, y: 0, z: 0 };

  /**
   * Where `setter` will take the ball now in flight: their feet, standing so it drops onto
   * the hands (as SetterBrain does). A ball that never comes down through the hands is
   * judged where it lands (`orLanding`), or not at all.
   */
  private setterSpotFor(setter: Athlete, g: AiHost, orLanding: boolean): Spot | null {
    const now = g.simTime;
    const pred = g.ball.ensurePrediction(g.env);
    const t = pred.descendThrough(setterTouchY(setter), now);
    if (t > 0) pred.posAt(t, this.rp);
    else if (orLanding && pred.landT > now) Object.assign(this.rp, pred.land);
    else return null;
    const face = this.brains.get(setter)?.setter.faceYaw ?? netYaw(this.side);
    return { x: this.rp.x + Math.sin(face) * 0.14, z: this.rp.z + Math.cos(face) * 0.14 };
  }
  private rp: V3 = { x: 0, y: 0, z: 0 };

  /**
   * The setter reads the pass `lt` (AI.setterRead after it was played) and calls it.
   * If the ball is knocked off its path on the way in (the tape, the net) they look again,
   * but a call only ever gets worse (in, semi-system, HIGH!): once "high" is called the set goes up
   * high. A setter who gets under it with less than `AI.zones.late` s to spare beyond the 3 m line
   * (`AI.zones.semiQuickMax`) calls it high too (inside it they set it from the floor), so does one
   * with a low, hard ball far from the further pin (hurriedPass), and a backup setting for the setter (who played the first ball) always does.
   */
  private readPass(g: AiHost, setter: Athlete, lt: Touch, help: boolean): void {
    const r = this.read && this.read.touch === lt ? this.read : null;
    if (r) {
      // only while the ball is still coming down to the hands (not as it drops through them),
      // and while the call can still get worse
      if (r.call !== 'in' && r.call !== 'semi') return;
      const at = this.setterSpotFor(setter, g, false);
      if (!at || Math.hypot(at.x - r.at.x, at.z - r.at.z) < 0.6) return;
    } else if (g.simTime - lt.t < this.ai.setterRead) return;
    const at = this.setterSpotFor(setter, g, !r);
    if (r && !at) return;
    const s = this.side;
    const off = at ? Math.hypot(at.x - SETTER_SPOT.x * s, at.z - SETTER_SPOT.z * s) : Infinity;
    const backup = setter !== this.players.get('S');
    // where they take it (a ball on the tape is still in system: jump-set, just harder)
    const zone: PassZone = at ? passZone(at, s, this.ai.semiAs) : 'out';
    // with no time to spare under it the setter can only put it up high (inside the 3 m line they
    // still set it from the floor, the quick too)
    const late =
      !!at &&
      !help &&
      offNet(at, s) > this.ai.zones.semiQuickMax &&
      this.spareFor(setter, -1, { x: at.x, y: 0, z: at.z }) < this.ai.zones.late;
    const down = g.ball.ensurePrediction(g.env).descendThrough(setterTouchY(setter), g.simTime);
    // (nor with a low, hard ball far from the further pin: hurriedPass)
    const hurried = !!at && down > 0 && hurriedPass(down - lt.t, Math.hypot(g.ball.vel.x, g.ball.vel.z), at, s);
    // a ball that never comes up to the hands (judged where it comes down, not where it is set) can
    // only be got up, as the setter plays it (`underTheHands`): no set to call
    const bumps = r ? !!r.bumps : down <= 0;
    let call: SetterRead['call'] = help
      ? 'help'
      : bumps || backup || late || hurried || zone === 'out'
        ? 'out'
        : zone === 'semi'
          ? 'semi'
          : 'in';
    if (r && CALL_ORDER.indexOf(call) < CALL_ORDER.indexOf(r.call)) call = r.call;
    this.read = {
      touch: lt,
      setter,
      call,
      zone,
      at: at ?? { x: setter.pos.x, z: setter.pos.z },
      off,
      ...(bumps && !help ? { bumps } : {}),
    };
    this.calledOn = call === 'help' ? null : lt;
    // the setter's own attack on two (`AI.dump`): made up now, so the body goes up for it
    if (!r)
      this.dumpFor =
        this.setterFront &&
        !setter.isUser &&
        call === 'in' &&
        offNet(at!, s) <= this.ai.dump.off &&
        this.showRng.next() < this.ai.dump.share
          ? lt
          : null;
    else if (call !== 'in') this.dumpFor = null;
    // a play running off a pass that looked good, and the setter calls it HIGH! or HELP!: the play is
    // off for this ball, and a hitter not yet running its called fast set waits for the high ball (one
    // already running cannot stop). Before, it stood at its start and set off on the fast set's time
    // all the same, and the high ball came down beside it at the net (the opposite at the left pin, a
    // match at Pro, #183)
    if ((call === 'out' || call === 'help') && this.play?.state === 'running') {
      for (const h of this.playHitters().values()) h.brain.holdRun(g.simTime);
      this.playOff();
    }
    this.semiMiddle(this.read);
    this.semiPins(g, this.read);
    if (call !== r?.call) this.onRead?.(this.read);
    // their server's team sees where our serve-receive pass went (it scouts our passers: `AI.serve.weakest`)
    if (!r && lt === this.receiveOf) this.opponents?.scout.notePass(lt, off);
  }
  /** our first touch on their serve: the pass their team scouts */
  private receiveOf: Touch | null = null;
  private theirServe: Touch | null = null;

  /**
   * Off a semi-system pass our AI middle (on its own run, no play on) runs the quick the pass allows:
   * a shoot, or a back 1 with the setter pulled past the middle (semiPlay), round the setter
   * (`AI.semiMiddle`); in system its own quick (`middleRoute`), out of system the 1's lane.
   */
  private semiMiddle(r: SetterRead): void {
    const mb = this.players.get('MB');
    const h = mb && !mb.isUser ? this.brains.get(mb)?.hitter : null;
    if (!h || this.play?.state === 'running') return;
    // in system it runs its own quick (`middleRoute`); out of system the 1's lane, for the high ball
    if (r.call === 'in') return this.runMidRoute(h);
    h.lane = sideLane(SETTER_PLAYS.MB[0].lane, this.side);
    h.inFront = r.call === 'semi' ? semiPlay('MB', SETTER_PLAYS.MB[0], r.at, this.side)?.inFront : undefined;
    // (going with the setter: round where they take it, AI.semiMiddle)
    h.around = h.inFront !== undefined ? { x: r.at.x, z: r.at.z } : null;
  }

  /**
   * Off a semi-system pass our AI pins (no play on) run the set it allows, as a called play's do: the
   * outside's go, or a hut from past the 3 m line, and the opposite's fast back (semiPlay), each at
   * its own ball speed, on `AI.tempo.semi` of those passes. One already on a fast run keeps it, one
   * who can't make it waits for a high ball; a call that gets worse on the way in (HIGH!) stops a run not yet started.
   */
  private semiPins(g: AiHost, r: SetterRead): void {
    if (r.setter.isUser || this.play?.state === 'running') return;
    const touch = r.call === 'semi' ? this.setterMeets(g) : null;
    // (each pin's, whoever hits from it: `attacker`)
    for (const [slot, k, fast] of [
      ['OH1', 'OH', 'Go'],
      ['OPP', 'OPP', 'Fast'],
    ] as const) {
      const a = this.attacker(slot);
      const h = a && a !== r.setter && !a.isUser ? this.brains.get(a)?.hitter : null;
      // (a match, the setter in the front row: the opposite is in the back row, and its D is no faster off this pass)
      if (!a || !h || (slot === 'OPP' && this.setterFront)) continue;
      if (!touch) {
        if (this.semiRuns.delete(a)) h.holdRun();
        continue;
      }
      if (h.tempoBall) continue;
      // (decided once a pass, not again when the ball is knocked off its path)
      const was = this.semiRuns.get(a);
      const runs = was && was.touch === r.touch ? was.lane !== null : g.rng.next() < this.ai.tempo.semi;
      if (!runs) {
        h.waitHigh(r.touch);
        this.semiRuns.set(a, { touch: r.touch, lane: null });
        continue;
      }
      const play = semiPlay(
        k,
        SETTER_PLAYS[k].find((p) => p.short === fast)!,
        r.at,
        this.side,
      )!;
      const lane = sideLane(play.lane, this.side);
      const y = attackHeight(a);
      const contact = new THREE.Vector3(lane.x, y, lane.z);
      const zero = { x: 0, y: 0, z: 0 };
      const arc = solveApex(touch.at, contact, laneApex(lane, touch.at, y), zero, { x: 0, y: 0, z: 0 });
      h.runSemi(r.touch, contact, touch.t + arc.T);
      this.semiRuns.set(a, { touch: r.touch, lane });
    }
  }
  /** the fast sets our AI pins run off this semi-system pass (semiPins); lane null: waiting for a high ball */
  private readonly semiRuns = new Map<Athlete, { touch: unknown; lane: AttackLane | null }>();
  /** the fast set this AI pin is on its way to off the semi-system pass just set; null: none (it gets a high ball) */
  private semiRun(a: Athlete): AttackLane | null {
    const run = this.semiRuns.get(a);
    const h = this.brains.get(a)?.hitter;
    const on = h && (h.phase === 'approach' || h.phase === 'load' || h.phase === 'air');
    return run && on && run.touch === this.g.ball.lastTouch ? run.lane : null;
  }

  /** the high ball the user gets next, just blocked at a pin and covered (`COVER_PLAY`); null: their call */
  get coverPlay(): SetPlay | null {
    // (your pin's high ball: the one you hit from, `keyOf`)
    const key = this.userSlot ? this.keyOf(this.userSlot) : undefined;
    // (a match, the setter in the front row: the opposite is in the back row, and its ball stays the D)
    if (this.userSlot === 'OPP' && this.setterFront) return null;
    return (this.userBlocked && key && COVER_PLAY[key]) || null;
  }

  /**
   * The user's call as they run it on this ball: off a semi-system pass, the set it allows
   * (semiPlay); off the cover of their own blocked attack, a high ball (`COVER_PLAY`)
   */
  userCall(): SetPlay | null {
    const route = this.userRoute();
    if (!route) return this.userPlay;
    const cover = this.coverPlay;
    if (cover) return cover;
    const r = this.read;
    const semi = r && r.touch === this.g.ball.lastTouch && r.call === 'semi';
    return semi ? (semiPlay(route.key, route.play, r.at, this.side) ?? route.play) : route.play;
  }

  /** the setter's call: who gets the ball, and how hard the set is to put on the spot (`err`) */
  callSet(g: AiHost, setter: Athlete): SetCall & { err: number } {
    // (the front row's alone, and only while the net is near enough to put it over: `dumpOption`)
    if (this.setterFront && this.brains.get(setter)?.setter.dumps() && offNet(g.ball.pos, this.side) <= CONTACT.dump.maxOff) {
      const D = CONTACT.dump;
      const target = { x: D.short.x * this.side, y: BALL.radius, z: D.short.z * this.side };
      return { target, apex: g.env.netTop + D.apexShort, hitter: null, err: 1, dump: true };
    }
    const one = this.oneHandSet(g, setter);
    if (one) {
      // in system, whatever the last ball was (a called play's other hitters run on as decoys, as off any set to one of them)
      this.setInSystem = true;
      return { ...one.set, err: this.setErr(g, setter, one.set) * one.err };
    }
    const set = this.pickSet(g, setter);
    // (out of system the whole of a deep set's miss; semi-system a share, more the further off the net)
    const far = deepShare(offNet(g.ball.pos, this.side), !this.setInSystem);
    return { ...set, err: this.setErr(g, setter, set), far };
  }

  /**
   * A ball over the net for one hand (oneHandBall): our setter sets the middle, whatever they run;
   * only a middle who can't be set (down after a dive, not up for the quick, or setting it themselves) leaves it to the
   * nearer pin, a short ball and a far harder one (CONTACT.oneHand). Null: a two-hand ball.
   */
  private oneHandSet(
    g: AiHost,
    setter: Athlete,
  ): { set: { target: V3; apex: number; hitter: Athlete | null; time?: number }; err: number } | null {
    if (setter !== this.players.get('S') || !oneHandBall(g.ball.pos, this.side)) return null;
    const O = CONTACT.oneHand;
    const mb = this.players.get('MB');
    // (a middle down after a dive, or not up for the quick, can't be set)
    const quick = mb && mb !== setter && mb.state !== 'dive' ? this.quickFor(mb) : null;
    if (quick?.onTime) return { set: quick, err: O.err };
    let best: { h: Athlete; lane: PositionId; d: number } | null = null;
    // (the hitter at each pin: `attacker`)
    for (const [slot, lane] of [
      ['OH1', 'OH'],
      ['OPP', 'OPP'],
    ] as const) {
      const h = this.attacker(slot);
      if (!h || h === setter || h.state === 'dive') continue;
      // (a match, the setter in the front row: the opposite is in the back row, not at the pin)
      if (slot === 'OPP' && this.setterFront) continue;
      // (nor you, just blocked: your next ball is a high one, and one hand can't set that)
      if (h.isUser && this.coverPlay) continue;
      const d = Math.abs(laneFor(lane, this.side).x - g.ball.pos.x);
      if (!best || d < best.d) best = { h, lane, d };
    }
    if (!best) return null;
    const lane = laneFor(best.lane, this.side);
    const y = attackHeight(best.h);
    return { set: { target: { x: lane.x, y, z: lane.z }, apex: y + Math.min(lane.apexAbove, O.pinApex), hitter: best.h }, err: O.pinErr };
  }

  /**
   * How much harder than off a perfect pass `set` is to put on the spot (SetCall.err): by the
   * call on the pass (in system, on the tape, semi-system, HIGH!; off the tape a high ball is the hardest),
   * how far from their spot the setter takes it, and how far the set goes (`AI.setError`).
   */
  setErr(g: AiHost, setter: Athlete, set: { target: V3; apex: number; time?: number }): number {
    const s = this.side;
    const read = this.read && this.read.touch === g.ball.lastTouch && this.read.setter === setter ? this.read : null;
    const at = read ? read.at : setter.pos;
    const zone = read ? read.zone : passZone(at, s, this.ai.semiAs);
    const said = setter !== this.players.get('S') ? 'out' : read ? read.call : zone === 'tight' ? 'in' : zone;
    const E = this.ai.zones.err;
    const high = !set.time && set.apex - set.target.y >= PLAYBOOK.hut;
    const z =
      said === 'out' || said === 'help' ? E.out : said === 'semi' ? E.semi : zone === 'tight' ? (high ? E.tightHigh : E.tight) : E.in;
    const R = this.ai.setError;
    const off = Math.max(0, Math.hypot(at.x - SETTER_SPOT.x * s, at.z - SETTER_SPOT.z * s) - this.ai.quickWeight.perfectOff);
    const long = Math.max(0, Math.hypot(set.target.x - at.x, set.target.z - at.z) - R.short);
    return z * (1 + R.perM * off) * (1 + R.perLong * long);
  }

  private pickSet(g: AiHost, setter: Athlete) {
    const s = this.side;
    const options: { slot: Slot; a: Athlete; lane: PositionId; w: number }[] = [];
    // a pin hitter already running a fast set gets it only if the ball can meet the hand in time
    const fast = (a: Athlete) => (a.isUser ? null : (this.brains.get(a)?.hitter?.tempoBall ?? null));
    const fastOk = (a: Athlete) => {
      const f = fast(a);
      if (!f) return false;
      const share = (f.t - g.simTime) / setTime(g.ball.pos, f.contact, this.ai.tempo.flight);
      return share >= this.ai.tempo.fit[0] && share <= this.ai.tempo.fit[1];
    };
    // (a hitter still on the floor after a dive is not up in time for any set: nobody sets them)
    const down = (a: Athlete) => a.state === 'dive';
    // (nor one still on its way round the passers with too far to go: `wayRound`)
    const round = (a: Athlete) => this.roundLeft(a) > this.ai.round.set;
    const add = (slot: Slot, lane: PositionId, w: number) => {
      const a = this.players.get(slot);
      if (a && a !== setter && !down(a) && !round(a) && (!fast(a) || (fastOk(a) && !outOfSystem))) options.push({ slot, a, lane, w });
    };
    // a backup (the setter played the first ball) puts up a high ball to a pin: always out of system
    const backup = setter !== this.players.get('S');
    // in system, semi-system or HIGH! is what the setter called on the pass (the hitters heard it, so the
    // set must agree); without a read (none was made for this ball) judge it from where the setter is
    const read = this.read && this.read.touch === g.ball.lastTouch && this.read.setter === setter ? this.read : null;
    const here = passZone(setter.pos, s, this.ai.semiAs);
    const said: SetterRead['call'] = backup ? 'out' : read ? read.call : here === 'out' ? 'out' : here === 'semi' ? 'semi' : 'in';
    const outOfSystem = said === 'out' || said === 'help';
    const semi = said === 'semi';
    const inSystem = !outOfSystem && !semi;
    // (the left pin's ball and the right pin's, to whoever hits from there: `hitsAs`)
    add(this.hitsAs('OH1'), 'OH', this.ai.setWeight.outside);
    add(this.hitsAs('OPP'), 'OPP', this.ai.setWeight.opposite);
    // (off a semi-system pass the pipe is still on: a bic or a back bic)
    if (!backup) add('OH2', 'L', outOfSystem ? this.ai.pipe.outOfSystem : this.ai.pipe.inSystem);
    // the quick only goes off a good pass (off a semi-system pass less often, and only inside the 3 m
    // line: middleQuick), and only if the middle is up with the setter's touch
    const mb = this.players.get('MB');
    const share = middleQuick(inSystem ? 'in' : semi ? 'semi' : 'out', offNet(read ? read.at : setter.pos, s));
    const quick = mb && mb !== setter && share > 0 ? this.quickFor(mb) : null;
    // off a perfect pass the setter goes to the middle more: the quick is the best attack there is
    const perfect = !!read && read.off <= this.ai.quickWeight.perfectOff;
    if (mb && quick?.onTime)
      options.push({ slot: 'MB', a: mb, lane: 'MB', w: share * (perfect ? this.ai.quickWeight.perfect : this.ai.quickWeight.good) });
    // (both pins mid-run on fast sets the setter can't reach: the outside takes a high ball; the
    // opposite when the outside is the one setting it)
    // (one on their feet first; with both pins on the floor, the outside anyway)
    for (const up of [true, false])
      for (const [place, lane] of [
        ['OH1', 'OH'],
        ['OPP', 'OPP'],
      ] as const) {
        const slot = this.hitsAs(place);
        const h = this.players.get(slot);
        if (!options.length && h && h !== setter && !(up && down(h))) options.push({ slot, a: h, lane, w: 1 });
      }
    this.setInSystem = !outOfSystem;
    // a play: the routes it called (off a pass that went off after all, the base sets: it is off)
    if (this.play?.state === 'running') {
      if (outOfSystem || (semi && !this.play.calls.semi)) this.playOff();
      else {
        const set = this.playSet(g, setter, perfect);
        if (set) return set;
        // nobody left to set on the play: the base sets, with the hitters back on their lanes
        this.playOff();
      }
    }
    // the setter looks across the net before it sets (`AI.setterSees`)
    const sees = this.ai.setterSees;
    if (!outOfSystem && sees.share > 0 && (sees.share >= 1 || g.rng.next() < sees.share)) this.lookAcross(g.ball.lastTouch, options);
    const user = this.user;
    let pick = options[0];
    const userOpt = options.find((o) => o.a === user);
    if (userOpt && setsUser(g.rng.next(), this.userSetBias, userOpt.lane === 'MB' ? share : 1)) pick = userOpt;
    else {
      const total = options.reduce((t, o) => t + o.w, 0);
      let r = g.rng.next() * total;
      for (const o of options) {
        r -= o.w;
        if (r <= 0) {
          pick = o;
          break;
        }
      }
    }
    if (pick.lane === 'MB' && quick) return quick;
    // the fast set goes where the running hitter's hand will be, arriving then (a fixed flight)
    const f = fast(pick.a);
    if (f) return { target: { x: f.contact.x, y: f.contact.y, z: f.contact.z }, apex: f.contact.y, hitter: pick.a, time: f.t - g.simTime };
    // the user's quick behind the setter (the opposite's back 1) meets them at the top of the jump, as the middle's does
    const mine = this.userCall();
    if (pick.a === user && mine && isQuick(mine) && !outOfSystem && pick.lane !== 'MB') return this.quickFor(pick.a);
    // the user's call (a go, a 3 ball, a fast back...) instead of the lane's default tempo.
    // Off a bad pass a pin hitter's call is off: "HIGH!" is a high ball to the pin, where the hitter
    // has the whole approach and the whole net, not to the 3, the 2, the X or the back 2 they asked
    // for (with no tempo an inside ball runs them into the middle blocker). A back-row call keeps
    // its x: the pipe goes up high behind the 3 m line (PIPE_HIGH_Z, below) wherever it was called.
    // the opposite in the back row (the setter in the front row) is set the D
    const dBall = pick.slot === 'OPP' && this.setterFront;
    const pin = (pick.lane === 'OH' || pick.lane === 'OPP') && !dBall;
    // (off a semi-system pass the call the pass allows: semiPlay)
    const play = pick.a === user && !(outOfSystem && pin) ? mine : null;
    const call = play && play.inFront === undefined ? sideLane(play.lane, s) : null;
    const base = dBall ? sideLane(D_PLAY.lane, s) : laneFor(pick.lane, s);
    // (and an AI pin's, off a semi-system pass: the go, the hut or the fast back they are running to)
    const lane = call ?? (semi && !dBall ? this.semiRun(pick.a) : null) ?? base;
    const y = attackHeight(pick.a);
    // off a bad pass the setter can only put up a high ball
    if (outOfSystem) return { ...this.highSet(lane, base, g.ball.pos, y, pick.lane === 'L' || dBall), hitter: pick.a };
    return { target: { x: lane.x, y, z: lane.z }, apex: laneApex(lane, g.ball.pos, y), hitter: pick.a };
  }

  /** a high ball out of system, set from `at` to be hit at height `y`: to `lane`, no lower than the high ball of the pin (`base`) */
  private highSet(lane: AttackLane, base: AttackLane, at: { z: number }, y: number, backRow: boolean): { target: V3; apex: number } {
    const off = offNet(at, this.side);
    const spot = highSpot(lane, off, this.side);
    // a back-row set off a bad pass stays well behind the 3 m line (in front of where its hitter waits)
    const z = backRow ? PIPE_HIGH_Z * this.side : spot.z;
    return { target: { x: spot.x, y, z }, apex: highApex(y + Math.max(lane.apexAbove, base.apexAbove), off) };
  }

  /**
   * The high ball the user would get off a pass called HIGH!: the set `pickSet` makes, from where and
   * when it comes down to whoever sets it (the run-up guide times their run off it before the set).
   * Null: not called high, a ball that is only got up (`SetterRead.bumps`), or a middle, who is set
   * nothing off a bad pass.
   */
  userHighSet(g: AiHost): { from: V3; t: number; target: V3; apex: number } | null {
    const r = this.read;
    const user = this.user;
    const key = this.userSlot ? this.keyOf(this.userSlot) : undefined;
    if (!r || r.touch !== g.ball.lastTouch || r.call !== 'out' || r.bumps || !user || !key || key === 'MB') return null;
    const pred = g.ball.ensurePrediction(g.env);
    const t = pred.descendThrough(setterTouchY(r.setter), g.simTime);
    if (t < 0) return null;
    const from = { x: 0, y: 0, z: 0 };
    pred.posAt(t, from);
    const dBall = this.userSlot === 'OPP' && this.setterFront;
    const base = dBall ? sideLane(D_PLAY.lane, this.side) : laneFor(key === 'PIPE' ? 'L' : key, this.side);
    // (a pin's called route is off, a back-row call keeps its place along the net: as `pickSet`)
    const call = key === 'PIPE' || dBall ? this.userCall() : null;
    const lane = call && call.inFront === undefined ? sideLane(call.lane, this.side) : base;
    return { from, t, ...this.highSet(lane, base, from, attackHeight(user), key === 'PIPE' || dBall) };
  }

  /**
   * What our setter sees across the net before it sets our pass `pass` (`AI.setterSees`): their
   * middle committed on our quick or leaning to a pin, and the hitter it is set against keeps `away`
   * of their weight; and each hitter's reach against the block in front of them, the hitter on the
   * lowest block getting up to `isolate` more (bodies only: a blocker's skill is not something anyone
   * sees). Their middle is read only when it is an AI player: you are never read for a guess.
   */
  private lookAcross(pass: Touch | null, options: { slot: Slot; a: Athlete; lane: PositionId; w: number }[]): void {
    const them = this.opponents;
    if (!them || !options.length) return;
    const S = this.ai.setterSees;
    const mb = them.players.get('MB');
    const m = mb && !mb.isUser ? them.brains.get(mb)?.blocker : null;
    const shows = m instanceof MiddleBlocker ? m.shows(pass) : 'read';
    // (it leans to a place at the net, whoever hits there: `pinsSwapped`)
    const leansTo: PositionId | null = shows === 'quick' ? 'MB' : shows === 'outside' ? 'OH' : shows === 'opposite' ? 'OPP' : null;
    for (const o of options) if (o.lane === leansTo) o.w *= S.away;
    if (S.isolate <= 0) return;
    // each hitter's attack reach over the block reach of the blocker across from where they hit
    const front = them.frontRow();
    if (!front.length) return;
    const edge = options.map((o) => {
      const x = laneFor(o.lane, this.side).x;
      const b = front.reduce((p, q) => (Math.abs(q.pos.x - x) < Math.abs(p.pos.x - x) ? q : p));
      return o.a.standReach + o.a.jumpMax - (b.standReach + blockJump(b));
    });
    const mean = edge.reduce((s, e) => s + e, 0) / edge.length;
    options.forEach((o, i) => (o.w *= 1 + S.isolate * clamp((edge[i] - mean) / S.edge, -1, 1)));
  }

  /** who their set is for (our wings see the hitter go for it): your pick, or their setter's call */
  theirSetFor(): Athlete | null {
    const lt = this.g.ball.lastTouch;
    if (!lt || lt.kind !== 'set' || lt.side === this.side) return null;
    return lt.athlete?.isUser ? (this.g.contact.lastSet?.hitter ?? null) : (this.opponents?.setFor ?? null);
  }

  onSet(hitter: Athlete | null): void {
    this.setFor = hitter;
    this.setForTouch = this.g.ball.lastTouch;
  }

  /** count touches for this side, reset when the other side touches */
  private trackTouches(): void {
    const lt = this.g.ball.lastTouch;
    if (!lt || lt === this.lastTouchRef) return;
    const was = this.lastTouchRef;
    this.lastTouchRef = lt;
    // our serve-receive pass: the first touch of ours after their serve
    if (lt.kind === 'serve' && lt.side !== this.side) this.theirServe = lt;
    else {
      if (this.theirServe && lt.side === this.side) this.receiveOf = lt;
      this.theirServe = null;
    }
    // the user's attack came off their block: theirs to hit again until the other side (or a new
    // attack of ours) plays the ball. (A second blocker's touch changes nothing)
    if (lt.kind === 'block' && lt.side !== this.side) {
      if (was?.kind !== 'block') this.userBlocked = !!was?.athlete?.isUser && (was.kind === 'spike' || was.kind === 'tip');
    } else if (lt.side !== this.side || !FREE_KINDS.has(lt.kind)) this.userBlocked = false;
    // every spike of theirs is scouted once, whoever of ours is at the net (the user too)
    this.scout.watch(this.g, this.side);
    this.scout.watchSetter(this.g, this.side, this.theirSetter());
    // the serving team may not play its own serve: only the other side can
    if (lt.kind === 'serve') this.ourServe = lt.side === this.side;
    else if (lt.kind !== 'feed') {
      if (this.ourServe && lt.side === this.side) this.serveFault = true;
      this.ourServe = false;
    }
    // a way round the passers is for our first ball off their serve: once they have played the ball it is over (`wayRound`)
    if (lt.side !== this.side && lt.kind !== 'serve' && lt.kind !== 'feed') for (const w of this.rounding.values()) w.over = true;
    // our first ball is over the net to them once they play it (not off their block: that one is still ours to attack, `seeSwitch`)
    if (lt.side !== this.side && lt.kind !== 'serve' && lt.kind !== 'feed' && lt.kind !== 'block') this.firstOver = true;
    // The cover is for the attack off the set it was made for (`cover`): it holds through that
    // attack and their block of it, and any other touch ends it. It was kept until the next set,
    // so an attack with no set before it (the user's dump as the setter, #186) sent the team to
    // the cover of an attack long over, a player who had since gone off for the libero with them:
    // one with no brain in this six, and the step threw.
    const covered = lt.side === this.side ? lt.kind === 'set' || lt.kind === 'spike' || lt.kind === 'tip' : lt.kind === 'block';
    if (!covered) this.forgetCover();
    // their touches since the ball was last ours (a block is not one, and starts a fresh three)
    if (lt.side === this.side || lt.kind === 'block' || lt.kind === 'serve' || lt.kind === 'feed') this.theirTouches = 0;
    else this.theirTouches++;
    if (this.theirTouches < 2) this.freeCall = false;
    if (lt.kind === 'block') {
      // our own block does not count; the other team's block starts us on a fresh three
      if (lt.side !== this.side) this.touches = 0;
      return;
    }
    // our serve is not one of our three touches
    if (lt.side === this.side && lt.kind !== 'feed' && lt.kind !== 'serve') this.touches++;
    else if (lt.side !== this.side) this.touches = 0;
    if (lt.kind === 'set' && lt.side === this.side) {
      // user set: whoever the aim picked
      if (lt.athlete?.isUser) {
        this.setFor = this.g.contact.lastSet?.hitter ?? null;
        this.setForTouch = lt;
      }
      this.showRuns();
    }
  }

  /**
   * Our set has just gone up off a good pass (in system or semi-system): a pin it did not go to,
   * waiting at the start of its run, runs in as it would for its own ball, and pulls up at the plant
   * (`AI.decoy.show`). Its dice are its own (`showRng`).
   */
  private showRuns(): void {
    const call = this.read?.call;
    if (call !== 'in' && call !== 'semi') return;
    for (const slot of ['OH1', 'OPP'] as const) {
      if (slot === 'OPP' && this.setterFront) continue;
      const a = this.attacker(slot);
      const b = a && !a.isUser && a !== this.setFor ? this.brains.get(a) : null;
      if (b?.hitter && b.job === 'attack' && this.showRng.next() < this.ai.decoy.show) b.hitter.showRun(this.g);
    }
  }

  /**
   * How long until `a` can have a platform under a ball dropping at p (feet, landing and a run).
   * `lane` < 1 (serve receive: `AI.pick.lane`): a run forward, to a ball in front of them, counts
   * that much of its length when choosing who takes it. `reach` (m): the platform gets to a ball
   * this far from where the feet stop (the libero's claim: `AI.digReach`).
   */
  reachTime(a: Athlete, p: V3, lane = 1, reach = 0): number {
    const standZ = p.z - this.side * 0.4;
    const dz = a.pos.z - standZ;
    // (a ball over in their free zone, out wide: the way there goes under the net or round the post;
    // one dropping on our side by the net is played from our side, never by going round)
    const via = p.z * this.side < 0 ? routeVia(a.pos, { x: p.x, z: standZ }, this.side, a.chaseSide, a.refSide) : null;
    const d = Math.max(0, (via?.gate ? via.length : Math.hypot(a.pos.x - p.x, dz * this.side > 0 ? dz * lane : dz)) - reach);
    // the first steps are shuffled, the rest of a long way is run (never quicker from further away)
    const sh = this.ai.pick.shuffle;
    let t = Math.min(d, sh) / (a.stats.shuffleSpeed * 0.9) + Math.max(0, d - sh) / (a.stats.approachSpeed * 0.8) + this.ai.reactionTime;
    // a blocker still up at the net has to come down first
    if (a.state === 'air') {
      const vy = a.vel.y;
      t += (vy + Math.sqrt(Math.max(0, vy * vy + 2 * BALL.gravity * a.pos.y))) / BALL.gravity + PLAYER.landRecover;
    } else if (a.state === 'land') t += Math.max(0, PLAYER.landRecover - a.stateT);
    else if (a.state === 'dive') t += Math.max(0, a.diveUpT - a.stateT) + PLAYER.landRecover;
    else if (a.state === 'load') t += 0.7;
    return t + a.downFor(a.time);
  }

  /**
   * A team-mate (or the user) best placed to take a ball dropping at p: the one who
   * gets there first (`AI.pick`: a seam ball goes to the libero or the user, the setter
   * only when nobody else is close). Someone is always sent (a desperate dig beats
   * watching it drop) unless `exclude` was the only option. Given the time until the ball is
   * down (`budget`: given for a ball off a block and a second ball), a ball the libero gets to with
   * `margin` s to spare (its platform `reach` m from its feet) is the libero's, whoever else is
   * near. Given `down` (s until it is
   * down), the user's seam preference is only for a ball they get to: one they don't goes to
   * whoever is least late, never across the court to the user over the players beside it. (On a
   * serve the times are scaled by `AI.pick.lane`, so they are not real seconds and that check is
   * lenient there: lanes, not the clock, decide who passes a serve.)
   */
  private pickReceiver(
    p: V3,
    serve: boolean,
    exclude: Athlete | null = null,
    exclude2: Athlete | null = null,
    budget?: number,
    margin = this.ai.pick.libero,
    down?: number,
    reach = 0,
    skip?: (a: Athlete) => boolean,
  ): Athlete | null {
    if (budget !== undefined && this.liberoGets(p, budget, exclude, exclude2, margin, reach)) return this.players.get('L') ?? null;
    let best: Athlete | null = null;
    let bestT = 1e9;
    for (const [slot, a] of this.players) {
      if (a === exclude || a === exclude2 || skip?.(a)) continue;
      if (serve && (slot === 'S' || slot === 'MB' || slot === 'OPP')) continue;
      // (a serve is received in lanes: the ball in front of a passer is theirs)
      let t = this.reachTime(a, p, serve ? this.ai.pick.lane : 1);
      if (slot === 'S') t += this.ai.pick.setter; // the setter digs only if nobody else is close
      // the seam: the libero's, or the user's (one preference, not both added up); the user's only on
      // a ball they get to, so "your ball" never goes across the court past the players beside it.
      // A middle back that has stepped into the seam of the block, stopped for the hit, has it
      // instead: that is what it stepped in for (`readBlockSeam`)
      const seamer = serve ? null : this.seamBy;
      if (a === seamer || (seamer === null && slot === 'L') || (a.isUser && (down === undefined || t <= down))) t -= this.ai.pick.seam;
      if (t < bestT) {
        bestT = t;
        best = a;
      }
    }
    return best;
  }

  /** someone (not `exclude`) gets to a ball dropping at p within `budget` s, or is a dive short of it (`AI.pick.dive` s) */
  private anyoneGets(p: V3, budget: number, exclude: Athlete | null): boolean {
    for (const a of this.players.values()) if (a !== exclude && this.reachTime(a, p) <= budget + this.ai.pick.dive) return true;
    return false;
  }

  /**
   * A team-mate (not `you`, nor `passer`) gets to a ball dropping at p within `budget` s on their
   * feet: no dive, unlike `anyoneGets`. HELP called for the user takes the ball off them, so it is
   * only called when someone takes it standing: a ball only a dive reaches stays theirs to dive for,
   * and nobody is sent sprawling for a ball the game took from them. (Turned down: judging the user
   * and the team-mate both with the dive, which handed the user's ball to a team-mate as late as they were.)
   */
  private takenOnFoot(p: V3, budget: number, you: Athlete, passer: Athlete | null): boolean {
    for (const a of this.players.values()) if (a !== you && a !== passer && this.reachTime(a, p) <= budget) return true;
    return false;
  }

  /** the libero (not excluded) gets to a ball dropping at p within `budget` s, with `margin` s to spare (its platform `reach` m from its feet) */
  private liberoGets(
    p: V3,
    budget: number,
    exclude: Athlete | null = null,
    exclude2: Athlete | null = null,
    margin = this.ai.pick.libero,
    reach = 0,
  ): boolean {
    const L = this.players.get('L');
    return !!L && L !== exclude && L !== exclude2 && this.reachTime(L, p, 1, reach) + margin <= budget;
  }

  /**
   * The libero taking a ball dropping at p calls it ("MINE!") when it is a free ball, or when a
   * team-mate (not `exclude`; on a serve, a passer) gets there before it: it is taking it from them
   */
  private liberoCalls(p: V3, serve: boolean, free: boolean, exclude: Athlete | null): boolean {
    const L = this.players.get('L');
    if (!L || L.isUser) return false;
    return free || this.liberoTakesFrom(p, serve, exclude, false) !== null;
  }

  /**
   * The team-mate (not `exclude`; on a serve, a passer) who would get to a ball dropping at p before
   * the libero does, the first of them: the one the libero takes it from. `hitter`: the first
   * of them who is not the setter (it has its own way to the net: `setterRelease`)
   */
  private liberoTakesFrom(p: V3, serve: boolean, exclude: Athlete | null, hitter: boolean): Athlete | null {
    const L = this.players.get('L');
    if (!L) return null;
    const lane = serve ? this.ai.pick.lane : 1;
    let best = this.reachTime(L, p, lane);
    let from: Athlete | null = null;
    for (const [slot, a] of this.players) {
      if (a === L || a === exclude || (serve && (slot === 'S' || slot === 'MB' || slot === 'OPP')) || (hitter && slot === 'S')) continue;
      const t = this.reachTime(a, p, lane);
      if (t < best) {
        best = t;
        from = a;
      }
    }
    return from;
  }

  /**
   * How much time (s) `a` has to spare running under the ball now in flight to get their hands to it
   * (negative: they can't; `fallback`: where it lands). Leaves where they would play it in `qp`.
   */
  private spareFor(a: Athlete, tDown: number, fallback: V3): number {
    const now = this.g.simTime;
    const pred = this.g.ball.ensurePrediction(this.g.env);
    const tHands = pred.descendThrough(setterTouchY(a), now);
    const tAt = tHands > 0 ? tHands : tDown;
    if (tHands > 0) pred.posAt(tHands, this.qp);
    else Object.assign(this.qp, fallback);
    // the setter releases at once and runs: only a hopeless one gives it up
    const d = Math.hypot(a.pos.x - this.qp.x, a.pos.z - this.qp.z);
    const tRun = d / a.stats.approachSpeed + 0.15 + (a.state === 'air' ? 0.5 : 0);
    return tAt - now + 0.05 - tRun;
  }

  /**
   * How hard a backup set by `a` is, 0-1 (`AI.backupSet`): the less time to spare, the further from
   * the setter's spot it is played, and the longer the run under it, the harder; a run away from
   * the net harder still (the set then goes back over the shoulder). Never under `base` (the
   * libero) or `otherBase` (anyone else: a hitter is no setter).
   */
  backupDifficulty(a: Athlete, spare: number, at: V3): number {
    const B = this.ai.backupSet;
    const s = this.side;
    const off = Math.hypot(at.x - SETTER_SPOT.x * s, at.z - SETTER_SPOT.z * s);
    const dx = at.x - a.pos.x;
    const dz = at.z - a.pos.z;
    const run = Math.hypot(dx, dz);
    const far = clamp((run - B.runEasy) / B.runHard, 0, 1);
    const away = run > 1e-3 ? Math.max(0, (dz * s) / run) : 0;
    return Math.max(
      a === this.players.get('L') ? B.base : B.otherBase,
      clamp(1 - spare / B.easy, 0, 1),
      clamp((off - B.offEasy) / B.offHard, 0, 1),
      far * (B.run + B.away * away),
    );
  }

  /**
   * `a`'s way straight to `to` crosses the run of our pipe hitter as we build our attack: from where
   * the back-row outside is to where its run starts, and on to where it hits (its lane; `LANES.L`
   * when no play is called). Not when the back-row outside is `busy` (the one diving for the ball:
   * there is no pipe). The pipe hitter has right of way on its run: a team-mate backing up a dive
   * does not run through it, as a collision there kills the attack. ("Fix the remaining libero
   * crossings too", issue #186: sent to run with the setter diving for our dig at the far
   * sideline, the libero ran from left back across the court, through the run of the back-row
   * outside coming in for the pipe, 1.7 m in front of it; in 6 of the 13 crossings left over 40
   * all-AI matches each at Club, College and Pro, with that run still going or called off on the
   * way, the libero's speed carrying it on across. Turned down: going round behind the hitter,
   * from left back to the right sideline about 5 m further, by when the ball has been played.)
   */
  private acrossPipe(a: Athlete, to: Spot, busy: Athlete | null): boolean {
    const p = this.players.get('OH2');
    if (!p || p === a || p === busy) return false;
    const lane = this.brains.get(p)?.hitter?.lane ?? laneFor('L', this.side);
    const start = { x: lane.sx, z: lane.sz };
    return crosses(a.pos, to, p.pos, start) || crosses(a.pos, to, start, lane);
  }

  /** where a team-mate running with a player sent to a ball they may only dive for waits: toward the middle of our court, where the dive pops it up */
  private popSpot(p: V3): Spot {
    const cz = (this.side * COURT.halfLength) / 2;
    const dx = -p.x;
    const dz = cz - p.z;
    const dl = Math.hypot(dx, dz) || 1;
    const c = Math.min(dl, (this.ai.diveUp.carry[0] + this.ai.diveUp.carry[1]) * 0.25);
    return { x: p.x + (dx / dl) * c, z: p.z + (dz / dl) * c };
  }

  /**
   * An AI free ball over (a third ball nobody can attack) is aimed to be hard to play: deep to a
   * back corner or short, just over the net, wherever their nearest player is furthest away.
   */
  freeOverTarget(): { x: number; y: number; z: number; apex: number } {
    const g = this.g;
    const s = this.side;
    const F = this.ai.freeOver;
    const spots = [
      { x: -F.side, z: F.deep, apex: F.apex },
      { x: F.side, z: F.deep, apex: F.apex },
      { x: -F.side, z: F.short, apex: F.shortApex },
      { x: 0, z: F.short, apex: F.shortApex },
      { x: F.side, z: F.short, apex: F.shortApex },
    ];
    let best = spots[0];
    let bestScore = -Infinity;
    for (const sp of spots) {
      let near = Infinity;
      for (const o of g.athletes) if (o.side !== s) near = Math.min(near, Math.hypot(o.pos.x - sp.x, o.pos.z + s * sp.z));
      // (a little guesswork: not always the very same spot)
      const score = near + g.rng.next() * F.guess;
      if (score > bestScore) {
        bestScore = score;
        best = sp;
      }
    }
    return { x: best.x, y: 0.5, z: -s * best.z, apex: best.apex };
  }

  /**
   * A ball that is only kept up goes somewhere towards the middle of our court: `dist` m from where
   * it was played, up to `turn` rad to either side of the line to the middle, no nearer than
   * `AI.up.net` m to the net and at most `AI.up.out` m outside the lines.
   */
  private keptUp(from: V3, dist: [number, number], turn: number): Spot {
    const rng = this.g.rng;
    const s = this.side;
    const cz = (s * COURT.halfLength) / 2;
    const dl = Math.hypot(from.x, cz - from.z) || 1;
    const a = (rng.next() * 2 - 1) * turn;
    const ux = -from.x / dl;
    const uz = (cz - from.z) / dl;
    const d = lerp(dist[0], dist[1], rng.next());
    const x = from.x + (ux * Math.cos(a) - uz * Math.sin(a)) * d;
    const z = from.z + (ux * Math.sin(a) + uz * Math.cos(a)) * d;
    const W = COURT.halfWidth + this.ai.up.out;
    return { x: clamp(x, -W, W), z: s * clamp(z * s, this.ai.up.net, COURT.halfLength + this.ai.up.out) };
  }

  /** a dive keeps the ball alive and no more: a bit up, somewhere toward the middle of our court (`AI.diveUp`) */
  diveUpTarget(from: V3): { x: number; y: number; z: number; apex: number } {
    const U = this.ai.diveUp;
    const at = this.keptUp(from, U.carry, U.turn);
    return { x: at.x, y: 0.9, z: at.z, apex: from.y + lerp(U.apex[0], U.apex[1], this.g.rng.next()) };
  }

  /** a second ball nobody could set is kept up, somewhere a team-mate can get to (`AI.up`): never the same spot twice */
  upTarget(from: V3): { x: number; y: number; z: number; apex: number } {
    const U = this.ai.up;
    const at = this.keptUp(from, [U.near, U.far], U.turn);
    return { x: at.x, y: 0.9, z: at.z, apex: Math.max(from.y + U.over, lerp(U.apex[0], U.apex[1], this.g.rng.next())) };
  }

  step(): void {
    const g = this.g;
    const ball = g.ball;
    const now = g.simTime;
    this.trackTouches();
    this.seeSwitch();
    // the opposite and the outside at 2 on each other's pins, or back on their own: each hitter's lane follows (`pinsSwapped`)
    const swapped = this.pinsSwapped;
    if (swapped !== this.swappedWas) {
      this.swappedWas = swapped;
      for (const b of this.brains.values()) b.baseRun();
    }
    // team-mates at the net meet shoulder to shoulder, never through each other
    // (and while their set is in the air, everybody at the net: a block closes on the blocker beside it)
    const lt0 = ball.lastTouch;
    const theirSet = ball.active && lt0?.kind === 'set' && lt0.side !== this.side;
    shoulderToShoulder([...this.players.values()], (a) => theirSet || this.blocking(a));
    const live = ball.active && !ball.state.rest && g.ballLive;
    this.live = live;
    // a match under the trial rule (`LineUp.free`): their toss is up and we have seen it, a reaction
    // time ago. We may leave our order, and those who do are gone for the rest of the serve
    if (!live) this.early = this.freed && now - ball.lastLaunchT >= this.ai.reactionTime;
    this.stepPlay(live);
    // (after the play: at their touch it is over, so your newer call fits round no play of the last ball)
    this.stepCall();
    const lt = ball.lastTouch;
    const jobs = new Map<Athlete, { job: Job; spot: Spot; run: boolean; due: number }>();
    const setJob: SetJob = (a, job, spot, run = false, due = 0) => {
      if (!a || a.isUser) return;
      jobs.set(a, { job, spot: spot ?? { x: a.pos.x, z: a.pos.z }, run, due });
    };
    let form: 'receive' | 'defense' | 'offense' = 'defense';
    this.serveSeen = false;
    // their server's toss tells the serve (a jump server may still settle for a float under a bad toss; a jump float is a float)
    for (const b of this.opponents?.brains.values() ?? []) {
      const sv = b.server;
      if (b.job === 'serve' && (sv.phase === 'toss' || sv.phase === 'approach' || sv.phase === 'load' || sv.phase === 'air'))
        this.readToss(sv.kind);
    }
    // (yours too, a float: how deep they stand for your jump serve is as it was)
    for (const a of g.athletes) {
      const kind = a.isUser && a.side !== this.side && a.action?.kind === 'toss' ? a.action.serve : null;
      if (kind && kind !== 'jump') this.readToss(kind);
    }
    if (this.receiverFor !== lt) this.receiver = null;
    // the rally is over for us: the whistle, or a ball read going clearly out (`AI.between`)
    const out = live ? this.goingOut() : 0;
    if (live && !out) this.overBy = null;
    else if (this.overBy === null) {
      this.overBy = live ? 'out' : 'whistle';
      this.overAt = now;
    }
    const you = this.user;
    if (you && this.userSlot) you.gaze = this.userGazeAt(this.userSlot, you);
    if (!live || out) {
      this.receiver = null;
      this.situation = 'dead';
      this.focus = null;
      form = (out ? out === this.side : this.serving) ? 'defense' : 'receive';
      if (!live && this.early) this.leaveEarly(setJob);
    } else {
      const pred = ball.ensurePrediction(g.env);
      const onOurSide = ball.pos.z * this.side > 0;
      const tDown = pred.descendThrough(0.75, now);
      const p: V3 = { x: 0, y: 0, z: 0 };
      if (tDown > 0) {
        pred.posAt(tDown, p);
      } else if (ball.vel.y < 0) {
        // (already under that height: it comes down where it lands. Nobody gives up on a ball, or
        // goes on to the next play, before it is down: MatusGib, 2026-12-05)
        p.x = pred.land.x;
        p.z = pred.land.z;
      }
      let comingToUs = (tDown > 0 || ball.vel.y < 0) && p.z * this.side > 0.05;
      const theirBall = lt && lt.side !== this.side && lt.kind !== 'block';
      const ourBall = lt && lt.side === this.side && lt.kind !== 'block';
      // a ball of theirs dropping at the net is still theirs while they can play it: a tight pass
      // their setter gets to (only a real overpass is ours: `overpass`), a tight set their hitter is
      // going up for. Until it has crossed, nobody leaves the net for it
      const opp = this.opponents;
      if (theirBall && comingToUs && !onOurSide && opp) {
        const first = lt.kind === 'pass' || lt.kind === 'dig' || lt.kind === 'free';
        // (their touches as we count them: theirs may not have counted this one yet, as we step first)
        if ((first && this.theirTouches === 1 && !opp.overpass(g)) || (lt.kind === 'set' && !!opp.setFor)) comingToUs = false;
      }
      // a ball the other team may chase back from our free zone out wide is theirs: nobody of ours
      // plays it (FIVB 10.1.2.2, casebook 3.13)
      const chase = g.chase;
      if (chase && chase.team !== this.side) comingToUs = false;
      // our first ball (or one off our block) going over out wide: one of us chases it into their free
      // zone and plays it back outside the same antenna, while we have a touch left there to spare
      const chasing = !!chase && chase.team === this.side && this.touches <= 1 && (tDown > 0 || ball.vel.y < 0) && p.z * this.side < 0;
      const ourBlock = lt && lt.side === this.side && lt.kind === 'block';
      // what we are in the middle of, and where the ball comes down (the play the others move with)
      const firstUp = !!ourBall && this.touches === 1 && (lt.kind === 'pass' || lt.kind === 'dig' || lt.kind === 'free');
      this.situation = situationOf({
        live,
        kind: lt?.kind ?? null,
        ours: !!lt && lt.side === this.side,
        comingToUs: firstUp ? !this.overpass(g) : comingToUs,
        freeCall: this.freeCall,
        help: this.freeFor === lt && this.secondHelp,
      });
      this.focus = tDown > 0 ? p : null;
      // base defence moves along the net with the ball while it is on their side; once they set it
      // the read takes over from where the base then was; on our own ball there is none
      const sit = this.situation;
      if (sit === 'ourServe' || sit === 'ourAttack' || sit === 'theirFirstBall')
        this.shadeX = clamp(ball.pos.x * this.ai.sit.ballSide, -this.ai.sit.ballSideMax, this.ai.sit.ballSideMax);
      else if (sit !== 'theirSet' && sit !== 'theirHit' && sit !== 'theirFree') this.shadeX = 0;
      // (a seam read lasts through their set to the hit off it)
      if (!lt || lt.side === this.side || (lt.kind !== 'set' && lt.kind !== 'spike')) this.seamBy = null;
      // a ball that will land clearly out is let go (judged where it lands, not where it is played)
      const land = pred.land;
      const inBounds = Math.abs(land.x) < COURT.halfWidth + this.ai.outJudge && Math.abs(land.z) < COURT.halfLength + this.ai.outJudge;
      // the receiver sticks to one ball, unless the ball is no longer going where they were sent
      const strayed = comingToUs && tDown > 0 && Math.hypot(p.x - this.receiverAt.x, p.z - this.receiverAt.z) > 1.5;
      // (`mustPlay`: a ball off our own block is ours wherever it lands: out, it is their point)
      const receive = (serve: boolean, exclude: Athlete | null, mustPlay = false) => {
        // a ball off a block is the libero's whenever it gets there in time (coming in from the cover
        // to a ball someone else was sent to, it calls it and takes it); so is every ball of theirs
        // in defence (their attack, a tip, a free ball) an AI libero gets to (`AI.pick.liberoDig`).
        // In time is its platform there, `AI.digReach` from its feet, not its feet under the ball:
        // a defender digs what it gets its arms to (MatusGib, 2026-11-20: off a soft block "the
        // libero does not always take the ball even though they are in time", and you had to);
        // not on a ball down sooner than `AI.pick.mine` (a hard-driven one: no reaching past whoever
        // it comes at, so the libero takes it only when its feet get there in time, as on the
        // court it takes the seam). Serve receive goes by lanes. None of this is yours when you are
        // the libero: you are sent to a ball you get to first, as anyone is, and can go for any other
        // (when you dive is yours to choose, and a ball told yours that a team-mate beside it would play is forced on you)
        const offBlock = lt?.kind === 'block';
        const L = this.players.get('L');
        const aiLibero = !!L && !L.isUser;
        const defence = !serve && !offBlock && !!lt && lt.side !== this.side;
        const claim = aiLibero && (offBlock || defence);
        const margin = claim ? this.ai.pick.liberoDig : this.ai.pick.libero;
        // (a ball down too soon to call: the libero's feet must get there, its arms do not reach past anyone)
        const time = comingToUs && tDown > 0 ? tDown - now : 0;
        const reach = claim && time >= this.ai.pick.mine ? this.ai.digReach : 0;
        // (`deep`: a ball that slow that nobody else is under in time the libero digs low or dives
        // for: it has until the ball is `AI.dive.low` off the floor, and reaches `AI.pick.diveReach` m
        // further. Never in front of a team-mate under it)
        const under = reach > 0 && [...this.players.values()].some((a) => a !== L && a !== exclude && this.reachTime(a, p) <= tDown - now);
        const tLow = reach > 0 && !under ? pred.descendThrough(this.ai.dive.low, now) : -1;
        const deep = tLow > now;
        const budget = deep ? tLow - now : tDown - now;
        const claimReach = deep ? reach + this.ai.pick.diveReach : reach;
        const free = !serve && !!lt && lt.side !== this.side && FREE_KINDS.has(lt.kind);
        // between the user and an AI libero, any ball the libero gets to is the libero's: called
        // early, never taken off the user late
        // (a serve only in the seam: serve receive goes by lanes, and a serve in the user's lane is theirs)
        const seam = (u: Athlete) =>
          !serve || (!!L && this.reachTime(L, p, this.ai.pick.lane) <= this.reachTime(u, p, this.ai.pick.lane) + this.ai.pick.seam);
        const users = !!this.receiver?.isUser && !!L && !L.isUser && seam(this.receiver);
        const late = users && !!lt && now - lt.t > this.ai.pick.call;
        const takeOver =
          (claim || users) &&
          !late &&
          !!L &&
          this.receiver !== L &&
          comingToUs &&
          tDown > 0 &&
          this.liberoGets(p, budget, exclude, null, margin, claimReach);
        if (this.receiver && this.receiverFor === lt && !strayed && !takeOver) {
          setJob(this.receiver, 'receive');
        } else if (comingToUs && tDown > 0 && (inBounds || mustPlay)) {
          const was = this.receiverFor === lt ? this.receiver : null;
          let r = this.pickReceiver(p, serve, exclude, null, claim ? budget : undefined, margin, tDown - now, claimReach);
          if (r?.isUser && L && !L.isUser && seam(r) && this.liberoGets(p, budget, exclude, null, margin, claimReach)) r = L;
          // the libero calls it: a free ball, a ball it takes off whoever was sent, or one a team-mate gets to first.
          // A ball down sooner than `AI.pick.mine` is not called off an AI team-mate (no time to
          // shout), but one you were told was yours always is: never taken off you without a word
          if (
            r &&
            r === L &&
            !L.isUser &&
            (time >= this.ai.pick.mine || !!was?.isUser) &&
            this.liberoCall !== lt &&
            ((!!was && was !== L) || this.liberoCalls(p, serve, free, exclude))
          ) {
            this.liberoCall = lt;
            this.liberoCallT = now;
            // (who it takes it from: whoever was sent, or the first who would have got there; a hitter
            // gives way to its attack, `liberoRelease`)
            this.liberoFrom = was && was !== L ? was : this.liberoTakesFrom(p, serve, exclude, true);
          }
          this.receiver = r;
          this.receiverFor = lt;
          this.receiverAt = { x: p.x, z: p.z };
          if (r) setJob(r, 'receive');
        }
        // a ball the one sent may not get to: the next closest runs with them (two go, one plays it), to
        // where a dive would pop it up
        const r = this.receiver;
        if (!serve && r && this.receiverFor === lt && comingToUs && tDown > 0 && this.reachTime(r, p) > tDown - now - this.ai.scramble) {
          const two = this.pickReceiver(p, false, r, exclude);
          if (two && two !== this.secondBy) setJob(two, 'base', this.popSpot(p), true);
        }
      };
      if (chasing) {
        form = 'defense';
        if (this.chaseFor !== lt) {
          this.chaseFor = lt;
          // (whoever gets there first, by their way there; not the one who just played it, a block apart;
          // the user only for a ball they get to in time, and then it is their ball: "Your ball!")
          const down = tDown > 0 ? tDown - now : undefined;
          this.chaser = this.pickReceiver(p, false, lt?.kind === 'block' ? null : (lt?.athlete ?? null), null, undefined, undefined, down);
          this.receiver = this.chaser;
          this.receiverFor = lt;
        }
        setJob(this.chaser ?? undefined, 'free');
      } else if (theirBall || (lt?.kind === 'block' && lt.side !== this.side)) {
        // the other team touched it last: defend, receive if it is coming
        form = lt?.kind === 'serve' ? 'receive' : 'defense';
        // a free ball over (not an attack, not a serve, not a block): an easy first ball
        const free = lt && FREE_KINDS.has(lt.kind);
        // (never the setter's: it is the one ball a team has time to pass well, and the setter sets it;
        // unless nobody else gets there in time: then the setter digs it and someone else sets)
        const S = this.players.get('S') ?? null;
        const othersGet =
          !!free && comingToUs && tDown > 0 && [...this.players.values()].some((a) => a !== S && this.reachTime(a, p) <= tDown - now);
        receive(lt?.kind === 'serve', othersGet ? S : null);
        if (lt?.kind === 'serve') this.serveTransition(lt, setJob);
        if (lt?.kind === 'serve' && this.splitFor !== lt) this.serveSplit(lt);
        if (free && comingToUs && tDown > 0) this.earlyTransition(lt, tDown, p, setJob);
        // their second ball nobody of theirs can attack: their third can only be a free ball, and
        // we get ready for it (#133)
        else if (free && this.theirTouches === 2 && !onOurSide) this.freeBallDefence(lt, setJob);
        // a free ball coming (or called): our setter may call a play on it
        if (free && ((comingToUs && tDown > 0) || this.freeCall)) this.freePlay();
        // the setter releases to the net once it reads that the ball coming over isn't its own to play
        if (lt && lt.kind !== 'serve') this.setterRelease(lt, jobs, setJob);
        // a hitter the libero called off gives way, to its attack
        if (lt && comingToUs && tDown > 0) this.liberoRelease(lt, p, tDown, setJob);
        // blockers read their set (one we have called a free ball, we don't)
        if (lt?.kind === 'set' && !onOurSide && !this.freeCall) {
          for (const a of this.frontRow()) setJob(a, 'block', this.formSpot('defense', this.slotOf(a)));
          if (this.splitFor !== lt) this.splitStep(lt);
          this.readDefence(lt, setJob);
        } else if ((lt?.kind === 'pass' || lt?.kind === 'dig') && !onOurSide && !comingToUs && !this.freeCall) {
          // their first ball: our middle is already at work (lines up on their middle, guesses)
          const mb = this.players.get('MB');
          if (mb && !jobs.has(mb)) setJob(mb, 'block', this.formSpot('defense', 'MB'));
          // their setter calls HIGH: our wings bunch in for the high ball (`AI.wing.bunch`, the triple block).
          // (`read.call` is their setter's call, and it stands for the "HIGH!" shouted across the net,
          // which a blocker hears, off a pass it has seen: not a look into the other team's mind.)
          // The wings are our front-row pin blockers (`pinBlockers`): with the setter in the front row
          // the right one is the setter, and the opposite stays at right back to dig (#183)
          if (
            this.ai.wing.triple > 0 &&
            this.opponents?.read?.touch === lt &&
            (this.opponents.read.call === 'out' || this.opponents.read.call === 'help')
          )
            for (const slot of this.pinBlockers()) {
              const w = this.players.get(slot);
              const home = this.formSpot('defense', slot);
              const spot = { x: Math.sign(home.x) * Math.min(Math.abs(home.x), this.ai.wing.bunch), z: home.z };
              // (one still on the far side of our middle at the net, changing sides after our first
              // ball, runs round behind the middle as anyone does, and blocks once it is on its own
              // side: as a blocker at the net it kept its line into the middle and stood at its
              // shoulder until their set, a match at Pro, #183)
              const mb = this.players.get('MB');
              const across = !!w && !!mb && Math.abs(mb.pos.z) < this.ai.giveWay.net && (mb.pos.x - w.pos.x) * (spot.x - mb.pos.x) > 0;
              if (w && !jobs.has(w)) setJob(w, across ? 'base' : 'block', spot, across);
            }
        }
      } else if (lt?.kind === 'serve') {
        // our own serve on its way over: not one of our touches, and nobody plays it. The team
        // settles into base defence (front row at the net to block) as the server walks in
        form = 'defense';
      } else if (ourBlock) {
        // our block touched it and it is dropping back on our side: a block is not a touch,
        // so somebody (preferably not the blocker) picks it up and we run our offence
        form = 'defense';
        receive(false, lt?.athlete ?? null, true);
        // a soft block: if it comes down slowly to a passer who will get there, run the offence early
        if (lt && comingToUs && tDown > 0 && ball.speed() < this.ai.transition.softSpeed) this.earlyTransition(lt, tDown, p, setJob);
        if (lt) this.setterRelease(lt, jobs, setJob);
      } else if (ourBall && (lt.kind === 'spike' || lt.kind === 'tip')) {
        // our attack: the cover holds until it is over the net, then everyone goes back to base defence
        form = 'defense';
        if (onOurSide && this.coverFor) for (const c of this.coverSpots) if (c.a !== lt.athlete) setJob(c.a, 'cover', c.spot);
      } else if (ourBall) {
        form = 'offense';
        for (const b of this.brains.values()) b.readSpot = null;
        if (this.touches === 1 && this.overpass(g)) {
          // our first ball is going over: the setter reads it and stays (no set, no call), and the
          // front row gets ready at the net for their play on it
          form = 'defense';
          for (const a of this.frontRow()) setJob(a, 'block', this.formSpot('defense', this.slotOf(a)));
        } else if (this.touches === 1) {
          // second ball: the setter sets it. A setter who played the first ball, or can't get to
          // this one (and calls HELP), leaves it to the libero, who sets a high ball to a pin when it
          // can get there: a real libero takes every second ball it can. If the libero can't either,
          // whoever is closest and gets under it in time does. A backup's set is as good as the ball
          // lets it be (`AI.backupSet`): out of system a team nearly always still gets a high ball
          // to a pin, just a rougher one. Only a ball nobody gets under in time (or one barely
          // reached) is bumped up high to the 3 m line (the mode's pass target), so the third ball
          // can go over as a free ball from there, not from under the net; one they may only dive
          // for, a team-mate runs with them.
          const S = this.players.get('S');
          const L = this.players.get('L');
          const sDug = !!S && lt?.athlete === S;
          // a setter who played the first ball stays out of the second and goes back to defend
          if (sDug) setJob(S, 'base', this.formSpot('defense', 'S'));
          // (who calls the pass: the setter, or the libero backing up a setter who dug it)
          const caller = sDug ? L : S;
          // the user is to set it: at the read, a ball they can't get their hands to that a team-mate
          // gets to on foot is called HELP for them. Judged once. The reach test is an AI setter's
          // (`spareFor`), but run later: an AI setter is judged as the pass leaves, from where it
          // stands, the user AI.setterRead after it, from where they are by then (maybe already
          // running, and given the same start again). The two roughly cancel; they are not the same
          if (caller?.isUser && this.autoHelp && lt && this.autoHelpRead !== lt && now - lt.t >= this.ai.setterRead) {
            this.autoHelpRead = lt;
            if (comingToUs && tDown > 0 && this.spareFor(caller, tDown, p) < 0 && this.takenOnFoot(p, tDown - now, caller, lt.athlete))
              this.userHelpFor = lt;
          }
          // the user called HELP on this ball: it is decided as for an AI setter who can't get there
          const helped = !!caller?.isUser && this.userHelpFor === lt;
          this.secondBy = caller ?? null;
          if (caller && (!caller.isUser || helped)) {
            // decided once per ball, so two players never leave it to each other
            if (this.freeFor !== lt) {
              this.freeFor = lt;
              this.freeAthlete = null;
              this.secondSetter = caller;
              this.secondHelp = false;
              this.secondDead = false;
              for (const b of this.brains.values()) b.setter.sloppy = 0;
              if (comingToUs && tDown > 0) {
                const spare = (a: Athlete | undefined) => (a && a !== lt?.athlete ? this.spareFor(a, tDown, p) : -1);
                if (helped || spare(caller) < 0) {
                  this.secondHelp = true;
                  // a ball nobody gets to (a shank into the stands) is their point: nothing to call
                  this.secondDead = !this.anyoneGets(p, tDown - now, lt?.athlete ?? null);
                  this.secondSetter = !sDug && L && L !== caller && spare(L) >= 0 ? L : null;
                  if (!this.secondSetter) {
                    // nobody whose job it is: the closest plays it, and sets it if they get under it in
                    // time (the user plays their own ball; a hitter already on its approach keeps running)
                    const r = this.pickReceiver(p, false, lt?.athlete ?? null, helped ? caller : null, tDown - now, undefined, tDown - now);
                    const hb = r ? this.brains.get(r)?.hitter : null;
                    const running = !!hb && hb.phase !== 'ready' && hb.phase !== 'recover';
                    if (r && !r.isUser && !running && spare(r) >= 0) this.secondSetter = r;
                    else this.freeAthlete = r;
                  }
                }
                // a backup's set: as good as the ball lets it be; one barely reached is just bumped up
                const back = this.secondSetter;
                if (back && back !== S && !back.isUser) {
                  const d = this.backupDifficulty(back, spare(back), this.qp);
                  const B = this.ai.backupSet;
                  if (d + (g.rng.next() - 0.5) * B.noSetJitter > B.noSet) {
                    this.secondSetter = null;
                    this.secondHelp = true;
                    this.freeAthlete = back;
                  } else this.brains.get(back)!.setter.sloppy = d;
                }
              }
            }
            const setter = this.secondSetter;
            this.secondBy = setter;
            const r = this.freeAthlete;
            if (setter) setJob(setter, 'set');
            else if (r) {
              setJob(r, 'free');
              // one they may only dive for: the next closest runs with them, to play what the dive pops
              // up, but not through our pipe hitter's run: one whose way there crosses it leaves it to
              // the next (`acrossPipe`)
              if (comingToUs && tDown > 0 && this.reachTime(r, p) > tDown - now - this.ai.scramble) {
                const pop = this.popSpot(p);
                const two = this.pickReceiver(p, false, r, lt?.athlete ?? null, undefined, undefined, undefined, 0, (a) =>
                  this.acrossPipe(a, pop, r),
                );
                if (two) setJob(two, 'base', pop, true);
              }
            }
            // (a good pass is not "coming to us" by the floor test: left alone it would drop at the net)
            if (lt && !this.secondDead) this.readPass(g, caller, lt, this.secondHelp);
          }
        } else if (this.touches >= 2) {
          // third ball: the set hitter attacks; if nobody can, someone bumps it over
          const h = this.setFor;
          const hb = h ? this.brains.get(h) : null;
          // a set our hitter never went for (still up from a block, caught at the net): keep it in play
          const stranded =
            lt?.kind === 'set' && hb?.hitter && hb.hitter.phase === 'ready' && !hb.hitter.plan && comingToUs && tDown - now < 0.9;
          // a hitter who won't swing at this high ball out of system sets it back over themself, and
          // goes for it now (`AI.outOfSystemFree`): the ball is theirs until it is down, nobody else is sent late
          const setOver = !!h && !!hb && lt?.kind === 'set' && hb.hitter?.setOver === lt && comingToUs;
          if (this.touches >= 3) {
            // out of touches: nobody plays it (a fourth touch is a fault either way). Our third ball
            // is on its way over: once it is read the team gets into defence for what comes back,
            // the front row to the net (MatusGib, 2026-12-03: they stood at their approach starts)
            if (lt && now - lt.t >= this.ai.transition.read) {
              form = 'defense';
              for (const a of this.frontRow()) setJob(a, 'block', this.formSpot('defense', this.slotOf(a)));
            }
          } else if (lt?.kind !== 'set' || (h && !h.isUser && hb && !hb.hitter) || stranded || setOver) {
            if (this.freeFor !== lt) {
              this.freeFor = lt;
              if (setOver) hb!.setOverFor = lt;
              this.freeAthlete = setOver
                ? h
                : comingToUs && tDown > 0
                  ? this.pickReceiver(p, false, lt?.athlete ?? null, null, undefined, undefined, tDown - now)
                  : null;
            }
            const r = this.freeAthlete;
            if (r && lt?.athlete !== r) setJob(r, 'free');
          }
          // our set to a hitter: the others cover them
          if (lt?.kind === 'set' && this.setFor && !stranded && !setOver) this.cover(lt, this.setFor, jobs, setJob);
        }
      }
      // the front row transitions after every block: a ball that stays on our side (their attack by
      // or off the block, a tip) sends each front-row player who is back on the floor and has read
      // the hit off the net to their approach start (the one playing it plays it); a ball our block
      // sends back over keeps them at the net to block again
      const theirHit = lt && lt.side !== this.side && (lt.kind === 'spike' || lt.kind === 'tip' || lt.kind === 'block');
      if (lt && (theirHit || ourBlock) && (comingToUs || onOurSide)) {
        for (const slot of ['OH1', 'MB', 'OPP'] as const) {
          const a = this.players.get(slot);
          const b = a ? this.brains.get(a) : null;
          if (!a || !b || a.isUser || jobs.has(a) || a.airborne) continue;
          b.hitRead.look(lt, lt.t, g.rng, this.lateRead(lt));
          if (b.hitRead.seen(now)) setJob(a, 'attack', this.formSpot('offense', slot));
        }
      }
    }
    // (our own set is read a moment after it, `AI.cover.read`: until then nobody leaves the spot they are on, for a base
    // spot they would be called off again to cover the hitter)
    const setSeen = !(live && lt?.kind === 'set' && lt.side === this.side && now - lt.t < this.ai.cover.read);
    if (form !== 'offense') this.pipeFar = null;
    // assign everyone else to the formation (hitters get 'attack' in offense)
    const attackFlying = live && lt && lt.side !== this.side && (lt.kind === 'spike' || lt.kind === 'tip');
    for (const [slot, a] of this.players) {
      if (a.isUser || jobs.has(a)) continue;
      const held = attackFlying ? this.brains.get(a)?.readSpot : null;
      const b = this.brains.get(a);
      const spot = held ?? (!setSeen && b?.job === 'base' ? b.spot : this.anchor(form, slot, a));
      if (form === 'offense' && (slot === 'OH1' || slot === 'MB' || slot === 'OPP' || slot === 'OH2')) setJob(a, 'attack', spot);
      else setJob(a, 'base', form === 'offense' && slot === 'L' ? this.clearOfPipe(a, spot) : spot);
    }
    // serving
    for (const [a, j] of jobs) {
      const b = this.brains.get(a)!;
      if (b.job === 'serve' && b.server.phase !== 'done' && b.server.phase !== 'idle') continue;
      // (still with the serve: they know where to go next, and set off once the ball has gone)
      b.job = b.job === 'serve' && b.server.hitting(now) ? 'serve' : j.job;
      b.spot = j.spot;
      b.run = j.run;
      b.due = j.due;
    }
  }

  /**
   * The defence reads their set: each defender, a reaction time after the set, works out from its own
   * read of where the hitter will meet it (rough off the hands, clear as it comes down) which kind of
   * attack it is and where perimeter defence puts it (src/ai/defence.ts). Until then it holds base.
   */
  private readDefence(set: Touch, setJob: SetJob): void {
    const g = this.g;
    const now = g.simTime;
    if (this.attackFor !== set) {
      // where their hitter meets it: around 3.2 m on the way down, a quick at the top of its arc
      const pred = g.ball.ensurePrediction(g.env);
      let tc = pred.descendThrough(this.ai.blocking.attackY, now);
      if (tc < 0) tc = pred.apex().t;
      pred.posAt(tc, this.ap);
      this.attackFor = set;
      this.attack = { x: this.ap.x, z: this.ap.z, t: tc };
    }
    const atk = this.attack;
    const s = this.side;
    // our pin blocker lines up shaded to the side their hitter hits: the defence plays around that block
    const h = this.theirSetFor();
    const shade = pinShade(this.ai, this.scout.crossOf(h));
    const far = this.tripleFor(set);
    for (const slot of ['S', 'L', 'OH2', 'OH1', 'OPP'] as const) {
      const a = this.players.get(slot);
      const b = a ? this.brains.get(a) : null;
      if (!a || !b || a.isUser) continue;
      // the far wing joining our triple block stays at the net: it is not the off-blocker this time
      if (a === far) continue;
      b.setRead.look(set, set.t, g.rng);
      if (!b.setRead.seen(now)) continue;
      const x = b.setRead.x(atk.x, now, atk.t) * s;
      const off = Math.abs(atk.z);
      const seat = this.seatOf(slot) as typeof slot;
      const spot = readSpots(this.ai, { x, off, kind: attackKind(this.ai, x, off), shade })[seat];
      const back = BACK_ROW.has(seat);
      if (spot) {
        b.readSpot = back ? { x: spot.x * s, z: spot.z * s } : this.offSpot(a, spot.x * s, spot.z * s, atk.t);
        setJob(a, 'base', b.readSpot, false, atk.t);
      } else if (back) b.readSpot = this.anchor('defense', slot, a);
    }
    this.readBlockSeam(set, setJob);
  }
  private attackFor: unknown = null;
  private attack = { x: 0, z: 0, t: 0 };

  /**
   * Our triple block on their set (`AI.wing.triple`), decided once as it is read: their high ball to a
   * pin, and our far wing (the one on the other half of the net) closes in beside our middle if it
   * can get there in time. The far wing when we do (you, if you are that wing: whether you come is
   * yours), else null.
   */
  private tripleFor(set: Touch): Athlete | null {
    if (this.tripleRef === set) return this.tripleWing;
    this.tripleRef = set;
    this.tripleWing = null;
    const W = this.ai.wing;
    const atk = this.attack;
    const now = this.g.simTime;
    if (W.triple <= 0 || Math.abs(atk.x) <= this.ai.defence.pinX || atk.t - set.t < W.high) return null;
    if (Math.abs(atk.z) > this.ai.defence.backOff) return null;
    if (W.triple < 1 && this.routeRng.next() >= W.triple) return null;
    const r = Math.sign(atk.x);
    const slot = this.pinBlockers().find((s) => Math.sign(this.formSpot('defense', s).x) !== r);
    const wing = slot ? this.players.get(slot) : undefined;
    if (!wing) return null;
    // beside our middle, which closes on our pin blocker lined up at the pin
    const pin = r * Math.min(Math.abs(atk.x), W.outMax);
    this.triplePin = pin;
    const x = pin - r * 2 * this.ai.middle.closeGap;
    const b = wing.isUser ? null : this.brains.get(wing)?.blocker;
    if (!wing.isUser && !(b instanceof BlockerBrain && b.canClose(now, x, atk.t))) return null;
    this.tripleWing = wing;
    return wing;
  }
  private tripleRef: unknown = null;
  private tripleWing: Athlete | null = null;
  /** where our pin blocker lines up for the triple block's ball (x, m) */
  private triplePin = 0;

  /**
   * Where along the net `a` closes to as our far wing on our triple block of their set now in the
   * air (null: it is not): the third place in the block counted from our pin blocker, `closeGap`
   * inside our middle's (MatusGib, 2026-12-17: "the block should close to the pin, not the middle
   * blocker"). From the pin blocker itself when it is at the net on that side, as our middle closes
   * on it, else from where it lines up at the pin.
   */
  tripleSpot(a: Athlete): number | null {
    return this.tripleWing === a ? this.triplePlace(2) : null;
  }

  /**
   * The `n`th place in our triple block of their set now in the air, counted in from our pin blocker
   * (0 the pin blocker, 1 the middle, 2 the far wing), or null: no triple block on it. From where an
   * AI pin blocker is going, so the two closing on it run there and do not brake for where it is now
   * (MatusGib, 2026-12-19: "the pin blocker opposite to the side which is being set is late a lot").
   */
  triplePlace(n: number): number | null {
    if (this.tripleRef !== this.g.ball.lastTouch || !this.tripleWing) return null;
    const pin = this.triplePin;
    const r = Math.sign(pin);
    const wing = this.frontRow().find(
      (w) => w !== this.tripleWing && w.role !== 'MB' && Math.sign(w.pos.x) === r && Math.abs(w.pos.z) < this.ai.blocking.wingNear,
    );
    const b = wing && !wing.isUser && wing.state === 'ground' ? this.brains.get(wing)?.blocker : null;
    const at = b instanceof BlockerBrain ? (b.goingTo ?? pin) : (wing?.pos.x ?? pin);
    return at - r * n * this.ai.middle.closeGap;
  }

  /**
   * The off-blocker's spot: on the 3 m line (`AI.defence.offOff`), `offIn` in from its sideline when
   * it gets there by its split step on their hit, else nearer its own sideline, as near it as puts
   * it on the line in time. A late off-blocker drops straight back off the net to the line rather
   * than heading for the middle and being caught short of it (MatusGib, 2026-12-06: "should be on
   * the 3m line ... he can definitely make it in time"; coaches: the off-blocker drops straight back
   * to the 10-foot line). Its run: from the speed it has, up to a running side step facing the ball
   * (`approachSpeed` × `PLAYER.sideScale`), then the slide to a stop under the split step. (Measured before: off a set flying 1 s or more it reached
   * the line, a median 3.1 m off the net; off one flying 0.8-0.97 s it was caught 1.3-2.6 m off it.)
   */
  private offSpot(a: Athlete, x: number, z: number, hit: number): Spot {
    const t = hit - this.g.simTime - this.ai.splitStep.air;
    const acc = a.stats.accel;
    const v = a.stats.approachSpeed * PLAYER.sideScale;
    const v0 = Math.min(a.speed, v);
    const up = (v - v0) / acc;
    // (then the feet stop for the hop, and it slides on to a stop as it lands)
    const run = t <= 0 ? 0 : t < up ? v0 * t + 0.5 * acc * t * t : v * t - (v - v0) ** 2 / (2 * acc);
    const end = t <= 0 ? v0 : Math.min(v, v0 + acc * t);
    const reach = run + end ** 2 / (2 * PLAYER.decel);
    const dx = x - a.pos.x;
    const dz = z - a.pos.z;
    if (Math.hypot(dx, dz) <= reach || dx === 0) return { x, z };
    const u = Math.min(1, Math.sqrt(Math.max(0, reach * reach - dz * dz)) / Math.abs(dx));
    return { x: a.pos.x + u * dx, z };
  }

  /** when their hitter meets the set we are reading (null: no set of theirs read yet) */
  hitAt(): number | null {
    return this.attackFor !== null && this.attackFor === this.g.ball.lastTouch ? this.attack.t : null;
  }
  private ap: V3 = { x: 0, y: 0, z: 0 };

  /**
   * An easy first ball (their free ball, our soft block) that our passer will get to with time to
   * spare: a moment after the touch the setter releases to the net and the front row leaves it to
   * approach, before the pass is even made. There is time: the front row goes at the pace that has
   * it there as the pass is played (`tDown`), and runs only if it would not be (#133); the setter
   * goes flat out, to be at the target before the pass (MatusGib, 2026-12-03: "the setter upon
   * realising a ball is not his should always run to where he is supposed to set from").
   */
  private earlyTransition(t: Touch, tDown: number, p: V3, setJob: SetJob): void {
    const g = this.g;
    const now = g.simTime;
    const r = this.receiver;
    // their overpass is a free ball once it is read, however hard our passer has to run for it: the
    // receiver is chosen, and whoever is not playing it gets off the net to attack the second ball
    // (MatusGib, 2026-12-03: the front row stood at the net until it crossed)
    const first = t.kind === 'pass' || t.kind === 'dig';
    const theirOver = t.side !== this.side && first && !!this.opponents?.overpass(g);
    // (a free ball we called before it was sent: the team is already on its way, and stays on it;
    // so does a team that has started: nobody turns back to the net half way)
    if (!this.freeCall && this.earlyFor !== t) {
      if (!r || now - t.t < this.ai.transition.read) return;
      if (!theirOver && this.reachTime(r, p) + this.ai.transition.spare > tDown - now) return;
    }
    this.earlyFor = t;
    const S = this.players.get('S');
    if (S && S !== r) setJob(S, 'base', this.formSpot('offense', 'S'), true);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) {
      const a = this.players.get(slot);
      if (a && a !== r) setJob(a, 'attack', this.formSpot('offense', slot), false, tDown);
    }
    if (this.freeCall) this.freeBack(setJob, r, tDown);
  }

  private earlyFor: unknown = null;

  /** free-ball defence, back row: the libero and the back-row outside split the court (`FREE_BACK`), there by `due` */
  private freeBack(setJob: SetJob, except: Athlete | null = null, due = 0): void {
    for (const slot of ['L', 'OH2'] as const) {
      const a = this.players.get(slot);
      const f = FREE_BACK[slot];
      if (a && a !== except) setJob(a, 'base', { x: f.x * this.side, z: f.z * this.side }, false, due);
    }
  }

  /**
   * Their serve: once it has been read (`AI.sit.serveRead` s after the contact) the players it is
   * not going to get going before the pass is made: the setter to the target, the front row to
   * their approach starts. (The passers beside the receiver back it up: see `anchor`.)
   */
  private serveTransition(t: Touch, setJob: SetJob): void {
    const r = this.receiver;
    if (!r || this.g.simTime - t.t < this.ai.sit.serveRead) {
      // (those who left on the toss keep going: the hit does not send them back to their places)
      if (this.early) this.leaveEarly(setJob);
      return;
    }
    this.serveSeen = true;
    const S = this.players.get('S');
    if (S && S !== r) setJob(S, 'base', this.setterWay(S), true);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) {
      const a = this.players.get(slot);
      if (a && a !== r) setJob(a, 'attack', this.formSpot('offense', slot));
    }
  }

  /**
   * Where our setter runs as it leaves its place for their serve: to the net, and from right back
   * behind a passer (the setter at 1, the outside at 2 in front of it) first up the side line, past
   * the outside of them, then in. Cutting inside takes it between two passers, across their eyes and
   * into the ball (MatusGib, 2027-01-01: "the setter should go around the outside").
   */
  private setterWay(S: Athlete): Spot {
    const m = this.setterPasses(S);
    if (!m) return this.formSpot('offense', 'S');
    const R = this.ai.round;
    const s = this.side;
    return { x: m.pos.x + Math.sign(this.lineUp!.receive.S.x) * R.beside * s, z: m.pos.z - R.ahead * s };
  }

  /** the passer our setter starts behind for their serve and has still to go by, if there is one (`setterWay`) */
  private setterPasses(S: Athlete): Athlete | null {
    const l = this.lineUp;
    if (!l || this.serving) return null;
    const from = l.receive.S;
    for (const p of PASSERS) {
      const at = l.receive[p];
      const m = this.players.get(p);
      if (m && at.z < from.z && Math.abs(at.x - from.x) <= this.ai.round.wide && S.pos.z * this.side > m.pos.z * this.side) return m;
    }
    return null;
  }

  /**
   * Hitters on their way round the back of the passers this rally (`wayRound`): the passers it goes
   * behind with their places for this serve and its own (the team's own frame), which way, the
   * corner it is on (past the last: it is round), where to, and whether the first ball is over.
   */
  private rounding = new Map<Athlete, Round>();

  /**
   * A match, their serve: a hitter whose run starts across the court from its place in the line-up
   * goes there round the back of the passers, not straight across. That is the back-row opposite
   * at left back with the D on the right (the setter at 2), behind the passers it ran between.
   * Returns the next corner of the way (`AI.round`): beside the first passer, behind each one,
   * beside the last; null with no way round to go, or once it is round. It sets off on their serve
   * only (the toss under the trial rule, else the read of the serve), never once our first ball is
   * over (`firstOver`): later in the rally everyone is where the play left them.
   *
   * (It was built for the opposite with the setter at 1, stacked on the left with its run on the
   * right, as the issue #186 play-test asked. The owner turned that down: the opposite hits that
   * ball from the left, and nobody crosses (`MATCH.receive`, `pinsSwapped`).)
   */
  wayRound(slot: Slot, a: Athlete, to: Spot): Spot | null {
    const R = this.ai.round;
    const s = this.side;
    let w = this.rounding.get(a);
    if (!w) {
      const lt = this.g.ball.lastTouch;
      const theirServe = this.early || (lt?.kind === 'serve' && lt.side !== s);
      const l = this.lineUp;
      // (`early` stays up through the rally: a way round set off in a later ball would go round where the passers stood for the serve)
      if (!l || this.serving || !theirServe || this.firstOver) return null;
      // across the court: its place on one side of the middle, its run on the other, both out wide
      const from = l.receive[slot].x;
      const tx = to.x * s;
      if (from * tx >= 0 || Math.abs(from) < R.wide || Math.abs(tx) < R.wide) return null;
      const dir = tx > from ? 1 : -1;
      const passers: { a: Athlete; at: Spot }[] = [];
      for (const p of PASSERS) {
        const m = this.players.get(p);
        const at = l.receive[p];
        if (m && m !== a && (at.x - from) * dir > 0 && (tx - at.x) * dir > 0) passers.push({ a: m, at });
      }
      passers.sort((p, q) => (p.at.x - q.at.x) * dir);
      this.rounding.set(a, (w = { passers, from, dir, i: 0, to, over: false }));
    }
    if (w.over) return null;
    w.to = to;
    return this.corners(a, w)[0] ?? null;
  }

  /**
   * The passer a hitter on its way round comes by first stays where it is until that hitter is
   * behind it, when the serve is not its own to pass and it would leave for its own run: by the
   * book both leave as the serve is hit, and the two met at 0.4 m, through each other (measured
   * with the opposite going round with the setter at 1, since turned down: `wayRound`). Where it
   * waits, or null: nobody to let by. So does the passer our setter goes up the outside of
   * (`setterWay`): off to its pin at once, it stepped out into the setter's way.
   */
  letsRound(a: Athlete): Spot | null {
    const S = this.players.get('S');
    if (S && this.g.ball.lastTouch?.kind === 'serve' && this.brains.get(S)?.job === 'base' && this.setterPasses(S) === a)
      return { x: a.pos.x, z: a.pos.z };
    for (const w of this.rounding.values()) if (!w.over && w.i <= 1 && w.passers[0]?.a === a) return { x: a.pos.x, z: a.pos.z };
    return null;
  }

  /**
   * The corners of `a`'s way round still to turn (`wayRound`), the next one first; the ones it has
   * turned are behind it for good. A passer's corner is behind its place for this serve (one who
   * has left it, forward to a short serve or across to pass, draws nobody after it), behind where
   * it is now if that is further back (the step back for a jump serve), and behind the pass: their
   * serve coming down deeper than the passers stand takes one of them back there.
   */
  private corners(a: Athlete, w: Round): Spot[] {
    const R = this.ai.round;
    const s = this.side;
    const n = w.passers.length;
    const out: Spot[] = [];
    const lt = this.g.ball.lastTouch;
    const deep = lt?.kind === 'serve' && lt.side !== s && this.focus ? this.focus.z * s : 0;
    // (everything in the team's own frame: `x` to its right, `z` from the net)
    const ax = a.pos.x * s;
    const az = a.pos.z * s;
    const dir = w.dir;
    for (let i = w.i; i < n + 2; i++) {
      const first = i === 0;
      const last = i === n + 1;
      const p = w.passers[first ? 0 : last ? n - 1 : i - 1];
      const z = p ? Math.max(p.at.z, p.a.pos.z * s) : 0;
      // beside the first on the way in and the last on the way out, only when it comes from, or goes to, in front of them
      const skip = !p || (first && az >= z) || (last && w.to.z * s >= z);
      const c = skip
        ? null
        : first
          ? // (straight back from a place further out than that: it does not cut in across the passer's own way out to hit)
            { x: p.at.x - dir * Math.max(R.beside, (p.at.x - w.from) * dir), z }
          : last
            ? // (no further across than where it is going)
              { x: p.at.x + dir * Math.min(R.beside, (w.to.x * s - p.at.x) * dir), z }
            : // (a passer gone back to the end line for a deep serve leaves no room behind it in the court: in front of that one)
              { x: p.at.x, z: Math.max(z, deep) + (Math.max(z, deep) + R.behind > COURT.halfLength ? -R.behind : R.behind) };
      // (a corner is turned a stride short of it: the way round is a curve, not a square. The first is
      // straight back from its place, so it is turned by depth, not by how far across it is; and the
      // last one is behind a hitter who is already nearer the net than it: off on a fast set's run)
      const near = !!c && Math.hypot(ax - c.x, az - c.z) < R.reach;
      const turned = !c || near || (first ? az >= c.z : (ax - c.x) * dir >= 0) || (last && az <= c.z);
      if (turned && out.length === 0) w.i = i + 1;
      else if (c) out.push({ x: c.x * s, z: c.z * s });
    }
    return out;
  }

  /**
   * How far (m) `a`, sent round the passers on this serve, still has to go to where its run starts
   * (0: nobody sent it round, or the ball has been over the net since). The setter sets it only
   * with `AI.round.set` or less to go: `pickSet`.
   */
  private roundLeft(a: Athlete): number {
    const w = this.rounding.get(a);
    if (!w || w.over) return 0;
    // (already running in for a ball: it is where it means to be)
    const h = this.brains.get(a)?.hitter;
    if (h && h.phase !== 'ready') return 0;
    const cs = this.corners(a, w);
    let d = 0;
    let at: Spot = { x: a.pos.x, z: a.pos.z };
    for (const c of [...cs, w.to]) {
      d += Math.hypot(c.x - at.x, c.z - at.z);
      at = c;
    }
    return d;
  }

  /** a match under the trial rule, their toss in the air: our order is over (`LineUp.free`) */
  private get freed(): boolean {
    return !!this.lineUp?.free && !this.serving && this.tossUp && this.g.ball.lastTouch?.side !== this.side;
  }

  /** we have seen their toss and may go (`freed`, a reaction time on); kept until the rally is over */
  private early = false;

  /**
   * The trial rule's freedom, as teams use it: on their toss the setter leaves for the net, where
   * it is a second sooner than a setter who waits for the hit, and the middle and the opposite
   * leave for where their runs start (from a stack on the left the opposite has the width of the
   * court to cross). The three who pass stay where they pass from. The same players as the read
   * of the serve sends (`serveTransition`), but for the passing outside.
   */
  private leaveEarly(setJob: SetJob): void {
    const r = this.receiver;
    const S = this.players.get('S');
    if (S && S !== r) setJob(S, 'base', this.setterWay(S), true);
    for (const slot of ['MB', 'OPP'] as const) {
      const a = this.players.get(slot);
      if (a && a !== r) setJob(a, 'attack', this.formSpot('offense', slot));
    }
  }

  /**
   * A match, until the serve is hit: an AI player stays on its own side of the user, nearer the net
   * or further from it as the line-up has the two, when the user has stopped a step off their
   * place. So a passer who steps back for a jump serve never ends up behind a user who did not, and
   * a setter waiting behind a user who did step back steps back with them. Not further than `give`
   * from its own place: it followed the user anywhere while nothing was called, a setter who had
   * gone to the net early taking the passer in front of them along. `z` and the result are metres
   * from the net. Only while we receive: the serving team has no order to keep (`anchor`). And
   * under the trial rule only until their server tosses (`freed`).
   */
  private inOrderWithUser(form: 'receive' | 'defense' | 'offense', slot: Slot, z: number): number {
    const u = this.user;
    const us = this.userSlot;
    const l = this.lineUp;
    if (!u || !us || !l || us === slot) return z;
    const mine = this.startSpot(form, slot).z * this.side;
    const theirs = this.startSpot(form, us).z * this.side;
    const at = u.pos.z * this.side;
    // (no further than `give` from its own place: past that the user has left theirs, and the fault is theirs, `Match.userOrder`)
    if (mine < theirs) return Math.min(z, Math.max(at - l.keep, mine - l.give));
    return mine > theirs ? Math.max(z, Math.min(at + l.keep, mine + l.give)) : z;
  }

  /** the setter has called our first ball out of system (HIGH!, or HELP): the set will be a high ball */
  outOfSystem(g: AiHost): boolean {
    const r = this.read;
    return !!r && r.touch === g.ball.lastTouch && (r.call === 'out' || r.call === 'help');
  }

  /**
   * Where a player with no job of their own stands: their formation spot, moved with the play
   * (`AI.sit`), so nobody waits on a fixed mark while the ball is somewhere else.
   * - base defence, ball on their side: the back row shifts along the net with the ball, and a pin
   *   blocker fronts its hitter once they have the ball;
   * - their serve, read off the toss: the passers step back for a jump serve, up for a float;
   * - their serve, read: the passers beside the receiver step towards it to back it up (not at a
   *   ball that is the user's);
   * - our first ball: the back row follows the pass;
   * - a scramble: everyone closes on where the ball comes down, without crowding whoever plays it.
   * Each player is also a little off the book spot, their own habit for the rally.
   */
  anchor(form: 'receive' | 'defense' | 'offense', slot: Slot, a: Athlete): Spot {
    const base = this.live ? this.formSpot(form, slot) : this.startSpot(form, slot);
    // a match's server waits for the whistle behind the end line (`lineUp.server`): the one spot that
    // is not in our own court, and nothing of the play moves it
    if (!this.live && this.lineUp && this.serving && form === 'defense' && slot === this.serverSlot) return base;
    const C = this.ai.sit;
    const me = this.brains.get(a);
    // a match, until their serve is hit: everyone stands on their own spot of the line-up, so the team
    // is in rotational order as it is hit (FIVB 7.4: the receiving team's rule). A habit of a step
    // either way would put two players who stand a step apart there the wrong way round
    const inOrder = !this.live && !!this.lineUp && !this.serving;
    let x = base.x + (inOrder ? 0 : (me?.personal.x ?? 0));
    let z = base.z + (inOrder ? 0 : (me?.personal.z ?? 0));
    const sit = this.situation;
    const seat = this.seatOf(slot);
    const back = BACK_ROW.has(seat);
    // their serve, read off the toss: the passers start deeper for a jump serve, and nearer for a float
    // (in a match everyone standing off the net steps back with them: a setter or an opposite
    // waiting behind a passer stays behind them. Nobody steps up by themselves while the team has its
    // order to keep: a passer up past the one in front of them is out of rotation)
    const stepsBack = this.lineUp ? Math.abs(base.z) > COURT.attackLine : PASSERS.has(slot);
    if (form === 'receive' && this.jumpServe && stepsBack) z += this.side * C.jumpBack;
    else if (form === 'receive' && this.tossed && me?.high && PASSERS.has(slot) && (!inOrder || this.freed))
      z -= this.side * C.floatUp[this.tossed];
    if (inOrder && !this.freed) z = this.side * this.inOrderWithUser(form, slot, z * this.side);
    if (form === 'defense' && back) x += this.shadeX;
    else if (form === 'defense' && seat !== 'MB' && sit === 'theirFirstBall') {
      // (their hitter at the pin across from ours: with their setter at 1 on our serve, their opposite on our right, `attacker`)
      const h = this.opponents?.attacker(seat === 'OH1' ? 'OPP' : 'OH1');
      if (h && Math.sign(h.pos.x) === Math.sign(base.x)) x = Math.sign(base.x) * clamp(Math.abs(h.pos.x), C.frontMin, C.frontMax);
    }
    const f = this.focus;
    /** step towards the ball's landing: `share` of the way, at most `max` m, never nearer than `keep` m */
    const towards = (share: number, max: number, keep: number) => {
      if (!f) return;
      const dx = f.x - x;
      const dz = f.z - z;
      const d = Math.hypot(dx, dz);
      const m = Math.min(share * d, max, Math.max(0, d - keep));
      if (d > 1e-3 && m > 0) {
        x += (dx / d) * m;
        z += (dz / d) * m;
      }
    };
    if (sit === 'scramble') towards(C.chase, C.chaseMax, C.chaseKeep);
    else if (sit === 'ourFirstBall' && form === 'offense' && back) towards(C.follow, C.followMax, C.chaseKeep);
    else if (sit === 'theirServe' && this.serveSeen && !this.receiver?.isUser && (slot === 'OH2' || slot === 'L'))
      towards(C.backUp, C.backUpMax, C.backUpKeep);
    // (in our own court)
    const W = COURT.halfWidth - 0.3;
    const s = this.side;
    return { x: clamp(x, -W, W), z: s * clamp(z * s, 0.5, COURT.halfLength - 0.3) };
  }

  /**
   * Free-ball defence (#133). Their second ball can only come back over as a free ball: it was no
   * set (a bump-up, a scramble), or a set nobody of theirs can attack (`freeRead`). A moment after
   * that second touch (`AI.transition.read`: "FREE!") the whole team gets ready for it before it is
   * sent: the setter releases to the net, the front row drops off it to their approach starts, and
   * the libero and the back-row outside split the court behind them (`FREE_BACK`). They walk: each
   * goes at the pace that has them there as the free ball comes down (their third touch about
   * `AI.freeRead.play` m up, then `AI.freeRead.flight` s over the net), and runs only if it would
   * not be. The setter goes flat out, as on every release (`earlyTransition`). One of theirs seen
   * going up to meet it (a swing after all) and the call is off: we defend it. One who jumps where
   * they can never meet it (`AI.freeRead.meet`) is no attack, and one who swung and missed has had
   * theirs. (Turned down: anyone of theirs off the floor calls it off. A player's hopeless jump at a ball on its way over
   * then kept the other team at the net: player report, 2026-12-26.)
   */
  private freeBallDefence(t: Touch, setJob: SetJob): void {
    const g = this.g;
    const now = g.simTime;
    const pred = g.ball.ensurePrediction(g.env);
    // (one of theirs going up is a swing after all, and calls it off; not the one who played this
    // ball, a setter still coming down from a jump set: it can't touch it again)
    let planting = false;
    let missed = false;
    for (const o of this.opponents?.players.values() ?? []) {
      if (o === t.athlete) continue;
      if (this.swungPast(o, t)) missed = true;
      else if (o.state !== 'load' && o.state !== 'air') continue;
      // (only starting to plant: too soon to tell where they will meet the ball, so nothing new is called)
      else if (!hitterSeenUp(this.ai, o)) planting = true;
      else if (hitterContact(this.ai, o, pred, now, this.fp, this.ai.freeRead.meet) > 0) {
        this.freeCall = false;
        return;
      }
    }
    if (!this.freeCall && (planting || !this.freeRead(t, missed))) return;
    this.freeCall = true;
    const third = pred.descendThrough(this.ai.freeRead.play, now);
    const due = (third > now ? third : now) + this.ai.freeRead.flight;
    setJob(this.players.get('S'), 'base', this.formSpot('offense', 'S'), true);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) setJob(this.players.get(slot), 'attack', this.formSpot('offense', slot), false, due);
    this.freeBack(setJob, null, due);
  }

  /**
   * `o` swung at the ball since the touch `t` and missed it, and we have seen the arm go through
   * (`AI.reactionTime`). An arm that went through before this plant or jump (a player's click on the
   * run-up) is not their swing at it: they are going up to hit it now.
   */
  private swungPast(o: Athlete, t: Touch): boolean {
    const now = this.g.simTime;
    const a = o.action ?? o.lastAction;
    if (!a || a.kind !== 'swing' || !a.miss || a.contactT <= t.t || now - a.contactT < this.ai.reactionTime) return false;
    return o.state !== 'load' && (o.state !== 'air' || a.contactT >= now - o.stateT);
  }

  /**
   * Their second ball, seen `AI.transition.read` s after it: can it only come back as a free ball?
   * No set: yes. A set: if it comes down to where a hitter meets it (`AI.blocking.attackY`) further than
   * `offNet` m off the net, or it is less than `late` s from there with nobody of theirs on an
   * approach (running at `AI.freeRead.run` m/s or more towards the net). A set that never goes up to
   * `hitY` (its peak, read on the first look at it) is too low to hit: free. One already below it
   * again, unhit, has had its moment: no new call, unless their hitter swung at it and missed
   * (`missed`: the arm going through is what we see). One who went up and came down without a swing
   * brings no call, as before: they may still play it. What a defender sees: where the ball is
   * going, how high and how far off the net, and whether anyone is coming for it.
   */
  private freeRead(t: Touch, missed: boolean): boolean {
    const g = this.g;
    const now = g.simTime;
    if (now - t.t < this.ai.transition.read) return false;
    if (t.kind !== 'set') return true;
    const F = this.ai.freeRead;
    const pred = g.ball.ensurePrediction(g.env);
    if (this.fpFor !== t) {
      this.fpFor = t;
      this.fpPeak = pred.apex().y;
    }
    if (this.fpPeak < this.ai.blocking.attackY) return true;
    const th = pred.descendThrough(this.ai.blocking.attackY, now);
    if (th < 0) return missed;
    pred.posAt(th, this.fp);
    if (Math.abs(this.fp.z) > F.offNet) return true;
    if (th - now > F.late) return false;
    // (anyone of theirs, AI or not: you, on their side, are read like anyone else)
    const coming = g.athletes.some((o) => o.side !== this.side && o.grounded && o.vel.z * o.side < -F.run);
    return !coming;
  }
  private readonly fp: V3 = { x: 0, y: 0, z: 0 };
  /** the set `freeRead` last looked at, and how high it goes (its peak, seen on the first look) */
  private fpFor: Touch | null = null;
  private fpPeak = 0;

  /**
   * The setter's release. On every ball coming to our side that someone else is playing (their
   * attack, a tip, a free ball or an overpass, a ball off either block) the back-row setter goes to
   * the net as soon as it has read the touch: its own reaction to it (`AI.defence.hitReact` ±
   * `hitReactSd`, the same every defender has; a setter covering our hitter, low and watching the
   * block, reads a ball off it in `AI.cover.react`). It doesn't wait to see how good the first ball
   * will be: a setter standing in defence while the pass goes up is late to every ball. (The serve
   * has its own read: `serveTransition`. The front row leaves the net on the same read, once it is
   * back on the floor: see the transition in `step`.) A setter sent somewhere already (running with
   * the player sent to a ball they may only dive for) keeps that job. A front-row setter is
   * blocking, not releasing (only in a match: the Mini Rally has no rotation, so its setter is never front row).
   *
   * A setter sent to the ball that the libero calls off ("MINE!") hears it `AI.hear` s after the
   * call: until then it pulls up where it is, then goes straight to its spot (MatusGib, 2026-12-03:
   * "the setter upon realising a ball is not his should always run to where he is supposed to set
   * from"). It always runs: at the target before the pass, it is a still target for the passer.
   */
  private setterRelease(t: Touch, jobs: Map<Athlete, unknown>, setJob: SetJob): void {
    const S = this.players.get('S');
    const b = S ? this.brains.get(S) : null;
    if (!S || !b || jobs.has(S) || this.frontRow().includes(S)) return;
    if (this.receiverFor !== t || !this.receiver || this.receiver === S) return;
    const now = this.g.simTime;
    if (this.liberoCall === t && this.liberoFrom === S && now - this.liberoCallT < this.ai.hear) {
      setJob(S, 'base', { x: S.pos.x, z: S.pos.z });
      return;
    }
    const read = t.kind === 'block' && now - b.coverT < this.ai.cover.hold ? b.coverRead : b.hitRead;
    read.look(t, t.t, this.g.rng, this.lateRead(t));
    if (!read.seen(now)) return;
    setJob(S, 'base', this.formSpot('offense', 'S'), true);
  }

  /**
   * A hitter the libero has called off a ball ("MINE!") gives way and goes to what it does after the
   * pass, taking the pass as good: to where it starts its attack (the back-row outside in the middle
   * back to its pipe start, a front-row player to its approach start), there as the pass is made
   * (`due`). Until it has heard the call (`AI.hear`) it pulls up where it is. On its way it keeps
   * `AI.calledOff.clear` m off where the libero plays the ball, going round it rather than past it; an
   * attack start nearer the pass than that is gone to only once the pass is made (the team sends it
   * on then), and until then it waits just clear of it (MatusGib, 2026-12-08: "once the lib takes the ball the player assumes the pass will
   * be good and goes to what they will be doing after the pass"). Before, it went back to its
   * defensive spot, beside the ball. The setter has its own: `setterRelease`.
   */
  private liberoRelease(t: Touch, p: V3, due: number, setJob: SetJob): void {
    const a = this.liberoFrom;
    if (this.liberoCall !== t || !a || a.isUser || this.receiver === a || a === this.players.get('S')) return;
    const slot = this.slotOf(a);
    if (slot !== 'OH1' && slot !== 'MB' && slot !== 'OPP' && slot !== 'OH2') return;
    if (this.g.simTime - this.liberoCallT < this.ai.hear) {
      setJob(a, 'base', { x: a.pos.x, z: a.pos.z });
      return;
    }
    const W = this.ai.calledOff;
    const start = this.formSpot('offense', slot);
    // (an attack start nearer the pass than `clear`: just clear of it on that side, until the pass)
    let bx = start.x - p.x;
    let bz = start.z - p.z;
    const db = Math.hypot(bx, bz);
    const near = db < W.clear;
    if (near) {
      // (the start right on the pass: clear of it on the player's side of it, or off the net from it)
      const ux = db > 0 ? bx : a.pos.x - p.x;
      const uz = db > 0 ? bz : a.pos.z - p.z;
      const du = Math.hypot(ux, uz);
      bx = du > 0 ? (ux / du) * W.clear : 0;
      bz = du > 0 ? (uz / du) * W.clear : this.side * W.clear;
    }
    // the way there passes the libero playing it: round it instead, a step round the circle at a time
    const ax = a.pos.x - p.x;
    const az = a.pos.z - p.z;
    const ra = Math.hypot(ax, az);
    const vx = bx - ax;
    const vz = bz - az;
    const along = clamp(-(ax * vx + az * vz) / (vx * vx + vz * vz || 1), 0, 1);
    if (ra > 0 && Math.hypot(ax + vx * along, az + vz * along) < W.clear) {
      const ang = Math.atan2(az, ax) + (ax * bz - az * bx < 0 ? -W.turn : W.turn);
      const r = Math.max(W.clear, ra);
      setJob(a, 'base', { x: p.x + Math.cos(ang) * r, z: p.z + Math.sin(ang) * r }, false, due);
      return;
    }
    if (near) setJob(a, 'base', { x: p.x + bx, z: p.z + bz }, false, due);
    else setJob(a, 'attack', start, false, due);
  }

  /**
   * The middle back reads our own block as it forms (MatusGib, 2026-12-03: "if there is a gap in the
   * block the player in 6 should recognise this and come closer and more into the gap"). From its
   * read of their set (`AI.defence.react`) it watches our middle run to close on our pin blocker:
   * if, going at the speed it is going (at least a shuffle's), the middle won't be beside the pin
   * blocker (`AI.middle.closeGap` inside it) by their hit, the block will leave a seam where the
   * middle's hands will be, and the middle back comes up and in towards the seam's line
   * (`seamSpot`), as fast as it goes, facing the ball, but only as far as leaves it stopped, its
   * split step loaded, by their hit (`seamStop`): a step in, set, digs; a long run still going at
   * the hit doesn't (MatusGib, 2026-12-06: "they are usually running while the ball is being hit and
   * dont attempt a dig because of it, they should be stationary with a split step ready to receive
   * even if the total movement they make to the inside is not massive"). It holds that read to the
   * hit, unless it sees the block close: once the blockers are in the air it reads their hands (a
   * late middle's reach can close the seam). Before, it waited for both blockers to be in the air
   * plus a reaction time: after the hit, nearly always too late to move. It reads bodies it can see,
   * not the ball's future, and only while their set flies: after their contact it holds what it
   * read, like every defender.
   */
  private readBlockSeam(set: Touch, setJob: SetJob): void {
    const g = this.g;
    const now = g.simTime;
    const mb = this.players.get('OH2');
    const b = mb ? this.brains.get(mb) : null;
    if (!mb || !b || mb.isUser || !b.readSpot || !b.setRead.seen(now)) return;
    if (this.seamFor !== set) {
      this.seamFor = set;
      this.seamAt = null;
    }
    const s = this.side;
    const atk = this.attack;
    // (the defence's read has just put it back on its deep spot: a seam it has read stays read)
    const hold = () => {
      b.settleFor = this.seamAt ? atk.t : 0;
      this.seamBy = this.seamAt ? mb : null;
      if (!this.seamAt) return;
      b.readSpot = { x: this.seamAt.x * s, z: this.seamAt.z * s };
      setJob(mb, 'base', b.readSpot, false, atk.t);
    };
    const x = b.setRead.x(atk.x, now, atk.t) * s;
    const off = Math.abs(atk.z);
    const wing = this.players.get(this.seatOf(x >= 0 ? 'OPP' : 'OH1'));
    const middle = this.players.get('MB');
    const left = atk.t - now;
    if (attackKind(this.ai, x, off) !== 'pin' || !wing || !middle || left <= 0) return hold();
    const wx = wing.pos.x + wing.reachX;
    const mx = middle.pos.x + middle.reachX;
    // where the middle's hands will be at the hit: up already, where they are; else as far towards
    // its spot beside the pin blocker as its run takes it by then
    const goal = wx - Math.sign(wx - mx) * this.ai.middle.closeGap;
    const way = Math.sign(goal - mx);
    const speed = Math.max(middle.vel.x * way, middle.stats.shuffleSpeed);
    const hx = middle.airborne ? mx : mx + way * Math.min(Math.abs(goal - mx), speed * left);
    const at = { x: mb.pos.x * s, z: mb.pos.z * s };
    const line = seamSpot(this.ai, { x, off, kind: 'pin' }, wx * s, hx * s, at);
    // no seam: the hands it sees up have closed it, so it stays deep; a seam foreseen from the
    // middle's run stays foreseen until the hands are up
    if (!line) {
      if (middle.airborne) this.seamAt = null;
      return hold();
    }
    // towards the seam's line, worked out once: as far as it goes and is still stopped for its split
    // step (before: re-aimed every step at the line itself, it was still running on the hit, and on
    // a step where the read flickered the defence's deep spot sent it back)
    this.seamAt ??= this.seamStop(mb, at, line, atk.t);
    hold();
  }
  private seamFor: unknown = null;
  /** the middle back stopped in the seam it read for their next hit: the seam ball is its (`pickReceiver`) */
  private seamBy: Athlete | null = null;
  /** where the middle back stops for the seam it read, in the defending team's frame (null: none read) */
  private seamAt: Spot | null = null;

  /**
   * From `at` towards `to` (the defending team's frame), as far as `a` gets and is stopped by the
   * moment its split step loads for the hit at `hit` (`AI.splitStep`): from the speed it has that way,
   * up to a running side step facing the ball (`approachSpeed` × `PLAYER.sideScale`) and down again
   * at `PLAYER.decel`.
   */
  private seamStop(a: Athlete, at: Spot, to: Spot, hit: number): Spot {
    const dx = to.x - at.x;
    const dz = to.z - at.z;
    const d = Math.hypot(dx, dz);
    if (d === 0) return { ...to };
    const acc = a.stats.accel;
    const D = PLAYER.decel;
    const v = a.stats.approachSpeed * PLAYER.sideScale;
    const vx = a.vel.x * this.side;
    const vz = a.vel.z * this.side;
    const along = (vx * dx + vz * dz) / d;
    const v0 = clamp(along, 0, v);
    // what it is going any other way it brakes first
    const t = hit - this.g.simTime - this.ai.splitStep.air - this.ai.splitStep.dip - Math.hypot(vx - (v0 * dx) / d, vz - (v0 * dz) / d) / D;
    // the top speed of the run that ends stopped on time; a run too short to reach that speed peaks lower
    const peak = (t + v0 / acc) / (1 / acc + 1 / D);
    let go: number;
    if (t <= 0 || peak <= v0) go = (v0 * v0) / (2 * D);
    else if (peak <= v) go = (peak * peak - v0 * v0) / (2 * acc) + (peak * peak) / (2 * D);
    else go = (v * v - v0 * v0) / (2 * acc) + v * (t - (v - v0) / acc - v / D) + (v * v) / (2 * D);
    const k = Math.min(1, go / d);
    return { x: at.x + dx * k, z: at.z + dz * k };
  }

  /**
   * Covering our hitter (`AI.cover`): a moment after our set, the real coverage spots for where the
   * hitter meets it (a pin, the middle, the back row), each taken by the player whose job it is if
   * they are free (not the hitter, not the user, not playing the ball), else by the nearest free
   * player. Worked out once per set, held while it flies.
   */
  private cover(set: Touch, h: Athlete, jobs: Map<Athlete, unknown>, setJob: SetJob): void {
    const g = this.g;
    const now = g.simTime;
    if (now - set.t < this.ai.cover.read) return;
    if (this.coverFor !== set) {
      this.coverFor = set;
      this.coverSpots = [];
      // (a team that doesn't cover its hitter: `AI.cover.share`)
      const skip = this.ai.cover.share < 1 && g.rng.next() >= this.ai.cover.share;
      const pred = g.ball.ensurePrediction(g.env);
      let tc = pred.descendThrough(attackHeight(h), now);
      if (tc < 0) tc = pred.apex().t;
      pred.posAt(tc, this.cp);
      this.coverDue = tc;
      const s = this.side;
      const hx = this.cp.x * s;
      const hz = Math.max(0.5, this.cp.z * s);
      const W = COURT.halfWidth - 0.4;
      const C = this.ai.cover;
      // (team frame: x < 0 is our left, z is the distance from the net)
      const k = Math.sign(hx) || 1;
      const cup: { who: Slot | null; x: number; z: number }[] =
        // (the pipe is met in front of the 3 m line after a broad jump: it is the back-row hitter that counts)
        this.slotOf(h) === 'OH2' || hz > C.line
          ? [
              // a back-row attack: the middle under the block, the setter and the left back close
              { who: 'MB', x: hx, z: C.net },
              { who: 'S', x: hx + C.inside, z: hz },
              { who: 'L', x: hx - C.inside, z: hz + C.inside },
            ]
          : Math.abs(hx) < 1.5
            ? [
                // a middle attack: the setter close behind, the pins on the 3 m line either side
                // (whoever hits from each: `hitsAs`)
                { who: 'S', x: hx + 0.8, z: hz + C.inside },
                { who: this.hitsAs('OH1'), x: hx - C.behind, z: C.line },
                { who: this.hitsAs('OPP'), x: hx + C.behind, z: C.line },
              ]
            : [
                // a pin: the middle at the net inside the hitter, the setter on the 3 m line between,
                // the back row on that side behind on the sideline, then deep down the line and cross
                { who: 'MB', x: hx - k * C.inside, z: C.net },
                { who: 'S', x: hx - k * C.inside * 0.6, z: C.line },
                // (the back-row player on that side: the libero from left back, or from the far side when it passed there, `clearOfPipe`)
                { who: k < 0 === !this.pipeFar ? 'L' : 'OH2', x: hx, z: hz + C.behind },
                { who: null, x: hx * 0.6, z: C.deep },
                { who: null, x: -k * 1.5, z: C.deep },
              ];
      const free = [...this.players.values()].filter((a) => a !== h && !a.isUser && !jobs.has(a));
      for (const c of cup) {
        const x = clamp(c.x, -W, W) * s;
        const z = clamp(c.z, 0.8, COURT.halfLength - 0.5) * s;
        let best = c.who ? free.indexOf(this.players.get(c.who)!) : -1;
        let bestD = Infinity;
        if (best < 0)
          free.forEach((a, i) => {
            const d = Math.hypot(a.pos.x - x, a.pos.z - z);
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          });
        if (best < 0) break;
        this.coverSpots.push({ a: free[best], spot: { x, z } });
        free.splice(best, 1);
      }
      if (skip) this.coverSpots = [];
    }
    // (the libero covering the pipe stays beside its run, on its own side of it: `clearOfPipe`)
    const pipe = this.slotOf(h) === 'OH2';
    for (const c of this.coverSpots) {
      if (jobs.has(c.a)) continue;
      const spot = pipe && this.slotOf(c.a) === 'L' ? this.clearOfPipe(c.a, c.spot) : c.spot;
      setJob(c.a, 'cover', spot, false, this.coverDue);
    }
  }

  /**
   * The libero keeps out of the pipe while we build our attack (`AI.pipe.clear`; "The libero gets
   * in the way of the pipe", play-test of #183, issue #186). `spot` is where it would wait or cover:
   * on the left, where it defends from. After a serve it passed on the right it ran there in front
   * of the back-row outside, who waits in the middle for the pipe (in a third of a team's
   * attacks), and it followed the pass towards the setter into that hitter's run. Now its place
   * is beside the pipe's run, never in it; and one that is on the far side of the run as the
   * attack starts (on its feet again, after a dive), clear of it or with the hitter between it
   * and its own side, stays on that side for this attack (`pipeFar`: the mirror of its place),
   * as a back row covers from where it passed and changes places once the ball is over the net.
   * One standing in the run steps out of it away from the hitter: to its own side when the hitter
   * is to come in from the far side, as when the libero passes in the middle, and to the far side
   * when the hitter is to come in from its own side, as when it passes a serve in the seam a step
   * to its own side of the run, the hitter further out. (Before, one on its own side of the run's
   * line always went back to its own side, and that one walked through the hitter coming in for
   * its run, about a metre in front of it: in 8 of 11 crossings over 20 all-AI matches each at
   * Club and College.) Its side is where it is going, not where it stands: where it stops,
   * braking from its run as hard as it can (`PLAYER.decel`). One running across the run as the
   * attack starts carries on out of it the way it is going: it cannot stop short of the hitter, and
   * one sent back the way it came crossed in front of it a second time, coming in for its run
   * (seed 38 of the match at Club, 2.7 m in front of it: across at 5 m/s, after backing up a dive
   * for their tip; 2 of the 13 crossings left over 40 all-AI matches each at Club, College and Pro).
   * It goes round the hitter behind it, never round the front: one level with it or behind it,
   * not yet a body's room (`AI.giveWay.room`) past it on the side it is going to, keeps that room
   * behind it. (Giving way, two walkers share the room and go round each other whichever way costs
   * less: from deep behind the hitter, its place at left back in front of it, the libero went
   * round the front of the hitter waiting at the start of its run, 0.6 m in front of it, seed 29
   * of the match at Club; and stepping aside for the hitter walking across in front of it to its
   * run, it came back across in front, seed 22 at College: 2 of the 13.)
   */
  private clearOfPipe(a: Athlete, spot: Spot): Spot {
    const p = this.players.get('OH2');
    if (!p || p === a) return spot;
    const s = this.side;
    const clear = this.ai.pipe.clear;
    // (the team's own frame: `x` to its right, `z` from the net)
    const run = (this.brains.get(p)?.hitter?.lane.sx ?? FORM.offense.OH2.x * s) * s;
    if (this.pipeFar === null) {
      if (a.state !== 'ground') return spot;
      // (where it is going: where it stops, braking from its run as hard as it can)
      const v = Math.hypot(a.vel.x, a.vel.z);
      const x = (a.pos.x + (a.vel.x * v) / (2 * PLAYER.decel)) * s;
      // (in the run, within `clear` of its line: out of it on the side the hitter is not. One who has just
      // passed stays on the pass for a moment (`held`), and the hitter comes on meanwhile: it goes by where
      // the hitter is once it gets going, and does not set off across the run with the hitter on the way to
      // it. Going by where the hitter was at the touch, it crossed the front of one who had come level)
      const held = a.passHold(this.g.simTime);
      const reach = held * p.stats.shuffleSpeed;
      const px = p.pos.x * s + clamp(run - p.pos.x * s, -reach, reach);
      this.pipeFar = x > run + clear || (x > run - clear && (x > px || (held > 0 && x > run)));
    }
    // (the far side: no further out than a body inside the side line)
    const far = Math.min(Math.max(run + run - spot.x * s, run + clear), COURT.halfWidth - PLAYER.shoulder);
    const x = this.pipeFar ? far : Math.min(spot.x * s, run - clear);
    // round behind the hitter, never round the front of it: not yet past it on that side, and not a
    // body's room in front of it, it keeps a body's room behind it
    const room = this.ai.giveWay.room;
    const lx = a.pos.x * s;
    const px = p.pos.x * s;
    const pz = p.pos.z * s;
    const past = Math.sign(lx - px) === Math.sign(x - px) && Math.abs(lx - px) >= room;
    const z = !past && a.pos.z * s > pz - room ? Math.max(spot.z * s, pz + room) : spot.z * s;
    return { x: x * s, z: z * s };
  }
  /** this attack of ours the libero stays on the far side of the pipe's run from where it defends (`clearOfPipe`); null: not looked at yet */
  private pipeFar: boolean | null = null;
  /**
   * How much later than any other touch we see `lt` (s): their setter's second ball sent over when
   * we did not expect it (`AI.middle.withSetter.surprise`), less the more we have seen them do it.
   * Anything else: 0.
   */
  lateRead(lt: Touch): number {
    if (lt.kind !== 'tip' || lt.side === this.side || !lt.athlete) return 0;
    const their = this.theirSetter();
    if (!their || lt.athlete !== their.athlete) return 0;
    const W = this.ai.middle.withSetter;
    return W.surprise * (1 - Math.min(1, this.scout.expected(lt, their.athlete) / W.max));
  }

  /** no attack of ours is being covered (`trackTouches`, a new rally) */
  private forgetCover(): void {
    this.coverFor = null;
    this.coverSpots = [];
  }
  private coverDue = 0;
  private coverFor: unknown = null;
  private coverSpots: { a: Athlete; spot: Spot }[] = [];
  private cp: V3 = { x: 0, y: 0, z: 0 };

  /** the defenders (not the front row, it blocks) split-step to land as their hitter meets this set */
  private splitStep(set: Touch): void {
    this.splitFor = set;
    const g = this.g;
    const pred = g.ball.ensurePrediction(g.env);
    // met around 3.2 m on the way down; a quick at the top of its arc
    let tc = pred.descendThrough(this.ai.blocking.attackY, g.simTime);
    if (tc < 0) tc = pred.apex().t;
    const front = this.frontRow();
    for (const a of this.players.values())
      if (!a.isUser && !front.includes(a)) a.splitT = tc - this.ai.splitStep.dip - this.ai.splitStep.air;
  }
  private splitFor: unknown = null;

  /** the passers split-step on their serve: off the floor as it is served, landing as they read it (`AI.splitStep`) */
  private serveSplit(serve: Touch): void {
    this.splitFor = serve;
    for (const [slot, a] of this.players) if (!a.isUser && PASSERS.has(slot)) a.splitT = serve.t - this.ai.splitStep.dip;
  }

  slotOf(a: Athlete): Slot {
    for (const [s, x] of this.players) if (x === a) return s;
    return 'L';
  }

  /** begin a serve by this team's server (`turn`: `ServeCue.turn`) */
  serve(target: THREE.Vector3, kind: ServeKind = 'float', turn = 0): Athlete {
    const slot = this.serverSlot ?? (this.userSlot === 'OH2' ? 'OPP' : 'OH2');
    const server = this.players.get(slot)!;
    const b = this.brains.get(server)!;
    b.job = 'serve';
    // (a match's server serves from where along the line it waited for the whistle: `lineUp.server`)
    const x = this.lineUp ? this.lineUp.server.x * this.side : this.side * -2.5;
    b.server.serve(target, x, kind, turn);
    return server;
  }
}

export const faceNet = (side: 1 | -1) => yawFromDir(0, -side);
