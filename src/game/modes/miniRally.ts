import * as THREE from 'three';
import { AI, ASSIST, LEVELS, MINI_RALLY, SET_PICK, SPIKE_DRILL, type ServeKind } from '../../config';
import { tuningFor } from '../../core/level';
import { serveAim, serveKind } from '../../ai/server';
import { PASSERS, SLOT_ROLE, SLOTS, TeamAI, USER_SLOT, type SetterRead, type Slot } from '../../ai/team';
import { Athlete } from '../athlete';
import { aiStats } from '../body';
import {
  applyCalls,
  askFast,
  CALL_COLOR,
  callOptions,
  callSheet,
  callSpot,
  canAskFast,
  dumpOption,
  holdForHigh,
  passCall,
  passToUser,
  startCallRuns,
  stripKeys,
  syncRuns,
  worseCall,
  type CallHitters,
  type PassCall,
} from '../callRuns';
import type { ContactEvent } from '../contact';
import type { AiHost } from '../brains';
import type { Outcome } from '../judge';
import { attackHeight, BACKUP_TARGET, isQuick, laneFor, needsGoodPass, quickSpot, SET_PLAYS, type SetPlay } from '../plays';
import { rallyAttackPhase, type AttackTarget } from '../approachAssist';
import { backRowTakeoff } from '../backRowAttack';
import { solveApex } from '../../physics/solve';
import { wheelPlays } from '../playbook';
import type { RouteView } from '../routes';
import { semiPlay } from '../semiSystem';
import { laneApex } from '../setFlight';
import { DEFAULT_PICK, SETTER_KEYS, SetterCalls, type SetPick, type SetterKey } from '../setterCalls';
import type { ModeId } from './mode';
import { Flashback } from '../flashback';
import type { Snapshot } from '../snapshot';
import { kbd } from '../../core/kbd';
import type { GuideMark, RingMark } from './markers';
import { guideSpot, RunCue, runRings } from '../runCue';
import type { V3 } from '../../physics/ball';
import { Mode } from './mode';
import { faultCall, RallyRecord, type RefereeCall } from '../refereeCall';

export type Phase = 'prepare' | 'serve' | 'live' | 'dead';

/** the passers' call when their server tosses for a jump serve, at the top of the screen */
export const JUMP_CALL = 'Jump serve · step back';

/** a backup's set (the libero's) is a high ball to a pin */
const PIN_PICKS: readonly SetterKey[] = ['OH', 'OPP'];

/**
 * Mini rally: 6 v 6 with the user in their chosen position. AI team-mates and
 * opponents receive, set, attack, block and dig; points are won or lost.
 */
export class MiniRally extends Mode {
  readonly id: ModeId = 'rally';
  home!: TeamAI;
  away!: TeamAI;
  protected phase: Phase = 'prepare';
  protected t = 0;
  /** when this point's serve was tossed (sim time; null: no serve yet) */
  private tossT: number | null = null;
  /** the serve is coming: the next launch after this one (sim time) is its toss */
  protected tossAfter: number | null = null;
  servingSide: 1 | -1 = -1;
  /** how many times the serve has changed sides: each time another player would serve (`ServeCue.turn`). A match has a server of its own for each turn: none there */
  private turns = 0;
  scoreHome = 0;
  scoreAway = 0;
  private lastReceiverMsg: unknown = null;
  /** the ball our libero last called "MINE!" on (once per ball) */
  private mineFor: unknown = null;
  /** their jump serve has been called this rally */
  private jumpCalled = false;
  /** the jump-serve call is on the screen */
  private jumpCallUp = false;
  protected reason = '';
  override readonly refereed = true;
  /** the rally as the referees have it in mind, and the call that is ending it */
  private readonly rallyRecord = new RallyRecord();
  private called: RefereeCall | null = null;
  private userTouches = 0;
  /** the routes the user's position calls for themselves (keys 1-5), if it has any */
  protected plays: readonly SetPlay[] | null = null;
  /** the route you last called (keys 1-5): this ball's, or the next ball's when this one's is fixed (`TeamAI.callLocked`) */
  protected callIdx = 0;
  /** the calls the score line last showed (this ball's and the next's), to redraw it when the next comes on */
  private scoreCall = '';
  /** the user setter's pick (keys 1-4: outside, middle, opposite, pipe) and calls (the picked key again) */
  protected setterCalls = new SetterCalls();
  private callsFor: unknown = null;
  /** the hitters the user sets, by key (outside OH1, middle, opposite, pipe OH2) */
  private hitters: CallHitters = new Map();
  /** the pass to the user setter: off a HIGH! one the fast calls are off (a high ball), no middle; off a semi-system one each runs the set it allows */
  private pass: PassCall = 'in';
  private get outOfSystem(): boolean {
    return this.pass === 'out';
  }
  /** the first ball you called HELP on (said once) */
  private helpFor: unknown = null;
  /** the floor ring at the spot the user is setting to */
  private pickRing!: RingMark;
  /** the run-up guide: when to start your run and press jump for the attack coming to you */
  readonly runCue = new RunCue();
  /** ... and the take-off spot and the timing rings on the floor */
  private guide!: GuideMark;
  /** the flashback (#62): the last seconds of the rally, and the count (never put back itself) */
  private readonly flash = new Flashback();

  /**
   * Leaving the drill (another drill, or the menu): the timing rings go with it, and the circle
   * they close onto. Only the Spike Drill and the Mini Rally draw them (`runRings`), so rings left
   * closing stayed on screen, frozen, in the next drill (MatusGib, 2026-12-12).
   */
  teardown(): void {
    this.g.hud.runRings(null, null);
    this.g.hud.flashback(0);
    this.g.hud.flashTip(0);
    // (your eyes are your own again in the next drill)
    this.g.me.gaze = null;
    super.teardown();
    // your athlete leaves the rally's team: every drill plays at Pro
    this.g.me.ai = AI;
  }

  setup(): void {
    const g = this.g;
    this.tossT = null;
    this.tossAfter = null;
    // the level of play (LEVELS): the other team plays in that league, and so do your team-mates,
    // but for their pass and dig (YOURS_AT_PRO). Each team carries its own tuning (docs/adr/0018)
    this.home = new TeamAI(1, g, tuningFor(g.settings.level, 'yours'));
    this.away = new TeamAI(-1, g, tuningFor(g.settings.level, 'theirs'));
    this.home.opponents = this.away;
    this.away.opponents = this.home;
    this.home.onRead = (r) => this.setterCall(r);
    // both AI setters run plays (AI.plays): ours from your play wheel (your saved plays too), theirs
    // the built-in ones. Not ours when you are our setter: then the calls are yours
    this.home.playsOn = !this.userSetter;
    this.home.playPool = wheelPlays;
    this.away.playsOn = true;
    this.cast();
    this.bindHitters();
    this.pickRing = g.markers.ring(MINI_RALLY.ring.colour, MINI_RALLY.ring.size);
    this.pickRing.visible = false;
    this.guide = g.markers.approachGuide();
    g.hud.setTitle(this.title());
    this.plays = g.autoUser ? null : (SET_PLAYS[this.position] ?? null);
    this.callIdx = 0;
    this.servingSide = this.firstServe();
    this.clearFlashback();
    this.prepare(true);
    g.hud.message(
      this.plays
        ? `Play your position · win the point · 1-${this.plays.length} call your route · C see them`
        : 'Play your position · win the point',
      MINI_RALLY.say.intro,
      true,
    );
  }

