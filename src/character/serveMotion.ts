import * as THREE from 'three';
import { BALL, PLAYER, SERVE_FORM, type ServeDraw, type ServeKey, type ServeKind, type ServeMoment, type ServeTossHand } from '../config';
import { clamp, clamp01, damp, lerp, smooth01, smoothstep, wrapAngle } from '../core/mathx';
import { riseTime } from '../game/approach';
import { paceAt, runStyle } from '../game/serveRun';
import type { Action, Athlete, ServeCue } from '../game/athlete';
import { dimsFor, type RigDims } from '../game/proportions';
import { hash01, spread2 } from './setMotion';

/**
 * A serve as the body does it, from the ball in the hands to walking on into the court (`SERVE_FORM`).
 * The animator (athleteView.ts) asks where the feet, the trunk and the arms are; nothing here is read by
 * the play (docs/adr/0008).
 *
 *  - The simulation has the serve's moments: the toss, the plant, the take-off, the hit, the landing. Every
 *    pose belongs to one of them (`ServeKey`), so a higher toss or a later hit stretches the serve and never
 *    breaks it. A moment still to come is worked out from the plan (an AI server's) or from the ball.
 *  - The steps are counted back from the plant, and each comes down where the body will be by then. A foot
 *    on the floor stays where it is and rolls on its heel or its ball.
 *  - Who serves how (`serveStyle`) comes from the player and the turn alone, and each serve is a little
 *    different on top: the same for the same moment, since the picture is traced (`npm run trace`).
 */

const RAD = Math.PI / 180;
/** the forecast's step, and the least time between two keys (s) */
const TICK = 1 / 60;
/** the cue is said every step: older than this (s), it is over */
const STALE = 0.05;
/** with no swing yet, the hit is never nearer than this (s; a swing takes a little longer, `TIMING.swingCharged`): the arm waits, laid back */
const LEAD = 0.08;

/** how this serve differs from the book, -1 to 1 each (`SERVE_FORM.vary`) */
const MANNER = ['turn', 'arch', 'lift', 'fore', 'bend', 'early', 'sink', 'legs', 'width', 'toes', 'stride', 'land', 'hold'] as const;
type Manner = Record<(typeof MANNER)[number], number>;

export interface ServeStyle {
  kind: ServeKind;
  draw: ServeDraw;
  toss: ServeTossHand;
  /** the take-off: 0 glides on through it, 1 sinks deep and stops the run */
  stop: number;
  /** a jump float off one foot */
  oneFoot: boolean;
  /** in the air: 0 both heels kicked up behind, 1 one leg long and the other trailing (a jump serve) */
  open: number;
  /** how far a float's hand is pulled back off the ball (0: it stays out in front) */
  recoil: number;
  m: Manner;
}

/** the one of `shares` that `u` (0..1) falls on */
function pick<T extends string>(shares: Record<T, number>, u: number): T {
  const all = (Object.keys(shares) as T[]).filter((k) => shares[k] > 0);
  for (const k of all) if ((u -= shares[k]) < 0) return k;
  return all[all.length - 1];
}

/** how the player `id` serves in their `turn`, and what is different about the serve that starts at `at` (s) */
export function serveStyle(id: number, turn: number, kind: ServeKind, yours: boolean, at: number): ServeStyle {
  const { share, vary, yours: Y } = SERVE_FORM;
  const ms = Math.round(at * 1000);
  const m = {} as Manner;
  MANNER.forEach((k, i) => (m[k] = vary.habit * spread2(id, turn, 10 + i) + (1 - vary.habit) * spread2(id, ms, 40 + i)));
  const draw = yours ? (Y.draw as ServeDraw) : pick(share.draw[kind], hash01(id, turn, 1));
  const toss = yours ? (Y.toss[kind] as ServeTossHand) : pick(share.toss[kind], hash01(id, turn, 2));
  return {
    kind,
    draw,
    toss,
    stop: yours ? Y.stop : hash01(id, turn, 3),
    oneFoot: kind === 'jumpFloat' && !yours && hash01(id, turn, 4) < share.oneFoot[toss],
    open: yours ? Y.open : hash01(id, turn, 6),
    recoil: hash01(id, turn, 5) ** 2,
    m,
    ...(SERVE_FORM as { force?: Partial<ServeStyle> }).force,
  };
}

/** where each channel of the pose is in one row: the trunk's, the hitting arm's, the other's, the legs' */
const TRUNK = 0;
const HIT = 5;
const OFF = 10;
const LEGS = 15;
const ROW = 21;

type Moments = Record<ServeMoment, number>;

