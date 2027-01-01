import { describe, expect, it } from 'vitest';
import { AI, CONTACT, PLAYER, type PositionId } from '../src/config';
import type { TeamAI } from '../src/ai/team';
import { idleIntent, type Intent } from '../src/game/intent';
import type { ModeId } from '../src/game/modes/mode';
import { solveApex } from '../src/physics/solve';
import { headlessGame } from './headlessGame';
import { brokenInvariants } from './invariants';

// Every drill, with nobody watching: a real simulation and a real drill in Node, with no renderer,
// no DOM, no HUD and no camera (docs/adr/0010). The player stands still, so this is the drill's own
// half of the play: it sets up its cast, feeds its balls, hears its touches and keeps its score.

const DRILLS: [ModeId, PositionId][] = [
  ['free', 'OH'],
  ['spike', 'OH'],
  ['spike', 'MB'],
  ['block', 'MB'],
  ['receive', 'L'],
  ['setter', 'S'],
  ['serve', 'OH'],
  ['rally', 'OH'],
  ['rally', 'S'],
  ['rally', 'L'],
  ['match', 'OH'],
  ['match', 'S'],
  ['match', 'L'],
];

/** play a drill for `seconds` and return what happened, checking the invariants at every step */
function play(id: ModeId, pos: PositionId, seconds: number, seed = 2024) {
  const game = headlessGame(id, pos, seed);
  const path: number[] = [];
  let launches = 0;
  let wasActive = false;
  for (let f = 0; f < seconds * 60; f++) {
    const before = game.sim.simTime;
    game.frame();
    const broken = brokenInvariants(game.sim, before, 2 / 120);
    if (broken.length) throw new Error(`${id}/${pos} frame ${f}: ${broken.join('; ')}`);
    const active = game.sim.ball.active;
    if (active && !wasActive) launches++;
    wasActive = active;
    const p = game.sim.ball.state.p;
    path.push(p.x, p.y, p.z);
    for (const a of game.sim.athletes) path.push(a.pos.x, a.pos.z);
  }
  return { game, path, launches };
}

describe('every drill plays with nobody watching', () => {
  for (const [id, pos] of DRILLS) {
    it(`${id} as ${pos}: sets up its cast, names itself, and keeps a ball coming`, () => {
      const { game, launches } = play(id, pos, 40);
      expect(game.said.some((line) => line.startsWith('title '))).toBe(true);
      expect(game.sim.athletes).toContain(game.seat.athlete);
      // a drill that feeds the player keeps feeding; one that waits on the player's serve has nothing to send
      if (id !== 'serve') expect(launches).toBeGreaterThan(0);
    });
  }

  it('gives the same play from the same seed, and another from another', () => {
    for (const [id, pos] of [
      ['rally', 'OH'],
      ['spike', 'OH'],
      ['receive', 'L'],
    ] as [ModeId, PositionId][]) {
      const first = play(id, pos, 30, 7);
      const again = play(id, pos, 30, 7);
      expect(again.path, `${id}/${pos}`).toEqual(first.path);
      expect(again.game.touches).toEqual(first.game.touches);
      const other = play(id, pos, 30, 8);
      expect(other.path, `${id}/${pos} with another seed`).not.toEqual(first.path);
    }
    // nine 30 s plays: 3 to 3.6 s in CI, and past Vitest's 5 s on a slow runner
  }, 30_000);

  it('plays whole rallies between two teams of brains in the Mini Rally', () => {
    const { game } = play('rally', 'OH', 60);
    // they serve, the home side passes and sets (the player, who stands still, lets it drop), and the judge calls each point
    expect(game.touches.length).toBeGreaterThan(5);
    expect(game.touches.some((t) => t.includes('serve'))).toBe(true);
    expect(game.touches.some((t) => t.includes('pass'))).toBe(true);
    expect(game.touches.some((t) => t.includes('set'))).toBe(true);
    expect(game.touches.some((t) => t.includes('A '))).toBe(true);
    expect(game.touches.some((t) => t.includes('H '))).toBe(true);
    expect(game.outcomes.length).toBeGreaterThan(0);
  });
});

