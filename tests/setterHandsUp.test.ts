import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { scene } from './scene';

// A setter who puts the hands up sets the ball. One who will not be under it in time never puts them up: they stay low and run it
// down, to dig it or dive for it (MatusGib, 2026-12-27: "the setter attempts a set and puts their hands up but then the ball turns
// out to be impossible to set so they do some weird either bump set or dive").

/** a pass to (x, z), `apex` m high, dug by the left back: how the setter plays it */
function pass(x: number, z: number, apex: number, from: { x: number; z: number }) {
  const s = scene({ seed: 4, dice: { roll: 0.5 } });
  const team = s.team(1, {});
  s.team(-1, {});
  s.place(team, 'offense');
  const S = team.players.get('S')!;
  const by = team.players.get('OH2')!;
  // (the setter is still on the way up from the back row)
  S.place(from.x, from.z, 0);
  s.send({ from: { x: by.pos.x, y: 0.8, z: by.pos.z }, to: { x, y: 0.11, z }, apex }, { athlete: by, kind: 'dig', side: 1 });
  let up = false;
  let then = '';
  s.run(2.5, () => {
    const act = S.action;
    if (act?.kind === 'set') up = true;
    if (act?.kind === 'pass' || S.state === 'dive') then ||= S.state === 'dive' ? 'dive' : 'bump';
    return s.sim.ball.lastTouch?.athlete !== by || s.sim.ball.dead;
  });
  const lt = s.sim.ball.lastTouch;
  return { up, then, set: lt?.athlete === S && lt.kind === 'set' };
}

/** how many of them were set when the hands went up on the clock alone */
const SET = 49;

describe("an AI setter's hands", () => {
  const all: { at: string; p: ReturnType<typeof pass> }[] = [];
  for (const from of [
    { x: 1, z: 6 },
    { x: 3, z: 6.5 },
  ])
    for (const x of [-4, -3, -2, -1, 0, 1, 2, 3])
      for (const z of [1, 2])
        for (const apex of [2.6, 2.8, 3.3]) all.push({ at: `${x}, ${z}, ${apex} m high, from ${from.x}`, p: pass(x, z, apex, from) });

  it('never come up for a ball they then bump or dive for', () => {
    expect(all.filter(({ p }) => p.up && p.then).map(({ at, p }) => `${at}: ${p.then}`)).toEqual([]);
  });

  it('...which is not by letting the hard ones go: every one they got to before is still set, and the rest are run down', () => {
    // (of these 96 passes, a team-mate takes the ones the setter calls HELP on)
    expect(all.filter(({ p }) => p.set).length).toBeGreaterThanOrEqual(SET);
    expect(all.filter(({ p }) => !p.set && p.then).length).toBeGreaterThan(3);
  });

  it('come down when a team-mate takes the ball off them: nobody stands with the hands up for a ball that is gone', () => {
    const s = scene({ seed: 4, dice: { roll: 0.5 } });
    const team = s.team(1, {});
    s.team(-1, {});
    s.place(team, 'offense');
    const S = team.players.get('S')!;
    const by = team.players.get('OH2')!;
    const taker = team.players.get('OH1')!;
    s.send({ from: { x: by.pos.x, y: 0.8, z: by.pos.z }, to: { x: 1, y: 0.11, z: 1 }, apex: 4.5 }, { athlete: by, kind: 'dig', side: 1 });
    s.run(3, () => S.action?.kind === 'set');
    expect(S.action?.kind).toBe('set');
    const b = s.sim.ball.pos;
    s.send({ from: { x: b.x, y: b.y, z: b.z }, to: { x: -4, y: 0.11, z: 2 }, apex: 6 }, { athlete: taker, kind: 'set', side: 1 });
    s.run(AI.passDrop + 0.2);
    expect(S.action).toBeNull();
    expect(S.reachUp).toBe(0);
  });
});
