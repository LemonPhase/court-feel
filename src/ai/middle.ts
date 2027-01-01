import { BALL, PLAYER, type AiTuning } from '../config';
import { clamp } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import type { Touch } from '../game/ballEntity';
import type { AiHost, Brain } from '../game/brains';
import { middleQuick, offNet, passZone } from '../game/passZone';
import { laneFor, quickSpot } from '../game/plays';
import type { V3 } from '../physics/ball';
import { predictJump } from '../game/approach';
import { atNet, moveTo, netYaw, stop, upAt } from './brain';
import { pinShade } from './defence';
import { decoyFor, dumpHeld, greenFools } from './greenBite';
import { BallRead, hitterRelease, hitterSeenUp, watchHitter } from './read';
import { Scout } from './scout';

/**
 * what a middle expects before the set: nothing in particular (read it), the quick, one of their
 * pins, or their setter sending it over themselves (`AI.middle.withSetter`)
 */
export type Guess = 'read' | 'quick' | 'outside' | 'opposite' | 'setter';

/** how your green set fools a middle (`MiddleBlocker.foolFor`) */
interface Fooled {
  /** where its block belongs */
  spot: number;
  /** its wrong guess: where it goes up, or puts its hands (where `with` is going, when it watches them) */
  wrong: number;
  /** the hitter whose jump it goes up with (null: none) */
  with: Athlete | null;
  /** a guess of its own (it goes up on the set's timing too), not a hitter it is watching or a hold */
  own: boolean;
  /** when it has seen where the attack is going: it drops a guess not yet made, and its hands go for the attack */
  seeT: number;
  /** it has been up on its guess */
  spent: boolean;
  /** it has gone up again, for the attack */
  again: boolean;
}

/** how high a middle jumps to block (as `BlockerBrain`): a little over its standing jump */
export const blockJump = (a: Athlete): number => a.jumpMax * a.stats.standingJumpFrac * a.ai.blocking.jump;

/**
 * The Mini Rally middle blocker. Before their set it lines up across from their middle, and off a
 * good pass with their middle coming it sometimes guesses: commits on the quick (jumps with their
 * middle) or cheats towards a pin. After the set it reacts a moment later with a read that sharpens
 * as the ball flies, and runs to close the block next to the pin blocker. Whether it gets there is
 * down to time and legs, never a coin flip (the old blocker closed half the time): on time it closes
 * the block, late it still goes up from where it is (a block with a gap), hopelessly far it stays down. It reads the ball and the bodies it can see,
 * never the other team's plan.
 */
export class MiddleBlocker implements Brain {
  /** drills and tests: always make this guess */
  pinnedGuess: Guess | null = null;
  /** the guess on their current pass */
  guess: Guess = 'read';
  private readonly passRead: BallRead;
  private readonly setRead: BallRead;
  private guessFor: unknown = null;
  /** their pass was good enough to run a quick off */
  private inSystem = false;
  /** the pass this middle commit-jumped on, and the set it blocked */
  private committedFor: unknown = null;
  private blockedFor: unknown = null;
  /** where it is heading along the net */
  private targetX: number;
  /** the attack the set is heading for: when and where the hitter meets it (tc < 0: not known yet) */
  private tc = -1;
  private attackX = 0;
  /** when it means to leave the floor for this block (Infinity: it does not know yet, or is not going up) */
  private upT = Infinity;
  /** where the hands go in the air: the spot it was running for (null: straight up) */
  private handsTo: number | null = null;
  /** the user's green set fooled it (null: it reads the set) */
  private fooled: Fooled | null = null;
  private readonly b: V3 = { x: 0, y: 0, z: 0 };
  /** who their set is for, as our wings see the hitter go for it (null: it cannot tell) */
  setTo: () => Athlete | null = () => null;
  /** the hitter it watches on this set (`watchHitter`: whoever it sees go up for it, else who the set is for) */
  private watched: Athlete | null = null;
  /** our team's scouting of their hitters, line or cross (`AI.wing.scout`; the team keeps it, the middle only reads it) */
  scout: Scout;
  /** their setter, and whether they are in the front row (may attack the second ball); null: nobody to watch */
  theirSetter: () => { athlete: Athlete; front: boolean } | null = () => null;
  /** where their setter would play a dump off this pass, and when (`setterBall`) */
  private dumpX = 0;
  private dumpT = -1;

