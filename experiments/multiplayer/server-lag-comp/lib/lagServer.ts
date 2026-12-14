import { COURT } from '../../../../src/config';
import { Athlete } from '../../../../src/game/athlete';
import type { ContactEvent } from '../../../../src/game/contact';
import { copyIntent, type Intent } from '../../../../src/game/intent';
import { Seat } from '../../../../src/game/seat';
import { Simulation, type SimulationHooks } from '../../../../src/game/simulation';
import { copyBall, makeBall, stepBall, type BallEnv, type BallState, type CollisionEvent } from '../../../../src/physics/ball';
import { DT } from '../../latency-timing/lib/record';
import type { TouchScene } from '../../latency-timing/lib/touchScenes';
import { capture, restore, type Snap } from './snapshot';

// A room server that lags, built around the real simulation from outside.
//
// A touch scene of the latency experiments (../../latency-timing/lib/touchScenes.ts) plays one
// seat's scripted hands against a real `Simulation`: each tick the seat hears an intent
// (`Seat.hear`) and the simulation steps once (`Simulation.step`). While a policy is on, those two
// methods are wrapped on their prototypes, for the length of one scene, and nothing in `src/`, in
// `tests/` or in the scene is changed. The scene still sends its ball and reads its own result; in
// between, this file decides which intent the seat hears on which tick and what is rewound first.
//
// The hands are the same in every run: the intents the scene's seat heard, tick by tick, in a run
// with no lag (`truth`). Each is a command stamped with its tick. A policy is what a server does
// with a command stamped `s` that reaches it on tick `s + d`.
//
// Ticks: a command for tick n is heard before step n is played. `pre[n]` is the simulation as it
// was just before the seat heard tick n (after step n - 1, and after anything the scene sent in
// between: the ball another player or an AI put in play).

/** what a rewind may leave as it is now, to see what that costs */
export type Skip = 'clock' | 'dice' | 'contact' | 'judge';

/** what becomes of the ball's cached prediction when the ball is put back */
export type Cache = 'restored' | 'recomputed' | 'stale';

export type Policy =
  /** no lag: the scene's own hands, heard on their tick */
  | { kind: 'truth' }
  /** a command is played on the tick it arrives; nothing else */
  | { kind: 'arrival'; d: number }
  /**
   * The brief's rewind, on a command that presses or lets go of a button: the ball is put back to
   * the stamped tick, the command is heard, the seat's touches are tried against the ball for each
   * tick back to the present with the athlete as it now is, and the ball is flown on with the
   * simulation's own ball step. `clock`: the simulation clock is put back too while that happens.
   * `action`: so are the athlete's action and what the contact system remembers of it.
   */
  | { kind: 'event'; d: number; clock: boolean; action: boolean; cache?: Cache }
  /**
   * Movement played on arrival, and everything this seat's athlete does with the ball tested
   * against the ball as it was d ticks ago (what its player saw). A touch is flown on d ticks to
   * the present.
   */
  | { kind: 'view'; d: number; cache?: 'carried' | 'recomputed' }
  /**
   * Movement played at its stamp: the whole simulation is put back to the stamped tick and played
   * again to the present with the command in its place. Between a command and the present the
   * seat is assumed to hold what it last held.
   */
  | { kind: 'rollback'; d: number; skip?: Skip[]; cache?: Cache; wire?: Wire };

/** when a command stamped for truth tick `k` reaches the server, and the tick the server takes it to be for (null: never sent) */
export type Wire = (k: number) => { arrive: number; stamp: number } | null;

export interface TouchSeen {
  /** the server tick on which the server resolved it */
  tick: number;
  /** the simulation clock it was resolved at */
  clock: number;
  kind: string;
  grade: string;
  note: string;
  speed: number;
  where: string;
  /** the ball as it came and as the touch left it */
  pre: BallState;
  post: BallState;
  /** the athlete at the touch */
  at: { x: number; y: number; z: number; jump: number };
  act: { t0: number; contactT: number; err: number; catchErr: number; arriveT: number; releaseT: number; charge: number } | null;
}

