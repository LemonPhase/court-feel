import * as THREE from 'three';
import { ASSIST, SIM } from '../config';
import { wrapAngle } from '../core/mathx';
import type { BallPredictor } from '../physics/predict';
import { ghostTrack, planApproach, planQuick, planToPoint, type ApproachPlan, type GhostSample, type RunShape } from './approach';
import { FEET_OFF_NET, type Athlete } from './athlete';

/**
 * What the player's attack is heading for, as the drill sees it. `key` is the touch it was worked
 * out from: a new key is a new ball, planned afresh.
 */
export type AttackTarget =
  /** not yet a set: wait at the run's start (off the net) */
  | { kind: 'start'; x: number; z: number; key: unknown }
  /** the set is in the air: meet it at the top of the jump (the ball's prediction) */
  | { kind: 'ball'; key: unknown }
  /** a fast set not yet made: it will be at `contact` at sim time `tc` */
  | { kind: 'point'; contact: THREE.Vector3; tc: number; key: unknown }
  /** a quick: leave the floor at `tTakeoff` (the setter's touch) and meet it over `spot` */
  | { kind: 'quick'; spot: { x: number; z: number }; tTakeoff: number; key: unknown };

type Cmd = { moveX: number; moveZ: number; sprint: boolean };

/** the facts of the ball a Mini Rally hitter's run is read from (`rallyAttackPhase`) */
export interface RallyFacts {
  /** the player's position attacks from the front row (an outside, an opposite, a middle) */
  frontRowHitter: boolean;
  /**
   * the player hits from the back row this rotation (a match: the back-row outside's pipe, the
   * opposite's D with the setter in the front row). Never in the Mini Rally, which has no rotation
   */
  backRowHitter: boolean;
  /** the player is playing this ball themselves (they set it, back the setter up, or were given it) */
  playingIt: boolean;
  /** the last touch was our side's */
  ourSide: boolean;
  /** our touches this side of the net */
  touches: number;
  /** our first ball is going over the net (`TeamAI.overpass`): no second ball of ours to come */
  overpass: boolean;
  /** the last touch was the player's (their own pass or dig, on touch 1) */
  byMe: boolean;
  /** our team's second ball was sent to the player to attack */
  setForMe: boolean;
  /** ... and that was written for this touch, not one from an earlier rally */
  setForThisTouch: boolean;
  /** a point is being played: the serve is away and the ball is not dead (never between rallies) */
  live: boolean;
  /**
   * we are defending a ball that will come down on our side, read as it is played (the AI's own
   * read, `TeamAI.situation`): their attack, their free ball, or a ball off a block
   */
  defending: boolean;
  /** the player is the one sent to take it (`TeamAI.receiver`) */
  receiving: boolean;
}

/**
 * What a Mini Rally hitter's run is heading for, only while a point is played. As soon as a ball we
 * must defend is played (their attack once it is hit, their free ball, a ball off a block: where it
 * comes down is known as it leaves the hand), a front-row hitter who is not the one taking it
 * transitions off the net to their run's start, as the AI's front row does; and on every ball our
 * side passes, a front-row hitter
 * who isn't playing it goes to their run's start, as every real hitter transitions off the net on
 * every pass ('start'); so does one who passed or dug it themselves, once it is away (they get to
 * their run from wherever they played it). A pass going over the net is no set to come: the hitter
 * is left free for it (to block it or joust it at the net), never held at their run's start. Any second ball a team-mate sends them to attack (the
 * setter's set, the libero's, a bump set, a high ball out of system) is a set to run ('set').
 * A back-row hitter (a match) is a defender first: a ball to defend is theirs to dig where they
 * stand, and no run takes them off their place for it. They go to their run's start, behind the
 * 3 m line, when our pass is up, like every hitter.
 * Anything else: none.
 */
export function rallyAttackPhase(f: RallyFacts): 'start' | 'set' | null {
  // (a touch from the point before is never a ball to run: MatusGib, 2026-12-11, a hitter was held at
  // their run's start through the next serve)
  if (!f.live) return null;
  // a ball to defend: a front-row hitter who isn't taking it transitions now, off the net to their
  // run's start while it is dug (MatusGib, 2026-12-11: on our pass was too late for a go)
  if (f.defending) return f.frontRowHitter && !f.receiving ? 'start' : null;
  if (!f.ourSide) return null;
  if (f.touches === 1) return (f.frontRowHitter || f.backRowHitter) && !f.playingIt && !f.overpass ? 'start' : null;
  if (f.touches === 2) return !f.byMe && f.setForMe && f.setForThisTouch ? 'set' : null;
  return null;
}

