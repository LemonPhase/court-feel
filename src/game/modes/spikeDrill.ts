import * as THREE from 'three';
import { COACH_TOSS, COURT, PLAYER, RUN_RINGS, SPIKE_DRILL, type PositionId } from '../../config';
import { R } from '../../physics/ball';
import { solveApex } from '../../physics/solve';
import { moveTo } from '../../ai/brain';
import { SetterBrain } from '../../ai/setter';
import { Athlete } from '../athlete';
import type { ContactEvent } from '../contact';
import { outcomeLabel, type Outcome } from '../judge';
import type { SetterKey } from '../setterCalls';
import {
  attackHeight,
  laneFor,
  quickSetFor,
  quickSpot,
  SETTER_SPOT,
  SETTER_TARGET,
  setterTouchY,
  type AttackLane,
  type SetPlay,
} from '../plays';
import type { ApproachLine } from '../tutorial';
import type { AttackTarget } from '../approachAssist';
import { planFromStart, plantOf, runRings } from '../runCue';
import { kbd } from '../../core/kbd';
import type { GuideMark, LineMark, ShadowMark, ZoneMark } from './markers';
import { Mode, type DrillHost } from './mode';
import { planApproach, planQuick, planToPoint, type ApproachPlan } from '../approach';
import { BlockerBrain } from '../../ai/blocker';
import { blockShadowOnCourt, HANDS_WIDTH, type HandSpan } from '../blockShadow';
import type { RouteView } from '../routes';
import { backRowTakeoff, fromFrontZone, whollyAbove } from '../backRowAttack';
import { PLACES } from '../rotation';
import { acrossRow, spikePlace, spikePlaceFor, type SpikePlace } from '../spikePlaces';

/** block practice: nobody, one blocker fronting your lane, or that blocker plus a middle closing */
export type BlockLevel = 0 | 1 | 2;
const BLOCK_NAMES = ['off', 'single', 'double'] as const;

interface Zone {
  name: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** opponent-court target zones (far side, z < 0) for a left-side attacker */
const ZONES: readonly Zone[] = SPIKE_DRILL.zones.pin;

/** target zones for where you attack from: mirrored for right-side attackers; a middle hits zone 1 or 5 */
function zonesFor(from: SetterKey | null): readonly Zone[] {
  if (from === 'MB') return SPIKE_DRILL.zones.middle;
  // (the setter's attack on two is hit right of the middle too)
  if (from === 'OPP' || from === null) return ZONES.map((z) => ({ ...z, x0: -z.x1, x1: -z.x0 }));
  return ZONES;
}

type Phase = 'intro' | 'feed' | 'live' | 'result';

/**
 * Spike drill: a coach tosses to the setter, the setter sets the user's lane,
 * the user approaches and attacks. Timing, power and placement are scored.
 *
 * Where you stand in the rotation (`SpikePlace`: picked on the start screen, and G for the other
 * row) decides the lanes: the front row's sets, the pipe or the D from behind the 3 m line, or the
 * other pin with the setter at 1. Turned down: a back-row switch for the outside and the opposite
 * alone, with no places. It gives the same sets, but not why the opposite is ever at the left pin,
 * and Serve Receive, where each rotation does start you somewhere else, would need a second picker.
 */
export class SpikeDrill extends Mode {
  readonly id = 'spike' as const;
  private setter: Athlete | null = null;
  private coach!: Athlete;
  /** the coach is still on the way to where they toss from */
  private coachAway = false;
  private phase: Phase = 'intro';
  private t = 0;
  private zone!: Zone;
  private zoneMarker!: ZoneMark;
  /** where your feet go: the plant spot (and, in the first-run lesson, the arrows to it) */
  private guide!: GuideMark;
  private line: ApproachLine = {
    tGo: -1,
    tPlant: -1,
    hold: 0,
    dirX: 0,
    dirZ: -1,
    yaw: 0,
    spot: { x: 0, z: 0 },
    start: { x: 0, z: 0 },
    plant: null,
  };
  private lastGrade: ContactEvent | null = null;
  private userTouched = false;
  /** you swung at this rep's set and have not met it */
  private whiffed = false;
  private tossed = false;
  /** the approach line's run is one the timing rings show (it gets to the ball) */
  private cued = false;
  private plannedFor: unknown = null;
  /** the hitting hand the run was planned for */
  private plannedHand = 0;
  /** what the user's attack is heading for this rep, once the drill has worked it out (`userAttack`) */
  private attack: AttackTarget | null = null;
  private tmp = { x: 0, y: 0, z: 0 };
  /** where you stand in the rotation, and what you attack from there (null: a libero, who has no attack; the start screen does not offer it) */
  private place: SpikePlace | null;
  /** the routes you call there (keys 1-5), if you have any */
  private get plays(): readonly SetPlay[] | null {
    return this.place?.plays ?? null;
  }
  private callIdx = 0;
  /** an approach planned before the set (quick / tempo balls) for the autopilot */
  earlyPlan: ApproachPlan | null = null;
  earlyFor: unknown = null;
  /** opposing block (key B): off / single / double */
  blockLevel: BlockLevel = 0;
  /** the setter gives every ball too tight (key T): tip it over the hands, or joust for it */
  tight = false;
  private blockers: { a: Athlete; brain: BlockerBrain }[] = [];
  /** the block's shadow on their floor: where a straight ball from your contact cannot go */
  private shadow!: ShadowMark;

