import * as THREE from 'three';
import { BALL, PLAYER, SET_LEVELS, SIM, TIMING } from '../config';
import { Athlete } from '../game/athlete';
import { AIM_DEPTH, aimPitchFor, aimPitchRange, ContactSystem, tossGroove } from '../game/contact';
import { clamp, Rng, yawFromDir } from '../core/mathx';
import type { V3 } from '../physics/ball';
import type { Game } from './game';
import { planApproach, planQuick, type ApproachPlan } from '../game/approach';
import { platformArrival } from '../game/firstTouch';
import { quickSpot, SETTER_SPOT, setterTouchY } from '../game/plays';
import type { AiHost } from '../game/brains';
import type { Intent } from '../game/intent';
import { SET_PICKS, type SetPick } from '../game/setterCalls';
import type { RouteView } from '../game/routes';

/**
 * What the autopilots read from the current drill, when it has it: the Mini Rally's team
 * coordinator, the spike drill's target zone and its early (fast-set) approach plan, the
 * setter drill's options. Drills do not implement this on purpose (the bots are test and
 * attract-mode tooling), so every field is optional.
 */
/** what an autopilot reads of the user's team (the Mini Rally's team coordinator has it) */
interface TeamView {
  setFor: Athlete | null;
  receiver: Athlete | null;
  touches: number;
  passToSetter(g: AiHost): { t: number; x: number } | null;
}

interface DrillView {
  home?: TeamView;
  zone?: { x0: number; x1: number; z0: number; z1: number };
  earlyPlan?: ApproachPlan | null;
  earlyFor?: unknown;
  setOptions?(a: Athlete): { target: V3; key?: SetPick }[];
  canServe?(a: Athlete): boolean;
  /** the hitter's routes and the one it is calling (the Mini Rally): where its run starts */
  routes?(): RouteView | null;
  serveIsMine?(): boolean;
  /** a back-row run leaves the floor at least this far off the net */
  takeoffBehind?: number;
}
const drillView = (g: Game): DrillView | null => g.mode as unknown as DrillView | null;

export const BOT_QUALITIES = ['perfect', 'good', 'sloppy', 'tip'] as const;
export type BotQuality = (typeof BOT_QUALITIES)[number];
export const isBotQuality = (v: unknown): v is BotQuality => BOT_QUALITIES.includes(v as BotQuality);

/**
 * An autopilot's feet. Keys can only run along eight directions, so an autopilot says where it
 * goes outright, in the intent (the buttons and the look it does go through `Input` and the camera,
 * like a person). It steers to the centimetre, so it takes no help with its steps.
 */
function steerExactly(intent: Intent, moveX: number, moveZ: number, sprint: boolean): void {
  intent.moveX = moveX;
  intent.moveZ = moveZ;
  intent.sprint = sprint;
  intent.helped = false;
}

/**
 * An autopilot stands in for a player, and a player's hands are not part of the simulation: the
 * same hands, recorded and played back, have to give the same play with no autopilot there to roll
 * anything. So an autopilot rolls dice of its own, from this seed, and never touches the
 * simulation's stream.
 */
const AUTOPILOT_SEED = 77;

/**
 * Autopilot for the spike drill. It drives the user's athlete through the
 * same input path as a player for every action (Space plant/jump, mouse
 * swing), and steers movement through the athlete command. Used by the
 * Playwright checks and the attract mode behind the start screen.
 */
export class SpikeBot {
  /** this autopilot's own dice, for how far off its timing is: never the simulation's (see AUTOPILOT_SEED) */
  private readonly dice = new Rng(AUTOPILOT_SEED);
  private phase: 'wait' | 'approach' | 'load' | 'air' | 'done' = 'wait';
  private plan: {
    tc: number;
    tPress: number;
    tStart: number;
    dir: THREE.Vector3;
    hold: number;
    contact: THREE.Vector3;
    aim: THREE.Vector3;
  } | null = null;
  private pressAt = 0;
  private clickAt = -1;
  private holding = false;
  private recorded = false;
  private b: V3 = { x: 0, y: 0, z: 0 };
  private offset = 0;
  clicks: { err: number; grade: string | null }[] = [];
  /** movement this frame (applied after the keyboard mapping) */
  private mx = 0;
  private mz = 0;
  private sprint = false;

  constructor(
    private g: Game,
    private quality: BotQuality = 'perfect',
  ) {}

