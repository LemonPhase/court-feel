// The skills: the timing windows, the block's hands, what a touch does to the ball, the serves, the plays, what assist does for the body. Owner: the simulation.
//
// What each section controls:
//
// `TIMING`: Perfect/Good windows, swing time and stretch, tap threshold, wind-up time to full
// charge (`chargeFull`), pass/dig lead times, the set (how long the ball loads in the hands,
// `setLoad`; how long it can be held; how an early or late catch costs the touch; the feet ready
// time), the double press that dives (`doublePress`), block height thresholds, the Setter Drill's pace (`setterDrill`: how long the result stays
// up, when the next pass leaves), input buffer
//
// `SET_LEVELS`: The set difficulty levels: the green window (best and worst touch), the good
// multiple, the clean catch, whether hands up early are free (`handsEarly`, Easy) (the slow-mo is
// the same on every level, in `ASSIST`)
//
// `BLOCK`: The block's hands: how big a hand is with the fingers spread and the gap between the
// thumbs, how far the arms press over the net with the jump (`press`, `wrist`, the torso's `lean`,
// from `pressFrom` of the jump; the shoulders no nearer the net than `shoulderOff`; never under the
// tape, `tapeClear`), how far the hands turn about the forearms to the attacker (`face`) and a pin
// blocker's outside hand turns in (`turnIn`, `pinTurn`), the aim assist's wider hands
// (`assistWiden`); how the ball comes off them: the arm's mass behind the palm, the fingers, the
// little finger's edge and a forearm (`massPalm`, `massTip`, `fingers`, `edge`, `massArm`; the
// forearms no further apart than a ball, `forearmWidth`, and the upper arms behind them, `upperArmWidth`), the ball's restitution by impact speed
// and what the hand keeps of it (`ballRest`, `restPalm`, `restTip`, `restArm`), the skin's grip
// (`friction`), hands put up on the floor (`floorFirm`), one block as one touch (`chain`), two
// hands taking a ball together (`together`); what a touch is called (`stuffSpeed`) (the AI's hands,
// how firm, how wide, how far over the net and how open to your attack, are the AI's: `AI.blockHands`)
//
// `CONTACT`: The setter's dump (`dump`: how near the net, where it lands, how high over the tape)
// and how hard a fast set off the net is (`setTouch.oosFast`); A stuff kept up comes off the arms
// anywhere (`covered.stuff`) while a recycled ball keeps its shape; an AI hitter's mistimed swing
// still meets the ball (`aiSwingShift`); Reach radii, spike/tip/serve speeds and spin, power at
// minimum charge (`chargePowerMin`), the first touch (`firstTouch`: how hard the ball is to pass,
// the pass's spread by grade, the ball's own bounce and spin off the arms, a Perfect press capped at
// semi-system, the dig target), the lunge at a hard-driven ball (`digLunge`),
// what a dive does with the ball (`diveOut`: one arm's extra reach, how high and which way a ball
// met at full stretch goes, how much under control reads Good), how hard a pass can be
// (`passPower`) and how much of a fast third ball sent over goes the way it bounces
// (`overControl`), shanks (`shank`, `shankGood`, `shankSpeed`, `shankTurn`; below Pro an AI dig of the user's
// hard spike shanks more, `AI.userSpikeShank`),
// how wide one blocker's hands are as the AI reads them (`blockHalfWidth`, from `BLOCK`), a jump
// serve met early loses its topspin (`serveEarlySpin`; the player's three serves are under
// `SERVE`), the side dig, the dive and the overhand first ball (`sideReach`, `diveLow`,
// `handsMaxSpeed`), the AI hitter's push into the hands (`pushSpeed`,
// `pushDrop`), how a ball off their block comes off the cover's arms (`covered`: how much of it the
// coverer controls, by the ball's speed, the platform's timing, its edge, moving feet and reaching;
// the rest pops up near them), the AI's serves always in (`serveSafe`, and `serveSafeApex` for one
// its aim cannot get over the tape; `floatSafe`, `floatSafeTries`, `floatSafeCut`, `floatSafeMin`
// for its float), how much a float floats by the grade of its contact (`floatClean`), what shrinks
// the set window (`setTouch`; each kind of set's share of a high ball's green, `setTouch.window`; a
// jump set's balance, `airDrift` and `offTop`) and how a set misses (spread, short / long, apex)
//
// `SERVE`: The player's three serves: each one's toss (how far ahead, how high) and where the Serve
// Drill stands you (`back`), the jump float's speed and the run-up that gives it (`jumpFloatSpeed`,
// `floatRun`), a jump serve hit off the floor (`standingSpin`), the foot fault (`foot`), no hitting
// a toss on its way up (`tossRising`), how the hold on Q sets the toss's height (`hold`) and how
// much further ahead a higher jump toss comes down (each serve's `ahead`). `SERVE_DRILL`: the
// drill's start spot and its timings
//
// `ASSIST`: How slow the game runs while the play wheel is open (`playWheelSlow`); how much wider
// your set's windows are set by feel, with the ring and bar off (`setByFeel`); Default aim assist,
// the aim assist of an athlete nobody plays (`ai`: a little more reach for an AI player's swing,
// pass and block), air magnet strength, reach bonus, the set's footwork (`setStep`: how near the
// spot your body takes the last steps, how it arrives), the approach assist (`approach`: how hard
// your run is pulled onto the perfect one, when it is planned again), your dive (`dive`: how far it turns at the
// ball, how long an early one is held back), slow-mo assist, the set slow-mo (when it
// starts, how slow for the catch and while the ball loads)
//
// `PLAYBOOK`: The play designer: how far apart two front-row hitters' sets must be hit, and the
// longest name

export const TIMING = {
  /** input buffer for actions pressed slightly early */
  bufferWindow: 0.12,
  /**
   * The pass button pressed again within this long (real s) is a double press: a dive. Two quick
   * taps are 0.1-0.2 s apart; a person who lifts the platform and puts it up again is slower. Judgement
   * (not a whole number of frames at 60 a second: rounding would then decide a press on the edge of it)
   */
  doublePress: 0.28,
  /** spike: swing time from release to contact for an uncharged arm */
  swingNominal: 0.1,
  /** a fully drawn arm whips through faster: the ideal release is a little later */
  swingCharged: 0.09,
  swingMin: 0.045,
  swingMax: 0.17,
  /** a joust: from the buttons to the hands up at the ball (s) */
  joustArm: 0.1,
  /** a tip's or a roll's hand is up early and can wait for the ball this long after the tap (s): it is placed, not swung */
  softMax: 0.26,
  /** spike grade windows on the release error: early side ... */
  spikePerfect: 0.03,
  spikeGood: 0.07,
  /**
   * ... and a more forgiving late side: releasing as the ball arrives is the natural instinct,
   * and a browser's input and display latency lands on that side too
   */
  spikePerfectLate: 0.07,
  spikeGoodLate: 0.11,
  spikeOk: 0.15,
  /** attack button held shorter than this => a tip instead of a swing (tapped again before the hand is there: a roll shot) */
  tapThreshold: 0.09,
  /**
   * wind-up hold (s) that reaches full swing power: short enough that a full-power swing fits
   * in any jump. Power comes from the hold and timing from the release. Holding longer is never
   * penalised directly: the risk is holding until the ball is out of reach, or landing first.
   */
  chargeFull: 0.32,
  /** lookahead for the ideal contact search */
  contactLookahead: 0.55,
  /** passing: ideal time between pressing E and the ball arriving */
  passLead: 0.26,
  passPerfect: 0.1,
  passGood: 0.2,
  /** digs (fast incoming balls): shorter ideal lead, similar windows */
  digLead: 0.13,
  digPerfect: 0.07,
  digGood: 0.15,
  /**
   * Sets: one press per ball. Press RMB as the ball reaches your hands (the catch), hold while it
   * loads in your hands (the bar fills), release at the top of the bar (the push). The ball sits
   * in the hands this long (game s) before the ideal push. A real set touch is shorter (under
   * 0.1 s); this is longer so the bar has room, and the set slow-mo stretches it on screen (it
   * fills in setLoad / ASSIST.setSlowmoLoad real seconds on every level). Levels: SET_LEVELS.
   */
  setLoad: 0.15,
  /**
   * Held this long (game s) past the top of the bar: the ball has come to rest in the hands, a
   * lift (the point is theirs). Longer than Easy's late good band; setting by feel
   * (ASSIST.setByFeel) it is that much longer too, like the band
   */
  setHoldMax: 0.13,
  /** a catch this early or more (game s, beyond the level's clean catch) costs the touch the most */
  setCatchEarly: 0.3,
  /** a catch this late or more (game s, beyond the clean catch) costs the touch the most (the ball is at your chin) */
  setCatchLate: 0.08,
  /** feet stopped this long before the ball arrives costs the touch nothing */
  setFeetReady: 0.3,
  /** slower than this (m/s) counts as stopped */
  setStillSpeed: 0.5,
  /** while it loads, the hands give with the ball at this speed (m/s) */
  setAbsorbSpeed: 0.6,
  /**
   * The Setter Drill's pace (game s). Your picks and calls for the next ball open as soon as a rep
   * ends, so the whole wait is time to choose: the result stays up `result` s after a rally your
   * hitter played out, only `resultMiss` s after a ball that was never set or never hit (nothing
   * to watch), and the next pass leaves `feed` s into the rep (the passer's arms `wind` s before
   * it). That is 2.7 s to choose after a rally and 2.0 s after a miss; it was 0.55 s, after a
   * 2.2 s wait with the keys locked. The pass waits while the play wheel is open or you jog back
   * to your spot, then comes `settle` s later. `intro` is the wait before the first rep, and a
   * ball still in play after `live` s ends the rep.
   */
  setterDrill: { intro: 0.6, feed: 1.2, wind: 0.15, settle: 0.4, result: 1.5, resultMiss: 0.8, live: 9 },
  /** block: fraction of max jump height at contact */
  blockPerfectHeight: 0.88,
  blockGoodHeight: 0.66,
  blockArmTime: 0.12,
};

export type SetLevel = 'easy' | 'normal' | 'hard' | 'elite';

export const SET_LEVEL_IDS: readonly SetLevel[] = ['easy', 'normal', 'hard', 'elite'];

/**
 * Set difficulty (Settings: Set difficulty). Every level has the same bar, the same slow-mo
 * (ASSIST.setSlowmoCatch / setSlowmoLoad) and the same top of the bar, so the timing you practise
 * on one carries to the next: a harder level only narrows the windows around it. Game seconds
 * throughout; on screen they are divided by the slow-mo (Easy's ±60 ms green is ±240 ms on screen
 * at quarter speed). Wider than a real setter's margin on purpose: the user's playtest (2026-11-15)
 * found the release far too tight, so every level was widened about 2.5-3x, then by half again.
 * These are a high ball's windows: a harder set gets a share of them (CONTACT.setTouch.window).
 * - `green`: the green half-window around the top of the bar, with your best and your worst touch
 * - `goodMul`: a good (white) set reaches this many green half-windows either side. It stays under
 *   TIMING.setHoldMax, so a set held on until it is a lift was never a good one
 * - `catch`: a catch this close to the ball reaching your hands is clean (at the catch slow-mo)
 * - `handsEarly`: hands up before the ball comes cost nothing (Easy). It is what coaches teach,
 *   and it leaves a beginner one thing to time, the release; from Normal up the catch is timed too
 * The whole green never spans less than a 60 fps frame of game time (4.2 ms at quarter speed), so
 * there is always a frame that lands in it.
 */
export const SET_LEVELS: Record<
  SetLevel,
  { label: string; green: [number, number]; goodMul: number; catch: number; handsEarly?: boolean }
> = {
  easy: { label: 'Easy', green: [0.06, 0.03], goodMul: 2, catch: 0.08, handsEarly: true },
  normal: { label: 'Normal', green: [0.0375, 0.0195], goodMul: 2.5, catch: 0.05 },
  hard: { label: 'Hard', green: [0.0225, 0.0135], goodMul: 2, catch: 0.03 },
  elite: { label: 'Elite', green: [0.0135, 0.009], goodMul: 1.5, catch: 0.015 },
};

