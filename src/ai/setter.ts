import * as THREE from 'three';
import { BALL, CONTACT, SIM, TIMING, type AiTuning } from '../config';
import { handSetAllowed } from '../game/plays';
import type { V3 } from '../physics/ball';
import type { BallPredictor } from '../physics/predict';
import { solveApex, solveFixedTime, solveFlat, solveOver } from '../physics/solve';
import type { Athlete } from '../game/athlete';
import type { AiHost, Brain } from '../game/brains';
import { oneHandBall, oneHandKind } from '../game/oneHand';
import { highMiss, setSpread } from '../game/setFlight';
import { AI_TOUCH, autoSetJump, HANDS_UP, planSetJump, setHop, takeoffSpot, type SetJumpPlan, type SetTouchKind } from '../game/setJump';
import { moveTo, stop } from './brain';
import { clamp, wrapAngle, yawFromDir } from '../core/mathx';

/** an AI setter's touch on a ball at the tape in its set jump: met with the arms up, sent at once */
export const TIGHT_TOUCH: SetTouchKind = { above: CONTACT.setReachUp, hold: 0 };

/** an AI setter's read of a pass, from the floor (`aiSetterRead`) */
export interface AiSetterRead {
  /** the set jump it goes up in, or null: it sets from the floor */
  jump: SetJumpPlan | null;
  /** a tight pass: the arms go up for it */
  tight: boolean;
  /** it goes up to dump it: how far (m) above the hands the one hand meets it (0: no dump over the tape) */
  dump: number;
  /** when the hands meet it (sim time), or -1 when it never comes down to them */
  t: number;
}

/**
 * How an AI setter on the floor meets the pass now in flight: in a set jump when it jump-sets
 * (`jumps`) and the hop gets its hands to the ball (planSetJump), and with the arms up when the
 * pass is tight. SetterBrain plays it so, and TeamAI.setterTouch times a middle's quick to it, so
 * the quick is run to the touch the setter really makes.
 *
 * A tight pass would be at the net by the time it is down at the hands: the arms go up and it is
 * played higher, before it gets to the tape. From the floor, within `setTight` of the net. A set
 * jump already meets it higher (and sooner, further off the net), so the arms go up on top of the
 * hop only for a ball that would be at the tape even there, part over the net: up there it is
 * still ours to play, a jump set or a joust (issue #135: such a ball is not an overpass). On any
 * other ball the arms stay at the hands (going up was the ball half a metre over the standing
 * hands, and the arms at full stretch).
 *
 * One that `dumps` goes up for it as high as it gets and meets it with one hand, over the tape, as the
 * player's does (`CONTACT.dump`), if it can; if not it plays it as a set, and pushes that over.
 */
export function aiSetterRead(a: Athlete, pred: BallPredictor, now: number, jumps: boolean, dumps = false, netTop = Infinity): AiSetterRead {
  const handsY = a.height + HANDS_UP;
  const th = pred.descendThrough(handsY, now);
  if (th < 0) return { jump: null, tight: false, dump: 0, t: -1 };
  if (dumps) {
    const D = CONTACT.dump;
    const above = a.standReach - D.hand - handsY;
    const up = planSetJump(a, pred, now, { above, hold: 0, jump: D.jump });
    if (up && up.at.y - BALL.radius > netTop && up.at.z * a.side > BALL.radius)
      return { jump: up, tight: false, dump: above, t: up.catchT };
  }
  let jump = jumps ? planSetJump(a, pred, now, AI_TOUCH) : null;
  pred.posAt(jump ? jump.catchT : th, _at);
  const tight = _at.z * a.side < (jump ? BALL.radius : CONTACT.setTight);
  if (jump && tight) jump = planSetJump(a, pred, now, TIGHT_TOUCH);
  const lift = jump ? setHop(a, 0).H : 0;
  const tu = tight ? pred.descendThrough(handsY + lift + CONTACT.setReachUp, now) : -1;
  return { jump, tight, dump: 0, t: tu > 0 ? tu : jump ? jump.catchT : th };
}
const _at: V3 = { x: 0, y: 0, z: 0 };

export interface SetCall {
  /** ball centre target (on the descending branch) */
  target: V3;
  apex: number;
  /** who the set is for (for the rally logic) */
  hitter: Athlete | null;
  /** fixed flight time (quick sets that must meet a hitter already in the air); else `apex` shapes the arc */
  time?: number;
  /** how much harder than off a perfect pass this set is to put on the spot (times the error) */
  err?: number;
  /** how much of a deep set's miss it carries, 0-1 (highMiss, deepShare): all of it out of system, semi-system a share */
  far?: number;
  /** not a set: the setter's own attack, over the net to `target` (`CONTACT.dump`) */
  dump?: boolean;
}