  private release(): void {
    const inp = this.g.input;
    for (const k of ['Space', 'KeyW', 'ShiftLeft']) inp.up(k);
    // planting or in the air with no ball to hit (a decoy): keep holding; landing drops the wind-up
    const st = this.g.me.state;
    if (st === 'ground' || st === 'land') inp.up('Mouse0');
  }
  private committed = false;

  step(_dt: number): void {
    const g = this.g;
    const me = g.me;
    const ball = g.ball;
    const now = g.simTime;
    const lt = ball.lastTouch;
    // a set from the setter, or (setter's attack on two) the coach's pass
    const drill = drillView(g);
    const team = drill?.home;
    // a middle goes on the pass (the drill's toss, or a team-mate's pass to our setter)
    const quickCue =
      me.role === 'MB' &&
      ball.active &&
      lt &&
      lt.athlete !== me &&
      lt.side === me.side &&
      (lt.kind === 'feed' || (!!team && (lt.kind === 'pass' || lt.kind === 'dig') && !!team.passToSetter(g)));
    // the spike drill plans fast sets (quicks, go balls) from the pass: follow that plan
    const drillEarly = !!drill?.earlyPlan && lt?.kind === 'feed' && drill.earlyFor === lt;
    const setForMe =
      quickCue ||
      drillEarly ||
      (ball.active &&
        lt &&
        lt.athlete !== me &&
        lt.side === me.side &&
        (lt.kind === 'set' || (lt.kind === 'feed' && me.role === 'S')) &&
        (!team || team.setFor === me));
    // a run started before the set (a quick) is seen through to the landing: the "pass to the
    // setter" read can drop out in the last frames before the touch, and resetting there would
    // let go of the plant and the wind-up mid-run
    const committed =
      this.committed && (this.phase === 'approach' || this.phase === 'load' || (this.phase === 'air' && me.state !== 'ground'));
    if (!setForMe && !committed && (this.phase !== 'air' || me.state === 'ground')) {
      if (this.phase !== 'wait') this.release();
      this.phase = 'wait';
      this.plan = null;
      this.committed = false;
      // let go of the attack button only on the floor (in the plant or the air it would swing)
      if ((me.state === 'ground' || me.state === 'land') && g.input.isDown('Mouse0')) g.input.up('Mouse0');
      this.holding = false;
      this.toRunStart();
      g.rig.yaw = 0;
      g.rig.pitch = g.rig.mode === 'fp' ? 0.25 : -0.3;
      return;
    }
    if (this.phase === 'wait' && setForMe) {
      this.makePlan();
      this.committed = this.phase !== 'wait' && (quickCue || drillEarly);
    }
    const plan = this.plan;
    if (!plan) return;
    // aim at the drill's target zone
    const aimYaw = yawFromDir(plan.aim.x - plan.contact.x, plan.aim.z - plan.contact.z);
    switch (this.phase) {
      case 'approach': {
        g.rig.yaw = 0;
        // open loop: the plan was found by simulating these exact inputs
        if (now >= plan.tStart - 1e-6) {
          this.mx = plan.dir.x;
          this.mz = plan.dir.z;
          this.sprint = true;
        } else {
          this.mx = this.mz = 0;
          this.sprint = false;
        }
        if (now >= plan.tPress - 1e-3) {
          g.input.down('Space');
          this.pressAt = now;
          this.phase = 'load';
        }
        break;
      }
      case 'load': {
        this.mx = this.mz = 0;
        // start the wind-up on the plant: a late takeoff then still has a real swing (not a tap)
        if (this.quality !== 'tip' && !this.holding) {
          g.input.down('Mouse0');
          this.holding = true;
        }
        if (now - this.pressAt >= plan.hold) {
          g.input.up('Space');
          this.phase = 'air';
        }
        break;
      }
      case 'air': {
        this.mx = this.mz = 0;
        // invert the aim mapping (see aimTargetFromLook): depth into their court
        const [lo, hi] = aimPitchRange(g.rig.mode === 'fp');
        const t = clamp((Math.abs(plan.aim.z) - AIM_DEPTH[0]) / (AIM_DEPTH[1] - AIM_DEPTH[0]), 0, 1);
        g.rig.pitch = lo + (hi - lo) * t;
        g.rig.yaw = aimYaw;
        // hold the attack button from early in the jump (wind-up), release on the timing
        // (a tip is a short tap at the same moment)
        const tip = this.quality === 'tip';
        if (!tip && !this.holding && this.clickAt < 0 && me.state === 'air') {
          g.input.down('Mouse0');
          this.holding = true;
        }
        // on quicks we are up before the set: read the ball once it leaves the setter's hands
        // (only a set meant for us: a decoy jump just lands)
        const mine = (lt?.kind === 'set' && (!team || team.setFor === me)) || (me.role === 'S' && lt?.kind === 'feed');
        if (this.clickAt < 0 && mine) {
          const info = g.contact.ideal(me, now, 0.9);
          if (info) {
            const w = me.action?.kind === 'windup' ? me.action : null;
            const fire = info.t - ContactSystem.swingLead(w ? ContactSystem.chargeFor(now - w.t0) : 0) + this.offset;
            if (tip && !this.holding && now >= fire - 0.05 - 1e-4) {
              g.input.down('Mouse0');
              this.holding = true;
            }
            if (now >= fire - 1e-4) {
              g.input.up('Mouse0');
              this.holding = false;
              this.clickAt = now;
            }
          }
        } else if (this.clickAt >= 0 && !this.recorded) {
          const act = me.action?.kind === 'swing' ? me.action : me.lastAction;
          if (act && act.kind === 'swing' && act.resolved) {
            this.clicks.push({ err: act.err, grade: act.grade });
            this.recorded = true;
          }
        }
        if (me.state === 'land' || me.state === 'ground') {
          if (this.clickAt >= 0 && this.recorded) this.phase = 'done';
        }
        break;
      }
      case 'done':
        this.mx = this.mz = 0;
        break;
    }
  }

