import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, CONTACT, COURT, PLAYER, TIMING } from '../src/config';
import { lerp, Rng } from '../src/core/mathx';
import type { Athlete, Grade, PassForm } from '../src/game/athlete';
import type { Brain } from '../src/game/brains';
import type { TouchKind } from '../src/game/ballEntity';
import { ballDifficulty, firstTouchDifficulty, passSpread, type FirstTouchRead, type PassSpread } from '../src/game/firstTouch';
import { firstBallAim, SETTER_TARGET } from '../src/game/plays';
import { offNet, passZone } from '../src/game/passZone';
import type { V3 } from '../src/physics/ball';
import { DT, scene } from './scene';

// First touches vary with the ball that comes in (docs/first-touch/research.md, ADR 0017): a hard
// or spinning ball spreads the pass, a topspin serve comes off the arms higher, the pass's spin is
// the serve's, an attack is dug high toward the dig target, and a Perfect press is never worse than
// semi-system and never shanked.

/** a pass as it left the arms: where it comes down through the setter's hands, how high it goes, its spin */
interface Pass {
  grade: string;
  note: string;
  /** where it comes down through 2.35 m (NaN: never above it) */
  at: V3;
  apex: number;
  w: V3;
}

/**
 * A home passer at the end of their court plays a ball sent from the other side at `speed` m/s
 * (from a serve unless `by` says otherwise), the platform out on time (Perfect) unless `lead` says
 * otherwise. `w` the ball's spin; `off` how far (m) to the passer's right of the middle of the
 * platform the ball comes; `seed` the simulation's dice (seeded: the spread is the game's own).
 */
function touch(
  speed: number,
  o: { w?: V3; by?: TouchKind; lead?: number; off?: number; seed?: number; steep?: boolean; roll?: number } = {},
): Pass {
  // (`roll`: fixed dice, every roll comes up that and every gaussian 0, to put a chance on one side)
  const s = scene(o.roll === undefined ? { seed: o.seed ?? 1 } : { dice: { roll: o.roll } });
  const { sim } = s;
  const a = s.athlete('L', 1, { x: 0.5, z: 7.5 });
  const P = sim.contact.platformPoint(a, new THREE.Vector3());
  P.x += o.off ?? 0;
  // a serve comes from 9 m away over the net; an attack down from the net
  const from = o.steep ? { x: P.x, y: 3.3, z: -0.3 } : { x: P.x, y: 3.3, z: P.z - 9 };
  const T = Math.hypot(P.x - from.x, P.y - from.y, P.z - from.z) / speed;
  const by = o.by ?? 'serve';
  const hitter = s.athlete(by === 'serve' ? 'OPP' : 'OH', -1, { x: from.x, z: from.z });
  s.send({ from, to: { x: P.x, y: P.y, z: P.z }, time: T, w: o.w }, { athlete: hitter, kind: by, side: -1 });
  const fast = Math.min(1, Math.max(0, (speed - 12) / 10));
  const lead = o.lead ?? lerp(TIMING.passLead, TIMING.digLead, fast);
  const press = sim.simTime + DT + T - lead;
  let pressed = false;
  const passer: Brain = {
    athlete: a,
    step: (_dt, g) => {
      if (!pressed && g.simTime >= press - 1e-9) {
        pressed = true;
        a.startAction('pass', g.simTime);
      }
      if (a.action?.kind === 'pass' && !a.action.resolved) g.contact.tryPass(a, a.action);
    },
  };
  sim.setBrain(a, passer);
  s.run(3, () => s.touches.length > 0);
  const e = s.touches[0]?.ev;
  if (!e) throw new Error('the ball was not played');
  const pred = sim.ball.ensurePrediction(sim.env);
  const t = pred.descendThrough(2.35, sim.simTime);
  const at = { x: NaN, y: NaN, z: NaN };
  if (t > 0) pred.posAt(t, at);
  return { grade: e.grade ?? '', note: e.note, at, apex: pred.apex().y, w: { ...sim.ball.state.w } };
}

/** topspin (rad/s) on a ball flying toward the home end line (+z): its top turns forward, about +x */
const top = (r: number): V3 => ({ x: r, y: 0, z: 0 });
const sd = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);

