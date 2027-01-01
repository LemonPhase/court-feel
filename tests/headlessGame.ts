import * as THREE from 'three';
import { DEFAULT_SETTINGS, type LevelId, type PositionId, type ServeKind, type Settings } from '../src/config';
import type { ContactEvent } from '../src/game/contact';
import type { GameEvents } from '../src/game/gameEvents';
import { copyIntent, takeKey, type Intent } from '../src/game/intent';
import { NO_MARKERS } from '../src/game/modes/markers';
import type { DrillHost, DrillHud, ModeId } from '../src/game/modes/mode';
import { createMode } from '../src/game/modes/registry';
import type { SimulationHooks } from '../src/game/simulation';
import { Snapshot } from '../src/game/snapshot';
import { scene } from './scene';

/** the timing rings as the drill last drew them (null: hidden) */
export interface HudRings {
  run: number | null;
  jump: number | null;
}

/** a referee's whistle: for the serve, or ending a rally (`GameEvents.call`) */
export type RefereeEvent = { t: number } & (
  ({ type: 'serveWhistle' } & GameEvents['serveWhistle']) | ({ type: 'call' } & GameEvents['call'])
);

/** a HUD nobody reads: every line a drill writes is kept, so a test can ask what was said, and the rings as last drawn */
function silentHud(said: string[], rings: HudRings): DrillHud {
  const say =
    (what: string) =>
    (...args: unknown[]): void => {
      said.push(`${what} ${args.filter((a) => typeof a === 'string' || typeof a === 'number').join(' ')}`.trim());
    };
  return {
    gradeAside: false,
    setTitle: say('title'),
    setScore: say('score'),
    setStreak: say('streak'),
    setCallSheet: () => {},
    showBanner: say('banner'),
    flashback: (used: number, taken?: boolean) => said.push(`flashback ${taken ? 'taken ' : ''}${used}`),
    flashTip: (dur: number) => dur > 0 && said.push('flashback tip'),
    message: say('message'),
    go: say('go'),
    runRings: (run: number | null, jump: number | null) => {
      rings.run = run;
      rings.jump = jump;
    },
    call: say('call'),
    clearCall: () => {},
    topCall: (text: string | null) => said.push(text ? `topCall ${text}` : 'topCall off'),
  };
}

/** no lesson is being taken */
const NO_LESSON: DrillHost['tutorial'] = {
  active: false,
  step: 0,
  serving: false,
  lesson: 'spike',
  holdingFeed: () => false,
  holdingResult: () => false,
  showPath: () => false,
  urgeRun: () => false,
  noteFeed: () => {},
  noteContact: () => {},
  noteRepEnd: () => {},
};

export interface HeadlessOptions {
  /** the level of play: the Mini Rally plays Pro and a match the default level (Club) unless a test picks one */
  level?: LevelId;
  /** the player's athlete is played by a brain, as the app's `autoUser` (an all-AI game) */
  autoUser?: boolean;
  /** the player's toss sets off the run-up and the jump under it, as in the app (`Game.autoRun`); without it they run and jump by their own keys */
  autoRun?: boolean;
  /** the Spike Drill: your place in the rotation (none: the position's own) */
  at?: number;
  /** told of every touch and call, after the game's own log, and of the ball on the floor, the net or a post, and a float breaking */
  watch?: Partial<Pick<SimulationHooks, 'contact' | 'aiContact' | 'outcome' | 'ballEvent' | 'floatBreak'>>;
}

/**
 * A whole game with nobody watching: a real simulation, a real drill and one player in seat 0,
 * with no renderer, no DOM, no HUD and no camera. It is what `Game` is to a drill (`DrillHost`),
 * cut down to what the play needs. The player has the settings a new player has (`settings`: the
 * assists are on), and their hands do nothing: the seat plays the intent it holds every frame, which
 * is nothing held and a look that stays where the drill last turned it. A test that wants hands
 * gives them to `frame`, or changes what the seat holds (`seat.intent`). Either way a press is made
 * once: after a frame the seat holds on to the stick, the buttons still down and the look, not to
 * the presses and releases.
 */