/** a kind of set, by how hard it is to put on the spot (CONTACT.setTouch.window) */
export type SetTier = 'high' | 'hut' | 'quick' | 'backQuick' | 'backQuickOpp' | 'tempo' | 'push' | 'inside';

/**
 * The block's hands (src/game/blockHands.ts places them, src/physics/handContact.ts is the ball
 * meeting one). A blocker is two hands: each a flat plate the size of an open hand with the
 * fingers spread, on the end of an arm that pivots at the shoulder. The ball is touched where it
 * passes within its radius of a hand and comes off it as a ball comes off a hand: the part of its
 * speed into the hand bounces back (less what the hand and the ball soak up), the part along it
 * goes on, slowed by the skin's grip, which also changes its spin. Where on the hand it lands
 * decides how much is bounced back: the heel of a pressing hand has the arm behind it, the
 * fingertips bend back. Nothing is rolled for the outcome: a stuff, a soft block, a block-out and
 * a ball recycled to the hitter's side are what the bounce does, named afterwards from where the
 * ball goes (`stuffSpeed`). Before this (up to 0.2.0) the hands were a box 0.66 m wide and 0.75 m
 * deep and the outcome was a dice table: a cross shot met hands twice as wide as a line shot,
 * balls that had cleared the fingertips were caught behind the net, and every block-out flew
 * 3-4 m past the end line whatever was hit (measured: `node scripts/block-sweep.mjs`).
 *
 * The hands' place:
 * - `handWidth`: one hand, fingers spread (m). An adult man's hand is 8.5 cm wide at the knuckles
 *   and 18.3 cm long (median; 95th percentile 9.1 and 19.9 cm: Chaurand et al. 2007); spread for a
 *   block it is about as wide as it is long. Its length is the body's (`proportions.ts`: 0.108 x
 *   height, 21 cm for a 1.97 m middle).
 * - `thumbGap`: between the thumbs (m). Under a ball's width (0.21 m): coaches teach that the ball
 *   must not fit between a blocker's hands, so a ball there meets both.
 * - `thickness`: of a hand (m); the ball meets its surface, not its middle.
 * - `reachTop`: the fingertips over the standing reach with the arms straight up (m), as the
 *   standing reach is measured to the middle finger's first joint.
 * - `press` (rad): the arms lean forward from the shoulders over the net at a full press, the hands in
 *   line with them, so the palms face the hitter's floor at about 20 degrees off vertical (up to 0.2.0
 *   the arms leaned 23 degrees and the wrists bent back 3); the shoulders come forward `lean` m
 *   with it (the torso leaning in, and the shrug of a reach). Together they put the
 *   fingertips about 10 cm over the net for a middle standing 0.45 m off it, for about 7 cm of height.
 *   The palms stay near upright: a spike comes down at 15-25 degrees, so it meets a palm tilted that
 *   much plus the tilt off square, and past about 40 degrees a ball aimed at a 20 cm palm meets the
 *   fingertips first (tried: 34 degrees of tilt sent hard spikes into the middle of the hands off the
 *   tips). Tried and turned down: a 0.3 m lean (a 30-degree lean no blocker holds, and the drawn body
 *   could not follow it: in first person the hands went out of sight above), and arms 29 degrees
 *   over (9.5 cm of height lost: fewer stuffs, as many spikes went over the fingertips). A press costs
 *   height, which is why a hitter can go over a block that penetrates and not over one that only
 *   reaches (JSSM 10:452, the swing block: more height and more penetration). The shoulders lean in
 *   no closer than `shoulderOff` m to the net's plane (the chest is about 12 cm in front of the
 *   shoulder joints, and it stays off the net): a blocker standing at the net leans less and is over
 *   it further with the arms. (Before this limit a blocker at `FEET_OFF_NET` leaned its shoulders
 *   onto the net's plane, and an arm from there could only clear the tape straight up: no press.)
 * - `pressFrom`: the press comes with the jump: none below this share of the jump's height, all of
 *   it at the top. On the way down it lets go between the two shares of `pressDown`. The hands go over
 *   the net in one move and stay there: coaches teach sliding the hands over the net, not reaching
 *   high and then over (The Art of Coaching Volleyball, "ideal hand path"; Sportplan: "being over is
 *   more important than being high"). Up to 0.2.0 the press came from 0.4 of the jump and let go the
 *   same way: a block caught on the way up or down had its hands at or behind the net, and a ball off
 *   them came down between the block and the net (a waterfall). Measured at the game's own attack
 *   heights (the block sweep, your spike low into the AI's block, in line with it), balls coming down
 *   on the blocker's side within 3.5 m of the net: a late block 4% to 1% in the middle and 5% to 2% at
 *   the pin, an early one 5% to 0% in the middle; on time the same, and as many stuffs. Turned down,
 *   measured the same way: the arms leaned further over (29 and 34 degrees: the hands drop with the
 *   tilt, the ball meets the fingers, stuffs fell from 64% to 38% at 34), the shoulders leaned in
 *   further (more waterfalls at the pin), the palms angled down at the ball (the flat hands tilt out
 *   of its path) and the press's own speed on the hands (a late block stuffed more than one on
 *   time). A late blocker's hands are still going over the net; an early one's are coming down,
 *   still pressed until `pressDown[1]` of the jump's height and letting go below it. Open
 *   question (#180): the press over early is coached, but holding it this far down is not sourced
 *   (real blockers usually pull their hands back as they land), and it costs a block caught early:
 *   kept for now, to be settled with footage. #179: a real block reaches 30-37 cm over the net,
 *   this one 7-11 cm.
 * - `push`: as the ball gets to the hands they push, `angle` rad further over the net and down in `time`
 *   s, so a block is not a wall held still. It starts `lead` s before the ball is at the front of the
 *   hands (the point of them nearest it), so they meet it moving and still at full height: one or two
 *   steps into the push, about 0.3 or 0.55 m/s by where the steps fall. `lead` is more than one step
 *   (`SIM.hz`): less, and where the steps fell would decide whether the hands had started at all. An
 *   estimate: no source gives the size of the push. It leaves the play much as it was: in the 57960
 *   attacks of the block sweep (`node scripts/block-sweep.mjs`), 493 stuffs and 145 balls coming down
 *   on the blocker's side within 3.5 m of the net (waterfalls), 503 and 163 without it; every one of
 *   those met the top tenth of the hand. Turned down: pushing over the top of the jump, or from their
 *   hitter's contact. The hands were lower by the time the ball came, and more met the tips.
 * - `flap`: when the block is over, the wrists flap down with the fingers (`angle` rad in `time` s). Not
 *   before: wrists are solid while the ball is there, and never slap at it (USA Volleyball, "10 keys to
 *   middle blocking"). It is over once the ball was touched (by this blocker or a team-mate) or went by,
 *   or, when none came, below `from` of the jump's height on the way down. Not while their pass or set
 *   is still on their side: a blocker coming down early keeps firm hands for the attack to come. The
 *   hands are straight again for the landing (from `back` of the jump's height down). An estimate, like
 *   the push.
 * - `tapeClear`: the arms never pass under the tape (that is a net fault and a broken arm): where
 *   an arm crosses the net's plane it is at least this far (m) over it, so a blocker whose
 *   shoulders are low cannot reach over, however hard it presses.
 * - `square` (rad): a blocker's shoulders turn square to the net from feet up to this far off it
 *   (about 40 degrees: what a trunk turns over the hips). Turned further away the hands go up where
 *   the body faces, with less and less of the press (none side on to the net or with the back to it).
 * - `face`, `faceMax`: the hands turn toward the attacker, `face` of the way, at most `faceMax` rad:
 *   a blocker squares its hands to the hitter's arm, not to the line the ball then takes (turned to
 *   the ball's line, one blocker took a 45-degree cross over 40% more net than a line shot). The
 *   hands turn about the forearms; the arms and the shoulders press straight over the net (pressing
 *   along the facing slid the hands up to 9 cm sideways toward a hitter off to one side: a free
 *   reach that widened every block).
 * - `turnIn`, `pinTurn`: a pin blocker turns its outside hand in (rad, a turn of the forearm), so a
 *   ball off it goes into the court and not off it and out: from `pinTurn[0]` m along the net to
 *   all of it at `pinTurn[1]` m (Volleyball Canada, blocking: "hands wide open and slightly
 *   turned"). The inside hand of the block stays square.
 * - `assistWiden`: the aim assist's reach for a user blocker (m of each hand's half-width at full
 *   assist): a body helped, never the ball; 0 assist is no help.
 *
 * The hands' give:
 * - `massPalm`, `massTip` (kg): how much of the arm is behind the hand where the ball meets it. The
 *   ISO 10218-2 body model gives the hand 0.6 kg, the forearm 2 kg and the upper arm 3 kg for a
 *   free arm; a pressing block locks the elbows and braces the shoulders, so the heel of the hand
 *   carries the forearm and most of the upper arm. At the tips only the fingers, which bend back.
 *   `fingers` (0 the heel, 1 the tips): from here the mass falls to the tips' (a blocker's spread
 *   fingers are braced: they give at their outer third). `edge`: the little finger's side of a hand is fingers too (this share of the mass at the
 *   very edge), from `edgeFrom` of the way out from the middle of the hand; the thumbs are braced
 *   against each other. A ball that meets both hands at once (within `together` m of its path:
 *   between the thumbs) has both arms behind it.
 * - `massArm`, `restArm`, `forearmWidth`: under the hands are the forearms (7-8 cm across): a ball
 *   met there has the whole braced arm behind it and comes off less lively than off a palm, but
 *   firmer than off the fingers. They run up to under the middle of each hand as it is before the
 *   aim assist spreads the fingers, so the gap between them is narrower than a ball at any assist
 *   (with the assist spreading them too, at the default a ball went between them untouched), and a
 *   ball whose line is in that gap is met by both, as between the thumbs. Behind them the upper
 *   arms (`upperArmWidth`: about 10 cm across the biceps), from the elbows down to the shoulders:
 *   pressed, the forearms cross the net's plane 0.3-0.5 m over the tape and the upper arms are what
 *   is over it, so a spike skimming the tape straight into the block meets them, or both (the head is
 *   between them), not the floor behind (coaching: "penetrate and seal", no gap between the block
 *   and the net). Before them, a ball 0.12-0.2 m over the tape in line with a pressed middle went
 *   under its arms untouched. Between the upper arms is the head (`head.width` m across: a man's
 *   head is about 15-16 cm wide, anthropometry). How high it runs is the blocker's own, from the
 *   body's proportions (`proportions.ts`), not a number here: from the base of the neck, 0.02 x
 *   height over the shoulder line, to the top of the skull, the body's height, 0.185 x height over
 *   the shoulder line, so a taller blocker's head reaches higher. A ball that comes between the arms
 *   meets the block's face. Any part of the body may block: "the ball may touch any part of the
 *   body" (FIVB 9.2.1), and a block is still a block wherever on the body it lands, since "blocking
 *   is the action of players close to the net to intercept the ball coming from the opponent by
 *   reaching higher than the top of the net, regardless of the height of the ball contact" (FIVB
 *   14.1.1).
 * - `ballRest`: a ball's own restitution against a rigid surface at `ballRestSpeed[0]` and
 *   `[1]` m/s: it falls as the impact gets harder (a pressurised tennis ball: 0.8 at 3 m/s to 0.6
 *   at 20 m/s, Haake / Sheffield; a volleyball at 0.3 kg/cm2 is softer and is taken a little lower).
 * - `restPalm`, `restTip`: what the hand keeps of that (its soft tissue and its give soak up the
 *   rest), at the palm and at the fingers.
 * - `friction`: skin on the ball's synthetic leather. Palm skin on smooth surfaces measures from
 *   about 0.8 (aluminium) to over 1 (rubber), less with sweat; taken a little under.
 * - `floorFirm`: hands put up with the feet on the floor are this firm (share of the masses):
 *   there is no jump to press from. `armTime`-early hands (arms still going up,
 *   `TIMING.blockArmTime`) are firm by how far up they are.
 * - `chain`: one block is one touch (FIVB 14.4.1): within this long (s) of a blocker's touch the
 *   ball can still meet a team-mate's hands, as part of the same block.
 * - `armsUp`: the hands block once the arms are this far up (`TIMING.blockArmTime`), and only a
 *   blocker within `netMax` m of the net blocks at all.
 * - `sweepStep`, `sweepIters`: how finely the ball's path through a step is searched for a hand
 *   (m between looks; halvings to find the moment it meets it). A spike moves 25 cm a step: without
 *   the search it would pass through a hand 3 cm thick.
 *
 * What the touch is called (for the HUD, the drills' scores, the sound and the cover), and where it
 * met the block (the HUD says it after the call: the palm, both hands, the fingers, from `tipsFrom`
 * of the way up the fingertips and of the way across the hand's edge, the forearms):
 * - `stuffSpeed`: a ball off the block that comes down on the hitter's side, in, and leaves the
 *   hands at this speed (m/s) or more is a stuff, driven down; slower it is off the block for their
 *   cover (recycled: about where `CONTACT.covered.easy` says a cover still controls a ball). Out on
 *   either side is a block-out; in on the blocker's side, a soft block.
 *
 * Shaping the block (#113, the player's: `shape`; src/game/blockShape.ts):
 * - `speed`, `accel`: how fast the hands travel from one shape to another (m/s, m/s2): 0.4 m to the
 *   side takes 0.21 s, side to side 0.34 s. An estimate: about what a quick aimed move of an arm that
 *   far takes. The hands block from wherever they are on the way, so a late change is a late block.
 * - `reach`: both hands to one side (m), and as far as the AI's late middle stretches
 *   (`AI.middle.reach` is this number). The body leans that way from the hips with the arms
 *   straight (about 16 degrees, 6 cm lower).
 * - `spread`: each arm out from the shoulder in a Y (rad). The hands are then about two balls apart:
 *   more net covered, and a hole in the middle a hitter can find.
 * - `hide`: the hands pulled out of the way. They come back over the tape (all the press gone by
 *   `back` of the way) as the elbows fold, and end `fold` of an arm's length from the shoulders, the
 *   forearms up and the fingers no higher than the head. The elbows go forward where there is room
 *   and out to the sides where there is not (a blocker's feet can be 22 cm from the net, and an upper
 *   arm is 35 cm): they swing from `out[0]` to `out[1]` rad, keeping `room` m off the net's plane.
 *   Turned down: leaning the chest back to make the room (it reads as falling over), and tipping the
 *   arms back overhead (the hands stay high, where the ball goes). `firm`: a folded arm has nothing
 *   behind it (the share of its firmness left).
 *
 * The AI blockers: their skill is their hands (`AI.blockHands`: how firm, how far the outside hand
 * turns in, and below Pro how wide and how far over the net), which each team carries for its level
 * (docs/adr/0018), against anyone's attack. A Pro presses as far as you do: pressing is a trade
 * (over the net a falling spike is met higher, so a press touches fewer high balls and stops more
 * steep ones), and a blocker that pressed less than you would touch more than you (measured: 52% of
 * a sweep of attacks for an AI pressing three quarters as far, 48% for you). Their hands are the
 * same against your attack as against anyone's: a block is never easier on a person (docs/adr/0016).
 * How hard the AI is to beat belongs to its skill, its reads and its timing (`AI.blocking`), and a
 * level of play is where it is made easier.
 */
