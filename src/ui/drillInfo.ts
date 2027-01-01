import type { PositionId } from '../config';
import type { ModeId } from '../game/modes/mode';

/** one line of a key list: the key (or touch control) and what it does */
export interface KeyHint {
  k: string;
  a: string;
  /** only a hitter has it (the set calls): not shown to a setter or a libero */
  hitters?: true;
  /** only these positions have it (the setter's keys) */
  who?: readonly PositionId[];
}

/** the positions that call their own set (the ones SET_PLAYS has plays for) */
export const HITTERS: readonly PositionId[] = ['OH', 'MB', 'OPP'];

/** what the menu says about a mode before you start it, and again on pause */
export interface DrillInfo {
  /** the skill it trains, on the row's tag */
  tag: string;
  /** one line for the list */
  short: string;
  /** what happens, for the panel */
  about: string;
  /** what the score is made of ("Scored on" for drills, "Ends" for a game) */
  scored: string;
  /** only the keys this mode needs: the full list is under Learn */
  keys: KeyHint[];
  /** the same, for the touch controls */
  touch: KeyHint[];
}

const STICK_RUN: KeyHint = { k: 'Left thumb', a: 'Push the stick out to the ring to run the approach' };
const STICK_MOVE: KeyHint = { k: 'Left thumb', a: 'Move' };

/**
 * These say the same things as the in-game hints (each mode's hint()) and the README's
 * controls: keep them in step.
 */
