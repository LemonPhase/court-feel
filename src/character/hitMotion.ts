import * as THREE from 'three';
import {
  ASSIST,
  BALL,
  BLOCK,
  CHARACTER,
  CONTACT,
  COURT,
  HIT_FORM,
  PLAYER,
  hitRole,
  SERVE_FORM,
  type HitKey,
  type HitMoment,
  type HitStyle,
} from '../config';
import { clamp, clamp01, damp, lerp, smooth01, smoothstep, spread2, wrapAngle } from '../core/mathx';
import { riseTime, runDir, runPace } from '../game/approach';
import type { Action, HitCue } from '../game/athlete';
import { BodyMotion, HIT, LEGS, OFF, RAD, ROW, through, TICK, TRUNK, type P2 } from './bodyMotion';
import { castHitStyle } from './hitCast';
import type { ServeHand } from './serveMotion';

/**
 * A spike as the body does it, from the first step of the run-up to walking on after the landing
 * (`HIT_FORM`), in the way of one hitter (`HitStyle`). Made as a serve is (serveMotion.ts): every pose
 * belongs to a moment the simulation has, or will have, and the steps are counted back from the plant.
 * Drawn only (docs/adr/0008).
 */

/** the cue is said every step: older than this (s), it is over */
const STALE = 0.05;
/** with no swing yet, the hit is never nearer than this (s): the arm waits, laid back */
const LEAD = 0.08;
const NONE: [ServeHand, ServeHand] = [
  { on: 0, out: [0, -1, 0], along: [0, 0, 1] },
  { on: 0, out: [0, -1, 0], along: [0, 0, 1] },
];

const MANNER = ['turn', 'arch', 'lift', 'bend', 'early', 'sink', 'kick', 'width', 'toes', 'stride'] as const;
type Manner = Record<(typeof MANNER)[number], number>;
type Moments = Record<HitMoment, number>;

const _d = new THREE.Vector3();
const _top = new THREE.Vector3();
const _at = new THREE.Vector3();

/** the same keys of two poses, `u` of the way from one to the other */
const mixed = (a: readonly HitKey[], b: readonly HitKey[], u: number): HitKey[] =>
  a.map(([w, t, v], i): HitKey => [w, t, v.map((x, c) => lerp(x, b[i][2][c], u))]);

/** `v` at `x`, on straight lines between the points `at` */
function through1(at: readonly number[], v: readonly number[], x: number): number {
  let i = 1;
  while (i < at.length - 1 && x > at[i]) i++;
  return lerp(v[i - 1], v[i], clamp01((x - at[i - 1]) / (at[i] - at[i - 1])));
}

export class HitMotion extends BodyMotion {
  protected readonly G = HIT_FORM.foot as unknown as BodyMotion['G'];
  protected readonly toes = HIT_FORM.toes;
  protected readonly gives = HIT_FORM.loose.gives;
  protected readonly swingRate = HIT_FORM.loose.rate * 2;
  private leaving: number = HIT_FORM.ease.out;
  /** the way they hit (hitCast.ts), and the one being drawn (null: no hit is) */
  technique: HitStyle = castHitStyle(this.a.role, this.a.id, 0);
  style: HitStyle | null = null;
  private m = {} as Manner;
  private readonly T: Moments = { go: 0, plant: 0, off: 0, hit: 0, down: 0 };
  private readonly falling: Moments = { ...this.T };
  private readonly idle: number[] = new Array(ROW).fill(0);
  private plantAt = Infinity;
  private landAt = Infinity;
  private fresh = true;
  private swing: Action | null = null;
  /** the soft shot it is, or the way it pushes at the net */
  private form: Action['joust'] | Action['shot'];
  private slip = 0;
  /** a soft hit goes on from the pose it was in when it was asked for: that, and since when */
  private readonly left = new Float32Array(ROW);
  private leftAt = -Infinity;
  /** the room there is for the follow-through (0..1: `HIT_FORM.room`) */
  private room = 1;
  /** made whole and never written to: frozen, so a flashback's snapshot does not go into it */
  private keys: readonly { at: number; ks: readonly HitKey[] }[] = [];
  private readonly was: number[] = new Array(ROW).fill(0);
  private next = -1;
  private before = 1;
  private every = 0;
  private handed = false;
  private hinge = 0;
  /** how far the hips are turned past the technique's own to go along the run (rad, + to the left) */
  private way = 0;
  /** a middle's quick: how far (m) to the hitting side its setter is, and how far that turns the feet and the hips (degrees) */
  private aside: number | null = null;
  private turned = 0;
  /** a middle's run round its setter (`ApproachPlan.open`): the play has the body open to them already */
  private round = false;
  /** the way the body is drawn, which comes round after the way the play has it (rad; the view puts it here) */
  root = 0;
  /** a broad jump from behind the 3 m line: how much of one (`HIT_FORM.deep`) */
  private deep = 0;
  /** up in the air and not set: how far (0..1) the arm has been let go */
  private unset = 0;
  /** ...and the same on the floor: not set, they stand up out of the plant (`HIT_FORM.stay`) */
  private stay = 0;
  private landed = false;
  /** a player's own: it begins with the plant, nobody knew of it before. Its arms go at once, the trunk comes round into it (`eased`: 0..1) */
  private own = false;
  private eased = 0;
  /** ...or only in the air (a ball of theirs coming over, wound up for off the floor): it comes in where it would be by then */
  private aloft = false;
  /** the jump they are in is one to block (`blocks`) */
  private blocking = false;
  /** the ball it swings at is one it can reach (0..1): the hand goes onto no other */
  private meets = 1;
  /** the last cue, for the forecast */
  private cue: HitCue | null = null;
  readonly ball = null;
  readonly at = null;
  readonly hands = NONE;
  readonly firm = 0;

  reset(): void {
    this.mine = this.feetOn = this.running = this.handed = this.landed = false;
    this.fresh = true;
    this.w = this.hinge = this.stride = this.swayBend = this.sway[0] = this.sway[1] = this.way = 0;
    this.swing = this.cue = this.style = null;
    this.plantAt = this.landAt = Infinity;
    this.next = -1;
    this.unset = this.stay = this.eased = 0;
    this.aside = null;
    this.round = false;
    this.deep = 0;
    this.now = -Infinity;
  }

