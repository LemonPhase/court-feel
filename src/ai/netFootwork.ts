import { AI, BALL, BLOCK_V, NET_STEPS, PLAYER, type BlockVersion } from '../config';
import { hash01 } from '../core/mathx';
import { blockJumpHeight, type Athlete } from '../game/athlete';
import { netBodyFor, netTop, PLAIN_BODY, type BlockArms, type NetStep } from '../game/netSteps';
import { atNet } from './brain';

/**
 * An AI blocker's footwork along the net and the arms of its block jump (issue #208, `AI.footwork`),
 * by the version that plays. Set on the athlete's command every step it blocks at the net; the
 * simulation steps the feet and plants the jump with them (`NET_STEPS`).
 */

/** who an athlete is, for the traits of its own (the same every rally and every run: never the id, which counts up) */
const who = (a: Athlete): string => `${a.role}|${a.side}|${a.number}|${a.name}`;

/** the arms an AI blocker of the individual version swings with when it plants on the move, and from what speed */
function ownArms(a: Athlete): { arms: BlockArms; from: number } {
  const F = AI.footwork;
  const u = hash01(who(a) + 'arms');
  const arms: BlockArms = u < F.style.swing ? 'swing' : u < F.style.swing + F.style.wing ? 'wing' : 'traditional';
  return { arms, from: F.swingFrom * (1 + F.swingVary * (2 * hash01(who(a) + 'from') - 1)) };
}

/** the footwork chosen for the move under way (kept until the body stops: nobody changes step mid-move) */
const chosen = new WeakMap<Athlete, NetStep>();

/**
 * How it goes `d` m along the net with `tLeft` s until it means to jump (Infinity: no hurry): a
 * middle's long way the sideways approach, in every version; a middling one, and any long one of a
 * pin blocker's, a cross-step; a short one a slide, which in versions 2 and 3, if it would be late, is
 * a drive.
 */
export function pickFootwork(a: Athlete, v: BlockVersion, d: number, tLeft: number): NetStep {
  const F = AI.footwork;
  if (d > F.approachFrom && a.role === 'MB') return 'approach';
  if (d > F.slideMax) return 'cross';
  if (v === BLOCK_V.textbook) return 'slide';
  // the slide's time: getting going, then at its top speed (from standing; a body already moving goes sooner)
  const top = netTop('slide', a.stats, a.netBody, 1);
  const t = d / top + top / (2 * NET_STEPS.accel);
  return t + F.rush <= tLeft ? 'slide' : 'drive';
}

/** the arms its block jump goes up with if it plants now, at `speed` m/s along the net */
export function pickArms(a: Athlete, v: BlockVersion, speed: number): BlockArms {
  if (v === BLOCK_V.textbook) return 'traditional';
  if (v === BLOCK_V.situation) return speed >= AI.footwork.swingFrom ? 'swing' : 'traditional';
  const own = ownArms(a);
  return speed >= own.from ? own.arms : 'traditional';
}

/**
 * An AI blocker at the net on their ball, going to `toX` with `tLeft` s until its jump: its footwork
 * and the arms it would plant with now, on its command. Away from the net it moves as anyone does.
 */
export function netFootwork(a: Athlete, v: BlockVersion, toX: number, tLeft: number): void {
  a.netBody = v === BLOCK_V.individual && !a.isUser ? netBodyFor(who(a), a.side) : PLAIN_BODY;
  if (!atNet(a)) {
    a.cmd.netSteps = null;
    chosen.delete(a);
    return;
  }
  const d = Math.abs(toX - a.pos.x);
  let kind = chosen.get(a);
  // a new move: chosen as it starts (standing, the choice is open)
  if (!kind || Math.abs(a.vel.x) < NET_STEPS.moveV) kind = pickFootwork(a, v, d, tLeft);
  chosen.set(a, kind);
  a.cmd.netSteps = kind;
  a.cmd.blockArms = pickArms(a, v, Math.abs(a.vel.x));
}

/** how high its block jump goes with these arms, and how long from the plant until its hands peak (s) */
export function blockRise(a: Athlete, arms: BlockArms): number {
  const H = blockJumpHeight(a, arms);
  return Math.sqrt((2 * H) / BALL.gravity) + AI.blocking.armsTop;
}

/** how far a block jump planted at `v` m/s along the net carries before its hands peak (m): a drift block */
export function blockDrift(a: Athlete, arms: BlockArms, v: number): number {
  return v * NET_STEPS.arms[arms].carry * (PLAYER.loadMin + blockRise(a, arms));
}

/**
 * How far (m) a block jump pressed now at `v` m/s along the net carries the body before its hands
 * peak: on through the crossed legs coming round, braking through the plant, then the drift. A run
 * along the net ends in its plant (the plant is the brake), so a blocker closing in presses this far
 * from its spot.
 */
export function plantTravel(a: Athlete, arms: BlockArms, v: number): number {
  const c = NET_STEPS.arms[arms].carry;
  const tb = (v * (1 - c)) / PLAYER.plantBrake;
  const brake = (v * v * (1 - c * c)) / (2 * PLAYER.plantBrake) + c * v * Math.max(0, PLAYER.loadMin - tb);
  return v * a.netFeet.untangleIn + brake + c * v * blockRise(a, arms);
}

/**
 * How long (s) from a block's press until it leaves the floor, planted now: the crossed legs
 * uncrossing first (`NetFeet.untangleIn`), then the plant, which brakes the run along the net down
 * to what its arms carry before it can go up (`NET_STEPS.arms`), and is never shorter than any load.
 */
export function blockPlant(a: Athlete, arms: BlockArms): number {
  const v = Math.abs(a.vel.x);
  const brake = (v * (1 - NET_STEPS.arms[arms].carry)) / PLAYER.plantBrake;
  return a.netFeet.untangleIn + Math.max(PLAYER.loadMin, brake);
}