  /**
   * Waiting for a set in a rally: once our team has the ball (the pass or the dig is up), go to
   * where the called route's run starts, as a hitter transitions off the pass. The set then finds
   * the feet 3 to 4 m off the net, as in the Spike Drill, not on the serve-receive spot 6 m back,
   * where no run gets to the ball in time. Otherwise the feet stay where they are.
   */
  private toRunStart(): void {
    const g = this.g;
    const me = g.me;
    const lt = g.ball.lastTouch;
    const drill = drillView(g);
    const team = drill?.home;
    const view = drill?.routes?.();
    const route = view?.plays[view.on];
    this.mx = this.mz = 0;
    this.sprint = false;
    if (!team || !route || !g.ball.active || !lt || lt.side !== me.side || lt.kind === 'set' || team.touches < 1) return;
    if (me.state !== 'ground') return;
    // a route is drawn on the home side (+z): the other side's is turned through the net
    const dx = route.lane.sx * me.side - me.pos.x;
    const dz = route.lane.sz * me.side - me.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= 0.05) return;
    const m = Math.min(1, d / 0.5);
    this.mx = (dx / d) * m;
    this.mz = (dz / d) * m;
    this.sprint = m > 0.9;
  }

  /** override the keyboard movement mapping */
  steer(intent: Intent): void {
    steerExactly(intent, this.mx, this.mz, this.sprint);
  }

  private sim: Athlete | null = null;
  private aimYawGuess = 0;

  /**
   * Forward-simulate the approach with the athlete's own kinematics: wait
   * until tStart, sprint along dir, plant at tPress (hold), then fly until tc.
   * Returns the feet position and height at tc.
   */
  private simulate(tStart: number, tPress: number, hold: number, dir: THREE.Vector3, tc: number) {
    const g = this.g;
    const me = g.me;
    if (!this.sim || this.sim.role !== me.role) this.sim = new Athlete(me.role, me.side);
    const a = this.sim;
    a.copyBody(me);
    a.pos.copy(me.pos);
    a.vel.copy(me.vel);
    a.yaw = me.yaw;
    a.state = me.state;
    a.stateT = me.stateT;
    a.diveUpT = me.diveUpT;
    a.lunge = me.lunge;
    a.action = null;
    a.onStep = a.onLand = a.onTakeoff = null;
    a.airNudge.set(0, 0, 0);
    const dt = 1 / SIM.hz;
    let t = g.simTime;
    let pressed = false;
    let released = false;
    while (t < tc - 1e-9) {
      const running = t >= tStart && !pressed;
      a.cmd.moveX = running ? dir.x : 0;
      a.cmd.moveZ = running ? dir.z : 0;
      a.cmd.sprint = running;
      a.cmd.faceYaw = a.state === 'air' ? this.aimYawGuess : 0;
      if (!pressed && t >= tPress - 1e-9) {
        a.jumpPress();
        pressed = true;
      }
      if (pressed && !released && t >= tPress + hold - 1e-9) {
        a.jumpRelease();
        released = true;
      }
      t += dt;
      a.step(dt, t);
    }
    return { x: a.pos.x, y: a.pos.y, z: a.pos.z, jumpH: a.jumpH, state: a.state };
  }

  private makePlan(): void {
    const g = this.g;
    const me = g.me;
    const pred = g.ball.ensurePrediction(g.env);
    const now = g.simTime;
    const hold = PLAYER.loadMax - 0.02;
    const off = new THREE.Vector3();
    const prevYaw = me.yaw;
    me.yaw = 0;
    me.idealContact(off, new THREE.Vector3(0, 0, 0));
    me.yaw = prevYaw;
    off.y = me.standReach - 0.16;
    let H = me.jumpMax;
    const aim = new THREE.Vector3(2.5, 0, -7);
    const drill = drillView(g);
    const zone = drill?.zone;
    if (zone && typeof zone.x0 === 'number' && typeof zone.z0 === 'number') aim.set((zone.x0 + zone.x1) / 2, 0, (zone.z0 + zone.z1) / 2);
    let best: { tStart: number; tPress: number; tc: number; contact: THREE.Vector3; dir: THREE.Vector3 } | null = null;
    const early: ApproachPlan | null = drill?.earlyPlan && drill.earlyFor === g.ball.lastTouch ? drill.earlyPlan : null;
    const quick = !early && me.role === 'MB' && g.ball.lastTouch?.kind !== 'set';
    if (early) {
      this.aimYawGuess = 0;
      best = { tStart: early.tStart, tPress: early.tPress, tc: early.tc, contact: early.contact, dir: early.dir };
    } else if (quick) {
      // middle quick: leave the floor as the setter touches the pass
      const team = drill?.home;
      let tSet = -1;
      let sx = 0;
      if (team) {
        const ps = team.passToSetter(g);
        if (ps) {
          tSet = ps.t;
          sx = ps.x;
        }
      } else {
        tSet = pred.descendThrough(setterTouchY(null), now);
        pred.posAt(tSet, this.b);
        sx = this.b.x;
      }
      if (tSet < 0) return;
      this.aimYawGuess = 0;
      const p = planQuick(me, now, quickSpot(sx, me.side), tSet, 0, 0, hold);
      if (p) best = { tStart: p.tStart, tPress: p.tPress, tc: p.tc, contact: p.contact, dir: p.dir };
    }
    // a back-row hitter leaves the floor behind the 3 m line: a run that would not is planned again with
    // the feet that much further back, as `planApproach` does
    const behind = drill?.takeoffBehind ?? 0;
    let back = 0;
    for (let iter = 0; iter < (behind > 0 ? 5 : 3) && !quick && !early; iter++) {
      const hc = off.y + H * 0.97;
      const tc = pred.descendThrough(hc, now);
      if (tc < 0) return;
      pred.posAt(tc, this.b);
      const contact = new THREE.Vector3(this.b.x, this.b.y, this.b.z);
      this.aimYawGuess = yawFromDir(aim.x - contact.x, aim.z - contact.z);
      const feet = new THREE.Vector3(contact.x - off.x, 0, contact.z - off.z + back * me.side);
      const dir = new THREE.Vector3(feet.x - me.pos.x, 0, feet.z - me.pos.z);
      const total = dir.length();
      dir.normalize();
      // rise time for this jump height (with apex hang)
      const g0 = BALL.gravity;
      const b = PLAYER.apexBand;
      const sc = PLAYER.apexGravityScale;
      const vy = Math.sqrt(Math.max(2 * g0 * H + b * b * (1 - 1 / sc), b * b + 0.01));
      const tUp = (vy - b) / g0 + b / (g0 * sc);
      const tPress = Math.max(now + 0.02, tc - tUp - hold);
      // later start = shorter run: binary search the start time for the right distance
      let lo = now;
      let hi = tPress;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        const m = this.simulate(mid, tPress, hold, dir, tc);
        const along = (m.x - me.pos.x) * dir.x + (m.z - me.pos.z) * dir.z;
        if (along > total) lo = mid;
        else hi = mid;
      }
      const r = this.simulate(lo, tPress, hold, dir, tc);
      best = { tStart: lo, tPress, tc, contact, dir };
      const short = behind > 0 ? behind - this.sim!.takeoffPos.z * me.side : 0;
      if (short > 0.01) back += short + 0.02;
      else if (Math.abs(r.jumpH - H) < 0.01) break;
      H = r.jumpH;
    }
    if (!best) return;
    this.plan = { tc: best.tc, tPress: best.tPress, tStart: best.tStart, dir: best.dir, hold, contact: best.contact, aim };
    this.phase = 'approach';
    this.clickAt = -1;
    this.holding = false;
    this.recorded = false;
    const q = this.quality;
    const rnd = this.dice.next() * 2 - 1;
    this.offset = q === 'perfect' ? 0 : q === 'good' ? rnd * 0.05 : rnd * 0.13;
  }
}

