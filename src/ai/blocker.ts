import { AI, COURT, NET_STEPS, PLAYER } from '../config';
import { clamp, clamp01 } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import type { AiHost, Brain } from '../game/brains';
import type { V3 } from '../physics/ball';
import { atNet, moveTo, netYaw, stop } from './brain';
import { attackKind, pinShade } from './defence';
import { greenFools } from './greenBite';
import { netAccel, netTop, plantTime } from '../game/netSteps';
import { blockDrift, blockPlant, blockRise, handsDown, netFootwork, pickArms, pickFootwork } from './netFootwork';
import { hitterSeenUp, watchHitter } from './read';
import { Scout } from './scout';

/**
 * Where a Mini Rally pin blocker on our right (`r` = 1, world +x) or left (-1) goes up for an attack
 * met `x` along the net, `off` m off it (AI.wing): a pin set on its half, inside or out, on the
 * ball, shaded to the side the hitter hits (`pinShade` of `cross`, how often they hit cross), out
 * to the antenna at most (`outMax`); an inside ball on its half beside the middle; a back-row
 * attack beside the middle, whichever half (all three block the pipe). Beside the middle it closes
 * on our middle itself when it is at the net, at `mateX` (hands to hands, as the middle closes on a
 * pin blocker); else on the attack. Null: not its block (the other half: the other wing's, or the
 * middle's alone).
 */
export function wingSpot(
  x: number,
  off: number,
  r: number,
  mateX: number | null = null,
  cross: number = AI.wing.scoutStart,
): number | null {
  const kind = attackKind(x, off);
  if (kind !== 'back' && Math.sign(x) !== r) return null;
  if (kind !== 'pin') return (mateX ?? x) + r * AI.middle.closeGap;
  return r * Math.min(r * x + pinShade(cross), AI.wing.outMax);
}

/**
 * AI blocker: when the other team sets, predicts where the hitter will meet
 * the ball, shuffles along the net to take away the line, and jumps so its
 * hands peak as the ball crosses. Hands volume is the same as the user's.
 */
export class BlockerBrain implements Brain {
  skill = AI.blockerSkill;
  /** home x along the net */
  homeX: number;
  enabled = true;
  private jumped = false;
  private tJump = -1;
  private targetX = 0;
  private b: V3 = { x: 0, y: 0, z: 0 };
  /** per-set read: reaction delay, misread and jump timing error */
  private setRef: unknown = null;
  private setT = 0;
  private readErr = 0;
  private jumpErr = 0;
  /** a middle's call on this set: go and close on a pin set, or stay with the inside */
  private commit = true;
  /** a middle fooled by the quick: hesitates, and that is too late */
  private fooled = false;
  /** a middle on the user's green set: guesses wrong and commits a lane away (AI.greenBlockGuess) */
  private wrongGuess = false;
  /** reads the middle: on the user's green set this blocker guesses wrong (a team's middle; a drill's lone blocker) */
  guessOnGreen: boolean;
  /** when false the brain only blocks (no base movement) */
  active = true;
  /** also read a `feed` from the other side as the ball to block (drills where the user attacks a coach's toss) */
  readFeed = false;
  /** close this far inside (towards the court centre) of the attack point: a second blocker next to the pin blocker */
  closeInside = 0;
  /** a Mini Rally pin blocker (AI.wing): blocks anywhere on its half of the net and the pipe, goes up late, reaches in the air */
  wing = false;
  /** a wing's middle blocker, whom it closes on beside an inside ball or the pipe */
  mate: () => Athlete | null = () => null;
  /** where a wing's hands go in the air: the spot it was going for (null: straight up) */
  private handsTo: number | null = null;
  /** the set a wing decided on, and whether it helps on that inside ball (it can get there in time) */
  private helpFor: unknown = null;
  private helps = false;
  /** when our middle last pressed for a jump (a wing beside it goes up with it), and its state then */
  private midPressT = -1;
  private midWas = '';
  /** a wing: who their set is for (the hitter it sees go for it; null: it cannot tell) */
  setTo: () => Athlete | null = () => null;
  /** a wing: how often each of their pin hitters has gone inside (`AI.wing.learn`; shared by our wings) */
  reads = new Map<Athlete, number>();
  /** a wing: our team's scouting of their hitters, line or cross (`AI.wing.scout`; the team keeps it, this one only reads it) */
  scout = new Scout();
  /** a wing: its read of this set's hitter, line (0) or cross (1) */
  private cross = AI.wing.scoutStart;
  /** a wing: this set is a pin set it blocks, so its hands stay on its line-up */
  private onPin = false;
  /** a wing: this set is its own pin hitter's, inside (it follows them in), and what that costs its reaction */
  private ownInside = false;
  private surprise = 0;
  /** where the hitter it can see meets the ball (`watchHitter`) */
  private hb: V3 = { x: 0, y: 0, z: 0 };
  /** the hitter it watches on this set (`watchHitter`: whoever it sees go up for it, else who the set is for) */
  private watched: Athlete | null = null;

