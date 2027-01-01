import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, BALL, CONTACT, COURT, SIM, TIMING, type SetLevel } from '../src/config';
import { MiddleBlocker, type Guess } from '../src/ai/middle';
import { Scout } from '../src/ai/scout';
import { dumpOption } from '../src/game/callRuns';
import type { Touch } from '../src/game/ballEntity';
import type { ContactEvent, SetOption } from '../src/game/contact';
import { MatchTally } from '../src/game/matchStats';
import { SETTER_SPOT } from '../src/game/plays';
import { SetterCalls } from '../src/game/setterCalls';
import { solveApex } from '../src/physics/solve';
import { DT, scene } from './scene';

// The setter's dump (issue #186, "the setter's dump needs to be improved"). What a court has: a
// front-row setter goes up as for a jump set and, at the top, sends the second ball over with one
// hand (the far one from the net, behind the ball), from above the tape, flat or downward, to the
// open floor behind the block.
// From the floor, or under the tape, a ball cannot be sent down: it is pushed up and over with two
// hands, and it is slow.

const NET = COURT.netHeightMen;
const R = BALL.radius;

/**
 * A pass dropping onto the player's setter in the front row with the dump picked (key 5), in a real
 * simulation. The pass comes down `off` m off the net (default: the setter's spot) and they get
 * under it where the cues show; `jump`: Auto jump set is
 * on (default) and the body goes up for it; the right button goes down `press` s after the moment
 * the ball reaches the hand as the cues show it (default 0, a clean catch), is held, and is let go
 * `release` s after the top of the bar (default 0, the green line), as any set. Returns the touch, how the ball left, and when and
 * where it came down.
 */