/**
 * Block-drill autopilot: reads the set, shuffles along the net, raises the
 * hands (RMB) and presses Space so the block peaks as the ball crosses.
 */
export class BlockBot {
  /** this autopilot's own dice, for how far off its timing is: never the simulation's (see AUTOPILOT_SEED) */
  private readonly dice = new Rng(AUTOPILOT_SEED);
  private jumped = false;
  private mx = 0;
  private b: V3 = { x: 0, y: 0, z: 0 };
  private offset = 0;
  results: string[] = [];

  constructor(
    private g: Game,
    private quality: BotQuality = 'perfect',
  ) {}

  step(_dt: number): void {
    const g = this.g;
    const me = g.me;
    const ball = g.ball;
    const now = g.simTime;
    const lt = ball.lastTouch;
    const theirSet = ball.active && lt && lt.side !== me.side && lt.kind === 'set';
    g.rig.yaw = 0;
    g.rig.pitch = g.rig.mode === 'fp' ? 0.1 : -0.15;
    this.mx = 0;
    // commit block: their middle leaving the floor in front of us before the set is a quick
    // (too fast to read off the setter's hands), so go up with them
    if (!theirSet && ball.active && lt && lt.side !== me.side && lt.kind !== 'spike' && !this.jumped && me.state === 'ground') {
      const mb = g.athletes.find((a) => a.side !== me.side && a.role === 'MB' && a.state === 'air' && a.vel.y > 0);
      if (mb && Math.abs(mb.pos.x - me.pos.x) < 1.3) {
        g.input.down('Mouse2');
        g.input.down('Space');
        this.jumped = true;
        return;
      }
    }
    if (this.jumped && me.state === 'load') g.input.up('Space');
    if (!theirSet) {
      if (me.state === 'ground' && !(this.jumped && ball.active && lt && lt.side !== me.side)) {
        g.input.up('Mouse2');
        g.input.up('Space');
        this.jumped = false;
      }
      return;
    }
    const pred = ball.ensurePrediction(g.env);
    const tc = pred.descendThrough(3.25, now);
    if (tc < 0) return;
    pred.posAt(tc, this.b);
    const tx = this.b.x + Math.sign(this.b.x) * 0.2;
    const dx = tx - me.pos.x;
    if (Math.abs(dx) > 0.08 && me.state === 'ground') this.mx = Math.sign(dx) * Math.min(1, Math.abs(dx) / 0.4);
    if (!this.jumped) {
      if (this.offset === 0 && this.quality !== 'perfect')
        this.offset = (this.dice.next() * 2 - 1) * (this.quality === 'good' ? 0.06 : 0.16);
      // standing block jump: load min + rise to peak
      const H = me.jumpMax * me.stats.standingJumpFrac;
      const vy = Math.sqrt(2 * BALL.gravity * H);
      const tUp = (vy - PLAYER.apexBand) / BALL.gravity + PLAYER.apexBand / (BALL.gravity * PLAYER.apexGravityScale);
      const tJump = tc + 0.1 - tUp - PLAYER.loadMin + this.offset;
      if (now >= tJump - 0.25) g.input.down('Mouse2');
      if (now >= tJump) {
        g.input.down('Space');
        this.jumped = true;
      }
    } else {
      g.input.up('Space');
    }
  }

