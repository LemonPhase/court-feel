import * as THREE from 'three';
import { BALL, CONTACT, COURT, PLAYER, SIM, TIMING, type AiTuning } from '../config';
import { clamp, lerp, yawFromDir } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import type { Touch } from '../game/ballEntity';
import type { AiHost, Brain } from '../game/brains';
import { attackHeight, quickSpot, SETTER_SPOT, type AttackLane } from '../game/plays';
import { laneApex, setTime } from '../game/setFlight';
import { softTime, type HandsUp, type SoftShot } from '../game/softShot';
import {
  arcFace,
  bendFor,
  isInsideRun,
  planApproach,
  planQuick,
  planToPoint,
  riseTime,
  runDir,
  runFace,
  runPace,
  type ApproachPlan,
  type ArcRun,
} from '../game/approach';
import { semiArcStart } from '../game/semiSystem';
import { faceToward, moveTo, netYaw, stop } from './brain';
import { blockHands, ContactSystem, handsTop, type IdealInfo, type SetResult } from '../game/contact';
import { netClearance, solveApex, solveSpeedToFloor } from '../physics/solve';
import type { V3 } from '../physics/ball';
import { openShot, type BlockHands, type Digger } from './openShot';
import { softSpot } from './softSpot';

const _run = new THREE.Vector3();

/** two setters' spots a middle goes round (null: in system) are the same, to `AI.semiMiddle.replan` */
function sameAround(ai: AiTuning, a: { x: number; z: number } | null, b: { x: number; z: number } | null): boolean {
  if (!a || !b) return a === b;
  return Math.hypot(a.x - b.x, a.z - b.z) < ai.semiMiddle.replan;
}

/**
 * AI attacker: waits at its approach start, reads a set meant for it, plans a
 * simulated approach (same kinematics as the user), jumps, picks a shot
 * (line / cross / seam / tip, steering away from the block) and swings with
 * a skill-based timing error through the same contact system as the user.
 */
export class HitterBrain implements Brain {
  phase: 'ready' | 'approach' | 'load' | 'air' | 'recover' = 'ready';
  plan: ApproachPlan | null = null;
  skill: number;
  /** is the ball in the air a set for me? */
  isMySet: (g: AiHost) => boolean = () => false;
  /** opposing blockers to read */
  blockers: () => Athlete[] = () => [];
  /** everyone on the other side who could dig it (the hitter looks for the open spot) */
  defenders: () => Athlete[] = () => [];
  /** where this hitter tips from `from`, whatever is open (a drill's: in front of its player); null: the open floor (`softAim`) */
  tipTo: ((from: V3) => THREE.Vector3) | null = null;
  /** this approach is only shown: our set is already on its way to somebody else (`showRun`) */
  private shownRun = false;
  /** was the set we are about to hit run off a pass in system (the whole court in view)? */
  inSystem: () => boolean = () => true;
  tipChance: number;
  private swung = false;
  private err = 0;
  /** stay at the ready spot instead of the approach start (e.g. while defending) */
  holdSpot: { x: number; z: number } | null = null;
  /** where the body faces while it waits (the team turns it to watch the play: `AI.watch.hitter`); null: the net */
  readyFace: number | null = null;
  /** how hard it goes to its ready spot (0-1 of a shuffle: walked to on a moment, `AI.pace`); 1: as before */
  readyPace = 1;
  /** a run that pulled up short of the jump: the set went to someone else (`AI.decoy`) */
  pulledUp = false;
  /**
   * Quick and fast-set hitters: while a pass is on its way to our setter, when and where
   * the setter will touch it (null otherwise). The middle runs on the pass and
   * leaves the floor with the setter's touch; a pin hitter on a fast set is mid-run then.
   * If the set goes elsewhere the run was a decoy.
   */
  passToSetter: ((g: AiHost) => { t: number; x: number; z?: number } | null) | null = null;
  /** when our setter touches the ball now on its way to them (null: none is), for the drift in (`AI.approach.drift`) */
  setAt: ((g: AiHost) => number | null) | null = null;
  /** a middle's call: how far along the net in front of the setter the quick is hit (shoot, back quick) */
  inFront: number | undefined = undefined;
  /**
   * Off a semi-system pass, where the setter takes the ball (null: in system): a middle running its
   * quick goes with them, round them, its body open to them (`AI.semiMiddle`, `semiArc`)
   */
  around: { x: number; z: number } | null = null;
  /** the `around` this hitter's quick was planned with */
  private plannedAround: { x: number; z: number } | null = null;
  /** going round the setter: not before this time is its quick planned again (see 'ready') */
  private arcRetryT = 0;
  private quickFor: unknown = null;
  /** where the setter plays the ball this run is for (the animator only) */
  private setFrom: { x: number; z: number } | null = null;
  /** this approach is a pin hitter's fast set, run before the setter touches the ball */
  tempo = false;
  enabled = true;
  lastShot = '';
  /** a back-row hitter (the pipe): takes off behind the 3 m line, its feet clear of it (`AI.backRow`) */
  backRow = false;

  /** the set this hitter is sending back over with the hands instead of hitting it (`AI.outOfSystemFree`) */
  setOver: Touch | null = null;
  /** the set this hitter saw it can't get to (decided once a set) */
  private outOfReach: unknown = null;
  /** the set it decided on whether to send over as a free ball (`AI.outOfSystemFree`) */
  private freeFor: Touch | null = null;

  /** how far from the net this hitter's take-off must stay (0: a front-row hitter, anywhere) */
  private get behind(): number {
    return this.backRow ? COURT.attackLine + this.ai.backRow.clear : 0;
  }

  constructor(
    public athlete: Athlete,
    public lane: AttackLane,
  ) {
    this.skill = athlete.ai.hitterSkill;
    this.tipChance = athlete.ai.tipChance;
  }

  /** how much of the room it takes for its run-up (`AI.approach.start`) there is time for, 0..1: `roomFor` */
  private room = 1;

  /** where it waits for its run-up: by the set it is for, and the hand it hits with (`AI.approach.start`) */
  get start(): { x: number; z: number } {
    const { athlete: a, lane: l } = this;
    const S = this.ai.approach.start;
    const deep = this.backRow ? S.back : l.quick ? S.quick : l.tempo ? S.tempo : S.high;
    // (the right-hand side of a team facing the net is +x at home)
    const side = Math.sign(l.sx * a.side);
    const out = l.quick || this.backRow ? 0 : side === a.hand ? -S.narrow : S.wide;
    return { x: l.sx + Math.sign(l.sx) * out * this.room, z: l.sz + a.side * deep * this.room };
  }