  /**
   * @param lateralRange how far from home this blocker will go along the net
   * @param closer a middle: reads faster and closes next to the wing blocker on pin sets
   */
  constructor(
    public athlete: Athlete,
    homeX: number,
    public lateralRange: number = AI.blocking.range,
    public closer = false,
  ) {
    this.homeX = homeX;
    this.guessOnGreen = closer;
  }

  reset(): void {
    this.jumped = false;
    this.tJump = -1;
    this.handsTo = null;
    this.onPin = false;
  }

  step(dt: number, g: AiHost): void {
    const a = this.athlete;
    if (!this.enabled) return;
    const now = g.simTime;
    const face = netYaw(a.side);
    const ball = g.ball;
    const lt = ball.lastTouch;
    const theirSet = ball.active && lt && lt.side !== a.side && (lt.kind === 'set' || (this.readFeed && lt.kind === 'feed'));
    // block action housekeeping
    if (a.action?.kind === 'block') {
      g.contact.tryBlock(a, a.action);
      // hands come down on the way down, whatever happened to the set
      // (the ball is usually hit while we are still up, so `jumped` cannot be the gate)
      if (a.action.held && handsDown(a)) {
        a.action.held = false;
        a.action.releaseT = now;
      }
    }
    if (theirSet && lt !== this.setRef) {
      this.setRef = lt;
      this.setT = now;
      const s = 1 - this.skill;
      this.readErr = g.rng.gauss() * (AI.blocking.readErr[0] + s * AI.blocking.readErr[1]);
      this.jumpErr = g.rng.gauss() * (AI.blocking.jumpErr[0] + s * AI.blocking.jumpErr[1]);
      // a middle frozen by the quick, or just late on the read, stays with the inside
      this.commit = g.rng.next() < AI.blocking.commit[0] + this.skill * AI.blocking.commit[1];
      this.fooled = g.rng.next() < AI.blocking.fooled[0] - this.skill * AI.blocking.fooled[1];
      // a green set from the user's setter: exact, at the called tempo, nothing given away early.
      // A middle guesses wrong and commits a lane away. A pin blocker blocks it like any other set:
      // the hitter beats one block, not an empty net. (Off a pass out of system a high ball to a
      // pin fools nobody: greenFools.)
      this.wrongGuess = this.guessOnGreen && greenFools(g, lt);
      if (this.wing) this.readHitter(g);
    }
    // a wing's hands in the air keep going for where it wanted them (late, a side block, as the
    // middle's). On a pin set that is its line-up as it reads it, shaded to the side it takes (read
    // well, the ball on its hands; a poor blocker's read leaves them off it); elsewhere never away
    // from the ball: if that is the other way (it drifted past the ball, or misread it), for the ball
    // itself
    if (!this.wing && this.closeInside > 0) {
      // a drill's closing blocker in the air: its hands stretch for the seam it was running for
      const want =
        a.state === 'air' && a.action?.kind === 'block' && this.handsTo !== null
          ? clamp(this.handsTo - a.pos.x, -AI.middle.reach, AI.middle.reach)
          : 0;
      a.reachX += (want - a.reachX) * Math.min(1, dt / AI.middle.reachTime);
    }
    if (this.wing) {
      const mid = this.mate();
      if (mid?.state === 'load' && this.midWas !== 'load') this.midPressT = now;
      this.midWas = mid?.state ?? '';
      const toBall = this.b.x - a.pos.x;
      const to = this.handsTo === null ? 0 : this.handsTo - a.pos.x;
      const aim = this.onPin || Math.sign(to) === Math.sign(toBall) ? to : toBall;
      const want =
        a.state === 'air' && a.action?.kind === 'block' && this.handsTo !== null ? clamp(aim, -AI.middle.reach, AI.middle.reach) : 0;
      a.reachX += (want - a.reachX) * Math.min(1, dt / AI.middle.reachTime);
    }
    // the middle's whole job is the read: it reacts sooner than the wings
    const RE = this.closer ? AI.blocking.react.middle : AI.blocking.react.pin;
    const react = RE[0] + (1 - this.skill) * RE[1] + this.surprise;
    const reacting = theirSet && now - this.setT > react;
    if (theirSet && !this.jumped && !reacting) {
      stop(a, face);
      // (in its blocking stance at the net, ready to step)
      netFootwork(a, g.blockVersion, a.pos.x, Infinity);
      return;
    }
    if (theirSet && !this.jumped) {
      const { tc, quick } = this.attackAt(g);
      if (tc > 0) {
        if (this.wing && this.wingBlock(g, tc, quick)) return;
        const away = Math.abs(this.b.x - this.homeX);
        // only commit to attacks in (or near) my zone: no automatic triple blocks.
        // A middle also goes with pin sets, to close the block next to the wing.
        const inZone = away < this.lateralRange + AI.blocking.zoneSlack;
        // a quick fools the middle now and then: hesitate and it is too late
        const fooled = quick && this.closer && this.fooled && !this.wrongGuess;
        if (
          !this.wing &&
          Math.abs(this.b.z) < AI.blocking.backCourt &&
          !fooled &&
          (inZone || (this.closer && this.commit) || this.wrongGuess)
        ) {
          const reach = this.lateralRange;
          let want: number;
          if (this.wrongGuess) {
            // fooled by an exact set: committed to another hitter. A pin set: stayed home for the
            // quick; a set in the middle (the quick, the pipe): went with a pin
            if (away > AI.greenBlockGuess / 2) want = this.homeX;
            else want = this.homeX + (this.b.x >= this.homeX ? -1 : 1) * AI.greenBlockGuess;
          } else if (this.closer && away > AI.blocking.closeFar) {
            // close next to the wing blocker, who takes the line; a middle arriving on the
            // run rarely seals the seam perfectly
            want = this.b.x - Math.sign(this.b.x) * AI.blocking.closeBehind + this.misread(tc, now);
          } else {
            // square on the hitter's arm, the ball met there (pinShade: a hitter it knows nothing
            // of; coaching: the head on the ball to take the line, the inside hand on it to take
            // the cross); a drill's second blocker closes a fixed distance inside, on the first.
            // ("Square on" only because `AI.wing.scoutStart` is 0.5, which gives a shade of 0:
            // retune it and the drill's block moves too.)
            const shade = Math.sign(this.b.x) * pinShade();
            const inside = -Math.sign(this.b.x || 1) * this.closeInside;
            want = this.b.x + shade + inside + this.misread(tc, now);
          }
          this.targetX = clamp(want, this.homeX - reach, this.homeX + reach);
          moveTo(a, this.targetX, a.side * AI.blocking.netOff, { face, arrive: AI.blocking.arrive, sprintDist: AI.blocking.sprint });
          this.tJump = this.jumpTime(tc, quick);
          netFootwork(a, g.blockVersion, this.targetX, this.tJump - now);
          const dx = Math.abs(a.pos.x - this.targetX);
          // on time and in position: go up. A middle still on the way gets its hands up
          // anyway when it is near enough to take the seam (a late, half-closed block
          // beats watching), but never from the far side of the court.
          // A drill's second blocker closing on the first is such a middle too: short of its spot it
          // still goes up late from as far as the Mini Rally's middle does (`AI.middle.lateReach`),
          // its hands stretching for the seam (on a go it was never near enough, and stood).
          const closing = this.closeInside > 0;
          const late =
            (this.closer || closing) &&
            now >= this.tJump + AI.blocking.lateAfter &&
            dx < (closing ? AI.middle.lateReach : AI.blocking.lateNear);
          if (closing && late) this.handsTo = this.targetX;
          // (one caught off the net, after a transition, runs in first: it goes up late, from the
          // net, or not at all)
          if (a.canJump() && atNet(a) && this.hitterUp(quick) && ((now >= this.tJump && dx < AI.blocking.upNear) || late)) this.goUp(now);
          return;
        }
      }
    }
    if (!theirSet) this.jumped = false;
    if (!this.active) return;
    if (a.state === 'ground') moveTo(a, this.homeX, a.side * AI.blocking.homeOff, { face, arrive: AI.blocking.homeArrive });
    else stop(a, face);
  }

