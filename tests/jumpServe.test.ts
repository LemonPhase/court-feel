import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, COURT, POSITIONS, SERVE } from '../src/config';
import { ServerBrain, servePace } from '../src/ai/server';
import { Rng } from '../src/core/mathx';
import { scene } from './scene';
import { serveRun } from './serveRun';

/**
 * An AI serve from the home end line (aimed deep at zone 1 of the far court), with the server's
 * timing error drawn as `sd` standard deviations.
 */
const jumpServe = (sd: number, aim?: THREE.Vector3, jump = true, pace?: number) =>
  serveRun({ kind: jump ? 'jump' : 'float', sd, aim, pace });

/** m/s in a km/h */
const KMH = 1 / 3.6;

describe('the jump serve (Mini Rally AI)', () => {
  it('tosses, runs in under it, takes off behind the end line and lands in the court', () => {
    const r = jumpServe(0);
    expect(r.e?.kind).toBe('serve');
    // FIVB rule 12.4.3: take off behind the end line; the landing may be in the court
    expect(r.takeoffZ).toBeGreaterThan(COURT.halfLength + SERVE.foot);
    expect(r.landZ).toBeLessThan(COURT.halfLength);
    // the run-up: from where they stand (`serveRoom`) to the takeoff, more than two steps' worth
    expect(COURT.halfLength + r.back - r.takeoffZ).toBeGreaterThan(2.5);
  });

  it('whoever serves meets their own toss, whatever run they made last: a hitter who went inside before does not carry that run into the serve', () => {
    // (an AI hitter going inside keeps more of its run through the plant, `AI.insideRun.carry`, and
    // that stayed on the body: a middle serving in a match flew a metre past its toss)
    for (const role of ['OH', 'MB', 'OPP', 'S', 'L'] as const) {
      const s = scene({ seed: 4 });
      let brain!: ServerBrain;
      const a = s.athlete(role, 1, { x: -2.5, z: COURT.halfLength + SERVE.float.back }, { brain: (x) => (brain = new ServerBrain(x)) });
      a.plantCarry = AI.insideRun.carry;
      a.swingCarry = AI.insideRun.swing;
      brain.serve(new THREE.Vector3(2, 0, -6), a.pos.x, 'jump');
      s.run(6, () => brain.phase === 'done');
      expect(
        s.touches.map((t) => t.ev.kind),
        role,
      ).toEqual(['serve']);
    }
  });

  it('the toss drops into the run-up from about 2-2.5 m over the contact, not out of the sky: as long in the air as men have it', () => {
    const r = jumpServe(0);
    // (it was 1-1.5 m, in the air for 1.2 s: 0.4 s of run-up, at full speed from the first step. On film the ball is up
    // 1.45-1.8 s before the hit, SERVE.run, and there is no other way to be up so long)
    expect(r.tossApex - r.contactY).toBeGreaterThan(1.8);
    expect(r.tossApex - r.contactY).toBeLessThan(2.6);
    expect(r.hitT - r.tossT).toBeGreaterThan(1.45);
    expect(r.hitT - r.tossT).toBeLessThan(1.8);
  });

  it('a clean jump serve is driven: hard and low over the tape', () => {
    const r = jumpServe(0, undefined, true, 95 * KMH);
    expect(r.e!.grade).toBe('Perfect');
    expect(r.e!.speed * 3.6).toBeGreaterThan(85);
    expect(r.overTape).toBeGreaterThan(0);
    expect(r.overTape).toBeLessThan(1.2);
  });

  it('a server never lets the toss drop past untouched: a late arm still hits it (late, lower)', () => {
    const r = jumpServe(4);
    expect(r.e?.kind).toBe('serve');
    expect(r.e!.grade).toBe('Late');
  });

  it('a jump serve met early flies flat, it does not loop up into a lob', () => {
    const r = jumpServe(-4);
    expect(r.e!.grade).toBe('Early');
    expect(r.apex - r.contactY).toBeLessThan(1.2);
    expect(r.overTape).toBeLessThan(2);
  });

  it('the AI never misses a serve: early, late, at the deep corners or short, jump or float, it clears the tape and lands in', () => {
    const aims = [
      new THREE.Vector3(-4.4, 0, -8.9),
      new THREE.Vector3(4.4, 0, -8.9),
      new THREE.Vector3(0, 0, -3.2),
      new THREE.Vector3(-3.5, 0, -7.5),
    ];
    for (const jump of [true, false])
      for (const aim of aims)
        for (const sd of [-4, -2, 0, 2, 4]) {
          const r = jumpServe(sd, aim, jump);
          const what = `${jump ? 'jump' : 'float'} at ${aim.x},${aim.z}, error ${sd} sd`;
          expect(r.e?.kind, what).toBe('serve');
          expect(r.overTape, what).toBeGreaterThan(0.1);
          expect(Math.abs(r.ball.x), what).toBeLessThan(COURT.halfWidth);
          expect(r.ball.z, what).toBeLessThan(0);
          expect(r.ball.z, what).toBeGreaterThan(-COURT.halfLength);
        }
    // the hardest there is, wherever it is aimed: eased until it clears the tape, still no lob
    for (const aim of aims) {
      const r = jumpServe(0, aim, true, AI.serve.pace.big.top);
      const what = `the hardest at ${aim.x},${aim.z}`;
      expect(r.overTape, what).toBeGreaterThan(0.1);
      expect(Math.abs(r.ball.x), what).toBeLessThan(COURT.halfWidth);
      expect(r.ball.z, what).toBeLessThan(0);
      expect(r.ball.z, what).toBeGreaterThan(-COURT.halfLength);
      expect(r.e!.speed, what).toBeGreaterThan(110 * KMH);
    }
  });

  it('it leaves the hand as hard as the server meant it, up to 125 km/h to the far corner', () => {
    for (const kmh of [68, 76, 84, 92, 100, 108])
      expect(jumpServe(0, undefined, true, kmh * KMH).e!.speed / KMH, `${kmh} km/h`).toBeCloseTo(kmh, 0);
    expect(jumpServe(0, new THREE.Vector3(3.5, 0, -8), true, 125 * KMH).e!.speed / KMH).toBeGreaterThan(122);
  });
});

