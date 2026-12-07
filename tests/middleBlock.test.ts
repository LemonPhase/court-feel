import { describe, expect, it } from 'vitest';
import { AI, NET_STEPS, PLAYER, SET_LEVELS } from '../src/config';
import { Rng } from '../src/core/mathx';
import { Athlete } from '../src/game/athlete';
import { attackHeight, laneFor, outOfSystemLift, quickSpot, SETTER_PLAYS, SETTER_SPOT, SETTER_TARGET } from '../src/game/plays';
import { BallRead } from '../src/ai/read';
import { MiddleBlocker, type Guess } from '../src/ai/middle';
import { shoulderToShoulder } from '../src/ai/giveWay';
import { blockHands, type SetResult } from '../src/game/contact';
import { DT, scene } from './scene';

/** the other team: we (the home side, +z) block their attack */
const THEM = -1 as const;

type Set = 'outside' | 'opposite' | 'quick';

/** the player's jump set with the dump on, as the contact system leaves it for the block to read (a good set, not a green one) */
function heldSet(athlete: Athlete, t: number): SetResult {
  const L = SET_LEVELS.easy;
  return {
    athlete,
    t,
    grade: 'Good',
    green: false,
    quality: 0.7,
    err: L.green[0] * 1.5,
    window: L.green[0],
    good: L.green[0] * L.goodMul,
    pips: { feet: true, centre: true, catch: true },
    held: true,
  };
}

/**
 * Our middle against their pass and set, in a real simulation: the middle's brain, the ball, the
 * clock and the dice are the game's. Their middle is scripted: it stands near the net, or plants
 * and takes off with the setter's touch (a quick). Their passer and setter stand where the ball
 * leaves them, and their pin hitters are not on the court: the set is sent, never hit.
 */
