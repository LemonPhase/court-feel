import * as THREE from 'three';
import { DEFAULT_SETTINGS, SERVE, TIMING, type PositionId, type SetLevel } from '../../../../src/config';
import { clamp01, lerp } from '../../../../src/core/mathx';
import type { Athlete } from '../../../../src/game/athlete';
import { ContactSystem, tossGroove, type ContactEvent } from '../../../../src/game/contact';
import type { Intent } from '../../../../src/game/intent';
import type { Seat } from '../../../../src/game/seat';
import type { BallState } from '../../../../src/physics/ball';
import { solveApex } from '../../../../src/physics/solve';
import { scene, type Scene } from '../../../../tests/scene';
import { handsStream, type HandEdit, type Shift } from './hands';
import { DT, HZ, recorder, type ContactRec, type Recording } from './record';

// One touch each, on a real simulation (tests/scene.ts), by a player's seat that is handed scripted
// hands (./hands.ts). Each scene first plays itself with no timing asked of it, to read when the
// ball gets there, and dates its hands from that: at no delay they earn the best grade. A scene is
// then played again with the hands delivered late.
//
// What is the same in every scene:
// - the player has a new player's settings (aim assist and set aim assist 0.55), as
//   tests/headlessGame.ts gives them;
// - the dice are held still unless a seed is asked for (a roll is 0.5, or 0.25 in the set scenes,
//   where it makes the set's spread zero), so what changes with the delay is the timing alone;
// - the seat is heard once a tick (a 120 fps client), so a delay can be any number of ticks;
// - an attack or a serve is aimed at the middle of the far court, 6 m deep.

const AIM_DEPTH = 6;
const speedOf = (b: BallState): number => Math.hypot(b.v.x, b.v.y, b.v.z);
const ZERO = { x: 0, y: 0, z: 0 };

export interface TouchResult {
  touched: boolean;
  kind: string;
  /** the grade, `Miss` (a swing at nothing, a lift) or `none` (the ball was never touched) */
  grade: string;
  note: string;
  /** the timing error the grade was read from (ms, + is late); NaN when there is none */
  errMs: number;
  /** the ball's speed off the touch (m/s) */
  speed: number;
  /** the ball's first floor contact after the scene's ball was sent */
  land: { x: number; z: number } | null;
  /** the judge's call, if it made one */
  call: string;
  /** where the touch sent the ball, as the contact system reports it (a pass's or a set's target with its error; null for none) */
  target: { x: number; z: number } | null;
  contactTick: number;
  rec: ContactRec | null;
  recording: Recording;
  extra: Record<string, number | string>;
}

export interface TouchScene {
  id: string;
  label: string;
  /** what the scripted hands do */
  hands: string;
  /** what "late by d" means for these hands */
  late: string;
  run(delayTicks: number, seed?: number): TouchResult;
}

interface Stage {
  s: Scene;
  me: Athlete;
  seat: Seat;
  r: ReturnType<typeof recorder>;
  events: ContactEvent[];
  floors: { tick: number; x: number; z: number }[];
  /** how high the seat's athlete was in its jump at its first touch (0..1), NaN on the floor */
  hf: number;
}

function stage(
  role: PositionId,
  at: { x: number; z: number; yaw: number },
  o: { level?: SetLevel; roll?: number; seed?: number } = {},
): Stage {
  const st = { events: [], floors: [], hf: NaN } as unknown as Stage;
  const s = scene({
    seed: o.seed,
    dice: o.seed === undefined ? { roll: o.roll ?? 0.5 } : 'seeded',
    hooks: {
      aimAssist: () => DEFAULT_SETTINGS.aimAssist,
      setAssist: () => DEFAULT_SETTINGS.setAimAssist,
      setLevel: () => o.level ?? 'easy',
      aimTargetFor: (a, out) => out.set(0, 0, -a.side * AIM_DEPTH),
      contact: (ev) => {
        if (ev.athlete === st.me && !st.events.length)
          st.hf = ev.athlete.state === 'air' && ev.athlete.jumpH > 0 ? ev.athlete.pos.y / ev.athlete.jumpH : NaN;
        st.events.push(ev);
        st.r.onContact(ev);
      },
      ballEvent: (e) => {
        if (e.kind === 'floor') st.floors.push({ tick: st.r.rec.ticks + 1, x: e.x, z: e.z });
      },
    },
  });
  st.s = s;
  st.r = recorder(s.sim, { maxTicks: 1200 });
  st.me = s.athlete(role, 1, at, { user: true });
  st.seat = s.sim.seatOf(st.me)!;
  st.seat.place(at.x, at.z, at.yaw);
  st.r.athlete(st.me);
  return st;
}