/**
 * Setter: reads the incoming ball, gets under it (hands above the forehead),
 * and sets a solved arc to whatever `call()` asks for. Accuracy degrades with
 * how far the setter had to move and AI.setterAccuracy.
 */
export class SetterBrain implements Brain {
  enabled = true;
  /** whether this ball is ours to set */
  shouldPlay: (g: AiHost) => boolean = () => true;
  call: (g: AiHost) => SetCall | null = () => null;
  onSet: ((call: SetCall) => void) | null = null;
  private v = new THREE.Vector3();
  private p: V3 = { x: 0, y: 0, z: 0 };
  accuracy: number;
  /** how hard this set is for a backup setter (0-1, `AI.backupSet`): it misses by that much more */
  sloppy = 0;
  /** this setter jump-sets any pass not out of system (the team's setter; a backup setter and the drills' feeders set from the floor) */
  jumps = false;
  /** this ball is one the setter means to dump (`AI.dump`) */
  dumps: () => boolean = () => false;
  /** it is going up to dump it with one hand: how far (m) above the hands that hand is (0: it is not) */
  private dumpUp = 0;
  private spot = { x: 0, z: 0 };
  /** bump-set this ball (forearms) instead of hand-setting it: a libero in the front zone (see handSetAllowed) */
  private bump = false;
  private bumpFor: unknown = null;
  /** the nearest the ball has come to the hands so far, while it is within reach */
  private minD = Infinity;
  /** this ball is a tight pass: the arms go up for it (CONTACT.setTight) */
  private tight = false;
  /** where `aim` holds the body, as an angle from the set facing (null: not aiming), and when it last did */
  private aimU: number | null = null;
  private aimT = -Infinity;
  /** playing this ball with the forearms (a bump set), not the hands */
  get bumping(): boolean {
    return this.bump;
  }

  constructor(
    public athlete: Athlete,
    public base: { x: number; z: number },
    public faceYaw: number,
  ) {
    this.accuracy = athlete.ai.setterAccuracy;
  }

  /** how this setter plays: its team's level (docs/adr/0018) */
  private get ai(): AiTuning {
    return this.athlete.ai;
  }

  reset(): void {
    this.athlete.endAction();
    this.athlete.reachUp = 0;
    this.minD = Infinity;
  }

  /** where the ball centre sits when the setter touches it */
  handsPoint(out: THREE.Vector3, at = this.athlete.pos): THREE.Vector3 {
    const a = this.athlete;
    const fx = -Math.sin(this.faceYaw);
    const fz = -Math.cos(this.faceYaw);
    return out.set(at.x + fx * 0.14, at.y + a.height + 0.17, at.z + fz * 0.14);
  }