function net(opts: { seed?: number; guess?: Guess | null; theirMiddleX?: number; quick?: boolean; wing?: boolean; held?: boolean } = {}) {
  const s = scene({
    seed: opts.seed ?? 1,
    drill: {
      // team-mates at the net meet shoulder to shoulder (as TeamAI does every step: there is no team on this court)
      step: () => {
        if (wing) shoulderToShoulder([me, wing]);
      },
    },
  });
  const { sim } = s;
  const ball = sim.ball;

  const me = s.athlete('MB', 1, { x: 0, z: 0.5 });
  const qx = quickSpot(SETTER_TARGET.x * THEM, THEM).x;
  const them = s.athlete('MB', THEM, { x: opts.theirMiddleX ?? qx, z: -1.8 });
  /** our pin blocker (opts.wing): stands at the net on the attack, shading the line, as the set goes up */
  const wing = opts.wing ? s.athlete('OPP', 1, { x: 3, z: 0.45 }) : null;
  const mb = new MiddleBlocker(
    me,
    0,
    () => them,
    () => (wing ? [wing] : []),
  );
  if (opts.guess) mb.pinnedGuess = opts.guess;
  sim.setBrain(me, mb);
  const passer = s.athlete('L', THEM, { x: -2.4, z: -6.0 });
  // (opts.held) their setter is the player
  const setter = s.athlete('S', THEM, { x: SETTER_SPOT.x * THEM, z: SETTER_SPOT.z * THEM }, { user: opts.held });

  /** our middle's take-offs, and the top of each jump */
  const jumps: { t: number; x: number; vx: number; arms: string | null; peakT: number }[] = [];
  me.onTakeoff = (a) => jumps.push({ t: sim.simTime, x: a.pos.x, vx: a.vel.x, arms: a.blockArms, peakT: -1 });
  /** their middle's quick: plant before the setter's touch, take off with it */
  let quickAt = -1;
  let theirTakeoff = -1;
  them.onTakeoff = () => (theirTakeoff = sim.simTime);

  /** one step of the play. Their middle's presses are made between steps, as a player's are: `t` is the time of the step they land in */
  const tick = () => {
    const t = sim.simTime + DT;
    if (quickAt > 0 && theirTakeoff < 0 && them.state === 'ground' && t >= quickAt - PLAYER.loadMax + 0.02) them.jumpPress();
    if (quickAt > 0 && them.state === 'load' && t >= quickAt) them.jumpRelease();
    s.step();
    const j = jumps[jumps.length - 1];
    if (j && j.peakT < 0 && me.state === 'air' && me.vel.y <= 0) j.peakT = sim.simTime;
  };

  /**
   * their first ball: from the back court to their setter (in system) or 2.6 m off the net (out);
   * `atX`, out of system: to there along the net (pulled towards a pin)
   */
  const pass = (inSystem: boolean, atX?: number) => {
    const from = { x: -2.4, y: 0.85, z: -6.0 };
    const to = inSystem
      ? { x: SETTER_TARGET.x * THEM, y: 2.5, z: SETTER_TARGET.z * THEM }
      : { x: atX ?? (SETTER_SPOT.x + 0.4) * THEM, y: 2.5, z: (SETTER_SPOT.z + 2.6) * THEM };
    // their setter is under it
    setter.place(to.x, to.z);
    s.send({ from, to, apex: 4.1 }, { athlete: passer, kind: 'pass', side: THEM });
    const hands = setter.height + 0.17 + 0.45;
    const tS = ball.ensurePrediction(sim.env).descendThrough(hands, sim.simTime);
    if (opts.quick) quickAt = tS;
    // to the setter's hands
    while (!(ball.vel.y < 0 && ball.pos.y < hands)) tick();
  };

  /** their set, and when their hitter meets it */
  const set = (to: Set, outOfSystem = false) => {
    const from = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
    const by = { athlete: setter, kind: 'set', side: THEM } as const;
    let tc: number;
    let attackX: number;
    if (to === 'quick') {
      // met at the top of their middle's jump, a moment after the set
      const flight = 0.3;
      s.send({ from, to: { x: them.pos.x, y: attackHeight(them), z: them.pos.z }, time: flight }, by);
      tc = sim.simTime + flight;
      attackX = them.pos.x;
    } else {
      const lane = laneFor(to === 'outside' ? 'OH' : 'OPP', THEM);
      // (the height their pin hitter would meet it at: that hitter is not on the court)
      const y = attackHeight(new Athlete(to === 'outside' ? 'OH' : 'OPP', THEM));
      s.send({ from, to: { x: lane.x, y, z: lane.z }, apex: y + lane.apexAbove + (outOfSystem ? outOfSystemLift(from, lane) : 0) }, by);
      tc = ball.ensurePrediction(sim.env).descendThrough(y, sim.simTime);
      attackX = lane.x;
      wing?.place(lane.x + Math.sign(lane.x) * AI.defence.shade, 0.45, 0);
    }
    // (opts.held) it was the user's jump set with the dump on
    if (opts.held) sim.contact.lastSetResult = heldSet(setter, sim.simTime);
    const tSet = sim.simTime;
    let movedT = NaN;
    // where the middle closes the block on a pin set: next to the pin blocker, hands to hands
    const closeX = attackX + Math.sign(attackX) * (AI.defence.shade - AI.middle.closeGap);
    let atContact = { x: 0, y: 0, air: false, reach: 0 };
    let closest = Infinity;
    let landedX = NaN;
    // (watched until a middle late on the hit has landed: a block jump planted out of a run brakes first, issue #208)
    while (sim.simTime < tc + 1.2) {
      tick();
      if (Number.isNaN(movedT) && me.speed > 0.5) movedT = sim.simTime;
      if (sim.simTime >= tc && sim.simTime < tc + DT) atContact = { x: me.pos.x, y: me.pos.y, air: me.state === 'air', reach: me.reachX };
      if (wing && me.state === 'air') closest = Math.min(closest, Math.abs(me.pos.x - wing.pos.x));
      if (me.state === 'land' && Number.isNaN(landedX)) landedX = me.pos.x;
    }
    return { tSet, tc, attackX, closeX, atContact, closest, landedX, movedT };
  };

  return { s, me, them, wing, mb, jumps, pass, set, tick, theirTakeoff: () => theirTakeoff };
}

