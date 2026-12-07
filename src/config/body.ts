// An athlete's body: the positions, the custom body, how it moves, jumps, dives and turns. Owner: the simulation.
//
// What each section controls:
//
// `POSITIONS`: Per-position height, jump, speeds, power, ball control
//
// `BODY`: Slider ranges for the custom height, vert and spike power (Athlete)
//
// `PLAYER`: Acceleration/deceleration, plant carry, jump weighting (approach vs load), apex hang,
// the set jump (`setJump`: how high the hop is, when the body goes up for it), landing recovery, a
// dive and how long getting up from it takes (`diveTime`, `diveGetUp`, or a long slide to a stop
// and the get-up), air turning, where team-mates at the net meet shoulder to shoulder (`shoulder`),
// the dive (`diveSpeed`, `divePush`, `diveAir`, `diveLand`, `diveDecel`, `diveHands`, `diveArm`, `diveDown`, `diveTime`), the walk back between
// reps (`walkBack`: how long the jog may take before the player is put on the spot, how near counts
// as back, when the game lets go of a player who walks themselves)
//
// `NET_STEPS`: A blocker's feet along the net (src/game/netSteps.ts): the slide, the cross-step and
// the run, how fast each goes, how long its steps are, and the arms of the block jump (traditional,
// chicken wing, swing: how much the jump drifts and how high it goes); `vary`, how much one blocker
// differs from another (the individual version, `?blockv=3`)

export type PositionId = 'OH' | 'OPP' | 'MB' | 'S' | 'L';

export interface PositionStats {
  id: PositionId;
  name: string;
  short: string;
  blurb: string;
  height: number;
  /** jump (approach) height above standing reach */
  jump: number;
  /** standing jump as a fraction of approach jump */
  standingJumpFrac: number;
  /** top approach / sprint speed */
  approachSpeed: number;
  shuffleSpeed: number;
  accel: number;
  /** power multiplier for spikes */
  power: number;
  /** passing/defence skill (reduces pass error) */
  ballControl: number;
}

export const POSITIONS: Record<PositionId, PositionStats> = {
  OH: {
    id: 'OH',
    name: 'Outside Hitter',
    short: 'OH',
    blurb: 'Left-side attacker. High balls, big swings, passes serve too.',
    height: 1.95,
    jump: 0.86,
    standingJumpFrac: 0.66,
    approachSpeed: 5.3,
    shuffleSpeed: 3.3,
    accel: 15,
    power: 1.0,
    ballControl: 0.75,
  },
  OPP: {
    id: 'OPP',
    name: 'Opposite',
    short: 'OPP',
    blurb: 'Right-side weapon. Biggest jump and power, blocks the outside.',
    height: 1.99,
    jump: 0.9,
    standingJumpFrac: 0.66,
    approachSpeed: 5.2,
    shuffleSpeed: 3.2,
    accel: 14.5,
    power: 1.08,
    ballControl: 0.6,
  },
  MB: {
    id: 'MB',
    name: 'Middle Blocker',
    short: 'MB',
    blurb: 'Tallest. Quick tempo attacks and reading blocks along the net.',
    height: 2.04,
    jump: 0.82,
    standingJumpFrac: 0.72,
    approachSpeed: 4.8,
    shuffleSpeed: 3.6,
    accel: 16,
    power: 0.95,
    ballControl: 0.5,
  },
  S: {
    id: 'S',
    name: 'Setter',
    short: 'S',
    blurb: 'Runs the offence. Sets every second ball, dumps when it is open.',
    height: 1.9,
    jump: 0.74,
    standingJumpFrac: 0.7,
    approachSpeed: 5.0,
    shuffleSpeed: 3.6,
    accel: 17,
    power: 0.82,
    ballControl: 0.95,
  },
  L: {
    id: 'L',
    name: 'Libero',
    short: 'L',
    blurb: 'Back-row defender. Fastest feet, cleanest passing, different jersey.',
    height: 1.82,
    jump: 0.66,
    standingJumpFrac: 0.7,
    approachSpeed: 5.6,
    shuffleSpeed: 4.0,
    accel: 19,
    power: 0.75,
    ballControl: 1.0,
  },
};

