import { AI, COURT, LEVELS, MATCH, MINI_RALLY, SERVE, SERVE_DRILL, SERVE_KINDS, type PositionId, type ServeKind } from '../../config';
import { moveTo } from '../../ai/brain';
import { serveFrom, serveKind } from '../../ai/server';
import { giveWay, type Mate } from '../../ai/giveWay';
import { SLOTS, type TeamAI } from '../../ai/team';
import { kbd } from '../../core/kbd';
import { yawFromDir } from '../../core/mathx';
import { Athlete } from '../athlete';
import type { Brain } from '../brains';
import type { ContactEvent } from '../contact';
import { MatchScore, type PointCall } from '../matchScore';
import { MatchTally, type MatchReport, type MatchStats } from '../matchStats';
import { D_PLAYS, SETTER_PLAYS, type SetPlay } from '../plays';
import {
  neighbours,
  PLACES,
  Rotation,
  SERVICE_ORDER,
  USER_MEMBER,
  wrongSide,
  type Beside,
  type CourtPos,
  type Member,
  type Slot,
} from '../rotation';
import type { RouteView } from '../routes';
import { fromFrontZone, whollyAbove } from '../backRowAttack';
import { standsBack } from '../serveRun';
import { JUMP_CALL, MiniRally } from './miniRally';
import type { ModeId } from './mode';
import { ratePass } from './receiveDrill';
import { faultCall, type Fault } from '../refereeCall';

type Side = 1 | -1;
type Spot = { x: number; z: number };

const SIDES: readonly Side[] = [1, -1];
/** the seven of a team: the six of the line-up, and the libero */
const MEMBERS: readonly Member[] = [...SERVICE_ORDER, 'L'];
const MEMBER_ROLE: Record<Member, PositionId> = { S: 'S', OHa: 'OH', MBa: 'MB', OPP: 'OPP', OHb: 'OH', MBb: 'MB', L: 'L' };
/** a team-mate, as the lines about the order name them (with their place: "the outside at 2") */
const ROLE_NAME: Record<PositionId, string> = { S: 'setter', OH: 'outside', MB: 'middle', OPP: 'opposite', L: 'libero' };

/** one team's seven, and where its rotation stands */
interface Squad {
  team: TeamAI;
  rot: Rotation;
  who: Record<Member, Athlete>;
  /** the seating last given to the team (who is off, at which turn): it is seated again only when this changes */
  seated: string;
}

/**
 * The one of the seven who is off the court: goes to the side and watches from there. It walks
 * there as the others walk back between points (`AI.between`), turning to the court over the last
 * of it: a middle the libero comes on for leaves the court on its feet. On the way it goes round
 * its team-mates (`on`: the six on the court), the one who comes on for it first: the two pass
 * each other at the side line. (It walked the straight line to the side, which is the line the
 * other runs on by: they went through each other, 0.02 to 0.45 m apart, and through whoever was
 * walking back across it. #52, and the play-test of #183, issue #186.)
 */
class Off implements Brain {
  constructor(
    public athlete: Athlete,
    private at: Spot & { yaw: number },
    private on: () => Iterable<Athlete>,
  ) {}
  step(): void {
    const a = this.athlete;
    const B = AI.between;
    const near = Math.hypot(this.at.x - a.pos.x, this.at.z - a.pos.z) <= B.turn;
    moveTo(a, this.at.x, this.at.z, { face: near ? this.at.yaw : undefined, arrive: B.arrive, sprintDist: Infinity, urgency: B.jog });
    // (all of the room is theirs: they have a place to be for the whistle, the one going off has none)
    const mates: Mate[] = [];
    for (const m of this.on()) if (m !== a) mates.push({ athlete: m, firm: true });
    giveWay(a, mates);
  }
}

/**
 * A match: the Mini Rally's six against six, played by the rules of the sport (`MATCH`). Sets to
 * 25 with two clear, best of one, three or five, the deciding set to 15. Both teams rotate when
 * they win the serve back, so every player serves in turn, yours too: you serve, play the front
 * row and the back row as your place in the order comes round, and a middle comes off for the
 * libero in the back row. The teams change ends after a set (and at 8 in the deciding set).
 *
 * How a rally is played is the Mini Rally's and the team coordinator's; this adds who is where,
 * who serves, the faults a rotation brings (a receiver out of rotational order as the serve is hit,
 * a back-row player attacking from the front zone or blocking, the libero attacking, a foot fault,
 * the server's eight seconds) and the score.
 *
 * Changing ends: in the simulation the home team stays on +z (the rule of the frame: AGENTS.md),
 * and the hall is turned round the court (`changeEnds`, docs/adr/0019). What is not called: a net
 * touch by a player (no mode calls it yet).
 */
