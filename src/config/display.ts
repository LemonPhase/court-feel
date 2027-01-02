// What the player sees and hears: the camera, the ball, the hall, the athletes, the effects, the sound. Owner: the display.
//
// What each section controls:
//
// `CAMERA`: FOV, approach FOV boost, sensitivity, TP distance/height/framing, shake
//
// `BALL_LOOK`: How deep the ball's seams look and how much it glows by itself
//
// `ARENA`: The hall: floor mirror (size, strength, blur), the stands (`bowl`: tiers, rows, seats,
// how brightly the crowd is lit), how the net mesh goes in with a ball that is in it and settles
// after, how the net's top shakes when the ball hits it (`netTop`) and how finely the antennae are
// drawn as the physics bends them (`antenna`), lights, the final grade, and how long the venue list
// waits for an idle moment to paint the other venues' floors (`paintAheadWaitS`)
//
// `CHARACTER`: How athletes are drawn: rim and side fill light, the arm swing of a jump
// (`jumpSwing`), how early hands go to where the ball will be (`meet`), a forearm pass: the base it is
// waited for in, how the body gets under it, the hit and what comes after (`pass`), hand shapes (`hand`: how the fingers curl and spread
// loose, flat, on the ball and closed), where a palm meets the ball, how far arms, head, knees and
// toes keep from the net (`netClear`), a block's lean to a side and its hands coming down
// (`blockPose`), idle breathing, and what keeps an AI player's body from
// being rigid (`loose`: the ready stance and bounce with a ball in play, the lean into a push-off
// or a stop, the chest coming round after the hips)
//
// `FX`: The play wheel (`playWheel`); The set's catch ring, bar (and its pips, and its place in
// first person), floor spot, first-person dial (`setRadar`) and guide (the hitter marker and the
// set's arc, `setGuide`), the ring round a float where it breaks (`floatBreak`), the outline of the
// block's shadow (`blockShadow`), hit-stop lengths (and the extra at full power), FOV punch and
// camera kick, ball squash, shake amounts, spark count, crack life, replay timing, bloom

import { COURT } from './court';

export const CAMERA = {
  fov: 72,
  /**
   * The field of view with the touch controls on (a phone held sideways, about 2.16 : 1). At 72°
   * the wide screen shows about 115° across, far more than a monitor; 62° shows about 105°, what
   * 72° shows on a 16:9 monitor. Its own setting, so old saves (72° for everyone) don't carry over.
   */
  touchFov: 62,
  fovApproachBoost: 6,
  near: 0.04,
  /**
   * FP clips anything closer than this. The eye is in the head (`fpFollow`), so nothing of your body
   * comes nearer than the neck, 9 cm away: the plane only has to keep the net back (`fpNetGap`). It
   * was 22 cm while the lens stood over the feet and looked out from inside the chest (issue #163),
   * and cut the collar, the shoulders and the chest away whenever you looked down.
   */
  fpNear: 0.05,
  far: 140,
  sensitivity: 0.0022,
  fpEyeForward: 0.09,
  /** FP lens never gets closer to the net plane than fpNear + this (the net stays in view at the net) */
  fpNetGap: 0.1,
  /**
   * How the first-person eye follows the head (`SteadyEye`): at `ground` (1/s) on the floor and `air`
   * off it. Standing, the eyes are `stand` body heights up. A dip below that of more than `dip` (m), a
   * crouch or a landing, is followed by `dipFollow` of it; a smaller rise or fall (the stride,
   * breathing) by `fpBobScale` of it. At `ground` the stride's sway reaches the eye at about half its
   * size (the head's own is 1 to 2.5 cm sideways), a lean into a pass in full within a tenth of a second.
   */
  fpFollow: { ground: 14, air: 40, stand: 0.935, dip: 0.05, dipFollow: 0.85 },
  fpBobScale: 0.35,
  fpPitchMin: -1.35,
  fpPitchMax: 1.35,
  tpDistance: 3.7,
  tpDistanceMax: 5.6,
  tpHeight: 1.55,
  tpShoulder: 0.45,
  /** TP look pitch range (negative = looking down) */
  tpPitchMin: -1.1,
  tpPitchMax: 0.45,
  tpFollowStiffness: 14,
  tpFrameBall: 0.7,
  shakeMaxAngle: 0.035,
  shakeMaxOffset: 0.09,
  shakeDecay: 2.6,
  fpShakeScale: 0.45,
};

/** how the ball is drawn: how deep its seams look, and how much it glows by itself (it has to read against the dark roof) */
export const BALL_LOOK = {
  seamDepth: 2.2,
  glow: 0.2,
};

/** how the arena is drawn and lit (never how the game plays) */
export const ARENA = {
  /** a floor without its boards is their average colour, read off the painted texture at this size (texels a side) */
  averageSide: 64,
  /** the floor mirrors the players, the net and the boards */
  reflection: {
    /** how bright the mirror image is at a grazing angle, and the fraction of that seen straight down */
    strength: 0.8,
    facing: 0.09,
    /** blur of the mirror image (mip levels): on the glossiest board, and extra per unit of roughness */
    blur: 0.6,
    blurRough: 2.4,
    /** nothing in the mirror image counts as brighter than this (a white shirt is about 1) */
    max: 1.1,
    /** a board this rough (as 1 / roughness) shows no mirror image at all */
    roughFade: 0.9,
    /** the roughness of a floor drawn without its sheen, for its mirror image: what the boards have on average */
    plainRough: 0.45,
  },
  /** the stands: a lower tier behind the boards, a walkway, an upper tier on a balcony (metres) */
  bowl: {
    /** with fewer seats left empty than this (fraction), the crowd hides the chairs: a lower graphics level leaves them out */
    hidesSeats: 0.2,
    /** the chairs are drawn in blocks this long (m) along each side: those out of the picture are left out */
    seatBlock: 8,
    /** the crowd painted on one picture (Very low): its light as a share of a real fan's, as it has no dark gaps between them, and the fewest empty places in it (fraction) */
    painted: { light: 0.72, gaps: 0.1 },
    /** from the edge of the free zone to the front wall of the stands */
    setback: COURT.standsSetback,
    /** rows, how deep each is, how much higher than the one in front, and the height of the front row */
    lower: { rows: 9, depth: 0.85, rise: 0.46, base: 1.05 },
    walkway: 2.4,
    /** `lift`: from the walkway up to the first row of the balcony */
    upper: { rows: 7, depth: 0.85, rise: 0.58, lift: 2.9 },
    /** how far the balcony's front hangs over the walkway */
    overhang: 1.2,
    seatPitch: 0.52,
    /** seats between two aisles, and how many seats wide an aisle is */
    aisleEvery: 16,
    aisleSeats: 2,
    /** fraction of seats left empty */
    empty: 0.08,
    seatColor: 0x1d2c52,
    /** how brightly the crowd is lit, from the front row to the back of each tier (the court is 1) */
    light: { front: 0.78, back: 0.5, upperFront: 0.4, upperBack: 0.24 },
    /** the cool cast of the hall on the crowd */
    crowdTint: 0xdfe6ff,
    /**
     * brightness of the balcony's LED ribbon, the doorway glow and the lamps under the roof (1 = white; above 1
     * blooms). The lamps stay below it: you look up at a set against them, and a glow there would hide the ball.
     */
    ribbon: 0.62,
    doorGlow: 0.36,
    lamp: 0.93,
    doorEvery: 9,
  },
  /**
   * The net's mesh is drawn going with a ball that is in it (as far as the ball has sunk: `BALL.netGive`),
   * in a bulge `spread` (m) wide, held only close to the tapes (`pin`: how sharply). Once the ball lets go
   * it swings back at `swing` (rad/s) and dies away at `damping` (1/s), with hardly any overshoot: the
   * ball is still beside it, dropping down the net. Shown for `life` (s); `hits` can settle at once.
   */
  net: { spread: 0.25, pin: 3, swing: 12, damping: 6, life: 1.2, hits: 4 },
  /**
   * The net's top shakes when the ball hits it: pushed away from the ball by `perImpact` m per m/s of the
   * hit (at most `max`; a hit lower in the mesh moves it `body` of that), most within `spread` m of
   * the hit, held at the posts. It swings back at `swing` (rad/s, about 4 Hz) and dies away at
   * `damping` (1/s). Shown for `life` s; `hits` can shake it at once; it is drawn through
   * `samples` points along it. By eye, from match video (no measurement found): a hard ball into the
   * tape moves it a hand's width and it settles within a second.
   */
  netTop: { perImpact: 0.008, max: 0.1, body: 0.4, spread: 1.5, swing: 26, damping: 3.5, life: 1.5, hits: 6, samples: 45 },
  /** the antennae are drawn in `segments` along their length, bent as the physics bends them (`BALL.antenna`) */
  antenna: { segments: 24 },
  /** the finished picture: darker corners (0 = none), an S-curve of contrast (0 = none), saturation (1 = as rendered) */
  grade: { vignette: 0.32, contrast: 0.16, saturation: 1.06 },
  /** how deep the grit of a painted outdoor court reads in a low light (the bump scale; by eye, on the seaside court at golden hour) */
  paintGrit: 0.5,
  /**
   * The start screen's venue list paints the floors the other venues need while it is open, each when the browser
   * is idle or at the latest this long after the one before (s). A slow machine drawing the court behind the menu
   * is never idle, and the paint still has to be done before the pick; a player reads the list for longer than
   * this (our estimate, not a measurement).
   */
  paintAheadWaitS: 0.3,
  /** light on the court: sky and floor-bounce fill, the key from the roof, and two soft fills from the long sides */
  light: {
    hemi: 0.5,
    key: 2.0,
    fill: 0.5,
    /** how strongly the hall's reflection lights everything */
    env: 0.5,
  },
};

