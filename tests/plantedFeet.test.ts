import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

/** a sole's ends, as drawn */
interface Sole {
  toe: THREE.Vector3;
  heel: THREE.Vector3;
}

/** an end of a sole this near the floor (m) is on it; one that moves faster than this along it (m/s) slides */
const ON = 0.006;
const SLIDE = 0.45;
/** a player with both soles higher than this (m) hangs in the air: a split step's hop is lower */
const HANGS = 0.08;

function soles(v: AthleteView): Sole[] {
  const { footLen, heel, ankleY } = v.rig.dims;
  return (['footL', 'footR'] as const).map((b) => {
    const at = (z: number) => v.rig.bones[b].localToWorld(new THREE.Vector3(0, -ankleY, z));
    return { toe: at(heel - footLen), heel: at(heel) };
  });
}

/** what the soles did, frame by frame: how often one was on the floor, slid on it, and went through it */
class Feet {
  frames = 0;
  down = 0;
  slid = 0;
  low = Infinity;
  /** the longest both feet hung in the air (s), and how long they have now */
  longest = 0;
  private hung = 0;
  private was: Sole[] | null = null;

  see(v: AthleteView, dt: number): void {
    const now = soles(v);
    const was = this.was;
    this.was = now;
    if (!was) return;
    this.hung = now.every((s) => Math.min(s.toe.y, s.heel.y) > HANGS) ? this.hung + dt : 0;
    this.longest = Math.max(this.longest, this.hung);
    now.forEach((s, i) => {
      this.frames++;
      this.low = Math.min(this.low, s.toe.y, s.heel.y);
      let [down, slid] = [false, false];
      for (const end of ['toe', 'heel'] as const) {
        const [a, b] = [was[i][end], s[end]];
        if (a.y > ON || b.y > ON) continue;
        down = true;
        if (Math.hypot(b.x - a.x, b.z - a.z) > SLIDE * dt) slid = true;
      }
      if (down) this.down++;
      if (slid) this.slid++;
    });
  }

  /** put somewhere else, or off its feet: the next frame starts afresh */
  lose(): void {
    this.was = null;
    this.hung = 0;
  }
}

type Move = (a: Athlete, t: number) => void;

/** an AI player on our court doing `move`, drawn at 60 frames a second; the first half second is not looked at */
function watch(seconds: number, move: Move, from: [x: number, z: number, yaw: number] = [0, 6, 0]): Feet {
  const a = new Athlete('OH', 1);
  a.place(...from);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const feet = new Feet();
  let t = 0;
  while (t < seconds) {
    for (let k = 0; k < 2; k++) {
      t += 1 / SIM.hz;
      a.alert = 1;
      move(a, t);
      a.step(1 / SIM.hz, t);
    }
    a.interpolate(1);
    v.update(1 / 60, t);
    if (t > 0.5) feet.see(v, 1 / 60);
  }
  return feet;
}

/** go this way at this share of a run, facing `yaw` */
const go =
  (x: number, z: number, yaw = 0, sprint = false): Move =>
  (a) => {
    a.cmd.moveX = x;
    a.cmd.moveZ = z;
    a.cmd.faceYaw = yaw;
    a.cmd.sprint = sprint;
  };
/** one, then the other, turn and turn about, each for `every` s */
const turnAbout =
  (every: number, ...moves: Move[]): Move =>
  (a, t) =>
    moves[Math.floor(t / every) % moves.length](a, t);

