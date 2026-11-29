import * as THREE from 'three';
import { DEFAULT_SETTINGS, type PositionId, type ServeKind, type Settings } from '../../../src/config';
import type { TouchKind } from '../../../src/game/ballEntity';
import type { ContactEvent } from '../../../src/game/contact';
import { takeKey } from '../../../src/game/intent';
import type { Outcome } from '../../../src/game/judge';
import { NO_MARKERS } from '../../../src/game/modes/markers';
import type { DrillHost, DrillHud, ModeId } from '../../../src/game/modes/mode';
import { createMode } from '../../../src/game/modes/registry';
import type { Athlete } from '../../../src/game/athlete';
import type { CollisionEvent } from '../../../src/physics/ball';
import { scene } from '../../../tests/scene';

// A whole drill with nobody watching, as tests/headlessGame.ts builds one, with two differences
// this experiment needs: `autoUser` can hand the player's athlete to a brain (the Mini Rally then
// plays whole rallies six against six with no hands at all), and every hook is passed on raw, so
// the caller can record a touch at the tick it happened and not as a line of text.

export interface Heard {
  contact(ev: ContactEvent): void;
  aiContact(a: Athlete, kind: TouchKind, speed: number): void;
  outcome(o: Outcome): void;
  ballEvent(e: CollisionEvent): void;
  floatBreak(strength: number): void;
}

const SILENT_HUD: DrillHud = {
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

export function headlessDrill(id: ModeId, pos: PositionId, seed: number, autoUser: boolean, heard: Heard) {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  const s = scene({
    seed,
    hooks: {
      aimAssist: () => settings.aimAssist,
      setAssist: () => settings.setAimAssist,
      aimTargetFor: (a, out) => (a.isUser ? out.set(a.pos.x, 0, -a.side * 6) : out.copy(a.aiAim)),
      contact: (ev) => heard.contact(ev),
      aiContact: (a, kind, speed) => heard.aiContact(a, kind, speed),
      outcome: (o) => heard.outcome(o),
      ballEvent: (e) => heard.ballEvent(e),
      floatBreak: (strength) => heard.floatBreak(strength),
    },
  });
  const { sim } = s;
  const me = s.athlete(pos, 1, { x: -3.2, z: 4.5, yaw: 0 }, { user: { autoJumpSet: () => settings.autoJumpSet } });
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
    autoUser,
    placeUser: (x, z, yaw) => seat.place(x, z, yaw),
    returnUser: (x, z, yaw, maxT) => seat.walkTo(x, z, yaw, maxT),
    get userReturning() {
      return seat.walking;
    },
    wheelOpen: false,
    tutorial: NO_LESSON,
    events: { emit: () => {} },
    hud: SILENT_HUD,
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
    /**
     * One frame as the game plays it: the seat first, two fixed steps, then the drill's frame.
     * `afterStep` runs after each of the two steps, so a recorder sees every tick.
     */
    frame(afterStep: () => void): void {
      seat.frame(1 / 60);
      for (let i = 0; i < 2; i++) {
        s.step(1);
        afterStep();
      }
      mode.frame(1 / 60);
      seat.intent.pressed.length = 0;
      seat.intent.released.length = 0;
    },
  };
}
