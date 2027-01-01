// Each drill's own numbers, and the lessons'. Owner: the drills.
//
// What each section controls:
//
// `BLOCK_DRILL`, `FREE_PLAY`, `MINI_RALLY`, `RECEIVE_DRILL`, `SERVE_DRILL`, `SETTER_DRILL`,
// `SPIKE_DRILL`: Each drill's own numbers, under the same keys where a drill has them: who is on
// court and where (`cast`), the ball the drill sends (`feed`), how long each part of a rep lasts
// (`timing`), what a rep scores (`points`), how much each result lifts the crowd (`crowd`), how
// long the drill's lines stay up (`say`) and how far off the start spot you may end a rep before
// you are walked back (`slack`). `COACH_TOSS`: the coach's toss to the setter, one toss for the
// Spike, Block and Receive drills. `RUN_UP_GO`: how fast the run-up guide's GO pulse dies away
// (Serve drill). `RUN_RINGS`: the run-up guide's timing rings, when to start your run and when to
// press jump (Spike drill and Mini Rally). `SET_PICK`: the ring at the spot your set goes to and the line for a
// call that comes too late (Setter drill and Mini Rally)
//
// `MATCH`, `BEST_OF`: The Match: what wins a set and a match, the order the six serve in, where
// each stands for a serve in each rotation, the server's eight seconds, and the lengths of a match
// a player can pick
//
// `TUTORIAL`: The first-run lesson and the serve lessons: their speeds (together, slow motion), how
// early cues show, how long the coach's lines stay, tries per rep, where the coach aims a serve and
// when a float's draw cue comes

import type { LevelId } from './ai';
import { ASSIST } from './skills';
/**
 * The Serve drill (src/game/modes/serveDrill.ts). The server starts `x` m right of the middle of
 * the end line (servers come from right back) and is walked back there between reps when more
 * than `startSlack` m off. A serve nobody has played or called `flightMax` s after the hit is
 * out. The rep ends when the serve is rated (their pass, an ace or a fault): the ball is dead and
 * the next rep starts `result` s later, long enough to see the pass leave the passer's arms and
 * read the rating (the Spike Drill's next set comes `SPIKE_DRILL.timing.result` s after a rep). It used to wait for the
 * receiving team to play the pass out to their attack; that made a rep twice as long, for what the
 * rating already says. Owner's call, after playing it.
 * A third-person camera starts the drill looking `lookDepth` m into their court, where a serve
 * goes: a full-power jump serve aimed shorter than about 7 m is in the net (the start screen
 * leaves the camera on mid-court, a spike's aim). In first person you look up at your toss, which
 * aims deep by itself.
 * The grade of a serve is shown to one side of the flight, not over it: from behind the server the
 * ball is 15 m away and a few pixels wide, and the grade text sat exactly on its path. (Tried
 * and taken out for now: narrowing the third-person view to half its field of view while the serve
 * is in the air, so a float's break could be seen from the end line.)
 * The three receivers' kit seeds count up from `cast.seed`. The crowd lifts by `crowd.ace` for an
 * ace (a serve rated 4) and `crowd.rated3` for a serve rated 3 (an overpass, or a pass out of
 * system), and not at all below that. `say` (s) is how long the opening line and the line naming
 * the serve you picked stay up. These five were tuned by play and first seen in the drill's first
 * commit (40cb538, 2026-11-14).
 * The serve's rating itself (0 to 4, the scale coaches chart serves on) is not a number to tune and
 * stays in the drill, as does the conversion from m/s to km/h.
 * `receive`: the receivers play `AI` with these two numbers in place of its own: how well they
 * pass (`AI.defenderSkill`) and how much a serve at 22 m/s or more spoils their timing
 * (`AI.passPressure`). They are `AI`'s numbers from before the Mini Rally's Pro serves went up to
 * men's international speeds, when `AI` was retuned to pass those as well as it passed the old ones.
 * Your serve in the drill did not get faster, so its passers did not get better (MatusGib,
 * 2026-12-20). Measured in the headless drill, 1,200 clean serves of each kind on 20 seeds, aimed at
 * the three receivers' spots, the average rating of your serve (out of 4) on `main`, with `AI`'s
 * new numbers and with these: jump serve (95 km/h) 2.31, 1.93, 2.32; jump float (73 km/h) 2.01,
 * 1.73, 2.01; float (62 km/h) 1.30, 1.21, 1.30. Jump serves passed to target: 27%, 42%, 27%.
 */
export const SERVE_DRILL = {
  x: 2,
  lookDepth: 7.8,
  startSlack: 0.5,
  flightMax: 6,
  result: 1.5,
  cast: { seed: 70 },
  receive: { defenderSkill: 0.7, passPressure: 3.5 },
  crowd: { ace: 0.8, rated3: 0.4 },
  say: { intro: 3.5, pick: 1.6 },
} as const;

/**
 * Every drill has a section of its own here, as the Serve drill has above, so a drill's feel is
 * tuned in this file and a difficulty can override it by name (docs/adr/0012). Where a drill has
 * them, the keys come in this order:
 * - `cast`: who is on court. `seed` is the look of each athlete's kit (`addAthlete`), and a spot
 *   is in metres on the court (the net is z = 0, the home team plays on +z).
 * - `feed`: the ball the drill sends.
 * - `timing` (s): how long each part of a rep lasts.
 * - `points`: what a rep scores.
 * - `crowd`: how much each result lifts the crowd (the amount handed to `DrillHost.crowd`).
 * - `say` (s): how long each of the drill's lines stays on the HUD.
 * - `slack` (m): how far off the start spot the player may end a rep before they are walked back.
 *
 * Where no reason is written for a number, none was recorded when it went in: it was tuned by
 * play, and the comment names the commit it was first seen in (`git log -S`).
 */

/**
 * The coach's toss to the setter starts a rep in the Spike drill, and in the Block and Receive
 * drills on the far side (mirrored there). The ball leaves `hand.x` m to the side of the coach's
 * feet and `hand.z` m nearer the net, `hand.y` m up. It is solved to come down through `targetY` m
 * over the setter's target (`SETTER_TARGET`, src/game/plays.ts) and to top out `apexAbove` m over
 * that target's height, rolling forward at `spin` rad/s. The same six numbers were written into
 * each of the three drills; they have one name so the three stay one toss. Tuned by play: first
 * seen in the Spike drill (8c7183c, 2026-11-02), then copied to the Block drill (0e1afe2) and the
 * Receive drill (9dee160).
 */
