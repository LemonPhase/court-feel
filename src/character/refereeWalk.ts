import { REFEREE } from '../config';
import { clamp, clamp01, lerp, smooth01, smoothstep, wrapAngle } from '../core/mathx';

/**
 * How a referee walks: in steps. Each one is decided as the foot leaves the floor (which foot, where it
 * comes down, which way it points) and the body goes over the feet, so a foot on the floor stays where it
 * is and the number of steps is the distance's: a second referee crossing to the other side of the net
 * opens the hips that way, takes three strides with the eyes still on the net, and squares up again
 * (watched frame by frame in the New South Wales referees' training film of the second referee).
 *
 * The side step is left for what it is used for: a small move of a step or so. Pure maths, no drawing.
 *
 * Turned down: the players' own gait (`AthleteView`), which a body moved along a line gets. A player
 * who faces the court and moves sideways shuffles, feet never crossing, and over 1.6 m that is half a
 * dozen little steps (play-test, 2027-01-01).
 */

export interface Spot {
  x: number;
  z: number;
  /** the way they face there */
  yaw: number;
}

/** a foot: where it is, and the step it is on */
export interface Foot {
  /** the ankle over the floor it stands on, or is swinging over */
  x: number;
  z: number;
  yaw: number;
  /** how high off the floor (m), and how far the toes point down (rad; under 0: the heel first) */
  up: number;
  pitch: number;
  from: Spot;
  to: Spot;
}

const right = (yaw: number) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });
const ahead = (yaw: number) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const W = REFEREE.walk;

/**
 * How far to go round the foot on the floor, so the one going past it clears it: a left foot by the left of
 * it (`side` 1, looking the way they go), a right foot by the right. To the side that is one in front of the
 * standing leg, and the next behind it.
 */
function roundOf(from: Spot, to: Spot, by: Foot, side: number): { x: number; z: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const way = Math.hypot(dx, dz);
  if (way < 0.1) return { x: 0, z: 0 };
  const left = { x: (dz / way) * side, z: (-dx / way) * side };
  const at = ((by.x - from.x) * dx + (by.z - from.z) * dz) / (way * way);
  if (at < 0.1 || at > 0.9) return { x: 0, z: 0 };
  const clear = (from.x + dx * at - by.x) * left.x + (from.z + dz * at - by.z) * left.z;
  const more = Math.max(0, W.round - clear) / Math.sin(Math.PI * at);
  return { x: left.x * more, z: left.z * more };
}

export class RefereeWalk {
  readonly feet: [Foot, Foot];
  /** the body over the feet, its speed, and the way the hips face */
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  yaw = 0;
  private yawRate = 0;
  /** the step being taken: the foot (0 left, 1 right; -1: standing), its clock, and where the body goes meanwhile */
  private foot: -1 | 0 | 1 = -1;
  private t = 0;
  private dur = 1;
  /** the share of the step before the foot leaves the floor (the weight goes onto the other one) */
  private lag = 0;
  private from = { x: 0, z: 0, vx: 0, vz: 0 };
  private to = { x: 0, z: 0, vx: 0, vz: 0 };
  /** how far its way goes round the standing foot, at the most (m) */
  private round = { x: 0, z: 0 };
  /** how far the hips are opened the way they are going, over the goal's yaw (rad) */
  private open = 0;
  /** steps taken since they were put there */
  steps = 0;

  constructor(
    /** half the distance between the feet, standing (m) */
    private half: number,
  ) {
    const foot = (): Foot => ({ x: 0, z: 0, yaw: 0, up: 0, pitch: 0, from: { x: 0, z: 0, yaw: 0 }, to: { x: 0, z: 0, yaw: 0 } });
    this.feet = [foot(), foot()];
  }

  /** standing there, as if always */
  place(s: Spot): void {
    this.x = s.x;
    this.z = s.z;
    this.yaw = s.yaw;
    this.vx = this.vz = this.yawRate = this.open = 0;
    this.foot = -1;
    for (const i of [0, 1] as const) Object.assign(this.feet[i], this.hold(s, i), { up: 0, pitch: 0 });
  }

  /** both feet on the floor, and no step to take */
  get standing(): boolean {
    return this.foot === -1;
  }

  /** the foot in the air, or -1 */
  get swinging(): -1 | 0 | 1 {
    return this.foot >= 0 && this.t / this.dur > this.lag ? this.foot : -1;
  }

  /** how far into its swing it is, 0 to 1 */
  get swing(): number {
    return clamp01((this.t / this.dur - this.lag) / (1 - this.lag));
  }

