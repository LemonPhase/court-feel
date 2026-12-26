import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BALL } from '../src/config';
import { ServerBrain } from '../src/ai/server';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { Athlete } from '../src/game/athlete';
import { headlessGame } from './headlessGame';

// Floats taken with the hands in rallies, every one of them as it is drawn: on the run, late, low, a step off. A passer standing
// ready in front of a ball that comes to them (handBody.test.ts) had none of this wrong while in rallies the hands went up through
// each other and over the eyes, turned over in a frame, let the ball through at the touch, and the passer sat on nothing after a low
// one (2026-12-25: 60, 33, 19 and 5 of 68).

const FRAME = 1 / 60;
type Side = 'L' | 'R';
const SIDES: Side[] = ['L', 'R'];

/** a frame of a body */
interface Look {
  t: number;
  /** each hand: from the wrist to the fingertips, and how it is turned */
  hand: Record<Side, { line: THREE.Vector3[]; turn: THREE.Quaternion }>;
  /** how far each palm is off the ball's skin, behind it (m) */
  off: number[];
  /** how near a hand is to the line from the eyes to the ball (m) */
  sight: number;
  /** how far the middle of the weight is behind the last thing on the floor (m); none in the air */
  behind: number | null;
  /** how high the hips are, of their height */
  hips: number;
}
interface Taken {
  what: string;
  t: number;
  looks: Look[];
}

function look(v: AthleteView, a: Athlete, ball: THREE.Vector3, t: number): Look {
  const bones = v.rig.bones as Record<string, THREE.Object3D>;
  const d = v.rig.dims;
  v.root.updateWorldMatrix(true, true);
  const at = (b: string) => bones[b]!.getWorldPosition(new THREE.Vector3());
  const turn = (b: string) => bones[b]!.getWorldQuaternion(new THREE.Quaternion());
  const hand = (s: Side) => {
    const fingers = new THREE.Vector3(0, -1, 0).applyQuaternion(turn(`hand${s}`));
    return { line: [0, 0.25, 0.5, 0.75, 1].map((k) => at(`hand${s}`).addScaledVector(fingers, d.hand * k)), turn: turn(`hand${s}`) };
  };
  const hands = { L: hand('L'), R: hand('R') };
  const off = SIDES.map((s) => {
    const palm = new THREE.Vector3(s === 'L' ? 1 : -1, 0, 0).applyQuaternion(hands[s].turn);
    return (
      ball
        .clone()
        .sub(at(`hand${s}`))
        .dot(palm) -
      BALL.radius -
      d.palmThick
    );
  });
  const eyes = at('head').add(new THREE.Vector3(0, 0.09, 0).applyQuaternion(turn('head')));
  const way = ball.clone().sub(eyes).normalize();
  const near = [...hands.L.line, ...hands.R.line].map((p) => {
    const from = p.clone().sub(eyes);
    const along = from.dot(way);
    return along > 0.05 && along < 0.45 ? from.addScaledVector(way, -along).length() : 9;
  });
  // the middle of the weight (Winter's shares of a body), along the way they face
  const ahead = (p: THREE.Vector3) => -Math.sin(a.yaw) * p.x - Math.cos(a.yaw) * p.z;
  const mean = (b: string) => at(`${b}L`).lerp(at(`${b}R`), 0.5);
  let weight = 0.497 * ahead(mean('upperArm').lerp(mean('thigh'), 0.5)) + 0.081 * ahead(at('head'));
  const on: number[] = [];
  for (const s of SIDES) {
    weight +=
      0.028 * ahead(at(`upperArm${s}`).lerp(at(`lowerArm${s}`), 0.436)) + 0.022 * ahead(at(`lowerArm${s}`).lerp(at(`hand${s}`), 0.682));
    weight += 0.1 * ahead(at(`thigh${s}`).lerp(at(`shin${s}`), 0.433)) + 0.061 * ahead(at(`shin${s}`).lerp(at(`foot${s}`), 0.606));
    const foot = (z: number) => new THREE.Vector3(0, z < 0 ? -d.ankleY : 0, z).applyQuaternion(turn(`foot${s}`)).add(at(`foot${s}`));
    if (at(`shin${s}`).y < 0.13) on.push(ahead(at(`shin${s}`)));
    if (foot(-0.19).y < 0.08) on.push(ahead(foot(-0.19)));
    if (at(`foot${s}`).y < d.ankleY + 0.06) on.push(ahead(foot(0.05)));
  }
  return {
    t,
    hips: at('hips').y / a.height,
    hand: hands,
    off,
    sight: Math.min(...near),
    behind: on.length ? Math.min(...on) - weight : null,
  };
}