  /** who is on the court: your five team-mates around you, and their six (a match has seven a side and seats them by its rotation) */
  protected cast(): void {
    const g = this.g;
    const userSlot = USER_SLOT[this.position];
    let seed: number = MINI_RALLY.cast.seed;
    for (const slot of SLOTS) {
      if (slot === userSlot) {
        if (g.autoUser) g.me.isUser = false;
        this.home.add(slot, g.me, !g.autoUser);
        continue;
      }
      const a = new Athlete(SLOT_ROLE[slot], 1, { stats: aiStats(SLOT_ROLE[slot], this.home.ai) });
      g.addAthlete(a, seed++);
      this.spawned.push(a);
      this.home.add(slot, a, false);
    }
    for (const slot of SLOTS) {
      const a = new Athlete(SLOT_ROLE[slot], -1, { stats: aiStats(SLOT_ROLE[slot], this.away.ai) });
      g.addAthlete(a, seed++);
      this.spawned.push(a);
      this.away.add(slot, a, false);
    }
  }

  /** the hitters you set when you are our setter, by key, as they are seated now: whoever hits from each pin (`TeamAI.attacker`) */
  protected bindHitters(): void {
    const g = this.g;
    this.hitters.clear();
    for (const [k, slot] of [
      ['OH', 'OH1'],
      ['MB', 'MB'],
      ['OPP', 'OPP'],
      ['PIPE', 'OH2'],
    ] as const) {
      const a = this.home.attacker(slot);
      const brain = a && !a.isUser ? this.home.brains.get(a)?.hitter : null;
      // a hitter whose call is a quick goes on the pass: in system the team's read of it, off a bad pass only when you ask them
      const read = (gm: AiHost) => this.home.passToSetter(gm) ?? (this.setterCalls.asksFast(k) ? passToUser(gm, this.g.me) : null);
      if (a && brain) this.hitters.set(k, { a, brain, read });
    }
    // your hitters run your calls (applyCalls, startCallRuns), never a fast set of their own off your pass
    if (this.userSetter) {
      applyCalls(this.hitters, this.setterCalls, false);
      this.setterCalls.canAsk = (k) => canAskFast(g, g.me, this.setterCalls, k);
      this.setterCalls.onAsk = (k) => askFast(g, g.me, this.hitters, this.setterCalls, k);
      this.setterCalls.canHold = (k) => holdForHigh(this.hitters, k);
    }
  }

  protected title(): string {
    return `Mini Rally · ${LEVELS[this.g.settings.level].label} · you are the ${this.g.me.stats.name}`;
  }

  /** who serves the first ball: they do */
  protected firstServe(): 1 | -1 {
    return -1;
  }

  /** the job you hold on our team */
  protected get userSlot(): Slot {
    return USER_SLOT[this.position];
  }

  /** you are one of the three who pass their serve */
  protected get userPasses(): boolean {
    return PASSERS.has(this.userSlot);
  }

  /** the set call for the next ball the setter gives you (0-based; 0 = your position's default) */
  selectCall(i: number): void {
    if (!this.plays || i < 0 || i >= this.plays.length) return;
    this.callIdx = i;
    const play = this.plays[i];
    this.home.userPlay = play;
    // (the setter has called this pass already: they set what they called, and yours is the next ball's;
    // calling again the route they are setting takes the next ball's call back, so it is this ball's)
    const next = this.home.queuedCall !== undefined ? ' · next ball' : '';
    this.g.hud.message(`Calling ${i + 1}: ${play.name}${next}`, MINI_RALLY.say.call);
    this.updateScore();
  }

  /** the route the setter sets you on this ball (an index into `plays`): your call, unless it is the next ball's */
  private get callOn(): number {
    const p = this.home.userPlay;
    const i = this.plays && p ? this.plays.indexOf(p) : 0;
    return i >= 0 ? i : this.callIdx;
  }

  /** the route you have called for the next ball while this one's is fixed, if any */
  private get callNext(): number | undefined {
    return this.home.queuedCall !== undefined ? this.callIdx : undefined;
  }

  /** your route on this ball (the hint and the score line say this one: it is what the setter sets) */
  protected get play(): SetPlay | null {
    return this.plays ? this.plays[this.callOn] : null;
  }

  /**
   * The run you make as a hitter the setter sets: 'front' from the net (an outside, a middle, an
   * opposite: you come off it as a ball to defend is played), null when you are no hitter (a
   * setter, a libero). A match goes by your place in its rotation: 'back' for the pipe and the D,
   * run from behind the 3 m line, and none while you hold no hitter's job or are off the court.
   */
  protected get userRun(): 'front' | 'back' | null {
    return SET_PLAYS[this.position] ? 'front' : null;
  }

  /** your run leaves the floor at least this far off the net (undefined: a front-row run, or none) */
  get takeoffBehind(): number | undefined {
    return this.userRun === 'back' ? backRowTakeoff() : undefined;
  }

  /** the user holds a job the setter sets (outside, middle, opposite; in a match the pipe and the D too) */
  private get hitter(): boolean {
    return this.userRun !== null;
  }

  /**
   * Our setter has read the pass. Out of system ("HIGH!": no quick, a called fast set goes
   * up high) is always called; in system only when your call needs the good pass (a quick, a go,
   * a fast back...), to say it is on. Off a semi-system pass the call is the set you run there
   * (semiPlay: "GO!" or "HUT!", "SHOOT!" or "BACK 1!", "NO QUICK" past the 3 m line), when it is a
   * fast one or not your call. After your own blocked attack it is HIGH! off any pass (`COVER_PLAY`). Shown in a bubble over the setter and shouted.
   */
  private setterCall(r: SetterRead): void {
    const g = this.g;
    // HELP called for you at the read (Settings: Auto help call): as if you had pressed H, which a
    // lesson does not silence either (your hitters must still wait for a high ball)
    if (r.setter === g.me && r.call === 'help') return this.callHelp();
    // a ball the setter can only get up (it never comes to the hands): no set, so no call
    if (r.bumps) return;
    // tutorial reps are a quiet court: no setter bubble (the lesson is one coach line)
    if (g.tutorial.active) return;
    if (!this.hitter) return;
    const play = this.play;
    let word: string;
    let sub: string;
    // (you were just blocked at a pin and your team covered it: your next ball is a high one, off any pass)
    const cover = !!this.home.coverPlay && (r.call === 'in' || r.call === 'semi');
    if (cover) {
      word = 'HIGH!';
      sub = 'off the cover';
    } else if (r.call === 'in') {
      if (!play || !needsGoodPass(play)) return;
      word = `${play.short.toUpperCase()}!`;
      sub = 'in system';
    } else if (r.call === 'semi') {
      const run = this.semiRun(r);
      if (this.position === 'MB') {
        word = run ? `${run.short.toUpperCase()}!` : 'NO QUICK';
        sub = run ? 'semi-system · only if you are up' : 'semi-system';
      } else {
        // (a high ball stays your high ball: nothing to call)
        if (!play || !run || (run === play && !needsGoodPass(run))) return;
        word = `${run.short.toUpperCase()}!`;
        sub = 'semi-system';
      }
    } else if (r.call === 'out') {
      word = 'HIGH!';
      sub = this.position === 'MB' ? 'out of system · no quick' : 'out of system';
    } else {
      word = 'HELP!';
      // (a HELP ball given to you says so: nobody else is going for it)
      sub = this.yourFreeBall ? 'YOUR BALL · bump it high or set a pin' : "can't get there · no set";
    }
    const s = r.setter;
    // (the 0.42 m a call's bubble sits over a head stays written in these callbacks: see MINI_RALLY in config)
    const call = cover ? 'out' : r.call;
    g.hud.call(this.setterName(s), word, sub, call === 'in' || call === 'semi' ? call : 'out', (out) =>
      out.set(s.rpos.x, s.rpos.y + s.height + 0.42, s.rpos.z),
    );
    g.events.emit('setterCall', { athlete: s, call });
  }