function dumpRep(
  o: {
    off?: number;
    jump?: boolean;
    press?: number;
    /** when the button is let go, against the top of the bar (s, + late) */
    release?: number;
    deep?: boolean;
    seed?: number;
    level?: SetLevel;
    /** their middle is at the net across from the setter: its guess on the pass, or `scout`: as it has scouted the setter (`expects`) */
    middle?: Guess | 'scout';
    /** how often their team has seen this setter dump a tight ball (Scout.dump) */
    expects?: number;
    /** their team in base defence, all six (as the Setter Drill has them) */
    six?: boolean;
    /** every touch as the mode is told of it (`Mode.onContact`), with the ball's last touch then */
    told?: (ev: ContactEvent, lt: Touch | null) => void;
  } = {},
) {
  const calls = new SetterCalls();
  calls.frontRow = true;
  calls.press('DUMP');
  if (o.deep) calls.press('DUMP');
  const s = scene({
    seed: o.seed ?? 3,
    hooks: { setLevel: () => o.level ?? 'easy', contact: (ev) => o.told?.(ev, s.sim.ball.lastTouch) },
    drill: {
      setOptions: (a) => {
        const opts: SetOption[] = [{ target: { x: -4.05, y: 3.25, z: 0.9 }, apex: 4.9, hitter: null, label: 'OH High', key: 'OH' }];
        const dump = dumpOption(calls, a, NET);
        if (dump) opts.push(dump);
        return opts;
      },
      userSetsNext: () => true,
      setPick: () => 'DUMP',
      setPresses: () => 1,
      canServe: () => false,
    },
  });
  const { sim } = s;
  const cs = sim.contact;
  const ball = sim.ball;
  const off = o.off ?? SETTER_SPOT.z;
  // facing the outside (-x), as a setter stands: the right shoulder to the net
  const a = s.athlete(
    'S',
    1,
    { x: SETTER_SPOT.x, z: off, yaw: Math.PI / 2 },
    { user: (o.jump ?? true) ? { autoJumpSet: () => true } : true },
  );
  // their middle, at the net across from the setter, reading the pass
  const mid = o.middle ? s.athlete('MB', -1, { x: 0.3, z: -0.5 }) : null;
  const jumps: number[] = [];
  let brain: MiddleBlocker | null = null;
  if (mid) {
    brain = new MiddleBlocker(mid, 0.3, () => null);
    brain.theirSetter = () => ({ athlete: a, front: true });
    if (o.middle !== 'scout') brain.pinnedGuess = o.middle!;
    if (o.expects !== undefined) brain.scout.dump.set(a, o.expects);
    sim.setBrain(mid, brain);
    mid.onTakeoff = () => jumps.push(sim.simTime);
  }
  const six = o.six ? s.team(-1) : null;
  if (six) {
    // (a team with nobody across the net is told who their setter is, as the Setter Drill tells it)
    six.theirSetter = () => ({ athlete: a, front: true });
    if (o.expects !== undefined) six.scout.dump.set(a, o.expects);
    // (their middle reads, whatever it expects: these reps are about the floor behind it)
    const theirMiddle = six.brains.get(six.players.get('MB')!)!.blocker;
    if (theirMiddle instanceof MiddleBlocker) theirMiddle.pinnedGuess = 'read';
  }
  // the pass: from the back court, down through the hands at the forehead of a setter `off` m off the net
  const P = cs.handsPoint(a, new THREE.Vector3());
  const v = { x: 0, y: 0, z: 0 };
  solveApex({ x: -1, y: 0.85, z: 6.4 }, { x: P.x, y: P.y, z: P.z }, 4.4, { x: 0, y: 0, z: 0 }, v);
  s.send({ from: { x: -1, y: 0.85, z: 6.4 }, v }, { athlete: null, kind: 'pass', side: 1 });
  // they get to the spot the cues show, as a player does (the first step tells the body whether it
  // goes up for it: Auto jump set)
  s.step();
  for (let k = 0; k < 4; k++) {
    const spot = cs.setSpot(a, { x: 0, y: 0, z: 0 });
    if (spot) a.place(spot.x, spot.z, Math.PI / 2);
  }
  let catchT = -1;
  let pressed = false;
  let ev: ContactEvent | null = null;
  let touchT = -1;
  let left: { x: number; y: number; z: number } | null = null;
  let oneHand = false;
  let hand: string | undefined;
  let airborne = false;
  const fills: number[] = [];
  let crossY = -1;
  let downT = -1;
  let down: { x: number; z: number } | null = null;
  /** their six: how far each has gone from where they stood at the touch, step by step after it */
  const stood = new Map<unknown, { x: number; z: number }>();
  let second: unknown = null;
  let held: { x: number; z: number } | null = null;
  let stepT = Infinity;
  const moved: { dt: number; far: number }[] = [];
  for (let i = 0; i < SIM.hz * 6; i++) {
    const t = sim.simTime + DT;
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: Math.PI / 2 };
    if (!pressed) {
      // (the moment the cues show, re-read while the body goes up)
      const c = cs.setCatch(a);
      if (c) catchT = c.t;
      if (catchT > 0 && t >= catchT + (o.press ?? 0)) {
        cs.pressSet(a, catchT + (o.press ?? 0));
        pressed = true;
      }
    }
    const act = a.action;
    if (act && act.kind === 'set' && act.held && act.absorbing) {
      // (what the bar on the screen shows while the button is down)
      const bar = cs.setPreview(a)?.bar;
      if (bar) fills.push((sim.simTime - bar.start) / (bar.target - bar.start));
      const go = act.arriveT + TIMING.setLoad + (o.release ?? 0);
      if (t >= go) {
        act.held = false;
        act.releaseT = go;
      }
    }
    const zBefore = ball.pos.z;
    s.step();
    if (!ev && s.touches.length) {
      ev = s.touches[0].ev;
      touchT = s.touches[0].t;
      left = { x: ball.vel.x, y: ball.vel.y, z: ball.vel.z };
      oneHand = !!a.action?.oneHand;
      hand = a.action?.oneHand;
      airborne = !a.grounded;
      for (const p of six?.players.values() ?? []) stood.set(p, { x: p.pos.x, z: p.pos.z });
      second = six?.players.get('OPP') ?? null;
    } else if (ev && six) {
      let far = 0;
      for (const p of six.players.values()) {
        // (their middle is at work at the net before the touch: the pass is its to read. And the
        // second runner to a ball the one sent may not reach, here their off-blocker, still goes at
        // once, on every such ball and not only a dump: `TeamAI.step`, "the next closest runs with
        // them". Making it wait moved seeded matches onto other faults, and is left for a change of
        // its own: the pull request of issue #186 says what was tried)
        if (p === six.players.get('MB') || p === second) continue;
        const at = stood.get(p)!;
        far = Math.max(far, Math.hypot(p.pos.x - at.x, p.pos.z - at.z));
      }
      moved.push({ dt: sim.simTime - touchT, far });
      // the one sent for it: it pulls up where it is until it has seen the touch, then goes
      const sent = [...six.players.values()].find((p) => six.brains.get(p)?.job === 'receive');
      const dt = sim.simTime - touchT;
      if (sent && dt >= 0.1 && !held) held = { x: sent.pos.x, z: sent.pos.z };
      if (sent && held && stepT === Infinity && Math.hypot(sent.pos.x - held.x, sent.pos.z - held.z) > 0.1) stepT = dt;
    }
    if (ev && crossY < 0 && zBefore > 0 && ball.pos.z <= 0) crossY = ball.pos.y;
    if (ev && (ball.pos.y <= R + 0.03 || s.touches.length > 1 || s.outcomes.length)) {
      downT = sim.simTime;
      down = { x: ball.pos.x, z: ball.pos.z };
      break;
    }
  }
  if (!ev || !left || !down) throw new Error('the ball was never dumped, or never came down');
  return {
    ev,
    /** how it left the hand (m/s), and the angle above level (rad; below 0: downward) */
    left,
    rise: Math.atan2(left.y, Math.hypot(left.x, left.z)),
    oneHand,
    /** which one-hand touch it was drawn as */
    hand,
    airborne,
    /** how full the bar was on each step the button was held, 1 at the green line */
    fills,
    /** the ball's centre at the touch (m) */
    y: ev.point.y,
    crossY,
    /** from the touch to their floor (s), and where */
    flight: downT - touchT,
    down,
    target: cs.lastSet?.target ?? down,
    touchT,
    /** how long after the touch the one they sent for it was a step on its way (s) */
    stepT,
    /** every touch of the rep, in order */
    kinds: s.touches.map((t) => t.ev.kind),
    /** their middle's take-offs (sim time), and its guess on the pass */
    jumps,
    guess: brain?.guess,
    moved,
  };
}