export const COACH_TOSS = {
  hand: { x: 0.1, y: 1.35, z: 0.3 },
  targetY: 2.1,
  apexAbove: 0.4,
  spin: 3,
} as const;

/**
 * The GO of the run-up guide, under the toss of the Serve drill's two jump serves: at the moment a
 * full run-up would start, the guide at your plant spot pulses, and the pulse dies away at `fade` a
 * second (it is gone in 0.4 s). Tuned by play: first seen in the Spike drill (659dff6, 2026-11-02)
 * and written again for the Serve drill (40cb538, 2026-11-14); the Spike drill has `RUN_RINGS` now.
 */
export const RUN_UP_GO = { fade: 2.5 } as const;

/**
 * The run-up guide's timing rings (Spike drill and Mini Rally, issue #117): two rings close in on
 * you, the first as a straight full sprint from where you stand must start (Shift+W), the second as
 * you must press jump for the plant. Each shows for the last `lead` s before its moment, closing at
 * one speed, so the gap between them is the run's own rhythm; at its moment it lights and is gone
 * `flash` s later. The run is timed off the toss or our pass, before the set: 2 s puts the run ring
 * up as the pass leaves the passer (the run starts about 1.1 s later in the Mini Rally), so you see
 * it coming (MatusGib, 2026-12-08: 1 s began too late). While you wait for the run the moment is
 * worked out again when you have moved `replan.dist` m or turned `replan.yaw` rad, at most every
 * `replan.gap` s; once the run is under way it holds. A run that would still be `miss` m off the
 * spot (the ball is too far to get to) is not timed from where you stand but from your run's start
 * (`planFromStart`), in the Spike Drill and the Mini Rally alike, so the hint is there on every ball
 * (the owner, 2026-12-28; it used to show no rings then). `miss` is the approach assist's (`ASSIST.approach.miss`): the rings show for the runs the assist
 * would run. (Not `AI.approachMiss`, though it is 0.6 too: that is when an AI hitter gives up on a
 * set, and may be tuned apart.)
 */
export const RUN_RINGS = {
  lead: 2,
  flash: 0.3,
  replan: { dist: 0.3, yaw: 0.35, gap: 0.1 },
  miss: ASSIST.approach.miss,
} as const;

/**
 * Your pick as the setter, in the Setter drill and in the Mini Rally (as its setter, or as the
 * libero backing up). A hitter's ring on the floor is drawn `ring.back` m further from the net
 * than their spot, and the ring your set goes to is lit to `ring.lit` (0..1). When you ask a
 * hitter for their fast set too late, the line that says they are committed stays up `late` s.
 * Both drills held the same three numbers; they have one name so the setter sees one thing in
 * both. Tuned by play: the ring was first seen in 050f289 (2026-11-07) and the line in 449976b
 * (2026-11-14).
 */
export const SET_PICK = { ring: { back: 0.15, lit: 0.95 }, late: 1.2 } as const;

/**
 * The Block drill (src/game/modes/blockDrill.ts): their coach tosses (`COACH_TOSS`), their setter
 * sets one of three hitters, and you block. Its numbers were tuned by play and first seen in the
 * drill's first commit (0e1afe2, 2026-11-02), apart from the two said otherwise.
 * - `cast`: you start `baseZ` m off the net (along the net: in front of their middle, where their
 *   quick is hit). Their setter's kit seed is `seed.setter`, the three hitters count up from
 *   `seed.hitters`, and their coach, at `coach` in their back court, has `seed.coach`.
 * - `feed.mine`: the share of sets that go to the hitter your position blocks in a match. The
 *   rest go to any of the three.
 * - `timing`: the first rep starts `intro` s after the drill does. In each rep the coach's arm
 *   starts `toss` s in and the ball leaves the hand at `release`. A rep nobody ended is over
 *   `liveMax` s after the toss, and the result stays up `result` s.
 * - `points`: `stuff` for a Perfect block that lands on their floor and `block` for any other that
 *   does, `soft` for a touch that stays in play or lands on yours, `tooled` when the ball goes out
 *   off your hands, `hitterError` when they hit it out untouched.
 * - `crowd`: for a stuff, a block point and a soft block.
 * - `say.intro`: the opening line (142263c, 2026-11-02).
 * - `slack`: small, so you are walked back to the same spot after nearly every rep and every read
 *   starts from the same place (8259b6b, 2026-11-03: it was 0.8 m).
 */
export const BLOCK_DRILL = {
  cast: {
    baseZ: 0.5,
    seed: { setter: 21, hitters: 22, coach: 4 },
    coach: { x: -3.4, z: -6.6 },
  },
  feed: { mine: 0.45 },
  timing: { intro: 1.2, toss: 0.3, release: 0.57, liveMax: 8, result: 2 },
  points: { stuff: 150, block: 100, soft: 60, tooled: 20, hitterError: 10 },
  crowd: { stuff: 1.2, block: 0.8, soft: 0.3 },
  say: { intro: 3.6 },
  slack: 0.15,
} as const;

/**
 * Free Play (src/game/modes/freePlay.ts): a ball machine sends the feed you chose (keys 1-4: a
 * set to you, a free ball, a float serve, a hard attack) and everything else is up to you. Its
 * numbers were tuned by play and first seen in the drill's first commit (9dee160, 2026-11-02).
 * - `machine`: where it stands for each feed: `set.behind` m behind the setter's spot
 *   (`SETTER_SPOT`) for a set, and a spot in their court for the others. For the attack it is drawn
 *   `tall` times its size. Every ball but a set leaves `mouth` m in front of it, toward the net.
 *   Its lamp is `lamp.soon` (red, green, blue; over 1 glows) from `lamp.before` s before a ball
 *   comes, and `lamp.idle` otherwise.
 * - `feed`: each ball leaves `fromY` m up. A free ball, a serve and an attack are aimed at you, off
 *   by a gaussian `spreadX` and `spreadZ` m. The free ball comes down to `toY` m and tops out
 *   between `apex` and `apex` + 1 m. The serve is a float at `speed` to `speed` + `speedRange` m/s,
 *   leaving between `angleMin` and `angleMax` rad of elevation. The attack is hit at `speed` to
 *   `speed` + `speedRange` m/s with `spin` rad/s of topspin.
 * - `timing`, with auto-feed on: the waits before a ball comes. A wait only runs down while no ball
 *   is in play (the last one is gone or lying still) and you are not serving one yourself. It is
 *   `first` s when the drill starts, `picked` s after you pick a feed and `restart` s after N.
 *   When a ball leaves the machine the wait is set to `between` s, and when that ball is called
 *   (in or out) it is cut to `afterOutcome` s: so the next ball comes `afterOutcome` s after a
 *   called ball has stopped, and `between` s after one that stopped without a call.
 * - `points`: for each of your touches, by its grade (a Miss scores nothing).
 * - `crowd.in`: your ball lands in their court.
 * - `say.intro`: the opening line.
 * One number stays in the drill: the 1000 that spreads the dice into a seed for the ball's float.
 */