  /**
   * You can't get to the second ball (H, or called for you at the read): a team-mate takes it, your
   * hitters wait for a high ball, and you say so. Once per ball.
   */
  private callHelp(): void {
    const g = this.g;
    if (this.helpFor === g.ball.lastTouch) return;
    this.helpFor = g.ball.lastTouch;
    for (const k of SETTER_KEYS) holdForHigh(this.hitters, k);
    applyCalls(this.hitters, this.setterCalls, true);
    g.hud.call('YOU', 'HELP!', "can't get there", 'out', (out) => out.set(g.me.rpos.x, g.me.rpos.y + g.me.height + 0.42, g.me.rpos.z));
    g.events.emit('setterCall', { athlete: g.me, call: 'help' });
  }

  /**
   * Off this semi-system pass, the set you run (null: the middle, no quick from there). By the job
   * you hold and the pin you hit from, as the team sets it (`TeamAI.userCall`): in a match the
   * pipe's as the back-row outside, the left pin's as the opposite with the setter at 1.
   */
  private semiRun(r: SetterRead): SetPlay | null {
    const play = this.play;
    const key = this.home.keyOf(this.userSlot);
    return play && key ? semiPlay(key, play, r.at, 1) : null;
  }

  /** who is setting for us: the setter, or the libero backing up when the setter played the first ball */
  protected setterName(a: Athlete): string {
    return a === this.home.players.get('S') ? 'SETTER' : 'LIBERO';
  }

  /**
   * What the user's attack is heading for (the approach assist, `rallyAttackPhase`). On our pass:
   * the run's start of the route they called (or their position's), or, for a called quick or fast
   * set, the run to it from the pass, as the AI hitters plan theirs. Then any set to them.
   * A read: the run's key and whether you have been at its start are kept by the simulation step
   * (`trackRun`), so what the assist does never depends on whether the run-up guide is drawn.
   */
  userAttack(): AttackTarget | null {
    const at = this.attackPhase();
    if (!at) return null;
    const behind = this.takeoffBehind;
    if (at.phase === 'set') return { kind: 'ball', key: at.lt, behind };
    const g = this.g;
    const { play, lane } = this.yourCall();
    // off the net first: until you are near your run's start, the run is planned from there, not from
    // where you stand (from the net a fast set would be a jump on the spot)
    const key = this.runKey(at.lt, play);
    // (once you are at your start for this run, the run is on: running it takes you off the start,
    // and that must never send you back to it. MatusGib, 2026-12-11: on an inside ball the assist
    // "stops running too early", pulled back to the start 0.9 m into the run)
    if (at.defending || (this.atStartFor !== key && this.offYourStart(lane))) return { kind: 'start', x: lane.sx, z: lane.sz, key };
    if (play && isQuick(play)) {
      const ps = this.home.passToSetter(g);
      if (ps) return { kind: 'quick', spot: quickSpot(ps.x, 1, play.inFront), tTakeoff: ps.t, key };
    }
    // a fast set: where the setter's arc meets the hand, from where the pass meets the setter
    const fast = play && lane.apexAbove < SPIKE_DRILL.guide.fastSetApex ? this.expectedSet(lane, key) : null;
    return fast ?? { kind: 'start', x: lane.sx, z: lane.sz, key };
  }

  /**
   * Where the user's attack stands (`rallyAttackPhase`): a run to start ('start', also for a ball
   * we must defend: `defending`) or a set to them ('set'). Null: no attack of theirs. A read.
   */
  private attackPhase(): { phase: 'start' | 'set'; lt: object; defending: boolean } | null {
    const g = this.g;
    const me = g.me;
    if (g.autoUser) return null;
    const lt = g.ball.lastTouch;
    if (!lt || lt.kind === 'serve' || lt.kind === 'feed') return null;
    const home = this.home;
    // a ball we must defend, read as it is played (`TeamAI.situation`), coming down on our side
    const sit = home.situation;
    const toUs = g.ball.pos.z > 0 || g.ball.ensurePrediction(g.env).land.z > 0;
    const defending = toUs && (sit === 'theirHit' || sit === 'theirFree' || lt.kind === 'block');
    const phase = rallyAttackPhase({
      frontRowHitter: this.userRun === 'front',
      backRowHitter: this.userRun === 'back',
      playingIt: this.userSetsNext() || this.yourBackupSet || this.yourFreeBall,
      ourSide: lt.side === 1,
      touches: home.touches,
      overpass: home.overpass(g),
      byMe: lt.athlete === me,
      setForMe: home.setFor === me,
      setForThisTouch: home.setForTouch === lt,
      live: this.phase === 'live' && g.ballLive,
      defending,
      receiving: home.receiver === me,
    });
    return phase ? { phase, lt, defending } : null;
  }

  /**
   * Keep your run on its ball and call, once a simulation step (the end of `step`): a run is this
   * ball's and this call's, so a new call before the setter has called the pass is a new run,
   * planned and timed again; and once you are at your start for it, the run is on.
   * Here and not in `userAttack`: that is read on the frame too, by the run-up guide, and a latch
   * written there made the assist's run depend on whether the guide was drawn (review of #213).
   */
  private trackRun(): void {
    const at = this.attackPhase();
    if (at?.phase !== 'start') return;
    const { play, lane } = this.yourCall();
    const k = this.runKeyOf;
    if (!k || k.touch !== at.lt || k.play !== play) {
      // (the key a frame read for this run before this step is the one it keeps: `runKey`)
      this.runKeyOf = { touch: at.lt, play, key: this.nextKey };
      this.nextKey = {};
    }
    if (!at.defending && !this.offYourStart(lane)) this.atStartFor = this.runKeyOf!.key;
  }

  /**
   * The key of the run to `touch` on `play`: the same object while both are. A read: a call made on
   * the frame, before the next step has kept it (`trackRun`), gets the key that step will keep.
   */
  private runKey(touch: unknown, play: SetPlay | null): object {
    const k = this.runKeyOf;
    return k && k.touch === touch && k.play === play ? k.key : this.nextKey;
  }
  private runKeyOf: { touch: unknown; play: SetPlay | null; key: object } | null = null;
  /** the key the next new run gets (handed out by `runKey` before `trackRun` keeps it) */
  private nextKey: object = {};
  /** the run you have been at the start of (its run is on, wherever it takes you) */
  private atStartFor: object | null = null;

  /** you are still more than `ASSIST.approach.transitionNear` m from your run's start: go there first */
  private offYourStart(lane: { sx: number; sz: number }): boolean {
    const me = this.g.me;
    return Math.hypot(me.pos.x - lane.sx, me.pos.z - lane.sz) > ASSIST.approach.transitionNear;
  }

  /** your call (or your position's first) as you run it on this ball (off a semi-system pass, the set it allows: `TeamAI.userCall`) and its lane */
  private yourCall(): { play: SetPlay | null; lane: ReturnType<typeof laneFor> } {
    const play = this.home.userCall() ?? SET_PLAYS[this.position]?.[0] ?? null;
    return { play, lane: play?.lane ?? laneFor(this.position, 1) };
  }

