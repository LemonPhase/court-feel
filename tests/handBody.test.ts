import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { Athlete } from '../src/game/athlete';
import { DT, scene } from './scene';

// A float taken with the hands, as the body shows it (`CHARACTER.fingers`, src/character/fingerMotion.ts). The facts are men's
// film watched frame by frame: FIPAV's coaching reel of the overhand receive, and a coach's hands close up from the front
// (Four Athletes, "Tips for Hand Passing a Volleyball").

const Z = 6.2;
const H = new Athlete('L', 1).height;
/** the ball gets there at this moment (s) */
const T = 1.3;

interface Take {
  /** where the ball is met: to the passer's right (m), up (of their height), ahead of them (m), and how fast it comes (m/s) */
  at: [side: number, up: number, ahead: number];
  speed?: number;
  /** the press comes this long before the ball (s) */
  lead?: number;
  /** still going back as it comes, this fast (m/s) */
  back?: number;
  /** which passer: everyone has habits of their own */
  id?: number;
  watch?: number;
}

/** what a body does, in its own frame (x to its right, y up, z ahead; m), `t` s from the touch */
interface Frame {
  t: number;
  v: AthleteView;
  ball: THREE.Vector3;
  at: (bone: string) => THREE.Vector3;
  way: (bone: string, x: number, y: number, z: number) => THREE.Vector3;
}

function take(d: Take, see: (f: Frame) => void) {
  const s = scene({ seed: 3, dice: { roll: 0.5 } });
  const { sim } = s;
  const a = s.athlete('L', 1, { x: 0, z: Z - (d.back ?? 0) * 0.8, yaw: 0 });
  const v = new AthleteView(a, makeKit(0, false, 1 + (d.id ?? 0)));
  const to = { x: d.at[0], y: d.at[1] * H, z: Z - d.at[2] };
  const from = { x: 1.2, y: 3, z: -8.2 };
  const fly = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / (d.speed ?? 12);
  let sent = false;
  while (sim.simTime < T + (d.watch ?? 0.1)) {
    const t = sim.simTime;
    if (!sent && t >= T - fly) {
      sent = true;
      s.send({ from, to, time: fly }, { kind: 'serve', side: -1, athlete: null });
    }
    if (!a.action && !s.touches.length && t >= T - (d.lead ?? 0.26)) a.startAction('pass', t).form = 'hands';
    a.sent = a.sentHands = sent && t < T + 0.3;
    a.low = t < T ? 1 : 0;
    a.cmd.faceYaw = 0;
    const going = d.back && t > T - 0.8 && !s.touches.length;
    a.cmd.moveZ = going ? 1 : 0;
    if (going) a.vel.set(0, 0, d.back!);
    if (a.action && !a.action.resolved) sim.contact.tryPass(a, a.action);
    s.step();
    a.interpolate(1);
    sim.ball.interpolate(1, false);
    a.ballPos = sim.ball.active ? sim.ball.rpos : null;
    a.ballVel = sim.ball.active ? sim.ball.state.v : null;
    a.alert = 1;
    if (a.ballPos) a.lookAt.copy(a.ballPos);
    v.passZone = sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
    v.setZone = sim.contact.handsPoint(a, v.setZone ?? new THREE.Vector3());
    v.passHelp = sim.contact.passHelp(a);
    v.flight = sim.ball.active ? sim.ball.ensurePrediction(sim.env) : null;
    v.update(DT, sim.simTime);
    v.root.updateMatrixWorld(true);
    const own = (p: THREE.Vector3) => p.set(p.x - a.rpos.x, p.y - a.rpos.y, -(p.z - a.rpos.z));
    const bones = v.rig.bones as Record<string, THREE.Object3D>;
    const touch = s.touches[0];
    see({
      t: touch ? sim.simTime - touch.t : Math.min(sim.simTime - T, -1e-6),
      v,
      ball: own((touch && sim.simTime - touch.t < DT * 1.5 ? touch.ev.point : sim.ball.rpos).clone()),
      at: (b) => own(bones[b]!.getWorldPosition(new THREE.Vector3())),
      way: (b, x, y, z) => {
        const w = new THREE.Vector3(x, y, z).applyQuaternion(bones[b]!.getWorldQuaternion(new THREE.Quaternion()));
        return w.set(w.x, w.y, -w.z);
      },
    });
  }
  return s.touches[0]?.ev;
}
/** the body as the ball is on the hands */
function touch(d: Take, look: (f: Frame) => void) {
  let done = false;
  const e = take({ watch: 0.02, ...d }, (f) => {
    if (f.t < 0 || done) return;
    done = true;
    look(f);
  });
  expect(done, JSON.stringify(d)).toBe(true);
  return e!;
}
const middle = (f: Frame, s: 'L' | 'R') => f.at(`hand${s}`).addScaledVector(f.way(`hand${s}`, 0, -1, 0), f.v.rig.dims.hand * 0.5);

