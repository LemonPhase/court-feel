import { ASSIST, BLOCK, CONTACT, COURT, PLAYER, SERVE, TIMING } from '../config';
import { clamp01, yawFromDir } from '../core/mathx';
import { tossFor } from './contact';
import { planDive } from './dive';
import { lungeAt, planPancake, type Lunge } from './pancake';
import { driveRun, planServe, runStyle, tossHeight, type ServeRun } from './serveRun';
import type { ServeKind } from '../config';
import type { Athlete } from './athlete';
import { closeWay } from './blockClose';
import { SHAPE_KEYS, stepBlockShape, type BlockShape } from './blockShape';
import type { BallEntity } from './ballEntity';
import type { ContactSystem } from './contact';
import type { Tutorial } from './tutorial';
import type { UserController } from './userController';

/**
 * What the player's actions need of the game: the clock, the player's athlete, the ball, the contact
 * system, the controller that buffers the buttons, two questions for the lesson, the serve that
 * is picked, and somewhere to note a press for the debug overlay. `Game` is one; a test or a
 * second seat can be another.
 */
export interface UserActionsHost {
  readonly simTime: number;
  /** when a press made now is counted from: the simulation clock, brought forward by the part of a step the frame has already run */
  inputTime(): number;
  readonly me: Athlete;
  /** `active`: a ball is up */
  readonly ball: Pick<BallEntity, 'active' | 'inPlay' | 'lastTouch' | 'pos'>;
  readonly contact: ContactSystem;
  readonly user: UserController;
  readonly tutorial: Pick<Tutorial, 'ownsButtons' | 'quiet'>;
  readonly serveKind: ServeKind;
  /** the run-up and the jump under the player's own toss are theirs to run (false), or the toss sets them off (true) */
  autoRun?(): boolean;
  /** a command key went down: true once for each press (`takeKey`) */
  keyPressed(code: string): boolean;
  /** a swing was released: how far from the ideal moment, and when it meets the ball */
  notePress(err: number, contactT: number): void;
}

/**
 * Binds the user's buttons to athlete actions. Everything starts on the
 * frame the button is pressed (the UserController buffers presses that are
 * not possible yet).
 */
export class UserActions {
  constructor(private g: UserActionsHost) {
    const u = g.user;
    // the lesson's together rep reads jump and attack as held buttons (a button already down
    // when its moment comes counts), so their edges do nothing there
    u.handlers.jump = () => {
      if (this.g.tutorial.ownsButtons() || this.running()) return true;
      const { me, ball } = this.g;
      // (on the move along the net, under a ball of theirs: a block's closing steps)
      const way = closeWay(me, ball);
      return way ? me.closePress(way) : me.jumpPress();
    };
    u.releaseHandlers.jump = () => {
      if (this.g.tutorial.ownsButtons() || this.running()) return;
      this.g.me.jumpRelease();
    };
    u.handlers.attack = () => (this.g.tutorial.ownsButtons() ? true : this.attack());
    // release the wind-up: the swing goes now (tap = tip, longer hold = more power)
    u.releaseHandlers.attack = () => {
      const g = this.g;
      if (g.tutorial.ownsButtons()) return;
      const swing = g.contact.releaseWindup(g.me);
      if (swing) g.notePress(swing.err, swing.contactT);
    };
    u.handlers.block = () => (this.g.tutorial.quiet() ? true : this.rightButton());
    u.releaseHandlers.block = () => {
      const act = this.g.me.action;
      if (act && !act.slam && (act.kind === 'block' || act.kind === 'set' || act.handsOnly) && act.held) {
        act.held = false;
        // the set's push is timed to the frame you saw (the bar fills in slow-mo)
        act.releaseT = act.kind === 'set' ? this.g.inputTime() : this.g.simTime;
      }
    };
    u.handlers.pass = () => (this.g.tutorial.quiet() ? true : this.pass());
    u.releaseHandlers.pass = () => {
      const act = this.g.me.action;
      if (act && act.kind === 'pass' && !act.handsOnly && act.held) {
        act.held = false;
        act.releaseT = this.g.simTime;
      }
    };
    // the toss button is held: the longer, the higher the toss (`SERVE.hold`), tossed on the release
    u.handlers.toss = () => this.beginToss();
    u.releaseHandlers.toss = () => this.toss();
  }

