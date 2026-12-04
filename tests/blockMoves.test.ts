import { describe, expect, it } from 'vitest';
import { CONTACT, SIM } from '../src/config';
import { blockJump, ghost, jumpAt, launch, spikeAt, type SceneSpec } from './blockScene';
import { scene } from './scene';

// A block is not a wall held still. As the ball gets there the hands push, forward and down, so it goes
// back with them (hands only held there let it drop between the block and the net). When the ball is
// gone, touched or not, the wrists flap down after it.

const DT = 1 / SIM.hz;

/** one step of a block, as the game keeps it on the action: times from the top of the jump (s), the rest against the body (m) */
interface Moment {
  t: number;
  /** the left hand's fingertips over the net and up, its middle, and its speed */
  over: number;
  up: number;
  c: { y: number; z: number };
  v: { y: number; z: number };
  /** how far the wrist is bent (rad), and whether it is down */
  bend: number;
  down: boolean;
  air: boolean;
}

/** a blocker at `x` jumps so that its top is when the attack crosses the net (or for nothing) */
function block(spec: SceneSpec | null, x: number): { moments: Moment[]; hit: number | null } {
  const s = scene();
  const a = s.athlete('MB', 1, { x, z: 0.45, yaw: 0 });
  const act = a.startAction('block', -1);
  const top = spec ? ghost(spec).cross!.t : 0.3;
  s.sim.setBrain(a, {
    athlete: a,
    step: () => {
      jumpAt(a, s.sim.simTime - DT, top, blockJump(a));
      if (spec) s.sim.contact.tryBlock(a, act);
    },
  });
  jumpAt(a, 0, top, blockJump(a));
  if (spec) {
    const hitter = s.athlete('OH', -1, { x: spec.from.x, z: spec.from.z, yaw: 0 });
    s.send({ from: spec.from, ...launch(spec) }, { athlete: hitter, kind: 'spike', side: -1, green: false, t: 0 });
  }
  const moments: Moment[] = [];
  for (let i = 0; i < 0.8 * SIM.hz; i++) {
    s.step();
    if (!act.hands?.length) continue;
    const [h, f] = [act.hands[0], act.arms![0]];
    moments.push({
      t: s.sim.simTime - top,
      over: -h.tip.z,
      up: h.tip.y - a.pos.y,
      c: { y: h.c.y - a.pos.y, z: h.c.z },
      v: { y: h.v.y - a.vel.y, z: h.v.z },
      bend: Math.acos(Math.min(1, h.u.x * f.u.x + h.u.y * f.u.y + h.u.z * f.u.z)),
      down: h.u.y < f.u.y,
      air: a.state === 'air',
    });
  }
  return { moments, hit: act.resolved ? act.contactT - top : null };
}

const spike = (speed: number): SceneSpec => spikeAt(0, 0, speed);
const spec = spike(CONTACT.spikeGood);
const x = ghost(spec).cross!.x;
const bend = (m: Moment[]) => Math.max(...m.map((w) => w.bend));

describe('the hands push through the ball', () => {
  it.each([12, 19, 26])('at %s m/s, they are up when it gets there, going at it, and go on over the net and down after it', (speed) => {
    const { moments, hit } = block(spike(speed), x);
    const before = moments[0];
    const at = moments.find((m) => m.t >= hit! - DT / 2)!;
    const after = moments.find((m) => m.t >= hit! + 0.1)!;
    expect(before.up - at.up).toBeLessThan(0.02);
    expect(-at.v.z).toBeGreaterThan(0.2);
    expect(at.v.y).toBeLessThan(0);
    expect(after.over - at.over).toBeGreaterThan(0.08);
    expect(at.up - after.up).toBeGreaterThan(0.04);
  });

  it('the speed the ball meets is the speed the hands move at', () => {
    const { moments } = block(spec, x + 2);
    const i = moments.findIndex((m) => -m.v.z > 1);
    const [p, m, q] = [moments[i - 1], moments[i], moments[i + 1]];
    expect(m.v.z).toBeCloseTo((q.c.z - p.c.z) / (2 * DT), 0);
    expect(m.v.y).toBeCloseTo((q.c.y - p.c.y) / (2 * DT), 0);
  });
});

describe('the wrists flap down after the ball', () => {
  it('firm while the ball is there, then down with the fingers once it has been touched', () => {
    const { moments, hit } = block(spec, x);
    expect(bend(moments.filter((m) => m.t <= hit! + DT / 2))).toBeLessThan(0.02);
    const after = moments.filter((m) => m.air && m.t > hit! + 0.1);
    expect(bend(after)).toBeGreaterThan(0.5);
    for (const m of after.filter((w) => w.bend > 0.1)) expect(m.down).toBe(true);
  });

  it('the same when the ball went by untouched', () => {
    const { moments, hit } = block(spec, x + 2);
    expect(hit).toBeNull();
    expect(bend(moments.filter((m) => m.t <= 0))).toBeLessThan(0.02);
    expect(bend(moments.filter((m) => m.air))).toBeGreaterThan(0.5);
  });

  it('and on the way down when no ball came; straight again for the landing', () => {
    const { moments } = block(null, 0);
    expect(bend(moments.filter((m) => m.t <= 0.1))).toBeLessThan(0.02);
    expect(bend(moments.filter((m) => m.air))).toBeGreaterThan(0.5);
    expect(moments.filter((m) => m.air).at(-1)!.bend).toBeLessThan(0.1);
  });
});