describe('Mini Rally: their jump serve', () => {
  // a passer reads a jump serve off the server's toss and steps back. The call says so at the top
  // of the screen (clear of the toss, which flies up the middle) and is gone by the time the server
  // leaves the floor: from then on the passer's eyes are on the ball (player report, 2026-11-22)
  it('the passers hear it on the toss, and the call is gone once the server leaves the floor', () => {
    const game = headlessGame('rally', 'OH');
    let up = -1;
    let down = -1;
    let struck = -1;
    for (let f = 0; f < 120 * 60 && struck < 0; f++) {
      const said = game.said.length;
      const touched = game.touches.length;
      game.frame();
      for (const line of game.said.slice(said)) {
        if (line === 'topCall Jump serve · step back' && up < 0) up = game.sim.simTime;
        if (line === 'topCall off' && up >= 0 && down < 0) down = game.sim.simTime;
      }
      if (up >= 0 && game.touches.slice(touched).some((t) => /A serve /.test(t))) struck = game.sim.simTime;
    }
    expect(up).toBeGreaterThan(0);
    expect(struck).toBeGreaterThan(up);
    expect(down).toBeGreaterThan(up);
    expect(down).toBeLessThan(struck);
    // the call is never the drill's message line, which sits over the court
    expect(game.said.some((line) => line.startsWith('message Jump serve'))).toBe(false);
  });
});

describe('Spike Drill: back to the start of the approach', () => {
  // between reps a hitter walks back to where their approach starts, and the setter waits for
  // them: nobody is picked up and put there, and no ball is set to an empty lane
  it('a hitter who ended the rep off the lane is walked back, a frame at a time, and the next set waits for them', () => {
    const game = headlessGame('spike', 'OH');
    const me = game.seat.athlete;
    const lane = { x: me.pos.x, z: me.pos.z };
    const offLane = (): number => Math.hypot(me.pos.x - lane.x, me.pos.z - lane.z);
    // the player runs at the net for a second, then lets go of the stick
    const hands = game.seat.intent;
    hands.moveZ = -1;
    hands.steering = true;
    for (let f = 0; f < 60; f++) game.frame();
    hands.moveZ = 0;
    hands.steering = false;
    expect(offLane()).toBeGreaterThan(2);
    // the rep plays out (the ball drops), and the drill sends them back
    for (let f = 0; f < 20 * 60 && !game.host.userReturning; f++) game.frame();
    expect(game.host.userReturning).toBe(true);
    let longest = 0;
    let frames = 0;
    let setEarly = false;
    while (game.host.userReturning && frames < 10 * 60) {
      const before = offLane();
      game.frame();
      frames++;
      longest = Math.max(longest, before - offLane());
      setEarly ||= game.sim.ball.active;
    }
    // a jog, over many frames, and they are on the lane at the end of it
    expect(frames).toBeGreaterThan(30);
    expect(frames).toBeLessThan(PLAYER.walkBack.maxT * 60);
    expect(longest).toBeLessThan(0.2);
    expect(offLane()).toBeLessThan(PLAYER.walkBack.near);
    // the next set waited for them, and then it came
    expect(setEarly).toBe(false);
    for (let f = 0; f < 5 * 60 && !game.sim.ball.active; f++) game.frame();
    expect(game.sim.ball.active).toBe(true);
  });

  it("the setter plays the coach's toss, not a ball the hitter tosses up for themselves before it", () => {
    const game = headlessGame('spike', 'OH');
    const setter = game.sim.athletes.find((a) => a.role === 'S' && !a.isUser)!;
    const spot = { x: setter.pos.x, z: setter.pos.z };
    // before the coach's toss the hitter tosses a ball up where they stand (Q down, then up)
    const toss: Intent = { ...idleIntent(), pressed: ['toss'], held: ['toss'] };
    game.frame(toss);
    game.frame({ ...idleIntent(), released: ['toss'] });
    expect(game.sim.ball.active).toBe(true);
    expect(game.sim.ball.lastTouch?.athlete?.isUser).toBe(true);
    let wandered = 0;
    for (let f = 0; f < 5 * 60 && game.sim.ball.lastTouch?.athlete?.isUser; f++) {
      game.frame();
      wandered = Math.max(wandered, Math.hypot(setter.pos.x - spot.x, setter.pos.z - spot.z));
    }
    expect(wandered).toBeLessThan(0.5);
    // and the coach's toss that follows is set
    for (let f = 0; f < 10 * 60 && !game.touches.some((t) => / SH set /.test(t)); f++) game.frame();
    expect(game.touches.some((t) => / SH set /.test(t))).toBe(true);
  });
});