describe('a foot on the floor stays where it is (CHARACTER.gait)', () => {
  // (how much of the time a foot is on the floor at least: a body that skates or floats does not pass)
  it.each<[string, number, Move, number, [number, number, number]?]>([
    ['walking', 4, go(0, -0.4), 0.5, [0, 8, 0]],
    ['running', 2, go(0, -1), 0.25, [0, 11, 0]],
    ['sprinting', 1.6, go(0, -1, 0, true), 0.2, [0, 13, 0]],
    ['walking backwards', 4, go(0, 0.4), 0.5, [0, 3, 0]],
    ['running on the diagonal', 2, go(0.7, -0.7), 0.25, [-4, 11, 0]],
    ['side-stepping', 2, go(1, 0), 0.4, [-4, 6, 0]],
    ['starting and stopping', 8, turnAbout(0.7, go(0, -1), go(0, 0), go(0, 1), go(0, 0)), 0.4],
    ['starting and stopping sideways', 8, turnAbout(0.7, go(1, 0), go(0, 0), go(-1, 0), go(0, 0)), 0.4],
    ['turning straight back', 8, turnAbout(0.8, go(0, -1), go(0, 1)), 0.25],
    ['running round a corner', 6, turnAbout(0.6, go(0, -1, 0), go(1, 0, -Math.PI / 2), go(0, 1, Math.PI), go(-1, 0, Math.PI / 2)), 0.25],
    ['turning round on the spot', 6, turnAbout(1, go(0, 0, 0), go(0, 0, 1.6), go(0, 0, Math.PI), go(0, 0, -1.6)), 0.6],
    ['looking about', 6, (a, t) => go(0, 0, 0.8 * Math.sin(3 * t))(a, t), 0.6],
  ])('%s', (_, seconds, move, down, from) => {
    const f = watch(seconds, move, from);
    expect(f.down / f.frames).toBeGreaterThan(down);
    expect(f.slid / f.down).toBeLessThan(0.01);
    expect(f.low).toBeGreaterThan(-0.008);
  });

  it('nor does one slide in a rally, whoever it is and whatever they do on their feet, and nobody hangs in the air between two steps', () => {
    const g = headlessGame('rally', 'OPP', 1, { level: 'pro', autoUser: true });
    const all = new Map<Athlete, { v: AthleteView; feet: Feet; x: number; z: number }>();
    while (g.sim.simTime < 90) {
      g.frame();
      const { ball } = g.sim;
      ball.interpolate(1, false);
      for (const a of g.sim.athletes) {
        a.interpolate(1);
        a.alert = ball.active && !ball.state.rest ? 1 : 0;
        if (a.gaze) a.lookAt.set(a.gaze.x, a.gaze.y, a.gaze.z);
        else a.lookAt.copy(ball.rpos);
        const o = all.get(a) ?? { v: new AthleteView(a, makeKit(0, false, 1)), feet: new Feet(), x: a.pos.x, z: a.pos.z };
        all.set(a, o);
        o.v.netTop = g.sim.env.netTop;
        o.v.update(1 / 60, g.sim.simTime);
        // (put on a spot between rallies, it did not run there)
        if (a.state !== 'ground' || Math.hypot(a.pos.x - o.x, a.pos.z - o.z) > 0.25) o.feet.lose();
        else o.feet.see(o.v, 1 / 60);
        [o.x, o.z] = [a.pos.x, a.pos.z];
      }
    }
    const sum = (k: 'down' | 'slid' | 'frames') => [...all.values()].reduce((n, o) => n + o.feet[k], 0);
    expect(sum('down') / sum('frames')).toBeGreaterThan(0.5);
    expect(sum('slid') / sum('down')).toBeLessThan(0.01);
    expect(Math.min(...[...all.values()].map((o) => o.feet.low))).toBeGreaterThan(-0.012);
    // (a run's own flight is about 0.12 s)
    expect(Math.max(...[...all.values()].map((o) => o.feet.longest))).toBeLessThan(0.2);
  }, 30000);
});

/** what the ankles did, 60 frames a second */
interface Leg {
  speed: number;
  /** off the floor */
  up: boolean;
}

/** in mid-swing a foot stops dead for a frame, or is thrown on by one: how often it is suddenly less than `least` of its speed, or over 1/`least` of it */
const jerks = (legs: Leg[], least = 0.6) =>
  legs.filter((l, i) => {
    const [a, b] = [legs[i - 1]?.speed ?? 0, legs[i + 1]?.speed ?? 0];
    return (Math.min(a, b) > 4 && l.speed < least * Math.min(a, b)) || l.speed > Math.max(a, b, 4) / least;
  }).length;