  constructor(
    public athlete: Athlete,
    public homeX: number,
    private theirMiddle: () => Athlete | null,
    /** our wing blockers: on a pin set the middle closes on the one there */
    private ourWings: () => Athlete[] = () => [],
    /** our triple block on the set in the air: the middle's place in it (`TeamAI.triplePlace`); null: no triple block */
    private tripleSpot: () => number | null = () => null,
  ) {
    this.targetX = homeX;
    const M = athlete.ai.middle;
    this.passRead = new BallRead({ react: M.react, reactSd: M.reactSd, err: 0 });
    this.setRead = new BallRead({ react: M.react, reactSd: M.reactSd, err: M.readErr });
    this.scout = new Scout(athlete.ai);
  }

  /** how this middle plays: its team's level (src/core/level.ts) */
  private get ai(): AiTuning {
    return this.athlete.ai;
  }

  reset(): void {
    this.passRead.reset();
    this.setRead.reset();
    this.guessFor = this.committedFor = this.blockedFor = null;
    this.guess = 'read';
    this.targetX = this.homeX;
    this.tc = -1;
    this.handsTo = null;
    this.fooled = null;
  }

  step(dt: number, g: AiHost): void {
    const a = this.athlete;
    const now = g.simTime;
    const face = netYaw(a.side);
    // hands up: they play the ball while up, and come down once the feet are back on the floor
    if (a.action?.kind === 'block') {
      g.contact.tryBlock(a, a.action);
      if (a.action.held && a.state !== 'air' && a.state !== 'load' && a.stateT > this.ai.blocking.handsDown) {
        a.action.held = false;
        a.action.releaseT = now;
      }
    }
    const lt = g.ball.lastTouch;
    const theirs = g.ball.active && lt && lt.side !== a.side;
    this.upT = Infinity;
    if (theirs && (lt.kind === 'pass' || lt.kind === 'dig')) this.readPass(g, lt);
    else if (theirs && lt.kind === 'set') this.readSet(g, lt);
    else this.targetX = this.homeX;
    // a commit block goes up with their middle, whatever the setter does
    if (theirs && (lt.kind === 'pass' || lt.kind === 'dig' || lt.kind === 'set') && this.guess === 'quick') this.commit(g);
    // and one on their setter goes up with them, whatever they do with the ball
    if (theirs && (lt.kind === 'pass' || lt.kind === 'dig') && this.guess === 'setter') this.commitSetter(g);
    // in the air the hands keep going for the spot: a late middle stretches sideways for the seam
    // (a block on the quick it didn't read, a wrong guess still going for the pin); on time it is over the spot already
    const want =
      a.state === 'air' && a.action?.kind === 'block' && this.handsTo !== null
        ? clamp(this.handsTo - a.pos.x, -this.ai.middle.reach, this.ai.middle.reach)
        : 0;
    a.reachX += (want - a.reachX) * Math.min(1, dt / this.ai.middle.reachTime);
    a.blockPlan = theirs && atNet(a) ? { x: this.targetX, t: this.upT } : null;
    if (a.state === 'ground' || a.state === 'land') {
      // a long way along the net is run (hips turned: a crossover), squaring up to the net to jump
      const d = Math.abs(this.targetX - a.pos.x);
      // brake from the stopping distance, so a run along the net ends on the spot, not in the pin blocker
      const arrive = Math.max(this.ai.blocking.arrive, (a.speed * a.speed) / (2 * PLAYER.decel));
      moveTo(a, this.targetX, a.side * this.ai.blocking.netOff, {
        face: d > this.ai.blocking.turn ? undefined : face,
        arrive,
        sprintDist: this.ai.blocking.middleSprint,
      });
    } else stop(a, face);
  }