/**
 * The run to an attack target from where the player stands, for the way they face (the ball is
 * met in front of the hitting shoulder): `shape` 'bend' for the assist's run, `false` for a
 * straight sprint (the timing rings).
 */
export function planFor(
  me: Athlete,
  target: Exclude<AttackTarget, { kind: 'start' }>,
  now: number,
  pred: () => BallPredictor,
  shape: RunShape,
): ApproachPlan | null {
  const yaw = me.yaw;
  return target.kind === 'ball'
    ? planApproach(me, pred(), now, yaw, yaw, undefined, 0, shape)
    : target.kind === 'point'
      ? planToPoint(me, now, target.contact, target.tc, yaw, yaw, undefined, 0, shape)
      : planQuick(me, now, target.spot, target.tTakeoff, yaw, yaw, undefined, shape);
}

/**
 * The approach assist (Settings: Approach assist, issue #117). For a new player, being in the right
 * place at the right time for a set is a lot at once: this takes some or all of the run off them.
 * The run a perfect hitter would make to the ball is planned with the planner the AI hitters use,
 * and followed: what that hitter is told to do now, plus a pull back onto where they would be now.
 * Early, the pull holds you back; late, it pushes you on; standing still, it runs for you. It is
 * blended with your own stick by the setting: `(1 - s) * yours + s * the perfect run's`. At a low
 * setting it moves you slowly and you do most of the running; at 1 it runs the whole approach.
 *
 * Like the other assists it helps the body, never the ball: it never turns you (you face, and so
 * aim, where you look), never plants, jumps or swings. The run is planned for the way you face,
 * as the ball is met in front of your hitting shoulder. Pure: no scene, no DOM.
 */
export class ApproachAssist {
  /** the run being followed (null: none) */
  plan: ApproachPlan | null = null;
  private track: GhostSample[] = [];
  /** the way the perfect run is going as it plants (unit, xz): past the plant, the run goes on this way */
  private onward: { x: number; z: number } | null = null;
  /** from the plant to the hitting hand at the top of the plan's jump (xz, m) and from the press to then (s) */
  private reach: { dx: number; dz: number; dt: number } | null = null;
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly hit = new THREE.Vector3();
  private key: unknown = undefined;
  private plannedAt = -Infinity;
  /** the hitting hand the run was planned for (a hand changed in Settings mid-run plans it again) */
  private hand = 0;
  /** the ball the player has gone up for (planted or jumped): the run to it is over, also once they land */
  private upFor: unknown = undefined;

