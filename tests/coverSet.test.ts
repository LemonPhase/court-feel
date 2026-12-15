import { describe, expect, it } from 'vitest';
import { CONTACT, type PositionId } from '../src/config';
import { attackHeight, isQuick, LANES, SET_PLAYS, SETTER_SPOT, SETTER_TARGET } from '../src/game/plays';
import { USER_SLOT, type Slot } from '../src/ai/team';
import type { MiniRally } from '../src/game/modes/miniRally';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

/**
 * Our hitter in `hitter` attacks, their block sends it back and our libero covers it to (x, z) at
 * the setter's hands: the set our setter then makes, with the user in `pos` calling `call`.
 * `blocked` false: the same dig off their attack, with no block of ours before it.
 */
function coverThenSet(o: { pos: PositionId; call?: string; hitter?: Slot; z?: number; blocked?: boolean; bias?: number; seed?: number }) {
  const { pos, call, hitter = USER_SLOT[pos], z = SETTER_TARGET.z, blocked = true, bias = 1, seed = 7 } = o;
  const s = scene({ seed });
  const { sim } = s;
  const team = s.team(1, { user: USER_SLOT[pos], place: 'receive' });
  const them = s.athlete('MB', -1, { x: -3, z: -0.6, yaw: Math.PI });
  if (call) team.userPlay = SET_PLAYS[pos]!.find((p) => p.short === call)!;
  team.userSetBias = bias;
  const up = { from: { x: -3, y: 2.9, z: 0.6 }, to: { x: -2.5, y: 1, z: 3 }, time: 0.4 };
  if (blocked) {
    s.send({ ...up, to: { x: -3, y: 2.8, z: -0.3 }, time: 0.05 }, { athlete: team.players.get(hitter)!, kind: 'spike', side: 1 });
    s.step(2);
    s.send(up, { athlete: them, kind: 'block', side: -1 });
  } else s.send(up, { athlete: them, kind: 'spike', side: -1 });
  s.step(2);
  s.send(
    { from: { x: -2.4, y: 0.6, z: 4 }, to: { x: SETTER_TARGET.x, y: 2.5, z }, apex: 4.1 },
    { athlete: team.players.get('L')!, kind: 'dig', side: 1 },
  );
  s.step(40);
  const setter = team.players.get('S')!;
  return { s, them, team, set: team.callSet(sim, setter), me: team.user! };
}

/** how far (m) the set goes above its hitter's hand */
const above = (r: ReturnType<typeof coverThenSet>) => r.set.apex - attackHeight(r.set.hitter!);
/** as high as a HIGH! ball from near the net */
const high = LANES.OPP.apexAbove + CONTACT.highSet.up - 1e-6;

describe('the next set after you are blocked and your team covers it (MatusGib, 2026-12-15)', () => {
  it('to you it is a high ball, whatever you had called, in system and semi-system', () => {
    for (const pos of ['OH', 'OPP'] as const)
      for (const play of SET_PLAYS[pos]!)
        for (const z of [SETTER_TARGET.z, SETTER_SPOT.z + 1.8]) {
          const r = coverThenSet({ pos, call: play.short, z });
          const what = `${pos} ${play.short}, ${z.toFixed(1)} m off`;
          expect(r.team.read!.call, what).toBe(z < 1.5 ? 'in' : 'semi');
          expect(r.set.hitter, what).toBe(r.me);
          expect(above(r), what).toBeGreaterThanOrEqual(high);
          expect(r.set.time, what).toBeUndefined();
        }
  });

  it('never with one hand: a cover over the tape goes to the other pin, not low to yours', () => {
    const over = (hitter?: Slot) => {
      const r = coverThenSet({ pos: 'OPP', call: 'Fast', hitter });
      const { ball } = r.s.sim;
      ball.launch({ x: 2, y: 2.9, z: -0.08 }, { x: 0, y: 0, z: 0 });
      return r.team.callSet(r.s.sim, r.team.players.get('S')!).hitter;
    };
    expect(over('OH1')?.isUser).toBe(true);
    expect(over()?.role).toBe('OH');
  });

  it('as the middle your quick stays: it is only set when you are already up for it', () => {
    expect(isQuick(coverThenSet({ pos: 'MB', call: '1' }).team.userCall()!)).toBe(true);
  });

  it('your run is the high ball too, so the guide and the assist wait for it', () => {
    const r = coverThenSet({ pos: 'OH', call: 'Go' });
    const run = r.team.userCall()!;
    expect(isQuick(run)).toBe(false);
    expect(run.lane.apexAbove).toBeGreaterThan(LANES.OH.apexAbove);
  });

  it('with no block before it, or a team-mate blocked, your called go is still a go', () => {
    expect(above(coverThenSet({ pos: 'OH', call: 'Go', blocked: false }))).toBeLessThan(0.7);
    expect(above(coverThenSet({ pos: 'OH', call: 'Go', hitter: 'OPP' }))).toBeLessThan(0.7);
  });

  it('it is that one set only: once they have played the ball your go is back', () => {
    const { s, team, them } = coverThenSet({ pos: 'OH', call: 'Go' });
    expect(team.userCall()!.short).toBe('High');
    s.send({ from: { x: 0, y: 1, z: -4 }, to: { x: 0, y: 2.5, z: -1 }, apex: 4 }, { athlete: them, kind: 'dig', side: -1 });
    s.step(2);
    expect(team.userCall()!.short).toBe('Go');
  });

  it('nor past the point: lined up for the next serve, your go is back', () => {
    const { team } = coverThenSet({ pos: 'OH', call: 'Go' });
    team.place('receive');
    expect(team.userCall()!.short).toBe('Go');
  });

  it('the setter calls it HIGH!, so you know to wait', () => {
    const said = (blocked: boolean) => {
      const g = headlessGame('rally', 'OH');
      const { home } = g.mode as MiniRally;
      (g.mode as MiniRally).selectCall(SET_PLAYS.OH!.findIndex((p) => p.short === 'Go'));
      home.userBlocked = blocked;
      const setter = home.players.get('S')!;
      home.onRead!({ touch: null, setter, call: 'in', zone: 'in', at: { x: SETTER_SPOT.x, z: 1 }, off: 0.3 });
      return g.said.filter((l) => l.startsWith('call')).join(' | ');
    };
    expect(said(true)).toBe('call SETTER HIGH! off the cover out');
    expect(said(false)).toBe('call SETTER GO! in system in');
  });

  it('a set to an AI hitter is the one it would have been, with you blocked or not', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = coverThenSet({ pos: 'OH', call: 'Go', bias: 0, seed }).set;
      const b = coverThenSet({ pos: 'OH', call: 'Go', bias: 0, seed, hitter: 'OPP' }).set;
      if (a.hitter?.isUser) continue;
      expect([a.hitter?.role, a.target, a.apex, a.time]).toEqual([b.hitter?.role, b.target, b.apex, b.time]);
    }
  });
});
