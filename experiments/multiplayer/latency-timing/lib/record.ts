import { ASSIST, CONTACT, SIM, type PositionId } from '../../../../src/config';
import type { Action, ActionKind, Athlete } from '../../../../src/game/athlete';
import type { Brain } from '../../../../src/game/brains';
import type { ContactEvent, IdealInfo } from '../../../../src/game/contact';
import type { Simulation } from '../../../../src/game/simulation';
import { copyBall, makeBall, type BallState } from '../../../../src/physics/ball';
import * as THREE from 'three';

// The instrument: everything the experiments read of a simulation is taken here, from outside.
// Nothing in `src/` is changed. Methods are wrapped on the instances a game was built with (the
// random stream's `next`, the ball's `hit` and `launch`, each athlete's `startAction` and
// `jumpPress`, the contact system's `tryPass` / `trySet` / `tryBlock` / `resolveSwing`, each
// brain's `step`), every wrapper calls the real method and returns what it returned, and the rest
// is read after each fixed step. `b-notice.exp.ts` checks that a recorded game plays the same
// touches, tick for tick, as the same game with no instrument on it.

export const HZ = SIM.hz;
export const DT = 1 / SIM.hz;
/** milliseconds a tick lasts */
export const TICK_MS = 1000 / SIM.hz;

export interface HitRec {
  tick: number;
  /** the ball as it was before the touch, and as the touch left it (before the ball's own step of that tick) */
  pre: BallState;
  post: BallState;
  /** rolls of the simulation's dice thrown inside the touch's own resolution, up to the hit */
  ownDraws: number;
  /** the dice's count when the resolution began */
  drawsAtStart: number;
  /** a `launch` (a toss, a feed): the ball was not in flight before it */
  launch: boolean;
  /** the contact it belongs to (null: the ball loading in a setter's hands, a toss, a feed) */
  contact: ContactRec | null;
}

export interface ActRec {
  kind: ActionKind;
  /** the first tick that plays with this action begun */
  tick: number;
  act: Action;
  /** a swing: the tick its contact was scheduled for when it began (-1 otherwise) */
  plannedTick: number;
  /** the ball's contact count when it began */
  contactsThen: number;
}

export interface AthleteRec {
  a: Athlete;
  index: number;
  role: PositionId;
  side: 1 | -1;
  acts: ActRec[];
  /** ticks at which a jump was pressed (the plant begins) and at which the feet left the floor */
  jumpPress: number[];
  takeoff: number[];
}

export interface ContactRec {
  index: number;
  tick: number;
  /** serve, pass, dig, set, spike, tip, block */
  kind: string;
  /** resolved by the contact system, or by a brain itself (the AI setter's set) */
  via: 'contact' | 'brain';
  who: AthleteRec;
  /** a player's hands made it (the athlete had a seat and was not handed to a brain) */
  seat: boolean;
  grade: string;
  note: string;
  speed: number;
  quality: number;
  perfect: boolean;
  /** a swing that met nothing, or a lift: the ball's flight did not change */
  miss: boolean;
  hit: HitRec | null;
  /** the action that produced it, as it was begun */
  act: ActRec | null;
  /** the rally it belongs to (-1: none) */
  rally: number;
}

export interface RallyRec {
  index: number;
  /** the toss, the serve's contact, and the tick the point was called */
  tossTick: number;
  serveTick: number;
  endTick: number;
  contacts: ContactRec[];
}

export interface FloorRec {
  tick: number;
  /** the last contact before the ball came down */
  after: ContactRec | null;
}

/** what is kept of each athlete at each tick */
export interface Tracks {
  ticks: number;
  n: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  vx: Float32Array;
  vz: Float32Array;
  aimX: Float32Array;
  aimZ: Float32Array;
  /** 0 ground, 1 load, 2 air, 3 land, 4 dive */
  state: Uint8Array;
  /** the dice's count at the end of each tick */
  draws: Uint32Array;
  live: Uint8Array;
  /**
   * What the frame loop would read of each athlete as if it were the player's (`Game.advance`):
   * the time to the ball's best moment for an athlete in the air and how far the ball is from
   * the hand then (NaN: no dip is asked for), and the time to the ball reaching the hands for a
   * set (NaN: no set slow-mo is asked for).
   */
  swingUntil: Float32Array;
  swingD: Float32Array;
  setUntil: Float32Array;
}

