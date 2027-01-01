import * as THREE from 'three';
import { COURT, PLAYER, SERVE, SERVE_KINDS, SIM, type ServeKind } from '../src/config';
import { planApproach, riseTime } from '../src/game/approach';
import { ContactSystem, tossGroove, type ContactEvent } from '../src/game/contact';
import { idleIntent, type Intent, type UserAction } from '../src/game/intent';
import type { ServeDrill } from '../src/game/modes/serveDrill';
import { runStyle, serveRoom } from '../src/game/serveRun';
import { ServerBrain } from '../src/ai/server';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

export interface ServeRunOptions {
  /** which serve (the toss, the start, the run-up) */
  kind?: ServeKind;
  /** the server's timing error, in standard deviations of the brain's error for that serve */
  sd?: number;
  /** where it is aimed (the floor of the far court) */
  aim?: THREE.Vector3;
  /** meet a standing serve's toss off a jump on the spot, or hit a jump serve's spin with the feet on the floor */
  jump?: boolean;
  /** the toss, when it is not the serve's own */
  toss?: { toss: number; tossHigh: number };
  /**
   * The player serves, their toss setting off the run-up and the jump under it (`Game.autoRun`): they can fault
   * (the AI never misses a serve), and they toss the serve's own toss from a standing start `back` m behind the end
   * line (from where the Serve drill stands them, unless it is given). Their own keys: `ownServe`.
   */
  user?: { back?: number };
  /** how hard the server hits it (m/s off the hand), in place of the pace they draw */
  pace?: number;
  role?: 'OH' | 'OPP' | 'MB' | 'S' | 'L';
  /** the rolls of the simulation's dice (0.5 every time unless given: no spread on the aim, the same float every serve) */
  rand?: () => number;
  /** a float's draw, in place of the one the contact made: which way it breaks, and when */
  seed?: number;
  /** how much the served ball floats, in place of what the contact gave it (0: the flight it was aimed with) */
  knuckle?: number;
}

/**
 * A serve from the home end line in a real simulation: the server brain's toss, run-up and swing,
 * then the served ball's flight to the floor.
 */