/** a position id from outside the type system (URL, storage): own keys of POSITIONS only */
export const isPositionId = (v: unknown): v is PositionId => typeof v === 'string' && Object.hasOwn(POSITIONS, v);

/** the user's own body, customisable per position in the settings: height, vertical (approach) jump and spike power */
export interface BodyOverride {
  height: number;
  jump: number;
  power: number;
}

/** slider ranges for the custom body (values outside are clamped, also when loaded from storage) */
export const BODY = {
  height: { min: 1.6, max: 2.2, step: 0.01 },
  /** approach jump above standing reach (the position's standing jump keeps its fraction of it) */
  jump: { min: 0.4, max: 1.1, step: 0.01 },
  /** spike power multiplier: 1 = a Perfect full-power spike leaves the hand at CONTACT.spikePerfect */
  power: { min: 0.6, max: 1.3, step: 0.01 },
};

/** the hand you spike, tip and serve with; passing, setting and blocking use both hands */
export type Hand = 'right' | 'left';

export const PLAYER = {
  /** ground movement */
  decel: 20,
  backpedalScale: 0.72,
  sideScale: 0.92,
  airControl: 0.6,
  /** fraction of horizontal approach speed kept through the plant */
  plantCarry: 0.38,
  /** two players meet at this distance (m, centre to centre) when their shoulders touch: team-mates at the net (a closing middle drifting into its pin blocker) stop there */
  shoulder: 0.5,
  /** a player's centre stops this far (m) short of the middle of the boards round the free zone: half the 0.25 m board and a bit more than half a body's width, so a player who runs at them meets them and does not go through */
  boardRoom: 0.4,
  /**
   * Over the boards (`Athlete` state `hurdle`): a player running at the boards while the live ball is
   * past them, or will come down past them, on their half (`Athlete.openBoard`) hurdles them by
   * themselves, as a player chasing a shanked ball into the stands does. They take off within
   * `takeoff` m of where the boards would stop them, running at them at `minSpeed` m/s or more and
   * still pushing that way (`push` of a full move): a walk, a drift, or letting go stops at the boards.
   * Coming back to the court is always open, from `back` m/s (a walk back between points).
   * The hips go up `rise` m (the 0.9 m boards are cleared with the knees up, not by jumping 0.9 m: a
   * running hurdle lifts the hips 0.3-0.5 m: a volleyball player, no hurdler, takes the higher end), and the run keeps `carry` of its speed through it: at
   * least enough to land clear of the boards, and no more than lands `land` m past that, in the
   * 1.6 m between the boards and the stands (a player takes the hurdle short, as on a court with the
   * first row behind it, rather than flying into the seats from a full sprint). In the air
   * the feet stay `footClear` m over the boards' top (the animation; tests/character.test.ts).
   * The arms stay free through it: a pass held or pressed in the hurdle plays the ball in the air
   * over the boards, as a player chasing a shank into the stands often plays it mid-leap rather than
   * waiting to land (the owner's call on #174). Only a jump (`air`, `load`) refuses a pass.
   */
  hurdle: { takeoff: 0.6, minSpeed: 2.5, push: 0.5, back: 0.5, rise: 0.5, carry: 0.8, land: 0.4, footClear: 0.06 },
  /** jump load (Space hold) */
  loadMin: 0.09,
  loadMax: 0.3,
  /** jump height weighting: how much comes from approach speed vs load */
  jumpFromApproach: 0.55,
  jumpFromLoad: 0.45,
  /** gravity multiplier near the apex: a little hang time */
  apexGravityScale: 0.82,
  apexBand: 1.1,
  /** the plant brakes the run at this rate (m/s²) down to the carried speed */
  plantBrake: 24,
  /**
   * The set jump (`src/game/setJump.ts`): a controlled hop, `height` of the standing jump, off the
   * shortest plant, timed so the top of the jump falls in the middle of the touch (real setters
   * meet the ball at the top, with a hop well under their block jump). The body goes up only if
   * the hop carries the hands to within `near` m of the ball while drifting no faster than
   * `maxDrift` m/s (a setter flying through the ball stays down and sets off the floor), and no
   * later than `late` s after the moment to plant.
   */
  setJump: { height: 0.7, near: 0.35, maxDrift: 1.5, late: 0.05 },
  landRecover: 0.2,
  /**
   * A dive (at a ball the platform can't reach on foot; the player's is a double press,
   * `TIMING.doublePress`): the body goes hands-first along the floor at the speed the player runs
   * into it. From standing or slower than `diveSpeed` m/s the leg pushes it on at `divePush` m/s²
   * for the first `diveDown` s, so a standing dive is short and a sprint's is long. Nothing slows
   * the body in the air; `diveAir` s in it lands, loses `diveLand` m/s to the floor and slides to a
   * stop at `diveDecel` m/s²; the hands go from `diveHands` m past the feet, as
   * on a platform, to full stretch, `diveArm` m past them and `CONTACT.diveLow` m off the floor,
   * `diveDown` s after it starts, and the player is up again after `diveTime` s, or `diveGetUp` s
   * after a longer slide stops (`Athlete.diveUpT`), the last `diveGetUp` s of it pushing up off the
   * floor (then `landRecover` s more to be moving). With a run-up that is a ball about 2.5-3 m away
   * dug off the floor (a sprawl or a pancake).
   * Where the speeds come from: young goalkeepers leave the floor in a dive at 3.5-3.9 m/s
   * (doi.org/10.3390/s22197519), and elite ones, diving from standing, take about a second to a low
   * ball and are still under 1 m/s at the first leg's push (doi.org/10.3389/fspor.2019.00015). At
   * 10 m/s² the game's push gets them to 3 m/s, a little under that, but much sooner: at the
   * goalkeepers' pace no ball a standing defender sees late could be dived for. The slide is a body
   * on its chest and thighs on a hardwood court: sports floors have a friction coefficient of
   * 0.4-0.6, so about 5 m/s² of braking. `diveAir` and `diveLand` are judgement. A dive from a 5 m/s
   * sprint goes about 3.6 m, half of it on the floor, and one from standing about 1.2 m, the hands a
   * metre further (estimates from those numbers: no measured distance of a
   * volleyball dive was found; MatusGib, 2026-11-20: a diver "should slide on the floor more and
   * travel a larger distance on the ground not just fall over"; 2026-12-05: a dive from standing is
   * not the same as one from a full run).
   * From hitting the floor to standing takes a player about a second: the push up from the chest
   * alone is 0.5-0.7 s. 1.5 s for the whole dive (it was 1.1 s, with 0.4 s to get up: back on the
   * feet almost as they landed) is an estimate from that, not a measured figure: no study of
   * get-up times after a volleyball dive was found (MatusGib, 2026-11-15: a bit longer).
   */
  diveSpeed: 3.5,
  divePush: 10,
  diveAir: 0.38,
  diveLand: 0.8,
  diveDecel: 5,
  diveHands: 0.45,
  diveArm: 1.0,
  diveDown: 0.3,
  diveTime: 1.5,
  diveGetUp: 0.6,
  bodyTurnRate: 14,
  /**
   * An AI player's body turns no faster than this (rad/s) on the floor: the body eases to its
   * facing at `bodyTurnRate`, which on its own turns a big change of facing at whatever speed the
   * gap asks for (a half turn at over 40 rad/s: on screen a spin, the player seeming to jump in
   * place; MatusGib, 2026-12-03). A quick pivot turns a player round in about a third of a second:
   * 9 rad/s, a half turn in 0.35 s. Our number. Your own body follows your camera, as before.
   */
  bodyTurnMax: 9,
  /**
   * airborne: max body rotation from the takeoff yaw, and its rate. In the air the arm aims,
   * not the hips: with a free turn, aiming cross-court swung the contact point away from the
   * ball and the timing felt random.
   */
  airTurnMax: 0.35,
  airTurnRate: 4,
  /**
   * The walk back between reps: a drill sends the player's athlete back to its spot at a jog, with
   * no cut (the rep reset used to cut the screen to black: playtest, 142263c, 2026-11-02). It is on
   * the spot within `near` m. A player who takes the stick walks themselves, and the game lets go
   * once they are within `nearSteered` m. One not back after `maxT` s is put on the spot (the
   * screen dips, it does not cut). One who steered is never put there: `giveUp` s after `maxT`
   * the game stops waiting where they stand. The jog gives way while the body is being moved by
   * anything else (a move command above `idle`), slows over the last `ease` m and is a sprint
   * from more than `sprintFrom` m out. All seven tuned by play in that commit, with no measurement
   * recorded: a drill may give its own `maxT`.
   */
  walkBack: { maxT: 2.6, near: 0.1, nearSteered: 0.9, giveUp: 2, idle: 0.05, ease: 0.6, sprintFrom: 2.5 },
};

