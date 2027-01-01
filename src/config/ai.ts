// How the AI players read, decide and err. Owner: the brains.
//
// What each section controls:
//
// `AI`: How long a jump set with the dump on holds their middle (`middle.dumpHold`) and when it
// goes up with a setter it has seen dump (`middle.withSetter`); A pin hitter
// going inside: how far off square the run is, how much speed is kept through the plant and how
// much of it goes into the ball (`insideRun`); Your green set: who their middle bites on
// (`greenBite`, `greenBlockGuess`) and your hitter's bounce (`greenBounce`); how much an AI
// hitter's run across the court curves (`approach`); how late a hitter can still be asked for a
// fast set out of system (`oosAsk`); How often the pipe's hitter looks for the open spot
// (`pipe.open`), the 3 m line kept clear by a back-row hitter's take-off and the libero's hand set
// (`backRow`), where a scramble's ups go (`up`, `diveUp`), no approach for a set out of reach
// (`approachMiss`), no overhand free ball from deep (`freeOver.bumpFrom`); Reaction time and skill
// of hitters, blockers, defenders, setter accuracy; the Mini Rally middle blocker (`middle`: its
// reaction and read of the set, how often it commits on the quick or cheats to a pin, how close it
// closes on the pin blocker, how late it still jumps and how far it reaches sideways) and pin
// blockers (`wing`: how late a pin still goes up, how far out it goes at the antenna); how much
// room team-mates give each other (`giveWay`) and when the defence split-steps (`splitStep`); who
// the setter sets (`setWeight`) and how often the pipe (`pipe`); an AI
// hitter misreading the user's block (`userBlockMisread`), who takes a ball (`pick`: first there
// takes it, the seam goes to the libero or you, the setter only when nobody else is close, a second
// ball the libero gets to is the libero's, and in defence (their attack, a tip, a free ball, a ball
// off a block) every ball it gets its platform to in time (`AI.digReach` from its feet):
// `liberoDig`; serve receive by lanes; no HELP call on a ball that is down `dive` s before anyone
// arrives); a block only from the net (`blockNet`), what players without the ball do in each of the
// ten situations (`sit`: the back row moving along the net with the ball, pin blockers fronting
// their hitters, the serve-receive transition and back-up, following the pass, waiting deeper out
// of system, closing on a scramble, each player's own offset for the rally), arriving on the
// hitter's contact instead of early (`pace`), turning to run a ball down (`chase`); where an AI
// free ball over goes (`freeOver`: a deep corner or short, wherever they aren't); perimeter defence
// read spots and reaction times (`defence`), early transition and the front row's transition off
// the net after a block (`transition`, `approachOff`: no quick from the net) and covering our
// hitter in the real 3-2 spots (`cover`: when, the middle at the net, the setter on the 3 m line,
// the back row behind and deep, how fast a coverer reads a ball off the block); when the setter
// calls the pass (`setterRead`), where off the net it is in, semi- or out of system
// (`zones`); the AI's serves (`serve`: how hard (`pace`), jump share,
// run-up, toss, error, where they aim); the attack: swing timing error (`attackErr`), the open spot
// (`openShot*`, `digReach`, `digTop`, `blockReachBand`), where a quick goes (`quickShot`), how
// often the setter goes to the middle (`quickWeight`), fast sets to the pins (`tempo`), tool, roll
// and recycle shots (`toolShot`, `rollShot`, `recycleShot`), what a hitter under the ball does
// instead of a weak swing (`offSpeed`: a wipe off the block, a tip, a roll to the open court, or a
// hard swing through it); a backup's set off a hard ball (`backupSet`: the libero's or anyone's,
// how hard it is by time, distance and the run under it, how much it misses, the one barely reached
// that is bumped instead; never a set to the user), what an AI dive does with the ball (`diveUp`: a
// bit up, toward the middle) and when a free ball is aimed (`freeOver.aimSpeed`); how far out a
// ball must land before a receiver lets it go (`outJudge`) and how much a hard ball rushes an AI
// passer's timing (`passPressure`); first balls overhand (`overhand`), dives (`dive`, `stretch`: a
// last-ditch dive at a ball just past the hands; `anyway`, `anywayFar`: now and then a dive at one
// out of reach; `react`: none before a reaction
// to the touch; `back`, `chase`, `quick`: backwards only at the end of a chase, at a ball that
// isn't fast) and a second player running at a ball the first may not reach (`scramble`); your
// green set as a point (their middle's wrong guess, the wings' late read, the diggers' late start:
// `greenSet*`, `greenBlockGuess`) and how much harder your bad set is to hit (`badSetErr`,
// `badSetTip`); when a hitter backing off the net is ready for a called tempo run
// (`transitionReady`, `transitionLatest`); how often an AI setter runs a play from the wheel, on a
// free ball and off a perfect serve-receive pass (`plays`)

import { BLOCK, type ServeKind } from './skills';

/** how a team plays a semi-system pass: as one, in system, or HIGH (`AI.semiAs`) */
export type SemiAs = 'semi' | 'in' | 'out';