export function serveRun(o: ServeRunOptions = {}) {
  const { kind = 'jump', sd = 0, aim = new THREE.Vector3(-3.5, 0, -7.5), user, role = 'OH', jump, toss, rand } = o;
  let touched = false;
  const s = scene({
    // fixed dice: the server's timing is off by exactly `sd` and a mistimed aim has no spread, so a serve is its toss, its run-up and its swing alone
    dice: { roll: rand ?? 0.5, noise: sd },
    hooks: {
      aimTargetFor: (who, out) => out.copy(who.aiAim),
      // a float's draw and how much it floats, when the test gives them, are the ball's from the hand: before it flies a step
      contact: () => {
        if (touched) return;
        touched = true;
        if (o.seed !== undefined) s.sim.ball.state.seed = o.seed;
        if (o.knuckle !== undefined) s.sim.ball.state.knuckle = o.knuckle;
      },
    },
  });
  const { sim, touches } = s;
  const ball = sim.ball;
  const a = s.athlete(role, 1, { x: 0, z: 0, yaw: 0 }, { user: !!user });
  const brain = new ServerBrain(a);
  brain.serve(aim, -2.5, kind);
  if (user) {
    const S = runStyle(kind);
    brain.back = user.back ?? (S ? serveRoom(a, S) : SERVE[kind].back);
    brain.walkIn = 0;
  }
  if (jump !== undefined) brain.jump = jump;
  if (toss) brain.toss = toss;
  a.place(brain.spot.x, brain.spot.z, 0);
  sim.setBrain(a, brain);
  const r = {
    /** where they start, m behind the end line */
    back: brain.back,
    tossT: NaN,
    hitT: NaN,
    tossApex: 0,
    takeoffZ: NaN,
    landZ: NaN,
    jumpH: 0,
    contactY: NaN,
    contactZ: NaN,
    apex: 0,
    /** the served ball as it left the hand: its spin (rad/s) and its knuckle (0: none) */
    spin: NaN,
    knuckle: NaN,
    overTape: NaN,
    /** the run-up: when it starts and when the plant starts, s after the toss (NaN: a standing serve) */
    runAt: NaN,
    plantAt: NaN,
    /** the server's speed at the plant, as a share of their approach speed */
    run: NaN,
    /** time from the hit to the ball being down at passing height on the far side (s) */
    flight: NaN,
    e: null as ContactEvent | null,
    ball: { x: NaN, z: NaN },
    /** the ball came down on the far side, inside the lines */
    in: false,
  };
  for (let i = 0; i < SIM.hz * 8; i++) {
    const z0 = ball.pos.z;
    s.step();
    if (o.pace !== undefined && (brain.phase === 'toss' || brain.phase === 'approach')) brain.pace = o.pace;
    const now = sim.simTime;
    if (Number.isNaN(r.tossT) && ball.lastTouch?.kind === 'feed') r.tossT = now;
    // the run-up as the server's body shows it (the brain's plan is its own): the step they break into the run, and the step they plant
    if (Number.isNaN(r.runAt) && !Number.isNaN(r.tossT) && a.cmd.sprint) r.runAt = now - r.tossT;
    if (Number.isNaN(r.plantAt) && !Number.isNaN(r.tossT) && a.state === 'load') r.plantAt = now - r.tossT;
    if (a.state === 'load' && Number.isNaN(r.run)) r.run = a.loadApproach / a.stats.approachSpeed;
    if (!r.e && touches.length) {
      r.e = touches[0].ev;
      r.hitT = now;
      r.contactY = ball.pos.y;
      r.contactZ = ball.pos.z;
      r.jumpH = a.state === 'air' ? a.jumpH : 0;
      const w = ball.state.w;
      r.spin = Math.hypot(w.x, w.y, w.z);
      r.knuckle = ball.state.knuckle;
    }
    if (!r.e && ball.lastTouch?.kind === 'feed') r.tossApex = Math.max(r.tossApex, ball.pos.y);
    if (a.state === 'air' && Number.isNaN(r.takeoffZ)) r.takeoffZ = a.pos.z;
    if (Number.isNaN(r.landZ) && !Number.isNaN(r.takeoffZ) && a.state === 'land') r.landZ = a.pos.z;
    if (r.e) {
      r.apex = Math.max(r.apex, ball.pos.y);
      if (z0 > 0 && ball.pos.z <= 0) r.overTape = ball.pos.y - COURT.netHeightMen;
      if (Number.isNaN(r.flight) && ball.pos.z < 0 && ball.pos.y < 0.75) r.flight = now - r.hitT;
      if (ball.pos.y < 0.3) {
        r.ball = { x: ball.pos.x, z: ball.pos.z };
        r.in = ball.pos.z < 0 && ball.pos.z > -COURT.halfLength && Math.abs(ball.pos.x) < COURT.halfWidth;
        break;
      }
    }
  }
  return r;
}

export interface OwnServeOptions {
  /** how long the toss button is held (s): the serve's own toss unless given */
  hold?: number;
  /** where they start, m behind the end line: where the Serve drill stands them unless given */
  back?: number;
  /** meet a standing float's toss off a jump on the spot */
  hop?: boolean;
  /** the toss sets off the run-up and the jump under it (`Game.autoRun`): only the swing is theirs, and what they do with the other keys meanwhile is `keys` */
  auto?: boolean;
  keys?: Partial<Intent>;
}

/**
 * A serve in the Serve drill by a player's own hands, key by key: the pick, the toss held and let go, the run-up and the
 * jump when `planApproach` has them under that toss (as the drill's GO and its rings show), and the swing let go for a
 * clean contact.
 */
