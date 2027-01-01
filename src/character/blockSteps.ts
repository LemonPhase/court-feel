import { CHARACTER, PLAYER } from '../config';
import { angleLerp, approach, clamp, clamp01, damp, lerp, smooth01, smoothstep, spread2, wrapAngle, yawFromDir } from '../core/mathx';
import { moveScale, type Athlete } from '../game/athlete';
import { sideLean } from '../game/blockHands';
import { dimsFor } from '../game/proportions';

/**
 * How a blocker gets to its block and off the floor (`CHARACTER.blockRun`): its feet, the turn and the
 * lean of its hips and shoulders, how low it is and where its hands swing. Only what is drawn: the
 * simulation says where the body is, and the blocker's brain where it is going and when it means to
 * go up (`Athlete.blockPlan`).
 *
 * The steps are planned backwards from the take-off, as a blocker times them. The last foot down is
 * the plant: from there no foot slides (the far one, its leg run out, comes up off the floor first and
 * trails). Before it comes the crossover, the trail leg thrown past the other with the arms at their
 * furthest back, and before that as many running steps as there is time for. A short way is a side step
 * and a close, the hands in front.
 *
 * No block is early or late, a swing or not: how far it is thrown sideways comes from how fast it still
 * goes and how far it leans as it goes up, how open and how big a swing from how far it had to run. On
 * top of that every player has a way of doing it and does it a little differently each time (`Manner`).
 */

/** the trunk's turn and lean, how low it is, and one hand (mirrored for the other): angles in rad, lengths in body heights */
export interface BlockBody {
  /** the hips' and the shoulders' turn off the net, along the way it goes */
  hips: number;
  chest: number;
  /** the trunk's lean along the way it goes, and over the net */
  along: number;
  over: number;
  /** the hips below standing tall */
  sink: number;
  /** the wrist from its shoulder: out to its side, up, ahead (of the shoulders' turn), and the elbow's way */
  hand: readonly [number, number, number];
  elbow: readonly [number, number, number];
}

export interface StepFoot {
  /** where the ankle is with the foot flat, world: along the net and off it (`ankle` has it with the heel or the toes up); and how high the lowest point of the sole is */
  x: number;
  z: number;
  y: number;
  /** the heel up (> 0, on the toes) or the toes up (< 0), and the way the foot points (world) */
  pitch: number;
  yaw: number;
  /** its step is over: on the floor (or trailing, the leg run out behind it), and since when */
  down: boolean;
  since: number;
  /** where it is coming down (eased, so a change of mind never jumps it) */
  toX: number;
  toZ: number;
  toYaw: number;
  /** a step under way: where it left, how far it goes round the other leg, how far through it is (0 to 1), when it lands, how high it goes, and what it is */
  fromX: number;
  fromZ: number;
  fromY: number;
  fromYaw: number;
  round: number;
  u: number;
  land: number;
  /** it is down no sooner than the leg can swing, and by then, whatever the jump does */
  soon: number;
  by: number;
  lift: number;
  as: StepKind;
}

/** a step: out to the side (or in place), a running one, the crossover, or the plant */
export type StepKind = 'side' | 'run' | 'cross' | 'plant';

/**
 * How this block is done, -1 to 1 each, 0 by the book (`CHARACTER.blockRun.vary`): the steps' timing, the
 * crouch, the arms' swing, how open the body is, its lean, the feet's width, the way the toes point, one
 * arm behind the other; and in the air how wide the far leg trails, how far each knee folds (`near`, `far`),
 * which foot is ahead, how soon the legs swing, how square the hips are and how much they pike
 */
const MANNER = [
  'time',
  'sink',
  'swing',
  'turn',
  'lean',
  'stance',
  'toes',
  'lag',
  'wide',
  'near',
  'far',
  'fore',
  'when',
  'square',
  'pike',
] as const;
type Manner = Record<(typeof MANNER)[number], number>;

/** a leg in the air: swung along the net (world x) and toward it (rad), how much more its knee bends, and the toes pointed (rad) */
export interface AirLeg {
  out: number;
  fore: number;
  knee: number;
  toe: number;
}

/** the trunk and arm channels in one row, for the keys, and where the hands begin in it */
const CH = 11;
const HAND = 5;
type Row = number[];
interface Key {
  t: number;
  v: Row;
}

const row = (p: BlockBody): Row => [p.hips, p.chest, p.along, p.over, p.sink, ...p.hand, ...p.elbow];

/** the forecast's step (s) */
const TICK = 1 / 60;

/** a smooth path through keys: each channel's speed at a key is the way it is going there, none where it turns round */
function through(keys: Key[], t: number, out: Row): Row {
  const n = keys.length;
  for (let j = 1; j < n; j++) keys[j].t = Math.max(keys[j].t, keys[j - 1].t + TICK);
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1].t) i++;
  const [a, b] = [keys[i], keys[i + 1]];
  const h = Math.max(1e-4, b.t - a.t);
  const u = clamp01((t - a.t) / h);
  const slope = (k: number, c: number): number => {
    if (k <= 0 || k >= n - 1) return 0;
    const h0 = Math.max(1e-4, keys[k].t - keys[k - 1].t);
    const h1 = Math.max(1e-4, keys[k + 1].t - keys[k].t);
    const d0 = (keys[k].v[c] - keys[k - 1].v[c]) / h0;
    const d1 = (keys[k + 1].v[c] - keys[k].v[c]) / h1;
    if (d0 * d1 <= 0) return 0;
    // (the harmonic mean, weighted by the two spans: never past either key)
    const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
    return (w0 + w1) / (w0 / d0 + w1 / d1);
  };
  const [u2, u3] = [u * u, u * u * u];
  for (let c = 0; c < CH; c++) {
    const [p0, p1] = [a.v[c], b.v[c]];
    out[c] = (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * slope(i, c) + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * h * slope(i + 1, c);
  }
  return out;
}