export const BLOCK = {
  handWidth: 0.18,
  thumbGap: 0.1,
  thickness: 0.03,
  reachTop: 0.04,
  press: 0.36,
  push: { angle: 0.2, time: 0.16, lead: 0.01 },
  flap: { angle: 0.7, time: 0.16, from: 0.8, back: 0.3 },
  lean: 0.24,
  shoulderOff: 0.18,
  pressFrom: 0.15,
  pressDown: [0.05, 0.35] as [number, number],
  tapeClear: 0.05,
  square: 0.7,
  face: 0.5,
  faceMax: 0.4,
  turnIn: 0.35,
  pinTurn: [2.0, 3.5] as [number, number],
  assistWiden: 0.06,
  massPalm: 3.5,
  massTip: 0.25,
  massArm: 4,
  restArm: 0.75,
  forearmWidth: 0.08,
  upperArmWidth: 0.1,
  head: { width: 0.16 },
  together: 0.06,
  fingers: 0.7,
  edge: 0.4,
  ballRest: [0.75, 0.5] as [number, number],
  ballRestSpeed: [3, 30] as [number, number],
  restPalm: 0.85,
  restTip: 0.6,
  friction: 0.7,
  floorFirm: 0.5,
  chain: 0.15,
  edgeFrom: 0.6,
  tipsFrom: 0.95,
  armsUp: 0.35,
  netMax: 1.3,
  sweepStep: 0.02,
  sweepIters: 10,
  stuffSpeed: 8,
  /**
   * A player's close (the jump held while they move along the net under a ball on the other side:
   * `closeWay`, src/game/blockClose.ts): a spike approach turned along the net. They run on, the hips
   * opened into the crossover, then plant and go up. Your own blocks only: an AI blocker runs and
   * plants as its brain says, with a hitter's plant.
   * - The run is the body's own (`approachSpeed`, `accel`), turned into it: no side step's share
   *   (`PLAYER.sideScale`) comes off it. That is quicker than measured blockers (3.0 m from a stand to the
   *   plant in 1.1-1.2 s, Ficklin et al. 2014, women; a middle here takes 0.8 s), and it is bent on purpose:
   *   the game's high ball is hit 1.26 s after the setter's touch, and 3.7 m of net at the measured speed
   *   could not be closed on it by anybody. It is the speed they already run at, not a new one.
   * - Letting go of the jump plants them and they are up `PLAYER.loadMin` s later, still flying: the plant
   *   (`PLAYER.plantBrake`) has had no time to turn the run up. Letting go of the way they go plants them too, and
   *   the jump, still held, is loaded for up to `plant` s, which is how long before the take-off a men's
   *   player's last foot lands (film: `CHARACTER.blockRun`): a stand's load (`PLAYER.loadMax`) would be
   *   too long for somebody already on the way down through the crossover (Wei et al. 2026).
   * - `carry`: the share of the run the whole of that plant leaves them going along the net: 0.96 m/s off
   *   a middle's run, and a swing block leaves the floor at 0.74 +- 0.24 m/s (Ficklin). Flying off the
   *   shortest plant it is 2.6 m/s: a last gasp, as fast as the AI's late middle flies.
   * - `longest` (s): with neither let go they plant by themselves. About what the steps of a three-step
   *   close take at this speed, 3 m; from the read of a high ball, its last moment to plant.
   * - `push`: the share of a full push along the net that is still going that way (a thumb on the stick).
   * - `join` (s): the way pressed this soon after the jump is a close too. Two keys never go down
   *   together, and the legs have not begun to push (our own estimate).
   * What it costs: the arms swing with the run, so the hands start up only as they plant; flying, they go
   * on by the ball with the body and come down a metre or two further on. Turned down: holding the
   * jump as a fixed crossover and plant that goes up by itself (the jump's moment would be chosen half a second
   * ahead, and a middle late to a pin could not go up early), and keeping the AI's plant, 1.8 m/s left
   * however long it is held (nobody could come down straight).
   */
  close: { carry: 0.2, plant: 0.18, longest: 0.7, push: 0.35, join: 0.06 },
  /**
   * A blocker who hits a tip down (the left button while blocking: `ContactSystem.startSlam`). The hands come over the ball
   * `arm` s after the press and are through `window` s after it: the ball is there in between, or it was for nothing. Only
   * a soft ball (up to `fast` m/s) they have just tipped, within `side` m of the hands along the net, up to `over` m above
   * the fingertips, from `ahead` m in front of the feet to `behind` m, and never more than `own` m over their own side. It takes a
   * block to do it: the arms up, at the net and facing it (`facing`: the cosine of how far off). It is on the hands `hold` s, sinking (`sink` m/s): held for
   * longer it would be a catch (FIVB 9.2.2). Then down, at `speed` m/s (late in the window, on time), as near the net as the tape
   * lets it, from `land[0]` m past the net (or past the ball, if it is over already) in steps of `step`, the ball `clear` m over it, up to `look` m to the side you look. Both hands play it
   * to `wide` of the block's half-span from its middle, the near one further out; in the first `prime` of the window it is Perfect.
   * It costs the block, whether it came off or not: the arms turn down over the net (`angle` rad more than a press, over
   * `turn` s), then fold at the shoulders, up to `fold.speed` m/s (as soon as they are through the ball, or `breaks` s after the press with nothing there), and stay there until the feet are down.
   * Times: seeing a tip and turning the hands takes 0.3-0.4 s, a tip is 0.06-0.33 s from the fingers to the block, so
   * it is read off the arm that slows down (all-AI at Pro and College, a blocker up: pressed 0.05 s after the tip, 9 in 10 can be
   * hit down, 0.18 s after it 5 to 6 in 10, 0.3 s after it 1 in 15). Coaches teach the hands to stay sealed because of what a miss gives away.
   */
  slam: {
    arm: 0.06,
    window: 0.24,
    fast: 7.5,
    side: 0.22,
    over: 0.12,
    ahead: 0.95,
    behind: 0.1,
    hold: 0.04,
    sink: 1.2,
    speed: [7, 10.5] as [number, number],
    prime: 0.6,
    own: 0.3,
    facing: 0.7,
    fold: { speed: 6, accel: 120 },
    land: [0.5, 5] as [number, number],
    step: 0.25,
    clear: 0.03,
    look: 1.2,
    angle: 0.35,
    turn: 0.12,
    breaks: 0.34,
    wide: 0.5,
  },
  shape: {
    speed: 3,
    accel: 40,
    reach: 0.4,
    spread: 0.28,
    hide: { back: 0.5, fold: 0.34, out: [0.35, 1.4] as [number, number], room: 0.1, firm: 0.3 },
  },
};

