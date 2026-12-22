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
// (`jumpSwing`), how early hands go to where the ball will be (`meet`), the passing stance and what
// the platform does after the touch (`pass`), hand shapes (`hand`: how the fingers curl and spread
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
  },
  /** the stands: a lower tier behind the boards, a walkway, an upper tier on a balcony (metres) */
  bowl: {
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
   * The side step (shuffle), for a move across the body: the lead foot steps out, the trail foot
   * closes to it, and the feet never cross (the run's legs swing past each other; a side step's
   * don't). It takes over as the way of travel goes from `from` to `full` of the way sideways
   * (the share of the speed across the body), and never in a sprint. Each step pair covers what
   * the speed needs at `hz` pairs a second, between `min` and `max` body heights; the stance is at
   * least `width` body heights each side of the middle, and wider when the stride needs it so the
   * closing foot stops `gap` body heights short of the other. The feet stay low: `lift` body
   * heights. `rate` (1/s) is how fast the legs change from one way of moving to the other.
   * Coaching: a lateral move of a step or two is a side step with the chest to the ball (see
   * `AI.footwork`); cosmetic only, decision record 0008.
   */
  shuffle: { from: 0.55, full: 0.85, hz: 3, min: 0.2, max: 0.5, width: 0.13, gap: 0.08, lift: 0.025, rate: 10 },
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
  hand: {
    relaxed: { knuckle: 0.35, mid: 0.5, spread: 0.05, cup: 0, thumbOut: 0, thumbCurl: 0.15 },
    firm: { knuckle: 0.04, mid: 0.06, spread: 0.2, cup: 0, thumbOut: 0.2, thumbCurl: 0.05 },
    onBall: { knuckle: 0.59, mid: 0.25, spread: 0.2, cup: 0.11, thumbOut: 0.5, thumbCurl: 0.3 },
    passFist: { knuckle: 1.5, mid: 1.9, spread: 0, cup: 0, thumbOut: -0.4, thumbCurl: 0.1 },
    passWrap: { knuckle: 1.1, mid: 1.0, spread: 0, cup: 0, thumbOut: -0.4, thumbCurl: 0.3 },
    set: { knuckle: 0.51, mid: 0.8, spread: 0.3, cup: 0.15, thumbOut: 0.66, thumbCurl: 0.45 },
    window: { knuckle: 0.4, mid: 0.25, spread: 0.34, cup: 0.1, thumbOut: 0.6, thumbCurl: 0.6 },
    release: { knuckle: 0.12, mid: 0.12, spread: 0.36, cup: 0.04, thumbOut: 0.7, thumbCurl: 0.1 },
    block: { knuckle: 0.02, mid: 0.04, spread: 0.65, cup: 0, thumbOut: 1, thumbCurl: 0 },
    /**
     * one hand under a ball (the one-hand set): spread, the fingers curled up round its underside, the
     * pads of the three long fingers on it, the thumb and little finger round its sides
     */
    oneHand: { knuckle: 0.65, mid: 0.95, spread: 0.5, cup: 0.15, thumbOut: 0.7, thumbCurl: 0.45 },
    rate: 18,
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
   * finger, and the two then end at the edges of the simulation's hand.
   */
  blockPose: { hips: 0.6, follow: 90, letGoOut: 0.12, wristOut: 0.01 },
  /** a pass meets the forearms this far up from the wrists (fraction of the forearm); forearm thickness in body heights */
  platformContact: 0.42,
  forearmRadius: 0.018,
  /**
   * Hands and forearms are put where the ball is going, and wait: they start to move `from` seconds before
   * it arrives and are there `by` seconds before. The arrival is looked for up to `horizon` (s) ahead in
   * steps of `step` (s).
   */
  meet: { from: 0.5, by: 0.16, horizon: 0.7, step: 1 / 60 },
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
    window: { up: 0.23, fwd: 0.07, raise: 0.15, raiseYours: 0.09, out: 0.32 },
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
     * The wrist after the touch. On the ball it is cocked well back (the palm's place above does that);
     * the push unwinds it part of the way and turns the palm to where the ball went: up and forward
     * for a front set ("the palms are facing up and forward", Volleyball Canada's high-ball sheet;
     * "palms face the target", Steps to Success), up for a back set, only `backFace` of the ball's way
     * back in it ("a focus on pushing the fingers backwards", Volleyball Canada's 73 sheet). Never
     * past straight ("the wrist joint did not flex past the anatomical position of extension": film of
     * a national-team setter, 10 sets each of a high, a medium and an "A" ball, Maessen and Holt,
     * Dalhousie University), and bent back no further than `max` (rad) from the arm's line, `max[0]`
     * for a front set, `max[1]` for a back set (a wrist bends back 70 to 80 degrees at most). The palms
     * turned `inward` (of a palm's facing) towards each other, never away: the hands turned away from
     * each other is "a common mistake" (Volleyball Canada). Not a flick over: that is a lift.
     */
    wrist: { backFace: 0.2, inward: 0.3, max: [1.05, 1.3] as const },
    /**
     * The give: the hands meet the ball `give` (m) above where it is touched and come down with it over
     * the last `giveLead` (s), loading it (the palm's `load`, above). A real touch lasts a few
     * hundredths of a second: the AI's ball leaves on the frame it arrives, so the give is drawn on its
     * way in.
     */
    give: 0.045,
    giveLead: 0.07,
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
    reach: [0.1, 0.3] as const,
    straight: 1,
    straightFrom: [0.4, 0.9] as const,
    push: [0.05, 0.12] as const,
    slow: 4.5,
    fast: 8,
    backUp: 0.75,
    spread: 0.07,
    /**
     * Then the arms stay up `hold` (s, each set somewhere in the range) and come down over `relax` (s),
     * the elbows bending first. The set is over for the body `tail` (s) after the touch (longer than
     * the slowest push, hold and relax together). A set from the floor (`floor`) finishes quicker: its
     * hands stayed up with the palms open after the ball, held like a pose (MatusGib, 2026-12-05: the
     * palms stay "flared out for an extended period"). By eye on rendered frames, then measured on 29
     * all-AI Mini Rally floor sets (one seed): the arms start down at a median 0.22 s after the ball
     * left (0.3 s before) and are down at 0.44 s (0.66 s before). Jump sets keep `hold` and `relax`.
     */
    hold: [0.02, 0.24] as const,
    relax: 0.38,
    floor: { hold: [0.02, 0.1] as const, relax: 0.28 },
    tail: 1,
    /**
     * Letting go on the way down: the wrist is handed back from the set's path to the arm's own pose
     * over the last part of the way down, from `letGo.ik` of it; the hand's set facing is let go
     * `letGo.hand` times as fast as the arms come down (the hands turn loose before the arms are down).
     * The fingers open into the release shape `open` times as fast as the push (open before the arms
     * are long: "the fingers are wide open", Volleyball Canada). By eye.
     */
    letGo: { ik: 0.85, hand: 1.4 },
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
    sit: 0.03,
    drive: 0.16,
    driveShare: 0.65,
    heel: 0.022,
    absorb: 0.012,
    /**
     * After the touch the legs finish their drive `legsSlow` times as long as the arms' push (the legs
     * are slower than the arms). With the heels up the hips rise `heelHips` of the heels' lift: a hair
     * short of straight, the knees never lock. A heel goes up and down at `heelRate` (1/s), the foot
     * pivoting on its ball, `toeLever` of the foot in front of the ankle. By eye.
     */
    legsSlow: 1.3,
    heelHips: 0.9,
    heelRate: 25,
    toeLever: 0.75,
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
    archSpine: 0.15,
    archChest: 0.22,
    archHips: 0.035,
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
     * After a back set the head stays up and forward: it turns no more than `headTurn` (rad) after the
     * ball (setters do not watch their back set go).
     */
    headTurn: 0.35,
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
     * of the window's elbow pole: how wide this setter holds the elbows (`elbows`, a habit).
     */
    vary: {
      raise: 0.25,
      sit: 0.3,
      high: 0.06,
      spread: 0.5,
      wrist: 0.15,
      lag: 0.015,
      rise: 0.4,
      lean: 0.35,
      reach: 0.12,
      relax: 0.35,
      uneven: 0.05,
      down: 0.05,
      twist: 0.12,
      tilt: 0.07,
      window: 0.015,
      elbows: 0.2,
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
   */
  oneHand: {
    window: [0.04, 0.45, 0.02] as const,
    palm: { front: [0.1, -0.85, -0.45] as const, back: [0.1, -0.85, 0.3] as const },
    fingers: [0, 0.35, -1] as const,
    free: { out: 0.28, up: -0.03, fwd: 0.08 },
    lean: 0.22,
  },
  /**
   * After a pass the platform stays where it met the ball. A ball slower than `firmFrom` (m/s) is lifted
   * through: `lift` (m) over `liftTime` (s). One faster than `firmTo` is taken firm: the platform gives
   * `give` (m) and comes back within `giveTime` (s). The arms hold for `hold` (s), then let go over
   * `release` (s). A free ball arrives at 5 to 8 m/s, a serve at 17 to 25.
   */
  pass: {
    firmFrom: 6,
    firmTo: 14,
    lift: 0.09,
    liftTime: 0.2,
    give: 0.035,
    giveTime: 0.12,
    hold: 0.22,
    release: 0.2,
    /** the passing stance: how far the hips drop (body heights) and the trunk leans (rad, negative is forward) */
    crouch: 0.2,
    lean: -0.34,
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
      gap: 0.032,
      ahead: 0.012,
      thumbsDown: 0.2,
      reach: 0.99,
      fistThumb: { in: 0.3, rise: 0.4 },
      wrapThumb: { in: 0.7, rise: 0.7 },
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
   *   `drag` (m/s): how fast the far foot, its leg run out, comes off the floor before the jump.
   * - `stance`: half the feet's width waiting, at a jump and at a flying one; how far the hips are past
   *   the feet as that one leaves (`past`); how near side steps close (`apart`); the feet's distance off
   *   the line of the run (`track`), and clear of the other foot as they pass (`round`, from `pass[1]` to
   *   `pass[0]` apart along the net, `steer` 1/s: the trail leg comes across the front of the body).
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
   * - `lean`: the hips' share of the trunk's lean (the back and the chest take the rest).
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
};
