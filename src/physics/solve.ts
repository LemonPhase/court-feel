import { BALL } from '../config';
import { aeroAccel, K_DRAG, magnus, makeBall, NO_SPEED, NO_SPIN, R, type BallState, type V3 } from './ball';
import { hypot2, hypot3 } from './hypot';

/**
 * Trajectory solvers. They integrate the aerodynamic model only (no
 * collisions) with the same semi-implicit Euler as the live sim, then let the
 * real simulation decide whether the net gets in the way.
 */
const H = 1 / 240;
/** how many times the range of angles is halved for the one that lands on the target */
const HALVINGS = 26;
/** what a full step leaves of the spin */
const DECAY = Math.exp(-H / BALL.spinDecayTime);
const tmp: BallState = makeBall();
const acc: V3 = { x: 0, y: 0, z: 0 };

function launch(p0: V3, v0: V3, w0: V3, knuckle = 0, seed = 0): BallState {
  tmp.p.x = p0.x;
  tmp.p.y = p0.y;
  tmp.p.z = p0.z;
  tmp.v.x = v0.x;
  tmp.v.y = v0.y;
  tmp.v.z = v0.z;
  tmp.w.x = w0.x;
  tmp.w.y = w0.y;
  tmp.w.z = w0.z;
  tmp.knuckle = knuckle;
  tmp.seed = seed;
  tmp.kt = 0;
  tmp.rest = false;
  return tmp;
}

function freeStep(s: BallState, h: number): void {
  aeroAccel(s, acc);
  s.v.x += acc.x * h;
  s.v.y += acc.y * h;
  s.v.z += acc.z * h;
  s.p.x += s.v.x * h;
  s.p.y += s.v.y * h;
  s.p.z += s.v.z * h;
  s.kt += h;
  const d = h === H ? DECAY : Math.exp(-h / BALL.spinDecayTime);
  s.w.x *= d;
  s.w.y *= d;
  s.w.z *= d;
}

/** the last flight's spin at each full step, and its size: the flights a solver tries all start with the same one */
const spun: { x: number[]; y: number[]; z: number[]; size: number[] } = { x: [], y: [], z: [], size: [] };

function spin(i: number, x: number, y: number, z: number): void {
  spun.x[i] = x;
  spun.y[i] = y;
  spun.z[i] = z;
  spun.size[i] = hypot3(x, y, z);
}

/** where `coast` ended, and how high it went */
const _at = { x: 0, y: 0, z: 0, top: 0 };

/**
 * A ball that does not float, flown for `T` s, or until it comes down to `floor`: returns the time it came down (-1: it did
 * not), and leaves the rest in `_at`. It is `freeStep` again and again, to the last bit (`tests/solve.test.ts`), written out:
 * weighing one shot takes tens of thousands of steps, all in one frame.
 */
function coast(p0: V3, v0: V3, w0: V3, T: number, floor: number): number {
  const { x: sx, y: sy, z: sz, size } = spun;
  if (sx[0] !== w0.x || sy[0] !== w0.y || sz[0] !== w0.z) {
    size.length = 0;
    spin(0, w0.x, w0.y, w0.z);
  }
  let { x, y, z } = p0;
  let { x: vx, y: vy, z: vz } = v0;
  let top = y;
  let t = 0;
  // (one that comes down is flown in full steps: the last is cut where it meets the floor)
  const whole = floor > -Infinity;
  for (let i = 0; whole ? t < T : t < T - 1e-12; i++) {
    if (i === size.length) spin(i, sx[i - 1] * DECAY, sy[i - 1] * DECAY, sz[i - 1] * DECAY);
    const h = whole ? H : Math.min(H, T - t);
    // aeroAccel
    const sp = hypot3(vx, vy, vz);
    let ax = -K_DRAG * sp * vx;
    let ay = -K_DRAG * sp * vy - BALL.gravity;
    let az = -K_DRAG * sp * vz;
    if (size[i] > NO_SPIN && sp > NO_SPEED) {
      const k = magnus(size[i], sp);
      ax += k * (sy[i] * vz - sz[i] * vy);
      ay += k * (sz[i] * vx - sx[i] * vz);
      az += k * (sx[i] * vy - sy[i] * vx);
    }
    vx += ax * h;
    vy += ay * h;
    vz += az * h;
    const [px, py, pz] = [x, y, z];
    x += vx * h;
    y += vy * h;
    z += vz * h;
    t += h;
    if (y > top) top = y;
    if (vy < 0 && y <= floor) {
      const f = (py - floor) / (py - y || 1);
      _at.x = px + (x - px) * f;
      _at.y = floor;
      _at.z = pz + (z - pz) * f;
      _at.top = top;
      return t - H + f * H;
    }
  }
  _at.x = x;
  _at.y = y;
  _at.z = z;
  _at.top = top;
  return -1;
}

