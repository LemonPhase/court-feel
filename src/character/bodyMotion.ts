import * as THREE from 'three';
import type { SERVE_FORM } from '../config';
import { clamp, clamp01, damp, lerp, smooth01, smoothstep, wrapAngle } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import { dimsFor, type RigDims } from '../game/proportions';

/**
 * What a serve (serveMotion.ts) and a spike (hitMotion.ts) have in common: a pose kept as joint angles
 * between keys that belong to moments of the play, feet that stay where they stand and roll on their heel
 * or their ball, and the way both are put on the body. Drawn only (docs/adr/0008).
 */

export const RAD = Math.PI / 180;
/** the forecast's step, and the least time between two keys (s) */
export const TICK = 1 / 60;

/** a pose at a moment of the play `M` (s after it, - before) */
export type BodyKey<M extends string> = readonly [M, number, readonly number[]];

/** where each channel of the pose is in one row: the trunk's, the hitting arm's, the other's, the legs' */
export const TRUNK = 0;
export const HIT = 5;
export const OFF = 10;
export const LEGS = 15;
export const ROW = 21;

/** a smooth path through keys at their times: each channel's speed at a key is the way it is going there, none where it turns round */
export function through<M extends string>(ks: readonly BodyKey<M>[], T: Record<M, number>, now: number, out: number[], at: number): void {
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

/** a foot, by where it stands flat: a roll onto its ball or its heel turns it about them */
export interface BodyFoot {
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

export interface P2 {
  x: number;
  z: number;
}

const foot = (): BodyFoot => ({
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

/** the numbers a motion's steps go by: `SERVE_FORM.foot` says what each is */
export type StepForm = Pick<
  { [K in keyof (typeof SERVE_FORM)['foot']]: (typeof SERVE_FORM)['foot'][K] },
  'swing' | 'straight' | 'lift' | 'leave' | 'touch' | 'push' | 'up' | 'heel' | 'hurry' | 'flatten' | 'rise' | 'most'
>;

export abstract class BodyMotion {
  protected readonly d: RigDims;
  protected readonly H: number;
  /** it has the body; and how much of it (0..1: it comes in and goes over a moment) */
  mine = false;
  w = 0;
  /** ...and of the trunk */
  get trunkW(): number {
    return this.w;
  }
  /** the pose, and the one at the hit */
  protected readonly pose: number[] = new Array(ROW).fill(0);
  protected readonly struck: number[] = new Array(ROW).fill(0);
  protected now = -Infinity;
  /** the steps have the feet (left, right) */
  feetOn = false;
  readonly feet: [BodyFoot, BodyFoot] = [foot(), foot()];
  protected running = false;
  /** how far each arm swings with the legs as it hangs (rad, + ahead: left, right), and how much more it bends */
  protected readonly sway: [number, number] = [0, 0];
  protected swayBend = 0;
  protected stride = 0;
  /** where the body will be, from now on, a step apart */
  protected readonly path: P2[] = [];

  protected abstract readonly G: StepForm;
  protected abstract readonly toes: { point: number; land: number; before: number };
  /** how much an elbow gives as its arm swings ahead, and how fast the arms follow the stride (1/s) */
  protected abstract readonly gives: number;
  protected abstract readonly swingRate: number;

  constructor(
    protected readonly a: Athlete,
    H: number,
  ) {
    this.H = H;
    this.d = dimsFor(H);
  }

  /** the trunk (rad; the hips sunk and ahead of the body's spot, m): the hips' turn, the shoulders' on them, the arch, the bend up over the hitting shoulder */
  abstract get trunk(): { hips: number; twist: number; arch: number; side: number; drop: number; ahead: number };
  /** when the feet leave the floor, and when they are down again */
  protected abstract get leaves(): number;
  protected abstract get lands(): number;
  /** when the run-up's step `j` comes down (0 the last, the closing one; 1 the long one; 2.. the ones before) */
  protected abstract landOf(j: number): number;
  /** where the step foot `i` is on comes down, and the way it points */
  protected abstract place(i: number, now: number): P2 & { yaw: number };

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

  /** where the feet are drawn (the run's, or a serve's own), for the arms that swing with them: how far the left is ahead of the right */
  strides(l: { x: number; z: number }, r: { x: number; z: number }, dt: number): void {
    const [f] = this.frame();
    this.stride = lerp(this.stride, ((l.x - r.x) * f.x + (l.z - r.z) * f.z) / this.H, damp(this.swingRate, dt));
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
    const b = p[at + 3] * RAD + (hit ? 0 : this.swayBend + Math.max(0, sway) * this.gives);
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
    const T = this.toes;
    return [hip, out, knee, knee - hip + lerp(T.point, T.land, smooth01((this.now - this.lands + T.before) / T.before)) * RAD];
  }

  /** the way the body faces, and its right (unit, level) */
  protected frame(): [P2, P2] {
    const y = this.a.ryaw;
    return [
      { x: -Math.sin(y), z: -Math.cos(y) },
      { x: Math.cos(y), z: -Math.sin(y) },
    ];
  }

  /** the ankle over a foot with its heel up (turning about the ball) or its toes up (about the heel): how far on and how far up from a flat foot's (m) */
  protected rolled(pitch: number): { on: number; up: number } {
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
  protected rein(i: number): boolean {
    const f = this.feet[i];
    this.ankle(i, _at);
    const h = this.hip(i);
    const long = (this.d.thigh + this.d.shin) * this.G.straight;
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

  /** the body's spot at `t` (s) */
  protected bodyAt(t: number): P2 {
    const p = this.path;
    const u = clamp((t - this.now) / TICK, 0, p.length - 1);
    const i = Math.min(p.length - 2, Math.floor(u));
    return { x: lerp(p[i].x, p[i + 1].x, u - i), z: lerp(p[i].z, p[i + 1].z, u - i) };
  }

  protected lift(i: number, now: number, land: number, j: number, high: number): void {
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

  protected move(i: number, now: number, dt: number): void {
    const G = this.G;
    const f = this.feet[i];
    if (!f.down) {
      // (the plant may come sooner or later than it looked)
      if (f.j >= 0) {
        const soonest = now + Math.max(TICK, Math.hypot(f.to.x - f.x, f.to.z - f.z) / G.hurry);
        f.land = Math.max(this.landOf(f.j), Math.min(f.land, Math.max(f.gone + G.swing[0], soonest)));
      }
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
    const push = this.running ? smoothstep(G.push, 0, this.leaves - now) * G.up * RAD : 0;
    const want = Math.max(push, this.heelUp(i));
    const flat =
      f.pitch < 0 ? Math.min(0, f.pitch + (G.heel.long * RAD * dt) / G.flatten) : Math.max(0, f.pitch - (G.up * RAD * dt) / G.flatten);
    f.pitch = want > Math.max(0, flat) ? Math.min(want, f.pitch + G.rise * RAD * dt) : flat;
  }

  /** the hip joint of side `i` over the floor (world) */
  protected hip(i: number): { x: number; y: number; z: number } {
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
  protected heelUp(i: number): number {
    return this.pitchFor(this.feet[i], this.hip(i));
  }

  /** ...of one at `f`, from the hip joint `h` */
  protected pitchFor(f: P2 & { y: number; yaw: number }, h: { x: number; y: number; z: number }): number {
    const G = this.G;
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
  protected gone(i: number): boolean {
    return this.heelUp(i) >= this.G.most * RAD;
  }
}