export function ownServe(kind: ServeKind, { hold = tossGroove(), back, hop = false, auto = false, keys = {} }: OwnServeOptions = {}) {
  let hit: ContactEvent | null = null;
  const game = headlessGame('serve', 'OH', 2024, { autoRun: auto, watch: { contact: (ev) => (hit ??= ev.kind === 'serve' ? ev : null) } });
  const { sim } = game;
  const me = sim.me;
  const drill = game.mode as ServeDrill;
  const S = auto ? runStyle(kind) : null;
  const start = back ?? (S ? serveRoom(me, S) : SERVE[kind].back);
  const r = {
    back: start,
    tossT: NaN,
    hitT: NaN,
    /** the run-up starts, s after the toss: as planned, and as the body does it */
    runAt: NaN,
    movesAt: NaN,
    takeoffZ: NaN,
    landZ: NaN,
    jumpH: 0,
    contactY: NaN,
    spin: NaN,
    e: null as ContactEvent | null,
    /** the server's body, a step at a time from the toss on */
    path: [] as { t: number; x: number; z: number; state: string }[],
  };
  const down = new Set<UserAction>();
  const frame = (press: UserAction[] = [], release: UserAction[] = [], more: Partial<Intent> = {}, after?: () => void) => {
    press.forEach((a) => down.add(a));
    release.forEach((a) => down.delete(a));
    game.frame({ ...idleIntent(), ...more, pressed: press, released: release, held: [...down] }, after);
  };
  frame([], [], { keys: [`Digit${SERVE_KINDS.indexOf(kind) + 1}`] });
  game.host.placeUser(me.pos.x, COURT.halfLength + start, 0);
  for (let i = 0; i < 20 || !drill.canServe(me); i++) frame();
  frame(['toss']);
  for (const t = sim.simTime; sim.simTime - t < hold - 1 / SIM.hz;) frame();
  frame([], ['toss']);
  r.tossT = sim.simTime;
  const plan = kind === 'float' || auto ? null : planApproach(me, sim.ball.ensurePrediction(sim.env), sim.simTime, 0, 0)!;
  if (plan) r.runAt = plan.tStart - r.tossT;
  let jump = plan?.tPress ?? Infinity;
  if (hop) {
    const high = me.jumpHeightFor(0, PLAYER.loadMax);
    // (at the top of the jump as the toss comes down to the hand there)
    const hand = me.idealContact(new THREE.Vector3(), me.pos).y + high * SERVE.run.meets;
    const top = sim.ball.ensurePrediction(sim.env).descendThrough(hand, sim.simTime);
    jump = top - riseTime(high) - PLAYER.loadMax;
  }
  const let_ = jump + (plan?.hold ?? PLAYER.loadMax);
  let drawn = Infinity;
  let swung = false;
  for (let i = 0; i < SIM.hz * 2 && !(swung && r.hitT < sim.simTime - 1); i++) {
    const now = sim.simTime;
    const [press, release]: UserAction[][] = [[], []];
    const jumping = me.state === 'load' || me.state === 'air';
    if (now >= jump - 1e-3 && !down.has('jump') && now < let_) press.push('jump');
    if (now >= let_ - 1e-3 && down.has('jump')) release.push('jump');
    if (drawn === Infinity && (kind === 'float' && !hop ? now > r.tossT + 0.4 : jumping)) {
      press.push('attack');
      drawn = now;
    }
    const info = !swung && (me.state === 'air' || (kind === 'float' && !hop)) ? sim.contact.ideal(me, now, 0.9) : null;
    if (info && now > drawn && now >= info.t - ContactSystem.swingLead(ContactSystem.chargeFor(now - drawn)) - 1 / SIM.hz) {
      release.push('attack');
      swung = true;
    }
    const running = plan && now >= plan.tStart - 1e-6 && now < plan.tPress;
    const run = running ? { moveX: plan.dir.x, moveZ: plan.dir.z, sprint: true, steering: true } : {};
    frame(press, release, { ...keys, ...run }, () => {
      const t = sim.simTime;
      r.path.push({ t: t - r.tossT, x: me.pos.x, z: me.pos.z, state: me.state });
      if (Number.isNaN(r.movesAt) && me.speed > 0.3) r.movesAt = t - r.tossT;
      if (Number.isNaN(r.takeoffZ) && me.state === 'air') r.takeoffZ = me.pos.z;
      if (Number.isNaN(r.landZ) && !Number.isNaN(r.takeoffZ) && me.state === 'land') r.landZ = me.pos.z;
      if (r.e || !hit) return;
      r.e = hit;
      r.hitT = t;
      r.jumpH = me.state === 'air' ? me.jumpH : 0;
      r.contactY = hit.point.y;
      const w = sim.ball.state.w;
      r.spin = Math.hypot(w.x, w.y, w.z);
    });
  }
  return r;
}