/** play the stage: each tick the seat hears its hands, then the simulation steps once. Stops at `until`, or `ticks` */
function play(
  st: Stage,
  hands: (tick: number) => Intent,
  o: { ticks?: number; before?: (tick: number) => void; until?: (tick: number) => boolean },
): void {
  for (let n = 1; n <= (o.ticks ?? 900); n++) {
    o.before?.(n);
    st.seat.hear(DT, hands(n));
    st.s.step(1);
    st.r.afterStep();
    if (o.until?.(n)) break;
  }
}

function result(st: Stage, extra: Record<string, number | string> = {}): TouchResult {
  const rec = st.r.rec;
  const c = rec.contacts.find((x) => x.who.a === st.me) ?? null;
  const ev = st.events.find((e) => e.athlete === st.me) ?? null;
  const out = st.s.outcomes[0]?.o;
  const act = c?.act?.act;
  return {
    touched: !!c && !c.miss,
    kind: c?.kind ?? 'none',
    grade: c ? c.grade : 'none',
    note: ev?.note ?? '',
    errMs: act && (act.kind === 'swing' || act.kind === 'set') ? act.err * 1000 : NaN,
    speed: c && !c.miss ? c.speed : 0,
    land: st.floors.length ? { x: st.floors[0].x, z: st.floors[0].z } : null,
    call: out ? `${out.kind}${out.netTouch ? ' (net)' : ''} ${out.side === 1 ? 'own side' : 'their side'}` : 'no call',
    target: ev && c && !c.miss ? { x: ev.target.x, z: ev.target.z } : null,
    contactTick: c?.tick ?? -1,
    rec: c,
    recording: rec,
    extra: { ...extra, ...(Number.isNaN(st.hf) ? {} : { jumpHeight: Math.round(st.hf * 100) / 100 }) },
  };
}

/** the ball has come down (a few ticks are played on, for the judge) */
const landed = (st: Stage) => {
  let since = -1;
  return (): boolean => {
    if (st.floors.length && since < 0) since = 0;
    if (since >= 0) since++;
    return since > 6;
  };
};

const ms = (seconds: number): number => Math.round(seconds * 1000);

// ---------------------------------------------------------------- a pass, and a dig

/**
 * A libero stands where the ball comes down onto the platform and only times the arms: the pass
 * button goes down the ideal lead before the ball arrives (`TIMING.passLead`, or `digLead` for a
 * hard-driven ball) and stays down.
 */
function passScene(hard: boolean): TouchScene {
  const SEND = 30;
  const go = (edits: HandEdit[], shift: Shift, seed?: number): Stage => {
    const st = stage('L', { x: 0, z: hard ? 5.5 : 6, yaw: 0 }, { seed });
    const P = st.s.sim.contact.platformPoint(st.me, new THREE.Vector3());
    const to = { x: P.x, y: P.y, z: P.z };
    const send = (): void => {
      // a driven ball from their left pin, 25 m/s; or a float serve's pace from their end line
      if (hard) st.s.send({ from: { x: -2, y: 3.0, z: -0.8 }, to, time: 0.25 }, { athlete: null, kind: 'spike', side: -1 });
      else st.s.send({ from: { x: 0.5, y: 2.3, z: -7 }, to, apex: 5.2 }, { athlete: null, kind: 'serve', side: -1 });
    };
    play(st, handsStream(edits, 0, shift), { before: (n) => (n === SEND ? send() : undefined), until: landed(st) });
    return st;
  };
  const idealFor = (incoming: number): number => lerp(TIMING.passLead, TIMING.digLead, clamp01((incoming - 12) / 10));
  let cal: { press: number } | null = null;
  const calibrate = (): { press: number } => {
    if (cal) return cal;
    // arms out from the start: when does the ball meet them, and how fast is it then
    const c = result(go([{ tick: SEND, press: 'pass' }], () => 0)).rec;
    if (!c?.hit) throw new Error('the pass scene never met the ball');
    cal = { press: c.tick + 1 - Math.round(idealFor(speedOf(c.hit.pre)) * HZ) };
    return cal;
  };
  return {
    id: hard ? 'dig' : 'pass',
    label: hard ? 'Dig of a hard-driven ball (25 m/s off the hand)' : 'Pass of a serve at a float serve’s pace',
    hands: `stands on the spot; the pass button goes down ${hard ? 'the dig lead' : 'the pass lead'} before the ball arrives and stays down`,
    late: 'the press is delivered d later against the same ball',
    run(d, seed) {
      const k = calibrate();
      const st = go([{ tick: k.press, press: 'pass' }], () => d, seed);
      const res = result(st);
      const c = res.rec;
      if (c?.hit && c.act) {
        const incoming = speedOf(c.hit.pre);
        const lead = c.tick / HZ - c.act.act.t0;
        res.errMs = (idealFor(incoming) - lead) * 1000;
        res.extra.incoming = Math.round(incoming * 10) / 10;
        res.extra.leadMs = ms(lead);
      }
      return res;
    },
  };
}