export interface Outcome {
  policy: Policy;
  /** the intent the seat heard on each tick with no lag (index = tick) */
  stream: Intent[];
  ticks: number;
  /** every touch of the seat's athlete the server resolved, in the order it resolved them (a replay resolves one again) */
  touches: TouchSeen[];
  /** the last of them that was not thrown away: the touch as it stands */
  touch: TouchSeen | null;
  /** the ball after each tick as the server first had it (what it told everyone then), and as it stands at the end */
  shown: ({ x: number; y: number; z: number } | null)[];
  final: ({ x: number; y: number; z: number } | null)[];
  /** the seat's athlete after each tick, first and as it stands */
  athShown: { x: number; y: number; z: number }[];
  athFinal: { x: number; y: number; z: number }[];
  /** each time the present ball was moved by a rewind: the tick and how far (m) */
  jumps: { tick: number; dist: number }[];
  /** rewinds that changed something, and the ticks played again for them */
  rewinds: number;
  replayed: number;
  /** values kept a tick to be able to rewind (how much state the copy holds) */
  kept: number;
  /** bounces on the floor the server had already seen when a rewind put a touch before them */
  takenBack: number;
  /** how many times the contact system told the game of a touch by the seat's athlete (a replay tells it again) */
  told: number;
  /** how many values each part of the copy holds */
  sizes: Record<string, number>;
}

interface Parts {
  ball: Snap;
  cache: { snap: Snap; pv: number };
  judge: Snap;
  contact: Snap;
  setPress: [Athlete, unknown, boolean][];
  body: Snap;
  action: { snap: Snap; refs: [Athlete, Athlete['action'], Athlete['lastAction'], number][] };
  seat: Snap;
  rng: Snap;
  simTime: number;
  ballLive: boolean;
  size: number;
}

/** the simulation's parts that are private to the type and plain to the object */
interface Inside {
  hooks: SimulationHooks;
}
interface BallInside {
  predictedVersion: number;
}
interface ContactInside {
  host: { emitContact(ev: ContactEvent): void };
  setPressFor: WeakMap<Athlete, unknown>;
}

const isAthlete = (o: object): boolean => o instanceof Athlete;
const ACTION_KEYS = new Set(['action', 'lastAction', 'lastTouchT']);

function captureParts(sim: Simulation, seat: Seat): Parts {
  const ball = capture([sim.ball], {
    // (the prediction is kept apart; what a float's reader remembers is only looked at while it holds something)
    skipKey: (k, o) =>
      (o === sim.ball && (k === 'predictor' || k === 'predictedVersion')) || (k === 'past' && (o as { held?: number }).held === 0),
    leaf: isAthlete,
  });
  const cache = { snap: capture([sim.ball.predictor]), pv: (sim.ball as unknown as BallInside).predictedVersion };
  const judge = capture([sim.judge]);
  const contact = capture([sim.contact], { skipKey: (k) => k === 'host', leaf: isAthlete });
  const press = (sim.contact as unknown as ContactInside).setPressFor;
  const setPress = sim.athletes.map((a): [Athlete, unknown, boolean] => [a, press.get(a), press.has(a)]);
  const body = capture(sim.athletes, { skipKey: (k, o) => isAthlete(o) && (ACTION_KEYS.has(k) || k === 'stats'), leaf: isAthlete });
  const acts = sim.athletes.flatMap((a) => [a.action, a.lastAction]).filter((x): x is NonNullable<typeof x> => !!x);
  const action = {
    snap: capture(acts, { leaf: isAthlete }),
    refs: sim.athletes.map((a): [Athlete, Athlete['action'], Athlete['lastAction'], number] => [a, a.action, a.lastAction, a.lastTouchT]),
  };
  const seatSnap = capture([seat], {
    skipKey: (k) => k === 'sim' || k === 'host' || k === 'lesson' || k === 'g' || k === 'handlers' || k === 'releaseHandlers',
    leaf: (o) => isAthlete(o) || o instanceof Simulation,
  });
  const rng = capture([sim.rng]);
  const size = ball.size + cache.snap.size + judge.size + contact.size + body.size + action.snap.size + seatSnap.size + rng.size + 2;
  return { ball, cache, judge, contact, setPress, body, action, seat: seatSnap, rng, simTime: sim.simTime, ballLive: sim.ballLive, size };
}

function restoreCache(sim: Simulation, c: Parts['cache']): void {
  restore(c.snap);
  (sim.ball as unknown as BallInside).predictedVersion = c.pv;
}

function restoreAction(a: Parts['action']): void {
  restore(a.snap);
  for (const [who, act, last, t] of a.refs) {
    who.action = act;
    who.lastAction = last;
    who.lastTouchT = t;
  }
}

function restoreContact(sim: Simulation, p: Parts): void {
  restore(p.contact);
  const press = (sim.contact as unknown as ContactInside).setPressFor;
  for (const [a, v, has] of p.setPress) {
    if (has) press.set(a, v);
    else press.delete(a);
  }
}

