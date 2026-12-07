import { NET_STEPS, PLAYER } from '../config';
import { clamp, clamp01, hash01, lerp, smooth01 } from '../core/mathx';

/**
 * A blocker's feet along the net (issue #208, `NET_STEPS`). The body moves as every body does, at a
 * speed and acceleration that depend on the footwork (`Athlete.step`); the feet are stepped here
 * from where the body has got to, so a foot is in the air only while the body travels and the
 * jump can ask whether the legs are crossed. What the feet look like (the lift, the crossover in
 * front, the hips) is the animator's: it draws them from this.
 */

/**
 * how a blocker moves along the net: a slide (step-close), a drive (the same with one long, fast
 * step), a cross-step, the sideways approach (a run along the net, side-on: also a cross-step kept up)
 */
export type NetStep = 'slide' | 'drive' | 'cross' | 'approach';

/** the arms of a block jump: hands up from the start, a chicken wing, a full swing (`NET_STEPS.arms`) */
export type BlockArms = 'traditional' | 'wing' | 'swing' | 'lunge';

/** arms that swing down and back in the plant and up through the take-off: a swing block, and a late middle's lunge */
export const swings = (arms: BlockArms | null | undefined): boolean => arms === 'swing' || arms === 'lunge';

/** what a step is: the slide's two, the cross-step's open, crossover and round, and the feet settling */
export type StepRole = 'lead' | 'close' | 'open' | 'cross' | 'round' | 'settle';

/** one blocker's own body along the net (the individual version; the plain one is all ones) */
export interface NetBody {
  /** x its top speeds */
  speed: number;
  /** x its step lengths */
  step: number;
  /** x its speed going to the world's +x and to -x (its right and its left depend on its side) */
  plusX: number;
  minusX: number;
}

export const PLAIN_BODY: Readonly<NetBody> = { speed: 1, step: 1, plusX: 1, minusX: 1 };

/**
 * The body an AI blocker moves along the net with, in the individual version: spread by `NET_STEPS.vary`
 * from a hash of who it is (its role, side and shirt), so it is the same every rally and every run.
 * Everyone faster to their right, by a share of their own (Hernández-Hernández et al. 2020).
 */
export function netBodyFor(id: string, side: 1 | -1): NetBody {
  const V = NET_STEPS.vary;
  const u = (k: string) => 2 * hash01(id + k) - 1;
  // (half its share at least: every one of them was faster to the right)
  const right = 1 + V.side * (1 + hash01(id + 'side')) * 0.5;
  // (the body's right is world +x on the side facing -z)
  return {
    speed: 1 + V.speed * u('speed'),
    step: 1 + V.step * u('step'),
    plusX: side === 1 ? right : 1,
    minusX: side === 1 ? 1 : right,
  };
}

/** what of an athlete's own speed its footwork along the net goes by */
export interface NetPace {
  shuffleSpeed: number;
  approachSpeed: number;
  accel: number;
}

/**
 * the top speed along the net (m/s) of a body with this pace, with this footwork: a slide, a drive or
 * a cross-step scaled by its shuffle, the sideways approach its attack approach's
 */
export function netTop(kind: NetStep, pace: Readonly<NetPace>, body: Readonly<NetBody>, dir: number): number {
  const top =
    kind === 'approach' ? pace.approachSpeed * NET_STEPS.approach : NET_STEPS.top[kind] * (pace.shuffleSpeed / NET_STEPS.refShuffle);
  return top * body.speed * (dir >= 0 ? body.plusX : body.minusX);
}

/** how fast (m/s^2) it gets going along the net with this footwork: the approach as it runs, the others stepping */
export function netAccel(kind: NetStep, pace: Readonly<NetPace>): number {
  return kind === 'approach' ? pace.accel : NET_STEPS.accel;
}

/**
 * The feet of one athlete along the net: where each is (world x), which is in the air and how far
 * through its step. Only stepped while the athlete is on its feet with footwork asked for; off, the
 * feet are wherever the animator puts them, and the next footwork starts from a stance.
 */