  /**
   * The set of this rep: the call it was tossed for, until the next toss. A call made after the toss
   * is the next set's (as it says): before, the setter set the new call off a toss planned for the
   * old one, with the rings, the run and the block still the old call's.
   */
  private get play(): SetPlay | null {
    return this.rep ? this.rep.play : this.calledNow;
  }
  /** the call as it stands, for the next toss */
  private get calledNow(): SetPlay | null {
    return this.plays ? this.plays[this.callIdx] : null;
  }
  /** what this rep was tossed for: the call, and whether you attack it from the back row (null: not tossed yet) */
  private rep: { play: SetPlay | null; back: boolean } | null = null;
  /** this ball (before the toss: the next) is a back-row attack */
  private get back(): boolean {
    return this.rep ? this.rep.back : !!this.place?.back;
  }
  /** where the coach tosses from: out of the way of your run at the D, and of your view of the setter */
  private get coachSpot(): { x: number; z: number } {
    const { coach, coachLeft } = SPIKE_DRILL.cast;
    return this.back && this.position === 'OPP' ? coachLeft : coach;
  }
  /** this ball's run leaves the floor at least this far off the net (undefined: a front-row run) */
  get takeoffBehind(): number | undefined {
    return this.back ? backRowTakeoff() : undefined;
  }
  /** you took off in the front zone and hit it above the net, from the back row: the rep is a fault */
  private foul = false;
  /** the 3 m line, lit in the back row (put on the court the first time you are there) */
  private hotLine: LineMark | null = null;

  constructor(g: DrillHost, position: PositionId, at?: number | null) {
    super(g, position);
    this.place = spikePlaceFor(position, at);
  }

  /** the lane of the current set call (with tight sets on, its ball comes down on top of the net) */
  private get lane(): AttackLane {
    const lane = this.play?.lane ?? laneFor(this.position, 1);
    return this.tightNow ? { ...lane, z: SPIKE_DRILL.tight } : lane;
  }
  /** tight sets are for the net: a back-row attack keeps its own */
  private get tightNow(): boolean {
    return this.tight && !this.back;
  }

  private setTitle(): void {
    if (this.g.tutorial.active) {
      this.g.hud.setTitle('Spike Drill · Outside');
      return;
    }
    const block = this.blockLevel ? ` · block: ${BLOCK_NAMES[this.blockLevel]}` : '';
    // (at the position's own place the lane says it all)
    const p = this.place;
    const own = p?.at === spikePlaceFor(this.position)?.at;
    const where = !p || own ? '' : `at ${p.at}, ${PLACES[p.at - 1]} · `;
    this.g.hud.setTitle('Spike Drill · ' + where + this.lane.label + block + (this.tightNow ? ' · tight sets' : ''));
  }

  courtPlace(): number | null {
    return this.place?.at ?? null;
  }

  /**
   * G: the same player in the other row, three turns of the rotation away. For the next ball, once
   * this one is tossed. The routes start from the first, as they do in a new place in a Match.
   */
  private toggleRow(): void {
    const g = this.g;
    const now = this.place;
    if (!now) return;
    const next = spikePlace(this.position, acrossRow(now.at));
    if (!next) {
      g.hud.message(
        this.position === 'MB'
          ? 'Front row only · in the back row the libero is on for you'
          : 'Front row only · a back-row setter may not attack above the net',
        SPIKE_DRILL.say.row,
      );
      return;
    }
    this.place = next;
    this.callIdx = 0;
    const from =
      next.setterAt === 1 && !next.back
        ? `setter at 1: you hit from the ${next.key === 'OH' ? 'left' : 'right'} pin`
        : next.back
          ? 'take off behind the 3 m line'
          : 'at the net';
    const when = this.rep ? 'Next ball: ' : '';
    g.hud.message(`${when}${next.back ? 'Back' : 'Front'} row · ${from}`, SPIKE_DRILL.say.row);
    // (the target is for where you hit from; a ball already tossed keeps its own)
    if (!this.rep) this.pickZone();
    this.setTitle();
    this.updateScore();
    this.toStart();
  }