export const CONTACT = {
  /** sphere around the ideal contact point that still lets you hit */
  spikeReach: 0.38,
  spikeReachStretch: 0.62,
  /**
   * An AI hitter's mistimed swing still meets the ball: its contact moves at most this long (s)
   * off the best moment (a set dropping at about 6 m/s is then within 0.25 m of the hand, inside
   * `spikeReachStretch`). How wrong the timing was decides where the ball goes (early sails long,
   * late goes into the net), never whether it is hit: a hitter going up for their own setter's
   * ball does not swing through thin air. Before, a swing about 3 sd off (`AI.attackErr`) was moved
   * so far off the ball that it missed it altogether: 1 set in 100-200 dropped untouched beside a
   * hitter in the air (MatusGib, 2026-11-15: misconnections between the AI setter and hitter).
   */
  aiSwingShift: 0.04,
  passRadius: 0.55,
  /**
   * How high in front of a standing passer the ball is met, a share of their height, by how fast it comes
   * (`speed`, m/s): an easy ball at the waist (`easy`), a hard one down at the knees (`hard`). A passer has
   * the time to meet a free ball where they like it, the legs still to straighten through it, and "a chance
   * ball is taken a little higher than a hard one"; a spike is taken low, for the time that gives. Ran
   * Takahashi plays an easy ball at the hips, arms halfway to level, and jump serves from the thighs down
   * (Japan's training camp, frame by frame). Before, every ball was met at 0.34, about knee height: a free
   * ball, too, had to be squatted for. A player who gets under one goes by when it is `over` m above that.
   */
  passHeight: { easy: 0.57, hard: 0.34, speed: [9, 16] as [number, number], over: 0.05 },
  setRadius: 0.48,
  /**
   * A ball under the platform counts this share of its height under it (`tryPass`): the platform reaches down to
   * a low ball, the arms dropping and the knees bending. The hands get none of it: an overhand touch is on the
   * fingers over the forehead, and a ball lower than that is off them by as far as it is from them (LemonPhase, #235).
   */
  lowReach: 0.6,
  /** no platform plays a ball over this share of a standing height: over it the arms come up (`highDig`) or the hands take it (`handsPass`) */
  platformTop: 0.75,
  /**
   * A tight pass: one that would be within `setTight` m of the net (or over it) by the time it is
   * down at a setter's hands. The setter does not wait for it at the forehead: the arms go up and
   * it is played as it comes within `setReachUp` m above the hands point, before it gets to the
   * tape. By eye: closer than about a ball and a half, the head and hands would be at the net.
   * `setReachUp` is as high as the arms put the fingers on the ball, near straight: measured on the
   * drawn body (tests/aiSetterHands.test.ts), tight passes met at 0.2 m had the fingertips up to
   * 3.9 cm off it (the arms at full stretch), at 0.17 no more than 3.4 cm, as on a ball at the
   * forehead. The hands go up there before it comes (`Athlete.reachUp`). A setter only sets this
   * high on a tight ball: every other ball is played at the forehead, as a coach teaches.
   */
  setTight: 0.3,
  setReachUp: 0.17,
  /**
   * The one-hand set: a ball whose centre is more than `over` m past the net when it comes to the
   * hands can't be taken with two (the far hand would have to go over the net), so a setter who
   * gets to it sets it with the net hand: a short push to the middle in front, or a flick back to a
   * middle behind (src/game/oneHand.ts). Never a high ball. Coaches teach it as the save after the
   * jump set: "much harder to execute", the hand stiff (JVA; Art of Coaching; Steve Pike).
   * Off the hand the AI's set misses by `err` times a two-hand set's off the same ball, `pinErr`
   * to a pin (only when the middle can't be set; at most `pinApex` m over the hitter's hand: a
   * short ball). By eye; MatusGib, 2026-12-05: "extremely difficult", the middle by default.
   * Your one-hand set has no load: the ball leaves as you press (the catch is the release), graded
   * on the catch in a green `share` of the level's best two-hand green (one hand is harder than
   * two on every level), `pinWindow` of that to a pin you picked once the ball was over the net
   * (the middle is picked for you). Never under `minGreen` s each side: a 60 fps frame of game time
   * at the catch's slow-mo (ASSIST.setSlowmoCatch), so it is never luck. Never a lift.
   */
  oneHand: { over: 0.03, err: 2.5, pinErr: 4, pinApex: 0.8, share: 0.5, pinWindow: 0.35, minGreen: 0.0042 },
  /**
   * A button pressed with no ball near is not a rep: an action that never met the ball counts as
   * an attempt only if the ball came this close to where it would have met it (m, about one step and a reach)
   */
  attemptRange: 3,
  /**
   * How long after your own touch you cannot hit the ball again (s): until then a click is a habit
   * (a double click), and after it a ball still up on your side is there to be hit, as a pass to
   * yourself in Free Play is
   */
  ownBallGap: 1,
  /** how far ahead (s) a setter looks for the ball coming down onto the hands: a pass is in the air about 1-1.5 s */
  setLook: 1.6,
  /**
   * Your touch scales the set's green window: each part multiplies it, down to these floors.
   * Feet still moving, an early or late catch, the ball off-centre on the hands (beyond
   * `setCentreOk` m, up to the edge of the reach), the kind of set (`window`), and a pass far
   * off the net (out of system, HIGH!: `AI.zones`).
   */
  setTouch: {
    feetMin: 0.65,
    catchMin: 0.5,
    centreMin: 0.6,
    /**
     * How hard each kind of set is to put on the spot: its share of a high ball's green. A high
     * ball leaves the hitter time to go to it, and the 1 is a short ball straight up in front of
     * the setter. The faster and flatter the set, the less room: the hitter is already running to
     * a spot. `hut` the lower outside ball; `backQuick` the middle's quick behind the setter, and
     * `backQuickOpp` the opposite's (coming in from the pin, behind the setter's back); `tempo`
     * the second-tempo sets to a pin and the bic (go, fast back); `push` the middle's quick pushed
     * along the net (push 1, shoot); `inside` the combination balls (3, 2, X, back 2, the pipe
     * behind the setter). The user's call (2026-11-15).
     */
    window: { high: 1, hut: 0.9, quick: 1, backQuick: 0.85, backQuickOpp: 0.6, tempo: 0.7, push: 0.7, inside: 0.6 },
    /**
     * A jump set has no feet on the floor: its balance is the feet's share. Drifting through the
     * touch faster than TIMING.setStillSpeed costs it, the most (`feetMin`) at `airDrift` m/s; so
     * does a ball met off the top of the jump, the body rising or falling faster than `offTop[0]`
     * m/s, the most at `offTop[1]`.
     */
    airDrift: 2,
    offTop: [1.2, 3] as [number, number],
    outOfSystem: 0.75,
    /** a fast set (a quick, a go, a fast back) off a pass far off the net: on top of both of those. Very hard */
    oosFast: 0.5,
  },
  /**
   * A tempo set to a pin is set at one ball speed, whatever the distance (MatusGib, 2026-12-13: a
   * setter near the pin sets a shorter ball, not a slower one): the speed the call has from the
   * setter's spot (laneApex, setTime), about 5.5 m/s over the floor for a go, 4.5 for a hut, more in
   * a jump set. Elite men's sets to the outside go 5.0 m/s off a perfect pass and 4.7 off a good one, the
   * same to a near hitter as to a far one (Lima et al. 2024, Retos 58). Never under `minT` s
   * (our own estimate: the hitter still has to get up), and always `minAbove` m over the hand, never
   * more than `maxAbove` m, the outside's high ball (a ball that far is pushed a little faster: at
   * its own speed a hut from the other side of the court would go up higher than a high ball).
   * A fast back set has a go's time over 2.9 m instead of 5.2, so only 3 m/s: at that speed from 5 m
   * off it flew 1.6 s, longer than the high back set (1.25 s). From further off than the setter's
   * spot it keeps its time, until it goes at a go's speed; from close it has at least `minBack` s
   * (MatusGib, 2026-12-14: "a lot slower when they are far away and very quick when they are close").
   * We found no measured time for a back set: both are our own estimates.
   */
  setSpeed: { minT: 0.55, minBack: 0.75, minAbove: 0.15, maxAbove: 1.65 },
  /**
   * A high ball out of system, yours and an AI's alike. It tops out `up` m higher than in system from
   * `near` m off the net, and `perM` m more for each metre further off: about 5.2 m up from 3.5 m,
   * about 6 m from 8.5 m (MatusGib, 2026-12-14; coaches' figures for a high ball, 2 to 3 m over the
   * net, say nothing of the distance). From `deep` m off and further it is aimed `deepZ` m off the net
   * (a coaching drill's 5 ft; 3-5 ft off scored most in 1353 college sets, Mortensen 2007) and
   * `deepIn` m inside the sideline (MatusGib: between the sources' "inside" and "wide"), easing to
   * there from the pin's own spot.
   *
   * It is typically missed by `miss` m for each metre it travels, a coach's rule of thumb (1 ft at
   * 20 ft: J. Forman): 0.3 m from 3.5 m off the net, 0.45 m from 8.5 m. Up to twice that under
   * pressure, the sum of its parts (shares, our own estimates): `unset` with the feet not still for
   * `setAfter` s, `moving` at a run of `run` m/s, `turned` with the back to the target, `spun` with the
   * body turned `quarter` rad or more in the last moments (it fades over `spunFor` s): round to the
   * target only just in time, however square by the touch. `hard` for a
   * ball coming across the floor at the top of `across` m/s, `spinning` at `spin` rad/s, `bump` off
   * the forearms. Further off than `deep` the trouble counts for more, up to `behind` times more again
   * from behind the end line: up to three times the distance's own miss there, while a setter who is
   * set and square pays only the distance (MatusGib, 2026-12-14: "near perfect sets from very far away
   * with a quick spin around just before"). Off the net it is missed by `depth` of that, and in height by `height` of it; it is
   * never aimed nearer the net than `netRoom` m.
   */
  highSet: {
    up: 0.4,
    near: 3.5,
    perM: 0.16,
    deep: 6,
    deepZ: 1.5,
    deepIn: 0.75,
    miss: 0.052,
    depth: 0.6,
    height: 0.4,
    netRoom: 0.4,
    pressure: {
      unset: 0.3,
      setAfter: 0.4,
      moving: 0.3,
      run: 4,
      turned: 0.4,
      spun: 0.6,
      quarter: Math.PI / 2,
      spunFor: 0.4,
      hard: 0.4,
      across: [4, 12] as [number, number],
      spinning: 0.2,
      spin: 40,
      bump: 0.3,
      behind: 1,
    },
  },
  /**
   * The setter's dump (front row only): the second ball sent over the net, from no more than
   * `maxOff` m off it. `short` lands behind the block, `deep` in the far corner (home-side
   * coordinates, mirrored for the other side); a green or a good one clears the tape by at least
   * `clear` m.
   *
   * At the top of a jump it is one hand's ball (issue #186: "the setter's dump needs to be
   * improved"; two hands under the tape lobbed it, and their six played 19 of 19). One hand meets it
   * `hand` m under the fingertips of the standing reach plus the jump, a palm under them as a
   * spike's contact is (`Athlete.idealContact`): the hand away from the net, which gets behind the
   * ball (a setter facing the left pin dumps left-handed; `CHARACTER.oneHand` draws it). The body goes up for it with
   * `jump` of its standing jump: all of it, where a jump set takes `PLAYER.setJump.height` of it. On
   * the set's hop the 1.9 m setter's hand met the ball at 2.59 m, its underside 5 cm over the
   * 2.43 m tape: no room to send it anywhere but up. A setter going up to attack on two goes up as
   * high as they get, and on the full jump the ball is met at 2.76 m. From there it goes the
   * flattest way that still clears the tape, no faster than `speed` m/s: a dump is pushed with the
   * fingers, not swung at, and `speed` is what the two-hand deep dump already left the hands at
   * (9.7 m/s measured), our own ceiling, not a measurement of a real one. A ball dropped from
   * 2.76 m takes 0.74 s to fall, so the short one is down in about 0.8 s and nothing tuned makes it
   * sooner; from further off the net it has to rise to clear the tape and takes longer. One only
   * good, not green, comes off the hand looser: up to `loose` m higher over the tape (our own estimate). The flight
   * is looked for within `time` s. With the hand not over the tape (from the floor, a press so late
   * the ball has dropped) a ball cannot go down: it is the two-hand push it was, peaking
   * `apexShort` / `apexDeep` m above the tape.
   *
   * `short` is the open floor of a team in base defence, as their six stand at our second ball
   * (measured in a match: blockers at the net at x = -3.9, 0.3 and 3.1, the back row 6.2 m and 8.5 m
   * deep): 2.8 m or more from each of them. Coaches name it the same way: "the widest open space
   * near the front of the court" (Volleyball Vault, read as a search summary: the page is blocked
   * from here). It was 1.2 m along and 1.7 m back, 1.6 m from their middle, who played 11 of 12
   * there and still 7 of 8 with the ball flat. Not done: aiming where their players are not at the
   * touch (the ball would know more than the setter sees; the spot is yours to pick, short or deep).
   */
  dump: {
    maxOff: 1.6,
    short: { x: -1.7, z: -2.6 },
    deep: { x: -3.4, z: -7.6 },
    apexShort: 0.5,
    apexDeep: 1.0,
    clear: 0.1,
    hand: 0.16,
    jump: 1,
    speed: 10,
    loose: 0.35,
    time: [0.3, 2] as [number, number],
  },
  setCentreOk: 0.15,
  /** set spread (m, 1 sd along the net; off the net and in height are smaller): green, then good from best to worst */
  setSpreadGreen: 0.03,
  setSpreadGood: [0.1, 0.4] as [number, number],
  /** early / late: the set comes up short (early) or flat and long (late) by up to this much (m), plus this spread */
  setMissShift: 1.3,
  setMissSpread: 0.5,
  /** early / late: the apex is this much (m) lower at worst (pushed before the ball loaded, or taken low) */
  setMissApexDrop: 0.6,
  /**
   * half the width of one blocker's hands along the net (`BLOCK`: half the gap between the thumbs
   * and one hand), as the AI's hitters and the drills' block shadows read it
   */
  blockHalfWidth: BLOCK.thumbGap / 2 + BLOCK.handWidth,
  /** speeds (m/s) */
  spikePerfect: 30,
  spikeGood: 26,
  spikeOk: 19,
  /** topspin (rad/s) */
  spikeSpinPerfect: 70,
  spikeSpinGood: 55,
  spikeSpinOk: 35,
  /**
   * A joust (src/game/joust.ts): the ball within `net` m of the net's plane, and a hand from across
   * within `rival` m of it. The hands reach a ball up to `side` m to a side, `ahead` m in front of the
   * feet (`behind`: behind them), from `low` of the standing reach to `over` m above it, and one
   * slower than `fast` m/s (a hard hit is blocked, not jousted). It is `hold` s in both hands (film, 12
   * jousts: 0.25-0.35), sinking at `sink` m/s, and ends `through` m past the net on the side it comes out. A push is
   * `weigh`ed: well `timing`-ed is on the ball no more than `window` s after the hands are up
   * [early, late] (all gone `fade` windows further out); then the hand `over` the ball (all of it at
   * `high` m), the arm's `power`, a body `square` behind it, `two` hands. `sharp`: how surely the
   * stronger one wins. A blocker who only holds the hands up pushes as if timed `still`.
   * Out it comes at the speeds on film: `down` 2-4.5 m/s close to the net, a `swipe` 3.5-6 along it
   * (from within `near` m of the sideline, for a look `look` times more along the net than over it),
   * or squeezed `up` when it is as good as even (`squeeze`); from `strong` m/s it is a Perfect one. `carry`: a ball too far off the net goes
   * with the hands at `speed` m/s for `time` s, then drops into the net `under` m below the tape.
   * Nobody plays a ball round behind them: the hands go up to `turn` rad off the way the body faces (100 degrees: a setter side on to
   * the net still pushes with the near hand), unless it is as good as over the head (within `overhead` m of the feet). With no ball
   * they get to, they go up in front of the body, as if for one `open.ahead` m ahead and `open.under` m under the standing reach. (They went to the ball
   * wherever it was: MatusGib, 2026-12-27, "when serving it is 180 deg back".)
   */
  joust: {
    net: 0.35,
    rival: 0.42,
    side: 0.65,
    ahead: 0.95,
    behind: 0.2,
    turn: 1.75,
    overhead: 0.2,
    open: { ahead: 0.4, under: 0.05 },
    low: 0.78,
    over: 0.08,
    fast: 8,
    hold: [0.25, 0.35] as [number, number],
    sink: 0.35,
    through: 0.17,
    /** a blocker's hands on their way to the ball are waited for until it is this far (m) over the tape */
    wait: 0.25,
    window: [0.1, 0.07] as [number, number],
    fade: 2.5,
    still: 0.35,
    weigh: { timing: 0.5, over: 0.2, power: 0.25, square: 0.1, two: 0.08 },
    high: 0.4,
    sharp: 7,
    squeeze: 0.15,
    strong: 3,
    down: { speed: [2, 4.5] as [number, number], over: [0.9, 1.8] as [number, number], side: 0.8 },
    swipe: { speed: [3.5, 6] as [number, number], down: 0.6, back: 1.3, near: 2.2, look: 1 },
    up: { speed: 3.4, over: 0.5, side: 1.6 },
    carry: { speed: 2.4, time: 0.14, under: 0.2 },
    /** how good a touch it counts as (0-1) */
    quality: { won: 0.7, lost: 0.3 },
  },
  /**
   * Tips and roll shots (src/game/softShot.ts). The ball takes the quickest flight to its spot that
   * leaves the hand no faster than `speed` m/s and passes `tape` m over the tape and `hands` m over
   * the hands in its way, `band` m either side of the net: so with nobody up it goes down over the
   * tape, and a block makes it climb. Film (14 tips, men's Nations League 2024-2026): 3.2-7.3 m/s,
   * about 5, on the floor in 0.47-1.02 s, 1.7-3.2 m behind the net; roll shots 7-9 m/s flat and
   * 5.5-7 m/s lofted, 3-6 turns a second, 3-4.5 m behind it. `aim`: the shallowest and deepest (m)
   * your look sends one. `time`: the shortest and longest flight looked at (s), every `step`.
   * Mistimed: `under` the ball (early) it hangs `hang` s longer and lands `long` m further; over the
   * top of it (late) it comes down `short` m shorter, into the net (an AI's is kept over, `tipOver`).
   * A Good one lands within `spread` m of its spot (any other `wild`) and has `tight` of the room.
   * The hand is up there waiting, with no whip to time: every window of a spike's is `steady` times as wide.
   * `other`: the other hand tips a ball that is `from` m or more past the middle of the body on its side (USA Volleyball, "Teach
   * off-hand hitting": reaching across the body for it costs the balance and the landing). It is a hand that is up there already,
   * less sure of itself (`spread` m more), and only for a ball within `reach` m of it. A roll shot takes the hand that hits.
   */
  soft: {
    steady: 1.6,
    tip: { speed: 5.6, spin: 3, aim: [0.8, 4] as [number, number] },
    roll: { speed: 8.6, spin: 32, aim: [2.4, 7] as [number, number] },
    tape: 0.1,
    hands: 0.03,
    blockNear: 1.4,
    band: 0.3,
    time: [0.4, 1.5] as [number, number],
    step: 0.02,
    hang: 0.2,
    long: 0.8,
    short: 1.8,
    spread: 0.25,
    wild: 0.7,
    tight: 0.6,
    other: { from: 0.05, reach: 0.3, spread: 0.3 },
  },
  /** an AI hitter's tip always goes over: however it was timed it is aimed at least this far (m) into the other court (the user's is graded like any swing) */
  tipOver: 0.6,
  /** swing power at the shortest (just past a tap) wind-up; full charge = 1 */
  chargePowerMin: 0.7,
  /**
   * Serve speeds (m/s) for a Good contact at full power, before the athlete's power: a float hit
   * with the feet on the floor, and a topspin jump serve. The jump float's is `SERVE.jumpFloatSpeed`.
   */
  serveFloatSpeed: 17,
  serveJumpSpeed: 24,
  serveJumpSpin: 50,
  /**
   * a jump serve met early (the hand under the ball) keeps its line and speed but loses its
   * topspin: it flies flat and sails long rather than looping up (this share of `serveJumpSpin` is left)
   */
  serveEarlySpin: 0.35,
  /** a hard-driven ball (passing or digging) gives this much extra reach (m): a lunge, the same for the AI and you */
  digLunge: 0.12,
  /**
   * Pass forms other than the platform in front. Sideways: the arms swing the platform out to one
   * side (`sideReach` m) without the feet getting there; it is never Perfect. A dive digs the ball
   * `diveLow` m off the floor, never better than Good (the ball goes up, roughly at the setter:
   * keeping it alive is the job). Overhand (the hands, a first ball that comes down at head height):
   * a ball faster than `handsMaxSpeed` m/s is too hard to play with the hands (the AI digs it). How
   * much harder each form makes the ball to pass: `firstTouch.form`.
   */
  /** an AI hitter playing it off the block pushes it at the hands at `pushSpeed` m/s, `pushDrop` m below the contact */
  pushSpeed: 7,
  pushDrop: 0.4,
  /**
   * A covered ball (one off the other team's block, dug by the attacking side) is a reaction touch:
   * no two come off the same, never Perfect. The share of it the coverer controls (0 to `best`)
   * falls as the ball comes harder (none left from `easy` to `hard` m/s at the platform: a recycled
   * ball drops slowly, a stuff is driven down), off a platform not set in time (x `late`), off its
   * edge (down by `edge` at the rim), with the feet still moving (down by `moving` at a full run),
   * reaching to the side or diving (x `reach`). That share goes to the setter like any pass; the
   * rest pops up `pop` m from the coverer, on from the way the ball came (up to `turn` rad either
   * side; a ball dropping nearly straight down, under `still` m/s along the floor, is taken as coming
   * from the net), `up` m above the contact, as far as `wide` m outside the sidelines. So a slow ball off
   * the block is in system about half the time and a stuff that is kept up rarely is (MatusGib,
   * 2026-11-14). The same for the user and the AI: the user's timing is their platform.
   *
   * `stuff`: any ball off their block that was not recycled (it did not come back softly off the
   * hands, slower than `BLOCK.stuffSpeed`), kept off the floor. That touch is mostly luck. At most `best` of it is
   * controlled, times a roll between the two `luck` values (where on the arms it landed); the
   * rest goes anywhere (`turn`: any direction), `pop` m away and `up` m above the contact (its arc
   * is solved down to `floor` m, not to the setter's hands: a pass's arc can't peak below them,
   * which is why every cover used to go up at least 2.4 m): from a ball that barely leaves the
   * floor, fast and flat, to one that goes up high beside the coverer. So no two come off the same in height, speed or direction, and most are a scramble,
   * not a pass (MatusGib, 2026-11-15: the covers were all too high and too good; measured before:
   * 5 of 6 were set, every apex 1.7-3.5 m). The recycled ball keeps the numbers above.
   */
  covered: {
    best: 0.9,
    easy: 7.5,
    hard: 12,
    late: 0.5,
    edge: 0.5,
    moving: 0.5,
    reach: 0.6,
    pop: [0.8, 4.0] as [number, number],
    turn: 2.4,
    still: 0.5,
    up: [0.6, 3.6] as [number, number],
    wide: 1.5,
    stuff: {
      best: 0.45,
      luck: [0.1, 1] as [number, number],
      pop: [0.5, 5.5] as [number, number],
      turn: Math.PI,
      up: [0.3, 3.0] as [number, number],
      floor: 0.3,
    },
  },
  /**
   * The AI never misses a serve (no serve out, none in the net): a mistimed AI serve is a slower,
   * easier serve that still lands `serveSafe` m inside the lines. Only the user can fault a serve.
   * One its aim still can't get over the tape goes up `serveSafeApex` m above the contact or the
   * tape, whichever is higher: slower, but over.
   */
  serveSafe: 0.6,
  /** ...and an AI jump serve too hard to clear the tape and still land in, aimed as deep as it goes, is eased to `share` of its pace at a time (`tries`: aiming deeper counts too): a small step, so a 125 km/h one to the far corner loses no more than it has to (122.4; in steps of 0.97 it was 121.2) */
  serveEase: { share: 0.98, tries: 18 },
  /** an AI attack pushed deeper to clear the tape stays this far (m) inside the end line (an AI serve: `serveSafe`) */
  deepIn: 0.3,
  serveSafeApex: 1.0,
  /**
   * How much a float serve floats (`BallState.knuckle`, see `BALL.float`), by the grade of the
   * contact: a mishit (Early or Late), Good, Perfect. A float needs a clean hit through the middle
   * of the ball with no spin; any spin kills it.
   */
  floatClean: [0, 0.2, 0.55, 1],
  /**
   * The AI's float still never misses (`serveSafe`): the way it breaks is drawn again, up to
   * `floatSafeTries` times and then with `floatSafeCut` of the float each time (none once it is
   * under `floatSafeMin`), until its real flight clears the tape by `floatSafe` m and lands that
   * far inside the lines.
   */
  floatSafe: 0.15,
  floatSafeTries: 6,
  floatSafeCut: 0.5,
  floatSafeMin: 0.1,
  sideReach: 0.6,
  /** the platform in front is this far ahead of the feet (m) */
  platformAhead: 0.45,
  /** the one at a side `sideFwd` ahead of them. A hard ball is met `sideAhead` in front of them: in front of the knee that goes out under it, not beside it */
  sideFwd: 0.2,
  sideAhead: 0.35,
  /**
   * A hard ball too high for a platform (over `from` of the digger's height, coming at them at `speed` m/s or more along the
   * floor: one that drops on them comes down to the platform): the arms come up to it. In front of the body it goes off the
   * open hands, the palms to the ball, at the chest as at the face (an overhand dig, FIVB 9.2.3.1 allows it on a first ball):
   * nobody plays a ball with the backs of their hands (MatusGib, 2026-12-24). Beside the body (further out than `beside` of a
   * height) it is the same dig from the `shoulder` up, and lower down the platform swung out level: a player who is down in
   * their stance moves the body out of the way. All of them meet it `ahead` m in front of the chest, up to `side` m to its side
   * with the feet where they are, no higher than `top`. A reflex: never Perfect, and harder to send than a side dig
   * (`firstTouch.form`). Before, no arms could play a ball over 0.75 of a height: 25 of 821 hard balls into the court in 48
   * all-AI games came at a defender there, and 17 of them were points for that alone (MatusGib, 2026-12-22: "defence where the
   * ball isn't on the platform").
   *
   * One bent arm (a chicken wing) is the last resort of a player caught standing up (less than `stands` of the way down,
   * `Athlete.down`), for a ball beside them over the chest (`shoulder`: his when he is down in it) and under the top of the
   * shoulders he stands with (`wing`), no further out than an `elbow` gets. It has less control than the platform, so it is no
   * replacement for it (MatusGib, 2026-12-24: "a last ditch chicken wing", "not very widely used"): about 1 in 24 all-AI games.
   * It pops the ball up: an elbow does not pass to a setter. It comes down `stays` of the way back from where the pass was
   * meant to go to where it was met. Getting down takes a moment (`sinks`, 1/s: half of the way in 0.12 s, as it is drawn).
   *
   * Off the open hands it pops up near the digger too, anything between the two of `open` of that way back: the palms are
   * thrown back by it, nobody sends it anywhere (MatusGib, 2026-12-25: "the accuracy is still good, and it's very weird").
   */
  highDig: {
    speed: 12,
    from: 0.52,
    ahead: 0.35,
    side: 0.25,
    beside: 0.2,
    shoulder: 0.7,
    wing: 0.83,
    elbow: 0.33,
    stands: 0.5,
    sinks: 6,
    low: 0.55,
    high: 0.95,
    top: 1.06,
    stays: 0.6,
    open: [0, 0.5] as [number, number],
  },
  diveLow: 0.25,
  /** a ball this close (m) to the middle of the platform or the hands is met at once, not waited for to come nearer: it is in the middle (a dive's control counts from here, `diveOut`) */
  centred: 0.08,
  /**
   * A pancake (`PLAYER.pancake` is the body's part): one hand flat on the floor, the ball bounces off the back of it. It is what a
   * dive becomes, yours or the AI's, for a ball that comes down more than `arms` m past the middle of both arms (the outer half of what they reach: nearer in they dig it under control, and the pancake only keeps it up), with time to get a hand
   * there (where both arms still scrape it up and one hand would miss, it stays on both). Any ball both arms do not get to at all (`ContactSystem.bothArmsReach`) is gone for on one, saved or not. A float is one only past all that both
   * arms reach (`ContactSystem.pancakeFrom`): it breaks, and the hand is where it was heading 0.2 s ago. (With a float like any other ball, of 423 short floats
   * two arms kept up the one hand lost 175.) MatusGib, 2026-12-26: "your hand needs to be underneath the entire ball". So there is no reach round the hand:
   * the ball comes down within `under` m of the middle of it, or it is on the floor. `hand` (m): how thick the hand is.
   * Nobody aims one. It goes up `up` m (between the two, at random; coaches: a passive rebound, lower than off the floor) and on the way
   * it was going, `carry` of its own speed and `body` of the diver's, turned up to `turn` rad at random, `control` of it where it was meant.
   * A ball that comes down `beside` the hand, up to `off` m from the middle of it (the edge of the ball on the edge of the hand is 0.2) or up to
   * `soon` s before it is flat, is on the floor and the point is over, but it comes up off the hand all the same (MatusGib, 2026-12-27:
   * "if it is very close the ball should still go up but the ball should also hit the floor and the point should be lost").
   */
  pancake: {
    arms: 0.5,
    hand: 0.03,
    under: 0.08,
    beside: { off: 0.3, soon: 0.08 },
    up: [0.7, 1.3] as [number, number],
    carry: 0.4,
    body: 0.15,
    turn: 0.5,
    control: 0.2,
  },
  /**
   * What a dive does with the ball. Its reach is the platform's (`passRadius`) and `reach` m more: one
   * arm out at full stretch. Past that, with time to get a hand down flat, it is a `pancake` (and already nearer in, on the outer half of the arms' reach: `pancake.arms`; not a float). How much of the ball the diver controls falls
   * with the square of how far out on the arms it is met (0 in the middle, 1 at the fingertips):
   * controlled, it goes where it was aimed; at full stretch it goes up only `barely` m (between the
   * two, at random) and along the floor the way the dive and the ball were going, `body` of the
   * diver's own speed and `rebound` of the ball's coming back off the arm, turned up to `turn` rad
   * at random. A real dive at the edge of the reach is a scrape: up, but nobody chose where
   * (MatusGib, 2026-11-20: "very inaccurate when diving at close to max reach you should only be
   * able to barely get it up and the direction to be a bit random ... adjusted for the path of
   * travel"). The numbers are our own judgement, not a measurement. The touch (on both arms) reads Good only with
   * `good` of the ball or more under control (met within about 0.3 of the way out), Late otherwise:
   * what the player sees is what the ball did.
   */
  diveOut: { reach: 0.3, barely: [0.4, 1.0] as [number, number], body: 0.6, rebound: 0.3, turn: 1.2, good: 0.5 },
  /**
   * How hard a pass can send the ball (m/s): the platform standing `platform`, swung out to the side
   * `side`, the hands `hands`, from a dive `dive`; a platform down at the floor only `low` of it (no
   * legs under it), and `rebound` of the ball's own speed on top (a hard ball comes off the arms
   * hard). Faster than that, the contact sends it the same way, slower: a ball dug off the floor in
   * the back court, or from a dive, does not reach the other side. A free ball over from the back
   * court needs about 11-12 m/s; a pass to the setter about 9-11. Our own estimates (a strong
   * forearm free ball is 12-15 m/s; a dig from a dive pops the ball up a metre or two).
   */
  passPower: { platform: 15, side: 11, hands: 14, dive: 6, low: 0.7, rebound: 0.3 },
  /**
   * A ball sent over the net (in Mini Rally only ever the third) that comes in faster than `easy`
   * m/s across the floor is harder to redirect: by `hard` m/s `loss` of it comes off the arms the way
   * it bounces (the part of it into the platform comes back at `rebound` of its speed, the part
   * across it goes on at `slide`, and a part already going the aim's way carries on), not where it
   * was aimed. A hard deflection flying across the court goes on across it, not over the net
   * (MatusGib, 2026-11-20: on three, a ball "travelling quickly at them they might not always be
   * able to get"). Only the speed across the floor counts: a high ball comes down at 10-13 m/s from
   * its height alone, and it is the easiest one to get under. Our own estimates.
   */
  overControl: { easy: 10, hard: 20, loss: 0.8, rebound: 0.5, slide: 0.7 },
  /**
   * A ball chased back from the other team's free zone (FIVB 10.1.2): it has to cross the net's line
   * again outside the antenna it went out past, so it is aimed to cross `out` m outside that antenna
   * (room for the pass's own error: one off by more than that comes back inside it, out) and on, along
   * the same line, `depth` m into our side, kept at least `near` m off the net and `edge` m inside the
   * boards; `y` m up, peaking at `apex` m: high, so a team-mate has time to get under it for the third
   * ball. Our own estimates: a chaser plays it back as a high bump towards their own court, no study.
   */
  playBack: { out: 0.9, depth: 3.5, near: 1.5, edge: 1.5, y: 2.4, apex: 5.0 },
  handsMaxSpeed: 15,
  /**
   * The first ball taken with the hands (an overhand receive, legal on a team's first hit: FIVB 9.2.3.2), on LemonPhase's
   * overhand pass (#235). The pass button picks it by where the ball will be: at the forehead the hands, lower
   * the platform, and between the two whichever has the ball nearer its middle, `stick` (a share of the reach) in favour of
   * the one already going out to it. The right button is the hands only: nothing under them is played.
   *
   * - `chin`: nothing under this share of standing height is played overhand (the chin is at about 0.87 of it, Drillis &
   *   Contini 1966): the fingers can't get under a ball that low.
   * - `squat`: the hands meet it in front of the forehead, and the legs take that place down to a lower ball: under their height
   *   standing only this share of the way counts as off their middle. By eye, off men's film: most are taken out of a squat, the
   *   knees at about 100 degrees, and are as good; a little harder than one that comes to the forehead by itself.
   * - `gone`: up to `handsMaxSpeed` m/s (54 km/h, a hard float) the fingers hold it. Harder than that they give, never Perfect
   *   and `hard` more difficult to pass by `gone` m/s (65 km/h): from there on it is a reflex dig off the open hands
   *   (`highDig`). Nobody sets a jump serve (MatusGib, 2026-12-25).
   * - `look`: how far ahead (s) the pass button reads the ball.
   * - `netClear`, `near`: the right button is the hands with you and the ball further than `netClear` m off the net and the ball
   *   coming down through the hands' height within `near` m of you (a serve: wherever you are). Nearer the net it blocks:
   *   a blocker stands about 0.3 to 0.5 m off it.
   */
  handsPass: { chin: 0.87, squat: 0.35, gone: 18, hard: 0.7, stick: 0.15, look: 0.9, netClear: 1.0, near: 2.5 },
  /**
   * Shanks: a ball arriving at 22 m/s or more (from 12 m/s up) off a mistimed platform (Late / Early;
   * `shankGood` as likely off a Good one), or off the edge of it, is shanked `shank` of the time: it
   * leaves the arms at a bad angle, at `shankSpeed` times the speed it came in, usually out of play:
   * still going the way the ball came, up to `shankTurn` rad off its line either way (straight on
   * into the stands behind, or wide to the side).
   * A level makes an AI team shank the user's hard spike more (`AI.userSpikeShank`).
   */
  shank: 0.15,
  shankGood: 0.3,
  shankSpeed: [0.35, 0.6] as [number, number],
  shankTurn: 1.7,
  /**
   * The first touch: serve receive, a free ball, a dig (src/game/firstTouch.ts, ADR 0017). A pass
   * is aimed (the setter's target, or for an attack the dig target, `dig`), then varies the way a
   * real one does: by how hard the ball is to pass, how it was timed and the passer's skill, and
   * partly the way the ball itself comes off the arms. Research and the targets it is tuned to:
   * docs/first-touch/research.md (elite men; MatusGib, 2026-12-05).
   *
   * How hard (`difficulty`, 0 an easy ball, about 1 the hardest serve a passer meets, more off a
   * dive): the sum of
   * - `speed`: the ball's speed at the platform, 0 at `speed[0]` m/s, `speedW` at `speed[1]` (a
   *   standing float arrives at about 12-13 m/s, an elite jump serve at 19-23). Reception falls
   *   steeply above 84-92 km/h off the hand (Petr & Vencúrik 2024): the largest term. It runs on
   *   past `speed[1]` up to `speedTop` times `speedW` (about 26 m/s): a spike met at 25 m/s is
   *   harder to dig than the hardest serve is to pass.
   * - `topspin`: its topspin (rad/s, about the axis square to its flight), `topspinW` at `topspinFull`
   *   (a jump serve leaves the hand at `serveJumpSpin` and keeps most of it), and only on a fast
   *   ball: nothing up to `topspinSpeed[0]` m/s at the platform (54 km/h), all of it from
   *   `topspinSpeed[1]` (72 km/h), evenly in between. A hard spin serve dips late and kicks off the
   *   arms (`spinKick`); a slow one flies a true line and is easier than a float as fast, which moves
   *   (MatusGib, 2026-12-15: "a slow jump serve is very easy to pass, easier than the same speed
   *   float, but it gets a lot more difficult with a hard one"). It used to count the same at any speed.
   * - `float`: a float still floating (its `knuckle`, 0-1), `floatW`, and `floatBreakW` more while it
   *   is breaking at the touch: the late break puts the ball off the middle of the arms.
   * - the passer still moving, `forwardW` at a full run toward or away from the net and `sidewaysW`
   *   along it: moving forward/back predicts a bad pass far more than moving sideways (Paulo et al.
   *   2016: OR 10.6 per m).
   * - `lowW` at a ball met down at the floor (none at a standing platform's height).
   * - the form (`form`): a platform swung out to the side, a dive. The hands add nothing: a ball
   *   played overhand is one slow enough to take there, and they place it better than the arms,
   *   their spread x `handsSpread` (a serve passed overhand is a point or free ball 2.1% of the
   *   time, with the forearms 10%: Valhondo et al. 2018).
   * - `offW` at a ball met at the rim of the reach (none in the middle of the arms).
   *
   * The spread of the aim (`spread`), by the grade of the touch: 1 sd (m) of where it comes down off
   * the net (`depth`) and along it (`side`), and of its apex (`apex`), each times (1 + `grow` x
   * difficulty²) and the passer's skill (x (`skill[0]` - `skill[1]` x ball control)). Squared,
   * because reception does not fall evenly with the serve: it holds up to about 84 km/h and then
   * breaks (63% perfect under 69 km/h, 14% over 98, Petr & Vencúrik 2024). A miss toward the net
   * is `tight` of one away from it: a passer keeps the ball off the net. (0.5 at first: 12% of hard
   * jump serves came straight back over it, elite men 7%. MatusGib, 2026-12-15: "the passes seem to
   * be too bad right now on the jump serves"; `topspinW` came down from 0.3 with it.) One `grow` for every grade,
   * so the timing costs the same share on any ball: a platform out late misses about 1.7 times as
   * far as one timed Good and a Miss about 2.3 times, on a float and on a hard spike alike, and on a
   * hard ball, where every miss is bigger, the late one costs more metres. Perfect on a float: about
   * 0.4 m and 0.3 m up or down (never the same ball twice, MatusGib 2026-12-05); on a 100 km/h jump
   * serve about a metre. (With the one `grow` Perfect was 0.34 m and Good 1.05: nearly every Perfect
   * pass of a float was in system, and every serve was passed better than elite men pass it.
   * MatusGib, 2026-12-15: "tone it down to match real life better, dont overfit". Both a little
   * wider, on every ball alike; no serve is tuned by itself, so some are still passed better than
   * the real shares.) (The first version grew Perfect 15 times as fast as the rest and Early and
   * Late slower than Good, 0.8 against 1.2: on a hard ball every grade came off about as far from
   * its aim, a 20 m/s spike dug late 1.38 m against 1.37 m dug Good, and past Perfect the timing
   * barely changed the pass. MatusGib, 2026-12-15: "the quality of the dig or pass should matter".)
   * Its pace follows from where it comes down and how
   * high: a landing and an apex fix the flight, so there is no third draw for it. Below `easy.d` of
   * the ball's own difficulty (its pace, spin and float, not how it is met; a float that barely
   * floats) a pass spreads less, down to `easy.share` of it at none, by grade: a free ball (high,
   * slow, no float) is the easiest first ball there is, and a passer under it in time is off only
   * by the arms' angle (MatusGib, 2026-12-06: "the free ball passing needs to be better"). The
   * ball's, because the game's passers meet a free ball about half way out on the arms: on the
   * whole difficulty the ramp was spent before it helped. Good's `share`, 0.28, brings a Good free
   * ball back to what it was before the first touch: about 0.3 m off its aim (1 sd), 93% in system
   * in the all-AI probe (68% with no ramp, 94% before the first touch). A float that does not
   * float is an easy ball too, and is eased a little (about 3 points more in system on a standing
   * float). A Perfect pass is eased too, so on a free ball it still comes off nearer its aim than a Good
   * one (about 0.16 m against 0.3 m, 1 sd), and no two are the same. A mistimed one is eased less: Early and Late keep 0.43 of their spread, a Miss 0.53 of it,
   * so on a free ball a platform out late still comes off about 0.65 m off the net from its aim
   * (1 sd, ball control 0.8), against 0.24 m timed Good (the first version eased every grade alike:
   * a late free ball came off within 0.24 m, as close as a Good one, and the timing barely mattered
   * on the easiest ball in the game; review of #204).
   *
   * The ball's own bounce (`bounce`): the ball rebounds off a platform turned to send it to the aim
   * (its face square to the line between the ball coming in and the pass going out, as a mirror),
   * the part into the arms back at `rebound` of its speed (a passer gives with the ball: below a
   * free bounce), the part across them on at `slide` (as `overControl`). `share` of that comes off
   * the arms instead of the aim, by grade, times the difficulty, at most `max`: almost none off an
   * easy ball, a large part off a hard spike or a mistimed platform. The spin's kick is the rest of
   * the physics: a ball's topspin slides its surface down the arms and the arms' friction sends it
   * back up and toward the passer, `spinKick` of the surface's slip, whatever the timing (a hollow
   * ball rolling off a surface keeps 2/5 of it; arms that give keep less). The part of the kick
   * along the floor is `kickFloor` of it: a passer who knows a spin serve kicks angles that out, and
   * what is left is the height. So a topspin serve comes off higher and a little shorter than a
   * float of the same speed (VolleyballXL; MatusGib: "a spin serve usually results in a higher
   * receive").
   *
   * The pass's spin: `spinKeep` of the ball's own (the platform takes the rest; a topspin serve
   * comes off with the same turn, now backspin on a ball going back toward the net), plus a little
   * of the contact's own (`spinNoise` rad/s, 1 sd). Before, every pass had a random +-3 rad/s.
   *
   * A Perfect press is always a good ball (MatusGib, 2026-12-05): never shanked, never over the net
   * and never worse than semi-system (`AI.zones.semiMax`, inside the sidelines), with `cap.margin` m
   * to spare so the setter takes it inside the line wherever they meet it. One whose spread and
   * bounce would take it further is drawn again with `cap.shrink` of both, up to `cap.tries` times,
   * then aimed with neither. Bent on purpose (ADR 0017): a real pro's perfectly timed platform
   * still shanks a 100 km/h serve now and then.
   *
   * The dig (`dig`): an attack is dug at a target of its own, not the setter's spot: high (`apex`),
   * `z` m off the net, `x` along it (home-side coordinates: the setter's side of the middle), met at
   * `y`. Coaches dig 4.6-6.1 m up, 2.1-3.6 m off the net, to the middle: a high ball gives the setter
   * time to get there and a dig off the net does not go over. A slow attack (a tip, a roll shot)
   * is played like a free ball: at the setter's target up to `slow` m/s at the platform, the dig
   * target from `hard`, in between part way.
   *
   * Hands or platform for a float (MatusGib, 2026-12-25: "you want to receive a float with your hands, and receiving a
   * float with your platform is less likely to be successful"): what makes a float hard, its late moves, counts `floatOn`
   * times as much on the `arms` as it did and as much on the `hands`. Fingers feel the ball and follow it; forearms are where
   * they are. On the same standing float (11.5 m/s) the hands are on target 96% Perfect, 72% Good, the platform 77% and
   * 50%; before, it was 93, 65, 84 and 59. AI passers take 87% of the standing
   * floats and 73% of the jump floats with the hands (`AI.overhand`), so at Pro a team passes a standing float 91% in system and a
   * jump float 77% (89 and 77 before), 84% over all of them (83 before; about 260 serves of each kind).
   * The open hands of a reflex dig are `openHands` harder than the other digs over the platform (`highDig`): Good on a
   * float they are on target 8%, not 48%. `handsSpread` is how much of a platform's spread the fingers have, whatever the ball.
   */
  firstTouch: {
    speed: [12, 21] as [number, number],
    speedW: 0.65,
    speedTop: 1.6,
    topspinFull: 40,
    topspinW: 0.2,
    topspinSpeed: [15, 20] as [number, number],
    floatW: 0.15,
    floatBreakW: 0.2,
    floatOn: { arms: 2, hands: 0.5 },
    forwardW: 0.6,
    sidewaysW: 0.35,
    lowW: 0.25,
    form: { platform: 0, side: 0.3, high: 0.4, dive: 0.5, hands: 0 },
    openHands: 0.15,
    handsSpread: 0.75,
    offW: 0.35,
    spread: {
      Perfect: { depth: 0.5, side: 0.35, apex: 0.3 },
      Good: { depth: 1.2, side: 0.71, apex: 0.35 },
      Early: { depth: 2.0, side: 1.45, apex: 0.62 },
      Late: { depth: 2.0, side: 1.45, apex: 0.62 },
      Miss: { depth: 2.75, side: 2.0, apex: 0.88 },
    },
    grow: 1.25,
    tight: 0.35,
    easy: { d: 0.1, share: { Perfect: 0.4, Good: 0.28, Early: 0.43, Late: 0.43, Miss: 0.53 } },
    skill: [1.3, 0.5] as [number, number],
    bounce: { rebound: 0.38, slide: 0.7, share: { Perfect: 0.04, Good: 0.15, Early: 0.35, Late: 0.4, Miss: 0.5 }, max: 0.6 },
    spinKick: 0.25,
    kickFloor: 0.3,
    spinKeep: 0.5,
    spinNoise: 1.5,
    cap: { tries: 4, shrink: 0.5, margin: 0.3 },
    dig: { x: 0.5, y: 2.35, z: 2.5, apex: 5.5, slow: 12, hard: 20 },
  },
};