export const AI = {
  reactionTime: 0.18,
  /**
   * Mini Rally team-mates give way (`src/ai/giveWay.ts`): a player walking to a spot keeps `room` m
   * (centre to centre) from the others, looking from `soon` to `ahead` s along both paths. When
   * somebody comes inside it, the player weighs the way wanted itself, `headings` ways to go (each
   * at full speed and at `slow` times it), and stopping: how far each is from the way wanted,
   * `weight` times the share of `room` it gives up, `wait` times the speed it gives up (a team-mate
   * who stands there does not move out of the way by being waited for), and `keep` times the change
   * from how it moves now (no dithering). It never steps towards a team-mate closer than `touch` m.
   * Whoever plays the ball (or the user) keeps their line; two walkers share the room.
   * `ahead`, `weight` and `wait` were picked on 20 all-AI Pro games of 30 min (2026-12-20), for the
   * fewest players held up for over 0.3 s and the fewest within 0.5 m of each other; the rest is by
   * judgement. They were picked while the way wanted was the command scaled by its length twice;
   * with that put right they held, on 20 all-AI Pro games of 15 min, seeds 1 to 20 both times
   * (2026-12-20): walking time held up for over 0.3 s 0.54% before, 0.23% after; the longest
   * hold-up after a block 1.03 s, 0.67 s (over 0.5 s in 13 of the games, in 2); team-mates within
   * 0.5 m of each other 0.0092%, 0.0107% of the time, inside the spread from game to game.
   * `slow` is by judgement: a step aside at half pace. Headings at the player's own pace were tried
   * on the same games and turned down (2026-12-20): they keep a jog between points at its pace past
   * a team-mate beside it, but held players up for over 0.3 s more of the walking time (0.23% to
   * 0.37% in place of the slow ones, about 0.21% to 0.31% as well as them), and in place of them
   * the Rec side no longer played soft twice as often as Pro (`tests/levels.test.ts`).
   * `net` (m): this near the net it is "at the net": the way round a team-mate there is behind
   * them, and team-mates there meet shoulder to shoulder (`shoulderToShoulder`). The depth of the
   * strip the blockers and the hitters at the net work in, their own number (it was written out in
   * the code). `tie` (m): two walkers at the net this near the same depth are side by side, and
   * the one on the left goes round (`giveWay`): a judgement, a hand's width.
   */
  giveWay: { room: 0.9, ahead: 0.6, soon: 0.2, headings: 24, slow: 0.5, weight: 5, wait: 0.8, keep: 0.15, touch: 0.6, net: 1.5, tie: 0.1 },
  /**
   * A match, their serve: a hitter whose run starts across the court from its place in the line-up
   * goes round the back of the passers (`TeamAI.wayRound`): the back-row opposite at left back,
   * going to the D with the setter at 2. (Built for the opposite with the setter at 1, stacked on
   * the left: "the opposite runs behind all the other players to get to their hitting position",
   * MatusGib, issue #186. The owner turned that down: it hits from the left, `MATCH.receive`. The
   * measurements below are from that rotation, as it was then.) `wide` (m): "across the court" is from more than this far
   * to one side of the middle to more than this far to the other, so a middle's few steps over
   * the middle of the net are not it. `behind` (m): it passes this far behind each passer, and
   * `beside` this far to the side of the first and the last when it comes from, or goes to, in
   * front of them: more than `giveWay.room`, so no passer has to step out of its way. `reach`
   * (m): a corner of the way is turned this far short of it. Their own numbers: a player passes
   * behind a team-mate at a little over arm's length, and every 0.1 m of `behind` is way to run
   * (rotation 1, eight runs of 24 serves under the trial rule `MATCH.freeAtToss`: the opposite
   * was set 52 of 190 first balls along the net, 43 of 189 round the back at 1 m and 37 of 190
   * at 1.2 m, and hit every one; at 0.9 m with a `reach` of 1.2 m it was set 58 and 3 were not
   * hit). `set` (m): the setter sets a hitter who is still on its way round, not yet running in,
   * only with this far or less to go to where its run starts: a couple of strides. Measured in
   * the pull request, rotation 1, ten runs of 24 serves with no such limit: of 32 sets to an
   * opposite still 2.4 m or more from where its run starts, none was hit (it never got to the
   * ball), and all 29 to one already running in were; at 3 m, 1 set of 53 was not hit.
   * A setter who starts behind a passer goes up the outside of them, `beside` m off, aiming `ahead` m past them until
   * it is level (`TeamAI.setterWay`).
   */
  round: { wide: 1.5, behind: 1, beside: 1.1, reach: 0.9, set: 2, ahead: 2 },
  /**
   * Mini Rally defenders reading their set (the back row, the off-blocker peeling off the net and
   * the middle back stepping into a seam: `TeamPlayer.digging`) go to their read as fast as they
   * can, facing the ball (a side shuffle, a backpedal, from further off a cross step with the hips
   * open), never turned to run, and split-step on their hitter's contact: a `dip` s load, then `air`
   * s off the floor (0.2 s is a ~5 cm hop), in which the feet stop, landing on the contact into a
   * deeper stance for `settle` s, there or short of the spot. They get low as they play the ball,
   * not before. (Coaches: defenders move while the set flies and time a split step to the
   * attacker's contact, from a high ready stance, "hips loaded with their torso upright", lowering
   * the body as they play the ball; tennis players reached a ball ~0.1 s sooner with one. For now
   * it is only the body's movement, not a faster reaction.) The passers split-step on the other
   * team's serve too, off the floor as it is served and landing as they read it. MatusGib,
   * 2026-12-06: the off-blocker "get to position by turning and running ... real life there is a
   * back pedal and side shuffle"; then, of defenders held to a shuffle's pace and stopped low a
   * quarter second before the hit, "the players now look very slow and they stop too quickly ...
   * potentially adding a split step, players should be quick enough to get into positions".
   */
  splitStep: { dip: 0.08, air: 0.2, settle: 0.3 },
  /**
   * Mini Rally perimeter defence (`src/ai/defence.ts`): where each defender reads to as their set
   * flies, in metres. Coaching sources give the line digger ~1 m inside the sideline and ~6 m deep,
   * and the off-blocker "10 x 10 ft" (~3 m off the net, ~3 m in); the rest is inferred (AI-movement
   * notes, section 9). Defenders act on the set `react` s after it (± `reactSd`), with a read of
   * where it goes that starts `readErr` m off, and on a hit `hitReact` s after it (± `hitReactSd`).
   */
  defence: {
    react: 0.25,
    reactSd: 0.05,
    readErr: 0.9,
    hitReact: 0.22,
    hitReactSd: 0.04,
    /** a pin attack is further than this from the middle of the net; a back-row one further than `backOff` off the net */
    pinX: 1.6,
    backOff: 1.6,
    /** line digger: this far inside the sideline, this deep */
    lineIn: 1.0,
    digDepth: 5.75,
    /**
     * The line digger's lane: from its sideline this far in (m). It stands in the middle of it
     * (`lineIn`), so a ball landing there is one it plays without a run; one landing further in is
     * the cross digger's or the middle back's (the seam, zone 6), and a coach calls it cross. Our
     * scouting reads line or cross by it (`AI.wing.scout`), so the block's read and the digger's lane
     * agree. Our own geometry (twice `lineIn`), not a measurement.
     */
    lineLane: 2.0,
    /** cross digger: this far outside the inside blocker's shadow, and at least `sideIn` inside the sideline */
    crossOutside: 0.5,
    /**
     * Cross digger, against a back-row ball at the pin (further off the net than `backOff`: the D): this
     * share of the way out from the block's shadow to the far sideline (0: beside the block, 0.5: the
     * middle of the open court). From 2 m back the block hides less court than from the net, so beside
     * it the digger stood in the middle of the court with zone 5 empty behind them. Our own number,
     * not a coach's: measured on 100 to 220 D balls each in all-AI Pro matches, the D killed
     * (untouched) 57% beside the block, 40% at a quarter, 29% at a third and 15% at a half. A third
     * is what the D killed before it moved out to the pin (29%), and what the front-row opposite does
     * (29 to 33%).
     */
    crossOpen: 0.33,
    sideIn: 1.0,
    /**
     * Middle back: against a closed block it stays deep at `middleBack` (the end line is 9 m: feet
     * just inside), `middleBackCross` m to the cross side of the block's inside edge, no further than
     * `middleBackMaxX` from the middle (MatusGib: deeper, around 9 m, beside a closed block). Against a
     * block that leaves a seam it steps up onto the seam's line at `middleBackSeam`: a ball through a
     * seam is a hard, straight ball that lands shorter than a deep cross shot over a closed block
     * (MatusGib, 2026-11-10). When it sees our block will leave one (our middle still too far from
     * our pin blocker to close by the hit, `TeamAI.readBlockSeam`) it comes up and in to the point
     * on the seam's line nearest it, no shallower than `seamMin` and `sideIn` inside the sideline
     * (MatusGib, 2026-12-03: "if there is a gap in the block the player in 6 should recognise this
     * and come closer and more into the gap"). Before, it stepped to `middleBackSeam` deep on the
     * line, but no more than `middleBackMaxX` from the middle: off a pin the line runs across the
     * court, so that spot was metres off it. `seamMin`: about the 3 m line plus a step, where a
     * ball through the seam is the cross digger's or the off-blocker's anyway. Our numbers.
     */
    middleBack: 8.8,
    middleBackSeam: 7.0,
    seamMin: 4.0,
    middleBackCross: 1.0,
    middleBackMaxX: 3.0,
    /** off-blocker: this far off the net, this far in from its sideline */
    offOff: 3.0,
    offIn: 3.0,
    /**
     * our blockers on a pin set: the pin blocker lines up on the attack, shaded at most this far off it
     * (`pinShade`: outside against a hitter who hits line, inside against one who hits cross; the middle
     * closes `AI.middle.closeGap` inside it); a blocker's hands reach this far either side
     */
    shade: 0.25,
    handHalf: 0.325,
    /** against the quick: the middle back cheats up a little, to this depth */
    quickMiddleBack: 7.5,
    /** against a pipe (all three at the net block it, `AI.wing`): the corners step in and forward to here (x from the middle, depth), the middle back to this depth */
    pipeCornerX: 2.2,
    pipeCornerZ: 5.3,
    pipeMiddleBack: 8.0,
  },
  /**
   * Early transition: on an easy first ball (their free ball over, or our block softening their
   * attack to under `softSpeed` m/s) that our passer reaches with `spare` s to spare, the setter
   * releases to the net and the front row leaves it to approach, `read` s after the touch. Once
   * they have started they keep going: nobody turns back to the net half way.
   *
   * The back-row setter also releases to the net on its own on every ball coming over that someone
   * else is playing (their attack, a tip, a free ball or an overpass, a ball off either block), as
   * soon as it has read the touch (`AI.defence.hitReact`; `AI.cover.react` for a setter covering
   * our hitter), without waiting to see how good the first ball will be (MatusGib, 2026-11-14: a
   * setter still standing in defence when the pass is plainly going to be in system).
   * "The setter releases from their defensive position immediately to run the offense"
   * (FreeCoachingDrills, transition attack tempo drill).
   *
   * The front row transitions after every block: once a blocker is back on the floor and has read
   * the hit (`AI.defence.hitReact`), a ball that stays on our side (by the block, off it, a tip)
   * sends every front-row player who isn't playing it off the net to their approach start; one
   * our block sends back over keeps them at the net to block again. A hitter starts a quick or a
   * fast set only from at least `approachOff` m off the net: a middle who blocked gets off the net
   * first and comes in with a real approach, never a standing quick ("land, turn and get off the
   * net": USA Volleyball, blocking transition footwork).
   *
   * A hitter sets off on a called run or a quick only while its takeoff (a quick's: the setter's
   * touch) is more than `setOff` s away: nearer than that it is too near the takeoff to set off on
   * the run, and it waits for a high ball instead (its call strip says High). Tuned in play, not
   * measured: a third of a second is about the plant alone, and nobody runs a quick from a stand.
   */
  transition: { read: 0.3, softSpeed: 10, spare: 0.3, approachOff: 2.0, setOff: 0.3 },
  /**
   * Who takes a ball (serve receive, a dig, a free ball): the team-mate who gets there first. The
   * first `shuffle` m are shuffled, the rest run, so further away is never quicker. A ball in the
   * seam (one that two get to within `seam` s of each other, about 0.7 m of running) is the
   * libero's or the user's: one preference, never both added up, so the user is never sent to a
   * ball a team-mate is standing next to. The setter is sent only when nobody else gets there
   * within `setter` s of it: a ball at its feet it digs, and someone else sets. A ball off a block,
   * or a second ball the setter can't get to, is the libero's whenever it gets there with `libero` s
   * to spare: it calls off whoever was sent (a real libero takes every one of those it can). In
   * defence (their attack, a tip, a free ball) every ball an AI libero gets to in time, with
   * `liberoDig` s to spare (its platform there, `AI.digReach` from its feet, not its feet under the
   * ball), is the libero's and it calls off whoever was sent ("the libero should
   * always take the ball if he can": MatusGib, 2026-11-20; before, it needed 0.3 s to spare on a
   * free ball and claimed nothing of their attack, and 8 of 30 free balls it could reach went to a
   * pin hitter getting ready to attack). A ball off a block it takes on the same terms (with its
   * feet under the ball, a soft block beside a hitter landing at the net went to the hitter: "the
   * libero does not always take the ball even though they are in time", MatusGib, 2026-11-20; 9 of
   * 200 block balls coming down in our court in 16 x 600 s of all-AI rally went to the outside, 0
   * after). It calls "MINE!" on a free ball it takes and on a ball it takes from a team-mate who gets
   * there first. A ball that slow that nobody else is under in time (their platform there by the
   * time it is at platform height) is dug low: the claim counts the libero's platform there before
   * the ball is `AI.dive.low` m off the floor (where a defender's brain runs at a falling ball), not
   * at platform height (MatusGib, 2026-11-29: their outside's tip into the middle short of the 3 m
   * line was "your ball", with you just off the net, "but the libero can defo get it". Measured: the
   * libero, sent anyway, passed those tips on its feet at 0.43-0.70 m, 1.15-1.20 s after the tip;
   * counted to 0.75 m it was 0.02-0.08 s late). It claims that ball with a dive too, `diveReach` m
   * further than its dig on its feet (measured, sent anyway: it dived and dug tips it was 0.3-0.7 m
   * short of on its feet, and missed those 1.0 m or more short). Most of the claim on those tips is
   * the dive's reach: they take about 0.05 s to drop from platform height to `AI.dive.low`, so to
   * change which tips the libero calls, tune `diveReach`. A ball a team-mate is under is claimed as
   * before: no low dig or dive in front of them (a free ball dropping beside you stays yours).
   * The claim, short and long, is the AI libero's only: you as the libero are sent to a ball you get
   * to first, as any player is, and can go for any other you want. You are never told a ball is yours
   * because the AI libero would take it: when you dive is yours to choose, and the team-mate beside
   * it would have played it (MatusGib, 2026-11-29: "as a lib you should be able to take a ball from someone else
   * if you want to but you should not be forced to take the balls the same way the ai lib does").
   * Only a ball down `mine` s or more after the libero is sent is called off an AI
   * team-mate, or reached for with its arms past one: a hard-driven ball goes to the libero only when
   * its feet get there in time (it takes the seam), otherwise to whoever it comes at, with no time to
   * shout (a word and a team-mate backing off: our own judgement; a 100 km/h spike to the back court
   * is down in 0.4 s, a roll shot, a tip, a free ball or a soft block in 1 s or more). A ball first
   * called the user's that the libero takes is always called, however soon it is down: never taken
   * off the user without a word. Serve
   * receive still goes by lanes. And between the user and an AI libero, any first ball the libero gets
   * to (with `libero` s to spare) is the libero's ("if the libero can take it, it takes it":
   * MatusGib, 2026-11-14); a serve only in the seam (the libero there within `seam` s of the
   * user, lanes counted as below): a serve in the user's lane is theirs (MatusGib, 2026-11-18;
   * measured before: the libero took 7 of 63 serves meant for an outside user, every one landing
   * 0.2-1.4 m from them, 0.5-1.1 s nearer the user). A ball is called early: once it has been the
   * user's for `call` s the libero no longer takes it off them. The setter calls HELP only on a ball
   * somebody can still get to: one that will be down more than `dive` s before the first of them
   * arrives (a shank into the stands) is the other team's point, and nothing is called. A serve is
   * received in lanes: a passer's run forward, to a ball coming down in front of them, counts only
   * `lane` of its length when choosing who takes it, so a serve short of the middle passer is theirs
   * and not the passer's two metres to the side of it (MatusGib, 2026-11-15: "it is right in front
   * of them"). An easy ball is met up at the waist (`CONTACT.passHeight`) by a player who can be under it in
   * time at `waist.pace` of their shuffling speed, but for the last `waist.slack` m; any other is taken lower,
   * a moment later. Which of the two is settled `waist.settled` s before the platform goes out.
   */
  pick: {
    seam: 0.15,
    setter: 0.2,
    shuffle: 1.5,
    libero: 0.1,
    liberoDig: 0,
    mine: 0.8,
    diveReach: 0.8,
    call: 0.4,
    dive: 0.5,
    lane: 0.3,
    waist: { slack: 0.15, pace: 0.6, settled: 0.05 },
  },
  /**
   * An AI free ball over (a third ball nobody can attack) goes where it is hard to play: deep to a
   * back corner (`deep` m off the net, `side` m off the middle) or short, just over the net (`short`
   * m), whichever spot their nearest player is furthest from (plus up to `guess` m of guesswork).
   * `apex`/`shortApex`: the arcs. From further than `bumpFrom` m off the net it is always bumped,
   * never played overhand: nobody pushes a ball 12 m with the fingers (MatusGib, 2026-11-15).
   */
  freeOver: { deep: 7.3, short: 2.0, side: 2.8, apex: 5.0, shortApex: 4.0, guess: 1.0, aimSpeed: 2.0, bumpFrom: 6.0 },
  /**
   * A backup set (the setter dug the first ball or can't get to it: the libero sets, or whoever is
   * closest when the libero can't get there either) is as good as the ball lets it be: out of
   * system a team nearly always still puts a high ball up to a pin, just a rougher one (MatusGib,
   * 2026-11-14). Its difficulty (0-1, never under `base` for the libero, `otherBase` for anyone
   * else) grows as the time to spare drops under `easy` s, as it is played further than `offEasy`
   * m from the setter's spot (1 at `offEasy` + `offHard` m), and with the run under it: beyond
   * `runEasy` m, up to `run` at `runEasy` + `runHard` m, plus up to `away` more the more that run
   * goes away from the net (the set then goes back over the shoulder). Only over `noSet` (give or
   * take half of `noSetJitter`: a ball barely reached) is no set tried: it is bumped up high to the
   * 3 m line. A set that is tried misses its target by `miss` m (along the net, off the net, apex:
   * one sigma) times the difficulty, but never peaks lower than `minApex` m above the hitter's
   * contact: however rough, it is a high ball its hitter has time to get to, not a line drive
   * over the net. A set to the user misses the same way (MatusGib, 2026-12-13: no special treatment).
   */
  backupSet: {
    base: 0.2,
    otherBase: 0.35,
    easy: 0.8,
    offEasy: 3.0,
    offHard: 6.0,
    runEasy: 1.5,
    runHard: 5.0,
    run: 0.5,
    away: 0.5,
    noSet: 0.95,
    noSetJitter: 0.1,
    miss: { x: 1.2, z: 0.5, apex: 0.8 },
    minApex: 1.2,
  },
  /**
   * An AI dive (Mini Rally) keeps the ball alive and no more: it goes between the two `apex` values
   * (m) above the hands and between the two `carry` values (m) toward
   * the middle of the court, up to `turn` rad to either side of that line, for a team-mate running
   * with the diver to play: no two dives pop it up to the same place. (A free ball over is aimed,
   * `freeOver`, only by a player moving slower than `freeOver.aimSpeed` m/s: one still scrambling
   * just gets it over.) The highest is what a dive can send a soft ball (`CONTACT.passPower.dive`
   * and some of the ball's own speed, about 6.5-7 m/s): that pops it up a metre or two. It was
   * aimed 2-3.8 m up (with a metre more for any dive), then cut back to what the dive could do,
   * short of where it was aimed.
   */
  diveUp: { carry: [0.8, 3.5] as [number, number], apex: [1.0, 1.8] as [number, number], turn: 1.0 },
  /**
   * A scramble's second ball: one nobody could set (the setter called HELP, the libero could not
   * get under it either) is just kept up by an AI player, somewhere a team-mate can get to:
   * between `near` and `far` m from where it was played, towards the middle of our court give or
   * take `turn` rad, peaking between the two `apex` values (m) and at least `over` m above where it
   * was played, no nearer than `net` m to the net
   * and at most `out` m outside the lines. It used to go to one spot every time (the middle of
   * the court on the 3 m line, 5.2 m high), so every scramble ended with the same free ball from
   * the same place (MatusGib, 2026-11-15: far more randomness in where the ups go). The third
   * ball is then played from wherever that is. (The sizes are inferred.)
   */
  up: { near: 1.0, far: 5.5, turn: 1.3, apex: [3.0, 6.5] as [number, number], over: 1.0, net: 1.5, out: 0.5 },
  /**
   * Covering our hitter, `read` s after our setter sets, low and facing the net, so a ball blocked
   * straight down is dug back up. The spots are the real ones (3-2 coverage: CoachingVB, hitter
   * coverage strategy; US Sports Camps, how to cover your hitter). On an attack from a pin the
   * three close are the middle at the net (`net` m off it, `inside` m inside the hitter), the
   * setter on the 3 m line (`line` m) between them, and the back-row player on that side `behind`
   * m behind the hitter by the sideline (on the right the setter has left right back, so the middle
   * back comes over); the other two split the deep court (`deep` m), one down the line, one cross
   * court. A middle attack is covered like a middle attack is defended: the setter close behind,
   * the two pins on the 3 m line either side, the back row stays. A back-row attack: the middle
   * under the block, the setter and the left back close. They hold it until the attack is over the
   * net, then go back to base defence. Low and watching the hands, a coverer reacts to a ball off
   * the block in `react` s (a defender reading a hit: 0.3 s), still so `hold` s after the cover ends.
   */
  cover: { read: 0.2, net: 1.2, inside: 1.3, line: 3.0, behind: 2.5, deep: 6.3, react: 0.12, hold: 0.6, share: 1 },
  /**
   * An AI hitter's swing timing is off by this much (s, 1 sd) plus 0.06 x (1 - skill): Early sails
   * long, Late goes into the net, Good scatters the shot. Men's pros still miss: about 62% kills at
   * 47% efficiency off a perfect pass (PlusLiga), so with ~10% of attacks blocked, roughly 5-8% are
   * hit out or into the net.
   */
  attackErr: 0.06,
  /**
   * An approach is only run for a ball the hitter gets to: one whose simulated run ends more than
   * this far (m, the feet) from where the ball must be met is not jumped for. A called run (a
   * quick, a go) that far off is not started and the hitter waits for a high ball; a set that far
   * out of reach (too tight, too flat, too far along the net) is left to whoever can keep it in
   * play. A hitter never goes up beside a ball it can't touch (MatusGib, 2026-11-15:
   * misconnections between the AI setter and hitter; measured: a flat backup set, the hitter in
   * the air 2.3 m from it). The player's approach assist and run-up rings have their own
   * (`ASSIST.approach.miss`), the same today: this one is an AI hitter giving up on a set, and
   * may be tuned apart.
   */
  approachMiss: 0.6,
  /**
   * A block goes up at the net: a blocker further than this (m) off it does not jump. One caught
   * off the net (it left to approach, and the ball came straight back) runs in and goes up late
   * from the net, or not at all: nobody blocks from 2 m out in the court.
   */
  blockNet: 0.9,
  /** opponent hitter skill 0..1 */
  hitterSkill: 0.8,
  blockerSkill: 0.5,
  /** how often an AI hitter tips a set it could swing at out of habit, not because it saw the floor open (that one: `softShot`) */
  tipChance: 0.02,
  /** a ball on the net with a hand across from it: how well an AI player times its push (0-1, src/game/joust.ts), give or take `spread` (1 sd) */
  joust: { timing: 0.7, spread: 0.2 },
  /**
   * Tips and roll shots that are meant (src/ai/softSpot.ts). A hitter with no open spot for a hard
   * swing looks for one behind the block, `take` of the time, and tips when the quickest digger
   * misses it by `open` s or more, counting everyone at full speed from a standing start (measured, all-AI
   * at Pro, before `lob`: 40% of those score, 18% of the ones within 0.05 s of being reached, 5% of the rest; with `take` at 0.35 Pro played soft on 22% of its attacks, against 17% before there
   * were meant tips, and Rec has to do so twice as often). `eye`: how often it has seen where the
   * defence stands at all; if not, the ball goes over the block in front of it (`blind`: how deep,
   * and `across` of the way out it is). Spots `inside` m in from the lines, up to `reach` m along
   * the net from the hitter, `near` s from the best one, at the depths (m) of each shot; `across` and
   * `along`: the grid. `over`: how high over the tape a ball is met when nobody knows yet (m).
   *
   * A tip that would be in the air longer than `lob` s has to climb over the block, and that is a free ball: they swing
   * instead (MatusGib, 2026-12-26). Only a hitter in trouble sends one, to get the ball over: reaching for it, or
   * meeting it less than `low` m over the tape. At Pro a tip is now 0.79 s in the air, 0.86 before.
   */
  softShot: {
    eye: 1,
    take: 0.27,
    open: 0.08,
    inside: 0.35,
    reach: 5,
    near: 0.05,
    across: 12,
    along: 0.4,
    tip: [1, 3.2] as [number, number],
    lob: 0.95,
    low: 0.4,
    roll: [2.8, 6.8] as [number, number],
    blind: { across: 0.8, tip: [1.5, 3] as [number, number], roll: [4, 6.5] as [number, number] },
    over: 0.7,
  },
  /**
   * How often an AI hitter plays a light hit instead (`share`, of the sets it could swing at): a soft
   * roll shot at one of your defenders, landing within `spread` m (1 sd) of where they stand. A tip
   * sends a defender running to the net; a lower league hits more and tips less, softly, at
   * whoever is there (MatusGib, 2026-12-17: "at the lower levels the ai should hit more instead of
   * tipping but they should be light hits ... a roll shot roughly at the positions where the
   * defenders are"). None at Pro. It goes at a defender more than `behind` m behind the 3 m line,
   * and lands at least `side` m in from a sideline, `short` m or more from the net (deep enough to
   * be rolled, not tipped) and `end` m in from the end line; with nobody
   * back there, `empty` m deep in the middle. (Court geometry, not tuning.)
   */
  lightHit: { share: 0, spread: 0.7, behind: 1.5, side: 0.6, short: 4.8, end: 0.8, empty: 6 },
  /**
   * A blocker reads the hitter, not only the set (`hitterContact`, src/ai/read.ts): from their plant
   * or their jump it sees where the top of the jump is and when, and takes the ball to be met where
   * it comes nearest the hand there, from `early` s before the top to `late` s after it. A ball
   * that never comes within `reach` m of that hand is not the hitter's to hit, and the blocker goes
   * on its read of the set. Coaching: "you cannot block the ball, you block the hitter"; jump just
   * after the hitter on a high ball (watch the approach and the arm once the set is out). The window
   * is a hitter's: the hand gets to the ball in the last 0.05-0.17 s of the swing
   * (`TIMING.swingMin`/`swingMax`) and a hitter meets the ball near the top, a little either side
   * of it when early or late on the set; `reach` is the arm at full stretch
   * (`CONTACT.spikeReachStretch`) and about a ball's width more. A blocker already watching the
   * hitter sees their plant `plant` s after it starts, a reaction time as the middle's to a touch
   * (`middle.react`), and their take-off at once. Our own choice, measured in the pull request, not
   * taken from a study. A planting hitter is taken to leave the floor `short` s before a full plant
   * (`PLAYER.loadMax`, where the jump goes on its own): where the approach planner has a hitter
   * release (`planApproach`'s `hold`), and a quick set expects it (`quickSetFor`). One read of the
   * plant for every blocker (`hitterSeenUp`, `hitterRelease`): a middle committed on the quick sees
   * the same plant at the same moment as a blocker reading the set. One the set was not for is
   * taken as the hitter (you, attacking a team-mate's set) only if they meet the ball within
   * `other` s of when the set comes to be hit as the blocker reads it (`watchHitter`): about the
   * spread of a hitter early or late on a set (`early` to `late`), and a little more. A middle
   * running the quick, whose hand passes the set as it leaves the setter, is a decoy: taken for the
   * hitter, it pulled the AI's middle up with it (all-AI Mini Rally: stuffs 11.5% to 8.9% of
   * attacks; in 600 s their middle was taken for the hitter 125 times). Our own choice. Except while
   * the hitter the set is for is still coming for it, running `run` m/s or more towards the net (or
   * planting): then that is who the blocker watches, whoever else meets the ball first (`comingForIt`),
   * so the middle's decoy on a go does not make the pin blocker late for its own hitter. A hitter on
   * the last steps of an approach runs faster than this; one waiting or drifting does not. The same
   * as the free-ball read's run (`freeRead.run`) today, our own number, kept apart so tuning one does
   * not move the other.
   */
  hitterRead: { early: 0.15, late: 0.25, reach: 0.8, plant: 0.12, short: 0.02, other: 0.35, run: 2.5 },
  /**
   * The AI blockers' own numbers (`src/ai/blocker.ts`, `src/ai/middle.ts`), named so they can be
   * tuned and a level can change them. Unless said otherwise each is a first guess from the first
   * version of the AI block (before 0.2.0), never measured against a source: tune by play and the
   * block sweep.
   * - `jump`: a block jump is this x the standing jump (`standingJumpFrac`): a standing jump with
   *   the arms swinging up into it. `armsTop` (s): the hands top out this long after the body.
   * - `peakAfter` (s): an AI times its block so its hands top out this long after the hit. Nothing
   *   says why: the hands are then still rising as the ball arrives (at the hit the pin blocker is
   *   about at its top in the Spike Drill recordings, a middle 0.1 s short of it). Timed 0.04 s
   *   instead, the stuffs did not change (pull request #171). `quickLate` (s): on a quick the
   *   block goes up with the hitter and is this much later on top, a touch late more often than
   *   not. `commitAfter` (s): a middle committed on the quick has its hands top out this long after
   *   their middle's hand.
   * - `handsDown` (s): the hands come down this long after the feet are back on the floor.
   * - `attackY` (m): a set is taken to be hit as it comes down through this height (until the
   *   hitter is read, `hitterRead`); a set that never comes down that high (a quick, a shoot) is
   *   hit at the top of its arc, if that is over `quickApex` (m). `passY` (m): a middle reads where
   *   their pass will be set as it comes down through this height.
   * - `backCourt` (m): an attack further off the net than this is not blocked, and their middle
   *   further off it is no threat for a quick; `commitNear` (m): a middle commits on their middle
   *   only within this of the net; `wingNear` (m): a pin blocker within this of the net is at it.
   * - `netOff` (m): how far off the net a blocker stands to block; `homeOff` (m): back home
   *   between balls. `arrive`, `homeArrive` (m): how near its spot it stops; `sprint`,
   *   `middleSprint` (m): from how far it runs; `turn` (m): a middle further than this from its
   *   spot runs with its hips turned (a crossover), nearer it faces the net.
   * - Skill (`blockerSkill`, 0-1; `s` is 1 - skill): the read of the set is `readErr[0] + s x
   *   readErr[1]` m off (1 sd), the jump `jumpErr[0] + s x jumpErr[1]` s off; a middle reacts to
   *   the set in `react.middle[0] + s x react.middle[1]` s, a pin blocker in `react.pin`. A
   *   drill's middle commits to a far pin `commit[0] + skill x commit[1]` of the time and is fooled
   *   by the quick `fooled[0] - skill x fooled[1]` of it. A level below Pro widens the read, the
   *   jump and a pin blocker's reaction too (`LEVELS`): a social blocker watches the ball, not the
   *   setter, and goes up when it feels right (Rec, at its skill: the set read about 1.1 m off, the
   *   jump 0.16 s off, a pin blocker off 0.49 s after the set; a Pro: 0.5 m, 0.065 s, 0.25 s).
   *   Starting values, set on the level card (`npm run levels`): with the hands the same against
   *   anyone's attack (docs/adr/0016), this is where a lower level's block is kinder to your
   *   attack, and to everyone's.
   * - `range` (m): how far from home a drill's blocker goes along the net, and `zoneSlack` (m)
   *   further for an attack in its zone; `closeFar` (m): a drill's closing middle further than
   *   this from the attack closes `closeBehind` m inside it.
   * - `upNear` (m): on time, a blocker goes up within this of its spot; `lateAfter` (s), `lateNear`
   *   (m): a middle still on its way goes up this late, if this near.
   */
  blocking: {
    jump: 1.1,
    armsTop: 0.05,
    peakAfter: 0.12,
    quickLate: 0.1,
    commitAfter: 0.05,
    handsDown: 0.15,
    attackY: 3.25,
    quickApex: 2.4,
    passY: 2.6,
    backCourt: 4.5,
    commitNear: 2.5,
    wingNear: 1.5,
    netOff: 0.45,
    homeOff: 0.5,
    arrive: 0.3,
    homeArrive: 0.4,
    sprint: 1.2,
    middleSprint: 1.0,
    turn: 1.2,
    readErr: [0.15, 0.7] as [number, number],
    jumpErr: [0.02, 0.09] as [number, number],
    react: { middle: [0.08, 0.15] as [number, number], pin: [0.12, 0.25] as [number, number] },
    commit: [0.3, 0.4] as [number, number],
    fooled: [0.35, 0.25] as [number, number],
    range: 2.2,
    zoneSlack: 0.4,
    closeFar: 1.6,
    closeBehind: 1.1,
    upNear: 0.8,
    lateAfter: 0.06,
    lateNear: 0.9,
  },
  /**
   * The Mini Rally middle blocker (`src/ai/middle.ts`). It acts on a touch (their pass, their set)
   * `react` s after it (± `reactSd`, 1 sd). Its read of where the set is going is `readErr` m off
   * along the net at the setter's touch (1 sd), an error that shrinks to nothing as the ball gets to
   * the hitter. It watches the setter's hands (coaching: the middle's eyes are on the setter), so it is
   * off 0.12 s after the touch: at 0.24 s an in-system high ball left a 0.12-0.65 m seam 11 times in
   * 12, at 0.12 s 2 times in 12, 1-5 cm wide (AI movement 4, in the pull request).
   */
  middle: {
    react: 0.12,
    reactSd: 0.04,
    readErr: 0.9,
    /**
     * The setter's own attack holds it: off a jump set by a front-row setter who could have dumped
     * it (the dump was on, src/game/callRuns.ts), it reads the set this much (s) later. A middle has to
     * honour a setter in the air at the net until the ball leaves the hands; a setter on the
     * floor, or in the back row, holds nobody. A starting value, not yet tuned on seam counts.
     */
    dumpHold: 0.05,
    /**
     * It may go up with their setter (issue #186: a dump has to be something their block can take).
     * A block cannot react to a dump: the ball is over the tape 0.1 to 0.2 s after it leaves the
     * hand, less than it takes to see it (`react`). So a middle who expects one goes up with the
     * setter, on a guess made off the pass like its commit on the quick, and when the setter sets
     * after all it is in the air and late for the hitter: that is what a dump is for.
     *
     * It guesses so only for a setter in the front row, off a pass that comes down within `near` m
     * of the net where a dump is played (the ball, up at the hand: a setter's feet are then within
     * a metre of the net, as the pass is still coming in; from further off a dump takes longer to
     * come down and their floor defence has it: `CONTACT.dump`), and as often as their team has
     * seen that setter dump such a ball (`Scout.dump`), never more than `max` of the time: it has hitters to mind. What they have seen
     * starts at 0 (a setter who has not dumped is not jumped with) and each tight front-row second
     * ball moves it `learn` of the way to 1 (a dump) or to 0 (a set). It lines up `inside` m towards
     * the middle of the court from where the ball comes down to the setter: a dump goes across the
     * setter's body (to the left of a setter facing the left pin), and both of the player's spots
     * cross the tape 0.5 to 0.7 m inside the hand (`CONTACT.dump.short`, `deep`). Its hands are timed for a
     * ball played `over` m above the tape (the ball's centre; the player's dump is met at 2.76 m)
     * and crossing `AI.blocking.commitAfter` s later.
     *
     * And a dump they did not expect is seen late. Their defenders react to an attack `AI.defence
     * .hitReact` s after it, set for it and watching the hitter's arm. A setter's second ball looks
     * like a set until it has left the hand, and a team sitting in base for the hitters has its
     * eyes on them: it sees a dump `surprise` s later still, less the more it expects one (none of
     * it once what they have seen is at `max`). Nobody has timed that on a court for us, so
     * `surprise` is chosen, inside what is known of an event one is not waiting for: it takes up to
     * twice as long to react to as an expected one (drivers braking: 0.7 s expected, 1.25 s
     * unexpected, 1.5 s surprised; Green 2000, "How long does it take to stop?", read as a search
     * summary), which for `hitReact` is up to 0.22 s more; our wing blockers lose `AI.wing
     * .surprise` to an inside ball they did not expect. It decides a race: a short dump is in the
     * air 0.75 s from 0.5 m off the net and 0.87 s from 1.4 m, and their middle, the nearest of them,
     * has a hand on it 0.75 s after the touch when it sees it in `hitReact`. Measured in a match,
     * the setter autopilot dumping one first ball in three, well timed and short: with no late read
     * 1 of 22 was down untouched; at 0.15 s 4 of 25, none of them from a metre off or more, where
     * a pass on the setter's spot puts the ball;
     * at 0.2 s 7 of 23 (4 of 6 from inside a metre, 3 of 13 from 1.0 to 1.4 m, 0 of 3 from further
     * off) and 6 of the 11 they had no reason to expect.
     *
     * `near`, `learn`, `max` and `inside` are chosen, not measured on a court. What they give
     * (the same matches): dumped one ball in three their middle went up with the setter once in 23
     * and blocked it; dumped every ball it went up for 7 of 35 and blocked all 7, and once they had
     * seen it (`Scout.dump` at 0.4 or more) 2 of 25 scored.
     */
    withSetter: { near: 1.4, over: 0.33, learn: 0.34, max: 0.7, inside: 0.6, surprise: 0.2 },
    /** on a good pass with their middle coming in: how often it commits on the quick (jumps with their middle), or cheats towards a pin */
    commit: 0.1,
    cheat: 0.1,
    /** how far (m) a cheat leans towards the guessed pin before the set */
    cheatShift: 0.8,
    /**
     * Before the set it lines up on their middle as they come in. Within `lineUpMax` m of the middle
     * of the net, right across from them; further out (a back 1 about 2.2 m out, a shoot about 1.4 m)
     * it goes `follow` of the rest of the way, no further than `followMax` m from the middle: a read
     * middle shades towards their quick hitter but stays able to close on both pins (a spread block),
     * it does not mirror them. Committed on their middle (`commit`) it goes all the way with them:
     * a commit blocker blocks the hitter, wherever their quick is. (Up to 0.2.0 it never went past
     * `lineUpMax`, and was still in the middle of the net on their back 1 and shoot, even committed:
     * a play-test, 2026-12-01.) Coaching: the middle's first job is the quick hitter; read blocking
     * keeps it balanced, commit blocking goes with the hitter.
     */
    lineUpMax: 0.3,
    follow: 0.5,
    followMax: 1.0,
    /**
     * An attack further than this (m) from the middle of the net is a pin set: the middle closes on
     * our pin blocker, `closeGap` m inside it (centre to centre). A blocker's hands stop a ball within
     * `AI.defence.handHalf` (0.325 m) of them, so 0.6 leaves no seam: a seam is the middle being late.
     */
    pinX: 1.6,
    closeGap: 0.6,
    /** late, it still jumps from up to this far (m) from where it wanted to be (a block with a gap); further away it stays down */
    lateReach: 2.2,
    /**
     * in the air its hands stretch towards where it wanted to block, up to this far (m) to the side of
     * the body, getting there in about `reachTime` s: as far as your block reaches to a side
     * (`BLOCK.shape.reach`), one number so the two can't drift apart
     */
    reach: BLOCK.shape.reach,
    reachTime: 0.12,
  },
  /**
   * The Mini Rally pin blockers (`BlockerBrain.wing`, `wingSpot`). Each blocks every attack on its
   * half of the net, wherever its hitter goes: a pin set, inside or out, on the hitter's hitting
   * shoulder taking the line (out to `outMax` at most); an inside ball (a 3, a shoot) beside the
   * middle, a double, if it can get there in time (a quick in front of the setter is the middle's):
   * within `lateReach` of its spot by the last press that has its hands out at the hit, reckoned at
   * its body's own pace, getting going from a stand (a crossover if it is a long way).
   * A back-row attack (the pipe) is blocked by all three at the net, both wings closing on the
   * middle's shoulders (MatusGib, 2026-11-17: "Pipe block should be attempted by all players at the
   * net"). Beside the middle a wing closes on the middle it sees, not on its read of the ball; on its
   * own hitter it lines up on its read (`AI.blockerSkill`).
   *
   * A block goes up together: beside our middle a wing jumps with it, when the middle presses for
   * this ball (no more than `together` s before the wing's own time, or later), and waits up to
   * `wait` s for it (never past the hit) before going on its own. A middle late on the ball (it went
   * up with another hitter, then went again for this one) takes the whole block up late with it. On
   * its own hitter, and beside you, a wing goes on its own time.
   *
   * Late, a wing still goes up on time from up to `lateReach` m short of its spot, never once the
   * ball is hit, and in the air its hands keep going for the spot, up to `AI.middle.reach` m to the
   * side (a side block: "last second adjust to the set"). On time they are over it already, so a pin
   * blocker's block on a set it reads is what it was.
   *
   * Out at the pin its body goes no further than `outMax` m from the middle of the net (0.2 m inside
   * the antenna), as the pin blockers always have: on a set wide of the antenna it lines up there,
   * since the ball has to come back inside it. Sealing the antenna exactly (the outside hand on it,
   * 4.175 m) moved the pin 0.1-0.25 m inside on the usual set (met 3.9-4.2 m out) and cut the AI's
   * pin kills from 38-44% to 30-35% (all-AI Mini Rally, 2 seeds): a balance call for the players.
   *
   * Its own pin hitter going inside (met nearer than `insideX` m to the middle of the net: a 3, a 2,
   * an X, a back 2) it follows in, always (MatusGib, 2026-11-17: "they should follow the pin more
   * than they do currently, a lot of the time they just stand still"): beside the middle if the
   * middle is on the ball (within `onBall` m of it), else to the hitter, and goes up from up to
   * `chase` m short, its hands reaching for the ball. One it does not expect is late: `surprise` s
   * on top of its reaction, less the more that hitter has gone inside before. Every set to a pin
   * hitter moves our wings' read of them `learn` of the way to inside (1) or out at the pin (0),
   * so the first inside ball after a run of pin sets is the one that beats them.
   *
   * Along the net a wing faces the net: side steps, or a crossover (running steps, the body turned
   * `hips` rad into the run, as fast as a run goes that way) with more than `crossover` m to cover
   * on the floor, which carries on into the plant for as long as it is still going its way; never
   * a turn and a sprint with its back to the net. Closing in
   * (beside the middle, the pipe, its own hitter inside) it holds its read until its last steps run
   * into the jump, and the jump carries it the rest of the way, its hands reaching into the middle
   * (a drift block: "one side step and then jump with their hands into the middle"). Late, it still
   * steps into it: it plants once the jump's drift carries it the rest of the way, or at the last
   * moment that has its hands out at the hit. Out at the line it gets there and goes straight up.
   *
   * On a pin set it blocks the hitter (MatusGib, 2026-11-20: "when setting to the pin the pin
   * blocker should primarily try to block you"), never sliding in to close the gap to the middle (a
   * seam is the middle being late): it lines up on the ball, shaded `AI.defence.shade` at most to
   * the side that hitter hits ("if you hit line a lot he should block line, if you hit cross a lot
   * he should block cross"), and its hands stay on that line-up in the air. Our whole team scouts
   * their hitters (`Scout`, `TeamAI.scout`), whoever of ours is at the net, the user too, and both
   * wings, the middle and the perimeter defence play the same report: every pin spike of theirs
   * moves its read of that hitter `scout` of the way to line (0: it would land in our line digger's
   * lane, `AI.defence.lineLane`, or out wide of it) or cross (1: anywhere inside that), from
   * `scoutStart` (square on the ball: a hitter it has not seen). `scout` and `scoutStart` are a
   * choice for the top level, not a measurement: a top side adjusting to a hitter within a set,
   * which is what the report asked for (three line shots and it is taking the line). At lower levels
   * a block scouts slower or not at all (issue #137: Rec and Club never do), so `scout` becomes a
   * level number with the levels of play (issue #60).
   *
   * Its line-up on the set sharpens as the ball comes (its misread shrinks with the square of the
   * flight left, as `BallRead`): a pin blocker fronting its hitter sees where they will meet it. It
   * never sharpens past what its skill leaves it: down to `readFloor` × (1 − skill) of the misread
   * it started with, and its hands carry what is left. So a pin block's quality comes from the
   * blocker's skill, for the levels to turn: a good blocker (skill 1) has its hands on the ball at
   * the hit; a poor one (skill 0) is about a hand-width off on average (`readFloor` is picked for
   * that: as far off as every blocker's hands were before the read sharpened, 0.35 m mean on a high
   * pin set, 60 seeds).
   */
  wing: {
    lateReach: 1.2,
    outMax: 4.3,
    together: 0.15,
    wait: 0.4,
    insideX: 3.0,
    onBall: 1.0,
    chase: 2.0,
    surprise: 0.25,
    learn: 0.4,
    crossover: 1.5,
    hips: 0.6,
    scout: 0.35,
    scoutStart: 0.5,
    readFloor: 0.6,
    /**
     * The triple block (MatusGib, 2026-12-17: "add triple blocking for Pro on high balls, only if
     * they can make it"). Their setter calls HIGH (a pass or dig out of system): our wings bunch in to
     * `bunch` m from the middle of the net, so the far one is nearer. Their set then goes high to a
     * pin (the hitter meets it `high` s or more after the set): `triple` of the time the far wing
     * leaves the off-blocker's job and runs to the third place in the block, counted from our pin
     * blocker (two `middle.closeGap` inside it, our middle in between), if it gets there in time at
     * its own pace (`BlockerBrain.canClose`); else it drops off to dig as usual. It closes on the pin,
     * not on our middle on its way there, stops at our middle's shoulder rather than going through
     * it, and goes up with the block (MatusGib, 2026-12-17: "there are gaps and overlapping players,
     * the block should close to the pin not the middle blocker"). Behind three at the net the tip is
     * open: what a triple block gives away. Pro only (0 below).
     *
     * `bunch` and `short` since 2026-12-19 (MatusGib: "the pin blocker opposite to the side which is
     * being set is late a lot, which leaves a gap"): it came whenever it could get within
     * `lateReach` (1.2 m) of its place, and it and the middle braked for where the pin blocker was,
     * still on its way out. Now it comes only when it can get within `short` m, the rest its jump's
     * drift, its reaction counted, and the two run to where the pin blocker is going (`triplePlace`).
     * All-AI at Pro, the far wing up 0.2 s or more before the hit: 31 of 47 before, 88 of 88 after;
     * the seam beside it over 0.8 m: 17 of 47, then 2 of 88; 84 of 98 high balls off a HIGH call
     * meet three (with `bunch` 1.5 and `short` 0.4, 52 of 82).
     */
    triple: 1,
    bunch: 1.35,
    short: 0.7,
    high: 1.15,
  },
  /**
   * How well an AI player passes a serve or a free ball (0..1: its platform's timing error). 0.75
   * since Pro's serves went up to men's international speeds (MatusGib, 2026-12-17: "adjust the
   * reception to get similar averages"): with `passPressure` 1.2 the passing came back to what it was
   * (all-AI Mini Rally at Pro, 12 seeds × 900 s, about 710 serves: jump serves 58% in system, 12%
   * HIGH, 11% shanked or over the net, against 52%, 12% and 8% before the faster serves; jump floats
   * 76% in system, against 71%). It passes free balls too, where it was not measured: they come in
   * slow, so the change there is small. The Serve Drill's receivers pass at 0.7 still (`SERVE_DRILL.receive`):
   * your serve there did not get faster, so its passers did not get better.
   */
  defenderSkill: 0.75,
  setterAccuracy: 0.15,
  /**
   * Mini Rally: the setter reads the pass this long (s) after it is played and calls it
   * ("HIGH!" when it is out of system). The call is the decision: the set follows it, and is
   * never swapped silently at the touch. A hitter can only adjust a fast approach if they
   * know about a second ahead.
   */
  setterRead: 0.2,
  /**
   * An AI setter's hands go up `lead` s before the ball is at them, once they are sure to get under it: no further from it than a run
   * at `pace` of their top speed covers in the time left. Until then they run for it with the hands down, and one they do not get to
   * is dug or dived for out of that run. Before, the hands went up on the clock alone, and in 9 of 570 sets the setter then had to
   * bump the ball or dive for it (all-AI, 80 minutes at Pro and Club). A setter that far off needs 3.7 m/s or more over the last 0.4 s,
   * and some sets from there do come off: so it is the hands that wait, not the run.
   */
  handsUp: { lead: 0.4, pace: 0.7 },
  /**
   * Who the Mini Rally setter sets (weights, the hitters who can take a set): the outside most,
   * then the opposite, the middle's quick off a good pass (`quickWeight`), the pipe now and then,
   * hardly ever off a bad pass. Elite men put about half their attacks through zone 4, a quarter
   * through zone 2, an eighth through the middle and a tenth from the back row (2011 World League,
   * Laporta et al. 2015, J Hum Kinet 47: zone 4 52%, zone 2 26%, zone 3 12%, back row 9%;
   * NCAA DI men 2025-26: quicks 13%, the pipe 5%, the D ball 9%). Measured on the all-AI rally:
   * outside 52%, opposite 25%, middle 15%, pipe 8% (213 attacks; in the pull request).
   */
  setWeight: { outside: 2.0, opposite: 1.0 },
  /**
   * AI first balls overhand: a ball still under `maxSpeed` m/s when it comes down at head height (a
   * free ball, a float serve, a soft block) is played with the hands `share` of the time, if the player
   * can get under it: within `maxRun` m, at no more than `pace` x their top speed. A float serve comes
   * down through head height a couple of metres in front of where it would be dug, so the passer steps
   * up to it and takes it high (legal: FIVB rule 9.2.3.2 lets a team's first hit touch the body more
   * than once in one action). Harder or further balls take the platform. (`pace` was 0.6: with the hands the better way to
   * take a float, `CONTACT.firstTouch.floatOn`, a passer hurries a little more to be under one)
   * It is met anywhere from `low` body heights (out of a squat) up to standing height, where it is the least way to go; `lower` m of a run
   * further is worth it to take it standing (looked at in `looks` steps between the two).
   * A float serve is decided at the toss, by its kind: `floats` of the passers mean to take it with the hands, and only they step up
   * for it (`sit.floatUp`). Up there they do (`up`: harder balls, further and faster than the others would for one), forwards or back
   * under one that is over them: nobody steps up and then goes back more than `up.back` m to take it on the platform after all.
   * One too flat and quick for that is met where they stand, up to `up.chest` body heights: the open hands. Their timing is `up.press` x as far
   * off as with the platform (a ball that floats is hard to time with the fingers): the AI passes floats about as well as it did before it used them
   * (84% in system, 83% before; at 1.15 it was 86%).
   */
  overhand: {
    share: 0.5,
    maxSpeed: 15,
    maxRun: 2.6,
    pace: 0.8,
    low: 0.93,
    lower: 0.25,
    looks: 4,
    floats: { float: 0.9, jumpFloat: 0.8, jump: 0 } as Record<ServeKind, number>,
    up: { maxSpeed: 18, maxRun: 3.6, pace: 1, back: 0.3, chest: 0.88, press: 1.4 },
  },
  /**
   * an AI defender runs at a ball and dives for it when the platform would need over `late` x their
   * top speed to get there in time and it is over `minDist` m away (closer, the platform swings out to it).
   * It runs at where the ball comes down `low` m off the floor (`CONTACT.diveLow`, where a dive's
   * hands are, and 0.1 m: our own call), and that is also as low as the libero's claim on a slow ball
   * counts (`AI.pick`): one number, so the ball the libero calls is the one its brain runs at.
   * The dive starts when the hands would land within `fit` m of where the ball comes down low, or
   * up to `stretch` m short of it: a last-ditch dive at a ball just beyond the hands, which the
   * contact system grades by how close it really got (at the edge of the platform: a scrape, up and
   * not much more), and one arm reaches `CONTACT.diveOut.reach` m further than that. With up to `flat` s
   * until it is on the floor, a ball over `CONTACT.pancake.arms` m past the middle of both arms is a pancake's
   * if one hand gets under it. `early` (s): a dive may start this long before the arms are out. A ball out of
   * reach by less than `close` m more is always dived for, from a run or from where they stand: on
   * the court nobody knows they won't get a ball that close, and they miss it trying (MatusGib,
   * 2026-12-05: "if they indeed can't make it but its close the player should still attempt the
   * dive". Measured before, 16 all-AI rallies of 300 s: of 17 balls the one sent was 0.9-1.9 m
   * short of, after a reaction, 4 were dived for; most of the rest were stood at, shuffling). A
   * ball further out than that (up to `anywayFar` m beyond the hands), run at flat out, is dived for
   * anyway `anyway` of the time: they mostly don't get it, but nobody watches a ball drop (MatusGib,
   * 2026-11-14; 2026-11-20: they "should still try to dive and fully run and get balls they might
   * not be able to get", so it went from half the time to three in four).
   * A dive is the whole body thrown at the ball, so it waits for a real reaction to the touch: none
   * starts sooner than `react` s after it, and a ball only a dive started sooner would have reached
   * is not dived for (MatusGib, 2026-11-20: no dive at a hard hit "not within realistic reaction
   * time"; a coverer could dive at a ball off the block 0.08 s after it). A simple reaction to a
   * light is about 0.2 s (`reactionTime`); a defender's first move
   * on a hit is about 0.3 s (`cover`), and a dive commits the whole body, so 0.3 s is the soonest
   * (an estimate from those, not a measurement).
   * Nobody dives backwards at a serve or a spike: a dive that would go more than `back` (the share
   * of it pointing away from the net: 0.3 is about 17 degrees behind straight sideways) backwards
   * isn't made, and the ball is played on the feet or not at all. Forwards and sideways only; a
   * ball going over them is run down like any other (MatusGib, 2026-11-14). At any other ball, a
   * dive backwards is only the end of a chase: the player has turned to it (facing within about 45
   * degrees of the dive's way, the cosine over `chase`) and is running flat out that way (faster
   * than a shuffle), at a ball no faster than `quick` m/s. Never at a hard ball or a fast deflection
   * coming at them, whoever touched it (MatusGib, 2026-11-20: "diving backwards should only be
   * possible when chasing a ball and you are running then you dive to get it, never when defending
   * any hard hit or very quick ball"). A ball dropping out of a high flight comes down at 10-13 m/s;
   * a spike leaves the hand at 17-28 m/s, and a deflection off the block keeps much of that.
   * Nor does anyone dive into the net: a ball coming down within `net` m of it, or beyond it, is not
   * dived for or run at through the net (MatusGib, 2026-11-15: a setter diving into the net after a
   * pass that went over). Along the net it is: a dive that goes no more than `along` of its way
   * toward the net (the share of it pointing at the net: 0.3, about 17 degrees off parallel to it)
   * keeps the body off it (measured: two balls off the block at the net, 0.2-0.7 m inside the
   * dive's reach and side on to the one sent, dropped untouched). It is its own number, not `back`:
   * how far a dive may lean into the net and how far one may go backwards are two facts about the
   * court, and one is tuned without the other.
   */
  dive: {
    low: 0.35,
    late: 0.9,
    minDist: 1.0,
    fit: 0.35,
    stretch: 0.6,
    flat: 0.5,
    early: 0.1,
    close: 1.0,
    anyway: 0.75,
    anywayFar: 2.5,
    react: 0.3,
    back: 0.3,
    chase: 0.7,
    quick: 14,
    net: 0.6,
    along: 0.3,
  },
  /** a platform put out for a ball the player is no longer sent to, or that has gone by them, is dropped after this long (s) */
  passDrop: 0.35,
  /**
   * Which balls a player puts the platform out for: one that stays at most `short` m out of reach of the arms, on the way there
   * and `past` s after it goes by. That is a near miss. Any further out they run for it, pull up and watch it. Before, the
   * platform went out on the clock alone, wherever the ball was: 123 of the 441 put out on the feet in eight all-AI games of five
   * minutes met nothing, half of them for a ball half a metre or more out of reach and some for one 7 m away. Of the 318 that
   * did meet it, 314 were within 0.3 m of it (MatusGib, 2026-12-23: "players attempt to play the ball with unnaturally quick
   * movements but don't reach").
   */
  goFor: { short: 0.3, past: 0.15 },
  /**
   * Situations (src/ai/situation.ts; F3 shows the one each team is in). Players with no job of
   * their own move with the play instead of waiting on a fixed formation spot:
   * - the ball on their side (`ourServe`, `ourAttack`, `theirFirstBall`): the back row's base
   *   defence shifts along the net by `ballSide` of the ball's distance from the middle of the
   *   court, at most `ballSideMax` m; once they have the ball a pin blocker fronts its hitter,
   *   standing between `frontMin` and `frontMax` m from the middle (USA Volleyball and GMS blocking
   *   basics: "front your hitter"; the back row's shift and its size are inferred);
   * - `theirServe`: `serveRead` s after the serve the players it is not going to are on their way:
   *   the setter to the target and the front row to their approach starts, and the passers beside
   *   the receiver step `backUp` of the way towards it (at most `backUpMax` m, never nearer than
   *   `backUpKeep` m) to back it up (not when it is the user's ball: nobody steps at a ball that
   *   is yours). Before that, their server's toss for a jump serve is read: the three passers
   *   step `jumpBack` m back for it (a jump serve comes in hard and deep, and it is easier to
   *   move forward to a ball than back; the size is inferred). One for a float, and those who mean to take it
   *   high with the hands (`AI.overhand`) step `floatUp` m up, before it drops: less for a standing float, which can come
   *   down deep (1.3 m up had them walking more than 1 m back under one in twenty), more for a jump float, flat and
   *   short of them (the sizes are measured on rallies);
   * - `ourFirstBall`: the back row follows the pass, `follow` of the way towards where it comes
   *   down (at most `followMax` m); called out of system, the hitters wait `outDeep` m deeper for
   *   the high ball (a full approach);
   * - `scramble` (a ball off a block, a ball the setter calls HELP on): everyone not playing it
   *   closes `chase` of the way on where it comes down (at most `chaseMax` m), never nearer than
   *   `chaseKeep` m to it: the next option and the back-up, without crowding.
   * `personal`: every player stands a little off the book spot, their own habit for the rally (m,
   * 1 sd, rolled once a rally): no two rallies line up exactly the same. 0 turns a rule off.
   */
  sit: {
    ballSide: 0.25,
    ballSideMax: 1.2,
    frontMin: 2.2,
    frontMax: 3.9,
    serveRead: 0.35,
    jumpBack: 1.0,
    floatUp: { float: 0.8, jumpFloat: 1.3, jump: 0 } as Record<ServeKind, number>,
    backUp: 0.3,
    backUpMax: 1.5,
    backUpKeep: 1.5,
    follow: 0.3,
    followMax: 1.5,
    outDeep: 0.6,
    chase: 0.35,
    chaseMax: 3.0,
    chaseKeep: 2.5,
    personal: 0.15,
  },
  /**
   * Arriving on the cue. A player with a moment to be ready by (a team-mate covering our hitter by
   * its contact, a hitter backing off the net for the next ball, the back row walking to its
   * free-ball spots) goes at the pace that arrives `early` s ahead of it (stopped and balanced for
   * it), never slower than `min` of a shuffle's top speed, instead of sprinting there and standing.
   * One a shuffle would get there late goes as fast as it takes. A defender reading their set is
   * not paced: it goes as fast as it can (`splitStep`).
   */
  pace: { early: 0.25, min: 0.3 },
  /**
   * Running a ball down: further than `turn` m from where they will play it (or from a spot they
   * were sent to in a hurry: running with a team-mate at a ball, the setter releasing to the net)
   * a player turns and runs, facing where they are going, flat out and upright; nearer, they
   * square up to the net (or to their set). Shuffling sideways at the net's angle is for short
   * moves ("turn and run" beyond a couple of steps: blocking and defence footwork, section 8 of
   * the AI movement notes). A passer or a digger turns for a ball that far off only if a side step
   * would be late for it, and stays turned to `near` m of it: they turned to run for every ball more
   * than 1.1 m away and straight back, 100° out and in within half a second for one step across
   * (MatusGib, 2026-12-23: "a lot of micro adjustments with their entire body rotating last second").
   */
  chase: { turn: 1.5, near: 1.1 },
  /**
   * Footwork: nobody runs backwards (MatusGib, 2026-12-03: "running backwards on serve receive
   * should not be a thing, and in serve receive + defence lateral and slight backwards movement
   * should be done with a side step"). A player moving to a spot whose way is more than `back` rad
   * (about 100°) from where they want to face turns the hips just enough to side-step or cross-step
   * it, eyes still on the ball, on the side nearer that facing. The longer the way, the further the hips
   * open: all of that for `open` m or more, none for the last `square` m, so they square up as they
   * settle and a single step back is taken facing the ball (before, the hips were thrown out and back
   * for it: MatusGib, 2026-12-23, "hard rotations") (Japanese coaching sources: for a ball one or two steps
   * back, small steps with the chest to the front; further back, "turn diagonally and cross-step,
   * eyes on the ball", get behind it, stop and face it to play it; a lateral move of about 2 m is
   * side-stepped, faster than a crossover: abc-volleyball.com back-pedal-technique,
   * hari-kyu-conditioningroom-re, 2020-03). A walk to a spot with no moment to be there by goes at a
   * shuffle, and only further than `run` m turns and runs (#133: "they walk, because there is time;
   * they only run if they couldn't get there otherwise"; 4 m is our call, about two shuffle seconds).
   * One that has turned to run keeps running until `keep` m short of where it turned (and one
   * shuffling keeps shuffling until it is that much past it), so a spot sliding to and fro across the
   * line doesn't flip the body between its run and the ball every few ticks (MatusGib, 2026-12-03:
   * "players seem to teleport in place"). Our number: half a stride either side. It never runs on past
   * `until` m from the spot, and sent to another spot, `open` m or more away, it looks at that way afresh.
   */
  footwork: { back: 1.75, square: 0.5, open: 2.0, run: 4.0, keep: 0.5, until: 1.5 },
  /**
   * Eyes on the ball (MatusGib, 2026-12-03: "players should always look at the ball, unless that is
   * physically unrealistic"). A player with no reason to face anywhere else turns the body towards
   * the ball, at most `turn` rad off the net (the head turns `CHARACTER`'s 1.2 rad further, so the
   * ball is seen almost all round), and no faster than `rate` rad/s: the head follows a fast ball,
   * the hips do not whip round after it. A hitter waiting at its approach start opens up `hitter`
   * rad at most (to see the pass and the setter, and still be ready to run in). The setter turns all
   * the way (`setter`): at the net, it follows the serve over its head to the passer behind it and
   * faces the pass as it is played (MatusGib, 2026-12-03). A blocker faces the
   * net, and so does a front-row player sent to a spot within `net` m of it while the ball is on the
   * other side: shoulders along the net, ready to block either way, only the head on the ball
   * (MatusGib, 2026-12-05: the pin blockers faced the inside instead of parallel to the net. Their
   * base spots, shaded along and off the net with the ball, are 0.7-1.0 m off it; an approach start
   * is 3 m or more). A player on an approach faces its run; on our own serve nobody turns round to watch it
   * (they watch the other team). A defender's body faces where the ball comes from: before their
   * hit, the hitter; at the dig, the ball's way in. Our numbers: about 75° of hips, 4 rad/s is a
   * relaxed turn (the body can do 14).
   */
  watch: { turn: 1.3, hitter: 0.9, setter: 3.2, rate: 4, net: 1.5 },
  /**
   * Between points (MatusGib, 2026-12-03: "in between points the players now look at where the ball
   * was"; "they should look, smoothly and slightly randomly, at the other side, then before a player
   * is supposed to serve look at the server"; "players should just look straight ahead when their
   * team is serving: no reason to be looking behind at your own server"). With no ball in play a
   * player's eyes drift over the other side of the net, `depth` m beyond it at `height` m, across
   * about `spread` m either side, unhurried (a wave of `rate` rad/s, and one `faster` times quicker
   * at `second` of its size, from a start of each player's own: no rng, so the rally is the same, and
   * no two players' eyes move together); once their server has the
   * ball they watch the server, and the toss until it is struck. On our own serve they look ahead
   * at the other side until the ball is over the net. You look straight ahead, whichever way you
   * face, from the whistle to the next toss, and from then on as they do (MatusGib, 2026-12-14:
   * "normal in front of them, wherever they are looking"). Players jog back (`jog` of a shuffle's speed, as you are walked
   * back) facing their way, slowing over the last `arrive` m and turning to the net over the last
   * `turn` m; one still more than `keep`
   * m off its spot when the next serve is set up is put on it (a jog in the dead time covers about
   * 5 m, so nearly nobody).
   * The point is not over for a player the moment the whistle goes (MatusGib, 2026-12-05: "when a
   * player can't reach a ball but is moving towards it, the ball drops and they immediately move to
   * the position for the next play: it looks as if the player gives up on the ball and casually
   * walks to the new position"). After the whistle a player keeps going the way it was for a
   * reaction time (`AI.reactionTime`), pulls up and watches the ball down for `pause` s more (and up
   * to `spread` s more, each player its own), and only then walks back. A ball sent over that will
   * land `obvious` m or more past a line is read as out `read` s after it was played (a reaction and
   * the read of its flight: "if a ball is obviously flying very out the AI should identify it and
   * start the transition, with reaction and processing time"): from then both teams walk to where
   * the next serve puts them, eyes on the ball. Nearer the line nobody is that sure: it plays on to
   * the whistle. Our numbers.
   */
  gaze: { depth: 5, height: 1.6, spread: 2.5, rate: 0.35, faster: 1.7, second: 0.5 },
  between: { jog: 0.6, arrive: 0.6, turn: 1.5, keep: 1.5, pause: 0.45, spread: 0.3, obvious: 1.0, read: 0.5 },
  /**
   * Chasing our first ball out wide into their free zone (FIVB 10.1.2, `Simulation.chase`): the way
   * there goes under the net beside the post or round it (`src/game/netRoute.ts`), its line crossed
   * `room` m clear of the post (or the referee's stand), the runner lining up on it from `line` m back
   * on our side. Our own numbers.
   */
  wide: { room: 0.15, line: 0.6 },
  /**
   * The setter opens to the pass (MatusGib, 2026-12-03: "he should follow the ball with his body and
   * head when it crosses the net, at the moment of the pass be facing the person who is passing the
   * ball and then rotate to be sideways to the net, right side to the net always"; "the movement is
   * a bit too smooth, it looks forced, like he is turning exactly at the rate the ball is"; "the
   * setter sometimes turns in the wrong direction").
   * - Its facing is an angle from its set facing that never goes round through the other side: from
   *   facing the net to facing a passer behind it, it turns through its set facing, right side to
   *   the net, never left side; it faces no nearer than `edge` rad to straight away from its set
   *   (the head turns the rest).
   * - The body does not track the ball: it holds a facing while the eyes follow the ball, and once
   *   the ball has moved `step` rad off it, pivots to `lead` rad past where the ball now is (a few
   *   quick steps of the feet, not a steady swivel).
   * - At the pass it faces the passer; `react` s later (the pass is read) it pivots side on, and
   *   is square to its set `square` s before the touch (a set jump leaves the floor about 0.4 s
   *   before it, and in the air the body turns no more than `PLAYER.airTurnMax`), starting the
   *   pivot no later than `pivot` s before that, whatever the read.
   * Our numbers.
   */
  setterOpen: { edge: 0.35, step: 0.6, lead: 0.3, react: 0.3, square: 0.7, pivot: 0.35 },
  /**
   * A hitter whose set went to someone else doesn't jump for it (MatusGib, 2026-12-03: "unless the
   * hitter is running a ball where they need to jump when the setter has the ball in their hands, ie
   * they can't not jump, they should not: it looks goofy; the hitter should do the full approach but
   * not jump"). It runs the whole approach and pulls up at the plant if, `read` s before it would
   * leave the floor, it saw the set leave the setter's hands for someone else (a visual reaction
   * time, as `AI.reactionTime` with a little more for the decision). The plant is where it stops: a
   * pin on a fast run plants as the set leaves and still pulls up before its take-off (MatusGib,
   * 2026-12-03: pins still jumped after the set was made, when the check was made only as the plant
   * began). A first-tempo hitter is in the air before that: it jumps.
   * Both feet of the plant come down first, `plant` s after it began: they are what stops the run. `up` s after it began
   * the hitter is upright again and, down to `still` m/s, gets on with the play (covers, transitions): professional men
   * walk on 0.5 to 0.6 s after the plant.
   * `show`: how often a pin hitter still waiting for a high ball as our set goes to someone else runs in all the same, off
   * a good pass, from within `from` m of where its run starts, setting off `after` s later than it would for its own ball.
   * Everyone who could be set goes: that is what gives their block something to watch. (MatusGib, 2027-01-01: on Rec the
   * opposite "goes to where you start the approach but does not approach and go back to block". Only the fast sets were run
   * before the set, `tempo.share`, so Rec's pins never moved unless they were set, and Club's half of the time.) The
   * lower the league, the fewer and the later. Our numbers.
   */
  decoy: { read: 0.2, still: 0.5, plant: 0.13, up: 0.55, show: 1, after: 0, from: 1.5 },
  /**
   * Reading their free ball (#133): their second ball that was a set too, once seen (`AI.transition.read`
   * s after it), is called "FREE!" when nobody of theirs can attack it: it comes down to attack height
   * (`blocking.attackY`, where every read takes a hitter to meet a set) further than `offNet` m off the net
   * (deeper than a back-row attack is hit from), or it is less than `late` s from attack height with
   * nobody of theirs on an approach to it (running at `run` m/s or more towards the net: a hitter is
   * on its last steps by then). The transition to it goes at the pace that is there by the time the
   * free ball comes down: their third touch about `play` m up, then a free ball's `flight` s over
   * the net (a free ball arcs to about 5 m: about 1.5 s). Our numbers, from the court.
   *
   * One of theirs going up calls it off if the ball comes within `meet` m of where their hand would
   * be. It is wider than `hitterRead.reach`, which is for an AI hitter, who takes off right at the
   * ball: a player takes off up to about 1 m from it and the aim assist carries them onto it. Your
   * hits off a run-up that they took for a free ball first: 24 of 39 with 0.8 m here, 3 of 44 with
   * 1.2, none of 106 with this. Past 2 m, a jump that gets nowhere near the ball keeps them in
   * defence again (2026-12-26).
   */
  freeRead: { offNet: 4.5, late: 0.6, run: 2.5, play: 1.0, flight: 1.4, meet: 1.6 },
  /**
   * Hearing a call. A team-mate sent to a ball who hears the libero call it ("MINE!") lets it go
   * `hear` s later: an auditory reaction (about 0.15 s) and the decision to give way. The setter then
   * goes straight to its spot at the net (MatusGib, 2026-12-03).
   */
  hear: 0.25,
  /**
   * Called off a ball. A hitter the libero calls off a ball goes, once it has heard the call, to where it
   * starts its attack, taking the pass as good (the middle back to its pipe start), and keeps at
   * least `clear` m off where the libero plays it on the way: a stride and a passer's arms
   * (MatusGib, 2026-12-08). A way there that passes nearer goes round it instead, heading `turn` rad
   * round that circle at a time. Our numbers, from the court.
   */
  calledOff: { clear: 1.5, turn: 0.5 },
  /**
   * The 3 m line. A back-row player may attack above the net only after taking off behind the
   * attack line, and a libero's overhand set from the front zone can't be attacked above the net;
   * the line is part of the front zone (FIVB rules 13.2.3, 19.3.1.4, 1.3.4). So an AI back-row
   * hitter (the pipe, the D) plants with the middle of its body at least `clear` m behind the line
   * (the feet are ahead of it in the plant, and a shoe is about 0.3 m long), and an AI libero
   * hand-sets only from that far behind it: nearer, it bump-sets. (MatusGib, 2026-11-15: the pipe
   * hitter and the libero setting overhand sometimes stepped on the line. Measured before: the
   * pipe took off 2-15 cm behind the line every time, 13 of 13.)
   *
   * From back there the jump is a broad one: a hitter keeps `carry` of the run's speed through the plant (a front-row
   * plant keeps `PLAYER.plantCarry`). The same five men, spikes from the front row and pipes in World Cup matches, 3D
   * (Masumura et al. 2008): 1.5 m/s forward as they leave the floor from the front row, 2.8 from the back, and the jump
   * only 4 cm lower.
   *
   * One caught in front of the line by a set (still there from the last play) does not run back more than `retreat` m
   * to jump for it: over a metre back they left the floor going away from the net, and missed 11 of 14.
   */
  backRow: { clear: 0.25, carry: 0.56, retreat: 1 },
  /** a ball the defender sent for would reach with less than this (s) to spare: a team-mate runs at it too */
  scramble: 0.1,
  /**
   * The pipe. How much the setter likes it against `setWeight` (`inSystem` off a good pass,
   * `outOfSystem` off a bad one). From behind the 3 m line the hitter looks for the open spot only
   * `open` of the time in system; otherwise it takes one of its usual deep shots (line, cross, the
   * seam). It used to go to the same corner (MatusGib, 2026-11-15; measured before: 9 of 11
   * shots at the open spot, 6 of them the same deep corner).
   * The libero keeps out of it while its team builds an attack (`TeamAI.clearOfPipe`; "The libero
   * gets in the way of the pipe", MatusGib, issue #186): its place is at least `clear` m to the
   * side of where the pipe's run starts, on the side of the hitter it is on as the attack starts.
   * Their own number: two bodies side by side with an arm's swing between them.
   */
  pipe: { inSystem: 0.35, outOfSystem: 0.1, open: 0.4, clear: 1.6 },
  /**
   * Mini Rally serves (`src/ai/server.ts`). `jump` of the serves are jump serves: the server stands where their
   * run-up ends just behind the end line, tosses, runs in under it, takes off behind the line and lands in the court
   * (FIVB rule 12.4.3; the toss and the run-up: `SERVE.run`); the rest are floats (`float`: at Pro a jump float, `jumpStep` m walked
   * into its toss, below it a standing one). The target is the seam between two passers,
   * deep in zone 1 or 5 (`deepIn` m inside the corner), short (`shortZ` m off the net, floats only)
   * or at a passer, weighted `seam` / `deep` / `short` / `body`; or at the middle of the court
   * (`middle`: the serve of a team that only wants it in), or at the passer who has passed worst
   * since the game began (`weakest`: as their setter's read of each pass rated it, so only what
   * anyone watching could see; until two passes are seen it goes at a passer), `spread` m (1 sd) around it before
   * the server's own error: their swing timing is off by `floatErr` / `jumpErr` s (1 sd), never more
   * than `errMax` s (a server always gets a hand on their own toss: a mistimed serve is hit early,
   * long, or late, into the net, it is not whiffed). The jump
   * serve is the riskiest serve: it misses most (FIVB beach: over 20% of jump serves are errors;
   * men's indoor studies: the jump serve has the highest error rate).
   *
   * How hard (`pace`, m/s off the hand): each serve is hit at a pace of its own, anywhere in the
   * kind's `range` and most often the middle of it (the mean of two even draws): a standing float
   * 49-63 km/h, a jump float 59-74, a jump serve 76-112 (about 94 on average, 3 in 10 over 98).
   * A Pro side serves as the men's game does (MatusGib, 2026-12-17: "Pro is supposed to match real
   * life as closely as possible"): 1,270 jump serves in the Czech men's top division averaged 88 km/h,
   * 26% over 98 (radar, peak speed: Physical Activity Review 12(2), 2024); in the 2006 men's World
   * League jump serves went 73-104 and a tenth of the servers over 105, jump floats 40-75 (Palao and
   * Valades, The Sport Journal); international serving is a step above a national league. Before
   * this a jump serve was 68-100 (now College's). `big` is the rare one that goes for the
   * ace: `share` of the jump serves, over the range and up to `top` (125 km/h, the hardest measured
   * in men's international play, Häyrinen et al. 2007), the harder the rarer (an even draw to the
   * power `rarer`): about one jump serve in 20 is meant over 112 km/h (at College, as before,
   * one in 25 over 100: MatusGib, 2026-12-15: "very rare a serve is above 115"; only the long way, to the deep corners, has room for 125, and the others are eased to about
   * 116 at most: `CONTACT.serveEase`). A mistimed swing takes up to `mistimed` of it, the share growing
   * with the square of the error. The server's power (`POSITIONS`, an outside hitter's is 1) scales it:
   * an opposite's ordinary jump serves are 8% harder, still 100 km/h at most, and their rare ones as
   * hard and as rare as anyone's. The AI's servers are outside hitters in the Mini Rally and an
   * opposite, floating it, in the Serve Receive drill; a Pro side's floats are jump floats. It used to come from the contact's grade alone: 65-70, 85-90 or 90-95 km/h and
   * nothing in between.
   */
  serve: {
    pace: {
      range: { float: [13.6, 17.5], jumpFloat: [16.4, 20.5], jump: [21.1, 31.1] } as Record<ServeKind, [number, number]>,
      big: { share: 0.05, top: 34.7, rarer: 2 },
      mistimed: 0.1,
    },
    jump: 0.6,
    /**
     * The serve a server hits when it is not a jump serve: at Pro a jump float (a pro hitter does not
     * stand to serve: it is a jump serve or a hard float off a run-up; MatusGib, 2026-12-17), below Pro
     * a standing float. The Mini Rally's servers are hitters (an outside, or the opposite); a middle or a
     * setter would float it too, once a rotation brings them to the line (#3).
     */
    float: 'jumpFloat' as ServeKind,
    /** the server stands this long (s) with the ball before the toss, or the walk into it */
    wait: 0.7,
    jumpStep: 0.8,
    floatErr: 0.07,
    jumpErr: 0.1,
    errMax: 0.14,
    seam: 0.45,
    deep: 0.25,
    short: 0.1,
    body: 0,
    middle: 0,
    weakest: 0.2,
    /** a pass nobody could set counts this far (m) off the setter's spot when their passers are scouted */
    worstPass: 6,
    deepIn: 1.0,
    shortZ: 3.5,
    spread: 0.6,
  },
  /**
   * The open spot (ai/openShot.ts): a hitter who sees the court hits round the block or over its
   * hands (with `openShotBlockGap` m to spare, wherever they reach: `blockReachBand` m either side of
   * the net), where nobody gets a platform under it in time. A defender digs a ball within
   * `digReach` m of their feet (they turn to it: the platform 0.45 m in front, CONTACT.passRadius
   * and CONTACT.digLunge at a hard-driven ball) once it is below `digTop` m (the libero's claim on a
   * ball in defence, `pick.liberoDig`, counts the same reach). In system an AI hitter
   * looks for the spot every time, out of system `openShotOut` of the time (a high ball from off
   * the net: less of the court in view); their defence moves `AI.defence.hitReact` after the hit.
   */
  openShotBlockGap: 0.25,
  blockReachBand: 0.45,
  digReach: 1.1,
  digTop: 1.45,
  /** a spot is open when the quickest defender is this much (s) late; several open: one at random */
  openShotMargin: 0.05,
  openShotOut: 0.45,
  /** in system an AI hitter looks for the open spot `openShotIn` of the time (Pro: every time) */
  openShotIn: 1,
  /**
   * A hitter who looks at the block steers away from it: a usual shot whose line crosses the net over
   * a blocker's hands keeps `blockAvoid` of its weight (1: the block is not looked at, and the ball
   * goes into it as often as anywhere), and a double block that did not close is hit through its
   * seam with weight `seamShot`.
   */
  blockAvoid: 0.15,
  seamShot: 1.1,
  /**
   * Playability (bent on purpose, below Pro only): with the user up in the block, an AI hitter
   * misreads the user's hands `userBlockMisread` of the time and aims as if they weren't there, so
   * the user gets more balls into the block. Off at Pro; the lower levels turn it up (`LEVELS`).
   * It was 0.3 in every mode, the drills too. Keeping it for the drills was turned down: Pro is the
   * real thing (issue #137), and the Block Drill, which plays `AI`, gives the user no fewer blocks
   * without it (its perfect block bot as the middle, one fixed-seed run of about 570 reps, before
   * and after: stuffs 11.0% and 15.8%, soft blocks 8.4% and 5.3%, kills 72.7% both).
   */
  userBlockMisread: 0,
  /** the hitter takes the best spot even if the quickest defender gets there up to this much (s) in time: the hardest ball to dig */
  openShotStretch: 0.15,
  /**
   * Where an AI middle hits its quick: steep and short, a sharp cut `cut` m off the net to either
   * side or down the middle `down` m off it (behind the off-blocker, in front of the back row);
   * deep to zone 1 or 5 with weight `deep` (the cut and the down shot: 1 each).
   */
  quickShot: { cut: 3.5, down: 4.5, deep: 0.4 },
  /** how much the setter likes the quick: off a pass within `perfectOff` m of the setter's spot `perfect`, else `good` (against `setWeight`) */
  quickWeight: { good: 0.5, perfect: 0.8, perfectOff: 0.8 },
  /**
   * Which quick an AI middle runs when no play is called (a play gives it its route): the 1 in
   * front of the setter, the push a little further out, the shoot to the left pin's side or the back 1
   * behind the setter, drawn on their side's touch for our next attack (from the team's play dice,
   * `plays.seed`). A middle who always runs the same quick is read by any block (MatusGib, 2026-12-17:
   * the middle "always the same route"); the higher the league the more it moves the quick around.
   * Never onto your route: a quick drawn within `apart` m of where you hit (along the net) is the 1.
   */
  middleRoute: { one: 0.4, push: 0.15, shoot: 0.25, back: 0.2, apart: 1.2 },
  /**
   * Fast sets to the pins in system (a go, a fast back): on a good pass a pin hitter is
   * already running when the setter touches it (`share` of the passes in system, `semi` of the
   * semi-system ones: the rest wait for a high ball), and the set meets the hand `flight` s later from the setter's spot, and at
   * the same ball speed from anywhere else (a back set from further off: as long, up to a go's speed;
   * setTime). In the 2021 Olympic men's final the set to zone 4 flew 0.97 s on
   * average, down from 1.12 s in 2000 (Offensive pass tactics of setters in Olympic finals,
   * Papers on Anthropology 2023); a faster set gives the block and the defence less time.
   * The setter sends it only if the hand is due within `fit` (shares) of the time that takes.
   * The shares: of 19,545 attacks in the Brazilian men's Superliga 2014/15, 45.6% were second tempo
   * and 7.2% third off an excellent reception (every attacker available), 32.4% and 22.4% off a
   * moderate one (not all of them): 86% and 59% of those not first tempo (Costa et al., Men's high
   * level volleyball: association between game actions on the side-out, J. Phys. Educ. 27, 2016).
   * A Pro side runs every in-system pin set fast (MatusGib, 2026-12-17: "at pro it should be
   * exclusively fast balls"); College keeps the share of the study. Pro's `semi` stays the study's
   * 0.59 all the same: the call for every fast set was about good passes only (MatusGib,
   * 2026-12-20), and off a moderate pass not every hitter is free to run one. So it does not rise
   * with `share` (in the study's ratio it would be about 0.69).
   */
  tempo: { share: 1, semi: 0.59, flight: 0.95, fit: [0.65, 1.25] as [number, number] },
  /**
   * An AI setter in the front row attacks on two (`CONTACT.dump`, the player's own dump; MatusGib,
   * 2027-01-01): off a pass in system that it takes within `off` m of the net, `share` of the time,
   * made up as it reads the pass. Measured with every such ball dumped: against a middle who had seen none
   * it was down 9 times in 11 at Rec, 11 in 18 at Club, 5 in 8 at College and 10 in 28 at Pro; against
   * one who had (`middle.withSetter`) 4 in 44 over Rec, Club and Pro. So it is a threat that holds the
   * middle more than a point, and rare: the better the league the more of them, a few a set at most.
   * The shares are our own estimates: no count of setters' attacks was found. Never in the Mini Rally, whose setter is always in the back row.
   */
  dump: { share: 0.15, off: 1 },
  /**
   * Combination plays (COMBOS, the play wheel) run by an AI setter. On their free ball ("FREE!")
   * the setter calls one `free` of the time, and it runs off any pass in system. Before their serve
   * the setter signals one `receive` of the time, and it runs only off a perfect pass (within
   * `quickWeight.perfectOff` m of the setter's spot): off anything less the play is off and the
   * setter runs the base sets (the user's call, 2026-11-18: a team drilled on a free ball, careful
   * in serve receive). Out of system every set goes up high, play or not. Each team draws its plays
   * from its own dice (`seed`, home and away), so calling plays never shifts the rally's own draws.
   * The better the league, the more plays (MatusGib, 2026-12-17): a Pro setter calls one on most free
   * balls and on nearly half its serve receive; College as the game was before the levels (0.6, 0.25).
   */
  plays: { free: 0.8, receive: 0.45, seed: { home: 4101, away: 4102 } },
  /**
   * Against a closed block (every usual shot into the hands), and off a bad pass whenever a block
   * is up, an AI pin hitter wipes it off the outside hand (weight `toolShot`) or rolls it over
   * (`rollShot`). Out of system the high ball goes into a full block, and coaches teach hitters to
   * use it: high hands and off the block (USA Volleyball, "Tips for tooling the block"). The tool
   * goes through the net `toolEdge` of the block's half-span out from its middle (to its outside
   * edge, with the blocker's aim assist: `ContactSystem.blockHalfSpan`): just past the outside hand's
   * edge, so the ball glances off it (`BLOCK`; aimed inside the hand, at 0.85 as under the old dice
   * table, it is stuffed or dropped).
   */
  toolShot: 1.0,
  toolEdge: 1.15,
  rollShot: 0.3,
  /**
   * ...or plays it softly into the inside blocker's hands (weight `recycleShot`), so it comes back
   * off the block for the cover to pick up and attack again (recycling: what firm hands do with a
   * soft ball, `BLOCK`).
   */
  recycleShot: 0.8,
  /**
   * An AI hitter under the ball (its swing would be graded Early) never sends a light ball sailing
   * out past the end line: a light ball is a choice (MatusGib, 2026-11-14). `adjust` of the time it
   * feels it and plays the ball off-speed, its timing error cut to x `timing` (a soft touch needs
   * little timing): pushed at the outer edge (`wipeEdge` of the block's half-span: just past it, so
   * it glances off, `AI.toolEdge`) of the outside
   * hand of a block within `blockNear` m in front (weight `wipe`: off it and out, aimed `wipeZ` m
   * past the net), tipped short over the block (`tip`) or rolled (`roll`) onto the floor nobody
   * gets to (`softShot`). The rest of the time it
   * swings through it, a full swing: hard, and long (the hitting error of a real match: about
   * 5-8% of attacks hit out or into the net, see `attackErr`).
   */
  offSpeed: {
    adjust: 0.3,
    timing: 0.3,
    wipe: 1.0,
    tip: 0.6,
    roll: 1.2,
    wipeEdge: 1.15,
    wipeZ: 0.2,
    blockNear: 1.6,
  },
  /**
   * An AI player lets a ball go that will land more than this (m) out; closer to the line it is too
   * close to call and played. A social (Rec) player plays one well out (1.2 m): long runs, a weaker
   * hitter in your slot, your team won 2 more points in 100 at Rec, held on seeds no tuning saw.
   */
  outJudge: 0.2,
  /**
   * An AI passer's platform timing error grows by `passPressure` on a serve arriving at 22 m/s or
   * more (from 12 m/s up): less time to read it, and its float or spin to read too. On anything
   * else (a dig of an attack, a free ball) by `digPressure`: a defender waits for a spike set and
   * low, the platform already out, and plays it as a reaction. Tuned in the all-AI probe
   * (tests/firstTouch.probe.test.ts) to the reception targets of docs/first-touch/research.md and
   * the kill rate before. (One factor for both was 1.0 while the error was drawn again every step,
   * which made the AI early on every fast ball; drawn once a ball, a serve at 1.0 was passed in
   * system 57% of the time at 84-97 km/h, target 24-34%, and at 3 the kill rate rose 3 points
   * from defenders out early or late on a spike.) 3.5 until Pro's serves got faster: 1.2 now, with
   * `defenderSkill` (see there). The Serve Drill's receivers keep 3.5 (`SERVE_DRILL.receive`).
   */
  passPressure: 1.2,
  digPressure: 1.0,
  /**
   * However late its timing error, an AI passer starts the platform no later than this (s) before the
   * ball is on it: a late one is a late pass or a shank, never arms that stay down as the ball lands
   * at the feet (18% of the jump serves over 84 km/h did, all-AI, before this).
   */
  passLatest: 0.03,
  /**
   * Where the setter takes the pass (src/game/passZone.ts), in m off the net on their own side and
   * along it (court x, mirrored for the away team):
   * - `tight`: closer than `tight` to the net (on the tape): still in system, jump-set, but the
   *   set misses more (`err.tight`, and `err.tightHigh` for a high ball: the hardest set off the tape);
   * - in system: to `inMax` off the net, from `leftX` along the net to the right sideline;
   * - semi-system: to `semiMax`, or left of `leftX`. Every hitter still gets a set, the one the pass
   *   allows (src/game/semiSystem.ts): the outside's go within `goMax` off the net (a hut further
   *   off), the middle's quick (a shoot, or a back 1 with the setter pulled past `middleX`, the
   *   middle of the court where the pipe is met) only within `semiQuickMax`, at `semiQuickWeight`
   *   of its weight, `semiQuickNear.weight` of it within `semiQuickNear.d` (MatusGib, 2026-12-15: the
   *   middle was up for it on over half of those passes and got about 2% of the sets. Men's setters
   *   have the first tempo on 98% of the time from 1-2 m off the net and 85% from 3 m,
   *   Millán-Sánchez et al. 2020);
   * - HIGH (out of system): further, past a sideline, or the setter late (not under the ball
   *   `late` s before it comes down to the hands).
   * `hurried`: any pass that is all three at once, in the setter's hands within `time` s of the first
   * touch (a low one), coming `across` m/s or more over the floor, and further than `far` m from the
   * further of the two pins, is HIGH too (src/game/passZone.ts, hurriedPass). From the setter's spot
   * the further pin is the outside's, 5.1 m off, so a ball taken much off the spot either way along
   * the net counts: towards the opposite it leaves the outside's pin far behind, towards the outside
   * the opposite's (a ball at (-2, 1) is 6 m from it), and every set must go a long way one way or
   * the other. The further pin, not the nearer: on a low, hard ball the setter has no time to square
   * up to the near pin either (MatusGib's report, 2026-12-13: a low, quick ball on the far side of
   * the court still set in system). One
   * or two of them are an ordinary ball, so it is only the worst few in a hundred (MatusGib,
   * 2026-12-14: "this should only trigger in the combination of the 3 being bad").
   * `err` scales the AI setter's error by the zone.
   * MatusGib, 2026-12-05: semi-system to 3.5 m; a ball on the tape is in system, just harder; a hut is
   * a set, not the semi-system call; off the net the middle runs a shoot; a go within 3 m.
   */
  zones: {
    tight: 0.3,
    inMax: 1.5,
    semiMax: 3.5,
    leftX: -2.5,
    goMax: 3,
    semiQuickMax: 3,
    semiQuickWeight: 0.25,
    semiQuickNear: { d: 2, weight: 0.5 },
    middleX: -0.4,
    late: 0.15,
    hurried: { time: 1.2, across: 4, far: 5.4 },
    err: { in: 1, tight: 1.5, tightHigh: 2, semi: 2, out: 2.5 },
  },
  /**
   * Off a semi-system pass our middle goes with the setter (src/game/semiSystem.ts, `semiArcStart`).
   * Once the setter has called it, the middle waits on the circle round where the setter takes the
   * ball, through where it hits its quick (a shoot, a back 1): `run` m of that circle back from the
   * spot, the way away from the net. It runs its approach round the circle, so it keeps about the
   * quick's distance from the setter the whole way, not the in-system run at the net. Its body is
   * open to the setter: turned `open` rad from where it is running, toward them, so the setter and
   * the ball stay in sight (the head turns the rest). The circle is cut at `maxTurn` rad round the
   * setter, so a short quick (a setter near the spot) is not run from behind them.
   * - `run`: about the length of the shoot's own run in system (its start to its spot, 2.5 m).
   * - `open`: about 45°, halfway between running at the spot and facing the setter (a step
   *   sideways is slower: PLAYER.sideScale). Facing the setter square would make the run a shuffle.
   * - `replan`: a middle whose quick is planned but not yet under way plans it again once the
   *   setter's spot it was planned round moves this far (m), or it goes into or out of system.
   *   Under the 0.6 m the setter's read has to move to be read again (`TeamAI.readPass`), so every
   *   new read re-plans; a call made again on the same spot does not.
   * Sources: MatusGib, 2026-12-06 ("their approach should mimic it and be more circular keeping
   * the same distance to the setter as the final shoot, their body open to the setter, constantly
   * looking at him and the ball"); USA Volleyball, "Pro tips for attacking middle blockers" ("open
   * up quickly, and work at keeping desirable spacing between themselves and the setter based on
   * where the toss is"); The Art of Coaching Volleyball, "Remedy common middle attack issues"
   * (approach the setter's new position with the shoulders open to the setter).
   */
  semiMiddle: { run: 2.5, open: 0.8, maxTurn: 1.2, replan: 0.3 },
  /**
   * An AI setter's set gets harder to put on the spot (SetterBrain's error, times this) with the
   * zone of the pass (`zones.err`), with each metre (`perM`) the setter takes it further from their
   * spot than a perfect pass (`quickWeight.perfectOff`), and with each metre (`perLong`) the set
   * travels past `short` (from the setter's spot either pin is under it): the far set from off the
   * spot is the hardest. Off the net the distance itself counts too (`CONTACT.highSet`). Starting
   * values, by eye (MatusGib's report, 2026-12-05: more spread in system, the far set harder).
   */
  setError: { perM: 0.25, perLong: 0.15, short: 5.5 },
  /**
   * ...and this share of an AI setter's sets comes down on top of the net, within about `off` m (1 sd)
   * of its plane: the ball a hitter tips over the block, or jousts for with a blocker's hands on it. Only a set
   * aimed less than `under` m off the net, never a pipe or a high ball from deep
   * (src/game/joust.ts). Every setter gives some; without them no ball ever came down there (4 of
   * 1980 sets). Judgement: nobody publishes how often.
   */
  tightSet: { share: 0.03, off: 0.15, under: 1.6 },
  /**
   * Out of system the user setter can still ask a hitter for their fast set, if they hear it in
   * time: a quick this long (s) before the ball leaves the setter's hands, a second-tempo run
   * (a go, a fast back) this long. Later than that they stay for the high ball.
   */
  oosAsk: { quick: 0.6, tempo: 0.75 },
  /**
   * Transition: a hitter still at the net when their team digs (they were blocking) backs off to
   * their approach start before a tempo run (the quick, a called go / 3 / fast back / back 2).
   * Within `transitionReady` m of it they are ready to run; with less than `transitionLatest` s to
   * their takeoff left they go from wherever they are (the quick and a fast set still need
   * `transition.approachOff` m off the net: never a standing quick).
   */
  transitionReady: 0.5,
  transitionLatest: 0.95,
  /**
   * An AI hitter's run across the court curves (src/game/approach.ts, bendFor): a run more than
   * `straight` rad off square to the net bends by `share` of the excess, at most `maxBend` rad,
   * leaving that much flatter along the net and arriving that much squarer to it. Runs shorter
   * than `minRun` m stay straight. The turn is done over the first `ground` of the way (the run
   * on the floor); the rest is the jump, flown straight off the last step. A real hitter loops
   * in on an X or a 2; a straight diagonal line at the spot is what nobody does. The bent run
   * still starts at least `towardNet` rad (about 5°) off along the net: never heading away from it.
   */
  approach: {
    straight: 0.35,
    share: 0.8,
    maxBend: 0.42,
    minRun: 1.5,
    ground: 0.6,
    towardNet: 0.08,
    /**
     * An AI hitter's run-up is slow to fast: the first step at `from` of the full sprint, the last one at
     * `top` of it (as fast as a full jump asks for, `Athlete.jumpHeightFor`), building up late (`late`: 1
     * evenly). They start that much sooner; one who has not the time for it runs harder from the first step,
     * up to the sprint it used to be, so nobody is later to a ball than before.
     */
    pace: { from: 0.24, top: 0.87, late: 1.25, inside: 0.4 },
    /**
     * Where an AI hitter waits for its run-up, off the start its set is called from (`AttackLane`): this much
     * deeper (m) for a high ball, a fast set to a pin, a quick, from the back row. A hitter whose hitting arm is
     * the near one to the setter (a right-hander on the left, a left-hander on the right) comes in from wider
     * by `wide`; one whose arm is the far one runs straighter, from `narrow` further inside. Only as much of it as
     * there is time for before the set, and none for a set over `inside` m in from where they start (`HitterBrain.roomFor`).
     */
    start: { high: 0.95, tempo: 0.5, quick: 0.3, back: 0.4, wide: 1.1, narrow: 0.4, inside: 1.5 },
    /** ...and drifts in from it, at `pace` of the full sprint, from `from` s before our setter touches the ball: the first, slow step */
    drift: { from: 0.28, pace: 0.2 },
  },
  /**
   * A pin hitter going inside (the 3, the 2, the X, the back 2): a run more than `angle` rad off
   * square to the net, at least `minRun` m long. They wait where their pin sets start and break
   * inside as late as the sprint allows, and they do not brake for the jump: `carry` of the run's
   * speed is kept through the plant (a standing plant keeps PLAYER.plantCarry), so the jump is a
   * broad jump along the run and the ball is met on the move. They hit where they are going: the
   * swing is along the run, and `swing` of the body's speed along the shot goes into the ball (a
   * hand moves with the body it is on). Off your green set that is the bounce, along the run.
   * A broad jump leaves the floor sooner, so the run's turn (`approach`) is done over the first
   * `ground` of the way.
   */
  insideRun: { angle: 0.7, minRun: 2.5, carry: 0.62, swing: 1, ground: 0.45 },
  /**
   * Your green set is a point (the user's call, playtest 2026-11-08: a green set always scores,
   * a bad one very rarely). An exact set at the called tempo gives the block nothing early, so
   * their middle goes on what it sees and never gets to the ball (`greenBite`, `greenFooled`);
   * the pin blockers block as on any set, so your hitter has one block to beat and bounces it
   * past them (`greenBounce`); their diggers start late (`greenSetDigDelay`). Off a pass out of
   * system a high ball to a pin fools nobody: their middle closes the block, and it is a full
   * swing at two blockers, not always a kill. The blockers' hands are as set as on any ball: the
   * green set beats the block by fooling their middle, not by softening anyone's hands (up to 0.2.0
   * their hands were barely set off your green set, and nothing off it was ever stuffed).
   * The numbers are the browser probes' (the set bot, 96 green sets in system, 96 points).
   *
   * The drills' `BlockerBrain` middle, with nobody else going, guesses a side: on a pin set it
   * stays home for the quick, on the quick or the pipe it steps this far (m) towards a pin
   * (about half the way from the middle of the net to a pin hitter's spot).
   */
  greenBlockGuess: 2.2,
  /**
   * The Mini Rally middle goes up with a hitter you did not set (src/ai/greenBite.ts): one within
   * `maxOff` m of the net (an approach start is about 4 m off it) and up, or running in faster
   * than `runSpeed` m/s (a walk is slower); one who is up comes first (a runner counts as
   * `runPenalty` m further away), and it leads a runner by `lead` s. A runner is one coming in
   * at the net at more than `toNet` m/s, not jogging back to base.
   */
  greenBite: { maxOff: 4.5, runSpeed: 2, runPenalty: 3, lead: 0.2, toNet: 1 },
  /**
   * How your green set fools their Mini Rally middle (src/ai/middle.ts) without it ever moving
   * away from where its block belongs, bar a route's width (playtest, 2026-11-17: a middle in the
   * right place that ran off the other way looked like a coin flip). Already within `near` m of
   * that spot, it stays and guesses wrong there: up with a hitter you did not set beside it; or up
   * for the next route, `shift` m along the net (a route's width: the push is 0.7 m from the quick),
   * on their hitter's jump: on a push or a shoot it goes for the quick in front of the setter, on
   * that quick for the push; or, on a pin set, with its hands `shift` m inside the block, off the
   * line; it sees the attack only when it is hit. Further away it goes up with a quick within
   * `near` m of it (a combination), or holds, until it sees where the set is going, once `realise`
   * of its flight is gone. Then it does all it can to block it anyway (playtest, same day): its
   * hands in the air go for the attack, it runs at it, and while the ball is still to be hit and
   * it is near enough (AI.middle.lateReach) it goes up again: after a quick it bit on, for the
   * pipe or an inside ball; after a hold, for the pin. That jump is `late` s after the one that
   * would have blocked it, a beat behind what it never expected: its hands are coming up as the
   * ball goes by, and the hitter puts it past them.
   */
  greenFooled: { near: 1.5, shift: 0.7, realise: 0.45, late: 0.25 },
  /**
   * Off your green set the hitter bounces it (HitterBrain.bounce): a full swing, as steep as the
   * net allows: the nearest spot, at one of `depths` m from the net, that a full-speed spike brings
   * down within `fit` m of it and `lineIn` m inside the lines, and that clears the tape by `clear`
   * m. The spots across the court are `edgeIn` m inside the sidelines. It crosses the net at
   * least `hands` m clear of a blocker's hands (`reach` m clear of them where they reach over the
   * net or hang behind it). A blocker still running along the net faster than `closing` m/s
   * counts as up where it is going: where its hands will be as the ball crosses, `lead.react` s
   * plus the spike's flight to the net at `lead.speed` m/s (a spike travels about 20 m/s, so a
   * pipe from the 3 m line gives the block longer). Any other shot off a green set (the hitter's
   * usual choice, when there is no bounce) passes `wide` m clear of the hands, against 0.3 m on
   * an ordinary set, and lands `lineIn` m inside the lines.
   */
  greenBounce: {
    depths: [2.4, 2.9, 3.4, 4.0, 4.8, 5.8],
    clear: 0.05,
    hands: 0.35,
    reach: 0.2,
    closing: 1,
    fit: 0.5,
    lineIn: 0.3,
    edgeIn: 0.9,
    lead: { react: 0.05, speed: 20 },
    wide: 0.45,
  },
  /** off your green set their diggers start this late (s): the hitter hid the shot until the hand (the user's call, playtest 2026-11-08) */
  greenSetDigDelay: 0.5,
  /**
   * From behind the 3 m line (a pipe: within `line` m of it or deeper) an AI hitter aims at least
   * `deep` m from the net: the short angles cannot come down that soon (the spike would carry
   * deep, over a different part of the net than the one planned)
   */
  backRowAim: { line: 0.5, deep: 5 },
  /**
   * A bad set (your early / late push) is harder to hit: your hitter's timing error grows by up
   * to this factor and they tip or roll it this many times more often.
   */
  badSetErr: 3.5,
  badSetTip: 4,
  /**
   * What the levels of play turn (`LEVELS`, `FACETS`, docs/adr/0012 and 0018). Here, Pro: the AI's
   * own body is its position's (`body`: jump and spike power multipliers; `footSpeed`: running and
   * shuffling, the AI only, never you). The team's setter jump-sets a pass in system (`jumpSet`).
   * Before it sets, the setter looks at their middle blocker (`setterSees`): `share` of the time it
   * sees a middle that has committed on the quick or leans to a pin, and sets away from it (that
   * hitter keeps `away` of their weight); and it isolates a hitter on a lower block: a hitter whose
   * reach over the blocker in front of them is better than the others' gets up to `isolate` more
   * weight (`edge` m better: all of it), one worse up to `isolate` less. Bodies only: it never sees a
   * blocker's skill. Out of system an AI hitter sets the high ball back over with the hands
   * `outOfSystemFree` of the time instead of swinging. Our hitter is covered off our set
   * `cover.share` of the time. An AI dig of an attack, or of a ball off either block, is as good as
   * `digSkill` (a serve or a free ball: `defenderSkill`).
   */
  body: { jump: 1, power: 1 },
  footSpeed: 1,
  digSkill: 0.7,
  /**
   * How a level makes an AI team play the user's attack: an AI defender who gets to the user's hard
   * spike (over 14 m/s) shanks it at least `userSpikeShank` of the time, however well timed. At Pro
   * (this value) it is the same as anyone's: no shank floor. The lower levels turn it up, where real
   * defenders do shank more (issue #137: the top level is the real thing). It was
   * `CONTACT.userSpikeShank`, 0.6 in every mode, because against the strong AI defence the user's
   * kills were too hard to come by; at Pro that bend is turned down, and the lower levels are where
   * a decent hit of yours is meant to score. Only the Mini Rally has an AI defender who digs your
   * spike (the Spike Drill has nobody behind the block), so no drill changes with it: the Spike
   * Drill's perfect autopilot, 200 reps for each of OH and OPP with no block, one and two, played
   * the same rep for rep with it and without it.
   */
  userSpikeShank: 0,
  /**
   * How much of an AI setter's miss a set to the user keeps (`setToYou`, 0-1): its spread, the high
   * ball's miss from off the net and a backup setter's roughness, all times this. At Pro (1) a set to
   * you misses as one to anyone (MatusGib, 2026-12-13); below it a level hands you a better ball, at
   * Rec and Club a perfect one (MatusGib, 2026-12-16: "set consistency precision should be perfect on
   * lower levels"). Sets to the AI hitters miss as ever. Your own set misses as it does at Pro at
   * every level: a level makes the game easier through the other team and the balls you are given,
   * never through your own touch (MatusGib, 2026-12-16: make the block worse, not your sets quicker).
   */
  setToYou: 1,
  /**
   * How this team's setter plays a semi-system pass, 1.5-3.5 m off the net (`semiAs`). At Pro and
   * College as one (`semi`): each hitter runs the set it allows (src/game/semiSystem.ts). At Club as
   * HIGH (`out`): the hitters wait for the high ball, as a club setter sets one off a pass they have
   * to run for (MatusGib, 2026-12-16: "semi system maybe not for lower levels"). At Rec as in system
   * (`in`): a social setter just sets it, and played as HIGH it made Rec much harder (the level card:
   * your team won 71% of the points, not 85%; your own kills 64%, not 80%).
   */
  semiAs: 'semi' as SemiAs,
  /**
   * An AI blocker's hands (`BLOCK`; your own are always full size and firm): the AI's lower skill is
   * how firm its hands are (`firm`: the share of the masses behind them), how far it turns the
   * outside hand in (`turnIn`: the share of `BLOCK.turnIn`), how wide each hand is spread (`width`)
   * and how far it presses over the net (`press`), as a share of a Pro's: a lower league's block
   * keeps its hands closer together and on its own side of the tape (a level's, docs/adr/0018). Pro
   * is 1 for the last two: the full hands. They are the same against anyone's attack: a block is
   * never easier on a person (docs/adr/0016; up to 0.2.0, against your attack they were 70% as
   * firm, the outside hand turned out and narrower, and barely set off your green set; no real
   * blocker blocks like that, and in a game between two people it gave each one's attack different
   * physics). These were `BLOCK.ai` (PR #144); they are the AI's, so each team carries its own.
   */
  blockHands: { firm: 0.85, turnIn: 0.7, width: 1, press: 1 },
  jumpSet: true,
  setterSees: { share: 1, away: 0.25, isolate: 0.5, edge: 0.3 },
  outOfSystemFree: 0,
};