  /** their first ball: line up across from their middle, guess once it has been read */
  private readPass(g: AiHost, lt: Touch): void {
    const a = this.athlete;
    const now = g.simTime;
    this.passRead.look(lt, now, g.rng);
    // until it reacts, it carries on to where it was going
    if (!this.passRead.seen(now)) return;
    const them = this.theirMiddle();
    if (this.guessFor !== lt) {
      this.guessFor = lt;
      this.inSystem = this.passGood(g);
      // a quick needs a good pass and their middle near the net to run it
      const threat = this.inSystem && !!them && Math.abs(them.pos.z) < this.ai.blocking.backCourt;
      this.guess = this.pinnedGuess ?? (this.expectsDump(g) ? 'setter' : threat ? this.makeGuess(g) : 'read');
    }
    const M = this.ai.middle;
    if (this.guess === 'setter') {
      // in front of their setter, a little inside: a dump goes across the setter's body
      if (this.setterBall(g)) this.targetX = this.dumpX - Math.sign(this.dumpX) * M.withSetter.inside;
      return;
    }
    const there = this.inSystem && !!them && Math.abs(them.pos.z) < this.ai.blocking.backCourt;
    // it lines up on their middle as they come in: near the middle of the net right across from them,
    // further out (a back 1, a shoot) `follow` of the rest of the way, never past `followMax`, so both
    // pins stay in reach. Committed on them, it goes all the way: it blocks them, wherever they go
    const lineX = !there ? this.homeX : this.guess === 'quick' ? them!.pos.x : this.lineUp(them!.pos.x);
    const theirSide = a.side === 1 ? -1 : 1;
    const pin = this.guess === 'outside' ? laneFor('OH', theirSide).x : this.guess === 'opposite' ? laneFor('OPP', theirSide).x : 0;
    this.targetX = lineX + Math.sign(pin) * M.cheatShift;
  }

  /** where a reading middle lines up on their middle at `x` along the net (see readPass) */
  private lineUp(x: number): number {
    const M = this.ai.middle;
    const out = Math.abs(x);
    const near = Math.min(out, M.lineUpMax);
    return Math.sign(x) * Math.min(near + M.follow * (out - near), M.followMax);
  }

  /**
   * What their setter sees of this middle on the pass `lt`: committed on the quick (standing in to
   * jump with their middle) or leaning to a pin, or nothing (`read`) before it has guessed on it.
   */
  shows(lt: Touch | null): Guess {
    return this.guessFor === lt ? this.guess : 'read';
  }

  private makeGuess(g: AiHost): Guess {
    const r = g.rng.next();
    if (r < this.ai.middle.commit) return 'quick';
    if (r < this.ai.middle.commit + this.ai.middle.cheat) return g.rng.next() < 0.5 ? 'outside' : 'opposite';
    return 'read';
  }

  /**
   * Where and when their setter would play a dump off the ball now in flight (`dumpX`, `dumpT`):
   * as it comes down through `AI.middle.withSetter.over` m above the tape. False: it never does, or
   * not within `near` m of the net on their side.
   */
  private setterBall(g: AiHost): boolean {
    const W = this.ai.middle.withSetter;
    const pred = g.ball.ensurePrediction(g.env);
    const t = pred.descendThrough(g.env.netTop + W.over, g.simTime);
    if (t < 0) return false;
    pred.posAt(t, this.b);
    const off = offNet(this.b, -this.athlete.side as 1 | -1);
    if (off < 0 || off > W.near) return false;
    this.dumpT = t;
    this.dumpX = this.b.x;
    return true;
  }

  /**
   * Does it expect their setter to send this pass over (`AI.middle.withSetter`)? Only a setter in
   * the front row, off a tight pass, and as often as our team has seen them do it (no dice are
   * rolled for one who never has).
   */
  private expectsDump(g: AiHost): boolean {
    const their = this.theirSetter();
    if (!their || !their.front) return false;
    const p = Math.min(this.ai.middle.withSetter.max, this.scout.dumpOf(their.athlete));
    return p > 0 && this.setterBall(g) && g.rng.next() < p;
  }