  /** not tossed yet: head to the run's start for what is called now, their block with you */
  private toStart(): void {
    if ((this.phase !== 'intro' && this.phase !== 'feed') || this.tossed) return;
    const g = this.g;
    const l = this.lane;
    if (Math.hypot(g.me.pos.x - l.sx, g.me.pos.z - l.sz) > SPIKE_DRILL.slack) g.returnUser(l.sx, l.sz, 0);
    this.placeBlockers();
  }

  /** B: cycle the opposing block off → single → double (the 3 is how many levels there are, not a number to tune) */
  cycleBlock(): void {
    this.setBlock(((this.blockLevel + 1) % 3) as BlockLevel);
  }

  /** T: every set tight on the net, with a blocker up for it, or the sets as they were */
  toggleTight(): void {
    if (this.back) {
      this.g.hud.message('Front row only · a set on top of the net is no ball for the back row', SPIKE_DRILL.say.row);
      return;
    }
    this.tight = !this.tight;
    if (this.tight && this.blockLevel === 0) this.setBlock(1);
    this.setTitle();
    this.g.hud.message(
      this.tight ? `Tight sets: ${kbd('LMB')} + ${kbd('RMB')} on the ball to joust` : 'Tight sets off',
      SPIKE_DRILL.say.block,
    );
  }

  setBlock(level: BlockLevel): void {
    this.blockLevel = level;
    this.ensureBlockers();
    this.placeBlockers();
    this.setTitle();
    this.updateScore();
    const what =
      level === 0 ? 'Block off' : level === 1 ? 'Block: single · hit around it' : 'Block: double · line or cross, or over the top';
    this.g.hud.message(what, SPIKE_DRILL.say.block);
  }

  /** spawn the two opposing blockers the first time the block is turned on */
  private ensureBlockers(): void {
    if (this.blockers.length || this.blockLevel === 0) return;
    const g = this.g;
    const B = SPIKE_DRILL.block;
    const specs: { role: PositionId; range: number; closeInside: number; seed: number }[] = [
      // a pin blocker fronting your lane, and a middle running to close next to them
      { role: 'OPP', ...B.pin },
      { role: 'MB', ...B.middle },
    ];
    for (const sp of specs) {
      const a = new Athlete(sp.role, -1);
      a.place(0, B.homeZ, Math.PI);
      g.addAthlete(a, sp.seed);
      this.spawned.push(a);
      const brain = new BlockerBrain(a, 0, sp.range);
      brain.closeInside = sp.closeInside;
      // the setter position attacks the coach's toss straight away: that is the ball to read
      brain.readFeed = this.position === 'S';
      // the hitter is you, whatever the set: it blocks you, not only the ball
      brain.setTo = () => g.me;
      g.setBrain(a, brain);
      this.blockers.push({ a, brain });
    }
  }

  /** each rep: the active blockers back at home facing you, the rest parked in the free zone */
  private placeBlockers(): void {
    const laneX = this.play?.inFront !== undefined ? quickSpot(SETTER_TARGET.x, 1, this.play.inFront).x : this.lane.x;
    const B = SPIKE_DRILL.block;
    this.blockers.forEach((b, i) => {
      const active = i < this.blockLevel;
      b.brain.enabled = active;
      b.brain.reset();
      b.a.endAction();
      if (active) {
        // (the pipe is hit in the middle of the net: the second stands beside the first, not in it)
        const beside = this.back && Math.abs(laneX) < B.middle.closeInside ? laneX + B.middle.closeInside : 0;
        b.brain.homeX = i === 0 ? laneX : beside;
        b.a.place(b.brain.homeX, B.homeZ, Math.PI);
      } else b.a.place(i === 0 ? -B.park.x : B.park.x, B.park.z, Math.PI);
    });
  }

  /** the blockers who are in play */
  private activeBlockers(): Athlete[] {
    return this.blockers.slice(0, this.blockLevel).map((b) => b.a);
  }

  /** where your contact will be (the set when it is up, otherwise the lane) */
  private contactPoint(out: { x: number; y: number; z: number }): void {
    const g = this.g;
    const me = g.me;
    const play = this.play;
    const quick = play?.inFront !== undefined;
    const spot = quick ? quickSpot(SETTER_TARGET.x, 1, play!.inFront) : this.lane;
    out.x = spot.x;
    out.y = attackHeight(me);
    out.z = spot.z;
    const lt = g.ball.lastTouch;
    const setUp = g.ball.active && lt && (lt.kind === 'set' || (this.position === 'S' && lt.kind === 'feed'));
    if (setUp) {
      const pred = g.ball.ensurePrediction(g.env);
      const tc = pred.descendThrough(out.y, g.simTime);
      if (tc > 0) pred.posAt(tc, out);
    }
  }

  /** redraw the block shadow from where the blockers are right now */
  private updateShadow(): void {
    const show = this.blockLevel > 0 && this.phase !== 'intro';
    if (show) this.contactPoint(this.tmp);
    this.drawShadow(show, this.tmp, show ? this.activeBlockers().map((a) => a.pos.x) : []);
  }

