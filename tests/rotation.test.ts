import { describe, expect, it } from 'vitest';
import { COURT, MATCH, MINI_RALLY } from '../src/config';
import type { Slot } from '../src/ai/team';
import { COURT_POSITIONS, neighbours, outOfOrder, Rotation, SERVICE_ORDER, wrongSide, type CourtPos } from '../src/game/rotation';

const SLOTS: Slot[] = ['S', 'OH1', 'MB', 'OPP', 'OH2', 'L'];

/** a team that has rotated `turns` times */
const after = (turns: number) => {
  const r = new Rotation();
  for (let i = 0; i < turns; i++) r.rotate();
  return r;
};

describe('the rotation', () => {
  it('starts with the setter at 1, an outside at 2, a middle at 3, the opposite at 4, the other outside at 5 and the other middle at 6', () => {
    const r = new Rotation();
    expect(COURT_POSITIONS.map((p) => r.at(p))).toEqual(['S', 'OHa', 'MBa', 'OPP', 'OHb', 'MBb']);
  });

  it('turns clockwise: the player at 2 goes to 1 to serve, the server goes to 6 (FIVB 7.6)', () => {
    const r = new Rotation();
    const at2 = r.at(2);
    const at1 = r.at(1);
    r.rotate();
    expect(r.at(1)).toBe(at2);
    expect(r.at(6)).toBe(at1);
  });

  it('gives the serve to each of the six in turn, then to the first again', () => {
    const r = new Rotation();
    const servers = [];
    for (let i = 0; i < 7; i++) {
      servers.push(r.server);
      r.rotate();
    }
    expect(servers).toEqual([...SERVICE_ORDER, SERVICE_ORDER[0]]);
  });

  it('has the setter in the front row for three rotations of six, the opposite then in the back row', () => {
    const front = [0, 1, 2, 3, 4, 5].map((t) => after(t).setterFront);
    expect(front).toEqual([false, false, false, true, true, true]);
    for (let t = 0; t < 6; t++) expect(after(t).frontRow('OPP')).toBe(!after(t).setterFront);
  });

  it('always has one outside and one middle in the front row', () => {
    for (let t = 0; t < 6; t++) {
      const r = after(t);
      expect(r.frontRow('OHa')).toBe(!r.frontRow('OHb'));
      expect(r.frontRow('MBa')).toBe(!r.frontRow('MBb'));
    }
  });
});

describe('the libero', () => {
  it('plays for the back-row middle (FIVB 19.3.2)', () => {
    for (let t = 0; t < 6; t++) {
      const r = after(t);
      const back = r.frontRow('MBa') ? 'MBb' : 'MBa';
      expect(r.liberoFor(false)).toBe(back);
      expect(r.bench(false)).toBe(back);
    }
  });

  it('is never in the front row and never serves', () => {
    for (let t = 0; t < 6; t++)
      for (const serving of [true, false]) {
        const r = after(t);
        const mid = r.liberoFor(serving);
        if (!mid) continue;
        expect(r.frontRow(mid)).toBe(false);
        if (serving) expect(r.server).not.toBe(mid);
      }
  });

  it('is off the court while a middle serves, and comes back for them when the serve is lost', () => {
    // two turns in, and five: a middle is at 1
    for (const t of [2, 5]) {
      const r = after(t);
      expect(r.server === 'MBa' || r.server === 'MBb').toBe(true);
      expect(r.liberoFor(true)).toBeNull();
      expect(r.bench(true)).toBe('L');
      expect(r.liberoFor(false)).toBe(r.server);
      expect(r.bench(false)).toBe(r.server);
    }
  });
});

describe("each player's job in a rotation", () => {
  it('six jobs, six different players, the one off the court not among them', () => {
    for (let t = 0; t < 6; t++)
      for (const serving of [true, false]) {
        const r = after(t);
        const jobs = r.jobs(serving);
        const who = SLOTS.map((s) => jobs[s]);
        expect(new Set(who).size).toBe(6);
        expect(who).not.toContain(r.bench(serving));
      }
  });

  it('the front-row outside hits from the left pin, the back-row one the pipe; the front-row middle is the middle', () => {
    for (let t = 0; t < 6; t++) {
      const r = after(t);
      const jobs = r.jobs(false);
      expect(jobs.S).toBe('S');
      expect(jobs.OPP).toBe('OPP');
      expect(r.frontRow(jobs.OH1 as 'OHa')).toBe(true);
      expect(r.frontRow(jobs.OH2 as 'OHa')).toBe(false);
      expect(r.frontRow(jobs.MB as 'MBa')).toBe(true);
      expect(jobs.L).toBe('L');
    }
  });

  it('a middle who serves stays on to defend in the back row until the serve is lost', () => {
    const r = after(2);
    expect(r.jobs(true).L).toBe('MBa');
    expect(r.serverSlot).toBe('L');
  });

  it('says which job serves: the setter, the back-row outside, the middle, the opposite, the back-row outside, the middle', () => {
    expect([0, 1, 2, 3, 4, 5].map((t) => after(t).serverSlot)).toEqual(['S', 'OH2', 'L', 'OPP', 'OH2', 'L']);
  });

  it('says where on the court each job stands in the order', () => {
    const r = new Rotation();
    expect(SLOTS.map((s) => r.posOfSlot(s))).toEqual([1, 2, 3, 4, 5, 6]);
    r.rotate();
    // the setter went to 6, the outside who was at 2 serves from 1 and is now the back-row outside
    expect(r.posOfSlot('S')).toBe(6);
    expect(r.posOfSlot('OH2')).toBe(1);
    expect(r.posOfSlot('OH1')).toBe(4);
  });
});