describe('Receive Drill: their hitter tips', () => {
  it('in front of you, where you can get to it: this is a drill for one, not a court to find the hole in', () => {
    const game = headlessGame('receive', 'L');
    const { oppHitterBrain } = game.mode as unknown as { oppHitterBrain: { softAim(...a: unknown[]): { x: number; z: number } } };
    for (const x of [-0.8, 0, 2.4]) {
      game.seat.place(x, 6, 0);
      for (let i = 0; i < 20; i++) {
        const to = oppHitterBrain.softAim(game.host, 'tip', { x: 4.05, y: 3, z: -0.6 }, game.sim.simTime);
        expect(to.z).toBeGreaterThan(1);
        expect(Math.hypot(to.x - x, to.z - 6), `${to.x}, ${to.z} from you at ${x}`).toBeLessThan(5);
      }
    }
  });

  it.each([
    ['OPP', 'tip'],
    ['MB', 'tip'],
    ['S', 'tip'],
    ['L', 'tip'],
    ['OH', 'spike'],
  ] as const)('they tip to whoever can run it down, and hit at the one who cannot: %s, a %s', (pos, shot) => {
    // (before: a libero's and a middle's were too far for a tip two times in three. An outside is across the court from it:
    // a tip near enough to them for the hitter was 5 m from the player, and 12 of 157 were got to)
    const game = headlessGame('receive', pos);
    const { oppHitterBrain } = game.mode as unknown as { oppHitterBrain: { tipChance: number } };
    oppHitterBrain.tipChance = 1;
    const theirs = () => game.touches.filter((t) => / OHA (spike|tip) /.test(t)).map((t) => t.split(' ')[2]);
    while (game.sim.simTime < 80 && theirs().length < 2) game.frame();
    expect(theirs()).toEqual([shot, shot]);
  });
});

describe('Spike Drill as the setter: tight sets', () => {
  it('T brings the pass you hit closer to the net, as it brings the sets', () => {
    const lands = (tight: boolean): number => {
      const game = headlessGame('spike', 'S');
      const drill = game.mode as unknown as { toggleTight(): void; tight: boolean };
      if (drill.tight !== tight) drill.toggleTight();
      for (let f = 0; f < 20 * 60 && game.sim.ball.lastTouch?.kind !== 'feed'; f++) game.frame();
      const { ball, simTime } = game.sim;
      const at = { x: 0, y: 0, z: 0 };
      const pred = ball.ensurePrediction(game.sim.env);
      pred.posAt(pred.descendThrough(2.9, simTime), at);
      return at.z;
    };
    expect(lands(true)).toBeLessThan(lands(false) - 0.2);
  });
});

describe('Setter Drill: the jump set', () => {
  // a setter meets a pass in system at the top of a small jump. Auto jump set (on for a new player)
  // takes the body up for it; with the setting off the setter sets from the floor unless they jump
  /** how many times the setter left the floor in 40 seconds of the drill, hands off */
  function hops(autoJumpSet: boolean): number {
    const game = headlessGame('setter', 'S');
    game.host.settings.autoJumpSet = autoJumpSet;
    const me = game.seat.athlete;
    let n = 0;
    let up = false;
    for (let f = 0; f < 40 * 60; f++) {
      game.frame();
      if (me.state === 'air' && !up) n++;
      up = me.state === 'air';
    }
    return n;
  }

  it('with Auto jump set on, the setter’s body leaves the floor for a pass in system. With it off it stays down', () => {
    expect(hops(true)).toBeGreaterThan(0);
    expect(hops(false)).toBe(0);
  });
});