/** fly for exactly T seconds (no collisions); returns final position into out, and max height */
export function flyFor(p0: V3, v0: V3, w0: V3, T: number, out: V3): number {
  coast(p0, v0, w0, T, -Infinity);
  out.x = _at.x;
  out.y = _at.y;
  out.z = _at.z;
  return _at.top;
}

/** a fixed-speed topspin shot's flights at many elevations (see shotFan) */
export interface ShotFan {
  /** elevations (rad), increasing */
  angles: number[];
  /** each flight every `dt`: horizontal distance, and height over where it was struck */
  paths: { s: number[]; y: number[] }[];
  dt: number;
}

/** the fans made so far, by how fast, with how much spin and from how high at most: the ones a game needs are a hitter's or two */
const fans = new Map<string, ShotFan>();

/**
 * A fixed-speed topspin shot struck from height `y0` or lower, at `n` elevations from `minAngle` to
 * `maxAngle`: each flight in its own vertical plane (drag and the topspin's Magnus force stay
 * in it), so one fan serves every direction, and every height it is struck from (`fanRange`: from
 * lower down it is the same flight, and meets the floor sooner). For planners that weigh many targets at one
 * speed: look the elevation up by range instead of solving each target.
 */
export function shotFan(y0: number, speed: number, spinRate: number, n = 80, minAngle = -1.35, maxAngle = 0.62): ShotFan {
  const drop = R - Math.ceil(y0);
  const key = [speed, spinRate, drop, n, minAngle, maxAngle].join();
  const known = fans.get(key);
  if (known) return known;
  const fan: ShotFan = { angles: [], paths: [], dt: H };
  const p0 = { x: 0, y: 0, z: 0 };
  const w0 = { x: spinRate, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const th = minAngle + ((maxAngle - minAngle) * i) / (n - 1);
    const s = launch(p0, { x: 0, y: Math.sin(th) * speed, z: Math.cos(th) * speed }, w0);
    const path = { s: [0], y: [0] };
    let t = 0;
    while (s.p.y > drop && t < 4) {
      freeStep(s, H);
      t += H;
      path.s.push(s.p.z);
      path.y.push(s.p.y);
    }
    fan.angles.push(th);
    fan.paths.push(path);
  }
  if (fans.size >= n) fans.clear();
  fans.set(key, fan);
  return fan;
}

/** how far each flight of the fan goes, struck from `y0`: to the first of its steps with the ball down on the floor (at radius height) */
export function fanRange(fan: ShotFan, y0: number): number[] {
  return fan.paths.map(({ s, y }) => {
    // (on its way down it only gets lower: found by halving)
    let up = 0;
    let down = y.length - 1;
    while (down - up > 1) {
      const mid = (up + down) >> 1;
      if (y0 + y[mid] > R) up = mid;
      else down = mid;
    }
    return s[down];
  });
}

/**
 * fly until the ball descends to height y (or maxT). Returns time, position into out.
 * `float`: fly it as that float (see `netClearance`).
 */
export function flyUntilY(p0: V3, v0: V3, w0: V3, y: number, out: V3, maxT = 4, float?: { knuckle: number; seed: number }): number {
  if (!float) {
    const t = coast(p0, v0, w0, maxT, y);
    out.x = _at.x;
    out.y = _at.y;
    out.z = _at.z;
    return t < 0 ? maxT : t;
  }
  const s = launch(p0, v0, w0, float.knuckle, float.seed);
  let t = 0;
  while (t < maxT) {
    const py = s.p.y;
    const px = s.p.x;
    const pz = s.p.z;
    freeStep(s, H);
    t += H;
    if (s.v.y < 0 && s.p.y <= y) {
      const f = (py - y) / (py - s.p.y || 1);
      out.x = px + (s.p.x - px) * f;
      out.y = y;
      out.z = pz + (s.p.z - pz) * f;
      return t - H + f * H;
    }
  }
  out.x = s.p.x;
  out.y = s.p.y;
  out.z = s.p.z;
  return maxT;
}