  /**
   * Where their attack will be met (into `b`) and when (`tc`, below 0: not yet known): around 3.2 m
   * on its way down; a quick or a shoot never gets that high on the way down, it is hit at the top
   * of its arc.
   */
  private attackAt(g: AiHost): { tc: number; quick: boolean } {
    const now = g.simTime;
    const pred = g.ball.ensurePrediction(g.env);
    let tc = pred.descendThrough(AI.blocking.attackY, now);
    let quick = false;
    if (tc < 0) {
      const apex = pred.apex();
      if (apex.t > now && apex.y > AI.blocking.quickApex) {
        tc = apex.t;
        quick = true;
      }
    }
    if (tc > 0) pred.posAt(tc, this.b);
    // the hitter it can see, once they plant or jump: where and when they meet it
    const w = watchHitter(g.athletes, this.athlete.side, g.ball.lastTouch?.athlete ?? null, this.setTo(), pred, now, this.hb, tc);
    this.watched = w.hitter;
    const th = w.t;
    if (th > 0) {
      tc = th;
      this.b.x = this.hb.x;
      this.b.y = this.hb.y;
      this.b.z = this.hb.z;
    }
    return { tc, quick };
  }

  /**
   * A blocker goes up after the hitter it can see (`watched`, read in `attackAt` this step): not
   * before it has seen them plant (a quick: with them, as it comes). One it cannot tell (nobody it
   * can see going for the set) it blocks on its read of the set alone.
   */
  private hitterUp(quick: boolean): boolean {
    const h = this.watched;
    return !h || quick || hitterSeenUp(h);
  }

