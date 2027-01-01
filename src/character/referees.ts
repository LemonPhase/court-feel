import * as THREE from 'three';
import { COURT, REFEREE } from '../config';
import { clamp, lerp, rightFromYaw, wrapAngle, yawFromDir } from '../core/mathx';
import type { GameEvents } from '../game/gameEvents';
import { RefereeBody, type ArmWish, type Bearing } from './refereeBody';
import { callSequence, onRail, signalArms, type ArmPose, type Show } from './refereeSignals';
import type { Spot } from './refereeWalk';
import { BONE_ORDER, type BodyLook } from './rig';

/**
 * The two referees at the net. They only watch: the simulation says when they whistle and for what
 * (`GameEvents.serveWhistle`, `call`), and nothing they do is read back by the play (docs/adr/0008).
 * How they stand, walk and signal is their own (`RefereeBody`).
 */

type Side = 1 | -1;
type Called = GameEvents['call'];

/** what the referees can see, this frame */
export interface RefereeWatch {
  /** the ball as drawn (null: none on the court) */
  ball: { x: number; y: number; z: number } | null;
  /** a rally is on (from the serve's hit to the whistle) */
  live: boolean;
  /** everyone on the floor, for the second referee to keep clear of */
  people: Iterable<{ x: number; z: number }>;
  /** the side along x the stand is on (`Simulation.refSide`) */
  ends: Side;
  netTop: number;
}

const _w = new THREE.Vector3();
const _side = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** the numbers a replay keeps of one body: its root (x, y, z, yaw), its hips, and every bone's turn */
const BODY_SIZE = 4 + 3 + BONE_ORDER.length * 4;

export class Referees {
  readonly group = new THREE.Group();
  readonly first: RefereeBody;
  readonly second: RefereeBody;
  /** the team that receives the next serve (or this one) */
  private receivers: Side = -1;
  /** the side of the net the second referee is on, or on the way to: the blockers' */
  private blockers: Side = -1;
  /** this rally's serve is over the net; how long the ball has been past it; how long nobody has been too near */
  private served = false;
  private over = 0;
  private clear = Infinity;
  /** s since the serve was whistled (Infinity: not for this one yet), and for whom */
  private serveT = Infinity;
  private serving: Side = 1;
  private call_: { call: Called; first: Show[]; second: Show[]; t: number; waited: number } | null = null;
  /** put where they stand, not walked there, on the next update (a new drill, a change of ends) */
  private put = true;
  private ends: Side = 1;
  /** where the first referee's hands rest on the rail (left, right) */
  private readonly rail = [new THREE.Vector3(), new THREE.Vector3()] as const;

  constructor(picture?: BodyLook) {
    this.first = new RefereeBody(REFEREE.height.first, 1, picture);
    this.second = new RefereeBody(REFEREE.height.second, 2, picture);
    this.group.add(this.first.root, this.second.root);
  }

  /** a drill with a rally begins; `serving` serves first */
  start(serving: Side): void {
    this.call_ = null;
    this.serveT = Infinity;
    this.receivers = this.blockers = -serving as Side;
    this.put = true;
  }

  /** the first referee authorises the serve (12.3): what was still being shown is over */
  serveWhistle(side: Side): void {
    this.call_ = null;
    this.serveT = 0;
    this.serving = side;
    this.receivers = -side as Side;
  }

  /** a rally is called */
  call(call: Called): void {
    this.call_ = { call, ...callSequence(call), t: 0, waited: 0 };
    this.serveT = Infinity;
    this.receivers = -call.winner as Side;
  }

  /** both bodies, for the graphics level and the floor's mirror */
  get views(): readonly RefereeBody[] {
    return [this.first, this.second];
  }

  update(dt: number, t: number, w: RefereeWatch): void {
    if (w.ends !== this.ends) this.put = true;
    this.ends = w.ends;
    this.serveT += dt;
    const { first, second } = this;
    const stand = this.stand(w);
    const spot = this.spot(dt, w);
    if (this.put) {
      first.place(stand);
      second.place(spot);
    }
    this.put = false;
    const c = this.call_;
    if (c) {
      // a fault of the second's own is shown from the side it was made on: they get there first, both wait for it
      const there = second.walk.standing && Math.abs(second.pos.z - spot.z) < 0.15;
      const waits = c.call.whistle === 'second' && c.t + dt >= REFEREE.time.react && !there && c.waited < REFEREE.time.walk;
      if (waits) c.waited += dt;
      else c.t += dt;
    }
    this.watch(t, w);
    const on = { first: this.showing('first'), second: this.showing('second') };
    const rest = w.live && !c ? this.rail : null;
    first.update(dt, t, stand, 0, this.bearing('first', on.first, w), this.arms(first, on.first, rest));
    second.update(
      dt,
      t,
      spot,
      w.live || c?.call.whistle === 'second' ? 1 : 0,
      this.bearing('second', on.second, w),
      this.arms(second, on.second),
    );
  }