  /** `on`: the body may be drawn hitting (not seen from inside); `speed`: how fast it goes (m/s) */
  update(dt: number, now: number, on: boolean, speed: number): void {
    const a = this.a;
    const F = HIT_FORM;
    if (now < this.now - 1e-6) this.reset();
    this.now = now;
    const cue = a.hitting && now - a.hitting.at < STALE ? a.hitting : null;
    this.cue = cue;
    if (!on) {
      if (this.style) this.reset();
      this.now = now;
      return;
    }
    const act = a.action;
    const other = !!act && act.kind !== 'windup' && act.kind !== 'swing' && !(act.resolved && now - act.contactT > 0.3);
    // a run-up that is on (not one whose ball is over), or a jump of anyone's to hit (yours has no plan)
    const up = a.state === 'load' || a.state === 'air';
    const goes =
      !!cue &&
      (a.state === 'load' ||
        (a.state === 'ground' && now >= cue.plan.tStart - F.ease.in && now < cue.plan.tc && !(cue.lost && now > cue.plan.tPress)));
    this.blocking = up && this.blocks(now);
    const own = !cue && up && !this.blocking && a.isUser && a.airIntent === 'attack' && a.serving === null && a.lastAction?.kind !== 'toss';
    if (!this.mine && !other && (goes || own)) this.begin(now);
    if (!this.style) return;
    if (this.mine) this.over(cue, other, now);
    // (a run-up starts at its first pose, eased in: it does not run up to it from nothing. Yours comes out of your run)
    const first = this.fresh && (!this.own || this.aloft);
    this.moments(cue, now, dt);
    const e = F.ease;
    this.w = clamp01(this.w + dt / (this.mine ? (this.aloft ? e.cut : this.own ? e.yours : e.in) : -this.leaving));
    this.eased = clamp01(this.eased + dt / e.in);
    if (!this.mine && this.w <= 0) {
      this.reset();
      this.now = now;
      return;
    }
    this.facing(dt, now);
    this.posed(first ? Infinity : dt, now);
    this.heading(first ? Infinity : dt);
    this.loosen(dt, now, speed);
    this.forecast(now);
    this.step(now, dt, speed);
  }

  override get trunkW(): number {
    return Math.min(this.w, this.eased);
  }

  /**
   * A jump of yours that is a block's: your hands are asked for in it, or it is loaded at the net under a ball that is
   * theirs (as `AthleteView.stepToBlock` has it). It stays one until they are down, whatever the ball does, unless you wind up to hit.
   */
  private blocks(now: number): boolean {
    const a = this.a;
    const act = a.action;
    if (act?.kind === 'windup' || act?.kind === 'swing') return false;
    if (this.blocking || act?.kind === 'block') return true;
    const last = a.lastAction;
    const since = a.state === 'load' ? now - a.loadT : a.takeoffT - PLAYER.loadMax;
    if (last?.kind === 'block' && Math.max(last.releaseT, last.contactT) >= since) return true;
    return Math.abs(a.pos.z) < BLOCK.netMax && a.lookAt.z * a.side < 0;
  }

  private begin(now: number): void {
    const a = this.a;
    const { vary } = HIT_FORM;
    this.reset();
    this.room = 1;
    this.now = now;
    this.mine = true;
    this.leaving = HIT_FORM.ease.out;
    this.cue = a.hitting;
    const ms = Math.round(now * 1000);
    MANNER.forEach((k, i) => (this.m[k] = vary.habit * spread2(a.id, 3, 10 + i) + (1 - vary.habit) * spread2(a.id, ms, 40 + i)));
    this.own = !this.cue;
    this.aloft = this.own && a.state === 'air';
    // (from nothing, not from how the last one ended)
    if (this.own) this.pose.fill(0);
    if (this.own) HIT_FORM.yours.arm.forEach((x, c) => (this.pose[HIT + c] = this.pose[OFF + c] = x));
    this.style = this.technique;
    this.compose();
  }

  private over(cue: HitCue | null, other: boolean, now: number): void {
    const a = this.a;
    const F = HIT_FORM;
    const end = (s: number) => {
      this.mine = false;
      this.leaving = s;
    };
    if (a.state === 'dive' || a.state === 'hurdle') end(0.01);
    else if (other) end(F.ease.cut);
    else if (this.landAt < Infinity) {
      if (a.state === 'load' || a.state === 'air') end(F.ease.cut);
      else if (now > this.landAt + 0.35 || (now > this.landAt + F.walk.wait && a.speed > F.walk.fast[1])) end(F.ease.done);
    } else if (this.plantAt < Infinity) {
      // (stayed down: up out of the plant, and on; at once if they are sent somewhere)
      const sent = Math.hypot(a.cmd.moveX, a.cmd.moveZ) > 0;
      if (a.state === 'ground' && !(this.stay > 0 && !sent && now < this.plantAt + F.stay.until)) end(F.ease.done);
    } else if (!cue && a.state === 'ground') end(F.ease.out);
  }

