import * as THREE from 'three';
import type { DrillSettings, PositionId, ServeKind } from '../../config';
import type { Emitter } from '../../core/events';
import type { Athlete } from '../athlete';
import type { AiHost, Brain } from '../brains';
import type { CallSheetView } from '../callRuns';
import type { ContactEvent } from '../contact';
import type { GameEvents } from '../gameEvents';
import type { Judge, Outcome } from '../judge';
import type { Snapshot } from '../snapshot';
import type { Tutorial } from '../tutorial';
import { drillBall } from '../attempt';
import type { DrillMarkers } from './markers';

export type ModeId = 'free' | 'spike' | 'block' | 'receive' | 'setter' | 'serve' | 'rally' | 'match';

export const MODE_INFO: Record<ModeId, { title: string; blurb: string }> = {
  free: { title: 'Free Play', blurb: 'A ball machine feeds you. Practise anything: spike, pass, block, set.' },
  spike: { title: 'Spike Drill', blurb: 'The setter sets you rep after rep. Timing, power and placement are scored.' },
  block: { title: 'Block Drill', blurb: 'An opposing hitter attacks. Read the set, move, time the block.' },
  receive: { title: 'Serve Receive / Dig', blurb: 'Pass serves and dig attacks to the setter target.' },
  setter: { title: 'Setter Drill', blurb: 'Run the offence: set your hitters and watch them finish.' },
  serve: {
    title: 'Serve Drill',
    blurb: 'Standing float, jump float or jump serve at a team in serve receive. Rated by the pass you force.',
  },
  rally: { title: 'Mini Rally', blurb: 'Six-a-side rallies in your chosen position. Win the point.' },
  match: { title: 'Match', blurb: 'Sets to 25 with real rotations: you serve, play front row and back row, and change ends.' },
};

/** can this position play this mode? All can, but a libero in the Spike Drill: they may not attack above the net (FIVB 19.3.1.2) */
export const playable = (id: ModeId, pos: PositionId): boolean => id !== 'spike' || pos !== 'L';

/** a mode id from outside the type system (URL, storage): own keys of MODE_INFO only */
export const isModeId = (v: unknown): v is ModeId => typeof v === 'string' && Object.hasOwn(MODE_INFO, v);

/**
 * The screen, as a drill writes on it. The HUD is one; a drill does not import it. (The drills
 * still say what to show, word for word. Reporting what happened and leaving the words to the
 * display is the next step of docs/adr/0010.)
 */
export interface DrillHud {
  /** the grade is drawn to one side, clear of the ball (a setter watching the set fly) */
  gradeAside: boolean;
  setTitle(t: string): void;
  /** `short` is the bare score a phone shows instead of the line (`3 : 5`) */
  setScore(t: string, short?: string): void;
  setStreak(n: number): void;
  setCallSheet(v: CallSheetView | null): void;
  showBanner(text: string, kind?: 'good' | 'bad' | 'neutral', dur?: number): void;
  /**
   * The flashback (#62): how often it was taken (the counter; 0 hides it). `taken`: just now (the
   * point's banner and the tip go, the counter counts up).
   */
  flashback(used: number, taken?: boolean): void;
  /** the tip at the bottom after your own mistake, for `dur` s: X rewinds */
  flashTip(dur: number): void;
  /** an `intro` line says what the drill is about: a phone leaves it out (the screen is for the court) */
  message(text: string, dur?: number, intro?: boolean): void;
  /** a call at the very top of the screen, clear of the ball, until `topCall(null)` (their jump serve, until the server leaves the floor) */
  topCall(text: string | null): void;
  go(): void;
  /**
   * The timing rings: s until the run ring meets its circle (start the run) and until the jump ring
   * does (press jump); null: that ring is not up. `onScreen` (first person): drawn round the
   * crosshair; either way the word (RUN, JUMP) pops as a ring meets the circle.
   */
  runRings(untilRun: number | null, untilJump: number | null, onScreen?: boolean): void;
  call(
    who: string,
    word: string,
    sub: string,
    kind: 'in' | 'semi' | 'out',
    anchor: ((out: THREE.Vector3) => THREE.Vector3) | null,
    dur?: number,
  ): void;
  clearCall(): void;
}

/**
 * What a drill may use of the game. It is everything a brain may use (`AiHost`), and what a drill
 * needs on top: the judge, the cast of athletes, the user's seat, the lesson, and the few parts of
 * the display it still writes to itself. The app's `Game` is one; a drill does not import it.
 */
