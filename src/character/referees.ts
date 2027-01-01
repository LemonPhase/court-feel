import * as THREE from 'three';
import { COURT, REFEREE } from '../config';
import { clamp, clamp01, damp, lerp, rightFromYaw, yawFromDir } from '../core/mathx';
import { Athlete } from '../game/athlete';
import type { GameEvents } from '../game/gameEvents';
import { AthleteView } from './athleteView';
import { FINGERS } from './hand';
import { orientBone, twoBoneIK } from './ik';
import { refereeKit } from './kits';
import { refereeGear } from './refereeGear';
import { callSequence, HANG, signalArms, type ArmPose, type HandName, type Show } from './refereeSignals';
import { BONE_ORDER, type BodyLook } from './rig';

/**
 * The two referees at the net. They only watch: the simulation says when they whistle and for what
 * (`GameEvents.serveWhistle`, `call`), and nothing they do is read back by the play (docs/adr/0008).
 * They are drawn by the athletes' own body and walk (`AthleteView`), with the arms of the signal on top.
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

const UP = new THREE.Vector3(0, 1, 0);
const _w = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _fore = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _side = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** how far each finger is bent at the knuckle and its middle (index, middle, ring, little), the thumb in over the palm, and the fingers' spread */
const HANDS: Record<HandName, { bend: readonly [number, number, number, number]; thumb: number; spread: number }> = {
  flat: { bend: [0.03, 0.03, 0.03, 0.03], thumb: 0.1, spread: 0.02 },
  four: { bend: [0.03, 0.03, 0.03, 0.03], thumb: 1, spread: 0.3 },
  two: { bend: [0.03, 0.03, 1, 1], thumb: 1, spread: 0.5 },
  point: { bend: [0.03, 1, 1, 1], thumb: 0.8, spread: 0 },
  loose: { bend: [0.2, 0.22, 0.24, 0.26], thumb: 0.2, spread: 0.02 },
};
/** a finger closed into the palm (rad): at the knuckle, at its middle joint; and the thumb across */
const CLOSED = { knuckle: 1.45, mid: 1.75, thumb: 1.1 };

/** one arm on its way to a signal: where it is now */
interface Arm {
  w: THREE.Vector3;
  fore: THREE.Vector3;
  palm: THREE.Vector3;
  pole: THREE.Vector3;
  /** how far each finger is closed, the thumb across, the fingers apart */
  bend: [number, number, number, number];
  thumb: number;
  spread: number;
}

class RefereeBody {
  readonly athlete: Athlete;
  readonly view: AthleteView;
  private readonly arms: [Arm, Arm];
  readonly look = new THREE.Vector3(0, 2, 0);
  /** how high (m) what they stand on is */
  floor = 0;

  constructor(height: number, seed: number, picture?: BodyLook) {
    this.athlete = new Athlete('S', 1, { height, id: -seed });
    this.athlete.low = -REFEREE.tall;
    this.view = new AthleteView(this.athlete, refereeKit(seed), picture);
    for (const g of refereeGear(this.view.rig)) this.view.rig.bones[g.bone].add(g.mesh);
    const arm = (s: number): Arm => ({
      w: new THREE.Vector3(HANG.w[0] * s, HANG.w[1], HANG.w[2]),
      fore: new THREE.Vector3(HANG.fore[0] * s, HANG.fore[1], HANG.fore[2]),
      palm: new THREE.Vector3(HANG.palm[0] * s, HANG.palm[1], HANG.palm[2]),
      pole: new THREE.Vector3(HANG.pole[0] * s, HANG.pole[1], HANG.pole[2]),
      bend: [...HANDS.loose.bend],
      thumb: HANDS.loose.thumb,
      spread: HANDS.loose.spread,
    });
    this.arms = [arm(-1), arm(1)];
  }

  /** the body where it stands, then the arms (left, right) on their way to `want` */
  update(dt: number, t: number, want: readonly [ArmPose | null, ArmPose | null]): void {
    const { athlete: a, view } = this;
    // (the body is posed standing on the floor, as every athlete is, and then lifted onto what it stands on)
    a.lookAt.copy(this.look);
    a.lookAt.y -= this.floor;
    view.update(dt, t);
    for (const i of [0, 1] as const) this.pose(i, want[i] ?? HANG, dt);
    view.root.position.y += this.floor;
    view.root.updateMatrixWorld(true);
    view.updateFxAnchors();
  }

