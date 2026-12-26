import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, HIT_STYLES } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { wrapAngle } from '../src/core/mathx';
import { scene } from './scene';

const F = 1 / 60;
const DEG = 180 / Math.PI;

interface Frame {
  t: number;
  state: string;
  /** off the net (degrees): the body as the play has it, and the hips as they are drawn */
  body: number;
  hips: number;
  /** the higher thigh, up from hanging down the trunk (degrees) */
  thigh: number;
}
interface Run {
  name: string;
  frames: Frame[];
  plant: number;
  down: number;
}

/** a pass to (x, z) off the net, the middle going round its setter to a quick, set or not, and drawn (after Jakub Kochanowski, whose leg swings through the most) */
function run(side: 1 | -1, x: number, z: number, hand: 1 | -1, set: boolean): Run {
  const quick = { ...AI.quickWeight };
  if (set) AI.quickWeight.good = AI.quickWeight.perfect = 1e4;
  const s = scene({ seed: 5 });
  const { sim } = s;
  const team = s.team(side, { place: 'receive' });
  const a = team.players.get('MB')!;
  a.hand = hand;
  const v = new AthleteView(a, makeKit(a.team, false, 1));
  v.hit.technique = HIT_STYLES.MB.find((q) => q.id === 'scissor')!;
  const net = side === 1 ? 0 : Math.PI;
  const right = new THREE.Vector3();
  const [hip, knee, turn] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion()];
  const frames: Frame[] = [];
  let [plant, down, sent] = [NaN, NaN, false];
  while (sim.simTime < 5) {
    if (!sent && sim.simTime > 0.5) {
      sent = true;
      const from = { x: 2.4 * side, y: 0.85, z: 6 * side };
      s.send({ from, to: { x: x * side, y: 2.5, z: z * side }, apex: 4.1 }, { athlete: team.players.get('L')!, kind: 'pass', side });
    }
    s.step(2);
    const { ball, simTime: t } = sim;
    ball.interpolate(1, false);
    a.interpolate(1);
    a.ballPos = ball.active ? ball.rpos : null;
    a.ballVel = ball.active ? ball.state.v : null;
    v.update(F, t);
    v.root.updateMatrixWorld(true);
    const B = v.rig.bones;
    right.set(1, 0, 0).applyQuaternion(B.hips.getWorldQuaternion(turn));
    turn.invert();
    let thigh = -Infinity;
    for (const [h, k] of [
      [B.thighL, B.shinL],
      [B.thighR, B.shinR],
    ]) {
      const d = k.getWorldPosition(knee).sub(h.getWorldPosition(hip)).applyQuaternion(turn);
      thigh = Math.max(thigh, Math.atan2(-d.z, -d.y) * DEG);
    }
    const hips = wrapAngle(Math.atan2(-right.z, right.x) - net) * DEG;
    frames.push({ t, state: a.state, body: wrapAngle(a.ryaw - net) * DEG, hips, thigh });
    if (a.state === 'load' && Number.isNaN(plant)) plant = t;
    if (!Number.isNaN(plant) && Number.isNaN(down) && a.state === 'land') down = t;
  }
  Object.assign(AI.quickWeight, quick);
  return { name: `a pass to (${x}, ${z}), side ${side}`, frames, plant, down };
}

/** passes that pull the setter off the net: behind the middle, in front of it, and to the hitting side */
const PASSES = [
  [-1.5, 2.2],
  [0.3, 1.9],
  [0.8, 2.6],
  [2.2, 2.4],
];

describe('a middle who makes room for the setter off a pass off the net, and hits a quick round them', () => {
  const set = PASSES.map(([x, z]) => run(1, x, z, 1, true));
  const unset = PASSES.map(([x, z]) => run(-1, x, z, 1, false));
  const left = PASSES.map(([x, z]) => run(1, x, z, -1, true));
  const inAir = (r: Run) => r.frames.filter((f) => f.t >= r.plant && f.t < r.down);

  it('never turns their back to the net on the way to the run-up', () => {
    for (const r of [...set, ...unset, ...left]) {
      expect(r.down, `${r.name}: jumps`).toBeGreaterThan(r.plant);
      const way = r.frames.filter((f) => f.t > r.plant - 1.3 && f.t < r.plant);
      expect(Math.max(...way.map((f) => Math.abs(f.body))), r.name).toBeLessThan(100);
    }
  });

  it('is open to the setter in the air once, not twice: the hips no more than 70 degrees off the net', () => {
    for (const r of [...set, ...unset, ...left]) expect(Math.max(...inAir(r).map((f) => Math.abs(f.hips))), r.name).toBeLessThan(70);
  });

  it('swings the leg through under the trunk, not up into it', () => {
    for (const r of [...set, ...left]) expect(Math.max(...inAir(r).map((f) => f.thigh)), r.name).toBeLessThan(92);
  });

  it('does not turn the hips in one frame once they are down', () => {
    for (const r of [...set, ...unset, ...left]) {
      const down = r.frames.filter((f) => f.t >= r.down && f.t < r.down + 0.8);
      const fastest = Math.max(...down.slice(1).map((f, i) => Math.abs(wrapAngle((f.hips - down[i].hips) / DEG) * DEG) / F));
      expect(fastest, r.name).toBeLessThan(400);
    }
  });
});