export class Match extends MiniRally {
  override readonly id: ModeId = 'match';
  match!: MatchScore;
  /** counts the player's own numbers of the match now on (or the one just over) */
  private tally!: MatchTally;
  /**
   * Which way round the hall is: 1 as it is built, -1 turned half a turn (the teams have changed
   * ends an odd number of times). A new match starts at the ends the last one finished at, as two
   * teams playing again would; leaving the Match turns the hall back.
   */
  ends: Side = 1;
  private squads = new Map<Side, Squad>();
  /** what the last point did to the match */
  private last: PointCall | null = null;
  /** the teams change ends before the next ball */
  private turnEnds = false;
  /** the serve you have picked (an index into `SERVE_KINDS`) */
  private serveIdx = 0;
  /** how much our setter favours you as a front-row hitter (the team's own number, kept while you are in the back row) */
  private userBias = 0;
  /** the side of a libero's hand set from the front zone, while the ball is still that team's to attack (0: none) */
  private frontSet = 0;
  /** where you were last told you stand */
  private placeSaid = '';
  /** the line that is up at the top of the screen (`sayTop`) */
  private topSaid: string | null = null;
  /** `TeamAI.pinsSwapped` as your routes and our hitters were last bound for it (`step` binds them again when it changes) */
  private pinsSeen = false;
  /** your call for each set of routes while you stay in one place (`routesNow`), and the rotation (`Rotation.turns`) it is for */
  private callsByPin = new Map<readonly SetPlay[], number>();
  private callsTurn = -1;
  /** the next serve was last said to be yours (`sayTop`) */
  private serveSaid = false;
  /** the passers' call of their jump serve is up (`sayJump`) */
  private jumpUp = false;
  /** the switch has been called and is over for this rally: you got to your side, or the ball came back to ours (`switchCall`) */
  private switchDone = false;
  /**
   * The receivers may leave their rotational order as the server tosses, not only as the serve is
   * hit: the 2026 trial rule (`MATCH.freeAtToss`, which says why it is on). Read as the teams are
   * seated: change it before `newMatch`.
   */
  freeAtToss: boolean = MATCH.freeAtToss;
  /** the serve an AI server has in mind for the next ball (`planServe`) */
  private kindNext: ServeKind = 'float';
  /** the end of this match has been announced (`matchEnd`) */
  private ended = false;

  protected override cast(): void {
    const g = this.g;
    this.userBias = this.home.userSetBias;
    let seed: number = MATCH.cast.seed;
    const mine = USER_MEMBER[this.position];
    for (const side of SIDES) {
      const who = {} as Record<Member, Athlete>;
      for (const m of MEMBERS) {
        if (side === 1 && m === mine) {
          if (g.autoUser) g.me.isUser = false;
          who[m] = g.me;
          continue;
        }
        const a = new Athlete(MEMBER_ROLE[m], side);
        g.addAthlete(a, seed++);
        this.spawned.push(a);
        who[m] = a;
      }
      this.squads.set(side, { team: side === 1 ? this.home : this.away, rot: new Rotation(), who, seated: '' });
    }
    this.kickOff();
  }

  /** a new match, from 0 : 0 and the line-up. `first`: who serves first (the toss is the game's dice otherwise) */
  newMatch(first?: Side): void {
    this.kickOff(first);
    // (the flashback is the new match's: X does not go back into the one that is over)
    this.clearFlashback();
    this.prepare(true);
  }

  private kickOff(first?: Side): void {
    const g = this.g;
    this.match = new MatchScore(g.settings.bestOf, () => first ?? (g.rng.next() < 0.5 ? 1 : -1));
    this.tally = new MatchTally(g.me);
    this.ended = false;
    for (const q of this.squads.values()) {
      q.rot.reset();
      q.seated = '';
    }
    this.last = null;
    this.frontSet = 0;
    this.scoreHome = this.scoreAway = this.score = 0;
    this.servingSide = this.match.serving;
    this.placeSaid = '';
    this.seat(true);
    this.planServe();
  }

  protected override firstServe(): Side {
    return this.match.serving;
  }

  /** the rotation of a team */
  rotation(side: Side): Rotation {
    return this.squad(side).rot;
  }

  /** whose turn it is to serve for a team: its player at 1 */
  server(side: Side): Athlete {
    const q = this.squad(side);
    return q.who[q.rot.server];
  }

  /** the one of a team's seven who is off the court now */
  benched(side: Side): Athlete {
    const q = this.squad(side);
    return q.who[q.rot.bench(this.servingSide === side)];
  }

  private squad(side: Side): Squad {
    return this.squads.get(side)!;
  }

  /** you are off the court: the libero is on for you, or you are the libero and a middle is serving */
  private get userOff(): boolean {
    return !this.g.autoUser && this.benched(1) === this.g.me;
  }

  /** the next serve is yours to hit */
  private get userServes(): boolean {
    return !this.g.autoUser && !this.match.over && this.servingSide === 1 && this.server(1) === this.g.me;
  }

  /** in the back row this rotation (the libero always is) */
  private backRow(a: Athlete): boolean {
    const q = this.squad(a.side);
    const m = MEMBERS.find((x) => q.who[x] === a);
    return !m || m === 'L' || !q.rot.frontRow(m);
  }

  /**
   * Where the one off the court stands: in the free zone on the benches' side, between the attack
   * line and the end line. The benches are across the court from the referee's stand, which is a
   * place in the hall: after a change of ends that is the other side of the court as we count it.
   */
  private benchSpot(side: Side): Spot & { yaw: number } {
    const B = MATCH.cast.bench;
    return { x: -B.x * this.ends, z: B.z * side, yaw: yawFromDir(this.ends, 0) };
  }

  /** behind the end line, where the serve you picked starts from (as the Serve Drill stands you) */
  private serveStart(): Spot {
    return { x: SERVE_DRILL.x, z: COURT.halfLength + standsBack(this.g.me, this.serveKind, !this.g.autoRun) };
  }

  private get serveKind(): ServeKind {
    return SERVE_KINDS[this.serveIdx];
  }