export const FREE_PLAY = {
  machine: {
    set: { behind: 0.2 },
    free: { x: 0, z: -6.5 },
    serve: { x: 1.5, z: -10.2 },
    attack: { x: -0.5, z: -2.2 },
    tall: 1.6,
    mouth: 0.3,
    lamp: { soon: [2.5, 2.2, 0.4], idle: [0.3, 1.6, 0.4], before: 0.6 },
  },
  feed: {
    set: { fromY: 2.3 },
    free: { fromY: 1.2, spreadX: 1.2, spreadZ: 1, toY: 1, apex: 5.5 },
    serve: { fromY: 2.9, spreadX: 1, spreadZ: 1, speed: 16, speedRange: 2, angleMin: -0.4, angleMax: 0.6 },
    attack: { fromY: 2.85, spreadX: 0.9, spreadZ: 0.8, speed: 19, speedRange: 5, spin: 45 },
  },
  timing: { first: 1.5, picked: 0.8, restart: 0.4, between: 2.2, afterOutcome: 1.8 },
  points: { perfect: 30, good: 15, other: 5 },
  crowd: { in: 0.4 },
  say: { intro: 3.5 },
} as const;

/**
 * The Setter drill (src/game/modes/setterDrill.ts): a passer in the back court passes to you, you
 * set one of your four hitters and they finish against their six. Its pace is `TIMING.setterDrill`
 * (it had a name before the drills had sections). The rest was tuned by play and first seen in the
 * drill's first commit (9dee160, 2026-11-02), apart from the ones said otherwise.
 * - `cast`: you start `behind` m behind the setter's spot (`SETTER_SPOT`) with the camera pitched
 *   `lookPitch` rad. Your hitters' kit seeds count up from `seed.hitters` and their six from
 *   `seed.defence` (449976b, 2026-11-14); the passer, at `passer`, has `seed.passer`. `hitterSkill`
 *   is your hitters' skill, in place of `AI.hitterSkill`: the nearer 1, the smaller the error in
 *   the timing of their swing.
 * - `rings`: the size of the ring on the floor at each hitter's spot (`hitter`) and of the one
 *   where your dump lands (`dump`, 449976b). The ring your set goes to is lit (`SET_PICK.ring`),
 *   the others to `dim` (0..1).
 * - `feed`: every `wideEvery`th pass is off the net: its target is spread by `wide` m, the others
 *   by `tight` m. That spread is a gaussian away from the net, and `alongNet` of it along the net.
 *   The pass leaves the passer's arms `fromY` m up and `fromAhead` m in front of their feet, comes
 *   down to `toY` m at the setter's target (`SETTER_TARGET`) and tops out between `apex` and
 *   `apex` + `apexRange` m, with `spin` rad/s on it.
 * - `points`: for your set, by its grade (`perfect`, `good`, `other`), and `kill` more when your
 *   hitter puts it down.
 * - `crowd.kill`: your hitter's kill.
 * - `say`: the opening line, the line when you change row (449976b) and the line for a pass off
 *   the net (449976b). The line for a call that comes too late is `SET_PICK.late`.
 * - `slack` (142263c, 2026-11-02: it was 2.2 m in the first commit).
 */
export const SETTER_DRILL = {
  cast: {
    behind: 0.3,
    lookPitch: 0.25,
    seed: { hitters: 41, passer: 6, defence: 47 },
    passer: { x: -1, z: 6.8 },
    hitterSkill: 0.82,
  },
  rings: { hitter: 1, dump: 0.9, dim: 0.25 },
  feed: {
    wideEvery: 4,
    wide: 1.6,
    tight: 0.6,
    alongNet: 0.6,
    fromY: 0.85,
    fromAhead: 0.4,
    toY: 2.35,
    apex: 4.2,
    apexRange: 0.6,
    spin: 2,
  },
  points: { perfect: 100, good: 60, other: 25, kill: 50 },
  crowd: { kill: 0.7 },
  say: { intro: 3.2, row: 2.2, offNet: 2 },
  slack: 1,
} as const;

/**
 * The Serve Receive drill (src/game/modes/receiveDrill.ts): float serves, and every
 * `feed.attackEvery`th ball an attack off their coach's toss (`COACH_TOSS`). You pass to the
 * setter's target, and your setter and a hitter finish a good pass. Tuned by play and first seen
 * in the drill's first commit (9dee160, 2026-11-02), apart from `slack`.
 * - `cast`: where you receive from, by position (`spot`), where their server and their coach
 *   stand, and the kit seeds.
 * - `target`: a pass is aimed, and read, where it comes down through `y` m over the setter's
 *   target (`SETTER_TARGET`), and it tops out at `apex` m. The ring on the floor there has
 *   colour `ring` and size `ringSize`, and the halo at `y` turns at `haloTurn` rad/s.
 * - `rate`: how a pass is rated 0 to 3, here and in the Serve drill (which rates a serve by the
 *   pass it forces). Within `three` m of the target is a 3 and within `two` m a 2. Further off it
 *   is a 1 while a team-mate could still play it: no more than `playable.side` m from the middle
 *   of the court (the sideline is at 4.5), `playable.past` m past the net and `playable.deep` m
 *   from it (the end line is at 9). Anything else, and a pass that goes over the net, is a 0. The
 *   scale itself (the 3 of a perfect pass) stays in the drill.
 * - `attack`: their hitter in the dig rep. They aim at you, off by a gaussian `spreadX` and
 *   `spreadZ` m, tip `tipChance` of the time and swing with `skill` (`HitterBrain`).
 * - `feed`: a serve is aimed at you, off by a gaussian `spreadX` and `spreadZ` m, from up to
 *   `serveFrom` m either side of the middle of their end line.
 * - `timing`: the first rep starts after `intro` s. In a dig rep the coach tosses `toss` s in and
 *   their arm comes down `arm` s later. A rep is over after `liveMax` s, or as soon as the ball
 *   lies still and the rep is more than `rest` s old, and the result stays up `result` s.
 * - `points`: by the pass's rating, 0 to 3.
 * - `crowd`: `good` for a pass rated 2 or 3, `other` for any other pass.
 * - `say`: the opening line, the line that names the feed and the points.
 * - `slack` (142263c, 2026-11-02).
 */