describe('the order at the serve (FIVB 7.4)', () => {
  const spots = (x: number[], z: number[]) =>
    Object.fromEntries(COURT_POSITIONS.map((p, i) => [p, { x: x[i], z: z[i] }])) as Record<CourtPos, { x: number; z: number }>;
  //                       1    2    3     4     5    6
  const legalX = [3, 3, 0, -3, -3, 0];
  const legalZ = [6, 1, 1, 1, 6, 6];

  it('a team standing in its six places is in order', () => {
    expect(outOfOrder(spots(legalX, legalZ))).toBeNull();
  });

  it('a back-row player level with or in front of their front-row player is out of order', () => {
    expect(outOfOrder(spots(legalX, [6, 1, 1, 1, 1, 6]))).toEqual([4, 5]);
    expect(outOfOrder(spots(legalX, [6, 1, 1, 1, 6, 0.5]))).toEqual([3, 6]);
  });

  it('a player on the wrong side of the one beside them in their row is out of order', () => {
    expect(outOfOrder(spots([3, -1, 0, -3, -3, 0], legalZ))).toEqual([3, 2]);
    expect(outOfOrder(spots([-1, 3, 0, -3, -3, 0], legalZ))).toEqual([6, 1]);
  });

  it('every serve-receive formation is in order, in all six rotations', () => {
    for (let t = 0; t < 6; t++) {
      const r = after(t);
      const form = MATCH.receive[t];
      const at = Object.fromEntries(SLOTS.map((s) => [r.posOfSlot(s), form[s]])) as Record<CourtPos, { x: number; z: number }>;
      expect(outOfOrder(at), `rotation ${t}`).toBeNull();
    }
  });

  it('one player has two or three to stay in order with: the one in front or behind, and those beside them in their row', () => {
    expect(neighbours(1)).toEqual([
      { other: 2, keep: 'behind' },
      { other: 6, keep: 'right of' },
    ]);
    expect(neighbours(3)).toEqual([
      { other: 6, keep: 'in front of' },
      { other: 4, keep: 'right of' },
      { other: 2, keep: 'left of' },
    ]);
    expect(neighbours(5)).toEqual([
      { other: 4, keep: 'behind' },
      { other: 6, keep: 'left of' },
    ]);
  });

  it("a player's own fault says which side of whom they are on and which they must be on; the slack is theirs to use up", () => {
    const slack = MATCH.orderFault.slack;
    expect(wrongSide(1, spots(legalX, legalZ), slack)).toBeNull();
    // the player at 1 has gone to the net: in front of the one at 2
    expect(wrongSide(1, spots(legalX, [0.5, 1, 1, 1, 6, 6]), slack)).toEqual({ other: 2, was: 'in front of', keep: 'behind' });
    // level, and a little past: still in order; past the slack: not
    expect(wrongSide(1, spots(legalX, [1, 1, 1, 1, 6, 6]), slack)).toBeNull();
    expect(wrongSide(1, spots(legalX, [1 - slack + 0.01, 1, 1, 1, 6, 6]), slack)).toBeNull();
    expect(wrongSide(1, spots(legalX, [1 - slack - 0.01, 1, 1, 1, 6, 6]), slack)?.other).toBe(2);
    // the player at 6 has crossed behind the one at 1
    expect(wrongSide(6, spots([3, 3, 0, -3, -3, 4], legalZ), slack)).toEqual({ other: 1, was: 'right of', keep: 'left of' });
  });

  it('a player who stops anywhere the walk back leaves them is in order: no two neighbours of a serve-receive formation stand nearer than that', () => {
    // (you are walked to your place when you are more than `MINI_RALLY.slack` off it)
    for (let t = 0; t < 6; t++) {
      const r = after(t);
      const form = MATCH.receive[t];
      const at = Object.fromEntries(SLOTS.map((s) => [r.posOfSlot(s), form[s]])) as Record<CourtPos, { x: number; z: number }>;
      for (const p of COURT_POSITIONS)
        for (const n of neighbours(p)) {
          const [me, o] = [at[p], at[n.other]];
          const gap =
            n.keep === 'in front of' ? o.z - me.z : n.keep === 'behind' ? me.z - o.z : n.keep === 'right of' ? me.x - o.x : o.x - me.x;
          expect(gap + MATCH.orderFault.slack, `rotation ${t}, ${p} ${n.keep} ${n.other}`).toBeGreaterThan(MINI_RALLY.slack);
        }
    }
  });

  it('the same three pass in every rotation: the two outsides and the libero, behind the 3 m line', () => {
    for (let t = 0; t < 6; t++) {
      const form = MATCH.receive[t];
      for (const s of ['OH1', 'OH2', 'L'] as const) expect(form[s].z, `rotation ${t} ${s}`).toBeGreaterThan(5);
      // the setter and the middle are out of the passers' lanes: at the net, or (the setter coming from 1) behind them
      expect(form.MB.z, `rotation ${t} MB`).toBeLessThan(3);
    }
  });

  it('the serving team has no line-up of its own: only its server has a place, behind the end line (7.4 as changed for 2025-2028, 12.4.3)', () => {
    // (the other five stand where they defend from: tests/match.test.ts)
    expect(MATCH.serverSpot.z).toBeGreaterThan(COURT.halfLength);
    expect(Math.abs(MATCH.serverSpot.x)).toBeLessThan(COURT.halfWidth);
  });
});
