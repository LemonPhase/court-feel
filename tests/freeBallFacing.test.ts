import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { wrapAngle, yawFromDir } from '../src/core/mathx';
import type { ContactEvent } from '../src/game/contact';
import { headlessGame } from './headlessGame';

// #218: an AI free ball over the net. With the fingers you face where you push the ball, shoulders
// square to the target; a bump over is played facing it too. Only a player chasing a ball away from
// the net sends it over backwards. Measured in all-AI Mini Rallies, on the touches that send a third
// ball over the net (its target is in their court), played on the feet, standing.

const SEEDS = [1, 2, 3, 4];
const SECONDS = 600;

interface Over {
  /** between where the body faces at the touch and where the ball is sent, rad */
  off: number;
  form: string;
  /** the player's speed at the touch (m/s): standing, or played on the run */
  speed: number;
  /** from the target to their nearest player at the touch, m */
  near: number;
  /** sent short, just over the net (not deep to a back corner) */
  short: boolean;
}

function freeBallsOver(): Over[] {
  const out: Over[] = [];
  for (const seed of SEEDS) {
    const g = headlessGame('rally', 'L', seed, {
      autoUser: true,
      watch: {
        contact: (ev: ContactEvent) => {
          const a = ev.athlete;
          if (ev.kind !== 'pass' && ev.kind !== 'dig') return;
          // (a free ball over is aimed into their court, `AI.freeOver.short` m or more past the net; a dig
          // aimed at the tape that drifts over is a first ball, not one sent over)
          if (ev.form === 'dive' || ev.target.z * a.side > -AI.freeOver.short / 2) return;
          const toTarget = yawFromDir(ev.target.x - a.pos.x, ev.target.z - a.pos.z);
          let near = Infinity;
          for (const o of g.sim.athletes)
            if (o.side !== a.side) near = Math.min(near, Math.hypot(o.pos.x - ev.target.x, o.pos.z - ev.target.z));
          out.push({
            off: Math.abs(wrapAngle(a.yaw - toTarget)),
            form: ev.form ?? '?',
            speed: Math.hypot(a.vel.x, a.vel.z),
            near,
            short: Math.abs(ev.target.z) < (AI.freeOver.short + AI.freeOver.deep) / 2,
          });
        },
      },
    });
    for (let f = 0; f < SECONDS * 60; f++) g.frame();
  }
  return out;
}

const deg = (r: number) => (r * 180) / Math.PI;
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

// (one run of the rallies for every test here: several minutes of play)
let played: Over[] | null = null;
const overs = () => (played ??= freeBallsOver());

describe('an AI free ball over the net (#218)', () => {
  it('is played facing where it is sent: the body square to the target by the touch, with the fingers and with the bump', () => {
    const all = overs();
    // (standing: slower than `AI.freeOver.aimSpeed`, the players who aim it; one on the run sends it anywhere over)
    const set = all.filter((o) => o.speed < AI.freeOver.aimSpeed);
    const by = (form: string) => set.filter((o) => o.form === form).map((o) => deg(o.off));
    console.log(
      `free balls over: ${all.length}, on set feet ${set.length};`,
      ['hands', 'platform', 'side']
        .map((f) => `${f} n=${by(f).length} med ${quantile(by(f), 0.5)?.toFixed(0)}° p90 ${quantile(by(f), 0.9)?.toFixed(0)}°`)
        .join('; '),
    );
    expect(set.length).toBeGreaterThan(20);
    const offs = set.map((o) => deg(o.off));
    expect(quantile(offs, 0.5)).toBeLessThan(15);
    expect(quantile(offs, 0.9)).toBeLessThan(35);
    // (each form on its own, so the fingers, the case #218 named, can't hide behind the bumps)
    for (const form of ['hands', 'platform']) {
      expect(by(form).length, form).toBeGreaterThan(4);
      expect(quantile(by(form), 0.5), form).toBeLessThan(15);
    }
  }, 300_000);

  // Turning to face the target must not change where it goes: still the spot their nearest player is
  // furthest from as the ball is played, not where they stood a second and more before. Deep to a back
  // corner most of the time (they start back, in serve receive), and seldom near anyone. On `main`
  // (before #218's fix): a median of 2.1 m from the nearest receiver, 22% short (16 seeds); picked as
  // the ball was read it was 1.5 m, and 73% short.
  it('still goes where their nearest player is furthest from at the touch: about 2 m away, mostly deep', () => {
    const aimed = overs().filter((o) => o.speed < AI.freeOver.aimSpeed);
    const near = aimed.map((o) => o.near);
    const short = aimed.filter((o) => o.short).length / aimed.length;
    console.log(
      `aimed free balls over: ${aimed.length}; nearest receiver p10 ${quantile(near, 0.1)?.toFixed(2)} m, median ${quantile(near, 0.5)?.toFixed(2)} m; short ${(short * 100).toFixed(0)}%`,
    );
    expect(aimed.length).toBeGreaterThan(20);
    expect(quantile(near, 0.5)).toBeGreaterThan(1.85);
    expect(quantile(near, 0.1)).toBeGreaterThan(1.2);
    expect(short).toBeLessThan(0.4);
  }, 300_000);
});
