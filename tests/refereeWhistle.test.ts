import { describe, expect, it } from 'vitest';
import { headlessGame, type RefereeEvent } from './headlessGame';

/** whole rallies with nobody at the keys: what the referees blow for, and when */
function played(id: 'rally' | 'match', seconds: number, seed: number) {
  const h = headlessGame(id, 'OH', seed, { autoUser: true });
  const serves: number[] = [];
  let down: number | null = null;
  const ends: { ev: RefereeEvent; down: number | null }[] = [];
  let n = 0;
  for (let f = 0; f < seconds * 60; f++) {
    h.frame();
    const lt = h.sim.ball.lastTouch;
    if (lt?.kind === 'serve' && serves.at(-1) !== lt.t) serves.push(lt.t);
    if (h.sim.ball.events.some((e) => e.kind === 'floor')) down ??= h.sim.simTime;
    for (; n < h.referees.length; n++) {
      const ev = h.referees[n];
      if (ev.type === 'call') ends.push({ ev, down });
      down = null;
    }
  }
  return { ...h, serves, ends };
}

describe('a double contact (FIVB 9.1.1)', () => {
  it('a pass you then play again yourself ends the rally, their point, and you are pointed at', () => {
    const h = headlessGame('rally', 'OH', 5);
    const touch = (kind: 'pass' | 'set') => {
      h.sim.ball.lastTouch = { athlete: h.host.me, kind, t: h.sim.simTime, side: 1 };
      h.frame();
    };
    const calls = () => h.referees.filter((e) => e.type === 'call');
    for (let f = 0; f < 60 * 20 && !h.sim.ballLive; f++) h.frame();
    touch('pass');
    expect(calls()).toHaveLength(0);
    touch('set');
    expect(calls()).toMatchObject([{ words: 'DOUBLE CONTACT', signal: 'double', winner: -1, whistle: 'first', player: h.host.me }]);
  });
});

describe('the whistle (FIVB 12.3, 12.4.5, 22.2.1)', () => {
  const games = [played('rally', 90, 11), played('match', 90, 12)];

  it('goes once for each serve and once to end each rally, in turn: never twice for one fault', () => {
    for (const g of games) {
      expect(g.referees.filter((e) => e.type === 'call').length).toBeGreaterThan(2);
      const kinds = g.referees.map((e) => e.type);
      expect(kinds).toEqual(kinds.map((_, i) => (i % 2 ? 'call' : 'serveWhistle')));
    }
  });

  it('goes for the team that won the last rally, and nobody serves before it: the serve is hit within eight seconds after', () => {
    for (const g of games) {
      const whistles = g.referees.filter((e) => e.type === 'serveWhistle');
      const calls = g.referees.filter((e) => e.type === 'call');
      calls.forEach((c, i) => whistles[i + 1] && expect(whistles[i + 1].side).toBe(c.winner));
      for (const t of g.serves) {
        const before = whistles.filter((w) => w.t < t).at(-1)!;
        expect(t - before.t).toBeGreaterThan(0.3);
        expect(t - before.t).toBeLessThan(8);
      }
    }
  });

  it('ends a rally the moment the ball is down', () => {
    for (const g of games) for (const { ev, down } of g.ends) if (down !== null) expect(ev.t - down).toBeLessThan(0.05);
  });

  it('the banner says the words of the call', () => {
    for (const g of games) {
      const banners = g.said.filter((s) => s.startsWith('banner POINT'));
      const calls = g.referees.filter((e) => e.type === 'call');
      calls.forEach((c, i) => expect(banners[i]).toContain(c.words));
    }
  });
});