interface Run {
  policy: Policy;
  stream: Intent[];
  sim: Simulation;
  seat: Seat;
  me: Athlete;
  n: number;
  pre: Parts[];
  /** a ball the scene put in play just before tick n (somebody else's touch): the ball then */
  external: Map<number, Parts>;
  versionAfterStep: number;
  /** the ball was hit or launched since the flag was last cleared, and the ball just before that */
  hit: boolean;
  touches: TouchSeen[];
  /** touches resolved since the mark (a replay that is thrown away takes its touches with it) */
  shown: Outcome['shown'];
  final: Outcome['final'];
  athShown: Outcome['athShown'];
  athFinal: Outcome['athFinal'];
  jumps: Outcome['jumps'];
  rewinds: number;
  replayed: number;
  kept: number;
  // ---- arrival and rollback
  deliveries: Map<number, { stamp: number; intent: Intent }[]>;
  known: Map<number, Intent>;
  used: Intent[];
  lastHeard: Intent;
  // ---- view
  flight: number[];
  ver: number[];
  flights: number;
  viewCache: { snap: Snap; fid: number } | null;
  shifted: { t: number } | null;
  verAtLoad: number;
  oldNext: BallState;
  oldActive: boolean;
  /**
   * What the simulation tells its host of the ball (a bounce, the judge's call). A server that may
   * still place a touch into the past does not pass a bounce on at once: it holds it for as long
   * as a rewind could still put a touch before it (`hold` ticks), and drops it if one does.
   * `at`: the tick of the ball's time a thing told belongs to. `viewing`: the seat's view of the
   * ball is being stepped, and what it tells is kept apart.
   */
  hold: number;
  at: number;
  pending: Told[];
  viewing: boolean;
  viewed: Told[];
  takenBack: number;
  told: number;
  sizes: Record<string, number>;
}

interface Told {
  at: number;
  floor: boolean;
  fn: () => void;
}

const env = (sim: Simulation): BallEnv => sim.env;
const dist = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const quiet = (i: Intent): Intent => ({ ...copyIntent(i), pressed: [], released: [], keys: [] });
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const sameIntent = (a: Intent, b: Intent): boolean =>
  a.moveX === b.moveX &&
  a.moveZ === b.moveZ &&
  a.sprint === b.sprint &&
  a.steering === b.steering &&
  a.yaw === b.yaw &&
  a.pitch === b.pitch &&
  sameList(a.held, b.held) &&
  sameList(a.pressed, b.pressed) &&
  sameList(a.released, b.released);
/** two commands the server takes to be for the same tick: the later one's stick and look, both sets of presses */
const merge = (a: Intent, b: Intent): Intent => ({
  ...copyIntent(b),
  pressed: [...a.pressed, ...b.pressed],
  released: [...a.released, ...b.released],
});

let current: { policy: Policy; stream: Intent[]; others: boolean } | null = null;
const runs = new Map<Seat, Run>();
let last: Run | null = null;

const origHear = Seat.prototype.hear;
const realStep = Simulation.prototype.step;
/**
 * One real step. With `others` on, something else rolls the simulation's dice once first, every
 * tick, as a brain somewhere on the court would: a touch placed into the past then finds the dice
 * somewhere else than they were.
 */
const origStep = {
  call(sim: Simulation, dt: number): void {
    if (current?.others) sim.rng.next();
    realStep.call(sim, dt);
  },
};

