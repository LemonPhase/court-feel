import { MATCH, MINI_RALLY, REFEREE } from '../config';
import type * as THREE from 'three';
import { clamp01, lerp, smooth01 } from '../core/mathx';
import type { FaultSignal, RefereeCall } from '../game/refereeCall';
import type { GameEvents } from '../game/gameEvents';

/**
 * The referees' official hand signals (FIVB Official Volleyball Rules 2025-2028, Diagram 11) as arms, and
 * the order they are shown in (22.2.3). Arms are wrist targets from the shoulder, as an athlete's are
 * (athleteView.ts), in body heights: `out` away from the body's middle on the arm's own side, `up`, `fwd`.
 */

type Vec = [out: number, up: number, fwd: number];

export type HandName = 'flat' | 'four' | 'two' | 'point' | 'loose' | 'hold';

export interface ArmPose {
  w: Vec;
  /** which way the elbow bends, the fingers run and the palm faces */
  pole: Vec;
  fore: Vec;
  palm: Vec;
  hand: HandName;
  /** the wrist is held here in the world instead (a hand on the rail) */
  at?: THREE.Vector3;
}

/** what a referee is showing: the team to serve, the nature of the fault, the player, and the rest of the diagram a game uses */
export type Shown = 'serve' | 'team' | 'nature' | 'player' | 'end' | 'change';

export interface Show {
  signal: Shown;
  /** the half of the court it is made towards */
  side: 1 | -1;
  /** seconds since the fault */
  from: number;
  to: number;
}

type Called = GameEvents['call'];

/**
 * Who shows what after a whistle, and when (s from the fault). The first referee whistles: the team to
 * serve, the fault, the player; the second repeats nothing (22.2.3.1). The second whistles: they show the
 * fault and the player, and then both the team to serve, which is all the first shows (22.2.3.2). A
 * back-row or libero fault is shown by both (22.2.3.3). Where the teams change courts it is all done
 * before they have (they are on the other side as soon as the next ball is set up).
 */
export function callSequence(call: Called): { first: Show[]; second: Show[] } {
  const T = REFEREE.time;
  const first: Show[] = [];
  const second: Show[] = [];
  let t: number = T.react;
  const show = (to: Show[][], signal: Shown, side: 1 | -1, dur: number) => {
    for (const list of to) list.push({ signal, side, from: t, to: t + dur });
    t += dur + T.gap;
  };
  const mine = call.whistle === 'first';
  const both = call.both ? [first, second] : [mine ? first : second];
  if (mine) {
    t += T.look;
    show([first], 'team', call.winner, T.team);
  }
  show(both, 'nature', call.side, T.nature);
  // (at the end of a set the next signals are the ones that matter: the teams are off already)
  if (call.player && !call.over) show([mine ? first : second], 'player', call.side, T.player);
  if (!mine) {
    t += T.pause;
    show([first, second], 'team', call.winner, T.team);
  }
  if (call.over) show([first], 'end', call.winner, T.end);
  if (call.changeCourts) {
    show([first], 'change', call.winner, T.change);
    const until = call.over ? MATCH.timing.setBreak : MINI_RALLY.timing.dead;
    const last = t - T.gap;
    if (last > until) {
      const k = (until - T.react) / (last - T.react);
      for (const s of new Set([...first, ...second])) {
        s.from = T.react + (s.from - T.react) * k;
        s.to = T.react + (s.to - T.react) * k;
      }
    }
  }
  return { first, second };
}

const DOWN: Vec = [0.4, -0.6, -0.7];
const pose = (w: Vec, fore: Vec, palm: Vec, pole: Vec = DOWN, hand: HandName = 'flat'): ArmPose => ({ w, pole, fore, palm, hand });
const mid = (a: Vec, b: Vec, k: number): Vec => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** nothing to show: the arms hang at the sides (a referee does not stand ready as a player does) */
export const HANG = pose([0.022, -0.322, 0.025], [0.05, -1, 0.12], [-1, 0, -0.1], [0.3, 0, -1], 'loose');

/** a hand on the stand's rail, at `at` */
export const onRail = (at: THREE.Vector3): ArmPose => ({
  ...pose([0.02, -0.27, 0.17], [-0.1, -0.35, 1], [0, -1, -0.35], [0.7, -0.1, -0.7], 'hold'),
  at,
});

/** the arm straight out to the side, at the shoulder */
const ASIDE = pose([0.32, 0.015, 0.05], [1, 0.03, 0.15], [0, 0, 1], [0.1, -1, -0.2]);

/** both arms of one signal; null: that arm hangs */
type Arms = { near: ArmPose | null; far: ArmPose | null };
const one = (near: ArmPose): Arms => ({ near, far: null });
const two = (p: ArmPose): Arms => ({ near: p, far: p });