  /** attack button down: start the wind-up (from the plant, in the air, or under a serve toss) */
  private attack(): boolean {
    const g = this.g;
    const me = g.me;
    if (me.state === 'dive') return false;
    const act = me.action;
    // hands that have gone down after a tip are out of it until they land
    if (act?.slam) return true;
    // the right button is down too: a joust, or a tip to hit down
    if (g.user.isHeld('block') && act && (act.kind === 'block' || (act.kind === 'set' && !act.absorbing)) && me.state === 'air') {
      if (g.contact.canJoust(me)) g.contact.startJoust(me);
      // (a tip is hit down; with none there the hands go down all the same, and that was the block)
      else g.contact.startSlam(me);
      return true;
    }
    // tapped twice: the tip is a roll shot
    if (g.contact.tapAgain(me)) return true;
    // already mid-swing: buffer the press
    if (act && act.kind === 'swing' && !act.resolved) return false;
    if (act && act.kind === 'swing' && g.simTime - act.contactT < 0.25) return false;
    if (act && act.kind === 'windup') return true;
    g.contact.beginWindup(me);
    return true;
  }

  /** right mouse, the hands: set a ball dropping onto you from your side, receive one from theirs off the net, otherwise block */
  private rightButton(): boolean {
    const g = this.g;
    const me = g.me;
    if (me.state === 'dive') return false;
    // the left button is down too, or has just been tapped: a joust
    const arm = me.action;
    // (hands that have gone down after a tip do not come up again in the same jump)
    if (arm?.slam) return true;
    if (arm && (arm.kind === 'windup' || (arm.kind === 'swing' && arm.tip && !arm.resolved && !arm.joust)) && g.contact.canJoust(me)) {
      g.contact.startJoust(me);
      return true;
    }
    if (me.action && me.action.kind === 'swing' && !me.action.resolved) return false;
    if (me.action && me.action.kind === 'windup') return false;
    if (g.contact.wantsSet(me)) {
      g.contact.pressSet(me, g.inputTime());
      return true;
    }
    if (g.contact.wantsHands(me)) {
      // (the pass button is down already: the same touch, now with the hands and nothing else)
      const out = me.action?.kind === 'pass' && !me.action.resolved ? me.action : null;
      const act = out ?? me.startAction('pass', g.simTime);
      act.form = 'hands';
      act.auto = false;
      act.handsOnly = act.held = true;
      return true;
    }
    me.startAction('block', g.simTime);
    // (a key from before the block is not a shape for it)
    this.shapeKey();
    return true;
  }

  /** once a frame, before the drill reads its calls: while you block, 1 to 4 are the block's shape (the same key again: the plain block) */
  shapeBlock(): void {
    const me = this.g.me;
    if (me.action?.kind !== 'block') return;
    // (a block that has gone for a tip has no shape any more, but the keys are still its own)
    const shape = this.shapeKey();
    if (shape && !me.action.slam) me.blockShape = me.blockShape === shape ? null : shape;
  }

  /** the shape whose key went down, if one did (all of them are taken) */
  private shapeKey(): BlockShape | null {
    let on: BlockShape | null = null;
    for (const shape of Object.keys(SHAPE_KEYS) as BlockShape[]) if (this.g.keyPressed(SHAPE_KEYS[shape])) on = shape;
    return on;
  }