/** the poses the body goes through (`CHARACTER.blockRun.pose`), as rows */
const POSE = Object.fromEntries(Object.entries(CHARACTER.blockRun.pose).map(([k, p]) => [k, row(p)])) as Record<
  keyof typeof CHARACTER.blockRun.pose,
  Row
>;

/** in the air, on no step of its own yet */
const loose = (f: StepFoot) => !f.down && f.u >= 1;

const mixRow = (a: Row, b: Row, t: number): Row => a.map((v, i) => lerp(v, b[i], t));
/** the body of `a`, its hands `t` of the way to `b`'s */
const mixHands = (a: Row, b: Row, t: number): Row => a.map((v, i) => (i < HAND ? v : lerp(v, b[i], t)));

export class BlockSteps {
  /** 0..1: how much of the body is drawn from here */
  w = 0;
  /** the feet are placed from here */
  feetOn = false;
  readonly feet: [StepFoot, StepFoot];
  /** the way the hips face (world yaw), and a blocker at the net (or in its block) */
  private faces = 0;
  private on = false;
  /** the way it goes along the net (world x), and +1 / -1 for the turn of the body that way */
  way: 1 | -1 = 1;
  turn: 1 | -1 = 1;
  /** the body, smoothed (rows of `BlockBody`), and each hand and elbow of it (left, right) */
  readonly at: Row;
  readonly arms: [Row, Row];
  /** how far it is thrown sideways in the air: along the net (world x), 0 straight up and down */
  thrown = 0;
  /** how this one is done */
  readonly m = Object.fromEntries(MANNER.map((k) => [k, 0])) as Manner;
  /** 0..1 how hard it had to run: a long way, or still at speed as it goes up */
  private hard = 0;
  /** where the run began, along the net, and the take-off the legs in the air are for */
  private x0 = 0;
  private offAt = -Infinity;
  /** a block it drew the steps of is in the air, or has just come down */
  mine = false;
  /** a crossover run, not side steps */
  crossing = false;
  /** the run it is on began, its crossover lands, its plant lands, it leaves the floor (s on the simulation's clock; Infinity: not planned) */
  t0 = -Infinity;
  tCross = Infinity;
  tPlant = Infinity;
  tUp = Infinity;
  private running = false;
  /** the run ends in the jump (else it stops and waits) */
  private into = false;
  /** the foot that steps next in a crossover run (0 left, 1 right) */
  private next = 0;
  /** the small steps that gather the feet for a jump from a stand have begun (this jump) */
  private gathered = false;
  private from: Row;
  private last = -Infinity;
  /** when its feet last had something to do */
  private busyAt = -Infinity;
  private readonly ahead: number[] = [];
  private readonly d: ReturnType<typeof dimsFor>;
  private readonly leg: AirLeg = { out: 0, fore: 0, knee: 0, toe: 0 };

  constructor(
    private readonly a: Athlete,
    private readonly H: number,
  ) {
    this.d = dimsFor(H);
    const mk = (): StepFoot => ({
      x: 0,
      z: 0,
      y: 0,
      pitch: 0,
      yaw: 0,
      down: true,
      since: 0,
      toX: 0,
      toZ: 0,
      toYaw: 0,
      fromX: 0,
      fromZ: 0,
      fromY: 0,
      fromYaw: 0,
      round: 0,
      u: 1,
      land: 0,
      soon: 0,
      by: 0,
      lift: 0,
      as: 'side',
    });
    this.feet = [mk(), mk()];
    this.at = [...POSE.guard];
    this.arms = [this.at.slice(HAND), this.at.slice(HAND)];
    this.from = [...this.at];
  }

  /** how the next block is done: this player's own way of it, and a little different each time (the same for the same moment: the picture is traced) */
  private roll(now: number): void {
    const V = CHARACTER.blockRun.vary;
    const ms = Math.round(now * 1000);
    MANNER.forEach((k, i) => (this.m[k] = clamp(V.own * spread2(this.a.id, 0, i) + V.each * spread2(this.a.id, ms, i), -1, 1)));
  }

  /** where the body will be along the net at `t` */
  private xAt(t: number, now: number): number {
    const f = (t - now) / TICK;
    if (f <= 0) return this.a.rpos.x;
    const i = Math.min(this.ahead.length - 1, Math.floor(f));
    const j = Math.min(this.ahead.length - 1, i + 1);
    return lerp(this.ahead[i], this.ahead[j], clamp01(f - i));
  }

  /** the way ahead, as the simulation will take the body there: up to speed, braking onto the spot, and through the plant of a jump at `up` */
  private forecast(to: number, now: number, up: number): { vUp: number; there: number } {
    const a = this.a;
    const st = a.stats;
    const C = CHARACTER.blockRun;
    this.ahead.length = 0;
    let x = a.rpos.x;
    let v = a.vel.x;
    let vUp = v;
    let there = now;
    const press = up - PLAYER.loadMin;
    const run = a.cmd.sprint || a.closing !== null;
    const cap = (run ? st.approachSpeed : st.shuffleSpeed) * (run ? 1 : moveScale(0, 1));
    const n = Math.ceil((Number.isFinite(up) ? Math.min(up - now, C.horizon) : C.horizon) / TICK) + 1;
    const carry = Math.abs(a.state === 'load' ? a.loadApproach : v) * a.carries;
    let keep = carry;
    for (let i = 0; i <= n; i++) {
      const t = now + i * TICK;
      this.ahead.push(x);
      vUp = v;
      if (Math.abs(to - x) > C.there) there = t + TICK;
      if (a.state === 'load' || t >= press) {
        // the plant: braked to what it carries into the air
        if (a.state !== 'load' && t - TICK < press) keep = Math.abs(v) * a.carries;
        v = Math.sign(v) * Math.max(Math.min(Math.abs(v), keep), Math.abs(v) - PLAYER.plantBrake * TICK);
      } else {
        const d = to - x;
        const arrive = Math.max(a.ai.blocking.arrive, (v * v) / (2 * PLAYER.decel));
        const want = Math.sign(d) * cap * Math.min(1, Math.abs(d) / arrive);
        const acc = Math.abs(want) > Math.abs(v) ? st.accel : PLAYER.decel;
        v += clamp(want - v, -acc * TICK, acc * TICK);
      }
      x += v * TICK;
    }
    return { vUp: Math.abs(vUp), there };
  }