export interface DrillHost extends AiHost {
  /** the player's toss sets off the run-up under it */
  readonly autoRun?: boolean;
  /** a drill with a rally in it says when the ball is in play: the brains only read it */
  ballLive: boolean;
  /**
   * The side along x the referee's stand is on (`Simulation.refSide`): +1 as the hall is built. A
   * match sets it as it changes ends, with the `changeEnds` event that turns the hall on the screen.
   */
  refSide: 1 | -1;
  readonly brains: ReadonlyMap<Athlete, Brain>;
  clearBrains(): void;
  readonly judge: Judge;
  addAthlete(a: Athlete, seed?: number, kitKind?: 'team' | 'coach'): unknown;
  removeAthlete(a: Athlete): void;
  /**
   * The whole game as it is now (the simulation: athletes, brains, ball, clock, random stream), and
   * the drill's own `state`, to be put back later (`Snapshot.restore`). Nothing drawn is in it, and
   * what `keep` names is held as it is, never put back. `last`: the one taken before it, whose
   * unchanged parts it shares.
   */
  snapshot(state: readonly object[], keep: readonly object[], last?: Snapshot | null): Snapshot;

  // ---- the user's seat
  readonly me: Athlete;
  /** a command key was pressed (`COMMAND_KEYS`: the calls, their block, the next feed). True once for each press */
  keyPressed(code: string): boolean;
  readonly settings: DrillSettings;
  /** the serve the user has picked: the Serve Drill sets it, the contact system reads it */
  serveKind: ServeKind;
  /** an autopilot plays the user's athlete (the start screen's demo) */
  readonly autoUser: boolean;
  /** set the user's body and camera facing (teleport) */
  placeUser(x: number, z: number, yaw: number): void;
  /** the user's athlete jogs back to a spot between reps */
  returnUser(x: number, z: number, yaw: number, maxT?: number): void;
  /** a drill should hold its next feed while this is true */
  readonly userReturning: boolean;
  /**
   * The player's athlete is off the court (a match: the libero is on for them, or they are the
   * libero and a middle is serving). Their stick and buttons do nothing until they are back on;
   * they still look where they like.
   */
  benchUser(off: boolean): void;
  /** the play wheel is open: a drill holds its next ball */
  readonly wheelOpen: boolean;
  readonly tutorial: Pick<
    Tutorial,
    | 'active'
    | 'step'
    | 'serving'
    | 'lesson'
    | 'holdingFeed'
    | 'holdingResult'
    | 'showPath'
    | 'urgeRun'
    | 'noteFeed'
    | 'noteContact'
    | 'noteRepEnd'
  >;

  // ---- what a drill still tells the display itself
  readonly events: Pick<Emitter<GameEvents>, 'emit'>;
  readonly hud: DrillHud;
  crowd(amount: number, cheer?: boolean): void;
  /** what the drill puts on the court for the player to read: it says what and where, the display draws it */
  readonly markers: DrillMarkers;
  readonly rig: { readonly mode: string; pitch: number };
  /** how each athlete is drawn right now (a replay poses them) */
  readonly views: {
    get(a: Athlete): { readonly root: { readonly visible: boolean; readonly position: { readonly x: number } } } | undefined;
  };
  readonly fx: { readonly replay: { readonly contact: THREE.Vector3 } };
}

/** A drill. Modes own their extra athletes and floor markers and clean them up. */
export abstract class Mode {
  abstract readonly id: ModeId;
  protected spawned: Athlete[] = [];
  /** extra lines for the F3 overlay */
  debugLines?(): string[];
  /** what this drill has put on the court (tools that compare what is drawn read it here) */
  get objects(): readonly unknown[] {
    return this.g.markers.objects;
  }
  score = 0;
  streak = 0;
  bestStreak = 0;
  reps = 0;

  constructor(
    protected g: DrillHost,
    protected position: PositionId,
  ) {}

  /** the command keys, as something that reads keys expects them (`SetterCalls.readKeys`) */
  protected readonly keys = { consumePress: (code: string): boolean => this.g.keyPressed(code) };