  private pass(): boolean {
    const g = this.g;
    const me = g.me;
    // (a hurdle over the boards is not refused: the ball may be played in the air over them, PLAYER.hurdle)
    if (me.state === 'air' || me.state === 'load') return false;
    // (on the floor a press is dropped, not buffered: pressed again and again, it would be the next double press)
    if (me.state === 'dive') return true;
    const double = g.user.realTime - this.passAt <= TIMING.doublePress;
    this.passAt = g.user.realTime;
    if (me.action && me.action.kind === 'pass' && !me.action.resolved) {
      // (the hands were up for it, off the right button: now the ball picks)
      if (me.action.handsOnly) {
        me.action.handsOnly = false;
        me.action.auto = me.action.held = true;
      }
      // pressed twice, the platform still waiting for the ball: dive for it
      if (double && !this.diving) {
        const { moveX, moveZ } = me.cmd;
        const yaw = moveX || moveZ ? yawFromDir(moveX, moveZ) : me.yaw;
        this.diving = { yaw, at: g.simTime };
        this.dive();
      }
      return true;
    }
    me.startAction('pass', g.simTime).auto = true;
    return true;
  }

  /** when the pass button last went down (the controller's clock) */
  private passAt = -Infinity;
  /** a dive asked for and not begun: the way the player sent it, and when (sim time) */
  private diving: { yaw: number; at: number } | null = null;

  /** the dive asked for: now, or held a little longer (`planDive`) */
  private dive(): void {
    const g = this.g;
    const me = g.me;
    const d = this.diving;
    if (!d) return;
    // (the platform got to the ball first, or the body is off the floor: no dive)
    if ((me.state !== 'ground' && me.state !== 'land') || me.action?.kind !== 'pass' || me.action.resolved) {
      this.diving = null;
      return;
    }
    const low = g.contact.diveBall(me);
    const floor = g.contact.diveBall(me, true);
    const help = (low ?? floor)?.assist ?? 0;
    const turn = ASSIST.dive.turn * help;
    const wait = ASSIST.dive.wait * help - (g.simTime - d.at);
    // (one under a diver's hands already is met where it lands)
    const to = low ?? floor;
    let plan = to ? planDive(me.pos, me.vel, d.yaw, to, turn, wait) : { yaw: d.yaw, wait: 0, miss: 0, short: false };
    let lunge: Lunge | null = null;
    // both arms do not get to it: on one, whether the hand does or not. (Turned down: both arms at a ball out of all reach. A hand
    // flat on the floor is what a player tries then: MatusGib, 2026-12-27)
    const lost = !!to && !g.contact.bothArmsReach(me, plan.yaw, plan.wait);
    if (floor && (lost || (plan.short && plan.miss > g.contact.pancakeFrom(me)))) {
      // (nearer in, where they still scrape it up: only if the hand gets under the ball)
      const flat = planPancake(me, d.yaw, floor, turn, wait, help);
      if (lost || flat.miss <= CONTACT.pancake.under / 2) {
        plan = { ...flat, short: true };
        lunge = lungeAt(flat, floor);
      }
    }
    if (plan.wait > 0) return;
    this.diving = null;
    // (no room for the body that way, the boards or a post in it: the platform stays out, on the feet)
    if (!me.dive(plan.yaw, lunge) && !(lunge && me.dive(plan.yaw))) return;
    // the arms stay out until the get-up, held or not
    me.startAction('pass', g.simTime).held = false;
  }

  /** when the toss button went down (sim time), -1 while it is not held */
  private tossAt = -1;

  private beginToss(): boolean {
    const g = this.g;
    if (!g.contact.canToss(g.me)) return false;
    this.tossAt = g.simTime;
    return true;
  }

  /** let go of the toss now (the together rep of a serve lesson lets go at the serve's own toss) */
  releaseToss(): void {
    this.toss();
  }

  /** how long the toss button has been held (s), -1 while it is up */
  tossHeld(): number {
    return this.tossAt < 0 ? -1 : this.g.simTime - this.tossAt;
  }

