import * as THREE from 'three';
import { COURT, PLAYER, SERVE, type AiTuning, type ServeKind } from '../config';
import type { Rng } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import type { AiHost, Brain } from '../game/brains';
import { ContactSystem } from '../game/contact';
import { driveRun, planServe, runStyle, serveRoom, walksOn, type ServeRun } from '../game/serveRun';
import { moveTo, netYaw, stop } from './brain';

/** where an AI server starts a serve, m behind the end line, and how far of it they walk into the toss */
export function serveFrom(a: Athlete, kind: ServeKind): { back: number; walkIn: number } {
  const S = runStyle(kind);
  const walkIn = S && S.walk > 0 ? a.ai.serve.jumpStep : 0;
  return { back: S ? serveRoom(a, S, S.walk) + walkIn : SERVE[kind].back, walkIn };
}

/**
 * A server: walks behind the end line, tosses, and serves at a target through the normal
 * contact system: a standing float, or a jump float or a jump serve, tossed forward and met at
 * the top of a run-up and jump. The Mini Rally's AI serves a float or (`AI.serve.jump` of the
 * time) a jump serve.
 */
export class ServerBrain implements Brain {
  phase: 'idle' | 'walk' | 'wait' | 'toss' | 'approach' | 'load' | 'air' | 'done' = 'idle';
  private t = 0;
  private err = 0;
  /** how hard this serve is hit (m/s off the hand), mistimed or not: drawn with the toss (`servePace`) */
  pace = 0;
  target = new THREE.Vector3();
  spotX = 0;
  /** which serve this is */
  kind: ServeKind = 'float';
  /** it is met in the air, off a run-up */
  jump = false;
  /** where the server starts, m behind the end line, and how far they walk into the toss from there */
  back: number = SERVE.float.back;
  walkIn = 0;
  /** the toss: its run-up's (`SERVE.run`), or the serve's own when there is none */
  toss: { toss: number; tossHigh: number } = SERVE.float;
  private run: ServeRun | null = null;
  /** whose turn it is to serve (`ServeCue.turn`) */
  private turn = 0;
  private swung = false;
  /** when this serve is hit (sim time), once the arm is on its way */
  private hitAt = Infinity;

  constructor(public athlete: Athlete) {}

  /** how this server serves: its team's level (src/core/level.ts) */
  private get ai(): AiTuning {
    return this.athlete.ai;
  }

  /** begin a serve sequence aimed at `target` (floor point) */
  serve(target: THREE.Vector3, spotX = this.spotX, kind: ServeKind = 'float', turn = 0): void {
    this.turn = turn;
    this.target.copy(target);
    this.spotX = spotX;
    this.kind = kind;
    this.jump = kind !== 'float';
    // a jump server starts further back: the walk into the toss, the run-up and the toss forward take them to the line
    const S = runStyle(kind);
    ({ back: this.back, walkIn: this.walkIn } = serveFrom(this.athlete, kind));
    this.toss = S ? { toss: 0, tossHigh: S.toss } : SERVE[kind];
    this.phase = 'walk';
    this.t = 0;
    this.run = null;
    this.swung = false;
    this.hitAt = Infinity;
    // The run-up is planned for an ordinary plant (`planApproach`), so the body is given one: what
    // a hitter's run inside left on it (`AI.insideRun`: more of the run kept through the plant)
    // must not go into the serve. A middle who served in a match kept it, flew a metre past its
    // own toss and the serve was taken again. (Turned down: taking the serve again sooner, and
    // floats only for middles: the toss would still come down unhit, or the serve be taken away.)
    this.athlete.plantCarry = PLAYER.plantCarry;
    this.athlete.swingCarry = 0;
  }

  get spot() {
    return { x: this.spotX, z: this.athlete.side * (COURT.halfLength + this.back) };
  }

  /** the arm is on its way, or the ball has only just gone: they stay with it, and go nowhere yet */
  hitting(now: number): boolean {
    return this.hitAt < Infinity && now < this.hitAt + SERVE.run.step;
  }

  step(dt: number, g: AiHost): void {
    this.play(dt, g);
    if (this.phase !== 'idle' && this.phase !== 'walk' && this.phase !== 'done') this.tell(g.simTime);
  }