/** the three serves, in the order of the keys that pick them (1-3) */
export type ServeKind = 'float' | 'jumpFloat' | 'jump';

export const SERVE_KINDS: readonly ServeKind[] = ['float', 'jumpFloat', 'jump'];

/**
 * Serving. The serve is picked before the toss (keys 1-3), as on a court: it decides where you
 * stand and how you toss, and everything after the toss is the body's work, with the spike's
 * controls and the spike's timing windows.
 *
 * Each serve has its own toss: `toss` m forward (where the ball would be back at the height it
 * left the hand) and `tossHigh` m over the standing reach at its top. `back` is where the Serve
 * drill stands you, m behind the end line; you may toss from anywhere behind it.
 *
 * The player sets the height of each toss: Q is held and let go. A tap tosses `hold.low` of the
 * serve's `tossHigh`, a hold of `hold.full` s or longer `hold.high` of it, evenly in between, so
 * the serve's own height is a hold of 0.36 s. A higher toss is in the air longer, and a jump
 * server tosses it further ahead to fill that time with run-up: how far ahead it comes down is
 * scaled by the height's share of the serve's own to the power `ahead`, 0.5 for the jump float
 * and the jump serve (the toss's time in the air grows as the square root of its height, and the
 * run covers ground at the same pace), 0 for the standing float, whose toss comes down in front
 * of the hitting shoulder however high it goes. The highest jump serve toss comes down 5.1 m
 * ahead instead of 4.0: from the drill's start that is 3.2 m of run-up, with the take-off
 * 0.2 m behind the end line; a tap's comes down 2.8 m ahead, 1.2 m of run-up. The first
 * version had one toss per serve and no meter (a server grooves a toss; a different height each
 * rep is an error, not a choice, and a meter puts a fourth timing in front of the run, the jump
 * and the swing). The two were played against each other on the preview and the held toss was
 * kept: timing your own toss is part of serving, and a held button is how the swing and the
 * jump are already played. The AI's tosses are not held: they are the serve's own.
 *
 * - `float`: a low toss in front of the hitting shoulder (0.8 m over the contact, in the air
 *   0.95 s), hit with the feet on the floor. Both floats move in the air as cleanly as they were
 *   hit (`BALL.float`, `CONTACT.floatClean`).
 * - `jumpFloat`: a low toss two steps ahead (0.85 m over the contact, 1.1 s), met at the top of
 *   a short run-up that starts 0.15 s after the ball leaves the hand: little time to fix anything.
 * - `jump`: the high toss far ahead that a full spike approach runs under (1.75 m over the
 *   contact, 1.4 s; the run-up starts a quarter of a second after the toss). From `back` a clean
 *   one takes off a metre behind the end line and lands in the court. That is for a player who runs
 *   and jumps by their own keys, and needs a beat to see the toss first. The AI's servers, and a
 *   player whose toss sets off the run-up (`Game.autoRun`), go by `run`: planned with the toss, it
 *   starts on the step the ball leaves the hand.
 *
 * (Measured with tests/serveRun.ts, an Outside Hitter, a full run-up and jump.)
 *
 * The ball's spin comes from the serve picked (`spin`), its height and pace from the body: a
 * float hit off a jump is a jump float, a jump serve hit off the floor is a slow topspin serve.
 * Speeds are for a Good contact at full power. The top speeds measured in men's international
 * play are 63 km/h for the float, 73 km/h for the jump float and 125 km/h for the jump serve
 * (Häyrinen et al. 2007, read in a secondary source); a Perfect contact here gives about 62, 73
 * and 95 km/h for an Outside Hitter.
 */