  /** the feet (their ankles) as they are drawn now, taken over from the body's other ways of moving */
  take(feet: readonly { cur: { x: number; y: number; z: number }; pitch: number; yaw: number }[], now: number): void {
    for (let i = 0; i < 2; i++) {
      const f = feet[i];
      const o = this.feet[i];
      const p = this.pitched(f.pitch);
      o.x = f.cur.x + Math.sin(f.yaw) * p.on;
      o.z = f.cur.z + Math.cos(f.yaw) * p.on;
      o.y = Math.max(0, f.cur.y - this.d.ankleY - p.up);
      o.pitch = f.pitch;
      o.yaw = f.yaw;
      o.down = o.y < CHARACTER.blockRun.onFloor * this.H;
      o.since = o.land = now;
      o.as = 'side';
      o.u = 1;
    }
  }

  /** the ankle over a foot with its heel up (turning about the ball) or its toes up (about the heel): how far on and how far up from a flat foot's (m) */
  private pitched(pitch: number): { on: number; up: number } {
    const { footLen, heel, ankleY } = this.d;
    const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
    const arm = pitch > 0 ? footLen - heel : -heel;
    return { on: arm * (1 - c) + ankleY * s, up: arm * s + ankleY * (c - 1) };
  }

  /** where foot `i`'s ankle is drawn: the sole never goes through the floor, and a foot rolling on its ball or its heel stays where it stands */
  ankle(i: number, out: { x: number; y: number; z: number }): void {
    const f = this.feet[i];
    const p = this.pitched(f.pitch);
    out.x = f.x - Math.sin(f.yaw) * p.on;
    out.y = this.d.ankleY + f.y + p.up;
    out.z = f.z - Math.cos(f.yaw) * p.on;
  }

  private lift(i: number, now: number, land: number, as: StepKind): void {
    const C = CHARACTER.blockRun;
    const f = this.feet[i];
    f.fromX = f.x;
    f.fromZ = f.z;
    f.fromY = f.y;
    f.fromYaw = f.yaw;
    f.u = f.round = 0;
    f.down = false;
    // (a leg comes through only so fast: a long way takes longer)
    f.land = Math.max(land, now + C.step.quickest);
    f.soon = now + Math.max(C.step.quickest, Math.abs(this.place(i, as, f.land, now).x - f.x) / C.step.fastest);
    f.land = Math.max(f.land, f.soon);
    f.by = f.land + C.step.bound;
    f.lift = C.lift[as] * this.H * (1 + C.vary.lift * this.m.far);
    f.as = as;
    const to = this.place(i, as, f.land, now);
    f.toX = to.x;
    f.toZ = to.z;
    f.toYaw = to.yaw;
  }

  /** which foot is on the side it goes to (0 left, 1 right): the lead foot */
  get lead(): number {
    return this.way * this.a.side > 0 ? 1 : 0;
  }

  /**
   * One frame. `to`: where along the net it is going, `up`: when it leaves the floor (Infinity: not
   * known), `on`: a blocker at the net (or in its block), `faces`: the way its hips face (world yaw).
   * The view hands its feet over with `take`.
   */
  update(dt: number, now: number, to: number, up: number, on: boolean, faces: number): void {
    const C = CHARACTER.blockRun;
    const a = this.a;
    if (now < this.last || now - this.last > C.lost) this.reset();
    this.last = now;
    this.faces = faces;
    this.on = on;
    // (each block its own way: from when it is first a blocker, and from each landing)
    if ((on && this.w === 0 && !this.mine) || (this.mine && a.state === 'ground')) this.roll(now);
    if (a.state === 'load' || a.state === 'air') this.mine = on;
    if (a.state === 'air') {
      this.running = this.feetOn = false;
      if (now - a.takeoffT <= C.fade[1]) this.tUp = a.takeoffT;
      // thrown sideways by what it still carries along the net, the legs going the other way from a lean
      const s = a.vel.x * C.fly.drift + sideLean(a) * a.side * C.fly.lean;
      const far = Math.abs(s) ** C.fly.power;
      const thrown = (Math.sign(s) * far) / (1 + far);
      this.thrown = this.offAt === a.takeoffT ? lerp(this.thrown, thrown, damp(C.fly.follow, dt)) : thrown;
      this.offAt = a.takeoffT;
      this.w = on ? Math.min(1, this.w + dt / C.fade[2]) : Math.max(0, this.w - dt / C.fade[1]);
      this.body(dt, now);
      return;
    }
    if (a.state === 'land') {
      // down again: the body's own landing, each foot in its own time: the one still up comes down after the other
      this.w = 0;
      this.crossing = false;
      this.at.splice(0, CH, ...POSE.guard);
      for (const h of this.arms) h.splice(0, CH - HAND, ...POSE.guard.slice(HAND));
      if (!this.mine) return;
      if (!this.feetOn) {
        this.feetOn = true;
        this.tUp = Infinity;
        this.forecast(a.rpos.x, now, Infinity);
        this.feet.forEach((f, i) => {
          if (f.down) return;
          const high = f.y / (C.fly.high * this.H);
          if (high > C.fly.touch) this.lift(i, now, now + lerp(C.step.quickest, C.fly.down, clamp01(high)), 'side');
          else [f.down, f.since] = [true, now];
        });
      }
      this.forecast(a.rpos.x, now, Infinity);
      this.move(dt, now);
      return;
    }
    if (a.state === 'ground') this.mine = false;
    this.w = on ? Math.min(1, this.w + dt / C.fade[a.state === 'load' ? 2 : 0]) : Math.max(0, this.w - dt / C.fade[1]);
    if (!on) {
      // (a step in the air is finished)
      this.running = this.crossing = false;
      this.feetOn &&= this.feet.some((f) => !f.down) && a.state === 'ground' && Math.abs(a.vel.x) < C.moving;
      if (this.feetOn) {
        this.forecast(a.rpos.x, now, Infinity);
        this.move(dt, now);
      }
      this.tUp = Infinity;
      this.body(dt, now);
      return;
    }
    // (held on the floor past its moment, waiting for the hitter, or in a jump you are still holding, it stays coiled)
    const held = a.state === 'load' && !a.loadRelease;
    this.tUp = a.state === 'load' ? now + Math.max(held ? C.coil : 0, PLAYER.loadMin - a.loadT) : Math.max(up, now + C.coil);
    const F = this.forecast(to, now, this.tUp);
    this.steps(now, to, F);
    if (this.feetOn) this.move(dt, now);
    this.body(dt, now);
  }

