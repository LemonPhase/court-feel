import * as THREE from 'three';
import { DEFAULT_SETTINGS, SIM, type PositionId, type ServeKind, type Settings } from '../../../src/config';
import type { Action, Athlete } from '../../../src/game/athlete';
import type { TouchKind } from '../../../src/game/ballEntity';
import { takeKey, type Intent } from '../../../src/game/intent';
import { NO_MARKERS } from '../../../src/game/modes/markers';
import type { DrillHost, DrillHud } from '../../../src/game/modes/mode';
import { createMode } from '../../../src/game/modes/registry';
import { scene } from '../../../tests/scene';
import {
  encodeContact,
  encodeSnapshot,
  type ActionPose,
  type AthletePose,
  type ContactEvent as WireContact,
  type Snapshot,
} from '../webrtc-loopback/codec';

// One room: a real Mini Rally (six a side) with nobody watching, stepped one tick at a time by
// whoever hosts it. The drill is built as experiments/multiplayer/cross-engine/harness.ts builds it
// (itself tests/headlessGame.ts with `autoUser`), with what a long-lived server needs on top: the
// scene's own lists of touches and outcomes are emptied as they fill (a test reads them, a server
// would leak them), every touch becomes an encoded contact event, and the room can encode a
// snapshot of its twelve athletes and the ball with the codec of ../webrtc-loopback.
//
// This is measurement code. Nothing here is the start of the feature.

export const HZ = SIM.hz;
export const DT = 1 / HZ;
const FRAME = 1 / 60;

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

/**
 * What a drill's host has on origin/main (3505e5a) that it does not have on this branch: the HUD's
 * run rings, the lesson's step, and (in the constructor) the simulation's wide chase and the seat's
 * approach assist. They are here so the same file builds against that commit's simulation
 * (`build.mjs --root`, RESULTS.md step 7). This branch's drill never asks for them.
 */
const NEWER = { hud: { runRings: () => {} }, tutorial: { step: 0 } };

/** a touch as the wire names it: the codec's contact event carries the action that made it */
const WIRE_KIND: Record<TouchKind, WireContact['kind']> = {
  spike: 'swing',
  tip: 'swing',
  block: 'block',
  pass: 'pass',
  dig: 'pass',
  free: 'pass',
  set: 'set',
  serve: 'serve',
  feed: 'toss',
};

export interface RoomOptions {
  seed: number;
  /** the position of the one seat this code has */
  pos: PositionId;
  /**
   * true: a brain plays the seat's athlete too, so twelve brains play whole rallies (the heavier
   * case, and the one the capacity runs use). false: the seat's athlete does what the seat's
   * intent says and nothing else.
   */
  autoUser: boolean;
}

export class Room {
  readonly sim;
  readonly seat;
  private readonly mode;
  private readonly scene;
  /** ticks stepped */
  tick = 0;
  /** touches and points since the room began */
  touches = 0;
  points = 0;
  /** contact events encoded during the step just played, waiting to be sent */
  readonly outbox: Uint8Array[] = [];
  /** the intent to play on the next frame, if one arrived since the last */
  private heard: Intent | null = null;

  constructor(readonly o: RoomOptions) {
    const settings: Settings = { ...DEFAULT_SETTINGS };
    const s = scene({
      seed: o.seed,
      hooks: {
        aimAssist: () => settings.aimAssist,
        setAssist: () => settings.setAimAssist,
        aimTargetFor: (a, out) => (a.isUser ? out.set(a.pos.x, 0, -a.side * 6) : out.copy(a.aiAim)),
        contact: (ev) => this.touched(ev.athlete, ev.kind, ev.grade),
        aiContact: (a, kind) => this.touched(a, kind, null),
        outcome: () => {
          this.points++;
        },
      },
    });
    this.scene = s;
    const { sim } = s;
    // Four members below are origin/main's and not this branch's (see NEWER): this branch ignores them
    const user = {
      autoJumpSet: () => settings.autoJumpSet,
      approachAssist: () => (settings as { approachAssist?: number }).approachAssist ?? 0,
    };
    const me = s.athlete(o.pos, 1, { x: -3.2, z: 4.5, yaw: 0 }, { user });
    const seat = sim.seatOf(me)!;

    const host = {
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
        return (sim as { chase?: unknown }).chase;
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
      autoUser: o.autoUser,
      placeUser: (x, z, yaw) => seat.place(x, z, yaw),
      returnUser: (x, z, yaw, maxT) => seat.walkTo(x, z, yaw, maxT),
      get userReturning() {
        return seat.walking;
      },
      wheelOpen: false,
      tutorial: { ...NO_LESSON, ...NEWER.tutorial },
      events: { emit: () => {} },
      hud: { ...SILENT_HUD, ...NEWER.hud },
      crowd: () => {},
      markers: NO_MARKERS,
      rig: { mode: 'tp', pitch: 0 },
      views: { get: () => undefined },
      fx: { replay: { contact: new THREE.Vector3() } },
    } as DrillHost;

    const mode = createMode('rally', host, o.pos);
    sim.drill = mode;
    mode.setup();
    this.sim = sim;
    this.seat = seat;
    this.mode = mode;
  }

