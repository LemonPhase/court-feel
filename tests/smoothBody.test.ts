import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHARACTER, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { softReach } from '../src/character/ik';
import { makeKit } from '../src/character/kits';
import { wrapAngle } from '../src/core/mathx';
import { Athlete } from '../src/game/athlete';
import { headlessGame } from './headlessGame';

// How a body gets from one thing to the next (`CHARACTER.turn`, `CHARACTER.limbs`). MatusGib, 2026-12-23: "players seem
// to twitch a lot when looking at the replays", "their entire body rotating last second", "try to get the motion of
// the players to be smoother in between animations and limit hard rotations".

const DT = 1 / SIM.hz;

/** a player told to face somewhere else: how the body is drawn coming round, a step at a time */
function turning(to: (t: number) => number, o: { user?: boolean; seconds?: number; busy?: boolean } = {}) {
  const a = new Athlete('OH', 1);
  a.isUser = !!o.user;
  a.place(0, 5, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const yaws: number[] = [];
  const play: number[] = [];
  for (let t = -0.2; t < (o.seconds ?? 1.5); t += DT) {
    a.sent = !!o.busy;
    a.cmd.faceYaw = t < 0 ? 0 : to(t);
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
    if (t >= 0) {
      yaws.push(v.root.rotation.y);
      play.push(a.ryaw);
    }
  }
  const speed = yaws.slice(1).map((y, i) => wrapAngle(y - yaws[i]) / DT);
  const push = speed.slice(1).map((s, i) => Math.abs(s - speed[i]) / DT);
  return { yaws, play, speed, fastest: Math.max(...speed.map(Math.abs)), hardest: Math.max(...push) };
}

describe('a body turns as a body does (`CHARACTER.turn`)', () => {
  it('it builds the turn up, slows into it, and stops there once: never at full speed in a step', () => {
    for (const busy of [false, true]) {
      const pace = busy ? CHARACTER.turn.quick : CHARACTER.turn.calm;
      for (const to of [0.8, -1.6, 2.8]) {
        const b = turning(() => to, { busy });
        const what = `${to} rad, ${busy ? 'sent to the ball' : 'with time'}`;
        expect(b.fastest, what).toBeLessThan(pace.most + 0.1);
        // (a tenth of a second at least to get to that speed; the play is there in one step, at 1000 rad/s²)
        expect(b.hardest, what).toBeLessThan(Math.min(pace.push * 1.05, 100));
        expect(Math.abs(wrapAngle(b.yaws.at(-1)! - to)), what).toBeLessThan(0.05);
        // (it doesn't go past and come back)
        expect(Math.min(...b.speed.map((s) => s * Math.sign(to))), what).toBeGreaterThan(-0.1);
      }
    }
    // the play itself turns at once: that is what was drawn
    const { play } = turning(() => 2.8);
    expect((play[1] - play[0]) / DT).toBeGreaterThan(CHARACTER.turn.quick.most);
  });

  it('an order taken back a moment later is a start of a turn, not a turn there and back', () => {
    const b = turning((t) => (t < 0.1 ? 1.8 : 0));
    expect(Math.max(...b.play)).toBeGreaterThan(0.8);
    expect(Math.max(...b.yaws)).toBeLessThan(0.4);
  });

  it('one that stands keeps its feet for a little thing: the head and the chest go first', () => {
    const b = turning(() => 0.25);
    expect(b.play.at(-1)!).toBeCloseTo(0.25, 2);
    expect(Math.max(...b.yaws)).toBeLessThan(0.01);
  });

  it('sent to a ball it is round in time to play it: a half turn in about half a second', () => {
    const b = turning(() => Math.PI * 0.95, { busy: true });
    expect(b.yaws.findIndex((y) => y > Math.PI * 0.85) * DT).toBeLessThan(0.65);
  });

  it('yours goes with your camera, to the step', () => {
    const b = turning(() => 2, { user: true });
    b.yaws.forEach((y, i) => expect(Math.abs(wrapAngle(y - b.play[i]))).toBeLessThan(1e-6));
  });
});

describe('from one animation to the next nothing jumps (`CHARACTER.limbs`)', () => {
  it('a leg is never locked straight: it goes easy over the last of its reach', () => {
    const { knee } = CHARACTER.limbs;
    expect(softReach(0.5, 1, knee)).toBe(0.5);
    let was = softReach(knee, 1, knee);
    for (let d = knee; d < 1.3; d += 0.01) {
      const r = softReach(d, 1, knee);
      expect(r).toBeLessThan(1);
      expect(r - was).toBeLessThanOrEqual(0.0101);
      expect(r).toBeGreaterThanOrEqual(was);
      was = r;
    }
  });

  it('put on a new spot between rallies, a player stands there with their feet under them, however far it was', () => {
    for (const far of [0.6, 1.5, 4.4, 9]) {
      const a = new Athlete('MB', 1);
      a.place(0, 5 + far / 2, 0);
      const v = new AthleteView(a, makeKit(0, false, 1));
      const step = (t: number) => {
        a.step(DT, t);
        a.interpolate(1);
        v.update(DT, t);
        v.root.updateMatrixWorld(true);
      };
      let t = 0;
      for (; t < 0.5; t += DT) step(t);
      a.place(far * 0.6, 5 + far / 2 - far * 0.8, 0);
      for (let k = 0; k < 90; k++, t += DT) {
        step(t);
        for (const b of ['footL', 'footR'] as const) {
          const p = v.rig.bones[b].getWorldPosition(new THREE.Vector3());
          const what = `${b}, put ${far} m away, ${(k * DT).toFixed(2)} s after`;
          expect(p.y, what).toBeLessThan(v.rig.dims.ankleY + 0.02);
          expect(Math.hypot(p.x - a.pos.x, p.z - a.pos.z), what).toBeLessThan(0.35);
        }
      }
    }
  });

  // the last ones found, by their moment: a hand past its own shoulder (2, 3, 5, 9), the free arm of a one-hand set (8)
  const moments = [
    [11, 0, 40],
    [2, 33, 40],
    [3, 55, 60],
    [5, 10, 40],
    [8, 48, 54],
    [9, 5, 12],
  ];
  it.each(moments)(
    'in a rally no hand, elbow, shoulder or foot is somewhere else from one frame to the next (rally %i, %i to %i s)',
    (seed, from, to) => {
      const F = 1 / 60;
      const g = headlessGame('rally', 'OH', seed, { autoUser: true });
      const { sim } = g;
      const parts = ['handL', 'handR', 'lowerArmL', 'lowerArmR', 'footL', 'footR'] as const;
      const joints = ['upperArmL', 'upperArmR'] as const;
      type Part = (typeof parts)[number] | (typeof joints)[number];
      const seen = new Map<
        Athlete,
        { v: AthleteView; at: Partial<Record<Part, THREE.Vector3>>; pos: THREE.Vector3; body: THREE.Vector3 }
      >();
      const jumps: string[] = [];
      let spins = 0;
      while (sim.simTime < to) {
        g.frame();
        if (sim.simTime < from) continue;
        const { ball } = sim;
        for (const a of sim.athletes) {
          if (a.isUser) continue;
          let q = seen.get(a);
          if (!q)
            seen.set(a, (q = { v: new AthleteView(a, makeKit(a.team, false, 1)), at: {}, pos: a.pos.clone(), body: new THREE.Vector3() }));
          const { v } = q;
          a.interpolate(1);
          ball.interpolate(1, false);
          a.ballPos = ball.active ? ball.rpos : null;
          a.ballVel = ball.active ? ball.state.v : null;
          a.alert = ball.active && !ball.state.rest ? 1 : 0;
          if (a.gaze) a.lookAt.set(a.gaze.x, a.gaze.y, a.gaze.z);
          v.flight = ball.active ? ball.ensurePrediction(sim.env) : null;
          v.passZone = sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
          v.setZone = sim.contact.handsPoint(a, v.setZone ?? new THREE.Vector3());
          const yaw = v.root.rotation.y;
          v.update(F, sim.simTime);
          v.root.updateMatrixWorld(true);
          // (put somewhere for the next rally, or drawn for the first time)
          const placed = a.pos.distanceTo(q.pos) > 0.25 || !q.at.handL;
          q.pos.copy(a.pos);
          if (!placed && Math.abs(wrapAngle(v.root.rotation.y - yaw)) / F > CHARACTER.turn.dive.most + 0.1) spins++;
          const act = a.action ?? a.lastAction;
          // (the arm that swings at the ball is not held to it)
          const swings = !!act && ['toss', 'windup', 'swing'].includes(act.kind) && (a.action === act || sim.simTime - act.contactT < 0.3);
          const whip = swings ? (a.hand > 0 ? 'R' : 'L') : '-';
          // (nor are the hands of a setter who only just gets there: they are on the ball as it is played, setterBody.test.ts)
          const hands = act?.kind === 'set' || (act?.kind === 'pass' && act.form === 'hands');
          const played = hands && act.resolved && sim.simTime - act.contactT < F;
          const { chest } = v.rig.bones;
          const mid = chest.getWorldPosition(new THREE.Vector3());
          const moved = mid.distanceTo(q.body);
          q.body.copy(mid);
          const say = (b: string, far: number) =>
            jumps.push(`${b} of ${a.role}${a.side} at ${sim.simTime.toFixed(2)}: ${(far * 100).toFixed(0)} cm`);
          for (const b of parts) {
            const p = v.rig.bones[b].getWorldPosition(new THREE.Vector3());
            const far = q.at[b] ? p.distanceTo(q.at[b]) - moved : 0;
            const foot = b.startsWith('foot');
            // (a setter's or a blocker's hands go up at 5 to 8 m/s, and nobody's but a hitter's at 20)
            const most = (foot ? Math.max(10, 3.5 * a.speed) : 20) * F;
            if (!placed && !(!foot && (played || b.endsWith(whip))) && far > most) say(b, far);
            q.at[b] = p;
          }
          for (const b of joints) {
            // (on the chest: a shoulder blade is lifted 10 cm in a tenth of a second at the quickest)
            const p = chest.worldToLocal(v.rig.bones[b].getWorldPosition(new THREE.Vector3()));
            const far = q.at[b] ? p.distanceTo(q.at[b]) : 0;
            if (!placed && !b.endsWith(whip) && !played && far > 3 * F) say(b, far);
            q.at[b] = p;
          }
        }
      }
      expect(spins).toBe(0);
      expect(jumps).toEqual([]);
    },
    30_000,
  );
});