// ---------------------------------------------------------------- a set

/**
 * A setter stands still on the spot with a pass dropping onto the hands. `on time`: the right
 * button goes down as the ball reaches the hands and comes up at the top of the bar. `hands early`:
 * it goes down 0.3 s before the ball (what Easy lets a beginner do for free).
 *
 * Late by d, two readings. `same hands`: the press and the release are both delivered d later.
 * `watched bar`: the press is delivered d later, and the release is dated from the catch the
 * host then made, plus d: a player who lets go when the bar they are shown is full, on a machine
 * that shows the host's catch one way late and sends the release one way late.
 */
function setScene(level: SetLevel, style: 'on time' | 'hands early', model: 'same hands' | 'watched bar'): TouchScene {
  const SEND = 60;
  const YAW = Math.PI / 2;
  const go = (edits: HandEdit[], shift: Shift, seed?: number, watch?: (st: Stage) => void): Stage => {
    const st = stage('S', { x: 1.1, z: 0.65, yaw: YAW }, { level, roll: 0.25, seed });
    const H = st.s.sim.contact.handsPoint(st.me, new THREE.Vector3());
    const to = { x: H.x, y: H.y, z: H.z };
    const done = landed(st);
    play(st, handsStream(edits, YAW, shift), {
      before: (n) =>
        n === SEND
          ? void st.s.send({ from: { x: -1.5, y: 1.0, z: 6.5 }, to, apex: 5.5 }, { athlete: null, kind: 'pass', side: 1 })
          : undefined,
      until: () => {
        watch?.(st);
        return done();
      },
    });
    return st;
  };
  /** play with the button held and never let go: when the host catches the ball (s), or -1 */
  const catchOf = (press: number, d: number): number => {
    let arrive = -1;
    go(
      [{ tick: press, press: 'block' }],
      () => d,
      undefined,
      (st) => {
        const act = st.me.action;
        if (arrive < 0 && act?.kind === 'set' && act.absorbing) arrive = act.arriveT;
      },
    );
    return arrive;
  };
  let cal: { press: number; release: number } | null = null;
  const calibrate = (): { press: number; release: number } => {
    if (cal) return cal;
    // nobody's hands: when does the ball reach the hands
    let ideal = -1;
    go(
      [],
      () => 0,
      undefined,
      (st) => {
        if (ideal < 0 && st.s.sim.ball.active) ideal = st.s.sim.contact.setCatch(st.me)?.t ?? -1;
      },
    );
    if (ideal < 0) throw new Error('the set scene’s pass never reaches the hands');
    const press = Math.round((ideal - (style === 'on time' ? 0 : 0.3)) * HZ) + 1;
    const arrive = catchOf(press, 0);
    if (arrive < 0) throw new Error('the set scene’s setter never caught the ball');
    cal = { press, release: Math.round((arrive + TIMING.setLoad) * HZ) + 1 };
    return cal;
  };
  return {
    id: `set-${level}-${style === 'on time' ? 'ontime' : 'early'}-${model === 'same hands' ? 'same' : 'bar'}`,
    label: `Set, ${level}, ${style === 'on time' ? 'catch pressed as the ball arrives' : 'hands up 0.3 s early'}`,
    hands: `stands still on the spot; ${style === 'on time' ? 'right button down as the ball reaches the hands' : 'right button down 0.3 s before the ball'}, up at the top of the bar`,
    late:
      model === 'same hands'
        ? 'press and release both delivered d later'
        : 'press delivered d later; release d after the top of the bar the host’s catch gives',
    run(d, seed) {
      const k = calibrate();
      let edits: HandEdit[] = [
        { tick: k.press, press: 'block' },
        { tick: k.release, release: 'block' },
      ];
      let shift: Shift = () => d;
      if (model === 'watched bar') {
        const arrive = catchOf(k.press, d);
        // (never caught: the button is let go when the player sees there is nothing to push)
        const release = arrive < 0 ? k.release + d : Math.round((arrive + TIMING.setLoad) * HZ) + 1 + d;
        edits = [
          { tick: k.press, press: 'block' },
          { tick: release, release: 'block', group: 'push' },
        ];
        shift = (e) => (e.group === 'push' ? 0 : d);
      }
      const st = go(edits, shift, seed);
      const res = result(st);
      const act = res.rec?.act?.act;
      if (act && act.kind === 'set') {
        res.extra.catchErrMs = ms(act.catchErr);
        res.extra.greenMs = ms(act.green);
        res.extra.goodMs = ms(act.good);
      }
      return res;
    },
  };
}

