/**
 * The hand's layout, shared by the skeleton (rig.ts) and the surface (sculpt.ts). In the hand's
 * own frame at rest the fingers run along -y, the thumb points forward (-z) and the palm faces
 * the body. Every length is a fraction of standing height.
 */

export const DIGITS = ['index', 'middle', 'ring', 'little', 'thumb'] as const;
export type Digit = (typeof DIGITS)[number];

/**
 * The four fingers, from the thumb's side out: where each leaves the knuckle line (z), its length
 * and thickness, and how much of the hand's spread it takes (+ fans towards the thumb, - away).
 * Their lengths past the knuckle are in the proportions X-rays of 66 hands give (Buryanov and Kotiuk 2010, table 1: three bones
 * and the pad are 81.8, 92.3, 88.3 and 70.5 mm), and the knuckles lie on an arc, each as far back of the middle one's (`y`) as its
 * metacarpal is shorter (64.6 mm the middle one's, 58.0, 53.7), the index finger's about level with it.
 * The longest ends inside `RigDims.hand` (the reach the game is built on), which they do not change.
 */
export const FINGERS = [
  { name: 'index', y: 0.0006, z: -0.0162, len: 0.0448, r: 0.0052, fan: 1 },
  { name: 'middle', y: 0, z: -0.0054, len: 0.05, r: 0.0054, fan: 0.3 },
  { name: 'ring', y: 0.0027, z: 0.0054, len: 0.048, r: 0.005, fan: -0.4 },
  { name: 'little', y: 0.0054, z: 0.0158, len: 0.0392, r: 0.0044, fan: -1 },
] as const;

/**
 * A finger's surface starts this far above the knuckle line (inside the palm), and bends at two joints this far along its length: the
 * middle one and the end one. A middle finger's three bones are 44.6, 26.3 and 17.4 mm with 3.8 mm of pad past the last
 * (Buryanov and Kotiuk 2010, 66 hands): 0.48 and 0.77 of the way, and the other fingers' within a few hundredths.
 */
export const FINGER_ROOT = 0.004;
export const FINGER_JOINT = 0.5;
export const FINGER_END = 0.77;

/**
 * How a finger's `curl` (rad, past its knuckle) is shared by its two joints: on real hands the end joint bends about 0.69 of what the
 * middle one does, the two are tied together by the same tendons (0.692 +- 0.358, measured on cadaver hands under load).
 * The two together bring the tip where one joint bent by `curl` did, which is how the hand shapes are written.
 */
export const CURL = { middle: 0.77, end: 0.53 } as const;

/**
 * Thumb: thickness along its length, from the root in the heel of the palm (the mound at its base) to the tip; how far it is between
 * them; and the two rings it bends at past its root, the knuckle and the end joint. Its three bones and the pad are 46.2, 31.6, 21.7
 * and 5.7 mm to a middle finger's 92.3 (Buryanov and Kotiuk 2010). (It was a third shorter.)
 */
export const THUMB_RADII = [0.0082, 0.0083, 0.0078, 0.0071, 0.0063, 0.0062, 0.0066, 0.0064, 0.0054, 0.0032];
const THUMB_STEPS = [0.0077, 0.0077, 0.0076, 0.0052, 0.0053, 0.0052, 0.005, 0.0053, 0.0033];
export const THUMB_JOINT = 3;
export const THUMB_END = 6;

/**
 * The thumb's centre line at rest, for the hand on side `s` (-1 left, +1 right): from the heel of
 * the palm, down along the hand and forward, the tip turning back towards the fingers. Each entry
 * is a point and the direction the thumb runs there.
 */
export function thumbPath(s: number): { p: [number, number, number]; d: [number, number, number] }[] {
  const out: { p: [number, number, number]; d: [number, number, number] }[] = [];
  const p: [number, number, number] = [-s * 0.002, -0.0085, -0.0108];
  const norm = (v: [number, number, number]): [number, number, number] => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  let d = norm([-s * 0.24, -0.8, -0.6]);
  for (let k = 0; k < THUMB_RADII.length; k++) {
    out.push({ p: [p[0], p[1], p[2]], d: [d[0], d[1], d[2]] });
    const step = THUMB_STEPS[k] ?? 0;
    p[0] += d[0] * step;
    p[1] += d[1] * step;
    p[2] += d[2] * step;
    d = norm([d[0] - s * 0.035, d[1] - 0.06, d[2] + 0.045]);
  }
  return out;
}