describe('first touch: how hard the ball is to pass', () => {
  const easy: FirstTouchRead = { speed: 12, topspin: 0, float: 0, forward: 0, sideways: 0, low: 0, form: 'platform', off: 0 };

  it('a faster ball, a spinning one, a float that breaks, a moving passer, a low ball, a reach or an edge of the arms are each harder', () => {
    const d0 = firstTouchDifficulty(easy);
    for (const harder of [
      { speed: 22 },
      { float: 1 },
      { forward: 0.6 },
      { sideways: 0.6 },
      { low: 0.8 },
      { form: 'side' as const },
      { form: 'dive' as const },
      { off: 0.5 },
    ])
      expect(firstTouchDifficulty({ ...easy, ...harder })).toBeGreaterThan(d0);
    // (topspin on a fast ball: on a slow one it is nothing, below)
    expect(firstTouchDifficulty({ ...easy, speed: 20, topspin: 40 })).toBeGreaterThan(firstTouchDifficulty({ ...easy, speed: 20 }));
  });

  it('a slow jump serve is easier to pass than a float as fast, and a hard one much harder', () => {
    // (a 70 km/h jump serve and a 70 km/h jump float both reach the passer at about 15 m/s)
    const jump = (speed: number) => firstTouchDifficulty({ ...easy, speed, topspin: 32 });
    const float = (speed: number) => firstTouchDifficulty({ ...easy, speed, float: 0.55, breaking: 0.3 });
    for (const speed of [13, 14, 15, 15.5]) expect(jump(speed), `${speed} m/s`).toBeLessThan(float(speed));
    expect(jump(20)).toBeGreaterThan(2.5 * jump(15.5));
  });

  it('every bit faster is harder, with no step, up to the hardest serve there is', () => {
    // (a 125 km/h serve reaches the passer at about 24.5 m/s)
    let last = firstTouchDifficulty({ ...easy, speed: 14, topspin: 40 });
    for (let speed = 14.5; speed <= 24.5; speed += 0.5) {
      const d = firstTouchDifficulty({ ...easy, speed, topspin: 40 });
      expect(d, `${speed} m/s`).toBeGreaterThan(last);
      expect(d - last, `${speed} m/s`).toBeLessThan(0.1);
      last = d;
    }
  });

  it('a float is easier on the hands than on the platform, and the more it moves the more so', () => {
    const gap = (breaking: number) => {
      const float = { ...easy, float: 1, breaking };
      return firstTouchDifficulty(float) - firstTouchDifficulty({ ...float, form: 'hands' });
    };
    expect(gap(0)).toBeGreaterThan(0.1);
    expect(gap(1)).toBeGreaterThan(2 * gap(0));
    // (a ball that does not float moves for nobody)
    expect(firstTouchDifficulty({ ...easy, form: 'hands' })).toBeCloseTo(firstTouchDifficulty(easy), 6);
  });

  it('the hands are no way to pass a hard serve: the fingers give, and the open palms of a reflex send it anywhere', () => {
    const hands = { ...easy, form: 'hands' as const };
    const hard = CONTACT.handsPass.gone - 0.5;
    expect(firstTouchDifficulty({ ...hands, speed: hard })).toBeGreaterThan(firstTouchDifficulty({ ...easy, speed: hard }) + 0.4);
    const high = { ...easy, speed: 20, form: 'high' as const };
    expect(firstTouchDifficulty({ ...high, open: true })).toBeGreaterThan(firstTouchDifficulty(high));
    expect(firstTouchDifficulty(high)).toBeGreaterThan(firstTouchDifficulty({ ...easy, speed: 20 }) + 0.3);
  });

  it('running forward or back to the ball costs more than the same run sideways (Paulo 2016)', () => {
    expect(firstTouchDifficulty({ ...easy, forward: 0.5 })).toBeGreaterThan(firstTouchDifficulty({ ...easy, sideways: 0.5 }));
  });

  it('a 100 km/h jump serve is about the hardest ball a passer meets; a 50 km/h float is easy', () => {
    // (at the platform: a jump serve off the hand at 100 km/h arrives at about 21 m/s with ~40 rad/s of topspin)
    const jump = firstTouchDifficulty({ ...easy, speed: 21, topspin: 40 });
    const float = firstTouchDifficulty({ ...easy, speed: 12 });
    expect(jump).toBeGreaterThan(0.85);
    expect(float).toBeLessThan(0.15);
  });
});