  /**
   * A commit on their setter: up with them, so its hands are over the tape as a dump would cross.
   * It goes once it has seen them plant or leave the floor (as any blocker reads a hitter); a
   * setter who stays on the floor is not jumped with.
   */
  private commitSetter(g: AiHost): void {
    const a = this.athlete;
    const now = g.simTime;
    const their = this.theirSetter();
    if (this.committedFor === this.guessFor || !their || !a.canJump() || !atNet(a)) return;
    if (!this.setterBall(g) || !hitterSeenUp(this.ai, their.athlete)) return;
    if (now < this.pressFor(this.dumpT + this.ai.blocking.commitAfter)) return;
    this.handsTo = this.targetX;
    this.jump(now);
    this.committedFor = this.guessFor;
  }

  /** will their setter take the pass near their spot (a quick is on)? */
  private passGood(g: AiHost): boolean {
    const now = g.simTime;
    const pred = g.ball.ensurePrediction(g.env);
    const t = pred.descendThrough(this.ai.blocking.passY, now);
    if (t < 0) return false;
    pred.posAt(t, this.b);
    const s = -this.athlete.side as 1 | -1;
    return middleQuick(passZone(this.b, s, this.ai.semiAs), offNet(this.b, s)) > 0;
  }

  /** a commit block: up with their middle's quick, timed off their plant and take-off */
  private commit(g: AiHost): void {
    const a = this.athlete;
    const now = g.simTime;
    const them = this.theirMiddle();
    if (this.committedFor === this.guessFor || !them || !a.canJump() || !atNet(a) || Math.abs(them.pos.z) > this.ai.blocking.commitNear)
      return;
    // it sees the plant a reaction time after it starts, the take-off at once: the plant as any
    // blocker reads it (hitterSeenUp)
    if (!hitterSeenUp(this.ai, them)) return;
    // their hands meet the ball at the top of the jump (a planting hitter is taken to hold a full plant)
    const top = predictJump(them, now, hitterRelease(this.ai, them, now));
    const press = top ? this.pressFor(top.t + this.ai.blocking.commitAfter) : Infinity;
    if (now < press) {
      this.upT = press + PLAYER.loadMin;
      return;
    }
    this.handsTo = them.pos.x;
    this.jump(now);
    this.committedFor = this.guessFor;
  }

  /** their set: react, read where it is going, run to close the block, jump on time or late with a gap */
  private readSet(g: AiHost, lt: Touch): void {
    const a = this.athlete;
    const now = g.simTime;
    if (this.setRead.look(lt, now, g.rng, dumpHeld(g, lt) ? this.ai.middle.dumpHold : 0)) {
      this.tc = -1;
      // your green set: it goes on what it sees, at once (there was nothing to read); not off a
      // pass out of system to a pin, which it reads and closes on like any set
      this.fooled = greenFools(this.ai, g, lt) && this.attack(g) ? this.foolFor(g, lt) : null;
    }
    if (this.fooled) {
      this.playFooled(g, this.fooled);
      return;
    }
    // until it reacts, it carries on with the pass read (lined up, leaning, or in the air with their middle)
    if (!this.setRead.seen(now) || !this.attack(g)) return;
    const spot = this.blockSpot(this.setRead.x(this.attackX, now, this.tc));
    this.targetX = spot;
    this.handsTo = spot;
    if (this.blockedFor === lt || !a.canJump() || !atNet(a)) return;
    const press = this.pressFor(this.tc + this.ai.blocking.peakAfter);
    this.upT = upAt(a, now, press, Math.abs(a.pos.x - spot), this.ai.middle.lateReach, this.tc);
    // on time it goes up where it is meant to be; late, from wherever it got to, if that is near enough
    if (now >= press && now <= this.tc && this.hitterUp() && Math.abs(a.pos.x - spot) <= this.ai.middle.lateReach) {
      this.jump(now);
      this.blockedFor = lt;
    }
  }