function begin(seat: Seat): Run {
  const sim = (seat as unknown as { sim: Simulation }).sim;
  const cur = current!;
  const run: Run = {
    policy: cur.policy,
    stream: cur.stream,
    sim,
    seat,
    me: seat.athlete,
    n: 0,
    pre: [],
    external: new Map(),
    versionAfterStep: sim.ball.version,
    hit: false,
    touches: [],
    shown: [],
    final: [],
    athShown: [],
    athFinal: [],
    jumps: [],
    rewinds: 0,
    replayed: 0,
    kept: 0,
    deliveries: new Map(),
    known: new Map(),
    used: [],
    lastHeard: quiet(cur.stream[1] ?? seat.intent),
    flight: [],
    ver: [],
    flights: 0,
    viewCache: null,
    shifted: null,
    verAtLoad: -1,
    oldNext: makeBall(),
    oldActive: false,
    hold: cur.policy.kind === 'truth' || cur.policy.kind === 'arrival' ? 0 : cur.policy.d,
    at: 0,
    pending: [],
    viewing: false,
    viewed: [],
    takenBack: 0,
    told: 0,
    sizes: {},
  };
  // ---- every change of the ball's flight is seen
  const ball = sim.ball;
  let before = makeBall();
  const realHit = ball.hit.bind(ball);
  ball.hit = (...args: Parameters<typeof ball.hit>): void => {
    before = copyBall(ball.state, makeBall());
    run.hit = true;
    realHit(...args);
  };
  const realLaunch = ball.launch.bind(ball);
  ball.launch = (...args: Parameters<typeof ball.launch>): void => {
    before = copyBall(ball.state, makeBall());
    run.hit = true;
    realLaunch(...args);
  };
  // ---- every touch the contact system resolves for the seat's athlete
  const host = (sim.contact as unknown as ContactInside).host;
  const realEmit = host.emitContact;
  host.emitContact = (ev) => {
    if (ev.athlete === run.me) {
      run.told++;
      const a = ev.athlete;
      const act = a.action;
      run.touches.push({
        tick: run.n,
        clock: sim.simTime,
        kind: ev.kind,
        grade: ev.grade ?? '',
        note: ev.note,
        speed: ev.speed,
        where: ev.where ?? '',
        pre: before,
        post: copyBall(ball.state, makeBall()),
        at: { x: a.pos.x, y: a.pos.y, z: a.pos.z, jump: a.state === 'air' && a.jumpH > 0 ? a.pos.y / a.jumpH : NaN },
        act: act
          ? {
              t0: act.t0,
              contactT: act.contactT,
              err: act.err,
              catchErr: act.catchErr,
              arriveT: act.arriveT,
              releaseT: act.releaseT,
              charge: act.charge,
            }
          : null,
      });
    }
    realEmit(ev);
  };
  // ---- what the simulation tells its host of the ball can be held back (the view policy)
  const hooks = (sim as unknown as Inside).hooks;
  const gated = <A extends unknown[]>(fn: (...args: A) => void, floor: (...args: A) => boolean): ((...args: A) => void) => {
    return (...args: A): void => {
      const told: Told = { at: run.at, floor: floor(...args), fn: () => fn(...args) };
      if (run.viewing) run.viewed.push(told);
      else if (run.hold > 0) run.pending.push(told);
      else fn(...args);
    };
  };
  hooks.ballEvent = gated(hooks.ballEvent.bind(hooks), (e) => e.kind === 'floor');
  hooks.outcome = gated(hooks.outcome.bind(hooks), (_o) => false);
  // ---- when each command arrives
  if (cur.policy.kind === 'arrival' || cur.policy.kind === 'rollback') {
    const d = cur.policy.d;
    const wire: Wire = (cur.policy.kind === 'rollback' && cur.policy.wire) || ((k) => ({ arrive: k + d, stamp: k }));
    for (let k = 1; k < cur.stream.length; k++) {
      const w = wire(k);
      if (!w) continue;
      const at = run.deliveries.get(w.arrive) ?? [];
      at.push({ stamp: w.stamp, intent: cur.stream[k] });
      run.deliveries.set(w.arrive, at);
    }
  }
  runs.set(seat, run);
  last = run;
  return run;
}

/** pass on what has been held long enough */
function release(run: Run, n: number): void {
  const due = run.pending.filter((p) => p.at + run.hold <= n);
  if (!due.length) return;
  run.pending = run.pending.filter((p) => p.at + run.hold > n);
  for (const p of due) p.fn();
}

/**
 * Play the ball's time again from tick `from`. What had been told of the ball from then on is set
 * aside while `again` runs; if it says the flight changed, the old is dropped (a bounce that is
 * not in the new flight on the same tick was taken back), otherwise the new is.
 */
function retold(run: Run, from: number, again: () => boolean): void {
  const old = run.pending.filter((p) => p.at >= from);
  run.pending = run.pending.filter((p) => p.at < from);
  const before = run.pending.length;
  if (again()) {
    const fresh = run.pending.slice(before);
    run.takenBack += old.filter((p) => p.floor && !fresh.some((q) => q.floor && q.at === p.at)).length;
  } else {
    run.pending.length = before;
    run.pending.push(...old);
  }
}

