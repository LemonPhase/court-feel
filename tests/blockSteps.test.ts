import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PLAYER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { moveTo, netYaw } from '../src/ai/brain';
import { headlessGame } from './headlessGame';

const DT = 1 / SIM.hz;

interface Frame {
  /** seconds to the take-off (< 0 before it) */
  t: number;
  state: string;
  /** the near foot is the one on the side it is going to: along the net from the hips that way, and how high */
  near: { out: number; x: number; y: number };
  far: { out: number; x: number; y: number };
  /** the lower hand over the floor, and how far behind the shoulders the hands are, the way it is going (m) */
  hand: number;
  behind: number;
  /** how far the hips and the shoulders are turned from square to the net towards the way it goes (rad) */
  hips: number;
  chest: number;
}

/**
 * A blocker who has `time` s to get `dist` m along the net and go up, moved as the AI moves one: drawn
 * every step. `way`: which way along the net, `side`: which court it is on.
 */
function block(dist: number, time: number, o: { way?: 1 | -1; side?: 1 | -1; firstPerson?: boolean } = {}) {
  const { way = 1, side = 1, firstPerson = false } = o;
  const a = new Athlete('MB', side);
  a.place(0, side * 0.55, netYaw(side));
  a.lookAt.set(way * dist, 3, -side * 2);
  const v = new AthleteView(a, makeKit(0, false, 1));
  v.setFirstPerson(firstPerson);
  const at = (b: 'footL' | 'footR' | 'handL' | 'handR' | 'hips' | 'chest' | 'upperArmL' | 'upperArmR') =>
    v.rig.bones[b].getWorldPosition(new THREE.Vector3());
  const up = 1 + time;
  const frames: Frame[] = [];
  let t = 0;
  while (t < up + 1.4) {
    t += DT;
    if (t > 1) {
      a.blockPlan = { x: way * dist, t: a.takeoffT > 0 ? Infinity : up };
      if (a.state === 'ground' && a.takeoffT <= 0)
        moveTo(a, way * dist, side * 0.55, { face: netYaw(side), arrive: (a.speed * a.speed) / (2 * PLAYER.decel), sprintDist: 0 });
      if (a.canJump() && !a.action && a.takeoffT <= 0 && t >= up - PLAYER.loadMin) {
        a.startAction('block', t);
        a.jumpPress();
        a.jumpRelease();
      }
    }
    if (a.state === 'land') a.cmd.moveX = 0;
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
    const right = way * side > 0;
    const hips = at('hips');
    const foot = (r: boolean) => {
      const p = at(r ? 'footR' : 'footL');
      return { out: (p.x - hips.x) * way, x: p.x, y: p.y };
    };
    const turn = (b: 'hips' | 'chest') => {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(v.rig.bones[b].getWorldQuaternion(new THREE.Quaternion()));
      return Math.atan2(f.x * way, -f.z * side);
    };
    const [hl, hr] = [at('handL'), at('handR')];
    const shoulders = (at('upperArmL').x + at('upperArmR').x) / 2;
    frames.push({
      t,
      state: a.state,
      near: foot(right),
      far: foot(!right),
      hand: Math.min(hl.y, hr.y),
      behind: (shoulders - (hl.x + hr.x) / 2) * way,
      hips: turn('hips'),
      chest: turn('chest'),
    });
  }
  for (const f of frames) f.t -= a.takeoffT;
  expect(a.takeoffT).toBeGreaterThan(0);
  const during = (from: number, to: number) => frames.filter((f) => f.t >= from && f.t <= to);
  return { a, v, frames, during, when: (s: number) => frames.reduce((b, f) => (Math.abs(f.t - s) < Math.abs(b.t - s) ? f : b)) };
}

const most = (f: Frame[], k: (f: Frame) => number) => Math.max(...f.map(k));
const least = (f: Frame[], k: (f: Frame) => number) => Math.min(...f.map(k));