  /** what the picture needs to know of the serve ahead of time (`Athlete.serving`) */
  private tell(now: number): void {
    this.athlete.serving = {
      kind: this.kind,
      at: now,
      turn: this.turn,
      tossAt: now + Math.max(0, this.ai.serve.wait - this.t),
      walk: Math.max(0, this.walkIn - Math.abs(this.spot.z) + Math.abs(this.athlete.pos.z)),
      held: -1,
      run: this.run,
    };
  }

  private play(dt: number, g: AiHost): void {
    const a = this.athlete;
    const face = netYaw(a.side);
    const now = g.simTime;
    this.t += dt;
    switch (this.phase) {
      case 'idle':
        stop(a, face);
        break;
      case 'walk': {
        const s = this.spot;
        const d = moveTo(a, s.x, s.z, { face, arrive: 0.4 });
        if (d < 0.15 && a.speed < 0.3) {
          this.phase = 'wait';
          this.t = 0;
        }
        break;
      }
      case 'wait':
        stop(a, face);
        if (this.walkIn > 0 && this.t > this.ai.serve.wait && Math.abs(this.spot.z) - Math.abs(a.pos.z) < this.walkIn) {
          // a jump server walks into the toss: the first step of the run-up comes before the ball leaves the hand
          a.cmd.moveZ = (-a.side * runStyle(this.kind)!.walk) / a.stats.shuffleSpeed;
          break;
        }
        if (this.t > this.ai.serve.wait) {
          // (a jump serve can be hit off the floor: no run-up then)
          const S = this.jump ? runStyle(this.kind) : null;
          const plan = S && g.contact.canToss(a) ? planServe(a, now, this.toss.tossHigh, S, a.speed) : null;
          if (g.contact.serveToss(a, this.kind, plan?.toss ?? this.toss)) {
            this.run = plan?.run ?? null;
            this.phase = this.run ? 'approach' : 'toss';
            if (this.run) driveRun(a, this.run, now);
            const e = g.rng.gauss() * (this.jump ? this.ai.serve.jumpErr : this.ai.serve.floatErr);
            this.err = Math.max(-this.ai.serve.errMax, Math.min(this.ai.serve.errMax, e));
            this.pace = servePace(this.ai, this.kind, this.err, a.stats.power, g.rng);
          }
        }
        break;
      case 'toss': {
        stop(a, face);
        if (a.action?.kind === 'toss') this.swingAt(g, 0.8);
        break;
      }
      case 'approach': {
        // run in under the toss and meet it at the top of the jump (as a hitter meets a set)
        a.cmd.faceYaw = face;
        driveRun(a, this.run!, now);
        if (a.state === 'load') this.phase = 'load';
        break;
      }
      case 'load':
        a.cmd.faceYaw = face;
        driveRun(a, this.run!, now);
        if (now >= this.run!.off) this.phase = 'air';
        break;
      case 'air':
        stop(a, face);
        // (down again: straight on into the court)
        driveRun(a, this.run!, now);
        if (!this.swung && a.state === 'air') this.swingAt(g, 0.6);
        if (a.state !== 'air' && a.state !== 'load' && a.stateT > 0.02) this.phase = 'done';
        break;
      case 'done':
        stop(a, face);
        // (down in the court, and on into it)
        if (this.run) driveRun(a, this.run, now);
        if (!this.run && now > this.hitAt + SERVE.run.step)
          a.cmd.moveZ = (-a.side * SERVE.run.on * walksOn(now - this.hitAt)) / a.stats.shuffleSpeed;
        if (a.action?.kind === 'swing' && a.action.resolved && now - a.action.contactT > (this.run ? 0.4 : SERVE.run.gone)) a.endAction();
        break;
    }
  }

  /**
   * swing so the hand meets the ball at the ideal contact (looking `look` s ahead). The timing
   * error grades the contact (`aiErr`); a late arm still swings, at the last moment the hand can
   * reach the ball: a server never lets the toss drop past untouched.
   */
  private swingAt(g: AiHost, look: number): void {
    const a = this.athlete;
    const info = g.contact.ideal(a, g.simTime, look);
    if (info && g.simTime >= info.t - ContactSystem.swingLead(1) + Math.min(this.err, 0)) {
      a.aiAim.copy(this.target);
      g.contact.startSwing(a, { aiErr: this.err, pace: a.isUser ? undefined : this.pace });
      this.swung = true;
      this.hitAt = a.action!.contactT;
      if (this.phase === 'toss') this.phase = 'done';
    }
  }
}