export const RECEIVE_DRILL = {
  /** one server serves this many balls, then the next one's turn comes (`ServeCue.turn`: only how they serve looks different) */
  serverTurn: 3,
  cast: {
    spot: {
      OH: { x: -2.4, z: 6.4 },
      L: { x: 0, z: 6.6 },
      OPP: { x: 2.4, z: 6.4 },
      MB: { x: -0.8, z: 5.6 },
      S: { x: 1.6, z: 6.2 },
    },
    server: { x: 0, z: -10 },
    coach: { x: -3.2, z: -6.8 },
    seed: { server: 31, theirSetter: 32, theirHitter: 33, coach: 5, setter: 34, hitter: 35 },
  },
  target: { y: 2.35, apex: 4, ring: 0x7dff9b, ringSize: 1.8, haloTurn: 1.2 },
  rate: { three: 0.9, two: 1.9, playable: { side: 5.5, past: 0.2, deep: 9.5 } },
  /**
   * `tip`: one of those goes `across` of the way out to you along the net, but no more than `reach` m from the hitter
   * (further takes a tip over `AI.softShot.lob` s, and they would swing instead), and down this deep (m). With you more than
   * `run` m from the deepest of those they hit it instead: you could not get there. A roll shot is as in play.
   */
  attack: { spreadX: 0.9, spreadZ: 0.8, tipChance: 0.05, skill: 0.85, tip: { across: 0.5, reach: 3.2, run: 4.3, deep: [1.5, 3] as const } },
  feed: { attackEvery: 3, spreadX: 1, spreadZ: 0.9, serveFrom: 3 },
  timing: { intro: 1.2, toss: 0.6, arm: 0.4, liveMax: 11, rest: 2, result: 2.4 },
  points: [0, 20, 60, 100],
  crowd: { good: 0.35, other: 0.05 },
  say: { intro: 3, feed: 1, points: 1.2 },
  slack: 1.2,
} as const;

/**
 * The Spike drill (src/game/modes/spikeDrill.ts): the coach tosses to your setter (`COACH_TOSS`),
 * the setter sets your lane and you attack a target zone. Tuned by play and first seen in the
 * drill's first commit (8c7183c, 2026-11-02), apart from the ones said otherwise.
 * - `place`: where in the rotation (1 to 6) each position stands until you pick another: the front-row
 *   place players switch to for the attack, left front, right front and the middle. The setter's is
 *   right front, in the front row (from the back row there is no attack on two).
 * - `cast`: your setter's and the coach's kit seeds, and where the coach stands on your court,
 *   turned `coach.yaw` rad when placed. For the D they stand at `coachLeft`: the same spot mirrored
 *   about the setter, so the toss is as long and as high. At `coach` they were 1.3 m from the start
 *   of your run, and stood between you and the setter (the owner, 2026-12-29: "in my way").
 * - `zones`: the target zones on their court, each a rectangle from `x0` to `x1` and `z0` to `z1`.
 *   `pin` is for a left-side attacker and is mirrored for the opposite and the setter. A middle
 *   hits zone 1 or zone 5 (`middle`, 729d7bb, 2026-11-02).
 * - `block` (ce94650, 2026-11-03): key B puts up a pin blocker fronting your lane (`pin`) and then
 *   a middle closing next to them (`middle`). Each may shuffle `range` m along the net from home.
 *   The pin blocker lines up square on where you meet the ball (it reads you: `AI.hitterRead`) and
 *   the middle closes `closeInside` m inside that, hands to hands with it (`AI.middle.closeGap`,
 *   as in the Mini Rally). (It was 0.95 m inside with the pin blocker 0.25 m outside the ball,
 *   taking the line: the ball came at the seam.) They stand at z = `homeZ`, and
 *   one that is off is parked at `park` in their free zone (mirrored for the first). The shadow on
 *   their floor is drawn for hands reaching `handsAboveNet` m over the tape.
 * - `feed.setterApexAbove`: as the setter you attack the coach's toss, which tops out this much
 *   higher than a set to that lane would.
 * - `tight`: with tight sets on (key T), how far (m) off the net's plane every set is aimed: a ball
 *   to tip over the hands or to joust (`CONTACT.joust.net`), the setter's own miss on top.
 * - `guide`: a set that tops out less than `fastSetApex` m over your contact needs the run to
 *   start before the set, so its run is planned from the pass (729d7bb, 2026-11-02, with the set
 *   calls). A run that ends further than `RUN_RINGS.miss` m from the spot is timed from its start
 *   instead of from where you stand.
 * - `timing`: the first rep starts `intro` s after the drill does (`lessonIntro` in the first-run
 *   lesson, 1dd9e8a, 2026-11-04). The coach's arm starts `toss` s into a rep and the ball leaves
 *   at `release`. A rep nobody ended is over `liveMax` s after the toss and the result
 *   stays up `result` s.
 * - `points`: a kill scores the grade of your contact (`perfect`, `good`, `other`), one for every
 *   km/h over `speedOver`, `kill`, and `onTarget` more inside the zone. A ball tooled off their block
 *   scores the grade plus `tooled` (ce94650). Your own error scores nothing (the owner, 2027-01-01):
 *   a spike into the net, out or off an antenna is the other team's point. Turned down: keeping the
 *   timing and speed points on an error, to reward the contact. A hard ball into the net then
 *   outscored a soft one that landed in (a Perfect one scored +146). You still see your timing.
 * - `crowd`: `perfect` for a good kill off a full Perfect (`ContactEvent.perfect`: a Perfect that
 *   is not a tip and was at least half charged), `good` for any other good kill, and `other` for
 *   everything else.
 * - `say`: the opening line (729d7bb), the line when you change the block (ce94650), when you
 *   call a set (729d7bb), when you change rows (longer than a call: it says where you stand too), and
 *   after a back-row attack fault.
 * - `slack` (142263c, 2026-11-02, and the same from 729d7bb when you call another set).
 * Two numbers stay in the drill: the 3 block levels B cycles through and the conversion from m/s
 * to km/h.
 */
