// How a serve is drawn: the steps, the trunk, the arms and the legs of the three serves, and how players differ. Owner: the display.

/**
 * A moment of a serve, as the simulation has it (or will): the ball leaves the tossing hand (`toss`),
 * the last two steps begin (`plant`: the jump's load), the feet leave the floor (`off`), the hand
 * meets the ball (`hit`), the feet come down (`down`)
 */
export type ServeMoment = 'toss' | 'plant' | 'off' | 'hit' | 'down';

/** a pose at a moment (s after it, - before) */
export type ServeKey = readonly [ServeMoment, number, readonly number[]];

/** the five ways hitters draw the arm (Giatsis and Tilp 2022) */
export type ServeDraw = 'circular' | 'snap' | 'bowLow' | 'bowHigh' | 'straight';

/** which hand tosses: the hitting one, both, or the other */
export type ServeTossHand = 'hit' | 'both' | 'off';

/** the last strides of a serve's run-up, in time */
interface ServeSteps {
  /** the fewest steps before the one ahead of the long one (0, or 1: the foot that is behind goes first), and how long one takes at a walk (s): as many as there is time for */
  first: number;
  walk: number;
  /** from one of those coming down to the next (s), and from the last of them to the long one */
  every: number;
  last: number;
  /** the long step onto the hitting side comes down this long after the plant begins, and the other foot this long after that (s: the shortest, the longest) */
  long: number;
  close: readonly [number, number];
}

const keys = (...k: ServeKey[]): readonly ServeKey[] => k;

/** a jump serve's arms once the toss is up: down past the knees, as far back as they go on the long step, then both straight up over the head as the feet leave the floor (Ishikawa, Nishida, Bottolo) */
const BACK_AND_UP = {
  hit: keys(
    ['plant', -0.4, [40, 86, 90, 26, 0]],
    ['plant', -0.2, [-18, 104, 90, 14, 0]],
    ['plant', -0.03, [-74, 114, 90, 6, 0]],
    ['plant', 0.07, [-60, 112, 90, 10, 0]],
    ['plant', 0.15, [0, 96, 90, 28, 0]],
    ['off', -0.07, [84, 86, 90, 28, 0]],
    ['off', 0.015, [160, 76, 92, 14, 0]],
  ),
  off: keys(
    ['plant', -0.4, [22, 80, 88, 26, 0]],
    ['plant', -0.2, [-22, 104, 90, 14, 0]],
    ['plant', -0.03, [-72, 114, 90, 6, 0]],
    ['plant', 0.07, [-58, 112, 90, 10, 0]],
    ['plant', 0.15, [4, 96, 90, 26, 0]],
    ['off', -0.07, [90, 86, 90, 22, 0]],
    ['off', 0.015, [168, 80, 90, 6, 0]],
  ),
};

/**
 * The three serves as the body does them. Drawn only (docs/adr/0008): the simulation says when the ball is
 * tossed, the feet plant and leave the floor and the ball is hit, and where the body is; nothing here is
 * read back by the play.
 *
 * Angles are in degrees, as the studies give them, and lengths in body heights. They are written for a
 * right-hander's right side as "the hitting side"; a left-hander is the mirror of it.
 *  - Trunk: [hips turned, shoulders turned on the hips, arched back, bent away from the hitting arm, hips sunk].
 *    Turned and bent: + closes towards the off side (the way the hit goes), - opens to the hitting side.
 *    Arched: + back, - bent forward.
 *  - Arm: [upper arm lifted from hanging (180 is overhead, - is behind the body), in front of the body's side
 *    (0 straight out, 90 straight ahead), shoulder turned out (0 the forearm ahead, 90 up, 180 back),
 *    elbow bent, wrist folded towards the palm]. Relative to the chest: the arm goes with the trunk.
 *  - Legs: [hip, out to the side, knee] of the hitting side's leg, then of the other's. Hip: + in front.
 *
 * Where the numbers come from (men unless it says so):
 *  - Moments: 0.52 s of run-up, 0.22 s on the floor from the heel to the take-off, the hit at the top of
 *    the jump (Rusdiana et al. 2022, 16 men; Huang and Hu 2007, internationals).
 *  - Topspin jump serve, the arm laid back: upper arm lifted 106, shoulder turned out 169, elbow bent 102,
 *    trunk 29 back and 21 to the side (Rusdiana et al. 2022). At the hit: lifted about 130, elbow bent
 *    30-50 (Reeser et al. 2010; Bari et al. 2023). The trunk turns at about 780 degrees a second.
 *  - Jump float: hips from 20 open to 10 closed, the shoulders turned on them by only 12, arch 34 at the
 *    most and 13 at the hit, side bend 13 (Horiuchi et al. 2019, elite Japanese women; no men's figures).
 *  - The two take-offs: `glide` (Anderson, Zaytsev) keeps the run's speed and sinks little; `stop`
 *    (Ishikawa, Yanagida) sinks 0.20-0.25 m and plants the last foot across the run (Yoshida and Nishi
 *    2017, 2015 World Cup). A player is somewhere between them, not one or the other.
 *  - The draws and their shares: Giatsis and Tilp 2022, 167 Olympic hitters. A circular arm goes with more
 *    turn and side bend, a bow and arrow with less (Masumura, Gekkan Volleyball, February 2019).
 *  - Tosses, and what goes with each: Masumura, September 2018. The rest was timed from film, by eye.
 */