// ---------------------------------------------------------------- an approach, a jump and a swing

/**
 * An outside hitter runs in from 6 m, plants (the jump button held for a full load), winds up for
 * 0.4 s (full power) and lets go a swing's time before the ball is at the hand. The set is built
 * for that run: it comes down through the hand at the top of the jump.
 *
 * Late by d, two readings. `all late`: every edit d later, the run and the jump too, as on a
 * machine that shows the player their own athlete only as the host has it. `arm late`: the body is
 * on time and only the attack button is late (a player who has learnt to start the run early, or a
 * machine that moves their athlete at once and sends the swing).
 */
function spikeScene(model: 'all late' | 'arm late'): TouchScene {
  const RUN = 24;
  const JUMP = RUN + 84;
  const HOLD = 0.4;
  const body: HandEdit[] = [
    { tick: RUN, move: { x: 0, z: -1, sprint: true } },
    { tick: JUMP, press: 'jump' },
    { tick: JUMP, move: { x: 0, z: 0 } },
    { tick: JUMP + 36, release: 'jump' },
  ];
  const FROM = { x: 1.0, y: 2.4, z: 0.8 };
  const go = (
    edits: HandEdit[],
    shift: Shift,
    set: { tick: number; v: typeof ZERO } | null,
    seed?: number,
    watch?: (st: Stage) => boolean,
  ): Stage => {
    const st = stage('OH', { x: -3.3, z: 6.0, yaw: 0 }, { seed });
    const done = landed(st);
    play(st, handsStream(edits, 0, shift), {
      before: (n) =>
        set && n === set.tick ? void st.s.send({ from: FROM, v: set.v }, { athlete: null, kind: 'set', side: 1 }) : undefined,
      until: () => (watch ? watch(st) : done()),
      ticks: 600,
    });
    return st;
  };
  let cal: { set: { tick: number; v: typeof ZERO }; press: number; release: number } | null = null;
  const calibrate = (): NonNullable<typeof cal> => {
    if (cal) return cal;
    // the run and the jump alone: when is the top of the jump, and where is the hand then
    let tApex = -1;
    const ideal = new THREE.Vector3();
    go(
      body,
      () => 0,
      null,
      undefined,
      (st) => {
        if (st.me.state !== 'air') return false;
        const up = st.me.timeToApex();
        tApex = st.s.sim.simTime + up;
        st.me.idealContact(ideal, st.me.predictAir(up, new THREE.Vector3()));
        return true;
      },
    );
    if (tApex < 0) throw new Error('the spike scene’s hitter never left the floor');
    const v = { x: 0, y: 0, z: 0 };
    const flight = solveApex(FROM, { x: ideal.x, y: ideal.y, z: ideal.z }, ideal.y + 1.6, ZERO, v);
    const set = { tick: Math.round((tApex - flight.T) * HZ) + 1, v };
    if (set.tick < 1) throw new Error('the set has to leave before the clock starts: the hitter must stand longer');
    // the same jump under that set, no arm: once off the floor, when is the ball at the hand
    let best = -1;
    go(
      body,
      () => 0,
      set,
      undefined,
      (st) => {
        if (st.me.state !== 'air') return false;
        best = st.s.sim.contact.ideal(st.me, st.s.sim.simTime, 0.9)?.t ?? -1;
        return true;
      },
    );
    if (best < 0) throw new Error('the spike scene’s set never comes near the hand');
    const release = Math.round((best - ContactSystem.swingLead(ContactSystem.chargeFor(HOLD))) * HZ) + 1;
    cal = { set, press: release - Math.round(HOLD * HZ), release };
    return cal;
  };
  return {
    id: model === 'all late' ? 'spike' : 'spike-arm',
    label: 'Approach, jump and spike (full wind-up)',
    hands: 'runs in for 0.7 s, plants with a full load, attack button down 0.4 s, up a swing’s time before the ball is at the hand',
    late:
      model === 'all late'
        ? 'the run, the jump, the press and the release are all delivered d later against the same set'
        : 'the run and the jump on time; the attack button’s press and release d later',
    run(d, seed) {
      const k = calibrate();
      const edits: HandEdit[] = [
        ...body,
        { tick: k.press, press: 'attack', group: 'arm' },
        { tick: k.release, release: 'attack', group: 'arm' },
      ];
      return result(go(edits, model === 'all late' ? () => d : (e) => (e.group === 'arm' ? d : 0), k.set, seed));
    },
  };
}