describe('how hard the AI serves', () => {
  const N = 40_000;
  /** `N` serves of one kind, timed dead on (km/h, slowest first) */
  const paces = (kind: 'float' | 'jumpFloat' | 'jump', power = 1) => {
    const rng = new Rng(11);
    return Array.from({ length: N }, () => servePace(AI, kind, 0, power, rng) / KMH).sort((a, b) => a - b);
  };
  const share = (v: number[], over: number) => v.filter((x) => x > over).length / N;

  it("a Pro jump serve comes at any speed from 76 to 112 km/h, the middle most often, with no gap (the men's international game)", () => {
    const v = paces('jump');
    const bands = Array.from({ length: 18 }, (_, k) => v.filter((x) => x >= 76 + 2 * k && x < 78 + 2 * k).length / N);
    for (const [k, b] of bands.entries()) expect(b, `${76 + 2 * k}-${78 + 2 * k} km/h`).toBeGreaterThan(0.004);
    expect(bands[9]).toBeGreaterThan(3 * bands[0]);
    expect(bands[9]).toBeGreaterThan(3 * bands[17]);
  });

  it('over 112 km/h is rare (about 1 in 20), over 118 very rare, and 125 is the most there is', () => {
    const v = paces('jump');
    expect(share(v, 112.1)).toBeGreaterThan(0.035);
    expect(share(v, 112.1)).toBeLessThan(0.06);
    expect(share(v, 118)).toBeGreaterThan(0);
    expect(share(v, 118)).toBeLessThan(0.025);
    expect(v[N - 1]).toBeGreaterThan(120);
    expect(v[N - 1]).toBeLessThan(125.1);
  });

  it('a float is never as hard as a jump serve can be: 63 km/h at most off the floor, 74 off a jump', () => {
    expect(paces('float')[N - 1]).toBeLessThan(63.1);
    expect(paces('jumpFloat')[N - 1]).toBeLessThan(74);
  });

  it('the worse the timing the softer the serve, a little at a time, and a weaker server hits softer', () => {
    const at = (err: number, power = 1) => servePace(AI, 'jump', err, power, new Rng(3));
    const m = AI.serve.errMax;
    expect(at(0.5 * m)).toBeLessThan(at(0));
    expect(at(m)).toBeLessThan(at(0.5 * m));
    expect(at(-m)).toBeCloseTo(at(m), 9);
    expect(at(m)).toBeGreaterThan(0.85 * at(0));
    expect(at(0, 0.8)).toBeLessThan(at(0));
  });

  it('a stronger arm serves a jump serve harder, inside the same limits', () => {
    const opp = POSITIONS.OPP.power;
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const oh = paces('jump');
    const strong = paces('jump', opp);
    expect(mean(strong) / mean(oh)).toBeGreaterThan(1.06);
    expect(mean(strong) / mean(oh)).toBeLessThan(opp);
    // as rare over 112 km/h and over 118 as anyone's, and never over 125
    expect(share(strong, 112.1)).toBeCloseTo(share(oh, 112.1), 9);
    expect(share(strong, 118)).toBeCloseTo(share(oh, 118), 9);
    expect(strong[N - 1]).toBeCloseTo(oh[N - 1], 9);
    // (a float is a clean touch, not a hard one: the arm behind it adds nothing)
    expect(paces('float', opp)).toEqual(paces('float'));
  });
});