/**
 * How hard an AI server hits a serve (m/s off the hand, `AI.serve.pace`): a pace of its own inside
 * the kind's range, now and then a jump serve over it, less what mistiming it by `err` s costs, and
 * harder or softer with the server's `power` (1: an outside hitter's). A stronger arm gives an
 * ordinary jump serve more pace, up to the top of the range; the rare one over it is everything
 * anybody has, and a float is a clean touch, not a hard one.
 */
export function servePace(ai: AiTuning, kind: ServeKind, err: number, power: number, rng: Pick<Rng, 'next'>): number {
  const { range, big, mistimed } = ai.serve.pace;
  const [lo, hi] = range[kind];
  const u = (rng.next() + rng.next()) / 2;
  const goes = rng.next() < big.share && kind === 'jump';
  const pace = goes ? hi + (big.top - hi) * Math.pow(rng.next(), big.rarer) : lo + (hi - lo) * u;
  const most = kind === 'jump' && !goes ? hi : pace;
  return Math.min(most, pace * power) * (1 - mistimed * (err / ai.serve.errMax) ** 2);
}

/** which serve an AI server hits: a jump serve `AI.serve.jump` of the time, else its level's float (`AI.serve.float`) */
export function serveKind(ai: AiTuning, rng: Pick<Rng, 'next'>): ServeKind {
  return rng.next() < ai.serve.jump ? 'jump' : ai.serve.float;
}

/**
 * Where a server aims (the floor of the other court, `recv` the receiving side): the seam
 * between two passers, deep in zone 1 or 5, short in front of the passers, or at one passer
 * (`passers` where the receivers stand), the middle of the court, or the passer who has passed
 * worst (`weakest`, where they stand; none yet: at a passer), weighted by `AI.serve`; the server's
 * own error comes on top of it in the contact. Serving at the seams and the deep corners is how a
 * serve makes the passers move and talk; a Rec server just puts it in the middle.
 */
export function serveAim(
  ai: AiTuning,
  passers: readonly { x: number; z: number }[],
  recv: 1 | -1,
  rng: Rng,
  jump: boolean,
  weakest: { x: number; z: number } | null = null,
): THREE.Vector3 {
  const S = ai.serve;
  const hw = COURT.halfWidth;
  const sorted = [...passers].sort((p, q) => p.x - q.x);
  const pick = <T>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rng.next() * xs.length))];
  // (nobody stands out yet: the weakest passer's share goes at a passer)
  const w = {
    seam: S.seam,
    deep: S.deep,
    short: jump ? 0 : S.short,
    middle: S.middle,
    weakest: weakest ? S.weakest : 0,
    body: S.body + (weakest ? 0 : S.weakest),
  };
  let r = rng.next() * (w.seam + w.deep + w.short + w.middle + w.weakest + w.body);
  let x: number;
  let z: number;
  if ((r -= w.middle) < 0) {
    x = 0;
    z = COURT.halfLength / 2;
  } else if ((r -= w.weakest) < 0 && weakest) {
    // (the passer who has passed worst: at them, where they stand)
    x = weakest.x;
    z = Math.abs(weakest.z);
  } else if ((r -= w.seam) < 0 && sorted.length > 1) {
    const k = Math.floor(rng.next() * (sorted.length - 1));
    x = (sorted[k].x + sorted[k + 1].x) / 2;
    z = Math.abs(sorted[k].z + sorted[k + 1].z) / 2;
  } else if ((r -= w.deep) < 0) {
    x = (rng.next() < 0.5 ? -1 : 1) * (hw - S.deepIn);
    z = COURT.halfLength - S.deepIn;
  } else if (r < w.short) {
    x = (rng.next() * 2 - 1) * (hw - 1.5);
    z = S.shortZ;
  } else {
    const p = pick(sorted);
    x = p.x;
    z = Math.abs(p.z);
  }
  x += rng.gauss() * S.spread;
  z += rng.gauss() * S.spread;
  x = Math.max(-hw + 0.4, Math.min(hw - 0.4, x));
  z = Math.max(2.5, Math.min(COURT.halfLength - 0.4, z));
  return new THREE.Vector3(x, 0, z * recv);
}