export function headlessGame(id: ModeId, pos: PositionId, seed = 2024, o: HeadlessOptions = {}) {
  const said: string[] = [];
  const rings: HudRings = { run: null, jump: null };
  const touches: string[] = [];
  const outcomes: string[] = [];
  const referees: RefereeEvent[] = [];

  // (the Mini Rally plays at Pro unless a test picks its level. A match plays at the level a new
  // player starts at, `DEFAULT_SETTINGS.level` (Club): the match a player gets by default)
  const settings: Settings = { ...DEFAULT_SETTINGS, level: o.level ?? (id === 'match' ? DEFAULT_SETTINGS.level : 'pro') };
  const s = scene({
    seed,
    hooks: {
      aimAssist: () => settings.aimAssist,
      setAssist: () => settings.setAimAssist,
      aimTargetFor: (a, out) => (a.isUser ? out.set(a.pos.x, 0, -a.side * 6) : out.copy(a.aiAim)),
      contact: (ev: ContactEvent) => {
        touches.push(`${sim.simTime.toFixed(4)} ${ev.athlete.role}${ev.athlete.side === 1 ? 'H' : 'A'} ${ev.kind} ${ev.grade}`);
        o.watch?.contact?.(ev);
      },
      aiContact: (a, kind, speed) => {
        touches.push(`${sim.simTime.toFixed(4)} ${a.role}${a.side === 1 ? 'H' : 'A'} ${kind} ai`);
        o.watch?.aiContact?.(a, kind, speed);
      },
      outcome: (out) => {
        outcomes.push(`${sim.simTime.toFixed(4)} ${out.kind} ${out.side}`);
        o.watch?.outcome?.(out);
      },
      ballEvent: (e) => o.watch?.ballEvent?.(e),
      floatBreak: (strength) => o.watch?.floatBreak?.(strength),
    },
  });
  const { sim } = s;
  const me = s.athlete(
    pos,
    1,
    { x: -3.2, z: 4.5, yaw: 0 },
    { user: { autoJumpSet: () => settings.autoJumpSet, approachAssist: () => settings.approachAssist, autoRun: () => o.autoRun ?? false } },
  );
  const seat = sim.seatOf(me)!;

  const host: DrillHost = {
    get simTime() {
      return sim.simTime;
    },
    rng: sim.rng,
    ball: sim.ball,
    env: sim.env,
    contact: sim.contact,
    get athletes() {
      return sim.athletes;
    },
    get ballLive() {
      return sim.ballLive;
    },
    set ballLive(live: boolean) {
      sim.ballLive = live;
    },
    get chase() {
      return sim.chase;
    },
    get refSide() {
      return sim.refSide;
    },
    set refSide(side: 1 | -1) {
      sim.refSide = side;
    },
    setBrain: (a, b) => sim.setBrain(a, b),
    onAiContact: (a, kind, speed) => sim.onAiContact(a, kind, speed),
    brains: sim.brains,
    clearBrains: () => sim.clearBrains(),
    judge: sim.judge,
    addAthlete: (a) => {
      if (!sim.athletes.includes(a)) sim.athletes.push(a);
    },
    removeAthlete: (a) => {
      sim.athletes = sim.athletes.filter((x) => x !== a);
      sim.brains.delete(a);
    },
    // (this host, its HUD and its logs are not the game: held as they are)
    snapshot: (state, keep, last) => Snapshot.take([sim, ...state], (o) => o === host || keep.includes(o), last),
    get me() {
      return seat.athlete;
    },
    keyPressed: (code) => takeKey(seat.intent, code),
    settings,
    get serveKind(): ServeKind {
      return seat.serveKind;
    },
    set serveKind(kind: ServeKind) {
      seat.serveKind = kind;
    },
    autoUser: o.autoUser ?? false,
    autoRun: o.autoRun ?? false,
    placeUser: (x, z, yaw) => seat.place(x, z, yaw),
    returnUser: (x, z, yaw, maxT) => seat.walkTo(x, z, yaw, maxT),
    get userReturning() {
      return seat.walking;
    },
    benchUser: (off) => {
      seat.off = off;
    },
    wheelOpen: false,
    tutorial: NO_LESSON,
    // (a flashback: what you held then and have let go since is let go, as the app's game does)
    events: {
      emit: (type, data) => {
        if (type === 'flashback') seat.controller.putBack();
        if (type === 'serveWhistle' || type === 'call') referees.push({ t: sim.simTime, type, ...(data as object) } as RefereeEvent);
      },
    },
    hud: silentHud(said, rings),
    crowd: () => {},
    markers: NO_MARKERS,
    rig: { mode: 'tp', pitch: 0 },
    views: { get: () => undefined },
    fx: { replay: { contact: new THREE.Vector3() } },
  };

  // a real drill plays here: it takes the scene's place as the simulation's drill
  const mode = createMode(id, host, pos, o.at);
  sim.drill = mode;
  mode.setup();

  return {
    sim,
    seat,
    mode,
    host,
    said,
    /** every whistle the referees blew: for a serve, and the call that ended a rally */
    referees,
    /** the timing rings as the drill last drew them on the HUD */
    rings,
    touches,
    outcomes,
    /**
     * Play one frame as the game does: the seat plays the player's hands first (and walks them back
     * between reps), then the simulation steps twice (120 Hz under 60 fps) and the drill's frame
     * runs. `hands`: this frame's intent (the game keeps a copy). With none the seat plays what it
     * holds. `afterStep` is called after each of the two steps, where the app's frame loop looks at
     * the play between steps (`Game.fixedStep`: the player's timing cue).
     */
    frame(hands?: Intent, afterStep?: () => void): void {
      if (hands) seat.hear(1 / 60, copyIntent(hands));
      else seat.frame(1 / 60);
      for (let i = 0; i < 2; i++) {
        s.step();
        afterStep?.();
      }
      mode.frame(1 / 60);
      // a button goes down once and comes up once (a command key nobody took waits, as it does in `Input`)
      seat.intent.pressed.length = 0;
      seat.intent.released.length = 0;
    },
  };
}