  step(dt: number, g: AiHost): void {
    const a = this.athlete;
    const ball = g.ball;
    if (!this.enabled) {
      // (a brain switched off, as a drill does, leaves no arms up for a ball it will not play)
      a.reachUp = 0;
      return;
    }
    const mine = ball.inPlay && ball.lastTouch?.athlete !== a && this.shouldPlay(g);
    // the action the last ball was played with (hands, or forearms for a bump set)
    const lastKind = this.bump ? 'pass' : 'set';
    if (!mine) {
      this.minD = Infinity;
      a.reachUp = 0;
      // (back on the floor after a set jump: the next jump is not a set's)
      if (a.grounded && a.airIntent === 'set') a.airIntent = 'attack';
      if (a.action?.kind === lastKind && a.action.resolved && g.simTime - a.action.contactT > 0.4) a.endAction();
      // hands that went up for a ball that never came: drop them, they must not block the next play
      else if (a.action?.kind === lastKind && !a.action.resolved && g.simTime - a.action.t0 > 0.8) a.endAction();
      moveTo(a, this.base.x, this.base.z, { face: this.faceYaw });
      return;
    }
    const pred = ball.ensurePrediction(g.env);
    const fx = -Math.sin(this.faceYaw);
    const fz = -Math.cos(this.faceYaw);
    if (this.bumpFor !== ball.lastTouch) {
      // where would we hand-set it? a libero standing in the front zone bump-sets instead
      this.bumpFor = ball.lastTouch;
      const th = pred.descendThrough(a.height + 0.17, g.simTime);
      if (th > 0) pred.posAt(th, this.p);
      this.bump = th > 0 && !handSetAllowed(a, this.p.z - fz * 0.14);
    }
    // hands above the forehead, or the platform (as in a forearm pass) for a bump set
    const contactH = this.bump ? a.height * 0.34 : a.height + 0.17;
    const reach = this.bump ? 0.45 : 0.14;
    let tc = pred.descendThrough(contactH, g.simTime);
    if (tc < 0) {
      stop(a, this.faceYaw);
      // (just down past the hands' height, it may still be coming nearest them)
      if (!this.bump) this.touch(g, fx, fz, contactH, reach);
      return;
    }
    pred.posAt(tc, this.p);
    // in system the setter goes up for it: the feet go to where the hop takes off from, and the
    // body jumps when its moment comes (if the hop gets the hands there: setJump.ts)
    // (and the arms go up for a tight pass: aiSetterRead. Decided on the floor, kept in the air)
    let jump: SetJumpPlan | null = null;
    if (a.state === 'ground') {
      const read = this.bump ? null : aiSetterRead(a, pred, g.simTime, this.jumps, this.dumps(), g.env.netTop);
      jump = read?.jump ?? null;
      this.tight = !!read?.tight;
      this.dumpUp = read?.dump ?? 0;
    } else if (a.airIntent !== 'set') {
      // (in the air for something else, a block or an attack: no tight set read on the floor holds)
      this.tight = false;
      this.dumpUp = 0;
    }
    const hopping = jump !== null || (a.state !== 'ground' && a.airIntent === 'set');
    const lift = hopping ? setHop(a, 0, this.dumpUp ? CONTACT.dump.jump : undefined).H + this.dumpUp : 0;
    const tu = this.tight ? pred.descendThrough(contactH + lift + CONTACT.setReachUp, g.simTime) : -1;
    // (the hands go up there to meet it: the animator)
    a.reachUp = tu > 0 ? CONTACT.setReachUp : 0;
    if (tu > 0) {
      tc = tu;
      pred.posAt(tc, this.p);
    }
    // stand so the ball drops onto the hands (or the platform)
    let sx = this.p.x - fx * reach;
    let sz = this.p.z - fz * reach;
    if (jump) {
      // (planned facing its set: it is square to it before it leaves the floor, `openTo`)
      const off = takeoffSpot(a, jump, this.spot, this.faceYaw);
      sx = off.x;
      sz = off.z;
      if (autoSetJump(a, jump, g.simTime, this.faceYaw)) a.airIntent = 'set';
    }
    // (far from it they turn and run at it; nearer, they open to the ball and square up to set as it comes)
    const far = Math.hypot(sx - a.pos.x, sz - a.pos.z) > this.ai.chase.turn;
    moveTo(a, sx, sz, { face: far ? undefined : this.openTo(g, tc), arrive: 0.35, sprintDist: 1.5 });
    // (a side step's hips, too, stay on the setter's side)
    if (!far && a.cmd.faceYaw !== null) a.cmd.faceYaw = this.side(a.cmd.faceYaw);
    const until = tc - g.simTime;
    const kindNow = this.bump ? 'pass' : 'set';
    if (until < (this.bump ? TIMING.passLead : this.ai.handsUp.lead) && this.under(until) && (!a.action || a.action.kind !== kindNow))
      a.startAction(kindNow, g.simTime);
    // (a ball that will be over the net at the hands: the net arm goes up for it alone; which way it
    // goes, a push or a flick back, is the set's: doSet)
    // (and for a dump, at every level: the hand is seen going up for it)
    if (a.action?.kind === 'set' && !a.action.resolved && (this.jumps || this.dumpUp) && !this.bump)
      a.action.oneHand = this.dumpUp ? 'dump' : oneHandBall(this.p, a.side) ? (a.action.oneHand ?? 'front') : undefined;
    this.touch(g, fx, fz, contactH, reach);
  }

  /** sure to get the hands under the ball at `p`, `left` s from now (`AI.handsUp`): one still running for it keeps them down */
  private under(left: number): boolean {
    const a = this.athlete;
    if (this.bump || a.state !== 'ground') return true;
    const h = this.handsPoint(this.v);
    return Math.hypot(this.p.x - h.x, this.p.z - h.z) - CONTACT.setRadius < left * a.stats.approachSpeed * this.ai.handsUp.pace;
  }

  /**
   * Where the setter faces while a ball to set is coming (`AI.setterOpen`): at the pass, the passer;
   * once it has read the pass, side on to its set, pivoting round on its own side, square `square` s
   * before the touch. A bump set is played facing the set throughout.
   */
  private openTo(g: AiHost, tc: number): number {
    const a = this.athlete;
    if (this.bump) return this.faceYaw;
    const O = this.ai.setterOpen;
    const lt = g.ball.lastTouch;
    const at = lt?.athlete?.pos ?? g.ball.pos;
    const reading = !!lt && g.simTime - lt.t < O.react && tc - g.simTime > O.square + O.pivot;
    return reading ? this.aim(g, yawFromDir(at.x - a.pos.x, at.z - a.pos.z)) : this.side(this.faceYaw);
  }