  /** when the hit's moments are, as far as anyone knows */
  private moments(cue: HitCue | null, now: number, dt: number): void {
    const a = this.a;
    const F = HIT_FORM;
    const T = this.T;
    const p = cue?.plan ?? null;
    const to = (m: HitMoment, t: number, rate: number) => (T[m] = this.fresh ? t : T[m] + (t - T[m]) * damp(rate, dt));
    if (p && this.plantAt === Infinity) to('go', p.tStart, 30);
    else if (this.fresh) T.go = now - 1;
    if (a.state === 'load' && this.plantAt === Infinity) this.plantAt = now - a.loadT;
    // (a jump to block that turned into a hit: it is up already)
    if (a.state === 'air' && this.plantAt === Infinity) this.plantAt = a.takeoffT - PLAYER.loadMax;
    if (a.state === 'land' && this.plantAt < Infinity && this.landAt === Infinity) this.landAt = now;
    const act = a.action;
    const up = riseTime(a.state === 'air' ? a.jumpH : a.computeJumpHeight());
    if (act?.kind === 'swing' && act !== this.swing && this.plantAt < Infinity) {
      this.swing = act;
      this.slip = this.fresh ? 0 : T.hit - act.contactT;
      this.room = smoothstep(F.room[0], F.room[1], Math.abs(act.contactPoint.z));
      this.compose();
      this.form = act.joust ?? act.shot;
      if (act.tip) this.leave(now);
    }
    // (a tip tapped again into a roll, a push that turns into a sweep)
    if (this.swing && (this.swing.joust ?? this.swing.shot) !== this.form) {
      this.form = this.swing.joust ?? this.swing.shot;
      this.leave(now);
      this.compose();
    }
    if (this.plantAt < Infinity) to('plant', this.plantAt, 40);
    else to('plant', p ? p.tPress : now + 0.3, 14);
    const aloft = a.state === 'air' || this.landAt < Infinity;
    if (aloft) to('off', a.takeoffT, 40);
    else {
      to('off', T.plant + (p?.hold ?? PLAYER.loadMax), 14);
      T.off = Math.max(T.off, T.plant + TICK, now + TICK);
    }
    if (this.swing) {
      const s = this.swing;
      if (!s.resolved) this.meets = this.reaches(s, now);
      const contact = this.contactOf(s);
      // (an arm that is early or late makes it up while it is laid back: the strike itself goes at its own speed)
      const whip = contact - F.whip;
      T.hit = contact + this.slip * clamp01((whip - now) / Math.max(TICK, whip - s.t0));
    } else {
      to('hit', cue?.meets ?? (p ? p.tc : T.off + up), 14);
      // (a hitter set waits for the ball, the arm laid back; for one not set the top of the jump goes by: letGo)
      // (nor does it wait once they are down again: the hit is over, and does not come back)
      if (this.landAt === Infinity && !(cue && cue.meets === null && a.state === 'air')) T.hit = Math.max(T.hit, now + LEAD);
    }
    if (this.landAt < Infinity) to('down', this.landAt, 40);
    else if (a.state === 'air') to('down', now + this.fallTime(), 20);
    else to('down', T.hit + F.guess.fall, 14);
    this.fresh = false;
  }

  /** when the hand is on the ball: a joust holds it, from here on */
  private contactOf(s: Action): number {
    return s.joust && s.heldT !== undefined && s.heldT > 0 ? s.heldT : s.contactT;
  }

  /** how much of a ball in reach the one it swings at will be (0..1), from where the body will be then: all of it if the play can hit it (`HIT_FORM.onBall.beyond`) */
  private reaches(s: Action, now: number): number {
    const a = this.a;
    const left = Math.max(0, s.contactT - now);
    _at.copy(a.rpos).addScaledVector(a.vel, left);
    if (a.state === 'air') _at.y -= 0.5 * BALL.gravity * left * left;
    const most = CONTACT.spikeReachStretch + ASSIST.reachBonus;
    return 1 - smoothstep(most, most + HIT_FORM.onBall.beyond, a.idealContact(_top, _at).distanceTo(s.contactPoint));
  }

  /** until the feet are down (s), in the air */
  private fallTime(): number {
    const a = this.a;
    const vy = a.vel.y;
    return (vy + Math.sqrt(Math.max(0, vy * vy + 2 * BALL.gravity * Math.max(0, a.rpos.y)))) / BALL.gravity;
  }

  // ------------------------------------------------------------ the pose

  /** an arm's keys up to the jump: quiet on the run, then thrown back at once */
  private thrown(ks: readonly HitKey[]): HitKey[] {
    const { quiet: Q, yours: Y } = HIT_FORM;
    const plant = ks.filter(([w]) => w === 'plant');
    const least = Math.min(...plant.map(([, , v]) => v[0]));
    // (yours goes back once you have pressed, from the arm of the run, and has the rest of the plant to come up)
    if (this.own) {
      const back = plant.find(([, , v]) => v[0] === least)![2].map((x, c) => (c === 0 ? x * Y.share : x));
      return [
        ['plant', Y.from, Y.arm],
        ['plant', Y.back, back],
        ...ks.filter(([w, t]) => w !== 'go' && w !== 'plant' && !(w === 'off' && t < 0)),
      ];
    }
    const back = plant.find(([, , v]) => v[0] <= Math.max(least, Q.behind))![1];
    const run = ks.filter(([w, t]) => w === 'go' || (w === 'plant' && t < back - Q.back));
    const calm = run.map(([w, t, v]): HitKey => [w, t, v.map((x, c) => lerp(x, Q.arm[c], Q.share))]);
    // (it waits there until it goes)
    const wait = Math.min(back - Q.back, ks[run.length][1] - Q.out);
    const [w, t, v] = calm[calm.length - 1];
    if (w === 'go' || t < wait) calm.push(['plant', wait, v]);
    return [...calm, ...ks.slice(run.length)];
  }