  private toss(): void {
    const g = this.g;
    if (this.tossAt < 0) return;
    const hold = g.simTime - this.tossAt;
    this.tossAt = -1;
    const S = g.autoRun?.() && g.contact.canToss(g.me) ? runStyle(g.serveKind) : null;
    if (!S) {
      g.contact.serveToss(g.me, g.serveKind, tossFor(g.serveKind, hold));
      return;
    }
    // the toss commits them: their run-up and jump are planned with it, as long and as quick as its height gives time for
    const { toss, run } = planServe(g.me, g.simTime, tossHeight(S, hold), S);
    if (g.contact.serveToss(g.me, g.serveKind, toss)) this.run = run;
  }

  /** the run-up their toss set off, until they are down in the court */
  private run: ServeRun | null = null;

  /** the toss is up and the run-up under it is not theirs to steer */
  private running(): boolean {
    return !!this.run && this.g.simTime < this.run.hit;
  }

  /** before the athletes move in a fixed step: the run-up and the jump under their own toss */
  runUp(): void {
    const g = this.g;
    const r = this.run;
    if (!r) return;
    const { cmd } = g.me;
    // (the rep was started again with the toss up: no ball, no serve, and the plant is stood up out of)
    if (this.running() && !g.ball.active) this.dropRun();
    else if (g.simTime > r.hit + SERVE.run.gone || g.me.state === 'dive') this.run = null;
    // (down again, the feet are theirs as soon as they ask for them)
    else if (this.running() || Math.hypot(cmd.moveX, cmd.moveZ) < SERVE.run.asks) driveRun(g.me, r, g.simTime);
    else this.run = null;
  }

  /** the serve is off, or the body was put on another spot: the feet are theirs again */
  dropRun(): void {
    if (this.run) this.g.me.pullUp();
    this.run = null;
  }

  /** how high the toss being held would go, 0 (a tap) to 1 (the highest), or null while the button is up */
  tossHold(): number | null {
    return this.tossAt < 0 ? null : clamp01((this.g.simTime - this.tossAt) / SERVE.hold.full);
  }

  /** behind the end line with the ball theirs to serve: it is in their hands (`Athlete.serving`, for the picture) */
  private tellServe(): void {
    const g = this.g;
    const me = g.me;
    if (this.run) {
      me.serving = { kind: g.serveKind, at: g.simTime, turn: 0, tossAt: g.simTime, walk: 0, held: -1, run: this.run };
      return;
    }
    if (me.pos.z * me.side < COURT.halfLength || !g.contact.canToss(me)) return;
    me.serving = { kind: g.serveKind, at: g.simTime, turn: 0, tossAt: Infinity, walk: 0, held: this.tossHeld(), run: null };
  }

  /** per fixed step: zone contacts for held actions */
  step(dt: number): void {
    const g = this.g;
    stepBlockShape(g.me, dt);
    this.tellServe();
    this.dive();
    const me = g.me;
    // (the way pressed just after the jump)
    if (me.state === 'load' && !me.closed && me.loadT <= BLOCK.close.join && g.user.isHeld('jump') && !this.running()) {
      const way = closeWay(me, g.ball);
      if (way) me.closePress(way);
    }
    if (me.isUser) me.sentHands = !me.action && me.state === 'ground' && g.contact.takesHands(me, me.sentHands);
    // AI brains resolve their own touches; this handles the user's held actions
    for (const a of [g.me]) {
      const act = a.action;
      if (!act || act.resolved) continue;
      if (act.kind === 'pass') g.contact.tryPass(a, act);
      else if (act.kind === 'set') g.contact.trySet(a, act);
      else if (act.kind === 'block') g.contact.tryBlock(a, act);
      if (act.resolved || a.action !== act) continue;
      // a tapped pass expires; a set never caught ends once the ball has gone by (no second press for it)
      // (a dive's lasts until the diver pushes up off the floor)
      if (a.state === 'dive') {
        if (a.stateT > a.diveUpT - PLAYER.diveGetUp) a.endAction();
      } else if (act.kind === 'pass' && !act.held && g.simTime - act.t0 > 0.85) a.endAction();
      else if (act.kind === 'set' && !act.absorbing && (act.idealT > 0 ? g.simTime > act.idealT + 0.3 : g.simTime - act.t0 > 2))
        a.endAction();
    }
  }
}
