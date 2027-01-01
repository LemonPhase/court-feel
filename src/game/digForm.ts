import { CONTACT, PLAYER, SIM } from '../config';
import { clamp, clamp01, lerp, smoothstep } from '../core/mathx';

// A dig that is not on the platform in front: which of the three ways a hard ball above it is played
// (`CONTACT.highDig`), and whether a defender keeps their feet through a dig (`PLAYER.digFall`).
// Pure: the contact system asks once, at the touch, and the animator before it, so what is drawn on
// the way to the ball is what the ball is met with.

/** a hard ball too high for a platform in front: off the open hands, the platform swung out level beside the ribs, or off one bent arm (a chicken wing) */
export type HighDig = 'hands' | 'side' | 'wing';

/** which of them, by where the ball is met, to the defender's side and up from their feet (body heights), and how far `down` in their stance they are (0..1) */
export function highDig(lat: number, up: number, down: number): HighDig {
  const K = CONTACT.highDig;
  const out = Math.abs(lat);
  if (out <= K.beside) return 'hands';
  if (up <= K.shoulder) return 'side';
  return down < K.stands && out < K.elbow && up < K.wing ? 'wing' : 'hands';
}

/** whether a ball going at `v` m/s comes at a defender hard enough to be played over the platform (one that drops on them comes down to it) */
export function comesAt(v: { x: number; z: number }): boolean {
  return Math.hypot(v.x, v.z) >= CONTACT.highDig.speed;
}

/**
 * A hard ball is met out in front of the body, on the step it is nearest the arms' plane on: whether that is this one, for a
 * ball `gap` m ahead of that plane that comes at it at `v` m/s. (Its nearest to the arms' own spot can be later, beside the
 * knee or behind it: it is on its way down and out all the time, and a leg is in the way there)
 */
export function atArms(gap: number, v: number): boolean {
  return gap * 2 * SIM.hz <= v;
}

/** how a defender goes out of a dig: over the leg they reached with, back on their heels, or forward over a ball met low in front */
export type FallWay = 'side' | 'back' | 'front';

/**
 * `amount`: 0 they are up at once, `PLAYER.digFall.down` and more they end on the floor. `side`: the way of a fall
 * to a side, to their right (1) or left (-1). `off`: one met beside the body off the hands or one arm knocks them back and away from it, -1..1
 * (to their right); a platform is square to the ball, and is pushed straight back
 */
export interface DigFall {
  way: FallWay;
  amount: number;
  side: 1 | -1;
  off?: number;
  /** out of a ball taken with the hands: the trunk upright under it */
  hands?: boolean;
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * How far a ball at `b` is (m) from hands at `hands` for a first ball. The legs take them down to it, a squat to a knee on
 * the floor: under their own height only `CONTACT.handsPass.squat` of the way counts
 */
export function fromHands(hands: Point, b: Point): number {
  const dy = b.y - hands.y;
  return Math.hypot(b.x - hands.x, dy < 0 ? dy * CONTACT.handsPass.squat : dy, b.z - hands.z);
}

/** how a passer goes out of a ball taken with the hands, met there (body heights, in their own frame) as they ran like that (m/s): `PLAYER.handsFall` */
export function handsFall(d: Pick<DigReach, 'lat' | 'up' | 'fwd' | 'runLat' | 'runFwd' | 'own'>): DigFall {
  const F = PLAYER.handsFall;
  const low = smoothstep(F.low[0], F.low[1], d.up);
  const back = F.back * Math.min(1, smoothstep(F.behind[0], F.behind[1], d.fwd) + F.run * Math.max(0, -d.runFwd)) * lerp(F.tall, 1, low);
  const under = smoothstep(F.under[0], F.under[1], d.up) * F.some * (1 + d.own);
  const front = low * (F.knee * Math.max(smoothstep(F.short[0], F.short[1], d.fwd), under) - F.on * Math.max(0, d.runFwd));
  const over = low * F.lunge * smoothstep(F.wide[0], F.wide[1], Math.abs(d.lat));
  const most = Math.max(over, back, front);
  const way: FallWay = most === over ? 'side' : most === back ? 'back' : 'front';
  // (only a body with its weight behind it goes to the floor)
  const top = way === 'back' ? 1 : F.saved;
  const amount = most > PLAYER.digFall.least ? clamp(most + F.own * d.own, 0, top) : 0;
  return { way, amount, side: d.lat < 0 ? -1 : 1, hands: true };
}

/** the dig, for `digFall`: where it is met (body heights, in the defender's own frame), how fast it came and how they ran (m/s) */
export interface DigReach {
  lat: number;
  up: number;
  fwd: number;
  speed: number;
  runLat: number;
  runFwd: number;
  /** a ball over the platform: which arms have it */
  arms: HighDig | null;
  /** -1..1: this player, this time: some go to the floor for a ball another stays up for */
  own: number;
}

/**
 * How a defender goes out of a dig (`PLAYER.digFall`). A ball weighs 0.27 kg: it knocks nobody over. What does is
 * the defender's own reach, going on past the front foot, and the weight behind the heels when a ball
 * comes at the chest with no time to get under it.
 */
export function digFall(d: DigReach): DigFall {
  const F = PLAYER.digFall;
  const side = d.lat < 0 ? -1 : 1;
  const hurry = smoothstep(F.speed[0], F.speed[1], d.speed);
  const out = Math.abs(d.lat);
  const over =
    F.side.reach * smoothstep(F.side.from, F.side.full, out) +
    F.side.low * smoothstep(F.side.height[1], F.side.height[0], d.up) * smoothstep(F.side.from * F.side.near, F.side.from, out) +
    F.side.run * Math.max(0, d.runLat * side);
  const back =
    F.back.high * smoothstep(F.back.height[0], F.back.height[1], d.up) * (1 - smoothstep(F.side.from, F.side.full, out)) -
    F.back.run * Math.max(0, d.runFwd);
  const front =
    F.front.reach * smoothstep(F.front.from, F.front.full, d.fwd) * smoothstep(F.front.height[1], F.front.height[0], d.up) +
    F.front.run * Math.max(0, d.runFwd);
  const most = Math.max(over, back, front);
  const way: FallWay = most === over ? 'side' : most === back ? 'back' : 'front';
  const amount = clamp01(hurry * (most + (most > F.least ? F.own * d.own : 0)));
  const aside = way === 'back' && (d.arms === 'hands' || d.arms === 'wing');
  return { way, amount, side, off: aside ? -side * smoothstep(F.back.off[0], F.back.off[1], out) : 0 };
}