  /** this hitter's own keys: their technique's, each a little off it */
  private compose(): void {
    const F = HIT_FORM;
    const S = this.style!;
    const { m } = this;
    const V = F.vary;
    const [turn, arch, sink, kick] = [1 + V.turn * m.turn, 1 + V.arch * m.arch, 1 + V.sink * m.sink, 1 + V.kick * m.kick];
    const early = V.early * m.early;
    const tight = 1 - this.room;
    let after = 0;
    const D = F.draw;
    const arm = this.thrown(S.hit).map(([w, t, v]): HitKey => {
      // (drawn in the air)
      if (w === 'hit' && t < 0)
        return [
          w,
          Math.min(t, Math.max(t - D.sooner, D.first)) - early,
          [v[0] + V.lift * m.lift, v[1], v[2], v[3] + V.bend * m.bend, v[4]],
        ];
      if (w !== 'hit') return [w, t, v];
      const s = F.short[after];
      const down = F.lower[after++] ?? 0;
      return [w, t, v.map((x, c) => lerp(c === 0 ? x - down : x, s?.[c] ?? x, tight))];
    });
    const tip = !!this.swing?.tip;
    const soft = tip ? this.softKeys(this.swing!) : null;
    const drawn = arm.filter(([w, t]) => w === 'hit' && t < 0).pop();
    if (drawn && !tip) {
      const v = drawn[2];
      arm.splice(arm.indexOf(drawn) + 1, 0, ['hit', D.until, [v[0], v[1] - D.more, v[2], v[3] + D.more, v[4]]]);
    }
    const onBall = F.strike.find(([, t]) => t === 0)![2];
    const strike = F.strike.map(([, t, v]): HitKey => {
      // (close to the net it is on its way to the short finish by then, not there: it would stand still)
      const u = t > 0 ? v.map((x, c) => lerp(x, (onBall[c] + F.short[0][c]) / 2, tight)) : v;
      return ['hit', t, S.longArm && t <= 0 ? [u[0], u[1], u[2], Math.min(u[3], SERVE_FORM.straight), u[4]] : u];
    });
    const at = arm.findIndex(([w, t]) => (w === 'hit' && t > 0) || w === 'down');
    const fold = F.snap * lerp(F.roomFold, 1, this.room);
    /** a soft hit: the technique's own keys as far as they are a spike's, then its own, then the technique's landing */
    const into = (ks: readonly HitKey[], own: readonly HitKey[]): HitKey[] => {
      const end = ks.findIndex(([w]) => w === 'down');
      return [...ks.filter(([w, t], i) => i < end && !(w === 'hit' && t > F.soft.from)), ...own, ...ks.slice(end)];
    };
    this.keys = Object.freeze([
      {
        at: TRUNK,
        ks: (soft ? into(S.trunk, soft.trunk) : S.trunk).map(([w, t, v]): HitKey => [
          w,
          t,
          [
            v[0] * turn,
            v[1] * turn,
            v[2] > 0
              ? v[2] * arch * (!soft && w === 'hit' && t > F.bow.from ? F.bow.deeper : 1)
              : !soft && w === 'hit' && t > 0
                ? v[2] * fold
                : v[2],
            v[3],
            v[4] > 0 ? v[4] * sink : v[4],
          ],
        ]),
      },
      { at: HIT, ks: soft ? into(arm, soft.hit) : [...arm.slice(0, at), ...strike, ...arm.slice(at)] },
      {
        at: OFF,
        ks: soft
          ? into(this.thrown(S.off), soft.off)
          : this.thrown(S.off).map(([w, t, v]): HitKey => [w, w === 'hit' && t < 0 ? t * F.hold : t, v]),
      },
      {
        at: LEGS,
        ks: (soft ? into(S.legs, soft.legs) : S.legs).map(([w, t, v]): HitKey => [w, t, v.map((x, c) => (c % 3 === 2 ? x * kick : x))]),
      },
    ]);
  }

  /** the keys of a tip, a roll shot or a push at the net, as this hitter does it (`HIT_FORM.soft`) */
  private softKeys(s: Action): Record<'trunk' | 'hit' | 'off' | 'legs', readonly HitKey[]> {
    const F = HIT_FORM.soft;
    const { m } = this;
    if (s.joust) {
      const P = F.push;
      if (s.other) {
        // (pushed with the other hand: the arms change places, and the body turns the other way)
        const trunk = P.trunk.map(([w, t, v]): HitKey => [w, t, [-v[0], -v[1], v[2], -v[3], v[4]]]);
        return { ...P, trunk, hit: P.off, off: P.hit };
      }
      if (s.joust !== 'swipe') return { ...P, trunk: s.joust === 'two' ? P.square : P.trunk };
      // (the body goes round with the sweep, to the side it goes)
      const way = Math.sign(s.contactPoint.x) * this.a.side * this.a.hand;
      return { ...P, trunk: P.sweep.map(([w, t, v]): HitKey => [w, t, [v[0] * way, v[1] * way, v[2], v[3] * way, v[4]]]) };
    }
    if (s.other) return { ...F.other, legs: F.legs };
    const off = mixed(F.off, F.out, clamp01(0.5 + m.width));
    if (s.shot === 'roll') return { trunk: F.roll.trunk, hit: mixed(F.roll.hit, F.roll.fold, clamp01(0.5 + m.bend)), off, legs: F.legs };
    const up = clamp01(smoothstep(F.early[0], F.early[1], s.contactT - s.t0) + F.habit * m.early);
    const front = clamp01(1 - smoothstep(F.room[0], F.room[1], Math.abs(s.contactPoint.z)) + F.habit * Math.min(0, m.lift));
    const hit = mixed(mixed(F.tip.hit, F.tip.up, up), F.tip.front, front);
    return { trunk: F.tip.trunk, hit: front > 0.5 ? [...hit, F.away] : hit, off, legs: F.legs };
  }

  private leave(now: number): void {
    this.left.set(this.pose);
    this.leftAt = now;
  }

  private posed(dt: number, now: number): void {
    const F = HIT_FORM;
    const p = this.pose;
    Object.assign(this.falling, this.T);
    if (this.a.state !== 'ground') this.falling.hit = Math.min(this.T.hit, this.T.down - F.guess.lands);
    for (let c = 0; c < ROW; c++) this.was[c] = p[c];
    for (const k of this.keys) through(k.ks, k.at === TRUNK || k.at === LEGS ? this.falling : this.T, now, p, k.at);
    this.chain(now);
    const gone = now - this.leftAt;
    if (this.swing?.tip && gone < F.soft.over) {
      const u = smooth01(gone / clamp(this.contactOf(this.swing) - this.leftAt, F.soft.over * 0.5, F.soft.over));
      for (let c = 0; c < ROW; c++) p[c] = lerp(this.left[c], p[c], u);
    }
    if (this.swing) {
      const by = this.keys[this.swing.other ? 2 : 1];
      through(by.ks, this.T, this.T.hit, this.struck, by.at);
    }
    this.bySet(now);
    this.fromDeep(now);
    this.letGo(dt, now);
    if (this.w > 0)
      for (let c = 0; c < ROW; c++) {
        const most =
          (this.swing && c < LEGS
            ? F.most.swing
            : c < HIT - 1
              ? F.most.trunk
              : c < HIT
                ? F.most.rise
                : c < LEGS
                  ? F.most.arm
                  : F.most.leg) * dt;
        const by = p[c] - this.was[c];
        if (Math.abs(by) > most) p[c] = this.was[c] + Math.sign(by) * most;
      }
  }

  /** the body ahead of its arm for the hit, from the floor up (`HIT_FORM.chain`) */
  private chain(now: number): void {
    const C = HIT_FORM.chain;
    const t = now - this.falling.hit;
    // (yours waits loaded for as long as you do, and goes when you swing)
    const go = !this.own ? 1 : this.swing ? smooth01((now - this.swing.t0) / C.yours) : 0;
    const ahead = (this.swing?.tip ? HIT_FORM.soft.chain : 1) * go * smooth01((t + C.from) / C.over) * (1 - smooth01(t / C.off));
    if (ahead <= 0) return;
    C.trunk.forEach((s, c) => {
      through(this.keys[0].ks, this.falling, now + s * ahead, this.idle, TRUNK);
      this.pose[TRUNK + c] = this.idle[TRUNK + c];
    });
    through(this.keys[3].ks, this.falling, now + C.legs * ahead, this.pose, LEGS);
  }