const mid: Take = { at: [0, 1.06, 0.18] };
const low: Take = { at: [0, 0.89, 0.25] };
const short: Take = { at: [0, 0.9, 0.5] };
const deep: Take = { at: [0, 1.17, -0.22] };
const right: Take = { at: [0.4, 0.98, 0.2] };
const left: Take = { at: [-0.4, 0.93, 0.2] };
const hard: Take = { at: [0, 1, 0.2], speed: 16.5 };
const all = [mid, low, short, deep, right, left, hard];

describe('a float taken with the hands: the hands (`CHARACTER.fingers`)', () => {
  it('ten fingers on the ball: both palms behind it and under it, the fingers up and in towards each other, wherever it comes', () => {
    for (const d of all) {
      const e = touch(d, (f) => {
        for (const s of ['L', 'R'] as const) {
          const what = `${s} ${JSON.stringify(d)}`;
          const m = middle(f, s);
          const palm = f.way(`hand${s}`, s === 'L' ? 1 : -1, 0, 0);
          const fingers = f.way(`hand${s}`, 0, -1, 0);
          expect(m.distanceTo(f.ball) - BALL.radius, what).toBeLessThan(0.1);
          expect(palm.angleTo(f.ball.clone().sub(m)), what).toBeLessThan(0.45);
          // (the ball leaves up and forward off them)
          expect(palm.z, what).toBeGreaterThan(0.4);
          expect(palm.y, what).toBeGreaterThan(0.1);
          expect(fingers.y, what).toBeGreaterThan(0.68);
          expect(fingers.x * (s === 'L' ? 1 : -1), what).toBeGreaterThan(0.15);
        }
      });
      expect(e.form).toBe('hands');
    }
  });

  it("no finger is past the other hand's: the thumbs and the first fingers nearly meet, a hand on each side of the ball", () => {
    for (const d of all) {
      take({ ...d, watch: 0.4 }, (f) => {
        if (f.t < -0.12) return;
        const what = `${f.t.toFixed(3)} ${JSON.stringify(d)}`;
        for (const b of ['indexTip', 'thumbTip']) expect(f.at(`${b}R`).x - f.at(`${b}L`).x, `${b} ${what}`).toBeGreaterThan(0);
        expect(middle(f, 'R').x - middle(f, 'L').x, what).toBeGreaterThan(0.1);
      });
      touch(d, (f) => expect(f.at('indexTipR').distanceTo(f.at('indexTipL')), JSON.stringify(d)).toBeLessThan(0.1));
    }
  });

  it('they meet it in one place, in front of the forehead and over it, the eyes on it through them: the legs do the rest', () => {
    for (const d of all) {
      touch(d, (f) => {
        const from = f.ball.clone().sub(f.at('head'));
        const what = JSON.stringify(d);
        expect(from.z, what).toBeGreaterThan(0.15);
        expect(from.y, what).toBeGreaterThan(0.25);
        expect(Math.abs(from.x), what).toBeLessThan(0.05);
        expect(f.way('head', 0, 0, -1).angleTo(from), what).toBeLessThan(0.3);
      });
    }
  });

  it('it is picked up out in front and brought in to the forehead, then the arms go out after it, near straight, the palms forward', () => {
    let early = 0;
    let there = 0;
    // (how straight the bent one of the two gets, and which way the palms face then: some are down again sooner)
    let bent = 9;
    let palms = 0;
    take({ ...mid, watch: 0.3 }, (f) => {
      const out = (middle(f, 'L').distanceTo(f.at('neck')) + middle(f, 'R').distanceTo(f.at('neck'))) / 2;
      if (f.t > -0.08 && f.t < 0) early = Math.max(early, out);
      if (f.t >= 0 && !there) there = out;
      if (f.t < 0.1) return;
      const arms = (['L', 'R'] as const).map((s) => {
        const [a, b, c] = [f.at(`upperArm${s}`), f.at(`lowerArm${s}`), f.at(`hand${s}`)];
        return b.clone().sub(a).angleTo(c.clone().sub(b));
      });
      if (Math.max(...arms) >= bent) return;
      bent = Math.max(...arms);
      palms = Math.min(f.way('handL', 1, 0, 0).z, f.way('handR', -1, 0, 0).z);
    });
    expect(bent).toBeLessThan(0.7);
    expect(palms).toBeGreaterThan(0.4);
    expect(early).toBeGreaterThan(there + 0.03);
  });

  it('nothing jumps, however late the press: the hands come up through the touch, the hips glide', () => {
    for (const d of all)
      for (const lead of [0.05, 0.1, 0.26, 0.45]) {
        const was = new Map<string, THREE.Vector3>();
        take({ ...d, lead, watch: 0.5 }, (f) => {
          for (const [b, most] of [
            ['handL', 18],
            ['handR', 18],
            ['hips', 3.2],
          ] as const) {
            const p = f.at(b);
            const q = was.get(b);
            if (q && f.t > -0.6) expect(p.distanceTo(q) / DT, `${b} ${f.t.toFixed(3)} ${lead} ${JSON.stringify(d)}`).toBeLessThan(most);
            was.set(b, p);
          }
        });
      }
  });
});