export const SPIKE_DRILL = {
  place: { OH: 4, OPP: 2, MB: 3, S: 2 },
  cast: {
    seed: { setter: 11, coach: 3 },
    coach: { x: 3.6, z: 6.4, yaw: 0.35 },
    coachLeft: { x: -1.6, z: 6.4 },
  },
  zones: {
    pin: [
      { name: 'Deep line', x0: -4.5, x1: -1.8, z0: -9, z1: -6 },
      { name: 'Deep cross', x0: 1.8, x1: 4.5, z0: -9, z1: -6 },
      { name: 'Seam', x0: -1.5, x1: 1.5, z0: -7.5, z1: -4.5 },
      { name: 'Sharp cut', x0: 1.5, x1: 4.5, z0: -4.2, z1: -1.5 },
      { name: 'Line short', x0: -4.5, x1: -2, z0: -4.5, z1: -2 },
    ],
    middle: [
      { name: 'Zone 1 (deep left)', x0: -4.5, x1: -1.5, z0: -9, z1: -5.6 },
      { name: 'Zone 5 (deep right)', x0: 1.5, x1: 4.5, z0: -9, z1: -5.6 },
    ],
  },
  block: {
    pin: { range: 1.5, closeInside: 0, seed: 47 },
    middle: { range: 4.6, closeInside: 0.6, seed: 48 },
    homeZ: -0.5,
    park: { x: 6.3, z: -2.5 },
    handsAboveNet: 0.35,
  },
  feed: { setterApexAbove: 0.6 },
  tight: 0.08,
  guide: { fastSetApex: 1 },
  timing: { intro: 1.2, lessonIntro: 0.45, toss: 0.35, release: 0.62, liveMax: 7, result: 1.9 },
  points: { perfect: 100, good: 60, other: 30, tooled: 50, speedOver: 70, kill: 50, onTarget: 100 },
  crowd: { perfect: 1, good: 0.6, other: 0.1 },
  say: { intro: 3.6, block: 1.8, call: 1.6, row: 2.2, fault: 2.4 },
  slack: 0.6,
} as const;

/**
 * The Mini Rally (src/game/modes/miniRally.ts): six against six, with you in your position.
 * Tuned by play and first seen in the drill's first commit (9472bd3, 2026-11-02), apart from the
 * ones said otherwise. How the two teams play is `AI`, not here.
 * - `cast.seed`: the kit seeds of your five team-mates, then of their six, count up from here.
 * - `maxTouches`: a rule of the sport, not a number to tune: a team has at most three hits to
 *   return the ball, and a fourth is the fault FOUR HITS (FIVB rule 9.1).
 * - `freeOver`: a third ball sent over without an attack, by you or by an AI player who is diving
 *   or on the run (one standing aims it: `AI.freeOver`), is aimed `depth` m into their court,
 *   anywhere across `width` m of it, to come down to `y` m after topping out at `apex` m.
 * - `ring`: the ring at the spot you are setting to: its first colour (the hitter's colour
 *   replaces it) and its size. Where it lies and how it is lit is `SET_PICK.ring`, as in the Setter
 *   drill.
 * - `marker`: the colour of the ball's landing marker (red, green, blue): green when the ball is
 *   yours, and the marker's own cyan otherwise (the cyan: 0ef3e42, 2026-11-03).
 * - `netHint`: within this distance (m) of the net the hint line is the blocker's.
 * - `timing`: the serve comes `prepare` s after the teams are set. A serve not hit `serveMax` s
 *   later is taken again. A ball lying on the floor ends the point once the rally is `rest` s old,
 *   and the next point is set up `dead` s after one ends.
 * - `crowd`: for your own kill, any other point of yours, and a point of theirs.
 * - `say`: the opening line, the line when you call a set (f234f1e, 2026-11-03), "Your ball!" and
 *   the libero's MINE! (6ff2d88, 2026-11-14). The line for a call that comes too late is
 *   `SET_PICK.late`.
 * - `slack`, and `walkBackMax`: the walk back to your spot is given this long (s), in place of
 *   `PLAYER.walkBack.maxT` (142263c, 2026-11-02).
 * One number stays in the drill, written three times: the 0.42 m a call's bubble sits over the
 * head of whoever calls. It is inside a callback handed to the HUD, and the trace compares the
 * text of that callback (scripts/trace.mjs), so giving it a name reads as a change to what is
 * shown, although the bubble is where it was. It gets its name in a change that is not a
 * `refactor`, or once the trace reads where the callback puts the bubble.
 */
export const MINI_RALLY = {
  cast: { seed: 50 },
  maxTouches: 3,
  freeOver: { width: 5, depth: 6.5, y: 0.5, apex: 5.2 },
  ring: { colour: 0xffffff, size: 1 },
  marker: { yours: [0.35, 1, 0.45], other: [0.3, 0.85, 1] },
  netHint: 1.4,
  timing: { prepare: 1.6, serveMax: 6, rest: 1, dead: 2.6 },
  /**
   * The flashback (#62, `Flashback`): the slider (X, `Rewind`) goes back to any moment kept in the
   * last `tape` s (sim time): 10, as F1 24's replay gives. The game is kept every `every` s. After your
   * own mistake a tip at the bottom says so for `tip` s: gone before the next serve. Game settings, not
   * the sport's.
   */
  flashback: { every: 0.25, tip: 3, tape: 10 },
  crowd: { yourKill: 1.2, yours: 0.7, theirs: 0.25 },
  say: { intro: 2.5, call: 1.6, yours: 0.9, mine: 1 },
  slack: 0.6,
  walkBackMax: 1.5,
} as const;

/** the lengths of a match a player can pick: one set, best of three, best of five */
export const BEST_OF = [1, 3, 5] as const;
export type BestOf = (typeof BEST_OF)[number];