  /** in the air for a ball set to someone else (or never swung at): the arm is let go, no swing */
  private letGo(dt: number, now: number): void {
    const a = this.a;
    const U = HIT_FORM.unset;
    if (this.landAt === Infinity) {
      const cue = this.cue;
      // (set to someone else; or nobody has set it by the time they would hit it; and once let go, it stays let go)
      const seen = cue
        ? cue.lost || (cue.meets === null && (this.unset > 0 || now > cue.plan.tc - U.over))
        : a.action?.kind !== 'windup' && now > this.T.off + U.yours;
      const on = a.state === 'air' && !this.swing && seen;
      this.unset = clamp01(this.unset + ((on ? 1 : -1) * dt) / U.over);
    }
    const S = HIT_FORM.stay;
    if (this.cue?.lost && this.plantAt < Infinity && a.state !== 'air' && this.landAt === Infinity)
      this.stay = Math.min(1, this.stay + dt / S.over);
    if (this.stay > 0) {
      through(S.trunk, this.T, now, this.idle, TRUNK);
      through(S.hit, this.T, now, this.idle, HIT);
      through(S.off, this.T, now, this.idle, OFF);
      for (let c = 0; c < LEGS; c++) this.pose[c] = lerp(this.pose[c], this.idle[c], smooth01(this.stay));
      return;
    }
    if (this.unset <= 0) return;
    const top = { ...this.falling, hit: Math.min(this.T.hit, this.T.off + riseTime(a.jumpH)) + U.habit * this.m.early };
    for (const [ks, at] of [
      [U.trunk, TRUNK],
      [U.hit, HIT],
      [U.off, OFF],
      [U.legs, LEGS],
    ] as const)
      through(ks, top, now, this.idle, at);
    const k = smooth01(this.unset);
    for (let c = 0; c < ROW; c++) this.pose[c] = lerp(this.pose[c], this.idle[c], k);
  }

  /** from behind the 3 m line the jump is a broad one, and the body goes with it */
  private fromDeep(now: number): void {
    const a = this.a;
    const D = HIT_FORM.deep;
    if (this.landAt === Infinity && a.state !== 'air') {
      const into = a.state === 'load' ? a.loadApproach : a.stats.approachSpeed * 0.85;
      this.deep = a.pos.z * a.side > COURT.attackLine ? smoothstep(D.speed[0], D.speed[1], into * a.plantCarry) : 0;
    }
    if (this.deep <= 0) return;
    const p = this.pose;
    through(D.trunk, this.falling, now, this.idle, TRUNK);
    through(D.legs, this.falling, now, this.idle, LEGS);
    for (let c = 0; c < ROW; c++) if (c < HIT || c >= LEGS) p[c] += this.deep * this.idle[c];
    for (const c of [LEGS + 2, LEGS + 5]) p[c] = Math.max(0, p[c]);
  }

  /** a middle's quick in the air, by where its setter is: the arch, the legs and the other arm (`HIT_FORM.quick`) */
  private bySet(now: number): void {
    if (hitRole(this.a.role) !== 'MB') return;
    const Q = HIT_FORM.quick;
    const p = this.pose;
    const T = this.T;
    const k = smooth01((now - T.off) / Math.max(TICK, (T.hit - T.off) * 0.5)) * (1 - smooth01((now - T.hit - 0.1) / 0.3));
    if (k <= 0) return;
    const aside = this.aside ?? Q.aside[1];
    const by = (v: readonly number[]) => through1(Q.aside, v, aside);
    if (p[2] > 0) p[2] *= lerp(1, by(Q.arch), k);
    p[OFF + 1] = lerp(p[OFF + 1], Q.side, by(Q.out) * k);
    for (const c of [LEGS + 1, LEGS + 4]) p[c] += by(Q.apart) * k;
  }

  /**
   * Open to the setter, wherever that is (a middle: a pin hitter's technique has its setter in it). Off the net, as the
   * technique's own turn is: on a run round the setter the body the play has is turned to them too, and that is not added.
   */
  private facing(dt: number, now: number): void {
    const a = this.a;
    const Q = HIT_FORM.quick;
    if (hitRole(a.role) !== 'MB') return;
    if (this.cue) this.round = this.cue.plan.open > 0;
    // (nobody says where yours comes from: the ball is about there as you plant, and until it is on its way)
    const from = this.cue ? this.cue.from : now < this.T.off + TICK ? a.ballPos : null;
    if (from) {
      const x = this.cue ? this.cue.plan.contact.x : a.rpos.x;
      const to = clamp((from.x - x) * a.side * a.hand, Q.aside[0], Q.aside[Q.aside.length - 1]);
      this.aside = this.aside === null ? to : lerp(this.aside, to, damp(12, dt));
    }
    const aside = (this.aside ??= Q.aside[1]);
    const by = (v: readonly number[]) => through1(Q.aside, v, aside);
    const T = this.T;
    const air = lerp(by(Q.floor), by(Q.air), smooth01((now - T.off) / Math.max(TICK, (T.hit - T.off) * 0.5)));
    // (not set, they do not turn into a hit that is not coming: they stay open to the setter to the top of the jump)
    const into = smooth01((now - T.hit + 0.16) / 0.16) * (1 - smooth01(this.unset));
    this.turned = lerp(air, by(Q.hit), into) * (1 - smooth01((now - T.hit - 0.1) / 0.3));
  }

  /** how far the hips turn past the technique's own to go along the run (off the way the body faces), until they come round for the plant */
  private heading(dt: number): void {
    const a = this.a;
    const v = a.speed;
    let to = 0;
    if (a.state === 'ground' && this.landAt === Infinity) {
      const cue = this.cue;
      const d = cue && this.now < cue.plan.tPress ? runDir(cue.plan, a.pos, _d) : _d.set(a.vel.x, 0, a.vel.z);
      if (cue || v > 0.5) {
        const off = clamp(wrapAngle(Math.atan2(-d.x, -d.z) - this.faces), -1.2, 1.2) - (this.pose[0] - this.turned) * RAD * a.hand;
        to = Math.sign(off) * Math.max(0, Math.abs(off) - HIT_FORM.along * RAD);
      }
      to *= 1 - smooth01((this.now - this.T.plant + 0.36) / 0.28);
    }
    this.way = lerp(this.way, to, damp(16, dt));
  }