describe('first touch: a hard jump serve', () => {
  it('a missed pass stays on our side: toward the net it misses less than half as far as away from it', () => {
    const rng = new Rng(7);
    const out: PassSpread = { depth: 0, side: 0, apex: 0 };
    // (a 95 km/h jump serve at the passer, the platform out late)
    const r: FirstTouchRead = { speed: 20, topspin: 35, float: 0, forward: 0, sideways: 0, low: 0, form: 'platform', off: 0.3 };
    const depth = Array.from(
      { length: 4000 },
      () => passSpread('Late', firstTouchDifficulty(r), ballDifficulty(r), 0.8, 'platform', () => rng.gauss(), out).depth,
    );
    const toward = -mean(depth.filter((x) => x < 0));
    const away = mean(depth.filter((x) => x > 0));
    expect(toward).toBeLessThan(0.45 * away);
  });
});

describe('first touch: a free ball is the easiest ball', () => {
  /** 1 sd (m) of a Good pass's miss off the net, from 4,000 draws, for the ball `r` played by a libero (ball control 1) */
  const goodDepth = (r: FirstTouchRead) => {
    const rng = new Rng(7);
    const out: PassSpread = { depth: 0, side: 0, apex: 0 };
    const d = firstTouchDifficulty(r);
    const ball = ballDifficulty(r);
    return sd(Array.from({ length: 4000 }, () => passSpread('Good', d, ball, 1, 'platform', () => rng.gauss(), out).depth));
  };
  // (met half way out on the arms: where the game's passers meet a free ball, about as often nearer
  // the middle as nearer the rim)
  const set: FirstTouchRead = { speed: 10, topspin: 0, float: 0, forward: 0, sideways: 0, low: 0, form: 'platform', off: 0.5 };

  it('a free ball timed only Good still comes off close to its aim; a float serve timed Good spreads well wider', () => {
    // (a high, slow ball with no float is a gift: a passer under it in time is off only by the arms' angle)
    const free = goodDepth(set);
    const float = goodDepth({ ...set, speed: 12.5, float: 1, breaking: 0.3 });
    expect(free).toBeLessThan(0.75);
    expect(float).toBeGreaterThan(free * 1.8);
  });

  it('a free ball timed Early or Late comes off clearly wider than one timed Good, and a Miss wider still', () => {
    // (the easy ball forgives a little, not the timing: a platform out late is still late)
    const d = firstTouchDifficulty(set);
    const ball = ballDifficulty(set);
    const depth = (grade: Grade) => {
      const rng = new Rng(7);
      const out: PassSpread = { depth: 0, side: 0, apex: 0 };
      return sd(Array.from({ length: 4000 }, () => passSpread(grade, d, ball, 0.8, 'platform', () => rng.gauss(), out).depth));
    };
    const good = depth('Good');
    for (const g of ['Early', 'Late'] as const) expect(depth(g)).toBeGreaterThan(good * 1.8);
    expect(depth('Miss')).toBeGreaterThan(depth('Late'));
  });
});

describe('first touch: a dive at full stretch', () => {
  it('reads a ball met down at the floor as a low one, never as none or as no number', () => {
    // (the diver's arms are down at `CONTACT.diveLow`: how low the ball is is still measured from a standing platform)
    const s = scene();
    const a = s.athlete('L', 1, { x: 0, z: 6 });
    a.dive(Math.PI);
    for (let t = 0; t < PLAYER.diveDown + 0.05; t += DT) a.step(DT, t);
    expect(a.state).toBe('dive');
    const read = (y: number) => {
      s.send({ from: { x: 0, y, z: 5 }, v: { x: 0, y: 0, z: 1 } });
      return (s.sim.contact as unknown as { firstTouchRead(a: Athlete, f: PassForm, off: number): FirstTouchRead }).firstTouchRead(
        a,
        'dive',
        0,
      ).low;
    };
    for (const y of [CONTACT.diveLow - 0.05, CONTACT.diveLow, CONTACT.diveLow + 0.15]) {
      const low = read(y);
      expect(Number.isFinite(low), `low at ${y} m`).toBe(true);
      expect(low).toBeGreaterThan(0.5);
      expect(low).toBeLessThanOrEqual(1);
    }
  });
});