  /**
   * How far off its line-up on the hitter it is (m along the net), for an attack met at `tc`: its
   * misread of the set, sharpening as the ball comes (with the square of the flight left, as
   * `BallRead`) as it watches the hitter come in, down to what its skill leaves it
   * (`AI.wing.readFloor` × (1 − skill) of the misread it started with).
   */
  private misread(tc: number, now: number): number {
    const flight = tc - this.setT;
    const left = flight > 0 ? clamp01((tc - now) / flight) : 0;
    return this.readErr * Math.max(left * left, AI.wing.readFloor * (1 - this.skill));
  }

  /**
   * A wing's read of their set (AI.wing): is it for its own pin hitter (theirs at its pin when the
   * ball is set), and inside (`insideX`)? An inside ball it does not expect costs it `surprise` s on
   * top of its reaction, the less the more that hitter has gone inside before: every set to them
   * moves its read of them by `learn`.
   */
  private readHitter(g: AiHost): void {
    this.ownInside = false;
    this.surprise = 0;
    const h = this.setTo();
    this.cross = this.scout.crossOf(h);
    if (!h || Math.sign(h.pos.x) !== Math.sign(this.homeX) || Math.abs(h.pos.x) <= AI.defence.pinX) return;
    if (this.attackAt(g).tc <= 0 || Math.abs(this.b.z) > AI.defence.backOff) return;
    const seen = this.reads.get(h) ?? 0;
    this.ownInside = Math.abs(this.b.x) < AI.wing.insideX;
    if (this.ownInside) this.surprise = AI.wing.surprise * (1 - seen);
    this.reads.set(h, seen + AI.wing.learn * ((this.ownInside ? 1 : 0) - seen));
  }