  /** the way the turns of the hit are off (rad): the body's, or on a run round the setter the net's */
  private get faces(): number {
    const a = this.a;
    return this.round ? (a.side === 1 ? 0 : Math.PI) : a.ryaw;
  }

  private loosen(dt: number, now: number, speed: number): void {
    const L = HIT_FORM.loose;
    // on the run, and again once landed
    const run = this.landAt < Infinity ? smooth01((now - this.landAt - L.from) / L.over) : 1 - smooth01((now - this.T.plant + 0.48) / 0.16);
    const on = this.landAt < Infinity || now > this.T.go - 0.1 ? run : 0;
    for (const i of [0, 1] as const) this.sway[i] = on * clamp(L.swing * (i === 0 ? -1 : 1) * this.stride, -L.most, L.most) * RAD;
    this.swayBend = 0;
    const still = this.a.state === 'air' ? 0 : 1 - smoothstep(1.4, 3.4, speed);
    const back = HIT_FORM.hinge * Math.sin(Math.max(0, -this.pose[2]) * RAD) * still;
    this.hinge = lerp(this.hinge, back, damp(L.rate, dt));
  }

  get trunk(): { hips: number; twist: number; arch: number; side: number; drop: number; ahead: number } {
    const p = this.pose;
    const hs = this.a.hand;
    // (the shoulders go only part of the way with hips turned along the run: the eyes are on the ball)
    return {
      hips: (p[0] - this.turned) * RAD * hs + this.way + (this.round ? wrapAngle(this.faces - this.root) : 0),
      twist: p[1] * RAD * hs - 0.35 * this.way,
      arch: p[2] * RAD,
      side: p[3] * RAD * hs,
      drop: p[4] * this.H - this.stretch,
      ahead: -this.hinge * this.H,
    };
  }

  protected get leaves(): number {
    return this.stay > 0 ? Infinity : this.T.off;
  }
  protected get lands(): number {
    return this.T.down;
  }

  private get stretch(): number {
    const s = this.swing;
    // (a joust's hands are put on the ball by the view, and it is held: nothing to rise into)
    if (!s || s.joust) return 0;
    const most = HIT_FORM.stretch * this.H;
    const over = clamp(s.contactPoint.y - this.a.idealContact(_top, this.a.rpos).y, 0, most);
    return over * (this.now <= s.contactT ? this.onBall : 1 - smooth01((this.now - s.contactT) / 0.14));
  }

  free(): number {
    return 0;
  }

  /** how far the hitting hand is onto the ball (0..1) */
  get onBall(): number {
    const s = this.swing;
    // (a joust's hands are put on it by the view)
    if (!s || s.joust) return 0;
    const B = HIT_FORM.onBall;
    if (this.now <= s.contactT)
      return this.meets * smooth01(((this.now - s.t0) / Math.max(TICK, s.contactT - s.t0) - B.from) / (1 - B.from));
    return this.meets * (1 - smooth01((this.now - s.contactT) / B.off));
  }
  /** the ball is gone, the arm on its way down */
  get through(): boolean {
    return this.mine && !!this.swing && this.now > this.swing.contactT + HIT_FORM.onBall.whips;
  }
  /** ...and it was a soft one: the hand is let down, it does not whip */
  get lets(): boolean {
    return this.through && this.swing!.tip;
  }
  get swinging(): Action | null {
    return this.swing?.joust ? null : this.swing;
  }
  get wide(): number {
    const O = HIT_FORM.openHand;
    const t = this.now - this.T.hit;
    return smooth01((t + O.from) / O.over) * (1 - smooth01((t - O.after) / O.ease));
  }
  get overTop(): number {
    return this.swing?.tip ? -CHARACTER.softHand.under : HIT_FORM.over;
  }

  // ------------------------------------------------------------ the feet

  /** where the body goes from here: along the plan, braking through the plant, then off the floor */
  private forecast(now: number): void {
    const a = this.a;
    const T = this.T;
    const st = a.stats;
    const p = this.cue?.plan ?? null;
    let [x, z, vx, vz] = [a.rpos.x, a.rpos.z, a.vel.x, a.vel.z];
    let into = a.state === 'load' ? a.loadApproach : 0;
    const n = this.landAt === Infinity ? Math.min(150, Math.ceil((Math.max(T.off, now) - now) / TICK) + 8) : 24;
    this.path.length = 0;
    const pos = { x, z };
    for (let i = 0; i <= n; i++) {
      this.path.push({ x, z });
      const t = now + i * TICK;
      const v = Math.hypot(vx, vz);
      if (a.state === 'air' || this.landAt < Infinity || t >= T.off) {
        // off the floor, or down again: it goes on as it goes
      } else if (a.state === 'load' || t >= T.plant) {
        into = into || v;
        const brake = a.plantEven ? (into * (1 - a.plantCarry)) / PLAYER.loadMax : PLAYER.plantBrake;
        const k = v > 1e-4 ? Math.max(Math.min(v, into * a.plantCarry), v - brake * TICK) / v : 0;
        vx *= k;
        vz *= k;
      } else {
        let [mx, mz, top] = [a.cmd.moveX, a.cmd.moveZ, a.cmd.sprint ? st.approachSpeed : st.shuffleSpeed];
        // (staying down, they stop)
        if (this.stay > 0) mx = mz = 0;
        else if (p) {
          pos.x = x;
          pos.z = z;
          const d = runDir(p, pos, _d);
          [mx, mz, top] = [d.x, d.z, t >= p.tStart ? st.approachSpeed * runPace(p, t) : 0];
        }
        const [dx, dz] = [mx * top - vx, mz * top - vz];
        const most = (Math.hypot(mx, mz) * top > v ? st.accel : PLAYER.decel) * TICK;
        const k = Math.min(1, most / (Math.hypot(dx, dz) || 1));
        vx += dx * k;
        vz += dz * k;
      }
      x += vx * TICK;
      z += vz * TICK;
    }
  }