export class NetFeet {
  /** stepping along the net now */
  on = false;
  /** world x of the left and the right foot (where it is, in the air or on the floor) */
  l = 0;
  r = 0;
  /** the foot in the air: -1 left, 1 right, 0 none */
  swing: -1 | 0 | 1 = 0;
  /** what the step in the air is, and how far through it (0..1) */
  role: StepRole = 'settle';
  u = 0;
  /** how fast it goes through by the clock alone (1/s): its kind's `time`, or a settle's `settleT` */
  private rate = 1;
  /** the last crossover's pace, and the lead foot's coming round after it: 1, or quicker to fit before the press (`NET_STEPS.quickest`) */
  private pace = 1;
  /** where it lifted, where it lands (world x), and the body's x at its start and at its end */
  from = 0;
  to = 0;
  private c0 = 0;
  private c1 = 0;
  /** the way the feet are going along the net (+1: world +x) */
  dir: -1 | 1 = 1;
  /** the footwork they step: a cross-step turns into the approach after `NET_STEPS.runAfter` crossovers */
  kind: NetStep = 'slide';
  /** crossovers in this move */
  crossovers = 0;
  /** the last step that landed, for the next one */
  last: StepRole | null = null;
  /** the athlete's side: its right foot is at world +x facing -z (side 1) */
  private side: 1 | -1 = 1;
  /** a plant has started: where each foot was then, and where it plants (world x) */
  private planting = false;
  /** where the left and the right foot were as the plant started */
  plantFrom: [number, number] = [0, 0];
  /** where the left and the right foot plant */
  plantTo: [number, number] = [0, 0];

  /** the body's footwork now: what it asked for, a run once the crossovers have gone on */
  get stepping(): NetStep {
    return this.kind === 'cross' && this.crossovers > NET_STEPS.runAfter ? 'approach' : this.kind;
  }

  /** the feet are crossed: the left foot on the right foot's side of it */
  get crossed(): boolean {
    return this.on && (this.r - this.l) * this.side < 0;
  }

  /** the foot in the air is crossing over the other (it will land crossed) */
  get crossing(): boolean {
    return this.on && this.swing !== 0 && this.role === 'cross';
  }

  /** a jump has to wait: the legs are crossed, or about to be */
  get tangled(): boolean {
    return this.crossed || this.crossing;
  }

  /** how long (s) until the legs are uncrossed at the latest (0: they are not): the step in the air, and the lead foot coming round */
  get untangleIn(): number {
    if (!this.tangled) return 0;
    const rest = this.swing !== 0 ? (1 - this.u) / this.rate : 0;
    const round = this.swing !== 0 && this.role === 'round' ? 0 : NET_STEPS.step.round.time * this.pace;
    return rest + round;
  }

  /** where each foot stands in a stance around `x` (world x of the left and right foot) */
  private stanceL(x: number, w: number): number {
    return x - this.side * w;
  }
  private stanceR(x: number, w: number): number {
    return x + this.side * w;
  }

  /** start from a stance under the body */
  begin(x: number, side: 1 | -1, height: number): void {
    this.side = side;
    const w = NET_STEPS.stance * height;
    this.on = true;
    this.l = this.stanceL(x, w);
    this.r = this.stanceR(x, w);
    this.swing = 0;
    this.u = 0;
    this.crossovers = 0;
    this.last = null;
    this.planting = false;
    this.pace = 1;
  }

  off(): void {
    this.on = false;
    this.swing = 0;
    this.planting = false;
  }