describe('first touch: the pass varies with the ball', () => {
  it('Perfect passes of the same serve land in different places at different heights', () => {
    const ps = SEEDS.map((seed) => touch(14, { seed }));
    for (const p of ps) expect(p.grade).toBe('Perfect');
    // (no robot: by eye, a few tens of centimetres either way and a ball higher or lower)
    expect(sd(ps.map((p) => p.apex))).toBeGreaterThan(0.12);
    expect(Math.hypot(sd(ps.map((p) => p.at.x)), sd(ps.map((p) => p.at.z)))).toBeGreaterThan(0.15);
  });

  it('a Perfect pass of a jump topspin serve spreads wider than one of a float, and never past semi-system', () => {
    const floats = SEEDS.map((seed) => touch(13, { seed }));
    const jumps = SEEDS.map((seed) => touch(22, { seed, w: top(40) }));
    for (const p of [...floats, ...jumps]) expect(p.grade).toBe('Perfect');
    const spread = (ps: Pass[]) => Math.hypot(sd(ps.map((p) => p.at.x)), sd(ps.map((p) => p.at.z)));
    expect(spread(jumps)).toBeGreaterThan(spread(floats) * 1.8);
    // (a hard jump serve passed well is still off the spot by a metre now and then)
    expect(spread(jumps)).toBeGreaterThan(0.5);
    // a Perfect pass of a float stays in system (within about 0.4 m of the target, one sd)
    expect(spread(floats)).toBeLessThan(0.45);
    for (const p of jumps) {
      expect(passZone(p.at, 1)).not.toBe('out');
      expect(offNet(p.at, 1)).toBeGreaterThan(0);
      expect(offNet(p.at, 1)).toBeLessThanOrEqual(AI.zones.semiMax + 1e-6);
      expect(Math.abs(p.at.x)).toBeLessThan(COURT.halfWidth);
    }
  });

  it('a topspin serve is passed higher (and a little shorter) than a float of the same speed', () => {
    const flat = SEEDS.slice(0, 12).map((seed) => touch(18, { seed }));
    const spun = SEEDS.slice(0, 12).map((seed) => touch(18, { seed, w: top(40) }));
    expect(mean(spun.map((p) => p.apex))).toBeGreaterThan(mean(flat.map((p) => p.apex)) + 0.3);
  });

  it("the pass's spin follows the serve's spin: topspin in comes off as the same turn, backspin likewise", () => {
    const fromTop = touch(18, { w: top(40) });
    const fromBack = touch(18, { w: top(-40) });
    expect(fromTop.w.x).toBeGreaterThan(5);
    expect(fromBack.w.x).toBeLessThan(-5);
    // a ball with no spin comes off the arms with little of it
    expect(Math.hypot(touch(18).w.x, touch(18).w.z)).toBeLessThan(5);
  });
});

describe('first touch: digs', () => {
  it('a hard spike dug on time goes up high toward the dig target, near the digger', () => {
    const D = CONTACT.firstTouch.dig;
    const digs = SEEDS.slice(0, 12).map((seed) => touch(24, { seed, by: 'spike', steep: true }));
    for (const d of digs) expect(d.note).not.toBe('Shanked');
    // up high: the coaches' 4.6-6.1 m
    expect(mean(digs.map((d) => d.apex))).toBeGreaterThan(4.8);
    // off the net, about the middle: nearer the dig target than the setter's spot
    const zs = digs.map((d) => d.at.z);
    expect(Math.abs(mean(zs) - D.z)).toBeLessThan(Math.abs(mean(zs) - SETTER_TARGET.z));
  });

  it('a slow tip is played to the setter like a free ball; a hard attack to the dig target', () => {
    const slow = firstBallAim(1, { kind: 'tip', side: -1 }, 9);
    const hard = firstBallAim(1, { kind: 'spike', side: -1 }, 24);
    const serve = firstBallAim(1, { kind: 'serve', side: -1 }, 24);
    expect(slow.z).toBeCloseTo(SETTER_TARGET.z, 5);
    expect(serve.z).toBeCloseTo(SETTER_TARGET.z, 5);
    expect(hard.z).toBeCloseTo(CONTACT.firstTouch.dig.z, 5);
    expect(hard.apex).toBeGreaterThan(slow.apex);
    // in between, a roll shot: part way
    const roll = firstBallAim(1, { kind: 'spike', side: -1 }, 16);
    expect(roll.z).toBeGreaterThan(slow.z);
    expect(roll.z).toBeLessThan(hard.z);
  });
});