/** how an AI player plays: `AI` with a level's overrides written in (Pro: `AI` itself). Never written to. */
export type AiTuning = typeof AI;

/**
 * Overrides of a config section: any of its numbers, nested sections in part. Arrays and tuples are
 * replaced whole.
 */
export type Overrides<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? Overrides<T[K]> : T[K];
};

/**
 * The parts of a team's play a level changes, each the `AI` keys it owns (a key is in one facet at
 * most; a key in none is the same at every level). A level overrides a facet, never a team: which
 * team takes which facet is `YOURS_AT_PRO` (docs/adr/0018).
 */
export const FACETS = {
  /** the AI's jump and spike power */
  body: ['body'],
  /** the serve: jump share, error, where it is aimed */
  serve: ['serve'],
  /** serve receive and free balls: the first ball that is not an attack */
  pass: ['defenderSkill', 'overhand', 'pick', 'passPressure'],
  /** the setter: who gets the ball, the tempo, plays, the jump set, the look across the net */
  set: [
    'setterAccuracy',
    'tightSet',
    'setWeight',
    'quickWeight',
    'middleRoute',
    'tempo',
    'decoy',
    'dump',
    'pipe',
    'plays',
    'jumpSet',
    'setterSees',
    'setToYou',
    'semiAs',
  ],
  /** the hitter: the shot, the error, the tip, the open spot, the free ball off a bad pass */
  attack: [
    'hitterSkill',
    'attackErr',
    'tipChance',
    'softShot',
    'joust',
    'lightHit',
    'openShotIn',
    'openShotOut',
    'blockAvoid',
    'seamShot',
    'toolShot',
    'rollShot',
    'recycleShot',
    'offSpeed',
    'outOfSystemFree',
    'userBlockMisread',
  ],
  /** the block: the middle's read and commit, the pins, how each blocker reacts, reads and times the jump, the AI's hands: how firm, how wide, how far over the net */
  block: ['middle', 'blockerSkill', 'blockHands', 'wing', 'blocking'],
  /** floor defence against an attack: reactions, reads, dives, the dig, cover, which balls are let go as out, the user's shank */
  dig: ['reactionTime', 'defence', 'dive', 'digSkill', 'digPressure', 'cover', 'footSpeed', 'outJudge', 'userSpikeShank'],
} as const satisfies Record<string, readonly (keyof AiTuning)[]>;
export type Facet = keyof typeof FACETS;
export const FACET_IDS = Object.keys(FACETS) as Facet[];
/** a level's overrides of one facet: only that facet's keys */
export type FacetOverrides<F extends Facet> = Overrides<Pick<AiTuning, (typeof FACETS)[F][number]>>;

