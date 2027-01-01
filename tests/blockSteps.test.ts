import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHARACTER, PLAYER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { BoneName } from '../src/character/rig';
import { moveTo, netYaw } from '../src/ai/brain';
import { headlessGame } from './headlessGame';
import { wrapAngle, yawFromDir } from '../src/core/mathx';

const DT = 1 / SIM.hz;

interface Foot {
  /** the ankle: along the net from the hips the way it is going, and how high */
  out: number;
  y: number;
  /** the ball of the foot, and the lowest point of the sole */
  ball: THREE.Vector3;
  low: number;
  /** how far the leg swings out behind the way it is going, seen from behind (rad), and how far its knee is bent */
  trail: number;
  knee: number;
  /** its hand (the arm on that side): ahead of its shoulder, the way it is going */
  hand: number;
}

interface Frame {
  /** seconds to the take-off (< 0 before it) */
  t: number;
  state: string;
  /** how fast it goes along the net (m/s) */
  speed: number;
  /** the near foot is the one on the side it is going to */
  near: Foot;
  far: Foot;
  /** how high the body is off the floor */
  floor: number;
  /** the lower hand over the floor, and how far behind the shoulders the hands are, the way it is going (m) */
  hand: number;
  behind: number;
  /** how far the hips and the shoulders are turned from square to the net towards the way it goes (rad) */
  hips: number;
  chest: number;
}

/**
 * A blocker who has `time` s to get `dist` m along the net and go up, moved as the AI moves one: drawn
 * every step. `way`: which way along the net, `side`: which court it is on, `from`: when it sets off,
 * `as`: whose habits it has, `reach`: how far (m) its hands reach on for the ball in the air.
 */