  /**
   * Give each team the seating of its rotation, if it has changed: who holds each job, and who is
   * off. Done as a point ends (`count`), so the walk back while the banner shows is to the places of
   * the rotation the next ball is served in, and a replacement is walked: the one who comes on from
   * the side, the one who goes off to it. (It was done as the next ball was set up: the players
   * walked to the places of the rotation they had just left and were then put on the new ones, a
   * jump of 1.5 to 5 m. Play-test of #183, issue #186.) `put`: a new match, the one who is off
   * stands at the side from the start.
   */
  private seat(put = false): void {
    for (const side of SIDES) {
      const q = this.squad(side);
      const serving = this.servingSide === side;
      const off = q.rot.bench(serving);
      const key = `${q.rot.turns} ${off}`;
      if (key === q.seated) continue;
      q.seated = key;
      const jobs = q.rot.jobs(serving);
      const seats = {} as Record<Slot, Athlete>;
      for (const s of SLOTS) seats[s] = q.who[jobs[s]];
      q.team.seatAll(seats, {
        setterFront: q.rot.setterFront,
        serverSlot: q.rot.serverSlot,
        lineUp: {
          receive: MATCH.receive[q.rot.turns],
          server: MATCH.serverSpot,
          keep: MATCH.keepOrder,
          give: MATCH.orderFault.give,
          free: this.freeAtToss,
          oppositeLeft: q.rot.oppositeLeft,
        },
      });
      this.sitOut(side, put);
    }
  }

  /**
   * The one of a team who is off goes to the side (you are walked there as the next ball is set
   * up: `userSpot`). `put`: stood there, not left to walk (a new match, the hall turned round).
   */
  private sitOut(side: Side, put: boolean): void {
    const a = this.benched(side);
    // (from the side it watches the ball, you too: the eyes are not left where the team last put them, `TeamAI.gazeAt`)
    a.gaze = null;
    if (a.isUser) return;
    const at = this.benchSpot(side);
    if (put) a.place(at.x, at.z, at.yaw);
    this.g.setBrain(a, new Off(a, at, () => this.squad(side).team.players.values()));
  }

  /**
   * Both teams as they are seated for the next serve, and what is yours with your place in it:
   * your hitters when you set, your routes. As a point ends, and again as the ball is set up (a new
   * match, a serve taken again).
   */
  private seatForServe(): void {
    this.seat();
    // your hitters as they are seated now; in the front row the opposite hits the D and the dump is yours
    const c = this.setterCalls;
    c.frontRow = this.userSetter && this.home.setterFront;
    if (!c.frontRow && c.pick === 'DUMP') c.pick = null;
    this.bindHitters();
    this.routesNow();
    this.frontSet = 0;
    // (the title says your place at once; the line that says it has changed comes as the ball is set up: `sayPlace`)
    this.g.hud.setTitle(this.title());
  }

  /**
   * The hall is turned to `ends`: on the screen (the `changeEnds` event), and in the play, for the
   * one thing of the hall that is solid and not the same from both ends, the referee's stand.
   */
  private turnHall(ends: Side): void {
    const g = this.g;
    this.ends = ends;
    g.refSide = ends;
    g.events.emit('changeEnds', { ends });
  }

  protected override lineUp(): void {
    const g = this.g;
    // (a serve set up: after a point, or again in the middle of a rally, N or a serve that never
    // came, with no point. Your numbers start the rally afresh, `MatchTally.rally`)
    this.tally.rally();
    if (this.turnEnds) {
      this.turnEnds = false;
      this.turnHall(-this.ends as Side);
      // the benches are a place in the hall: the one who is off is on the other side of the court now
      for (const side of SIDES) this.sitOut(side, true);
    }
    this.seatForServe();
    const off = this.userOff;
    if (!g.autoUser) g.benchUser(off);
    if (off) g.hud.setCallSheet(null);
    if (this.userServes) g.serveKind = this.serveKind;
    this.sayPlace();
  }

  /**
   * Your routes this rotation: the pin's or the middle's in the front row, the pipe's as the
   * back-row outside, the D as the back-row opposite; none while you hold no hitter's job. Our
   * setter looks for you as it does in the Mini Rally only while you are at the net.
   */
  private routesNow(): void {
    const g = this.g;
    const slot = this.userOff || g.autoUser ? null : this.home.slotOf(g.me);
    // (by the pin you hit from: with the setter at 1 on their serve the opposite's first ball is the left pin's, `TeamAI.pinsSwapped`)
    const key = slot ? this.home.keyOf(slot) : undefined;
    this.pinsSeen = this.home.pinsSwapped;
    const plays = !key ? null : key === 'OPP' && this.home.setterFront ? D_PLAYS : SETTER_PLAYS[key];
    if (plays !== this.plays) {
      // Your call for each pin is kept while you stay in this place: the switch back to your own
      // pin after the first ball is over, and to the other one on their next serve, is not a new
      // rotation, and the route you called for it is still yours. A new place starts from its first.
      const turn = this.squad(1).rot.turns;
      if (turn !== this.callsTurn) {
        this.callsByPin.clear();
        this.callsTurn = turn;
      } else if (this.plays) this.callsByPin.set(this.plays, this.callIdx);
      this.plays = plays;
      this.callIdx = (plays && this.callsByPin.get(plays)) ?? 0;
    }
    this.home.userPlay = plays ? plays[this.callIdx] : null;
    this.home.userSetBias = this.home.frontRow().includes(g.me) ? this.userBias : 0;
  }

  /** where you stand in the order this rotation: in the title, and said once when it changes */
  private sayPlace(): void {
    const g = this.g;
    g.hud.setTitle(this.title());
    const place = this.place();
    if (g.autoUser || place === this.placeSaid) return;
    const first = !this.placeSaid;
    this.placeSaid = place;
    // (the first one is the opening line's to say: `setup`)
    if (!first)
      g.hud.message(this.userOff ? this.offLine() : `Rotate · you are ${place}${this.userServes ? ' · you serve' : ''}`, MATCH.say.place);
  }