  reset(): void {
    this.w = 0;
    this.feetOn = this.running = this.mine = this.gathered = this.crossing = false;
    this.tUp = this.tCross = this.tPlant = Infinity;
    this.t0 = this.busyAt = -Infinity;
    this.thrown = this.hard = 0;
  }

  /** 0..1 how far a block in the air is thrown sideways, whichever way: 0 straight up and down */
  get late(): number {
    return this.mine ? clamp01(Math.abs(this.thrown) / CHARACTER.blockRun.fly.full) : 0;
  }

  /** how much of the trunk is drawn from here: all of it on the floor, none once the body is up and square */
  get trunkW(): number {
    const { a } = this;
    if (a.state !== 'air') return this.w;
    return this.mine ? this.w * (1 - smooth01((this.last - a.takeoffT) / CHARACTER.blockRun.fade[1])) : 0;
  }

  /**
   * A leg in the air, `t` s into the jump. `s`: -1 the left, 1 the right; `down`: 0 to 1 the feet reaching
   * for the floor, `press`: 0 to 1 into the press over the net, which straightens and levels them. Thrown sideways, the legs swing the other way, the far one furthest, its knee folding;
   * straight up, they hang long, a little apart
   */
  airLeg(s: number, t: number, down: number, press: number): AirLeg {
    const F = CHARACTER.blockRun.fly;
    const V = CHARACTER.blockRun.vary;
    const { m, late, leg } = this;
    const far = this.thrown * s * this.a.side < 0;
    const own = far ? m.far : m.near;
    const k = smoothstep(F.out[0], F.out[1], t - V.when * m.when);
    const share = far ? 1 + V.wide * m.wide : F.near * (1 + V.near * m.near);
    // (reaching for the floor the near leg straightens under it, the far one is still out)
    const kept = 1 - down * (far ? lerp(1, F.keep, late) : 1);
    // (straight up, the feet hang closer together or further apart)
    const apart = s * this.a.side * V.astride * m.stance * k * (1 - late) * (1 - down);
    leg.out = this.mine ? -this.thrown * F.most * share * k * kept + apart : 0;
    const free = 1 - press * (1 - late);
    leg.fore = this.mine ? s * V.fore * m.fore * k * (1 - down) * lerp(V.pressed, 1, free) : 0;
    // (straight up, the legs stay long, and now and then a heel kicks back)
    const fold = lerp(V.heel * Math.max(0, own) * free, (far ? F.knee.far : F.knee.near) + V.knee * own, late);
    leg.knee = this.mine ? fold * k * kept : 0;
    leg.toe = this.mine ? ((far ? F.toe * late : 0) + V.point * own) * k * (1 - down) : 0;
    return leg;
  }

  /** how far arm `i` (0 left, 1 right) is behind the book, swinging and going up (s, < 0 ahead of it): never quite both together */
  lag(i: number): number {
    return CHARACTER.blockRun.vary.lag * (i === this.lead ? -this.m.lag : this.m.lag);
  }

  /** how far the hips are still turned the way it came, `t` s into the jump, the shoulders square over them (rad, the body's own yaw) */
  airTurn(t: number): number {
    const F = CHARACTER.blockRun.fly;
    const V = CHARACTER.blockRun.vary;
    if (!this.mine) return 0;
    return (
      this.turn * (F.turn * this.late * (1 + V.square * this.m.square) + V.hips * this.m.square) * (1 - F.unturn * smooth01(t / F.squareBy))
    );
  }

  private face(way: 1 | -1): void {
    this.way = way;
    const net = this.a.side === 1 ? 0 : Math.PI;
    const turn = wrapAngle(yawFromDir(way, 0) - net) > 0 ? 1 : -1;
    // (sent back the other way, the trunk goes on from how it stands: its turn and its lean are kept along the way it goes)
    if (turn !== this.turn) for (const c of [0, 1, 2]) this.at[c] = -this.at[c];
    this.turn = turn;
  }