  /**
   * A wing's block on their attack at `b`, hit at `tc` (AI.wing): it goes along the net to its spot
   * (`wingSpot`, off by its read of its own hitter's set) and goes up on time, late from up to
   * `lateReach` m short of it, its hands still going for the spot. Its own pin hitter going inside
   * it follows in, to the middle if the middle is on the ball, else to the hitter. False: not its
   * block (an inside ball out of its reach is the middle's: it stays on its own hitter).
   */
  private wingBlock(g: AiHost, tc: number, quick: boolean): boolean {
    const a = this.athlete;
    const now = g.simTime;
    const off = Math.abs(this.b.z);
    const r = Math.sign(this.homeX);
    const kind = attackKind(this.b.x, off);
    // beside the middle it closes on the middle it can see, not on its read of the ball
    const mid = this.mate();
    let mateX = mid && atNet(mid) ? mid.pos.x : null;
    if (this.ownInside && mateX !== null && Math.abs(mateX - this.b.x) > AI.wing.onBall) mateX = null;
    const spot =
      off >= AI.blocking.backCourt
        ? null
        : this.ownInside && kind !== 'pin'
          ? (mateX ?? this.b.x) + r * AI.middle.closeGap
          : wingSpot(this.b.x, off, r, mateX, this.cross);
    // on a pin set it watches its hitter and the ball: its read sharpens as the ball comes, down to
    // what its skill leaves it (AI.wing.readFloor)
    const misread = kind === 'pin' ? this.misread(tc, now) : mateX === null ? this.readErr : 0;
    const want = spot === null ? null : clamp(spot + misread, -AI.wing.outMax, AI.wing.outMax);
    this.tJump = this.jumpTime(tc, quick);
    // an inside ball (a quick) is the middle's, unless this wing gets near enough to go up with it
    // in time: decided once, on its read (it never runs at a quick and gives up half way). Which
    // ball it is, a quick in front of the setter or one it can get to, is plain to see: its read
    // error only moves where it lines up. Its own hitter it always follows. Near enough is in the
    // air by the hit, as it would block it (`canGetUp`): its body's own footwork, and the wait for its
    // lead foot to come round out of a crossover, not a guess at it. Where that wait is too close to
    // call it stays: it never runs at a ball it gets to too late (tests/wingBlock.test.ts).
    if (spot !== null && this.helpFor !== this.setRef) {
      this.helpFor = this.setRef;
      this.helps = this.ownInside || kind !== 'middle' || this.canGetUp(g, Math.abs(spot - a.pos.x), tc - now, spot - a.pos.x);
    }
    if (want === null || !this.helps) {
      this.handsTo = null;
      this.onPin = false;
      return false;
    }
    this.onPin = kind === 'pin';
    this.targetX = want;
    // its hands: on a pin set, its line-up on the ball as it reads it now (the last adjust to the
    // set, what is left of its misread with it); beside our middle, on the spot it went for; closing
    // in with no middle on the ball, for the ball itself
    const inward = kind !== 'pin' || this.ownInside;
    this.handsTo = kind !== 'pin' && mateX === null ? this.b.x : want;
    const d = Math.abs(want - a.pos.x);
    // along the net it faces the net and steps its footwork (a slide, or a cross-step for a long
    // way: netFootwork; the hips turning into a crossover are the animator's). Closing in it holds
    // its read until its last steps run into the jump, which carries it the rest of the way (a drift
    // block); out at the line it gets there and goes straight up
    const yaw = netYaw(a.side);
    const toGo = d - (inward ? this.drift(netTop('slide', a.stats, a.netBody, want - a.pos.x)) : 0);
    const v = netTop(pickFootwork(a, g.blockVersion, toGo, this.tJump - now), a.stats, a.netBody, want - a.pos.x);
    if (inward && a.state === 'ground' && now < this.tJump - this.setOff(d, v)) stop(a, yaw);
    else {
      const arrive = Math.max(AI.blocking.arrive, (a.speed * a.speed) / (2 * PLAYER.decel));
      moveTo(a, want, a.side * AI.blocking.netOff, { face: yaw, arrive, sprintDist: Infinity });
    }
    netFootwork(a, g.blockVersion, want, this.tJump - now);
    // a block goes up together: beside our middle a wing goes up with it (its press for this ball,
    // near the wing's own time or later), waiting `wait` s for it at most, and never past the hit;
    // on its own hitter (inside too: it goes with them), and beside you, on its own time
    let go = now >= this.tJump;
    if (mid && mateX !== null && !mid.isUser && kind !== 'pin' && !this.ownInside) {
      go = this.midPressT >= this.tJump - AI.wing.together ? now >= this.midPressT : now >= Math.min(this.tJump + AI.wing.wait, tc);
    } else if (
      inward &&
      d > Math.max(this.drift(a.speed), AI.defence.handHalf) &&
      now + (this.ownInside ? 0 : this.legsWait()) < tc - PLAYER.loadMin - AI.middle.reachTime
    ) {
      // closing in on its own time it steps into its jump: it plants once the jump's drift carries it
      // the rest of the way (late, it still gets going first), or at the last moment that has it in
      // the air with its hands out at the hit: its legs' last moment, as a press with them crossed
      // waits for the lead foot (it does not start a crossover it cannot finish by then)
      go = false;
    }
    // on time from wherever it got to, if near enough (after its own hitter inside, further); never
    // once the ball is hit
    const reach = this.ownInside ? AI.wing.chase : AI.wing.lateReach;
    if (a.canJump() && atNet(a) && go && this.hitterUp(quick) && d <= reach && (d < AI.blocking.upNear || now <= tc)) this.goUp(now);
    return true;
  }