  /**
   * Steer `cmd`, the player's move command for this frame (changed in place), towards `target`
   * at strength `s` (0..1). `pred` gives the ball's prediction, asked only for a ball in the air.
   * Returns whether it steered.
   */
  frame(me: Athlete, cmd: Cmd, target: AttackTarget | null, s: number, now: number, pred: () => BallPredictor): boolean {
    const A = ASSIST.approach;
    const kind = me.action?.kind;
    if (target && target.kind !== 'start') {
      if (me.state === 'load' || me.state === 'air') this.upFor = target.key;
      if (target.key === this.upFor) return false;
    }
    // (a pass is yours until it is played; once it is away, the run is on)
    const passing = kind === 'pass' && !me.action?.resolved;
    if (s <= 0 || !target || me.state !== 'ground' || passing || kind === 'set' || kind === 'block') return false;
    let ax = 0;
    let az = 0;
    let sprint: boolean;
    if (target.kind === 'start') {
      this.plan = null;
      this.key = target.key;
      // arrive: full pace from `arrive` m out, easing to a stop on the spot
      const dx = target.x - me.pos.x;
      const dz = target.z - me.pos.z;
      const d = Math.hypot(dx, dz);
      const m = d <= A.stop ? 0 : Math.min(1, d / A.arrive);
      if (d > 0) {
        ax = (dx / d) * m;
        az = (dz / d) * m;
      }
      sprint = d > A.arrive;
    } else {
      const fresh = target.key !== this.key;
      const g = this.plan ? this.ghostAt(now) : null;
      const off = !g || Math.hypot(g.x - me.pos.x, g.z - me.pos.z) > A.replanDist;
      const turned = !!this.plan && Math.abs(wrapAngle(me.yaw - this.plan.runYaw)) > A.replanYaw;
      // (past the moment to jump the run is committed: it goes on, never planned again from there)
      const past = !!this.plan && now >= this.plan.tPress;
      const swapped = !!this.plan && me.hand !== this.hand;
      if (fresh || (!past && swapped) || (!past && (off || turned) && now - this.plannedAt >= A.replanGap))
        this.replan(me, target, now, pred);
      const p = this.plan;
      if (!p) return false;
      const chase = now >= p.tPress && target.kind === 'ball' && this.reach;
      if (chase) {
        // past the moment to jump and still on the floor: the run goes on, at full pace, to where a
        // jump pressed now meets the ball (it is known where the set goes), never past the net. A
        // run that only kept its way went away from an inside set, which goes on along the net
        // (MatusGib, 2026-12-11: "when running inside balls ... you stop running too early")
        const r = this.reach!;
        pred().posAt(now + r.dt, this.at);
        const side = Math.sign(me.pos.z) || 1;
        const tx = this.at.x - r.dx;
        const tz = side * Math.max(FEET_OFF_NET + A.netStop, side * (this.at.z - r.dz));
        const dx = tx - me.pos.x;
        const dz = tz - me.pos.z;
        const d = Math.hypot(dx, dz);
        const m = d <= A.stop ? 0 : 1;
        ax = d > 0 ? (dx / d) * m : 0;
        az = d > 0 ? (dz / d) * m : 0;
        sprint = m > 0;
      } else if (now >= p.tPress && this.onward) {
        // past the moment to jump, a run to a spot (a quick, a set still to come): it goes on, at
        // full pace, the way it was going, until you jump or get to the net
        const atNet = Math.abs(me.pos.z) <= FEET_OFF_NET + A.netStop;
        ax = atNet ? 0 : this.onward.x;
        az = atNet ? 0 : this.onward.z;
        sprint = !atNet;
      } else {
        const h = this.ghostAt(now)!;
        // what the perfect hitter is told now, and a pull back onto where they are now
        const k = A.gain / me.stats.approachSpeed;
        const px = (h.x - me.pos.x) * k;
        const pz = (h.z - me.pos.z) * k;
        ax = h.moveX + px;
        az = h.moveZ + pz;
        const l = Math.hypot(ax, az);
        if (l > 1) {
          ax /= l;
          az /= l;
        }
        sprint = h.sprint || Math.hypot(px, pz) > A.pullSprint;
      }
    }
    // the blend is of speeds: when only one of the two sprints, the other's command is scaled to
    // its own top speed, so a low strength never makes a walk a sprint
    let ku = 1;
    let ka = 1;
    if (cmd.sprint !== sprint) {
      const shuffle = me.stats.shuffleSpeed / me.stats.approachSpeed;
      if (sprint) ku = shuffle;
      else ka = shuffle;
    }
    cmd.moveX = (1 - s) * ku * cmd.moveX + s * ka * ax;
    cmd.moveZ = (1 - s) * ku * cmd.moveZ + s * ka * az;
    cmd.sprint = cmd.sprint || sprint;
    return true;
  }

  private replan(me: Athlete, target: Exclude<AttackTarget, { kind: 'start' }>, now: number, pred: () => BallPredictor): void {
    const p = planFor(me, target, now, pred, 'bend');
    this.key = target.key;
    this.plannedAt = now;
    this.hand = me.hand;
    // a ball they can't get to is no run to start. But a hitter already on their run never stops for
    // it (a set that comes sooner than the run was timed for, called while they were still getting to
    // their start): they run on as near it as they can get
    // (one still waiting for their run to begin is not on it)
    const running = !!this.plan && now >= this.plan.tStart && now < this.plan.tc;
    // (no plan at all, a set too low for a full jump: the run from before the set goes on, and past its
    // plant that run's reach is what the new ball is chased with)
    if (!p && running) return;
    this.plan = p && (running || p.error < ASSIST.approach.miss) ? p : null;
    this.track = this.plan ? ghostTrack(me, this.plan, now) : [];
    // the run's last step before the plant: the way it goes on past it
    const last = [...this.track].reverse().find((g) => g.t < (this.plan?.tPress ?? 0) && (g.moveX !== 0 || g.moveZ !== 0));
    const l = last ? Math.hypot(last.moveX, last.moveZ) : 0;
    this.onward = last && l > 0 ? { x: last.moveX / l, z: last.moveZ / l } : null;
    const plant = this.plan ? this.ghostAt(this.plan.tPress) : null;
    // (where the hand gets to, not the ball: a run that can't get there would count its own miss as reach
    // and stop short of the ball by it)
    if (this.plan) me.idealContact(this.hit, this.plan.feet);
    this.reach = this.plan && plant ? { dx: this.hit.x - plant.x, dz: this.hit.z - plant.z, dt: this.plan.tc - this.plan.tPress } : null;
  }

  /** where the perfect hitter is at `now`, and what they are told (past the plant: where it ended) */
  private ghostAt(now: number): GhostSample | null {
    const tr = this.track;
    if (!tr.length) return null;
    const i = Math.round((now - tr[0].t) * SIM.hz);
    return tr[Math.max(0, Math.min(tr.length - 1, i))];
  }
}