  /**
   * The room it can still take before our setter plays the ball: a hitter caught on its way out there by the set was
   * running away from the ball, and never got back to it (1 set in 50 at Pro). It keeps what it has; one who goes a long
   * way inside for its set (a 3, an X) takes none, or it is too far to run.
   */
  private roomFor(g: AiHost): number {
    const { athlete: a, lane: l } = this;
    if (!l.quick && !this.backRow && Math.abs(l.sx) - Math.abs(l.x) > this.ai.approach.start.inside) return 0;
    const lt = g.ball.lastTouch;
    const set = g.ball.active && lt?.kind === 'set' && lt.side === a.side;
    const at = set ? g.simTime : g.ball.active ? (this.setAt?.(g) ?? null) : null;
    if (at === null) return 1;
    this.room = 1;
    const far = this.start;
    const [dx, dz] = [far.x - l.sx, far.z - l.sz];
    const way = Math.hypot(dx, dz);
    if (!way) return 1;
    const has = clamp(((a.pos.x - l.sx) * dx + (a.pos.z - l.sz) * dz) / way ** 2, 0, 1);
    const left = (at - g.simTime) * a.stats.shuffleSpeed - Math.hypot(a.pos.x - l.sx, a.pos.z - l.sz);
    return Math.max(has, clamp(left / way, 0, 1));
  }

  /** pulled up at the plant, and not upright again yet (`AI.decoy.up`): nobody runs off out of a plant */
  standingUp(now: number): boolean {
    return this.pulledUp && this.phase === 'recover' && !!this.plan && now < this.plan.tPress + this.ai.decoy.up;
  }

  /** how this hitter plays: its team's level (docs/adr/0018) */
  private get ai(): AiTuning {
    return this.athlete.ai;
  }

  reset(): void {
    this.phase = 'ready';
    this.plan = null;
    this.swung = false;
    this.quickFor = null;
    this.pendingRun = null;
    this.missedRun = false;
    this.tempo = false;
    this.pulledUp = false;
    this.plannedAround = null;
    this.arcRetryT = 0;
    this.settle();
  }

  /** the jump is over: the next plant is an ordinary one (a block's too: this brain may not be stepped again before it) */
  private planted(): void {
    this.athlete.plantCarry = PLAYER.plantCarry;
    this.athlete.plantEven = false;
  }

  /** back to an ordinary plant and swing (after a run inside: AI.insideRun) */
  private settle(): void {
    this.planted();
    this.athlete.hitting = null;
    this.setFrom = null;
    this.athlete.swingCarry = 0;
  }

  /** this approach is on: a run inside keeps its speed through the plant, and the swing goes with it */
  private take(plan: ApproachPlan): void {
    this.plan = plan;
    this.shownRun = false;
    this.athlete.plantCarry = plan.carry;
    this.athlete.plantEven = plan.hurry !== null;
    this.athlete.swingCarry = plan.inside ? this.ai.insideRun.swing : 0;
  }

  /**
   * Where the body faces in the air on a run to a ball met over (x, z): on a run inside
   * (AI.insideRun), where the run is going as it ends, so the swing goes with it. Null: not one.
   */
  private insideYaw(x: number, z: number): number | null {
    const a = this.athlete;
    const d = _run.set(x - a.pos.x, 0, z - a.pos.z);
    const total = d.length();
    if (total < 1e-3) return null;
    d.normalize();
    if (!isInsideRun(d, a.side, total)) return null;
    // the run arrives `bend` nearer to square than the line it is on (runDir)
    const bend = bendFor(d, a.side, total);
    const c = Math.cos(bend);
    const s = Math.sin(bend);
    return yawFromDir(d.x * c - d.z * s, d.x * s + d.z * c);
  }

  /**
   * A pin hitter running a fast set: where and when the hand will meet the ball (the setter
   * sends it there in that time, as for a quick). Null when not running one.
   */
  get tempoBall(): { t: number; contact: THREE.Vector3 } | null {
    const p = this.plan;
    if (!this.tempo || !p || (this.phase !== 'approach' && this.phase !== 'load' && this.phase !== 'air')) return null;
    return { t: p.tc, contact: p.contact };
  }

  /** when this hitter will release its plant (for the setter's read), if planned */
  get releaseAt(): number | undefined {
    return this.plan && (this.phase === 'approach' || this.phase === 'load') ? this.plan.tPress + this.plan.hold : undefined;
  }

  /**
   * Run an approach planned before the set: a second-tempo call (on the last steps as the setter
   * touches it). The set comes from the call (a play's route, or what a semi-system pass allows:
   * TeamAI.semiRun), never as a fast set of the hitter's own (`tempo`), even with one run earlier
   * in the rally: that would send it the fixed-time set and drop it from the semi-system pins.
   */
  runPlan(plan: ApproachPlan, g: AiHost): void {
    this.setOff(plan);
    this.err = g.rng.gauss() * (0.012 + (1 - this.skill) * 0.06);
  }

  /** off on `plan` now, and nothing else decided (no fast set of its own, no swing yet) */
  private setOff(plan: ApproachPlan): void {
    this.take(plan);
    this.setFrom = null;
    this.tempo = false;
    this.phase = 'approach';
    this.swung = false;
  }

