import { PLAYER } from '../config';

/**
 * A dive and the get-up after it, as the body shows them (`Athlete` state `dive`). Pure: the animator
 * (athleteView.ts) asks where the hips, the trunk and the legs are at a point of the dive.
 *
 * The order a volleyball coach teaches it in:
 *  1. low first: a step, the front knee bends and the chest comes down, then that leg pushes the body
 *     forward and long (a push along the floor, never a drop onto it from standing);
 *  2. the hands meet the ball, then the floor, and the elbows give;
 *  3. the body rolls down behind them on an arched back: chest, belly, hips, thighs, the knees bent and
 *     lifted off the floor, the chin up;
 *  4. the hands stay where they landed while the body slides up to them, which puts them beside the
 *     ribs: the push-up is ready to go;
 *  5. up: the arms push, a foot comes under the body, the legs stand it up.
 *
 * The order is Volleyball Canada's basic diving sheet's (and the bent, lifted legs it shows the men
 * with); no study has measured the joints of a volleyball dive. Where the simulation has the hands
 * is its own (`ContactSystem.platformPoint`): nothing here is read by the play (docs/adr/0008).
 */
export interface DivePose {
  /** the hips over the floor, and ahead of the body's spot (body heights) */
  hipY: number;
  fwd: number;
  /** the pelvis's lean, the trunk's bend on it and the chest's on that (rad, forward is negative: positive arches the back) */
  pitch: number;
  spine: number;
  chest: number;
  /** each leg (the one that pushes off, the other): hip and knee bent (rad, a hip behind the body is negative) */
  legs: [hip: number, knee: number][];
  /** each foot's step back under the body (0 in the air or on the floor behind, 1 planted) */
  under: [number, number];
  /** how far the arms are stretched out for the ball (0 is the ready position) */
  reach: number;
  /** how far the hands may be on the floor: off it again as the legs stand the body up */
  hands: number;
}

type Row = [u: number, hipY: number, fwd: number, pitch: number, spine: number, chest: number, reach: number, hands: number];
type Leg = [u: number, hip: number, knee: number];

/** a dive's own clock (s): the length it is written for. A longer slide holds the pose at `HOLD` */
const LENGTH = PLAYER.diveTime;
const HOLD = 0.8;

/** lengths in body heights, times in seconds on the dive's own clock */
export const DIVE = {
  /** the run (m/s) the running dive is written for, and how far past it a sprint takes the poses */
  run: 4,
  sprint: 1.15,
  /** how far (rad) the toes point in a leg that is off the floor */
  toes: 0.8,
  /** the feet under the body again: out to their sides, ahead (the leg that pushed off, the other), and how high they swing there */
  stance: 0.12,
  feet: [-0.05, 0.05],
  lift: 0.08,
  /** the hands go to the floor this long after the touch, not before `handsFrom`, at the latest at `handsBy`; it takes them `handsTime` */
  handsAfter: 0.04,
  handsFrom: 0.34,
  handsBy: 0.88,
  handsTime: 0.14,
  /** a hand on the floor once the slide is over (out to its side, up, ahead of the hips), and how far ahead of that it lands at most */
  hand: [0.17, 0.03, 0.23],
  handAhead: 0.2,
} as const;

/** one dive's poses, from the run it starts with */
export interface DiveKeys {
  body: Row[];
  /** the leg that pushes off, then the other */
  legs: [Leg[], Leg[]];
  /** when each foot comes under the body, from and to (the leg that pushed off comes last) */
  under: [from: number, to: number][];
  /** when the pushing foot leaves the floor (s), and how far ahead it steps first (body heights) */
  off: number;
  step: number;
}

