import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT, MATCH, MINI_RALLY, REFEREE } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { Referees, type RefereeWatch } from '../src/character/referees';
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
      const [a, b] = [refs.first.athlete, refs.second.athlete];
      expect(a.rpos.x * ends).toBeGreaterThan(COURT.postX);
      expect(b.rpos.x * ends).toBeLessThan(-COURT.postX - COURT.padRadius);
      expect(b.rpos.x * ends).toBeGreaterThan(-COURT.postX - 1.5);
      expect(-Math.sin(a.ryaw) * ends).toBeLessThan(-0.95);
      expect(-Math.sin(b.ryaw) * ends).toBeGreaterThan(0.95);
    });

  it('the first referee’s eyes are about 50 cm above the top of the net, men’s and women’s', () => {
    for (const netTop of [COURT.netHeightMen, COURT.netHeightWomen]) {
      const { refs, watch, run } = onCourt();
      watch.netTop = netTop;
      run(0.1);
      const eyes = refs.first.view.rig.bones.head.getWorldPosition(new THREE.Vector3()).y + 0.046 * refs.first.athlete.height;
      expect(eyes - netTop).toBeGreaterThan(0.42);
      expect(eyes - netTop).toBeLessThan(0.58);
    }
  });
});

describe('the second referee moves with the play (24.2)', () => {
  it('stands on the receivers’ side for the serve, and on the blockers’ side for each attack', () => {
    const { refs, watch, run } = onCourt();
    const z = () => refs.second.athlete.rpos.z;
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
      expect(refs.second.athlete.rpos.z).toBeGreaterThan(0.6);
    }
  });

  it('walks: never at a run, never with its back to the court', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    const a = refs.second.athlete;
    let last = a.rpos.clone();
    run(8, (t) => {
      watch.ball = ball(0, 3, Math.sin(t * 2) * 6);
      if (t > 0) expect(a.rpos.distanceTo(last) / DT).toBeLessThan(REFEREE.second.pace + 0.05);
      last = a.rpos.clone();
      expect(-Math.sin(a.ryaw)).toBeGreaterThan(0.7);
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
    expect(refs.second.athlete.rpos.z).toBeLessThan(-0.6);
    refs.call(plain(antenna));
    run(1.8);
    expect(refs.second.athlete.rpos.z).toBeGreaterThan(0.6);
  });

  it('signals standing still, on the side of the fault: never on the walk there', () => {
    const { refs, watch, run } = onCourt();
    watch.live = true;
    watch.ball = ball(0, 3, 6);
    run(1.5);
    expect(refs.second.athlete.rpos.z).toBeLessThan(-0.6);
    watch.live = false;
    refs.call(plain(antenna));
    const hands = () =>
      Math.min(...(['handL', 'handR'] as const).map((b) => refs.second.view.rig.bones[b].getWorldPosition(new THREE.Vector3()).y));
    let raised = 0;
    let last = refs.second.athlete.rpos.z;
    run(3, () => {
      const z = refs.second.athlete.rpos.z;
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
    const before = refs.second.athlete.rpos.x;
    const z = refs.second.athlete.rpos.z;
    watch.people = [{ x: -5.6, z }];
    run(1.5);
    expect(refs.second.athlete.rpos.x).toBeLessThan(before - 0.3);
  });
});

describe('they are drawn only', () => {
  it('take no player’s number: a player’s habits are the same with referees in the hall', () => {
    const before = new Athlete('OH', 1).id;
    new Referees();
    expect(new Athlete('OH', 1).id).toBe(before + 1);
  });
});

describe('the hands', () => {
  const at = (refs: Referees, who: 'first' | 'second', bone: 'handL' | 'handR') =>
    refs[who].view.rig.bones[bone].getWorldPosition(new THREE.Vector3());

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
      const head = refs.first.view.rig.bones.head.getWorldPosition(new THREE.Vector3()).y;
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
