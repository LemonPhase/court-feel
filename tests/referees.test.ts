import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT, MATCH, MINI_RALLY, REFEREE } from '../src/config';
import { Referees, type RefereeWatch } from '../src/character/referees';
import { RefereeWalk } from '../src/character/refereeWalk';
import { callSequence, type Show } from '../src/character/refereeSignals';
import { FAULTS, faultCall, SECOND_MAY_SHOW, type Fault, type RefereeCall } from '../src/game/refereeCall';

/**
 * Where the two referees stand, where the second one goes, and the order of their signals: FIVB Official
 * Volleyball Rules 2025-2028 (22.2.3, 23.1, 24.1, Diagram 11) and the Refereeing Guidelines 2025.
 */

const SIGNAL_ONLY_FIRST = ['serve', 'change'];
const plain = (c: RefereeCall, over = false, changeCourts = false) => ({ ...c, over, changeCourts });
const kill: RefereeCall = { words: 'KILL', signal: 'in', whistle: 'first', both: false, winner: 1, side: -1, player: null };
const antenna: RefereeCall = { ...kill, words: 'ANTENNA', signal: 'out', whistle: 'second', winner: -1, side: 1 };
const names = (s: Show[]) => s.map((x) => x.signal);

describe('the order of the signals (22.2.3)', () => {
  it('the first referee whistles: the team to serve, then the fault; the second repeats nothing', () => {
    const s = callSequence(plain(kill));
    expect(names(s.first)).toEqual(['team', 'nature']);
    expect(s.first[0].side).toBe(1);
    expect(s.first[1].side).toBe(-1);
    expect(s.second).toEqual([]);
  });

  it('the second referee whistles: the fault first, then both show the team to serve together, and the first shows only that', () => {
    const s = callSequence(plain(antenna));
    expect(names(s.second)).toEqual(['nature', 'team']);
    expect(names(s.first)).toEqual(['team']);
    expect(s.first[0].from).toBeCloseTo(s.second[1].from);
    expect(s.first[0].from).toBeGreaterThan(s.second[0].to);
  });

  it('a back-row attack is shown by both, and the player is pointed at last', () => {
    const c = { ...faultCall('BACK-ROW ATTACK', 1), player: {} as never };
    const s = callSequence(plain(c));
    expect(names(s.first)).toEqual(['team', 'nature', 'player']);
    expect(names(s.second)).toEqual(['nature']);
  });

  it('the last rally of a set is followed by end of set, and by change of courts when the teams change', () => {
    expect(names(callSequence(plain(kill, true, true)).first)).toEqual(['team', 'nature', 'end', 'change']);
  });

  it('nothing is shown before the whistle, one signal at a time, and all of it is done before the next serve is whistled', () => {
    for (const fault of Object.keys(FAULTS) as Fault[])
      for (const [over, change] of [
        [false, false],
        [false, true],
        [true, false],
        [true, true],
      ] as const) {
        const s = callSequence(plain({ ...faultCall(fault, 1), player: {} as never }, over, change));
        for (const list of [s.first, s.second]) {
          let t: number = REFEREE.time.react;
          for (const x of list) {
            expect(x.from).toBeGreaterThanOrEqual(t);
            expect(x.to).toBeGreaterThan(x.from);
            t = x.to;
          }
          // (a change of courts is signalled before the teams are on the other side)
          const dead = over ? MATCH.timing.setBreak : MINI_RALLY.timing.dead;
          expect(t, fault).toBeLessThanOrEqual((change ? dead : dead + MINI_RALLY.timing.prepare) + 1e-9);
        }
        for (const x of s.second) if (x.signal === 'nature') expect(SECOND_MAY_SHOW).toContain(FAULTS[fault].signal);
        expect(names(s.second).some((n) => SIGNAL_ONLY_FIRST.includes(n))).toBe(false);
      }
  });
});