export const SERVE_FORM = {
  /** the ball in the server's hands before the toss: out to the hitting side, up, ahead (body heights) */
  hold: {
    float: [0, 0.66, 0.2],
    jumpFloat: [0.02, 0.56, 0.2],
    jump: [0.05, 0.55, 0.22],
  },
  /**
   * The toss: the hands sink with the ball by `sink` (body heights) over `load` s, and lift it over the
   * last `lift` s, leaving the hand as fast as it flies. `off`: a one-hand toss's other hand is off the
   * ball this long (s) before it goes, over `leaves` s. `after`: the palm goes on up with it that long.
   */
  toss: {
    sink: { float: 0.05, jumpFloat: 0.08, jump: 0.13 },
    load: 0.3,
    lift: { float: 0.14, jumpFloat: 0.2, jump: 0.185 },
    off: 0.42,
    leaves: 0.28,
    after: 0.12,
  },
  /** where the simulation lets the ball go (`ContactSystem.serveToss`): out to the hitting side and ahead (m), up (body heights) */
  launch: { out: 0.12, ahead: 0.3, up: 0.82 },
  /** a player's own toss, the button up: the toss is `far` s off; held, it comes to `near` s off over `raise` s, and waits there */
  ready: { far: 0.75, near: 0.05, raise: 0.4 },
  /** a serve's moments, counted from its toss (s), until the simulation says when they are (a jump is loaded for `PLAYER.loadMax`); from the hit to the landing, and at least so long (the body comes down whether it swung or not) */
  guess: {
    jump: { plant: 0.9, hit: 1.53 },
    jumpFloat: { plant: 0.5, hit: 1.05 },
    float: { plant: 0, hit: 0.98 },
    fall: 0.44,
    lands: 0.28,
  },

  trunk: {
    jump: keys(
      ['toss', -0.7, [-8, -4, -8, 0, 0.045]],
      // (still bent over the ball at its lowest, or the hands do not reach it, and up with the lift)
      ['toss', -0.19, [-10, -6, -25, 0, 0.07]],
      // (tall under the ball, the eyes on it)
      ['toss', 0, [-6, -4, -4, 0, 0.01]],
      ['toss', 0.2, [-6, -2, 1, 0, 0.005]],
      // (low and leaning into the push-off, then the body opens as it flies on the long step)
      ['plant', -0.42, [-10, -2, -20, 0, 0.055]],
      ['plant', -0.22, [-16, -6, -34, 0, 0.085]],
      ['plant', -0.05, [-30, -14, -26, 0, 0.055]],
      ['plant', 0.05, [-36, -12, -28, 0, 0.1]],
      ['plant', 0.13, [-34, -8, -36, 0, 0.135]],
      ['off', -0.06, [-22, -6, -14, 0, 0.06]],
      ['off', 0.02, [-12, -8, 4, 0, -0.022]],
      ['hit', -0.27, [-12, -26, 15, -3, -0.01]],
      ['hit', -0.15, [-14, -42, 31, 0, 0]],
      ['hit', -0.09, [-7, -38, 32, 10, 0]],
      ['hit', -0.04, [4, -13, 18, 18, 0]],
      ['hit', 0, [10, 10, 0, 20, 0.005]],
      ['hit', 0.09, [22, 34, -34, 14, 0.01]],
      ['hit', 0.21, [26, 38, -58, 6, 0.015]],
      ['down', -0.07, [14, 18, -36, 2, 0.03]],
      ['down', 0.12, [8, 10, -34, 0, 0.115]],
      ['down', 0.45, [0, 0, -17, 0, 0.055]],
      ['down', 0.9, [0, 0, -9, 0, 0.035]],
    ),
    jumpFloat: keys(
      ['toss', -0.6, [-12, -4, -9, 0, 0.022]],
      ['toss', -0.22, [-14, -4, -19, 0, 0.05]],
      ['toss', 0, [-16, -4, -9, 0, 0.024]],
      ['plant', 0, [-22, -5, -16, 0, 0.055]],
      ['plant', 0.13, [-22, -6, -24, 0, 0.09]],
      ['off', 0.02, [-16, -10, -2, 0, -0.015]],
      ['hit', -0.18, [-16, -16, 12, 0, 0]],
      ['hit', -0.09, [-10, -16, 16, 5, 0.01]],
      ['hit', 0, [4, 3, 1, 12, 0.038]],
      ['hit', 0.1, [10, 8, -16, 9, 0.03]],
      ['down', -0.06, [10, 7, -20, 3, 0.03]],
      ['down', 0.1, [6, 4, -32, 0, 0.13]],
      ['down', 0.34, [0, 0, -13, 0, 0.045]],
      ['down', 0.8, [0, 0, -8, 0, 0.03]],
    ),
    float: keys(
      ['toss', -0.6, [-26, -8, -4, 0, 0.03]],
      ['toss', -0.18, [-26, -8, -10, 0, 0.055]],
      ['toss', 0, [-26, -10, -2, 0, 0.035]],
      ['hit', -0.4, [-28, -14, 6, 0, 0.04]],
      ['hit', -0.16, [-22, -22, 12, 2, 0.045]],
      ['hit', -0.08, [-10, -18, 11, 7, 0.045]],
      ['hit', 0, [4, 2, 0, 12, 0.04]],
      ['hit', 0.12, [12, 10, -15, 8, 0.05]],
      ['hit', 0.45, [4, 4, -10, 0, 0.045]],
      ['hit', 0.95, [0, 0, -7, 0, 0.03]],
    ),
  },
  /** a topspin serve's sink before the jump, as a share of the keys': gliding through it, and stopping */
  deep: [0.7, 1.05],
  /** how much of the trunk's turn and side bend each draw uses */
  turn: { circular: 1.2, snap: 1, bowLow: 0.92, bowHigh: 0.82, straight: 1.05 },

  /**
   * However soon a player jumps, or late: before the swing the trunk and an arm (its joints together, not each) turn no
   * quicker than this (degrees a second) and the hips come up no quicker (body heights a second), and no joint of a leg
   * at any time. About what a full run-up asks of them (measured: 390, 1160 to 1290, 0.8 and 850)
   */
  most: { trunk: 450, arm: 1250, rise: 1, leg: 950 },
  /** the arms up to the take-off, by who tosses: the hitting arm's, then the other's */
  run: {
    jump: {
      hit: {
        hit: keys(
          ['toss', -0.7, [8, 50, 85, 85, 0]],
          ['toss', -0.45, [0, 95, 88, 50, 0]],
          ['toss', -0.2, [-14, 98, 90, 16, 0]],
          ['toss', 0, [98, 84, 90, 8, 0]],
          ['toss', 0.12, [140, 80, 90, 8, 0]],
          ['toss', 0.32, [130, 78, 90, 14, 0]],
          ...BACK_AND_UP.hit,
        ),
        off: keys(
          ['toss', -0.7, [8, 50, 85, 85, 0]],
          ['toss', -0.4, [12, 55, 80, 60, 0]],
          ['toss', -0.15, [34, 20, 60, 45, 0]],
          ['toss', 0.05, [34, 26, 66, 42, 0]],
          ['toss', 0.32, [24, 48, 80, 40, 0]],
          ...BACK_AND_UP.off,
        ),
      },
      both: {
        hit: keys(
          ['toss', -0.7, [8, 50, 85, 85, 0]],
          ['toss', -0.2, [10, 80, 90, 40, 0]],
          ['toss', 0, [92, 84, 88, 20, 0]],
          ['toss', 0.12, [134, 82, 90, 12, 0]],
          ['toss', 0.32, [122, 80, 90, 18, 0]],
          ...BACK_AND_UP.hit,
        ),
        off: keys(
          ['toss', -0.7, [8, 50, 85, 85, 0]],
          ['toss', -0.2, [10, 80, 90, 40, 0]],
          ['toss', 0, [92, 84, 88, 20, 0]],
          ['toss', 0.12, [134, 82, 90, 12, 0]],
          ['toss', 0.32, [122, 80, 90, 18, 0]],
          ...BACK_AND_UP.off,
        ),
      },
      off: {
        hit: keys(
          ['toss', -0.7, [8, 50, 85, 85, 0]],
          ['toss', -0.3, [10, 40, 80, 60, 0]],
          ['toss', 0, [30, 16, 70, 45, 0]],
          ['toss', 0.32, [22, 50, 80, 40, 0]],
          ...BACK_AND_UP.hit,
        ),
        off: keys(
          ['toss', -0.7, [8, 50, 85, 85, 0]],
          ['toss', -0.2, [-4, 96, 90, 24, 0]],
          ['toss', 0, [98, 84, 90, 8, 0]],
          ['toss', 0.12, [140, 80, 90, 8, 0]],
          ['toss', 0.32, [130, 78, 90, 14, 0]],
          ...BACK_AND_UP.off,
        ),
      },
    },
    jumpFloat: {
      // (one hand: the arm that tossed stays up and is drawn from there, no swing)
      hit: {
        hit: keys(
          ['toss', -0.6, [8, 50, 85, 90, 0]],
          ['toss', -0.2, [0, 92, 88, 40, 0]],
          ['toss', 0, [96, 84, 90, 10, 0]],
          ['toss', 0.13, [130, 68, 92, 20, 0]],
          ['plant', 0.04, [116, 30, 98, 82, 0]],
          ['off', 0, [102, 12, 100, 112, 0]],
        ),
        off: keys(
          ['toss', -0.6, [8, 50, 85, 90, 0]],
          ['toss', -0.2, [26, 40, 75, 60, 0]],
          ['toss', 0.05, [30, 45, 80, 55, 0]],
          ['plant', 0.04, [52, 72, 90, 55, 0]],
          ['off', 0, [106, 76, 92, 30, 0]],
        ),
      },
      // (two hands: they drop only to the chest, and come up past the face together)
      both: {
        hit: keys(
          ['toss', -0.6, [8, 50, 85, 90, 0]],
          ['toss', -0.2, [8, 80, 90, 62, 0]],
          ['toss', 0, [90, 84, 88, 26, 0]],
          ['toss', 0.1, [114, 82, 90, 22, 0]],
          ['plant', 0, [56, 78, 95, 88, 0]],
          ['plant', 0.11, [44, 74, 95, 104, 0]],
          ['off', 0, [104, 62, 100, 98, 0]],
        ),
        off: keys(
          ['toss', -0.6, [8, 50, 85, 90, 0]],
          ['toss', -0.2, [8, 80, 90, 62, 0]],
          ['toss', 0, [90, 84, 88, 26, 0]],
          ['toss', 0.1, [114, 82, 90, 22, 0]],
          ['plant', 0, [56, 78, 95, 84, 0]],
          ['plant', 0.11, [46, 76, 95, 98, 0]],
          ['off', 0, [112, 76, 95, 62, 0]],
        ),
      },
      // (the other hand: the hitting arm is up and drawn before the toss goes)
      off: {
        hit: keys(
          ['toss', -0.5, [14, 50, 86, 92, 0]],
          ['toss', -0.02, [82, 26, 94, 112, 0]],
          ['plant', 0, [98, 12, 98, 118, 0]],
          ['off', 0, [100, 6, 100, 118, 0]],
        ),
        off: keys(
          ['toss', -0.6, [12, 70, 88, 70, 0]],
          ['toss', -0.18, [10, 90, 90, 42, 0]],
          ['toss', 0, [95, 84, 90, 10, 0]],
          ['toss', 0.13, [128, 78, 90, 10, 0]],
          ['off', 0, [128, 76, 90, 14, 0]],
        ),
      },
    },
    float: {
      off: {
        hit: keys(['toss', -0.6, [62, 34, 90, 108, 0]], ['toss', 0, [88, 14, 94, 114, 0]], ['hit', -0.42, [98, 2, 98, 116, 0]]),
        off: keys(
          ['toss', -0.6, [40, 82, 90, 38, 0]],
          ['toss', -0.15, [34, 86, 90, 34, 0]],
          ['toss', 0, [92, 84, 90, 12, 0]],
          ['toss', 0.16, [126, 80, 90, 8, 0]],
          ['hit', -0.4, [126, 76, 90, 10, 0]],
        ),
      },
    },
  },
  /** the hitting arm's draw in the air (or under a standing float's toss) */
  draw: {
    circular: keys(['hit', -0.28, [98, 40, 72, 66, -4]], ['hit', -0.21, [56, -22, 50, 64, -10]], ['hit', -0.14, [84, -34, 94, 92, -16]]),
    snap: keys(['hit', -0.28, [114, 30, 90, 88, -4]], ['hit', -0.21, [90, -16, 84, 120, -10]], ['hit', -0.145, [92, -28, 108, 124, -16]]),
    bowLow: keys(
      ['hit', -0.28, [122, 26, 96, 82, -4]],
      ['hit', -0.21, [102, -14, 98, 108, -10]],
      ['hit', -0.145, [100, -28, 116, 110, -16]],
    ),
    bowHigh: keys(
      ['hit', -0.28, [140, 26, 106, 82, -4]],
      ['hit', -0.21, [124, -6, 118, 108, -10]],
      ['hit', -0.145, [118, -20, 130, 112, -16]],
    ),
    straight: keys(
      ['hit', -0.28, [118, 20, 95, 30, -4]],
      ['hit', -0.21, [104, -20, 100, 20, -10]],
      ['hit', -0.145, [104, -34, 122, 32, -16]],
    ),
  } satisfies Record<ServeDraw, readonly ServeKey[]>,
  /**
   * The forearm laid back as the elbow leads, then the hit (the hand itself is put on the ball): 0.1 s, and the arm
   * goes on through it. The hand is quickest at the ball, about 20 m/s, after the wrist, after the elbow, after the
   * shoulder (Huang and Hu 2007: 16, 12, 7 and 4 m/s in a jump serve). A float's is slower, its wrist firm, and it stops
   */
  strike: {
    jump: keys(['hit', -0.1, [106, -16, 165, 100, -32]], ['hit', -0.045, [122, 1, 148, 79, -27]], ['hit', 0, [140, 16, 114, 34, 0]]),
    float: keys(['hit', -0.1, [114, -8, 156, 100, -22]], ['hit', -0.045, [130, 8, 142, 74, -14]], ['hit', 0, [150, 26, 112, 26, 0]]),
  },
  /** a straight arm's elbow bends no more than this as it lays back (degrees) */
  straight: 60,
  /** the other arm: up at the ball, out to its side at the shoulder's height, then pulled in ahead of the hit */
  pull: keys(['hit', -0.24, [142, 62, 90, 10, 0]], ['hit', -0.12, [104, 34, 86, 28, 0]], ['hit', 0, [48, 14, 60, 84, 0]]),
  /** after the hit: through and across (topspin), or stopped on the ball's line (the floats), then down */
  after: {
    jump: {
      hit: keys(
        ['hit', 0.04, [134, 40, 80, 4, 26]],
        ['hit', 0.12, [88, 88, 62, 10, 38]],
        ['hit', 0.24, [40, 126, 42, 34, 16]],
        ['down', -0.05, [28, 96, 66, 48, 0]],
        ['down', 0.13, [26, 66, 80, 44, 0]],
        ['down', 0.5, [7, 74, 88, 18, 0]],
      ),
      off: keys(
        ['hit', 0.12, [24, 2, 56, 106, 0]],
        ['hit', 0.24, [28, 14, 66, 92, 0]],
        ['down', -0.05, [32, 30, 75, 62, 0]],
        ['down', 0.13, [28, 40, 85, 48, 0]],
        ['down', 0.5, [7, 74, 88, 18, 0]],
      ),
    },
    jumpFloat: {
      hit: keys(
        ['hit', 0.06, [142, 44, 100, 12, 0]],
        ['hit', 0.24, [104, 68, 92, 14, 4]],
        ['down', 0.03, [66, 74, 90, 30, 4]],
        ['down', 0.45, [7, 76, 88, 18, 0]],
      ),
      off: keys(['hit', 0.15, [34, 20, 66, 100, 0]], ['down', 0.03, [28, 38, 80, 60, 0]], ['down', 0.42, [7, 74, 88, 18, 0]]),
    },
    float: {
      hit: keys(['hit', 0.06, [142, 44, 100, 12, 0]], ['hit', 0.28, [98, 72, 92, 14, 4]], ['hit', 0.75, [7, 76, 88, 18, 0]]),
      off: keys(['hit', 0.15, [30, 24, 70, 94, 0]], ['hit', 0.65, [7, 74, 88, 18, 0]]),
    },
  },
  /** a float's hand after the ball: some let it stop out in front, some pull it back a little (elbow, degrees) */
  recoil: { bend: 34, lift: -14 },

  /** the legs in the air */
  legs: {
    /** both heels kicked up behind, the thighs back: a bow from the hands to the feet (Nishida) */
    jump: keys(
      ['off', 0, [-8, 6, 4, -4, 5, 4]],
      ['off', 0.12, [-20, 9, 52, -14, 8, 40]],
      ['hit', -0.17, [-30, 12, 104, -22, 10, 88]],
      ['hit', -0.05, [-18, 14, 80, -6, 10, 58]],
      ['hit', 0, [-8, 16, 50, 10, 10, 32]],
      ['hit', 0.13, [40, 13, 40, 54, 10, 32]],
      ['down', -0.12, [24, 10, 30, 38, 8, 22]],
      ['down', 0, [4, 8, 30, 27, 7, 22]],
    ),
    /** the hitting leg kicked up a little further than the other, and out (Ishikawa, Bottolo): the same moments */
    split: keys(
      ['off', 0, [-10, 6, 12, -2, 4, 4]],
      ['off', 0.12, [-18, 11, 56, -10, 6, 34]],
      ['hit', -0.17, [-26, 15, 96, -14, 8, 66]],
      ['hit', -0.05, [-19, 16, 74, -2, 8, 44]],
      ['hit', 0, [-11, 16, 48, 8, 8, 26]],
      ['hit', 0.13, [30, 14, 42, 46, 8, 28]],
      ['down', -0.12, [20, 11, 32, 37, 8, 20]],
      ['down', 0, [0, 9, 34, 26, 7, 22]],
    ),
    jumpFloat: keys(
      ['off', 0, [-6, 3, 6, -4, 3, 6]],
      ['off', 0.12, [-10, 4, 28, -8, 4, 18]],
      ['hit', -0.15, [-17, 6, 60, -8, 5, 36]],
      ['hit', 0, [-6, 9, 34, 12, 7, 18]],
      ['hit', 0.13, [8, 8, 24, 23, 6, 16]],
      ['down', 0, [2, 7, 26, 23, 6, 20]],
    ),
    /** off one foot, the other knee driven up */
    oneFoot: keys(
      ['off', -0.05, [40, 5, 92, -4, 3, 6]],
      ['off', 0.05, [62, 6, 92, -12, 3, 10]],
      ['hit', -0.14, [30, 7, 70, -12, 5, 34]],
      ['hit', 0, [-2, 9, 34, 10, 6, 20]],
      ['hit', 0.13, [8, 8, 22, 20, 6, 16]],
      ['down', 0, [8, 7, 20, 18, 6, 18]],
    ),
  },
  /** a foot in the air points its toes this far off square to its shin (degrees), and as it comes down, from `before` s before */
  toes: { point: 38, land: 12, before: 0.16 },

  /** the steps of the run-up (s, and body heights) */
  steps: {
    jump: { first: 1, walk: 0.42, every: 0.28, last: 0.39, long: 0.02, close: [0.1, 0.14] },
    jumpFloat: { first: 0, walk: 0.42, every: 0.2, last: 0.2, long: 0.01, close: [0.09, 0.12] },
  } satisfies Record<'jump' | 'jumpFloat', ServeSteps>,
  /** the run before the plant that the player's own steps are fitted to, at most this long (s), and how fast (m/s) it has to go to be a run */
  own: { from: 0.75, going: 0.8 },
  foot: {
    /** a step takes this long in the air (s): the shortest, a running stride, the long one, a walking one; and it is a walk below, a run above (m/s) */
    swing: [0.11, 0.28, 0.36, 0.38],
    walks: [1.2, 2.6],
    /** a foot never comes down further ahead of its hip than this, nor stays down further behind it (body heights) */
    reach: 0.235,
    /** the body is over a running stride's foot this share of the time it stands, and it comes down this far either side of the line (body heights) */
    over: 0.45,
    track: 0.035,
    /** the plant, about where the body leaves the floor: how far out each side, the hitting foot ahead, the other ahead of it, and further for a `stop` */
    plant: { out: 0.085, hit: -0.025, off: 0.05, stop: 0.05, glide: 0.07 },
    /** the toes turned to the hitting side in the plant (degrees): the hitting foot, the other for a glide and for a stop */
    turned: { hit: 38, off: [22, 66] },
    /** how high a foot swings: a stride, the long step, the closing one */
    lift: { stride: 0.07, long: 0.06, close: 0.035, walk: 0.04 },
    /** toes up as the long step lands on its heel, and on a stride; the heel up as a foot leaves the floor (degrees) */
    heel: { long: 24, stride: 6, walk: 12 },
    leave: 42,
    /** a jump sooner than the steps were planned for: the foot in the air gets to its spot at this pace (m/s, half as fast again at its quickest), and is down when it is there */
    hurry: 12,
    /** heel down to flat (s), and how quickly a heel comes up (degrees a second) */
    flatten: 0.07,
    rise: 700,
    /** off the toes over the last `push` s before the take-off, the heel up to `up` degrees */
    push: 0.09,
    up: 48,
    /** the heel comes up this far at the most (degrees) before the foot has to go */
    most: 62,
    /** a foot held at the end of its leg is down once it is this near the floor (body heights) */
    touch: 0.01,
    /** standing with the ball, a foot this far (body heights) or this much (degrees) off its place steps there */
    settle: 0.035,
    settleTurn: 25,
    /** a one-foot take-off: the long step is down this much sooner (s), and its knee starts up `from` s before the take-off, over `take` s */
    knee1: { early: 0.07, from: 0.1, take: 0.12 },
    /** a leg is never drawn straighter than this (share of its length) */
    straight: 0.992,
  },
  /** where the feet stand with the ball in hand: [ahead, out] of the hitting side's foot and the other's, and their toes turned out (degrees) */
  stance: {
    float: { hit: [-0.13, 0.075], off: [0.07, 0.055], toes: [40, 2] },
    jumpFloat: { hit: [0.03, 0.07], off: [-0.09, 0.07], toes: [18, 8] },
    jump: { hit: [-0.1, 0.075], off: [0.08, 0.07], toes: [18, 4] },
  },
  /**
   * A standing float's step: the front foot goes on `step` (body heights) from `from` s before the hit to `by`
   * s before it, the hips go over it (`shift` ahead of the body's own spot, by the hit), and the back foot comes
   * through `through` s after it. A ball hit early is higher than the arm: up to `stretch` (body heights) of it
   * is met on the toes. Leaning forward, the hips go back under it by up to `hinge` (body heights): a person bends at
   * the hips over their feet, not as a plank from the ankles
   */
  weight: { hinge: 0.12, step: 0.13, from: 0.46, by: 0.2, back: -0.025, shift: 0.125, through: 0.14, stretch: 0.055 },
  /**
   * Walking on after the landing: a foot left `behind` (body heights) steps, in `step` s (a run, a walk), and comes
   * down `ahead` of the body; going faster than `fast` (m/s: to get there, to stay there) is a run, and the gait's; none
   * in the first `wait` s down. Landing at more than `through` m/s the foot behind goes straight through, in `first` s.
   * Slower than `goes` they stand
   */
  walk: { wait: 0.1, behind: 0.07, first: 0.22, step: [0.28, 0.38], ahead: 0.13, fast: [2, 2.5], goes: 0.25, through: 1.4 },
  /**
   * ...the arms hang loose: they swing with the legs, opposite to them (`swing` degrees for a stride a body height long,
   * `most` at the most, the elbow giving `gives` of it as the arm comes ahead), and bend `bend` degrees more at a run
   * (from `slow` to `quick` m/s). From `from` s after the landing, or `after` s after a standing float, over `over` s
   */
  loose: { swing: 50, most: 24, gives: 0.35, bend: 44, slow: 1.4, quick: 3.4, from: 0.12, after: 0.5, over: 0.35, rate: 9 },

  /**
   * how a serve comes in over what the body was doing, and goes (s): into the stance, out of it, out of it into another
   * action, and once it is done into the game's own stance or run
   */
  ease: { in: 0.3, out: 0.3, cut: 0.12, change: 0.16, done: 0.22 },
  /** a standing float keeps the body this long after the hit (s); off a jump the landing is the game's own */
  keep: 0.4,
  /** a toss nobody hits: the body lets it go this long after it should have been hit (s) */
  missed: 0.35,
  /** the hand goes onto the ball over this share of the swing, and comes off it in this long (s); a float's palm goes on facing the target for `firm` s, and lets go over `ease` s */
  onBall: { from: 0.3, off: 0.08, firm: 0.2, ease: 0.25 },
  /** the hands open wide from `from` s before the hit, over `over` s; and stay so this long (s) after a float, and after a topspin serve, easing over `ease` s */
  openHand: { from: 0.45, over: 0.2, float: 0.32, jump: 0.14, ease: 0.3 },
  /** a topspin serve's palm comes this far over the top of the ball; a float's is square behind it */
  over: { jump: 0.3, jumpFloat: 0, float: 0 },

  /** how many of each: the arm's draw, by serve; the toss; a jump float off one foot, by toss */
  share: {
    draw: {
      jump: { circular: 0.4, snap: 0.28, bowLow: 0.21, bowHigh: 0.07, straight: 0.04 },
      jumpFloat: { circular: 0, snap: 0.4, bowLow: 0.38, bowHigh: 0.22, straight: 0 },
      float: { circular: 0, snap: 0.3, bowLow: 0.45, bowHigh: 0.25, straight: 0 },
    },
    toss: {
      jump: { hit: 0.75, both: 0.17, off: 0.08 },
      jumpFloat: { hit: 0.25, both: 0.5, off: 0.25 },
      float: { hit: 0, both: 0, off: 1 },
    },
    oneFoot: { hit: 0.8, both: 0, off: 0.5 },
  },
  /** the player's own serve: the book's */
  yours: { draw: 'bowLow', toss: { jump: 'hit', jumpFloat: 'both', float: 'off' }, stop: 0.6, open: 0.7 },
  /**
   * No two serves are the same, and no two servers: how far each thing goes either way, a server's own habit
   * taking `habit` of it and each serve the rest (degrees, body heights, s)
   */
  vary: {
    habit: 0.65,
    turn: 0.18,
    arch: 0.2,
    lift: 9,
    fore: 8,
    bend: 12,
    early: 0.022,
    sink: 0.22,
    legs: 0.28,
    width: 0.02,
    toes: 9,
    stride: 0.02,
    land: 0.035,
    hold: 0.02,
  },
};