export interface Recording {
  athletes: AthleteRec[];
  contacts: ContactRec[];
  hits: HitRec[];
  rallies: RallyRec[];
  floors: FloorRec[];
  tracks: Tracks;
  /** ticks played so far */
  readonly ticks: number;
}

const STATE = { ground: 0, load: 1, air: 2, land: 3, dive: 4 } as const;

export interface RecorderOptions {
  /** ticks the tracks have room for */
  maxTicks: number;
  /** also read what the frame loop's slow-mo would be told of every athlete (the costly part) */
  paceFacts?: boolean;
  /**
   * In place of the above, make only the reads the app's frame loop makes of the player's athlete
   * (seat 0's), when it makes them, with the clock where the step left it (`readAsTheApp` below).
   * Nothing is kept of them: this is only to show that those reads change the play.
   */
  readAsTheAppDoes?: boolean;
}

/**
 * Put the instrument on a simulation. `athlete` is called for every athlete as it comes on court,
 * the four `on...` listeners are the simulation's hooks, and `afterStep` is called after each fixed
 * step.
 */
export function recorder(sim: Simulation, o: RecorderOptions) {
  const athletes: AthleteRec[] = [];
  const byAthlete = new Map<Athlete, AthleteRec>();
  const contacts: ContactRec[] = [];
  const hits: HitRec[] = [];
  const rallies: RallyRec[] = [];
  const floors: FloorRec[] = [];
  let ticks = 0;
  /** the tick being played, or the next one to play */
  const now = (): number => ticks + 1;

  // ---- the dice: every roll is counted (a gaussian draw is four rolls, through `next`)
  let draws = 0;
  const rng = sim.rng;
  const realNext = rng.next.bind(rng);
  rng.next = () => {
    draws++;
    return realNext();
  };
  /** the dice's count when each resolution in progress began (innermost last) */
  const scopes: number[] = [];
  const scoped = <A extends unknown[], R>(fn: (...args: A) => R, before?: () => void): ((...args: A) => R) => {
    return (...args: A): R => {
      scopes.push(draws);
      before?.();
      try {
        return fn(...args);
      } finally {
        scopes.pop();
      }
    };
  };

  // ---- the ball: every change of its flight
  const ball = sim.ball;
  const beforeBlock = makeBall();
  let inBlock = 0;
  const realHit = ball.hit.bind(ball);
  ball.hit = (...args: Parameters<typeof ball.hit>): void => {
    const pre = copyBall(inBlock > 0 ? beforeBlock : ball.state, makeBall());
    realHit(...args);
    const start = scopes.length ? scopes[scopes.length - 1] : draws;
    hits.push({
      tick: now(),
      pre,
      post: copyBall(ball.state, makeBall()),
      ownDraws: draws - start,
      drawsAtStart: start,
      launch: false,
      contact: null,
    });
  };
  const realLaunch = ball.launch.bind(ball);
  ball.launch = (...args: Parameters<typeof ball.launch>): void => {
    const pre = copyBall(ball.state, makeBall());
    realLaunch(...args);
    hits.push({ tick: now(), pre, post: copyBall(ball.state, makeBall()), ownDraws: 0, drawsAtStart: draws, launch: true, contact: null });
  };

  // ---- the contact system: where a touch is resolved, so its own dice can be told from the rest
  const cs = sim.contact;
  cs.tryPass = scoped(cs.tryPass.bind(cs));
  cs.trySet = scoped(cs.trySet.bind(cs));
  const realBlock = cs.tryBlock.bind(cs);
  cs.tryBlock = scoped(
    (...args: Parameters<typeof cs.tryBlock>): boolean => {
      inBlock++;
      try {
        return realBlock(...args);
      } finally {
        inBlock--;
      }
    },
    // a block moves the ball onto the hand before it hits it: the flight before the touch is the ball as it came
    () => copyBall(ball.state, beforeBlock),
  );
  // (`resolveSwing` is private to the type, not to the object: it is the one place a swing meets the ball)
  const swings = cs as unknown as { resolveSwing(a: Athlete, act: Action): void };
  swings.resolveSwing = scoped(swings.resolveSwing.bind(cs));

  // ---- the brains: a brain that plays the ball itself (the AI setter) throws its dice in its own step
  const realSetBrain = sim.setBrain.bind(sim);
  const wrapped = new WeakSet<Brain>();
  const wrapBrain = (b: Brain): Brain => {
    if (wrapped.has(b)) return b;
    wrapped.add(b);
    b.step = scoped(b.step.bind(b));
    return b;
  };
  sim.setBrain = (a: Athlete, b: Brain): void => realSetBrain(a, wrapBrain(b));

  const lastContact = (): ContactRec | null => (contacts.length ? contacts[contacts.length - 1] : null);

  const athlete = (a: Athlete): void => {
    if (byAthlete.has(a)) return;
    const rec: AthleteRec = { a, index: athletes.length, role: a.role, side: a.side, acts: [], jumpPress: [], takeoff: [] };
    athletes.push(rec);
    byAthlete.set(a, rec);
    const realStart = a.startAction.bind(a);
    a.startAction = (kind: ActionKind, t: number): Action => {
      const act = realStart(kind, t);
      rec.acts.push({ kind, tick: now(), act, plannedTick: -1, contactsThen: contacts.length });
      return act;
    };
    const realPress = a.jumpPress.bind(a);
    a.jumpPress = (): boolean => {
      const ok = realPress();
      if (ok) rec.jumpPress.push(now());
      return ok;
    };
  };

  /** the action a touch of this kind came from: the last one of its kind this athlete began */
  const actOf = (rec: AthleteRec, kind: string): ActRec | null => {
    const want: ActionKind[] =
      kind === 'spike' || kind === 'tip' || kind === 'serve'
        ? ['swing', 'set']
        : kind === 'block'
          ? ['block']
          : kind === 'set'
            ? ['set', 'pass']
            : ['pass', 'set'];
    for (let i = rec.acts.length - 1; i >= 0; i--) if (want.includes(rec.acts[i].kind)) return rec.acts[i];
    return null;
  };

  let rally: RallyRec | null = null;
  let lastToss = -1;

  const addContact = (a: Athlete, kind: string, via: 'contact' | 'brain', ev: ContactEvent | null, speed: number): void => {
    const who = byAthlete.get(a);
    if (!who) throw new Error('a touch by an athlete the recorder never saw');
    const last = hits.length ? hits[hits.length - 1] : null;
    const hit = last && last.tick === now() && !last.contact && !last.launch ? last : null;
    const miss = !hit || (ev !== null && (ev.grade === 'Miss' || ev.speed <= 0));
    const c: ContactRec = {
      index: contacts.length,
      tick: now(),
      kind,
      via,
      who,
      seat: a.isUser && !!sim.seatOf(a),
      grade: ev?.grade ?? 'ai',
      note: ev?.note ?? '',
      speed,
      quality: ev?.quality ?? 0,
      perfect: ev?.perfect ?? false,
      miss,
      hit: miss ? null : hit,
      act: actOf(who, kind),
      rally: -1,
    };
    if (hit && !miss) hit.contact = c;
    contacts.push(c);
    if (kind === 'serve' && !miss) {
      rally = { index: rallies.length, tossTick: lastToss, serveTick: c.tick, endTick: -1, contacts: [] };
      rallies.push(rally);
    }
    if (rally) {
      c.rally = rally.index;
      rally.contacts.push(c);
    }
  };

  const T = o.maxTicks + 2;
  let n = 0;
  let tracks: Tracks = emptyTracks(0, 0);
  const cache: IdealInfo = { t: 0, d: 1e9, ball: new THREE.Vector3(), point: new THREE.Vector3() };

  const afterStep = (): void => {
    ticks++;
    const t = ticks;
    if (t >= T) throw new Error('the recording is longer than `maxTicks`');
    if (!n) {
      n = athletes.length;
      tracks = emptyTracks(T, n);
    }
    if (athletes.length !== n) throw new Error('the cast changed while recording');
    tracks.ticks = t;
    tracks.draws[t] = draws;
    tracks.live[t] = sim.ballLive ? 1 : 0;
    // a serve's toss: the last launch by an athlete (the rally's start)
    const lh = hits.length ? hits[hits.length - 1] : null;
    if (lh && lh.launch && lh.tick === t && sim.contact.serving) lastToss = t;
    if (rally && !sim.ballLive && tracks.live[t - 1]) {
      rally.endTick = t;
      rally = null;
    }
    for (const e of sim.ball.events) if (e.kind === 'floor') floors.push({ tick: t, after: lastContact() });
    for (const rec of athletes) {
      const a = rec.a;
      const k = t * n + rec.index;
      tracks.x[k] = a.pos.x;
      tracks.y[k] = a.pos.y;
      tracks.z[k] = a.pos.z;
      tracks.vx[k] = a.vel.x;
      tracks.vz[k] = a.vel.z;
      tracks.aimX[k] = a.aiAim.x;
      tracks.aimZ[k] = a.aiAim.z;
      const st = STATE[a.state];
      if (st === STATE.air && tracks.state[k - n] !== STATE.air) rec.takeoff.push(t);
      tracks.state[k] = st;
      // a swing begun this tick: when it says it will meet the ball
      for (let i = rec.acts.length - 1; i >= 0 && rec.acts[i].tick >= t; i--) {
        const r = rec.acts[i];
        if (r.kind === 'swing' && r.plannedTick < 0 && r.act.contactT > 0) r.plannedTick = Math.ceil((r.act.contactT - 1e-6) * HZ - 1e-9);
      }
    }
    if (o.readAsTheAppDoes) readAsTheApp(t);
    else if (o.paceFacts) paceFacts(t);
  };

  /**
   * The reads `Game` makes of the player's athlete between steps, as it makes them: the timing cue
   * after every step while the player is planting or off the floor (`Game.fixedStep`), and the set
   * coming to them once a frame, two steps at 60 frames a second (`Game.advance`). The clock is
   * left where the step left it, as it is in the app.
   */
  const readAsTheApp = (t: number): void => {
    const me = athletes[0].a;
    if (me.state === 'air' || me.state === 'load') sim.contact.ideal(me, sim.simTime, 0.9, cache);
    if (t % 2 === 0) sim.contact.setPreview(me);
  };

  /**
   * What `Game.advance` and `Game.fixedStep` read of the player's athlete, read of every athlete:
   * `contact.ideal` for one in the air that is not going up to set, and `contact.setPreview` with
   * the same "under the ball or pressed" rule. Both look at the ball's prediction, which the
   * simulation computes when it is first asked after a touch, from the time it is asked at. So the
   * clock is put a step forward while they are read: the prediction is then the one the next step's
   * first reader would have computed, and the play is the same with the instrument as without.
   */
  const paceFacts = (t: number): void => {
    const real = sim.simTime;
    sim.simTime = real + DT;
    try {
      for (const rec of athletes) {
        const a = rec.a;
        const k = t * n + rec.index;
        tracks.swingUntil[k] = NaN;
        tracks.setUntil[k] = NaN;
        if (!sim.ball.active) continue;
        if (a.state === 'air' && (a.airIntent !== 'set' || a.action?.kind === 'windup')) {
          const info = sim.contact.ideal(a, sim.simTime, 0.9, cache);
          if (info) {
            tracks.swingUntil[k] = info.t - sim.simTime;
            tracks.swingD[k] = info.d;
          }
        }
        const sp = sim.contact.setPreview(a);
        if (sp && (sp.pressed || sp.absorbing || sp.centreD < sim.contact.setReach(a) + 0.4)) tracks.setUntil[k] = sp.tIdeal - sim.simTime;
      }
    } finally {
      sim.simTime = real;
    }
  };

  const rec: Recording = {
    athletes,
    contacts,
    hits,
    rallies,
    floors,
    get tracks() {
      return tracks;
    },
    get ticks() {
      return ticks;
    },
  };

  return {
    rec,
    athlete,
    onContact: (ev: ContactEvent): void => addContact(ev.athlete, ev.kind, 'contact', ev, ev.speed),
    onAiContact: (a: Athlete, kind: string, speed: number): void => addContact(a, kind, 'brain', null, speed),
    afterStep,
  };
}

function emptyTracks(T: number, n: number): Tracks {
  const f = (): Float32Array => new Float32Array(T * n);
  return {
    ticks: 0,
    n,
    x: f(),
    y: f(),
    z: f(),
    vx: f(),
    vz: f(),
    aimX: f(),
    aimZ: f(),
    state: new Uint8Array(T * n),
    draws: new Uint32Array(T),
    live: new Uint8Array(T),
    swingUntil: f().fill(NaN),
    swingD: f(),
    setUntil: f().fill(NaN),
  };
}

/** how far a hand reaches for a swing with a new player's aim assist (`ContactSystem.reach`), plus the frame loop's margin */
export const DIP_REACH = CONTACT.spikeReach + ASSIST.aim * ASSIST.reachBonus + 0.4;
