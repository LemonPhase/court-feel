import * as THREE from 'three';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp01((v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = invLerp(a, b, v);
  return t * t * (3 - 2 * t);
};
export const smooth01 = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
/** how fast `smooth01` rises at t */
export const smooth01Rate = (t: number) => {
  const x = clamp01(t);
  return 6 * x * (1 - x);
};
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInCubic = (t: number) => Math.pow(clamp01(t), 3);
export const easeInOutSine = (t: number) => -(Math.cos(Math.PI * clamp01(t)) - 1) / 2;
export const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp01(t) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
};

/** frame-rate independent exponential approach factor */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export const angleLerp = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;

/** move value towards target by at most maxDelta */
export const approach = (v: number, target: number, maxDelta: number) =>
  v < target ? Math.min(v + maxDelta, target) : Math.max(v - maxDelta, target);

/** deterministic PRNG (mulberry32) so drills and tests are reproducible */
export class Rng {
  private s: number;
  constructor(seed = 1234567) {
    this.s = seed >>> 0;
  }
  /** start the sequence again from a new seed (a ranked rep) */
  reseed(seed: number): void {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }
  /** approx gaussian with sd 1 */
  gauss() {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732;
  }
}

/** yaw (rotation about +Y) so that forward (0,0,-1) points along (dx,dz) */
export const yawFromDir = (dx: number, dz: number) => Math.atan2(-dx, -dz);
export const dirFromYaw = (yaw: number, out = new THREE.Vector3()) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
export const rightFromYaw = (yaw: number, out = new THREE.Vector3()) => out.set(Math.cos(yaw), 0, -Math.sin(yaw));

/**
 * A number in [0, 1) from three integers, the same every time (the picture is traced: two runs of
 * the same play must be drawn the same, so no `Math.random` here).
 */
export function hash01(a: number, b: number, k: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** -1..1, leaning to the middle (the sum of two draws: most sets are near the book, few at the edges) */
export function spread2(a: number, b: number, k: number): number {
  return hash01(a, b, k) + hash01(a, b, k + 101) - 1;
}

/** simple 1D value noise for camera shake */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const s = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _q1 = new THREE.Quaternion();
export const _q2 = new THREE.Quaternion();

/**
 * Through the touch without a stop: from `a` (at `t0` s, before it) by way of `b` at the touch to `c` (at
 * `t1` s). `go`: how much of the whole way's pace it has as it goes through (0: it rests there)
 */
export function through(t: number, t0: number, a: number, b: number, t1: number, c: number, go: number): number {
  if (t <= t0) return a;
  if (t >= t1) return c;
  // (no faster through the middle than either side of it can take without going past its ends)
  const most = 2.5 * Math.min(Math.abs(b - a) / -t0, Math.abs(c - b) / t1);
  const v = (c - b) * (b - a) <= 0 ? 0 : clamp((go * 1.25 * (c - a)) / (t1 - t0), -most, most);
  const [u, from, to, v0, v1, span] = t < 0 ? [(t - t0) / -t0, a, b, 0, v, -t0] : [t / t1, b, c, v, 0, t1];
  const [u2, u3] = [u * u, u * u * u];
  return from + (to - from) * (3 * u2 - 2 * u3) + span * (v0 * (u3 - 2 * u2 + u) + v1 * (u3 - u2));
}