/** the ball's own step and the judge's, as `Simulation.step` ends (the part of a step that is not the athletes') */
function ballAndJudge(run: Run): void {
  const { sim } = run;
  const hooks = (sim as unknown as Inside).hooks;
  sim.ball.step(DT, env(sim));
  for (const e of sim.ball.events) hooks.ballEvent(e);
  if (sim.ball.broke > 0) hooks.floatBreak(sim.ball.broke);
  const out = sim.judge.step(sim.ball, sim.ball.events, sim.env.netTop);
  if (out) {
    hooks.outcome(out);
    sim.drill?.onOutcome(out);
  }
}

const ballPos = (sim: Simulation): { x: number; y: number; z: number } | null =>
  sim.ball.active ? { x: sim.ball.pos.x, y: sim.ball.pos.y, z: sim.ball.pos.z } : null;

function logTick(run: Run, k: number, first: boolean): void {
  const p = ballPos(run.sim);
  const a = { x: run.me.pos.x, y: run.me.pos.y, z: run.me.pos.z };
  if (first) {
    run.shown[k] = p;
    run.athShown[k] = a;
  }
  run.final[k] = p;
  run.athFinal[k] = a;
}

/** note which flight the ball at index k is on: a new one whenever the ball's version moved since the index before */
function noteFlight(run: Run, k: number, fresh = false): void {
  const v = run.sim.ball.version;
  run.flight[k] = !fresh && k > 1 && run.ver[k - 1] === v ? run.flight[k - 1] : ++run.flights;
  run.ver[k] = v;
}

// ---------------------------------------------------------------- hearing a tick

function hear(this: Seat, dt: number, intent: Intent): void {
  if (!current) return origHear.call(this, dt, intent);
  const run = runs.get(this) ?? begin(this);
  const { sim, policy } = run;
  const n = ++run.n;
  if (policy.kind === 'truth') {
    run.stream[n] = copyIntent(intent);
    origHear.call(this, dt, intent);
    return;
  }
  const mine = captureParts(sim, this);
  if (mine.size > run.kept) {
    run.kept = mine.size;
    run.sizes = {
      ball: mine.ball.size,
      prediction: mine.cache.snap.size,
      judge: mine.judge.size,
      contact: mine.contact.size,
      bodies: mine.body.size,
      actions: mine.action.snap.size,
      seat: mine.seat.size,
      dice: mine.rng.size,
    };
  }
  if (n > 1 && sim.ball.version !== run.versionAfterStep) run.external.set(n, mine);
  run.pre[n] = mine;
  if (policy.kind === 'arrival') hearArrival(run, n, dt);
  else if (policy.kind === 'event') hearEvent(run, n, dt, policy);
  else if (policy.kind === 'view') hearView(run, n, dt, policy);
  else hearRollback(run, n, dt, policy);
}

/** the intent a seat is taken to hold on a tick nothing has arrived for: what it last held */
function arrived(run: Run, n: number): Intent | null {
  const at = run.deliveries.get(n);
  if (!at) return null;
  return at
    .slice()
    .sort((a, b) => a.stamp - b.stamp)
    .map((x) => copyIntent(x.intent))
    .reduce(merge);
}

function hearArrival(run: Run, n: number, dt: number): void {
  const i = arrived(run, n) ?? quiet(run.lastHeard);
  run.lastHeard = i;
  origHear.call(run.seat, dt, copyIntent(i));
}

const streamAt = (run: Run, s: number): Intent => (s >= 1 && run.stream[s] ? copyIntent(run.stream[s]) : quiet(run.stream[1]));

function putBall(run: Run, p: Parts, cache: Cache, present: Parts): void {
  const { sim } = run;
  restore(p.ball);
  restore(p.judge);
  sim.ballLive = p.ballLive;
  if (cache === 'restored') restoreCache(sim, p.cache);
  else if (cache === 'recomputed') (sim.ball as unknown as BallInside).predictedVersion = -1;
  else {
    // the prediction made for the ball as it is now is taken to be good for the ball put back
    restore(present.cache.snap);
    (sim.ball as unknown as BallInside).predictedVersion = sim.ball.version;
  }
}