  /**
   * One step of the simulation: the foot in the air goes on with the body (and lands, at the latest,
   * its kind's `time` after it lifted), then the next step starts if the body is going along the net.
   * `x`, `vx`: the body's x and speed along it; `height`: its height; `body`: its own step length;
   * `top`, `accel`: how fast it can go along the net with this footwork (m/s) and get going (m/s^2).
   * `plantIn`: how long (s) until its jump is pressed.
   */
  step(
    dt: number,
    x: number,
    vx: number,
    kind: NetStep,
    height: number,
    body: Readonly<NetBody>,
    top: number,
    accel: number,
    plantIn = Infinity,
  ): void {
    const S = NET_STEPS;
    const w = S.stance * height;
    this.planting = false;
    if (kind !== this.kind) {
      // (a new footwork starts its own count: a cross-step after a slide opens again)
      this.kind = kind;
      this.crossovers = 0;
      if (this.last === 'lead' || this.last === 'close') this.last = null;
    }
    if (this.swing !== 0) {
      if (this.role !== 'settle' && Math.abs(vx) <= S.moveV) {
        // the body has stopped under the step: the foot comes down now, as far from the body as it
        // was going to (it is the step that brakes), not where a body still moving would have been
        this.to += x - this.c1;
        this.c1 = x;
        this.rate = Math.max(this.rate, 1 / S.settleT);
      }
      const span = this.c1 - this.c0;
      const byBody = this.role === 'settle' || Math.abs(span) < S.moveV * dt ? 0 : (x - this.c0) / span;
      this.u = clamp01(Math.max(this.u + dt * this.rate, byBody));
      const p = this.u;
      if (this.swing < 0) this.l = lerp(this.from, this.to, p);
      else this.r = lerp(this.from, this.to, p);
      if (this.u >= 1) {
        this.last = this.role;
        this.swing = 0;
      } else return;
    }
    const moving = Math.abs(vx) > S.moveV;
    if (!moving) {
      this.settle(x, w);
      return;
    }
    const dir: -1 | 1 = vx > 0 ? 1 : -1;
    if (dir !== this.dir) {
      // turned round: the move starts again
      this.dir = dir;
      this.crossovers = 0;
      this.last = null;
    }
    // the lead foot is on the side it goes to
    const leadIsR = dir * this.side > 0;
    const v = Math.abs(vx);
    // how far the body goes in a step of this kind: speeding up through it as far as it can
    const len = (k: keyof typeof S.step) => {
      const s = S.step[k];
      const end = Math.min(Math.max(top, v), v + accel * s.time);
      return clamp(((v + end) / 2) * s.time, s.min * height, s.max * height) * body.step;
    };
    if (this.crossed) {
      // the foot behind comes round, uncrossing (the third step: the plant follows it)
      this.start(leadIsR ? 1 : -1, 'round', x, x + dir * len('round') * this.pace, dir * w);
      return;
    }
    if (this.kind === 'slide' || this.kind === 'drive') {
      // step-close: lead, then the trail closes to it (never past it); a drive's step is long
      const k = this.kind;
      if (this.last === 'lead') this.start(leadIsR ? -1 : 1, 'close', x, x + dir * len(k), -dir * w);
      else this.start(leadIsR ? 1 : -1, 'lead', x, x + dir * len(k), dir * w);
      return;
    }
    // The press is near (`plantIn`): it runs into the jump. Its last crossover goes quicker to fit
    // before it, the lead foot coming round as quickly after it; with no time even for that, the trail
    // foot closes to the lead foot, its last step before the plant, and the feet wait there for the
    // press: it never steps on after it (step, close and step again is a shuffle, slower than a run;
    // the owner, who plays, PR 212)
    const crossK = this.stepping === 'approach' ? 'stride' : 'cross';
    const cycle = S.step[crossK].time + S.step.round.time;
    const near = plantIn > 0 && plantIn < cycle;
    if (near && this.last === 'close') return;
    // a cross-step: open with the lead foot from a stance, then the trail crosses over in front; the
    // approach jabs, then runs (each crossover a stride)
    if (this.last === null || this.last === 'settle' || this.last === 'lead' || this.last === 'close') {
      this.pace = 1;
      this.start(leadIsR ? 1 : -1, 'open', x, x + dir * len(this.kind === 'approach' ? 'jab' : 'open'), dir * w);
      return;
    }
    const pace = near ? plantIn / cycle : 1;
    if (pace < S.quickest) {
      this.pace = 1;
      this.start(leadIsR ? -1 : 1, 'close', x, x + dir * len('slide'), -dir * w);
      return;
    }
    this.crossovers++;
    this.pace = pace;
    this.start(leadIsR ? -1 : 1, 'cross', x, x + dir * len(crossK) * pace, dir * S.crossLand * height);
  }

