import { CHARACTER, PLAYER } from '../config';
import { approach, clamp, clamp01, damp, lerp, smooth01, smoothstep, wrapAngle, yawFromDir } from '../core/mathx';
import { moveScale, type Athlete } from '../game/athlete';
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
  /** the ankle, world: along the net, off it, and how high above a flat foot's */
  x: number;
  z: number;
  y: number;
  /** the heel up (> 0, on the toes) or the toes up (< 0), and the way the foot points (world) */
  pitch: number;
  yaw: number;
  /** on the floor, and since when */
  down: boolean;
  since: number;
  /** where it is coming down (eased, so a change of mind never jumps it) */
  toX: number;
  toZ: number;
  toYaw: number;
  /** a step under way: where it left, how far through it is (0 to 1), when it lands, how high it goes, and what it is */
  fromX: number;
  fromZ: number;
  fromY: number;
  fromYaw: number;
  u: number;
  land: number;
  /** it is down by then, whatever the jump does */
  by: number;
  lift: number;
  as: StepKind;
}

/** a step: out to the side (or in place), a running one, the crossover, or the plant */
export type StepKind = 'side' | 'run' | 'cross' | 'plant';

/** the trunk and arm channels in one row, for the keys */
const CH = 11;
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

export class BlockSteps {
  /** 0..1: how much of the body is drawn from here */
  w = 0;
  /** the feet are placed from here */
  feetOn = false;
  readonly feet: [StepFoot, StepFoot];
  /** the way it goes along the net (world x), and +1 / -1 for the turn of the body that way */
  way: 1 | -1 = 1;
  turn: 1 | -1 = 1;
  /** the body, smoothed (rows of `BlockBody`) */
  readonly at: Row;
  /** 0..1 how fast it left the floor along the net: a late block, thrown sideways */
  fly = 0;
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
  private readonly ahead: number[] = [];
  private readonly d: ReturnType<typeof dimsFor>;
  /** this player's own way of doing it, -1 to 1 */
  private readonly own: [number, number, number];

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
      u: 1,
      land: 0,
      by: 0,
      lift: 0,
      as: 'side',
    });
    this.feet = [mk(), mk()];
    this.at = [...POSE.guard];
    this.from = [...this.at];
    const h = (k: number) => Math.sin(a.id * k + k);
    this.own = [h(2.3), h(4.1), h(7.7)];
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
    const cap = (a.cmd.sprint ? st.approachSpeed : st.shuffleSpeed) * (a.cmd.sprint ? 1 : moveScale(0, 1));
    const n = Math.ceil((Number.isFinite(up) ? Math.min(up - now, C.horizon) : C.horizon) / TICK) + 1;
    const carry = Math.abs(a.state === 'load' ? a.loadApproach : v) * a.plantCarry;
    let keep = carry;
    for (let i = 0; i <= n; i++) {
      const t = now + i * TICK;
      this.ahead.push(x);
      vUp = v;
      if (Math.abs(to - x) > C.there) there = t + TICK;
      if (a.state === 'load' || t >= press) {
        // the plant: braked to what it carries into the air
        if (a.state !== 'load' && t - TICK < press) keep = Math.abs(v) * a.plantCarry;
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

  /** the feet as they are drawn now, taken over from the body's other ways of moving */
  take(feet: { x: number; y: number; z: number; pitch: number }[], yaw: number, now: number): void {
    feet.forEach((f, i) => {
      const o = this.feet[i];
      const up = Math.max(0, f.y - this.d.ankleY);
      const down = up < CHARACTER.blockRun.onFloor * this.H;
      Object.assign(o, { x: f.x, z: f.z, y: up, pitch: f.pitch, yaw, down, since: now, as: 'side', land: now, u: 1 });
    });
  }

  private lift(i: number, now: number, land: number, as: StepKind): void {
    const C = CHARACTER.blockRun;
    const f = this.feet[i];
    f.fromX = f.x;
    f.fromZ = f.z;
    f.fromY = f.y;
    f.fromYaw = f.yaw;
    f.u = 0;
    f.down = false;
    f.land = Math.max(land, now + C.step.quickest);
    f.by = f.land + C.step.bound;
    f.lift = C.lift[as] * this.H;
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
   * known), `on`: a blocker at the net (or in its block). The view hands its feet over with `take`.
   */
  update(dt: number, now: number, to: number, up: number, on: boolean): void {
    const C = CHARACTER.blockRun;
    const a = this.a;
    if (now < this.last || now - this.last > C.lost) this.reset();
    this.last = now;
    if (a.state === 'load' || a.state === 'air') this.mine = on;
    if (a.state === 'air') {
      this.running = this.feetOn = false;
      const t = now - a.takeoffT;
      if (t <= C.fade[1]) {
        this.tUp = a.takeoffT;
        this.fly = smoothstep(C.fly.from[0], C.fly.from[1], Math.abs(a.vel.x));
        if (this.fly > 0) this.face(Math.sign(a.vel.x) as 1 | -1);
      }
      this.w = on ? Math.min(1, this.w + dt / C.fade[2]) : Math.max(0, this.w - dt / C.fade[1]);
      this.body(dt, now);
      return;
    }
    if (a.state === 'land') {
      // down again: the body's own landing, but the far foot of one thrown sideways comes down after the near one
      this.w = 0;
      this.crossing = false;
      this.at.splice(0, CH, ...POSE.guard);
      if (!this.mine) return;
      if (!this.feetOn) {
        this.feetOn = true;
        this.tUp = Infinity;
        this.forecast(a.rpos.x, now, Infinity);
        this.feet.forEach((f, i) => {
          if (f.down) return;
          // (on the balls of its feet, the heels then coming down)
          if (this.fly > 0 && i !== this.lead) this.lift(i, now, now + C.fly.down, 'side');
          else [f.down, f.since, f.pitch] = [true, now, Math.min(f.pitch, Math.asin(clamp01(f.y / (this.d.footLen - this.d.heel))))];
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
    this.t0 = -Infinity;
    this.fly = 0;
  }

  /** how much of the trunk is drawn from here: all of it on the floor, none once the body is up and square */
  get trunkW(): number {
    const { a } = this;
    if (a.state !== 'air') return this.w;
    return this.mine ? this.w * (1 - smooth01((this.last - a.takeoffT) / CHARACTER.blockRun.fade[1])) : 0;
  }

  /**
   * A leg in a block thrown sideways, `t` s into the jump: how far it swings out behind (rad) and bends
   * (body heights). `s`: -1 the left, 1 the right; `down`: 0 to 1 the feet reaching for the floor
   */
  trailing(s: number, t: number, down: number): { out: number; bend: number } {
    const F = CHARACTER.blockRun.fly;
    if (!this.mine || this.fly <= 0) return { out: 0, bend: 0 };
    const near = (s > 0 ? 1 : 0) === this.lead;
    const k = this.fly * smoothstep(F.out[0], F.out[1], t);
    return near ? { out: F.near * k * (1 - down), bend: 0 } : { out: F.trail * k * (1 - down * F.keep), bend: F.bend * k };
  }

  private face(way: 1 | -1): void {
    this.way = way;
    const net = this.a.side === 1 ? 0 : Math.PI;
    this.turn = wrapAngle(yawFromDir(way, 0) - net) > 0 ? 1 : -1;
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
    const own = 1 + this.own[0] * C.vary.time;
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
        this.from = [...this.at];
        this.into = into;
        this.face(going as 1 | -1);
        this.crossing = time && (way > C.crossover || Math.abs(vx) > C.crossSpeed);
        this.tCross = this.tPlant = Infinity;
        for (const f of this.feet) f.as = f.down ? 'side' : 'run';
        if (this.crossing) this.next = this.first((into ? this.tUp - crossFor : F.there - C.stop) - now);
      }
    }
    if (this.running && !this.planted) this.into = into;
    const jumping = left < C.gather || a.state === 'load';
    this.feetOn = this.running || jumping || (this.feetOn && this.feet.some((f) => !f.down));
    if (!this.feetOn) return;
    // (a foot taken over in the air comes down: under it, or as the first step of the run)
    this.feet.forEach((f, i) => {
      if (loose(f) && !(this.crossing && i === this.next)) this.lift(i, now, now + C.step.quickest, 'side');
    });
    if (this.crossing) this.crossSteps(now, F.there, plantFor, crossFor);
    else this.sideSteps(now, left, jumping);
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
    if (trail.as === 'cross' && !trail.down) trail.land = Math.min(this.tCross, trail.by);
    if (lead.as === 'plant' && !lead.down) lead.land = Math.min(this.tPlant, lead.by);
    // the next foot leaves as the other comes down: a bound, both off the floor for a moment
    // (the plant after the crossover; a step already under way is not taken again)
    const busy = (k: number) => !this.feet[k].down && !loose(this.feet[k]);
    if (crossed) this.next = this.lead;
    else if (busy(this.next)) this.next = 1 - this.next;
    const i = this.next;
    const f = this.feet[i];
    const o = this.feet[1 - i];
    if (!(f.down || loose(f)) || !(o.down || o.land - now < C.step.bound)) return;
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
    let x: number;
    let off = 0;
    let turn: number;
    if (as === 'side') {
      const jump = Number.isFinite(this.tUp) && toUp < C.gather;
      const half = (jump ? C.stance.jump : C.stance.wait) * H;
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
        ? smoothstep(C.quick[0], C.quick[1], Math.abs(this.xAt(this.tUp, now) - this.xAt(this.tUp - TICK, now)) / TICK / a.plantCarry)
        : 0;
      const half = lerp(C.stance.jump, C.stance.fast, v) * H;
      x = xUp + out * half - this.way * C.stance.past * H * v;
      const reach = C.reachOut * H;
      if ((x - hipsX) * this.way > reach) x = hipsX + this.way * reach;
      off = (lead ? 1 : -1) * C.stance.track * H;
      turn = as === 'cross' ? C.toes.cross : C.toes.plant;
    }
    return { x, z: z + a.side * off, yaw: net + this.turn * turn - (lead ? this.way : -this.way) * a.side * C.toes.out };
  }

  /** the feet move: a step swings over to where it comes down; a foot on the floor stays there, rolling onto its toes as the leg runs out */
  private move(dt: number, now: number): void {
    const C = CHARACTER.blockRun;
    const a = this.a;
    const d = this.d;
    const ball = d.footLen - d.heel;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      if (!f.down) {
        const left = f.land - now;
        f.u = Math.min(1, f.u + Math.min(left > 0 ? ((1 - f.u) * dt) / (left + dt) : 1, dt / C.step.snap));
        const to = this.place(i, f.as, Math.max(now, f.land), now);
        const k = damp(C.aim, dt);
        f.toX = lerp(f.toX, to.x, k);
        f.toZ = lerp(f.toZ, to.z, k);
        f.toYaw += wrapAngle(to.yaw - f.toYaw) * k;
        const s = smooth01(f.u);
        f.x = lerp(f.fromX, f.toX, s);
        f.z = lerp(f.fromZ, f.toZ, s);
        f.yaw = f.fromYaw + wrapAngle(f.toYaw - f.fromYaw) * smooth01(f.u * C.swingTurn);
        f.y = lerp(f.fromY, 0, s) + Math.sin(Math.PI * Math.pow(f.u, C.liftEarly)) * f.lift;
        const strike = C.strike[f.as];
        f.pitch = lerp(f.pitch, lerp(C.trailToes, strike, smooth01(f.u)), damp(C.footRate, dt));
        if (f.u >= 1) {
          f.down = true;
          f.since = now;
          f.y = 0;
        }
        continue;
      }
      // the leg run right out behind it: that foot has already left the floor, and trails
      const gone = f.x - a.rpos.x;
      if (gone * this.way < -C.reach * this.H) {
        f.x = a.rpos.x + Math.sign(gone) * C.reach * this.H;
        f.y = approach(f.y, C.lift.run * this.H, C.drag * dt);
        continue;
      }
      // heel first, then flat (or down from a jump, the ball of the foot first)
      const flat = f.pitch < 0 ? Math.min(0, f.pitch + dt / C.flatten) : Math.max(0, f.pitch - dt / C.flatten);
      // the last of the push is off the toes
      const off = a.state === 'ground' || a.state === 'load' ? smoothstep(C.toesFrom, 0, this.tUp - now) * C.toesUp : 0;
      f.pitch = Math.max(flat, off, this.roll(f));
      f.y = f.pitch > 0 ? ball * Math.sin(f.pitch) : d.heel * Math.sin(-f.pitch);
    }
  }

  /** how far a planted foot has to come up onto its toes for the leg to reach it (rad) */
  private roll(f: StepFoot): number {
    const C = CHARACTER.blockRun;
    const { a, d, H } = this;
    const leg = (d.thigh + d.shin) * C.straight;
    const hip = d.hipJointY - d.ankleY - this.at[4] * H;
    const ball = d.footLen - d.heel;
    const n = 12;
    for (let k = 0; k <= n; k++) {
      const p = (k / n) * C.toesMax;
      const gone = Math.max(0, Math.hypot(f.x - a.rpos.x, f.z - a.rpos.z) - d.hipJointX - ball * (1 - Math.cos(p)));
      if (Math.hypot(gone, hip - ball * Math.sin(p)) <= leg) return p;
    }
    return C.toesMax;
  }

  /** the trunk and the hands, keyed to the steps */
  private body(dt: number, clock: number): void {
    const C = CHARACTER.blockRun;
    const rate = C.rate[this.a.state === 'air' ? 1 : 0];
    // (read ahead by as much as following it smoothly lags)
    const now = clock + 1 / rate;
    const a = this.a;
    const air = a.state === 'air';
    const [T, tc, tp] = [this.tUp, this.tCross, this.tPlant];
    const guard = POSE.guard;
    const deep = 1 + this.own[1] * C.vary.sink;
    const swing = 1 - C.vary.swing * (0.5 + 0.5 * this.own[2]);
    let low = -Infinity;
    let lowSink = 0;
    let want: Row;
    const buf: Row = new Array(CH);
    const known = Number.isFinite(T);
    if (this.crossing && (this.running || a.state === 'load' || air) && Number.isFinite(tc)) {
      const span = Math.max(0.02, tc - this.t0);
      const go = this.t0 + Math.min(C.keys.go, C.keys.share * span);
      const stride = tc - Math.min(C.keys.stride, C.keys.share * span);
      if (this.into || air || a.state === 'load') {
        // hands down, back and up through the last two steps
        const cross = mixRow(POSE.wing, POSE.cross, swing);
        const mid = lerp(tc, tp, C.keys.mid);
        low = Math.max(mid, T - C.keys.drive);
        lowSink = POSE.plant[4] * deep;
        want = through(
          [
            { t: this.t0, v: this.from },
            { t: go, v: POSE.go },
            { t: stride, v: POSE.stride },
            { t: tc, v: cross },
            { t: mid, v: POSE.through },
            { t: tp, v: POSE.plant },
            { t: Math.max(T, tp + 0.02), v: POSE.off },
            { t: Math.max(T, tp + 0.02) + C.keys.up, v: POSE.up },
          ],
          now,
          buf,
        );
      } else {
        // there with time to spare: the last two steps stop it, the hands stay in front
        want = through(
          [
            { t: this.t0, v: this.from },
            { t: go, v: POSE.go },
            { t: Math.max(stride, go + 0.02), v: POSE.go },
            { t: Math.max(tc, go + 0.04), v: POSE.stop },
            { t: Math.max(tp, go + 0.06), v: mixRow(POSE.stop, guard, 0.5) },
            { t: Math.max(tp, go + 0.06) + C.keys.settle, v: guard },
          ],
          now,
          buf,
        );
      }
    } else {
      // from a stand, or a side step: down with the hands in front, then up
      const lean = clamp01(Math.abs(a.vel.x) / C.sideSpeed);
      const base = mixRow(guard, POSE.side, a.state === 'ground' ? lean : 0);
      if (known && now > T - C.keys.dip) {
        low = T - C.keys.drive;
        lowSink = POSE.dip[4] * deep;
        want = through(
          [
            { t: T - C.keys.dip, v: base },
            { t: low, v: POSE.dip },
            { t: T, v: POSE.off },
            { t: T + C.keys.up, v: POSE.up },
          ],
          now,
          buf,
        );
      } else want = base;
    }
    // the drive: the hips come up faster and faster, and leave the floor at the jump's own speed
    if (Number.isFinite(low) && now > low && now < T) want[4] = lerp(lowSink, POSE.off[4], clamp01((now - low) / (T - low)) ** 2);
    const k = damp(rate, dt);
    for (let c = 0; c < CH; c++) this.at[c] = lerp(this.at[c], want[c], k);
  }
}