export const DRILL_INFO: Record<ModeId, DrillInfo> = {
  spike: {
    tag: 'Attack',
    short: 'The setter sets you, rep after rep.',
    about:
      'A coach tosses to the setter and the setter sets your lane, front row or back row. A spot on the floor shows where your feet should be at contact.',
    scored: 'each kill, by its timing, its power in km/h and the target zone. An error scores 0.',
    keys: [
      { k: 'Shift + W', a: 'Approach' },
      { k: 'Space', a: 'Plant and jump. Hold to load.' },
      {
        k: 'Left mouse',
        a: 'Hold to wind up, release to swing. A tap is a tip, two quick taps a roll shot. With the right mouse too: a joust.',
      },
      { k: 'B  T', a: 'Opposing block: off, single, double; T: every set tight on the net, to tip or joust' },
      // (what only some positions have comes last, so the rest stay put as you change position)
      { k: '1 to 5  C', a: 'Call your route; C shows where each one runs and is hit', hitters: true },
      { k: 'G', a: 'Front row or back row', who: ['OH', 'OPP'] },
    ],
    touch: [
      STICK_RUN,
      { k: 'JUMP', a: 'Hold to load, release to take off' },
      { k: 'HIT', a: 'Hold to wind up, release to swing. A tap is a tip, two quick taps a roll shot.' },
      { k: 'HIT + BLOCK', a: 'Joust: push a ball that is on top of the net. Off the net it is a lift.' },
      { k: 'VS BLOCK', a: 'Top left: opposing block off, single, double' },
      { k: 'TIGHT', a: 'Top left: every set on top of the net, to tip or joust' },
      { k: 'HIGH  GO …', a: 'Top left: tap a route to call it (underlined = on); ROUTES shows them all', hitters: true },
      { k: 'ROW', a: 'Top left: front row or back row', who: ['OH', 'OPP'] },
    ],
  },
  block: {
    tag: 'Net',
    short: 'Read the set, move, time the jump.',
    about: 'Their setter sets one of three hitters. Every rep starts at the net in front of their middle, who runs a quick on every ball.',
    scored: 'stuffs, soft blocks and touches',
    keys: [
      { k: 'A  D', a: 'Shuffle along the net' },
      { k: 'Right mouse', a: 'Hands up. Hold it in the air to press over. Left mouse then: hit their tip down, one go a jump.' },
      { k: 'Space', a: 'Block jump' },
      { k: '1  2  3  4', a: 'While you block: hands left, right, a wide Y, hidden. The same key again: the plain block' },
    ],
    touch: [
      { k: 'Left thumb', a: 'Shuffle along the net' },
      { k: 'BLOCK', a: 'Hold: hands up and jump. Tap HIT then: hit their tip down, one go a jump.' },
      { k: 'Slide on BLOCK', a: 'Hands left, right, up for a wide Y, down to hide them. Back to the middle: the plain block' },
    ],
  },
  receive: {
    tag: 'First contact',
    short: 'Pass serves and dig attacks to the target.',
    about: 'Float serves and attacks come at you. Pass to the green setter target; your setter and hitter finish the good ones.',
    scored: 'every pass, rated 0 to 3',
    keys: [
      { k: 'W A S D', a: 'Get behind the ball' },
      { k: 'E', a: 'Pass or dig. Press early and hold. Twice quickly: dive.' },
      { k: 'Right mouse', a: 'Hands only, for a float at head height. Press early.' },
    ],
    touch: [
      { k: 'Left thumb', a: 'Get behind the ball' },
      { k: 'PASS', a: 'Hold. Press early. Tap twice: dive.' },
      { k: 'HANDS', a: 'BLOCK reads HANDS for a float at head height: hands only. Press early.' },
    ],
  },
  setter: {
    tag: 'Second contact',
    short: 'Run the offence and watch them finish.',
    about: 'Passes come in. Pick a hitter (no key: the outside) and set as the ball drops. Your hitters attack a live blocker.',
    scored: 'the set, and how your hitter finishes it',
    keys: [
      { k: 'W A S D', a: 'Get under the ball' },
      { k: '1 to 4', a: 'Pick a hitter. Again: their next set' },
      { k: 'C', a: 'Hold: the play wheel. Let go on a play. Plays (top bar) makes your own' },
      { k: 'G', a: 'Front row: the opposite hits the D, and 5 is your dump' },
      {
        k: 'Right mouse',
        a: 'Set: press as it reaches your hands, release in the green. Over the tape: one hand to the middle, it goes as you press',
      },
    ],
    touch: [
      { k: 'Left thumb', a: 'Get under the ball' },
      { k: 'OH  MB  OPP', a: 'Top left: tap a hitter. Again: their next set (underlined = on)' },
      { k: 'PLAY', a: 'Top left: hold, slide onto a play and let go; or tap, then a play' },
      { k: 'ROW  DUMP', a: 'Top left: front row, and your dump there' },
      { k: 'BLOCK', a: 'Hold: it sets when the ball drops onto you' },
    ],
  },
  serve: {
    tag: 'Serve',
    short: 'Three serves at three passers.',
    about:
      'Pick your serve: a standing float, a jump float or a jump serve, each harder to hit and harder to pass. You toss from behind the end line and serve at three passers, the two outsides and the libero: aim at the seams and the deep corners. The rep ends at their pass.',
    scored: 'the pass you force, 0 to 4: 0 a fault (net, out, foot fault, a toss not hit), 1 a perfect pass, 4 an ace',
    keys: [
      { k: '1  2  3', a: 'Standing float, jump float, jump serve' },
      { k: 'Q', a: 'Toss. Hold it longer for a higher toss. On a jump float or a jump serve you run in and jump under it by yourself.' },
      { k: 'Left mouse', a: 'Hold to wind up, release as the ball comes down' },
    ],
    touch: [
      { k: 'SERVE', a: 'Top left: standing float, jump float, jump serve' },
      { k: 'TOSS', a: 'Toss. Hold it longer for a higher toss. On a jump float or a jump serve you run in and jump under it by yourself.' },
      { k: 'HIT', a: 'Hold to wind up, release as the ball comes down' },
    ],
  },
  free: {
    tag: 'Open gym',
    short: 'A ball machine feeds you. Practise anything.',
    about: 'No score. The ball machine feeds a set, a free ball, a float serve or a hard attack.',
    scored: 'nothing. This one is for the feel.',
    keys: [
      { k: '1 to 4', a: 'Feed type' },
      { k: 'F', a: 'Feed a ball' },
      { k: 'T', a: 'Auto feed' },
      { k: 'Q', a: 'Toss a ball up for yourself' },
    ],
    touch: [
      STICK_MOVE,
      { k: 'Top left', a: 'Feed types, FEED a ball, AUTO feed' },
      { k: 'TOSS', a: 'Toss a ball up for yourself' },
      { k: 'HIT  PASS  BLOCK', a: 'As in the drills' },
    ],
  },
  rally: {
    tag: 'Six a side',
    short: 'Open rallies. Play as long as you like.',
    about:
      'Six against six, you in your position. The AI receives, sets (often to you), attacks, blocks and digs. "Your ball!" and a green landing marker tell you when it is yours.',
    scored: 'when you stop. The score runs with no set to win: for sets, play a Match.',
    keys: [
      { k: 'E', a: 'Pass or dig when it is your ball. Twice quickly: dive.' },
      { k: 'Shift + W  Left mouse', a: 'Approach when the set is yours, hold to wind up, release to swing' },
      { k: 'Space', a: 'Jump: to hit, or to block at the net' },
      {
        k: 'Right mouse',
        a: 'Block at the net (left mouse then: hit their tip down), set off it (press as it reaches your hands, release in the green), take a float with the hands',
      },
      { k: '1 to 5  C', a: 'Call your route; C shows your routes and the play your setter called', hitters: true },
      {
        k: '1 to 4  C  H',
        a: "You set: pick the hitter (again before the pass: their next set), the play wheel until our pass, help when you can't get to it",
        who: ['S'],
      },
      { k: 'X', a: 'At any time: rewind, and play on from the moment you pick. X again: back to now' },
    ],
    touch: [
      STICK_RUN,
      { k: 'PASS', a: 'Hold when it is your ball. Tap twice: dive.' },
      { k: 'JUMP  HIT', a: 'As in the Spike Drill' },
      { k: 'BLOCK', a: 'Hold: hands up and jump (tap HIT then: hit their tip down), or set. HANDS: take a float with the hands' },
      { k: 'HIGH  GO …', a: "Top left: call your route; ROUTES shows them and your setter's play", hitters: true },
      { k: 'OH  MB  OPP', a: 'Top left: tap the hitter you set. Again before the pass: their next set', who: ['S', 'L'] },
      { k: 'PLAY', a: 'Top left: hold, slide onto a play and let go; from the end of a point until our pass', who: ['S'] },
      { k: 'HELP', a: "Top left: a team-mate takes the second ball when you can't get to it", who: ['S', 'L'] },
      { k: 'REWIND', a: 'Top right: up to 10 seconds back, at any time; play on from the moment you pick' },
    ],
  },
  match: {
    tag: 'Sets to 25',
    short: 'A full match: sets, rotations, your serve.',
    about:
      'The Mini Rally by the rules: both teams rotate, so you serve when your turn comes and play front row and back row. A middle comes off for the libero, and the teams change ends after a set.',
    scored: 'a set at 25 with two clear (the deciding set at 15), over one set, best of three or best of five.',
    keys: [
      { k: '1 2 3  Q  Left mouse', a: 'Your serve, when it is your turn: pick it, hold Q to toss, swing. You have 8 seconds' },
      { k: 'E', a: 'Pass or dig when it is your ball' },
      { k: 'Shift + W  Left mouse', a: 'Approach and swing. In the back row, take off behind the 3 m line' },
      { k: 'Space  Right mouse', a: 'Jump; block at the net (front row only), set off it' },
      {
        k: '1 to 5  C',
        a: 'Call your route: the pipe or the D in the back row; with the setter at 1 on their serve, the pin you stand at',
        hitters: true,
      },
      {
        k: '1 to 5  C  H',
        a: 'You set: pick the hitter, the play wheel, help. In the front row 5 is your dump and the opposite hits the D; at 1 on their serve the opposite is on 1',
        who: ['S'],
      },
      {
        k: 'X',
        a: 'At any time: rewind, and play on from the moment you pick; a point taken back takes its score with it. X again: back to now',
      },
    ],
    touch: [
      STICK_RUN,
      { k: 'TOSS  1 2 3', a: 'Your serve, when it is your turn: pick it, hold TOSS, then HIT' },
      { k: 'PASS', a: 'Hold when it is your ball' },
      { k: 'JUMP  HIT', a: 'As in the Spike Drill. In the back row, take off behind the 3 m line' },
      { k: 'BLOCK', a: 'Hold: hands up and jump (front row only), or set' },
      {
        k: 'HIGH  GO …',
        a: 'Top left: call your route (the pipe or the D in the back row; the pin you stand at with the setter at 1 on their serve)',
        hitters: true,
      },
      { k: 'OH  MB  OPP', a: 'Top left: tap the hitter you set. In the front row DUMP is yours', who: ['S', 'L'] },
      { k: 'HELP', a: "Top left: a team-mate takes the second ball when you can't get to it", who: ['S', 'L'] },
      { k: 'REWIND', a: 'Top right: up to 10 seconds back, at any time; play on from the moment you pick' },
      { k: 'Map', a: 'Top left, between rallies: if you are in rotation. Tap it for the places, 1 to 6' },
    ],
  },
};