  /** the seat's player sent this intent: it is played on the next frame (the newest one wins) */
  hear(intent: Intent): void {
    this.heard = intent;
  }

  /**
   * One tick. The game's frame is two ticks (60 frames a second over 120 steps): on an even tick
   * the seat plays its intent before the step, on an odd one the drill's frame runs after it and
   * the presses are cleared, which is the order tests/headlessGame.ts plays a frame in.
   * `timed` is called with the milliseconds `Simulation.step` alone took.
   */
  step(timed: (ms: number) => void): void {
    const { sim, seat } = this;
    if ((this.tick & 1) === 0) {
      if (this.heard) seat.hear(FRAME, this.heard);
      else seat.frame(FRAME);
      this.heard = null;
    }
    const a = performance.now();
    sim.step(DT);
    timed(performance.now() - a);
    if ((this.tick & 1) === 1) {
      this.mode.frame(FRAME);
      seat.intent.pressed.length = 0;
      seat.intent.released.length = 0;
    }
    this.tick++;
    // the scene keeps every touch and outcome for a test to read: a server must not
    if (this.scene.touches.length) this.scene.touches.length = 0;
    if (this.scene.outcomes.length) this.scene.outcomes.length = 0;
  }

  private touched(athlete: Athlete, kind: TouchKind, grade: WireContact['grade']): void {
    this.touches++;
    const b = this.sim.ball.state;
    this.outbox.push(
      encodeContact({
        tick: this.tick + 1,
        // the place on this room's roster: `Athlete.id` counts up across every room of the process
        athlete: this.sim.athletes.indexOf(athlete),
        kind: WIRE_KIND[kind],
        grade,
        ball: b,
      }),
    );
  }

  /** every athlete and the ball as of the last tick, encoded. `ackTick` is written per client afterwards (`ACK_AT`) */
  snapshot(): Uint8Array {
    const { sim } = this;
    const athletes: AthletePose[] = [];
    for (let i = 0; i < sim.athletes.length; i++) {
      const a = sim.athletes[i];
      athletes.push({
        id: i,
        x: a.pos.x,
        y: a.pos.y,
        z: a.pos.z,
        vx: a.vel.x,
        vy: a.vel.y,
        vz: a.vel.z,
        yaw: a.yaw,
        state: a.state,
        airIntent: a.airIntent,
        stateTicks: a.stateT * HZ,
        airTicks: a.airT * HZ,
        loadTicks: a.loadT * HZ,
        splitTicks: (sim.simTime - a.splitT) * HZ,
        jumpH: a.jumpH,
        landImpact: a.landImpact,
        sprint: a.sprint,
        low: a.low,
        alert: a.alert,
        reachX: a.reachX,
        action: a.action ? actionPose(a.action, sim.simTime) : null,
      });
    }
    const b = sim.ball.state;
    const snap: Snapshot = {
      tick: this.tick,
      ackTick: 0,
      athletes,
      ball: {
        p: b.p,
        v: b.v,
        w: b.w,
        knuckle: b.knuckle,
        floatTicks: b.kt * HZ,
        rest: b.rest,
        onTape: b.onTape,
        rod: b.rod,
        tape: [b.tapeY, b.tapeZ, b.tapeVy, b.tapeVz],
      },
    };
    return encodeSnapshot(snap);
  }
}

/** where the codec keeps a snapshot's `ackTick` (u32, little-endian): the host writes each client's own into its copy */
export const ACK_AT = 5;

function actionPose(act: Action, now: number): ActionPose {
  return {
    kind: act.kind,
    grade: act.grade,
    held: act.held,
    resolved: act.resolved,
    tip: act.tip,
    push: act.push,
    miss: act.miss,
    absorbing: act.absorbing,
    leftHand: act.hand === 'L',
    age: (now - act.t0) * HZ,
    contactIn: (act.contactT - now) * HZ,
    contact: act.contactPoint,
    charge: act.charge,
    press: act.press ?? 0,
  };
}