  abstract setup(): void;
  abstract step(dt: number): void;
  frame(_dt: number): void {}
  /** each frame of a replay (the simulation is frozen, the replay poses the scene): redraw overlays from it */
  replayFrame(): void {}
  onContact(_ev: ContactEvent): void {}
  /** a swing met no ball (`SimDrill.onMiss`): not a touch, the play goes on */
  onMiss(_ev: ContactEvent): void {}
  onOutcome(_o: Outcome): void {}
  abstract hint(): string;
  /** N key: restart / skip the current rep. `snap` puts the athlete on the ground at the start (tutorial Skip). */
  restartRep(_snap = false): void {}
  /** when the point now on (or the last one) began, in sim time: a held R replays it from there (null: no points here) */
  pointStart(): number | null {
    return null;
  }
  /**
   * No live play is going on (the ball is down or between reps): replays may be watched. Later than
   * `BallEntity.dead`, which is the moment the rally ends: a ball out of play is still recorded while
   * it bounces, until it is at rest.
   */
  ballDead(): boolean {
    const b = this.g.ball;
    return !b.active || b.state.rest;
  }
  /**
   * Paused now, play counts back in (`RESUME`): a point that counts is on, and coming back cold could
   * lose it. Practice plays on at once: the next rep is seconds away, and a wait before it is in the way.
   */
  countsIn(): boolean {
    return false;
  }
  /**
   * The ball in the air is the user's to play: if it comes down in their court with no attempt at
   * it, that is the rep they review (R). Drills with teammates who play the ball on narrow it down.
   */
  userBall(): boolean {
    return drillBall(this.g.ball.lastTouch, this.g.me.side);
  }
  passTarget?(a: Athlete): { x: number; y: number; z: number; apex: number };
  setOptions?(a: Athlete): import('../contact').SetOption[];
  /** what the user setter picked with a key: a hitter, or the dump (null: no key) */
  setPick?(a: Athlete): import('../setterCalls').SetPick | null;
  /** how many pick keys the user setter has pressed so far (SetterCalls.presses) */
  setPresses?(a: Athlete): number;
  /** the user sets in this drill: who they can pick now (the touch chips; the dump only from the front row). Null: they don't set */
  setterPicks?(): readonly import('../setterCalls').SetPick[] | null;
  /** X rewinds here (the Mini Rally's flashback, #62): the phone has a button for it */
  rewinds?(): boolean;
  /** the slider (X, #62): when the game was kept (sim time), oldest first, and go back to one of them now, between two steps */
  tapeMoments?(): number[];
  rewindTo?(t: number): void;
  /** the user is a hitter calling their own route (keys 1-5): the route strip and panel (C) show them. Null: no routes */
  routes?(): import('../routes').RouteView | null;
  /** your team's rotation between rallies (the Match): the small court map and the lines on the floor show it. Null: nothing to show */
  rotationView?(): import('../rotation').RotationView | null;
  /** the game slows while the play wheel is open (`ASSIST.playWheelSlow`); a mode that waits for it otherwise says no */
  wheelSlows?(): boolean;
  /** the user setter's calls while a play can still be called (before the pass): the play wheel opens on them */
  playCalls?(): import('../setterCalls').SetterCalls | null;
  /** the ball in flight is the user's to set (shows where to stand for it) */
  userSetsNext?(): boolean;
  /** what the user's attack is heading for: the approach assist runs them along the perfect run to it (null: no attack of theirs) */
  userAttack?(): import('../approachAssist').AttackTarget | null;
  canServe?(a: Athlete): boolean;
  /** a match: the next serve is the player's and not tossed yet, from the end of the point before it (the touch controls show TOSS and the serves to pick) */
  userServing?(): boolean;
  /** a match: the serve coming, or the one in the air, is the player's own (an autopilot serves it as it does in the Serve Drill) */
  serveIsMine?(): boolean;
  /** a game with an end has come to it (a match that is over: N starts another) */
  finished?(): boolean;
  /** a match that is over: its result and the player's own numbers, for the end screen (null while it is on) */
  matchReport?(): import('../matchStats').MatchReport | null;
  /** where you stand in the rotation, 1 to 6, in a drill where you pick it (a restart keeps it) */
  courtPlace?(): number | null;
  /** redraw the title and the score line (the first-run lesson shortens them, and has just ended) */
  refreshHud?(): void;
  /** the approach for the set in the air: where the feet go and when (the first-run lesson reads it) */
  approachLine?(): import('../tutorial').ApproachLine | null;

  teardown(): void {
    this.g.hud.setCallSheet(null);
    for (const a of this.spawned) this.g.removeAthlete(a);
    this.spawned = [];
    this.g.markers.clear();
    this.g.clearBrains();
  }

  protected bumpStreak(ok: boolean): void {
    this.streak = ok ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.g.hud.setStreak(this.streak);
  }
}