  /** when and where their hitter meets the set (`tc`, `attackX`), re-read as it flies: false while it can't tell */
  private attack(g: AiHost): boolean {
    const now = g.simTime;
    const pred = g.ball.ensurePrediction(g.env);
    // the hitter meets a set around 3.2 m on its way down; a quick never gets that high on the
    // way down, it is hit at the top of its arc
    let tc = pred.descendThrough(this.ai.blocking.attackY, now);
    if (tc < 0) {
      const apex = pred.apex();
      if (apex.t > now && apex.y > this.ai.blocking.quickApex) tc = apex.t;
    }
    if (tc > 0) pred.posAt(tc, this.b);
    // the hitter it can see, once they plant or jump: where and when they meet it
    const w = watchHitter(this.ai, g.athletes, this.athlete.side, g.ball.lastTouch?.athlete ?? null, this.setTo(), pred, now, this.b, tc);
    this.watched = w.hitter;
    if (w.t > 0) tc = w.t;
    if (tc > 0) {
      this.tc = tc;
      this.attackX = this.b.x;
    }
    return this.tc >= 0;
  }

  /**
   * it goes up after the hitter it can see (`watched`, read in `attack`), not before it has seen
   * them plant (one it cannot tell: on its read of the set)
   */
  private hitterUp(): boolean {
    const h = this.watched;
    return !h || hitterSeenUp(this.ai, h);
  }

  /** where its block goes for an attack at `bx`: in front of it, or on a pin set closed on our pin blocker */
  private blockSpot(bx: number): number {
    const M = this.ai.middle;
    if (Math.abs(bx) <= M.pinX) return bx;
    // close on our pin blocker, hands to hands: on the wing itself when it is at the net on that
    // side (wherever it read the set to), else where our pin blocker would line up on that hitter,
    // as our team has scouted them (the whole block plays the same report)
    const r = Math.sign(bx);
    const triple = this.tripleSpot();
    if (triple !== null && Math.sign(triple) === r) return triple;
    // (the outermost: our far wing come over for a triple block is on that side too, inside it)
    const wing = this.ourWings()
      .filter((w) => Math.sign(w.pos.x) === r && Math.abs(w.pos.z) < this.ai.blocking.wingNear)
      .reduce<Athlete | undefined>((o, w) => (!o || r * w.pos.x > r * o.pos.x ? w : o), undefined);
    return (wing ? wing.pos.x : bx + r * pinShade(this.ai, this.scout.crossOf(this.setTo()))) - r * M.closeGap;
  }

  /**
   * How your green set `lt` fools it, from where it is as the ball leaves your hands
   * (AI.greenFooled). It guesses wrong, without ever running away from where its block belongs:
   * - in the right place already, it guesses there: up with a hitter you did not set beside it;
   *   or up for the next route (on a push or a shoot, the quick in front of the setter; on that
   *   quick, the push); or on a pin set with its hands inside, off the line. It sees the attack
   *   only when it is hit;
   * - away from it, it goes up with a quick beside it (what a combination is for), or holds, until
   *   it sees where the set is going.
   * Then it does all it can, a beat behind (`goAfter`).
   */
  private foolFor(g: AiHost, lt: Touch): Fooled {
    const a = this.athlete;
    const now = g.simTime;
    const F = this.ai.greenFooled;
    // where the set is really going (it guessed: this only decides how it got it wrong)
    const at = g.contact.lastSet?.target.x ?? this.attackX;
    const spot = this.blockSpot(at);
    // a hitter you did not set, going beside it (it never runs across the court after one)
    const decoy = decoyFor(g, a, lt);
    const beside = decoy && Math.abs(decoy.pos.x - a.pos.x) <= F.near ? decoy : null;
    const f: Fooled = {
      spot,
      wrong: a.pos.x,
      with: beside,
      own: false,
      seeT: now + F.realise * Math.max(0, this.tc - now),
      // already up (its own commit on their middle, off the pass): that was its guess
      spent: a.state === 'air' || a.state === 'load',
      again: false,
    };
    if (beside || Math.abs(a.pos.x - spot) > F.near) return f;
    // in the right place: a guess of its own, on their hitter's jump or the set's timing
    f.own = true;
    f.with = g.contact.lastSet?.hitter ?? null;
    f.seeT = this.tc + this.ai.middle.react;
    if (Math.abs(at) > this.ai.middle.pinX) {
      f.wrong = spot - Math.sign(spot) * F.shift;
      return f;
    }
    const setX = g.ball.pos.x;
    const one = quickSpot(setX, a.side === 1 ? -1 : 1).x;
    f.wrong = Math.abs(at - one) > F.shift / 2 ? one : one + (Math.sign(one - setX) || 1) * F.shift;
    return f;
  }