/** your player, from `from` s on running this way with the look ahead; `pass`: the ball is on their arms at 0. Each foot's frames, from the start of the run on */
function run(x: number, z: number, o: { pass: boolean; from?: number; sprint?: boolean }) {
  const s = scene({ seed: 3, dice: { roll: 0.6 } });
  const a = s.athlete('OH', 1, { x: -2.5 * Math.sign(x), z: z < 0 ? 7 : 3.5, yaw: 0 }, { user: true });
  const v = new AthleteView(a, makeKit(0, true, 1));
  const { sim } = s;
  const [T, fly, from] = [1, 0.35, o.from ?? 0];
  const legs: Leg[][] = [[], []];
  const was = [new THREE.Vector3(), new THREE.Vector3()];
  let sent = false;
  while (sim.simTime < T + from + 1.3) {
    for (let k = 0; k < 2; k++) {
      const t = sim.simTime;
      if (o.pass && !sent && t >= T - fly) {
        sent = true;
        const to = { x: a.pos.x + 0.05, y: 0.75, z: a.pos.z - 0.45 };
        const up = 3 - BALL.gravity * fly;
        const start = { x: to.x, y: to.y + up * fly + 0.5 * BALL.gravity * fly * fly, z: to.z - 14 * fly };
        s.send({ from: start, to, time: fly }, { kind: 'serve', side: -1, athlete: null });
      }
      if (o.pass && !a.action && !s.touches.length && t >= T - 0.2) a.startAction('pass', t);
      if (a.action && !a.action.resolved) sim.contact.tryPass(a, a.action);
      const on = t >= T + from;
      const n = Math.hypot(x, z);
      Object.assign(a.cmd, { moveX: on ? x / n : 0, moveZ: on ? z / n : 0, sprint: on && !!o.sprint, faceYaw: 0 });
      s.step();
    }
    a.interpolate(1);
    sim.ball.interpolate(1, false);
    a.ballPos = sim.ball.active ? sim.ball.rpos : null;
    a.ballVel = sim.ball.active ? sim.ball.state.v : null;
    v.passZone = sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
    v.update(1 / 60, sim.simTime);
    v.root.updateMatrixWorld(true);
    (['footL', 'footR'] as const).forEach((b, i) => {
      const p = v.rig.bones[b].getWorldPosition(new THREE.Vector3());
      if (sim.simTime > T + from) legs[i].push({ speed: 60 * p.distanceTo(was[i]), up: p.y > v.rig.dims.ankleY + 0.04 });
      was[i].copy(p);
    });
  }
  expect(s.touches.length).toBe(o.pass ? 1 : 0);
  return legs;
}

describe('a foot in the air goes where it is going (CHARACTER.footing)', () => {
  const ways: [string, number, number][] = [
    ['ahead', 0.01, -1],
    ['to the right on the diagonal', 1, -1],
    ['to the left on the diagonal', -1, -1],
    ['back on the diagonal', 1, 1],
    ['to the side', 1, 0],
  ];

  it.each(ways)('at a sprint %s no foot stops in mid-swing as the other one leaves the floor', (_, x, z) => {
    // (before: once a step, for one frame, from 9 m/s to 1)
    for (const legs of run(x, z, { pass: false, sprint: true })) expect(jerks(legs)).toBe(0);
  });

  it.each(ways)('you pass and run off %s: the legs run at once, the pass does not hold them', (_, x, z) => {
    // (MatusGib, 2026-12-24: "after you receive a ball and you sprint and move diagonally, your legs kind of just twitch".
    // The feet were kept for the pass until the arms had finished it, and pulled along behind a body at 5 m/s)
    for (const from of [0.05, 0.3])
      for (const sprint of [true, false]) {
        const both = run(x, z, { pass: true, from, sprint });
        for (const legs of both) {
          expect(jerks(legs)).toBeLessThanOrEqual(1);
          // (a stride each and back on the floor, twice, in 1.3 s)
          expect(legs.filter((l, i) => l.up && !legs[i - 1]?.up).length).toBeGreaterThanOrEqual(2);
        }
      }
  });
});