  /** decide the steps: a run begun or ended, the next foot lifted, and where and when each one comes down */
  private steps(now: number, to: number, F: { vUp: number; there: number }): void {
    const C = CHARACTER.blockRun;
    const a = this.a;
    const far = Math.abs(to - a.rpos.x);
    const vx = a.vel.x;
    const going = Math.abs(vx) > C.moving ? Math.sign(vx) : Math.sign(to - a.rpos.x);
    const left = this.tUp - now;
    const fast = smoothstep(C.quick[0], C.quick[1], F.vUp);
    const own = 1 + this.m.time * C.vary.time;
    // how long before the take-off the plant and the crossover land: quicker, the faster it comes in
    const plantFor = lerp(C.plant.slow, C.plant.fast, fast) * own;
    const crossFor = lerp(C.cross.slow, C.cross.fast, fast) * own;
    // it runs into the jump, or gets there with time to stand and wait
    const into = Number.isFinite(this.tUp) && this.tUp - F.there < C.wait;
    if (a.state !== 'load') {
      // (as far as it gets before it goes up)
      const way = Number.isFinite(this.tUp) ? Math.abs(this.xAt(this.tUp, now) - a.rpos.x) : far;
      const time = left > C.step.quickest * 2 + C.plant.last;
      // (its feet are down and there is time for more, or it is there, or it is further than side steps go: that run is over)
      const over = this.crossing
        ? this.planted && (!this.into || left > plantFor + C.step.quickest)
        : (time && way > C.crossover) || (far < C.there && Math.abs(vx) < C.moving);
      if (this.running && (over || (going !== this.way && far > C.go))) this.running = this.crossing = false;
      if (!this.running && far > C.go && Math.sign(to - a.rpos.x) === going && left > C.step.quickest + C.plant.last) {
        this.running = true;
        this.t0 = now;
        this.x0 = a.rpos.x;
        this.hard = 0;
        this.into = into;
        this.face(going as 1 | -1);
        this.from = [...this.at];
        this.crossing = time && (way > C.crossover || Math.abs(vx) > C.crossSpeed);
        this.tCross = this.tPlant = Infinity;
        for (const f of this.feet) f.as = f.down ? 'side' : 'run';
        if (this.crossing) this.next = this.first((into ? this.tUp - crossFor : F.there - C.stop) - now);
      }
    }
    if (this.running && !this.planted) {
      this.into = into;
      this.hard = Math.max(this.hard, fast, smoothstep(C.hard[0], C.hard[1], Math.abs(to - this.x0)));
    }
    const jumping = left < C.gather || a.state === 'load';
    // (a small shuffle along the net is its side steps too, and they keep the feet until it stands still)
    const moving = Math.abs(vx) > C.moving;
    if (moving && !this.running) this.face(going as 1 | -1);
    if (moving || this.running || jumping || (this.feetOn && this.feet.some((f) => !f.down))) this.busyAt = now;
    this.feetOn = now - this.busyAt < C.still;
    if (!this.feetOn) return;
    // (a foot taken over in the air comes down: under it, or as the first step of the run)
    this.feet.forEach((f, i) => {
      if (loose(f) && !(this.crossing && i === this.next)) this.lift(i, now, now + C.step.quickest, 'side');
    });
    if (this.crossing) {
      this.crossSteps(now, F.there, plantFor, crossFor);
      this.feet.forEach((f, i) => loose(f) && this.lift(i, now, now + C.step.quickest, 'run'));
    } else this.sideSteps(now, left, jumping);
  }

  /** its plant is down */
  private get planted(): boolean {
    const f = this.feet[this.lead];
    return this.crossing && f.as === 'plant' && f.down;
  }

  /** the foot a crossover run starts on, `left` s before the crossover lands: as many steps as it has time for, the crossover the trail foot's */
  private first(left: number): number {
    const n = Math.max(1, Math.round(left / CHARACTER.blockRun.step.run));
    return n % 2 === 1 ? 1 - this.lead : this.lead;
  }

  /** the crossover run: when its last two steps land, and the next foot off the floor */
  private crossSteps(now: number, there: number, plantFor: number, crossFor: number): void {
    const C = CHARACTER.blockRun;
    const lead = this.feet[this.lead];
    const trail = this.feet[1 - this.lead];
    if (this.planted) return;
    const tp = this.into ? this.tUp - plantFor : there;
    const tc = this.into ? this.tUp - crossFor : there - C.stop;
    // further to go than it thought: those were only running steps
    if (tp - now > C.step.run + C.step.close) {
      if (trail.as === 'cross' && trail.down) trail.as = 'run';
      if (lead.as === 'plant') lead.as = 'run';
    }
    const crossed = trail.as === 'cross';
    this.tCross = crossed && trail.down ? trail.since : Math.max(tc, now);
    this.tPlant = Math.max(tp, this.tCross + C.step.quickest, now);
    // (a jump put off with a foot in the air: it comes down, a little late at most, and holds)
    if (trail.as === 'cross' && !trail.down) trail.land = clamp(this.tCross, trail.soon, trail.by);
    if (lead.as === 'plant' && !lead.down) lead.land = clamp(this.tPlant, lead.soon, lead.by);
    // the next foot leaves as the other comes down: a bound, both off the floor for a moment
    // (the plant after the crossover; a step already under way is not taken again)
    const busy = (k: number) => !this.feet[k].down && !loose(this.feet[k]);
    if (crossed) this.next = this.lead;
    else if (busy(this.next)) this.next = 1 - this.next;
    const i = this.next;
    const f = this.feet[i];
    const o = this.feet[1 - i];
    if (!loose(f) && !(f.down && (o.down || o.land - now < C.step.bound))) return;
    const until = this.tCross - now;
    if (f === lead) {
      if (crossed) {
        // (no step hangs in the air: with time to spare it leaves later, unless the leg has run out)
        if (this.tPlant - now < C.step.longest || Math.abs(f.x - this.a.rpos.x) > C.reach * this.H)
          this.lift(i, now, Math.min(this.tPlant, now + C.step.longest), 'plant');
        return;
      } else this.lift(i, now, now + this.pace(until, 0), 'run');
    } else if (until < C.step.run * 2) this.lift(i, now, this.tCross, 'cross');
    else this.lift(i, now, now + this.pace(until, 1), 'run');
    this.next = 1 - i;
  }