  /** lift foot `f` (-1 left, 1 right) for a step that ends with the body at `c1`, the foot landing `land` m past it */
  private start(f: -1 | 1, role: StepRole, c0: number, c1: number, land: number): void {
    this.swing = f;
    this.role = role;
    this.u = 0;
    const run = this.stepping === 'approach';
    const k =
      role === 'lead' || role === 'close'
        ? this.kind === 'drive'
          ? 'drive'
          : 'slide'
        : role === 'settle'
          ? 'round'
          : run && role === 'open'
            ? 'jab'
            : run && role === 'cross'
              ? 'stride'
              : role;
    this.rate = 1 / (NET_STEPS.step[k].time * (role === 'cross' || role === 'round' ? this.pace : 1));
    this.c0 = c0;
    this.c1 = c1;
    this.from = f < 0 ? this.l : this.r;
    this.to = c1 + land;
  }

  /** standing (or near it): a foot far from its place in the stance under the body steps back to it */
  private settle(x: number, w: number): void {
    const S = NET_STEPS;
    const L = this.stanceL(x, w);
    const R = this.stanceR(x, w);
    const dl = Math.abs(this.l - L);
    const dr = Math.abs(this.r - R);
    // crossed, the foot that crossed goes back round first (it is the one in the wrong place)
    if (!this.crossed && Math.max(dl, dr) <= S.settle * w) return;
    const f: -1 | 1 = dl >= dr ? -1 : 1;
    this.swing = f;
    this.role = 'settle';
    this.u = 0;
    this.c0 = x;
    this.c1 = x;
    this.from = f < 0 ? this.l : this.r;
    this.to = f < 0 ? L : R;
    // (a settle is timed, not driven by the body)
    this.rate = 1 / S.settleT;
  }

  /**
   * The plant (`loadT` s into it): a step. The lead foot (on the side it goes to) steps to its place
   * in a stance around `stop`, where the brake stops the body, by the shortest plant
   * (`PLAYER.loadMin`): the foot it brakes on, ahead of the body. The trail foot closes beside it by
   * `plantT`, the take-off. Where each lands it stays: the body comes over the feet, they do not
   * slide with it.
   */
  plant(stop: number, height: number, loadT: number, plantT: number): void {
    if (!this.planting) {
      const w = NET_STEPS.stance * height;
      this.planting = true;
      this.plantFrom = [this.l, this.r];
      this.plantTo = [this.stanceL(stop, w), this.stanceR(stop, w)];
    }
    const leadIsR = this.dir * this.side > 0;
    const lead = smooth01(loadT / PLAYER.loadMin);
    const trail = smooth01(loadT / Math.max(plantT, PLAYER.loadMin));
    this.l = lerp(this.plantFrom[0], this.plantTo[0], leadIsR ? trail : lead);
    this.r = lerp(this.plantFrom[1], this.plantTo[1], leadIsR ? lead : trail);
    this.swing = 0;
  }
}

/**
 * How long (s) the plant of a block jump started at `v` m/s along the net lasts with these arms: it
 * brakes the run down to the arms' carry at `PLAYER.plantBrake`, and is never shorter than `PLAYER.loadMin`
 */
export function plantTime(v: number, arms: BlockArms): number {
  return Math.max(PLAYER.loadMin, (Math.abs(v) * (1 - NET_STEPS.arms[arms].carry)) / PLAYER.plantBrake);
}

/** what a block jump's arms do with the plant: how much of the run it carries and how high it goes */
export function armsOf(arms: BlockArms): { carry: number; jump: number } {
  return NET_STEPS.arms[arms];
}
