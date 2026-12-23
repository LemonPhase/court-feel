import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { headlessGame } from './headlessGame';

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
    const g = headlessGame('rally', 'OPP', 7, { level: 'pro', autoUser: true });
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