describe('a float taken with the hands: the legs and the weight', () => {
  it('the lower the ball, the lower the hips: a deep squat with the trunk up under one at the chin', () => {
    const hips = [1.12, 1.03, 0.95, 0.89].map((up) => {
      let y = 0;
      touch({ at: [0, up, 0.2] }, (f) => {
        y = f.at('hips').y / H;
        const trunk = f.at('neck').sub(f.at('hips'));
        expect(trunk.angleTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(0.5);
      });
      return y;
    });
    for (let i = 1; i < hips.length; i++) expect(hips[i]).toBeLessThan(hips[i - 1]!);
    expect(hips[3]).toBeLessThan(0.42);
  });

  it('the weight is over the feet, one of them ahead: nobody hangs in the air', () => {
    for (const d of [mid, low, short, right, left, hard])
      for (const id of [0, 1, 2, 3])
        touch({ ...d, id }, (f) => {
          const [l, r] = [f.at('footL'), f.at('footR')];
          const over = (f.at('hips').z + f.at('neck').z) / 2;
          const what = `${id} ${JSON.stringify(d)}`;
          expect(Math.abs(l.z - r.z), what).toBeGreaterThan(0.12);
          // (the toes are a good way ahead of the ankle)
          expect(over, what).toBeLessThan(Math.max(l.z, r.z) + 0.2);
          expect(over, what).toBeGreaterThan(Math.min(l.z, r.z) - 0.05);
        });
  });

  it('a short low one: a knee goes down to the floor, the trunk stays up, and he is up again', () => {
    let knee = 9;
    let end = 0;
    take({ ...short, watch: 1.5 }, (f) => {
      if (f.t > 0.2 && f.t < 0.6) {
        knee = Math.min(knee, f.at('shinL').y, f.at('shinR').y);
        expect(
          f
            .at('neck')
            .sub(f.at('hips'))
            .angleTo(new THREE.Vector3(0, 1, 0)),
        ).toBeLessThan(0.5);
      }
      end = f.at('hips').y / H;
    });
    expect(knee).toBeLessThan(0.15);
    expect(end).toBeGreaterThan(0.44);
  });

  it('a ball behind him is taken leaning away, and the front leg comes up off the floor to keep him from falling', () => {
    let up = 0;
    let lean = 0;
    take({ at: [0, 1.15, -0.4], watch: 0.6 }, (f) => {
      if (f.t < 0) return;
      // (how far the one in front is over the one he stands on)
      const [l, r] = [f.at('footL'), f.at('footR')];
      up = Math.max(up, l.z > r.z ? l.y - r.y : r.y - l.y);
      lean = Math.max(lean, f.at('hips').z - f.at('neck').z);
    });
    expect(lean).toBeGreaterThan(0.08);
    expect(up).toBeGreaterThan(0.06);
  });

  it('caught going back under a low one he gets it up, sits down on the floor, and is up again', () => {
    let least = 9;
    let end = 0;
    const e = take({ at: [0, 0.78, 0.16], back: 3.6, watch: 2 }, (f) => {
      if (f.t > 0) least = Math.min(least, f.at('hips').y / H);
      end = f.at('hips').y / H;
    });
    expect(e?.form).toBe('hands');
    expect(least).toBeLessThan(0.15);
    expect(end).toBeGreaterThan(0.4);
  });

  it('the feet stay where they are through the touch', () => {
    for (const d of [mid, right, left, hard]) {
      const from: [THREE.Vector3 | null, THREE.Vector3 | null] = [null, null];
      take({ ...d, watch: 0.12 }, (f) => {
        if (f.t < -0.03) return;
        (['footL', 'footR'] as const).forEach((b, i) => {
          const p = f.at(b).setY(0);
          from[i] ??= p;
          // (the ankle goes over the toes as a heel comes up: all the way for one who goes down to a knee, he is not here)
          expect(p.distanceTo(from[i]!), `${b} ${f.t.toFixed(3)} ${JSON.stringify(d)}`).toBeLessThan(0.08);
        });
      });
    }
  });
});
