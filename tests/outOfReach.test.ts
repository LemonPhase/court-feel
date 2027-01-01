import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AI, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { Athlete } from '../src/game/athlete';
import type { V3 } from '../src/physics/ball';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

// A ball a player cannot get to is watched, not reached for (`AI.goFor`). MatusGib, 2026-12-23: "players attempt
// to play the ball with unnaturally quick movements but don't reach", a middle under a serve among them.

const DT = 1 / SIM.hz;
const Z = 6;

/** a ball from over the net past a player who stands and watches it: how high (m) and how fast (m/s, on the body) their hands get */
function watch(role: 'MB' | 'L', from: V3, to: V3, time: number, sent: boolean) {
  const s = scene({ seed: 3, touches: 'none' });
  const a = s.athlete(role, 1, { x: 0, z: Z, yaw: 0 });
  const v = new AthleteView(a, makeKit(0, false, 1));
  const { sim } = s;
  const was = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  const most = { up: 0, fast: 0 };
  const see = (u: number) => {
    a.low = 1;
    a.alert = 1;
    a.sent = sent && u >= 0;
    s.step();
    a.interpolate(1);
    sim.ball.interpolate(1, false);
    a.ballPos = sim.ball.active ? sim.ball.rpos : null;
    a.ballVel = sim.ball.active ? sim.ball.state.v : null;
    if (a.ballPos) a.lookAt.copy(a.ballPos);
    v.passZone = sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
    v.passHelp = sim.contact.passHelp(a);
    v.flight = sim.ball.active ? sim.ball.ensurePrediction(sim.env) : null;
    v.update(DT, sim.simTime);
    for (const side of ['L', 'R'] as const) {
      const p = v.rig.bones[`hand${side}`].getWorldPosition(new THREE.Vector3()).sub(a.rpos);
      if (u > 0) {
        most.up = Math.max(most.up, p.y / a.height);
        most.fast = Math.max(most.fast, p.distanceTo(was[side]) / DT);
      }
      was[side].copy(p);
    }
  };
  // (down in the stance first)
  for (let u = -1; u < 0; u += DT) see(u);
  s.send({ from, to, time }, { kind: 'spike', side: -1, athlete: null });
  for (let u = 0; u < time + 0.15; u += DT) see(u);
  return most;
}