  /**
   * The one line at the top of the screen, clear of the banner and the ball. In turn:
   * - YOUR SERVE, from the end of the point before your serve until your toss (`userServing`), with
   *   YOU SERVE on the score line in place of your team's "your serve" and of your route, which is
   *   not what the number keys pick then. ("It should be clearer that you are serving", play-test
   *   of #183, issue #186: the score line said "your serve" for a team-mate's serve and for yours
   *   alike, and only the line of keys under it said more.) Words only: no ball in your hand yet.
   * - OUT OF ROTATION and the way back ("get behind the outside at 2"), while you are a receiver
   *   standing out of order and it can still cost the point (`orderWarning`). Here, and not only
   *   on the hint line: that line is off unless the player turns it on (Settings, Key hints).
   * - the passers' call of their jump serve (the Mini Rally's: `sayJump`).
   * - the switch back to your own side for the block, with the setter at 1 on their serve
   *   (`switchCall`).
   * None of them waits for Key hints: they are calls about the play, not names of keys, as a
   * team-mate would shout them.
   */
  private sayTop(): void {
    const mine = this.userServing();
    const wrong = mine ? null : this.orderWarning();
    const switching = this.switchCall();
    const want = mine ? 'YOUR SERVE' : wrong ? `OUT OF ROTATION · get ${wrong.keep} ${wrong.who}` : this.jumpUp ? JUMP_CALL : switching;
    if (want !== this.topSaid) {
      this.topSaid = want;
      this.g.hud.topCall(want);
    }
    if (mine === this.serveSaid) return;
    this.serveSaid = mine;
    this.updateScore();
  }

  /**
   * Switch: with the setter at 1 on their serve you hit our first ball from the other pin
   * (`TeamAI.pinsSwapped`), and once their team has played it (any touch but a block) the opposite
   * goes back to block on the right and the outside at 2 on the left (coaching sources: after the
   * attack "middles should transition to the middle, outsides to the left and the setter and
   * opposite to the right-side"). The AI players cross; you are not moved (the assist helps your body, it never decides where you
   * play), so you are told, as a team-mate would call it: up from the switch until you are on your
   * side (`MATCH.switchCall.across` past the middle of the court), the rally ends, or the ball is
   * played on our side again before you get there (a block of ours is part of the defence the call
   * is for, and does not end it). From that touch the play is ours to attack, and the route strip
   * and the run-up guide are already your own pin's: a call to block would be stale, so it is not
   * said again in that rally. The owner's call (2026-12-27): keep the switch at every level, call
   * it, do not move the player. Null: not called now.
   */
  private switchCall(): string | null {
    const g = this.g;
    const due =
      !g.autoUser &&
      !this.userOff &&
      this.phase === 'live' &&
      this.servingSide === -1 &&
      this.rotation(1).oppositeLeft &&
      !this.home.pinsSwapped;
    if (!due) {
      this.switchDone = false;
      return null;
    }
    if (this.switchDone) return null;
    // which way you go: the opposite to the right (+x, facing the net), the outside at 2 to the left
    const slot = this.home.slotOf(g.me);
    const to = slot === 'OPP' ? 1 : slot === 'OH1' ? -1 : 0;
    if (!to) return null;
    const lt = g.ball.lastTouch;
    if ((lt?.side === 1 && lt.kind !== 'block') || g.me.pos.x * to >= MATCH.switchCall.across) {
      this.switchDone = true;
      return null;
    }
    return to > 0 ? 'Switch · block right' : 'Switch · block left';
  }

  /**
   * A flashback (X, the Mini Rally's) in a match: the score, the sets, the rotations, who is off,
   * the pins swapped and your numbers are the drill's and the simulation's, and go back with them.
   * The hall is drawn, not played: it is turned back to the ends of that moment (a change of ends
   * since then is taken back with the point that brought it), and the title and the line at the
   * top are said again as they stood then.
   */
  protected override rewound(): void {
    const g = this.g;
    g.events.emit('changeEnds', { ends: this.ends });
    g.hud.setTitle(this.title());
    g.hud.topCall(this.topSaid);
  }

  protected override sayJump(up: boolean): void {
    this.jumpUp = up;
    this.sayTop();
  }

  /**
   * Your place in the receiving team's order (FIVB 7.4): who you must stay behind, in front of and
   * beside until the serve is hit, and the first of them you are on the wrong side of now, if any.
   * Null: no order of yours to keep (we serve, you are off the court, or it is not you playing).
   *
   * The match calls the order on you only. Your team-mates and the other team stand on their
   * line-ups' places, which are in order in every rotation (tests/rotation.test.ts), and a
   * team-mate gives you a step (`TeamAI.inOrderWithUser`); a referee would call any pair.
   *
   * Before the whistle your team-mates are still walking to their places, across yours as often as
   * not: until then you are measured against where each will stand, from the whistle on against
   * where they are.
   */
  private userOrder(): {
    pos: CourtPos;
    held: { who: string; keep: Beside }[];
    wrong: { who: string; was: Beside; keep: Beside } | null;
  } | null {
    const g = this.g;
    if (g.autoUser || this.match.over || this.servingSide === 1 || this.userOff) return null;
    const rot = this.rotation(1);
    const spots: Record<CourtPos, Spot> = {};
    const names: Record<CourtPos, string> = {};
    const walking = this.phase === 'prepare';
    for (const [slot, a] of this.home.players) {
      const p = rot.posOfSlot(slot);
      spots[p] = walking && a !== g.me ? this.home.startSpot('receive', slot) : a.pos;
      names[p] = `the ${ROLE_NAME[a.role]} at ${p}`;
    }
    const pos = rot.posOfSlot(this.home.slotOf(g.me));
    const wrong = wrongSide(pos, spots, MATCH.orderFault.slack);
    return {
      pos,
      held: neighbours(pos).map((n) => ({ who: names[n.other], keep: n.keep })),
      wrong: wrong && { who: names[wrong.other], was: wrong.was, keep: wrong.keep },
    };
  }

