// How a spike is drawn: the run-up, the plant, the arms, the trunk, the legs and the landing, and how hitters differ. Owner: the display.
import type { Hand, PositionId } from './body';

/**
 * A moment of a spike, as the simulation has it (or will): the run starts (`go`), the last two steps begin
 * (`plant`: the jump's load), the feet leave the floor (`off`), the hand meets the ball (`hit`), the feet
 * come down (`down`)
 */
export type HitMoment = 'go' | 'plant' | 'off' | 'hit' | 'down';

/** a pose at a moment (s after it, - before) */
export type HitKey = readonly [HitMoment, number, readonly number[]];

/** one way of hitting: a hitter's own technique, off film of them */
export interface HitStyle {
  /** what it is saved as, what it is called, whose film it was drawn from, and what to look for */
  id: string;
  name: string;
  after: string;
  look: string;
  feet: {
    /** the steps of the run-up, the last two included, and how long (s) from the third-last to the long one */
    steps: number;
    last: number;
    /** the closing foot comes down this long (s) after the long step */
    close: number;
    /** the toes turned to the hitting side as they are planted: the hitting foot's, the other's; and the hips between them (degrees) */
    toes: readonly number[];
    open: number;
    /** how far apart the two are planted, and how far the closing one is ahead of the other (m, for a man of 2 m) */
    apart: number;
    lead: number;
    /** 0 the plant glides on under the jump, 1 it stops the run */
    stop: number;
    /** the hitting side's foot comes down this long (s) after the other one lands (0: both at once) */
    second: number;
  };
  /** the arm is drawn long and slung over, its elbow hardly bent */
  longArm: boolean;
  /** the poses: the trunk's, the hitting arm's (the strike itself is everyone's: `HIT_FORM.strike`), the other arm's, the legs' off the floor */
  trunk: readonly HitKey[];
  hit: readonly HitKey[];
  off: readonly HitKey[];
  legs: readonly HitKey[];
}

/** the positions there are ways of hitting for */
export type HitRole = 'OH' | 'MB' | 'OPP';

/** whose ways of hitting a position has: a setter who attacks and a libero in the spike drill hit as an outside does */
export const hitRole = (pos: PositionId): HitRole => (pos === 'MB' || pos === 'OPP' ? pos : 'OH');

/**
 * How your athlete hits until you pick for yourself, by position and hitting hand (MatusGib, 2026-12-24). The poses
 * are kept by the hitting side, so either hand can have any of them: a left-handed middle is a right-hander's mirror.
 */
export const HIT_DEFAULTS: Record<HitRole, Record<Hand, string>> = {
  OH: { right: 'bow', left: 'skater' },
  MB: { right: 'glide', left: 'glide' },
  OPP: { right: 'hop', left: 'windmill' },
};

/**
 * What every spike has in common; the techniques are in `HIT_STYLES`. Drawn only (docs/adr/0008): the simulation says
 * when the run starts, the feet plant and leave the floor and the ball is hit, and where the body is; nothing here is read back.
 *
 * Angles, lengths and the rows are as in `SERVE_FORM`: trunk [hips turned, shoulders on them, arch, side bend,
 * hips sunk]; arm [lifted, in front of the side, turned out, elbow bent, wrist]; legs [hip, out, knee] of the
 * hitting side's leg, then the other's. A left-hander is the mirror of it.
 */