/**
 * A blocker's feet along the net (issue #208; src/game/netSteps.ts). Asked for by whoever moves the
 * athlete (`AthleteCmd.netSteps`): an AI blocker on their set, the player at the net on the other
 * team's ball. Three ways along it, as coaches teach them and as they are counted in matches (Pinto
 * et al. 2019, 4,895 blocks of Portuguese first-division middles: slide 11%, drive 21%, crossover
 * 22%, jab, a run with the shoulders turned, 17%, no step 18%):
 *
 * - `slide`: step-close. The lead foot steps, the other closes to it; the feet never cross.
 * - `drive`: the same with one long, fast step, and the plant after it: the step a blocker takes
 *   when a short move has to be quick (Pinto 2019: one or two steps, most often on a fast set).
 * - `cross`: the cross-step. The lead foot opens, the trail foot crosses over in front of it (on the
 *   net side), the lead foot comes round and plants; "the third step and the plant overlap" (Wei et
 *   al. 2026). Kept up past `runAfter` crossovers it is the sideways approach.
 * - `approach`: the sideways approach (Pinto 2019's jab: "the athlete is parallel to the net and
 *   there is a movement with the shoulders perpendicularly to the net, ending the motion as he
 *   started it"; the swing block's footwork). A short jab of the lead foot, then the body runs along
 *   the net with the hips and shoulders turned to where it goes, the legs passing each other as a
 *   run's do (the "running step": Hernández-Hernández et al. 2020), the arms swinging; the lead foot
 *   comes round to brake and the plant turns the body square to the net for the jump. It is an
 *   attack approach run along the net, so it goes as fast as that body's attack approach and gets
 *   going as quickly (`approach`, the athlete's `approachSpeed` and `accel`). A long move takes it:
 *   a middle to the pins, a pin blocker coming in to the middle (`AI.blockFootwork.approachFrom`).
 *
 * Nobody jumps with the legs crossed: a jump pressed while they are waits for the lead foot to come
 * round (`Athlete.jumpPress`), as the plant is that step.
 *
 * - `stance`: half the gap between the feet standing to block, x the body's height: shoulder width,
 *   as the animator's ready stance has it (0.13 H, `stanceFoot`).
 * - `top` (m/s): how fast the body goes along the net with each, for a body whose shuffle is
 *   `refShuffle` m/s (a middle's; another position's is scaled by its own `shuffleSpeed`). The
 *   cross-step's 3.5 is from Ficklin et al. 2014 (J Strength Cond Res 28:2190): Division I blockers
 *   took 1.21 ± 0.11 s (traditional) and 1.08 ± 0.08 s (swing) from the first movement to the
 *   take-off 3.0 m along the net: 2.5 m/s on average with the start and the plant in it, so a good
 *   3 m/s and more in between (Wei et al. 2026, PeerJ, 22 youth men, 1.92 m, measured the hips at
 *   2.26-2.35 m/s in the second and third steps of a shorter move). No study timed a slide or a run
 *   along the net: the slide's 2.0 is a step-close's step (`step.slide`) at its cadence, the drive's
 *   3.0 a long lunge of a step (`step.drive`, our estimate) a little under the cross-step's (Kwak
 *   1989: the crossover moves faster than the slide).
 * - `approach` (x the athlete's own `approachSpeed`): the sideways approach's top speed. 1: it is
 *   the attack approach turned along the net. Bent from the papers, on purpose, and said here: the
 *   blockers measured (Ficklin: college women; Wei: youth men) would leave an elite men's middle
 *   1.2-1.5 m short of its pin blocker on an in-system high ball (set to hit 1.25 s), and the
 *   owner, who plays, saw that as too slow (issue #208). Elite middles close that block; this is the
 *   speed that lets ours, and it is no faster than the same body's run at a spike.
 * - `accel` (m/s^2): how fast the body gets going along the net on a slide, a drive and a
 *   cross-step (not stopping: `PLAYER.decel`; the approach's is the athlete's own `accel`). Set so a
 *   cross-step from standing to 3 m takes the 1.1-1.3 s measured (tests/netSteps.test.ts).
 * - `step`: how long a step is (x height, the body's travel while that foot is in the air): a step
 *   lasts about `time` s, the body speeding up through it as it can (`accel`, up to `top`), and is
 *   at least `min` and at most `max` long. Each
 *   kind: `slide` (both feet of a step-close), `drive` (its long step and the close), `open` (the cross-step's first step), `cross` (the
 *   crossover), `round` (the lead foot coming round), and the approach's `jab` (its first, short,
 *   quick step) and `stride` (each running step after it: a run's stride, about 0.6 H at 4-5 m/s
 *   and four steps a second, our estimate from the sprint). Wei et al. 2026
 *   measured the crossover foot travelling 1.17 ± 0.20 m (0.61 H): the foot goes from beside the
 *   body to just past it, `crossLand` x H past the body, so the body travels a little under 0.4 H
 *   on that step. The times are our estimates: a 3 m cross-step is three steps and the plant in
 *   1.1-1.2 s (Ficklin), so about a quarter to a third of a second a step; Hernández-Hernández et
 *   al. timed the lead foot's third step at 0.14-0.16 s and the plant after it at 0.29-0.33 s.
 * - A foot in the air lands, at the latest, its step's `time` after it lifted (the body stopping
 *   mid-step, or sooner: the body stopping under it, it lands within `settleT` s, as far from the body
 *   as it was going to); `moveV` (m/s): slower than this along the net the feet stop stepping, and
 *   come back under the body, uncrossed, one step of `settleT` s at a time if a foot is more than
 *   `settle` x stance from its place; `runAfter`: crossovers before a cross-step is the approach.
 * - `quickest`: how much quicker than its `time` the last crossover (or stride) and the lead foot
 *   coming round after it can go, to fit before a press that is near: a blocker runs into its jump,
 *   its last steps quicker, and never shuffles there (the owner, who plays, PR 212: "shuffling is
 *   always slower than the footwork for a swing block, it is missing the opening and running
 *   steps"). With less time than that, the trail foot closes to the lead foot and the plant follows.
 *   0.6: our estimate. A run's last two steps before a jump are its quickest (an attack approach's
 *   penultimate and last steps, 0.15-0.2 s against 0.25-0.3 s before them), and 0.6 of a stride and
 *   a round is 0.24 s for the two.
 * - `arms`: the block jump's arms (Ficklin et al. 2014; Neves et al. 2011, 13 Division I women):
 *   `traditional`, the hands up in front of the shoulders from the start; `swing`, the arms swung
 *   low and up through the jump as an attacker's; `wing` (the chicken wing), the elbows bent at 90
 *   degrees and swung. `carry` is the share of the speed along the net that goes through the plant
 *   into the jump: Ficklin measured 0.19 ± 0.13 m/s (traditional) and 0.74 ± 0.24 m/s (swing) at
 *   take-off, from about 2.75 m/s; the chicken wing, never measured, between them. `jump` is the
 *   block jump against the standing jump (`standingJumpFrac` of the approach jump): a traditional
 *   block goes to the standing jump (FIVB block reach is 0.70-0.75 of the approach jump above
 *   standing reach, as `standingJumpFrac` has it), a swing block 19% higher (centre of mass 0.38
 *   against 0.32 m: Ficklin), the chicken wing about half way (Neves: 2% against the swing's 3% on
 *   jump reach). The plant brakes the body down to its carry before it leaves the floor: a blocker
 *   cannot stop a run in the time an attacker's plant takes. `up` (s): how long after the take-off
 *   the hands are up (`blockArmsUp`). A traditional block's are up from the press, before it leaves
 *   the floor. A swing's go down and back with the plant and come up through the take-off: arms
 *   swung from below pass the shoulders about as the feet leave the floor and are overhead a little
 *   after (the arm swing of a countermovement jump, Lees et al. 2004, J Biomech 37:1929). The chicken
 *   wing's start at the chest and are up sooner. The two lags are our estimate from that, not
 *   measured on blockers. So a swing block cannot touch the ball from the floor, and its hands get
 *   over the net later than a traditional block's from the same plant: what it buys with the height.
 *   `lunge`: a middle a lot late to the pin goes up on time all the same, and does not brake into
 *   its plant (src/ai/middle.ts): its arms swing as a swing block's, and the jump carries most of
 *   its run on sideways, the last-ditch jump that closes a block (the owner, who plays, PR 212: "a
 *   last ditch very strong jump sideways to close the block"). As high as a standing block (`jump`
 *   1), lower than a swing: a jump that turns the run sideways puts less of it into height, as a
 *   broad jump does. Both numbers are our estimate; nobody has measured a late middle's lunge.
 *   `carry` 0.6 is the least that closes the block reading from the middle of the net on an
 *   in-system high ball (tests/middleBlock.test.ts): about 2.9 m/s off a 4.8 m/s run.
 * - `vary` (the individual version only, `?blockv=3`): how much one AI blocker differs from
 *   another, as ± fractions: `speed`, how fast it goes along the net (Wei et al.: 1.53 ± 0.20 m/s
 *   approach, 13%); `step`, its step lengths (the crossover's 1.17 ± 0.20 m, 17%); `side`, how much
 *   faster it goes one way than the other (Hernández-Hernández et al.: every one of their blockers
 *   was faster to the right, the wing players 2.69 against 3.33 s over the whole move; 10% is ours).
 *   The player's own body never varies.
 */