  /**
   * The receivers' order still counts: from the walk back to your place until the serve is hit, or
   * under the trial rule until their server has tossed (`freeAtToss`).
   */
  private get orderCounts(): boolean {
    if (this.phase === 'prepare') return !this.g.userReturning;
    return this.phase === 'serve' && (!this.freeAtToss || this.tossAfter !== null);
  }

  /** the moment the order is judged, as the lines say it */
  private get orderUntil(): string {
    return this.freeAtToss ? 'their server tosses' : 'the serve is hit';
  }

  /** their toss has left the hand: under the trial rule the receivers' order is judged now, and is over */
  protected override tossed(): void {
    if (this.freeAtToss && this.servingSide === -1) this.callOrder();
  }

  /** you are out of order and it can still cost the point: what is wrong (`userOrder`) */
  private orderWarning(): { who: string; was: Beside; keep: Beside } | null {
    return this.orderCounts ? (this.userOrder()?.wrong ?? null) : null;
  }

  /**
   * The serve is hit (under the trial rule: tossed, `freeAtToss`): a receiver out of rotational
   * order then has lost the rally (FIVB 7.5.1), you included. The banner says OUT OF ROTATION and
   * a line says what it was, by the place and the
   * player, and what the place asks: nobody is to lose a point without being told why. (Until now
   * nothing called it: "you can be out of rotation in serve receive and nothing calls it", a
   * setter at 1 already at the net when the serve was hit. Play-test of #183, issue #186.)
   */
  private callOrder(): void {
    const o = this.userOrder();
    if (!o?.wrong) return;
    const w = o.wrong;
    this.blow(faultCall('OUT OF ROTATION', 1, this.g.me));
    this.g.hud.message(`You were ${w.was} ${w.who} · at ${o.pos} you stay ${w.keep} them until ${this.orderUntil}`, MATCH.say.fault);
  }

  /** your route is not on the score line while the next serve is yours: the keys pick the serve then */
  protected override get callText(): string {
    return this.userServing() ? '' : super.callText;
  }

  /** nor is the strip of your routes up, which names the number keys (it is back once the ball is tossed) */
  override routes(): RouteView | null {
    if (this.userServing()) return null;
    const v = super.routes();
    // the strip and its panel are the pin's you hit from: the left pin's for the opposite's first ball with the setter at 1 (`TeamAI.pinsSwapped`)
    const slot = v && this.home.pinsSwapped ? this.home.slotOf(this.g.me) : null;
    const key = slot ? this.home.keyOf(slot) : undefined;
    return v && (key === 'OH' || key === 'OPP') ? { ...v, position: key } : v;
  }

  /** why you are off the court, and when you go back on */
  private offLine(): string {
    return this.g.me.role === 'L'
      ? 'A middle is serving · you go back on when the serve is lost'
      : 'The libero is on for you · you go back on when you rotate to the front row';
  }

  /** your place in the order, in words */
  private place(): string {
    if (this.userOff) return 'off the court';
    const slot = this.home.slotOf(this.g.me);
    const pos = this.rotation(1).posOfSlot(slot);
    return `at ${pos}, ${PLACES[pos - 1]}`;
  }

  protected override title(): string {
    const n = this.match.bestOf;
    const length = n === 1 ? 'one set' : `best of ${n}`;
    return `Match · ${length} · ${LEVELS[this.g.settings.level].label} · ${this.g.me.stats.name} · ${this.place()}`;
  }

  protected override get userSlot(): Slot {
    return this.home.slotOf(this.g.me);
  }

  protected override get userPasses(): boolean {
    return !this.userOff && super.userPasses;
  }

  protected override userSpot(form: 'receive' | 'defense'): Spot {
    if (this.userOff) return this.benchSpot(1);
    return this.userServes ? this.serveStart() : super.userSpot(form);
  }

  /**
   * Your run this rotation, for the approach assist and the run-up guide: from the net in the
   * front row, from behind the 3 m line as the back-row outside (the pipe) or the back-row opposite
   * (the D). None while you hold no hitter's job (a middle who served and plays the back row for
   * that rally, a setter, a libero: `routesNow`) or are off the court: the assist then took a
   * player standing at the side onto the court, and a back-row middle in to the net for a quick.
   */
  protected override get userRun(): 'front' | 'back' | null {
    if (this.userOff || !this.plays) return null;
    return this.backRow(this.g.me) ? 'back' : 'front';
  }

  /** the quick is the front-row middle's: a middle who served and plays the back row for that rally does not run it */
  protected override get userQuicks(): boolean {
    return super.userQuicks && !this.backRow(this.g.me);
  }

  /**
   * In the back row nobody is told to block, and the attack is from behind the 3 m line: at the net
   * the Mini Rally's line would name a fault (a back-row block, an attack from the front zone).
   */
  protected override restHint(calls: string): string {
    const me = this.g.me;
    // until their serve is hit: the players your place keeps you in order with
    const order = this.orderCounts ? this.userOrder() : null;
    if (order) return `Hold your place until ${this.orderUntil}: ${order.held.map((h) => `${h.keep} ${h.who}`).join(' · ')}${calls}`;
    if (!this.backRow(me)) return super.restHint(calls);
    const play =
      me.role === 'L'
        ? `${kbd('E')} pass · ${kbd('RMB')} set/hands · no attack above the net`
        : `${kbd('E')} pass · ${kbd('LMB')} attack from behind the 3 m line · ${kbd('RMB')} set/hands`;
    return `Back row · ${kbd('WASD')} move · ${play} · ${kbd('X')} rewind · ${kbd('V')} camera${calls}`;
  }