  /**
   * A setter's facing kept on its own side (`AI.setterOpen`): `want` as an angle from the set facing,
   * never round through the other way, and given from where the body is now no more than the
   * shortest way round, so the body turns the right way.
   */
  side(want: number): number {
    // (the turn asked for is at most E, or for a body more than E off its set facing (after a chase
    // or a dive) at most that offset: under pi, so the body's shortest way round is the way meant.
    // Only a body exactly pi off its set facing can be asked for a turn of pi, and from there
    // neither way goes through the other side: it is already on it)
    const E = Math.PI - this.ai.setterOpen.edge;
    const u = clamp(wrapAngle(want - this.faceYaw), -E, E);
    const body = clamp(wrapAngle(this.athlete.yaw - this.faceYaw), -E, E);
    return wrapAngle(this.faceYaw + body + clamp(u - body, -E, E));
  }

  /**
   * Faces `want` in steps (`AI.setterOpen.step`): the body holds while the eyes follow, then pivots
   * past it, on the setter's side.
   */
  aim(g: AiHost, want: number): number {
    const O = this.ai.setterOpen;
    const E = Math.PI - O.edge;
    const u = clamp(wrapAngle(want - this.faceYaw), -E, E);
    // (starting from the body, if it was not aiming a moment ago)
    if (this.aimU === null || g.simTime - this.aimT > 2 / SIM.hz) this.aimU = clamp(wrapAngle(this.athlete.yaw - this.faceYaw), -E, E);
    this.aimT = g.simTime;
    const off = u - this.aimU;
    if (Math.abs(off) > O.step) this.aimU = clamp(u + Math.sign(off) * O.lead, -E, E);
    return this.side(this.faceYaw + this.aimU);
  }

  /** contact when the ball reaches the hands (or the platform) */
  private touch(g: AiHost, fx: number, fz: number, contactH: number, reach: number): void {
    const a = this.athlete;
    const ball = g.ball;
    if (this.bump) this.v.set(a.pos.x + fx * reach, a.pos.y + contactH, a.pos.z + fz * reach);
    else this.handsPoint(this.v).y += this.dumpUp;
    const bp = ball.pos;
    const d = Math.hypot(bp.x - this.v.x, bp.y - this.v.y, bp.z - this.v.z);
    // the hands play it where it comes nearest them, much as your catch does (ContactSystem.trySet,
    // which also takes a ball already within a few centimetres at once), or a tight pass as it
    // comes down within the arms' reach above them
    const near = d < (this.bump ? CONTACT.passRadius : CONTACT.setRadius) && ball.vel.y < 0.5;
    const nearest = d >= this.minD || (this.tight && bp.y - this.v.y <= CONTACT.setReachUp);
    // (a ball wholly past the net, its centre more than its radius over, is theirs to play first:
    // rule 11.4.1. The hands leave it, however the plan read it: they go by the ball, not the plan)
    const over = bp.z * a.side < -BALL.radius;
    if (near && !over && (this.bump || nearest)) this.doSet(g);
    this.minD = near ? Math.min(this.minD, d) : Infinity;
  }

  /** how far off this setter's touch is (m, about): more when they were moving, and with a harder ball to play */
  private missBy(call: SetCall): number {
    return this.accuracy * (0.4 + Math.min(1.5, this.athlete.speed) * 0.5) * (call.err ?? 1);
  }