/** from a run (`DIVE.run`): long and flat, a whip of the legs as the body lands */
const RUNNING: DiveKeys = {
  body: [
    [0, 0.45, 0, -0.1, -0.3, -0.08, 0, 0],
    [0.09, 0.39, 0.03, -0.55, -0.3, -0.06, 0.4, 0],
    [0.18, 0.33, 0.07, -1.05, -0.16, 0, 1, 0],
    [0.27, 0.265, 0.08, -1.42, 0.12, 0.1, 1, 0.5],
    [0.36, 0.2, 0.05, -1.66, 0.3, 0.2, 1, 1],
    [0.43, 0.155, 0.03, -1.74, 0.36, 0.26, 1, 1],
    [0.5, 0.11, 0.01, -1.66, 0.33, 0.24, 1, 1],
    [0.56, 0.08, 0, -1.54, 0.22, 0.16, 1, 1],
    [0.61, 0.095, 0, -1.52, 0.2, 0.15, 1, 1],
    [0.68, 0.083, 0, -1.52, 0.18, 0.14, 1, 1],
    [0.76, 0.083, 0, -1.49, 0.22, 0.16, 1, 1],
    [0.88, 0.1, 0, -1.34, 0.26, 0.16, 1, 1],
    [0.97, 0.19, -0.03, -1.22, 0.08, 0.08, 0.6, 1],
    [1.06, 0.31, -0.05, -1.38, -0.06, 0, 0.2, 1],
    [1.16, 0.35, -0.02, -1.06, -0.16, 0, 0, 1],
    [1.29, 0.4, 0.01, -0.55, -0.28, -0.04, 0, 0],
    [1.5, 0.435, 0, -0.02, -0.36, -0.06, 0, 0],
  ],
  legs: [
    [
      [0.12, 1.0, 1.6],
      [0.26, -0.3, 0.06],
      [0.37, -0.3, 0.06],
      [0.42, -0.3, 0.25],
      [0.52, -0.3, 1.75],
      [0.58, -0.26, 1.95],
      [0.65, -0.18, 1.6],
      [0.79, 0, 0.2],
      [0.84, 0, 0.38],
      [0.9, 0.02, 0.15],
      [1.0, 0.1, 0.12],
      [1.1, 0.45, 0.2],
      [1.5, 0.3, 0.6],
    ],
    [
      [0, 0.1, 0.6],
      [0.1, -0.3, 0.7],
      [0.2, -0.3, 0.25],
      [0.33, -0.3, 0.16],
      [0.39, -0.3, 0.5],
      [0.48, -0.3, 1.95],
      [0.54, -0.25, 2.1],
      [0.62, -0.16, 1.6],
      [0.75, 0, 0.2],
      [0.8, 0, 0.42],
      [0.87, 0, 0.18],
      [0.97, 0.1, 0.25],
      [1.5, 0.3, 0.6],
    ],
  ],
  under: [
    [1.13, 1.34],
    [0.97, 1.17],
  ],
  off: 0.12,
  step: 0,
};

/** from standing: a low lunge, a longer push, the chest down sooner and only a flick of the legs (the same keys, moved) */
const STANDING: DiveKeys = {
  body: [
    [0, 0.45, 0, -0.1, -0.3, -0.08, 0, 0],
    [0.1, 0.38, 0.03, -0.5, -0.42, -0.1, 0.4, 0],
    [0.2, 0.3, 0.06, -0.95, -0.22, -0.02, 1, 0],
    [0.3, 0.215, 0.05, -1.36, 0.08, 0.08, 1, 0.5],
    [0.38, 0.15, 0.04, -1.55, 0.24, 0.16, 1, 1],
    [0.44, 0.11, 0.02, -1.6, 0.28, 0.2, 1, 1],
    [0.5, 0.09, 0.01, -1.57, 0.25, 0.18, 1, 1],
    [0.56, 0.08, 0, -1.53, 0.2, 0.15, 1, 1],
    [0.61, 0.084, 0, -1.52, 0.18, 0.14, 1, 1],
    ...RUNNING.body.slice(9),
  ],
  legs: [
    [
      [0.18, 0.6, 1.7],
      [0.28, 0.15, 1.0],
      [0.38, -0.2, 0.2],
      [0.48, -0.24, 0.2],
      [0.57, -0.18, 0.6],
      [0.62, -0.15, 0.7],
      [0.68, -0.1, 0.5],
      [0.79, 0, 0.15],
      [0.84, 0, 0.22],
      ...RUNNING.legs[0].slice(9),
    ],
    [
      [0, 0.1, 0.6],
      [0.1, -0.28, 0.3],
      [0.2, -0.08, 0.12],
      [0.33, -0.02, 0.1],
      [0.42, -0.12, 0.2],
      [0.52, -0.16, 0.75],
      [0.57, -0.14, 0.85],
      [0.64, -0.08, 0.6],
      [0.75, 0, 0.15],
      [0.8, 0, 0.25],
      ...RUNNING.legs[1].slice(10),
    ],
  ],
  under: RUNNING.under,
  off: 0.18,
  step: 0.06,
};

/**
 * On one arm (a pancake: src/game/pancake.ts) the body goes in under the ball: a lower, longer lunge, driven forward and
 * not up, the chest down to the floor by the time the hand is under the ball, propped on the other arm. No faster than a body
 * falls. The legs are the dive's.
 */
