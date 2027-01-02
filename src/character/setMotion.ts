import { CHARACTER } from '../config';
import { clamp01, hash01, lerp, smooth01, smoothstep, spread2 } from '../core/mathx';

/**
 * The hand set's timing, as the body shows it (issue #132; the numbers are `CHARACTER.set`). Pure:
 * the animator (athleteView.ts) asks where in the set the body is, and how this set differs from the
 * last one, and puts the hands, the trunk and the legs there.
 *
 * A set, as film has it (the papers are named at `CHARACTER.set.rise`, `send` and `fall`): one movement, not a window, a wait and a shove.
 *  1. the hands come up from the chin, open, and go on up into the ball all the while it comes down, the elbows opening and the wrists
 *     bending back as they near it (some setters are up early and have less of a way to go);
 *  2. the ball pushes them back a little: it sinks into the fingers, which close in round it, and the wrists give;
 *  3. legs, arms and then wrists go through it along the way it is to go, the hands parting as it leaves: forward and up for a front
 *     set, up over the head with the back arched for a back set, short for a quick;
 *  4. the arms fold at the elbows and come down, let go of and not put down.
 */

/** the hands' part of a touch over the forehead: a set's, or a first ball's (`CHARACTER.fingers`) */
export type HandTouch = typeof CHARACTER.set | typeof CHARACTER.fingers;

/** how this set differs from every other: each value is a share (-1..1) of its range in `CHARACTER.set.vary` */
export interface SetStyle {
  raise: number;
  sit: number;
  hold: number;
  high: number;
  spread: number;
  wrist: number;
  /** which arm trails, and by how much (-1: the left by the whole of `vary.lag`, 1: the right) */
  lag: number;
  rise: number;
  lean: number;
  /** how far the arms go after the ball, and how quickly they come down */
  reach: number;
  relax: number;
  /** one hand finishing higher than the other (+: the right) */
  uneven: number;
  /** the arms' way down: wider or narrower, higher or lower than the book */
  downOut: number;
  downUp: number;
  /** the trunk at the finish: turned after the ball a little, tipped to one side */
  twist: number;
  tilt: number;
  /** this setter's window: higher or lower than the book (a habit, the same every set) */
  window: number;
  /** this setter's elbows: wider or narrower (a habit) */
  elbows: number;
  /** this setter's hands come up to the ball from further down, or are up early (a habit) */
  sweep: number;
}

/**
 * The style of the set `athlete` starts at `t0` (s): a setter's habits (from their id alone) and
 * this set's own variation (from the moment too). Written into `out`.
 */
export function setStyle(athlete: number, t0: number, out: SetStyle): SetStyle {
  // a set started in the same frame is the same set: time in whole milliseconds
  const ms = Math.round(t0 * 1000);
  out.raise = spread2(athlete, ms, 1);
  out.sit = spread2(athlete, ms, 2);
  out.hold = hash01(athlete, ms, 3);
  out.high = spread2(athlete, ms, 4);
  out.spread = spread2(athlete, ms, 5);
  out.wrist = spread2(athlete, ms, 6);
  out.lag = spread2(athlete, ms, 7);
  out.rise = spread2(athlete, ms, 8);
  out.lean = spread2(athlete, ms, 9);
  out.reach = spread2(athlete, ms, 12);
  out.relax = spread2(athlete, ms, 13);
  out.uneven = spread2(athlete, ms, 14);
  out.downOut = spread2(athlete, ms, 15);
  out.downUp = spread2(athlete, ms, 16);
  out.twist = spread2(athlete, ms, 17);
  out.tilt = spread2(athlete, ms, 18);
  // habits: the same for every set this athlete makes
  out.window = spread2(athlete, 0, 10);
  out.elbows = spread2(athlete, 0, 11);
  out.sweep = spread2(athlete, 0, 19);
  return out;
}

export function newSetStyle(): SetStyle {
  return {
    raise: 0,
    sit: 0,
    hold: 0.5,
    high: 0,
    spread: 0,
    wrist: 0,
    lag: 0,
    rise: 0,
    lean: 0,
    reach: 0,
    relax: 0,
    uneven: 0,
    downOut: 0,
    downUp: 0,
    twist: 0,
    tilt: 0,
    window: 0,
    elbows: 0,
    sweep: 0,
  };
}