  /** who is setting for us, by what they are (a middle who served holds the libero's place for that rally) */
  protected override setterName(a: Athlete): string {
    if (a === this.home.players.get('S')) return 'SETTER';
    return a.role === 'L' ? 'LIBERO' : a.stats.name.toUpperCase();
  }

  protected override updateScore(): void {
    const m = this.match;
    const serve = this.servingSide === 1;
    const sets = m.bestOf > 1 ? ` · sets ${m.setsHome} : ${m.setsAway}` : '';
    const point = m.matchPoint ? ' · MATCH POINT' : m.setPoint ? ' · SET POINT' : '';
    const shortSets = m.bestOf > 1 ? `  (${m.setsHome}-${m.setsAway})` : '';
    const whose = this.userServing() ? 'YOU SERVE' : serve ? 'your serve' : 'their serve';
    this.g.hud.setScore(
      `YOU ${this.scoreHome} : ${this.scoreAway} THEM${sets} · ${whose}${point}${this.callText}`,
      `${serve ? '● ' : ''}${this.scoreHome} : ${this.scoreAway}${serve ? '' : ' ●'}${shortSets}`,
    );
  }

  override canServe(a: Athlete): boolean {
    if (this.phase !== 'serve' || this.match.over || a !== this.server(this.servingSide)) return false;
    // yours: one toss (FIVB 12.4.2), once you are behind the line
    return a.isUser ? this.tossAfter !== null && !this.g.userReturning : true;
  }

  /**
   * The serve an AI server will hit next, decided as the point before ends (a jump serve
   * `AI.serve.jump` of the time, else its level's float, from the serving team's tuning, as in the
   * Mini Rally, which decides at the whistle), so the server
   * goes straight to where that serve starts from and is there for the whistle: by the end line for
   * a float (`MATCH.serverSpot`), a run-up back for a jump serve (`serveRoom`). A server
   * knows what they are going to serve before they take the ball.
   */
  private planServe(): void {
    if (this.match.over || this.userServes) return;
    const q = this.squad(this.servingSide);
    this.kindNext = serveKind(q.team.ai, this.g.rng);
    const line = q.team.lineUp;
    const by = MATCH.serverSpot;
    // (as far back as `ServerBrain.serve` starts that serve: the run-up of a jump serve or a jump float)
    const { back } = serveFrom(this.server(this.servingSide), this.kindNext);
    if (line) line.server = { x: by.x, z: by.z + back - SERVE.float.back };
  }

  protected override nextServe(): ServeKind {
    return this.kindNext;
  }

  /**
   * The whistle waits for both teams to be ready, as a referee does: the AI receivers on their
   * places, where they are in rotational order (FIVB 7.4; a team that has just served walks back
   * from where it defended, up to 7 m for an opposite who receives on the other side), an AI
   * server behind the end line, and the server's team-mates where they defend from, each within a
   * step of the spot (`AI.between.arrive`). (It did not wait for the server's team-mates: one
   * still far off when the ball was set up was put on its spot, a jump on screen, as a blocker
   * who had ended the rally in the far back corner was.) For at most `MATCH.timing.serverWait` s.
   * (You: until you have been walked there, `step`.)
   */
  protected override teamsSet(): boolean {
    if (this.t > MINI_RALLY.timing.prepare + MATCH.timing.serverWait) return true;
    const there = (a: Athlete, at: Spot) => Math.hypot(at.x - a.pos.x, at.z - a.pos.z) <= AI.between.arrive;
    const receivers = this.squad(-this.servingSide as Side).team;
    for (const [slot, a] of receivers.players) if (!a.isUser && !there(a, receivers.startSpot('receive', slot))) return false;
    const serving = this.squad(this.servingSide).team;
    for (const [slot, a] of serving.players) if (!a.isUser && !there(a, serving.startSpot('defense', slot))) return false;
    return true;
  }

  /** your serve is yours to hit: nobody serves it for you */
  protected override startServe(): void {
    if (!this.userServes) super.startServe();
  }

  /** an AI server's serve that never came is taken again; yours is theirs after `MATCH.serveClock` s (FIVB 12.4.4) */
  protected override serveLate(): void {
    if (!this.userServes) {
      // (the server thinks again: the same serve from the same start would be the same serve)
      this.planServe();
      super.serveLate();
      return;
    }
    // the eight seconds are for the hit, not the toss: a ball still in the air when they are up is too late
    if (this.t <= MATCH.serveClock) return;
    this.blow(faultCall('8 SECONDS', 1));
  }

  protected override deadTime(): number {
    if (this.match.over) return Infinity;
    return this.last?.set ? MATCH.timing.setBreak : super.deadTime();
  }

  protected override count(winner: Side): void {
    this.tally.point(winner, this.g.ball.lastTouch, this.userServes);
    const call = this.match.point(winner);
    this.last = call;
    // a new set starts from the line-up; a team that wins the serve back rotates
    if (call.set) for (const q of this.squads.values()) q.rot.reset();
    else if (call.sideOut) this.squad(winner).rot.rotate();
    if (call.changeEnds) this.turnEnds = true;
    this.scoreHome = this.match.home;
    this.scoreAway = this.match.away;
    this.servingSide = this.match.serving;
    // seated for the next serve at once: the walk back is to the places of the rotation it is served in
    this.seatForServe();
    this.planServe();
  }