  /** how long this running step takes, `left` s from the crossover's landing, with the right number of steps to go (`odd`: the trail foot is stepping) */
  private pace(left: number, odd: 0 | 1): number {
    const C = CHARACTER.blockRun;
    const n = left / C.step.run;
    // (the crossover is the trail foot's: an odd number to go from the trail foot, an even one from the lead)
    const k = Math.max(2 - odd, 2 * Math.round((n - odd) / 2) + odd);
    return Math.max(C.step.quickest, left / k);
  }

  /** side steps: the lead foot out, the other closed to it, never crossing; for a jump from a stand, the feet gathered under it */
  private sideSteps(now: number, left: number, jumping: boolean): void {
    const C = CHARACTER.blockRun;
    const a = this.a;
    const H = this.H;
    // (with no time left for a step, it goes up from where its feet are)
    if (left <= C.plant.last + C.step.quickest / 2 || a.state === 'load') return;
    if (this.feet.some((f) => !f.down && f.land - now > C.step.bound)) return;
    if (!jumping) this.gathered = false;
    const gather = jumping && !this.gathered && !this.running;
    const dur = Math.min(C.step.close, Math.max(C.step.quickest, left - C.plant.last));
    const off = this.feet.map((f, i) => {
      const t = this.place(i, 'side', now + dur, now);
      return f.down ? Math.hypot(t.x - f.x, t.z - f.z) : 0;
    });
    // moving, the lead foot goes first; standing, the one furthest out of place
    const first = !this.running && off[1 - this.lead] > off[this.lead] ? 1 - this.lead : this.lead;
    const least = (this.running || jumping ? C.off[0] : C.off[1]) * H;
    const i = off[first] > least || (gather && this.feet[first].down) ? first : off[1 - first] > least ? 1 - first : -1;
    if (i < 0) return;
    this.lift(i, now, now + dur, 'side');
    if (gather) this.gathered = true;
  }

  /** where a foot comes down: a step `as`, landing at `land` */
  private place(i: number, as: StepKind, land: number, now: number): { x: number; z: number; yaw: number } {
    const C = CHARACTER.blockRun;
    const a = this.a;
    const H = this.H;
    const lead = i === this.lead;
    const net = a.side === 1 ? 0 : Math.PI;
    const out = lead ? this.way : -this.way;
    const z = a.rpos.z + a.vel.z * Math.max(0, land - now);
    const hipsX = this.xAt(land, now);
    const toUp = this.tUp - land;
    const V = C.vary;
    const wide = 1 + V.stance * this.m.stance;
    let x: number;
    let off: number;
    let turn: number;
    // (its block over, it steps the way its body turns to go)
    const over = !this.on || a.state === 'land';
    if (as === 'side') {
      const jump = Number.isFinite(this.tUp) && toUp < C.gather;
      const half = (jump ? C.stance.jump : C.stance.wait) * H * wide;
      // (and one foot a little nearer the net than the other)
      off = (lead ? 1 : -1) * V.track * this.m.fore * H;
      x = (jump ? this.xAt(this.tUp, now) : this.xAt(land + C.step.close / 2, now)) + out * half;
      turn = C.toes.side * (lead ? 1 : 0.5);
      // (no longer than a step)
      x = hipsX + clamp(x - hipsX, -C.reachOut * H, C.reachOut * H);
      // (it never crosses the other foot, and never lands on it)
      const other = this.feet[1 - i];
      const apart = C.stance.apart * H;
      const ox = other.x;
      if ((x - ox) * out < apart) x = ox + out * apart;
    } else if (as === 'run') {
      x = hipsX + this.way * Math.min(C.reachOut * H, Math.abs(a.vel.x) * C.step.run * 0.5);
      off = (lead ? 1 : -1) * C.stance.track * H;
      turn = C.toes.run;
    } else {
      // the last two are placed for the take-off: either side of where the hips leave the floor,
      // behind them the faster it is going, and no further ahead than a leg reaches
      const xUp = this.into ? this.xAt(this.tUp, now) : this.xAt(this.tPlant + C.stop, now);
      const v = this.into
        ? smoothstep(C.quick[0], C.quick[1], Math.abs(this.xAt(this.tUp, now) - this.xAt(this.tUp - TICK, now)) / TICK / a.carries)
        : 0;
      const half = lerp(C.stance.jump, C.stance.fast, v) * H * wide;
      x = xUp + out * half - this.way * C.stance.past * H * v;
      // (nor behind: sent the other way in the middle of its run)
      x = hipsX + this.way * clamp((x - hipsX) * this.way, -C.reach * H, C.reachOut * H);
      off = (lead ? 1 : -1) * (C.stance.track + V.track * this.m.fore) * H;
      turn = (as === 'cross' ? C.toes.cross : C.toes.plant) + V.toes * this.m.toes;
    }
    return {
      x,
      z: z + a.side * off,
      yaw: (over ? this.faces : net + this.turn * turn) - (lead ? this.way : -this.way) * a.side * C.toes.out,
    };
  }