/** what the way the ball left the hands says about the push */
export interface SetPush {
  /** 0..1 how far behind the setter the ball went (1: a back set straight back) */
  back: number;
  /** 0..1 how hard the push was: a quick's 0, a high ball to the outside's 1 */
  long: number;
  /** how far the hands go (m) and how long it takes them (s) */
  reach: number;
  time: number;
}

/**
 * The push for a ball that left the hands at `speed` m/s, `fwd` of its direction towards where the
 * setter faces (-1..1, negative behind).
 */
export function setPush(fwd: number, speed: number, style: SetStyle, out: SetPush, S: HandTouch = CHARACTER.set): SetPush {
  out.back = smoothstep(0.05, 0.5, -fwd);
  out.long = clamp01((speed - S.slow) / (S.fast - S.slow));
  out.reach = lerp(S.reach[0], S.reach[1], out.long) * (1 + CHARACTER.set.vary.reach * style.reach);
  if ('backReach' in S) out.reach *= lerp(1, S.backReach, out.back);
  out.time = lerp(S.push[0], S.push[1], out.long);
  return out;
}

/** how the body turns with a set that does not go where the setter faces (`CHARACTER.set.turn`) */
export interface SetTurn {
  /** how far (rad, + to the left) the shoulders come round from the way the setter stood */
  yaw: number;
  /** -1..1 how much of the set is to the side of the body as it was (+ to the left): what the trunk leans after */
  side: number;
}

/**
 * The turn for a set that goes `left` and `ahead` of the setter (any length; behind: `ahead` < 0),
 * `flat` (0..1) of its speed along the floor. In front and to the side the chest comes round to face
 * it. Behind, it is the back that turns to it ("the body rotates in the direction of the set and
 * the back now faces the target"): the other way round, so nobody spins through the ball. `air`: with
 * nothing to push off, the body comes round less.
 */
export function setTurn(left: number, ahead: number, flat: number, air: boolean, out: SetTurn): SetTurn {
  const T = CHARACTER.set.turn;
  const to = Math.atan2(left, ahead);
  const off = Math.abs(to) <= T.behind ? to : to - Math.PI * Math.sign(to);
  const some = smoothstep(T.flat[0], T.flat[1], flat);
  const most = air ? T.most[1] : T.most[0];
  const turn = Math.min(most, Math.max(0, Math.abs(off) - T.free) * T.share);
  out.yaw = Math.sign(off) * turn * some;
  out.side = Math.sin(to) * some;
  return out;
}

/**
 * 0..1 how much of that turn is done. Yours: `load` (0..1) of the way through the load, `T.load` of it
 * by the push. Then, `ts` s after the touch (negative: before it), the rest with the push, from
 * `from` of it. `lag` (s): the chest comes after the hips, the ground-up order of any throw.
 */
export function setTurned(ts: number, load: number, from: number, lag: number): number {
  const T = CHARACTER.set.turn;
  // (gathering pace all through the load, and the push takes it on from there: no stop between the two)
  if (ts < 0) return T.load * clamp01(load) ** T.gather;
  const k = clamp01((ts - lag * (1 - from)) / T.time);
  const on = 1 - (1 - k) ** 2;
  return from + (1 - from) * lerp(smooth01(k), on, clamp01(from / T.load));
}

/**
 * How far (m) above the touch the hands are `tArr` s before it, on their way up into the ball (negative: below it). One curve:
 * up, all the faster the further off the ball still is; the ball pushes them back; and up again as it turns (`CHARACTER.set.rise`).
 */
export function setRiseInto(tArr: number, style: SetStyle): number {
  const R = CHARACTER.set.rise;
  const before = tArr - R.meets;
  if (before >= 0) {
    const far = R.speed * (before - R.ease * (1 - Math.exp(-before / R.ease))) + 0.5 * R.more * before * before;
    return R.back - far * (1 + CHARACTER.set.vary.sweep * style.sweep);
  }
  // (from a standstill at the top of the rise to `spring` at the touch)
  const u = clamp01(1 - tArr / R.meets);
  return R.back * (1 - u * u * (3 - 2 * u)) + R.spring * R.meets * u * u * (u - 1);
}