/** a smooth path through keys at their times: each channel's speed at a key is the way it is going there, none where it turns round */
function through(ks: readonly ServeKey[], T: Moments, now: number, out: number[], at: number): void {
  const n = ks.length;
  const time = _t;
  for (let j = n - 1; j >= 0; j--) {
    time[j] = T[ks[j][0]] + ks[j][1];
    // (squeezed together, the later ones have their time: the hit is what it is about)
    if (j < n - 1) time[j] = Math.min(time[j], time[j + 1] - TICK);
  }
  let i = 0;
  while (i < n - 2 && now >= time[i + 1]) i++;
  const h = time[i + 1] - time[i];
  const u = clamp01((now - time[i]) / h);
  const [u2, u3] = [u * u, u * u * u];
  const slope = (k: number, c: number): number => {
    if (k <= 0 || k >= n - 1) return 0;
    const [h0, h1] = [time[k] - time[k - 1], time[k + 1] - time[k]];
    const d0 = (ks[k][2][c] - ks[k - 1][2][c]) / h0;
    const d1 = (ks[k + 1][2][c] - ks[k][2][c]) / h1;
    if (d0 * d1 <= 0) return 0;
    // (the harmonic mean, weighted by the two spans: never past either key)
    const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
    return (w0 + w1) / (w0 / d0 + w1 / d1);
  };
  const [a, b] = [ks[i][2], ks[i + 1][2]];
  for (let c = 0; c < a.length; c++)
    out[at + c] =
      (2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * h * slope(i, c) + (3 * u2 - 2 * u3) * b[c] + (u3 - u2) * h * slope(i + 1, c);
}
const _t: number[] = [];
const _at = new THREE.Vector3();
const _top = new THREE.Vector3();
const ZERO = new THREE.Vector3();

/** a foot, by where it stands flat: a roll onto its ball or its heel turns it about them */
export interface ServeFoot {
  x: number;
  z: number;
  /** the sole over the floor (m) */
  y: number;
  /** the heel up (+) or the toes up (-), and the way it points (rad) */
  pitch: number;
  yaw: number;
  down: boolean;
  /** the step it is on: how far through it, when it left and when it comes down, how high it goes, how it lands */
  u: number;
  gone: number;
  land: number;
  lift: number;
  strike: number;
  leave: number;
  from: { x: number; y: number; z: number; yaw: number };
  to: { x: number; z: number; yaw: number };
  /** which step of the run-up (0 the last), -1: any other */
  j: number;
}

/** a hand on the ball: how far it is there, and the way from the ball's middle out to the palm and along the fingers (right, up, ahead) */
export interface ServeHand {
  on: number;
  out: [number, number, number];
  along: [number, number, number];
}

interface P2 {
  x: number;
  z: number;
}

const foot = (): ServeFoot => ({
  x: 0,
  z: 0,
  y: 0,
  pitch: 0,
  yaw: 0,
  down: true,
  u: 1,
  gone: 0,
  land: 0,
  lift: 0,
  strike: 0,
  leave: 0,
  from: { x: 0, y: 0, z: 0, yaw: 0 },
  to: { x: 0, z: 0, yaw: 0 },
  j: -1,
});

export class ServeMotion {
  private readonly d: RigDims;
  private readonly H: number;
  /** a serve has the body; and how much of it (0..1: it comes in and goes over a moment) */
  mine = false;
  w = 0;
  /** ...how fast it goes (s) */
  private leaving: number = SERVE_FORM.ease.out;
  style: ServeStyle | null = null;
  private turn = 0;
  /** the toss, once it is up */
  private toss: Action | null = null;
  private readonly T: Moments = { toss: 0, plant: 0, off: 0, hit: 0, down: 0 };
  private readonly falling: Moments = { ...this.T };
  /** when the plant and the landing were (Infinity: not yet), and when the ball will be where it is hit, whatever the arm does */
  private plantAt = Infinity;
  private landAt = Infinity;
  private ripe = Infinity;
  /** the swing, and how far off its hit the arm was as it began (s) */
  private swing: Action | null = null;
  private slip = 0;
  /** tossed for a jump and hit off the floor */
  private grounded = false;
  private keys: { at: number; ks: readonly ServeKey[] }[] = [];
  /** the pose, and what is left of the one before it (a change of serve eases over) */
  private readonly pose: number[] = new Array(ROW).fill(0);
  private readonly rest: number[] = new Array(ROW).fill(0);
  private readonly was: number[] = new Array(ROW).fill(0);
  /** the body is still on its way to where it should be: a jump came sooner than it could */
  private behind = false;
  /** ...and the pose at the hit */
  private readonly struck: number[] = new Array(ROW).fill(0);
  private restT = Infinity;
  private now = -Infinity;
  /** the ball while the hands have it (world), or as it leaves them; null: it is drawn where it is */
  ball: { x: number; y: number; z: number } | null = null;
  /** where the hands hold it (the ball, or the live one as it goes) */
  at: { x: number; y: number; z: number } | null = null;
  private readonly held = { x: 0, y: 0, z: 0 };
  private gap = { x: 0, y: 0, z: 0 };
  readonly hands: [ServeHand, ServeHand] = [
    { on: 0, out: [0, -1, 0], along: [0, 0, 1] },
    { on: 0, out: [0, -1, 0], along: [0, 0, 1] },
  ];
  /** the steps have the feet (left, right) */
  feetOn = false;
  readonly feet: [ServeFoot, ServeFoot] = [foot(), foot()];
  /** the run-up's next step to go (the last is 0, the long one before it 1), -1: none */
  private next = -1;
  private running = false;
  /** the run-up's steps before the long one, and how long (s) from one of the early ones to the next */
  private before = 1;
  private every = 0;
  /** the ball is hit, and the body goes on into the court */
  private leavingLine = false;
  /** ...the run has the feet from here */
  private handed = false;
  /** how far each arm swings with the legs as it hangs, walking on (rad, + ahead: left, right), and how much more it bends */
  private readonly sway: [number, number] = [0, 0];
  private swayBend = 0;
  private stride = 0;
  /** how far (body heights) the hips are back of the feet for a trunk that leans ahead */
  private hinge = 0;
  /** where the body will be, from now on, a step apart */
  private readonly path: P2[] = [];

  constructor(
    private readonly a: Athlete,
    H: number,
  ) {
    this.H = H;
    this.d = dimsFor(H);
  }

  reset(): void {
    this.mine = this.feetOn = this.running = this.grounded = this.leavingLine = this.behind = this.handed = false;
    this.w = this.hinge = this.stride = this.swayBend = this.sway[0] = this.sway[1] = 0;
    this.toss = this.swing = this.ball = this.at = this.style = null;
    this.plantAt = this.landAt = this.ripe = this.restT = Infinity;
    this.next = -1;
    this.now = -Infinity;
  }

  /** the feet as they are drawn (left, right), for the steps to go on from: the ankle, the pitch and the way each points */
  take(feet: readonly { cur: THREE.Vector3; pitch: number; yaw: number }[]): void {
    feet.forEach((f, i) => {
      const p = this.rolled(f.pitch);
      const y = Math.max(0, f.cur.y - this.d.ankleY - p.up);
      const o = this.feet[i];
      o.x = f.cur.x + Math.sin(f.yaw) * p.on;
      o.z = f.cur.z + Math.cos(f.yaw) * p.on;
      o.y = y;
      o.pitch = f.pitch;
      o.yaw = f.yaw;
      o.down = true;
      o.u = 1;
      o.j = -1;
    });
  }

  /** `on`: the body may be drawn serving (not seen from inside); `speed`: how fast it goes (m/s) */
  update(dt: number, now: number, on: boolean, speed: number): void {
    const a = this.a;
    const F = SERVE_FORM;
    // the clock went back (a flashback): whatever was going on, it is not now
    if (now < this.now - 1e-6) this.reset();
    this.now = now;
    const act = a.action;
    const cue = a.serving && now - a.serving.at < STALE ? a.serving : null;
    const toss = act?.kind === 'toss' && act.serve ? act : null;
    if (!on) {
      if (this.style) this.reset();
      this.now = now;
      return;
    }
    const tossed = !!toss && toss !== this.toss;
    if (tossed) {
      this.begin(toss.serve!, cue?.turn ?? this.turn, now);
      this.toss = toss;
      this.letGo(dt);
    } else if (cue && !this.toss && a.state === 'ground' && !act) this.begin(cue.kind, cue.turn, now);
    if (!this.style) return;
    const mineNow = this.mine;
    if (mineNow) this.over(cue, now, speed);
    this.moments(cue, now, dt);
    const e = F.ease;
    this.w = clamp01(this.w + dt / (this.mine ? e.in : -this.leaving));
    if (!this.mine && this.w <= 0) {
      this.reset();
      this.now = now;
      return;
    }
    this.posed(dt, now);
    this.loosen(dt, now, speed);
    this.carry(now);
    this.forecast(cue, now);
    this.step(cue, now, dt, speed);
  }

  /** a serve begins (the ball in the hands), or goes on (tossed), or is another one (picked again) */
  private begin(kind: ServeKind, turn: number, now: number): void {
    const S = this.style;
    if (this.mine && S && S.kind === kind && this.turn === turn && !this.toss) return;
    if (S) this.ease();
    const fresh = !this.mine;
    this.mine = true;
    this.leaving = SERVE_FORM.ease.out;
    this.turn = turn;
    this.toss = this.swing = null;
    this.plantAt = this.landAt = this.ripe = Infinity;
    this.grounded = this.running = this.leavingLine = this.handed = false;
    this.next = -1;
    this.style = serveStyle(this.a.id, turn, kind, this.a.isUser, now);
    if (fresh || !Number.isFinite(this.T.hit)) this.T.toss = NaN;
    this.compose();
  }

  /** whatever pose is drawn now eases over into the next one */
  private ease(): void {
    for (let c = 0; c < ROW; c++) this.rest[c] = this.pose[c];
    this.restT = 0;
  }

  /** walked on: they stand in the court, or are running already */
  private settled(speed: number): boolean {
    return speed < SERVE_FORM.walk.goes || speed > SERVE_FORM.walk.fast[1];
  }

  /** the serve is over: landed and walking on, a toss let go by, or the body has something else to do */
  private over(cue: ServeCue | null, now: number, speed: number): void {
    const a = this.a;
    const F = SERVE_FORM;
    const act = a.action;
    const kind = this.style!.kind;
    const end = (s: number) => {
      this.mine = false;
      this.leaving = s;
    };
    if (a.state === 'dive' || a.state === 'hurdle') end(0.01);
    else if (act && act !== this.toss && act.kind !== 'swing' && act.kind !== 'windup' && act.kind !== 'toss') end(F.ease.cut);
    else if (!this.toss) {
      if (!cue) end(F.ease.out);
    } else if (this.landAt < Infinity) {
      if (a.state === 'load' || a.state === 'air') end(F.ease.cut);
      else if (now > this.landAt + F.keep[kind] && this.settled(speed)) end(F.ease.walk);
    } else if (this.swing) {
      if (a.state === 'ground' && now > this.T.hit + F.keep.float && this.settled(speed)) end(F.ease.walk);
    } else if (a.state === 'air' ? a.vel.y < 0 && this.T.down < now + F.guess.lands : now > this.ripe + F.missed) end(F.ease.out);
  }

  /** when the serve's moments are, as far as anyone knows */
  private moments(cue: ServeCue | null, now: number, dt: number): void {
    const a = this.a;
    const F = SERVE_FORM;
    const T = this.T;
    const kind = this.style!.kind;
    const g = F.guess[kind];
    const fresh = Number.isNaN(T.toss);
    const to = (m: ServeMoment, t: number, rate: number) => (T[m] = fresh ? t : T[m] + (t - T[m]) * damp(rate, dt));
    // the toss
    if (this.toss) to('toss', this.toss.t0, 40);
    else if (cue) {
      const R = F.ready;
      if (cue.tossAt < Infinity) to('toss', cue.tossAt + this.walkTime(cue.walk), 30);
      else to('toss', now + (cue.held < 0 ? R.far : lerp(R.far, R.near, smooth01(cue.held / R.raise))), 30);
    }
    const run = cue?.run ?? null;
    // the jump
    if (a.state === 'load' && this.toss && this.plantAt === Infinity) this.plantAt = now - a.loadT;
    if (a.state === 'land' && this.plantAt < Infinity && this.landAt === Infinity) this.landAt = now;
    const jumps = kind !== 'float';
    // the hit: where the swing has it, or where the ball comes down to the hand
    const act = a.action;
    if (this.toss && act?.kind === 'swing' && act !== this.swing) {
      this.swing = act;
      this.slip = T.hit - act.contactT;
      const lands = jumps && a.state === 'ground' && !this.grounded;
      if (lands || this.behind) this.ease();
      if (lands) {
        this.grounded = true;
        this.compose();
      }
    }
    let hit = T.toss + g.hit;
    if (this.toss) {
      const ball = this.falls(jumps && !this.grounded);
      hit = run ? run.hit : (ball ?? T.hit);
      if (ball !== null || run) this.ripe = hit;
    }
    if (this.swing) {
      // (however far off the arm was as it began, it is on the ball at the hit)
      const s = this.swing;
      T.hit = s.contactT + this.slip * clamp01((s.contactT - now) / Math.max(TICK, s.contactT - s.t0));
    } else T.hit = Math.max(to('hit', hit, 14), now + LEAD);
    const up = riseTime(a.state === 'air' ? a.jumpH : a.jumpMax);
    if (this.plantAt < Infinity) to('plant', this.plantAt, 40);
    else to('plant', run ? run.plant : this.toss ? T.hit - up - PLAYER.loadMax : T.toss + g.plant, 14);
    const aloft = a.state === 'air' || this.landAt < Infinity;
    if (aloft && this.plantAt < Infinity) to('off', a.takeoffT, 40);
    else to('off', run ? run.off : T.plant + PLAYER.loadMax, 14);
    // (not yet: it waits for the body)
    if (jumps && !this.grounded) {
      if (this.plantAt === Infinity) T.plant = Math.max(T.plant, now + TICK);
      if (!aloft) T.off = Math.max(T.off, T.plant + TICK, now + TICK);
    }
    if (this.landAt < Infinity) to('down', this.landAt, 40);
    else if (a.state === 'air') to('down', now + this.fallTime(), 20);
    else to('down', T.hit + F.guess.fall, 14);
  }

  /** how long (s) a server takes to walk the `left` m into their toss */
  private walkTime(left: number): number {
    if (left <= 0) return 0;
    const { accel } = this.a.stats;
    const V = runStyle(this.style!.kind)!.walk;
    const v = Math.min(V, this.a.speed);
    const far = (V * V - v * v) / (2 * accel);
    return left < far ? (Math.sqrt(v * v + 2 * accel * left) - v) / accel : (V - v) / accel + (left - far) / V;
  }

  /** when the tossed ball is down at the hand (null: no ball): at the top of the jump, or where the feet are */
  private falls(jump: boolean): number | null {
    const a = this.a;
    const [p, v] = [a.ballPos, a.ballVel];
    if (!p || !v) return null;
    const top = !jump ? 0 : a.state === 'air' ? a.jumpH : a.computeJumpHeight();
    const over = p.y - (a.idealContact(_at, ZERO).y + top);
    const vy = v.y;
    return this.now + (vy + Math.sqrt(Math.max(0, vy * vy + 2 * BALL.gravity * over))) / BALL.gravity;
  }

  /** until the feet are down (s), in the air */
  private fallTime(): number {
    const a = this.a;
    const vy = a.vel.y;
    return (vy + Math.sqrt(Math.max(0, vy * vy + 2 * BALL.gravity * Math.max(0, a.rpos.y)))) / BALL.gravity;
  }

  // ------------------------------------------------------------ the pose

  /** this server's own keys: the serve's, their toss's, their draw's, each a little off the book */
  private compose(): void {
    const F = SERVE_FORM;
    const S = this.style!;
    const { m } = S;
    const V = F.vary;
    const kind = this.grounded ? 'float' : S.kind;
    const run = F.run as unknown as Record<
      ServeKind,
      Partial<Record<ServeTossHand, { hit: readonly ServeKey[]; off: readonly ServeKey[] }>>
    >;
    const arms = run[kind][kind === 'float' ? 'off' : S.toss]!;
    const early = V.early * m.early;
    const draw = F.draw[S.draw].map(([w, t, v]): ServeKey => [
      w,
      t - early,
      [v[0] + V.lift * m.lift, v[1] + V.fore * m.fore, v[2], v[3] + V.bend * m.bend, v[4]],
    ]);
    // (a straight arm lays back less bent)
    const strike = F.strike[kind === 'jump' ? 'jump' : 'float'].map(([w, t, v]): ServeKey => [
      w,
      t,
      S.draw === 'straight' ? [v[0], v[1], v[2], Math.min(v[3], F.straight), v[4]] : v,
    ]);
    // (off the floor, whatever it was tossed for, it is a standing swing)
    const after = F.after[kind];
    // a float's hand: it stops out in front, or comes back a little
    const r = kind === 'jump' ? 0 : S.recoil;
    const hand = after.hit.map(([w, t, v]): ServeKey =>
      w === 'hit' && r > 0 ? [w, t, [v[0] + F.recoil.lift * r, v[1], v[2], v[3] + F.recoil.bend * r, v[4]]] : [w, t, v],
    );
    const legs = S.oneFoot
      ? F.legs.oneFoot
      : S.kind === 'jump'
        ? F.legs.jump.map(([w, t, v], i): ServeKey => [w, t, v.map((x, c) => lerp(x, F.legs.split[i][2][c], S.open))])
        : F.legs.jumpFloat;
    const L = 1 + V.legs * m.legs;
    this.keys = [
      { at: TRUNK, ks: F.trunk[kind] },
      { at: HIT, ks: [...arms.hit, ...draw, ...strike, ...hand] },
      { at: OFF, ks: [...arms.off, ...F.pull, ...after.off] },
      {
        at: LEGS,
        ks: legs.map(([w, t, v]): ServeKey => [w, t, w === 'down' ? v : [v[0] * L, v[1] * L, v[2] * L, v[3] * L, v[4] * L, v[5] * L]]),
      },
    ];
  }

  private posed(dt: number, now: number): void {
    const F = SERVE_FORM;
    const S = this.style!;
    const { m } = S;
    const V = F.vary;
    const p = this.pose;
    // (the trunk and the legs come down with the body, swing or no swing)
    Object.assign(this.falling, this.T);
    if (this.a.state !== 'ground') this.falling.hit = Math.min(this.T.hit, this.T.down - F.guess.lands);
    for (let c = 0; c < ROW; c++) this.was[c] = p[c];
    for (const k of this.keys) through(k.ks, k.at === TRUNK || k.at === LEGS ? this.falling : this.T, now, p, k.at);
    if (this.swing) through(this.keys[1].ks, this.T, this.T.hit, this.struck, HIT);
    // the trunk: how far this server turns, arches and sinks
    const turn = F.turn[S.draw] * (1 + V.turn * m.turn);
    p[0] *= 1 + V.turn * m.turn;
    p[1] *= turn;
    if (p[2] > 0) p[2] *= 1 + V.arch * m.arch;
    p[3] *= turn;
    const landed = this.landAt < Infinity;
    if (p[4] > 0) p[4] *= (1 + V.sink * m.sink) * (landed ? 1 : S.kind === 'jump' ? lerp(F.deep[0], F.deep[1], S.stop) : 1);
    // (a jump sooner than planned: the trunk and the arms still go no quicker than they do; the hit is as quick as it is)
    this.behind = false;
    if (this.w > 0)
      for (let c = this.swing ? LEGS : 0; c < ROW; c++) {
        const most = (c < HIT - 1 ? F.most.trunk : c < HIT ? F.most.rise : c < LEGS ? F.most.arm : F.most.leg) * dt;
        const by = p[c] - this.was[c];
        if (Math.abs(by) <= most) continue;
        p[c] = this.was[c] + Math.sign(by) * most;
        if (c < LEGS) this.behind = true;
      }
    // what is left of the pose before
    if (this.restT < F.ease.change) {
      const first = this.restT === 0;
      this.restT += dt;
      const k = 1 - smooth01(this.restT / F.ease.change);
      for (let c = 0; c < ROW; c++) {
        if (first) this.rest[c] -= p[c];
        p[c] += this.rest[c] * k;
      }
    }
  }

  /** walking on: the arms hang and swing with the legs, opposite to them, a little more bent the faster they go; and the hips under a leaning trunk */
  private loosen(dt: number, now: number, speed: number): void {
    const L = SERVE_FORM.loose;
    const from = this.landAt < Infinity ? this.landAt + L.from : this.swing && !this.jumping ? this.T.hit + L.after : Infinity;
    const on = smooth01((now - from) / L.over);
    for (const i of [0, 1] as const) this.sway[i] = on * clamp(L.swing * (i === 0 ? -1 : 1) * this.stride, -L.most, L.most) * RAD;
    this.swayBend = on * L.bend * smoothstep(L.slow, L.quick, speed) * RAD;
    const still = this.a.state === 'air' ? 0 : 1 - smoothstep(L.slow, L.quick, speed);
    const back = SERVE_FORM.weight.hinge * Math.sin(Math.max(0, -this.pose[2]) * RAD) * still;
    this.hinge = lerp(this.hinge, back, damp(L.rate, dt));
  }

  /** a serve hit in the air */
  private get jumping(): boolean {
    return this.style!.kind !== 'float' && !this.grounded;
  }

  /** where the feet are drawn (the run's, or a serve's own), for the arms that swing with them: how far the left is ahead of the right */
  strides(l: { x: number; z: number }, r: { x: number; z: number }, dt: number): void {
    const [f] = this.frame();
    this.stride = lerp(this.stride, ((l.x - r.x) * f.x + (l.z - r.z) * f.z) / this.H, damp(SERVE_FORM.loose.rate * 2, dt));
  }

  /** the trunk (rad; the hips sunk and ahead of the body's spot, m): the hips' turn, the shoulders' on them, the arch, the bend up over the hitting shoulder */
  get trunk(): { hips: number; twist: number; arch: number; side: number; drop: number; ahead: number } {
    const p = this.pose;
    const hs = this.a.hand;
    const drop = p[4] * this.H - this.stretch;
    return { hips: p[0] * RAD * hs, twist: p[1] * RAD * hs, arch: p[2] * RAD, side: p[3] * RAD * hs, drop, ahead: this.shift * this.H };
  }

  /** how far (m) a server reaches up for a ball hit early, higher than their arm: onto the toes, or stretched out in the air */
  private get stretch(): number {
    const s = this.swing;
    if (!s) return 0;
    const W = SERVE_FORM.weight;
    const over = clamp(s.contactPoint.y - this.a.idealContact(_top, this.a.rpos).y, 0, W.stretch * this.H);
    return over * (this.now <= s.contactT ? this.onBall : 1 - smooth01((this.now - s.contactT) / W.through));
  }

  /**
   * How far (body heights) the hips are ahead of the body's own spot: a standing float's weight goes back, then over
   * the front foot; and back of it for a trunk that leans ahead, which bends at the hips over the feet
   */
  private get shift(): number {
    const S = this.style;
    if (!S || !(S.kind === 'float' || this.grounded)) return -this.hinge;
    const W = SERVE_FORM.weight;
    const t = this.now - this.T.hit;
    const back = W.back * smooth01((this.now - this.T.toss) / 0.3);
    return lerp(back, W.shift, smooth01((t + W.from) / W.from)) * (this.mine ? 1 : this.w) - this.hinge;
  }

  /**
   * An arm (`s` -1 the left, 1 the right): the way its upper arm and its forearm point, the way its elbow does and
   * its palm faces, in the chest's own frame (right, up, back: three.js axes), and the wrist (rad). `hit`: as the
   * hitting arm will be when it hits, or was
   */
  arm(s: number, upper: THREE.Vector3, fore: THREE.Vector3, elbow: THREE.Vector3, palm: THREE.Vector3, hit = false): number {
    const at = s === this.a.hand ? HIT : OFF;
    const p = hit ? this.struck : this.pose;
    const sway = hit ? 0 : this.sway[s < 0 ? 0 : 1];
    const [e, f, r] = [p[at] * RAD + sway, p[at + 1] * RAD, p[at + 2] * RAD];
    // (the elbow gives as the arm comes ahead)
    const b = p[at + 3] * RAD + (hit ? 0 : this.swayBend + Math.max(0, sway) * SERVE_FORM.loose.gives);
    const [se, ce, sf, cf] = [Math.sin(e), Math.cos(e), Math.sin(f), Math.cos(f)];
    // the upper arm, and the two ways its forearm can bend from it: ahead (not turned out), and up (turned out by 90)
    const [ux, uy, uz] = [se * cf, -ce, se * sf];
    const [ax, az] = [-sf, cf];
    const [bx, by, bz] = [ce * cf, se, ce * sf];
    const [cr, sr, cb, sb] = [Math.cos(r), Math.sin(r), Math.cos(b), Math.sin(b)];
    // (the way the elbow bends: across the upper arm)
    const [dx, dy, dz] = [cr * ax + sr * bx, sr * by, cr * az + sr * bz];
    upper.set(ux * s, uy, -uz);
    fore.set((cb * ux + sb * dx) * s, cb * uy + sb * dy, -(cb * uz + sb * dz));
    // (the elbow points away from where it bends to: so it does in a straight arm too, and never flips)
    elbow.set(-dx * s, -dy, dz);
    // the forearm neither turned in nor out: the palm faces the body in a hanging arm, up in one laid back, ahead at the hit
    palm.set((dy * -uz + dz * uy) * s, -dz * ux + dx * uz, dx * uy - dy * ux);
    return p[at + 4] * RAD;
  }

  /** a leg in the air (`s` -1 the left, 1 the right): the hip, how far out, the knee, and the heel up over the toes (rad) */
  leg(s: number): [hip: number, out: number, knee: number, heel: number] {
    const at = LEGS + (s === this.a.hand ? 0 : 3);
    const p = this.pose;
    const [hip, out, knee] = [p[at] * RAD, p[at + 1] * RAD, p[at + 2] * RAD];
    // (the toes point off the shin, and less as they reach for the floor)
    const T = SERVE_FORM.toes;
    return [hip, out, knee, knee - hip + lerp(T.point, T.land, smooth01((this.now - this.T.down + T.before) / T.before)) * RAD];
  }

  /** the leg of side `s` is off the floor already (a one-foot take-off's knee going up) */
  free(s: number): number {
    const S = this.style;
    if (!S?.oneFoot || s !== this.a.hand || this.a.state !== 'load') return 0;
    return smooth01((this.now - this.T.off + SERVE_FORM.foot.knee1.from) / SERVE_FORM.foot.knee1.take);
  }

  /** how far the hitting hand is onto the ball (0..1): over the end of the swing, and off again */
  get onBall(): number {
    const s = this.swing;
    if (!s) return 0;
    const B = SERVE_FORM.onBall;
    if (this.now <= s.contactT) return smooth01(((this.now - s.t0) / Math.max(TICK, s.contactT - s.t0) - B.from) / (1 - B.from));
    return 1 - smooth01((this.now - s.contactT) / B.off);
  }
  /** the swing under way, or just over */
  get swinging(): Action | null {
    return this.swing;
  }
  /** how open the hands are (0..1): spread wide from the draw, a float's until it has stopped behind the ball */
  get wide(): number {
    const S = this.style;
    if (!S) return 0;
    const O = SERVE_FORM.openHand;
    const t = this.now - this.T.hit;
    return smooth01((t + O.from) / O.over) * (1 - smooth01((t - (S.kind === 'jump' ? O.jump : O.float)) / O.ease));
  }
  /** how firmly a float's hand still faces the way the ball went (0..1): it is stopped behind the ball, not folded over it */
  get firm(): number {
    const s = this.swing;
    if (!s || this.now < s.contactT || this.style?.kind === 'jump') return 0;
    const B = SERVE_FORM.onBall;
    return 1 - smooth01((this.now - s.contactT - B.firm) / B.ease);
  }
  /** a palm over the top of the ball (topspin) or square behind it (a float) */
  get overTop(): number {
    return SERVE_FORM.over[this.style?.kind ?? 'jump'];
  }

  // ------------------------------------------------------------ the ball in the hands

  /** the ball as it leaves the hands: from where they had it to where the simulation has it, over a moment */
  private letGo(dt: number): void {
    const [b, v] = [this.a.ballPos, this.a.ballVel ?? ZERO];
    const had = this.ball;
    // (it has gone on up since the last frame)
    this.gap = had && b ? { x: had.x + v.x * dt - b.x, y: had.y + v.y * dt - b.y, z: had.z + v.z * dt - b.z } : { x: 0, y: 0, z: 0 };
  }

  private carry(now: number): void {
    const a = this.a;
    const F = SERVE_FORM;
    const S = this.style!;
    const Q = F.toss;
    const t = now - this.T.toss;
    const [H, hs] = [this.H, a.hand];
    const live = this.toss ? a.ballPos : null;
    if (this.toss) {
      const k = 1 - smooth01((now - this.toss.t0) / F.toss.after);
      const L = this.gap;
      this.ball =
        live && k > 0 && Math.hypot(L.x, L.y, L.z) > 0.005 ? { x: live.x + L.x * k, y: live.y + L.y * k, z: live.z + L.z * k } : null;
    } else {
      const [out, up, ahead] = F.hold[S.kind];
      const lift = Q.lift[S.kind];
      const low = up + F.vary.hold * S.m.hold - Q.sink[S.kind] * smooth01((t + lift + Q.load) / Q.load);
      const e = clamp01(1 + t / lift) ** 2;
      const [f, r] = this.frame();
      const o = lerp(out * H, F.launch.out, e) * hs;
      const z = lerp(ahead * H, F.launch.ahead, e);
      this.held.x = a.rpos.x + r.x * o + f.x * z;
      this.held.y = a.rpos.y + lerp(low, F.launch.up, e) * H;
      this.held.z = a.rpos.z + r.z * o + f.z * z;
      this.ball = this.held;
    }
    this.at = this.ball ?? live;
    // the hands on it: both under its sides, or one under it; the hand that does not toss leaves it first
    const one = S.toss === 'both' ? 0 : smooth01((t + Q.off + 0.1) / 0.2);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const h = this.hands[i];
      const mineToToss = S.toss === 'both' || (s === hs) === (S.toss === 'hit');
      const both = S.kind !== 'float' || mineToToss;
      const until = mineToToss ? 1 - smooth01((now - (this.toss?.t0 ?? Infinity)) / Q.after) : 1 - smooth01((t + Q.off) / Q.leaves);
      h.on = both ? until * (this.toss && !live ? 0 : 1) : 0;
      const under = S.kind === 'float' ? 1 : one;
      h.out = [s * lerp(0.74, 0.1, under), lerp(-0.62, -0.97, under), lerp(-0.26, -0.2, under)];
      h.along = [-s * lerp(0.1, 0, under), lerp(0.25, 0.05, under), 1];
    }
  }

  // ------------------------------------------------------------ the feet

  /** the way the body faces, and its right (unit, level) */
  private frame(): [P2, P2] {
    const y = this.a.ryaw;
    return [
      { x: -Math.sin(y), z: -Math.cos(y) },
      { x: Math.cos(y), z: -Math.sin(y) },
    ];
  }

  /** the ankle over a foot with its heel up (turning about the ball) or its toes up (about the heel): how far on and how far up from a flat foot's (m) */
  private rolled(pitch: number): { on: number; up: number } {
    const { footLen, heel, ankleY } = this.d;
    const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
    const arm = pitch > 0 ? footLen - heel : -heel;
    return { on: arm * (1 - c) + ankleY * s, up: arm * s + ankleY * (c - 1) };
  }

  /** where foot `i`'s ankle is drawn: the sole never goes through the floor, and a foot rolling on its ball or its heel stays where it stands */
  ankle(i: number, out: { x: number; y: number; z: number }): void {
    const f = this.feet[i];
    const p = this.rolled(f.pitch);
    out.x = f.x - Math.sin(f.yaw) * p.on;
    out.y = this.d.ankleY + f.y + p.up;
    out.z = f.z - Math.cos(f.yaw) * p.on;
  }

  /** a foot swinging ahead goes no further than its leg: it waits there for the floor, and comes down where it is. Whether it waits */
  private rein(i: number): boolean {
    const f = this.feet[i];
    this.ankle(i, _at);
    const h = this.hip(i);
    const long = (this.d.thigh + this.d.shin) * SERVE_FORM.foot.straight;
    const far = Math.hypot(_at.x - h.x, _at.z - h.z);
    const over = 1 - Math.sqrt(Math.max(0, long * long - (h.y - _at.y) ** 2)) / far;
    if (over <= 0) return false;
    f.x -= (_at.x - h.x) * over;
    f.z -= (_at.z - h.z) * over;
    return true;
  }

  /** how high (m) the ankle of a foot pitched so has to be for its toes (or its heel) to clear the floor */
  clear(pitch: number): number {
    return this.d.ankleY + this.rolled(pitch).up;
  }

  /** where the body goes from here: on as it is told, then braking through the plant, then off the floor */
  private forecast(cue: ServeCue | null, now: number): void {
    const a = this.a;
    const run = cue?.run ?? null;
    const T = this.T;
    const st = a.stats;
    let [x, z, vx, vz] = [a.rpos.x, a.rpos.z, a.vel.x, a.vel.z];
    let into = a.state === 'load' ? a.loadApproach : 0;
    const brake = run?.brake ?? a.through?.brake ?? PLAYER.plantBrake;
    const n = this.running || this.toss ? Math.min(150, Math.ceil((Math.max(T.off, now) - now) / TICK) + 8) : 24;
    this.path.length = 0;
    for (let i = 0; i <= n; i++) {
      this.path.push({ x, z });
      const t = now + i * TICK;
      const v = Math.hypot(vx, vz);
      if (a.state === 'air' || (this.plantAt < Infinity && a.state !== 'load') || t >= T.off) {
        // off the floor, or down again: it goes on as it goes
      } else if (a.state === 'load' || (this.toss && t >= T.plant)) {
        into = into || v;
        const k = v > 1e-4 ? Math.max(Math.min(v, into * (run?.carry ?? a.plantCarry)), v - brake * TICK) / v : 0;
        vx *= k;
        vz *= k;
      } else {
        // (an AI server runs as planned; before the toss they walk into it; a player as they are going now)
        let [mx, mz, top] = [a.cmd.moveX, a.cmd.moveZ, a.cmd.sprint ? st.approachSpeed : st.shuffleSpeed];
        if (run) [mx, mz, top] = [run.x, run.z, paceAt(run, t)];
        else if (cue && !this.toss && cue.walk > 0) {
          const [f] = this.frame();
          [mx, mz, top] = t >= cue.tossAt - TICK ? [f.x, f.z, runStyle(this.style!.kind)!.walk] : [0, 0, 0];
        }
        const [dx, dz] = [mx * top - vx, mz * top - vz];
        const most = (Math.hypot(mx, mz) * top > v ? st.accel : PLAYER.decel) * TICK;
        const k = Math.min(1, most / (Math.hypot(dx, dz) || 1));
        vx += dx * k;
        vz += dz * k;
      }
      x += vx * TICK;
      z += vz * TICK;
    }
  }

  /** the body's spot at `t` (s) */
  private bodyAt(t: number): P2 {
    const p = this.path;
    const u = clamp((t - this.now) / TICK, 0, p.length - 1);
    const i = Math.min(p.length - 2, Math.floor(u));
    return { x: lerp(p[i].x, p[i + 1].x, u - i), z: lerp(p[i].z, p[i + 1].z, u - i) };
  }

  /** the run-up's step `j` (0 the closing one, 1 the long one, 2.. the ones before it): when it comes down */
  private landOf(j: number): number {
    const S = this.style!;
    const C = SERVE_FORM.steps[S.kind === 'jump' ? 'jump' : 'jumpFloat'];
    const long = this.T.plant + C.long - (S.oneFoot ? SERVE_FORM.foot.knee1.early : 0);
    if (j === 1) return long;
    if (j === 0) return long + lerp(C.close[0], C.close[1], S.stop);
    return long - C.last - this.every * (j - 2);
  }

  /** the steps before the last two: as many as there is time for from when the body starts (`from`), the foot behind it going first */
  private paces(from: number): void {
    const C = SERVE_FORM.steps[this.style!.kind === 'jump' ? 'jump' : 'jumpFloat'];
    const lead = this.T.plant + C.long - C.last - from - SERVE_FORM.foot.swing[1];
    const n = C.first + 2 * Math.max(0, Math.round((lead / C.walk - C.first) / 2));
    this.before = 1 + n;
    this.every = n > 0 ? Math.max(C.every, lead / n) : C.every;
  }

  private swingOf(j: number): number {
    const [, stride, long, walk] = SERVE_FORM.foot.swing;
    return j === 1 ? (this.style!.kind === 'jump' ? long : stride) : j > 1 ? lerp(stride, walk, this.walking) : stride;
  }

  /** the steps go at a walk (1), or at a run (0) */
  private get walking(): number {
    const [walk, run] = SERVE_FORM.foot.walks;
    return 1 - smoothstep(walk, run, this.a.speed);
  }

  /** when step `j` leaves the floor: in time to be down, and not before the one ahead of it is nearly down */
  private liftOf(j: number, first: number): number {
    const up = this.landOf(j) - this.swingOf(j);
    return j >= first ? up : Math.max(up, this.landOf(j + 1) - 0.05);
  }

  /** which foot takes step `j` (0 left, 1 right): the last is the other side's, the long one the hitting side's */
  private footOf(j: number): 0 | 1 {
    const hit = this.a.hand === 1 ? 1 : 0;
    return (j % 2 === 1 ? hit : 1 - hit) as 0 | 1;
  }

  private step(cue: ServeCue | null, now: number, dt: number, speed: number): void {
    const a = this.a;
    const F = SERVE_FORM;
    const S = this.style!;
    const st = a.state;
    // in the air the legs hang from the hips (the animator has them)
    if (st === 'air' || st === 'dive' || st === 'hurdle') {
      this.feetOn = false;
      this.next = -1;
      this.running = false;
      return;
    }
    const jumps = S.kind !== 'float' && !this.grounded;
    const landed = this.landAt < Infinity;
    if (landed || (this.swing && now > this.T.hit && speed > F.walk.goes)) this.leavingLine = true;
    // (a leg left behind as far as it goes: the run has it)
    // (faster than a walk the run has them, and as it slows they step on from where it left them)
    if (this.leavingLine && !(landed && now <= this.landAt + F.walk.wait)) {
      const [walk, run] = F.walk.fast;
      if (speed > run || (speed > walk && this.feet.some((f, i) => f.down && this.gone(i)))) this.handed = true;
      else if (this.handed && this.mine && speed < walk) {
        this.handed = false;
        this.next = -2;
      }
    }
    const late = this.handed;
    if (!this.mine || late) {
      // (over: the walk or the stance goes on from these feet)
      this.feetOn = this.feetOn && !late && this.feet.some((f) => !f.down);
      if (!this.feetOn) return;
    } else if (landed || !jumps || !this.toss) {
      // (coming down still going: one foot takes it, and the one behind goes straight on through)
      if (landed && !this.feetOn && speed > F.walk.through) this.next = -2;
      this.feetOn = landed || speed < F.own.going || !a.isUser;
    }
    if (jumps && this.mine && !landed) this.run(cue, now, speed);
    if (!this.feetOn) return;
    if (!this.running && this.mine) {
      if (this.leavingLine) this.walkOn(now);
      else if (!jumps || (st === 'ground' && !(a.isUser && this.toss && speed > F.own.going / 2))) this.stand(now);
    }
    for (let i = 0; i < 2; i++) this.move(i, now, dt);
  }

  /** the run-up: each step goes when it has to */
  private run(cue: ServeCue | null, now: number, speed: number): void {
    const a = this.a;
    const F = SERVE_FORM;
    const S = this.style!;
    const load = a.state === 'load';
    const C = F.steps[S.kind === 'jump' ? 'jump' : 'jumpFloat'];
    if (!this.running) {
      if (a.isUser) {
        // your own run: as many steps as there is time for
        if (!this.toss) return;
        const left = this.landOf(1) - now;
        if (!load && (speed < F.own.going || left > F.own.from)) {
          this.feetOn = speed < F.own.going;
          return;
        }
        this.every = C.every;
        this.next = load ? 1 : 1 + clamp(Math.floor((left - C.last - F.foot.swing[0]) / C.every) + 1, 0, 6);
        // (the foot that is behind goes first)
        const [f] = this.frame();
        const ahead = (k: 0 | 1) => this.feet[k].x * f.x + this.feet[k].z * f.z;
        const i = this.footOf(this.next);
        if (this.next > 2 && ahead(i) > ahead((1 - i) as 0 | 1)) this.next--;
        this.running = this.feetOn = true;
      } else {
        // (they are off as their body is: walking into the toss, or under it)
        const from = cue && cue.walk > 0 && !this.toss ? now + (cue.tossAt - cue.at) : (cue?.run?.go ?? Infinity);
        if (!load && now < from) return;
        this.paces(now);
        this.next = load ? 1 : 1 + this.before;
        this.running = this.feetOn = true;
      }
    }
    // (stopped in the middle of it: no run)
    if (a.isUser && !load && speed < F.own.going / 2 && this.T.plant > now + 0.12 && this.next > 1) {
      this.running = this.feetOn = false;
      return;
    }
    // the jump is on: what is left are the last two
    if (load) this.next = Math.min(this.next, 1);
    if (this.next < 0) return;
    const i = this.footOf(this.next);
    const f = this.feet[i];
    if (!f.down) return;
    const due = now >= this.liftOf(this.next, a.isUser ? Infinity : 1 + this.before);
    if (due || (this.next < 1 + this.before && this.gone(i))) {
      const j = this.next--;
      const L = F.foot.lift;
      this.lift(
        i,
        now,
        Math.max(this.landOf(j), now + F.foot.swing[0]),
        j,
        j === 0 ? L.close : j === 1 ? L.long : lerp(L.stride, L.walk, this.walking),
      );
      f.strike = -(j === 1 && S.kind === 'jump' ? F.foot.heel.long : j === 0 ? 0 : F.foot.heel.stride) * RAD;
    }
  }

  /** the feet with the ball in hand, or under a standing float: the stance, the step into it, the back foot through */
  private stand(now: number): void {
    const F = SERVE_FORM;
    const T = this.T;
    const W = F.weight;
    const float = this.style!.kind === 'float' || this.grounded;
    const stepped = float && !!this.toss && now >= T.hit - W.from;
    const through = float && !!this.swing && now >= T.hit + W.through;
    const hit = this.footOf(1);
    for (const i of [1 - hit, hit] as (0 | 1)[]) {
      const f = this.feet[i];
      if (!f.down || !this.feet[1 - i].down) continue;
      const to = this.stance(i, stepped, through);
      const off = Math.hypot(to.x - f.x, to.z - f.z);
      if (off < F.foot.settle * this.H && Math.abs(wrapAngle(to.yaw - f.yaw)) < F.foot.settleTurn * RAD) continue;
      const land = stepped && !through ? Math.max(T.hit - W.by, now + 0.16) : now + F.foot.swing[1] * (through ? 1.1 : 0.85);
      this.lift(i, now, land, -1, F.foot.lift.walk);
      f.strike = -(stepped ? F.foot.heel.walk : 4) * RAD;
    }
  }

  /** where foot `i` stands with the ball in hand */
  private stance(i: 0 | 1, stepped: boolean, through: boolean): P2 & { yaw: number } {
    const F = SERVE_FORM;
    const S = this.style!;
    const Q = F.stance[this.grounded ? 'float' : S.kind];
    const hitting = i === this.footOf(1);
    let [ahead, out] = hitting ? Q.hit : Q.off;
    let toes: number = Q.toes[hitting ? 0 : 1];
    if (stepped && !hitting) ahead += F.weight.step;
    if (through && hitting) [ahead, out, toes] = [Q.off[0] + F.weight.step - 0.05, 0.08, 6];
    const s = i === 0 ? -1 : 1;
    const [f, r] = this.frame();
    const [a, H] = [this.a, this.H];
    const w = (out + F.vary.width * S.m.width) * H * s;
    return {
      x: a.rpos.x + f.x * ahead * H + r.x * w,
      z: a.rpos.z + f.z * ahead * H + r.z * w,
      yaw: a.ryaw - s * (toes + F.vary.toes * S.m.toes * (hitting ? 1 : 0.4)) * RAD,
    };
  }

  /** down and going on: the foot left behind steps on past the other */
  private walkOn(now: number): void {
    const a = this.a;
    const W = SERVE_FORM.walk;
    const through = this.next === -2;
    if (!through && this.landAt < Infinity && now < this.landAt + W.wait) return;
    if (this.feet.some((f) => !f.down)) return;
    this.next = -1;
    const [f] = this.frame();
    const v = Math.hypot(a.vel.x, a.vel.z);
    const way = this.way() ?? f;
    const back = this.feet.map((o) => (a.rpos.x - o.x) * way.x + (a.rpos.z - o.z) * way.z);
    // (the one off the floor already, or the one behind)
    const up = this.feet.map((o) => o.y > SERVE_FORM.foot.settle * this.H);
    const i = through && up[0] !== up[1] ? (up[0] ? 0 : 1) : back[0] > back[1] ? 0 : 1;
    if (!through && back[i] < W.behind * this.H) return;
    const L = SERVE_FORM.foot.lift;
    const time = through && this.landAt < Infinity && now < this.landAt + W.wait ? W.first : lerp(W.step[0], W.step[1], this.walking);
    // (down again before the leg it goes past runs out)
    const most = (SERVE_FORM.foot.reach * this.H - back[1 - i]) / Math.max(v, SERVE_FORM.own.going);
    this.lift(i, now, now + clamp(most, W.first, time), -1, lerp(L.stride, L.walk, this.walking));
    // (the heel first going forwards, the ball of the foot going back)
    this.feet[i].strike = -SERVE_FORM.foot.heel.walk * RAD * Math.max(0, way.x * f.x + way.z * f.z);
  }

  /** the way the body is going (unit, level), or null: it stands */
  private way(): P2 | null {
    const { x, z } = this.a.vel;
    const v = Math.hypot(x, z);
    return v > SERVE_FORM.walk.goes ? { x: x / v, z: z / v } : null;
  }

  private lift(i: number, now: number, land: number, j: number, high: number): void {
    const f = this.feet[i];
    f.from = { x: f.x, y: f.y, z: f.z, yaw: f.yaw };
    f.leave = f.pitch;
    f.down = false;
    f.u = 0;
    f.gone = now;
    f.j = j;
    f.land = land;
    f.lift = high * this.H;
    f.to = this.place(i, now);
  }

  /** where the step foot `i` is on comes down, and the way it points */
  private place(i: number, now: number): P2 & { yaw: number } {
    const F = SERVE_FORM;
    const G = F.foot;
    const S = this.style!;
    const o = this.feet[i];
    const a = this.a;
    const H = this.H;
    const s = i === 0 ? -1 : 1;
    const hs = a.hand;
    const [f, r] = this.frame();
    const V = F.vary;
    let at: P2;
    let ahead: number;
    let out: number;
    let yaw: number;
    if (o.j < 0) {
      if (!this.leavingLine && this.mine)
        return this.stance(
          i as 0 | 1,
          (S.kind === 'float' || this.grounded) && !!this.toss && now >= this.T.hit - F.weight.from,
          !!this.swing && now >= this.T.hit + F.weight.through,
        );
      // ahead of them the way they go, whichever way they face
      const way = this.way();
      const on = way ? F.walk.ahead * H : 0;
      const p = this.bodyAt(o.land);
      at = way ? { x: p.x + way.x * on, z: p.z + way.z * on } : p;
      ahead = way ? 0 : 0.03;
      out = 0.07;
      yaw = a.ryaw - s * 6 * RAD;
    } else if (o.j > 1) {
      // a stride comes down ahead of the body, near the line it runs on, and the body goes over it while it stands
      const up = this.landOf(o.j - 2) - this.swingOf(o.j - 2);
      const [p, q] = [this.bodyAt(o.land), this.bodyAt(Math.max(o.land, up))];
      at = { x: lerp(p.x, q.x, G.over), z: lerp(p.z, q.z, G.over) };
      ahead = V.stride * S.m.stride;
      out = G.track;
      yaw = a.ryaw - s * 5 * RAD;
    } else {
      // the last two are placed for the take-off: one each side of where the body leaves the floor, behind it when it
      // glides on; the last foot ahead of the other and turned across the run, the more the harder it stops it
      const P = G.plant;
      const long = o.j === 1;
      at = this.bodyAt(this.T.off);
      const float = S.kind === 'jumpFloat';
      ahead = (long ? P.hit : P.off + P.stop * (float ? 0.3 : S.stop)) - P.glide * (1 - S.stop) + V.stride * S.m.stride;
      out = P.out + V.width * S.m.width;
      const turned = long ? G.turned.hit : lerp(G.turned.off[0], G.turned.off[1], S.stop);
      yaw = a.ryaw - hs * (turned * (float ? 0.5 : 1) + V.toes * S.m.toes) * RAD;
    }
    let x = at.x + f.x * ahead * H + r.x * out * H * s;
    let z = at.z + f.z * ahead * H + r.z * out * H * s;
    // (no further than the leg reaches as it comes down)
    const b = this.bodyAt(o.land);
    const [hx, hz] = [b.x + r.x * this.d.hipJointX * s, b.z + r.z * this.d.hipJointX * s];
    const far = Math.hypot(x - hx, z - hz) / (G.reach * H);
    if (far > 1) [x, z] = [hx + (x - hx) / far, hz + (z - hz) / far];
    return { x, z, yaw };
  }

  private move(i: number, now: number, dt: number): void {
    const F = SERVE_FORM;
    const G = F.foot;
    const f = this.feet[i];
    if (!f.down) {
      // (the plant may come sooner or later than it looked)
      if (f.j >= 0) f.land = Math.max(this.landOf(f.j), Math.min(f.land, Math.max(f.gone + G.swing[0], now + TICK)));
      const left = f.land - now;
      f.u = Math.min(1, f.u + (left > 0 ? ((1 - f.u) * dt) / (left + dt) : 1));
      // (coming down it is committed)
      const to = this.place(i, now);
      const k = damp(40 * (1 - smooth01(f.u / 0.85)), dt);
      f.to.x = lerp(f.to.x, to.x, k);
      f.to.z = lerp(f.to.z, to.z, k);
      f.to.yaw += wrapAngle(to.yaw - f.to.yaw) * k;
      // over its spot a moment before it is down
      const s = smooth01(Math.pow(Math.min(1, f.u / 0.94), 0.85));
      f.x = lerp(f.from.x, f.to.x, s);
      f.z = lerp(f.from.z, f.to.z, s);
      f.yaw = f.from.yaw + wrapAngle(f.to.yaw - f.from.yaw) * smooth01(f.u * 1.2);
      f.y = lerp(f.from.y, 0, s) + Math.sin(Math.PI * Math.pow(f.u, 0.75)) * f.lift;
      // off the toes, the heel up behind, then the toes up for the landing
      const trail = Math.max(f.leave, G.leave * RAD * Math.min(1, f.lift / (G.lift.stride * this.H)));
      f.pitch = f.u < 0.25 ? lerp(f.leave, trail, smooth01(f.u / 0.25)) : lerp(trail, f.strike, smooth01((f.u - 0.25) / 0.7));
      // (at the end of its leg and just over the floor, it is down: the body would carry it along)
      const waits = this.rein(i);
      if (f.u >= 1 || (waits && f.u > 0.5 && f.y < G.touch * this.H)) {
        f.down = true;
        f.y = 0;
        f.pitch = f.strike;
      }
      return;
    }
    // on the floor: down off a jump, flat off the heel, then up onto the ball as the leg runs out behind it or pushes off
    f.y = Math.max(0, f.y - 2.5 * dt);
    const push = this.running ? smoothstep(G.push, 0, this.T.off - now) * G.up * RAD : 0;
    const want = Math.max(push, this.heelUp(i));
    const flat =
      f.pitch < 0 ? Math.min(0, f.pitch + (G.heel.long * RAD * dt) / G.flatten) : Math.max(0, f.pitch - (G.up * RAD * dt) / G.flatten);
    f.pitch = want > Math.max(0, flat) ? Math.min(want, f.pitch + G.rise * RAD * dt) : flat;
  }

  /** the hip joint of side `i` over the floor (world) */
  private hip(i: number): { x: number; y: number; z: number } {
    const [f, r] = this.frame();
    const T = this.trunk;
    const s = (i === 0 ? -1 : 1) * this.d.hipJointX;
    const [c, n] = [Math.cos(T.hips), Math.sin(T.hips)];
    const a = this.a;
    return {
      x: a.rpos.x + (r.x * c + f.x * n) * s + f.x * T.ahead,
      y: a.rpos.y + this.d.hipJointY - T.drop,
      z: a.rpos.z + (r.z * c + f.z * n) * s + f.z * T.ahead,
    };
  }

  /** how far a foot on the floor comes up onto its ball (rad) for the leg to reach it */
  private heelUp(i: number): number {
    const G = SERVE_FORM.foot;
    const f = this.feet[i];
    const h = this.hip(i);
    const long = (this.d.thigh + this.d.shin) * G.straight;
    const n = 14;
    for (let k = 0; k < n; k++) {
      const p = (k / n) * G.most * RAD;
      const q = this.rolled(p);
      const [x, y, z] = [f.x - Math.sin(f.yaw) * q.on - h.x, this.d.ankleY + f.y + q.up - h.y, f.z - Math.cos(f.yaw) * q.on - h.z];
      if (Math.hypot(x, y, z) <= long) return p;
    }
    return G.most * RAD;
  }

  /** the body has gone on past foot `i`, as far as its leg reaches */
  private gone(i: number): boolean {
    return this.heelUp(i) >= SERVE_FORM.foot.most * RAD;
  }
}