  /** during a replay: the shadow of the replayed block (where it is in the replay) from the replayed contact */
  replayFrame(): void {
    const xs: number[] = [];
    for (const a of this.activeBlockers()) {
      const v = this.g.views.get(a);
      // a blocker the replay hides was not there yet at this point of it
      if (v && v.root.visible) xs.push(v.root.position.x);
    }
    this.drawShadow(this.blockLevel > 0, this.g.fx.replay.contact, xs);
  }

  /** the shadow on their floor of hands at these x along the net, for a ball hit from `contact` */
  private drawShadow(show: boolean, contact: { x: number; y: number; z: number }, handsX: number[]): void {
    if (!show) {
      this.shadow.draw(null);
      return;
    }
    const spans: HandSpan[] = handsX.map((x) => ({ x0: x - HANDS_WIDTH / 2, x1: x + HANDS_WIDTH / 2 }));
    this.shadow.draw(
      blockShadowOnCourt(contact, spans, this.g.env.netTop + SPIKE_DRILL.block.handsAboveNet, COURT.halfWidth, COURT.halfLength),
    );
  }

  /** your routes and the one you are calling (the route strip and panel) */
  routes(): RouteView | null {
    const p = this.place;
    if (!p?.plays || !p.key || this.g.tutorial.active) return null;
    return {
      position: p.key === 'PIPE' ? 'OH' : p.key,
      // (a middle has no other row to change to)
      row: p.key === 'MB' ? undefined : p.back ? 'back' : 'front',
      plays: p.plays,
      on: this.callIdx,
      play: null,
      high: false,
    };
  }

  /** choose the set call for the next ball (0-based) */
  selectCall(i: number): void {
    if (!this.plays || i < 0 || i >= this.plays.length) return;
    this.callIdx = i;
    const g = this.g;
    this.setTitle();
    g.hud.message(`Next set: ${i + 1} · ${this.plays[i].name}`, SPIKE_DRILL.say.call);
    this.updateScore();
    this.toStart();
  }

  /**
   * Leaving the drill (another drill, or the menu): the timing rings go with it, and the circle
   * they close onto. Only the Spike Drill and the Mini Rally draw them (`runRings`), so rings left
   * closing stayed on screen, frozen, in the next drill (MatusGib, 2026-12-12).
   */
  teardown(): void {
    this.g.hud.runRings(null, null);
    super.teardown();
  }

  setup(): void {
    const g = this.g;
    const me = g.me;
    const cast = SPIKE_DRILL.cast;
    this.callIdx = 0;
    const lane = this.lane;
    g.placeUser(lane.sx, lane.sz, 0);
    // setter (unless the user is the setter: then the coach passes straight to you)
    if (this.position !== 'S') {
      const s = new Athlete('S', 1);
      s.place(SETTER_SPOT.x, SETTER_SPOT.z, Math.PI / 2);
      g.addAthlete(s, cast.seed.setter);
      this.spawned.push(s);
      this.setter = s;
      const b = new SetterBrain(s, SETTER_SPOT, Math.PI / 2);
      // the coach's toss is the setter's ball. A ball the hitter tosses up for themselves between
      // reps (Q: a serve toss is a feed too) is theirs: the setter waits at its spot for the coach
      b.shouldPlay = () => {
        const lt = this.g.ball.lastTouch;
        return !this.userTouched && lt?.kind === 'feed' && lt.athlete === this.coach;
      };
      b.call = () => {
        // a quick meets you at the top of your jump if you went with the setter's touch
        const play = this.play;
        if (play?.inFront !== undefined) {
          const q = quickSetFor(me, this.g.simTime, this.g.ball.pos, undefined, play.inFront);
          return this.tightNow ? { ...q, target: { ...q.target, z: SPIKE_DRILL.tight } } : q;
        }
        const target = this.lane;
        const y = attackHeight(me);
        return { target: { x: target.x, y, z: target.z }, apex: y + target.apexAbove, hitter: me };
      };
      g.setBrain(s, b);
    }
    // coach in the back of our court, tossing to the setter
    this.coach = new Athlete('OPP', 1);
    const spot = this.coachSpot;
    this.coach.place(spot.x, spot.z, cast.coach.yaw);
    g.addAthlete(this.coach, cast.seed.coach, 'coach');
    this.spawned.push(this.coach);
    this.coach.airIntent = 'neutral';

    this.zoneMarker = g.markers.zone();
    this.guide = g.markers.approachGuide();
    this.shadow = g.markers.blockShadow();
    this.pickZone();
    this.setTitle();
    this.updateScore();
    this.phase = 'intro';
    this.t = 0;
    // the tutorial speaks through the coach line; the drill's own intro (and its tip mention) stays down
    if (!g.tutorial.active) {
      const routes = this.plays ? ` · 1-${this.plays.length} call your route · C see them` : '';
      g.hud.message(
        this.position === 'MB'
          ? `Quick: run on the pass · jump as the setter touches it · hold LMB, release to hit${routes}`
          : this.plays
            ? this.back
              ? `Back row: take off behind the 3 m line · hold LMB, release to hit${routes}`
              : `Approach: Shift + W · plant: Space · hold LMB, release to hit${routes}`
            : 'Approach: Shift + W · plant: Space · hold LMB to wind up, release to hit',
        SPIKE_DRILL.say.intro,
        true,
      );
    }
  }