  /** walk to `goal`; `brisk` (0..1): during a rally, or strolling back between two */
  update(dt: number, goal: Spot, brisk: number): void {
    if (this.foot === -1 && !this.next(goal, brisk)) {
      // (standing: the body over the middle of the feet)
      const k = 1 - Math.exp(-W.settle * dt);
      this.vx = (goal.x - this.x) * W.settle;
      this.vz = (goal.z - this.z) * W.settle;
      this.x += (goal.x - this.x) * k;
      this.z += (goal.z - this.z) * k;
      this.open = 0;
    }
    if (this.foot >= 0) {
      this.t += dt;
      const u = clamp01(this.t / this.dur);
      this.body(u);
      this.swingFoot(this.feet[this.foot as 0 | 1]);
      if (u >= 1) this.land(goal, brisk);
    }
    // (a sole goes flat once the heel has landed)
    for (const i of [0, 1] as const) if (i !== this.swinging) this.feet[i].pitch *= Math.exp(-W.flat * dt);
    // the hips come round as a spring does, never snapped
    const want = wrapAngle(goal.yaw + this.open - this.yaw);
    this.yawRate += (want * W.turn * W.turn - 2 * W.turn * this.yawRate) * Math.min(dt, 1 / 30);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
  }

  /** a foot's place in the stance at a spot: shoulder width, the toes a little out */
  private hold(s: Spot, i: 0 | 1): Spot {
    const side = i === 0 ? -1 : 1;
    const r = right(s.yaw);
    return { x: s.x + r.x * side * this.half, z: s.z + r.z * side * this.half, yaw: s.yaw - side * W.toeOut };
  }

  /** decide the next step; false: there is none to take */
  private next(goal: Spot, brisk: number, landed: -1 | 0 | 1 = -1): boolean {
    const fin = [this.hold(goal, 0), this.hold(goal, 1)] as const;
    const off = fin.map((f, i) => Math.hypot(f.x - this.feet[i].x, f.z - this.feet[i].z));
    const turned = fin.map((f, i) => Math.abs(wrapAngle(f.yaw - this.feet[i].yaw)));
    const left = ([0, 1] as const).filter((i) => off[i] > W.close || turned[i] > W.pivot);
    if (!left.length) return false;
    const dx = goal.x - this.x;
    const dz = goal.z - this.z;
    const dist = Math.hypot(dx, dz);
    const dir = dist > 1e-3 ? { x: dx / dist, z: dz / dist } : ahead(goal.yaw);
    const r = right(goal.yaw);
    /** how far sideways the way is: 1 along the net, 0 straight back from it */
    const across = dir.x * r.x + dir.z * r.z;
    const q = (p: { x: number; z: number }) => p.x * dir.x + p.z * dir.z;
    // which foot: the other one than the last; from standing, the one behind comes past on a long way, and
    // the one in front opens up on a short one
    let i: 0 | 1;
    if (landed >= 0) i = (1 - landed) as 0 | 1;
    else {
      const behind: 0 | 1 = q(this.feet[0]) < q(this.feet[1]) ? 0 : 1;
      i = Math.abs(across) > 0.5 && dist < W.sideStep ? ((1 - behind) as 0 | 1) : behind;
    }
    if (!left.includes(i)) i = left[0];
    const other = this.feet[1 - i];

    // where: on its own place if that is a stride away, or part of the way there. The steps left are as few
    // as the stride allows, all alike, and the last two put the feet in the stance
    const reach = q(fin[i]) - q(other);
    let to: Spot = fin[i];
    const last = off[1 - i] <= W.close && turned[1 - i] <= W.pivot;
    if (!last && reach > W.stride && dist > W.sideStep) {
      let stride = Infinity;
      for (let n = 2; stride > W.stride; n++) stride = (n % 2 ? reach : q(fin[1 - i]) - q(other)) / n;
      const along = q(other) + stride - q(this);
      const side = i === 0 ? -1 : 1;
      const wide = side * W.width * (1 - Math.abs(across));
      // (the foot that comes past goes in front of the one on the floor)
      const front = side * across < 0 ? W.past * Math.abs(across) : 0;
      const f = ahead(goal.yaw);
      to = {
        x: this.x + dir.x * along + r.x * wide + f.x * front,
        z: this.z + dir.z * along + r.z * wide + f.z * front,
        yaw: goal.yaw - Math.sign(across) * Math.abs(across) * W.open,
      };
    }

    const foot = this.feet[i];
    Object.assign(foot.from, { x: foot.x, z: foot.z, yaw: foot.yaw });
    Object.assign(foot.to, to);
    const travel = Math.hypot(to.x - foot.x, to.z - foot.z);
    this.round = roundOf(
      foot.from,
      to,
      other,
      (i === 0 ? 1 : -1) * (dir.x * ahead(goal.yaw).x + dir.z * ahead(goal.yaw).z < -0.7 ? -1 : 1),
    );
    const pace = lerp(W.stroll, 1, brisk);
    const swing = (W.time.step + W.time.reach * travel) * pace;
    const lag = landed === -1 ? W.time.start * pace : W.time.both * pace;
    this.foot = i;
    this.t = 0;
    this.dur = swing + lag;
    this.lag = lag / this.dur;
    Object.assign(this.from, { x: this.x, z: this.z, vx: this.vx, vz: this.vz });
    // the body: over the middle of the two feet as it lands (a little nearer the one it is going onto), still going if there is more
    const on = last ? 0.5 : W.onto;
    const mid = last ? goal : { x: lerp(other.x, to.x, on), z: lerp(other.z, to.z, on) };
    const rest = Math.hypot(goal.x - mid.x, goal.z - mid.z);
    const speed = last ? 0 : Math.min(rest / (W.time.ahead * pace), W.pace / pace);
    const way = rest > 1e-3 ? { x: (goal.x - mid.x) / rest, z: (goal.z - mid.z) / rest } : dir;
    Object.assign(this.to, { x: mid.x, z: mid.z, vx: way.x * speed, vz: way.z * speed });
    // open the way they are going while there is some way to go, and square again for the last of it
    const togo = (dist + rest) / 2;
    this.open = -across * W.open * smoothstep(W.sideStep * 0.5, W.sideStep * 1.5, togo);
    return true;
  }