  steer(intent: Intent): void {
    steerExactly(intent, this.mx, 0, false);
  }
}

/**
 * Pass / set autopilot: moves so the platform (or hands) meets the ball's
 * predicted path and presses E the ideal lead time before arrival. As a setter it picks a
 * hitter with the number keys (cycling through them), catches the ball as it reaches the hands
 * (RMB down) and releases at the top of the bar, both off by its quality's timing error.
 */
export class TouchBot {
  /** this autopilot's own dice, for how far off its timing is: never the simulation's (see AUTOPILOT_SEED) */
  private readonly dice = new Rng(AUTOPILOT_SEED);
  private mx = 0;
  private mz = 0;
  private pressed = false;
  private released = false;
  private b: V3 = { x: 0, y: 0, z: 0 };
  private offset = 0;
  /** setter: the catch and the release off the ideal (s, + = late), rolled once per ball */
  private catchOff = 0;
  private relOff = 0;
  private rolled = false;
  /** setter: when the ball reaches the hands, as last seen (the frame's time can trail the sim by a step) */
  private tCatch = -1;
  /** setter: which option to send (cycles), and the ball it was picked for */
  private pick = 0;
  private pickedFor: unknown = null;

  constructor(
    private g: Game,
    private kind: 'pass' | 'set',
    private quality: BotQuality = 'perfect',
  ) {}