describe("a player's read of a touch", () => {
  it('starts only after the reaction time, and only once per touch', () => {
    const r = new BallRead({ react: 0.2, reactSd: 0, err: 0.5 });
    const rng = new Rng(3);
    const touch = {};
    expect(r.look(touch, 1, rng)).toBe(true);
    expect(r.look(touch, 1.1, rng)).toBe(false);
    expect(r.seen(1.19)).toBe(false);
    expect(r.seen(1.2)).toBe(true);
  });

  it('is off at the touch and sharpens as the ball gets to the hitter, clear once the arc turns over', () => {
    const rng = new Rng(11);
    let sum = 0;
    for (let i = 0; i < 200; i++) {
      const r = new BallRead({ react: 0.2, reactSd: 0, err: 0.5 });
      r.look({}, 0, rng);
      // a high ball, met 1.2 s after the set: still rough a quarter of the way, nearly exact at the end
      const atTouch = Math.abs(r.x(4, 0, 1.2) - 4);
      sum += atTouch;
      expect(Math.abs(r.x(4, 0.3, 1.2) - 4)).toBeGreaterThan(atTouch * 0.5 - 1e-12);
      expect(Math.abs(r.x(4, 0.9, 1.2) - 4)).toBeLessThan(atTouch * 0.1 + 1e-12);
      expect(r.x(4, 1.2, 1.2)).toBe(4);
      // a quick, met 0.3 s after the set: by the time anyone reacts it is nearly there
      expect(Math.abs(r.x(-0.2, 0.25, 0.3) + 0.2)).toBeLessThan(atTouch * 0.2 + 1e-12);
    }
    // about 0.8 sd off on average (the mean of a normal's absolute value)
    expect(sum / 200).toBeGreaterThan(0.3);
    expect(sum / 200).toBeLessThan(0.5);
  });
});