  /** the first referee on the stand, facing along the net, the eyes `eyesOver` over it */
  private stand(w: RefereeWatch): Spot {
    const S = REFEREE.stand;
    const middle = COURT.postX + COURT.refStand.at;
    const deck = refereeDeck(w.netTop);
    this.first.yaw = yawFromDir(-w.ends, 0);
    this.first.floor = deck;
    // (the wrists a little over and behind the rail; facing along the net the left hand is on the `ends` side of z)
    for (const i of [0, 1] as const)
      this.rail[i].set((middle - S.out + 0.045) * w.ends, deck * (1 + S.rail / S.deck) + 0.055, (i === 0 ? 0.19 : -0.19) * w.ends);
    return { x: (middle + S.back) * w.ends, z: 0, yaw: this.first.yaw };
  }

  /** where the second referee should be now, and which way they face there */
  private spot(dt: number, w: RefereeWatch): Spot {
    const S = REFEREE.second;
    const a = this.second;
    a.yaw = yawFromDir(w.ends, 0);
    const c = this.call_;
    const home = (COURT.postX + S.off) * -w.ends;
    // whoever comes at the post is given room, one step of it, and has it until they have gone
    const near = (x: number, z: number) => Math.hypot(x - home, z - a.pos.z) < S.clear;
    let close = !!w.ball && w.ball.y < a.height && near(w.ball.x, w.ball.z);
    for (const p of w.people) close ||= near(p.x, p.z);
    this.clear = close ? 0 : this.clear + dt;
    const x = this.clear < S.again ? home - w.ends * S.yield : home;
    const at = (z: number, yaw = a.yaw): Spot => ({ x, z, yaw });
    // (their own fault, or one they show too: on the side it was made, until it has been shown)
    if (c?.second.length && c.t < c.second[c.second.length - 1].to) return at(S.watch * c.call.side);
    if (c || !w.live) {
      // the serve is hit: they will block first who have just served
      this.blockers = -this.receivers as Side;
      this.served = false;
      this.over = 0;
      return at(S.receive * this.receivers);
    }
    // once the ball is over, and what there was to see at the net has been seen, to the other side of it
    if (w.ball) {
      const past = Math.abs(w.ball.z) > S.over ? (Math.sign(w.ball.z) as Side) : 0;
      if (past === this.receivers) this.served = true;
      this.over = this.served && past === this.blockers ? this.over + dt : 0;
      if (this.over > S.stay) {
        this.blockers = -this.blockers as Side;
        this.over = 0;
      }
    }
    return at(S.watch * this.blockers, yawFromDir(w.ends * Math.cos(S.angle), -this.blockers * Math.sin(S.angle)));
  }

  /** how the trunk is held: turned some of the way to what they watch, or with the signal */
  private bearing(who: 'first' | 'second', on: { show: Show; t: number } | null, w: RefereeWatch): Bearing {
    const r = this[who];
    const c = this.call_;
    const blew = c ? (c.call.whistle === who ? c.t - REFEREE.time.react : -1) : who === 'first' ? this.serveT : -1;
    const puff = blew > 0 && blew < 1 ? (blew / PUFF) * Math.exp(1 - blew / PUFF) : 0;
    // the second nods back to a call of the first's
    const nods = c && who === 'second' && c.call.whistle === 'first' ? (c.t - REFEREE.time.react - 0.35) / 0.4 : -1;
    let turn = 0;
    if (on?.show.signal === 'player' && c?.call.player) turn = clamp(this.angleTo(r, c.call.player.rpos) * 0.5, -0.6, 0.6);
    else if (on && (on.show.signal === 'team' || on.show.signal === 'serve')) turn = this.rightOf(r, on.show.side) ? -0.12 : 0.12;
    else if (!on && who === 'first') turn = clamp(this.angleTo(r, r.look) * 0.35, -0.4, 0.4);
    return {
      ready: w.live && !c ? (who === 'second' ? 1 : 0.35) : 0,
      turn,
      blow: puff,
      nod: nods > 0 && nods < 1 ? Math.sin(Math.PI * nods) ** 2 : 0,
    };
  }

  /** how far (rad, to their left) `p` is from straight ahead of them */
  private angleTo(r: RefereeBody, p: { x: number; z: number }): number {
    return wrapAngle(yawFromDir(p.x - r.pos.x, p.z - r.pos.z) - r.yaw);
  }

  /** the half of the court on `side` is on their right */
  private rightOf(r: RefereeBody, side: Side): boolean {
    return rightFromYaw(r.yaw, _side).z * side > 0;
  }

  private showing(who: 'first' | 'second'): { show: Show; t: number } | null {
    if (who === 'first' && this.serveT < REFEREE.time.serveOut + REFEREE.time.serveSweep)
      return { show: { signal: 'serve', side: this.serving, from: 0, to: 0 }, t: this.serveT };
    const c = this.call_;
    const show = c?.[who].find((s) => c.t >= s.from && c.t < s.to);
    return c && show ? { show, t: c.t - show.from } : null;
  }