export const NET_STEPS = {
  stance: 0.13,
  top: { slide: 2.0, drive: 3.0, cross: 3.5 },
  approach: 1,
  refShuffle: 3.6,
  accel: 10,
  step: {
    slide: { time: 0.16, min: 0.06, max: 0.16 },
    drive: { time: 0.24, min: 0.1, max: 0.34 },
    open: { time: 0.28, min: 0.08, max: 0.3 },
    cross: { time: 0.3, min: 0.15, max: 0.44 },
    round: { time: 0.18, min: 0.1, max: 0.36 },
    jab: { time: 0.14, min: 0.05, max: 0.18 },
    stride: { time: 0.22, min: 0.15, max: 0.6 },
  },
  crossLand: 0.04,
  moveV: 0.3,
  settle: 0.35,
  settleT: 0.18,
  runAfter: 2,
  quickest: 0.6,
  arms: {
    traditional: { carry: 0.07, jump: 1.0, up: 0 },
    wing: { carry: 0.17, jump: 1.11, up: 0.05 },
    swing: { carry: 0.27, jump: 1.19, up: 0.1 },
    lunge: { carry: 0.6, jump: 1.0, up: 0.1 },
  },
  vary: { speed: 0.13, step: 0.17, side: 0.1 },
};

/**
 * Which version of the blockers' footwork plays (issue #208: three, for the owner to choose one; a
 * link's `?blockv=` picks it for that visit): 1 textbook (one technique for each distance,
 * traditional arms), 2 the situation (the time there is and the speed it arrives at choose the step
 * and the arms), 3 individual (2, and each AI blocker a body of its own along the net, `NET_STEPS.vary`).
 * `BLOCK_VERSION` plays when a link names none.
 */
export const BLOCK_VERSIONS = [1, 2, 3] as const;
/** the versions by name */
export const BLOCK_V = { textbook: 1, situation: 2, individual: 3 } as const;
export type BlockVersion = (typeof BLOCK_VERSIONS)[number];
export const BLOCK_VERSION: BlockVersion = 2;
export const isBlockVersion = (v: unknown): v is BlockVersion => BLOCK_VERSIONS.includes(v as BlockVersion);