  private pickZone(): void {
    const prev = this.zone;
    // (a libero's lane, as the end-to-end run still plays it, is the pipe's)
    const zones = zonesFor(this.place ? this.place.key : 'PIPE');
    do this.zone = zones[Math.floor(this.g.rng.next() * zones.length)];
    while (prev && this.zone === prev && zones.length > 2);
    const z = this.zone;
    this.zoneMarker.set(z.x0, z.x1, z.z0, z.z1);
  }

  private updateScore(): void {
    if (this.g.tutorial.active) {
      // the mocks leave off the set call, the block and the target: one story
      const rep = this.phase === 'result' ? this.reps : this.reps + 1;
      this.g.hud.setScore(`${this.score} pts · rep ${rep}`);
      return;
    }
    const call = this.play ? ` · set ${this.callIdx + 1}: ${this.play.name}` : '';
    const block = this.blockLevel ? ` · block: ${BLOCK_NAMES[this.blockLevel]}` : '';
    this.g.hud.setScore(`${this.score} pts · rep ${this.reps}${call}${block} · target: ${this.zone.name}`);
  }

  hint(): string {
    const me = this.g.me;
    if (me.state === 'air' || me.action?.kind === 'windup')
      return `hold ${kbd('LMB')} = wind up (longer = harder) · release = hit · tap = tip · twice = roll shot · ${kbd('LMB')}+${kbd('RMB')} = joust`;
    if (me.state === 'load') return `release ${kbd('Space')} to jump`;
    const calls = this.plays ? ` · ${kbd('1')}-${kbd(String(this.plays.length))} route · ${kbd('C')} routes` : '';
    const block = ` · ${kbd('B')} block: ${BLOCK_NAMES[this.blockLevel]}${this.back ? '' : ` · ${kbd('T')} tight sets`}`;
    const row = this.routes()?.row ? ` · ${kbd('G')} back row` : '';
    if (this.back)
      return `${kbd('Shift')}+${kbd('W')} approach · ${kbd('Space')} plant behind the 3 m line${calls} · ${kbd('G')} front row${block} · ${kbd('N')} reset rep`;
    if (this.play?.inFront !== undefined)
      return `${kbd('Shift')}+${kbd('W')} run on the pass · ${kbd('Space')} jump with the setter's touch${calls}${block} · ${kbd('V')} camera · ${kbd('N')} reset rep`;
    return `${kbd('Shift')}+${kbd('W')} approach · ${kbd('Space')} plant & jump${calls}${row}${block} · ${kbd('V')} camera · ${kbd('N')} reset rep`;
  }

  restartRep(snap = false): void {
    this.endRep(null, true, snap);
  }