/** initial velocity so the ball is at `target` exactly T seconds after leaving p0 */
export function solveFixedTime(p0: V3, target: V3, T: number, w0: V3, out: V3, iterations = 12): V3 {
  const g = BALL.gravity;
  out.x = (target.x - p0.x) / T;
  out.y = (target.y - p0.y) / T + 0.5 * g * T;
  out.z = (target.z - p0.z) / T;
  const end: V3 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < iterations; i++) {
    flyFor(p0, out, w0, T, end);
    const ex = end.x - target.x;
    const ey = end.y - target.y;
    const ez = end.z - target.z;
    if (ex * ex + ey * ey + ez * ez < 1e-6) break;
    out.x -= ex / T;
    out.y -= ey / T;
    out.z -= ez / T;
  }
  return out;
}

/**
 * Initial velocity for an arc from p0 through `target` whose apex is at
 * height `apexY` (target must be on the descending branch).
 */
export function solveApex(p0: V3, target: V3, apexY: number, w0: V3, out: V3): { T: number; apex: number } {
  const g = BALL.gravity;
  const top = Math.max(apexY, p0.y + 0.05, target.y + 0.05);
  const tUp = Math.sqrt((2 * (top - p0.y)) / g);
  const tDown = Math.sqrt((2 * (top - target.y)) / g);
  let T0 = tUp + tDown;
  const end: V3 = { x: 0, y: 0, z: 0 };
  const apexFor = (T: number) => {
    solveFixedTime(p0, target, T, w0, out);
    return flyFor(p0, out, w0, T, end);
  };
  let a0 = apexFor(T0) - top;
  let T1 = T0 * 1.04;
  let a1 = apexFor(T1) - top;
  for (let i = 0; i < 6 && Math.abs(a1) > 0.005; i++) {
    const denom = a1 - a0;
    if (Math.abs(denom) < 1e-9) break;
    const T2 = Math.max(0.15, T1 - (a1 * (T1 - T0)) / denom);
    T0 = T1;
    a0 = a1;
    T1 = T2;
    a1 = apexFor(T1) - top;
  }
  return { T: T1, apex: a1 + top };
}

/**
 * Fixed-speed shot (spike/serve): find the elevation angle so the ball lands
 * at the target floor point. Returns the velocity into `out` and the landing
 * point into `land`. If the target is out of range the closest angle is used. `near`: two angles it
 * is known to be between, to look there first (for a hit hard enough that a higher angle goes further).
 */