const DT = 1 / 60;
function onCourt(ends: 1 | -1 = 1) {
  const refs = new Referees();
  const watch: RefereeWatch = { ball: null, live: false, people: [], ends, netTop: COURT.netHeightMen };
  let t = 0;
  const run = (seconds: number, each?: (t: number) => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      t += DT;
      each?.(i * DT);
      refs.update(DT, t, watch);
    }
  };
  refs.start(1);
  run(0.1);
  return { refs, watch, run };
}
const ball = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('where they stand (23.1, 24.1)', () => {
  for (const ends of [1, -1] as const)
    it(`the first on the stand, the second on the floor by the other post, facing each other (ends ${ends})`, () => {
      const { refs } = onCourt(ends);
      const [a, b] = [refs.first, refs.second];
      expect(a.pos.x * ends).toBeGreaterThan(COURT.postX);
      expect(b.pos.x * ends).toBeLessThan(-COURT.postX - COURT.padRadius);
      expect(b.pos.x * ends).toBeGreaterThan(-COURT.postX - 1.5);
      expect(-Math.sin(a.yaw) * ends).toBeLessThan(-0.95);
      expect(-Math.sin(b.yaw) * ends).toBeGreaterThan(0.95);
    });

  it('the first referee’s eyes are about 50 cm above the top of the net, men’s and women’s', () => {
    for (const netTop of [COURT.netHeightMen, COURT.netHeightWomen]) {
      const { refs, watch, run } = onCourt();
      watch.netTop = netTop;
      run(0.1);
      const eyes = refs.first.rig.bones.head.getWorldPosition(new THREE.Vector3()).y + 0.046 * refs.first.height;
      expect(eyes - netTop).toBeGreaterThan(0.42);
      expect(eyes - netTop).toBeLessThan(0.58);
    }
  });
});

describe('the second referee moves with the play (24.2)', () => {
  it('stands on the receivers’ side for the serve, and on the blockers’ side for each attack', () => {
    const { refs, watch, run } = onCourt();
    const z = () => refs.second.pos.z;
    refs.serveWhistle(1);
    run(2);
    expect(z()).toBeLessThan(-0.6);
    // our serve is over the net: they attack next, we block
    watch.live = true;
    watch.ball = ball(0, 3, -6);
    run(1.5);
    expect(z()).toBeGreaterThan(0.6);
    // ...their attack is dug on our side: they block
    watch.ball = ball(0, 3, 6);
    run(1.5);
    expect(z()).toBeLessThan(-0.6);
  });

  it('watches the net from the blockers’ side while the ball is at it: does not cross before it is over', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, -3);
    run(1.5);
    for (const at of [-0.6, -0.2, 0.2, 0.5]) {
      watch.ball = ball(0, 2.9, at);
      run(0.4);
      expect(refs.second.pos.z).toBeGreaterThan(0.6);
    }
  });

  it('walks: never at a run, never with its back to the court', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    const a = refs.second;
    let last = a.pos.clone();
    run(8, (t) => {
      watch.ball = ball(0, 3, Math.sin(t * 2) * 6);
      // (a brisk walk: a run is from about 2.7 m/s up)
      if (t > 0) expect(a.pos.distanceTo(last) / DT).toBeLessThan(2.6);
      last = a.pos.clone();
      expect(-Math.sin(a.chestYaw), 'the chest is on the court').toBeGreaterThan(0.7);
      expect(-Math.sin(a.walk.yaw), 'the hips open no further than along the net').toBeGreaterThan(0.2);
    });
  });

  it('after a rally goes to the side of the team that receives next; after their own whistle first stands on the side of the fault', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, 6);
    run(1.5);
    watch.live = false;
    refs.call(plain(kill));
    run(4);
    expect(refs.second.pos.z).toBeLessThan(-0.6);
    refs.call(plain(antenna));
    run(1.8);
    expect(refs.second.pos.z).toBeGreaterThan(0.6);
  });

  it('signals standing still, on the side of the fault: never on the walk there', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    // (the serve over, and the attack back)
    watch.ball = ball(0, 3, -6);
    run(1);
    watch.ball = ball(0, 3, 6);
    run(2);
    expect(refs.second.pos.z).toBeLessThan(-0.6);
    watch.live = false;
    refs.call(plain(antenna));
    const hands = () =>
      Math.min(...(['handL', 'handR'] as const).map((b) => refs.second.rig.bones[b].getWorldPosition(new THREE.Vector3()).y));
    let raised = 0;
    let last = refs.second.pos.z;
    run(3, () => {
      const z = refs.second.pos.z;
      // (both hands up beside the head: the ball is out)
      if (hands() > 1.3 && !raised++) {
        expect(z).toBeGreaterThan(0.6);
        expect(Math.abs(z - last) / DT).toBeLessThan(0.3);
      }
      last = z;
    });
    expect(raised).toBeGreaterThan(20);
    // (the walk and all: done before the next serve is whistled)
    const done = callSequence(plain(antenna)).second.at(-1)!.to + REFEREE.time.walk;
    expect(done).toBeLessThanOrEqual(MINI_RALLY.timing.dead + MINI_RALLY.timing.prepare);
  });

  it('steps back out of the way of a player who comes at the post', () => {
    const { refs, watch, run } = onCourt();
    const before = refs.second.pos.x;
    const z = refs.second.pos.z;
    watch.people = [{ x: -5.6, z }];
    run(1.5);
    expect(refs.second.pos.x).toBeLessThan(before - 0.3);
  });
});