  /**
   * A set point made the set's last score, not the 0 : 0 the next set starts at (the score line is
   * already the next set's): the rewind slider takes the point back from it (`scoreAt`), and a
   * flashback past it says the score goes back to 24 : 23, not 0 : -1
   */
  protected override pointScore(): [number, number] {
    const set = this.last?.set ? this.match.sets.at(-1) : undefined;
    return set ? [set.home, set.away] : super.pointScore();
  }

  protected override get pointEnds(): { over: boolean; changeCourts: boolean } {
    return { over: !!this.last?.set, changeCourts: this.turnEnds };
  }

  protected override announce(mine: boolean): void {
    const g = this.g;
    const call = this.last;
    const m = this.match;
    if (!call?.set) {
      super.announce(mine);
      return;
    }
    const kind = mine ? 'good' : 'bad';
    if (call.match) {
      const sets = m.sets.map((s) => `${s.home} : ${s.away}`).join(' · ');
      g.hud.showBanner(`MATCH · ${mine ? 'YOU WIN' : 'THEY WIN'} · ${sets}`, kind, MATCH.say.match);
      g.crowd(MATCH.crowd.match, mine);
      return;
    }
    const set = m.sets[m.sets.length - 1];
    g.hud.showBanner(`SET ${m.sets.length} · ${mine ? 'YOURS' : 'THEIRS'} · ${set.home} : ${set.away}`, kind, MATCH.say.set);
    g.crowd(mine ? MATCH.crowd.yourSet : MATCH.crowd.theirSet, mine);
  }

  /**
   * A swing that found no ball (`SimDrill.onMiss`): no touch, so nothing is called on it, and a
   * libero's set it missed is still the ball in the air. It is still a Miss in the player's timing,
   * of their attack or, a swing at their own toss, of their serve (`MatchStats`).
   */
  override onMiss(ev: ContactEvent): void {
    this.noteTouch(ev);
    super.onMiss(ev);
  }

  override onContact(ev: ContactEvent): void {
    // (first: the touch may end the point, a fault called on it, and it is counted before the point is)
    this.noteTouch(ev);
    super.onContact(ev);
    // a set held into a lift is graded a Miss too: a touch, and a fault, the point already ended on it
    if (ev.grade === 'Miss') return;
    const a = ev.athlete;
    const fault = this.phase === 'live' ? this.faultOf(ev) : null;
    // their serve is hit, and well: the receivers' order is judged now (the server's own fault at the hit comes first, FIVB 7.5.2)
    // (under the trial rule it was judged at the toss: `tossed`)
    if (ev.kind === 'serve' && !fault && a.side === -1 && this.phase === 'live' && !this.freeAtToss) this.callOrder();
    // a libero's overhand set from the front zone: the attack off it may not be above the net (FIVB 19.3.1.4)
    this.frontSet = ev.kind === 'set' && a.role === 'L' && Math.abs(a.pos.z) <= COURT.attackLine ? a.side : 0;
    if (!fault) return;
    this.blow(faultCall(fault, a.side, a));
  }

  /**
   * A touch, for the player's numbers of the match (`MatchStats` says what each one is).
   * It only counts: nothing here is read back into the play.
   */
  private noteTouch(ev: ContactEvent): void {
    const g = this.g;
    if (ev.athlete !== g.me) return this.tally.see(g.ball.lastTouch);
    const ctx = {
      first: g.judge.hitsBy === g.me.side && g.judge.hits === 1,
      rating: ev.kind === 'pass' || ev.kind === 'dig' ? ratePass(g, g.me.side).rating : 0,
      serving: this.serveIsMine(),
    };
    this.tally.graded(ev, ctx);
    // (a swing that found no ball leaves the ball's last touch as it was: nothing new to see)
    this.tally.see(g.ball.lastTouch, ev, ctx);
  }

  /**
   * The referee's call on a touch that only a rotation can make a fault:
   * - a serve hit from on or over the end line (FIVB 12.4.3);
   * - a back-row player or the libero completing a block (14.6.2, 19.3.1.3);
   * - an attack with the ball wholly above the net by the libero (19.3.1.2), off a libero's hand set
   *   from the front zone (19.3.1.4), or by a back-row player who took off in the front zone, the
   *   line included (13.3.3).
   * Called at the touch: the rules call an attack once it is over the net or touched by a blocker,
   * and no such ball comes back.
   */
  private faultOf(ev: ContactEvent): Fault | null {
    const a = ev.athlete;
    if (ev.kind === 'serve') return ev.footFault ? 'FOOT FAULT' : null;
    const back = this.backRow(a);
    if (ev.kind === 'block') return back ? 'BACK-ROW BLOCK' : null;
    if (ev.kind !== 'spike' && ev.kind !== 'tip') return null;
    if (!whollyAbove(ev.point.y, this.g.env.netTop)) return null;
    if (a.role === 'L') return 'LIBERO ATTACK';
    if (this.frontSet === a.side) return "ATTACK OFF THE LIBERO'S SET";
    return back && fromFrontZone(a) ? 'BACK-ROW ATTACK' : null;
  }