  step(dt: number): void {
    const g = this.g;
    const T = SPIKE_DRILL.timing;
    this.t += dt;
    // coach faces the setter, from the spot for the row you are in (a change of row: they jog over)
    const face = Math.atan2(-(SETTER_TARGET.x - this.coach.pos.x), -(SETTER_TARGET.z - this.coach.pos.z));
    this.coachAway = moveTo(this.coach, this.coachSpot.x, this.coachSpot.z, { face }) > PLAYER.walkBack.near;
    switch (this.phase) {
      case 'intro':
        // the lesson's welcome: no toss yet
        if (g.tutorial.holdingFeed()) {
          this.t = 0;
          break;
        }
        if (this.t > (g.tutorial.active ? T.lessonIntro : T.intro)) this.toPhase('feed');
        break;
      case 'feed': {
        if (g.userReturning || this.coachAway) {
          this.t = 0;
          break;
        }
        if (!this.tossed && this.t > T.toss) {
          this.coach.startAction('toss', g.simTime);
          this.tossed = true;
          this.rep = { play: this.calledNow, back: this.back };
        }
        if (this.tossed && this.t > T.release) {
          this.coach.endAction();
          this.feedBall();
          this.toPhase('live');
        }
        break;
      }
      case 'live': {
        const ball = g.ball;
        if (ball.state.rest || this.t > T.liveMax) this.endRep(null);
        break;
      }
      case 'result':
        // the lesson: the next toss waits until the coach's line about this rep has been read
        if (g.tutorial.holdingResult()) break;
        if (this.t > T.result) this.nextRep();
        break;
    }
    // approach ring: where your feet should be when you hit (fades once the set is up)
    const lane = this.lane;
    const me = g.me;
    const play = this.play;
    const quick = play?.inFront !== undefined;
    // fast sets (quicks, go / fast back) need the run to start before the set: plan them from the pass
    const early = !!play && (quick || lane.apexAbove < SPIKE_DRILL.guide.fastSetApex);
    const off = new THREE.Vector3();
    me.idealContact(off, new THREE.Vector3(0, 0, 0)).setY(0);
    const spot = quick ? quickSpot(SETTER_TARGET.x, 1, play!.inFront) : lane;
    // a back-row run leaves the floor as far behind the line as an AI's (`AI.backRow`): the D's ball,
    // 2 m off the net, would otherwise be met off a take-off 7 cm behind it
    const behind = this.takeoffBehind;
    this.line.spot.x = spot.x - off.x;
    this.line.spot.z = spot.z - off.z;
    this.line.start.x = lane.sx;
    this.line.start.z = lane.sz;
    // the timing rings: when a perfect approach would start, and when it plants. Every run is timed
    // off the coach's toss, before the set (where the setter's arc will meet you), so the rings are
    // closing as the toss goes up; a high ball is timed again off the set itself. (The setter
    // attacks the toss.)
    const lt = g.ball.lastTouch;
    const setter = this.position === 'S';
    const setUp = g.ball.active && lt && (lt.kind === 'feed' || (!early && !setter && lt.kind === 'set'));
    // (planned again for a hitting hand changed in Settings mid-rep: the take-off spot moved with it)
    if (setUp && (lt !== this.plannedFor || me.hand !== this.plannedHand) && me.state === 'ground') {
      this.plannedFor = lt;
      this.plannedHand = me.hand;
      const pred = g.ball.ensurePrediction(g.env);
      let plan: ApproachPlan | null = null;
      let to: Exclude<AttackTarget, { kind: 'start' }> | null = null;
      if (lt.kind === 'feed' && !setter) {
        const tSet = pred.descendThrough(setterTouchY(this.setter), g.simTime);
        if (tSet > 0) {
          pred.posAt(tSet, this.tmp);
          if (quick) {
            const spot = quickSpot(this.tmp.x, 1, play!.inFront);
            plan = planQuick(me, g.simTime, spot, tSet, 0, 0);
            this.attack = to = { kind: 'quick', spot, tTakeoff: tSet, key: lt };
          } else {
            // where and when the set will meet you (the setter's solved arc)
            const y = attackHeight(me);
            const contact = new THREE.Vector3(lane.x, y, lane.z);
            const v = { x: 0, y: 0, z: 0 };
            const arc = solveApex({ ...this.tmp }, contact, y + lane.apexAbove, { x: 0, y: 0, z: 0 }, v);
            plan = planToPoint(me, g.simTime, contact, tSet + arc.T, 0, 0, undefined, behind);
            // (a high ball's run is planned again off the set: the assist and the autopilot wait for it)
            to = { kind: 'point', contact, tc: tSet + arc.T, key: lt, behind };
            if (early) this.attack = to;
          }
        }
        if (early) {
          this.earlyPlan = plan;
          this.earlyFor = lt;
        }
      } else {
        plan = planApproach(me, pred, g.simTime, 0, 0, undefined, behind);
        this.attack = to = { kind: 'ball', key: lt, behind };
      }
      // you can't make it from where you stand: the rings keep the time of a run from its start, as in
      // the Mini Rally (`RunCue`), so every set of the drill has the same hint
      const reach = !!plan && plan.error < RUN_RINGS.miss;
      const timed = reach || !to ? null : planFromStart(me, this.line.start, to, g.simTime, () => pred);
      if (timed) plan = timed.plan;
      this.cued = reach || !!timed;
      if (plan) {
        const l = this.line;
        l.tGo = plan.tStart;
        l.tPlant = plan.tPress;
        l.hold = plan.hold;
        l.dirX = plan.dir.x;
        l.dirZ = plan.dir.z;
        l.yaw = plan.runYaw;
        // where that run plants: the line to jump from (the jump carries on to the spot)
        l.plant = timed?.plant ?? plantOf(me, plan, g.simTime);
      }
    }
    this.updateShadow();
  }

  refreshHud(): void {
    this.setTitle();
    this.updateScore();
  }

  /**
   * What the user's attack is heading for (the approach assist): the run's start until the drill
   * knows the set, then the set (a quick or a fast set from the toss). In the lesson only in the
   * reps the player drives (the coach runs them through the first; the lesson says what the assist
   * does); nothing for the setter, between reps, or once they have played it.
   */
  userAttack(): AttackTarget | null {
    const g = this.g;
    if ((g.tutorial.active && g.tutorial.step < 2) || this.position === 'S' || g.userReturning) return null;
    if (this.phase !== 'feed' && this.phase !== 'live') return null;
    if (g.ball.lastTouch?.athlete === g.me) return null;
    const lane = this.lane;
    return this.attack ?? { kind: 'start', x: lane.sx, z: lane.sz, key: null };
  }