export const HIT_FORM = {
  /** close to the net there is no room to follow through: the elbow bends and the hand comes back over the shoulder's own side (the arm 0.05, 0.12 and 0.25 s after the hit) */
  short: [
    [122, 32, 97, 34, 26],
    [92, 50, 90, 70, 28],
    [58, 60, 78, 80, 12],
  ],
  /** the strike itself (s before the ball): the arm is on time by then */
  whip: 0.045,
  /**
   * Still, then fast (MatusGib, 2026-12-25: "very sloshy, where the hands move a lot, but don't feel that power"). The hands were
   * never at rest, and already slowing when they came to the ball. From here to `yours` is what every technique has in common.
   *
   * On the run the hands are quiet: this `share` of the way to hanging beside the body (`arm`). They wait there until `back` s
   * before they are up behind (`behind` degrees), or `out` s before the first pose on the way, and then go at once.
   */
  quiet: { share: 0.6, back: 0.2, behind: -55, out: 0.15, arm: [5, 85, 90, 45, 0] },
  /**
   * The arm is drawn `sooner` (s) than its keys have it, no sooner than `first` from the ball, and waits there loaded until `until`,
   * the elbow going `more` degrees further back and closing by as much
   */
  draw: { sooner: 0.06, first: -0.36, more: 5, until: -0.13 },
  /** the other arm stays up longer, then comes down at once: its keys in the air come this share of their time before the ball */
  hold: 0.9,
  /**
   * The strike: the elbow comes ahead with the forearm laid back, then the forearm goes through the ball. It is still going 0.02 s
   * past it, so the hand is at its quickest on the ball (top men: 16 m/s, Serrien and others), not slowing onto it
   */
  strike: [
    ['hit', -0.055, [120, -12, 164, 102, -32]],
    ['hit', -0.02, [137, 6, 140, 72, -20]],
    ['hit', 0, [135, 18, 110, 33, 0]],
    ['hit', 0.02, [122, 25, 90, 14, 20]],
  ] as readonly HitKey[],
  /**
   * The body hits from the floor up: ahead of its keys by this long (s) the hips come round, then the shoulders on them, and the legs
   * down. The fold is not ahead: that takes the shoulder away from the ball. It comes in over `over` s from `from` s before the
   * ball, and is gone `off` s after. Yours comes in from when you swing, over `yours` s: until then you wait loaded
   */
  chain: { trunk: [0.055, 0.03, 0, 0.03, 0], legs: 0.05, from: 0.2, over: 0.1, off: 0.16, yours: 0.05 },
  /** the bow is kept until the arm goes: its keys in the last `from` s before the ball are this much deeper... */
  bow: { deeper: 1.5, from: -0.1 },
  /** ...and past the ball the trunk snaps down this much further, the arm with it: lower by this (degrees) 0.05, 0.12 and 0.25 s after */
  snap: 1.3,
  lower: [20, 6, 0],
  /** yours begins with your press, an AI hitter's before it: from the running arm (`arm`), your arms are right back this long (s) into the plant */
  yours: { arm: [25, 88, 90, 60, 0], from: 0.01, back: 0.12, share: 0.8 },
  /**
   * A middle's quick by where it is set from: the setter this far (m) along the net to the hitting side of where it is
   * hit (`aside`; less than 0: behind the other shoulder, a right-hander's back quick and a left-hander's front one).
   * On top of the technique, which is a quick in front of the setter: how much further the feet and hips are turned to
   * the hitting side on the floor, and in the air as the arm is drawn, gone again at the ball (degrees). In the air
   * also the arch (a share of the technique's), how far each leg goes out to its side (degrees more) and how much of
   * the way the other arm goes out to `side` instead of ahead. From film of men hitting every set
   * (by eye): a shoot is 15 to 30 more open than a quick and arched more; a ball from behind the other
   * shoulder is hit square to the net and over the head, the other arm out to the setter and the legs apart; a push is
   * no more open than a quick.
   */
  quick: {
    aside: [-0.85, 0.85, 1.55, 2.4],
    floor: [-42, 0, -6, 24],
    air: [-42, 0, -6, 22],
    hit: [-8, 0, -2, 6],
    arch: [0.65, 1, 1, 1.3],
    apart: [14, 0, 0, 0],
    out: [0.75, 0, 0, 0],
    side: 18,
  },
  /**
   * A pin hitter not set, who has seen it by the time they would leave the floor: they stand up out of the plant (30 runs
   * of professional men on film). The arms come down as fast as for a jump, then up in front only as
   * far as the chest, never drawn, and sink. Over `over` s from when they see it; `until` s after the plant they walk
   * on. Down to `slow` m/s, the foot left behind is drawn in under them, in `draw` s.
   */
  stay: {
    over: 0.12,
    until: 0.62,
    slow: 0.9,
    draw: 0.24,
    trunk: [
      ['plant', 0, [-35, 0, -20, 0, 0.08]],
      ['plant', 0.13, [-32, 0, -15, 0, 0.115]],
      ['plant', 0.18, [-28, 0, -12, 0, 0.125]],
      ['plant', 0.3, [-20, 0, -8, 0, 0.1]],
      ['plant', 0.42, [-12, 0, -4, 0, 0.065]],
      ['plant', 0.62, [-4, 0, -3, 0, 0.035]],
    ],
    hit: [
      ['plant', 0, [-88, 90, 90, 6, 0]],
      ['plant', 0.12, [-30, 90, 90, 12, 0]],
      ['plant', 0.18, [8, 80, 90, 18, 0]],
      ['plant', 0.3, [56, 74, 88, 62, 0]],
      ['plant', 0.42, [62, 72, 86, 95, 0]],
      ['plant', 0.62, [48, 70, 86, 100, 0]],
      ['plant', 0.9, [22, 74, 88, 60, 0]],
    ],
    off: [
      ['plant', 0, [-90, 90, 90, 6, 0]],
      ['plant', 0.12, [-26, 90, 90, 12, 0]],
      ['plant', 0.18, [12, 80, 90, 18, 0]],
      ['plant', 0.3, [76, 76, 88, 38, 0]],
      ['plant', 0.42, [100, 74, 86, 62, 0]],
      ['plant', 0.62, [74, 70, 86, 86, 0]],
      ['plant', 0.9, [24, 74, 88, 60, 0]],
    ],
  } as { over: number; until: number; slow: number; draw: number } & Record<'trunk' | 'hit' | 'off', readonly HitKey[]>,
  /**
   * From behind the 3 m line, on top of the technique (degrees and shares of the height, added to it; the pipes and Ds of
   * nine men against their own front-row hits): the jump goes forward, so the feet are planted less far `ahead` and the
   * body rolls over them, the hitting side's leg left behind; both shins fold back, then the legs snap down for the hit;
   * the trunk arches less and folds more; and the feet come down ahead of the hips, for the brake the plant did not make.
   * None of it for a jump that goes forward at `speed[0]` m/s, all of it at `speed[1]`.
   */
  deep: {
    speed: [1.5, 2.6],
    ahead: -0.1,
    trunk: [
      ['plant', 0.1, [0, 0, 0, 0, 0]],
      ['off', 0, [0, 0, -3, 0, 0]],
      ['hit', -0.15, [0, 0, -5, 0, 0]],
      ['hit', 0, [0, 0, -9, 0, 0]],
      ['hit', 0.13, [0, 0, -13, 0, 0]],
      ['down', -0.08, [0, 0, -5, 0, 0]],
      ['down', 0.02, [0, 0, -7, 0, 0.02]],
      ['down', 0.25, [0, 0, -13, 0, 0.06]],
      ['down', 0.6, [0, 0, 0, 0, 0]],
    ],
    legs: [
      ['off', 0, [-16, 0, 14, 0, 0, 0]],
      ['hit', -0.28, [-10, 0, 8, -14, 0, 46]],
      ['hit', -0.1, [0, 0, -14, -2, 0, -6]],
      ['hit', 0.1, [6, 0, 0, 6, 0, 0]],
      ['down', -0.14, [30, 0, 8, 26, 0, 6]],
      ['down', 0, [16, 0, 4, 14, 0, 4]],
    ],
  } as { speed: [number, number]; ahead: number } & Record<'trunk' | 'legs', readonly HitKey[]>,
  /**
   * Up in the air and not set: no swing. From when they see it (yours: `yours` s after the take-off with the arm not
   * wound up), over `over` s, the drawn arm is let go: it folds down in front, bent, as much as `habit` s sooner or
   * later from play to play, and a thigh comes up ahead before they land (14 decoys of professional middles on
   * film). The moments are the jump's: `hit` is its top.
   */
  unset: {
    yours: 0.24,
    over: 0.2,
    habit: 0.06,
    trunk: [
      ['off', 0, [-22, -8, 2, 0, -0.02]],
      ['hit', -0.1, [-14, -18, 6, 0, 0]],
      ['hit', 0.05, [-6, -8, -2, 0, 0]],
      ['down', 0, [-4, 0, -12, 0, 0.03]],
      ['down', 0.15, [-6, 0, -26, 0, 0.075]],
      ['down', 0.45, [0, 0, -16, 0, 0.05]],
      ['down', 0.75, [0, 0, -7, 0, 0.03]],
    ],
    hit: [
      ['off', 0, [130, 75, 90, 60, -4]],
      ['hit', -0.1, [112, 10, 95, 95, -4]],
      ['hit', 0.05, [95, 45, 90, 85, 0]],
      ['down', -0.12, [55, 65, 80, 80, 0]],
      ['down', 0, [35, 70, 75, 70, 0]],
      ['down', 0.15, [32, 62, 75, 65, 0]],
      ['down', 0.6, [8, 74, 88, 30, 0]],
    ],
    off: [
      ['off', 0, [140, 80, 90, 35, 0]],
      ['hit', -0.1, [105, 78, 90, 45, 0]],
      ['hit', 0.05, [80, 72, 90, 60, 0]],
      ['down', -0.12, [50, 68, 85, 70, 0]],
      ['down', 0, [38, 66, 80, 70, 0]],
      ['down', 0.15, [34, 60, 75, 65, 0]],
      ['down', 0.6, [8, 74, 88, 30, 0]],
    ],
    legs: [
      ['off', 0, [0, 6, 5, 0, 5, 5]],
      ['hit', -0.1, [-10, 8, 45, -6, 8, 38]],
      ['hit', 0.1, [22, 8, 48, -8, 8, 40]],
      ['down', -0.14, [58, 8, 74, -8, 8, 42]],
      ['down', 0, [30, 9, 36, 12, 8, 24]],
    ],
  } as { yours: number; over: number; habit: number } & Record<'trunk' | 'hit' | 'off' | 'legs', readonly HitKey[]>,
  /**
   * The soft hits: a tip, a roll shot and a push at the net (a joust). Off film (offspeed study, 2026-12-25: men's Nations League
   * and club matches; angles by eye, 15 or so either way). Drawn like any hit, so a blocker sees a spike, until `from` s before the ball.
   *
   * A tip has no whip: the elbow opens and the hand goes up, the wrist still, the ball off the finger pads; then the arm stays up there
   * and the trunk tall, where a spike has its hand at the hip 0.13 s on. `up`: the hand up there early and waiting; `front`: a ball
   * close to the net, pushed from in front of the face with the elbow bent, the hand staying over the tape until it is drawn back. A hitter is somewhere between the three, by how
   * long the hand has (`early`, s) and how much room (`room`), and a little by habit (`habit`).
   *
   * A roll: the same wind-up, one even lift that is slowing already at the ball, the hand up its back and over the top (the wrist
   * after it), the arm left up; some fold it (`fold`). Neither has the hips and shoulders thrown ahead of the arm: only `chain` of it. Asked for at any
   * moment of a wind-up, the arm goes on from where it is and is into the new hit within `over` s.
   */
  soft: {
    from: -0.2,
    over: 0.14,
    chain: 0.35,
    early: [0.14, 0.26],
    room: [0.3, 0.6],
    habit: 0.3,
    tip: {
      trunk: [
        ['hit', -0.1, [14, 10, 10, 6, 0]],
        ['hit', 0, [5, 2, 4, 8, 0]],
        ['hit', 0.12, [3, 0, 0, 6, 0]],
        ['hit', 0.25, [2, 0, -3, 3, 0]],
      ],
      hit: [
        ['hit', -0.1, [145, 15, 85, 45, -20]],
        ['hit', -0.05, [160, 20, 75, 20, -20]],
        ['hit', 0, [168, 22, 70, 10, -15]],
        ['hit', 0.05, [168, 28, 70, 5, 10]],
        ['hit', 0.12, [165, 32, 65, 10, 15]],
        ['hit', 0.25, [130, 40, 50, 50, 10]],
      ],
      up: [
        ['hit', -0.1, [168, 20, 70, 5, -20]],
        ['hit', -0.05, [170, 21, 70, 4, -20]],
        ['hit', 0, [172, 22, 70, 3, -15]],
        ['hit', 0.05, [171, 25, 68, 4, 0]],
        ['hit', 0.12, [168, 28, 65, 5, 10]],
        ['hit', 0.25, [150, 40, 60, 15, 10]],
      ],
      front: [
        ['hit', -0.1, [115, 55, 60, 90, -30]],
        ['hit', -0.05, [120, 60, 60, 75, -30]],
        ['hit', 0, [125, 65, 55, 50, -25]],
        ['hit', 0.05, [146, 74, 50, 16, 0]],
        ['hit', 0.12, [142, 78, 45, 14, 10]],
        ['hit', 0.25, [112, 62, 40, 60, 5]],
      ],
    },
    roll: {
      trunk: [
        ['hit', -0.1, [12, 10, 10, 8, 0]],
        ['hit', 0, [0, 0, -2, 10, 0]],
        ['hit', 0.12, [-5, -4, -5, 8, 0]],
        ['hit', 0.25, [-5, -4, -8, 4, 0]],
      ],
      hit: [
        ['hit', -0.1, [125, 15, 125, 95, -25]],
        ['hit', -0.05, [145, 30, 110, 55, -30]],
        ['hit', 0, [165, 40, 90, 20, -25]],
        ['hit', 0.05, [168, 45, 85, 10, 20]],
        ['hit', 0.12, [160, 55, 80, 15, 60]],
        ['hit', 0.25, [115, 65, 60, 35, 45]],
      ],
      fold: [
        ['hit', -0.1, [125, 15, 125, 95, -25]],
        ['hit', -0.05, [145, 30, 110, 55, -30]],
        ['hit', 0, [165, 40, 90, 20, -25]],
        ['hit', 0.05, [156, 48, 80, 25, 25]],
        ['hit', 0.12, [125, 60, 65, 60, 50]],
        ['hit', 0.25, [72, 60, 45, 80, 30]],
      ],
    },
    /** ...and close to the net the hand comes back to its own shoulder before it goes down: there is no room for it in front */
    away: ['hit', 0.34, [62, 28, 45, 105, 0]],
    /** the other arm: down by the ribs, or out to the side for balance (`out`) */
    off: [
      ['hit', -0.1, [52, 65, 80, 50, 0]],
      ['hit', 0, [22, 60, 75, 62, 0]],
      ['hit', 0.12, [26, 45, 65, 55, 0]],
      ['hit', 0.25, [32, 40, 65, 45, 0]],
    ],
    out: [
      ['hit', -0.1, [72, 32, 75, 35, 0]],
      ['hit', 0, [56, 16, 65, 28, 0]],
      ['hit', 0.12, [48, 10, 62, 28, 0]],
      ['hit', 0.25, [40, 25, 65, 35, 0]],
    ],
    /**
     * A tip with the other hand, for a ball on its side: it leads the jump and is up there already, so it only opens the rest of the way;
     * the hitting arm stops being drawn back and folds in front of the ribs. The chest squares to the net and that shoulder lifts,
     * instead of the whole body leaning across (USA Volleyball, "Teach off-hand hitting"; the angles are ours, by the tip's own)
     */
    other: {
      trunk: [
        ['hit', -0.1, [6, 2, 8, -6, 0]],
        ['hit', 0, [-2, -4, 3, -10, 0]],
        ['hit', 0.12, [-3, -4, 0, -8, 0]],
        ['hit', 0.25, [0, -2, -3, -3, 0]],
      ],
      hit: [
        ['hit', -0.1, [88, 48, 75, 105, 0]],
        ['hit', 0, [52, 42, 65, 95, 0]],
        ['hit', 0.12, [40, 36, 60, 78, 0]],
        ['hit', 0.25, [36, 38, 62, 60, 0]],
      ],
      off: [
        ['hit', -0.1, [152, 20, 72, 28, -20]],
        ['hit', -0.05, [162, 21, 70, 14, -20]],
        ['hit', 0, [168, 22, 70, 6, -15]],
        ['hit', 0.05, [168, 27, 68, 5, 8]],
        ['hit', 0.12, [164, 32, 65, 10, 12]],
        ['hit', 0.25, [130, 40, 52, 48, 10]],
      ],
    },
    /** they sink under it, one knee more bent than the other: no snap */
    legs: [
      ['hit', -0.1, [-12, 7, 55, -2, 7, 42]],
      ['hit', 0, [-3, 7, 32, 6, 7, 18]],
      ['hit', 0.12, [2, 7, 26, 9, 7, 16]],
      ['hit', 0.25, [10, 7, 26, 13, 7, 20]],
    ],
    /**
     * A push at the net: the hands are put on the ball by the view (`CHARACTER.joust`), the body is here. Upright, no swing: both arms up, or
     * the drawn one with the other hand at the belly, the pushing shoulder coming through as they push, and the trunk
     * leaning back out of it. Seconds from when the ball is on the hands
     */
    push: {
      trunk: [
        ['hit', -0.08, [10, 8, 5, 5, 0]],
        ['hit', 0.05, [5, 5, 0, 6, 0]],
        ['hit', 0.25, [-12, -22, 0, 6, 0]],
        ['hit', 0.45, [-14, -24, 6, 4, 0]],
      ],
      square: [
        ['hit', -0.08, [0, 0, 3, 0, 0]],
        ['hit', 0.05, [0, 0, 0, 0, 0]],
        ['hit', 0.25, [0, 0, -6, 0, 0]],
        ['hit', 0.45, [0, 4, -10, 0, 0]],
      ],
      /** swept out along the net: turned and bent the way it goes (given for the hitting side) */
      sweep: [
        ['hit', -0.08, [4, 4, 5, 0, 0]],
        ['hit', 0.05, [2, 2, 0, 0, 0]],
        ['hit', 0.25, [-20, -16, -2, -8, 0]],
        ['hit', 0.45, [-26, -22, -4, -14, 0]],
      ],
      hit: [
        ['hit', -0.08, [165, 80, 40, 15, -20]],
        ['hit', 0.05, [152, 88, 25, 15, -20]],
        ['hit', 0.25, [130, 90, 20, 20, 0]],
        ['hit', 0.45, [105, 35, 40, 80, 10]],
      ],
      off: [
        ['hit', -0.08, [42, 50, 20, 85, 0]],
        ['hit', 0.05, [30, 40, 15, 85, 0]],
        ['hit', 0.25, [35, -20, 20, 35, 0]],
        ['hit', 0.45, [36, -10, 30, 35, 0]],
      ],
      legs: [
        ['hit', -0.08, [-14, 7, 38, 8, 7, 22]],
        ['hit', 0.05, [-12, 7, 36, 10, 7, 20]],
        ['hit', 0.25, [-4, 7, 30, 12, 7, 24]],
        ['hit', 0.45, [6, 7, 30, 18, 7, 34]],
      ],
    },
  } as {
    from: number;
    over: number;
    chain: number;
    early: [number, number];
    room: [number, number];
    habit: number;
    tip: Record<'trunk' | 'hit' | 'up' | 'front', readonly HitKey[]>;
    roll: Record<'trunk' | 'hit' | 'fold', readonly HitKey[]>;
    other: Record<'trunk' | 'hit' | 'off', readonly HitKey[]>;
    away: HitKey;
    off: readonly HitKey[];
    out: readonly HitKey[];
    legs: readonly HitKey[];
    push: Record<'trunk' | 'square' | 'sweep' | 'hit' | 'off' | 'legs', readonly HitKey[]>;
  },
  /** a foot in the air points its toes this far off square to its shin (degrees), and as it comes down, from `before` s before */
  toes: { point: 38, land: 12, before: 0.16 },

  /**
   * The run-up in time (s): the long step comes down this long after the plant begins, an early step to the next. Come into it on the
   * move (faster than `moves`, m/s), or with both feet off the floor for longer than `hangs` in the usual steps, they take the number
   * (up to `most`) that leaves them off it the least: none quicker than `quick` or longer than `slow`, each down ahead of the hips by
   * where those are `over` later
   */
  steps: { long: -0.045, every: 0.3, most: 6, quick: 0.24, slow: 0.5, over: 0.05, moves: 1, hangs: 0.12 },
  /** the most any joint turns (degrees a second; the hips up: body heights a second) however late the jump: as `SERVE_FORM.most` */
  most: { swing: 3000, trunk: 560, arm: 1350, rise: 1, leg: 1000 },
  foot: {
    /** a step takes this long in the air (s): the shortest, a running stride, the long one, a walking one; and it is a walk below, a run above (m/s) */
    swing: [0.1, 0.24, 0.3, 0.34],
    walks: [1.2, 2.6],
    reach: 0.25,
    /** ...but the long step, which lands on its heel with the body still behind it */
    reachLong: 0.32,
    over: 0.45,
    track: 0.035,
    /** the middle of the plant, ahead of where the body leaves the floor; further ahead for one that stops the run, behind for one that glides on */
    plant: { ahead: 0.005, stop: 0.025, glide: 0.07 },
    lift: { stride: 0.065, long: 0.055, close: 0.035, walk: 0.04 },
    hurry: 12,
    heel: { long: 22, stride: 6, walk: 12 },
    leave: 42,
    flatten: 0.06,
    rise: 760,
    push: 0.09,
    up: 50,
    most: 62,
    touch: 0.01,
    straight: 0.992,
  },
  /** walking on after the landing (`second`: how high a foot that comes down second is brought through), and the arms loose with it: as `SERVE_FORM.walk` and `.loose` */
  walk: { wait: 0.12, second: 0.02, behind: 0.07, first: 0.2, step: [0.28, 0.38], ahead: 0.12, fast: [1.8, 2.3], through: 1.6 },
  loose: { swing: 24, most: 12, gives: 0.35, from: 0.12, over: 0.3, rate: 9 },
  /** how it comes in over what the body was doing, and goes (s): into the run, out of it, out into another action, once it is landed */
  ease: { in: 0.18, yours: 0.03, out: 0.25, cut: 0.1, done: 0.24 },
  /** the hand goes onto the ball over this share of the swing, and comes off it in this long (s); not onto one `beyond` m further than any they can hit. The elbow turns as fast as the arm likes until `whips` after it (s) */
  onBall: { from: 0.3, off: 0.16, beyond: 0.12, whips: 0.03 },
  openHand: { from: 0.4, over: 0.2, after: 0.14, ease: 0.25 },
  /** how far the hand is from the net at the hit (m) for the short follow-through, and for a full one */
  room: [0.35, 0.95],
  /** ...and the trunk folds only this much of its fold with no room */
  roomFold: 0.55,
  /** the palm comes this far over the top of the ball */
  over: 0.3,
  /** the hips stay back of the feet by up to this for a trunk leaning ahead on the floor (body heights) */
  hinge: 0.1,
  /** a hit early or late off the arm's height is reached for by up to this (body heights) */
  stretch: 0.05,
  /** from the hit to the feet down (s), until the simulation knows; and at least */
  guess: { fall: 0.4, lands: 0.26 },
  /** no two hits are the same, and no two hitters: how far each thing goes either way (degrees, body heights, s, shares), a hitter's own habit taking `habit` of it */
  vary: {
    habit: 0.6,
    turn: 0.1,
    arch: 0.12,
    lift: 5,
    bend: 7,
    early: 0.012,
    sink: 0.1,
    kick: 0.12,
    width: 0.01,
    toes: 5,
    stride: 0.012,
  },
  /** the hips are turned along the run once it goes further than this (degrees) off the way the technique has them */
  along: 25,
  /** waiting for the run with the right foot less than this (body heights) to the right of the left one, a foot steps out of it, in `time` s */
  uncross: { apart: 0.04, time: 0.18 },
};