export const SERVE = {
  float: { name: 'Standing float', back: 1.1, toss: 0.25, tossHigh: 0.8, ahead: 0, spin: false },
  jumpFloat: { name: 'Jump float', back: 2.3, toss: 2.0, tossHigh: 1.7, ahead: 0.5, spin: false },
  jump: { name: 'Jump serve', back: 3.4, toss: 4.0, tossHigh: 2.8, ahead: 0.5, spin: true },
  hold: { full: 0.8, low: 0.5, high: 1.6 },
  /** where every toss leaves the hand: ahead of the body and out to the hitting side (m), and how far up the server's height. About head high, the arm out in front */
  release: { ahead: 0.3, out: 0.12, up: 0.82 },
  /** a float hit in the air off a full run-up (m/s); `CONTACT.serveFloatSpeed` with no run-up at all */
  jumpFloatSpeed: 20,
  /** the run-up that gives a jump float its full pace: this share of the athlete's approach speed at the plant */
  floatRun: 0.5,
  /** a jump serve hit with the feet on the floor keeps this share of its pace (and so of its spin) */
  standingSpin: 0.7,
  /**
   * Foot fault (FIVB rule 12.4.3): at the hit, or at the take-off of a jump serve, the server
   * touches neither the court (the end line is part of it) nor the floor outside the service
   * zone, which is as wide as the court. The athlete is a point at the middle of the feet, so the
   * toes are taken to be `foot` m ahead of it. Landing in the court after the hit is allowed.
   * Only the player is called for it: the AI never misses a serve (`CONTACT.serveSafe`).
   */
  foot: 0.15,
  /**
   * A toss is hit at its top or on its way down: while it still rises faster than this (m/s) the
   * hand does not meet it (a swing then is a swing too early). Without it the ball passed through
   * the contact point on its way up, 0.1 s after it left the hand, and a swing there was a serve.
   */
  tossRising: 0.5,
  /**
   * The run-up under a jump serve's or a jump float's toss (`src/game/serveRun.ts`), timed from film of men at full
   * speed: slow, then quick, quickest on the long step. A jump serve's toss is about 1.1-1.4 s before the take-off
   * and 1.45-1.8 s before the hit (Nishida, World Cup 2019; Ishikawa, Asian Championship 2021), a jump float's 0.75
   * and 1.05 s. `toss` m over the standing reach, `time` s of run at the most, up to `top` of the athlete's approach speed, `carry` of it kept through the
   * plant (`hold` s on the floor: a jump float is a quick, smaller jump, `high` of the one that run would give: 0.3 s from the floor to the ball), tossed walking at `walk` m/s. The speed comes with the time to the power `late`, all of it `peak` of the way
   * there; the legs find `accel` m/s². The feet leave the floor `line` m behind where a foot fault begins, and the
   * server goes on into the court at `on` m/s, `land` of their speed kept as they come down. At the take-off men go
   * forward at about 2.7 m/s in a jump serve and 2.2 in a jump float (Huang and Hu 2007), as fast as they go up
   * (Coleman): ours at 3.2 and 1.9.
   */
  run: {
    jump: { toss: 3.35, time: 0.95, top: 0.86, hold: 0.24, high: 1, carry: 0.68, land: 0.7, walk: 0 },
    jumpFloat: { toss: 1.2, time: 0.55, top: 0.58, hold: 0.19, high: 0.74, carry: 0.62, land: 0.8, walk: 1.25 },
    peak: 0.85,
    late: 1.4,
    accel: 9,
    line: 0.12,
    /** ...and a server who starts from where their run fits (`serveRoom`) has this much to spare (m); too near the line they still take a run this long, and foot fault */
    spare: 0.1,
    least: 0.4,
    /** the ball is met this share of the way up the jump: the hand has a moment either side of the top (AI servers hit at 0.97-0.98 of it) */
    meets: 0.97,
    /** the feet go no sooner than this after the toss, nor plant (s): under the lowest toss there is one step, never a jump on the spot */
    soonest: { go: 0.02, plant: 0.12 },
    /** the toss, the speed and the jump settle each other in this many goes (measured: to under a millimetre) */
    tries: 8,
    /** down in the court, a stick pushed further than this (of a full push) has the feet back */
    asks: 0.1,
    /** a player's toss goes up to this times `toss`, however long the button is held */
    highest: 1.2,
    on: 1.6,
    /** ...slowing to that from the landing by this much (m/s²) */
    eases: 3,
    /** ...a standing float's from `step` s after the hit; all of them have come to a stop by `gone` s after it, slowing over `slows` s */
    step: 0.12,
    gone: 1.35,
    slows: 0.7,
  },
} as const;