  /** the approach for the set in the air (the first-run lesson reads it) */
  approachLine(): ApproachLine {
    return this.line;
  }

  frame(dt: number): void {
    this.zoneMarker.update(dt);
    const g = this.g;
    const teach = g.tutorial.active;
    const shown = g.settings.runUpGuide || teach;
    const rings = runRings(this.cued && shown ? this.line.tGo : -1, this.line.tPlant, g.simTime, g.me.state === 'ground');
    const fp = g.rig.mode === 'fp';
    g.hud.runRings(rings.run, rings.jump, fp);
    this.guide.update(
      {
        spot: shown ? this.line.spot : null,
        // the path of your run, on the floor from the start of the rep (the lesson shows it when it teaches it)
        from: (teach ? g.tutorial.showPath() : shown) ? this.line.start : null,
        plant: this.line.plant,
        feet: g.me.rpos,
        pulse: 0,
        urge: g.tutorial.urgeRun(),
        away: false,
        untilRun: fp ? null : rings.run,
        untilJump: fp ? null : rings.jump,
      },
      dt,
    );
    if (this.back && !teach) this.hotLine ??= g.markers.attackLine();
    if (this.hotLine) this.hotLine.visible = this.back;
    // one Outside set, block off: swallow the call, row and block keys until the lesson ends
    if (this.g.tutorial.active) {
      if (this.plays) for (let i = 0; i < this.plays.length; i++) this.g.keyPressed('Digit' + (i + 1));
      this.g.keyPressed('KeyB');
      this.g.keyPressed('KeyT');
      this.g.keyPressed('KeyG');
      return;
    }
    if (this.plays) {
      for (let i = 0; i < this.plays.length; i++) if (this.g.keyPressed('Digit' + (i + 1))) this.selectCall(i);
    }
    if (this.g.keyPressed('KeyB')) this.cycleBlock();
    if (this.g.keyPressed('KeyT')) this.toggleTight();
    if (this.g.keyPressed('KeyG')) this.toggleRow();
  }

  private feedBall(): void {
    const g = this.g;
    const from = { x: this.coach.pos.x - COACH_TOSS.hand.x, y: COACH_TOSS.hand.y, z: this.coach.pos.z - COACH_TOSS.hand.z };
    let target: { x: number; y: number; z: number };
    let apex: number;
    if (this.position === 'S') {
      // pass straight to the setter's attack spot
      const lane = this.lane;
      const y = attackHeight(g.me);
      target = { x: lane.x, y, z: lane.z };
      apex = y + lane.apexAbove + SPIKE_DRILL.feed.setterApexAbove;
    } else {
      target = { x: SETTER_TARGET.x, y: COACH_TOSS.targetY, z: SETTER_TARGET.z };
      apex = SETTER_TARGET.height + COACH_TOSS.apexAbove;
    }
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, target, apex, { x: 0, y: 0, z: 0 }, v);
    g.ball.launch(from, v, { x: -COACH_TOSS.spin, y: 0, z: 0 }, 0, g.simTime);
    g.ball.lastTouch = { athlete: this.coach, kind: 'feed', t: g.simTime, side: 1 };
    g.judge.arm(g.ball);
    this.userTouched = false;
    this.lastGrade = null;
    this.whiffed = false;
    this.foul = false;
  }

  onContact(ev: ContactEvent): void {
    if (ev.athlete !== this.g.me) return;
    this.userTouched = true;
    this.lastGrade = ev;
    if (ev.grade) this.g.tutorial.noteContact(ev.grade, ev.note ?? '');
    // (the referee's whistle: the rep is over)
    if (ev.fault === 'lift' && this.phase === 'live') this.endRep(null);
    if (this.phase !== 'live') return;
    // the referee's call of a Match (`Match.faultOf`), made as it is there: at the hit
    if (!this.back || (ev.kind !== 'spike' && ev.kind !== 'tip') || ev.grade === 'Miss') return;
    if (!whollyAbove(ev.point.y, this.g.env.netTop) || !fromFrontZone(ev.athlete)) return;
    this.foul = true;
    this.endRep(null);
    this.g.hud.message('You took off on or over the 3 m line · from the back row, jump behind it', SPIKE_DRILL.say.fault);
  }

  /**
   * A swing that met nothing counts only at a ball that was there for you to hit: the set (as the
   * setter, the coach's pass), before you have played it. A click during the toss leaves the ball
   * to the setter, and one after your hit leaves the hit as it was.
   */
  onMiss(ev: ContactEvent): void {
    if (ev.athlete !== this.g.me || this.phase !== 'live' || this.userTouched) return;
    if (this.g.ball.lastTouch?.kind !== (this.position === 'S' ? 'feed' : 'set')) return;
    this.whiffed = true;
    this.g.tutorial.noteContact('Miss', ev.note ?? '');
  }