describe("the setter's dump: one hand, above the tape, at the top of the jump (issue #186)", () => {
  it('taken at the top of the jump it is met with one hand, the whole ball above the tape, and leaves flat: over the tape and on their floor in under 0.9 s', () => {
    const r = dumpRep();
    expect(r.ev.kind).toBe('tip');
    expect(r.ev.grade).toBe('Perfect');
    expect(r.airborne).toBe(true);
    expect(r.oneHand).toBe(true);
    // (the far hand, behind the ball: not the net hand's push from under it)
    expect(r.hand).toBe('dump');
    // the whole ball is over the tape in the hand: only from there can it go flat or down
    expect(r.y - R).toBeGreaterThan(NET);
    // flat: within a few degrees of level (it is pushed up into before: 3.6 m/s up, a lob)
    expect(r.rise).toBeLessThan(0.2);
    expect(r.crossY).toBeGreaterThan(NET + R);
    // a ball dropped from a hand over the tape takes 0.72 s to fall; pushed flat it is down in little more
    expect(r.flight).toBeLessThan(0.9);
    expect(r.down.z).toBeLessThan(0);
    expect(Math.hypot(r.down.x - r.target.x, r.down.z - r.target.z)).toBeLessThan(0.35);
  });
  it('it loads in the hand for as long as you hold it, as any set does: the bar fills to the green line, and it goes when you let go (it left the hand as you pressed, and the bar never moved)', () => {
    const r = dumpRep();
    expect(r.hand).toBe('dump');
    // (every step it was held the bar was a step fuller, from empty to the line)
    expect(r.fills.length).toBeGreaterThan(TIMING.setLoad * SIM.hz * 0.8);
    expect(r.fills[0]).toBeLessThan(0.15);
    expect(Math.max(...r.fills)).toBeGreaterThan(0.85);
    for (let i = 1; i < r.fills.length; i++) expect(r.fills[i]).toBeGreaterThan(r.fills[i - 1]);
  });
  it('the release is what is graded: pressed early and held to the green line it is a clean dump all the same, and held past the good it is late', () => {
    const early = dumpRep({ press: -0.1 });
    expect(early.ev.grade).toBe('Perfect');
    expect(early.hand).toBe('dump');
    expect(early.down.z).toBeLessThan(0);
    const late = dumpRep({ release: 0.12, level: 'hard' });
    expect(late.ev.grade).toBe('Late');
  });
  it('held far too long the ball has come to rest in the hand: a lift, as any set held like that', () => {
    const r = dumpRep({ release: 0.5 });
    expect(r.ev.fault).toBe('lift');
  });
  it('from the floor the ball is under the tape and cannot be sent down: it stays the two-hand push, up and over, and slow', () => {
    const r = dumpRep({ jump: false });
    expect(r.ev.kind).toBe('tip');
    expect(r.airborne).toBe(false);
    expect(r.oneHand).toBe(false);
    expect(r.y - R).toBeLessThan(NET);
    expect(r.left.y).toBeGreaterThan(2);
    expect(r.crossY).toBeGreaterThan(NET + R);
    expect(r.flight).toBeGreaterThan(1);
    expect(r.down.z).toBeLessThan(0);
  });
  it('how tight the pass is decides how fast it is down: from over a metre off the net the same one-hand dump has to rise to clear the tape, and takes longer', () => {
    const tight = dumpRep({ off: 0.45 });
    const off = dumpRep({ off: 1.1 });
    expect(tight.oneHand).toBe(true);
    expect(off.oneHand).toBe(true);
    expect(tight.flight).toBeLessThan(0.8);
    expect(off.rise).toBeGreaterThan(tight.rise + 0.1);
    expect(off.flight).toBeGreaterThan(tight.flight + 0.06);
  });
  it('how clean the touch is decides it too: one only good (not green) comes off the hand looser, higher over the tape and later down', () => {
    const green = dumpRep();
    // (let go this early is good, not green)
    const good = dumpRep({ release: -0.05 });
    expect(green.ev.grade).toBe('Perfect');
    expect(good.ev.grade).toBe('Good');
    expect(good.oneHand).toBe(true);
    expect(good.crossY).toBeGreaterThan(green.crossY + 0.05);
    expect(good.flight).toBeGreaterThan(green.flight + 0.03);
  });
  it('let go far too early, the hand is not lifted over the tape for it: the net decides', () => {
    const r = dumpRep({ release: -0.14, level: 'hard' });
    expect(r.ev.grade).toBe('Early');
    expect(r.oneHand).toBe(true);
    // (this one comes down on our side of the net)
    expect(r.down.z).toBeGreaterThan(0);
  });
  it('once the ball has come down past the hand the moment does not move on: a press a little late is late, meets the ball lower and is slower down', () => {
    const green = dumpRep();
    const late = dumpRep({ press: 0.02 });
    expect(late.oneHand).toBe(true);
    expect(late.y).toBeLessThan(green.y - 0.05);
    expect(late.y - R).toBeGreaterThan(NET);
    expect(late.flight).toBeGreaterThan(green.flight + 0.02);
  });
  it('pressed so late that the ball has dropped under the tape, two hands find it at the forehead: the push again, up and over', () => {
    const r = dumpRep({ press: 0.045 });
    expect(r.ev.kind).toBe('tip');
    expect(r.oneHand).toBe(false);
    expect(r.y - R).toBeLessThan(NET);
    expect(r.left.y).toBeGreaterThan(2);
    expect(r.flight).toBeGreaterThan(1);
  });
  it('the deep one is pushed, not swung at: no faster off the hand than a push goes, so it is in the air longer than the short one', () => {
    const short = dumpRep();
    const deep = dumpRep({ deep: true });
    expect(deep.oneHand).toBe(true);
    expect(Math.hypot(deep.left.x, deep.left.y, deep.left.z)).toBeLessThanOrEqual(CONTACT.dump.speed + 0.05);
    expect(deep.flight).toBeGreaterThan(short.flight);
    expect(deep.down.z).toBeLessThan(-6.5);
  });

  it("a match's end screen counts it as a scorer does: one swing of your attack and no set, and its timing is a set's (it is pressed as one)", () => {
    // (the match's own count, told of the touch as the match tells it: `Match.noteTouch`)
    let tally: MatchTally | null = null;
    const r = dumpRep({
      told: (ev, lt) => {
        tally ??= new MatchTally(ev.athlete);
        const ctx = { first: false, rating: 0, serving: false };
        tally.graded(ev, ctx);
        tally.see(lt, ev, ctx);
      },
    });
    expect(r.hand).toBe('dump');
    const stats = tally!.stats;
    expect(stats.attack.swings).toBe(1);
    expect(stats.attack.fastest).toBeGreaterThan(5);
    expect(stats.set.sets).toBe(0);
    expect(stats.timing.set.Perfect).toBe(1);
    expect(Object.values(stats.timing.attack).reduce((n, c) => n + c, 0)).toBe(0);
  });
});