/** how the athletes are drawn (never how they play) */
export const CHARACTER = {
  /** no part of a body is further than this from its hips, however it is posed (heights; tests/character.test.ts adds up the bones) */
  reach: 0.85,
  /**
   * how finely a body is sculpted (`Picture.bodyDetail`) for its shadow and its image in the floor, which are too soft
   * to show more: compared by eye at High in four venues
   */
  unseenDetail: 0.35,
  /** soft light on the edges of a figure that face up and away from the camera (0 = off) */
  rim: 0.55,
  /**
   * light from the sides of the hall (boards, stands, the floor's bounce) on upright surfaces: it is what
   * reaches a face under roof lighting. Part of the athletes' own shading, so it puts no glare on the floor.
   */
  sideFill: 0.2,
  /** how strongly the arena reflects in skin, cloth and shoes */
  envIntensity: 0.7,
  /**
   * First person: your own body starts to show this far (m) from the lens and is whole from `to` (m),
   * so an arm swept right past the eye dissolves instead of being cut open at the near plane. Kept
   * this short: the body is one surface seen from outside, so wherever it dissolves you see through
   * it to the floor (at 22 to 26.5 cm it took the collar and the top of the chest, issue #163).
   */
  fpFade: { from: 0.05, to: 0.07 },
  /**
   * Standing and waiting: the chest rises and falls `chest` (rad) at `breath` (Hz, a player between rallies
   * breathes about every two and a half seconds), and the weight shifts at `sway` (Hz): the hips `bob`
   * (body heights) and the trunk `lean` (rad). Each athlete is out of step with the others.
   */
  idle: { breath: 0.4, chest: 0.014, sway: 0.23, bob: 0.004, lean: 0.012 },
  /**
   * A body that isn't rigid (AI players; cosmetic only, decision record 0008: nothing here is read
   * back by the play. Your own body is left alone: in first person your eyes ride on it).
   * - With a ball in play nobody stands flat-footed: a player standing still sits `readyDrop` (body
   *   heights) lower with the chest `readyLean` rad further over the knees, and bounces on the balls
   *   of the feet, `bounce` body heights at about `bounceHz` (each player at their own tempo, within
   *   `tempo` of it). Between rallies they stand up and breathe (`idle`).
   * - The trunk leans into the acceleration, `accLean` rad per m/s² and at most `accMax` rad: forward
   *   as they push off, back as they brake, into a sidestep.
   * - The chest follows the hips into a turn `turnLag` s late (at most `turnMax` rad): the feet turn
   *   first, the shoulders come round after.
   * - How fast each follows (damp rates, 1/s): the ready stance `readyRate`, the acceleration
   *   `accRate`, the turn `turnRate`.
   * - A body that goes faster than `placed` m/s from one frame to the next (twice a sprint) was put
   *   on its spot between rallies, not moved there: it starts still, with nothing to lean into.
   */
  loose: {
    readyDrop: 0.03,
    readyLean: 0.1,
    bounce: 0.014,
    bounceHz: 1.8,
    tempo: 0.15,
    accLean: 0.012,
    accMax: 0.18,
    turnLag: 0.08,
    turnMax: 0.3,
    readyRate: 5,
    accRate: 8,
    turnRate: 10,
    placed: 15,
  },
  /**
   * How fast a drawn hand moves on its body at most (m/s), and an elbow goes round its arm (rad/s). One animation hands over to the
   * next with the arms anywhere, and the hands were there in a frame: up to 66 cm as a block left the floor, 50 cm out of a wind-up on
   * landing, and the elbow over on the other side of the arm (MatusGib, 2026-12-23: smoother "in between animations"). A setter's or
   * a blocker's hands go up at 5 to 8 m/s. The arm that hits the ball is not held to it, and neither are your own hands at your camera.
   * A folded elbow stops with the wrist `fold` of an upper arm from the shoulder (150 degrees): a hand going past closer than that threw
   * the elbow across. A shoulder blade is lifted at `shoulder` rad/s: it went up 11 cm in a frame for a block. A foot swings through at
   * `foot` m/s at least (`cross`: a blocker's crossover), faster with the run: one setting off slid 27 cm to its place in the stride in a frame. A leg goes easy from
   * `knee` of its length on and never locks. A first ball's hands turn at `turn` rad/s at most: they went over by more than 90
   * degrees in a frame on the way up to a float in half of the receptions. Nor does a foot in a dive: one that went straight into
   * it from a block's landing was thrown round by up to 143 degrees in a frame.
   */
  limbs: { hand: 14, elbow: 14, turn: 26, folded: [0.5, 0.85], fold: 0.56, shoulder: 9, foot: 7, cross: 11, knee: 0.97 },
  /**
   * How an AI player's body is drawn turning. The play turns it at once, at full speed from the first step (`PLAYER.bodyTurnMax`),
   * and changes its mind: 22 times a minute a player went one way and straight back, and started or stopped a turn dead 75 times
   * (MatusGib, 2026-12-23: "a lot of micro adjustments with their entire body rotating last second"). A body has to push itself
   * round: it gathers speed at `push` rad/s² up to `most` rad/s, and slows into the facing at `brake` of that push and at `ease`
   * times what is left of the turn (1/s). `calm` for a player with time, `quick` for one sprinting, on the ball or sent to it (a half
   * turn takes it about half a second), `dive` for one throwing itself. One that stands (under `still` m/s, nothing in hand) keeps its
   * feet where they are until it is `slack` rad off, and then goes all of the way, to within `done`: the head and the chest follow the
   * ball before that. Drawn only (docs/adr/0008).
   */
  turn: {
    calm: { push: 28, most: 5 },
    quick: { push: 60, most: 8 },
    dive: { push: 160, most: 14 },
    brake: 0.7,
    ease: 11,
    still: 0.4,
    slack: 0.3,
    done: 0.03,
  },
  /**
   * The side step (shuffle), for a move across the body: the lead foot steps out, the trail foot
   * closes to it, and the feet never cross (the run's legs swing past each other; a side step's
   * don't). It takes over as the way of travel goes from `from` to `full` of the way sideways
   * (the share of the speed across the body), and never in a sprint. Each step pair covers what
   * the speed needs at `hz` pairs a second, between `min` and `max` body heights; the stance is at
   * least `width` body heights each side of the middle, and wider when the stride needs it so the
   * closing foot stops `gap` body heights short of the other, and never nearer than `close` when the
   * speed changes on the way. The feet stay low: `lift` body heights. `rate` (1/s) is how fast the
   * legs change from one way of moving to the other.
   * Coaching: a lateral move of a step or two is a side step with the chest to the ball (see
   * `AI.footwork`); cosmetic only, decision record 0008.
   */
  shuffle: { from: 0.55, full: 0.85, hz: 3, min: 0.2, max: 0.5, width: 0.13, gap: 0.08, close: 0.13, lift: 0.025, rate: 10 },
  /**
   * The crossover: a sprint across the body (a defender going flat out to its read, facing the
   * ball) is run with the legs crossing, so the hips open towards the way, up to `hips` rad, while
   * the chest turns back by as much and the shoulders stay on the ball. It comes in with the sprint
   * as the way goes from `shuffle.from` to `shuffle.full` of the way sideways: where a slower move
   * would be a side step. (Coaching: "turn diagonally and cross-step, eyes on the ball"; before, a
   * sprint across the body was drawn as a forward run going sideways, the hips square: review of
   * #187.) Our number: about 40°. Cosmetic only.
   */
  crossover: { hips: 0.7 },
  /**
   * The walk and the run, as gait studies measure them (MatusGib, 2026-12-05: "the walking and
   * jogging animation looks very unnatural"). Lengths are body heights, angles radians.
   * - Steps a second rise with the speed (m/s): walking `walkHz` + `walkHzV` × speed (about 111 a
   *   minute at 1.4 m/s, steps about 0.7 m: lab walking norms of 96, 112 and 127 a minute slow,
   *   preferred and fast), running `runHz` + `runHzV` × speed (about 165-175 a minute at 3-5 m/s, as
   *   recreational runners). The walk becomes a run between `toRun` m/s (a Froude number of about
   *   0.5 on a 0.95 m leg is 2.2 m/s) and a sprint by `sprint` m/s.
   * - Each foot is down `walkDuty` of its stride walking (a double support), `runDuty` jogging and
   *   `sprintDuty` sprinting (a flight between steps).
   * - The body rises and falls twice a stride, by `bobFull` m/s at full size: walking it is highest
   *   over the foot on the floor (an inverted pendulum, about 4-5 cm top to bottom: `walkBob` either
   *   way); running it is lowest there (a spring: `runBob`).
   * - Walking the leg on the floor is nearly straight (hips `walkDrop` below standing tall; the knee
   *   bends about 5-20° on the floor); running it bends about 40° (`runDrop`). In play (alert) a
   *   player moves a little lower and leaning in (`alertDrop`, `alertLean`).
   * - The foot lands heel first with the toes up (`strike` walking, `runStrike` running), is flat
   *   from `flat` of its time down until `heelOff` before it leaves, then rolls onto the toes (the heel up to `toeOff` as it
   *   leaves): the ankle rises with it. In the swing the foot is highest early, behind the body
   *   (the knee bent about 60° walking, 90° and more running), at `kick` (the peak is at 0.5^(1/kick)
   *   of the swing): `walkLift`, `runLift`, `sprintLift` high at the ankle.
   * - The feet land near the line of travel, `walkWidth` (walking) to `runWidth` either side.
   * - The trunk is near upright walking (`walkLean` forward), a little forward running (`runLean`),
   *   and `leanV` more per m/s.
   * - The pelvis turns about 5° each way walking (`walkTwist`), more running (`runTwist`).
   * - Walking, the arms hang nearly straight (the hand `walkArm.y` below the shoulder) and swing
   *   `walkArm.swing` per m/s each way; running, the elbows are bent about 90° (`runArm.y`), the hand
   *   swings `runArm.swing` each way from `runArm.z` forward and comes `runArm.up` higher in front.
   * Sources: OUHSC kinematics of gait; Physio-pedia, running biomechanics; Yegian and Tucker 2019,
   * straight-arm walking and bent-arm running; Tudor-Locke 2018, walking cadence. Drawn only.
   */
  gait: {
    walkHz: 1.0,
    walkHzV: 0.6,
    runHz: 2.55,
    runHzV: 0.1,
    toRun: [1.9, 2.6],
    sprint: 6,
    walkDuty: 0.62,
    runDuty: 0.4,
    sprintDuty: 0.3,
    bobFull: 1.2,
    walkBob: 0.012,
    runBob: 0.02,
    walkDrop: 0.012,
    runDrop: 0.03,
    alertDrop: 0.02,
    alertLean: 0.1,
    strike: 0.2,
    runStrike: 0.05,
    flat: 0.15,
    heelOff: 0.5,
    toeOff: 0.4,
    kick: 0.6,
    walkLift: 0.05,
    runLift: 0.14,
    sprintLift: 0.22,
    walkWidth: 0.04,
    runWidth: 0.025,
    walkLean: 0.04,
    runLean: 0.08,
    leanV: 0.02,
    walkTwist: 0.09,
    runTwist: 0.16,
    walkArm: { y: -0.3, swing: 0.045 },
    runArm: { y: -0.17, swing: 0.13, z: 0.03, up: 0.06 },
  },
  /**
   * A foot on the floor stays where it is (`footing.ts`), walking, running, side-stepping, setting off,
   * stopping and turning: it is put down ahead and the body goes over it. (Before, each foot followed a
   * path drawn about the body: 11% of the time a foot was on the floor its sole moved faster than
   * 0.45 m/s, in two all-AI Mini Rallies of 300 s.) How long and how often the steps are is `gait`'s
   * and `shuffle`'s. By eye on film strips unless it says otherwise. Drawn only.
   * - Setting off: a player is under way from `go` m/s, until slower than `still`. The foot left behind
   *   goes first, and its first step, half as long, takes `first` of a step's time. Slower than `stride`
   *   m/s the feet come down more and more as they will stand.
   * - A step: over in `quickest` s at the least, or as long as the foot needs at `fastest` m/s (over the
   *   whole step); one under way changes its time by `hurry` s a second at most. It comes down half a
   *   stance ahead of the body, less `behind` s of its way (a runner lands nearer under the body than
   *   that), and `early` s of its way short of as far as the leg reaches, or it would hang there. It
   *   goes after a new spot at `aim` (1/s) half way through, quicker before and slower after, and is
   *   over it `over` of the way through: coming down, it no longer moves along the floor. A spot that
   *   changes takes the foot with it at `shift` m/s at the most: no step stops in mid-air. `push`: how
   *   quickly it goes off the floor. A foot the body has left behind goes after it in `late` s (on
   *   the move, in a step's own time), and the other one, if it is still in the air, is down within `drop` s or a run's own flight, the longer of
   *   the two, as far as a leg is quick enough: the body does not hang in the air.
   * - In the air: up and down at `raise` m/s at most, never lower than `clear` body heights (walkers
   *   clear the floor by 1-2 cm), the toes turning to where they should be at `roll` (1/s).
   * - Turning: the body turns up to `give` rad over a foot before the foot goes with it, on its ball at
   *   `spin` rad/s at most with the heel `turnHeel` rad up. Standing, a foot `turnStep` rad off steps round.
   * - The leg run out: straight from `straight` of its length (a hair short of locked), the heel comes
   *   up from `soft` of it on, at `rise` rad/s (no more than `jerk` rad at once past that: sooner than
   *   that the foot leaves the floor), as far as `toes` rad; a foot out in front, the toes up to `heel`.
   *   Down from a jump on the balls of the feet, the heels come down at `landed` (1/s).
   * - The other foot: passing it, a foot goes round, `apart` foot lengths from middle to middle, from
   *   `pass[0]` foot lengths ahead or behind to `pass[1]`, at `round` m/s. Running across the body
   *   the same leg goes on passing in front, until `across` of the way is ahead or back.
   */
  footing: {
    go: 0.5,
    still: 0.35,
    first: 0.7,
    stride: 1.1,
    quickest: 0.12,
    fastest: 9,
    hurry: 0.4,
    behind: 0.025,
    early: 0.02,
    aim: 14,
    over: 0.96,
    shift: 4,
    push: 0.6,
    late: 0.16,
    drop: 0.08,
    raise: 6,
    clear: 0.012,
    roll: 20,
    give: 0.5,
    spin: 14,
    turnHeel: 0.12,
    turnStep: 0.35,
    straight: 0.995,
    soft: 0.97,
    rise: 14,
    jerk: 0.15,
    toes: 1.1,
    heel: 0.25,
    landed: 30,
    apart: 0.33,
    pass: [1.1, 0.5] as [number, number],
    round: 3,
    across: 0.2,
  },
  /**
   * Nobody waits flat-footed with a ball in play: an AI player standing in the ready stance takes
   * small steps on the spot, one foot then the other, a pair about `hz` times a second (each at
   * their own tempo, `loose.tempo`), each foot `reach` body heights forward or back of where it
   * stands and `lift` body heights off the floor, over `dur` (s). Not your own body (your eyes
   * ride on it), nor in a set's stance or a cover's crouch. Cosmetic only, decision record 0008.
   */
  rhythm: { hz: 1.4, reach: 0.012, lift: 0.018, dur: 0.14 },
  /**
   * The two-arm swing of a jump. On the plant the arms go back behind the hips: `backStanding` (rad from
   * hanging straight down) for a standing jump, up to `backRun` after a run-up of `fullRun` (m/s) or more,
   * within `backTime` (s). From `upStart` (s) after the plant began they swing down past the hips and up in
   * front to `top` (rad) over `upTime` (s), so after a full load they pass the shoulders about as the feet
   * leave the floor. `radius` is the hand's distance from the shoulder, in body heights. From watching
   * approaches, not from a measurement.
   */
  jumpSwing: { backStanding: 0.45, backRun: 1.2, fullRun: 3.5, backTime: 0.08, upStart: 0.1, upTime: 0.3, top: 2.75, radius: 0.3 },
  /**
   * Hand shapes (rad). `knuckle` and `mid` curl the four fingers at their two joints, `spread` fans them
   * apart (the index and the little finger take all of it), `cup` bends the outer fingers further at the
   * knuckle than the inner ones (a ball curves away sideways too), `thumbOut` opens the thumb away from the
   * fingers and `thumbCurl` bends it in towards the palm. `rate` is how fast a hand changes shape (1/s).
   *  - relaxed: a loose hand, running or waiting.
   *  - firm: flat with the fingers apart: a block, a hand drawn back to hit.
   *  - onBall: laid round the ball for a spike, a set or a block touch. Solved for a ball 21 cm across
   *    under a palm 3 cm thick: the knuckles bend to bring the fingers down onto the surface, the middle
   *    joints to keep them on it.
   *  - passFist, passWrap: a forearm pass's clasp (`pass.clasp`), the most common grip in coaching
   *    material: one hand makes a fist turned thumb up, the other closes round it, the thumbs side by
   *    side on top (improveyourvolley.com, "Volleyball Hands"; the Saskatchewan Volleyball Association's
   *    forearm passing booklet: thumbs parallel, pointing at the floor). The fist is tight, the
   *    fingertips folded back to the palm, so nothing sticks out sideways into the other hand; its thumb
   *    lies along the top of it instead of across the fingers. The other hand's palm lies on the folded
   *    fingers and its fingers go round the front of the fist, over the knuckles, and its thumb in
   *    towards the fist's. Interlaced fingers are the grip coaches warn against (a hard ball on them
   *    hurts, and they turn the forearms off flat), so the fingers never lie between each other.
   *  - set: a hand set on the ball, cupped round it from its side: the fingers spread wide up its side
   *    and back, the thumb opened away from them and curled in under it, pointing at the eyes. Solved
   *    like onBall: every fingertip and the thumb's on the ball's surface, the palm off it.
   *  - window: a setter's hands waiting for the ball: the set's shape, a little more open.
   *  - release: a set pushed out: the fingers straight and wide open, the thumb still out ("the
   *    fingers are wide open", Volleyball Canada's high-ball setting skill sheet).
   *  - block: a block's hands: straight, the fingers spread wide and the thumb out towards the other
   *    hand's, so a hand is as wide as the simulation's (`BLOCK.handWidth`, thumb tip to little
   *    fingertip) and the thumbs are its gap apart (Volleyball Canada, blocking: "hands wide open"). As
   *    far open as a hand goes: photographed at full spread, men's thumbs are 54 degrees off the index
   *    finger, and the index finger 65 off the little one (Erdogan and Bakirci 2023).
   *    Drawn in the "firm" shape, a hand was half that wide and a ball's width showed between the
   *    thumbs where the simulation's hands stop it.
   */
  // (serve: a serving hand, flat and open, the fingers spread wide; serveBall: the same hand on the ball, laid a little round it)
  hand: {
    relaxed: { knuckle: 0.35, mid: 0.5, spread: 0.05, cup: 0, thumbOut: 0, thumbCurl: 0.15 },
    firm: { knuckle: 0.04, mid: 0.06, spread: 0.2, cup: 0, thumbOut: 0.2, thumbCurl: 0.05 },
    onBall: { knuckle: 0.59, mid: 0.25, spread: 0.2, cup: 0.11, thumbOut: 0.5, thumbCurl: 0.3 },
    passFist: { knuckle: 1.5, mid: 1.9, spread: 0, cup: 0, thumbOut: -0.4, thumbCurl: 0.1 },
    passWrap: { knuckle: 1.05, mid: 1.03, spread: 0, cup: 0, thumbOut: -0.4, thumbCurl: 0.3 },
    set: { knuckle: 0.51, mid: 0.8, spread: 0.3, cup: 0.15, thumbOut: 0.94, thumbCurl: 1.04 },
    window: { knuckle: 0.4, mid: 0.25, spread: 0.34, cup: 0.1, thumbOut: 0.6, thumbCurl: 0.6 },
    release: { knuckle: 0.14, mid: 0.24, spread: 0.36, cup: 0.04, thumbOut: 0.7, thumbCurl: 0.1 },
    block: { knuckle: 0.02, mid: 0.04, spread: 0.65, cup: 0, thumbOut: 1, thumbCurl: 0.6 },
    serve: { knuckle: 0.02, mid: 0.06, spread: 0.55, cup: 0, thumbOut: 0.9, thumbCurl: 0 },
    serveBall: { knuckle: 0.32, mid: 0.16, spread: 0.55, cup: 0.06, thumbOut: 0.9, thumbCurl: 0.1 },
    /**
     * one hand under a ball (the one-hand set): spread, the fingers curled up round its underside, the
     * pads of the three long fingers on it, the thumb and little finger round its sides
     */
    oneHand: { knuckle: 0.65, mid: 0.95, spread: 0.5, cup: 0.15, thumbOut: 0.7, thumbCurl: 0.45 },
    rate: 18,
    /**
     * A hand at rest: each finger hangs this much (rad) more curled than the one before it, from the index to the little one.
     * On a set's ball each finger finds it: from where the shape above has it, it bends on or gives until the pad (`padAt` of its length,
     * `pad` of its thickness deep: a fingertip flattens) lies on the ball, between `least` and `most` rad over its
     * three joints together, shared `share` between them; the last two go no more than `back` rad back past straight (a fingertip pressed
     * on a ball bends back a little). Looked for in steps of `step`. A palm this near the ball (m: all of it, none) has its fingers on it.
     */
    cascade: 0.11,
    padAt: 0.95,
    pad: 0.8,
    give: { least: -0.9, most: 1.5, step: 0.15, share: [0.45, 0.35, 0.2] as const, back: 0.14 },
    touch: [0.035, 0.1] as const,
  },
  /**
   * What moves under the skin (src/character/muscles.ts). `out`: how far (body heights) each muscle stands out when it is as short as it
   * gets: about 6 mm, a few per cent of the limb. A biceps does from `biceps[0]` to `[1]` rad of bend at the elbow, a triceps as it straightens
   * (`triceps[1]` down to `[0]`) with the arm up (all of it at `triceps[2]` rad), the front of the thigh over a bent knee (`quads`), the
   * calf with the toes pointed (`calf`). `shake`: a landing shakes the legs' soft parts, `per` of a full muscle for each m/s
   * stopped, `hz` times a second, dying down by `damp` of critical. By eye; the soft tissue of a thigh rings at
   * 10 to 20 Hz after a heel strike, drawn at the low end so that it can be seen at 60 pictures a second.
   */
  muscle: {
    out: { biceps: 0.0034, triceps: 0.0026, quads: 0.0032, calf: 0.0036, elbow: 0.0044 },
    elbow: [0.35, 1.7],
    biceps: [0.4, 2],
    triceps: [0.15, 1.1, 2],
    quads: [0.25, 1.5],
    calf: [0.1, 0.8],
    shake: { per: 0.22, hz: 10, damp: 0.16 },
  },
  /**
   * What a forearm and a wrist do (rad), for a setter's elbows to go where they can (src/character/swivel.ts). `turn`: the forearm from
   * all the way palm up to all the way palm down (supinated 80 to 104 degrees, pronated 75 to 85: goniometry of healthy adults,
   * PMC6555111); `back`: the wrist from bent over to bent
   * back (70 degrees on its own, 77 here with a ball pushing it); `side`: from the thumb's side to the little finger's (26 to 29 degrees, 39: PMC6535937). Within them an elbow goes
   * where the movement has it: round to somewhere else costs it `style`, and somewhere else than a frame ago `steady`, against the
   * square of how far out of range a joint is, and at `stop` a forearm turns no further. It is looked for up to `most` either way, in `looks` steps
   */
  armRange: {
    turn: [-1.6, 1.4] as const,
    back: [-1.2, 1.42] as const,
    side: [-0.45, 0.65] as const,
    stop: [-1.8, 1.53] as const,
    style: 0.012,
    steady: 0.06,
    most: 1.3,
    looks: 8,
  },
  /** how far (rad) the trunk bends away from the hitting arm at contact, lifting the hitting shoulder */
  reachTilt: 0.36,
  /** a spiking palm meets the ball this far over the top of it (0 = square behind the line it leaves on) */
  palmOverTop: 0.3,
  /**
   * How far (rad) a shoulder girdle may turn beyond its shrug to bring the arm to a block's hands
   * where the simulation has them: the shoulder blade lifts and slides forward, moving the shoulder
   * joint up to about 8.5 cm. The simulation pivots its arms at a shoulder lifted to the athlete's
   * standing reach and leaned into the press; the drawn shoulder sat lower and further back, and
   * the drawn hands stopped 4.5 cm short of the simulation's (6.8 cm in first person).
   */
  reachShoulder: 0.55,
  /**
   * A block reaching to a side (the simulation's lean, `sideLean` in src/game/blockHands.ts): `hips`
   * of the lean bends at the hips and the rest at the chest, so the whole upper body goes over with
   * straight arms. `follow` (1/s): how fast the drawn lean follows the simulation's, which is eased
   * already, so fast that the head goes with the hands. `letGoOut` (body heights): letting go of a
   * block, the hands come down this far outside the shoulders halfway down (straight down past a
   * shoulder, a folded elbow went into the net). Those were set by eye on rendered blocks. `wristOut` (m):
   * the wrist is this far out from under the hand's middle: an open thumb reaches further than the little
   * finger, and the two then end at the edges of the simulation's hand. `bend` (rad): a wrist goes no further back than this
   * (66 degrees, a wrist's own limit is 60 to 75) as the arms fold, in a block that went for a tip or hid its hands. The elbows come down
   * later than the hands then, and the palms stayed square to the net: bent back up to 143 degrees with the body a little turned
   * (MatusGib, 2027-01-01: on our own serve "your palms go back at a weird angle").
   */
  blockPose: { hips: 0.6, follow: 90, letGoOut: 0.12, wristOut: 0.01, bend: 1.15 },
  /**
   * A tip's or a roll shot's hand from your own eyes (the drawn body has `HIT_FORM.soft`): up at the ball within `up` s of the tap and
   * waiting, the wrist laid back by `laid` (rad); after it the hand `stays` s, going on `after` (up, ahead: body heights), then `falls`;
   * the wrist goes over in `wrist` s, a little for a tip and right over the ball for a roll (rad). In both views: a tip's ball is met by
   * the finger pads, this share of the hand up from the wrist (`pads`), and a soft hand is behind the ball and `under` its middle
   * by this much (a spike's is over it: `palmOverTop`)
   */
  softHand: {
    pads: 0.82,
    under: 0.5,
    up: 0.13,
    laid: 0.3,
    stays: 0.12,
    falls: 0.24,
    after: [0.01, 0.03] as [number, number],
    wrist: 0.12,
    tip: 0.25,
    roll: 1.05,
  },
  /**
   * A joust's hands (src/game/joust.ts): they lie on the ball for as long as the simulation has it held. Where a palm is
   * on it, from its middle: `out` to its own side with two hands, up (`y`) and back towards the body (`z`). At first
   * `under` and behind it; from `turn` (the share of the hold) whoever wins it turns the hands over the top (`over`), whoever loses is
   * bent back (`back`), a sweep goes round to the ball's inner side (`sweep`: `in` from the middle of the court), and a ball
   * carried is in a palm below it (`carry`). The fingers point up, and ahead by `ahead` once the hand is over. They
   * are up there `up` s after the buttons. After it, `follow`: how far (m) they go on with the push, a sweep or against
   * a lost one, over `time`; the hands let go from `off[0]` to `off[1]` s after
   */
  joust: {
    up: 0.12,
    out: 0.55,
    under: { y: -0.35, z: 1 },
    over: { y: 0.8, z: 0.5 },
    back: { y: -0.1, z: 1 },
    sweep: { in: 0.95, y: 0.2, z: 0.45 },
    carry: { y: -0.8, z: 0.6 },
    turn: [0.35, 1] as [number, number],
    ahead: 0.7,
    follow: { won: 0.24, down: 0.8, sweep: 0.4, lost: 0.14, time: 0.18 },
    off: [0.08, 0.34] as [number, number],
    elbow: [0.75, -0.55, -0.3] as [number, number, number],
  },
  /**
   * A blocker's hands on a tip they hit down (`BLOCK.slam`), `out` to their own side of it with two. How far round it from behind
   * (degrees: 0 the palm straight behind it and the fingers up, 90 on top of it and the fingers ahead): they get there at `round[0]`, are at
   * `round[1]` by the time it leaves (`turn` s; only `least` of the way for a ball level with the fingertips, all of it `room` m under
   * them) and wrap over to `round[2]` after it, fingers down. They go on `follow.down` m with it and `follow.over` m on, over `time`, no
   * lower than `tape` m over the net. The trunk folds `crunch` rad with them, over `fold` s. They are the falling-apart block's again from `off[0]` to `off[1]` s after
   */
  slam: {
    up: 0.1,
    out: 0.5,
    round: [10, 70, 112] as [number, number, number],
    turn: 0.07,
    least: 0.45,
    room: 0.18,
    follow: { down: 0.4, over: 0.1, time: 0.12 },
    tape: 0.08,
    crunch: 0.24,
    fold: [0.12, 0.4] as [number, number],
    off: [0.1, 0.26] as [number, number],
  },
  /** a pass meets the forearms this far up from the wrists (fraction of the forearm); forearm thickness in body heights */
  platformContact: 0.42,
  forearmRadius: 0.018,
  /**
   * Hands and forearms are put where the ball is going, and wait: they start to move `from` seconds before
   * it arrives and are there `by` seconds before. The arrival is looked for up to `horizon` (s) ahead in
   * steps of `step` (s). A passer on the run is taken to run on for `runs` s more.
   */
  meet: { from: 0.5, by: 0.16, horizon: 0.7, step: 1 / 60, runs: 0.2 },
  /**
   * The hand set, as the body shows it (issue #132). What a coach looks for, from the ball's arrival to
   * the release: the hands up early in a window above the forehead, wrists cocked back, thumbs and index
   * fingers making a triangle; the ball sinks into the hands and the wrists and elbows give; then the
   * legs, arms and wrists extend together towards the target: up and back with an arched back for a back
   * set, short and sharp for a quick. Cosmetic only (decision record 0008): nothing here moves the ball.
   * The numbers are from coaching material and from watching setters frame by frame, by eye, not measured.
   */
  set: {
    /**
     * The window: the ball the hands are shaped round, before the real one is near, sits `up` and `fwd`
     * (body heights) from the middle of the shoulders: the hands just above and in front of the forehead.
     * The hands come up into it over `raise` (s) from the moment the set is on (an AI setter's 0.4 s
     * before the touch), yours over `raiseYours` (s) from your press: you press as the ball arrives, and
     * the hands must be on it by then. On the way up they pass out in front of the face, a quarter of
     * `out` (body heights) at most.
     */
    window: { up: 0.23, fwd: 0.07, raise: 0.17, raiseYours: 0.09, out: 0.32 },
    /**
     * Your body gets ready for a ball that is yours to set before you press: from `from` to `by` (s) before it is at your hands
     * you come up out of the crouch over your feet, the right one ahead, and your hands rise to the chest, open and a ball apart,
     * no higher: up at the forehead they stood between the camera and the ball you are timing. (It stood as it
     * was until the press, and then everything happened at once.) On the way up, a setter's in a jump too, the
     * hands are `open` (1/s) as soon as the palms turn to the ball: pointing on along the forearms, the
     * fingers of the two crossed in front of the mouth. In a dump the hand that plays it starts up `reach` (s) before the ball.
     */
    ready: { from: 0.75, by: 0.3, rate: 7, open: 9, reach: 0.22 },
    /**
     * Where the palms sit on the ball, in the body frame (out towards the hand's own side, up, forward)
     * from the ball's centre, and the way the fingers lie (`fingers`, laid flat on the ball from there):
     * each hand at the ball's side, low and a little behind it, the wrists about a ball's width apart
     * (Volleyball Canada's photographs of national-team setters on the ball), the palm facing in, up
     * and a little forward; the fingers spread up round its side and back, the thumbs in under it,
     * pointing back at the eyes. The thumbs and index fingers make the triangle ("the window") the
     * setter sees the ball through, each pair a few centimetres apart ("about two inches", Volleyball
     * Magazine). Only the fingers touch: the palm stays `off` (m) off the ball, the fingers curled onto
     * it (the `set` hand shape). As the ball loads (the give, below, or your catch) the palm's place
     * moves by `load`: in towards the middle and down, the ball sinking between the wrists until the
     * thumbs under it are lower than the wrists, the wrists cocked further back. That stretch is what
     * the set springs from: the ball stretches the finger and wrist flexors as it is stopped and they
     * recoil to push it (Maessen and Holt; the stretch-shortening of the wrist in skilled setters,
     * Ozawa et al. 2021, Sports Biomechanics). Fitted to those marks on the posed hands, not measured
     * on a setter.
     */
    palm: {
      at: [0.71, -0.43, -0.28] as const,
      fingers: [-1.18, 1, -0.66] as const,
      off: 0.02,
      load: [-0.1, -0.12, 0.08] as const,
    },
    /**
     * Further down on the way up the hands are not cocked back yet: on film the wrist is at 151 degrees as the movement to the ball starts and
     * 126 as the ball gets to it (Ridgway and Wilkerson 1986, table 1). From `from` to `below` m under the touch they are as far from the palm's
     * place on the ball as this: the palms more behind it, the fingers up and not back at the face (`at`, `fingers`: added to `palm`'s).
     */
    early: { from: 0.05, below: 0.32, at: [0, 0.3, -0.5] as const, fingers: [0.3, 0, 0.85] as const },
    /**
     * The wrist after the touch. On the ball it is cocked well back (the palm's place above does that);
     * the push unwinds it part of the way and turns the palm to where the ball went: up and forward
     * for a front set ("the palms are facing up and forward", Volleyball Canada's high-ball sheet;
     * "palms face the target", Steps to Success), up for a back set, only `backFace` of the ball's way
     * back in it ("a focus on pushing the fingers backwards", Volleyball Canada's 73 sheet). Never
     * past straight ("the wrist joint did not flex past the anatomical position of extension": film of
     * a national-team setter, 10 sets each of a high, a medium and an "A" ball, Maessen and Holt,
     * Dalhousie University), and bent back no further than `max` (rad) from the arm's line, `max[0]`
     * for a front set, `max[1]` for a back set (on film, from the side, the wrist is 138 degrees as the ball leaves a front set and
     * 143 a back set, so bent back about 40: Ridgway and Wilkerson 1986, seven setters at 200 frames a second; `quick` for the
     * shortest set, whose arms stay short). The palms
     * turned `inward` (of a palm's facing) towards each other, never away: the hands turned away from
     * each other is "a common mistake" (Volleyball Canada). Not a flick over: that is a lift.
     */
    wrist: { backFace: 0.5, inward: 0.3, max: [0.88, 1.12] as const, quick: 1.06 },
    /**
     * The give: the hands meet the ball `give` (m) above where it is touched and come down with it over
     * the last `giveLead` (s), loading it (the palm's `load`, above). A real touch lasts a few
     * hundredths of a second: the AI's ball leaves on the frame it arrives, so the give is drawn on its
     * way in.
     */
    give: 0.045,
    giveLead: 0.06,
    /**
     * The way up to the ball (the two-hand set's own; a first ball has `give`). The hands do not go up and wait: they are on their way
     * up all the while it comes down. On film (Ridgway and Wilkerson 1986, figures 1 to 4, put through this body's arms) the
     * hands start between the chin and the forehead 0.18 to 0.3 s before the ball is there, the elbows at 101 degrees, and come up 17 to
     * 50 cm to it while the elbows open to 142; they still rise at 2 m/s as it gets to them (Ridgway, Hay and Gench 1985; 0.25 a quick,
     * 0.76 a medium ball, 2.06 a high one in Maessen and Holt 1986). So, back from the touch: `speed` (m/s) and `more` for each second before it
     * (m/s2), reached within `ease` s. They start `ahead` m further out in front for each metre they are below, and come in over the
     * forehead (47 cm ahead of the shoulder at first). The numbers are fitted between those, not one setter's.
     *
     * The ball pushes them back from `meets` s before the touch, `back` m, and by the time it turns they go up again at `spring`
     * m/s: the stretch and the recoil of the finger flexors (Maessen and Holt). The ball sinks 2.8 cm (a high
     * ball) to 7 (a quick) on film, most of it into the fingers.
     */
    rise: { speed: 0.9, more: 6, ease: 0.02, ahead: 0.6, meets: 0.05, back: 0.018, spring: 0.7 },
    /** the elbows open out as it sinks in, by this much of the way they point: that is what bends the wrists back under it. By eye */
    elbowsOpen: 0.38,
    /**
     * The push: the hands go `reach` (m) along the way the ball left, from `reach[0]` for the slowest set
     * (`slow` m/s off the hands, a quick) to `reach[1]` for the fastest (`fast` m/s, a high ball to the
     * outside), over `push[0]` to `push[1]` (s), fastest at the start. A back set's arms go up over the
     * head (`backUp`: how much of the way back the arms take; the arched back does the rest). The hands
     * push out from each other as they go (they closed in as it loaded): each finishes `spread` (m)
     * further out than it touched (the wrists: `wrist`, above), the wrists
     * `straight` of the arm's length from the shoulder at least, on a set as long as
     * `straightFrom[1]` and more (from nothing at `straightFrom[0]`): a long set always ends on long
     * arms, a quick on short ones.
     */
    reach: [0.125, 0.3] as const,
    straight: 1,
    straightFrom: [0.4, 0.9] as const,
    push: [0.05, 0.12] as const,
    slow: 4.5,
    fast: 8,
    backUp: 0.8,
    /** ...the fingers over after the ball, back and a little in (out, up, ahead) */
    backFingers: [-0.35, 0.4, -1] as const,
    /** ...and the palms turned this much more towards each other (share of `wrist.inward`): side by side over the head they would face away */
    backInward: 0.4,
    /** ...and go this much further than a front set's: on film the shoulders turn 83 degrees in a back set, 62 in a front one (Ridgway and Wilkerson 1986, table 2) */
    backReach: 1.34,
    /**
     * ...the elbows ahead of them, not out to the sides: on film the forearms go from 62 degrees up, the way the ball is to come off a front set, to
     * 80 at the touch and 93 as it leaves, over upper arms that still point 23 degrees ahead (Ridgway and Wilkerson 1986, table 1). The way
     * the elbows point by the end of the push (out, up, ahead), for the plane the arm bends in to be the film's
     */
    backElbows: [0.5, -0.5, 1] as const,
    /** ...and they stop at this share of their length, shoulder to palm: on film a back set leaves the elbows at 153 degrees, a front set at 160 (Ridgway and Wilkerson 1986) */
    backArms: 0.95,
    /** ...and a back set that goes up at all ends on arms at least this long, shoulder to wrist: 150 degrees at the elbows, not folded out to the sides */
    backLong: 0.965,
    spread: 0.07,
    /**
     * How the push goes: the hands have the ball for `dwell` s (a quick, a high ball; 0.049 s on film for a front set, 0.061 a back
     * set), in which they go `share` of the way, gathering speed from `from` of what they have as it leaves (on film it is half, 3.47 m/s as it
     * turns and 7.07 as it leaves: Ridgway, Hay and Gench 1985; but the ball turns in no time here, and they are to go with it); then they run
     * out, slowing all the way. The wrist goes over `wristLag` s after the arm starts and takes `wristTime` (s): the joints go "in an
     * overlapping type of sequence" (Maessen and Holt 1986). How far apart is by eye.
     */
    send: { dwell: [0.035, 0.045] as const, share: 0.85, from: 0.8, wristLag: 0.005, wristTime: 0.08 },
    /**
     * Coming down the arms are let go, not put down: they fall towards where they hang as a damped spring with no overshoot, `fall` (1/s)
     * stiff. Read off a coach's sets on film (26 from the front, 12 from the side; `tests/setFlow.test.ts`): the elbows go from 150 degrees to
     * 117 in 0.2 s and to 100 in 0.27, the hands down at 1.5 to 2.5 m/s. It is done `fallEnds` s after it starts.
     */
    fall: 5.7,
    fallEnds: 0.82,
    /** ...and where they hang changes at this rate (1/s): in the air, landing, standing */
    hangs: 10,
    /**
     * Before that the arms stay up `hold` (s, each set somewhere in the range). The set is over for the body `tail` (s) after the
     * touch (longer than the slowest push, hold and fall together). A set from the floor (`floor`) hardly holds them at all: its hands
     * stayed up with the palms open after the ball, held like a pose (MatusGib, 2026-12-05: the palms stay "flared out for an
     * extended period"), and on film they are on their way down at once.
     */
    hold: [0, 0.1] as const,
    floor: { hold: [0, 0.04] as const },
    tail: 1.1,
    /**
     * Letting go on the way down: the wrist is handed back from the set's path to the arm's own pose
     * over the last part of the way down, from `letGo.ik` of it; the hand's set facing is let go
     * `letGo.hand` times as fast as the arms come down (the hands turn loose before the arms are down).
     * The fingers open into the release shape `open` times as fast as the push (open before the arms
     * are long: "the fingers are wide open", Volleyball Canada), and hang loose again `letGo.fingers` times as fast as they come down. By eye.
     */
    letGo: { ik: 0.85, hand: 1.4, fingers: 2 },
    open: 1.5,
    /**
     * A ball that leaves the hands with less than `liftBelow` of its speed going up was not pushed (a
     * lift: it drops out of the hands): the arms do not go after it, they just come down.
     */
    liftBelow: 0.2,
    /**
     * The legs: the hips sit `sit` (body heights) lower under the ball, then the legs straighten with the
     * arms: from `drive` (s) before the touch, `driveShare` of the way by the touch (the ball is played
     * at the top of a body nearly up: the elbows are bent on it, not reaching), and on a long set the
     * heels come up `heel` (body heights). Your own set loads into the legs as well: `absorb` (body
     * heights) lower by the push.
     */
    sit: 0.045,
    drive: 0.18,
    driveShare: 0.65,
    heel: 0.022,
    absorb: 0.012,
    /**
     * Off the net the set is longer and the legs send it: from `from` m off it the hips sink up to `sit` (body heights) lower, all of it
     * `full` m off (on film the knees of a high set outside are bent to 141 degrees at the lowest and 170 as it goes: Ridgway, Hay and
     * Gench 1986; 115 to 150 in Ridgway and Wilkerson's setters). They go down with the ball: from `wait` of it `sink` s before the touch
     * to the whole as the drive begins, one movement down and up. A setter stood in the crouch for a quarter of a second.
     */
    deep: { from: 2, full: 5, sit: 0.035, wait: 0.75, sink: 0.42 },
    /**
     * After the touch the legs finish their drive `legsSlow` times as long as the arms' push (the legs
     * are slower than the arms). With the heels up the hips rise `heelHips` of the heels' lift: a hair
     * short of straight, the knees never lock. A heel goes up and down at `heelRate` (1/s), the foot
     * pivoting on its ball. By eye.
     */
    legsSlow: 1.3,
    heelHips: 0.9,
    /** the legs go this near to straight as a long set lifts the heels (`limbs.knee` for any other leg): on film the knees are at 170 degrees as a high ball outside leaves */
    knee: 0.992,
    heelRate: 25,
    /** down from a jump set the body is the landing's, all of it `landed` s after the feet are on the floor. By eye */
    landed: 0.08,
    /**
     * ...and the knees take it: the legs are a damped spring, `stiff` (1/s), that the fall runs into at its own speed (`sink`, setMotion.ts). Off a
     * 0.35 m jump set, 2.6 m/s, the hips sink 15 cm and are lowest 0.16 s after the feet are down, from `stand` (body heights) under
     * standing; `rate` (1/s) is how close the drawn body keeps to it. (They dropped the 16 cm in two hundredths of a second.)
     */
    land: { stiff: 6.3, stand: 0.035, rate: 70 },
    /**
     * The trunk: upright in the window, the chest up (`chest`, rad, back); on the push it leans `lean`
     * (rad) towards a long front set and the hips go `shift` (body heights) that way; a back set arches,
     * the spine `archSpine` and the chest `archChest` (rad) back, the hips `archHips` (body heights)
     * forward under it.
     */
    chest: 0.1,
    /** the spine a hair forward in the window (rad, negative is forward): over the ball, not leaning back to it */
    spine: -0.05,
    /** how fast the trunk follows the set (1/s): through the set, and quicker on the push, with the arms */
    bodyRate: [24, 45] as const,
    lean: 0.07,
    shift: 0.012,
    /** waiting, the hips are `behind` (body heights) the ball and go through under it with the legs' drive: on film the ball is met 19 cm ahead of the forehead (34 cm off it, 55 degrees up), and the weight goes over the front foot. The amount is by eye */
    behind: 0.02,
    archSpine: 0.15,
    archChest: 0.22,
    archHips: 0.035,
    /**
     * A set that does not go where the setter faces turns the whole body: "rotate her body as she sets,
     * not before she sets", "create power with rotation rather than with the back or shoulders" (Smarter
     * Volley, Technique Tuesday, 2023); "the setter's shoulders always point where the set will be
     * going" (The Art of Coaching Volleyball, 2019). Sets within `free` (rad) of the way they face turn
     * nobody; past it the shoulders come round by `share` of the way, `most` at most (rad: on the floor,
     * in the air). The hips have `hips` of it at the push and go on to `hipsAfter` of it in the finish.
     * Further round than `behind` (rad) the set is a back set, and it is the back that turns to it ("the
     * back now faces the target", Volleyball Canada, Setting the C set). Yours turns while the ball loads
     * in your hands (`load` of it by the push, `gather`ing pace), an AI setter's from the touch, for it picks on the
     * touch; the rest comes with the push over `time` (s), the chest `lag` (s) behind the hips. The
     * trunk leans `tilt` (rad) after it, the near shoulder down, and the hips go `over` (body
     * heights) that way. Then it comes back round over `back` (s). `flat`: a set hardly going anywhere
     * along the floor has no side to turn to (share of its speed). The amounts are by eye on rendered frames.
     */
    turn: {
      free: 0.06,
      share: 0.95,
      most: [1.15, 0.85] as const,
      hips: 0.55,
      hipsAfter: 0.75,
      behind: 1.8,
      load: 0.72,
      gather: 1.5,
      time: 0.15,
      lag: 0.02,
      tilt: 0.2,
      over: 0.018,
      back: 0.45,
      flat: [0.06, 0.16] as const,
    },
    /**
     * The feet: setting, the right foot is a little ahead of the left (`stagger`, body heights; the
     * setter's "right foot forward": it squares the body to the left antenna and keeps it off the net),
     * and the feet step to it once they are more than `step` (m) off, the right foot first, up to `stepBy`
     * (s) before the ball arrives (a step on the touch would be a setter who got there late).
     */
    stagger: 0.04,
    step: 0.06,
    stepBy: 0.12,
    /**
     * Getting to it: "beat the ball to the spot, square the shoulders to the target, and then set" (The Art of Coaching
     * Volleyball). From `still` s before the ball is at their hands a setter who is there stands still (the others in play
     * step on the spot). The steps into it are down `by` s before the touch, a foot's last one in `quick` s at the least, and none is begun
     * on the touch, but by one still running at `run` m/s or more. (It was stepped on: the last foot came down 0.07 s before it and the other one
     * went up.) `brakes`: a ball this share of their way on is one they are running to. By eye on film strips.
     */
    feet: { still: 1.1, by: 0.05, quick: 0.09, run: 2, brakes: 1 },
    /**
     * After a back set the head stays up and forward: it turns no more than `headTurn` (rad) after the
     * ball (setters do not watch their back set go).
     */
    headTurn: 0.35,
    /**
     * Where the setter looks. An AI setter who is there, in system, looks across the net at their middle while the pass is up
     * (the simulation has it read them: `AI.setterSees`), a glance from `from` to `until` s before the ball is at the hands, and
     * is back on the ball for the touch. No further off the net than `off` m, and slower than `still` m/s: on the run the eyes stay
     * on the ball. The head goes `share` of the way at `rate` (1/s), the eyes do the rest. Under a ball high overhead the eyes
     * do up to `eyes` rad of the looking up too: on film the head of a setter stays tipped back about 18 degrees through a front set,
     * and goes from 25 to 50 through a back one (`back`, rad more with the push: Ridgway and Wilkerson 1986). When it
     * looks across is our own: no study of a setter's own eyes was found.
     */
    look: { from: 1.05, until: 0.62, off: 2.2, still: 1, share: 0.75, rate: 16, eyes: 0.32, back: 0.42 },
    /**
     * Each set is a little different, and each setter has their habits (nobody sets the same ball the
     * same way twice: from watching a setter's warm-up). Within these shares of the value (0.25 = 25%
     * either way): how soon the hands go up (`raise`), how deep the legs sit, how far apart the hands
     * finish (`spread`), how high the heels come up (`rise`), the lean after a long set, how far the
     * arms go (`reach`) and how quickly they come down (`relax`). How far up the palms finish
     * (`wrist`, added to the palm's facing). In metres: how high the arms
     * finish (`high`), one hand higher than the other (`uneven`), the window (`window`, a habit), the
     * arms' way down (`down`, body heights). In seconds: one arm behind the other (`lag`). In radians:
     * the trunk turned after the ball at the finish (`twist`) and tipped to a side (`tilt`). As a share
     * of the window's elbow pole: how wide this setter holds the elbows (`elbows`, a habit); and how far down the hands come up from
     * (`sweep`, a habit: on film three of four sets come up from the chin, and one setter's hands are up over the forehead and wait).
     */
    vary: {
      raise: 0.25,
      sit: 0.3,
      high: 0.06,
      spread: 0.5,
      wrist: 0.15,
      lag: 0.002,
      rise: 0.4,
      lean: 0.35,
      reach: 0.12,
      relax: 0.2,
      uneven: 0.05,
      down: 0.05,
      twist: 0.12,
      tilt: 0.07,
      window: 0.015,
      elbows: 0.2,
      sweep: 0.25,
    },
  },
  /**
   * A set jump has no arm swing: on the plant the hands come up in front of the chest, close to
   * the body, and over `rise` (s) after the feet leave the floor they go up to above the forehead.
   * `rate` is how fast the arms follow (1/s). From watching setters, not from a measurement.
   */
  setJumpArms: { rise: 0.2, rate: 40 },
  /**
   * The one-hand set (CONTACT.oneHand), drawn: the net hand up beside the head under the ball
   * (`window`, of the height, from the shoulder: out, up, forward), the palm under and behind it
   * along the way it goes (`palm.front`: a push to the middle in front; `palm.back`: under and in
   * front of it, for the flick back over the head), the fingers pointing back (`fingers`: the wrist
   * cocked back, about 70 degrees). Then the arm goes on along the ball's way as a two-hand set's
   * does, without the hands parting. The other arm out to the court side at shoulder height for
   * balance (`free`, of the height, from the shoulder), and the trunk tipped `lean` rad away from
   * the net, the net shoulder lifted. From coaching (JVA, Art of Coaching, Steve Pike) and
   * Giannelli's back flick on film; the angles by eye.
   *
   * The dump at the top of a jump (`CONTACT.dump`) is the other hand's, the one away from the net
   * (the left, for a setter facing the left pin): `palm.dump` is behind the ball on the court side
   * and over it, to push it across and down, the fingers up and towards the net (`dumpFingers`).
   * No lean. It is pushed, not let go of: the hand goes `dump.reach` m on after the ball and the wrist goes `over` the top of it, the
   * palm down to their floor; the other hand is up `beside` (m) the ball, as for a set, until it has gone, and then drops in front of the
   * chest (`dump.free`). The same arm and hand shape as the one-hand set; the angles by eye.
   */
  oneHand: {
    window: [0.04, 0.45, 0.02] as const,
    palm: { front: [0.1, -0.85, -0.45] as const, back: [0.1, -0.85, 0.3] as const, dump: [0.8, 0.45, -0.2] as const },
    fingers: [0, 0.35, -1] as const,
    dumpFingers: [-0.5, 0.85, 0.1] as const,
    free: { out: 0.28, up: -0.03, fwd: 0.08 },
    lean: 0.22,
    dump: { reach: 0.17, over: 0.9, beside: [0.04, -0.02, 0.01] as const, free: { out: 0.09, up: -0.05, fwd: 0.19 } },
  },
  /**
   * A forearm pass, as the body shows it (src/character/passMotion.ts, issue #193). Cosmetic only
   * (docs/adr/0008): the simulation has met the ball and sent it on its way, and nothing here is read by it.
   *
   * The form is what coaches teach and what the best passers do. By the ball's speed it is three techniques,
   * and "skilled players use the three precisely" (Shindo, Hokkaido University, 2003):
   * - a slow ball is sent: the legs and the arms rise through it together, the weight goes forward;
   * - a medium one, a float: the arms stay still and the legs do it;
   * - a hard one is let in: the arms and the trunk give to it, the hips go back.
   * Three numbers in square brackets are those three (`kinds`); any ball in between is between them.
   * They are read off men's film, frame by frame: Ran Takahashi, Tomita, Miyaura, Otsuka and Ishikawa in
   * Japan's training camp and against Italy, Takahashi's own passing lesson, Erik Shoji, Aleksander Śliwka and
   * the Berlin Recycling Volleys, with the joint angles of college players on 200 frames a second film
   * (Ridgway and Hamilton, "The kinematics of forearm passing": elbows 172 degrees, the ball 7.3 cm up from the
   * wrists, 13 ms on the arms). "By eye" is read off that film. Times are seconds from the touch, lengths body
   * heights unless they say m, angles rad.
   */
  pass: {
    /** a ball is slow under `slow[0]` m/s and medium from `slow[1]`; hard from `hard[0]`, all of it from `hard[1]`; the body settles on which at `rate` (1/s) */
    kinds: { slow: [9, 14] as const, hard: [15, 23] as const, rate: 9 },
    /**
     * The dive's platform, which is not in this movement (diveMotion.ts has the body): a slow ball
     * (`firmFrom` m/s) is lifted `lift` m over `liftTime`, a hard one (`firmTo`) gives `give` m and is back
     * within `giveTime`; the arms hold for `hold`, then let go over `release`.
     */
    firmFrom: 6,
    firmTo: 14,
    lift: 0.09,
    liftTime: 0.2,
    give: 0.035,
    giveTime: 0.12,
    hold: 0.22,
    release: 0.2,
    /**
     * The base a passer waits in, still, before the ball is there: the feet `foot` out to each side (a
     * little wider than the shoulders for an easy ball, more than twice as wide for a hard serve), turned out
     * `toes`, one `ahead` of the other, the hips down `drop` more than standing and the trunk `lean`
     * further forward (`Athlete.low`), the hands low and apart in front of the knees (`ARM_KEYS.receive`),
     * nearly together for an easy one. The feet hop out there in `hop` s. `soon` is how
     * long before the ball your own body gets into it in third person (an AI passer is told by its brain,
     * `Athlete.low`), `near` (m) how close to you the ball has to come, and `fast` (m/s) how fast at you off
     * the net. A passer still shuffling to the spot is `moving` of the way down already; one that ran there
     * pulls up into the base: from `brake[0]` m/s down to `brake[1]` the last steps land wider and wider.
     * By eye; the widths measured off the frames.
     */
    base: {
      foot: [0.15, 0.2, 0.235] as const,
      toes: [0.15, 0.26, 0.32] as const,
      ahead: [0.085, 0.045, 0.025] as const,
      drop: [-0.02, 0.09, 0.13] as const,
      lean: [-0.06, 0.27, 0.32] as const,
      hop: 0.16,
      soon: 0.65,
      near: 1.25,
      fast: 3,
      moving: 0.6,
      brake: [4, 1] as const,
    },
    /**
     * The arms are late: they wait low, since a serve still moves, and swing out over the last `form` s
     * (0.08 to 0.15 on film; two numbers: a hurried platform's, an early one's). An easy ball's are together
     * sooner (`easy`), and come up under it with the legs.
     */
    form: [0.09, 0.16] as const,
    formEasy: 0.24,
    /**
     * A platform the ball beats there is `late` of the way out at the least as it is hit, the rest a moment
     * after; the body goes to where the ball will be, and was, at `follow` (1/s), never in one frame.
     * It is there before the arms are: a passer waiting low starts under the ball `reads` s before it comes
     * and takes `settle` to get there. Under an easy ball it takes until he goes up again (`send.from`): down and up is one
     * motion, nobody sits and waits for a ball (MatusGib, 2026-12-22). With less time than `settle` he hurries, so that he is there
     * when the ball is (the drawn body is `lag` s behind where it is going), but all of the way takes him `hurry` s at the least (`hurryRun` on the run).
     */
    late: 0.7,
    /**
     * An AI defender's arms are off to a hard ball `from` s before it is there, up to `most` of the way without the press: a
     * spike flies 0.28 s and is pressed for 0.06 s before the touch, and a defender goes with the hitter's arm, sooner than
     * that (one just out of reach is reached for all the same). Yours go when you press: what you see is what you timed.
     */
    early: { from: 0.2, most: 0.85 },
    follow: 25,
    reads: [0.68, 0.5, 0.42] as const,
    settle: [0.5, 0.42, 0.24] as const,
    hurry: 0.15,
    hurryRun: 0.27,
    lag: 0.045,
    /** a ball that looks like coming in high is waited for low, from `stay[1]` s before it until `stay[0]` */
    stay: [0.1, 0.24] as const,
    /**
     * Where the ball is sent, for the platform to face before it goes: the setter's spot
     * (`SETTER_TARGET`). A pass is a mirror: its face is halfway between the way the ball comes and the
     * way it goes, no flatter or steeper than `face` (its rise).
     */
    face: [0.32, 0.86] as const,
    /**
     * The trunk (forward): `trunk[0]` over a ball met low, `trunk[1]` over one at the waist, `trunk[2]`
     * back from one at the chest, by the height it is met at (`heights`). The hips go down as far as the
     * straight arms need (`drops`: the least and the most) and as far back or ahead (`hips`). It is a sit, not
     * a stoop: `hinge` of the lean is the pelvis tipping over the thighs, so the back stays flat. In first
     * person you lean only `eyes` of it: the lens rides in the head, and looking down it must not run ahead of
     * your own chest.
     */
    trunk: [0.66, 0.42, -0.1] as const,
    hinge: 0.62,
    eyes: 0.68,
    heights: [0.34, 0.5, 0.68] as const,
    drops: [0.03, 0.215] as const,
    hips: [-0.175, 0.07] as const,
    /** a ball at the shins: from `height[0]` down to `height[1]` the trunk goes `lean` rad further over and the hips `drop` lower than any other ball takes them */
    low: { height: [0.38, 0.2] as const, lean: 0.36, drop: 0.08 },
    /**
     * The arms at the touch, a share of their full length: elbows 172 degrees (measured). With the shoulders
     * nearer than that takes, the ball is met further up the forearms instead, by `up` of one at most. It lies
     * between the two of them, their bones `between` to each side of its middle there.
     */
    straight: 0.992,
    up: 0.35,
    between: 0.024,
    /**
     * A ball outside the body (m to its side). Up to `reach` the arms and shoulders do it: the hips slide
     * `slide` of the way, the near knee bending. Further, the near foot steps out under it and the hips go
     * over it, `most` m at most, the far leg run out straight. From `from` to `full` m the trunk tips `away`
     * from a ball at the waist and over (`over`) one at the shins (`shin`, the heights it goes from the one to
     * the other), and the chest turns `turn` of the way to it. The shoulders tilt with the platform by `tilt`,
     * up to `tiltMax`: the far one drops ("ball on your left side, drop your right shoulder"), so the
     * platform faces in, to the setter. A ball further out than two arms reach from there is gone after: the hips up to
     * `far.hips` body heights more, over the near foot, and the trunk then as much more as it takes, `far.tip` rad at most.
     * A hard one is lunged at, unless it is down at the shins: the hips go only `after` of the way on past `reach` and stay inside the
     * near foot (else its knee is out past it), the trunk goes over the thigh first and the hips `far.lunge` as far after it.
     * Beside a ball at the waist the hips go down `tall` at the most. On the run they go `run` less of the way out.
     */
    outside: {
      reach: 0.3,
      slide: 0.35,
      after: 0.65,
      most: 0.5,
      from: 0.1,
      full: 0.5,
      away: 0.24,
      over: 0.16,
      shin: [0.2, 0.34] as const,
      turn: 0.75,
      turnMax: 0.9,
      tilt: 0.9,
      tiltMax: 0.42,
      far: { hips: 0.12, lunge: 0.6, tip: 0.5 },
      tall: 0.12,
      run: 0.5,
    },
    /**
     * The step out: how long it takes (s), how long before the ball it starts, how far short of the ball the
     * foot lands to the side of it and how far `behind` it (and at the most behind himself), its `toes` and knee
     * turned out (rad), so that the arms have room in front of the thigh, how high it is lifted, and how far off its place (m) a foot has to be to step at all;
     * it comes in again, for him to stand up over, `back` s after the touch, and `home` s is what that takes. The body never goes
     * further from a foot than the `leg` (this share of its length) is long: the far one is pulled along the floor after it.
     * To a ball at the shins the foot lands `low` short of it instead: that one is played inside the knee, not over the thigh.
     * Down low on the run a foot swings through `skim` of its height off the floor: there is no room for more under the hips.
     * Run into, the steps are short, a foot no further than `trail` body heights behind the hips. No foot leaves the floor in the
     * `last` s before the ball (less and less of that as the run is `straight` ahead, from the first cosine to the second), the feet
     * end no more than `wide` body heights apart, and the body has stopped `brakes` s after the touch
     */
    step: {
      time: 0.17,
      before: 0.3,
      short: 0.12,
      low: 0,
      behind: [0.42, 0.05] as const,
      toes: 0.6,
      lift: 0.03,
      off: 0.07,
      back: 0.42,
      home: 0.28,
      leg: 0.985,
      skim: 0.3,
      trail: 0.26,
      last: 0.18,
      straight: [0.75, 0.95] as const,
      wide: 0.58,
      brakes: 0.06,
    },
    /**
     * An ankle bends no further than `bend` (rad, the shin forward over the foot): from there on the heel comes up, at `rate`
     * (1/s), `most` (rad), or `sat` on the floor with no weight on it. The foot follows at `foot` (1/s).
     */
    ankle: { bend: 0.66, most: 1.1, sat: 0.3, rate: 24, foot: 35 },
    /**
     * The shoulders of a platform: rounded forward (`round`), the one away from the ball pulled down (`far`). With the arms
     * out to a side the near one goes `back` (rad, at most) and the other further `ahead`, at `rate` (1/s), until both arms
     * are as long as each other: else the near elbow folds.
     */
    shoulders: { round: 0.3, far: 0.16, back: 0.55, ahead: 0.3, rate: 25 },
    /** the elbows bend away from the platform's face, and this much out to their own side: the crooks of the arms face up, both arms nearly straight */
    elbowsOut: 0.3,
    /**
     * The hit. What pushes the arms is the ball's change of momentum (0.27 kg times the change of its
     * velocity): about 4 N s for a free ball, 6 a float, 8 a jump serve, 9.5 a hard spike (`full`). A
     * body is not a wall: the arms weigh least and go first and furthest, then the trunk, then the hips.
     * Each is knocked `size` and is furthest gone at `at` s:
     * - `arms` (rad): turned back about the shoulders, the way the platform faces away from; `power`
     *   keeps a soft ball's knock small.
     * - `trunk` (rad for each N m s): turned by the push's own leverage about the hips. A ball met high
     *   turns it back; one low and in front folds it forward.
     * - `hips` (m): pushed back; `sink` (body heights): the knees give.
     * - `twist` (rad): a hit outside the body turns that shoulder back.
     * - `elbows`: how much shorter the arms get as they break.
     * The arms wait where the simulation will meet it: what that still turns out to be off, they are pushed, `far` m at
     * most, and are on their line again `back` s later.
     * The size is judged by eye against film: real muscle gives more than a dead weight would be moved
     * (a hard spike's push alone would turn the trunk about 2 degrees; on film it moves 5 to 10).
     */
    hit: {
      full: 9.5,
      power: 2.4,
      far: 0.07,
      back: 0.14,
      arms: { size: 0.17, at: 0.055 },
      trunk: { size: 0.05, at: 0.12, most: 0.3 },
      hips: { size: 0.075, at: 0.15 },
      sink: { size: 0.022, at: 0.1 },
      twist: { size: 0.16, at: 0.09 },
      elbows: { size: 0.09, at: 0.07 },
    },
    /**
     * A hard ball met low at the body is not stopped, it is let through: the arms are driven down between
     * the feet and the trunk folds after them (Shoji, Berlin). From `speed[0]` to `speed[1]` m/s, all of
     * it for a ball no higher than `height[0]` and none from `height[1]`, and only within `side` m of the
     * middle: `arms` and `trunk` rad and `drop`, furthest at `at` s, and over by `until`. None of it for one on the run. The wrists stop
     * `floor` over the floor.
     */
    floor: 0.045,
    cushion: {
      speed: [17, 24] as const,
      height: [0.36, 0.52] as const,
      side: 0.4,
      arms: 0.5,
      trunk: 0.34,
      drop: 0.03,
      at: 0.24,
      until: 0.62,
    },
    /**
     * An easy ball is sent, not stopped: he is lowest `from` s before it, `dip` deeper than he meets it, and
     * already on the way up at the touch. The arms hang `hang` (rad) under their line `swing` s before it and
     * come up with the legs, `rise` of the way to level by `level` s after it and never past it ("swinging
     * only the hands" is the mistake Takahashi shows first). They are held there until `lower` s, and go
     * down together, `down` (rad).
     */
    send: { from: 0.18, dip: 0.03, swing: 0.2, hang: 0.28, rise: 0.8, level: 0.25, lower: 0.42, down: 0.75 },
    /**
     * Out of it. Nobody turns and runs out of a pass: he stays down for `stay` s, then comes up, in `up` s (a
     * hard ball low at the body: from `cushion.until` on), onto legs bent `drop`, the trunk `lean` forward, the
     * weight `fwd` over the front foot (the other's heel comes up by `heel` rad after an easy ball), and
     * watches the ball, the chest opening `turn` of the way after it, `turnMax` rad at most (Tomita).
     * From `over` to `out` s it is over and he stands as he stands: after an easy ball he sinks into his stance, he does not sit down in it.
     */
    finish: {
      stay: [0, 0.1, 0.12] as const,
      up: [0.36, 0.44, 0.5] as const,
      drop: [0.025, 0.045, 0.065] as const,
      lean: [0.1, 0.13, 0.17] as const,
      fwd: [0.035, 0.012, 0] as const,
      heel: 0.5,
      turn: 0.4,
      turnMax: 0.4,
      over: [0.8, 0.9, 0.9] as const,
      out: [1.5, 1.25, 1.25] as const,
    },
    /**
     * The arms after it. They stay on the line for `hold` s, an easy ball's until they are down again; low at the
     * body only for `low`. Then they let go over `letGo` s, the hands parting `part` s before, and stay
     * up in front of the chest (`ARM_KEYS.passUp`) until `up` s: on film the hands of a float's passer part
     * 0.13 to 0.3 s after it and are down by 0.6. Then they hang, once the hips are up again (`hang`, their height: all of it, none).
     */
    arms: { hold: [0.56, 0.2, 0.22] as const, low: 0.18, letGo: 0.24, part: 0.04, up: 0.45, fall: 0.28, hang: [0.42, 0.3] as const },
    /** the feet stay where they are: the near one comes in from `gather` s, the other after it */
    gather: [0.95, 0.62, 0.72] as const,
    /**
     * A body that walks off before it is over is still in the pass until `stick[0]` s, whatever its legs are
     * doing, and goes out of it from there, all the way by `stick[1]`, at `leave` (1/s)
     */
    stick: [0.22, 0.5] as const,
    leave: 9,
    /**
     * No two passes are the same: how much one varies in depth, lean and hold (a share).
     */
    vary: { drop: 0.012, lean: 0.05, hold: 0.2 },
    /**
     * And no two passers: what differs between men who all pass well, the same every time, on top of the
     * form. `foot`: how much wider or narrower they stand. `wait`: how much lower or higher they wait. `other`:
     * the share of them with the hitting hand's foot ahead, not back. `long`: how much longer (s) the arms stay
     * out after a ball that is not slow (Shoji freezes them on the line, Takahashi has the hands apart at
     * once). `crouch`: how much lower one stays after it (Miyaura is back in his crouch, Takahashi stands up).
     */
    habits: { foot: 0.025, wait: 0.03, other: 0.35, long: 0.3, crouch: 0.08 },
    /**
     * The two hands of the platform, one in the other (`hand.passFist`, `hand.passWrap`). The fist is
     * the hitting hand's. `gap` (body heights) is from the fist's middle to the other hand's: the fist's
     * folded fingers and a palm between them, so the forearms lie side by side, touching. The other
     * hand sits `ahead` (body heights) further along the platform, so its fingers clear the front of
     * the fist as they close round it. Both hands point along the platform, tipped `thumbsDown` (rad)
     * under it: "thumbs pointed toward the floor" (Special Olympics volleyball coaching guide), not up,
     * where a ball would hit a ridge. The hands close into the clasp as the arms come into the pass and
     * open as the arms let go after the touch (`hold`, `release`), never faster than all the way in
     * or out in `time` (s): the pass's action can end before the arms have let go, and the other hand
     * then lets go of the fist over a few frames, not in one.
     */
    clasp: {
      time: 0.12,
      gap: 0.0344,
      ahead: 0.0128,
      thumbsDown: 0.2,
      reach: 0.99,
      fistThumb: { in: 0.55, rise: 0.76 },
      wrapThumb: { in: 0.55, rise: 0.95 },
    },
  },
  /**
   * An arm does not go through its own body (src/character/bodyRoom.ts): waiting for a ball to pass, in the pass and on the
   * way out of it, the forearm and the hand stay outside the legs and the trunk. Body heights: the limbs' radii off the mesh
   * (`thigh`, `shin`, from the hip down), the trunk's (`trunk`) with a rod to each `side` of its middle; `arm`, the places looked at
   * (how far from the elbow to the wrist, and past it into the hand) and how thick it is there. An arm in the way goes ahead of it
   * and `up`, `out` to its own side from the trunk, looked at `tries` times a frame; it moves out at `speed[0]` m/s at most and back at `speed[1]`.
   * A platform lifted over a leg is as long as before again `long` s after the ball: out past the knee, not folded up behind it.
   */
  room: {
    thigh: [0.051, 0.042] as const,
    shin: [0.041, 0.022] as const,
    trunk: 0.055,
    side: 0.033,
    arm: [
      [0.3, 0.021],
      [0.6, 0.018],
      [0.9, 0.014],
      [1.25, 0.012],
      [1.5, 0.01],
    ] as const,
    up: 0.6,
    out: 0.35,
    tries: 4,
    speed: [8, 2] as const,
    long: 0.06,
  },
  /**
   * A first ball taken with the hands (an overhand receive, `CONTACT.handsPass`), as the body shows it
   * (src/character/fingerMotion.ts). Cosmetic only (docs/adr/0008). Lengths in body heights, angles rad, times s from the touch.
   *
   * It is not a set: the ball comes fast and flat, not down onto a player who waits for it. So the hands are closer together
   * and further out in front, the wrists stiff, the touch short, and it is the legs that put the forehead behind the ball:
   * down in a deep squat to a low one, a knee on the floor to a short one, up on the toes and back to a deep one. By eye off
   * men's film, frame by frame: FIPAV's coaching reel of the overhand receive (nine receptions, side on and from the front, in
   * slow motion), with the ball about 0.33 m from the forehead, 55 to 62 degrees up, and the arms pushing out along about 60.
   *
   * - `window`, `palm`, `give`, `reach`, `push`, `spread`, `hold`, `relax`...: the hands' part, what `set` has for a set. They wait
   *   in front of the forehead, wherever that is, and the legs take them to the ball: only over the last `meet` s (from, until) do
   *   they go to the very spot. The arms finish `along` of the way round to the line the ball left on, from the shoulders.
   *   They reach out for it, up the way it comes, by `give` m, and bring it in to the forehead over `giveLead` s ("we need to make sure
   *   we're picking up the ball early", Four Athletes, Tips for Hand Passing a Volleyball: close up, from the front).
   *   `elbows`: how wide they are, of a set's. They come up past each other `apart` to their own sides, and hands the ball gets
   *   to too early go on up through the touch at `catchUp` m/s. They have the ball for `held` s and go with it
   *   (`BALL.inHands`: where it is drawn then). The push starts fast and dies away (`ease`: 1 is even).
   * - `wait`: the hands do not wait for the press. They come `up` as the ball comes over, between `from` and `by` s before it is there
   *   (eased at `rate`), as every passer in the film has them; so one who is late has only the last bit to go. They come up apart, each
   *   in front of its own shoulder and `at` from it (to its side, up, ahead), the elbows `pole`, higher for one to be met over the head
   *   (`over` at most), and only in the `last` of it (`from`, `by`) into the window at the forehead: never through each other or over the
   *   eyes. They are there `upBy` s before the ball, whenever it was read.
   * - `trunk`: how far it leans forward at the touch, for a ball at the chin and for one over the head (`heights`); `ahead` more
   *   for one that is short (he lunges to it upright), `run` more on the run, over the front leg, and `behind` less, a little, for one that is
   *   deep: his weight goes on back and a step catches it (`PLAYER.handsFall`), nobody hangs there leaning (each from none to all of it by where the ball is, `short`, `deep`).
   * - `drops`, `hips`: how far up and down, and back and ahead, the legs take the hips. `slide`: the hips' part of the way over
   *   to a ball at a side (`most` at most), the trunk tipping after it for the rest (`tip` at most); `turn`: the chest round to
   *   where the ball is to go (`turnMax`).
   * - One going down to a knee starts up `kneels` s after the touch. Anyone else goes
   *   through the touch in one movement: lowest `from` s before it, `dip` under where it is met and the trunk `bow` further
   *   forward, on the way up as it is played, tall (`top`) by `up` s, or `late` s out of the deepest squat. Then he stands easy
   *   (`rest`, by `easy` s) with the trunk `after` forward, his weight `on` ahead of his feet.
   * - `base`: the feet, `foot` out to each side, one `ahead` of the other and both under his weight, `weight` of the way from the
   *   hips to the shoulders (`at` from his spot at most), turned out `toes`; the one behind `heel` up as he
   *   pushes. To a short ball the front foot goes to `under` behind it; from a deep one the back foot goes `back` behind it, under
   *   his weight. Once it is played the hips go no further back than `sits` behind the foot behind.
   * - `soft`: how much of the hit of a platform there is: fingers give, they are not knocked away.
   */
  fingers: {
    change: 0.14,
    window: { up: 0.25, fwd: 0.14, raise: 0.23, raiseYours: 0.17, out: 0.3 },
    wait: {
      from: 0.6,
      by: 0.3,
      up: 1,
      at: [0.01, 0.01, 0.16] as const,
      pole: [0.75, -1, -0.15] as const,
      over: 0.06,
      rate: 9,
      last: { from: 0.32, by: 0.1, at: [-0.03, 0.13, 0.15] as const },
    },
    elbows: 0.55,
    palm: {
      at: [0.7, -0.3, -0.7] as const,
      fingers: [-0.8, 1, 0] as const,
      off: 0.008,
      load: [-0.05, -0.05, 0.03] as const,
    },
    wrist: { backFace: 0.2, inward: 0.3, max: [0.95, 1.2] as const },
    upBy: 0.03,
    meet: { from: 0.2, by: 0.02 },
    along: 0.6,
    apart: 0.07,
    catchUp: 6,
    held: 0.042,
    give: 0.11,
    giveLead: 0.07,
    reach: [0.16, 0.3] as const,
    straight: 0.97,
    straightFrom: [0.3, 0.8] as const,
    push: [0.2, 0.26] as const,
    ease: 2,
    slow: 5,
    fast: 9,
    backUp: 0.75,
    spread: 0.05,
    hold: [0.03, 0.14] as const,
    relax: 0.36,
    trunk: [0.2, -0.03] as const,
    heights: [0.88, 1.06] as const,
    ahead: -0.04,
    run: 0.26,
    behind: 0.08,
    short: [0.12, 0.32] as const,
    deep: [0.06, -0.2] as const,
    drops: [-0.02, 0.265] as const,
    hips: [-0.135, 0.13] as const,
    slide: 0.8,
    most: 0.4,
    tip: 0.32,
    turn: 0.25,
    turnMax: 0.35,
    from: 0.22,
    kneels: 0.7,
    dip: 0.045,
    bow: 0.16,
    top: -0.012,
    up: 0.3,
    late: 0.55,
    rest: 0.025,
    easy: 0.9,
    after: 0.06,
    on: 0.03,
    base: { foot: 0.125, ahead: 0.1, weight: 0.5, at: [-0.155, 0.06] as const, toes: 0.16, heel: 0.5, under: 0.05, back: 0.17, sits: 0.02 },
    soft: 0.5,
  },
  /**
   * A dig that is not on the platform, and the way out of a hard one (src/character/digMotion.ts). Cosmetic only
   * (docs/adr/0008): which way a ball is dug and whether the digger goes down are the simulation's
   * (`CONTACT.highDig`, `PLAYER.digFall`). Lengths in body heights, angles rad, times s from the touch.
   *
   * A hard ball too high for the platform is met one of two ways, and never between them: the arms go over to it in `change` s. By
   * eye off men's film: a beach coach's own demonstrations (Better at Beach, the overhand dig, side on; a chicken wing clip),
   * overhand digs wide of the body at a Beach Pro Tour stop (Tlaxcala, in slow motion) and Yamamoto's digs for Osaka Bluteon.
   */
  dig: {
    change: 0.09,
    /** it is seen to be high this long before it is there: from `stay[1]`, all of it by `stay[0]` (a serve may still drop: `pass.stay`) */
    stay: [0.18, 0.32] as const,
    /** the arms are up to it in this share of the time left when they start (a platform takes 0.7 of it) */
    forming: 0.95,
    /**
     * The feet behind it: hip width (`foot` out to each side), one well `ahead` of the other, hardly turned out. To one beside the
     * shoulder the near foot goes under the shoulder, `short` m of the ball
     */
    base: { foot: 0.115, ahead: 0.085, toes: 0.16, short: 0.32 },
    /**
     * One bent arm beside the chest (a chicken wing), by eye off men's beach film: a coach's lesson ("imagine flexing at the
     * gym, and rotate the arm down... contact right around the elbow... don't leave a gap in here", 693i4KRG04I) and three
     * rallies (9NuattUcu5Q at 125 and 160 s in slow motion, APz7Hj4iBxg). The elbow comes up out to the side, level with the
     * shoulder (`hang` under it; for a lower ball it hangs lower), the forearm folds back in front of the chest to a closed
     * fist (`fist`: up from the shoulders' line, ahead of the chest; no more than `level` over the ball's spot on the arm: it
     * lies level; the wrist no nearer than `closed` of an upper arm to its shoulder: an elbow folds to about 145 degrees). The
     * ball lands on top of the forearm, `grip` of the way along it from the elbow, a little on the side it comes from (`face`).
     * He is caught standing and stays up (`drops`), that shoulder forward (`turn`), the trunk tipped away from it (`tip`) and
     * the hips as far over as the elbow needs (`most`), or as far ahead (`fwd`), `out` of the upper arm going to the side. The
     * other arm hangs out for balance. Then the ball knocks him: the shoulder goes back (`twist` rad) and the trunk back and
     * away (`back`, `away` rad), all of a hard spike's, most of it at `at` s. The arm follows the ball, the elbow up past the
     * ear (`lift` over the shoulder, by `by` s), and is let go of from `hold` s.
     */
    wing: {
      hang: 0.06,
      fist: [-0.02, 0.103] as const,
      grip: 0.15,
      face: 0.55,
      level: 0.03,
      closed: 0.64,
      drops: [-0.01, 0.04] as const,
      turn: 0.32,
      tip: 0.13,
      most: 0.2,
      fwd: [-0.02, 0.09] as const,
      out: 0.7,
      twist: 0.34,
      back: 0.12,
      away: 0.16,
      at: 0.1,
      lift: 0.1,
      by: 0.24,
      hold: 0.32,
    },
    /**
     * The open hands: he sits until the ball is `at` his forehead, the hands behind it and a little `under` it, `apart` round it, the
     * fingers up and `inward`. Beside the shoulder it is the same dig: the hips go `slide` of the way over to the ball, the trunk
     * tips after it (`tip` rad at most) and the chest turns to it (`turn`, `turnMax`)
     */
    hands: {
      at: 0.93,
      drops: [0.04, 0.2] as const,
      slide: 0.6,
      tip: 0.2,
      fwd: -0.03,
      lean: -0.02,
      turn: 0.6,
      turnMax: 0.7,
      under: 0.3,
      apart: 0.8,
      inward: 0.22,
      back: 0.12,
    },
    /** the arms give to it by `give` at `at` s; the open hands (`hold`: a chicken wing has its own) then go on after the ball, `after` of the way it leaves, by `by` s; they let go from `hold` */
    give: 0.03,
    at: 0.05,
    after: 0.1,
    by: 0.22,
    hold: 0.2,
    /** a fall under `least` is only part of one */
    least: 0.25,
    /** seen from inside a fall is no bigger than `eyes`; a body whose legs run this much (`go`), or yours once you press a direction, is up and off within `scramble` s */
    eyes: 0.35,
    go: 0.3,
    scramble: 0.32,
    /** a foot caught in mid-stride by a fall comes down this fast (m/s) */
    footDown: 3,
    /** the fingers stay this far off the floor */
    fingers: 0.012,
    /**
     * The feet in a fall: up again from `up` s (saved, to the floor). To a side: the near foot no nearer than `under`, its toes
     * turned out, the far leg `straight` at the most, its `heel` up, then `stand` from the other. Back: a step
     * to `back` behind where the body comes to rest (`hands` times it out of a ball taken with the hands) at `first` s and the other foot after it at `second`, to stand `stagger` apart. Forward: the front foot a step ahead (`front`), the shins `shin` back
     * from the hips, the feet up on their toes (`toe`). A step takes `step` s; a foot pulled along the floor follows at `drag` (1/s).
     */
    feet: {
      up: [0.7, 0.98] as const,
      under: 0.1,
      toes: 0.5,
      straight: 0.975,
      heel: 0.5,
      stand: 0.26,
      first: 0.02,
      second: 0.4,
      back: 0.18,
      hands: 1.1,
      stagger: 0.05,
      front: 0.12,
      shin: 0.235,
      toe: 0.95,
      step: 0.18,
      drag: 25,
    },
    /**
     * Where a hand goes to the floor: `side`, out from the foot he reached with (near and far hand); `back`, behind him; `front`, ahead (to the
     * side, ahead). Between the two an arm swings `round` its shoulder: out to its own side, up and ahead (over the knee: any lower and it brushed the leg, which folded the elbow). A hand going under `elbow[0]` off
     * the floor has its elbow over it, all of the way by `elbow[1]`. Out of a lunge on the run after a ball no higher than `soon.height` the
     * hands part at once and the near one goes on down past the knee, there `soon.by` s after the ball, the other `soon.far` of the way
     */
    floorHand: {
      side: [
        [0.27, 0.08],
        [0.1, 0.27],
      ] as const,
      back: [0.2, -0.42] as const,
      front: [0.13, 0.46] as const,
      elbow: [0.3, 0.12] as const,
      soon: { height: 0.32, from: 0.06, by: 0.17, until: 0.36, far: 0.5 },
      round: { back: [0.8, 0.15, 0.6] as const, ahead: [0.3, -0.2, 0.8] as const },
    },
  },
  /**
   * A block is the whole body (src/character/blockForm.ts): pressing, the chest goes over the net, the
   * hips go back and the legs swing in toward it. Only what is drawn: the hands are the simulation's
   * (`BLOCK`). "Pike the hips, shrug the shoulders" just before contact (Volleyball Toolbox); the feet
   * kick forward "as a counter-movement" to the upper body (VolleyballXL). No source gives the angles:
   * these are by eye, from side-on photos of blocks.
   * - `back` (m): how far the hips go behind the feet's line. The chest leans as far as that takes to
   *   keep the shoulders where the simulation has them.
   * - `legs` (rad): how far the straight legs swing in, or as far as the toes have room to the net.
   * - `held`: the share of both there is before the hands push (`BLOCK.push`): the body folds on with them.
   * - `feet` (rad): the toes' droop, the feet about level with the floor.
   * - `curl`: how far the fingers curl as the wrists flap down after the ball (`BLOCK.flap`).
   * - `split`: the lean's shares at the hips, the lower back and the chest.
   * - `run` (m/s along the net): from the first to the second, a blocker on the move keeps only
   *   `running` of the hips and the legs. It still reaches with the upper body.
   * - `shrug` (m): how much of the height a leaning chest loses the lifted shoulders make up; the hips
   *   rise by the rest.
   * - `rate` (1/s): how fast the body follows the press, and lets go of it when the block ends.
   * - `straight`: how far from the hip the ankle is in the swung-in legs, a share of the leg's full
   *   length: held straight, a hair short of locked. By eye.
   */
  blockForm: {
    back: 0.07,
    legs: 0.6,
    held: 0.7,
    feet: 0.1,
    curl: 0.8,
    split: [0.5, 0.3, 0.2] as [number, number, number],
    run: [0.5, 2.5] as [number, number],
    running: 0.3,
    shrug: 0.035,
    rate: [60, 12] as [number, number],
    straight: 0.985,
  },
  /**
   * A blocker's way to its block (src/character/blockSteps.ts), from film of a men's player doing the
   * 2-, 3- and 5-step blocks and of him late to a pin (Four Athletes, "All of the Blocking Footwork
   * You Need" and "Late on Blocking?"), and Volleyball Canada's photo sequences of the USA's and
   * Bulgaria's blocks at London 2012. Times were read off the film (a slowed clip put back to a
   * 0.68 s flight), angles off the pictures by eye, about 10 degrees either way. Drawn only.
   * Lengths are body heights, angles rad, times s.
   *
   * The steps, back from the take-off: the crossover lands `cross` before it and the plant `plant`
   * before it (`slow` for one under control, `fast` for one flying in: between them from `quick[0]` to
   * `quick[1]` m/s along the net). The film has 0.40 and 0.18. No step is planned later than `plant.last`,
   * and the body swings through the crossover no later than `cross.last`, its foot down or not.
   * - `go` (m): nearer its spot than this it does not set off, only shuffles, faster than `moving` m/s
   *   along the net, and the feet are its own again once it has stood `still` s. Over `crossover` m, or already faster
   *   than `crossSpeed` m/s, it crosses over; under it, side steps (coaching: two steps to 0.9 m, a
   *   shuffle to 1.5 m, a crossover from there; Tremblay, "Training the Block").
   * - `wait`: there this long before it goes up, it stops, stands and jumps from a stand. Sooner than
   *   that, it runs into the jump. `stop`: the crossover's lead on the plant when it stops.
   * - `step`: a running step (`run`), a side step (`close`), the shortest and the longest there is, and how long
   *   before one foot lands the other is already off the floor (`bound`). A leg comes through at `fastest`
   *   (m/s, over the whole step) at most, and is over its spot `over` of the way through it. `snap`: a step
   *   whose moment has passed is over within this; `aim` (1/s): how fast a step in the air goes to a new spot;
   *   `hips` (rad/s): the fastest the hips come round, turning with the body and in it at once;
   *   `drag` (m/s): how fast the far foot, its leg run out, comes off the floor before the jump.
   * - `stance`: half the feet's width waiting, at a jump and at a flying one; how far the hips are past
   *   the feet as that one leaves (`past`); how near side steps close (`apart`); the feet's distance off
   *   the line of the run (`track`), and clear of the other foot as they pass (`round`, from `pass[1]` to
   *   `pass[0]` apart along the net, at `steer` 1/s and `rush` m/s at most: the trail leg comes across the
   *   front of the body, and does not jump there).
   *   `reachOut`: how far ahead of the hips a foot lands at most; `reach`: how far behind them one can
   *   stay, peeling off the floor from `peel` of that. `off`: a foot this far out of place steps (moving or about to jump, and waiting).
   * - `toes`: the way the feet point off the net: running, the crossover's, the plant's ("like a hockey
   *   stop": already coming round to the net), a side step's, and out from each other. A foot on the
   *   floor turns on its ball once the hips are turned further than `give` past it, `spin` (1/s) at most,
   *   and comes back to the body's own way at `back` (1/s) when the steps are over.
   * - `lift`: how high the sole goes (`peel`: the far foot's as its leg runs out). `trailToes`: how far the
   *   toes trail as a step begins (a side step stays low and near flat), `strike`: how it lands (toes up
   *   < 0). `toesUp`: on the toes as it leaves the floor, from `toesFrom` before; `toesMax`: as far as a
   *   heel comes up, at `heelRate` rad/s at most. `ankle`: the shin leans this far over a flat foot, then
   *   the heel comes up (some 40 degrees is as far as a loaded ankle bends). `knee`: the knee points this
   *   much of the way from where the hips face to where the foot does (the knee goes over the toes).
   * - `hard`: a run this long (m, from and to) is run harder and harder: side on and leaning, a full arm
   *   swing. Shorter, it keeps this share (`short`) of the hips', the shoulders' turn and the lean, and
   *   of the arm swing (a blocker under control: the hips open, the shoulders nearer square, the hands in front).
   * - `keys`: when the body is in each of the poses below, about the crossover (`go`, `stride`, at most
   *   `share` of the run each), between it and the plant (`mid`), about the take-off (`dip`, `drive`:
   *   the legs' push, `up`), and after a stop (`settle`).
   * - `pose` (`BlockBody`): waiting (`guard`); setting off, the body leaning and turning along the net
   *   (`go`); the trail leg coming past, the hands down by the knees (`stride`); the crossover down,
   *   the arms straight back (`cross`; `wing`, bent, and `held`, still in front, for a smaller swing); folded
   *   over the legs, the hips at their lowest (`through`); the plant, still half turned, the hands
   *   coming up in front (`plant`); a crouch from a stand (`dip`); off the floor (`off`, `up`); moving
   *   sideways at `sideSpeed` m/s (`side`); braking to a stop (`stop`).
   * - `lean`: the hips' share of the trunk's lean (the back and the chest take the rest). `turns` (rad/s): the
   *   hips and the shoulders turn no faster than this, sent back the other way too.
   * - `pump`: running, before the arms go back, they go as a runner's, the hand ahead on the side whose
   *   foot is back: `fwd` and `up` for each body height that foot is behind the hips (`foot` at most),
   *   coming `in` s into the run and gone between `out` s before the crossover lands.
   * - `fly`: a block thrown sideways. How far is a scale, not a switch: s = `drift` for each m/s it still
   *   has along the net plus `lean` for each rad it reaches over to a side, then s^`power` / (1 + s^`power`),
   *   `full` being the most there is in play. The legs swing the other way against it, the far one that
   *   times `most` (rad) and the near one `near` of the far one's, from `out[0]` to `out[1]` s into the jump:
   *   a few degrees for a step in, 10 for a middle still going at 1 m/s, 30 for a third blocker, 50 for one
   *   thrown at a ball it cannot reach (London 2012's triple block, "Late on Blocking?"). `knee` (rad): how
   *   much more the knees bend, thrown the furthest, never straighter than `least`. `toe`: the far foot's toes point.
   *   `turn` (rad): the hips still turned the way it came as it takes off, all but `unturn` of it gone by
   *   `squareBy` s. `follow`, `rate` (1/s): how fast the legs follow the lean, and come off the floor into it.
   *   Down, a foot still `touch` of `high` (body heights) off the floor comes after the other, up to `down`
   *   s later, the far leg all but `keep` straight: it is after a middle's block, the one that moves the
   *   most, that players land on one foot (Lobietti et al. 2010, J Sports Sci 28:1469, Italian league matches).
   * - `hands`: from the press, when the drawn hands start for where the simulation has them (`from`)
   *   and how long they take: the swing has them overhead just after the feet leave the floor. `again`:
   *   how long they would take all the way down for a second jump straight from a landing. Coming down
   *   they start for the chest `low` m off the floor, over `down` s, so a blocker lands with them about at
   *   its head (by eye: left up on the floor, they looked forgotten). The
   *   simulation's stay up until just after the landing, and 1 of 95 blocked balls in 678 blocks was
   *   touched that low, none after it.
   * - `vary`: nobody blocks the same ball the same way twice. `own` of it is the player's habit and `each`
   *   that block's. At most, either way:
   *   as a share, the steps' timing (`time`), the crouch (`sink`), the arm swing (`swing`), the turn
   *   (`turn`), the lean (`lean`), the feet's width (`stance`), how high they step (`lift`), how wide the
   *   far leg trails (`wide`) and the near one (`near`), the hips left to square (`square`) and the legs'
   *   swing in at the net (`pike`);
   *   in rad, the way the toes point at the plant (`toes`) and in the air (`point`), the knees' bend
   *   (`knee`), one leg ahead of the other (`fore`), and straight up, a heel kicked back (`heel`), the
   *   feet closer together or further apart (`astride`) and the hips (`hips`). Pressing straight up, the
   *   legs are straight, and only `pressed` of `fore` is left;
   *   in s, one arm behind the other, going up and coming down (`lag`), and when the legs swing (`when`);
   *   in body heights, one foot nearer the net (`track`) and the hands as they wait (`hands`).
   *   Small enough that a block under control still looks it: by eye, on some 40 blocks side by side.
   * - `fade`: how long the body takes to come into this, out of it, and into it at a jump. `rate` (1/s):
   *   how closely it follows the poses, on the floor and in the air. `coil`: held back by a hitter who
   *   has not jumped (or by you, holding the jump), it waits this far from its take-off.
   */
  blockRun: {
    horizon: 1.6,
    there: 0.12,
    lost: 0.25,
    onFloor: 0.012,
    go: 0.3,
    moving: 0.25,
    still: 0.3,
    crossover: 1.1,
    crossSpeed: 2.6,
    wait: 0.34,
    stop: 0.2,
    gather: 0.46,
    coil: 0.13,
    quick: [1.4, 4.4] as [number, number],
    plant: { slow: 0.18, fast: 0.12, last: 0.09 },
    cross: { slow: 0.4, fast: 0.29, last: 0.26 },
    step: { run: 0.21, close: 0.19, quickest: 0.12, longest: 0.26, fastest: 9, over: 0.92, bound: 0.045, snap: 0.09 },
    aim: 14,
    hips: 11,
    drag: 1.2,
    stance: {
      wait: 0.15,
      jump: 0.115,
      fast: 0.15,
      past: 0.05,
      apart: 0.12,
      track: 0.03,
      round: 0.05,
      pass: [0.1, 0.26] as [number, number],
      steer: 40,
      rush: 6,
    },
    reachOut: 0.27,
    reach: 0.36,
    peel: 0.8,
    off: [0.05, 0.1] as [number, number],
    toes: { run: 1.35, cross: 1.15, plant: 0.7, side: 0.2, out: 0.12, give: 0.6, spin: 14, back: 14 },
    lift: { side: 0.02, run: 0.06, cross: 0.04, plant: 0.035, peel: 0.02 },
    liftEarly: 0.8,
    swingTurn: 1.4,
    strike: { side: 0, run: -0.1, cross: -0.32, plant: -0.05 },
    trailToes: { side: 0.3, run: 0.75, cross: 0.75, plant: 0.6 },
    footRate: 22,
    flatten: 0.2,
    toesFrom: 0.1,
    toesUp: 0.55,
    toesMax: 1.15,
    heelRate: 14,
    ankle: 0.7,
    knee: 0.75,
    straight: 0.985,
    sideSpeed: 2.5,
    hard: [1.1, 2.8] as [number, number],
    short: { hips: 0.8, chest: 0.5, along: 0.65, arms: 0.35 },
    pump: { fwd: 0.55, up: 0.3, foot: 0.3, in: 0.15, out: [0.32, 0.14] as [number, number] },
    keys: { go: 0.14, stride: 0.17, share: 0.38, mid: 0.5, dip: 0.44, drive: 0.17, up: 0.09, settle: 0.24 },
    pose: {
      guard: { hips: 0, chest: 0, along: 0, over: 0.26, sink: 0.07, hand: [0, -0.02, 0.15], elbow: [0.7, -0.9, -0.1] },
      go: { hips: 1.0, chest: 0.65, along: 0.5, over: 0.12, sink: 0.09, hand: [0.02, -0.12, 0.18], elbow: [0.6, -0.6, -0.4] },
      side: { hips: 0.3, chest: 0.12, along: 0.16, over: 0.24, sink: 0.095, hand: [0, -0.05, 0.16], elbow: [0.7, -0.9, -0.2] },
      stride: { hips: 1.38, chest: 1.05, along: 0.62, over: 0.05, sink: 0.085, hand: [0.04, -0.27, 0.05], elbow: [0.4, -0.1, -1] },
      cross: { hips: 1.3, chest: 1.0, along: 0.3, over: 0.05, sink: 0.095, hand: [0.05, -0.09, -0.3], elbow: [0.4, 0.2, -1] },
      wing: { hips: 1.25, chest: 0.95, along: 0.34, over: 0.08, sink: 0.095, hand: [0.07, -0.15, -0.2], elbow: [0.6, 0.5, -1] },
      held: { hips: 1.25, chest: 0.95, along: 0.34, over: 0.1, sink: 0.095, hand: [0.03, -0.15, 0.1], elbow: [0.6, -0.4, -0.7] },
      through: { hips: 1.1, chest: 0.8, along: 0.62, over: 0.16, sink: 0.14, hand: [0.04, -0.29, 0], elbow: [0.4, -0.2, -1] },
      plant: { hips: 0.78, chest: 0.5, along: 0.34, over: 0.2, sink: 0.135, hand: [0.01, -0.17, 0.2], elbow: [0.5, -0.7, -0.5] },
      stop: { hips: 0.8, chest: 0.45, along: -0.08, over: 0.2, sink: 0.12, hand: [0.02, -0.07, 0.16], elbow: [0.7, -0.8, -0.2] },
      dip: { hips: 0, chest: 0, along: 0, over: 0.42, sink: 0.13, hand: [0.01, -0.09, 0.16], elbow: [0.55, -0.9, -0.2] },
      off: { hips: 0.18, chest: 0.06, along: 0.06, over: 0.05, sink: -0.012, hand: [0.005, 0.13, 0.17], elbow: [0.4, -0.8, 0.3] },
      up: { hips: 0, chest: 0, along: 0, over: 0, sink: -0.005, hand: [-0.01, 0.29, 0.1], elbow: [0.5, -0.3, 0.8] },
    } as const,
    lean: 0.45,
    turns: 10,
    fly: {
      drift: 0.25,
      lean: 1.6,
      power: 1.5,
      full: 0.55,
      most: 1.55,
      near: 0.25,
      out: [-0.1, 0.28] as [number, number],
      knee: { near: 0.05, far: 0.2, least: 0.15 },
      toe: 0.3,
      turn: 0.35,
      unturn: 0.7,
      squareBy: 0.4,
      follow: 12,
      rate: 13,
      keep: 0.45,
      touch: 0.1,
      high: 0.2,
      down: 0.22,
    },
    hands: { from: 0.05, take: 0.13, again: 0.2, low: 0.3, down: 0.3 },
    vary: {
      own: 0.5,
      each: 1,
      time: 0.08,
      sink: 0.15,
      swing: 0.35,
      turn: 0.1,
      lean: 0.15,
      stance: 0.15,
      lift: 0.3,
      wide: 0.35,
      near: 1,
      knee: 0.35,
      heel: 0.4,
      square: 0.6,
      pike: 0.3,
      toes: 0.15,
      point: 0.15,
      fore: 0.16,
      pressed: 0.25,
      astride: 0.07,
      hips: 0.12,
      lag: 0.025,
      when: 0.05,
      track: 0.02,
      hands: 0.025,
    },
    fade: [0.2, 0.14, 0.07] as [number, number, number],
    rate: [30, 26] as [number, number],
  },
  /**
   * Arms and the net. Below the tape a wrist stays `wrist` (m) and the fingertips `fingers` (m) on the
   * athlete's own side. From `above` (m) over the tape a hand may reach across, `reachPerHeight` metres
   * for each metre of height. Nothing applies further than `pastPost` (m) outside the net's ends.
   * The clearances are a hand's thickness and a finger's: close enough to read as "at the net", never in it.
   */
  netClear: {
    wrist: 0.09,
    fingers: 0.035,
    above: 0.04,
    reachPerHeight: 1.6,
    /** ...in a spike's follow-through: the arm comes down fast, and is on its way back sooner */
    reachHit: 0.4,
    pastPost: 0.25,
    /**
     * Feet and knees and the centre line: the toes stop `toes` (m) short of it and the middle of the knee
     * `knee` (m), which leaves the kneecap and its pad a couple of centimetres on their own side. The hips
     * sit back from the net as far as that takes, and come forward again at `sitRate` per second. A foot
     * wholly over the line is a fault, and a blocker loads with the hips back, not with the knees under the net.
     */
    toes: 0.02,
    knee: 0.1,
    sitRate: 8,
    /** the head keeps this far (m) from the net: a forward lean is cut short. Its height and its lever over the hips, in body heights. */
    head: 0.17,
    headHeight: 0.86,
    headLever: 0.36,
  },
  /**
   * A dive on one arm (`PLAYER.pancake`; the body is in diveMotion.ts). Off men's film, frame by frame (an NAIA final in slow motion
   * from the side, a libero running sideways, an academy's demonstration at full speed) and what coaches say with it: the arm goes out
   * along the floor and not down onto it, the hand flat, open and palm down, there before the ball. The other hand is on the floor
   * under the chest first, its elbow bent, and takes the fall; the arm stays out as the body slides, then both hands push up.
   *
   * - `brace`: the other hand starts for the floor this long (s) into it. `from`: how high (body heights) the reaching one starts.
   * - `hold`: the arm stays out this long (s) after the touch (with no touch until `PLAYER.pancake.stays`).
   * - `bend`, `roll` (rad): the trunk bends to put that shoulder ahead, and turns onto it, off the propped arm's side.
   * - `middle`: the ball lands this far along the hand, wrist to fingertips.
   */
  pancake: { brace: 0.16, from: 0.3, hold: 0.3, bend: 0.2, roll: 0.2, middle: 0.45 },
  /**
   * Ducking under the net out wide (`duckMotion.ts`): the top of the head comes under the net's bottom
   * band by `clear` (m). The knees take up to `drop` body heights of it (a deep, running crouch, as low
   * as a pass), the trunk the rest, leaning forward, never more than `lean` rad (the head stays upright,
   * looking ahead), and the knees down to `deep` when that is not enough (a tall player under a low
   * net). Our own estimates from how a player ducks the net.
   */
  duck: { clear: 0.08, drop: 0.2, deep: 0.3, lean: 1.2 },
  /**
   * How a forward lean of the trunk is shared between the lower back (`spine`) and the chest (`chest`):
   * the animator bends them by it, and the duck under the net works out from it how far a lean brings
   * the head down (`duckMotion.ts`). Together they are the whole lean. By eye.
   */
  trunkLean: { spine: 0.55, chest: 0.45 },
  /**
   * How the body takes a serve's pose (`SERVE_FORM`): the share of the trunk's arch in the chest and in the pelvis
   * (the lower back has the rest); how quickly the legs go to their pose off the floor, at first and `legIn` s later
   * (1/s), and a knee back ahead from where the swing had it; the share of the way a knee goes from the hips' facing to its
   * foot's; how long (s) the hitting hand takes to go loose, and how long after the hit (s: a frame) it is still put
   * on the ball; how far ahead the eyes look at the least (share of the way to the ball). A lean forward is `fold`: the
   * share of it the hips and the chest take, most of it at the hips. By eye, on film strips.
   */
  serve: {
    chest: 0.35,
    hips: 0.22,
    fold: [0.62, 0.12],
    legRate: [14, 60],
    legIn: 0.16,
    turnRate: 12,
    knee: 0.55,
    offHand: 0.6,
    meet: 0.008,
    lookAhead: 0.4,
  },
};