  step(_dt: number): void {
    const g = this.g;
    const me = g.me;
    const ball = g.ball;
    const now = g.simTime;
    const lt = ball.lastTouch;
    this.mx = this.mz = 0;
    const key = this.kind === 'pass' ? 'KeyE' : 'Mouse2';
    const team = drillView(g)?.home;
    const incoming =
      ball.active &&
      !ball.state.rest &&
      lt &&
      lt.athlete !== me &&
      // a setter sets a first ball (a pass or a dig), never our own attack on its way over
      (this.kind === 'pass'
        ? lt.side !== me.side || lt.kind === 'feed'
        : lt.side === me.side && (lt.kind === 'pass' || lt.kind === 'dig' || lt.kind === 'free')) &&
      (!team || (this.kind === 'pass' ? team.receiver === me : team.touches === 1));
    if (!incoming) {
      if (this.pressed && !this.released) g.input.up(key);
      this.pressed = false;
      this.released = false;
      this.offset = 0;
      this.rolled = false;
      this.tCatch = -1;
      // their serve is hit: a setter leaves for the net at once, to be there before the pass is up
      // (waiting for the pass, it got there too late to go up for a jump set or a dump)
      if (this.kind === 'set' && team && ball.active && lt && lt.kind === 'serve' && lt.side !== me.side && team.receiver !== me) {
        const dx = SETTER_SPOT.x * me.side - me.pos.x;
        const dz = SETTER_SPOT.z * me.side - me.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          const m = Math.min(1, d / 0.5);
          this.mx = (dx / d) * m;
          this.mz = (dz / d) * m;
        }
      }
      return;
    }
    const pred = ball.ensurePrediction(g.env);
    let yaw = 0;
    if (this.kind === 'set') {
      const opts = drillView(g)?.setOptions?.(me);
      if (opts && opts.length) {
        const o = opts[this.pick % opts.length];
        yaw = yawFromDir(o.target.x - me.pos.x, o.target.z - me.pos.z);
        // pick that hitter with their key once per ball (the look picks it in drills without keys).
        // The dump is a pick like the others, with its own key (5): front row and near the net it
        // is one of the options, so the autopilot's turn comes round to it
        if (o.key && this.pickedFor !== lt) {
          this.pickedFor = lt;
          const code = 'Digit' + (SET_PICKS.indexOf(o.key) + 1);
          g.input.down(code);
          g.input.up(code);
        }
      } else yaw = Math.PI / 2;
    }
    g.rig.yaw = yaw;
    g.rig.pitch = this.kind === 'set' ? 0.3 : -0.1;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const fwd = this.kind === 'pass' ? 0.45 : 0.14;
    // a set loading in the hands: release at the top of the bar (+ the bot's timing error), on the
    // frame nearest it (a frame is a lot of game time in light slow-mo; waiting for the first one
    // past it would always be late)
    const act = me.action?.kind === 'set' ? me.action : null;
    const halfFrame = (0.5 * this.g.timeScale * this.g.slowmo) / 60;
    if (this.kind === 'set' && act?.absorbing) {
      if (this.pressed && !this.released && g.inputTime() + halfFrame >= act.arriveT + TIMING.setLoad + this.relOff - 1e-9) {
        g.input.up(key);
        this.released = true;
      }
      return;
    }
    // a set: when and where the ball reaches the hands as the player's cues show it (off the floor, or at the top of a jump set)
    const c = this.kind === 'set' ? g.contact.setCatch(me) : null;
    const tArr = this.kind === 'set' ? (c ? c.t : -1) : platformArrival(pred, me.height, now);
    if (tArr > 0) this.tCatch = tArr;
    if (
      this.kind === 'set' &&
      this.rolled &&
      !this.pressed &&
      this.tCatch > 0 &&
      g.inputTime() + halfFrame >= this.tCatch + this.catchOff - 1e-9
    ) {
      // the catch, on the frame's time
      g.input.down(key);
      this.pressed = true;
      this.pick++;
    }
    if (tArr < 0) return;
    if (c) Object.assign(this.b, c.at);
    else pred.posAt(tArr, this.b);
    // a ball that comes down on the other side is not ours yet (their server's toss, their pass)
    if (this.kind === 'pass' && this.b.z * me.side < 0) {
      if (this.pressed) g.input.up(key);
      this.pressed = false;
      return;
    }
    const sx = this.b.x - fx * fwd;
    const sz = this.b.z - fz * fwd;
    const dx = sx - me.pos.x;
    const dz = sz - me.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05 && !this.pressed) {
      const m = Math.min(1, d / 0.5);
      this.mx = (dx / d) * m;
      this.mz = (dz / d) * m;
    }
    if (this.kind === 'set') {
      // the catch: press as the ball reaches the hands (+ the bot's error; a sloppy one is sometimes far early)
      const L = SET_LEVELS[g.settings.setLevel];
      if (!this.rolled) {
        this.rolled = true;
        const r = () => this.dice.next() * 2 - 1;
        const q = this.quality;
        this.catchOff = q === 'perfect' ? 0 : q === 'good' ? r() * L.catch * 1.5 : Math.min(L.catch + 0.03, r() * (L.catch + 0.15));
        this.relOff = q === 'perfect' ? 0 : r() * L.green[0] * (q === 'good' ? 2 : 6);
      }
      return;
    }
    if (this.offset === 0 && this.quality !== 'perfect') this.offset = (this.dice.next() * 2 - 1) * (this.quality === 'good' ? 0.08 : 0.25);
    const spd = ball.speed();
    const fast = Math.min(1, Math.max(0, (spd - 12) / 10));
    const lead = TIMING.passLead + (TIMING.digLead - TIMING.passLead) * fast;
    if (!this.pressed && now >= tArr - lead + this.offset) {
      g.input.down(key);
      this.pressed = true;
      this.pick++;
    }
  }

  steer(intent: Intent): void {
    steerExactly(intent, this.mx, this.mz, Math.hypot(this.mx, this.mz) > 0.9);
  }
}