describe('how the second referee walks', () => {
  /** in play, the ball over on one side and then on the other: every crossing of the next `n` */
  const crossings = (n: number, each: (refs: Referees, t: number, crossing: number) => void, prepare?: (w: RefereeWatch) => void) => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, -6);
    prepare?.(watch);
    run(2.5);
    for (let k = 0; k < n; k++) {
      watch.ball.z = k % 2 ? -6 : 6;
      run(2.5, (t) => each(refs, t, k));
    }
    return refs;
  };

  it('crosses in three strides, each about as long as a walking step is, not in little side steps', () => {
    const steps = [0, 0, 0, 0];
    let longest = 0;
    let before = -1;
    crossings(4, ({ second: { walk } }, _t, k) => {
      if (before >= 0 && walk.steps > before) {
        steps[k]++;
        longest = Math.max(longest, Math.abs(walk.feet[0].z - walk.feet[1].z));
      }
      before = walk.steps;
    });
    expect(steps).toEqual([3, 3, 3, 3]);
    expect(longest).toBeGreaterThan(0.7);
    expect(longest).toBeLessThan(0.95);
  });

  it('is there and standing still in time for the attack: within a second and a half of the ball coming over', () => {
    const still: number[] = [];
    crossings(4, ({ second }, t, k) => {
      if (!second.walk.standing || Math.abs(second.pos.z) < 0.7) still[k] = t;
    });
    for (const t of still) expect(t).toBeLessThan(1.6);
  });

  it('a foot on the floor stays where it is, one is always on the floor, and they never go through each other', () => {
    const was = [
      { x: 0, z: 0, up: -1 },
      { x: 0, z: 0, up: -1 },
    ];
    crossings(4, ({ second: { walk } }) => {
      const [l, r] = walk.feet;
      expect(Math.min(l.up, r.up), 'never both in the air: a walk').toBe(0);
      // (two shoes side by side are 0.1 m between the ankles)
      expect(Math.hypot(l.x - r.x, l.z - r.z)).toBeGreaterThan(0.11);
      walk.feet.forEach((f, i) => {
        if (f.up === 0 && was[i].up === 0) expect(Math.hypot(f.x - was[i].x, f.z - was[i].z)).toBeLessThan(1e-9);
        was[i] = { x: f.x, z: f.z, up: f.up };
      });
    });
  });

  it('the feet pass each other clear, whatever the distance and however they stood', () => {
    for (const turned of [-0.3, 0, 0.3])
      for (const way of [1, -1])
        for (const far of [0.9, 1.3, 1.6, 1.9, 2.2, 3]) {
          const walk = new RefereeWalk(0.194);
          const yaw = -Math.PI / 2;
          walk.place({ x: 0, z: (far / 2) * way, yaw: yaw - turned });
          for (let i = 0; i < 60 * 5; i++) {
            walk.update(DT, { x: 0, z: (-far / 2) * way, yaw: yaw + turned }, 1);
            const [l, r] = walk.feet;
            expect(Math.hypot(l.x - r.x, l.z - r.z), `${far} m, ${turned}`).toBeGreaterThan(0.125);
          }
          expect(walk.standing).toBe(true);
          expect(walk.steps, `${far} m`).toBeLessThanOrEqual(Math.ceil(far / 0.8) + 1);
        }
  });

  it('as drawn too: the toes of the foot on the floor do not slide', () => {
    const toes = (refs: Referees) =>
      (['footL', 'footR'] as const).map((b) => refs.second.rig.bones[b].localToWorld(new THREE.Vector3(0, 0, -0.1 * refs.second.height)));
    let last: THREE.Vector3[] | null = null;
    let slid = 0;
    let n = 0;
    let up = -1;
    crossings(4, (refs) => {
      const now = toes(refs);
      const { swinging } = refs.second.walk;
      for (const i of [0, 1])
        if (last && swinging !== i && up !== i) {
          slid += Math.hypot(now[i].x - last[i].x, now[i].z - last[i].z) / DT;
          n++;
        }
      last = now;
      up = swinging;
    });
    expect(slid / n).toBeLessThan(0.03);
  });

  it('opens the hips the way they are going, keeps the chest and the eyes on the net, and squares up again', () => {
    let open = 0;
    const refs = crossings(1, ({ second }) => {
      open = Math.max(open, Math.abs(second.walk.yaw - second.yaw));
      const eyes = new THREE.Vector3(0, 0, -1).transformDirection(second.rig.bones.head.matrixWorld);
      expect(eyes.x, 'the face is to the court').toBeGreaterThan(0.75);
    });
    expect(open).toBeGreaterThan(0.6);
    expect(Math.abs(refs.second.walk.yaw - refs.second.yaw)).toBeLessThan(0.35);
  });

  it('stands still while there is nowhere to go: no shuffling on the spot while the ball is played', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, -6);
    run(2.5);
    const before = refs.second.walk.steps;
    run(6, (t) => (watch.ball = ball(Math.sin(t) * 3, 2 + Math.sin(t * 3), -5 + Math.sin(t * 2) * 3)));
    expect(refs.second.walk.steps).toBe(before);
  });

  it('a ball that only looks in on the other side does not send them there and back', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, -6);
    run(2.5);
    const before = refs.second.walk.steps;
    watch.ball = ball(0, 3, 1.1);
    run(0.2);
    watch.ball = ball(0, 3, -1.5);
    run(1);
    expect(refs.second.walk.steps).toBe(before);
  });

  it('sent back half way, turns round in the steps it takes, no foot jumping', () => {
    const walk = new RefereeWalk(0.2);
    const go = (z: number) => ({ x: 0, z, yaw: -Math.PI / 2 });
    walk.place(go(0.8));
    let last = walk.feet.map((f) => ({ x: f.x, z: f.z }));
    for (let i = 0; i < 60 * 12; i++) {
      // (a new mind every 0.7 s, at any point of a step)
      walk.update(DT, go(Math.floor(i / 42) % 2 ? 0.8 : -0.8), 1);
      walk.feet.forEach((f, k) => expect(Math.hypot(f.x - last[k].x, f.z - last[k].z) / DT).toBeLessThan(9));
      expect(walk.speed).toBeLessThan(2.7);
      last = walk.feet.map((f) => ({ x: f.x, z: f.z }));
    }
    for (let i = 0; i < 60 * 3; i++) walk.update(DT, go(0.8), 1);
    expect(walk.standing).toBe(true);
    expect(walk.z).toBeCloseTo(0.8, 2);
  });

  it('at 30 frames a second it is the same walk as at 144', () => {
    const at = (hz: number) => {
      const walk = new RefereeWalk(0.2);
      walk.place({ x: 0, z: 0.8, yaw: -Math.PI / 2 });
      let t = 0;
      while (t < 5 && !(walk.steps > 2 && walk.standing)) {
        walk.update(1 / hz, { x: 0, z: -0.8, yaw: -Math.PI / 2 }, 1);
        t += 1 / hz;
      }
      return { steps: walk.steps, t };
    };
    expect(at(30).steps).toBe(at(144).steps);
    expect(Math.abs(at(30).t - at(144).t)).toBeLessThan(0.15);
  });
});