/**
 * The Match (src/game/modes/match.ts): the Mini Rally's six against six, played as the rules play
 * it: sets, the rotation, the libero's replacements and a change of ends. How a rally itself is
 * played is `MINI_RALLY` and `AI`: a match changes none of it.
 * - `set`: a set is won at `points` with `lead` clear, the deciding set at `decider` (FIVB 6.2,
 *   6.3.2). In the deciding set the teams change ends when the first of them gets to `changeAt`
 *   (18.2.2). Rules of the sport, not numbers to tune.
 * - `order`: who starts at positions 1 to 6, which is the order they serve in (7.3.1). It is the
 *   common 5-1 line-up: the setter at 1, then an outside, a middle, the opposite, the other
 *   outside and the other middle, so the setter is opposite the opposite, and one outside and one
 *   middle are always in the front row. Other line-ups (the middle following the setter, a 6-2)
 *   were not built: one is enough to play a match, and this is the one most teams run.
 * - `rows`: the front-row positions and the back-row ones, each from the team's left to its
 *   right, so each back-row player is behind the front-row one at the same place in the list
 *   (7.4.1, 7.4.2).
 * - `serveClock`: the server has this long (s) after the whistle to hit the serve (12.4.4). It is
 *   yours too when you serve: past it the point is theirs.
 * - `cast.seed`: the kit seeds of your six team-mates, then of their seven, count up from here.
 *   `cast.bench`: where the one of the seven who is off the court goes (m: `x` out from the
 *   middle of the court on the benches' side, `z` from the net), by the boards, between the attack
 *   line and the end line, where the libero goes on and off (19.3.2.7). There they are out of
 *   sight, faded over `fade` s, until they come on again: nobody stands beside the court between
 *   rallies or during one (MatusGib, 2027-01-01). `cast.yours`: where you watch from while you are
 *   off: nearer, so the camera behind you is not in the boards. Their own guesses of a spot.
 * - `receive`: where each job stands for their serve, for each rotation (the number of turns the
 *   team has made, 0 to 5), in the team's own frame: `x` to the team's right, `z` from the net.
 *   Every one is in rotational order at the serve (7.4, the receiving team's rule:
 *   tests/rotation.test.ts holds that, and tests/match.test.ts that the players are still in it
 *   as the serve is hit), with at least
 *   0.7 m between two who must not change sides, and nobody past 4.2 m from the middle, where
 *   the coordinator stops them. The same three pass in each: the two outsides and the libero.
 *   They are the usual 5-1 serve-receive shapes from coaching diagrams, with these choices where
 *   teams differ: a back-row opposite stands deep, out of the passing (some teams pass with four);
 *   and with the setter at 1 (turn 0) nobody crosses the court. The opposite is
 *   at 4 and hits it from the left pin, standing as near as the coordinator lets it to where a
 *   left-pin run starts (`LANES.OH`: 4.85 m out, 3.7 m off the net), and the outside at 2 passes on
 *   the right, in front of its setter, and hits from the right pin (`Rotation.oppositeLeft`,
 *   `TeamAI.pinsSwapped`); the back-row outside passes on the left, and the libero between it and
 *   the outside at 2, on the far side of the pipe's run from its hitter (`AI.pipe.clear`: in the
 *   middle, it crossed in front of the pipe hitter).
 *   They stay there until the rally is over (`switchBack`). The owner's call (2026-12-17: "Opposite hits left"), from two coaching sources read
 *   only as search summaries (their pages could not be opened here): VolleyStation's guide to the
 *   rotations, that rotation 1 "is the only rotation with opposite attacks from zone number four",
 *   in which teams lose a lot of points; and Gold Medal Squared's rotation 1, "OP: Starts in Zone 4
 *   and hits Gos" and "H1: Passes in Zone 1 and hits Reds" (a go is a left-side set there, a red a
 *   right-side one). Turned down, after it had been built and played: the stack, the front row on
 *   the left with the outside hitting from the left pin and the opposite going to the right round
 *   the back of the three passers (4.4 m off the net by the left side line, `AI.round`), from a
 *   play-tester's report on issue #186 (MatusGib: "the opposite runs along the net to the right
 *   side. That is the shortest path, but on a real court it puts the opposite in the setter's way.
 *   The way this rotation is run in real games, the opposite runs behind all the other players to
 *   get to their hitting position"). Teams do run that stack (the Gold Medal Squared page lists it
 *   as an option); the owner checked it and turned it down as the default. (With it the opposite
 *   was set 43 of 187 first balls under the trial rule `freeAtToss` and 7 of 177 by the book, where
 *   it was round too late for most.) Placed by reading diagrams, not measured from video: the
 *   first numbers to look at if serve receive looks wrong in a rotation.
 * - `keepOrder`: until the serve is hit an AI team-mate who is in front of you in the line-up
 *   stays at least this far (m) nearer the net than you, and one behind you this far further from
 *   it, wherever you have stopped: when a passer steps back for a jump serve and you do not, they
 *   stop short of you. A step of a foot's length; their own number, not measured.
 * - `orderFault`: the receiving team's positional fault (7.5: a team out of rotational order as
 *   the serve is hit loses the rally; as the server tosses under `freeAtToss`), which the game
 *   calls on you only: its own players stand on
 *   the line-up's places. `slack` (m): you are out of order once the middle of your body is this
 *   far past the player you must stay behind, in front of or beside. The rule goes by the feet,
 *   and with a foot level with theirs you are still in order (7.4.3, from memory of the book, not
 *   read again); the game knows the middle of a body, so it gives a foot's length. Bent for
 *   playability: a referee has no such margin, and calls less often. `give` (m): how far from
 *   its place in the line-up a team-mate goes to stay on its side of you, nearer the net or
 *   further from it, when you step off yours: the step back a passer takes for a jump serve
 *   (`AI.sit.jumpBack`), no more. So a step back with the passers is no fault, and a setter who
 *   leaves for the net early is: a team-mate who followed you all the way there (as they did
 *   while nothing was called) would be pulled out of the pass. Their own numbers, not measured.
 * - `freeAtToss`: the receivers may leave their rotational order once the serving action has
 *   started, not only once the serve is hit. A TRIAL RULE, not the book's: the FIVB tests it in
 *   2026 (the Nations League, the U17 World Championships and the Continental Championships:
 *   the receiving team must be in order at the referee's whistle and may move once the server
 *   begins the serving action; from issue #186 and from news reports of the announcement, the
 *   test's own text was not read) and may change it or drop it after the season. `false` plays by
 *   the book (7.4: in order until the service hit). On, because the play-test that asked for the
 *   order to be called asked for this with it (issue #186), it is what the top of the sport plays
 *   this year, and it is the kinder rule to a newcomer: the order can cost a point for the second
 *   or so between the whistle and the toss, not until the hit. What the game takes as the start
 *   of the serving action is the toss leaving the hand: the one moment a float and a jump serve
 *   share and a receiver can see (a jump server's walk into the toss comes before it; whether a
 *   referee counts from that first step is not known here). What the teams do with it
 *   (`TeamAI.leaveEarly`): the setter leaves for the net on the toss and the middle and the
 *   opposite for their runs, a reaction time after it (`AI.reactionTime`); the three passers stay.
 * - `serverSpot`: where the server waits for the whistle, behind the end line, where the serve is
 *   tossed from: `x` is where along the line (2.5 m to the left of the middle, where the Mini
 *   Rally's server has always served from: their own number, and a server may serve from anywhere
 *   along the line, FIVB 12.4.3), `z` where a standing float starts (the end line at 9 m and
 *   `SERVE.float.back` behind it). A server with a jump serve in mind waits a run-up (`serveRoom`)
 *   behind the line instead (`Match.planServe`). It stood on its place in the court (2.6, 6) and
 *   went back after the whistle: "Players serving start in their base position and then run back,
 *   which looks odd" (play-test of #183, issue #186). The other five of the serving team have no
 *   place here: since the 2025-2028 rules only the receiving team must be in rotational order as
 *   the serve is hit, and the serving team is free to stand anywhere on its own court (7.4; from
 *   issue #186 and federation summaries of the change, the rule book itself not read). So they
 *   stand where they defend from (`FORM.defense`: the middle in the middle of the net with a
 *   blocker either side, the back row in its base), which is where a team went the moment its
 *   serve was hit when it still had to line up in order. Until this was reworded the match stood
 *   them in order, the front row together at the net (six spots here, `serveLine`).
 * - `timing`: a set's result stays up `setBreak` s before the next set is set up. The whistle for
 *   a serve waits for an AI server who is still on the way back to the end line, and for AI
 *   receivers still on the way to their places (`Match.teamsSet`), at most
 *   `serverWait` s longer than it would have come (`MINI_RALLY.timing.prepare`); past that the
 *   server is put there. The player who rotates to 1 comes from the net: up to 13 m to where a jump
 *   serve starts, about 4 s at a run, most of it gone by the time the ball is set up. Their own
 *   number, not measured: a referee waits for the server, the game for no longer than this.
 *   `endScreen` (s): how long after the last point of a match the game stops and the end screen
 *   comes up. As long as the banner of a point shows (`MINI_RALLY.timing.dead`) and a little more:
 *   time to see the ball come down and to read who won, and well short of the banner's own
 *   `say.match`, which nobody should have to sit through to learn that the match is over (it
 *   looked stuck: the banner went, the players stood there and only the hint line, off unless
 *   turned on, said N plays again). Their own number, not measured.
 * - `review`: the end screen's one line about what to practise ("Work on next"), from the timing
 *   of your touches by skill (`reviewOf`, src/game/matchStats.ts). A skill is looked at only with
 *   `minTouches` graded touches or more: under that one touch moves its share by a fifth or more,
 *   and the line would name whatever you happened to do twice. The skill with the largest share
 *   of touches off time (Early, Late or Miss) is named when that share is `offShare` or more;
 *   under it nothing stands out, and the line says what went best instead. Both their own
 *   numbers, not measured: the first to tune if the line picks on a good match or praises a
 *   poor one.
 * - `crowd`: for a set of yours, a set of theirs, and the match (either way).
 * - `say` (s): how long the lines stay up: the serve you picked, your place after a rotation, what
 *   a fault of the order was (a sentence to read: as long as a set's line), the end of a set and
 *   of the match.
 * - `switchBack` (m): with the setter at 1 on their serve the opposite plays the left pin and the
 *   outside at 2 the right one until the rally is over (`TeamAI.pinsSwapped`). You may go back to
 *   your usual side yourself: this far past the middle of the court while the ball is theirs, and
 *   the other one takes the side you left. The edge of the outside third of the net (zone 2 or 4,
 *   on a court 9 m wide in three lanes of 3 m), so a step across to help in the middle is no
 *   switch. Our own number, not measured.
 */