describe('first touch: the timing sets how far off the pass goes', () => {
  /** the median miss (m) of a pass's draw from its aim, off the net and along it, from 4,000 draws (ball control 0.8) */
  const miss = (grade: Grade, d: number) => {
    const rng = new Rng(7);
    const out: PassSpread = { depth: 0, side: 0, apex: 0 };
    const v = Array.from({ length: 4000 }, () => {
      passSpread(grade, d, d, 0.8, 'platform', () => rng.gauss(), out);
      return Math.hypot(out.depth, out.side);
    }).sort((a, b) => a - b);
    return v[v.length >> 1];
  };

  it('on an easy ball and on the hardest, Perfect comes off nearest its aim, then Good, then Early or Late, then a Miss, each clearly further', () => {
    for (const d of [0.2, 0.5, 0.8, 1.1, 1.4]) {
      expect(miss('Good', d)).toBeGreaterThan(miss('Perfect', d) * 2);
      for (const g of ['Early', 'Late'] as const) expect(miss(g, d)).toBeGreaterThan(miss('Good', d) * 1.5);
      expect(miss('Miss', d)).toBeGreaterThan(miss('Late', d) * 1.2);
    }
  });

  it('on a free ball too, a Perfect pass comes off clearly nearer its aim than a Good one', () => {
    // (a ball with no difficulty of its own, met about half way out on the arms, as the game's passers do)
    const off = (grade: Grade) => {
      const rng = new Rng(7);
      const out: PassSpread = { depth: 0, side: 0, apex: 0 };
      const v = Array.from({ length: 4000 }, () => {
        passSpread(grade, CONTACT.firstTouch.offW * 0.5, 0, 0.8, 'platform', () => rng.gauss(), out);
        return Math.hypot(out.depth, out.side);
      }).sort((a, b) => a - b);
      return v[v.length >> 1];
    };
    expect(off('Good')).toBeGreaterThan(off('Perfect') * 1.5);
  });

  it('a hard spike dug on time is graded by its timing (Good), not marked Late for its pace', () => {
    // (pressed 0.1 s before the ideal: inside the Good window; the dice keep it off a shank)
    const d = touch(24, { by: 'spike', steep: true, lead: TIMING.digLead + 0.1, roll: 0.99 });
    expect(d.grade).toBe('Good');
  });

  it('a hard spike dug late comes down clearly further from where the dig was aimed than one dug Good', () => {
    const aim = firstBallAim(1, { kind: 'spike', side: -1 }, 24);
    const off = (lead: number, grade: string) => {
      const ds = SEEDS.map((seed) => touch(24, { seed, by: 'spike', steep: true, lead })).filter((p) => p.note !== 'Shanked');
      for (const p of ds) expect(p.grade).toBe(grade);
      const v = ds.map((p) => (Number.isFinite(p.at.x) ? Math.hypot(p.at.x - aim.x, p.at.z - aim.z) : 99)).sort((a, b) => a - b);
      return v[v.length >> 1];
    };
    const good = off(TIMING.digLead + 0.1, 'Good');
    const late = off(0.02, 'Late');
    expect(late).toBeGreaterThan(good * 1.4);
  });
});

describe('first touch: a Perfect press is always a good ball', () => {
  it('a Perfect press is never shanked, even off the side of the arms on the hardest ball', () => {
    // (the dice come up under any shank chance there is)
    const p = touch(25, { roll: 0.005, off: 0.3, w: top(40) });
    expect(p.grade).toBe('Perfect');
    expect(p.note).not.toBe('Shanked');
  });
});