describe('the hands', () => {
  it('the first referee holds the rail while the ball is in play, and lets go of it to signal', () => {
    const { refs, watch, run } = onCourt();
    const S = REFEREE.stand;
    const rail = new THREE.Vector3(COURT.postX + COURT.refStand.at - S.out, refs.first.floor * (1 + S.rail / S.deck), 0);
    const off = () =>
      (['handL', 'handR'] as const).map((b) => {
        const h = refs.first.rig.bones[b].getWorldPosition(new THREE.Vector3());
        return Math.hypot(h.x - rail.x, h.y - rail.y);
      });
    watch.live = true;
    watch.ball = ball(-2, 3, -6);
    run(1.5);
    for (const d of off()) expect(d, 'the wrist over the rail').toBeLessThan(0.08);
    // (and while the chest turns after the ball)
    watch.ball = ball(2, 3, 7);
    const grip = () => refs.first.rig.bones.handL.getWorldPosition(new THREE.Vector3());
    const was = grip();
    run(1, () => expect(grip().distanceTo(was), 'the hand stays where it holds').toBeLessThan(0.01));
    watch.live = false;
    refs.call(plain(kill));
    run(REFEREE.time.react + REFEREE.time.look + 0.5);
    expect(Math.max(...off())).toBeGreaterThan(0.4);
  });

  it('a hand goes to a signal in about half a second, in one smooth move that stays clear of the body', () => {
    for (const signal of ['out', 'block', 'touched', 'in'] as const) {
      const { refs, run } = onCourt();
      run(1);
      refs.call({ ...plain(kill), signal });
      const show = callSequence({ ...plain(kill), signal }).first.find((x) => x.signal === 'nature')!;
      const path: THREE.Vector3[] = [];
      run(show.to - 0.05, () => path.push(refs.first.rig.bones.handL.getWorldPosition(new THREE.Vector3())));
      const at = Math.round((show.from + 0.55) * 60);
      expect(path[at].distanceTo(path.at(-1)!), `${signal} is there`).toBeLessThan(0.2);
      for (let i = 2; i < path.length; i++) {
        const v = path[i].distanceTo(path[i - 1]) / DT;
        expect(v, `${signal}: no hand moves like a whip`).toBeLessThan(6.5);
        expect(Math.abs(v - path[i - 1].distanceTo(path[i - 2]) / DT), `${signal}: no jerk`).toBeLessThan(1);
      }
      for (const h of path)
        expect(Math.hypot(h.x - refs.first.pos.x, h.z - refs.first.pos.z), `${signal}: outside the trunk`).toBeGreaterThan(0.13);
    }
  });

  it('walking, the arms swing against the legs', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, -6);
    run(2.5);
    watch.ball = ball(0, 3, 6);
    const apart = () => {
      const [l, r] = (['handL', 'handR'] as const).map((b) => refs.second.rig.bones[b].getWorldPosition(new THREE.Vector3()).z);
      return Math.abs(l - r);
    };
    const hanging = apart();
    let n = 0;
    run(1.4, () => {
      const [l, r] = refs.second.walk.feet;
      // (the legs crossed: each hand out on the other side)
      if (l.z - r.z < 0.6) return;
      n++;
      expect(apart() - hanging).toBeGreaterThan(0.15);
    });
    expect(n).toBeGreaterThan(5);
  });

  const at = (refs: Referees, who: 'first' | 'second', bone: 'handL' | 'handR') =>
    refs[who].rig.bones[bone].getWorldPosition(new THREE.Vector3());

  it('the team to serve is shown with the whole arm out to that team’s side, at the shoulder', () => {
    for (const ends of [1, -1] as const)
      for (const winner of [1, -1] as const) {
        const { refs, run } = onCourt(ends);
        const c = plain({ ...kill, winner });
        refs.call(c);
        const team = callSequence(c).first[0];
        run((team.from + team.to) / 2 + 0.2);
        const hands = [at(refs, 'first', 'handL'), at(refs, 'first', 'handR')].sort((p, q) => q.z * winner - p.z * winner);
        expect(hands[0].z * winner).toBeGreaterThan(0.6);
        expect(Math.abs(hands[1].z)).toBeLessThan(0.4);
      }
  });

  it('a ball out raises both hands beside the head; a block fault both above it; a ball in points at the floor', () => {
    const shown = (signal: RefereeCall['signal']) => {
      const { refs, run } = onCourt();
      const c = plain({ ...kill, signal });
      refs.call(c);
      const n = callSequence(c).first[1];
      run((n.from + n.to) / 2 + 0.2);
      const head = refs.first.rig.bones.head.getWorldPosition(new THREE.Vector3()).y;
      return [at(refs, 'first', 'handL').y - head, at(refs, 'first', 'handR').y - head];
    };
    for (const h of shown('out')) expect(Math.abs(h)).toBeLessThan(0.25);
    for (const h of shown('block')) expect(h).toBeGreaterThan(0.25);
    expect(Math.min(...shown('in'))).toBeLessThan(-0.45);
  });

  it('the serve is authorised by an arm that goes from the server’s side across towards the receivers’', () => {
    const { refs, run } = onCourt();
    refs.serveWhistle(1);
    run(REFEREE.time.serveOut);
    const reach = () => Math.max(at(refs, 'first', 'handL').z, at(refs, 'first', 'handR').z);
    expect(reach()).toBeGreaterThan(0.6);
    run(REFEREE.time.serveSweep);
    expect(reach()).toBeLessThan(0.3);
  });
});