function block(
  dist: number,
  time: number,
  o: { way?: 1 | -1; side?: 1 | -1; firstPerson?: boolean; from?: number; as?: Athlete; reach?: number } = {},
) {
  const { way = 1, side = 1, firstPerson = false, from = 1 } = o;
  const a = new Athlete('MB', side);
  if (o.as) (a as { id: number }).id = o.as.id;
  a.place(0, side * 0.55, netYaw(side));
  a.lookAt.set(way * dist, 3, -side * 2);
  const v = new AthleteView(a, makeKit(0, false, 1));
  v.setFirstPerson(firstPerson);
  const at = (b: 'footL' | 'footR' | 'handL' | 'handR' | 'hips' | 'chest' | 'upperArmL' | 'upperArmR') =>
    v.rig.bones[b].getWorldPosition(new THREE.Vector3());
  const up = from + time;
  const { footLen, heel, ankleY } = v.rig.dims;
  const frames: Frame[] = [];
  let t = from - 1;
  while (t < up + 1.4) {
    t += DT;
    if (t > from) {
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
    if (a.state === 'air') a.reachX += (way * (o.reach ?? 0) - a.reachX) * 0.1;
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
    const right = way * side > 0;
    const hips = at('hips');
    const foot = (r: boolean): Foot => {
      const S = r ? 'R' : 'L';
      const w = (b: string) => v.rig.bones[`${b}${S}` as BoneName].getWorldPosition(new THREE.Vector3());
      const [hip, knee, ankle] = [w('thigh'), w('shin'), w('foot')];
      const sole = (z: number) => v.rig.bones[`foot${S}`].localToWorld(new THREE.Vector3(0, -ankleY, z));
      const [toe, back] = [sole(heel - footLen), sole(heel)];
      return {
        out: (ankle.x - hips.x) * way,
        y: ankle.y,
        ball: toe,
        low: Math.min(toe.y, back.y),
        trail: Math.atan2((hip.x - ankle.x) * way, hip.y - ankle.y),
        knee: knee.clone().sub(hip).angleTo(ankle.clone().sub(knee)),
        hand: (w('hand').x - w('upperArm').x) * way,
      };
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
      speed: Math.abs(a.vel.x),
      floor: a.rpos.y,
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
    const late = block(3, 0.75, { way, side, reach: 0.4 });

    it('the far foot crosses over in front of the near one, and the near one then plants out past it', () => {
      const crossed = late.during(-0.6, -0.1).filter((f) => f.far.out - f.near.out > 0.15);
      expect(crossed.length).toBeGreaterThan(0);
      const plant = late.when(-0.05);
      expect(plant.near.out - plant.far.out).toBeGreaterThan(0.35);
    });

    it('once planted, no foot slides: the near one stays where it is until it goes up, the far one until it leaves the floor', () => {
      const plant = late.during(-0.1, -0.005);
      expect(most(plant, (f) => f.near.ball.x) - least(plant, (f) => f.near.ball.x)).toBeLessThan(0.01);
      for (let i = 1; i < plant.length; i++)
        if (Math.abs(plant[i].far.ball.x - plant[i - 1].far.ball.x) > 0.002)
          expect(plant[i].far.low, `${plant[i].t.toFixed(3)} s`).toBeGreaterThan(0.01);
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

  it('its hands are on their way down as it lands, not left up over its head: about at the head, and in front of it soon after', () => {
    for (const s of [block(0, 1.2), block(3, 0.75, { reach: 0.4 })]) {
      const down = s.frames.find((f) => f.state === 'land')!;
      const top = most(s.during(0.2, 0.45), (f) => f.hand - f.floor);
      expect(down.hand).toBeLessThan(top - 0.15);
      expect(s.when(down.t + 0.2).hand).toBeLessThan(1.6);
    }
  });

  it('it sinks before it jumps, and its feet are both on the floor as it does', () => {
    for (const s of [block(0, 1.2), block(0.7, 1), block(3, 0.75)]) {
      const push = s.during(-0.06, -0.01);
      expect(most(push, (f) => Math.min(f.near.y, f.far.y))).toBeLessThan(0.25);
    }
  });

  // the leg that trails, 0.35 s up: the mean of several blocks (no two are the same)
  const trail = (dist: number, time: number) => {
    const n = 12;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += block(dist, time, { from: 1 + i * 0.7 }).when(0.35).far.trail;
    return sum / n;
  };

  it('it is not late or on time: the faster it is still going as it leaves the floor, the further its leg trails', () => {
    // 3 m to go with less and less time to spare: still going at 0, 0.7, 1 and 2.2 m/s
    const times = [1.05, 0.95, 0.9, 0.75];
    const speeds = times.map((time) => block(3, time).when(0.02).speed);
    const legs = times.map((time) => trail(3, time));
    for (let i = 1; i < times.length; i++) {
      expect(speeds[i]).toBeGreaterThan(speeds[i - 1] + 0.3);
      expect(legs[i], `at ${speeds[i].toFixed(1)} m/s`).toBeGreaterThan(legs[i - 1] + 0.04);
    }
    expect(legs[0]).toBeLessThan(0.06);
    expect(legs[3]).toBeGreaterThan(0.4);
  }, 30_000);

  describe('no two blocks are the same', () => {
    const who = new Athlete('MB', 1);
    const twelve = (dist: number, time: number, reach = 0) =>
      Array.from({ length: 12 }, (_, i) => block(dist, time, { from: 1 + i * 1.3, as: who, reach }));
    const range = (l: number[]) => Math.max(...l) - Math.min(...l);
    const late = twelve(3, 0.75, 0.4);
    const stood = twelve(0, 1.2);

    it('one player late to the same ball: the legs trail wider or closer, the knee straighter or folded, the hips more or less square', () => {
      const top = late.map((b) => b.when(0.35));
      expect(range(top.map((f) => f.far.trail))).toBeGreaterThan(0.15);
      expect(range(top.map((f) => f.near.trail))).toBeGreaterThan(0.1);
      expect(range(top.map((f) => f.far.knee))).toBeGreaterThan(0.3);
      expect(range(late.map((b) => b.when(0.12).hips))).toBeGreaterThan(0.08);
    });

    it('nor is a block from a stand, though it stays a block from a stand', () => {
      const top = stood.map((b) => b.when(0.35));
      expect(range(top.map((f) => f.far.knee))).toBeGreaterThan(0.12);
      for (const f of top) expect(Math.abs(f.far.out + f.near.out)).toBeLessThan(0.16);
    });

    it('but every one of them is square at the top, its hands up in time', () => {
      for (const b of [...late, ...stood]) {
        expect(Math.abs(b.when(0.25).chest)).toBeLessThan(0.15);
        expect(b.when(0.15).hand).toBeGreaterThan(2.3);
      }
    });

    it('the same block at the same moment is drawn the same', () => {
      const [p, q] = [0, 1].map(() => block(3, 0.75, { from: 4, as: who }).when(0.35));
      expect(p.far.trail).toBe(q.far.trail);
      expect(p.hips).toBe(q.hips);
    });
  });

  it("with a long way to run its arms go as a runner's: the hand forward on the side whose foot is back", () => {
    const far = block(4.4, 1.3).during(-0.95, -0.55);
    const against = far.filter((f) => Math.abs(f.near.ball.x - f.far.ball.x) > 0.3);
    expect(against.length).toBeGreaterThan(5);
    const apart = against.map((f) => (f.near.hand - f.far.hand) * Math.sign(f.far.out - f.near.out));
    expect(apart.reduce((x, y) => x + y, 0) / apart.length).toBeGreaterThan(0.08);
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
    while (g.sim.simTime < 180) {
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
  }, 30_000);
});

it('sent back the other way in the middle of a run, no foot is thrown round the other', () => {
  // (as a ball played on, not set, sends the middle back to the middle of the net and out again)
  const F = 1 / 60;
  let most = 0;
  for (const way of [1, -1] as const)
    for (let turn = 0.2; turn < 1; turn += 0.02) {
      const a = new Athlete('MB', 1);
      a.place(way * 2, 0.45, netYaw(1));
      const v = new AthleteView(a, makeKit(0, false, 1));
      let was: THREE.Vector3[] = [];
      for (let k = 0; k * F < turn + 0.5; k++) {
        const to = k * F < turn ? 0 : way * 3.3;
        a.blockPlan = { x: to, t: k * F < turn ? Infinity : turn + 0.9 };
        moveTo(a, to, 0.45, { face: netYaw(1), arrive: (a.speed * a.speed) / (2 * PLAYER.decel), sprintDist: 0 });
        for (let i = 0; i < SIM.hz * F; i++) a.step(DT, k * F + i * DT);
        a.interpolate(1);
        v.update(F, k * F);
        v.root.updateMatrixWorld(true);
        const at = (['footL', 'footR', 'hips'] as const).map((b) => v.rig.bones[b].getWorldPosition(new THREE.Vector3()));
        if (k > 5) for (const i of [0, 1]) most = Math.max(most, (at[i].distanceTo(was[i]) - at[2].distanceTo(was[2])) / F);
        was = at;
      }
    }
  // (a leg comes through at 9 to 10 m/s)
  expect(most).toBeLessThan(10);
});

it('called to block in the middle of a run along the net, the hips come round no faster than hips turn', () => {
  // (a pin player running out sideways: the body turns to the net and the crossover opens the hips, both the same way)
  const F = 1 / 60;
  let most = 0;
  for (const way of [1, -1] as const)
    for (let when = 0.4; when < 0.8; when += 0.05) {
      const a = new Athlete('OH', 1);
      a.place(-way * 1.5, 0.6, yawFromDir(way, 0));
      const v = new AthleteView(a, makeKit(0, false, 1));
      let was = 0;
      for (let k = 0; k * F < when + 0.5; k++) {
        const on = k * F >= when;
        a.blockPlan = on ? { x: a.pos.x + way * 0.1, t: Infinity } : null;
        const to = on ? a.pos.x + way * 0.1 : way * 4;
        moveTo(a, to, 0.6, { face: on ? netYaw(1) : yawFromDir(way, 0), arrive: 0, sprintDist: 0 });
        for (let i = 0; i < SIM.hz * F; i++) a.step(DT, k * F + i * DT);
        a.interpolate(1);
        v.update(F, k * F);
        v.root.updateMatrixWorld(true);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(v.rig.bones.hips.getWorldQuaternion(new THREE.Quaternion()));
        const hips = Math.atan2(-right.z, right.x);
        if (k > 5) most = Math.max(most, Math.abs(wrapAngle(hips - was)) / F);
        was = hips;
      }
    }
  expect(most).toBeLessThan(CHARACTER.blockRun.hips + 1);
});

describe("a blocker's feet, every frame of a rally", () => {
  // the drawn soles of everyone at the net, from the first step to the block to well after the landing
  const faults = { under: 0, slides: 0, snaps: 0, through: 0, bent: 0, flips: 0 };
  let frames = 0;
  const g = headlessGame('rally', 'OPP', 5, { level: 'pro', autoUser: true });
  interface Sole {
    toe: THREE.Vector3;
    heel: THREE.Vector3;
    way: THREE.Vector3;
    low: number;
  }
  const views = new Map<Athlete, { v: AthleteView; was: Sole[] | null; on: number; x: number; z: number; hips: number }>();
  while (g.sim.simTime < 180) {
    g.frame();
    const now = g.sim.simTime;
    const { ball } = g.sim;
    ball.interpolate(1, false);
    for (const a of g.sim.athletes) {
      if (a.role === 'L') continue;
      a.interpolate(1);
      a.lookAt.copy(ball.rpos);
      const o = views.get(a) ?? { v: new AthleteView(a, makeKit(0, false, 1)), was: null, on: -9, x: 0, z: 0, hips: 0 };
      views.set(a, o);
      o.v.update(1 / 60, now);
      if (o.v.steps.feetOn) o.on = now;
      const { footLen, heel, ankleY } = o.v.rig.dims;
      const soles = (['footL', 'footR'] as const).map((b): Sole => {
        const p = (z: number) => o.v.rig.bones[b].localToWorld(new THREE.Vector3(0, -ankleY, z));
        const [toe, back] = [p(heel - footLen), p(heel)];
        return { toe, heel: back, way: toe.clone().sub(back).normalize(), low: Math.min(toe.y, back.y) };
      });
      const was = o.was;
      // (put somewhere else between rallies, it is not a step)
      const put = Math.hypot(a.pos.x - o.x, a.pos.z - o.z) > 0.25;
      [o.was, o.x, o.z] = [soles, a.pos.x, a.pos.z];
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(o.v.rig.bones.hips.getWorldQuaternion(new THREE.Quaternion()));
      const hips = Math.atan2(-right.z, right.x);
      const turned = Math.abs(wrapAngle(hips - o.hips)) * 60;
      o.hips = hips;
      if (!was || put || now - o.on > 0.4) continue;
      frames++;
      const stepped = o.v.steps.feetOn;
      if (stepped && a.state === 'ground' && turned > 12) faults.flips++;
      soles.forEach((s, i) => {
        if (stepped && s.low < -0.008) faults.under++;
        if (s.way.angleTo(was[i].way) > 0.5) faults.snaps++;
        if (!stepped || s.low > 0.006 || was[i].low > 0.006) return;
        const end = s.toe.y < s.heel.y + 0.004 ? 'toe' : 'heel';
        if (s[end].distanceTo(was[i][end]) > 0.012) faults.slides++;
      });
      if (!stepped) continue;
      let near = Infinity;
      for (let i = 0; i <= 6; i++)
        for (let j = 0; j <= 6; j++)
          near = Math.min(
            near,
            soles[0].heel
              .clone()
              .lerp(soles[0].toe, i / 6)
              .distanceTo(soles[1].heel.clone().lerp(soles[1].toe, j / 6)),
          );
      // (nearer than a heel is wide)
      if (near < 0.07) faults.through++;
      for (const [i, L] of (['L', 'R'] as const).entries()) {
        const at = (b: string) => o.v.rig.bones[`${b}${L}` as BoneName].getWorldPosition(new THREE.Vector3());
        // (the shin leaning over a flat foot: some 40 degrees is as far as an ankle bends)
        if (Math.asin(at('shin').sub(at('foot')).normalize().dot(soles[i].way)) > 0.78) faults.bent++;
      }
    }
  }

  it('no foot goes through the floor', () => expect(faults.under).toBe(0));
  it('a foot on the floor stays where it is', () => expect(faults.slides / frames).toBeLessThan(0.005));
  it('no foot snaps round, not leaving the floor and not walking away', () => expect(faults.snaps).toBe(0));
  // (a foot in the air still brushes past the other for a frame now and then: 0 to 1.3 in a thousand over eight rallies of
  // this length, and 1.7 to 2.1 over four when it goes straight on)
  it('one foot goes round the other, not through it', () => expect(faults.through / frames).toBeLessThan(0.0015));
  it('sent back the other way, the hips come round, they do not flip', () => expect(faults.flips).toBe(0));
  it('the heel comes up before the ankle bends too far', () => expect(faults.bent / frames).toBeLessThan(0.005));
});
