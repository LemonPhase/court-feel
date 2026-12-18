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
          out.push({ off: Math.abs(wrapAngle(a.yaw - toTarget)), form: ev.form ?? '?', speed: Math.hypot(a.vel.x, a.vel.z) });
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

describe('an AI free ball over the net (#218)', () => {
  it('is played facing where it is sent: the body square to the target by the touch, with the fingers and with the bump', () => {
    const overs = freeBallsOver();
    const set = overs.filter((o) => o.speed < 1.5);
    const by = (form: string) => set.filter((o) => o.form === form).map((o) => deg(o.off));
    console.log(
      `free balls over: ${overs.length}, on set feet ${set.length};`,
      ['hands', 'platform', 'side']
        .map((f) => `${f} n=${by(f).length} med ${quantile(by(f), 0.5)?.toFixed(0)}° p90 ${quantile(by(f), 0.9)?.toFixed(0)}°`)
        .join('; '),
    );
    expect(set.length).toBeGreaterThan(20);
    const all = set.map((o) => deg(o.off));
    expect(quantile(all, 0.5)).toBeLessThan(15);
    expect(quantile(all, 0.9)).toBeLessThan(35);
  }, 300_000);
});