  protected landOf(j: number): number {
    const S = this.style!;
    const long = this.T.plant + HIT_FORM.steps.long;
    if (j === 1) return long;
    if (j === 0) return long + S.feet.close;
    return long - S.feet.last - this.every * (j - 2);
  }

  /** the steps before the last two: as many as this hitter takes, fewer when there is no time or no way to go for them */
  private paces(now: number): void {
    const S = this.style!;
    const C = HIT_FORM.steps;
    const lead = this.landOf(1) - S.feet.last - now;
    const end = this.bodyAt(this.T.plant);
    const far = Math.hypot(end.x - this.a.rpos.x, end.z - this.a.rpos.z) / this.H;
    // (0: the third-last is the first)
    let n = S.feet.steps - 3;
    if (n > 0 && (lead < 0.34 || far < 0.6)) n = 0;
    // (time to spare: another, shorter one, so nobody hangs on one leg)
    else if (n >= 0 && lead > (n + 1) * 0.42 + 0.12) n = Math.round((lead - 0.2) / 0.36);
    if (n === 0 && lead < 0.06) n = -1;
    this.before = 1 + n;
    this.every = n > 0 ? clamp((lead - 0.2) / n, 0.22, 0.45) : C.every;
  }

  /** already on the move, or with a foot left behind: as many steps as leave them the least time with both feet off the floor, begun with the foot that leaves it so */
  private goesOn(now: number): void {
    const own = this.hangs(now, 1 + this.before, this.every);
    if (this.a.speed < HIT_FORM.steps.moves && own < HIT_FORM.steps.hangs) return;
    let best = Infinity;
    for (let k = 1; k <= HIT_FORM.steps.most; k++) {
      const every = k > 2 ? (this.landOf(2) - now) / (k - 1) : this.every;
      const cost = this.hangs(now, k, every);
      if (cost >= best) continue;
      best = cost;
      this.before = k - 1;
      if (k > 2) this.every = every;
    }
  }

  /** the longest (s) a run-up of `k` steps from here has both feet off the floor: each is down as long as its leg reaches back to it. A step that is too quick, or too long, counts as much */
  private hangs(now: number, k: number, every: number): number {
    const C = HIT_FORM.steps;
    const all = this.G.most * RAD;
    /** when a foot of side `i`, down since `t`, has to leave the floor */
    const leaves = (i: number, f: P2 & { y: number; yaw: number }, t: number) => {
      const h = this.hip(i);
      const [x, z] = [h.x - this.a.rpos.x, h.z - this.a.rpos.z];
      for (; t < this.T.off; t += TICK) {
        const b = this.bodyAt(t);
        if (this.pitchFor(f, { x: b.x + x, y: h.y, z: b.z + z }) >= all) break;
      }
      return t;
    };
    const stands = 1 - this.footOf(k);
    let [was, down, most] = [now, leaves(stands, this.feet[stands], now), 0];
    for (let j = k; j > 0; j--) {
      const land = j > 2 ? this.landOf(2) - every * (j - 2) : this.landOf(j);
      most = Math.max(most, land - down, C.quick - (land - was), land - was - C.slow);
      [was, down] = [land, leaves(this.footOf(j), { ...this.bodyAt(land + C.over), y: 0, yaw: this.a.ryaw }, land)];
    }
    return most;
  }

  private swingOf(j: number): number {
    const [, stride, long, walk] = HIT_FORM.foot.swing;
    return j === 1 ? long : j > 1 ? lerp(stride, walk, this.walking) : stride;
  }

  private get walking(): number {
    const [walk, run] = HIT_FORM.foot.walks;
    return 1 - smoothstep(walk, run, this.a.speed);
  }

  private liftOf(j: number, first: number): number {
    const up = this.landOf(j) - this.swingOf(j);
    return j >= first ? up : Math.max(up, this.landOf(j + 1) - 0.05);
  }

  private footOf(j: number): 0 | 1 {
    const hit = this.a.hand === 1 ? 1 : 0;
    return (j % 2 === 1 ? hit : 1 - hit) as 0 | 1;
  }

  private step(now: number, dt: number, speed: number): void {
    const F = HIT_FORM;
    const a = this.a;
    const st = a.state;
    if (st === 'air' || st === 'dive' || st === 'hurdle') {
      this.feetOn = this.running = false;
      this.next = -1;
      return;
    }
    const landed = this.landAt < Infinity;
    if (landed && !this.landed) {
      this.landed = true;
      this.feetOn = true;
      const { second } = this.style!.feet;
      if (speed > F.walk.through) this.next = -2;
      // (down on the other foot: this one comes through beside it)
      else if (second > 0 && this.mine) this.lift(this.footOf(1), now, now + second, -1, F.walk.second);
    }
    if (landed && now > this.landAt + F.walk.wait) {
      const [walk, run] = F.walk.fast;
      if (speed > run || (speed > walk && this.feet.some((f, i) => f.down && this.gone(i)))) this.handed = true;
    }
    if (!this.mine || this.handed) {
      this.feetOn = this.feetOn && !this.handed && this.feet.some((f) => !f.down);
      if (!this.feetOn) return;
    }
    if (this.mine && !landed) this.run(now);
    if (!this.feetOn) return;
    if (landed && this.mine) this.walkOn(now);
    else if (this.stay > 0) this.drawIn(now);
    for (let i = 0; i < 2; i++) this.move(i, now, dt);
  }

  private run(now: number): void {
    const a = this.a;
    const F = HIT_FORM;
    const load = a.state === 'load';
    if (!this.running) {
      if (!load && now < this.T.go) {
        this.feetOn = a.speed < 0.6;
        if (this.feetOn) this.uncross(now);
        return;
      }
      this.paces(now);
      if (!load) this.goesOn(now);
      this.next = load ? 1 : 1 + this.before;
      this.running = this.feetOn = true;
    }
    if (load) this.next = Math.min(this.next, 1);
    if (this.next < 0) return;
    const i = this.footOf(this.next);
    const f = this.feet[i];
    if (!f.down) return;
    if (now >= this.liftOf(this.next, 1 + this.before) || this.gone(i)) {
      const j = this.next--;
      const L = F.foot.lift;
      this.lift(
        i,
        now,
        Math.max(this.landOf(j), now + F.foot.swing[0]),
        j,
        j === 0 ? L.close : j === 1 ? L.long : lerp(L.stride, L.walk, this.walking),
      );
      f.strike = -(j === 1 ? F.foot.heel.long : j === 0 ? 0 : F.foot.heel.stride) * RAD;
    }
  }