/**
 * The facets your team plays at Pro whatever the level (2026-11-23, the user's call): your
 * team-mates pass and dig like the best, so a point is lost on your touch, not theirs, and the
 * points you win are yours; their attack, set, serve, block and body are the level's, like the
 * other team's. The other team plays every facet at the level.
 */
export const YOURS_AT_PRO: readonly Facet[] = ['pass', 'dig'];

export type LevelId = 'rec' | 'club' | 'college' | 'pro';
export const LEVEL_IDS: readonly LevelId[] = ['rec', 'club', 'college', 'pro'];
export const isLevelId = (v: unknown): v is LevelId => typeof v === 'string' && (LEVEL_IDS as readonly string[]).includes(v);

export interface Level {
  label: string;
  /** one line for the menu: what this league is like */
  note: string;
  /** overrides of `AI` by facet; anything left out is Pro's */
  facets: { [F in Facet]?: FacetOverrides<F> };
}

/**
 * Levels of play (Mini Rally; issues #137 and #53, docs/adr/0012 and 0018). A level is a league:
 * the other team plays in it, and so do your team-mates, but for their pass and dig
 * (`YOURS_AT_PRO`). Pro is `AI` as it is; each other level is a typed set of overrides of named
 * numbers by facet, built into each team's tuning when the rally starts (`tuningFor`). Game code
 * reads its team's numbers and never asks the level.
 * What a level is for (the user's calls, 2026-11-23), measured on the level card (`npm run levels`):
 * - The lower the level, the fewer points the AI wins, and it loses them by its attack, not by its
 *   errors: more tips and softer swings, fewer balls out or in the net (a Rec point is earned,
 *   never given). `attackErr` rises with the level: a Pro swings harder and misses more.
 * - Most attacks are in system at every level: both teams pass as well as Pro (no `pass` overrides).
 * - The other team's floor defence and block get softer as the level drops, so your hit scores.
 * - Out of system a Rec hitter often sets the ball back over with the hands (`outOfSystemFree`).
 * What never changes: the timing windows (`TIMING`, the `CONTACT` windows, `SET_LEVELS`), the ball,
 * the physics, your body and your assists. The AI never misses a serve at any level.
 * Round 4 (MatusGib, 2026-12-16): Pro is the real thing, with no help for you; College is the game as it
 * was before the levels, a little softer; Rec and Club are the steps down. Serves slow down with the
 * league (`serve.pace`), and below College a set to you is perfect (`setToYou`).
 * Round 5 (MatusGib, 2026-12-17): the higher the league the faster the sets and the more plays
 * (`tempo`, `plays`) and the more the middle moves its quick (`middleRoute`); lower down a light
 * roll shot at a defender takes the place of many tips (`lightHit`); Pro serves as the men's
 * international game (`serve.pace`), and a Pro block goes up three on a high ball (`wing.triple`).
 * - Rec: floats of 45-54 km/h at the middle of the court; high balls to the pins and the pipe and
 *   the middle's 1, a semi-system pass set as in system (`semiAs`), light hits at your defenders and
 *   some tips, soft shots that don't look at the block; a small,
 *   soft, late block that never commits and hardly ever stuffs (a decent hit of yours scores); slow
 *   diggers who don't dive and shank your hard spike; no cover.
 * - Club: floats and the odd jump serve, 80 km/h at most, to zones 1 and 5; the middle's 1 and now and
 *   then another quick, the odd fast set to a pin, some light hits, line or cross; a semi-system pass is a high ball; a middle who commits sometimes; hitter cover; the
 *   off-blocker stays at the net, so the tip behind the block is open.
 * - College (it was National: a national side plays above a pro club): Pro's attack and sets, the
 *   serves of the game before the levels (jump serves 68-100 km/h, 1 in 25 up to 125, and jump floats
 *   where it had standing ones); most pin sets fast, the middle's quick moving; a block halfway between Club's and Pro's, a floor defence a step below
 *   Pro's, sets to you that miss half as much, and the two old bends toward you (a shank of your hard
 *   spike, a misread of your block).
 * - Pro: all of it, with nothing for you: jump serves of 76-112 km/h (about 94 on average, 1 in 20
 *   up to 125) or a jump float, never a standing one; every pin set in system fast, the middle's
 *   quick anywhere, a triple block on a high ball; the server goes at your weakest passer, the setter
 *   isolates a hitter on a lower block, the block scouts you within a few balls, and a set to you
 *   misses as anyone's.
 * The AI setter dumps in the front row of a match (`dump`), never in the Mini Rally: its setter is always in the back row.
 * Starting values; nobody who plays volleyball has played them yet.
 */
