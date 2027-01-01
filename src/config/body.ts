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
   * From a player's centre to the outer edge of their foot (m): over on the other team's side, out
   * wide, the whole foot stays off their court, lines included (FIVB 11.2.2.2, casebook 3.18), so the
   * centre stays this far outside them. Our own estimate (half a stance and a shoe).
   */
  courtFoot: 0.2,
  /** how near (m) a player's centre comes to the centre line in the court: the foot may touch it, never pass it (11.2.2.1) */
  feetOffNet: 0.22,
  /**
   * Under the net out wide (FIVB 10.1.2): a player going under the net or its cable bends low from
   * `from` m off the net's line, all the way down by `full` m (half a stride, the shoulders reaching
   * it), and runs at `speed` of their pace bent like that. Our own estimates (a crouched run is about
   * two thirds of a run; nobody has timed it).
   */
  duck: { from: 0.9, full: 0.35, speed: 0.65 },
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
   * The longest (s) anyone stands on the floor with the platform out, the hands up to set or a block up for a ball that never
   * comes, and nobody holding the button: then the arms come down by themselves, yours too. Longer than any ball is in the air
   * towards the one who waits for it. The brains drop theirs much sooner (`AI.passDrop`); this is for every case they miss.
   */
  poseHold: 3,
  /**
   * Out of a forearm pass, yours and the AI's: the legs are bent, the weight is on both feet and the eyes
   * are on the ball, so nobody is off in the same step. For `still` s after the touch the feet stay (a run is
   * only slowed, by `brake` m/s²), then they pick up speed, all of it by `by` s: a walk first, then a run. Two
   * numbers each: after an easy ball, and after a hard one (`speed`, m/s as it came), which takes longer to
   * get up from. On film (Japan against Italy, frame by frame) the first real step comes 0.8 to 1.1 s after the
   * touch, 0.3 s for one the ball pushed that way, and a front-row passer starts the approach at 1.1 s;
   * the pass is in the air for longer than that ("stick your pass before moving on to your next contact",
   * USA Volleyball). Before, the AI was at 3.1 m/s 0.2 s after the ball, faster than anyone gets out of a squat.
   *
   * Your own player is `yours` s ahead of that. An AI player knows where it goes next in the step it plays the
   * ball; you see your pass first and then press, so with the AI's times the wait came on top of your own, and
   * it felt like being stuck (MatusGib, 2026-12-22, with 0.4 s still and all your speed at 1.05 s).
   */
  afterPass: { still: [0.3, 0.45], by: [0.9, 1.1], speed: [14, 24], brake: 8, yours: 0.2 } as Record<
    'still' | 'by' | 'speed',
    [number, number]
  > & { brake: number; yours: number },
  /**
   * Out of a dig: whether a defender keeps their feet (`src/game/digForm.ts`). How much of a fall there is, 0 to 1, is worked out
   * from the reach and how little time there was (`speed`, m/s as it came: none under the first, all of it from the second):
   * - to a side: the arms out past the near foot (`from` to `full` body heights), further down (`height`), and the
   *   player's own run that way (`run` for each m/s);
   * - back: a ball at the chest or the face (`height`), unless they were coming forward (`run`). One beside the body
   *   (`off`, body heights: none of it to all of it) sends them away from it as well: it pushes one shoulder, not the chest;
   * - forward: a ball low in front, further than the feet got (`from` to `full`, under `height`).
   * `own`: some go to the floor for a ball another stays up for. From `down` up it ends on the floor: an AI player is on
   * the pass until it is up again (`still`, `by`, s, in place of `afterPass`). Yours never is: press a way and you
   * scramble up and go (being held there is what "feels like you're stuck" was, MatusGib, 2026-12-22).
   *
   * On film a digger's hands are on the floor 0.25 to 0.45 s after the touch, the hip or the chest 0.4 to 0.6 s, and he
   * stands 1.3 to 1.9 s after it (Yamamoto, the Osaka Bluteon's own reels, frame by frame).
   */
  digFall: {
    speed: [12, 21],
    side: { from: 0.34, full: 0.58, near: 0.7, reach: 0.62, low: 0.3, height: [0.16, 0.34], run: 0.12 },
    back: { height: [0.44, 0.68], high: 0.46, run: 0.15, off: [0.1, 0.22] },
    front: { from: 0.3, full: 0.48, height: [0.14, 0.26], reach: 0.6, run: 0.1 },
    own: 0.2,
    least: 0.2,
    down: 0.55,
    still: 1.05,
    by: 1.55,
    /**
     * A lunge is not taken back: the body goes on over the foot it reached with, `share` of the way out to the ball beyond
     * `from` m, `most` m at most, over `time` s, unless the player goes somewhere else. A body knocked onto its heels stumbles
     * `back` m, for all of a fall, and `away` m from a ball met beside it.
     */
    goOn: { from: 0.35, share: 0.7, most: 0.45, time: 0.5, back: 0.65, away: 0.35 },
  },
  /**
   * The same out of a ball taken with the hands (`CONTACT.handsPass`), as film has it. It is never the ball that knocks a passer
   * over here: it is where the weight was, because the hands only play a ball in front of the forehead and the feet did not get there:
   * - back: the ball is `behind` where the hands want it (from none to all of it, body heights ahead of the feet), or the passer
   *   is still on the way back (`run` for each m/s). Up at the hands' height he gets away with a step back (`tall` of it); one squatting for
   *   a low ball (`low`, body heights) with the weight behind the feet sits down and rolls onto the back;
   * - forward: a `short` ball coming down low: a knee on the floor (`knee`: never flat out), unless the run carries them on (`on` for each m/s).
   *   One right `under` it (body heights) goes down to a knee as well, or squats: some do, some don't (`some`: the middle one goes half as far);
   * - to a side: a low ball `wide` of the face: a side lunge, saved (`lunge`).
   * Only going back does he end up on the floor: the other two are `saved` at most, just short of `digFall.down`.
   */
  handsFall: {
    behind: [0.05, -0.17],
    run: 0.24,
    low: [1.04, 0.9],
    tall: 0.62,
    back: 0.85,
    short: [0.17, 0.29],
    knee: 0.5,
    under: [0.94, 0.88],
    some: 0.5,
    on: 0.12,
    wide: [0.14, 0.27],
    lunge: 0.45,
    saved: 0.54,
    own: 0.12,
  },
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
   * dug off the floor (a sprawl; on one arm it is `pancake`).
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
  /**
   * A pancake: a dive on one arm, for a ball just past both (`CONTACT.pancake`; src/game/pancake.ts). The hand goes flat on the
   * floor under the ball and the ball bounces off the back of it. Reach comes from the body laid out long, so it is that, and no
   * longer arm than the drawn one has:
   *
   * - `push` (m/s²), `drive`, `speed` (m/s): the leg drives the body on harder than into a dive on both arms, up to `drive` over the run,
   *   or to `speed` from standing: "drive forward, not up". Our own numbers, chosen for the reach and not measured on anybody: with full
   *   assist your hand gets a ball 0.2 to 0.5 m past the furthest a dive did (`CONTACT.diveOut.reach`) at a run, up to 0.2 m from standing
   *   (goalkeepers leave the floor at 3.5-3.9 m/s from there, above: no more push than this; MatusGib, 2026-12-26: "plus a small portion of whatever the range is now for diving, because it's a fun animation"). A coach's
   *   figure for what a pancake is worth is 15 to 30 cm.
   * - `down`: the hand is flat on the floor this long (s) into it. Before that there is nothing to play the ball off. A body falls no faster.
   * - `stays`: and it stays out there until this long (s) into it. Then it comes back beside the chest to push up: a lunge begun too early
   *   is on its hands again when the ball comes down. `sweep`: a ball that changes its way is followed along the floor no quicker (m/s).
   * - `shoulder` (at the start, laid out), `wide`: where the shoulder is ahead of the feet's point and out from the middle; `arm`, `near`:
   *   from there to the middle of the hand at full stretch, and at the least (body heights).
   * - `stretch`: the share of the arm a measured lunge uses. `across`, `out` (rad): how far the arm swings in past the head and out to its side.
   * - `beside` (rad): a ball further than this to one side of the way the player goes is taken with that hand; any other with the better
   *   hand. `line` (body heights): the body goes just past the ball on the other side, so it is in front of that shoulder.
   * - `solve`: how the push is worked out: the tries it takes, and what counts as no difference (m).
   * - `front` (body heights), `until` (s): the floor the fingertips take up ahead, as `diveBody.reach` and `until`.
   */
  pancake: {
    push: 20,
    drive: 2.4,
    speed: 4.2,
    down: 0.33,
    stays: 0.6,
    sweep: 5,
    shoulder: [0.12, 0.36] as [number, number],
    wide: 0.09,
    arm: 0.4,
    near: 0.2,
    stretch: 0.96,
    across: 0.3,
    out: 0.9,
    beside: 0.2,
    line: 0.07,
    solve: { tries: 12, near: 0.001 },
    front: 0.84,
    until: 0.9,
  },
  /**
   * How much floor a diver's body takes up, as it is drawn (in body heights; measured on the drawn
   * dive for 1.82-2.04 m players at 0-6.5 m/s, ball played or not): the fingertips are up to `reach`
   * ahead of the feet's point for the first `until` s (the arms' full stretch), then up to `slide`
   * while the body slides on its chest, and the arms and legs up to `side` out to each side. The
   * boards, the stands' wall, the posts and the referee's stand stop that whole body, not only the
   * feet's point: a slide stops where it meets one, and a dive that would go into one is not begun
   * (`diveRoom.ts`; MatusGib, 2026-12-11: a dive went through the advertising boards). `board` (m) is
   * half the boards' 0.25 m depth (the arena's).
   */
  diveBody: { reach: 0.72, slide: 0.65, until: 0.5, side: 0.28, board: 0.125 },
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