  /** come to a stop with the legs crossed (a crossover on the way to where the run starts): the foot further from its own side steps back to it, before the run */
  private uncross(now: number): void {
    const a = this.a;
    const U = HIT_FORM.uncross;
    const [, r] = this.frame();
    const [L, R] = this.feet;
    if (!L.down || !R.down || (R.x - L.x) * r.x + (R.z - L.z) * r.z > U.apart * this.H) return;
    const far = this.feet.map((f) => Math.hypot(a.rpos.x - f.x, a.rpos.z - f.z));
    this.lift(far[0] > far[1] ? 0 : 1, now, now + U.time, -1, HIT_FORM.foot.lift.close);
  }

  /** stopped on the plant, not set: the foot left behind is drawn in under them as they stand up */
  private drawIn(now: number): void {
    const a = this.a;
    const Y = HIT_FORM.stay;
    if (a.state !== 'ground' || this.next === -3 || a.speed > Y.slow || this.feet.some((f) => !f.down)) return;
    this.next = -3;
    const far = this.feet.map((f) => Math.hypot(a.rpos.x - f.x, a.rpos.z - f.z));
    this.lift(far[0] > far[1] ? 0 : 1, now, now + Y.draw, -1, HIT_FORM.foot.lift.close);
  }

  /** down and going on: the foot left behind steps on past the other */
  private walkOn(now: number): void {
    const a = this.a;
    const W = HIT_FORM.walk;
    const through = this.next === -2;
    if (!through && now < this.landAt + W.wait) return;
    if (this.feet.some((f) => !f.down)) return;
    this.next = -1;
    const [f] = this.frame();
    const v = Math.hypot(a.vel.x, a.vel.z);
    const way = v > 0.3 ? { x: a.vel.x / v, z: a.vel.z / v } : f;
    const back = this.feet.map((o) => (a.rpos.x - o.x) * way.x + (a.rpos.z - o.z) * way.z);
    const i = back[0] > back[1] ? 0 : 1;
    if (!through && back[i] < W.behind * this.H) return;
    const L = HIT_FORM.foot.lift;
    const time = through ? W.first : lerp(W.step[0], W.step[1], this.walking);
    const most = (HIT_FORM.foot.reach * this.H - back[1 - i]) / Math.max(v, 0.8);
    this.lift(i, now, now + clamp(most, W.first, time), -1, lerp(L.stride, L.walk, this.walking));
    this.feet[i].strike = -HIT_FORM.foot.heel.walk * RAD;
  }

  protected place(i: number): P2 & { yaw: number } {
    const F = HIT_FORM;
    const G = F.foot;
    const { m } = this;
    const V = F.vary;
    const o = this.feet[i];
    const a = this.a;
    const H = this.H;
    const s = i === 0 ? -1 : 1;
    const hs = a.hand;
    let [f, r] = this.frame();
    let at: P2;
    let ahead: number;
    let out: number;
    let yaw: number;
    if (o.j < 0) {
      at = this.bodyAt(o.land);
      ahead = Math.hypot(a.vel.x, a.vel.z) > 0.3 ? F.walk.ahead : 0.03;
      out = 0.07;
      yaw = a.ryaw - s * 6 * RAD;
    } else {
      // along the run: the way the body goes about when the foot is down
      const [p0, p1] = [this.bodyAt(o.land - 0.06), this.bodyAt(o.land + 0.06)];
      const [dx, dz] = [p1.x - p0.x, p1.z - p0.z];
      const l = Math.hypot(dx, dz);
      const go = l > 0.02 ? { x: dx / l, z: dz / l } : f;
      const runs = Math.atan2(-go.x, -go.z);
      if (o.j > 1) {
        const up = this.landOf(o.j - 2) - this.swingOf(o.j - 2);
        const [p, q] = [this.bodyAt(o.land), this.bodyAt(Math.max(o.land, up))];
        at = { x: lerp(p.x, q.x, G.over), z: lerp(p.z, q.z, G.over) };
        [f, r] = [go, { x: -go.z, z: go.x }];
        ahead = V.stride * m.stride;
        out = G.track;
        yaw = runs - s * 5 * RAD;
      } else {
        // the last two, one each side of where the body leaves the floor, square to the hips it takes off from
        const P = G.plant;
        const S = this.style!.feet;
        const long = o.j === 1;
        at = this.bodyAt(this.T.off);
        const face = this.faces - hs * (S.open + this.turned) * 0.5 * RAD;
        f = { x: -Math.sin(face), z: -Math.cos(face) };
        r = { x: Math.cos(face), z: -Math.sin(face) };
        ahead =
          P.ahead +
          ((long ? -1 : 1) * S.lead) / 4 +
          P.stop * S.stop -
          P.glide * (1 - S.stop) +
          V.stride * m.stride +
          this.deep * F.deep.ahead;
        out = S.apart / 4 + V.width * m.width;
        yaw = this.faces - hs * ((long ? S.toes[0] : S.toes[1]) + this.turned + V.toes * m.toes) * RAD;
      }
    }
    let x = at.x + f.x * ahead * H + r.x * out * H * s;
    let z = at.z + f.z * ahead * H + r.z * out * H * s;
    const b = this.bodyAt(o.land);
    const [, rr] = this.frame();
    const [hx, hz] = [b.x + rr.x * this.d.hipJointX * s, b.z + rr.z * this.d.hipJointX * s];
    const far = Math.hypot(x - hx, z - hz) / ((o.j === 1 ? HIT_FORM.foot.reachLong : G.reach) * H);
    if (far > 1) [x, z] = [hx + (x - hx) / far, hz + (z - hz) / far];
    // (down at the net: its toes stay on its own side of the line)
    if (o.j < 0) {
      const toes = (this.d.footLen - this.d.heel) * Math.abs(Math.cos(yaw)) + CHARACTER.netClear.toes;
      if (z * a.side < toes) z = a.side * toes;
    }
    return { x, z, yaw };
  }
}