/**
 * where the serve autopilot aims, in turn: deep to zone 5, deep to zone 1, deep down the middle (a
 * full-power jump serve aimed shorter than about 7 m is in the tape, and 6.5 m was on the edge of it)
 */
const SERVE_AIMS: readonly { x: number; z: number }[] = [
  { x: -3, z: -7.3 },
  { x: 3, z: -7.3 },
  { x: 0, z: -7.5 },
];

/**
 * Serve-drill autopilot: tosses (Q) the serve the drill has picked, and for a jump float or a jump
 * serve runs in under the toss and jumps (Space), then holds and releases the attack button so
 * the hand meets the ball as it comes down. Every button goes through Input, as a player's do.
 */
export class ServeBot {
  /** this autopilot's own dice, for how far off its timing is: never the simulation's (see AUTOPILOT_SEED) */
  private readonly dice = new Rng(AUTOPILOT_SEED);
  private phase: 'wait' | 'toss' | 'approach' | 'load' | 'air' | 'done' = 'wait';
  private t = 0;
  private plan: ApproachPlan | null = null;
  private pressAt = 0;
  private holding = false;
  private fired = false;
  private offset = 0;
  private served = 0;
  private aim = SERVE_AIMS[0];
  private mx = 0;
  private mz = 0;
  private sprint = false;

  constructor(
    private g: Game,
    private quality: BotQuality = 'perfect',
  ) {}

  private to(phase: ServeBot['phase']): void {
    this.phase = phase;
    this.t = 0;
  }

  /** look where the serve is aimed, from `from` (the feet, or the ball once the arm is swinging) */
  private look(from: { x: number; z: number }): void {
    const g = this.g;
    g.rig.pitch = aimPitchFor(Math.abs(this.aim.z), g.rig.mode === 'fp');
    g.rig.yaw = yawFromDir(this.aim.x - from.x, this.aim.z - from.z);
  }