function hearEvent(run: Run, n: number, dt: number, policy: Extract<Policy, { kind: 'event' }>): void {
  const { sim, seat, me } = run;
  const d = policy.d;
  const s = n - d;
  const i = streamAt(run, s);
  if (d === 0 || s < 1 || (!i.pressed.length && !i.released.length)) {
    origHear.call(seat, dt, i);
    return;
  }
  // (the present, kept apart: the history below is written over as the ball is flown again)
  const now = { ...run.pre[n] };
  const then = run.pre[s];
  const was = ballPos(sim);
  // (the ball's history, in case nothing is touched)
  const kept = run.pre.slice(s + 1, n + 1).map((p) => ({ ball: p.ball, cache: p.cache, judge: p.judge }));
  retold(run, s, () => {
    putBall(run, then, policy.cache ?? 'restored', now);
    if (policy.clock) sim.simTime = then.simTime;
    if (policy.action) {
      restoreAction(then.action);
      restoreContact(sim, then);
    }
    run.hit = false;
    run.at = s;
    origHear.call(seat, dt, i);
    for (let k = s; k < n; k++) {
      // a ball somebody else put in play in between is in play again, unless the seat has already changed the flight
      const ext = run.external.get(k);
      if (k > s && ext && !run.hit) putBall(run, ext, 'restored', now);
      if (policy.clock) sim.simTime = run.pre[k].simTime + DT;
      run.at = k;
      seat.actions.step(DT);
      sim.contact.step([me]);
      ballAndJudge(run);
      run.replayed++;
      const fresh = captureParts(sim, seat);
      Object.assign(run.pre[k + 1], { ball: fresh.ball, cache: fresh.cache, judge: fresh.judge });
      if (policy.action) Object.assign(run.pre[k + 1], { action: fresh.action, contact: fresh.contact, setPress: fresh.setPress });
      if (run.hit) run.final[k] = ballPos(sim);
    }
    run.at = n;
    sim.simTime = now.simTime;
    return run.hit;
  });
  if (!run.hit) {
    // nothing was touched: the ball is the ball it was, and so is its history
    restore(now.ball);
    restore(now.judge);
    restoreCache(sim, now.cache);
    kept.forEach((p, j) => Object.assign(run.pre[s + 1 + j], p));
    return;
  }
  run.rewinds++;
  const is = ballPos(sim);
  if (was && is) run.jumps.push({ tick: n, dist: dist(was, is) });
}

function hearView(run: Run, n: number, dt: number, policy: Extract<Policy, { kind: 'view' }>): void {
  const { sim, seat } = run;
  const d = policy.d;
  noteFlight(run, n, run.external.has(n));
  if (d === 0) {
    origHear.call(seat, dt, streamAt(run, n));
    return;
  }
  // where the present ball would be after this tick if nothing touches it
  copyBall(sim.ball.state, run.oldNext);
  run.oldActive = sim.ball.active;
  if (sim.ball.active) stepBall(run.oldNext, DT, env(sim));
  const v = Math.max(1, n - d);
  const then = run.pre[v];
  restore(then.ball);
  restore(then.judge);
  const inside = sim.ball as unknown as BallInside;
  if ((policy.cache ?? 'carried') === 'carried' && run.viewCache && run.viewCache.fid === run.flight[v]) {
    restore(run.viewCache.snap);
    inside.predictedVersion = sim.ball.version;
  } else inside.predictedVersion = -1;
  run.verAtLoad = sim.ball.version;
  // the seat sees that ball now: when it was last touched is d later on the seat's clock
  const lt = sim.ball.lastTouch;
  run.shifted = lt;
  if (lt) lt.t += d * DT;
  sim.ball.lastLaunchT += d * DT;
  run.hit = false;
  run.viewing = true;
  run.viewed.length = 0;
  run.at = v;
  origHear.call(seat, dt, streamAt(run, n - d));
}

function stepView(run: Run, n: number, policy: Extract<Policy, { kind: 'view' }>): void {
  const { sim, seat } = run;
  const d = policy.d;
  const v = Math.max(1, n - d);
  const now = run.pre[n];
  origStep.call(sim, DT);
  run.viewing = false;
  run.at = n;
  const inside = sim.ball as unknown as BallInside;
  if (run.shifted) run.shifted.t -= d * DT;
  if (!run.hit) {
    // the seat's view was not touched: keep the prediction it made, and step the present ball
    if (inside.predictedVersion === run.verAtLoad) run.viewCache = { snap: capture([sim.ball.predictor]), fid: run.flight[v] };
    run.viewed.length = 0;
    restore(now.ball);
    restore(now.judge);
    restoreCache(sim, now.cache);
    ballAndJudge(run);
    return;
  }
  // touched in the seat's view, d ticks ago by the ball's time: fly the new ball on to the present
  const lt = sim.ball.lastTouch;
  if (lt && lt !== run.shifted) lt.t -= d * DT;
  sim.ball.lastLaunchT -= d * DT;
  run.viewCache = null;
  run.rewinds++;
  retold(run, v, () => {
    run.pending.push(...run.viewed);
    run.viewed.length = 0;
    const write = (k: number, fresh: boolean): void => {
      const p = captureParts(sim, seat);
      if (run.pre[k])
        Object.assign(run.pre[k], { ball: p.ball, cache: { snap: p.cache.snap, pv: -1 }, judge: p.judge, ballLive: p.ballLive });
      noteFlight(run, k, fresh);
      if (k - 1 >= 1 && k - 1 < n) run.final[k - 1] = ballPos(sim);
    };
    write(v + 1, true);
    for (let k = v + 1; k <= n; k++) {
      run.at = k;
      ballAndJudge(run);
      run.replayed++;
      write(k + 1, false);
    }
    run.at = n;
    return true;
  });
  inside.predictedVersion = -1;
  if (sim.ball.active && run.oldActive) run.jumps.push({ tick: n, dist: dist(run.oldNext.p, sim.ball.pos) });
}