  override step(dt: number): void {
    const g = this.g;
    // the whistle waits until you are behind the line with the ball
    if (this.phase === 'prepare' && this.userServes && g.userReturning) this.t = 0;
    super.step(dt);
    // our first ball off their serve is over, or the next serve is theirs: with the setter at 1 each
    // pin's hitter is who stands there now (`TeamAI.pinsSwapped`), your routes and the setter's hitters with it
    if (this.home.pinsSwapped !== this.pinsSeen) {
      this.bindHitters();
      this.routesNow();
    }
    // your toss came down unhit: there is no second one (FIVB 12.4.2), and it is their point as the
    // ball touches the floor, as the Serve Drill calls it. (It waited for the ball to come to rest,
    // seconds later, or for the eight seconds: play-test, 2026-12-02.)
    if (this.phase === 'serve' && this.userServes && this.tossAfter === null && g.ball.events.some((e) => e.kind === 'floor')) {
      this.blow(faultCall('TOSS NOT HIT', 1));
    }
    this.sayTop();
    this.announceEnd();
  }

  /**
   * The match is over and its banner has had its moment (`MATCH.timing.endScreen`): say so, once,
   * with the result and the player's numbers. Whoever runs the game stops it there and shows them
   * (the end screen, src/ui/matchEnd.ts); the match itself only stops serving.
   *
   * Turned down: ending on the banner alone, as it did. The banner went after eight seconds and
   * the court stood still, with N to play again named only on the hint line, which is off unless
   * the player turns it on: it looked stuck (the owner's play-test, 2026-12-17). And a box score
   * of both teams in place of the player's own numbers: the owner picked "your game" of the three
   * end screens drawn.
   */
  private announceEnd(): void {
    if (this.ended || this.phase !== 'dead' || this.t < MATCH.timing.endScreen) return;
    const report = this.matchReport();
    if (!report) return;
    this.ended = true;
    this.g.events.emit('matchEnd', report);
  }

  override frame(dt: number): void {
    const g = this.g;
    // while the next serve is yours, from the end of the point before it until your toss, 1 2 3 pick
    // it (after the toss they are your calls again)
    const serving = this.userServing();
    if (serving) for (let i = 0; i < SERVE_KINDS.length; i++) if (g.keyPressed('Digit' + (i + 1))) this.pickServe(i);
    if (serving || this.userOff || this.match.over) {
      // no calls and no picks here, but the run-up guide is still drawn: with no run of yours it
      // takes its rings and its spot down (the last ball of a match left them closing on the screen)
      this.drawRun(dt);
      // the match is over: there is no ball left to call, and the strip is put away (it stayed up
      // under MATCH OVER with its last pick lit, your dump chip too). The next match draws it again
      if (this.match.over) g.hud.setCallSheet(null);
      return;
    }
    super.frame(dt);
  }

  /**
   * The next serve is yours and not tossed yet: the number keys (and the touch chips) pick it. From
   * the moment the point before it ends, not from when the ball is set up: for the 2.6 s the banner
   * shows the score line already says the serve is yours, and the keys called a route ("You can't
   * pick a different serve: the number keys change the pipe variation you run", play-test of #183,
   * issue #186).
   */
  userServing(): boolean {
    if (!this.userServes) return false;
    return this.phase === 'dead' || this.phase === 'prepare' || (this.phase === 'serve' && this.tossAfter !== null);
  }

  /** the serve coming, or in the air, is your own */
  serveIsMine(): boolean {
    return this.userServes && (this.phase === 'prepare' || this.phase === 'serve');
  }

  finished(): boolean {
    return this.match.over !== null;
  }

  /** the player's own numbers of the match now on (or the one just over), for its end screen */
  get stats(): MatchStats {
    return this.tally.stats;
  }

  /** the result and the player's numbers, once the match is over (null while it is on) */
  matchReport(): MatchReport | null {
    const m = this.match;
    if (m.over === null) return null;
    return {
      position: this.position,
      bestOf: m.bestOf,
      winner: m.over,
      setsHome: m.setsHome,
      setsAway: m.setsAway,
      sets: m.sets,
      stats: this.stats,
    };
  }

  private pickServe(i: number): void {
    const g = this.g;
    if (i === this.serveIdx) return;
    this.serveIdx = i;
    g.serveKind = this.serveKind;
    g.hud.message(`Serve ${i + 1}: ${SERVE[this.serveKind].name}`, MATCH.say.serve);
    // a jump serve starts further back (picked while the banner shows: you are walked there as the ball is set up)
    if (this.phase === 'dead') return;
    const s = this.serveStart();
    g.returnUser(s.x, s.z, 0);
  }

  override hint(): string {
    if (this.match.over) return `MATCH OVER · ${kbd('N')} play again`;
    if (this.userOff) return this.offLine();
    if (this.userServing() || this.serveIsMine())
      return `YOUR SERVE · ${kbd('1')} ${kbd('2')} ${kbd('3')} ${SERVE[this.serveKind].name} · ${kbd('Q')} toss, hold: higher · ${kbd('LMB')} hit`;
    const wrong = this.orderWarning();
    if (wrong) return `OUT OF ROTATION · get ${wrong.keep} ${wrong.who} before ${this.orderUntil}`;
    return super.hint();
  }

  /** N: a rally in play is served again; after the match, a new one */
  override restartRep(): void {
    if (this.match.over) this.newMatch();
    else super.restartRep();
  }

  override debugLines(): string[] {
    const turn = (side: Side) => `${this.rotation(side).turns}${this.rotation(side).setterFront ? ' (setter front)' : ''}`;
    return [...super.debugLines(), `rotation: you ${turn(1)} · them ${turn(-1)} · ends ${this.ends}`];
  }

  override teardown(): void {
    const g = this.g;
    g.benchUser(false);
    if (this.topSaid) g.hud.topCall(null);
    // the hall goes back the way it stands for every drill
    if (this.ends !== 1) this.turnHall(1);
    super.teardown();
  }
}