  /** the set to `lane` off our pass (`key`), as the setter's arc will send it: where and when it meets your hand (null: the pass is not to the setter) */
  private expectedSet(lane: ReturnType<typeof laneFor>, key: unknown): AttackTarget | null {
    const g = this.g;
    const ps = this.home.passToSetter(g);
    if (!ps) return null;
    const from = { x: 0, y: 0, z: 0 };
    g.ball.ensurePrediction(g.env).posAt(ps.t, from);
    const y = attackHeight(g.me);
    return this.setMeets(from, ps.t, { x: lane.x, y, z: lane.z }, laneApex(lane, from, y), key);
  }

  /** a set not yet made, from `from` at `t` over `apex` to the hand at `at`: where and when it meets you */
  private setMeets(from: V3, t: number, at: V3, apex: number, key: unknown): AttackTarget {
    const contact = new THREE.Vector3(at.x, at.y, at.z);
    const arc = solveApex(from, contact, apex, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    return { kind: 'point', contact, tc: t + arc.T, key, behind: this.takeoffBehind };
  }

  /** the set the run-up guide times off our pass (`key`), whatever you are doing: your quick, your call, or the high ball off a pass called HIGH! Null: none can come */
  private comingSet(play: SetPlay | null, lane: ReturnType<typeof laneFor>, key: unknown): AttackTarget | null {
    const high = this.home.userHighSet(this.g);
    if (high) return this.setMeets(high.from, high.t, high.target, high.apex, key);
    if (play && isQuick(play)) {
      const ps = this.home.passToSetter(this.g);
      return ps && { kind: 'quick', spot: quickSpot(ps.x, 1, play.inFront), tTakeoff: ps.t, key };
    }
    return this.expectedSet(lane, key);
  }

  /** the run the run-up guide shows, worked out once per pass of ours, and again when the setter calls it HIGH! */
  private expected: { key: object; call: SetterRead['call'] | null; target: AttackTarget } | null = null;

  /**
   * The run the run-up guide shows (the take-off spot, the path from your run's start, the timing
   * rings), where that run starts, and whether you are still away from there. As our pass goes up it
   * is the set your call would get off it, timed off the pass, so the rings are closing before the
   * setter's touch; once a set is yours it is that ball. A set to someone else does not stop it: you
   * run your approach anyway, as every hitter does (it holds their block), and the rings play out.
   *
   * The same on every ball that can be set to you (the owner, 2026-12-28). It does not wait for you
   * to get to your run's start, and it does not say who the set goes to: a hitter runs on every pass,
   * so rings only for a set to you were turned down (and the setter picks as the ball reaches their
   * hands, after a fast set's run has begun). A pass nobody can set you off (HELP!, a dig that is
   * only got up, a middle on a HIGH! pass) shows your run's start alone.
   */
  runGuide(): { target: AttackTarget; from: { x: number; z: number }; away: boolean } | null {
    const g = this.g;
    const lt = g.ball.lastTouch;
    const home = this.home;
    // (once the point is over there is no run, not even one still playing out)
    if (g.autoUser || !lt || lt.kind === 'serve' || lt.kind === 'feed' || this.phase !== 'live' || !g.ballLive) {
      this.expected = null;
      return null;
    }
    const { play, lane } = this.yourCall();
    const from = { x: lane.sx, z: lane.sz };
    const attack = this.userAttack();
    if (lt.side !== 1 || lt.kind === 'block') {
      // a ball to defend: where your run starts, to go to now
      this.expected = null;
      return attack?.kind === 'start' ? { target: attack, from, away: false } : null;
    }
    if (attack?.kind === 'ball') return { target: attack, from, away: false };
    if (home.touches === 1 && attack) {
      const key = this.runKey(lt, play);
      const call = this.read?.call ?? null;
      let e = this.expected;
      // (a call only gets worse: a run timed for the set of a good pass is the high ball's now. And a
      // pass with no set to time yet is looked at again: the setter calls it a moment after it is played)
      const worse = !!e && e.call !== call && (call === 'out' || call === 'help');
      if (!e || e.key !== key || e.target.kind === 'start' || worse) {
        // (a key of its own when it is timed again, so the rings are planned again: `RunCue`)
        const at = e?.key === key ? {} : key;
        const none: AttackTarget = { kind: 'start', ...from, key };
        e = this.expected = { key, call, target: this.comingSet(play, lane, at) ?? none };
      }
      return { target: e.target, from, away: this.awayFor(e.key, lane) };
    }
    // the set went to someone else: your run plays out
    const e = this.expected;
    if (home.touches === 2 && lt.athlete !== g.me && e) return { target: e.target, from, away: this.awayFor(e.key, lane) };
    return null;
  }

  /** you have not been at the start of the run `key` yet, and are not there now */
  private awayFor(key: object, lane: { sx: number; sz: number }): boolean {
    return this.atStartFor !== key && this.offYourStart(lane);
  }

  /** the setter played our first ball and the second is the user's to set (the user is the libero) */
  private get yourBackupSet(): boolean {
    const me = this.g.me;
    return this.home.touches === 1 && this.home.secondBy === me && me !== this.home.players.get('S');
  }

  /** a ball that isn't the setter's to set (HELP, or a third ball nobody can attack) was given to the user */
  private get yourFreeBall(): boolean {
    return this.home.freeBall(this.g) === this.g.me;
  }

  /** the setter's read of the pass we are on, if they have called it */
  private get read(): SetterRead | null {
    const r = this.home.read;
    return r && r.touch === this.g.ball.lastTouch ? r : null;
  }

  /** as the teams are set up for a serve (a match turns the hall here after a change of ends, and tells you your place) */
  protected lineUp(): void {}

  /** where you stand for the serve */
  protected userSpot(form: 'receive' | 'defense'): { x: number; z: number } {
    return this.home.startSpot(form, this.userSlot);
  }

  protected prepare(first = false): void {
    const g = this.g;
    g.ballLive = false;
    g.ball.hide();
    g.judge.disarm();
    this.lineUp();
    const homeForm = this.servingSide === 1 ? 'defense' : 'receive';
    const awayForm = this.servingSide === -1 ? 'defense' : 'receive';
    this.home.serving = this.servingSide === 1;
    this.away.serving = this.servingSide === -1;
    // (after a point everyone on its feet walks the rest: only a straggler is put on its spot, as the serve goes: `straggle`)
    const keep = first ? 0 : Infinity;
    this.home.place(homeForm, keep);
    this.away.place(awayForm, keep);
    const spot = this.userSpot(homeForm);
    const me = g.me;
    if (first) g.placeUser(spot.x, spot.z, 0);
    else if (Math.hypot(me.pos.x - spot.x, me.pos.z - spot.z) > MINI_RALLY.slack) g.returnUser(spot.x, spot.z, 0, MINI_RALLY.walkBackMax);
    this.phase = 'prepare';
    this.t = 0;
    this.userTouches = 0;
    this.pass = 'in';
    // (after a point the calls were freed at its end, so what you picked since stays; a re-serve
    // in the middle of a rally frees them here)
    if (this.setterCalls.locked) this.setterCalls.nextBall(g.settings.keepSetPick);
    this.jumpCalled = false;
    g.hud.clearCall();
    this.updateScore();
  }

  /** the user sets for us (the setter, or the libero backing up): keys 1-4 pick the hitter */
  protected get userSetsKeys(): boolean {
    return !this.g.autoUser && (this.position === 'S' || this.position === 'L');
  }

  /** the user is our setter: their calls are the hitters' */
  protected get userSetter(): boolean {
    return !this.g.autoUser && this.position === 'S';
  }

  /** our first ball is in the air and the second is the user's (our setter, or the libero backing up) */
  userSetsNext(): boolean {
    return this.firstBallUp() && this.home.secondBy === this.g.me;
  }

  /** our first ball, played by a team-mate, is in the air: the second is still to be played (by the user, or by whoever the team sends) */
  private firstBallUp(): boolean {
    const g = this.g;
    const lt = g.ball.lastTouch;
    if (g.autoUser || !lt || lt.side !== 1 || lt.athlete === g.me || this.home.touches !== 1) return false;
    return lt.kind === 'pass' || lt.kind === 'dig' || lt.kind === 'free';
  }

  /** your route, for the score line: this ball's, and the next's once you have called it */
  protected get callText(): string {
    const n = this.callNext;
    const next = this.plays && n !== undefined ? ` · next: ${this.plays[n].name}` : '';
    this.scoreCall = `${this.callOn}/${n}`;
    return this.play ? ` · call ${this.callOn + 1}: ${this.play.name}${next}` : '';
  }

  protected updateScore(): void {
    const call = this.callText;
    // the bare score marks the serving side with ● on its side of the score, as a scoreboard's serve light does
    const serve = this.servingSide === 1;
    this.g.hud.setScore(
      `YOU ${this.scoreHome} : ${this.scoreAway} THEM · ${serve ? 'your serve' : 'their serve'}${call}`,
      `${serve ? '● ' : ''}${this.scoreHome} : ${this.scoreAway}${serve ? '' : ' ●'}`,
    );
  }

  frame(dt: number): void {
    const g = this.g;
    if (this.userSetsKeys) {
      const c = this.setterCalls;
      // the libero backing up calls nothing (a backup's set goes up high to a pin): the keys only pick
      c.canCall = this.userSetter;
      c.readKeys(this.keys);
      // H: you can't get to it. A team-mate takes the second ball, and your hitters wait for a high ball
      if (g.keyPressed('KeyH') && this.userSetsNext() && this.home.askHelp()) this.callHelp();
      if (c.takeLate()) g.hud.message('Too late to change it · they are committed', SET_PICK.late);
      const yours = this.userSetsNext();
      const oos = this.outOfSystem || !this.userSetter;
      const keys: readonly SetPick[] = this.userSetter ? stripKeys(c) : PIN_PICKS;
      // the hitter your set goes to: your pick, else the outside (the outside too when the pick is off)
      const to = c.target();
      // (off a bad pass the middle is on only once you asked them for the quick, in time)
      const noMiddle = oos && !c.asksFast('MB');
      const lit: SetterKey = to === 'DUMP' || !keys.includes(to) || (to === 'MB' && noMiddle) ? DEFAULT_PICK : to;
      // A front-row setter's dump is a pick of its own: it has no hitter and no ring. With our
      // first ball in the air and you too far off the net for it (`dumpOption`) it is off, as in
      // the Setter Drill: dimmed, and the strip lights where the ball will go. (It stayed lit,
      // and the ball went to the outside: found measuring the dump for #186.) Before the pass it
      // is not dimmed: where you wait for the serve says nothing about where you will set from.
      const noDump = this.firstBallUp() && to === 'DUMP' && keys.includes(to) && !dumpOption(c, g.me, g.env.netTop);
      const shown: SetPick = to === 'DUMP' && keys.includes(to) && !noDump ? to : lit;
      const late = this.userSetter && this.outOfSystem && noMiddle && !canAskFast(g, g.me, c, 'MB');
      const off: SetPick[] = [];
      if (late) off.push('MB');
      if (noDump) off.push('DUMP');
      g.hud.setCallSheet(callSheet(c, keys, shown, off, this.pinWho()));
      // the spot you are setting to, in the hitter's colour, while the ball is yours to set
      const show = yours && g.settings.hitterSpots && shown === lit;
      this.pickRing.visible = show;
      if (show) {
        const spot = callSpot(c, lit, oos);
        this.pickRing.place(spot.x, spot.z + SET_PICK.ring.back);
        this.pickRing.colour(CALL_COLOR[lit]);
        this.pickRing.fade(SET_PICK.ring.lit, dt);
      }
    }
    this.drawRun(dt);
    if (!this.plays) return;
    for (let i = 0; i < this.plays.length; i++) if (this.g.keyPressed('Digit' + (i + 1))) this.selectCall(i);
    // the ball the setter called is played out: your next-ball call is this ball's now
    if (this.scoreCall !== `${this.callOn}/${this.callNext}`) this.updateScore();
  }

  /**
   * The run-up guide (Settings), for your run (`runGuide`): the take-off spot, the path to it from
   * your run's start with the line to jump from, and the timing rings for a straight sprint from
   * where you are, or from your run's start while you are away from it (on the floor round your feet,
   * or round the crosshair in first person). With no run to time (a ball to defend, a pass nobody can
   * set you off), the spot is where your run starts.
   */
  protected drawRun(dt: number): void {
    const g = this.g;
    const me = g.me;
    const run = g.settings.runUpGuide ? this.runGuide() : null;
    const target = run?.target ?? null;
    const start = run && { ...run.from, away: run.away };
    const plan = this.runCue.update(me, target, g.simTime, () => g.ball.ensurePrediction(g.env), start);
    const rings = runRings(plan ? plan.tStart : -1, plan ? plan.tPress : -1, g.simTime, me.state === 'ground');
    const fp = g.rig.mode === 'fp';
    g.hud.runRings(rings.run, rings.jump, fp);
    this.guide.update(
      {
        spot: guideSpot(target, plan),
        from: run && plan ? run.from : null,
        plant: plan ? this.runCue.plant : null,
        feet: me.rpos,
        pulse: 0,
        urge: false,
        away: !!run?.away,
        untilRun: fp ? null : rings.run,
        untilJump: fp ? null : rings.jump,
      },
      dt,
    );
  }

  /** who hits at a pin, where it is not the job the pin is named for: the opposite at the left pin with the setter at 1 on their serve (`TeamAI.pinsSwapped`) */
  protected pinWho(): Partial<Record<SetterKey, string>> {
    return this.home.pinsSwapped ? { OH: 'OPP', OPP: 'OH' } : {};
  }

  /** your routes as a hitter, and the play our setter has called (the route strip and panel) */
  routes(): RouteView | null {
    if (!this.plays || this.g.autoUser) return null;
    const read = this.home.touches === 1 ? this.read : null;
    return {
      position: this.position as RouteView['position'],
      plays: this.plays,
      on: this.callOn,
      next: this.callNext,
      play: this.home.playView(),
      high: read?.call === 'out',
    };
  }

  /** F3: what each team is in the middle of (the AI's situation: `AI.sit`) */
  debugLines(): string[] {
    return [`situation: you ${this.home.situation} · them ${this.away.situation}`];
  }

  passTarget(a: Athlete) {
    const team = a.side === 1 ? this.home : this.away;
    const s = a.side;
    if (team.touches >= 2) {
      // third contact without an attack: a free ball over, deep into their court (the AI aims it
      // where it is hard to play: a deep corner, or short over the net)
      if (!a.isUser && a.state !== 'dive' && a.speed < team.ai.freeOver.aimSpeed) return team.freeOverTarget();
      const O = MINI_RALLY.freeOver;
      return { x: (this.g.rng.next() - 0.5) * O.width, y: O.y, z: -s * O.depth, apex: O.apex };
    }
    // an AI dive keeps the ball alive and no more: a bit up, toward the middle (a team-mate plays it)
    if (a.state === 'dive' && !a.isUser) return team.diveUpTarget(this.g.ball.pos);
    // a first ball goes to the setter target (or, played by the setter himself, high to the 3 m line)
    if (team.touches === 0) return team.firstBallTarget(a);
    // a second ball nobody could set: an AI player just keeps it up, somewhere a team-mate can get
    // to (never the same spot twice); yours goes up high behind the 3 m line, as you aimed it
    if (!a.isUser) return team.upTarget(this.g.ball.pos);
    return { x: BACKUP_TARGET.x * s, y: BACKUP_TARGET.y, z: BACKUP_TARGET.z * s, apex: BACKUP_TARGET.apex };
  }

  setOptions(a: Athlete) {
    // the user as setter: their hitters at their calls. As the libero backing up the setter (who
    // played the first ball) the set is out of system: high balls to the pins, no quick, no pipe
    const backup = a !== this.home.players.get('S');
    const call = backup ? 'out' : worseCall(this.pass, passCall(a.pos, a.side, this.home.ai.semiAs));
    const opts = callOptions(this.g, a, this.hitters, this.setterCalls, call === 'out');
    // a front-row setter (a match: the Mini Rally's is always back row) may dump it
    const dump = backup ? null : dumpOption(this.setterCalls, a, this.g.env.netTop);
    if (dump) opts.push(dump);
    return backup ? opts.filter((o) => o.key !== 'PIPE') : opts;
  }

  setPick(a: Athlete): SetPick | null {
    return a === this.g.me ? this.setterCalls.pick : null;
  }

  setPresses(a: Athlete): number {
    return a === this.g.me ? this.setterCalls.presses : 0;
  }

  /** the flashback is yours whenever you play (not the start screen's demo) */
  rewinds(): boolean {
    return !this.g.autoUser;
  }

  /** the setter picks any hitter; the libero, backing up, only the pins (a high ball) */
  setterPicks(): readonly SetPick[] | null {
    if (!this.userSetsKeys) return null;
    return this.userSetter ? stripKeys(this.setterCalls) : PIN_PICKS;
  }

  /**
   * The user setter calls a play on the wheel whenever the next ball is still to call: from the end
   * of a point, through their serve (until our pass), and in a rally from your set (or their touch)
   * until our next pass. The game never slows for it (`wheelSlows`): before the serve the server
   * waits while it is open; once the ball is in play only your set's own slow-mo slows anything.
   */
  playCalls(): SetterCalls | null {
    return this.userSetter && !this.setterCalls.locked ? this.setterCalls : null;
  }

  wheelSlows(): boolean {
    return false;
  }

  /** the key hint for the user's set (the call strip above it shows the hitters and calls) */
  private setterKeysHint(): string {
    const again = this.outOfSystem ? 'again: their fast set' : 'again: high';
    // (in the front row, a match: the dump is yours, and the line says its key as the Setter Drill's does)
    const dump = this.setterCalls.frontRow ? ` · ${kbd('5')} dump` : '';
    const pick = this.userSetter
      ? `${kbd('1')}-${kbd('4')} who · ${again}${dump}`
      : `${kbd('1')} ${this.pinWho().OH ?? 'OH'} ${kbd('3')} ${this.pinWho().OPP ?? 'OPP'}`;
    return `${kbd('RMB')} as it reaches your hands, release in the green · ${pick} · ${kbd('H')} help`;
  }

  canServe(a: Athlete): boolean {
    return this.phase === 'serve' && a.side === this.servingSide && !a.isUser;
  }

  hint(): string {
    const g = this.g;
    const me = g.me;
    if (this.home.receiver === me) return `YOUR BALL · ${kbd('E')} pass / dig (twice: dive)`;
    if (this.yourFreeBall)
      return this.home.touches === 1
        ? `YOUR BALL · the setter can't get there · ${kbd('E')} bump it high / ${kbd('RMB')} set a pin`
        : `YOUR BALL · nobody can attack it · ${kbd('E')} bump it over`;
    if (this.home.setFor === me && g.ball.lastTouch?.kind === 'set')
      return me.state === 'air'
        ? `hold/release ${kbd('LMB')} hit · tap = tip · twice = roll shot · ${kbd('LMB')}+${kbd('RMB')} = joust`
        : `SET TO YOU · ${kbd('Shift')}+${kbd('W')} approach · ${kbd('Space')} · hold/release ${kbd('LMB')}`;
    if (me.role === 'S' && this.home.touches === 1) return `Your set · ${this.setterKeysHint()}`;
    if (this.yourBackupSet) {
      const dug = this.g.ball.lastTouch?.athlete === this.home.players.get('S');
      return `YOUR SET · the setter ${dug ? 'dug it' : "can't get there"} · high ball to a pin · ${this.setterKeysHint()}`;
    }
    // the setter's call on the pass overrides the plan: off a bad pass everything goes up high
    const read = this.hitter && this.home.touches === 1 ? this.read : null;
    const who = read ? this.setterName(read.setter) : 'SETTER';
    if (read?.call === 'out') return `${who}: HIGH · out of system · ${me.role === 'MB' ? 'no quick this time' : 'wait for the high ball'}`;
    if (read?.call === 'semi') {
      const run = this.semiRun(read);
      if (me.role === 'MB')
        return `${who}: semi-system · ${run ? `run the ${run.short.toLowerCase()}, it may still come` : 'no quick this time'}`;
      return `${who}: semi-system · ${run ? `your ${run.short.toLowerCase()}` : 'your set'}`;
    }
    if (read?.call === 'help') return `${who}: HELP · they can't get to it · no set this time`;
    if ((this.userQuicks || (this.play && isQuick(this.play))) && this.home.passToSetter(g))
      return `QUICK · ${read ? 'in system · ' : ''}run in now · ${kbd('Space')} as the setter touches it · hold/release ${kbd('LMB')}`;
    const play = this.play;
    const fast = play && play.inFront === undefined && needsGoodPass(play);
    if (fast && this.home.touches === 1 && g.ball.lastTouch?.side === 1)
      return `${play.name.toUpperCase()} · ${read ? 'in system · ' : ''}start your approach as the setter touches it`;
    const calls = this.plays
      ? ` · ${kbd('1')}-${kbd(String(this.plays.length))} route · ${kbd('C')} routes`
      : this.userSetter
        ? ` · ${kbd('1')}-${kbd('4')} pick a hitter, again: their next set${this.phase === 'prepare' ? ` · ${kbd('C')} plays` : ''}`
        : '';
    return this.restHint(calls);
  }

  /** you are a middle: the quick off a pass in system is yours to run */
  protected get userQuicks(): boolean {
    return this.g.me.role === 'MB';
  }

  /** the line when nothing more particular is on: at the net the blocker's, anywhere else the keys */
  protected restHint(calls: string): string {
    if (Math.abs(this.g.me.pos.z) < MINI_RALLY.netHint) return `${kbd('RMB')} hands + ${kbd('Space')} block · ${kbd('V')} camera${calls}`;
    return `${kbd('WASD')} move · ${kbd('E')} pass · ${kbd('LMB')} attack · ${kbd('RMB')} block/set/hands · ${kbd('X')} rewind · ${kbd('V')} camera${calls}`;
  }

  restartRep(): void {
    this.prepare();
  }

  /** a point begins with its serve's toss */
  pointStart(): number | null {
    return this.tossT;
  }

  ballDead(): boolean {
    return !this.g.ballLive || super.ballDead();
  }

  /** a point is on: from its serve's toss until the ball is dead */
  countsIn(): boolean {
    return this.phase === 'live' || (this.phase === 'serve' && this.tossAfter === null);
  }

  /** their server has left the floor (or swung at a float's toss): the serve is about to be struck */
  private serverStriking(): boolean {
    for (const b of this.away.brains.values())
      if (b.job === 'serve' && (b.server.phase === 'air' || b.server.phase === 'done')) return true;
    return false;
  }

  /** six on court: a ball that drops is the user's rep only when it was theirs (the pass, the set to them, their set) */
  userBall(): boolean {
    const g = this.g;
    const me = g.me;
    const lt = g.ball.lastTouch;
    if (this.home.receiver === me || this.yourBackupSet || this.yourFreeBall) return true;
    if (this.home.setFor === me && lt?.kind === 'set' && lt.side === 1) return true;
    return me.role === 'S' && this.home.touches === 1 && lt?.side === 1;
  }

  step(dt: number): void {
    this.stepPoint(dt);
    // (after everything the step changed: the frame reads your run as the step leaves it)
    this.trackRun();
    // (last of all: the step is over, and the game as it stands is the one a flashback comes back to)
    this.keepForFlashback();
  }

  /**
   * The flashback (#62): the game is kept at the end of a step, the simulation's last word, so it is
   * put back between two steps and a rally put back plays on exactly as it did until you do something
   * different. Going back at the start of the next step (as it first did) played that step on the
   * moment you left first: a ball that landed in it was heard, whistled and scored before the game
   * went back.
   */
  private keepForFlashback(): void {
    const g = this.g;
    if (this.rewinds()) this.flash.keep(g.simTime, (last) => g.snapshot([this], [this.flash], last));
  }

  tapeMoments(): number[] {
    return this.flash.moments();
  }

  /** the slider (X) picked `t`: the game goes back there now, between two steps, in a rally, while the ball is dead or before a serve */
  rewindTo(t: number): void {
    const g = this.g;
    this.flash.ask(t);
    const back = this.flash.takeAsked(g.simTime);
    if (back) this.goBack(back.snap, back.ago);
  }

  /** back: the play, the ball and the score as they were, and what is on the screen with them */
  private goBack(snap: Snapshot, ago: number): void {
    const g = this.g;
    snap.restore();
    g.hud.flashback(this.flash.used, true);
    g.hud.message(`${ago.toFixed(1)} s back`, MINI_RALLY.say.call);
    g.hud.clearCall();
    this.rewound();
    g.hud.setStreak(this.streak);
    this.updateScore();
    g.events.emit('flashback', { t: g.simTime });
  }

  /**
   * Back at an earlier moment, what the screen shows of the game that is not in the snapshot (the
   * HUD, the hall) is said again as it stood then: here the passers' call of a jump serve (a match
   * has more: its hall, its title and its line at the top)
   */
  protected rewound(): void {
    this.g.hud.topCall(this.jumpCallUp ? JUMP_CALL : null);
  }

  /** the flashback starts again with nothing on its tape and none used (a new rally, a new match) */
  protected clearFlashback(): void {
    this.flash.clear();
    this.g.hud.flashback(0);
  }

  /**
   * Did your own mistake end the rally (#62)? Your touch was the last (a swing out, into the net or
   * the antenna, a shank, a lift), or a ball that was yours dropped. Not a team-mate's error, not a
   * stuff (their block the last touch), not your own serve.
   */
  private ownMistake(): boolean {
    const g = this.g;
    const me = g.me;
    const lt = g.ball.lastTouch;
    if (g.autoUser || !lt || (lt.kind === 'serve' && lt.athlete === me)) return false;
    if (lt.athlete === me) return true;
    if (lt.kind === 'block' && lt.side === -1) return false;
    return this.userBall();
  }

  /** the point: the serve, the rally, the calls and the words, and the dead ball */
  private stepPoint(dt: number): void {
    const g = this.g;
    this.t += dt;
    if (this.tossAfter !== null && g.ball.lastLaunchT > this.tossAfter) {
      this.tossT = g.ball.lastLaunchT;
      this.tossAfter = null;
      this.tossed();
    }
    this.home.autoHelp = g.settings.autoHelp;
    this.home.step();
    this.away.step();
    this.rallyRecord.see(g.ball.lastTouch);
    // "your ball" cue (once per ball), also for the second ball when the user backs up the setter
    const backup = this.yourBackupSet;
    const yours = this.home.receiver === g.me || backup || this.yourFreeBall;
    // your pick: locked in once our first ball is played, a fresh one after your set or once the ball is theirs
    const lt = g.ball.lastTouch;
    if (lt !== this.callsFor) {
      this.callsFor = lt;
      const mine = lt?.athlete === g.me;
      if (lt && this.setterCalls.touched({ mine, kind: lt.kind, ours: lt.side === 1 }, this.home.touches, g.settings.keepSetPick)) {
        // a pass for you to set: your hitters run your calls (the fast ones before your touch)
        this.pass = 'in';
        if (this.userSetter && !mine) this.pass = startCallRuns(g, g.me, this.hitters, this.setterCalls);
      }
    }
    // until the pass, your hitters line up for your calls
    if (this.userSetter && !this.setterCalls.locked) applyCalls(this.hitters, this.setterCalls, false);
    // a hitter who could not make their called run (still at the net from a block) waits for a high ball
    if (this.userSetter) syncRuns(this.hitters, this.setterCalls);
    if (yours && this.lastReceiverMsg !== g.ball.lastTouch) {
      this.lastReceiverMsg = g.ball.lastTouch;
      g.hud.message(backup ? 'Your set!' : 'Your ball!', MINI_RALLY.say.yours);
    }
    // the libero takes a free ball, or a ball off someone else (you too): it calls it
    const lib = this.home.players.get('L');
    const call = this.home.liberoCall;
    if (call && call === g.ball.lastTouch && call !== this.mineFor && lib && this.home.receiver === lib && !g.tutorial.active) {
      this.mineFor = call;
      g.hud.call(
        this.setterName(lib),
        'MINE!',
        'the libero takes it',
        'in',
        (out) => out.set(lib.rpos.x, lib.rpos.y + lib.height + 0.42, lib.rpos.z),
        MINI_RALLY.say.mine,
      );
    }
    // their server tosses for a jump serve: the passers call it and step back (only they do). The
    // call sits at the top of the screen, clear of the toss, and is gone once the server leaves the
    // floor: from then on a passer's eyes are on the ball (player report, 2026-11-22)
    if (this.home.jumpServe && !this.jumpCalled && this.phase === 'serve' && !g.tutorial.active) {
      this.jumpCalled = true;
      if (this.userPasses) {
        this.jumpCallUp = true;
        this.sayJump(true);
      }
    }
    if (this.jumpCallUp && (this.phase !== 'serve' || this.serverStriking())) {
      this.jumpCallUp = false;
      this.sayJump(false);
    }
    const marker = yours ? MINI_RALLY.marker.yours : MINI_RALLY.marker.other;
    g.ball.markerColor.setRGB(marker[0], marker[1], marker[2]);
    const T = MINI_RALLY.timing;
    switch (this.phase) {
      case 'prepare':
        if (this.t > T.prepare && !g.wheelOpen && this.teamsSet()) {
          this.home.straggle(this.servingSide === 1 ? 'defense' : 'receive', AI.between.keep);
          this.away.straggle(this.servingSide === -1 ? 'defense' : 'receive', AI.between.keep);
          // still over the net as the serve comes (their side is closed until it is struck): on your
          // spot, the camera with you (`placeUser`). (`userSpot`: in a match your place is the
          // rotation's, behind the end line when the serve is yours, at the side when you are off)
          if (g.me.pos.z * g.me.side < 0) {
            const spot = this.userSpot(this.servingSide === 1 ? 'defense' : 'receive');
            g.placeUser(spot.x, spot.z, 0);
          }
          this.phase = 'serve';
          this.t = 0;
          this.tossAfter = g.ball.lastLaunchT;
          this.rallyRecord.clear();
          g.events.emit('serveWhistle', { side: this.servingSide });
          this.startServe();
        }
        break;
      case 'serve':
        if (this.t > T.serveMax) this.serveLate();
        break;
      case 'live': {
        // service fault (the serving team played its own serve) and four-touch fault (FIVB rule 9.1)
        for (const team of [this.home, this.away]) {
          if (team.serveFault) {
            this.blow(faultCall('SERVE FAULT', team.side));
            return;
          }
          if (team.touches > MINI_RALLY.maxTouches) {
            this.blow(faultCall('FOUR TOUCHES', team.side));
            return;
          }
        }
        // nobody hits the ball twice in a row (9.1.1; a fourth hit is FOUR TOUCHES, whoever's: guidelines 28.14)
        const { twice } = this.rallyRecord;
        if (twice) {
          this.blow(faultCall('DOUBLE CONTACT', twice.side, twice));
          return;
        }
        // a rally has no time limit: it ends on a fault, the judge's call, or a ball that has come to rest
        if (g.ball.state.rest && this.t > T.rest) {
          const side = g.ball.pos.z > 0 ? 1 : -1;
          const { x, z } = g.ball.pos;
          this.blow(this.rallyRecord.call({ kind: 'in', side, x, z, winner: -side as 1 | -1, netTouch: false }, g.refSide));
        }
        break;
      }
      case 'dead':
        if (this.t > this.deadTime()) this.prepare();
        break;
    }
  }

  /** the serve's toss has left the hand (a match judges the receivers' order then, under its trial rule) */
  protected tossed(): void {}

  /** the passers' call of a jump serve goes up at the top of the screen, or comes down (a match has other lines for that place: it says which is up) */
  protected sayJump(up: boolean): void {
    this.g.hud.topCall(up ? JUMP_CALL : null);
  }

  /** the whistle: the serving team's server serves, at a spot their passers will find hard */
  protected startServe(): void {
    const g = this.g;
    const recv = this.servingSide === 1 ? this.away : this.home;
    const serving = this.servingSide === 1 ? this.home : this.away;
    // a jump serve or a float (at Pro a jump float), at the seams, the deep corners, short, the middle, at a passer (the
    // user too) or at the one their scouting says passes worst
    const passers = (['OH1', 'OH2', 'L'] as const).map((s) => recv.players.get(s)).filter((a) => a !== undefined);
    const kind = this.nextServe();
    const aim = serveAim(
      serving.ai,
      passers.map((a) => a.pos),
      recv.side,
      g.rng,
      kind === 'jump',
      serving.scout.weakest(passers)?.pos ?? null,
    );
    serving.serve(aim, kind, this.turns);
  }

  /** the whistle can go: both teams are ready (a match waits for a server still on the way back to the end line, and for the receivers to be on their places) */
  protected teamsSet(): boolean {
    return true;
  }

  /**
   * The serve the AI server hits: a jump serve `AI.serve.jump` of the time, else its level's float
   * (`serveKind`, the serving team's tuning), decided at the whistle (a match's server has it in
   * mind before: it waits where that serve starts from)
   */
  protected nextServe(): ServeKind {
    return serveKind((this.servingSide === 1 ? this.home : this.away).ai, this.g.rng);
  }

  /** the serve was not hit in `MINI_RALLY.timing.serveMax` s: it is taken again */
  protected serveLate(): void {
    this.prepare();
  }

  /** how long after a point the next is set up (s) */
  protected deadTime(): number {
    return MINI_RALLY.timing.dead;
  }

  onContact(ev: ContactEvent): void {
    const g = this.g;
    this.rallyRecord.see(g.ball.lastTouch);
    if (this.phase === 'serve' && ev.kind === 'serve') {
      this.phase = 'live';
      this.t = 0;
      g.ballLive = true;
    }
    if (ev.athlete === g.me && ev.grade !== 'Miss') this.userTouches++;
    // a set held too long: the referee calls a lift, the point is theirs; so is a block of their serve
    if (this.phase === 'live' && ev.fault)
      this.blow(faultCall(ev.fault === 'lift' ? 'LIFT' : 'BLOCKED THE SERVE', ev.athlete.side, ev.athlete));
  }

  onOutcome(o: Outcome): void {
    if (this.phase !== 'live') return;
    this.rallyRecord.see(this.g.ball.lastTouch);
    this.blow(this.rallyRecord.call(o, this.g.refSide));
  }

  /** the point is `winner`'s: the score, and who serves next (the winner) */
  protected count(winner: 1 | -1): void {
    if (winner === 1) this.scoreHome++;
    else this.scoreAway++;
    if (winner !== this.servingSide) this.turns++;
    this.servingSide = winner;
  }

  /** the score the point just counted made (yours first): the tape marks the point with it */
  protected pointScore(): [number, number] {
    return [this.scoreHome, this.scoreAway];
  }

  /** say whose point it was and why, and let the crowd hear it */
  protected announce(mine: boolean): void {
    const g = this.g;
    g.hud.showBanner(`${mine ? 'POINT YOU' : 'POINT THEM'} · ${this.reason}`, mine ? 'good' : 'bad');
    const C = MINI_RALLY.crowd;
    g.crowd(mine ? (this.reason === 'YOUR KILL' ? C.yourKill : C.yours) : C.theirs, mine);
  }

  /** the point just counted ended a set, and the teams change ends after it (a match) */
  protected get pointEnds(): { over: boolean; changeCourts: boolean } {
    return { over: false, changeCourts: false };
  }

  /** a referee blows: the rally is over, for what the call says. The first whistle is the only one */
  protected blow(call: RefereeCall): void {
    if (this.phase === 'dead') return;
    this.reason = call.words;
    this.called = call;
    this.endPoint(call.winner);
  }

  protected endPoint(winner: 1 | -1): void {
    const g = this.g;
    if (this.phase === 'dead') return;
    this.phase = 'dead';
    this.t = 0;
    g.ballLive = false;
    g.judge.disarm();
    // a fault the drill calls itself (four touches, a lift) leaves the ball in the air: the whistle has gone
    g.ball.callDead(g.simTime);
    // the next ball is a new one to call: the keys and the wheel open while the banner shows
    this.setterCalls.nextBall(g.settings.keepSetPick);
    this.count(winner);
    const [home, away] = this.pointScore();
    if (this.called) g.events.emit('call', { ...this.called, ...this.pointEnds });
    this.called = null;
    g.events.emit('point', { won: winner === 1, home, away });
    this.reps++;
    const mine = winner === 1;
    this.bumpStreak(mine);
    this.score = this.scoreHome;
    this.announce(mine);
    // your own mistake: a tip that you can go back and play it again (#62)
    if (!mine && g.settings.flashbackTip && this.ownMistake()) g.hud.flashTip(MINI_RALLY.flashback.tip);
    this.updateScore();
    // while the banner shows everyone jogs to where the next serve puts them (no jump into place
    // when it is set up, and no snap of the body to the net: each brain turns it)
    this.home.nextServe(winner === 1);
    this.away.nextServe(winner === -1);
  }
}