  /** fooled by your green set (`foolFor`): it never gets to the ball, the pin blocker is on their own */
  private playFooled(g: AiHost, f: Fooled): void {
    const a = this.athlete;
    const now = g.simTime;
    if (f.spent || now >= f.seeT) this.goAfter(now, f);
    else this.guessWrong(now, f);
    // in the air, once it has seen the attack, its hands go for it
    if (a.state === 'air' && now >= f.seeT) this.handsTo = f.spot;
  }

  /** its wrong guess: up with the hitter it is watching (its own guess: on the set's timing too), or holding */
  private guessWrong(now: number, f: Fooled): void {
    const a = this.athlete;
    if (!f.own && f.with) f.wrong = f.with.pos.x + f.with.vel.x * this.ai.greenBite.lead;
    this.targetX = f.wrong;
    this.handsTo = f.wrong;
    if (!a.canJump() || !atNet(a) || now > this.tc || Math.abs(a.pos.x - f.wrong) > this.ai.middle.lateReach) return;
    const press = Math.min(this.pressWith(f.with, now), f.own ? this.pressFor(this.tc + this.ai.blocking.peakAfter) : Infinity);
    if (now < press) {
      this.upT = press + PLAYER.loadMin;
      return;
    }
    this.jump(now);
    f.spent = true;
  }

  /**
   * Its guess spent (it went up on it) or seen through: it goes after the attack and, while the
   * ball is still to be hit and it is near enough, up again, `AI.greenFooled.late` s after the
   * jump that would have blocked it: hands coming up as the ball goes by.
   */
  private goAfter(now: number, f: Fooled): void {
    const a = this.athlete;
    this.targetX = f.spot;
    if (f.again || !a.canJump() || !atNet(a) || now > this.tc || Math.abs(a.pos.x - f.spot) > this.ai.middle.lateReach) return;
    const press = this.pressFor(this.tc + this.ai.blocking.peakAfter) + this.ai.greenFooled.late;
    if (now < press) {
      this.upT = press + PLAYER.loadMin;
      return;
    }
    this.handsTo = f.spot;
    this.jump(now);
    f.again = true;
  }

  /** when to press to go up with `who` (hands at the top as theirs are), once they plant or are in the air (else never) */
  private pressWith(who: Athlete | null, now: number): number {
    if (!who || !(who.state === 'air' || who.state === 'load')) return Infinity;
    const top = predictJump(who, now, hitterRelease(this.ai, who, now));
    return top ? this.pressFor(top.t + this.ai.blocking.commitAfter) : Infinity;
  }

  /** when to press so the block's hands are at the top at `tHands` */
  private pressFor(tHands: number): number {
    const vy = Math.sqrt(2 * BALL.gravity * blockJump(this.athlete));
    return tHands - (vy / BALL.gravity + this.ai.blocking.armsTop) - PLAYER.loadMin;
  }

  private jump(now: number): void {
    const a = this.athlete;
    a.jumpPress();
    a.jumpRelease();
    a.startAction('block', now);
    a.airIntent = 'block';
  }
}