  /**
   * Our set went to someone else, and this hitter runs in all the same, for the ball it would have
   * had: a high ball to its own pin from where the setter has just played this one, set off `after` s
   * later than for its own (`AI.decoy`). It always pulls up at the plant: by then the ball may have been
   * hit. There is no swing in it, so none is drawn: the rally's dice are not touched.
   */
  showRun(g: AiHost): void {
    const a = this.athlete;
    const now = g.simTime;
    const s = this.start;
    if (this.phase !== 'ready' || a.state !== 'ground' || a.action || Math.hypot(a.pos.x - s.x, a.pos.z - s.z) > this.ai.decoy.from) return;
    const y = attackHeight(a);
    const contact = new THREE.Vector3(this.lane.x, y, this.lane.z);
    const at = g.ball.pos;
    const { T } = solveApex(at, contact, laneApex(this.lane, at, y), { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    const face = netYaw(a.side);
    const plan = planToPoint(
      a,
      now,
      contact,
      now + T + this.ai.decoy.after,
      face,
      this.insideYaw(contact.x, contact.z) ?? face,
      undefined,
      0,
      true,
    );
    if (!plan || plan.error >= this.ai.approachMiss) return;
    this.setOff(plan);
    this.shownRun = true;
  }

  /** a called tempo run to make: meet the set at `contact` at `tc` (planned once off the net) */
  private pendingRun: { contact: THREE.Vector3; tc: number } | null = null;
  /**
   * A called run this hitter could not make (still at the net after a block, too far from the
   * start): they wait for a high ball instead, and the setter is told (the call strip shows High).
   */
  missedRun = false;

  /**
   * Run a called tempo (a set not yet made): to meet it at `contact` at time `tc`. From the
   * approach start: a hitter still at the net (blocking a moment ago) backs off to it first,
   * and goes from wherever they are once their takeoff is near (AI.transitionLatest).
   */
  runTo(contact: THREE.Vector3, tc: number): void {
    this.pendingRun = { contact, tc };
    this.missedRun = false;
  }

  /**
   * Run the fast set a semi-system pass (`pass`) allows (a go or a hut, a fast back): as `runTo`,
   * and no fast set of its own off this pass.
   */
  runSemi(pass: unknown, contact: THREE.Vector3, tc: number): void {
    this.quickFor = pass;
    this.runTo(contact, tc);
  }

  /** no fast set off this semi-system pass: wait for a high ball */
  waitHigh(pass: unknown): void {
    this.quickFor = pass;
    this.holdRun();
  }

  /**
   * The setter asked for a high ball instead: drop a called run not yet started (false: already
   * running it). Given the time (`now`), a called run planned and still standing at its start (it
   * sets off at `plan.tStart`) has not started either: it waits for the high ball too. (A fast set
   * of its own, `tempo`, and a quick go off its own read of the pass, and are not called runs.)
   */
  holdRun(now?: number): boolean {
    const p = this.plan;
    if (now !== undefined && this.phase === 'approach' && p && now < p.tStart && !this.tempo && !this.lane.quick) {
      this.phase = 'ready';
      this.plan = null;
      this.settle();
    }
    if (this.phase !== 'ready') return false;
    this.pendingRun = null;
    return true;
  }

  /**
   * A middle going with the setter off a semi-system pass (`around`): the run round them to its
   * quick (`AI.semiMiddle`), where it waits for it and the way it faces there. Null: in system, not running a quick, or no
   * first ball of ours in the air (the set made, the rally over: that setter is gone).
   */
  private semiArc(g: AiHost): (ArcRun & { start: { x: number; z: number }; face: number }) | null {
    const at = this.around;
    const side = this.athlete.side;
    const lt = g.ball.lastTouch;
    const first = g.ball.active && !!lt && lt.side === side && (lt.kind === 'pass' || lt.kind === 'dig' || lt.kind === 'free');
    if (!at || !first || !this.lane.quick || this.inFront === undefined) return null;
    const arc = { around: at, open: this.ai.semiMiddle.open };
    const spot = quickSpot(at.x, side, this.inFront);
    const start = semiArcStart(at, spot, side);
    return { ...arc, start, face: arcFace(start, spot, arc) };
  }

  /** off the net and at the approach start (AI.transitionReady), or out of time to get there before taking off at `tTakeoff` */
  private readyToRun(spot: { x: number; z: number }, now: number, tTakeoff: number): boolean {
    const a = this.athlete;
    return Math.hypot(a.pos.x - spot.x, a.pos.z - spot.z) < this.ai.transitionReady || tTakeoff - now < this.ai.transitionLatest;
  }

  /**
   * Has this hitter seen the set go to someone else? (On its plant, up to the moment it leaves the
   * floor, it then stays down.) Our set is out (the last touch), not to it, and it left the setter's hands at least
   * `AI.decoy.read` s ago. Before that (the setter still has the ball, or it has only just let it
   * go) the hitter can't tell: it jumps. Our setter's dump is seen as a set is, and once the other team
   * has played the ball there is nothing to read: the attack is over.
   */
  private decoy(g: AiHost): boolean {
    const lt = g.ball.lastTouch;
    const a = this.athlete;
    if (!lt || this.isMySet(g)) return false;
    if (this.shownRun) return true;
    if (lt.side !== a.side) return lt.kind !== 'serve' && lt.kind !== 'feed';
    return (lt.kind === 'set' || (lt.kind === 'tip' && lt.athlete !== a)) && g.simTime - lt.t >= this.ai.decoy.read;
  }

  /** the user's set this ball came from, if it is one (ContactSystem.lastSetResult) */
  private userSet(g: AiHost): SetResult | null {
    const r = g.contact.lastSetResult;
    const lt = g.ball.lastTouch;
    return r && lt?.kind === 'set' && lt.athlete === r.athlete && lt.t === r.t ? r : null;
  }

  /** at its start as the setter gets to the ball: the first slow step in, towards where its set will be hit */
  private drift(g: AiHost): void {
    const a = this.athlete;
    const { drift: D } = this.ai.approach;
    const at = this.lane.quick || a.state !== 'ground' || !g.ball.active ? null : (this.setAt?.(g) ?? null);
    const lt = g.ball.lastTouch;
    // (and on with it while it reads the set)
    const on = at !== null ? g.simTime > at - D.from : this.isMySet(g) && lt !== null && g.simTime - lt.t < D.from;
    const s = this.start;
    if (!on || Math.hypot(a.pos.x - s.x, a.pos.z - s.z) > this.ai.transitionReady) return;
    const d = _run.set(this.lane.x - a.pos.x, 0, this.lane.z - a.pos.z).normalize();
    a.cmd.moveX = d.x * D.pace;
    a.cmd.moveZ = d.z * D.pace;
    a.cmd.sprint = true;
  }

  step(_dt: number, g: AiHost): void {
    const a = this.athlete;
    const now = g.simTime;
    if (!this.enabled) return;
    if (this.phase === 'ready') this.room = this.roomFor(g);
    const face = netYaw(a.side);
    // (for the picture: hitMotion.ts)
    a.hitting =
      this.plan && this.phase !== 'ready'
        ? { at: now, plan: this.plan, meets: null, from: this.setFrom, lost: this.pulledUp || this.decoy(g) }
        : null;
    switch (this.phase) {
      case 'ready': {
        const arc = this.semiArc(g);
        const spot = this.holdSpot ?? arc?.start ?? this.start;
        // (walked to on a moment there is time for; else a run, and the footwork never runs it backwards)
        // (going with the setter it is open to them, as it will be when its run starts, and watches them and
        // the ball; it does not turn after them as it goes past, nor its back to the net. It gets there at a
        // run: it has the flight of the pass to do it in)
        const pace = arc ? 1 : this.readyPace;
        moveTo(a, spot.x, spot.z, {
          face: arc?.face ?? this.readyFace ?? face,
          open: arc ? face : undefined,
          arrive: 0.5,
          urgency: pace,
          sprintDist: arc ? 0 : pace < 1 ? Infinity : undefined,
        });
        const lt = g.ball.lastTouch;
        this.drift(g);
        // a called run: off the net first, then the approach
        const run = this.pendingRun;
        // (a ball that went somewhere else, or a run there is no longer time for, is dropped)
        if (run && (!g.ball.active || run.tc - now < this.ai.transition.setOff)) {
          this.pendingRun = null;
          this.missedRun = g.ball.active;
        } else if (run && a.state === 'ground' && this.readyToRun(spot, now, run.tc - riseTime(a.jumpMax))) {
          this.pendingRun = null;
          const air = this.insideYaw(run.contact.x, run.contact.z) ?? face;
          const plan = planToPoint(a, now, run.contact, run.tc, face, air, undefined, this.behind, true);
          if (plan && plan.error < 0.6) {
            this.runPlan(plan, g);
            break;
          }
          // can't get there in time: wait for a high ball
          this.missedRun = true;
        }
        // (a quick or a fast set starts from off the net: one still at the net after a block keeps backing off)
        const offNet = Math.abs(a.pos.z) >= this.ai.transition.approachOff;
        if (this.passToSetter && g.ball.active && a.state === 'ground' && lt !== this.quickFor && lt?.athlete !== a) {
          const ps = this.passToSetter(g);
          // (ps.t: its takeoff, too near now to set off on the run)
          const gone = !!ps && ps.t - now <= this.ai.transition.setOff;
          // the middle backs off the net to its approach start before the quick
          if (ps && offNet && !gone && now >= this.arcRetryT && this.readyToRun(spot, now, ps.t)) {
            // a pin hitter runs a fast set (a go, a fast back) on some good passes: already
            // running when the setter touches it, met as soon after as the set's speed has it there
            const fast = !this.lane.quick && g.rng.next() < this.ai.tempo.share;
            const contact = new THREE.Vector3(this.lane.x, attackHeight(a), this.lane.z);
            const plan = this.lane.quick
              ? planQuick(a, now, quickSpot(ps.x, a.side, this.inFront), ps.t, face, face, undefined, true, arc ?? undefined)
              : fast
                ? planToPoint(
                    a,
                    now,
                    contact,
                    ps.t + setTime({ x: ps.x, z: ps.z ?? SETTER_SPOT.z * a.side }, this.lane, this.ai.tempo.flight),
                    face,
                    this.insideYaw(contact.x, contact.z) ?? face,
                    undefined,
                    0,
                    true,
                  )
                : null;
            // going round the setter and not yet on its circle with the run's start still to come:
            // it keeps going there, and plans again halfway to that start (not standing still)
            const early =
              !!arc &&
              !!plan &&
              Math.hypot(a.pos.x - spot.x, a.pos.z - spot.z) >= this.ai.transitionReady &&
              plan.tStart - now > 2 / SIM.hz;
            if (early) {
              this.arcRetryT = now + (plan!.tStart - now) / 2;
              break;
            }
            this.quickFor = lt;
            if (plan && plan.error < this.ai.approachMiss) {
              this.take(plan);
              this.setFrom = { x: ps.x, z: ps.z ?? SETTER_SPOT.z * a.side };
              this.plannedAround = this.around;
              this.tempo = !this.lane.quick;
              this.phase = 'approach';
              this.swung = false;
              this.err = g.rng.gauss() * (this.ai.attackErr + (1 - this.skill) * 0.06);
              break;
            }
            // a quick it cannot get to from here: none this ball, and the setter is told
            if (this.lane.quick) this.missedRun = true;
          } else if (gone && this.lane.quick) {
            // still backing off the net after a block as the moment to set off goes by: no quick
            // this ball, and the setter is told (yours sees their call strip say High), not left
            // to set a middle who is late for it (issue #135)
            this.quickFor = lt;
            this.missedRun = true;
          }
        }
        // out of system a hitter who won't swing at the high ball sets it back over the net with the
        // hands (`AI.outOfSystemFree`; never your set: that one is always hit). The team sends this
        // hitter to it at once (TeamAI: the third ball), not when it is about to drop
        if (g.ball.active && this.isMySet(g) && this.freeFor !== lt) {
          this.freeFor = lt;
          const F = this.ai.outOfSystemFree;
          if (F > 0 && !this.inSystem() && !this.userSet(g) && g.rng.next() < F) this.outOfReach = this.setOver = lt;
        }
        if (g.ball.active && this.isMySet(g) && a.state === 'ground' && this.outOfReach !== lt) {
          const pred = g.ball.ensurePrediction(g.env);
          const aim = this.chooseAim(g, pred.land.x);
          // (a run inside faces where it is going: the swing goes with the run)
          const airYaw = this.insideYaw(pred.land.x, pred.land.z) ?? yawFromDir(aim.x - this.lane.x, aim.z - this.lane.z);
          const plan = planApproach(a, pred, now, face, airYaw, undefined, this.behind, true);
          // a set they can't get to (or one on its way over the net) is not jumped for: nobody goes
          // up beside a ball they can't touch (the team keeps it in play if it can). Nor does a back-row hitter
          // caught in front of the line run back behind it for one: nobody jumps away from the net to hit
          const back = plan && this.backRow ? plan.dir.z * a.side * plan.total : 0;
          if (plan && (plan.error >= this.ai.approachMiss || plan.contact.z * a.side < 0 || back > this.ai.backRow.retreat))
            this.outOfReach = lt;
          else if (plan) {
            this.take(plan);
            this.setFrom = lt?.athlete ? { x: lt.athlete.pos.x, z: lt.athlete.pos.z } : null;
            this.tempo = false;
            this.phase = 'approach';
            this.swung = false;
            const s = 1 - this.skill;
            this.err = g.rng.gauss() * (this.ai.attackErr + s * 0.06);
          }
        }
        break;
      }
      case 'approach': {
        const p = this.plan!;
        const running = now >= p.tStart - 1e-6;
        // a middle who planned its quick off its own read of the pass, then hears the setter's call
        // off the net before its run is under way: it goes with the setter instead (AI.semiMiddle),
        // onto its circle round them, and plans the quick again from there
        if (this.lane.quick && !this.tempo && !sameAround(this.ai, this.around, this.plannedAround) && !running) {
          this.phase = 'ready';
          this.plan = null;
          this.planted();
          this.quickFor = null;
          this.plannedAround = null;
          break;
        }
        // a run across the court loops in: it turns towards the net as it goes (runDir); one round
        // the setter faces them on the way (runFace)
        const d = runDir(p, a.pos, _run);
        if (running) {
          const pace = runPace(p, now);
          a.cmd.moveX = d.x * pace;
          a.cmd.moveZ = d.z * pace;
          a.cmd.sprint = true;
        } else stop(a);
        a.cmd.faceYaw = runFace(p, d);
        if (now >= p.tPress - 1e-6) {
          // (a decoy runs the whole approach in all the same: it stops on its plant, `load`)
          a.jumpPress();
          this.phase = 'load';
        }
        break;
      }
      case 'load': {
        const p = this.plan!;
        stop(a, runFace(p, runDir(p, a.pos, _run)));
        // a decoy: the set went to someone else, and it saw that by the time it would leave the floor.
        // The whole approach, both steps of the plant, which stop the run, and no jump: it stands up out
        // of it. A hitter in the air as the setter has it (a first-tempo hitter) can't stop, and jumps
        if (a.state === 'load' && now >= p.tPress + this.ai.decoy.plant && this.decoy(g)) {
          a.pullUp();
          this.planted();
          this.pulledUp = true;
          this.phase = 'recover';
          break;
        }
        if (now >= p.tPress + p.hold - 1e-6) {
          a.jumpRelease();
          this.phase = 'air';
        }
        break;
      }
      case 'air': {
        const p = this.plan!;
        stop(a, p.airYaw);
        // on top of the net with a hand across from it: no arm swings there, both hands go to it and push
        // (one it could hit cleanly before it gets there, it hits)
        const push = !this.swung && a.state === 'air' && this.isMySet(g) ? this.pushAt(g, now) : null;
        // draw the arm back early in the jump (a middle does it before the set arrives)
        if (!this.swung && a.state === 'air' && a.stateT > 0.04 && !a.action && !push) g.contact.beginWindup(a);
        // (a quick hitter jumps before the set: swing only if it came to us)
        if (!this.swung && a.state === 'air' && this.isMySet(g)) {
          const info = g.contact.ideal(a, now, 0.6);
          if (info && a.hitting) a.hitting.meets = info.t;
          const w = a.action?.kind === 'windup' ? a.action : null;
          if (push) {
            if (now >= push.t - TIMING.joustArm - 1e-4) {
              // (pushed straight over, short, if nobody gets a hand to it)
              a.aiAim.copy(this.softAim(g, 'tip', info?.ball ?? this.hitPoint(g, push.at.x), push.t));
              g.contact.startJoust(a);
              this.lastShot = 'joust';
              this.swung = true;
            }
            break;
          }
          const lead = ContactSystem.swingLead(w ? ContactSystem.chargeFor(now - w.t0) : 1);
          // off your set: a green one is swung perfectly; a bad one is harder to time and gets tipped or rolled more
          const us = this.userSet(g);
          let err = us?.green ? 0 : us ? this.err * (1 + (this.ai.badSetErr - 1) * (1 - us.quality)) : this.err;
          const tipChance = us?.green ? 0 : us ? this.tipChance * (1 + (this.ai.badSetTip - 1) * (1 - us.quality)) : this.tipChance;
          // a late arm still swings (graded late through aiErr): a hitter never lets the set drop past
          if (info && now >= info.t - lead + Math.min(err, 0) - 1e-4) {
            // under the ball: never a weak swing at the deep court. The hitter either feels it and
            // plays it off-speed, or swings through it hard (and it sails long)
            const under = err < -TIMING.spikeGood;
            const adjust = under && g.rng.next() < this.ai.offSpeed.adjust;
            this.lastShot = '';
            let aim = adjust ? this.offSpeedAim(g, info.ball.x, info.ball, info.t) : this.chooseAim(g, info.ball.x, info.ball, info.t, us);
            if (adjust) err *= this.ai.offSpeed.timing;
            // (a tip that would float over the block is rolled over it instead, unless that is all they can do with this ball)
            if (adjust && this.lastShot === 'tip' && !this.tipIsOn(g, info, aim)) {
              aim = this.softAim(g, 'roll', info.ball, info.t);
              this.lastShot = 'roll';
            }
            a.aiAim.copy(aim);
            // a roll shot over a closed block is a soft swing
            let roll = this.lastShot === 'roll';
            const wipes = this.lastShot === 'recycle' || this.lastShot === 'wipe';
            const chosen = roll || wipes || this.lastShot === 'tip';
            // (one draw: a tip, or in a lower league a light hit at a defender, `AI.lightHit`)
            const r = chosen ? 0 : g.rng.next();
            if (!chosen && !under && !us?.green && r >= tipChance && r < tipChance + this.ai.lightHit.share) {
              a.aiAim.copy(this.lightHitAim(g));
              this.lastShot = 'roll';
              roll = true;
            }
            let tip = chosen || roll || r < tipChance;
            if (tip && !chosen && !roll) {
              // (not chosen for its spot yet: and if it has to be a lob, it is no tip, but for a hitter in trouble)
              const spot = this.softAim(g, 'tip', info.ball, info.t);
              tip = this.tipIsOn(g, info, spot);
              if (tip) {
                a.aiAim.copy(spot);
                this.lastShot = 'tip';
              }
            }
            // (a soft hand is up there and waits: there is little of its timing to get wrong)
            if (tip && !adjust) err *= this.ai.offSpeed.timing;
            // release the wind-up (AI holds long enough for full power); no wind-up = full swing.
            // (Swinging through a ball it is under is a full swing too: the early release must not
            // make it a light one)
            if (under && !adjust && !tip) g.contact.startSwing(a, { aiErr: err });
            else {
              const soft = { aiErr: err, tip, push: wipes, shot: roll ? ('roll' as const) : undefined };
              if (!g.contact.releaseWindup(a, soft)) g.contact.startSwing(a, soft);
            }
            this.swung = true;
          }
        }
        if ((a.state !== 'air' && this.swung) || (a.state === 'ground' && !this.swung && a.stateT > 0.3)) {
          this.planted();
          this.phase = 'recover';
        }
        break;
      }
      case 'recover': {
        // (up out of its plant it turns to the ball)
        stop(a, this.pulledUp && g.ball.active ? faceToward(a, g.ball.pos.x, g.ball.pos.z) : face);
        if (this.pulledUp && a.state === 'ground' && a.speed < this.ai.decoy.still && now >= this.plan!.tPress + this.ai.decoy.up) {
          // pulled up, stopped and upright again: on with the play
          this.pulledUp = false;
          this.phase = 'ready';
          this.plan = null;
          this.settle();
        } else if (!this.pulledUp && a.state === 'ground' && a.stateT > 0.35) {
          if (a.action?.kind === 'swing' && a.action.resolved) a.endAction();
          this.phase = 'ready';
          this.plan = null;
          this.settle();
        }
        break;
      }
    }
  }

  /**
   * Off your green set: the bounce. A full swing as steep as the net allows: of the spots a
   * full-speed spike from `from` brings down inside the court and over the tape (straight ahead
   * or across, at AI.greenBounce.depths from the net), the nearest one that does not cross the
   * net over a blocker's hands. A pin hitter going inside (AI.insideRun) bounces it where the run
   * is going, if that is clear: the swing is along the run, with the body's speed in it. Null
   * when no such shot exists (a ball hit from too deep, a block across everything).
   */
  private bounce(g: AiHost, from: V3, hitX: number, tHit: number): THREE.Vector3 | null {
    const a = this.athlete;
    const B = this.ai.greenBounce;
    const opp = -a.side;
    const hw = COURT.halfWidth;
    const full = CONTACT.spikePerfect * a.stats.power;
    // the hands that will be there: blockers up or going up now, and one still closing along the
    // net (it will be up where it is running to); one standing still can't get up in time
    const flight = B.lead.react + Math.abs(a.pos.z) / B.lead.speed;
    const lead = Math.max(0, tHit - g.simTime) + flight;
    const hands = this.blockers()
      .filter((b) => Math.abs(b.pos.z) < 1.4)
      .filter((b) => b.state === 'air' || b.state === 'load' || b.action?.kind === 'block' || Math.abs(b.vel.x) > B.closing)
      .map((b) => b.pos.x + b.reachX + b.vel.x * (b.state === 'ground' ? lead : flight));
    const out = { x: 0, y: 0, z: 0 };
    const w = { x: 0, y: 0, z: 0 };
    const land = { x: 0, y: 0, z: 0 };
    /** can a full swing put it down at (x, z): in, over the tape, and not over a blocker's hands? */
    const ok = (x: number, z: number): boolean => {
      const dx = x - from.x;
      const dz = z - from.z;
      // (hit on the move, the body's speed along the shot is in the ball: see ContactSystem)
      const speed = full + a.swingCarry * Math.max(0, (a.vel.x * dx + a.vel.z * dz) / (Math.hypot(dx, dz) || 1));
      solveSpeedToFloor(from, x, z, speed, CONTACT.spikeSpinPerfect, out, w, land);
      // a full swing can't bring it down there, or it would not clear the tape
      if (Math.hypot(land.x - x, land.z - z) > B.fit || Math.abs(land.x) > hw - B.lineIn) return false;
      const c = netClearance(from, out, w);
      if (!c || c.y < g.env.netTop + BALL.radius + B.clear) return false;
      // past the block: not over a blocker's hands at the tape, nor through them where they reach,
      // AI.blockReachBand m either side of the net (a sharp cross from the pin runs along the net:
      // it passes the hands before the tape)
      const k = this.ai.blockReachBand / Math.max(this.ai.blockReachBand, Math.abs(from.z));
      const near = c.x - (c.x - from.x) * k;
      const far = c.x + (c.x - from.x) * k;
      const w0 = CONTACT.blockHalfWidth + BALL.radius;
      return !hands.some((bx) => Math.abs(c.x - bx) < w0 + B.hands || Math.min(Math.abs(near - bx), Math.abs(far - bx)) < w0 + B.reach);
    };
    // going inside: with the run, where the body is already going
    const run = this.runsInside();
    if (run !== null)
      for (const depth of B.depths) {
        const z = opp * depth;
        const x = clamp(from.x + run * Math.abs(z - from.z), -hw + B.edgeIn, hw - B.edgeIn);
        if (ok(x, z)) return new THREE.Vector3(x, 0, z);
      }
    // straight ahead, and across the court either way
    const e = hw - B.edgeIn;
    const xs = [clamp(hitX, -e, e), -e, -hw * 0.5, 0, hw * 0.5, e];
    let best: THREE.Vector3 | null = null;
    let bestD = Infinity;
    for (const depth of B.depths) {
      for (const x of xs) {
        const z = opp * depth;
        // the steepest one wins: the shortest way to the floor
        const far = Math.hypot(x - from.x, z - from.z);
        if (far >= bestD || !ok(x, z)) continue;
        bestD = far;
        best = new THREE.Vector3(x, 0, z);
      }
    }
    return best;
  }

  /**
   * On a run inside (AI.insideRun), in the air and still moving with it: how far the body goes
   * along the net for each metre towards it (signed, x per z). Null otherwise.
   */
  private runsInside(): number | null {
    const a = this.athlete;
    const toNet = -a.side * a.vel.z;
    if (!this.plan?.inside || toNet < 0.5) return null;
    return a.vel.x / toNet;
  }

  /** the moment to push a ball on top of the net against the hands across from it, if that is what this set has come to (null: it is one to hit or tip) */
  private pushAt(g: AiHost, now: number) {
    const top = g.contact.joustAt(this.athlete);
    if (!top?.onNet || !this.facesHands(g, top.at.x)) return null;
    const clean = g.contact.ideal(this.athlete, now, TIMING.contactLookahead);
    const off = CONTACT.joust.net;
    return clean && clean.t < top.t && clean.d < CONTACT.spikeReachStretch && Math.abs(clean.ball.z) > off ? null : top;
  }

  /** a blocker is up across the net from a ball at `x`, the hands not taken away */
  private facesHands(g: AiHost, x: number): boolean {
    return this.blockers().some(
      (b) => b.state === 'air' && b.blockShape !== 'hide' && Math.abs(blockHands(b).x - x) < g.contact.blockHalfSpan(b),
    );
  }

  /** everyone on the other side who could dig it, able to move `read` s after the hit */
  private diggers(read: number): Digger[] {
    return this.defenders().map((d) => {
      // a blocker in the air comes down first
      let down = 0;
      if (d.state === 'air') {
        const vy = d.vel.y;
        down = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * BALL.gravity * d.pos.y))) / BALL.gravity + PLAYER.landRecover;
      } else if (d.state === 'land') down = Math.max(0, PLAYER.landRecover - d.stateT);
      return { x: d.pos.x, z: d.pos.z, ready: Math.max(read, down), speed: d.stats.approachSpeed };
    });
  }

  /** the open floor for a tip or a roll shot from `from`, met at `tHit`, over the block as it will be (src/ai/softSpot.ts) */
  private softPlan(g: AiHost, shot: SoftShot, from: V3, tHit: number) {
    const opp = -this.athlete.side as 1 | -1;
    return softSpot(this.ai, shot, from, opp, g.env.netTop, this.diggers(this.ai.defence.hitReact), this.handsUp(g, tHit), () =>
      g.rng.next(),
    );
  }

  /** the block as it will be from `tHit` on */
  private handsUp(g: AiHost, tHit: number): HandsUp[] {
    const lead = Math.max(0, tHit - g.simTime);
    return this.blockers()
      .filter((b) => Math.abs(b.pos.z) < CONTACT.soft.blockNear)
      .map((b) => ({ x: blockHands(b).x, half: g.contact.blockHalfSpan(b), top: (t: number) => handsTop(b, t + lead) }));
  }

  /** how long (s) a tip from `from` is in the air to `to`, over the block as it will be */
  private tipTime(g: AiHost, from: V3, to: V3, tHit: number): number {
    return softTime('tip', from, to.x, to.z, g.env.netTop, this.handsUp(g, tHit));
  }

  /** a tip to `spot` would not float up for the defence (`AI.softShot.lob`), or getting it over is all this hitter can do */
  private tipIsOn(g: AiHost, info: IdealInfo, spot: V3): boolean {
    return this.inTrouble(g, info) || this.tipTime(g, info.ball, spot, info.t) <= this.ai.softShot.lob;
  }

  /** a ball this hitter only gets over the net: out of a comfortable reach, or met low */
  private inTrouble(g: AiHost, ball: IdealInfo): boolean {
    return ball.d > CONTACT.spikeReach || ball.ball.y < g.env.netTop + this.ai.softShot.low;
  }

  /**
   * Where a tip or a roll shot goes: to the open floor, for a hitter who has looked (`AI.softShot.eye`
   * of the time); one who has not drops it over the block in front of them, or rolls it at the middle.
   */
  private softAim(g: AiHost, shot: SoftShot, from: V3, tHit: number): THREE.Vector3 {
    const S = this.ai.softShot;
    if (shot === 'tip' && this.tipTo) return this.tipTo(from);
    if (g.rng.next() < S.eye) {
      const spot = this.softPlan(g, shot, from, tHit);
      return new THREE.Vector3(spot.x, 0, spot.z);
    }
    const [near, far] = S.blind[shot];
    return new THREE.Vector3(from.x * S.blind.across, 0, -this.athlete.side * lerp(near, far, g.rng.next()));
  }

  /**
   * The open spot for a full-speed spike from `from` (see openShot), against the defence as it
   * stands: they can move `read` s after the hit (a blocker in the air comes down first).
   */
  private openSpot(g: AiHost, from: V3, tHit: number, read: number, misread: boolean) {
    const a = this.athlete;
    const diggers = this.diggers(read);
    // each blocker at the net: where their hands will be as the ball crosses, and how high: in the
    // air, the top of this jump; still on the floor, rising from a jump taken right now
    const blocks: BlockHands[] = this.blockers()
      .filter((b) => Math.abs(b.pos.z) < 1.4 && !(misread && b.isUser))
      .map((b) => {
        const hands = b.standReach + 0.04;
        const x = b.pos.x + b.reachX + b.vel.x * (0.05 + Math.abs(a.pos.z) / 20);
        if (b.state === 'air') {
          const top = hands + (b.vel.y > 0 ? b.pos.y + (b.vel.y * b.vel.y) / (2 * BALL.gravity) : b.pos.y);
          return { x, top: () => top };
        }
        const lead = Math.max(0, tHit - g.simTime) - (b.state === 'load' ? 0 : PLAYER.loadMin);
        const v0 = Math.sqrt(2 * BALL.gravity * b.jumpMax);
        const rise = (tau: number) => (tau <= 0 ? 0 : tau >= v0 / BALL.gravity ? b.jumpMax : v0 * tau - 0.5 * BALL.gravity * tau * tau);
        return { x, top: (t: number) => hands + rise(t + lead) };
      });
    const opp = -a.side as 1 | -1;
    return openShot(this.ai, from, CONTACT.spikePerfect * a.stats.power, CONTACT.spikeSpinPerfect, opp, g.env, diggers, blocks, () =>
      g.rng.next(),
    );
  }

  /**
   * A light hit (`AI.lightHit`): a soft roll shot at one of the defenders behind the 3 m line,
   * landing about where they stand (`spread` m, 1 sd), never short of `short` m. With nobody back
   * there, at the middle of the court.
   */
  lightHitAim(g: AiHost): THREE.Vector3 {
    const opp = -this.athlete.side;
    const L = this.ai.lightHit;
    const hw = COURT.halfWidth;
    const back = this.defenders().filter((d) => Math.abs(d.pos.z) > COURT.attackLine + L.behind && Math.sign(d.pos.z) === opp);
    const at = back.length ? back[Math.min(back.length - 1, Math.floor(g.rng.next() * back.length))].pos : { x: 0, z: opp * L.empty };
    const x = clamp(at.x + g.rng.gauss() * L.spread, -hw + L.side, hw - L.side);
    const z = clamp(Math.abs(at.z) + g.rng.gauss() * L.spread, L.short, COURT.halfLength - L.end);
    return new THREE.Vector3(x, 0, opp * z);
  }

  /**
   * A hitter under the ball doesn't take a weak swing at the deep court: it plays the ball off-speed
   * (`AI.offSpeed`): pushed at the outer edge of the outside hand of a block in front (a wipe: off
   * it and out), or tipped or rolled over it onto the open floor.
   */
  offSpeedAim(g: AiHost, hitX: number, from = this.hitPoint(g, hitX), tHit = g.simTime): THREE.Vector3 {
    const opp = -this.athlete.side;
    const O = this.ai.offSpeed;
    const up = this.blockers().filter((b) => Math.abs(b.pos.z) < 1.4 && Math.abs(blockHands(b).x - hitX) < O.blockNear);
    let r = g.rng.next() * (O.roll + O.tip + (up.length ? O.wipe : 0));
    if (up.length) {
      r -= O.wipe;
      if (r < 0) {
        const outer = up.reduce((p, q) => (Math.abs(blockHands(q).x) > Math.abs(blockHands(p).x) ? q : p));
        const hx = blockHands(outer).x;
        this.lastShot = 'wipe';
        return new THREE.Vector3(hx + Math.sign(hx || 1) * g.contact.blockHalfSpan(outer) * O.wipeEdge, 0, opp * O.wipeZ);
      }
    }
    this.lastShot = r < O.tip ? 'tip' : 'roll';
    return this.softAim(g, this.lastShot as SoftShot, from, tHit);
  }

  /** about where this hitter meets a ball at `hitX` along the net, when the ball itself is not known yet */
  private hitPoint(g: AiHost, hitX: number): V3 {
    return { x: hitX, y: g.env.netTop + this.ai.softShot.over, z: this.athlete.pos.z };
  }

  /**
   * Pick a shot. A hitter who sees the court (in system; out of system `AI.openShotOut` of the
   * time) hits the open spot if there is one: round the block or over it, where no defender gets a
   * platform under it in time. Otherwise their usual shots: line, cross, a sharp angle, the seam
   * (a middle: steep and short, behind the off-blocker), steering away from the block's hands;
   * against a closed block a roll shot over it or a wipe off the outside hand.
   * Off your set (`us`) your touch decides: off a green set their defence starts late, every spot
   * the hitter finds is open and it never swings through the block's hands or uses the block; off
   * an early or late one it doesn't look for the open spot.
   */
  chooseAim(g: AiHost, hitX: number, from?: V3, tHit = g.simTime, us: SetResult | null = null): THREE.Vector3 {
    const a = this.athlete;
    const opp = -a.side; // the other court
    const hw = COURT.halfWidth;
    const green = us?.green ?? false;
    const sees = this.inSystem();
    // (playability: now and then the user's block is misread, as if it weren't there)
    const userUp = this.blockers().some((b) => b.isUser && Math.abs(b.pos.z) < 1.4);
    const misread = userUp && g.rng.next() < this.ai.userBlockMisread;
    // off your green set: bounce it, straight down past the one block that is left
    if (green && from) {
      const b = this.bounce(g, from, hitX, tHit);
      if (b) {
        this.lastShot = 'bounce';
        return b;
      }
    }
    // off your early or late set there is no open spot: the setter's touch decides the point
    const badSet = !!us && !green && us.grade !== 'Good';
    // (from the back row the hitter sees less of the court: it looks for the spot less often; off
    // your green set it always looks)
    const looks = green || !this.backRow || g.rng.next() < this.ai.pipe.open;
    // (in system it looks `openShotIn` of the time, out of system `openShotOut`)
    const I = this.ai.openShotIn;
    const looksOpen = green || (sees ? I >= 1 || g.rng.next() < I : g.rng.next() < this.ai.openShotOut);
    if (from && !badSet && looks && looksOpen) {
      // off your green set their defence starts late (AI.greenSetDigDelay) and the hitter takes any spot it finds
      const open = this.openSpot(g, from, tHit, green ? this.ai.greenSetDigDelay : this.ai.defence.hitReact, misread);
      // the hitter goes for the hardest spot to dig even when it isn't quite open
      if (open && (green || open.margin >= -this.ai.openShotStretch)) {
        this.lastShot = 'open';
        return new THREE.Vector3(open.x, 0, open.z);
      }
    }
    // it saw no open spot for a hard swing (or did not look), and the floor behind the block is open: a tip, because it scores there
    const S = this.ai.softShot;
    if (from && !badSet && !green && g.rng.next() < S.eye * S.take) {
      const tip = this.softPlan(g, 'tip', from, tHit);
      if (tip.margin >= S.open && tip.time <= S.lob) {
        this.lastShot = 'tip';
        return new THREE.Vector3(tip.x, 0, tip.z);
      }
    }
    // line = straight down our sideline; cross = to the far corner
    const lineX = clamp(hitX, -hw + 0.6, hw - 0.6);
    const crossX = -Math.sign(hitX || 1) * (hw - 1.0);
    // the receiving team's right hand is +x for the home side, -x for the away side
    const zone1X = opp * (hw - 1.2);
    const options = this.lane.quick
      ? [
          // a middle is met right over the net: it hits down, steep and short, into the hole behind
          // the off-blocker and in front of the back row; now and then deep to zone 1 or 5
          { x: -zone1X, z: opp * this.ai.quickShot.cut, w: 1, name: 'cut' },
          { x: zone1X, z: opp * this.ai.quickShot.cut, w: 1, name: 'cut' },
          { x: hitX * 0.5, z: opp * this.ai.quickShot.down, w: 1, name: 'down' },
          { x: zone1X, z: opp * 7.3, w: this.ai.quickShot.deep, name: 'zone 1' },
          { x: -zone1X, z: opp * 7.3, w: this.ai.quickShot.deep, name: 'zone 5' },
        ]
      : [
          { x: lineX, z: opp * 7.6, w: 1, name: 'line' },
          { x: crossX, z: opp * 6.8, w: 1.2, name: 'cross' },
          { x: crossX * 0.9, z: opp * 3.6, w: 0.5, name: 'sharp' },
          // a steep cut inside the block: risky, the shot when the block has closed
          { x: crossX * 0.92, z: opp * 2.8, w: 0.22, name: 'cut' },
          { x: hitX * 0.15, z: opp * 6.5, w: 0.6, name: 'seam' },
        ];
    // going inside, the swing goes with the run more often than anywhere else (off your green set
    // that is the bounce above, or nothing: a green set never swings into the block)
    const run = from && !green ? this.runsInside() : null;
    if (run !== null && from)
      options.push({ x: clamp(from.x + run * (Math.abs(from.z) + 6), -hw + 0.8, hw - 0.8), z: opp * 6, w: 2, name: 'with the run' });
    // from behind the 3 m line (a pipe) the ball is hit deep: the short angles cannot come down
    // that soon (the spike would carry deep, over a different part of the net)
    if (Math.abs(a.pos.z) > COURT.attackLine - this.ai.backRowAim.line)
      for (let i = options.length - 1; i >= 0; i--) if (Math.abs(options[i].z) < this.ai.backRowAim.deep) options.splice(i, 1);
    // off a green set, a controlled swing: only shots a full-speed spike from here can bring down in the court
    if (green && from) {
      const out = { x: 0, y: 0, z: 0 };
      const w = { x: 0, y: 0, z: 0 };
      const land = { x: 0, y: 0, z: 0 };
      const speed = CONTACT.spikePerfect * a.stats.power;
      for (let i = options.length - 1; i >= 0 && options.length > 1; i--) {
        const o = options[i];
        solveSpeedToFloor(from, o.x, o.z, speed, CONTACT.spikeSpinPerfect, out, w, land);
        const inn = this.ai.greenBounce.lineIn;
        if (Math.abs(land.x) > hw - inn || Math.abs(land.z) > COURT.halfLength - inn) options.splice(i, 1);
      }
    }
    // avoid the block: penalise shots whose direction passes over a blocker's hands
    const up = this.blockers()
      .filter((b) => Math.abs(b.pos.z) < 1.4 && !(misread && b.isUser))
      .sort((p, q) => p.pos.x - q.pos.x);
    for (const b of up) {
      for (const o of options) {
        // where does the line from the hitter to the target cross the net?
        const f = Math.abs(a.pos.z) / (Math.abs(a.pos.z) + Math.abs(o.z));
        const cx = hitX + (o.x - hitX) * f;
        // off a green set: where the blocker's hands will be as the ball crosses (they may still be
        // moving; a spike travels ~20 m/s, so a pipe from the 3 m line gives the block longer)
        const L = this.ai.greenBounce.lead;
        const bx = b.pos.x + b.reachX + (green ? b.vel.x * (L.react + Math.abs(a.pos.z) / L.speed) : 0);
        if (Math.abs(cx - bx) < CONTACT.blockHalfWidth + BALL.radius + (green ? this.ai.greenBounce.wide : 0.3))
          o.w *= green ? 0 : this.ai.blockAvoid;
      }
    }
    // a green set with every shot covered: take the one furthest from a blocker's hands
    if (green && options.every((o) => o.w === 0)) {
      let far = options[0];
      let farD = -1;
      for (const o of options) {
        const f = Math.abs(a.pos.z) / (Math.abs(a.pos.z) + Math.abs(o.z));
        const cx = hitX + (o.x - hitX) * f;
        const dmin = Math.min(...up.map((b) => Math.abs(cx - (b.pos.x + b.reachX))));
        if (dmin > farD) {
          farD = dmin;
          far = o;
        }
      }
      far.w = 1;
    }
    // a double block that did not close: hit through the seam (a hitter who looks for it, `AI.seamShot`)
    if (!this.lane.quick && this.ai.seamShot > 0) {
      for (let i = 0; i + 1 < up.length; i++) {
        const xa = up[i].pos.x + up[i].reachX;
        const xb = up[i + 1].pos.x + up[i + 1].reachX;
        const gap = xb - xa - 2 * CONTACT.blockHalfWidth;
        const gx = (xa + xb) / 2;
        if (gap < 0.3 || Math.abs(gx - hitX) > 2.5) continue;
        // extend the line from the contact through the seam to a deep spot on their court
        const dz = Math.abs(a.pos.z);
        const k = (dz + 6.5) / Math.max(0.3, dz);
        const tx = hitX + (gx - hitX) * k;
        if (Math.abs(tx) < hw - 0.3) options.push({ x: tx, z: opp * 6.5, w: this.ai.seamShot, name: 'seam' });
      }
    }
    // a closed block in front: wipe it off the outside hand, or roll it over into the court. Off a
    // bad pass (a high ball into a full block) the hitter uses the block every time it is up
    const covered = options.every((o) => o.w < 0.2);
    if (!green && (covered || !sees) && up.length && !this.lane.quick) {
      const outer = up.reduce((p, q) => (Math.abs(blockHands(q).x) > Math.abs(blockHands(p).x) ? q : p));
      const hx = blockHands(outer).x;
      const out = Math.sign(hx || 1);
      // through the outer edge of the outside hand, on to a spot just out past their sideline
      const edge = hx + out * g.contact.blockHalfSpan(outer) * this.ai.toolEdge;
      const dz = Math.abs(a.pos.z);
      const tx = hitX + (edge - hitX) * ((dz + 6) / Math.max(0.3, dz));
      options.push({ x: tx, z: opp * 6, w: this.ai.toolShot, name: 'tool' });
      options.push({ x: hitX * 0.3, z: opp * 5.2, w: this.ai.rollShot, name: 'roll' });
      // or play it softly off the hands of the inside blocker, for our cover to pick up and go again
      const inner = up.reduce((p, q) => (Math.abs(blockHands(q).x) < Math.abs(blockHands(p).x) ? q : p));
      const ix = blockHands(inner).x;
      options.push({ x: ix, z: opp * 0.2, w: this.ai.recycleShot, name: 'recycle' });
    }
    const total = options.reduce((s, o) => s + o.w, 0);
    let r = g.rng.next() * total;
    for (const o of options) {
      r -= o.w;
      if (r <= 0) {
        this.lastShot = o.name;
        if (o.name === 'roll') return this.softAim(g, 'roll', from ?? this.hitPoint(g, hitX), tHit);
        // (a push at the hands is aimed finely, just behind the net)
        const n = o.name === 'recycle' ? 0.1 : 0.4;
        const x = o.x + g.rng.gauss() * n;
        const z = o.z + g.rng.gauss() * n * (o.name === 'recycle' ? 0 : 1);
        // off a green set the hitter takes a controlled swing: the shot stays inside the lines
        const inn = this.ai.greenBounce.lineIn;
        if (green) return new THREE.Vector3(clamp(x, -hw + inn, hw - inn), 0, opp * clamp(Math.abs(z), 1.5, COURT.halfLength - 0.5));
        return new THREE.Vector3(x, 0, z);
      }
    }
    return new THREE.Vector3(crossX, 0, opp * 6.5);
  }
}