describe('the steps to a block (CHARACTER.blockRun)', () => {
  describe.each([
    ['our court, to the right', 1, 1],
    ['our court, to the left', -1, 1],
    ['their court', 1, -1],
  ] as const)('late to the pin, 3 m to go (%s)', (_, way, side) => {
    const late = block(3, 0.75, { way, side });

    it('the far foot crosses over in front of the near one, and the near one then plants out past it', () => {
      const crossed = late.during(-0.6, -0.1).filter((f) => f.far.out - f.near.out > 0.15);
      expect(crossed.length).toBeGreaterThan(0);
      const plant = late.when(-0.05);
      expect(plant.near.out - plant.far.out).toBeGreaterThan(0.35);
    });

    it('once planted, no foot slides: the near one stays where it is until it goes up, the far one until it leaves the floor', () => {
      const plant = late.during(-0.12, -0.005);
      expect(most(plant, (f) => f.near.x) - least(plant, (f) => f.near.x)).toBeLessThan(0.01);
      for (let i = 1; i < plant.length; i++)
        if (Math.abs(plant[i].far.x - plant[i - 1].far.x) > 0.002)
          expect(plant[i].far.y, `${plant[i].t.toFixed(3)} s`).toBeGreaterThan(plant[i].near.y + 0.01);
    });

    it('it runs turned along the net, plants half open to it, and is square in the air', () => {
      expect(most(late.during(-0.6, -0.2), (f) => f.hips)).toBeGreaterThan(0.9);
      const plant = late.when(-0.08);
      expect(plant.hips).toBeGreaterThan(0.25);
      expect(plant.hips).toBeLessThan(1.1);
      expect(Math.abs(late.when(0.25).chest)).toBeLessThan(0.15);
    });

    it('the arms swing: back as the crossover lands, down through the plant, overhead just off the floor', () => {
      const back = late.during(-0.6, -0.05).reduce((b, f) => (f.behind > b.behind ? f : b));
      expect(back.behind).toBeGreaterThan(0.1);
      expect(back.t).toBeGreaterThan(-0.5);
      expect(back.t).toBeLessThan(-0.15);
      expect(least(late.during(-0.4, -0.02), (f) => f.hand)).toBeLessThan(1.1);
      expect(late.when(0.15).hand).toBeGreaterThan(2.3);
    });

    it('it flies: the far leg trails out behind it, and it lands on the near foot first', () => {
      const top = late.when(0.35);
      expect(top.far.out).toBeLessThan(-0.45);
      expect(Math.abs(top.near.out)).toBeLessThan(0.35);
      const down = late.frames.find((f) => f.state === 'land')!;
      expect(down.far.y - down.near.y).toBeGreaterThan(0.12);
    });
  });

  it('with time to get there it stops, waits in its stance, and goes straight up: no swing, no trailing leg', () => {
    const early = block(1.8, 2.2);
    const wait = early.during(-0.6, -0.05);
    expect(most(wait, (f) => Math.abs(f.hips))).toBeLessThan(0.15);
    expect(most(wait, (f) => f.behind)).toBeLessThan(0.1);
    expect(least(wait, (f) => f.hand)).toBeGreaterThan(1);
    const top = early.when(0.35);
    expect(Math.abs(top.far.out + top.near.out)).toBeLessThan(0.12);
    const down = early.frames.find((f) => f.state === 'land')!;
    expect(Math.abs(down.far.y - down.near.y)).toBeLessThan(0.03);
  });

  it('it sinks before it jumps, and its feet are both on the floor as it does', () => {
    for (const s of [block(0, 1.2), block(0.7, 1), block(3, 0.75)]) {
      const push = s.during(-0.06, -0.01);
      expect(most(push, (f) => Math.min(f.near.y, f.far.y))).toBeLessThan(0.25);
    }
  });

  it('seen from your own eyes your body blocks as it did: the steps are for whoever watches', () => {
    const fp = block(3, 0.75, { firstPerson: true });
    expect(fp.v.steps.w).toBe(0);
    expect(fp.v.steps.feetOn).toBe(false);
  });
});

describe('what a blocker means to do (Athlete.blockPlan)', () => {
  it('its brain says when it will leave the floor, and it does; and says nothing once the ball is on its own side', () => {
    const g = headlessGame('rally', 'OPP', 2024, { level: 'pro', autoUser: true });
    const said = new Map<Athlete, { at: number; t: number }[]>();
    const off: number[] = [];
    let stray = 0;
    let frames = 0;
    const was = new Map<Athlete, string>();
    while (g.sim.simTime < 120) {
      g.frame();
      frames++;
      const now = g.sim.simTime;
      const lt = g.sim.ball.lastTouch;
      for (const a of g.sim.athletes) {
        if (a.blockPlan && lt && lt.side === a.side) stray++;
        if (a.blockPlan && Number.isFinite(a.blockPlan.t))
          said.set(a, [...(said.get(a) ?? []).filter((s) => now - s.at < 1), { at: now, t: a.blockPlan.t }]);
        if (a.state === 'air' && was.get(a) !== 'air' && a.action?.kind === 'block') {
          const s = said.get(a)?.find((q) => a.takeoffT - q.at < 0.3);
          if (s) off.push(Math.abs(s.t - a.takeoffT));
        }
        was.set(a, a.state);
      }
    }
    off.sort((x, y) => x - y);
    expect(off.length).toBeGreaterThan(20);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.04);
    expect(off[Math.floor(off.length * 0.8)]).toBeLessThan(0.1);
    expect(stray / frames).toBeLessThan(0.005);
  });
});