function intentFor(run: Run, k: number): Intent {
  const have = run.known.get(k);
  if (have) return copyIntent(have);
  for (let j = k - 1; j >= 1; j--) {
    const before = run.known.get(j);
    if (before) return quiet(before);
  }
  return quiet(run.stream[1]);
}

function hearRollback(run: Run, n: number, dt: number, policy: Extract<Policy, { kind: 'rollback' }>): void {
  const { sim, seat } = run;
  const skip = policy.skip ?? [];
  let from = Infinity;
  for (const x of (run.deliveries.get(n) ?? []).slice().sort((a, b) => a.stamp - b.stamp)) {
    const have = run.known.get(x.stamp);
    const next = have ? merge(have, x.intent) : copyIntent(x.intent);
    run.known.set(x.stamp, next);
    // a command for a tick already played, that is not what the server played there
    if (x.stamp < n && x.stamp >= 1 && !sameIntent(next, run.used[x.stamp] ?? quiet(run.stream[1]))) from = Math.min(from, x.stamp);
  }
  if (from < n) {
    const now = run.pre[n];
    const then = run.pre[from];
    const was = ballPos(sim);
    run.touches.length = run.touches.filter((t) => t.tick < from).length;
    retold(run, from, () => {
      // ---- put the simulation back
      putBall(run, then, policy.cache ?? 'restored', now);
      restore(then.body);
      restoreAction(then.action);
      restore(then.seat);
      if (!skip.includes('contact')) restoreContact(sim, then);
      if (skip.includes('judge')) restore(now.judge);
      if (!skip.includes('dice')) restore(then.rng);
      if (!skip.includes('clock')) sim.simTime = then.simTime;
      // ---- and play it again with what is now known
      for (let k = from; k < n; k++) {
        run.n = k;
        run.at = k;
        const i = intentFor(run, k);
        run.used[k] = i;
        origHear.call(seat, dt, copyIntent(i));
        origStep.call(sim, DT);
        run.replayed++;
        logTick(run, k, false);
        const ext = run.external.get(k + 1);
        if (ext) putBall(run, ext, 'restored', now);
        const p = captureParts(sim, seat);
        run.pre[k + 1] = p;
        if (ext) run.external.set(k + 1, p);
      }
      run.n = n;
      run.at = n;
      if (skip.includes('clock')) sim.simTime = now.simTime;
      return true;
    });
    run.rewinds++;
    const is = ballPos(sim);
    if (was && is && dist(was, is) > 1e-9) run.jumps.push({ tick: n, dist: dist(was, is) });
  }
  const i = intentFor(run, n);
  run.used[n] = i;
  origHear.call(seat, dt, copyIntent(i));
}

// ---------------------------------------------------------------- stepping a tick

function step(this: Simulation, dt: number): void {
  const run = last && last.sim === this ? last : null;
  if (!current || !run) return realStep.call(this, dt);
  const n = run.n;
  run.at = n;
  if (run.policy.kind === 'view' && run.policy.d > 0) stepView(run, n, run.policy);
  else origStep.call(this, dt);
  run.versionAfterStep = this.ball.version;
  logTick(run, n, true);
  release(run, n);
}

// ---------------------------------------------------------------- playing a scene

/**
 * Play a touch scene's hands through a server policy. `stream` is the hands (from a `truth` run of
 * the same scene); without it the scene's own hands are heard on time and kept.
 */
