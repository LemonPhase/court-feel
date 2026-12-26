import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Athlete } from '../src/game/athlete';
import { planToPoint, runPace, simulateApproach } from '../src/game/approach';
import { attackHeight, laneFor } from '../src/game/plays';
import { HitterBrain } from '../src/ai/hitter';
import { AI, COURT, PLAYER } from '../src/config';
import { headlessGame } from './headlessGame';
import { DT, scene } from './scene';

/** a hitter of ours waiting where its run-up starts, and its plan to a ball at its lane's spot at `tc` */
function runUp(pos: 'OH' | 'MB' | 'OPP', tc = 2.4, hand: 1 | -1 = 1, curved = true) {
  const a = new Athlete(pos, 1);
  a.hand = hand;
  const lane = laneFor(pos, 1);
  const { start } = new HitterBrain(a, lane);
  a.place(start.x, start.z, 0);
  const p = planToPoint(a, 0, new THREE.Vector3(lane.x, attackHeight(a), lane.z), tc, 0, 0, undefined, 0, curved)!;
  const at = (t: number) =>
    simulateApproach(a, 0, p.tStart, p.tPress, p.hold, p.dir, p.runYaw, p.airYaw, t, p.bend, p.total, p.carry, p.open, p.hurry);
  return { a, lane, start, p, at };
}