// ---------------------------------------------------------------- a block

/**
 * A middle at the net puts the hands up, plants with a full load and goes straight up. The attack
 * is built for that jump: 22 m/s from 0.9 m behind the net, through the middle of the hands at the
 * top of the jump.
 */
function blockScene(): TouchScene {
  const HANDS = 20;
  const JUMP = 40;
  const SPEED = 22;
  const FROM = { x: 0.06, y: 3.2, z: -0.9 };
  const body: HandEdit[] = [
    { tick: HANDS, press: 'block' },
    { tick: JUMP, press: 'jump' },
    { tick: JUMP + 36, release: 'jump' },
  ];
  const go = (
    shift: Shift,
    attack: { tick: number; v: typeof ZERO } | null,
    seed?: number,
    watch?: (st: Stage, n: number) => void,
  ): Stage => {
    const st = stage('MB', { x: 0, z: 0.45, yaw: 0 }, { seed });
    const hitter = st.s.athlete('OH', -1, { x: 0, z: -1.2 });
    st.r.athlete(hitter);
    const done = landed(st);
    play(st, handsStream(body, 0, shift), {
      before: (n) =>
        attack && n === attack.tick ? void st.s.send({ from: FROM, v: attack.v }, { athlete: hitter, kind: 'spike', side: -1 }) : undefined,
      until: (n) => {
        watch?.(st, n);
        return attack ? done() : n > 220;
      },
      ticks: 500,
    });
    return st;
  };
  let cal: { tick: number; v: typeof ZERO } | null = null;
  const calibrate = (): NonNullable<typeof cal> => {
    if (cal) return cal;
    // the jump alone: when is its top, and where is the middle of the hands then
    let top = -1;
    let apex = 0;
    const mid = { x: 0, y: 0, z: 0 };
    go(
      () => 0,
      null,
      undefined,
      (st, n) => {
        const hands = st.me.action?.kind === 'block' ? st.me.action.hands : undefined;
        if (st.me.pos.y <= top || !hands || hands.length < 2) return;
        top = st.me.pos.y;
        apex = n;
        mid.x = (hands[0].c.x + hands[1].c.x) / 2;
        mid.y = (hands[0].c.y + hands[1].c.y) / 2;
        mid.z = (hands[0].c.z + hands[1].c.z) / 2;
      },
    );
    if (top <= 0) throw new Error('the block scene’s blocker never left the floor');
    const dx = mid.x - FROM.x;
    const dy = mid.y - FROM.y;
    const dz = mid.z - FROM.z;
    const len = Math.hypot(dx, dy, dz);
    cal = { tick: apex - Math.round((len / SPEED) * HZ) + 1, v: { x: (dx / len) * SPEED, y: (dy / len) * SPEED, z: (dz / len) * SPEED } };
    return cal;
  };
  return {
    id: 'block',
    label: 'Block of a 22 m/s attack',
    hands:
      'stands at the net; right button down (hands up), then the jump button held for a full load; the ball is at the hands at the top of the jump',
    late: 'the hands and the jump are delivered d later against the same attack',
    run(d, seed) {
      const st = go(() => d, calibrate(), seed);
      const res = result(st);
      const ev = st.events.find((e) => e.athlete === st.me);
      if (ev?.where) res.extra.where = ev.where;
      return res;
    },
  };
}