/** the nature of a fault, `t` s into the signal. `near`: the arm on the side of the court the fault was made (guidelines 30.1) */
function nature(signal: FaultSignal, t: number, line: RefereeCall['line']): Arms {
  const k = smooth01(t / 0.6);
  switch (signal) {
    case 'in': // 14: the arm and fingers point at the floor
      return one(pose([0.16, -0.2, 0.2], [0.5, -0.65, 0.55], [0.1, -0.75, -0.6], [0.6, 0.3, -0.7]));
    case 'out': // 15: the forearms up, hands open, palms to the body
      return two(pose([0.035, 0.03, 0.12], [0, 1, 0.02], [0, 0, -1], [0.25, -1, 0.1]));
    case 'touched': {
      // 24: one palm brushes over the fingers of the other, held upright
      const brush = Math.sin(Math.min(t, 0.8) * 2 * Math.PI * 2.2);
      return {
        near: pose([-0.085, 0.0, 0.19], [0, 1, 0.05], [-1, 0, 0.1], [0.7, -0.8, 0]),
        far: pose([-0.02 + 0.03 * brush, 0.115, 0.2], [-1, 0.05, 0.05], [0, -1, 0], [0.9, -0.2, -0.1]),
      };
    }
    case 'catch': // 16: the forearm slowly lifted, palm up
      return one(pose(mid([0.03, -0.17, 0.15], [0.03, 0.0, 0.17], smooth01(t / 0.9)), [0, 0.1, 1], [0, 1, -0.1], [0.3, -0.9, -0.5]));
    case 'double': // 17: two fingers, apart
      return one(pose([0.08, 0.13, 0.13], [0.05, 1, 0.05], [0, 0, 1], [0.5, -0.9, 0], 'two'));
    case 'four': // 18
      return one(pose([0.08, 0.13, 0.13], [0.05, 1, 0.05], [0, 0, 1], [0.5, -0.9, 0], 'four'));
    case 'delay': // 11: eight fingers
      return two(pose([0.06, 0.1, 0.14], [0.05, 1, 0.05], [0, 0, 1], [0.5, -0.9, 0], 'four'));
    case 'toss': // 10: the straight arm lifted, palm up
      return one(pose(mid([0.03, -0.24, 0.18], [0.04, -0.01, 0.31], k), [0, 0.1, 1], [0, 1, -0.1], [0.2, -1, 0]));
    case 'net': // 19: the hand on that side of the net
      return one(pose([0.05, -0.09, 0.28], [0.05, -0.1, 1], [-1, 0, 0], [0.6, -0.8, 0]));
    case 'reach': // 20: the hand over the net, palm down
      return one(pose([-0.02, 0.01, 0.3], [-0.15, 0, 1], [0, -1, 0], [0.8, -0.5, 0]));
    case 'attack': {
      // 21: the forearm comes down, hand open
      const d = smooth01((t - 0.3) / 0.3);
      return one(
        pose(
          mid([0.06, 0.13, 0.1], [0.05, -0.1, 0.23], d),
          mid([0, 1, 0.1], [0, -0.35, 1], d),
          mid([0, 0, 1], [0, -1, -0.3], d),
          [0.6, -0.8, 0],
        ),
      );
    }
    case 'penetration': // 22: to the centre line, or the end line
      return one(
        line === 'end'
          ? pose([0.25, -0.15, 0.12], [1, -0.45, 0.25], [0, -0.6, 0.8], [0.3, 0.3, -1], 'point')
          : pose([-0.03, -0.21, 0.2], [-0.1, -0.8, 0.6], [0, -0.6, -0.8], [0.7, 0.1, -0.7], 'point'),
      );
    case 'block': // 12: both arms straight up, palms forward
      return two(pose([0.02, 0.325, 0.03], [0, 1, 0], [0, 0, 1], [1, 0, 0.1]));
    case 'rotation': {
      // 13: a circle in front with the forefinger
      const a = t * 2 * Math.PI * 1.5;
      return one(
        pose([-0.03 + 0.035 * Math.cos(a), -0.15, 0.2 + 0.035 * Math.sin(a)], [0, -0.95, 0.35], [0, -0.3, -1], [0.7, -0.4, -0.5], 'point'),
      );
    }
  }
}

/**
 * The arms of a signal `t` s after it began. `near` is the arm on the side it is made towards. `to`:
 * the way to the player pointed out, in the body's frame (out on the near arm's side, up, forward).
 */
export function signalArms(signal: Shown, t: number, call: Pick<RefereeCall, 'signal' | 'line'> | null, to: Vec = [0.5, -0.2, 0.8]): Arms {
  switch (signal) {
    case 'serve': {
      // 1: the arm out on the server's side, then the hand goes the way of the serve
      const k = smooth01((t - REFEREE.time.serveOut) / REFEREE.time.serveSweep);
      // (round in front of the body, not through it)
      const w = mid(ASIDE.w, [-0.04, -0.02, 0.15], k);
      w[2] += 0.16 * Math.sin(Math.PI * clamp01(k));
      return one(pose(w, mid(ASIDE.fore, [-1, 0, 0.15], k), mid([0, 0, 1], [0, 0, -1], k), [0.6, -0.9, 0]));
    }
    case 'team': // 2
      return one(ASIDE);
    case 'nature':
      return call ? nature(call.signal, t, call.line) : { near: null, far: null };
    case 'player': {
      // an open hand towards them (never a finger)
      const l = Math.hypot(...to) || 1;
      const d: Vec = [to[0] / l, to[1] / l, to[2] / l];
      return one(pose([d[0] * 0.3, d[1] * 0.3, d[2] * 0.3], d, [0, 1, 0.2], [0.2, -1, 0]));
    }
    case 'end': {
      // 9: the forearms crossed on the chest, hands open
      const p = pose([-0.14, -0.01, 0.12], [-0.55, 0.8, 0.05], [0, 0, -1], [0.7, -0.9, 0]);
      return { near: p, far: { ...p, w: [-0.14, -0.02, 0.155] } };
    }
    case 'change': {
      // 3: one forearm in front and one behind, twisted round the body
      const a = 0.05 * Math.sin(t * 2 * Math.PI * 1.1);
      return {
        near: pose([-0.1 + a, -0.18, 0.15], [-1, 0, 0.1], [0, 0, -1], [0.9, -0.4, -0.2]),
        far: pose([-0.05 - a, -0.2, -0.13], [-1, 0, -0.1], [0, 0, -1], [0.9, -0.3, -0.5]),
      };
    }
  }
}