  private pose(i: 0 | 1, want: ArmPose, dt: number): void {
    const arm = this.arms[i];
    const s = i === 0 ? -1 : 1;
    const k = damp(REFEREE.rate, dt);
    const ease = (v: THREE.Vector3, [out, up, fwd]: readonly [number, number, number]) => v.lerp(_w.set(out * s, up, fwd), k);
    ease(arm.w, want.w);
    ease(arm.fore, want.fore);
    ease(arm.palm, want.palm);
    ease(arm.pole, want.pole);
    const to = HANDS[want.hand];
    for (const n of FINGERS.keys()) arm.bend[n] = lerp(arm.bend[n], to.bend[n], k);
    arm.thumb = lerp(arm.thumb, to.thumb, k);
    arm.spread = lerp(arm.spread, to.spread, k);

    const B = this.view.rig.bones;
    const L = i === 0 ? 'L' : 'R';
    const upper = B[`upperArm${L}`];
    const hand = B[`hand${L}`];
    rightFromYaw(this.athlete.ryaw, _side);
    _fwd.crossVectors(UP, _side);
    const body = (v: THREE.Vector3, o: THREE.Vector3) =>
      o.copy(_side).multiplyScalar(v.x).addScaledVector(UP, v.y).addScaledVector(_fwd, v.z);
    const wrist = body(arm.w, _w).multiplyScalar(this.athlete.height).add(upper.getWorldPosition(_palm));
    twoBoneIK(upper, B[`lowerArm${L}`], hand.position, wrist, body(arm.pole, _pole));
    // (the hand's thin axis is the palm's normal, as in `AthleteView`)
    orientBone(hand, body(arm.fore, _fore), body(arm.palm, _palm).multiplyScalar(-s));
    B[`fingers${L}`].rotation.set(0, 0, 0);
    FINGERS.forEach((f, n) => {
      B[`${f.name}${L}`].rotation.set(arm.spread * f.fan, 0, -s * arm.bend[n] * CLOSED.knuckle);
      B[`${f.name}Tip${L}`].rotation.set(0, 0, -s * arm.bend[n] * CLOSED.mid);
    });
    const over = arm.thumb * CLOSED.thumb;
    B[`thumb${L}`].rotation.set(0, s * over * 0.5, 0);
    B[`thumbTip${L}`].rotation.set(0, s * over, -s * over * 0.5);
  }
}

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
  /** s since the serve was whistled (Infinity: not for this one yet), and for whom */
  private serveT = Infinity;
  private serving: Side = 1;
  private call_: { call: Called; first: Show[]; second: Show[]; t: number; waited: number } | null = null;
  /** the second referee's walk */
  private readonly vel = { x: 0, z: 0 };
  /** put where they stand, not walked there, on the next update (a new drill, a change of ends) */
  private put = true;
  private ends: Side = 1;

  constructor(picture?: BodyLook) {
    this.first = new RefereeBody(REFEREE.height.first, 1, picture);
    this.second = new RefereeBody(REFEREE.height.second, 2, picture);
    this.group.add(this.first.view.root, this.second.view.root);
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
  get views(): readonly AthleteView[] {
    return [this.first.view, this.second.view];
  }

  update(dt: number, t: number, w: RefereeWatch): void {
    if (w.ends !== this.ends) this.put = true;
    this.ends = w.ends;
    this.serveT += dt;
    this.stand(w);
    const there = this.walk(dt, w);
    const c = this.call_;
    if (c) {
      // a fault of the second's own is shown from the side it was made on: they get there first, both wait for it
      const waits = c.call.whistle === 'second' && c.t + dt >= REFEREE.time.react && !there && c.waited < REFEREE.time.walk;
      if (waits) c.waited += dt;
      else c.t += dt;
    }
    this.watch(w);
    this.first.update(dt, t, this.arms(this.first, this.showing('first')));
    this.second.update(dt, t, this.arms(this.second, this.showing('second')));
    this.put = false;
  }

  /** the first referee on the stand, facing along the net, the eyes `eyesOver` over it */
  private stand(w: RefereeWatch): void {
    const a = this.first.athlete;
    if (this.put) a.place((COURT.postX + COURT.refStand.at) * w.ends, 0, yawFromDir(-w.ends, 0));
    this.first.floor = refereeDeck(w.netTop);
  }

  /** where the second referee should be now, along the net */
  private spot(w: RefereeWatch): number {
    const S = REFEREE.second;
    const c = this.call_;
    // (their own fault, or one they show too: on the side it was made, until it has been shown)
    if (c?.second.length && c.t < c.second[c.second.length - 1].to) return S.watch * c.call.side;
    if (c || !w.live) return S.receive * this.receivers;
    if (w.ball && Math.abs(w.ball.z) > S.over) this.blockers = w.ball.z > 0 ? -1 : 1;
    return S.watch * this.blockers;
  }

  /** the second referee goes there at a walk, and gives room to whoever comes at the post; true once there */
  private walk(dt: number, w: RefereeWatch): boolean {
    const S = REFEREE.second;
    const a = this.second.athlete;
    const z = this.spot(w);
    if (!w.live) this.blockers = this.receivers;
    const home = (COURT.postX + S.off) * -w.ends;
    if (this.put) {
      a.place(home, z, yawFromDir(w.ends, 0));
      this.vel.x = this.vel.z = 0;
      return true;
    }
    let back = 0;
    const near = (x: number, pz: number) => {
      const d = Math.hypot(x - home, pz - a.rpos.z);
      back = Math.max(back, clamp01((S.clear - d) / S.clear + (d < S.clear ? 0.35 : 0)) * S.yield);
    };
    for (const p of w.people) near(p.x, p.z);
    if (w.ball && w.ball.y < this.second.athlete.height + 0.3) near(w.ball.x, w.ball.z);
    const to = { x: home - w.ends * back, z };
    if (dt > 0) {
      // (slowing into the spot: no faster than it can still stop from)
      const dx = to.x - a.rpos.x;
      const dz = to.z - a.rpos.z;
      const d = Math.hypot(dx, dz);
      const v = d > 1e-3 ? Math.min(S.pace, Math.sqrt(S.accel * d), d / dt) / d : 0;
      const ax = dx * v - this.vel.x;
      const az = dz * v - this.vel.z;
      const k = Math.min(1, (S.accel * dt) / (Math.hypot(ax, az) || 1));
      this.vel.x += ax * k;
      this.vel.z += az * k;
      a.rpos.x += this.vel.x * dt;
      a.rpos.z += this.vel.z * dt;
      a.pos.copy(a.rpos);
    }
    a.ryaw = a.yaw = yawFromDir(w.ends, 0);
    // (there, and standing: 0.15 m and 0.3 m/s are a step's end, not a walk)
    return Math.abs(z - a.rpos.z) < 0.15 && Math.abs(this.vel.z) < 0.3;
  }

  private showing(who: 'first' | 'second'): { show: Show; t: number } | null {
    if (who === 'first' && this.serveT < REFEREE.time.serveOut + REFEREE.time.serveSweep)
      return { show: { signal: 'serve', side: this.serving, from: 0, to: 0 }, t: this.serveT };
    const c = this.call_;
    const show = c?.[who].find((s) => c.t >= s.from && c.t < s.to);
    return c && show ? { show, t: c.t - show.from } : null;
  }

  /** the two arms (left, right) of what a referee shows: a one-hand signal is made with the arm on the side it is for */
  private arms(r: RefereeBody, on: { show: Show; t: number } | null): readonly [ArmPose | null, ArmPose | null] {
    if (!on) return [null, null];
    const call = this.call_?.call ?? null;
    const right = rightFromYaw(r.athlete.ryaw, _side).z * on.show.side > 0;
    let to: [number, number, number] | undefined;
    const p = call?.player;
    if (on.show.signal === 'player' && p) {
      // (towards the player's chest, never behind the arm's own shoulder)
      const a = r.athlete;
      const s = right ? 1 : -1;
      const dx = p.rpos.x - a.rpos.x;
      const dz = p.rpos.z - a.rpos.z;
      const out = s * (dx * _side.x + dz * _side.z);
      _fwd.crossVectors(UP, _side);
      to = [Math.max(out, 0), 1.2 - (r.floor + a.height * 0.82), Math.max(dx * _fwd.x + dz * _fwd.z, 0.3)];
    }
    const { near, far } = signalArms(on.show.signal, on.t, call, to);
    return right ? [far, near] : [near, far];
  }

  /** where their eyes are: the first follows the ball, the second the net and the block under it */
  private watch(w: RefereeWatch): void {
    const c = this.call_;
    const chest = (r: RefereeBody, o: THREE.Vector3) => o.copy(r.athlete.rpos).setY(r.floor + r.athlete.height * 0.9);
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
    if (!w.live) team(this.receivers, other);
    else other.set(clamp(w.ball?.x ?? 0, -COURT.halfWidth, COURT.halfWidth), w.netTop - 0.2, 0.2 * this.blockers);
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
    for (const v of this.views) v.rig.dispose();
  }
}

/** how high (m) the stand's deck is: a stand is set so the first referee's eyes are `eyesOver` over this net (23.1) */
export function refereeDeck(netTop: number): number {
  return netTop + REFEREE.eyesOver - REFEREE.height.first * EYES;
}
/** the eyes of a body standing, as a share of its height */
const EYES = 0.935;
