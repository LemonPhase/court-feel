import { RUN_RINGS } from '../config';
import { wrapAngle } from '../core/mathx';
import type { BallPredictor } from '../physics/predict';
import { simulateApproach, type ApproachPlan } from './approach';
import { planFor, type AttackTarget } from './approachAssist';
import type { Athlete } from './athlete';

/**
 * When to start the run and when to press jump for the attack coming to the player: a straight
 * full sprint from where they stand, the way a new player runs in (Shift+W at the ball), planned
 * with the planner the AI hitters use. The run-up guide's timing rings close on these moments
 * (`runRings`). While the player waits for the run it is planned again as they move or turn;
 * once the run is under way it holds. Pure: no scene, no DOM.
 */
export class RunCue {
  /** the run the rings are timed for (null: none) */
  plan: ApproachPlan | null = null;
  /** where that run plants: the line to jump from (null: no run) */
  plant: { x: number; z: number } | null = null;
  private key: unknown = undefined;
  private fromX = 0;
  private fromZ = 0;
  private yaw = 0;
  private plannedAt = -Infinity;
  /** the hitting hand the run was planned for: a hand changed in Settings plans it again */
  private hand = 0;

  /** the run for `target` at sim time `now`; `pred` gives the ball's prediction, asked only for a ball in the air */
  update(me: Athlete, target: AttackTarget | null, now: number, pred: () => BallPredictor): ApproachPlan | null {
    if (!target || target.kind === 'start') {
      this.plan = null;
      this.plant = null;
      this.key = undefined;
      return null;
    }
    const R = RUN_RINGS.replan;
    const p = this.plan;
    const waiting = !p || (now < p.tStart && me.state === 'ground');
    const moved = Math.hypot(me.pos.x - this.fromX, me.pos.z - this.fromZ) > R.dist || Math.abs(wrapAngle(me.yaw - this.yaw)) > R.yaw;
    const swapped = !!p && me.hand !== this.hand && me.state === 'ground';
    if (target.key !== this.key || swapped || (waiting && moved && now - this.plannedAt >= R.gap)) {
      const next = planFor(me, target, now, pred, false);
      this.plan = next && next.error < RUN_RINGS.miss ? next : null;
      const q = this.plan;
      const at = q ? simulateApproach(me, now, q.tStart, q.tPress, q.hold, q.dir, q.runYaw, q.airYaw, q.tPress).pos : null;
      this.plant = at ? { x: at.x, z: at.z } : null;
      this.key = target.key;
      this.fromX = me.pos.x;
      this.fromZ = me.pos.z;
      this.yaw = me.yaw;
      this.hand = me.hand;
      this.plannedAt = now;
    }
    return this.plan;
  }
}

/**
 * Seconds until each timing ring closes at sim time `now` (null: that ring is not shown): the run
 * ring on `tGo`, the jump ring on `tPlant`. A ring shows for the last `RUN_RINGS.lead` s before its
 * moment and `RUN_RINGS.flash` s after it; none once the player has left the floor, and none
 * without a run (`tGo` < 0).
 */
export function runRings(tGo: number, tPlant: number, now: number, onFloor: boolean): { run: number | null; jump: number | null } {
  if (!onFloor || tGo < 0) return { run: null, jump: null };
  const until = (t: number) => {
    const u = t - now;
    return u <= RUN_RINGS.lead && u > -RUN_RINGS.flash ? u : null;
  };
  return { run: until(tGo), jump: until(tPlant) };
}

/** a timing ring's radius `until` s before its moment: `from` at `RUN_RINGS.lead` s out, closing at one speed to `to` */
export function ringSize(until: number, from: number, to: number): number {
  return to + (from - to) * Math.min(1, Math.max(0, until / RUN_RINGS.lead));
}

/**
 * A timing ring has just met its circle: it was closing last frame (`was` s to go) and is at or past
 * its moment now. Once, on that frame: the word (RUN, JUMP) pops then. A ring that goes without
 * meeting it (you left the floor first) never has.
 */
export function ringMet(was: number | null, until: number | null): boolean {
  return was !== null && was > 0 && until !== null && until <= 0;
}

/** a timing ring's opacity: full while it closes, fading over `RUN_RINGS.flash` s after its moment */
export function ringFade(until: number): number {
  return until >= 0 ? 1 : Math.max(0, 1 + until / RUN_RINGS.flash);
}

/**
 * Where the run-up guide's spot goes: where you take off, once there is a run to time; while our
 * pass goes up, where your run starts (wait there for the set). Null: nothing to show.
 */
export function guideSpot(target: AttackTarget | null, plan: ApproachPlan | null): { x: number; z: number } | null {
  if (plan) return { x: plan.feet.x, z: plan.feet.z };
  return target?.kind === 'start' ? { x: target.x, z: target.z } : null;
}