/** Train: one skill at a time, in the order of a rally's hardest part first */
export const TRAIN_MODES: readonly ModeId[] = ['spike', 'block', 'receive', 'setter', 'serve', 'free'];
/** Play: the games */
export const PLAY_MODES: readonly ModeId[] = ['rally', 'match'];

/** the lengths of a match, in the order of `BEST_OF` (one set, best of three, best of five) */
export const MATCH_LENGTHS: readonly string[] = ['One set', 'Best of 3', 'Best of 5'];

/**
 * your setter's calls in a rally (the bubble over their head), in the bubble's colour: `in` blue,
 * `semi` gold, `out` orange
 */
export const SETTER_CALLS: readonly { word: string; kind: 'in' | 'semi' | 'out'; means: string }[] = [
  { word: 'GO!', kind: 'in', means: "Or 1!, FAST!... (your call's name). In system: start your approach." },
  {
    word: 'GO!',
    kind: 'semi',
    means: 'Or HUT!, SHOOT!, BIC!... Semi-system: the set the pass lets you run. Start your approach for that one.',
  },
  { word: 'HIGH!', kind: 'out', means: 'Out of system. Wait for the high ball.' },
  { word: 'HELP!', kind: 'out', means: "The setter can't get there. No set this time." },
];

export interface KeyGroup {
  title: string;
  rows: KeyHint[];
}