describe('Mini Rally: back to your place for the next point', () => {
  // the Mini Rally gives its player less time to walk back than the drills do (the next serve is
  // waiting): a drill's own limit is the one that counts, not the game's
  it('a player too far away to be back in the drill’s own time is put on their spot when it is up', () => {
    const game = headlessGame('rally', 'L');
    const me = game.seat.athlete;
    // points are played out until the drill sends its libero back to their place. That needs a point
    // the libero ran for, and a run of the other team's aces sends nobody back: it is given three
    // minutes, not one (on this seed the first came at 30 s, and at 110 s once the middle went with the
    // setter off a semi-system pass, 2026-12-08: over twelve seeds the libero is sent back as often as before)
    for (let f = 0; f < 180 * 60 && !game.host.userReturning; f++) game.frame();
    expect(game.host.userReturning).toBe(true);
    // they are at the far end of the hall: no jog covers 20 m in the time there is
    me.place(12, 22, 0);
    let frames = 0;
    while (game.host.userReturning && frames < 10 * 60) {
      game.frame();
      frames++;
    }
    // put there after the Mini Rally's 1.5 s, a second before the game's own limit would
    expect(frames / 60).toBeGreaterThan(1.4);
    expect(frames / 60).toBeLessThan(1.6);
    expect(frames / 60).toBeLessThan(PLAYER.walkBack.maxT - 0.9);
    expect(Math.abs(me.pos.x)).toBeLessThan(4.5);
    expect(me.pos.z).toBeGreaterThan(0);
    expect(me.pos.z).toBeLessThan(9);
  });
});

describe('the headless game plays a frame as the game does', () => {
  /** how many times `me` leaves the floor while `frames` are played */
  function hops(game: ReturnType<typeof headlessGame>, frames: number, hands: (f: number) => Intent | void): number {
    const me = game.seat.athlete;
    let n = 0;
    let up = false;
    for (let f = 0; f < frames; f++) {
      game.frame(hands(f) ?? undefined);
      if (me.state === 'air' && !up) n++;
      up = me.state === 'air';
    }
    return n;
  }

  it('the player’s hands are played before the simulation steps: a frame that starts a run has moved them by its end', () => {
    const game = headlessGame('free', 'OH');
    const me = game.seat.athlete;
    const at = { x: me.pos.x, z: me.pos.z };
    game.frame({ ...idleIntent(), moveZ: -1, steering: true });
    expect(Math.hypot(me.pos.x - at.x, me.pos.z - at.z)).toBeGreaterThan(0);
  });

  it('a press is made once: hands given to a frame jump once, however long the game is played on with none', () => {
    const game = headlessGame('free', 'OH');
    const jumped = hops(game, 240, (f) => {
      if (f === 0) return { ...idleIntent(), pressed: ['jump'], held: ['jump'] };
      if (f < 6) return { ...idleIntent(), held: ['jump'] };
      if (f === 6) return { ...idleIntent(), released: ['jump'] };
    });
    expect(jumped).toBe(1);
  });

  it('a press is made once: one pushed onto what the seat holds is not pressed again on the next frame', () => {
    const game = headlessGame('free', 'OH');
    const hands = game.seat.intent;
    const jumped = hops(game, 240, (f) => {
      if (f === 0) hands.pressed.push('jump');
      if (f === 0) hands.held.push('jump');
      if (f === 6) hands.held.length = 0;
      if (f === 6) hands.released.push('jump');
    });
    expect(jumped).toBe(1);
  });

  it('hands given to a frame are the test’s to keep: the game holds a copy', () => {
    const game = headlessGame('free', 'OH');
    const hands = { ...idleIntent(), pressed: ['jump' as const], held: ['jump' as const] };
    game.frame(hands);
    expect(hands.pressed).toEqual(['jump']);
    expect(game.seat.intent).not.toBe(hands);
    // what is still held is held on, for a frame played with no hands
    expect(game.seat.intent.held).toEqual(['jump']);
    expect(game.seat.intent.pressed).toEqual([]);
  });
});