  /** wind up as the ball comes into reach and release so the hand meets it; true once released */
  private swing(): boolean {
    const g = this.g;
    const me = g.me;
    const now = g.simTime;
    const info = g.contact.ideal(me, now, 0.9);
    if (!info) return false;
    this.look(me.pos);
    // a full wind-up, started in time for it
    if (!this.holding && info.t - now < TIMING.chargeFull + 0.15) {
      g.input.down('Mouse0');
      this.holding = true;
    }
    const w = me.action?.kind === 'windup' ? me.action : null;
    const fire = info.t - ContactSystem.swingLead(w ? ContactSystem.chargeFor(now - w.t0) : 0) + this.offset;
    if (this.holding && now >= fire - 1e-4) {
      g.input.up('Mouse0');
      this.holding = false;
      return true;
    }
    return false;
  }

  step(dt: number): void {
    const g = this.g;
    const me = g.me;
    const now = g.simTime;
    const inp = g.input;
    this.t += dt;
    this.mx = this.mz = 0;
    this.sprint = false;
    const standing = g.serveKind === 'float';
    switch (this.phase) {
      case 'wait': {
        // behind the end line, standing still, with the ball in hand
        if (!drillView(g)?.canServe?.(me) || me.state !== 'ground' || me.speed > 0.2) {
          this.t = 0;
          break;
        }
        this.aim = SERVE_AIMS[this.served % SERVE_AIMS.length];
        // a standing serve is tossed the way it will be hit; a run-up goes straight in and aims in the air
        if (standing) this.look(me.pos);
        else g.rig.yaw = 0;
        if (this.t > 0.5) {
          inp.down('KeyQ');
          const q = this.quality;
          const rnd = this.dice.next() * 2 - 1;
          this.offset = q === 'perfect' ? 0 : q === 'good' ? rnd * 0.05 : rnd * 0.13;
          this.fired = false;
          this.plan = null;
          this.to('toss');
        }
        break;
      }
      case 'toss': {
        // hold the toss button for the serve's own height, then let go
        if (inp.isDown('KeyQ')) {
          if (this.t >= tossGroove()) inp.up('KeyQ');
          break;
        }
        if (g.contact.serving !== me) {
          // the toss was not taken (or has come down): start again
          if (this.t > 0.3) this.to('done');
          break;
        }
        if (standing) {
          if (this.swing()) {
            this.fired = true;
            this.to('done');
          }
          break;
        }
        this.plan = planApproach(me, g.ball.ensurePrediction(g.env), now, 0, 0);
        if (this.plan) this.to('approach');
        break;
      }
      case 'approach': {
        const plan = this.plan!;
        g.rig.yaw = 0;
        if (now >= plan.tStart - 1e-6) {
          this.mx = plan.dir.x;
          this.mz = plan.dir.z;
          this.sprint = true;
        }
        if (now >= plan.tPress - 1e-3) {
          inp.down('Space');
          this.pressAt = now;
          this.to('load');
        }
        break;
      }
      case 'load':
        // the wind-up starts on the plant, as for a spike
        if (!this.holding) {
          inp.down('Mouse0');
          this.holding = true;
        }
        if (now - this.pressAt >= this.plan!.hold) {
          inp.up('Space');
          this.to('air');
        }
        break;
      case 'air':
        if (!this.fired && me.state === 'air' && this.swing()) this.fired = true;
        if (this.t > 0.2 && (me.state === 'land' || me.state === 'ground')) this.to('done');
        break;
      case 'done':
        for (const k of ['KeyQ', 'Space', 'Mouse0']) inp.up(k);
        this.holding = false;
        if (this.fired) this.served++;
        this.fired = false;
        this.to('wait');
        break;
    }
    // a serve that never came off (a plan the feet could not keep): let go of everything and start again
    if (this.phase !== 'wait' && this.t > 4) this.to('done');
  }

  /** override the keyboard movement mapping */
  steer(intent: Intent): void {
    steerExactly(intent, this.mx, this.mz, this.sprint);
  }
}

/**
 * Autopilot for a match: the autopilot of your position plays the rallies, as in the Mini Rally,
 * and the Serve Drill's serves when your turn comes round.
 */
export class MatchBot {
  private readonly server: ServeBot;

  constructor(
    private g: Game,
    private readonly rally: SpikeBot | TouchBot,
    quality: BotQuality = 'perfect',
  ) {
    this.server = new ServeBot(g, quality);
  }

  private get now(): SpikeBot | TouchBot | ServeBot {
    return drillView(this.g)?.serveIsMine?.() ? this.server : this.rally;
  }

  step(dt: number): void {
    this.now.step(dt);
  }

  steer(intent: Intent): void {
    this.now.steer(intent);
  }
}