/** 0..1 the hands' way after the ball `t` s after it turned: with it for the `dwell`, gathering speed, then running out (`CHARACTER.set.send`) */
export function setDrive(t: number, long: number): number {
  const D = CHARACTER.set.send;
  const dwell = lerp(D.dwell[0], D.dwell[1], long);
  if (t <= 0) return 0;
  // (the speed as it leaves, the way of it in a second: `share` is done at the mean of the two speeds)
  const leaves = (2 * D.share) / ((1 + D.from) * dwell);
  if (t <= dwell) return leaves * (D.from * t + ((1 - D.from) * t * t) / (2 * dwell));
  return 1 - (1 - D.share) * Math.exp((-leaves * (t - dwell)) / (1 - D.share));
}

/**
 * How far (m) the hips have sunk `t` s after the feet land at `speed` m/s: the legs as a spring, `stiff` (1/s), that takes the fall and has
 * just the damping not to bounce. It starts at the speed of the fall, is deepest 1 / `stiff` s later, and is up again in its own time
 */
export const sink = (speed: number, t: number, stiff: number): number => speed * t * Math.exp(-stiff * t);

/** 0..1 how far the arms have come down `t` s after they were let go: a spring damped just so much that it does not swing back */
export function setFall(t: number): number {
  const { fall, fallEnds } = CHARACTER.set;
  const down = (x: number) => 1 - (1 + fall * x) * Math.exp(-fall * x);
  return t <= 0 ? 0 : Math.min(1, down(t) / down(fallEnds));
}

/** where in the set the body is, after the ball has left the hands */
export interface SetAfter {
  /** 0..1 the push: the hands out along the ball's way (fast at the start, as an arm that throws) */
  push: number;
  /** 0..1 the wrist going over after the ball, and the fingers opening: a little behind the arm */
  wrist: number;
  /** 0..1 the arms coming down after the hold */
  relax: number;
  /** 0..1 the legs: straight with the push, and settling back as the arms come down */
  legs: number;
}

/** how long (s) the arms stay up after a push, for this set (`floor`: played with the feet on the floor) */
export function setHold(style: SetStyle, floor = false, S: HandTouch = CHARACTER.set): number {
  const h = floor && 'floor' in S ? S.floor.hold : S.hold;
  return lerp(h[0], h[1], style.hold);
}

/** `ts` s after the ball left the hands (one arm `lagS` s behind the set's own time; `floor`: a set from the floor) */
export function setAfter(
  ts: number,
  push: SetPush,
  style: SetStyle,
  out: SetAfter,
  lagS = 0,
  floor = false,
  S: HandTouch = CHARACTER.set,
): SetAfter {
  const t = ts - lagS;
  const k = clamp01(t / push.time);
  const hold = setHold(style, floor, S);
  const own = 1 + CHARACTER.set.vary.relax * style.relax;
  if ('ease' in S) {
    out.push = out.wrist = 1 - (1 - k) ** S.ease;
    out.relax = smooth01((t - push.time - hold) / (S.relax * own));
  } else {
    const D = S.send;
    out.push = setDrive(t, push.long);
    out.wrist = smooth01((t - D.wristLag) / D.wristTime);
    out.relax = setFall((t - push.time - hold) / own);
  }
  // the legs finish their drive with the arms (a little after: they are slower), and let go with them
  const b = CHARACTER.set.driveShare;
  out.legs = lerp(b, 1, smooth01(t / (push.time * CHARACTER.set.legsSlow))) * (1 - out.relax);
  return out;
}

/** 0..1 the legs' drive before the touch, `tArr` s before the ball arrives (`driveShare` of it is done by the touch) */
export function setDriveBefore(tArr: number): number {
  return CHARACTER.set.driveShare * smooth01(1 - tArr / CHARACTER.set.drive);
}

/** 0..1 how far the hands have come down with the ball (the give), `tArr` s before it arrives */
export function setGive(tArr: number, S: HandTouch = CHARACTER.set): number {
  return smooth01(1 - tArr / S.giveLead);
}

/**
 * 0..1 the hands up into the window, `since` s after the set was on (`style.raise` makes some setters
 * quicker); `yours`: your own, from your press
 */
export function setRaise(since: number, style: SetStyle, yours = false, S: HandTouch = CHARACTER.set): number {
  const W = S.window;
  return smooth01(since / ((yours ? W.raiseYours : W.raise) * (1 + CHARACTER.set.vary.raise * style.raise)));
}