  private doSet(g: AiHost): void {
    const a = this.athlete;
    const call = this.call(g);
    const ball = g.ball;
    if (!call) return;
    const kind = this.bump ? 'pass' : 'set';
    const act = a.action && a.action.kind === kind ? a.action : a.startAction(kind, g.simTime);
    act.resolved = true;
    act.contactT = g.simTime;
    act.airborne = !a.grounded;
    const bp = ball.pos;
    act.contactPoint.set(bp.x, bp.y, bp.z);
    if (call.dump) {
      this.doDump(g, call, act);
      return;
    }
    // a ball over the net two hands can't get round: the team's setter plays it with the net hand
    // (a backup, and a drill's feeder, set it as ever). Read where the ball is now, as TeamAI.callSet
    // does: a ball the read had over the tape that is not at the touch is set with two hands, and drawn so
    act.oneHand = !this.bump && this.jumps && oneHandBall(bp, a.side) ? oneHandKind(bp, call.target, this.faceYaw) : undefined;
    // imprecision: grows when the setter was moving, and with a harder set (a worse pass, a longer set)
    // (a set to you keeps `setToYou` of the miss: below Pro a level hands you a better ball)
    const you = call.hitter?.isUser ? this.ai.setToYou : 1;
    const err = this.missBy(call) * you;
    // (from far off the net at least by its distance, and by how much trouble the setter is in: highMiss, setSpread)
    const H = CONTACT.highSet;
    const dist = Math.hypot(call.target.x - bp.x, call.target.z - bp.z);
    const far = call.far ? call.far * highMiss(dist, g.contact.setterPressure(a, call.target, this.bump)) * you : 0;
    const t = {
      x: call.target.x + g.rng.gauss() * setSpread(err * 0.5, far),
      y: call.target.y,
      z: call.target.z + g.rng.gauss() * setSpread(err * 0.3, far * H.depth),
    };
    if (far > 0) t.z = a.side * Math.max(H.netRoom, a.side * t.z);
    // now and then one gets away onto the top of the net: a tip over the block, or a joust
    // (only a set for the net: not a pipe, nor a high ball from deep, which is aimed off it)
    const tight = g.rng.next() < this.ai.tightSet.share * you;
    if (tight && far === 0 && a.side * call.target.z < this.ai.tightSet.under)
      t.z = a.side * Math.abs(g.rng.gauss()) * this.ai.tightSet.off;
    let apex = call.apex;
    const miss = this.sloppy * you;
    if (miss > 0 && !call.time) {
      const M = this.ai.backupSet.miss;
      t.x += g.rng.gauss() * M.x * miss;
      // (never over the net)
      t.z = a.side * Math.max(0.4, a.side * t.z + g.rng.gauss() * M.z * miss);
      // (however rough, it is still a high ball: the hitter has time to get to it)
      apex = Math.max(t.y + this.ai.backupSet.minApex, apex + g.rng.gauss() * M.apex * miss);
    }
    const out = { x: 0, y: 0, z: 0 };
    const from = { x: bp.x, y: bp.y, z: bp.z };
    if (call.time) solveFixedTime(from, t, Math.max(0.15, call.time + g.rng.gauss() * err * 0.06), { x: 0, y: 0, z: 0 }, out);
    else solveApex(from, t, apex + g.rng.gauss() * setSpread(err * 0.2, far * H.height), { x: 0, y: 0, z: 0 }, out);
    ball.hit(out, { x: 0, y: 0, z: 0 }, 0, g.simTime);
    ball.lastTouch = { athlete: a, kind: 'set', t: g.simTime, side: a.side };
    a.lastTouchT = g.simTime;
    if (this.bump) a.passed(g.simTime, 0);
    g.onAiContact(a, this.bump ? 'pass' : 'set', Math.hypot(out.x, out.y, out.z));
    this.onSet?.(call);
  }

  /**
   * The setter's attack on two, as the player's own dump goes (`CONTACT.dump`, `ContactSystem`): with
   * the ball over the tape, one hand pushes it the flattest way to their floor that clears it;
   * from under the tape two hands lift it over. It misses its spot as a set of this setter's does.
   */
  private doDump(g: AiHost, call: SetCall, act: NonNullable<Athlete['action']>): void {
    const a = this.athlete;
    const D = CONTACT.dump;
    const from = { x: g.ball.pos.x, y: g.ball.pos.y, z: g.ball.pos.z };
    const zero = { x: 0, y: 0, z: 0 };
    const err = this.missBy(call);
    const to = { x: call.target.x + g.rng.gauss() * err * 0.5, y: call.target.y, z: call.target.z + g.rng.gauss() * err * 0.5 };
    const over = g.env.netTop + BALL.radius + D.clear;
    const out = { x: 0, y: 0, z: 0 };
    act.oneHand = this.dumpUp && from.y - BALL.radius > g.env.netTop ? 'dump' : undefined;
    if (act.oneHand) solveFlat(from, to, over + D.loose * Math.min(1, err) * g.rng.next(), D.speed, D.time, zero, out);
    else solveOver(from, to, call.apex, over, D.lift, zero, out);
    g.ball.hit(out, zero, 0, g.simTime);
    // (an attack: their defence reads it as a tip)
    g.ball.lastTouch = { athlete: a, kind: 'tip', t: g.simTime, side: a.side };
    a.lastTouchT = g.simTime;
    g.onAiContact(a, 'tip', Math.hypot(out.x, out.y, out.z));
  }
}