export function playScene(sc: TouchScene, policy: Policy, stream?: Intent[], o: { seed?: number; others?: boolean } = {}): Outcome {
  if (policy.kind !== 'truth' && !stream) throw new Error('a policy needs the hands of a run with no lag');
  const seed = o.seed;
  current = { policy, stream: stream ?? [], others: o.others ?? false };
  runs.clear();
  last = null;
  Seat.prototype.hear = hear;
  Simulation.prototype.step = step;
  try {
    sc.run(0, seed);
  } finally {
    Seat.prototype.hear = origHear;
    Simulation.prototype.step = realStep;
    current = null;
  }
  const run = last as Run | null;
  if (!run) throw new Error('the scene never played a seat');
  const real = run.touches.filter((t) => t.grade !== '');
  return {
    policy,
    stream: run.stream,
    ticks: run.n,
    touches: run.touches,
    touch: real.length ? real[real.length - 1] : null,
    shown: run.shown,
    final: run.final,
    athShown: run.athShown,
    athFinal: run.athFinal,
    jumps: run.jumps,
    rewinds: run.rewinds,
    replayed: run.replayed,
    kept: run.kept,
    takenBack: run.takenBack,
    told: run.told,
    sizes: run.sizes,
  };
}

// ---------------------------------------------------------------- reading two runs against each other

const FLY_ENV: BallEnv = { netTop: COURT.netHeightMen };

/** where a ball first comes down, flown with the game's own step */
export function landing(from: BallState): { x: number; z: number; t: number } | null {
  const s = copyBall(from, makeBall());
  const events: CollisionEvent[] = [];
  for (let k = 1; k <= 600; k++) {
    events.length = 0;
    stepBall(s, DT, FLY_ENV, events);
    const floor = events.find((e) => e.kind === 'floor');
    if (floor) return { x: floor.x, z: floor.z, t: k * DT };
  }
  return null;
}

/** the ball `ticks` steps on, flown with the game's own step */
export function flown(from: BallState, ticks: number): BallState {
  const s = copyBall(from, makeBall());
  for (let k = 0; k < ticks; k++) stepBall(s, DT, FLY_ENV);
  return s;
}

export interface Difference {
  /** the touch is the touch with no lag: the same grade and note, the same timing error, the same ball off it */
  same: boolean;
  grade: string;
  note: string;
  sameGrade: boolean;
  /** the timing error against the one with no lag (ms, + is later); NaN when either has none */
  errMs: number;
  /** the ball off the touch against the one with no lag: where it was (m), its velocity (m/s), where it comes down (m) */
  postP: number;
  postV: number;
  land: number;
  speed: number;
  /** the athlete at the touch against where it was with no lag (m) */
  body: number;
  /** the furthest the ball as it stands is from the ball with no lag, on any tick from `fromTick` on (m) */
  after: number;
  lost: boolean;
}

/** the timing error a touch was graded on (s): a swing's release, a set's release, a pass's lead */
export function timing(t: TouchSeen | null): number {
  if (!t || !t.act) return NaN;
  if (t.kind === 'pass' || t.kind === 'dig') return -(t.act.contactT - t.act.t0);
  if (t.kind === 'block') return NaN;
  return t.act.err;
}

export function difference(truth: Outcome, got: Outcome, fromTick: number): Difference {
  const a = truth.touch;
  const b = got.touch;
  const lost = !b || b.grade === 'Miss';
  const la = a ? landing(a.post) : null;
  const lb = b && !lost ? landing(b.post) : null;
  let after = 0;
  for (let k = fromTick; k < Math.min(truth.final.length, got.final.length); k++) {
    const p = truth.final[k];
    const q = got.final[k];
    if (p && q) after = Math.max(after, dist(p, q));
  }
  const errMs = (timing(b) - timing(a)) * 1000;
  const vd = a && b ? dist(a.post.v, b.post.v) : NaN;
  const pd = a && b ? dist(a.post.p, b.post.p) : NaN;
  const sameGrade = !!a && !!b && a.grade === b.grade && a.note === b.note;
  return {
    same: sameGrade && !lost && pd < 1e-6 && vd < 1e-6 && (Number.isNaN(errMs) || Math.abs(errMs) < 1e-3) && after < 1e-6,
    grade: b ? b.grade : 'none',
    note: b ? b.note : 'never touched',
    sameGrade,
    errMs,
    postP: pd,
    postV: vd,
    land: la && lb ? Math.hypot(la.x - lb.x, la.z - lb.z) : NaN,
    speed: b ? b.speed : 0,
    body: a && b ? dist(a.at, b.at) : NaN,
    after,
    lost,
  };
}