/** every float the hands take in the first `seconds` of a rally drill, each server floating it (standing and jumping by turns) */
function taken(seed: number, seconds: number): Taken[] {
  const out: Taken[] = [];
  const open: (Taken & { a: Athlete })[] = [];
  const views = new Map<Athlete, { v: AthleteView; looks: Look[] }>();
  let over = Infinity;
  const g = headlessGame('rally', 'L', seed, {
    autoUser: true,
    watch: {
      contact: (e) => {
        const t = g.sim.simTime;
        if (e.kind !== 'pass' && e.kind !== 'dig') return;
        over = Math.min(over, t + 1.2);
        if (e.form !== 'hands') return;
        const what = `${seed}: ${e.athlete.role} at ${t.toFixed(2)} s, ${((e.point.y - e.athlete.pos.y) / e.athlete.height).toFixed(2)} up, ${e.grade}`;
        open.push({ what, t, a: e.athlete, looks: [] });
      },
    },
  });
  const { sim } = g;
  // (a player's habits go by their number: the same in this rally whatever was played before it)
  sim.athletes.forEach((a, i) => Object.assign(a, { id: i + 1 }));
  while (sim.simTime < seconds) {
    g.frame();
    const { ball, simTime: now } = sim;
    ball.interpolate(1, false);
    for (const a of sim.athletes) {
      // (the passers)
      if (a.role !== 'OH' && a.role !== 'L') continue;
      const seen = views.get(a) ?? { v: new AthleteView(a, makeKit(a.team, false, 1)), looks: [] };
      views.set(a, seen);
      const { v, looks } = seen;
      a.interpolate(1);
      a.ballPos = ball.active ? ball.rpos : null;
      a.ballVel = ball.active ? ball.state.v : null;
      v.flight = ball.active ? ball.ensurePrediction(sim.env) : null;
      v.passHelp = sim.contact.passHelp(a);
      v.passZone = sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
      v.setZone = sim.contact.handsPoint(a, v.setZone ?? new THREE.Vector3());
      if (a.gaze) a.lookAt.set(a.gaze.x, a.gaze.y, a.gaze.z);
      else if (ball.active) a.lookAt.copy(ball.rpos);
      a.alert = ball.active && !ball.state.rest ? 1 : 0;
      v.netTop = sim.env.netTop;
      v.update(FRAME, now);
      looks.push(look(v, a, ball.rpos, now));
      if (looks.length > 75) looks.shift();
    }
    for (const o of open.splice(0)) {
      if (now < o.t + 0.6) open.push(o);
      else out.push({ what: o.what, t: o.t, looks: views.get(o.a)!.looks.map((l) => ({ ...l, t: l.t - o.t })) });
    }
    if (now > over) {
      over = Infinity;
      g.mode.restartRep();
    }
  }
  return out;
}

describe('floats taken with the hands in rallies, as they are drawn', () => {
  beforeEach(() => {
    const serve = ServerBrain.prototype.serve;
    let turn = 0;
    vi.spyOn(ServerBrain.prototype, 'serve').mockImplementation(function (this: ServerBrain, ...[t, x]: Parameters<typeof serve>) {
      return serve.call(this, t, x, turn++ % 2 ? 'jumpFloat' : 'float');
    });
  });
  afterEach(() => void vi.restoreAllMocks());

  it.each([
    [1, 4],
    [13, 4],
    [14, 4],
  ])('hands up on their own sides, the ball on the palms, the weight over the feet (rally %i)', { timeout: 60_000 }, (seed, least) => {
    const all = taken(seed, 50);
    expect(all.length).toBeGreaterThanOrEqual(least);
    for (const { what, looks } of all) {
      const during = (from: number, to: number) => looks.filter((l) => l.t >= from && l.t < to);
      for (const l of during(-0.45, 0.05)) {
        const apart = Math.min(...l.hand.L.line.flatMap((p) => l.hand.R.line.map((q) => p.distanceTo(q))));
        expect(apart, `${what}, ${l.t.toFixed(3)} s: the hands are not in each other`).toBeGreaterThan(0.06);
      }
      // (they come up past the line from the eyes to the ball, they do not stay in it)
      const hidden = during(-0.6, -0.1).filter((l) => l.sight < 0.06).length;
      expect(hidden, `${what}: frames with a hand over the eyes`).toBeLessThan(3);
      looks.slice(1).forEach((l, i) => {
        for (const s of SIDES)
          expect(
            l.hand[s].turn.angleTo(looks[i].hand[s].turn),
            `${what}, ${l.t.toFixed(3)} s: the ${s} hand turns in a frame`,
          ).toBeLessThan(0.8);
      });
      // the ball is on both palms from the touch on, not over them and not through them
      for (const l of during(0, 0.045))
        for (const off of l.off) {
          expect(off, `${what}, ${l.t.toFixed(3)} s: off the palm`).toBeLessThan(0.03);
          expect(off, `${what}, ${l.t.toFixed(3)} s: through the palm`).toBeGreaterThan(-0.02);
        }
      // (stopped on the foot that came down last, not a stride short of it, and he does not sink back behind it)
      const behind = (from: number, to: number) => Math.max(...during(from, to).map((l) => l.behind ?? -1));
      expect(behind(0, 0.05), `${what}: how far the weight is behind the feet at the touch`).toBeLessThan(0.2);
      expect(behind(0.05, 0.6), `${what}: and after it`).toBeLessThan(0.15);
      // (he comes up out of a squat, or goes on down to the floor: nobody stays sitting on nothing)
      const sits = during(0.3, 0.6).filter((l) => l.hips > 0.36 && l.hips < 0.44).length;
      expect(sits, `${what}: frames sitting on nothing`).toBeLessThan(9);
    }
  });
});