export const MATCH = {
  set: { points: 25, decider: 15, lead: 2, changeAt: 8 },
  order: ['S', 'OHa', 'MBa', 'OPP', 'OHb', 'MBb'],
  rows: { front: [4, 3, 2], back: [5, 6, 1] },
  serveClock: 8,
  keepOrder: 0.3,
  cast: { seed: 110, bench: { x: 8.3, z: 5.2 }, yours: { x: 6.9, z: 5.2 }, fade: 0.4 },
  receive: [
    {
      S: { x: 4.2, z: 7.2 },
      OH1: { x: 3.3, z: 5.6 },
      MB: { x: -0.4, z: 1.3 },
      OPP: { x: -4.2, z: 3.7 },
      OH2: { x: -2.4, z: 5.8 },
      L: { x: 1.3, z: 6.3 },
    },
    {
      S: { x: 0.9, z: 3 },
      OH1: { x: -2.9, z: 5.6 },
      MB: { x: 2.9, z: 1 },
      OPP: { x: 1.8, z: 2.3 },
      OH2: { x: 2.8, z: 6 },
      L: { x: -0.2, z: 6.3 },
    },
    {
      S: { x: -3.4, z: 1.9 },
      OH1: { x: -2.6, z: 5.6 },
      MB: { x: -4, z: 0.9 },
      OPP: { x: 3.6, z: 2.8 },
      OH2: { x: 0.2, z: 6.4 },
      L: { x: 2.8, z: 6 },
    },
    {
      S: { x: -4.2, z: 0.7 },
      OH1: { x: -2.5, z: 5.6 },
      MB: { x: -3.2, z: 1.3 },
      OPP: { x: 3.6, z: 7 },
      OH2: { x: 0, z: 6.4 },
      L: { x: 2.7, z: 6 },
    },
    {
      S: { x: 0.8, z: 0.8 },
      OH1: { x: -2.9, z: 5.6 },
      MB: { x: 2.4, z: 1 },
      OPP: { x: 1.4, z: 7.2 },
      OH2: { x: 2.8, z: 6 },
      L: { x: -0.2, z: 6.3 },
    },
    {
      S: { x: 2.6, z: 0.8 },
      OH1: { x: -2.7, z: 5.6 },
      MB: { x: -3.8, z: 1 },
      OPP: { x: -3.9, z: 7 },
      OH2: { x: 0.2, z: 6.4 },
      L: { x: 2.8, z: 6 },
    },
  ],
  orderFault: { slack: 0.3, give: 1 },
  freeAtToss: true as boolean,
  serverSpot: { x: -2.5, z: 10.1 },
  timing: { setBreak: 6, serverWait: 4, endScreen: 3 },
  review: { minTouches: 6, offShare: 0.35 },
  crowd: { yourSet: 1.4, theirSet: 0.5, match: 1.6 },
  say: { serve: 1.6, place: 3, fault: 5, set: 5, match: 8 },
  switchBack: 1.5,
} as const;