  /** the body `u` of the way through the step: from where it was and how fast, to where it will be */
  private body(u: number): void {
    const T = this.dur;
    const u2 = u * u;
    const u3 = u2 * u;
    const at = (a: number, va: number, b: number, vb: number) =>
      (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * T * va + (3 * u2 - 2 * u3) * b + (u3 - u2) * T * vb;
    const rate = (a: number, va: number, b: number, vb: number) =>
      ((6 * u2 - 6 * u) * (a - b)) / T + (3 * u2 - 4 * u + 1) * va + (3 * u2 - 2 * u) * vb;
    const { from: a, to: b } = this;
    this.x = at(a.x, a.vx, b.x, b.vx);
    this.z = at(a.z, a.vz, b.z, b.vz);
    this.vx = rate(a.x, a.vx, b.x, b.vx);
    this.vz = rate(a.z, a.vz, b.z, b.vz);
  }

  private swingFoot(f: Foot): void {
    const u = this.swing;
    const { from, to } = f;
    const k = smooth01(u);
    const travel = Math.hypot(to.x - from.x, to.z - from.z);
    const far = clamp01(travel / W.stride);
    const round = Math.sin(Math.PI * k);
    f.x = lerp(from.x, to.x, k) + this.round.x * round;
    f.z = lerp(from.z, to.z, k) + this.round.z * round;
    f.yaw = from.yaw + wrapAngle(to.yaw - from.yaw) * k;
    f.up = Math.sin(Math.PI * Math.pow(u, 0.8)) * (W.lift.step + W.lift.reach * far);
    // the heel comes up first, the toes last; the heel lands first
    const toes = Math.sin(Math.PI * clamp01(u / 0.55)) * W.toes;
    const heel = smoothstep(0.55, 0.9, u) * (1 - smoothstep(0.93, 1, u) * 0.4) * W.heel;
    f.pitch = (toes - heel) * far;
  }

  private land(goal: Spot, brisk: number): void {
    const i = this.foot as 0 | 1;
    const f = this.feet[i];
    Object.assign(f, { x: f.to.x, z: f.to.z, yaw: f.to.yaw, up: 0 });
    this.steps++;
    this.foot = -1;
    this.next(goal, brisk, i);
  }

  /** the speed of the body (m/s) */
  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** how far (m) foot `i` is ahead of the body the way it is going, its place in the stance taken off: what the arms swing against */
  reachOf(i: 0 | 1): { x: number; z: number } {
    const h = this.hold({ x: this.x, z: this.z, yaw: this.yaw }, i);
    return { x: clamp(this.feet[i].x - h.x, -1, 1), z: clamp(this.feet[i].z - h.z, -1, 1) };
  }
}