// ---------------------------------------------------------------- a serve

/**
 * A standing float serve from where the Serve Drill stands the player: the toss button held for the
 * serve's own toss, the attack button down 0.34 s (full power), up a swing's time before the toss
 * is at the hand.
 *
 * Late by d, two readings. `same hands`: everything d later, the toss too, so nothing changes
 * against the ball (the toss is the server's own). `watched toss`: the toss is the host's when it
 * gets there, and the swing is d late against it: a player who swings at the toss they are shown,
 * one way late, and whose release travels one way.
 */
function serveScene(model: 'same hands' | 'watched toss'): TouchScene {
  const TOSS = 30;
  const UP = TOSS + Math.round(tossGroove() * HZ);
  const HOLD = 0.34;
  const toss: HandEdit[] = [
    { tick: TOSS, press: 'toss', group: 'toss' },
    { tick: UP, release: 'toss', group: 'toss' },
  ];
  const go = (edits: HandEdit[], shift: Shift, seed?: number, watch?: (st: Stage, n: number) => boolean): Stage => {
    const st = stage('OH', { x: 0, z: 9 + SERVE.float.back, yaw: 0 }, { seed });
    const done = landed(st);
    play(st, handsStream(edits, 0, shift), { until: (n) => (watch ? watch(st, n) : done()), ticks: 700 });
    return st;
  };
  let cal: { press: number; release: number } | null = null;
  const calibrate = (): NonNullable<typeof cal> => {
    if (cal) return cal;
    let best = -1;
    go(
      toss,
      () => 0,
      undefined,
      (st, n) => {
        if (n < UP + 6) return false;
        best = st.s.sim.contact.ideal(st.me, st.s.sim.simTime, 1.5)?.t ?? -1;
        return true;
      },
    );
    if (best < 0) throw new Error('the serve scene’s toss never comes down to the hand');
    const release = Math.round((best - ContactSystem.swingLead(ContactSystem.chargeFor(HOLD))) * HZ) + 1;
    cal = { press: release - Math.round(HOLD * HZ), release };
    if (cal.press <= UP) throw new Error('the serve scene’s wind-up would start before the toss');
    return cal;
  };
  return {
    id: `serve-${model === 'same hands' ? 'same' : 'toss'}`,
    label: 'Standing float serve',
    hands: 'toss button held for the serve’s own toss; attack button down 0.34 s, up a swing’s time before the toss is at the hand',
    late:
      model === 'same hands'
        ? 'the toss, the press and the release all delivered d later'
        : 'the toss as delivered; the press and the release d later against it',
    run(d, seed) {
      const k = calibrate();
      const edits: HandEdit[] = [...toss, { tick: k.press, press: 'attack' }, { tick: k.release, release: 'attack' }];
      return result(go(edits, model === 'same hands' ? () => d : (e) => (e.group === 'toss' ? 0 : d), seed));
    },
  };
}

export const TOUCH_SCENES: TouchScene[] = [
  passScene(false),
  passScene(true),
  setScene('easy', 'hands early', 'watched bar'),
  setScene('easy', 'on time', 'watched bar'),
  setScene('easy', 'on time', 'same hands'),
  setScene('normal', 'on time', 'watched bar'),
  setScene('hard', 'on time', 'watched bar'),
  spikeScene('all late'),
  spikeScene('arm late'),
  blockScene(),
  serveScene('watched toss'),
  serveScene('same hands'),
];