/**
 * The first-run lesson (game/tutorial.ts). Three reps of the Outside high ball, with less help
 * each time: together (the ball waits for you), slow motion (you drive, nothing waits), full
 * speed. Speeds are fractions of real time. None of this touches the grading windows.
 */
export const TUTORIAL = {
  /** how fast the lesson's clock eases to the speed a moment asks for (1/s). A moment the ball waits at is taken at once. Tuned by play */
  clockEase: 10,
  /** the welcome line, before the first toss (s, real time; any key moves on) */
  welcome: 2.2,
  /** the coach's line after a rep (s, real time; any key moves on after `resultMin`) */
  result: 3.6,
  resultMin: 1,
  /** together: the set in flight before your run, your run, the plant, and in the air */
  watchScale: 0.6,
  runScale: 0.7,
  plantScale: 0.5,
  airScale: 0.35,
  /** together: time eases down over this long (s, game time) into a moment you have not acted on yet, to no slower than `crawl` of the speed */
  easeLead: 0.16,
  crawl: 0.25,
  /** a cue shows this long (s, game time) before its moment */
  cueLead: 0.45,
  /** when you drive, a cue shows a reaction time (s, game time) before its moment, so acting on it is on time */
  reactLead: 0.12,
  /** together: you rise this long (s, game time) before the arm cue */
  drawDelay: 0.07,
  /** together: the ball is held this late (s) in the Perfect window for your release */
  sweetErr: 0.015,
  /** together: the coach aims your swing this deep (m) into their court, straight down your line */
  aimDepth: 6.5,
  /**
   * The serve lessons (one per serve, on the Serve Drill: toss, then the spike's run, jump, draw
   * and hit). Together, the coach aims the serve `serveAimDepth` m deep (a full-power jump serve
   * aimed shorter than about 7 m is in the net), and a standing float's draw cue comes
   * `floatDraw` s before its best contact: time to draw the arm all the way (`TIMING.chargeFull`)
   * and a reaction time more.
   */
  serveAimDepth: 7.8,
  floatDraw: 0.55,
  /** slow motion rep: the speed from the set to your landing */
  slowScale: 0.6,
  /** tries at the together rep, the slow rep and the full-speed rep before the lesson moves on anyway */
  tries: 2,
  /** back from a pause, a release of the attack button within this long (s, real time) is the click that took the pointer back, not a swing */
  resumeGrace: 0.4,
  /** nothing pressed for this long (s, real time) while the ball waits: the cue pulses harder and Skip lights up */
  nudge: 6,
  /** a rep where you moved less than this (m) from the start never ran */
  ranDist: 1,
};

/**
 * What a drill reads of the player's settings. It is handed them by whoever runs it
 * (`DrillHost.settings`), and it sees these and no others: the rest of `Settings` is the app's and
 * the display's. A setting a drill starts to read is moved here from `Settings`, which extends this.
 */
/** what the rotation map shows (`DrillSettings.rotationMap`) */
export type RotationMapView = 'live' | 'base' | 'off';
export const ROTATION_MAP: readonly RotationMapView[] = ['live', 'base', 'off'];
/** when the floor shows who you must stay in order with (`DrillSettings.rotationLines`) */
export type RotationLines = 'auto' | 'on' | 'off';
export const ROTATION_LINES: readonly RotationLines[] = ['auto', 'on', 'off'];
/** the levels `auto` shows them at: the players who are still learning the rotations (MatusGib, 2027-01-01) */
export const ROTATION_LINES_AT: readonly LevelId[] = ['rec', 'club'];

export interface DrillSettings {
  /** your body jumps by itself to set a pass in system (the jump set; on by default). Off: the jump is yours (Space) */
  autoJumpSet: boolean;
  /** Mini Rally, when you set: a second ball you can't get to is called HELP for you at the read (on by default). Off: only H calls it */
  autoHelp: boolean;
  /** Mini Rally: after your own mistake a tip at the bottom says X rewinds (on by default). X works either way */
  flashbackTip: boolean;
  /** when you set: the hitter you picked stays picked for the next ball (on by default; off: back to the outside) */
  keepSetPick: boolean;
  /** when you set: rings on the floor where your hitters hit from (off by default: the marker over the hitter and the arc say it) */
  hitterSpots: boolean;
  /** your run-up: the spot it takes off from, and the rings that time it (the Serve Drill: GO) */
  runUpGuide: boolean;
  /** the view is from the player's eyes (the Serve drill aims its first look by it) */
  firstPerson: boolean;
  /**
   * the Match, between rallies: a small map of your side of the court says if you are in rotation, with
   * everyone where they stand now (`live`) or on the middle of their place, 1 to 6 (`base`). M, or a tap on it, goes between the two
   */
  rotationMap: RotationMapView;
  /** ...and lines on the floor from you to the ones you must stay in order with: at the levels they help most at (`ROTATION_LINES_AT`), at every level, or never */
  rotationLines: RotationLines;
  /** the Match: how many sets it is played over (one, best of three, best of five) */
  bestOf: BestOf;
  /** the Mini Rally's level of play: the league both teams play in (LEVELS) */
  level: LevelId;
}