export function solveSpeedToFloor(
  p0: V3,
  targetX: number,
  targetZ: number,
  speed: number,
  spinRate: number,
  out: V3,
  w: V3,
  land: V3,
  minAngle = -1.35,
  maxAngle = 0.62,
  near?: [number, number],
): number {
  const dx = targetX - p0.x;
  const dz = targetZ - p0.z;
  const dist = hypot2(dx, dz) || 1e-6;
  const ux = dx / dist;
  const uz = dz / dist;
  // topspin about (up x dir)
  w.x = uz * spinRate;
  w.y = 0;
  w.z = -ux * spinRate;
  const rangeAt = (th: number) => {
    out.x = Math.cos(th) * ux * speed;
    out.y = Math.sin(th) * speed;
    out.z = Math.cos(th) * uz * speed;
    flyUntilY(p0, out, w, R, land, 5);
    return (land.x - p0.x) * ux + (land.z - p0.z) * uz;
  };
  // Where it lands on the target: where the line between the two ends says, an end that has not moved twice running
  // counting for half (the Illinois method)
  let [a, b] = near ?? [minAngle, maxAngle];
  let short = rangeAt(a) - dist;
  let long = rangeAt(b) - dist;
  if (near && (short >= 0 || long <= 0)) {
    [a, b] = [minAngle, maxAngle];
    short = rangeAt(a) - dist;
    long = rangeAt(b) - dist;
  }
  if (short >= 0) {
    rangeAt(a);
    return a;
  }
  if (long <= 0) return b;
  // (each step is far smaller than the one before it: after one within the span below, it is there)
  const span = (maxAngle - minAngle) / 2 ** HALVINGS;
  let on = b;
  for (let step = Infinity, kept = 0, n = 0; step > span && n < HALVINGS; n++) {
    const was = on;
    on = (a * long - b * short) / (long - short);
    step = Math.abs(on - was);
    const off = rangeAt(on) - dist;
    if (off < 0) {
      a = on;
      short = off;
      if (kept < 0) long /= 2;
      kept = -1;
    } else {
      b = on;
      long = off;
      if (kept > 0) short /= 2;
      kept = 1;
    }
  }
  // The angle is the middle of the small span round it that halving the whole range comes to: a dozen flights find the one
  // that 29 do. (If it is not the one, by a rounding, it is halved for.)
  const halved = (below: (mid: number) => boolean): [number, number] => {
    let lo = minAngle;
    let hi = maxAngle;
    for (let i = 0; i < HALVINGS; i++) {
      const mid = (lo + hi) / 2;
      if (below(mid)) lo = mid;
      else hi = mid;
    }
    return [lo, hi];
  };
  let [lo, hi] = halved((mid) => mid < on);
  if (rangeAt(lo) >= dist || rangeAt(hi) < dist) [lo, hi] = halved((mid) => rangeAt(mid) < dist);
  const th = (lo + hi) / 2;
  rangeAt(th);
  return th;
}

/**
 * The flattest ball from `p0` to `target` over the net: the shortest flight, within `span` (s), that
 * crosses the net plane with its centre at `netY` or higher and leaves no faster than `vMax` m/s.
 * A longer flight goes higher over the net and leaves slower, so the shortest one that does both is
 * found by halving. The velocity it leaves with goes into `out`; returns the time of flight (the
 * longest of `span` if none in it does both).
 */
export function solveFlat(p0: V3, target: V3, netY: number, vMax: number, span: readonly [number, number], w0: V3, out: V3): number {
  const ok = (T: number): boolean => {
    solveFixedTime(p0, target, T, w0, out);
    if (Math.hypot(out.x, out.y, out.z) > vMax) return false;
    const c = netClearance(p0, out, w0);
    return !!c && c.y >= netY;
  };
  let [lo, hi] = span;
  if (ok(lo)) return lo;
  while (hi - lo > H) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  ok(hi);
  return hi;
}

/** minimal y the ball has while crossing z = 0 for a free flight (or null if never crosses) */
/**
 * Where the ball crosses the net plane (null: it comes down first). `float`: fly it as that float
 * (`BallState.knuckle` and `seed`); without it the flight is the one the hit was aimed with, no push.
 */
export function netClearance(p0: V3, v0: V3, w0: V3, float?: { knuckle: number; seed: number }): { y: number; x: number } | null {
  const s = launch(p0, v0, w0, float?.knuckle, float?.seed);
  let t = 0;
  while (t < 4) {
    const pz = s.p.z;
    const py = s.p.y;
    const px = s.p.x;
    freeStep(s, H);
    t += H;
    if (Math.sign(pz) !== Math.sign(s.p.z) && pz !== 0) {
      const f = pz / (pz - s.p.z);
      return { y: py + (s.p.y - py) * f, x: px + (s.p.x - px) * f };
    }
    if (s.p.y < R) return null;
  }
  return null;
}

/**
 * Up and over the net to `target` from under the tape: peaking at `apex`, or as much higher (`lift`: the
 * step in m, and the most tries) as takes the ball's centre over the net plane at `netY` or more. The velocity goes into `out`.
 */
export function solveOver(p0: V3, target: V3, apex: number, netY: number, lift: readonly [number, number], w0: V3, out: V3): void {
  for (let i = 0; i < lift[1]; i++) {
    solveApex(p0, target, apex + i * lift[0], w0, out);
    const c = netClearance(p0, out, w0);
    if (!c || c.y >= netY) return;
  }
}
