import * as THREE from 'three';
import { DEFAULT_SETTINGS, type PositionId, type ServeKind, type Settings } from '../../../../src/config';
import type { Athlete } from '../../../../src/game/athlete';
import type { TouchKind } from '../../../../src/game/ballEntity';
import type { ContactEvent } from '../../../../src/game/contact';
import { copyIntent, takeKey, type Intent } from '../../../../src/game/intent';
import type { Outcome } from '../../../../src/game/judge';
import { NO_MARKERS } from '../../../../src/game/modes/markers';
import type { DrillHost, DrillHud, ModeId } from '../../../../src/game/modes/mode';
import { createMode } from '../../../../src/game/modes/registry';
import type { Simulation } from '../../../../src/game/simulation';
import type { CollisionEvent } from '../../../../src/physics/ball';
import { scene } from '../../../../tests/scene';

// A whole drill with nobody watching, as `tests/headlessGame.ts` builds one, with three things that
// harness does not offer and the experiments need: `autoUser` (the Mini Rally hands the player's
// athlete to a brain, so twelve brains play whole rallies), the player's settings given before the
// drill is set up, and listeners for every touch, bounce and call. Nothing in `src/` or `tests/` is
// changed: this file is the host a drill is given (`DrillHost`), written again.

const silentHud: DrillHud = {
  gradeAside: false,
  setTitle: () => {},
  setScore: () => {},
  setStreak: () => {},
  setCallSheet: () => {},
  showBanner: () => {},
  message: () => {},
  go: () => {},
  call: () => {},
  clearCall: () => {},
  topCall: () => {},
};

const NO_LESSON: DrillHost['tutorial'] = {
  active: false,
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

export interface DrillListeners {
  /** a touch the contact system resolved (a missed swing too) */
  contact?(ev: ContactEvent): void;
  /** a touch a brain made without the contact system (the AI setter's set) */
  aiContact?(a: Athlete, kind: TouchKind, speed: number): void;
  ballEvent?(e: CollisionEvent): void;
  outcome?(o: Outcome): void;
  /** an athlete was put on the court (the player's first, then the drill's cast) */
  athlete?(a: Athlete): void;
}

export interface DrillGameOptions {
  seed?: number;
  /** the Mini Rally plays the player's athlete with a brain: twelve brains, nobody's hands */
  autoUser?: boolean;
  settings?: Partial<Settings>;
  listen?: DrillListeners;
  /** called with the simulation before anyone is on its court: an instrument is put on here, and may listen too */
  instrument?(sim: Simulation): DrillListeners | void;
}

export function drillGame(id: ModeId, pos: PositionId, o: DrillGameOptions = {}) {
  const settings: Settings = { ...DEFAULT_SETTINGS, ...o.settings };
  let listen: DrillListeners = o.listen ?? {};
  const s = scene({
    seed: o.seed ?? 2024,
    hooks: {
      aimAssist: () => settings.aimAssist,
      setAssist: () => settings.setAimAssist,
      setLevel: () => settings.setLevel,
      aimTargetFor: (a, out) => (a.isUser ? out.set(a.pos.x, 0, -a.side * 6) : out.copy(a.aiAim)),
      contact: (ev) => listen.contact?.(ev),
      aiContact: (a, kind, speed) => listen.aiContact?.(a, kind, speed),
      ballEvent: (e) => listen.ballEvent?.(e),
      outcome: (out) => listen.outcome?.(out),
    },
  });
  const { sim } = s;
  listen = o.instrument?.(sim) ?? listen;
  const me = s.athlete(pos, 1, { x: -3.2, z: 4.5, yaw: 0 }, { user: { autoJumpSet: () => settings.autoJumpSet } });
  const seat = sim.seatOf(me)!;
  listen.athlete?.(me);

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
    setBrain: (a, b) => sim.setBrain(a, b),
    onAiContact: (a, kind, speed) => sim.onAiContact(a, kind, speed),
    brains: sim.brains,
    clearBrains: () => sim.clearBrains(),
    judge: sim.judge,
    addAthlete: (a) => {
      if (sim.athletes.includes(a)) return;
      sim.athletes.push(a);
      listen.athlete?.(a);
    },
    removeAthlete: (a) => {
      sim.athletes = sim.athletes.filter((x) => x !== a);
      sim.brains.delete(a);
    },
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
    placeUser: (x, z, yaw) => seat.place(x, z, yaw),
    returnUser: (x, z, yaw, maxT) => seat.walkTo(x, z, yaw, maxT),
    get userReturning() {
      return seat.walking;
    },
    wheelOpen: false,
    tutorial: NO_LESSON,
    events: { emit: () => {} },
    hud: silentHud,
    crowd: () => {},
    markers: NO_MARKERS,
    rig: { mode: 'tp', pitch: 0 },
    views: { get: () => undefined },
    fx: { replay: { contact: new THREE.Vector3() } },
  };

  const mode = createMode(id, host, pos);
  sim.drill = mode;
  mode.setup();

  return {
    sim,
    seat,
    mode,
    host,
    settings,
    /** one fixed step, the invariants checked (tests/scene.ts) */
    step: (n = 1) => s.step(n),
    /**
     * One frame as `tests/headlessGame.ts` plays it: the seat plays the hands, the simulation steps
     * twice (120 Hz under 60 fps), the drill's frame runs, and a press is cleared once played.
     */
    frame(hands?: Intent, onStep?: () => void): void {
      if (hands) seat.hear(1 / 60, copyIntent(hands));
      else seat.frame(1 / 60);
      for (let i = 0; i < 2; i++) {
        s.step(1);
        onStep?.();
      }
      mode.frame(1 / 60);
      seat.intent.pressed.length = 0;
      seat.intent.released.length = 0;
    },
  };
}

export type DrillGame = ReturnType<typeof drillGame>;