describe('Setter Drill: the defence between reps', () => {
  // the defence on the far side is a TeamAI: after a rep it pulls up, watches the ball down and
  // walks back to its spot (`AI.between`). Nobody keeps the last stride of the rep going through
  // the result and the next pass
  it('a defender running a ball down as the rep ends pulls up, and is on its spot, still, when the next ball is passed', () => {
    const game = headlessGame('setter', 'S');
    const g = game.host;
    const drill = game.mode as unknown as { phase: string; defence: TeamAI };
    for (let f = 0; f < 30 * 60 && drill.phase !== 'live'; f++) game.frame();
    expect(drill.phase).toBe('live');
    // a ball of ours goes over, deep into their left back corner: their back row runs it down
    const from = { x: 2, y: 2.6, z: 1 };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: -4, y: 0, z: -8.6 }, 3.4, { x: 0, y: 0, z: 0 }, v);
    g.ball.launch(from, v, { x: 0, y: 0, z: 0 }, 0, g.simTime);
    g.ball.lastTouch = { athlete: g.me, kind: 'tip', t: g.simTime, side: 1 };
    let fastest = 0;
    for (let f = 0; f < 10 * 60 && drill.phase === 'live'; f++) {
      game.frame();
      for (const a of drill.defence.players.values()) fastest = Math.max(fastest, Math.hypot(a.vel.x, a.vel.z));
    }
    expect(drill.phase).toBe('result');
    expect(fastest).toBeGreaterThan(2);
    // after the hold (a reaction time, the pull-up, its turn in the six) nobody is still running
    const hold = AI.reactionTime + AI.between.pause + AI.between.spread + 0.5;
    for (let f = 0; f < hold * 60; f++) game.frame();
    for (const a of drill.defence.players.values()) expect(Math.hypot(a.vel.x, a.vel.z), a.role).toBeLessThan(2);
    // the next ball: every defender stands on its spot as it is passed
    for (let f = 0; f < 20 * 60 && drill.phase !== 'live'; f++) game.frame();
    expect(drill.phase).toBe('live');
    for (const [slot, a] of drill.defence.players) {
      const p = drill.defence.formSpot('defense', slot);
      expect(Math.hypot(a.pos.x - p.x, a.pos.z - p.z), slot).toBeLessThan(1);
      expect(Math.hypot(a.vel.x, a.vel.z), slot).toBeLessThan(0.5);
    }
  });
});