/** every control, under Learn */
export const ALL_CONTROLS: { kb: KeyGroup[]; touch: KeyGroup[] } = {
  kb: [
    {
      title: 'Move',
      rows: [
        { k: 'W A S D', a: 'Move. Forward is fastest, backpedal slowest.' },
        { k: 'Shift', a: 'Approach / sprint (Auto sprint on: walk)' },
        { k: 'Mouse', a: 'Look. You aim where you look.' },
      ],
    },
    {
      title: 'Attack and serve',
      rows: [
        { k: 'Space', a: 'Plant and jump. Hold to load.' },
        { k: 'Left mouse', a: 'Hold to wind up, release to spike. Longer is harder; a tap is a tip, two quick taps a roll shot.' },
        { k: 'Left + right mouse', a: 'Joust: push a ball that is on top of the net. Off the net it is a lift.' },
        {
          k: 'Q',
          a: 'Serve toss: hold longer for a higher toss. A jump float or a jump serve runs in and jumps by itself: hold and release Left mouse to hit.',
        },
      ],
    },
    {
      title: 'Defend and set',
      rows: [
        { k: 'E', a: 'Pass / dig. Twice quickly: dive.' },
        {
          k: 'Right mouse',
          a: 'Block at the net (left mouse then: hit their tip down), set off it (press as it reaches your hands, release in the green), take a float with the hands',
        },
        { k: '1  2  3  4', a: 'While you block: hands left, right, a wide Y, hidden. The same key again: the plain block' },
      ],
    },
    {
      title: 'Game',
      rows: [
        { k: 'V', a: 'First / third person' },
        { k: 'M', a: 'Match, between rallies: the rotation map goes between where everyone stands and their places, 1 to 6' },
        {
          k: 'R',
          a: 'Replay your last attempt, misses included. Hold: the whole point (Mini Rally, Match). In a replay: change the view (S: slow-mo off and on)',
        },
        { k: 'N', a: 'Reset the rep' },
        { k: 'X', a: 'Mini Rally and Match: rewind up to 10 seconds and play on from the moment you pick. X again: back to now' },
        { k: 'Esc', a: 'Pause' },
        { k: 'F3', a: 'Debug overlay' },
      ],
    },
    {
      title: 'In a drill',
      rows: [
        { k: '1 to 5', a: 'Call your route (Spike Drill, Mini Rally, Match; hitters)' },
        { k: 'C', a: 'Your routes: where each one runs and is hit (Spike Drill, Mini Rally, Match; hitters)' },
        { k: '1 to 4', a: 'Pick a hitter when you set; again: their next set (Setter Drill, Mini Rally, Match)' },
        {
          k: 'C',
          a: 'The play wheel when you set: hold, move to a play, let go (Setter Drill, Mini Rally, Match). Plays in the top bar makes your own',
        },
        { k: 'G   5', a: 'Front row, and your dump there (Setter Drill; in a Match the rotation puts you there)' },
        { k: 'H', a: "Help: you can't get to the second ball (Mini Rally, Match; called for you on one you can't reach)" },
        { k: '1  2  3', a: 'Standing float, jump float, jump serve (Serve Drill; your serve in a Match)' },
        { k: 'G', a: 'Front row or back row (Spike Drill; an outside or an opposite)' },
        { k: 'B   T', a: 'Opposing block: off, single, double; every set tight on the net (Spike Drill)' },
        { k: '1 to 4', a: 'Feed type (Free Play)' },
        { k: 'F   T', a: 'Feed a ball, auto feed (Free Play)' },
      ],
    },
  ],
  touch: [
    {
      title: 'Move',
      rows: [
        { k: 'Left thumb', a: 'Joystick. Push it out to the ring to run the approach.' },
        { k: 'Right thumb', a: 'Drag anywhere to aim' },
      ],
    },
    {
      title: 'Attack and serve',
      rows: [
        { k: 'JUMP', a: 'Hold to load, release to take off' },
        {
          k: 'HIT',
          a: 'Hold to wind up (longer is harder), release to swing. A tap is a tip, two quick taps a roll shot. In the air the whole right half is HIT.',
        },
        { k: 'HIT + BLOCK', a: 'Joust: push a ball that is on top of the net. Off the net it is a lift.' },
      ],
    },
    {
      title: 'Defend and set',
      rows: [
        { k: 'PASS', a: 'Hold. Tap twice: dive.' },
        {
          k: 'BLOCK',
          a: 'Hold: hands up and jump; tap HIT then to hit their tip down. It sets when the ball drops onto you, and reads HANDS for a float to take with the hands.',
        },
        { k: 'Slide on BLOCK', a: 'Hands left, right, up for a wide Y, down to hide them. Back to the middle: the plain block' },
      ],
    },
    {
      title: 'Game',
      rows: [
        { k: 'Top right', a: 'Pause, the score (● by the side that serves), reset the rep, REPLAY (camera: pause menu, View)' },
        {
          k: 'REPLAY',
          a: 'Your last attempt. Hold: the whole point (Mini Rally, Match). In a replay it reads CAM: change the view; tap the court to skip',
        },
        { k: 'REWIND', a: 'Up to 10 seconds back, and play on from the moment you pick (Mini Rally, Match)' },
        { k: 'TOSS', a: 'Serve toss: hold longer for a higher toss (Serve Drill, Free Play; your serve in a Match)' },
      ],
    },
    {
      title: 'In a drill',
      rows: [
        {
          k: 'HIGH  GO …',
          a: 'Top left: tap a route to call it; ROUTES: drag to scroll, tap a route (Spike Drill, Mini Rally, Match; hitters)',
        },
        {
          k: 'OH  MB  OPP',
          a: 'Top left: tap a hitter when you set, again for their next set; underlined = on (Setter Drill, Mini Rally, Match)',
        },
        { k: 'PLAY', a: 'Top left: hold, slide onto a play and let go; or tap, then a play (Setter Drill, Mini Rally, Match)' },
        { k: 'ROW  DUMP', a: 'Top left: front row, and your dump there (Setter Drill); front row or back row (Spike Drill)' },
        { k: 'HELP', a: "Top left: you can't get to the second ball (Mini Rally, Match)" },
        { k: 'SERVE', a: 'Top left: standing float, jump float, jump serve (Serve Drill)' },
        { k: 'VS BLOCK  TIGHT', a: 'Top left: opposing block; every set tight on the net (Spike Drill)' },
        { k: 'FEED  AUTO', a: 'Top left: feed types, feed a ball, auto feed (Free Play)' },
      ],
    },
  ],
};

/** a mode's keys as `pos` has them (set calls are a hitter's: a setter or a libero has none) */
export function drillKeyRows(mode: ModeId, pos: PositionId): { keys: KeyHint[]; touch: KeyHint[] } {
  const mine = (rows: readonly KeyHint[]) => rows.filter((k) => (!k.hitters || HITTERS.includes(pos)) && (!k.who || k.who.includes(pos)));
  return { keys: mine(DRILL_INFO[mode].keys), touch: mine(DRILL_INFO[mode].touch) };
}