export const LEVELS: Record<LevelId, Level> = {
  rec: {
    label: 'Rec',
    note: 'A social league: high balls and soft hits, slow defence, few errors. Every point is yours to win.',
    facets: {
      body: { body: { jump: 0.72, power: 0.75 } },
      serve: {
        serve: {
          // (a float that just gets over: 45-54 km/h)
          pace: { range: { float: [12.5, 15], jump: [16, 20] }, big: { share: 0 } },
          jump: 0,
          float: 'float',
          floatErr: 0.1,
          seam: 0,
          deep: 0,
          short: 0,
          body: 0.3,
          middle: 1,
          weakest: 0,
          spread: 1.0,
        },
      },
      set: {
        setterAccuracy: 0.3,
        tightSet: { share: 0.05 },
        setWeight: { outside: 3 },
        // (the middle hits its 1, as in the game before the levels: MatusGib, 2026-12-17; the pins and
        // the pipe only high balls)
        middleRoute: { one: 1, push: 0, shoot: 0, back: 0 },
        tempo: { share: 0, semi: 0 },
        decoy: { show: 0.65, after: 0.2 },
        dump: { share: 0.05 },
        pipe: { inSystem: 0.2, outOfSystem: 0 },
        plays: { free: 0, receive: 0 },
        jumpSet: false,
        setterSees: { share: 0, isolate: 0 },
        setToYou: 0,
        semiAs: 'in',
      },
      attack: {
        hitterSkill: 0.5,
        attackErr: 0.02,
        // (a social hitter hits softly more than it tips: a roll shot at a defender, `lightHit`)
        tipChance: 0.15,
        // (and floats a tip over a block like anybody on a social court: no limit on `lob`. With Club's limit it swung
        // instead, and played soft 35% of the time, not 42%)
        softShot: { eye: 0, lob: 1.5 },
        joust: { timing: 0.35 },
        lightHit: { share: 0.3 },
        openShotIn: 0,
        openShotOut: 0,
        blockAvoid: 1,
        seamShot: 0,
        toolShot: 0,
        rollShot: 0,
        recycleShot: 0,
        offSpeed: { adjust: 0 },
        outOfSystemFree: 0.5,
        userBlockMisread: 0.3,
      },
      block: {
        middle: { react: 0.4, reactSd: 0.08, readErr: 2.0, commit: 0, cheat: 0, lateReach: 1.2 },
        blockerSkill: 0.05,
        blockHands: { firm: 0.45, turnIn: 0.3, width: 0.7, press: 0.4 },
        wing: { scout: 0, triple: 0 },
        blocking: { react: { pin: [0.2, 0.3] }, readErr: [0.3, 0.8], jumpErr: [0.06, 0.1] },
      },
      dig: {
        reactionTime: 0.26,
        defence: { react: 0.38, reactSd: 0.08, readErr: 1.6, hitReact: 0.36, hitReactSd: 0.07, offOff: 1.2 },
        // a Rec player never dives: no ball is ever 99 m away (not a typo for 0.99)
        dive: { minDist: 99, anyway: 0 },
        digSkill: 0.35,
        digPressure: 1.5,
        cover: { share: 0 },
        footSpeed: 0.9,
        outJudge: 1.2,
        userSpikeShank: 0.85,
      },
    },
  },
  club: {
    label: 'Club',
    note: 'A club side: the odd quick, a middle who is often late, hitter cover.',
    facets: {
      body: { body: { jump: 0.84, power: 0.82 } },
      serve: {
        serve: {
          // (a float 47-59 km/h, now and then a jump serve 61-80)
          pace: { range: { float: [13, 16.5], jump: [17, 22.2] }, big: { share: 0 } },
          jump: 0.1,
          float: 'float',
          floatErr: 0.09,
          seam: 0.1,
          deep: 0.5,
          short: 0,
          body: 0.3,
          middle: 0.2,
          weakest: 0,
          spread: 0.8,
        },
      },
      set: {
        setterAccuracy: 0.22,
        tightSet: { share: 0.04 },
        setWeight: { outside: 2.5 },
        middleRoute: { one: 0.8, push: 0.1, shoot: 0.1, back: 0 },
        tempo: { share: 0.35, semi: 0.2 },
        decoy: { show: 0.85, after: 0.1 },
        dump: { share: 0.08 },
        pipe: { inSystem: 0.25, outOfSystem: 0 },
        plays: { free: 0.3, receive: 0 },
        jumpSet: false,
        setterSees: { share: 0, isolate: 0 },
        setToYou: 0,
        semiAs: 'out',
      },
      attack: {
        hitterSkill: 0.65,
        attackErr: 0.035,
        tipChance: 0.1,
        softShot: { eye: 0.65 },
        joust: { timing: 0.5 },
        lightHit: { share: 0.15 },
        openShotIn: 0,
        openShotOut: 0,
        blockAvoid: 0.5,
        seamShot: 0.4,
        toolShot: 0.3,
        rollShot: 0.15,
        recycleShot: 0,
        offSpeed: { adjust: 0.15 },
        outOfSystemFree: 0.15,
        userBlockMisread: 0.3,
      },
      block: {
        middle: { react: 0.22, reactSd: 0.06, readErr: 1.3, commit: 0.05, cheat: 0.05 },
        blockerSkill: 0.3,
        blockHands: { firm: 0.65, turnIn: 0.5, width: 0.85, press: 0.7 },
        wing: { scout: 0, triple: 0 },
        blocking: { react: { pin: [0.15, 0.25] }, readErr: [0.2, 0.7], jumpErr: [0.04, 0.09] },
      },
      dig: {
        reactionTime: 0.23,
        defence: { react: 0.34, reactSd: 0.07, readErr: 1.3, hitReact: 0.32, hitReactSd: 0.06, offOff: 1.2 },
        dive: { anyway: 0.25 },
        digSkill: 0.55,
        digPressure: 1.3,
        footSpeed: 0.94,
        userSpikeShank: 0.7,
      },
    },
  },
  college: {
    label: 'College',
    note: 'A college side: the game as it was, with a block that is easier to beat.',
    facets: {
      // (a college player jumps and hits a little less than a pro: their attack no longer kills more
      // than Pro's into College's softer block. Long runs, held-out seeds: their kills 3.6 points lower)
      body: { body: { jump: 0.96, power: 0.94 } },
      // (the serves of the game before the levels: a jump serve 68-100 km/h and one in 25 the big one,
      // the floats jump floats, never a standing one: MatusGib, 2026-12-17)
      serve: { serve: { pace: { range: { jump: [18.9, 27.8] }, big: { share: 0.04 } }, float: 'jumpFloat' } },
      // (the game before the levels: 86% of its in-system pin sets fast, plays as often as they were,
      // the middle a little less mixed than a pro's)
      set: {
        setToYou: 0.5,
        dump: { share: 0.12 },
        tempo: { share: 0.86 },
        plays: { free: 0.6, receive: 0.25 },
        middleRoute: { one: 0.55, push: 0.15, shoot: 0.2, back: 0.1 },
      },
      attack: { hitterSkill: 0.72, softShot: { eye: 0.85 }, joust: { timing: 0.6 }, userBlockMisread: 0.3 },
      // (the block, both teams', halfway between Club's and Pro's: later, misreads more, softer hands)
      block: {
        middle: { react: 0.17, reactSd: 0.05, readErr: 1.1, commit: 0.075, cheat: 0.075 },
        blockerSkill: 0.4,
        blockHands: { firm: 0.75, turnIn: 0.6, width: 0.92, press: 0.85 },
        wing: { scout: 0.12, triple: 0 },
        blocking: { react: { pin: [0.135, 0.25] }, readErr: [0.175, 0.7], jumpErr: [0.03, 0.09] },
      },
      // (their floor defence a step below Pro's; yours digs at Pro at every level)
      dig: {
        reactionTime: 0.2,
        defence: { react: 0.3, reactSd: 0.06, readErr: 1.1, hitReact: 0.29, hitReactSd: 0.05 },
        dive: { anyway: 0.6 },
        digSkill: 0.62,
        digPressure: 1.1,
        footSpeed: 0.97,
        userSpikeShank: 0.6,
      },
    },
  },
  pro: {
    label: 'Pro',
    note: 'The real thing: fast sets, a triple block, and they read you, scout you and serve at your weakest passer.',
    facets: {},
  },
};