export const ASSIST = {
  /** 0..1 default aim assist strength */
  aim: 0.55,
  /**
   * The aim assist of an athlete nobody plays, whatever the player's settings say. It reaches the
   * three touches an AI player makes through the contact system, as a little more reach: a swing
   * (a spike or a serve) meets a ball `ai * reachBonus` further from the hand (6.6 cm), a pass or
   * a dig one 7.5 cm further from the arms, and a block's hands are 3.6 cm wider to each side
   * (`ContactSystem.reach`, `tryPass`, `tryBlock`). It does not reach an AI setter's set, which is
   * not played through the contact system, and it gives no mid-air nudge: that is for a player's
   * athlete only (`Simulation.step`). The one exception is a player's athlete that a drill hands to
   * a brain (`autoUser`): it keeps its seat, so its nudge is at this strength.
   * A number of the play, not a setting. Tuned by play, first seen in 9dee160 (2026-11-02), with
   * no reason recorded.
   */
  ai: 0.3,
  /** max horizontal mid-air nudge (m/s) at assist 1 */
  airMagnet: 1.2,
  /** reach bonus (m) at assist 1 */
  reachBonus: 0.22,
  /** slow-mo assist (settings toggle): timescale while lining up a contact, and how early it kicks in */
  slowmoScale: 0.55,
  slowmoWindow: 0.35,
  /** how fast the play eases into and out of every assist slow-mo (1/s): the speed never jumps. Tuned by play */
  slowmoEase: 12,
  /**
   * set slow-mo (settings toggle, on by default), the same on every level so the bar always looks
   * the same: from `setSlowmoWindow` s before the ball reaches your hands the game runs at
   * `setSlowmoCatch`; while the ball loads in your hands, at `setSlowmoLoad` (the bar fills in
   * TIMING.setLoad / setSlowmoLoad = 0.6 s on screen)
   */
  setSlowmoWindow: 0.35,
  setSlowmoCatch: 0.5,
  setSlowmoLoad: 0.25,
  /**
   * Set by feel (Settings: Set ring and bar off): with no timing cue on screen or in your ears,
   * the green, the good band and the clean catch are this much wider, so playing without the
   * cues pays (the user's call, 2026-11-18)
   */
  setByFeel: 1.2,
  /**
   * the play wheel is open (Setter Drill, before the pass): the game runs at this speed while you
   * choose. The Mini Rally never slows for it (its serve waits instead; in a rally only your set's
   * own slow-mo slows the game: the user's call, 2026-11-19)
   */
  playWheelSlow: 0.2,
  /**
   * The set's footwork (aim assist, `src/game/setAssist.ts`): while the ball is yours to set and
   * your feet are within `radius` m (at assist 1) of the spot, your body takes the last steps
   * onto it: at full shuffle pace from `slow` m out, easing to a stop within `stop` m. While you
   * push the stick (past `deadzone`) the pull is only `pull` of that, so you can walk off it.
   */
  setStep: { radius: 1.2, slow: 0.5, stop: 0.03, pull: 0.5, deadzone: 0.1 },
  /**
   * The approach assist (Settings: Approach assist, `src/game/approachAssist.ts`): your body
   * follows the perfect run to a set to you, blended with your stick by the setting. Off the
   * plan by `d` m, it is pulled back on at `gain` × d m/s on top of the run. The run is planned
   * again once you are more than `replanDist` m off it or have turned more than `replanYaw` rad
   * (the take-off spot moves with the hitting shoulder), at most once in `replanGap` s; a plan
   * that misses the ball by more than `miss` m is no plan (the run-up rings use it too, `RUN_RINGS.miss`;
   * it is 0.6 like `AI.approachMiss`, but that is when an AI hitter gives up and may be tuned apart), unless
   * the player is already on their run: then they run on as near the ball as they can get. A pull back onto the
   * run stronger than `pullSprint` (of full pace) is run at a sprint. To the run's start:
   * full pace from `arrive` m out, easing to a stop within `stop` m. `gain` measured (#117, Spike
   * Drill, a player who starts the run early, timed off the coach's toss, 10 seeds: at 0.3 it
   * holds back a start about 0.2 s early (outside 8/10 met), not one 0.3 s early (0/10); from 0.6
   * it holds back a start 0.4 s early (10/10); a gain of 3 held back clearly less; full strength
   * met every set at both).
   * Past the moment to jump, still on the floor, the run goes on the way it was going at full
   * pace until you jump or your feet are `netStop` m from where the net stops them (MatusGib,
   * 2026-12-11: at full strength you only jump; a jump a little late still meets the ball, so the
   * run must not stop short at the plant).
   * In the Mini Rally a hitter more than `transitionNear` m from their run's start is taken there
   * first, and only then run at the set (MatusGib, 2026-12-11: straight after a block the go was
   * planned from the net, a jump on the spot); about a stride and a half, so a hitter at their
   * start who has drifted a step is not sent back.
   * The strengths the help levels give it (`choices`, `HELP_LEVELS`): full for a player new to
   * games like this, then medium, light, and off for an expert (Claude's call, 2026-12-08, for
   * MatusGib to check on players).
   */
  approach: {
    gain: 10,
    replanDist: 0.5,
    replanYaw: 0.35,
    replanGap: 0.1,
    miss: 0.6,
    pullSprint: 0.5,
    arrive: 0.6,
    stop: 0.05,
    netStop: 0.05,
    transitionNear: 0.8,
    choices: { off: 0, light: 0.3, medium: 0.6, full: 1 },
  },
  /**
   * The player's dive (aim assist, `src/game/dive.ts`): the body turns at the ball, up to `turn` rad
   * to either side of the way the player sent it, and a dive up to `wait` s early is held back until
   * the hands get there with the ball (30 degrees and "a bit early": MatusGib, 2026-12-04). One that
   * already puts them within `near` m of it goes at once. All of it from the default aim assist up,
   * less below, none at 0. The ball itself is never helped.
   */
  dive: { turn: Math.PI / 6, wait: 0.25, near: 0.15 },
};

/**
 * The play designer (start screen, Plays). Two front-row hitters can't be given sets hit less
 * than `minGap` m apart along the net (a back quick for the middle and the opposite, a 2 and an
 * X): they would run into each other. The tandem and the X leave 0.75-0.9 m, at two tempos.
 * `nameMax`: the longest name that fits the wheel. `hutTop`: a set that peaks less than this many m
 * over the tape is a hut (medium tempo) on the route strip, higher a high ball; the hut peaks at
 * `hut` m, the high balls at 1.45-1.65 m (`LANES` in game/plays.ts).
 * `hut`: the hut's peak, m over the hitter's hand: the lower, quicker high ball to a pin, and the
 * outside's set off a semi-system pass past the 3 m line. A set from the floor that peaks at least
 * this high is a high ball to an AI setter's error off a tight pass (TeamAI.setErr).
 * `fastD`: the fast D's peak, m over the hitter's hand. It gives 0.9 s from the setter's hands to the
 * hitter's, where 8 fast ones timed off broadcast film took 0.75 to 1.1 s (`D_FAST` in game/plays.ts).
 */
export const PLAYBOOK = { minGap: 0.6, nameMax: 16, hutTop: 1.4, hut: 1.15, fastD: 0.6 } as const;