describe('the run-up of an AI hitter (AI.approach)', () => {
  it('goes slow to fast: the first step is a slow one, and it is quickest into the plant', () => {
    for (const pos of ['OH', 'MB', 'OPP'] as const) {
      const { p, at, a } = runUp(pos);
      const v = [0.25, 0.5, 0.75, 1].map((u) => at(p.tStart + u * (p.tPress - p.tStart)).speed);
      for (let i = 1; i < v.length; i++) expect(v[i], pos).toBeGreaterThan(v[i - 1]);
      expect(v[0], pos).toBeLessThan(0.55 * v[3]);
      // fast enough into the plant for all of the jump
      expect(v[3], pos).toBeGreaterThanOrEqual(0.85 * a.stats.approachSpeed - 0.05);
      expect(p.error, pos).toBeLessThan(0.12);
    }
  });

  it('with no time to build up it goes at once, as hard as it takes; with time it does not hurry', () => {
    const { p: easy } = runUp('OH');
    expect(easy.hurry).toBe(0);
    const { p: late } = runUp('OH', 1.22);
    expect(late.tStart).toBeCloseTo(0, 6);
    expect(late.hurry!).toBeGreaterThan(0);
    expect(runPace(late, 0)).toBeGreaterThan(runPace(easy, easy.tStart));
  });

  it('the plant slows the run evenly up to the take-off, not all at once', () => {
    const { p, at } = runUp('OH');
    const [into, mid, off] = [0, 0.5, 0.95].map((u) => at(p.tPress + u * p.hold).speed);
    expect(mid).toBeGreaterThan(off + 0.25 * (into - off));
    expect(mid).toBeLessThan(off + 0.75 * (into - off));
  });

  it('your own run is as it was: a sprint from the first step, and a hard plant', () => {
    const { p } = runUp('OH', 2.4, 1, false);
    expect(p.hurry).toBeNull();
    expect(runPace(p, p.tStart)).toBe(1);
  });

  it('a hitter comes in from wider to the pin on the other side from its hitting arm: a right-hander at the left, a left-hander at the right', () => {
    const wide = (pos: 'OH' | 'OPP', hand: 1 | -1) => Math.abs(runUp(pos, 2.4, hand).start.x);
    expect(wide('OH', 1)).toBeGreaterThan(wide('OH', -1) + 0.5);
    expect(wide('OPP', -1)).toBeGreaterThan(wide('OPP', 1) + 0.5);
    // (in from outside the court)
    expect(wide('OH', 1)).toBeGreaterThan(4.5);
  });

  it('it waits deeper for a high ball than for a fast one, and the middle nearest', () => {
    const a = new Athlete('OH', 1);
    const high = new HitterBrain(a, { ...laneFor('OH', 1), tempo: false }).start.z;
    const fast = new HitterBrain(a, { ...laneFor('OH', 1), tempo: true }).start.z;
    expect(high).toBeGreaterThan(fast);
    expect(fast).toBeGreaterThan(runUp('MB').start.z);
  });

  it('an outside takes only the room there is time for before the set: one still on the way out to their start gets back to it', () => {
    /** in from a block at (`x`, `z`), our pass up for `wait` s and then a high set to the pin: how far they had got from the pin's plain start, and the hit */
    const play = (x: number, z: number, wait: number) => {
      const s = scene({ seed: 4 });
      const lane = laneFor('OH', 1);
      let brain!: HitterBrain;
      const a = s.athlete('OH', 1, { x, z, yaw: 0 }, { brain: (me) => (brain = new HitterBrain(me, lane)) });
      let set = false;
      brain.setAt = () => (set ? null : wait);
      brain.isMySet = () => set;
      s.send({ from: { x: 0, y: 1, z: 6 }, to: { x: 1.6, y: 2.4, z: 0.6 }, time: wait }, { kind: 'pass', side: 1, athlete: null });
      s.run(wait, () => s.sim.simTime >= wait - DT);
      const at = { x: a.pos.x, z: a.pos.z };
      set = true;
      const from = { x: 1.6, y: 2.4, z: 0.6 };
      s.send({ from, to: { x: lane.x, y: attackHeight(a), z: lane.z }, time: 1.2 }, { kind: 'set', side: 1, athlete: null });
      s.run(1.8, () => s.touches.length > 0 || s.sim.ball.dead);
      return { out: Math.abs(at.x) - Math.abs(lane.sx), hit: s.touches[0]?.ev.kind === 'spike' };
    };
    // caught by the set on the way out; with all the time there is, out wide
    // (with the whole of the room to go for, whatever the time, 7 of these 8 sets went by them)
    for (const x of [-2, -3])
      for (const z of [3, 5])
        for (const wait of [0.4, 0.7]) expect(play(x, z, wait).hit, `${wait} s before the set at ${x}, ${z}`).toBe(true);
    const early = play(-3.4, 1.5, 3);
    expect(early.out).toBeGreaterThan(0.6);
    expect(early.hit).toBe(true);
  });

  it('from the back row the jump is a broad one: off the floor behind the 3 m line, going forward half as fast again as from the front row, and met at full height', () => {
    // (the same five men in World Cup matches: 1.5 m/s from the front row, 2.8 on the pipe, and 4 cm less jump)
    const front = runUp('OH');
    const a = new Athlete('OH', 1);
    const lane = laneFor('L', 1);
    const brain = new HitterBrain(a, lane);
    brain.backRow = true;
    a.place(brain.start.x, brain.start.z, 0);
    const to = new THREE.Vector3(lane.x, attackHeight(a), lane.z);
    const p = planToPoint(a, 0, to, 2.4, 0, 0, undefined, COURT.attackLine + AI.backRow.clear, true)!;
    const at = (t: number) =>
      simulateApproach(a, 0, p.tStart, p.tPress, p.hold, p.dir, p.runYaw, p.airYaw, t, p.bend, p.total, p.carry, p.open, p.hurry);
    const off = at(p.tPress + p.hold);
    expect(off.pos.z).toBeGreaterThan(COURT.attackLine + AI.backRow.clear - 0.02);
    expect(off.speed).toBeGreaterThan(1.4 * front.at(front.p.tPress + front.p.hold).speed);
    expect(p.error).toBeLessThan(0.15);
  });

  it("its plant is over with its jump: a hitter who blocks next goes up off a blocker's plant (Mini Rally)", () => {
    let blocks = 0;
    for (const seed of [1, 3]) {
      const g = headlessGame('rally', 'OH', seed, { autoUser: true });
      const up = new Set<Athlete>();
      while (g.sim.simTime < 90) {
        g.frame();
        for (const a of g.sim.athletes) {
          // (a block's: not the plant of a hit its brain is on)
          const hits = !!a.hitting && g.sim.simTime - a.hitting.at < 0.05;
          if (a.state !== 'load' || a.airIntent !== 'block' || hits) up.delete(a);
          else if (!up.has(a)) {
            up.add(a);
            blocks++;
            expect(a.plantEven).toBe(false);
            expect(a.plantCarry).toBe(PLAYER.plantCarry);
          }
        }
      }
    }
    expect(blocks).toBeGreaterThan(10);
  }, 60_000);
});