describe('a swing that finds no ball is not a touch', () => {
  // the ball goes on as if nobody had swung, so the drill plays on too (player report, 2026-12-26:
  // a click on Hit while the ball was on its way to the setter, and nobody set it)
  /** Hit, pressed on frame `at` and let go six frames on */
  const click = (f: number, at: number): Intent => ({
    ...idleIntent(),
    pressed: f === at ? ['attack'] : [],
    held: f >= at && f < at + 6 ? ['attack'] : [],
    released: f === at + 6 ? ['attack'] : [],
  });
  type Game = ReturnType<typeof headlessGame>;
  /** play until `when` is true, hands off */
  const until = (game: Game, when: () => boolean, seconds = 30): void => {
    for (let f = 0; f < seconds * 60 && !when(); f++) game.frame();
    expect(when()).toBe(true);
  };
  const last = (game: Game) => game.sim.ball.lastTouch;
  const missed = (game: Game): boolean => game.touches.some((t) => t.endsWith('spike Miss'));
  const banners = (game: Game): string[] => game.said.filter((line) => line.startsWith('banner'));
  /** the same touch, as the contact system would send it */
  const swing = (game: Game, grade: 'Perfect' | 'Miss', kind: 'spike' | 'tip' = 'spike', a = game.seat.athlete) =>
    ({
      athlete: a,
      kind,
      grade,
      note: '',
      speed: grade === 'Miss' ? 0 : 8,
      point: a.pos.clone().setY(2.5),
      quality: 0,
      perfect: false,
    }) as never;

  it("Spike Drill: a click while the coach's toss is on its way, and the setter still sets it", () => {
    const game = headlessGame('spike', 'OH');
    until(game, () => game.sim.ball.active && last(game)?.kind === 'feed');
    for (let f = 0; f < 3 * 60 && last(game)?.kind === 'feed'; f++) game.frame(click(f, 5));
    expect(missed(game)).toBe(true);
    expect(last(game)?.kind).toBe('set');
  });

  it('Spike Drill: a click during the toss and none at the set is a set you left, not a whiff', () => {
    const game = headlessGame('spike', 'OH');
    until(game, () => game.sim.ball.active && last(game)?.kind === 'feed');
    for (let f = 0; f < 12 * 60 && !banners(game).length; f++) game.frame(click(f, 5));
    expect(banners(game)[0]).toContain('NO ATTACK');
  });

  it('Spike Drill: a swing at the set that finds no ball is a whiff', () => {
    const game = headlessGame('spike', 'OH');
    until(game, () => last(game)?.kind === 'set');
    for (let f = 0; f < 12 * 60 && !banners(game).length; f++) game.frame(click(f, 5));
    expect(banners(game)[0]).toContain('WHIFF');
  });

  it('Spike Drill: a click after your hit does not take the hit away', () => {
    const game = headlessGame('spike', 'OH');
    until(game, () => last(game)?.kind === 'set');
    const { ball, simTime } = game.sim;
    // your tip is over the net and on its way down into their court
    ball.launch({ x: -3, y: 2.6, z: -0.5 }, { x: 0, y: 2, z: -3 }, { x: 0, y: 0, z: 0 }, 0, simTime);
    ball.lastTouch = { athlete: game.seat.athlete, kind: 'tip', t: simTime, side: 1 };
    game.sim.judge.arm(ball);
    game.mode.onContact(swing(game, 'Perfect', 'tip'));
    for (let f = 0; f < 6 * 60 && !banners(game).length; f++) game.frame(click(f, 5));
    expect(missed(game)).toBe(true);
    expect(banners(game)[0]).toContain('KILL');
  });

  it('Spike lesson: it hears of your swing at the set, not of a click during the toss or after your hit', () => {
    const game = headlessGame('spike', 'OH');
    const heard: string[] = [];
    game.host.tutorial.noteContact = (grade: string) => void heard.push(grade);
    until(game, () => game.sim.ball.active && last(game)?.kind === 'feed');
    for (let f = 0; f < 3 * 60 && last(game)?.kind === 'feed'; f++) game.frame(click(f, 5));
    expect(missed(game)).toBe(true);
    expect(heard).toEqual([]);
    for (let f = 0; f < 30; f++) game.frame(click(f, 1));
    expect(heard).toEqual(['Miss']);
    game.mode.onContact(swing(game, 'Perfect'));
    for (let f = 0; f < 30; f++) game.frame(click(f, 1));
    expect(heard).toEqual(['Miss', 'Perfect']);
  });

  it('a ball you have just played is not yours to hit again, so a swing then is no miss; your own toss and a team-mate’s set are', () => {
    const game = headlessGame('free', 'OH');
    const me = game.seat.athlete;
    const { ball, simTime: t } = game.sim;
    // still up on your side
    ball.launch({ x: 0, y: 3, z: 3 }, { x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: 0 }, 0, t);
    ball.lastTouch = null;
    expect(ball.justPlayedBy(me, t)).toBe(false);
    for (const kind of ['tip', 'spike', 'pass', 'dig', 'set', 'block', 'serve'] as const) {
      ball.lastTouch = { athlete: me, kind, t, side: 1 };
      expect(ball.justPlayedBy(me, t + 0.2), kind).toBe(true);
      // the contact rules let you play it again by now (a pass to yourself): it is there to be hit
      expect(ball.justPlayedBy(me, t + CONTACT.ownBallGap), kind).toBe(false);
    }
    // over the net it is gone, however long it hangs
    ball.launch({ x: 0, y: 3, z: -3 }, { x: 0, y: 5, z: 0 }, { x: 0, y: 0, z: 0 }, 0, t);
    ball.lastTouch = { athlete: me, kind: 'tip', t, side: 1 };
    expect(ball.justPlayedBy(me, t + 2)).toBe(true);
    ball.lastTouch = { athlete: me, kind: 'feed', t, side: 1 };
    expect(ball.justPlayedBy(me, t)).toBe(false);
    ball.lastTouch = { athlete: null, kind: 'set', t, side: 1 };
    expect(ball.justPlayedBy(me, t)).toBe(false);
  });

  it('Free Play: a swing at your own pass is a miss once you may hit it, and a click right after the pass is not', () => {
    /** you pass the ball up to yourself and swing `after` that many seconds, the ball out of reach beside you */
    const streak = (after: number): number => {
      const game = headlessGame('free', 'OH');
      const drill = game.mode as unknown as { streak: number };
      const { sim, seat } = game;
      game.mode.onContact(swing(game, 'Perfect'));
      expect(drill.streak).toBe(1);
      seat.place(0, 4, 0);
      sim.ball.launch({ x: 1.8, y: 1.5, z: 4 }, { x: 0, y: 8, z: 0 }, { x: 0, y: 0, z: 0 }, 0, sim.simTime);
      sim.ball.lastTouch = { athlete: seat.athlete, kind: 'pass', t: sim.simTime, side: 1 };
      const at = Math.round(after * 60) - 6;
      for (let f = 0; f <= at + 20; f++) game.frame(click(f, at));
      expect(missed(game)).toBe(true);
      expect(sim.ball.state.rest).toBe(false);
      return drill.streak;
    };
    expect(streak(0.2)).toBe(1);
    expect(streak(1.3)).toBe(0);
  });

  it('Block Drill: your own swing at nothing is not their attack; their hitter’s miss is their go', () => {
    const game = headlessGame('block', 'MB');
    const drill = game.mode as unknown as { phase: string; attacked: boolean };
    until(game, () => drill.phase === 'live');
    const hitter = game.sim.athletes.find((a) => a.side === -1)!;
    const sim = game.sim as unknown as { touched(ev: unknown): void };
    sim.touched(swing(game, 'Miss'));
    expect(drill.attacked).toBe(false);
    sim.touched(swing(game, 'Miss', 'spike', hitter));
    expect(drill.attacked).toBe(true);
  });

  it('Block Drill: a joust is won or lost by who gets the point, and a lift is a point for the other side', () => {
    const rep = (end: (game: Game, sim: { touched(ev: unknown): void }, hitter: Game['seat']['athlete']) => void) => {
      const game = headlessGame('block', 'MB');
      const drill = game.mode as unknown as { phase: string; score: number; streak: number };
      until(game, () => drill.phase === 'live');
      end(
        game,
        game.sim as never,
        game.sim.athletes.find((a) => a.side === -1)!,
      );
      return { said: banners(game).at(-1)!, ...{ score: drill.score, streak: drill.streak } };
    };
    const joust = (kind: 'in' | 'out', winner: 1 | -1) =>
      rep((game, sim) => {
        sim.touched({ ...(swing(game, 'Perfect') as object), kind: 'block', shot: 'joust' });
        game.mode.onOutcome({ kind, side: kind === 'in' ? -winner : 1, x: 5, z: -winner, winner } as never);
      });
    // swept out past the antenna off their hands is won too
    for (const kind of ['in', 'out'] as const) {
      expect(joust(kind, 1).said, kind).toContain('JOUST WON');
      expect(joust(kind, 1).score, kind).toBeGreaterThan(0);
      expect(joust(kind, -1).said, kind).toContain('JOUST LOST');
      expect(joust(kind, -1), kind).toMatchObject({ score: 0, streak: 0 });
    }
    const lift = (mine: boolean) =>
      rep((game, sim, hitter) => {
        const by = mine ? game.seat.athlete : hitter;
        sim.touched({ ...(swing(game, 'Miss', 'tip', by) as object), fault: 'lift', shot: 'joust' });
      });
    expect(lift(false).said).toContain('THEIR LIFT');
    expect(lift(false).score).toBeGreaterThan(0);
    expect(lift(true).said).not.toContain('THEIR');
    expect(lift(true)).toMatchObject({ score: 0, streak: 0 });
  });

  it('Receive Drill: their hitter swings and misses, and the ring stays where you dig', () => {
    const game = headlessGame('receive', 'L');
    const { digRing } = game.mode as unknown as { digRing: { place(x: number, z: number): void } };
    let moved = 0;
    const place = digRing.place.bind(digRing);
    digRing.place = (x, z) => {
      moved++;
      place(x, z);
    };
    const hitter = game.sim.athletes.find((a) => a.side === -1)!;
    const sim = game.sim as unknown as { touched(ev: unknown): void };
    sim.touched(swing(game, 'Miss', 'spike', hitter));
    expect(moved).toBe(0);
    sim.touched(swing(game, 'Perfect', 'spike', hitter));
    expect(moved).toBe(1);
  });

  it('Setter Drill: your hitter swings and misses, so nobody dug it and it is no kill', () => {
    const game = headlessGame('setter', 'S');
    const drill = game.mode as unknown as { phase: string; attacked: boolean };
    until(game, () => drill.phase === 'live');
    const hitter = game.sim.athletes.find((a) => a.role === 'OH' && a.side === 1)!;
    // (the contact system's own way in: what it sends for a swing that met nothing)
    const sim = game.sim as unknown as { touched(ev: unknown): void };
    sim.touched(swing(game, 'Miss', 'spike', hitter));
    expect(drill.attacked).toBe(false);
    sim.touched(swing(game, 'Perfect', 'spike', hitter));
    expect(drill.attacked).toBe(true);
  });

  /** Free Play, a streak of one going and the machine's set in the air: click Hit `after` that many seconds, from `z` m off the net */
  const streakAfter = (after: number, z?: number): number => {
    const game = headlessGame('free', 'OH');
    const drill = game.mode as unknown as { streak: number };
    until(game, () => game.sim.ball.active);
    game.mode.onContact(swing(game, 'Perfect'));
    expect(drill.streak).toBe(1);
    until(game, () => !game.sim.ball.active || game.sim.ball.state.rest);
    until(game, () => game.sim.ball.active && !game.sim.ball.state.rest);
    if (z !== undefined) {
      // under the ball, beside where it comes down
      const pred = game.sim.ball.ensurePrediction(game.sim.env);
      const p = { x: 0, y: 0, z: 0 };
      pred.posAt(game.sim.simTime + after, p);
      game.seat.place(p.x + 0.8, p.z + z, 0);
    }
    const at = Math.round(after * 60) - 6;
    for (let f = 0; f <= at + 20; f++) game.frame(click(f, at));
    expect(missed(game)).toBe(true);
    return drill.streak;
  };

  it('Free Play: a click with the ball nowhere near keeps your streak, a swing beside it ends it', () => {
    expect(streakAfter(0.3)).toBe(1);
    expect(streakAfter(1.6, 0.5)).toBe(0);
  });

  it('Free Play: a set held too long is a touch: it ends the streak and scores nothing', () => {
    const game = headlessGame('free', 'OH');
    const drill = game.mode as unknown as { streak: number; score: number };
    game.mode.onContact(swing(game, 'Perfect'));
    const { score } = drill;
    const sim = game.sim as unknown as { touched(ev: unknown): void };
    sim.touched({ ...(swing(game, 'Miss') as object), kind: 'set', fault: 'lift' });
    expect(drill.streak).toBe(0);
    expect(drill.score).toBe(score);
  });

  it("Free Play: a click does not take the serve away while the machine's ball is in the air", () => {
    const game = headlessGame('free', 'OH');
    const drill = game.mode as unknown as { canServe(): boolean };
    until(game, () => game.sim.ball.active);
    expect(drill.canServe()).toBe(true);
    for (let f = 0; f < 20; f++) game.frame(click(f, 1));
    expect(missed(game)).toBe(true);
    expect(drill.canServe()).toBe(true);
  });
});