  /** the two arms (left, right) of what a referee shows: a one-hand signal is made with the arm on the side it is for. None: on the rail, or hanging */
  private arms(
    r: RefereeBody,
    on: { show: Show; t: number } | null,
    rail: readonly [THREE.Vector3, THREE.Vector3] | null = null,
  ): readonly [ArmWish | null, ArmWish | null] {
    if (!on)
      return rail
        ? [
            { key: 'rail', pose: onRail(rail[0]) },
            { key: 'rail', pose: onRail(rail[1]) },
          ]
        : [null, null];
    const call = this.call_?.call ?? null;
    const right = this.rightOf(r, on.show.side);
    let to: [number, number, number] | undefined;
    const p = call?.player;
    if (on.show.signal === 'player' && p) {
      // (towards the player's chest, never behind the arm's own shoulder)
      const s = right ? 1 : -1;
      rightFromYaw(r.chestYaw, _side);
      _fwd.set(_side.z, 0, -_side.x);
      _w.set(p.rpos.x - r.pos.x, 0, p.rpos.z - r.pos.z);
      to = [Math.max(s * _w.dot(_side), 0), 1.2 - (r.floor + r.height * 0.82), Math.max(_w.dot(_fwd), 0.3)];
    }
    const { near, far } = signalArms(on.show.signal, on.t, call, to);
    const key = `${on.show.signal}${on.show.from}`;
    const wish = (pose: ArmPose | null) => pose && { key, pose };
    return right ? [wish(far), wish(near)] : [wish(near), wish(far)];
  }

  /** where their eyes are: the first follows the ball, the second the net and the block under it */
  private watch(t: number, w: RefereeWatch): void {
    const c = this.call_;
    const chest = (r: RefereeBody, o: THREE.Vector3) => o.copy(r.pos).setY(r.floor + r.height * 0.9);
    const team = (side: Side, o: THREE.Vector3) => o.set(0, 1.5, 4.5 * side);
    const [one, other] = [this.first.look, this.second.look];
    if (c) {
      // after the whistle the first looks to the second, then at the team the signal is for; the second keeps their eyes on the first
      const on = this.showing('first');
      if (on && on.show.signal !== 'end' && on.show.signal !== 'change') team(on.show.side, one);
      else chest(this.second, one);
      const own = c.call.whistle === 'second' && c.t < REFEREE.time.react;
      if (!own) chest(this.first, other);
      return;
    }
    if (w.ball) one.set(w.ball.x, w.ball.y, w.ball.z);
    else if (this.serveT < Infinity) one.set(0, 1.7, COURT.halfLength * this.serving);
    else chest(this.second, one);
    // (before the serve: along the receivers' order, and up at the first referee and back)
    if (!w.live) {
      const k = Math.floor(t / 1.6) % 4;
      if (k === 3) chest(this.first, other);
      else other.set((k - 1) * 2.4, 1.5, (k === 1 ? 6 : 3.5) * this.receivers);
    } else other.set(clamp(w.ball?.x ?? 0, -COURT.halfWidth, COURT.halfWidth), w.netTop - 0.2, 0.2 * this.blockers);
  }

  // ------------------------------------------------------------ the replay's record of them (`ReplayChannel`)
  static readonly size = BODY_SIZE * 2;

  write(o: Float32Array, i: number): void {
    for (const { root, rig } of this.views) {
      const h = rig.bones.hips.position;
      o.set([root.position.x, root.position.y, root.position.z, root.rotation.y, h.x, h.y, h.z], i);
      i += 7;
      for (const n of BONE_ORDER) {
        rig.bones[n].quaternion.toArray(o, i);
        i += 4;
      }
    }
  }

  read(d: Float32Array, a: number, b: number, u: number): void {
    for (const view of this.views) {
      const { root, rig } = view;
      const at = (k: number) => lerp(d[a + k], d[b + k], u);
      root.position.set(at(0), at(1), at(2));
      root.rotation.y = d[a + 3];
      rig.bones.hips.position.set(at(4), at(5), at(6));
      BONE_ORDER.forEach((n, k) => {
        _qa.fromArray(d, a + 7 + k * 4);
        _qb.fromArray(d, b + 7 + k * 4);
        rig.bones[n].quaternion.slerpQuaternions(_qa, _qb, u);
      });
      root.updateMatrixWorld(true);
      a += BODY_SIZE;
      b += BODY_SIZE;
    }
  }

  dispose(): void {
    for (const v of this.views) v.dispose();
  }
}

/** how high (m) the stand's deck is: a stand is set so the first referee's eyes are `eyesOver` over this net (23.1) */
export function refereeDeck(netTop: number): number {
  return netTop + REFEREE.eyesOver - REFEREE.height.first * EYES;
}
/** how long a puff through the whistle takes to be at its fullest (s) */
const PUFF = 0.08;
/** the eyes of a body standing, as a share of its height */
const EYES = 0.935;