describe('their answer to the dump: a read, a reaction time, and a blocker who may go up with the setter (issue #186)', () => {
  it('the blocker in front of the setter can stop one it jumps with: up with the setter, its hands are over the tape when the dump crosses', () => {
    let blocked = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const r = dumpRep({ seed, middle: 'setter' });
      expect(r.oneHand, `seed ${seed}`).toBe(true);
      // (it left the floor before the dump was played: it went with the setter, it did not react to the ball)
      expect(r.jumps.length, `seed ${seed}`).toBe(1);
      expect(r.jumps[0], `seed ${seed}`).toBeLessThan(r.touchT);
      if (r.kinds[1] === 'block') blocked++;
    }
    expect(blocked).toBeGreaterThanOrEqual(6);
  });
  it('a middle with no reason to expect it stays down: by the time it could have seen the dump, the ball is past it', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const r = dumpRep({ seed, middle: 'read' });
      expect(r.kinds, `seed ${seed}`).not.toContain('block');
      expect(r.jumps.filter((t) => t < r.touchT + AI.middle.react).length, `seed ${seed}`).toBe(0);
    }
  });
  it('how often it goes with the setter is what their team has seen: never a setter who has not dumped, the more the more they have, never always', () => {
    const goes = (expects: number) => {
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) if (dumpRep({ seed, middle: 'scout', expects }).guess === 'setter') n++;
      return n / 40;
    };
    expect(goes(0)).toBe(0);
    const some = goes(0.3);
    expect(some).toBeGreaterThan(0.1);
    expect(some).toBeLessThan(0.55);
    const most = goes(1);
    expect(most).toBeGreaterThan(some);
    expect(most).toBeLessThan(AI.middle.withSetter.max + 0.2);
  });
  it('it is not worth a jump off a pass a metre and more off the net: the dump from there has to rise, and the back row has time', () => {
    for (let seed = 1; seed <= 8; seed++)
      expect(dumpRep({ seed, middle: 'scout', expects: 1, off: 1.3 }).guess, `seed ${seed}`).not.toBe('setter');
  });
  it('their team scouts the setter: a dump off a tight ball in the front row raises what they expect, a set from there lowers it, and anything else says nothing', () => {
    const s = scene();
    const setter = s.athlete('S', 1, { x: 1, z: 0.6 });
    const hitter = s.athlete('OH', 1, { x: -3, z: 1 });
    const scout = new Scout(AI);
    /** their second ball, played `off` m off the net, and what our scouting of the setter says after it */
    const touch = (kind: 'tip' | 'set', off = 0.5, front = true, athlete = setter) => {
      s.send({ from: { x: 1, y: 2.7, z: off }, v: { x: -2, y: 1, z: kind === 'tip' ? -4 : 0 } }, { athlete, kind, side: 1 });
      scout.watchSetter(s.sim, -1, { athlete: setter, front });
      // (looked at again on the next step: each touch counts once)
      scout.watchSetter(s.sim, -1, { athlete: setter, front });
      return scout.dumpOf(setter);
    };
    expect(scout.dumpOf(setter)).toBe(0);
    const one = touch('tip');
    expect(one).toBeCloseTo(AI.middle.withSetter.learn, 6);
    const two = touch('tip');
    expect(two).toBeGreaterThan(one);
    expect(touch('set')).toBeLessThan(two);
    const now = scout.dumpOf(setter);
    // a set from off the net, one from the back row, a hitter's tip: no chance to dump, nothing learnt
    expect(touch('set', 2.5)).toBe(now);
    expect(touch('set', 0.5, false)).toBe(now);
    expect(touch('tip', 0.5, true, hitter)).toBe(now);
  });
  it('a dump nobody expected is seen late: it looked like a set until it left the hand. A team that has seen the setter dump is on it as soon as on any attack', () => {
    const W = AI.middle.withSetter;
    let fresh = 0;
    let known = 0;
    const seeds = [1, 2, 3, 4, 5, 6];
    for (const seed of seeds) {
      fresh += dumpRep({ seed, six: true }).stepT;
      known += dumpRep({ seed, six: true, expects: W.max }).stepT;
    }
    // (the same dice either way: the surprise is the whole difference)
    expect(fresh / seeds.length - known / seeds.length).toBeGreaterThan(W.surprise - 0.03);
    expect(fresh / seeds.length - known / seeds.length).toBeLessThan(W.surprise + 0.03);
  });
  it('the one they send for it, and their back row, do not move before they could have seen it: placed for the hitters until the touch, then a reaction time', () => {
    const r = dumpRep({ six: true });
    expect(r.oneHand).toBe(true);
    // (the quickest of them sees it AI.defence.hitReact less three spreads after the touch)
    const blind = AI.defence.hitReact - 3 * AI.defence.hitReactSd;
    const before = r.moved.filter((m) => m.dt < blind);
    expect(before.length).toBeGreaterThan(5);
    // (still settling on their marks as the pass came in: a few centimetres, not a step towards the ball)
    for (const m of before) expect(m.far, `after ${m.dt.toFixed(3)} s`).toBeLessThan(0.05);
    // and then somebody goes for it
    expect(r.moved.some((m) => m.far > 0.5)).toBe(true);
  });
});