  /**
   * Can a wing standing still get up for a ball on its spot `far` m along the net in direction
   * `dir`, hit `tLeft` s from now, as it blocks: in the air by the hit, from where the jump's drift
   * carries it the rest of the way, or pressed from within `AI.wing.lateReach` at the last moment
   * that has its hands out at the hit. Getting going, then at the top speed of the footwork it would
   * take (a cross-step for a long way: netFootwork), and a crossover's plant waits for the lead foot
   * to come round (NetFeet.untangleIn).
   */
  private canGetUp(g: AiHost, far: number, tLeft: number, dir: number): boolean {
    const a = this.athlete;
    const kind = pickFootwork(a, g.blockVersion, far, tLeft);
    const v = netTop(kind, a.stats, a.netBody, dir);
    const A = netAccel(kind, a.stats);
    const full = (v * v) / (2 * A);
    /** from standing to `d` m along: the time and the speed then */
    const go = (d: number): [number, number] => (d <= full ? [Math.sqrt((2 * d) / A), Math.sqrt(2 * A * d)] : [v / A + (d - full) / v, v]);
    const legs = kind === 'cross' ? NET_STEPS.step.round.time : 0;
    const [tNear, vNear] = go(Math.max(0, far - Math.max(this.drift(v), AI.defence.handHalf)));
    const arms = pickArms(a, g.blockVersion, vNear);
    if (tNear + legs + plantTime(vNear, arms) <= tLeft) return true;
    const [tReach] = go(Math.max(0, far - AI.wing.lateReach));
    return tReach + legs <= tLeft - PLAYER.loadMin - AI.middle.reachTime;
  }

  /**
   * How long a press now waits on its legs before it plants (s): with them crossed, until the lead
   * foot comes round; between crossovers, a whole crossover if it steps another (NET_STEPS.step)
   */
  private legsWait(): number {
    const f = this.athlete.netFeet;
    if (f.tangled) return f.untangleIn;
    return f.on && f.kind === 'cross' ? NET_STEPS.step.cross.time + NET_STEPS.step.round.time : 0;
  }

  /** how long from the plant until a block jump's hands peak (s), with the arms it would go up with now */
  private rise(): number {
    const a = this.athlete;
    return blockRise(a, a.cmd.blockArms ?? 'traditional');
  }

  /** how far a block jump planted at `v` m/s along the net carries before its hands peak (m): a drift block */
  private drift(v: number): number {
    const a = this.athlete;
    return blockDrift(a, a.cmd.blockArms ?? 'traditional', v);
  }

  /**
   * How long before its plant a wing standing `d` m from its spot sets off along the net (at up to
   * `v` m/s), so its steps and the drift of its jump cover it
   */
  private setOff(d: number, v: number): number {
    const A = NET_STEPS.accel;
    const k = this.drift(1);
    // getting going to full speed and planting there covers this much
    const full = (v * v) / (2 * A) + v * k;
    return d <= full ? -k + Math.sqrt(k * k + (2 * d) / A) : v / A + (d - full) / v;
  }

  /** when to press for a block on an attack hit at `tc`: the hands peak ~0.12 s after it */
  private jumpTime(tc: number, quick: boolean): number {
    // a quick is hit the moment it is set: the block goes up with the hitter and is a
    // touch late more often than not (hands on it, rarely a stuff)
    const lateBias = quick ? AI.blocking.quickLate : 0;
    return (
      tc +
      AI.blocking.peakAfter -
      this.rise() -
      blockPlant(this.athlete, this.athlete.cmd.blockArms ?? 'traditional') +
      this.jumpErr +
      lateBias
    );
  }

  private goUp(now: number): void {
    const a = this.athlete;
    a.jumpPress();
    a.jumpRelease();
    a.startAction('block', now);
    a.airIntent = 'block';
    this.jumped = true;
  }
}

export const BLOCK_NET_X = COURT.halfWidth;