  onOutcome(o: Outcome): void {
    if (this.phase !== 'live') return;
    this.endRep(o);
  }

  private endRep(o: Outcome | null, silent = false, snap = false): void {
    const g = this.g;
    if (silent) {
      this.nextRep(snap);
      return;
    }
    this.toPhase('result');
    this.reps++;
    const ev = this.lastGrade;
    const P = SPIKE_DRILL.points;
    const C = SPIKE_DRILL.crowd;
    let pts = 0;
    let label = 'NO ATTACK';
    let good = false;
    // the opposing block touched your ball: stuffed back onto our floor, or tooled off their hands
    const lt = g.ball.lastTouch;
    // (a spike that went round the antenna was out before their hands met it: that is no tool)
    const outWide = o?.kind === 'outside-antenna' && o.winner === -1;
    const blockTouch = this.blockLevel > 0 && lt?.kind === 'block' && lt.side === -1 && !outWide;
    let tooled = false;
    if (this.foul) label = 'BACK-ROW ATTACK';
    else if (ev && ev.grade !== 'Miss' && blockTouch) {
      if (o && o.kind === 'in' && o.side === 1) label = lt.joust ? 'JOUST LOST' : 'BLOCKED';
      else {
        tooled = true;
        pts += (ev.grade === 'Perfect' ? P.perfect : ev.grade === 'Good' ? P.good : P.other) + P.tooled;
        label = 'TOOLED';
      }
    } else if (ev && ev.grade !== 'Miss') {
      if (o) label = outcomeLabel(o, 1);
      // only a kill scores: into the net, out or off an antenna is their point, and a rep that ran
      // out of time with your ball uncalled won nothing (`SPIKE_DRILL.points`)
      if (o && o.kind === 'in' && o.side === -1) {
        pts += ev.grade === 'Perfect' ? P.perfect : ev.grade === 'Good' ? P.good : P.other;
        // (3.6: m/s to km/h, not a number to tune)
        const kmh = ev.speed * 3.6;
        pts += Math.max(0, Math.round(kmh - P.speedOver)) + P.kill;
        const z = this.zone;
        const inZone = o.x >= z.x0 - R && o.x <= z.x1 + R && o.z >= z.z0 - R && o.z <= z.z1 + R;
        if (inZone) {
          pts += P.onTarget;
          label = 'KILL · ON TARGET';
        } else label = lt?.joust ? 'JOUST WON' : 'KILL';
        good = ev.grade === 'Perfect' || ev.grade === 'Good';
      }
    } else if (ev || this.whiffed) {
      // (`ev` here is a lift, of a joust or a set held too long: a swing that met nothing is `whiffed`)
      label = ev ? 'LIFT' : 'WHIFF';
    }
    this.score += pts;
    if (!tooled) this.bumpStreak(good);
    g.hud.showBanner(
      pts > 0 ? `${label}  +${pts}` : label,
      good ? 'good' : tooled || (o && o.kind === 'in' && o.side === -1) ? 'neutral' : 'bad',
    );
    g.crowd(good ? (ev?.perfect ? C.perfect : C.good) : C.other, good);
    this.updateScore();
    g.tutorial.noteRepEnd(!!o && o.kind === 'in' && o.side === -1);
  }

  private nextRep(snap = false): void {
    const g = this.g;
    g.judge.disarm();
    // (the next rep is the call you have made now, from the row you are in now)
    this.rep = null;
    const lane = this.lane;
    const me = g.me;
    this.attack = null;
    g.ball.hide();
    if (this.setter) this.setter.place(SETTER_SPOT.x, SETTER_SPOT.z, Math.PI / 2);
    this.placeBlockers();
    this.pickZone();
    this.updateScore();
    // Skip puts them on the ground at the start. N jogs back, including after a landing.
    if (snap) g.placeUser(lane.sx, lane.sz, 0);
    else if (Math.hypot(me.pos.x - lane.sx, me.pos.z - lane.sz) > SPIKE_DRILL.slack || me.state !== 'ground')
      g.returnUser(lane.sx, lane.sz, 0);
    // N during the lesson's welcome must not toss the ball early
    if (g.tutorial.holdingFeed()) this.toPhase('intro');
    else this.toPhase('feed');
  }

  private toPhase(p: Phase): void {
    this.phase = p;
    this.t = 0;
    if (p === 'feed') {
      this.tossed = false;
      this.rep = null;
      this.line.tGo = this.line.tPlant = -1;
      this.cued = false;
      this.g.tutorial.noteFeed();
    }
  }
}

export { COURT };