  /** the feet move: a step swings over to where it comes down; a foot on the floor stays there, turning and rolling onto its toes with the body over it */
  private move(dt: number, now: number): void {
    const C = CHARACTER.blockRun;
    const a = this.a;
    const H = this.H;
    const rise = C.heelRate * dt;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      const lead = i === this.lead;
      if (!f.down) {
        const left = f.land - now;
        f.u = Math.min(1, f.u + Math.min(left > 0 ? ((1 - f.u) * dt) / (left + dt) : 1, dt / C.step.snap));
        const to = this.place(i, f.as, Math.max(now, f.land), now);
        // (coming down it is committed: it does not follow a change of mind onto the floor)
        const free = 1 - smooth01(f.u / C.step.over);
        const k = damp(C.aim * free, dt);
        f.toX = lerp(f.toX, to.x, k);
        f.toZ = lerp(f.toZ, to.z, k);
        f.toYaw += wrapAngle(to.yaw - f.toYaw) * k;
        // (over its spot a moment before it is down: it comes down on it, not sliding onto it)
        const s = smooth01(f.u / C.step.over);
        const over = Math.sin(Math.PI * Math.pow(f.u, C.liftEarly));
        f.x = lerp(f.fromX, f.toX, s);
        f.z = lerp(f.fromZ, f.toZ, s);
        // running, it goes round the other leg as it passes: the far one in front, on the net's side, the near one behind it
        if (f.as !== 'side') {
          const o = this.feet[1 - i];
          const out = lead ? a.side : -a.side;
          const close = 1 - smoothstep(C.stance.pass[0] * H, C.stance.pass[1] * H, Math.abs(f.x - o.x));
          // (clear of the near foot's toes and the far one's heel, as far as each still points at the net)
          const [near, across] = lead ? [f, o] : [o, f];
          const { footLen, heel } = this.d;
          const apart = C.stance.round * H + (footLen - heel) * Math.abs(Math.cos(near.yaw)) + heel * Math.abs(Math.cos(across.yaw));
          const round = lerp(f.round, out * Math.max(0, apart - (f.z - o.z) * out) * close, damp(C.stance.steer * free, dt));
          f.round += clamp(round - f.round, -C.stance.rush * dt, C.stance.rush * dt);
          f.z += f.round;
        }
        const yaw = f.fromYaw + wrapAngle(f.toYaw - f.fromYaw) * smooth01(f.u * C.swingTurn);
        f.yaw += clamp(wrapAngle(yaw - f.yaw), -C.toes.spin * dt, C.toes.spin * dt);
        f.y = lerp(f.fromY, 0, s) + over * f.lift;
        f.pitch = lerp(f.pitch, lerp(C.trailToes[f.as], C.strike[f.as], smooth01(f.u)), damp(C.footRate, dt));
        if (f.u >= 1) [f.down, f.since, f.y] = [true, now, 0];
        continue;
      }
      // the body turns over it: past what the hip and the ankle give, the foot turns too, on its ball
      const round = wrapAngle(this.faces - f.yaw);
      const past = Math.abs(round) - C.toes.give;
      if (past > 0) {
        const yaw = f.yaw + Math.sign(round) * Math.min(past, C.toes.spin * dt);
        const ball = this.d.footLen - this.d.heel;
        f.x += ball * (Math.sin(yaw) - Math.sin(f.yaw));
        f.z += ball * (Math.cos(yaw) - Math.cos(f.yaw));
        f.yaw = yaw;
      }
      // the leg run right out behind it: that foot peels off the floor, toes last, and trails
      const gone = f.x - a.rpos.x;
      const out = (-gone * this.way) / (C.reach * H);
      if (out > C.peel) {
        f.pitch = Math.max(f.pitch, Math.min(this.heelUp(i), f.pitch + rise));
        f.y = Math.max(f.y, C.lift.peel * H * smoothstep(C.peel, 1, out));
        if (out > 1) {
          f.x = a.rpos.x - this.way * C.reach * H;
          f.y = approach(f.y, C.lift.run * H, C.drag * dt);
        }
        continue;
      }
      f.y = approach(f.y, 0, C.drag * dt);
      // heel first, then flat (or down from a jump, the ball of the foot first)
      const flat = f.pitch < 0 ? Math.min(0, f.pitch + dt / C.flatten) : Math.max(0, f.pitch - dt / C.flatten);
      // the last of the push is off the toes
      const push = a.state === 'ground' || a.state === 'load' ? smoothstep(C.toesFrom, 0, this.tUp - now) * C.toesUp : 0;
      const up = Math.max(push, this.heelUp(i));
      f.pitch = up > 0 ? Math.min(Math.max(flat, up), f.pitch + rise) : flat;
    }
  }

  /** how far a foot on the floor has to come up onto its toes (rad): for the leg to reach it, and for the shin to lean as far as it does over it */
  private heelUp(i: number): number {
    const C = CHARACTER.blockRun;
    const { a, d, H } = this;
    const f = this.feet[i];
    // the hip on that side
    const hips = this.faces;
    const s = i === 0 ? -1 : 1;
    const hx = a.rpos.x + s * d.hipJointX * Math.cos(hips);
    const hz = a.rpos.z - s * d.hipJointX * Math.sin(hips);
    const hy = d.hipJointY - this.at[4] * H;
    const knee = angleLerp(hips, f.yaw, C.knee);
    const [fx, fz] = [-Math.sin(f.yaw), -Math.cos(f.yaw)];
    const n = 16;
    for (let k = 0; k < n; k++) {
      const p = (k / n) * C.toesMax;
      const q = this.pitched(p);
      const [x, y, z] = [hx - f.x - fx * q.on, hy - d.ankleY - f.y - q.up, hz - f.z - fz * q.on];
      const len = Math.hypot(x, y, z);
      if (len > (d.thigh + d.shin) * C.straight) continue;
      // the shin, from the ankle to the knee: along the line to the hip, and out from it the way the knee bends
      const along = clamp((d.shin * d.shin + len * len - d.thigh * d.thigh) / (2 * d.shin * len), -1, 1);
      const [ux, uy, uz] = [x / len, y / len, z / len];
      const [px, pz] = [-Math.sin(knee), -Math.cos(knee)];
      const dot = px * ux + pz * uz;
      const [qx, qy, qz] = [px - ux * dot, -uy * dot, pz - uz * dot];
      const bend = Math.sqrt(1 - along * along) / (Math.hypot(qx, qy, qz) || 1);
      const lean =
        (ux * along + qx * bend) * fx * Math.cos(p) + (uz * along + qz * bend) * fz * Math.cos(p) - (uy * along + qy * bend) * Math.sin(p);
      if (Math.asin(clamp(lean, -1, 1)) <= C.ankle) return p;
    }
    return C.toesMax;
  }

  /** a pose the way this one is done: opened along the net and leaning less for a short way than a long one, and each time a little more or less */
  private styled(p: Row): Row {
    const V = CHARACTER.blockRun.vary;
    const S = CHARACTER.blockRun.short;
    const { m, hard } = this;
    const o = [...p];
    const open = 1 + V.turn * m.turn;
    o[0] *= lerp(S.hips, 1, hard) * open;
    o[1] *= lerp(S.chest, 1, hard) * open;
    o[2] *= lerp(S.along, 1, hard) * (1 + V.lean * m.lean);
    return o;
  }

  /** the trunk and the hands, keyed to the steps */
  private body(dt: number, clock: number): void {
    const C = CHARACTER.blockRun;
    const V = C.vary;
    const m = this.m;
    const rate = C.rate[this.a.state === 'air' ? 1 : 0];
    // (read ahead by as much as following it smoothly lags)
    const now = clock + 1 / rate;
    const a = this.a;
    const air = a.state === 'air';
    const T = this.tUp;
    // (the body keeps the jump's time, even with a foot late to its step)
    const [tc, tp] = [Math.min(this.tCross, T - C.cross.last), Math.min(this.tPlant, T - C.plant.last)];
    const deep = 1 + m.sink * V.sink;
    // waiting, each holds the hands and sits in its own way
    const guard = [...POSE.guard];
    guard[4] *= deep;
    guard[HAND] += V.hands * m.wide;
    guard[HAND + 1] += V.hands * m.swing;
    guard[HAND + 2] += V.hands * m.lean;
    let low = -Infinity;
    let lowSink = 0;
    let keys: Key[] | null = null;
    let hold = guard;
    if (this.crossing && (this.running || a.state === 'load' || air) && Number.isFinite(tc)) {
      const span = Math.max(0.02, tc - this.t0);
      const go = this.t0 + Math.min(C.keys.go, C.keys.share * span);
      const stride = tc - Math.min(C.keys.stride, C.keys.share * span);
      const setOff = this.styled(POSE.go);
      if (this.into || air || a.state === 'load') {
        // hands down, back and up through the last two steps: a full swing off a long run, held in front off a short one
        const arms = clamp01(lerp(C.short.arms, 1, this.hard) + V.swing * m.swing);
        const cross = arms < 0.5 ? mixRow(POSE.held, POSE.wing, arms * 2) : mixRow(POSE.wing, POSE.cross, arms * 2 - 1);
        const down = (p: Row): Row => this.styled(mixHands(POSE.held, p, Math.min(1, arms * 1.5)));
        const mid = lerp(tc, tp, C.keys.mid);
        low = Math.max(mid, T - C.keys.drive);
        lowSink = POSE.plant[4] * deep;
        keys = [
          { t: this.t0, v: this.from },
          { t: go, v: setOff },
          { t: stride, v: down(POSE.stride) },
          { t: tc, v: this.styled(cross) },
          { t: mid, v: down(POSE.through) },
          { t: tp, v: this.styled(POSE.plant) },
          { t: Math.max(T, tp + 0.02), v: POSE.off },
          { t: Math.max(T, tp + 0.02) + C.keys.up, v: POSE.up },
        ];
      } else {
        // there with time to spare: the last two steps stop it, the hands stay in front
        const stop = this.styled(POSE.stop);
        const there = Math.max(tp, go + 0.06);
        keys = [
          { t: this.t0, v: this.from },
          { t: go, v: setOff },
          { t: Math.max(stride, go + 0.02), v: setOff },
          { t: Math.max(tc, go + 0.04), v: stop },
          { t: there, v: mixRow(stop, guard, 0.5) },
          { t: there + C.keys.settle, v: guard },
        ];
      }
    } else {
      // from a stand, or a side step: down with the hands in front, then up
      const base = mixRow(guard, POSE.side, a.state === 'ground' ? clamp01(Math.abs(a.vel.x) / C.sideSpeed) : 0);
      hold = base;
      if (Number.isFinite(T) && now > T - C.keys.dip) {
        low = T - C.keys.drive;
        lowSink = POSE.dip[4] * deep;
        keys = [
          { t: T - C.keys.dip, v: base },
          { t: low, v: POSE.dip },
          { t: T, v: POSE.off },
          { t: T + C.keys.up, v: POSE.up },
        ];
      }
    }
    const buf: Row = new Array(CH);
    const read = (t: number): Row => (keys ? through(keys, t, buf) : hold);
    const k = damp(rate, dt);
    const ease = (is: Row, want: Row, from: number) => is.forEach((v, c) => (is[c] = lerp(v, want[from + c], k)));
    // each arm: one a little behind the other, and on the run the hand ahead on the side whose foot is back
    const pump =
      this.crossing && this.running
        ? smoothstep(this.t0, this.t0 + C.pump.in, clock) * (1 - smoothstep(tc - C.pump.out[0], tc - C.pump.out[1], clock))
        : 0;
    this.arms.forEach((arm, i) => {
      const want = [...read(now - this.lag(i))];
      if (pump > 0) {
        const ahead = clamp(((this.feet[i].x - a.rpos.x) * this.way) / this.H, -C.pump.foot, C.pump.foot) * pump;
        want[HAND + 1] += C.pump.up * Math.max(0, -ahead);
        want[HAND + 2] -= C.pump.fwd * ahead;
      }
      ease(arm, want, HAND);
    });
    const want = read(now);
    // the drive: the hips come up faster and faster, and leave the floor at the jump's own speed
    if (Number.isFinite(low) && now > low && now < T) want[4] = lerp(lowSink, POSE.off[4], clamp01((now - low) / (T - low)) ** 2);
    const was = this.at.slice(0, 2);
    ease(this.at, want, 0);
    was.forEach((v, c) => (this.at[c] = clamp(this.at[c], v - C.turns * dt, v + C.turns * dt)));
  }
}