describe('a ball a player cannot get to (`AI.goFor`)', () => {
  const spike = { x: -2, y: 2.9, z: 0.3 };

  const serve = { x: 1, y: 3, z: -9.2 };

  it('a serve past a middle at head height is watched: the arms stay down, sent to it or not', () => {
    for (const sent of [false, true]) {
      // before: the hands went up over the shoulders at 15 m/s
      const m = watch('MB', serve, { x: 1.5, y: 1.9, z: Z }, 0.8, sent);
      expect(m.up, `sent ${sent}`).toBeLessThan(0.5);
      expect(m.fast, `sent ${sent}`).toBeLessThan(1);
    }
  });

  it('one at them that is somebody else’s to play is left to them; one of their own is not', () => {
    const at = { x: 0, y: 1.9, z: Z };
    const other = watch('MB', serve, at, 0.8, false);
    expect(other.up).toBeLessThan(0.5);
    expect(other.fast).toBeLessThan(1);
    expect(watch('MB', serve, at, 0.8, true).up).toBeGreaterThan(0.75);
  });

  it('so is a spike at the chest two metres to the side; one within an arm of them is dug', () => {
    for (const side of [-1, 1]) {
      const m = watch('L', spike, { x: side * 2, y: 1.4, z: Z - 0.3 }, 0.3, true);
      expect(m.up, `side ${side}`).toBeLessThan(0.6);
      expect(m.fast, `side ${side}`).toBeLessThan(2.5);
    }
    expect(watch('L', spike, { x: 0.3, y: 1.4, z: Z - 0.3 }, 0.3, true).up).toBeGreaterThan(0.65);
  });

  it('how far out of reach a ball stays (`passGap`): none for one at the platform, the rest of the way for one that goes by', () => {
    const at = (x: number) => {
      const s = scene({ seed: 3, touches: 'none' });
      const a = s.athlete('L', 1, { x: 0, z: Z, yaw: 0 });
      s.send({ from: spike, to: { x, y: 0.7, z: Z - 0.5 }, time: 0.3 }, { kind: 'spike', side: -1, athlete: null });
      return s.sim.contact.passGap(a, 0.5);
    };
    expect(at(0)).toBe(0);
    expect(at(0.5)).toBe(0);
    // (more than a near miss)
    expect(at(2)).toBeGreaterThan(AI.goFor.short);
    // (every step further to the side is one further out of reach)
    expect(at(3) - at(2)).toBeCloseTo(1, 0);
  });

  it('a platform the ball has gone by comes in: nobody stands there with the arms out', () => {
    // (nobody's touch meets the ball: every serve goes by whoever puts the arms out for it)
    let longest = 0;
    let outs = 0;
    for (const x of [-2.5, 0, 2.5]) {
      const s = scene({ seed: 5, touches: 'none' });
      const us = s.team(1, { place: 'receive' });
      s.send({ from: { x: 0, y: 3, z: -9 }, to: { x, y: 0.1, z: 7 }, time: 1.1 }, { kind: 'serve', side: -1, athlete: null });
      s.run(2.6, () => {
        for (const a of us.players.values()) {
          if (a.state !== 'ground' || a.action?.kind !== 'pass') continue;
          outs++;
          longest = Math.max(longest, s.sim.simTime - a.action.t0);
        }
        return false;
      });
    }
    expect(outs).toBeGreaterThan(0);
    // before: 1.2 s
    expect(longest).toBeLessThan(AI.passDrop + 0.25);
  });

  it('one put out far too soon stays out until the ball is there: an early pass, with no second go at it', () => {
    const s = scene({ seed: 5 });
    const us = s.team(1, { place: 'receive' });
    s.send({ from: { x: 0, y: 3, z: -9 }, to: { x: 0, y: 0.1, z: 7 }, time: 1.1 }, { kind: 'serve', side: -1, athlete: null });
    const outs = new Set<unknown>();
    s.run(2, () => {
      for (const [a, b] of us.brains) {
        // (a passer whose timing is this bad, on this ball)
        (b as unknown as { errDraw: number }).errDraw = -8;
        if (a.action?.kind === 'pass') outs.add(a.action);
      }
      return s.touches.length > 0;
    });
    // before: the arms came in with the ball still on its way, went out again, and the pass was on time
    expect(outs.size).toBe(1);
    expect(s.touches[0].ev.grade).toBe('Early');
  });

  it('in play nobody puts the platform out for a ball that goes by them out of reach', () => {
    const outs: { a: Athlete; t0: number; near: number }[] = [];
    const g = headlessGame('rally', 'OH', 21, { autoUser: true });
    const { sim } = g;
    while (sim.simTime < 210) {
      g.frame();
      const { ball } = sim;
      for (const a of sim.athletes) {
        const act = a.action;
        if (a.isUser || act?.kind !== 'pass') continue;
        // (put out on the feet; a dive right after it is the same go at the ball)
        let o = outs.find((q) => q.a === a && act.t0 - q.t0 < 0.5);
        if (!o && a.state !== 'ground') continue;
        if (!o) outs.push((o = { a, t0: act.t0, near: Infinity }));
        if (act.resolved) o.near = 0;
        if (o.near > 0 && ball.active) o.near = Math.min(o.near, sim.contact.passGap(a, 0));
      }
    }
    expect(outs.length).toBeGreaterThan(25);
    // before: one in seven of them here, up to two metres out of reach
    const none = outs.filter((o) => o.near > 0.45);
    expect(none.map((o) => `${o.a.role}${o.a.side} at ${o.t0.toFixed(1)}: ${o.near.toFixed(1)} m`)).toEqual([]);
  }, 30_000);
});