export const FX = {
  /**
   * The set's timing ring (Settings: Set timing ring): it closes onto the ball and is `atContact`
   * ball radii across as the ball reaches your hands (just outside the ball, so nothing covers it).
   * Its radius is that times e^(perSecond x time to go), shown from `showFor` s before; the green
   * band is your window, the faint band your good one; no band is drawn over the ball itself:
   * the ring and the bands stay `clear` ball radii out, a band at least `minBand` wide. The ring
   * is a line `line` of its radius thick at `lineOpacity`: `waiting` until you press, `pressed`
   * once you have; the green band is `green`.
   */
  setRing: {
    perSecond: 4,
    atContact: 1.6,
    showFor: 0.9,
    greenOpacity: 0.32,
    goodOpacity: 0.12,
    clear: 1.05,
    minBand: 0.05,
    line: 0.07,
    lineOpacity: 0.95,
    waiting: 0xffb54a,
    pressed: 0xffffff,
    green: 0x3ddc84,
  },
  /**
   * The set bar beside the ball (2K's meter): px tall and wide, the gap (px) from the ball's edge,
   * where the top of the bar (the ideal push) sits as a fraction of its height, and how long
   * (real s) it stays up after the push. `waiting` is its opacity while the pass comes down
   * (empty, showing the window your touch earns); `pipsWidth` (px) is the room the three pips
   * (feet, centred, catch) take to its right. In first person the ball comes down onto your
   * face, so the bar has a fixed place instead: `fpX` px right of the crosshair, its green line
   * level with it.
   */
  // target 0.55: the room above the line (0.12 s of game time) shows Easy's whole late good band (SET_LEVELS)
  setBar: { height: 96, width: 10, gap: 18, target: 0.55, linger: 0.7, waiting: 0.8, pipsWidth: 64, fpX: 56 },
  /**
   * The play wheel (`src/ui/playWheel.ts`): `size` px across with a `hole` px wide centre; the
   * mouse picks a slice once it has moved `dead` px from where the wheel opened, and its pull
   * is capped at `reach` px so a small move back changes the pick.
   */
  playWheel: { size: 384, hole: 184, dead: 24, reach: 80 },
  /**
   * How long (real s) a grade stays up: `perfect` and `other` after most touches. After your own
   * pass or dig (serve receive, defence) it is `pass`, and so is the Receive Drill's pass banner:
   * the play goes on at once and the setter's touch comes about a second later, and the grade sat
   * over it. The player who reported it (2026-11-22) said it "gets in the way of the play".
   */
  grade: { perfect: 1.6, other: 1.2, pass: 0.6 },
  /**
   * Where to stand for the set in first person (`src/ui/setRadar.ts`): a dial `size` px across,
   * `below` px under the crosshair, showing the floor `range` m around your feet.
   */
  setRadar: { size: 92, range: 0.7, below: 86 },
  /**
   * Who your set goes to (`src/fx/setGuide.ts`): a marker `above` (m) the hitter's head, and the
   * set as `points` dots `size` px across, from `skip` of the way along its flight (clear of your
   * hands) to the hitter. It comes up in `fadeIn` s and, once the ball has left your hands, fades
   * over `fadeOut` s (real time) so a set that missed is seen leaving it.
   */
  setGuide: { points: 22, size: 8, skip: 0.14, opacity: 0.8, above: 0.42, fadeIn: 0.15, fadeOut: 0.9 },
  /**
   * Where to stand for the set: a floor spot this wide (m), green once your feet are within
   * `CONTACT.setCentreOk`. When your body is going to jump for it (the jump set) a second ring
   * stands round it, `jumpRing` times as wide, at `jumpOpacity`. The ring is `ring` times its
   * radius across, its line `ringLine` of the texture; a dark outline (`outline` across, `dark` at
   * `darkOpacity`) keeps it readable on bright wood; the disc inside shows at `disc` (off, on the
   * spot) opacity. It is white, `on` once your feet are on it, and fades in and out at `fade`/s.
   */
  setSpot: {
    radius: 0.32,
    jumpRing: 1.5,
    jumpOpacity: 0.6,
    ring: 2.4,
    ringLine: 0.2,
    outline: 2.6,
    dark: 0x05070c,
    darkOpacity: 0.55,
    disc: [0.2, 0.55] as [number, number],
    on: 0x3ddc84,
    fade: 10,
  },
  /**
   * A float breaking (`BALL.float`): a ring pops round the ball where it turns, as wide (m) and
   * as bright as this for the hardest break of a Perfect float, less for a weaker one. From
   * behind the server the ball is 15 m away and a break moves it a ball or two on the screen:
   * the ring says when.
   */
  floatBreak: { size: 0.9, strength: 0.6 },
  /**
   * The block's shadow on their floor (Spike Drill): how wide (m) the outline of each patch is. Picked
   * by eye against the one-pixel line it replaces (src/fx/drillMarkers.ts says why it is not a line):
   * from behind the hitter, some 8 m away, it is about two pixels of a 720-line picture. A court line
   * is 0.05 m, and the outline is thinner so it reads as the patch's edge and not as a line of the court.
   */
  blockShadow: { edge: 0.03 },
  /**
   * The home 3 m line, lit while you attack from the back row (Spike Drill): `width` (m) from its edge
   * away from the net towards the net, so everything lit is the front zone. The painted line is 0.05 m;
   * lit it is wider, by eye, to be read from the start of the run 2.5 m behind it.
   */
  attackLine: { width: 0.12, colour: 0xffd23f, opacity: 0.85 },
  /**
   * Where your feet go (the plant spot of an approach): a soft filled pad of `radius` (m), so it
   * never reads as one more ring beside the timing rings, and the arrows of the run towards it
   */
  floorSpot: {
    radius: 0.36,
    /** feet within this far (m) of the spot light it green */
    on: 0.45,
    /** the arrows from the start of the run to the spot: how many, and how big (m) */
    arrows: 5,
    arrowSize: 0.3,
    /** the line to jump from: its size (m), and how close the feet are (m) when it lights green */
    line: { width: 0.8, depth: 0.06, on: 0.4 },
  },
  /**
   * The timing rings (`RUN_RINGS`): on the floor around your feet in third person, radius (m) from
   * `floor.from` closing to `floor.to` at the moment, a thin line `floor.line` m wide at any size
   * with a dark `floor.rim` either side so it reads on the wood and the blue; around the crosshair
   * in first person, radius (px) from `hud.from` to `hud.to`, which stays outside the hit's charge
   * ring (26 px). The run ring is white, the jump ring gold (the action colour); each lights green
   * at its moment.
   */
  runRings: { floor: { from: 1.6, to: 0.4, line: 0.045, rim: 0.03 }, hud: { from: 120, to: 34 } },
  hitStopPerfect: 0.07,
  /** extra hit-stop for a Perfect at full power (scaled by the ball speed) */
  hitStopPower: 0.035,
  /** a short freeze when a Perfect spike slams the floor */
  hitStopImpact: 0.035,
  hitStopBlock: 0.05,
  /** FOV punch-in (degrees) on a Perfect full-power contact; first person uses fpPunchScale of it */
  fovPunch: 4.5,
  fpPunchScale: 0.55,
  /** camera nod (rad) along the spike on contact, and drop (m) when it slams the floor */
  kickContact: 0.022,
  kickImpact: 0.05,
  /** ball squash (fraction of its diameter) at a Perfect full-power contact / floor slam */
  squashContact: 0.26,
  squashImpact: 0.22,
  /**
   * A pass or a dig by the speed the ball comes at (m/s): nothing at `soft`, all of it at `hard` (a free
   * ball's and a hard spike's). `sound` is the thump's power at each end; the ball squashes `squash` of its
   * diameter on the arms (13 ms on them, measured: it is seen as it leaves); your own camera nods `nod`
   * (rad), drops `drop` (m) and shakes `shake`: the arms take most of it, so far less than a spike's.
   * A pancake is never softer than `pancake` of the way there: the hand slaps the floor under it.
   */
  passHit: { soft: 7, hard: 27, sound: [0.35, 1.25] as const, squash: 0.2, nod: 0.012, drop: 0.018, shake: 0.22, pancake: 0.55 },
  shakePerfect: 0.75,
  shakeGood: 0.35,
  shakeBlock: 0.6,
  shakeLand: 0.15,
  sparkCount: 70,
  crackLife: 7,
  /**
   * Coming back in after a flashback (#62): the play stands still for `hold` s, then runs up to full
   * speed over `ramp` s. Put straight back into a running rally, the player had no time to see where
   * the ball was (the player's report, 2026-12-19: "too sudden").
   */
  flashback: { hold: 0.25, ramp: 0.9 },
  /**
   * The rewind slider (#62, X): held, the tape runs at `slow` times real speed at first and `fast` after
   * `speedUp` s, so 10 s take about 3 s and a tap moves it a little. `glide` (/s) is how quickly it goes
   * to a moment by itself. From touch to touch it stops `runIn` s before each: time to see the ball and
   * take the last steps (0.25 to 0.5 s of it is a player's reaction). After PLAY the picture waits `ready`
   * s for your hands. `grey` is how far the colours go out of the picture while the tape is yours, so it
   * never looks live. `watch`: how fast it plays by itself, times real speed. Slow motion is a quarter, as
   * a broadcast's super slow motion of a touch: a spike's contact is on the screen for long enough to see
   * the hand; fast is for getting to the next rally without holding a key. `path` s of the ball's flight either side of the moment hang over the court, in
   * `pathDots` dots of `pathSize` px.
   *
   * `gap` (s): a moment further than this after the last frame recorded before it was not recorded
   * (the replay keeps a frame every 1/70 s at most, so a frame rate down to 10 fps still counts):
   * the slider leaves the bodies where they are and shows no ball on the track there.
   * `lean`: how far a stick, or two keys together, has to point along an axis (0..1) to count as that
   * key held in `You were holding`. A diagonal is 0.71 along each, so it is both keys; 0.4 leaves out
   * a stick barely off the middle. Our own pick, not measured.
   */
  rewind: {
    slow: 0.8,
    fast: 5,
    speedUp: 1.1,
    glide: 13,
    runIn: 1,
    ready: 0.9,
    grey: 0.45,
    watch: { slow: 0.25, real: 1, fast: 2 },
    path: 1.3,
    pathDots: 54,
    pathSize: 9,
    gap: 0.1,
    lean: 0.4,
  },
  replayEnabled: true,
  replaySlow: 0.32,
  /**
   * A replayed sound's playback rate while the replay runs at `replaySlow`: pitched down with the
   * picture (the rate the slow-motion replay always had). At real speed it plays at 1, and in
   * between it follows the replay's speed, so a dig at real speed or REAL SPEED (S) is not pitched down.
   */
  replaySoundSlow: 0.55,
  /** the close angle on a hit (TV, and the last attempt's replay): this far from the hitter (m), with this field of view (degrees) */
  replayClose: { dist: 5.0, fov: 50 },
  replayPre: 0.7,
  replayPost: 0.55,
  /**
   * The replay buffer (s): a whole Mini Rally point fits, serve to ball down (a rally ends by itself
   * at 25 s, `LONG RALLY`), and the walk to the next serve, which the rewind slider shows
   * too. Sized for 70 frames a second, the most `Replay.record` keeps: about 11 MB for twelve athletes.
   */
  replaySeconds: 36,
  /** R held this long (s, real time) replays the whole point; let go sooner, the last attempt */
  replayHold: 0.4,
  /**
   * The whole point (Mini Rally): from `pre` s before the serve's toss (the TV on the server from the
   * first frame: opening earlier, it panned over from the other side of the net) to the ball down, at real
   * speed, slowing to `replaySlow` only for the hits (a spike, a serve) within `slowHold` s of the
   * contact, and back up to speed over `slowRamp` s. Slowing for every dig and landing too made a
   * 7 s rally take 23 s to watch (the player's call: slow for the hits only, and short).
   */
  replayPoint: { pre: 0.1, slowHold: 0.12, slowRamp: 0.3 },
  /**
   * The whole point's TV view: a broadcast camera just past the boards on the long side (`x` m out,
   * `y` m up), panning along the court with the ball (`follow` of its z), with `fov`; and for each
   * attack the close angle beside the hitter (the one R uses) from `attackPre` s before the hit to
   * `attackPost` s after it. The camera glides from one spot to the next at `glide`/s and its aim eases
   * after the ball at `ease`/s: cutting straight there jumped it 13 to 22 m across the hall in a frame.
   */
  replayTv: { x: 10.5, y: 4.5, follow: 0.55, glide: 5, ease: 6, fov: 50, attackPre: 0.6, attackPost: 0.8 },
  /**
   * Your eyes in a replay: from your recorded eye, following the ball like a head turning on a neck,
   * critically damped at `rate` rad/s and never faster than `maxTurn` rad/s (a quick head turn is
   * 200 to 400 degrees a second), so a hard spike gets a moment ahead of it. Exactly where you looked
   * left the ball out of the frame about half the time (the eyes drop on the approach); the player
   * picked this over eyes that keep the ball centred with quick catch-up turns.
   */
  replayEyes: { rate: 9, maxTurn: 6 },
  /** a miss is replayed from further back than a highlight: the plant, the jump and the ball coming in (s) */
  replayMissPre: 1.3,
  /** and for this long after it: the ball going down (s) */
  replayMissPost: 1.0,
  /** the replay of a miss: camera distance beside the player (m) */
  replayMissDist: 5.5,
  /** plus this much per metre the ball was from them (a serve that lands across the court) */
  replayMissSpan: 0.5,
  /** it stands on the side away from the ball when the ball was at least this far to one side (m) */
  replayMissSide: 0.5,
  /** and never further out than this (m): in front of the boards (x = 9.1) */
  replayMissMaxX: 8.8,
  /** it looks at the player's chest (fraction of their height) ... */
  replayMissChest: 0.6,
  /** ... leaning this share of the way to the ball ... */
  replayMissLeadShare: 0.5,
  /** ... but no further than this (m): the player never leaves the frame */
  replayMissLead: 1.5,
  /** the most of that lead that may be upwards (m): their feet stay in the frame under a high ball */
  replayMissLeadUp: 0.5,
  /** a press this soon after the player's own touch is a habit (a double click), not a new attempt (s) */
  attemptOwnGap: 1,
  bloomStrength: 0.85,
  bloomRadius: 0.55,
  bloomThreshold: 1.0,
  intensity: 1.0,
};

export const AUDIO = {
  master: 0.8,
  sfx: 1.0,
  crowd: 0.55,
  /**
   * Your set loading in your hands: a soft tone rising from `f0` to `f1` (Hz) with the bar,
   * reaching `f1` as the bar reaches the green line, so the push can be timed by ear. `gain` is
   * its level at the top (it starts at `start` of that); held past the top it dies away within
   * `over` of the load again.
   */
  setLoad: { f0: 392, f1: 784, gain: 0.035, start: 0.35, over: 0.4 },
  /** a tip's sound at another pitch (1: the tip's): a roll shot's palm, the hands meeting on a joust's ball, and the ball squeezed out of it */
  softTouch: { roll: 0.75, meet: 0.55, joust: 0.85 },
};