const FLAT: Row[] = [
  [0, 0.45, 0, -0.1, -0.3, -0.08, 0, 0],
  [0.09, 0.405, 0.04, -0.6, -0.36, -0.06, 0.4, 0],
  [0.18, 0.33, 0.09, -1.15, -0.2, 0, 1, 0],
  [0.26, 0.24, 0.12, -1.52, 0.06, 0.08, 1, 0.5],
  [0.33, 0.16, 0.12, -1.66, 0.2, 0.16, 1, 1],
  [0.39, 0.122, 0.11, -1.66, 0.25, 0.18, 1, 1],
  [0.46, 0.098, 0.1, -1.62, 0.24, 0.18, 1, 1],
  [0.54, 0.082, 0.1, -1.56, 0.2, 0.15, 1, 1],
  [0.61, 0.085, 0.1, -1.53, 0.18, 0.14, 1, 1],
  [0.68, 0.083, 0.1, -1.52, 0.18, 0.14, 1, 1],
  [0.8, 0.083, 0.1, -1.49, 0.22, 0.16, 1, 1],
  [0.9, 0.1, 0.06, -1.34, 0.26, 0.16, 1, 1],
  ...RUNNING.body.slice(12),
];

/**
 * The dive's poses from a run of `speed` m/s (`flat`: on one arm): between the two, and on past the running one for a sprint
 * (`DIVE.sprint`). Nobody writes to them: frozen, so a flashback's snapshot does not go into them.
 */
export function diveKeys(speed: number, flat = false): Readonly<DiveKeys> {
  const k = Math.min(DIVE.sprint, speed / DIVE.run);
  const mix = (a: number, b: number) => a + (b - a) * k;
  const rows = <T extends number[]>(a: T[], b: T[]) => a.map((row, i) => row.map((x, j) => mix(x, b[i][j])) as T);
  return Object.freeze<DiveKeys>({
    body: flat ? FLAT : rows(STANDING.body, RUNNING.body),
    legs: [rows(STANDING.legs[0], RUNNING.legs[0]), rows(STANDING.legs[1], RUNNING.legs[1])],
    under: RUNNING.under,
    off: mix(STANDING.off, RUNNING.off),
    step: Math.max(0, mix(STANDING.step, RUNNING.step)),
  });
}

/** where a row of keys is at `u`: a smooth curve through them all (its slope at a key is the one between its neighbours) */
export function curve(keys: readonly (readonly number[])[], u: number, col: number): number {
  const n = keys.length;
  if (u <= keys[0][0]) return keys[0][col];
  if (u >= keys[n - 1][0]) return keys[n - 1][col];
  let i = 0;
  while (u > keys[i + 1][0]) i++;
  const slope = (j: number) => {
    if (j === 0 || j === n - 1) return 0;
    const a = (keys[j][col] - keys[j - 1][col]) / (keys[j][0] - keys[j - 1][0]);
    const b = (keys[j + 1][col] - keys[j][col]) / (keys[j + 1][0] - keys[j][0]);
    // (a turning point stays one: the curve never runs past a key)
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = keys[i + 1][0] - keys[i][0];
  const t = (u - keys[i][0]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * keys[i][col] +
    (t3 - 2 * t2 + t) * h * slope(i) +
    (3 * t2 - 2 * t3) * keys[i + 1][col] +
    (t3 - t2) * h * slope(i + 1)
  );
}

export function newDivePose(): DivePose {
  return {
    hipY: 0,
    fwd: 0,
    pitch: 0,
    spine: 0,
    chest: 0,
    legs: [
      [0, 0],
      [0, 0],
    ],
    under: [0, 0],
    reach: 0,
    hands: 0,
  };
}

/** the dive's own clock at `t` (s) into one that is over at `up`: a longer slide waits on the floor */
export function diveClock(t: number, up: number): number {
  return t < HOLD ? t : Math.max(HOLD, t - (up - LENGTH));
}

/** the body at `u` (s, `diveClock`) */
export function divePose(u: number, keys: DiveKeys, out: DivePose): DivePose {
  const { body, legs, under } = keys;
  out.hipY = curve(body, u, 1);
  out.fwd = curve(body, u, 2);
  out.pitch = curve(body, u, 3);
  out.spine = curve(body, u, 4);
  out.chest = curve(body, u, 5);
  out.reach = curve(body, u, 6);
  out.hands = curve(body, u, 7);
  for (let i = 0; i < 2; i++) {
    out.legs[i][0] = curve(legs[i], u, 1);
    out.legs[i][1] = curve(legs[i], u, 2);
    const [from, to] = under[i];
    out.under[i] = Math.min(1, Math.max(0, (u - from) / (to - from)));
  }
  return out;
}