describe('the middle blocker (Mini Rally)', () => {
  it('a jump set with the dump on holds it a beat: it leaves for the pin later than off a set from the floor, and no more than the hold', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const floor = net({ seed, guess: 'read' });
      floor.pass(true);
      const a = floor.set('outside');
      const jump = net({ seed, guess: 'read', held: true });
      jump.pass(true);
      const b = jump.set('outside');
      const later = b.movedT - b.tSet - (a.movedT - a.tSet);
      expect(later, `seed ${seed}`).toBeGreaterThan(AI.middle.dumpHold - 2 * DT);
      expect(later, `seed ${seed}`).toBeLessThan(AI.middle.dumpHold + 2 * DT);
    }
  });

  it('before the set it shades towards their middle but stays near the middle of the net (a spread block)', () => {
    const near = net({ guess: 'read', theirMiddleX: -0.2 });
    near.pass(true);
    expect(Math.abs(near.me.pos.x + 0.2)).toBeLessThan(0.15);
    // further out, it goes `follow` of the rest of the way (a spread block: both pins still in reach)
    const far = net({ guess: 'read', theirMiddleX: -1.2 });
    far.pass(true);
    const want = -(AI.middle.lineUpMax + AI.middle.follow * (1.2 - AI.middle.lineUpMax));
    expect(far.me.pos.x).toBeLessThan(want + 0.15);
    expect(far.me.pos.x).toBeGreaterThan(want - 0.15);
  });

  /** where their middle hits its `short` quick (Back 1, Shoot) off a set from their setter's target */
  const quickAt = (short: string) => quickSpot(SETTER_TARGET.x * THEM, THEM, SETTER_PLAYS.MB.find((p) => p.short === short)!.inFront).x;

  it('their middle going for a back 1 or a shoot: reading, it shades towards them, part of the way, not mirroring them', () => {
    for (const short of ['Back 1', 'Shoot']) {
      const x = quickAt(short);
      const t = net({ guess: 'read', theirMiddleX: x });
      t.pass(true);
      const share = t.me.pos.x / x;
      expect(share, short).toBeGreaterThan(0.35);
      expect(share, short).toBeLessThan(0.75);
    }
  });

  it('committed on their middle, it follows them to their back 1 or shoot and goes up in front of them', () => {
    for (const short of ['Back 1', 'Shoot']) {
      const x = quickAt(short);
      const t = net({ guess: 'quick', quick: true, theirMiddleX: x });
      t.pass(true);
      // (on to the set, a quick to them: the commit jump is made by then)
      t.set('quick');
      expect(t.jumps.length, short).toBeGreaterThanOrEqual(1);
      expect(Math.abs(t.jumps[0].x - x), short).toBeLessThan(0.3);
    }
  });

  // A middle runs a long way along the net as the sideways approach, at its attack approach's speed
  // (NET_STEPS.approach, issue #208): from the middle of the net it closes on the pin blocker on a
  // high ball, as an elite middle does.
  it('off a bad pass it closes the block next to the pin blocker on a high ball to either pin, in time', () => {
    for (const to of ['outside', 'opposite'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const { me, jumps, pass, set } = net({ seed });
        pass(false);
        const s = set(to, true);
        expect(jumps, `${to} seed ${seed}`).toHaveLength(1);
        // in time: up in the air with the hands high as the hitter meets it ...
        expect(s.atContact.air, `${to} seed ${seed}`).toBe(true);
        // ... within half a metre of the spot next to the pin blocker: a double block
        expect(Math.abs(s.atContact.x - s.closeX), `${to} seed ${seed}`).toBeLessThan(0.5);
        expect(s.atContact.y, `${to} seed ${seed}`).toBeGreaterThan(me.jumpH * 0.6);
      }
    }
  });

  // Where the ball is set from: a pass pulled towards a pin is set from there. A middle lines up
  // across from it (the owner, who plays, PR 212: "they should be close to where the ball is being set since
  // even if the ball is set to the other side it takes longer to reach so they have time to close
  // the block"): a set back across the net flies further and longer, and a set to the near pin is
  // short and quick, so the middle starts nearer that one.
  it('off a pass pulled towards a pin, before the set it moves towards where the ball is set from, not all the way, and not in the middle of the net', () => {
    for (const atX of [-2.6, -1.8, 1.8, 2.6]) {
      const { me, pass } = net({ seed: 1 });
      pass(false, atX);
      // (by the setter's touch it has had the pass's flight to get there)
      // towards it, not all the way: it stays inside the setter, nearer the middle of the net than they are
      const want = Math.sign(atX) * Math.min(AI.middle.setFrom.share * Math.abs(atX), AI.middle.setFrom.max);
      expect(Math.abs(me.pos.x - want), `pass at ${atX}`).toBeLessThan(0.3);
      expect(me.pos.x * Math.sign(atX), `pass at ${atX}`).toBeGreaterThan(0.5 * Math.abs(want));
      expect(me.pos.x * Math.sign(atX), `pass at ${atX}`).toBeLessThan(Math.abs(atX) - 0.5);
    }
  });

  it('lined up across from a setter pulled towards a pin, it still closes the block on a high ball to either pin, in time', () => {
    for (const atX of [-2.6, 2.6]) {
      for (const to of ['outside', 'opposite'] as const) {
        for (let seed = 1; seed <= 4; seed++) {
          const { me, jumps, pass, set } = net({ seed });
          pass(false, atX);
          const s = set(to, true);
          const tag = `pass at ${atX}, ${to}, seed ${seed}`;
          expect(jumps, tag).toHaveLength(1);
          expect(s.atContact.air, tag).toBe(true);
          expect(Math.abs(s.atContact.x - s.closeX), tag).toBeLessThan(0.5);
          expect(s.atContact.y, tag).toBeGreaterThan(me.jumpH * 0.6);
        }
      }
    }
  });

  it('off a bad pass the block has no seam: the middle closes hands to hands with the pin blocker', () => {
    for (const to of ['outside', 'opposite'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const { me, wing, pass, set } = net({ seed, wing: true });
        pass(false);
        const s = set(to, true);
        expect(s.atContact.air, `${to} seed ${seed}`).toBe(true);
        // a blocker's hands stop a ball centre within handHalf of them: the two cover one wall, or
        // leave a slit a few centimetres wide (a ball centre has to thread it exactly)
        expect(Math.abs(s.atContact.x - wing!.pos.x), `${to} seed ${seed}`).toBeLessThanOrEqual(2 * AI.defence.handHalf + 0.05);
        expect(me.jumpH).toBeGreaterThan(0);
      }
    }
  });

  // Late to the pin (the owner, who plays, PR 212: "on balls where the middle is going to be late to
  // the pin ie leave a gap they jump too late ... they should jump earlier since they are a lot
  // late, this also might help to close the gap since they perform a last ditch very strong jump
  // sideways to close the block"). Reading from the middle of the net, a high ball to a pin off a
  // good pass is the one it is a lot late on: it goes up on time all the same, and its jump carries
  // its run on sideways (NET_STEPS.arms.lunge), lower than a swing block.
  it('a lot late to the pin, it goes up on time and lunges: its run carries on into the jump, and the block closes', () => {
    let lunged = 0;
    for (const to of ['outside', 'opposite'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const { me, jumps, pass, set } = net({ seed, wing: true, guess: 'read' });
        pass(true);
        const s = set(to);
        const tag = `${to} seed ${seed}`;
        expect(jumps, tag).toHaveLength(1);
        if (jumps[0].arms !== 'lunge') continue;
        lunged++;
        // it leaves the floor faster along the net than any plant that brakes into a swing block
        expect(Math.abs(jumps[0].vx), tag).toBeGreaterThan(NET_STEPS.arms.swing.carry * me.stats.approachSpeed * 1.5);
        // up on time: in the air at the hit, its hands near the top of its (lower) jump ...
        expect(s.atContact.air, tag).toBe(true);
        expect(s.atContact.y, tag).toBeGreaterThan(me.jumpH * 0.8);
        // ... and the jump carried it to the pin blocker: the block closes
        expect(Math.abs(s.atContact.x - s.closeX), tag).toBeLessThan(0.2);
        expect(Math.abs(s.atContact.x - jumps[0].x), tag).toBeGreaterThan(0.5);
      }
    }
    expect(lunged).toBeGreaterThanOrEqual(8);
  });

  it('to a pin it runs into its jump, in system or out: it opens and runs, and never shuffles (a step-close and then another step)', () => {
    // (the owner, who plays, PR 212: "it seems like the middle is shuffling, shuffling is always
    // slower than the footwork for a swing block, it is missing the opening and running steps")
    for (const sys of [true, false]) {
      for (const to of ['outside', 'opposite'] as const) {
        for (let seed = 1; seed <= 3; seed++) {
          const { me, pass, set } = net({ seed, wing: true, guess: sys ? 'read' : undefined });
          const steps: string[] = [];
          let last: string | null = null;
          const step = me.step.bind(me);
          me.step = (dt, t) => {
            step(dt, t);
            const f = me.netFeet;
            if (me.state === 'ground' && f.last !== last && f.last) steps.push(f.last);
            last = f.last;
          };
          pass(sys);
          set(to, !sys);
          const tag = `${sys ? 'in system' : 'out of system'}, ${to}, seed ${seed}: ${steps.join(' ')}`;
          // (from its first step to the pin: a slide before the set, to its read, is its own)
          const run = steps.slice(steps.indexOf('open'));
          expect(steps.includes('open'), tag).toBe(true);
          expect(run.includes('cross'), tag).toBe(true);
          for (let i = 1; i < run.length; i++) expect(run[i - 1] === 'close' && run[i] !== 'settle', tag).toBe(false);
        }
      }
    }
  });

  it('on time, it never lunges: it plants and goes up where it is', () => {
    for (const atX of [undefined, -2.6, 2.6]) {
      for (const to of ['outside', 'opposite'] as const) {
        for (let seed = 1; seed <= 6; seed++) {
          const { jumps, pass, set } = net({ seed, wing: true });
          pass(false, atX);
          set(to, true);
          expect(jumps[0]?.arms, `pass at ${atX ?? 'the setter'}, ${to}, seed ${seed}`).not.toBe('lunge');
        }
      }
    }
  });

  it('on an in-system high ball the seam is rare and thin: closed or under 10 cm', () => {
    let closed = 0;
    for (const to of ['outside', 'opposite'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const { wing, pass, set } = net({ seed, wing: true, guess: 'read' });
        pass(true);
        const s = set(to);
        const seam = Math.abs(s.atContact.x - wing!.pos.x) - 2 * AI.defence.handHalf;
        expect(seam, `${to} seed ${seed}`).toBeLessThan(0.1);
        if (seam <= 0) closed++;
      }
    }
    expect(closed).toBeGreaterThanOrEqual(6);
  });

  it('goes up with its block: pressed with its legs crossed, it does not let go of the block while the lead foot comes round', () => {
    let waited = 0;
    for (const to of ['outside', 'opposite'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const { me, pass, set } = net({ seed, wing: true });
        let atTakeoff: string | null = null;
        let waitedHere = false;
        const was = me.onTakeoff;
        me.onTakeoff = (a) => {
          was?.(a);
          atTakeoff = a.action?.kind === 'block' && a.action.held ? 'held' : (a.action?.kind ?? 'none');
        };
        const step = me.step.bind(me);
        me.step = (dt, t) => {
          // (a middle told when it will jump never crosses over into its press: this one is not
          // told, so the case it is about comes up)
          me.cmd.plantIn = undefined;
          if (me.plantWait) waitedHere = true;
          step(dt, t);
        };
        pass(false);
        set(to, true);
        if (waitedHere) waited++;
        expect(atTakeoff, `${to} seed ${seed}`).toBe('held');
      }
    }
    // (the case it is about happened)
    expect(waited).toBeGreaterThan(0);
  });

  // A blocker brings its hands back from over the net and down as it comes down, and lands with them
  // coming down in front of it for balance: it does not stand on the floor with its arms overhead.
  it('brings its hands down on the way down: let go before its feet are back on the floor, after the top of the jump', () => {
    for (const to of ['outside', 'opposite'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const { me, jumps, pass, set } = net({ seed, wing: true });
        let letGoT = -1;
        const step = me.step.bind(me);
        let t0 = -1;
        me.step = (dt, t) => {
          step(dt, t);
          if (me.state === 'land' && t0 < 0) t0 = t;
          if (letGoT < 0 && me.action?.kind === 'block' && !me.action.held) letGoT = t;
        };
        pass(true);
        set(to);
        expect(jumps, `${to} seed ${seed}`).toHaveLength(1);
        expect(t0, `${to} seed ${seed}`).toBeGreaterThan(0);
        expect(letGoT, `${to} seed ${seed}`).toBeGreaterThan(jumps[0].peakT);
        expect(letGoT, `${to} seed ${seed}`).toBeLessThan(t0);
      }
    }
  });

  it("a late middle drifts into the seam on its jump and stops at the pin blocker's shoulder", () => {
    // cheated the wrong way: it goes up late, still moving towards the pin blocker
    const { me, wing, jumps, pass, set } = net({ guess: 'outside', wing: true });
    pass(true);
    const s = set('opposite');
    expect(jumps).toHaveLength(1);
    const takeoffGap = Math.abs(jumps[0].x - wing!.pos.x);
    // it drifted towards the pin blocker in the air ...
    expect(Math.abs(s.landedX - wing!.pos.x)).toBeLessThan(takeoffGap - 0.1);
    // ... and never through them: it stops at the shoulder
    expect(s.closest).toBeGreaterThanOrEqual(PLAYER.shoulder - 1e-6);
    expect(me.jumpH).toBeGreaterThan(0);
  });

  it('late on a quick it did not read, the middle stretches its hands sideways towards the ball', () => {
    const { me, pass, set } = net({ guess: 'outside', quick: true });
    pass(true);
    const s = set('quick');
    // its body is off to the side of their middle; the hands reach that way, up to an arm's length
    const side = Math.sign(s.attackX - s.atContact.x);
    expect(s.atContact.reach * side).toBeGreaterThan(0.15);
    expect(Math.abs(s.atContact.reach)).toBeLessThanOrEqual(AI.middle.reach + 1e-9);
    expect(Math.abs(s.atContact.x + s.atContact.reach - s.attackX)).toBeLessThan(Math.abs(s.atContact.x - s.attackX));
    void me;
  });

  it('a block reaching sideways has its hands there, and lower', () => {
    const a = new Athlete('MB', 1);
    a.place(1, 0.45, 0);
    const straight = blockHands(a);
    a.reachX = -0.4;
    const reached = blockHands(a);
    expect(reached.x).toBeCloseTo(0.6, 9);
    // the body leans from the hips to get there: a few centimetres, not more
    expect(reached.top).toBeLessThan(straight.top - 0.04);
    expect(reached.top).toBeGreaterThan(straight.top - 0.1);
  });

  it('team-mates meet shoulder to shoulder at the net, but only at the net', () => {
    const mb = new Athlete('MB', 1);
    const opp = new Athlete('OPP', 1);
    mb.place(3.7, 0.45, 0);
    opp.place(4.0, 0.45, 0);
    mb.state = 'air';
    mb.vel.x = 2;
    shoulderToShoulder([mb, opp]);
    expect(opp.pos.x - mb.pos.x).toBeCloseTo(PLAYER.shoulder, 9);
    expect(opp.pos.x).toBe(4.0);
    expect(mb.vel.x).toBeLessThanOrEqual(0);
    // away from the net: no contact (giving way handles walkers)
    const l = new Athlete('L', 1);
    const s = new Athlete('S', 1);
    l.place(0, 6, 0);
    s.place(0.2, 6, 0);
    l.state = 'air';
    shoulderToShoulder([l, s]);
    expect(s.pos.x - l.pos.x).toBeCloseTo(0.2, 9);
  });

  it('committed on the quick, it jumps with their middle, then chases the set to the pin', () => {
    const { jumps, pass, set, theirTakeoff } = net({ guess: 'quick', quick: true });
    pass(true);
    const s = set('outside');
    const up = theirTakeoff();
    expect(up).toBeGreaterThan(0);
    // went up with their middle (a commit block), before the set's direction was even known
    expect(jumps.length).toBeGreaterThanOrEqual(1);
    expect(jumps[0].t).toBeGreaterThan(up - 0.15);
    expect(jumps[0].t).toBeLessThan(up + 0.3);
    // then ran for the pin instead of standing where it landed
    expect((s.atContact.x - jumps[0].x) * Math.sign(s.attackX)).toBeGreaterThan(1);
  });

  it('caught cheating towards the outside, it runs back to the opposite and blocks with a gap', () => {
    const { me, jumps, pass, set } = net({ guess: 'outside' });
    const lineUp = quickSpot(SETTER_TARGET.x * THEM, THEM).x;
    const outsideSide = Math.sign(laneFor('OH', THEM).x);
    pass(true);
    // leaned towards the outside before the set
    expect((me.pos.x - lineUp) * outsideSide).toBeGreaterThan(AI.middle.cheatShift * 0.75);
    const s = set('opposite');
    expect(jumps).toHaveLength(1);
    const gap = Math.abs(jumps[0].x - s.closeX);
    // it got most of the way back, but not all of it: a gap between it and the pin blocker
    expect(gap).toBeGreaterThan(0.25);
    expect(gap).toBeLessThanOrEqual(AI.middle.lateReach + 1e-6);
    expect((jumps[0].x - s.closeX) * Math.sign(s.attackX)).toBeLessThan(0);
  });

  it('reading, it does not go up with their middle running a decoy quick: it closes on the pin set and goes up there', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const t = net({ seed, guess: 'read', quick: true });
      t.pass(true);
      const s = t.set('outside');
      // (their middle went up as the set left the setter: a decoy)
      expect(t.theirTakeoff(), `seed ${seed}`).toBeGreaterThan(0);
      expect(t.jumps, `seed ${seed}`).toHaveLength(1);
      // up for the pin set, near the pin blocker, not in front of their middle
      expect(Math.abs(t.jumps[0].x - s.closeX), `seed ${seed}`).toBeLessThan(AI.middle.lateReach);
      expect(t.jumps[0].peakT, `seed ${seed}`).toBeGreaterThan(s.tc - 0.3);
    }
  });

  it('reading a pin when the quick comes, it still jumps, late (a last-ditch block)', () => {
    const { jumps, pass, set } = net({ guess: 'outside', quick: true });
    pass(true);
    const s = set('quick');
    expect(jumps.length).toBeGreaterThanOrEqual(1);
    // it reacted to the set: up after it, near their middle, hands at the top after the hitter's contact
    expect(jumps[0].t).toBeGreaterThan(s.tSet);
    expect(Math.abs(jumps[0].x - s.attackX)).toBeLessThan(AI.middle.lateReach);
    expect(jumps[0].peakT).toBeGreaterThan(s.tc);
  });
});
