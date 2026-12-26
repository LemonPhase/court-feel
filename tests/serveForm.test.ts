import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BALL, COURT, SERVE, SERVE_KINDS, SIM, type ServeKind } from '../src/config';
import { ServerBrain } from '../src/ai/server';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { serveStyle } from '../src/character/serveMotion';
import { scene } from './scene';

// A serve as the body shows it (src/character/serveMotion.ts): the steps, the arm, the hand on the ball, the landing.

const DT = 1 / SIM.hz;
const RAD = Math.PI / 180;
const JUMPS = ['jumpFloat', 'jump'] as const;
const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

interface Serve {
  kind?: ServeKind;
  /** whose turn it is: the technique and the habits come from it */
  turn?: number;
  hand?: 1 | -1;
  /** the server's timing error, in standard deviations */
  sd?: number;
  /** a player with these hands serves, in place of an AI server: when they run, press the jump and let it go (s after the toss) */
  keys?: { run: number; jump: number; off: number };
}

/** a whole serve in the real simulation, and the body drawn at every step of it */
function serve({ kind = 'jump', turn = 0, hand = 1, sd = 0, keys }: Serve = {}) {
  const s = scene({ dice: { roll: 0.5, noise: sd }, hooks: { aimTargetFor: (who, out) => out.copy(who.aiAim) } });
  const a = s.athlete('OH', 1, { x: 0, z: 14, yaw: 0 }, { user: !!keys });
  // (who they are is part of how they serve)
  Object.assign(a, { id: 1 });
  a.hand = hand;
  const brain = new ServerBrain(a);
  brain.serve(new THREE.Vector3(-3.5 * hand, 0, -7.5), -2.5 * hand, kind, turn);
  if (keys) {
    s.sim.seatOf(a)!.serveKind = kind;
    a.place(-2.5, COURT.halfLength + SERVE[kind].back, 0);
  } else {
    a.place(brain.spot.x, brain.spot.z, 0);
    s.sim.setBrain(a, brain);
  }
  const v = new AthleteView(a, makeKit(0, false, 1));
  const B = v.rig.bones;
  const d = v.rig.dims;
  const [hitting, other] = hand > 0 ? (['R', 'L'] as const) : (['L', 'R'] as const);
  const ball = s.sim.ball;
  const sole = (side: 'L' | 'R') =>
    [-(d.footLen - d.heel), d.heel].map((z) => B[`foot${side}`].localToWorld(new THREE.Vector3(0, -d.ankleY, z)));
  const palm = (side: 'L' | 'R') => B[`hand${side}`].localToWorld(new THREE.Vector3(0, -d.palm, 0));
  const facing = (o: THREE.Object3D) => {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
    return Math.atan2(-f.x, -f.z) * hand;
  };
  const frames = [];
  let tossT = NaN;
  let hitT = NaN;
  let offT = NaN;
  let downT = NaN;
  for (let i = 0; i < SIM.hz * 4.5; i++) {
    const now = s.sim.simTime;
    if (keys) {
      if (i === SIM.hz) s.sim.contact.serveToss(a, kind, SERVE[kind]);
      const t = now - tossT;
      Object.assign(a.cmd, { moveZ: t >= keys.run && t < keys.off ? -1 : 0, sprint: t >= keys.run, faceYaw: 0 });
      if (t >= keys.jump && t - DT < keys.jump) a.jumpPress();
      if (t >= keys.off && t - DT < keys.off) a.jumpRelease();
    }
    s.step();
    const t = s.sim.simTime;
    a.interpolate(1);
    ball.interpolate(1);
    a.ballPos = ball.active ? ball.rpos : null;
    a.ballVel = ball.active ? ball.state.v : null;
    a.alert = ball.active ? 1 : 0;
    a.lookAt.copy(ball.active ? ball.rpos : new THREE.Vector3(-3, 2, -8));
    v.update(DT, t);
    v.root.updateMatrixWorld(true);
    if (Number.isNaN(tossT) && ball.active) tossT = t;
    if (Number.isNaN(offT) && a.state === 'air') offT = t;
    if (Number.isNaN(downT) && a.state === 'land') downT = t;
    const act = a.action;
    const hits = Number.isNaN(hitT) && act?.kind === 'swing' && act.resolved;
    if (hits) hitT = t;
    frames.push({
      t,
      state: a.state,
      body: a.rpos.clone(),
      held: v.heldBall && { ...v.heldBall },
      ball: ball.active ? ball.rpos.clone() : null,
      soles: { hitting: sole(hitting), other: sole(other) },
      palms: { hitting: palm(hitting), other: palm(other) },
      elbow: at(B[`lowerArm${hitting}`]),
      shoulder: at(B[`upperArm${hitting}`]),
      /** how far the hips and the shoulders are turned to the hitting side (rad) */
      hips: -facing(B.hips),
      chest: -facing(B.chest),
      knees: [B.shinL, B.shinR].map((k, n) =>
        at(k)
          .sub(at(n ? B.thighR : B.thighL))
          .angleTo(at(n ? B.footR : B.footL).sub(at(k))),
      ),
      point: hits ? act.contactPoint.clone() : null,
      bones: hits ? Object.values(B).flatMap((b) => b.quaternion.toArray()) : null,
    });
  }
  return { frames, tossT, hitT, offT, downT, hit: frames.find((f) => f.point)! };
}
type Run = ReturnType<typeof serve>;
type Side = 'hitting' | 'other';

/** the end of the sole nearest the floor, and how high it is */
const low = (sole: THREE.Vector3[]) => (sole[0].y < sole[1].y ? 0 : 1);
const onFloor = (sole: THREE.Vector3[]) => sole[low(sole)].y < 0.012;

/** the spots the feet came down on over the run-up, in turn: which foot, when, and where */
function steps(r: Run) {
  const out: { side: Side; t: number; at: THREE.Vector3 }[] = [];
  for (const side of ['hitting', 'other'] as const) {
    let was = true;
    let stood = r.frames[0].soles[side][0];
    for (const f of r.frames) {
      const is = onFloor(f.soles[side]);
      const at = f.soles[side][0].clone();
      // (a foot that rolls from its heel onto its ball is a centimetre or two off the floor in between: the same spot, the same step)
      if (is && !was && at.distanceTo(stood) > 0.05 && f.t > r.tossT - 0.6 && f.t < r.offT) out.push({ side, t: f.t, at });
      if (is) stood = at;
      was = is;
    }
  }
  return out.sort((x, y) => x.t - y.t);
}

/** the fastest (m/s) any of these goes, from the toss on */
function quickest(r: Run, of: (f: Run['frames'][number]) => THREE.Vector3[]): number {
  let most = 0;
  r.frames.forEach((f, i) => {
    if (i && f.t > r.tossT + 0.15) of(f).forEach((p, k) => (most = Math.max(most, p.distanceTo(of(r.frames[i - 1])[k]) / DT)));
  });
  return most;
}

/** how far (m) a foot slid while it stood, over the frames `when` */
function slid(r: Run, side: Side, when: (t: number) => boolean): number {
  let sum = 0;
  r.frames.forEach((f, i) => {
    const p = r.frames[i - 1];
    if (!p || !when(f.t) || f.state === 'air') return;
    const [now, was] = [f.soles[side], p.soles[side]];
    // the end of the sole that is on the floor in both
    const j = now[0].y + was[0].y < now[1].y + was[1].y ? 0 : 1;
    if (Math.max(now[j].y, was[j].y) < 0.012) sum += Math.hypot(now[j].x - was[j].x, now[j].z - was[j].z);
  });
  return sum;
}

describe("a server's steps", () => {
  it('the last two steps of a jump serve are the hitting-side foot, then the other one ahead of it', () => {
    for (const hand of [1, -1] as const)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ hand, turn });
        const last = steps(r).slice(-2);
        const say = `turn ${turn} hand ${hand}`;
        expect(
          last.map((s) => s.side),
          say,
        ).toEqual(['hitting', 'other']);
        // (the net is at z 0: ahead is less)
        expect(last[1].at.z, say).toBeLessThan(last[0].at.z);
        // the closing step is a quick one: it brakes the run, it is not a stride
        expect(last[1].t - last[0].t, say).toBeLessThan(0.2);
        expect(last[1].t - last[0].t, say).toBeGreaterThan(0.05);
      }
  });

  it('a jump serve has four steps, a jump float three, and the long one is the last but one', () => {
    for (const [kind, n] of [
      ['jump', 4],
      ['jumpFloat', 3],
    ] as const)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ kind, turn });
        const say = `${kind} turn ${turn}`;
        // (from the toss on: before it they settle into their stance, or walk into a jump float. A jump server used to walk
        // into the toss too, and was counted from 0.3 s before it; now they stand, toss, and run under it, SERVE.run)
        const run = steps(r).filter((s) => s.t > r.tossT);
        expect(run.length, say).toBe(n);
        // one foot after the other
        run.forEach((s, i) => i && expect(s.side, say).not.toBe(run[i - 1].side));
        const stride = run.slice(1).map((x, i) => run[i].at.z - x.at.z);
        expect(Math.max(...stride), say).toBe(stride[stride.length - 2]);
      }
  });

  it('a foot on the floor stays where it stands, from the ball in the hands to the take-off and off the landing', () => {
    for (const kind of SERVE_KINDS)
      for (const turn of [0, 1, 2, 3, 4, 5]) {
        const r = serve({ kind, turn });
        const until = kind === 'float' ? r.hitT : r.downT + 0.15;
        // (they run 2 m or more over these feet)
        for (const side of ['hitting', 'other'] as const)
          expect(
            slid(r, side, (t) => t > r.tossT - 0.6 && t < until),
            `${kind} turn ${turn} ${side}`,
          ).toBeLessThan(0.04);
      }
  });

  it('no foot goes through the floor', () => {
    for (const kind of SERVE_KINDS)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ kind, turn });
        const under = Math.min(...r.frames.filter((f) => f.t > 0.5).flatMap((f) => [...f.soles.hitting, ...f.soles.other].map((p) => p.y)));
        expect(under, `${kind} turn ${turn}`).toBeGreaterThan(-0.01);
      }
  });

  it('a player who jumps too soon still gets both feet down, and neither is there in a single frame', () => {
    const r = serve({ kind: 'jumpFloat', keys: { run: 0.3, jump: 0.5, off: 0.78 } });
    expect(r.offT).toBeGreaterThan(r.tossT + 0.7);
    const last = r.frames.filter((f) => f.t < r.offT).at(-10)!;
    expect(onFloor(last.soles.hitting) && onFloor(last.soles.other)).toBe(true);
    // (a sprinter's foot goes at about 20 m/s: this is a volleyball player)
    expect(quickest(r, (f) => [f.soles.hitting[0], f.soles.other[0]])).toBeLessThan(16);
  });

  it('a jump pressed far too soon, or late, or tapped, and no swing at all: no foot and no hand is suddenly somewhere else', () => {
    for (const kind of JUMPS)
      for (const keys of [
        { run: 0.3, jump: 0.5, off: 0.78 },
        { run: 0.25, jump: 0.45, off: 0.55 },
        { run: 0.1, jump: 0.22, off: 0.32 },
        { run: 0.5, jump: 0.8, off: 1.1 },
      ]) {
        const r = serve({ kind, keys });
        const say = `${kind} ${JSON.stringify(keys)}`;
        // (the run's own feet go at about 20; a step with no time for it is quicker)
        expect(
          quickest(r, (f) => [f.soles.hitting[0], f.soles.other[0]]),
          say,
        ).toBeLessThan(28);
        // (an arm swung up at its quickest is 16 m/s at the palm, and the shoulder goes up at 6-7 with the jump)
        expect(
          quickest(r, (f) => [f.palms.hitting, f.palms.other]),
          say,
        ).toBeLessThan(28);
      }
  });

  it('a standing float steps into the ball with the other foot, and stays on the floor', () => {
    for (const turn of [0, 1, 2]) {
      const r = serve({ kind: 'float', turn });
      const z = (t: number) => r.frames.find((f) => f.t >= t)!.soles.other[0].z;
      expect(z(r.tossT) - z(r.hitT), `turn ${turn}`).toBeGreaterThan(0.15);
      expect(Number.isNaN(r.offT)).toBe(true);
    }
  });

  it('the server lands on the balls of the feet and goes down into the knees', () => {
    for (const kind of JUMPS)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ kind, turn });
        const down = r.frames.find((f) => f.t >= r.downT)!;
        for (const side of ['hitting', 'other'] as const) expect(low(down.soles[side]), `${kind} ${turn} ${side}`).toBe(0);
        const knee = (t: number) => Math.min(...r.frames.find((f) => f.t >= t)!.knees);
        // (the angle between the thigh's line and the shin's: 0 is a straight leg)
        expect(knee(r.downT - 0.05), `${kind} ${turn}`).toBeGreaterThan(10 * RAD);
        expect(knee(r.downT + 0.1), `${kind} ${turn}`).toBeGreaterThan(55 * RAD);
      }
  });
});

describe("a server's hands and arms", () => {
  it('the ball is in the hands until the toss, and leaves them where they let it go', () => {
    for (const kind of SERVE_KINDS)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ kind, turn });
        const before = r.frames.filter((f) => f.t > r.tossT - 0.4 && f.t < r.tossT - DT / 2);
        for (const f of before) {
          expect(f.held, `${kind} ${turn}`).not.toBeNull();
          const near = Math.min(...Object.values(f.palms).map((p) => p.distanceTo(f.held as THREE.Vector3)));
          expect(near - BALL.radius, `${kind} ${turn} ${(f.t - r.tossT).toFixed(2)}`).toBeLessThan(0.04);
        }
        // (drawn: from the hands into the flight, never from one place to another)
        const drawn = r.frames.filter((f) => f.t > r.tossT - 0.3 && f.t < r.tossT + 0.3).map((f) => (f.held ?? f.ball) as THREE.Vector3);
        const goes = drawn.slice(1).map((p, i) => Math.hypot(p.x - drawn[i].x, p.y - drawn[i].y, p.z - drawn[i].z));
        goes.forEach((d, i) => i && expect(Math.abs(d - goes[i - 1]), `${kind} ${turn}: ${d} m after ${goes[i - 1]}`).toBeLessThan(0.02));
      }
  });

  it('the hand is on the ball when it is hit, whatever the serve and whoever the server', () => {
    for (const kind of SERVE_KINDS)
      // (a little early, on time, and late)
      for (const [turn, hand, sd] of [
        [0, 1, 0],
        [1, 1, -0.5],
        [2, 1, 1],
        [3, 1, 0],
        [4, 1, 0.5],
        [0, -1, 0],
        [5, -1, 1],
      ] as const) {
        const { hit } = serve({ kind, turn, hand, sd });
        expect(hit.palms.hitting.distanceTo(hit.point!) - BALL.radius, `${kind} turn ${turn} hand ${hand} ${sd}`).toBeLessThan(0.03);
      }
  });

  it('each part of the arm is quicker than the one before it, and the hand is quickest at the ball', () => {
    for (const kind of SERVE_KINDS)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ kind, turn });
        const top = (of: (f: Run['frames'][number]) => THREE.Vector3) => {
          let most = { v: 0, t: 0 };
          r.frames.forEach((f, i) => {
            if (f.t < r.hitT - 0.3 || f.t > r.hitT + 0.01) return;
            const v = of(f).distanceTo(of(r.frames[i - 1])) / DT;
            if (v > most.v) most = { v, t: f.t - r.hitT };
          });
          return most;
        };
        const [shoulder, elbow, palm] = [top((f) => f.shoulder), top((f) => f.elbow), top((f) => f.palms.hitting)];
        const say = `${kind} ${turn}: ${[shoulder, elbow, palm].map((x) => `${x.v.toFixed(1)} at ${x.t.toFixed(3)}`)}`;
        expect(elbow.v, say).toBeGreaterThan(shoulder.v * 1.3);
        expect(palm.v, say).toBeGreaterThan(elbow.v * 1.3);
        // (no more than a hitter's hand does, and not over before it gets there. Over what the body does: a jump server
        // flies on at 3.1 m/s, where the plant used to leave them 1.9 and this was 26 with the body in it)
        const i = r.frames.indexOf(r.hit);
        expect(palm.v - r.hit.body.distanceTo(r.frames[i - 1].body) / DT, say).toBeLessThan(24);
        expect(palm.t, say).toBeGreaterThan(-0.045);
      }
  });

  it("a topspin server's palm is higher on the ball than a float server's", () => {
    const over = (kind: ServeKind, turn: number) => {
      const { hit } = serve({ kind, turn });
      return hit.palms.hitting.y - hit.point!.y;
    };
    for (const turn of [0, 1, 2, 3]) {
      expect(over('jump', turn)).toBeGreaterThan(0.04);
      expect(over('jumpFloat', turn)).toBeLessThan(0.03);
      expect(over('float', turn)).toBeLessThan(0.03);
    }
  });

  it("a jump serve's hand goes on over the ball and down; a float's stops up in front", () => {
    const after = (kind: ServeKind, turn: number) => {
      const r = serve({ kind, turn });
      const f = r.frames.find((x) => x.t >= r.hitT + 0.12)!;
      return f.palms.hitting.y - f.shoulder.y;
    };
    for (const turn of [0, 1, 2, 3]) {
      expect(after('jump', turn)).toBeLessThan(-0.2);
      expect(after('jumpFloat', turn)).toBeGreaterThan(0.1);
      expect(after('float', turn)).toBeGreaterThan(0.1);
    }
  });

  it('the hips lead the shoulders, and both have turned to the net by the hit', () => {
    for (const turn of [0, 1, 2, 3]) {
      const r = serve({ turn });
      const up = r.frames.filter((f) => f.t > r.offT && f.t <= r.hitT);
      const most = up.reduce((x, f) => (f.chest > x.chest ? f : x));
      expect(most.chest / RAD, `turn ${turn}`).toBeGreaterThan(30);
      // the shoulders wait while the hips have started round
      const half = (k: 'hips' | 'chest') => {
        const [top, end] = [Math.max(...up.map((f) => f[k])), r.hit[k]];
        const from = up.findIndex((f) => f[k] === top);
        return up.slice(from).find((f) => f[k] <= (top + end) / 2)!.t;
      };
      expect(half('hips'), `turn ${turn}`).toBeLessThan(half('chest'));
      expect(r.hit.chest / RAD, `turn ${turn}`).toBeLessThan(15);
    }
  });

  it('the elbow is behind the shoulder in the draw and over it at the hit', () => {
    for (const kind of SERVE_KINDS)
      for (const turn of [0, 1, 2, 3]) {
        const r = serve({ kind, turn });
        const back = Math.max(...r.frames.filter((f) => f.t > r.hitT - 0.35 && f.t < r.hitT - 0.05).map((f) => f.elbow.z - f.shoulder.z));
        expect(back, `${kind} ${turn}`).toBeGreaterThan(0.05);
        expect(r.hit.elbow.y - r.hit.shoulder.y, `${kind} ${turn}`).toBeGreaterThan(0.1);
        expect(r.hit.palms.hitting.y, `${kind} ${turn}`).toBeGreaterThan(r.hit.elbow.y + 0.15);
      }
  });
});

describe('not everybody serves the same way', () => {
  const styles = (kind: ServeKind) => Array.from({ length: 60 }, (_, i) => serveStyle(3 + (i % 12), Math.floor(i / 12), kind, false, 1));

  it('jump servers draw the arm in five ways, toss with either hand or both, and glide or stop into the jump', () => {
    const all = styles('jump');
    expect(new Set(all.map((s) => s.draw)).size).toBe(5);
    expect(new Set(all.map((s) => s.toss)).size).toBe(3);
    const stops = all.map((s) => s.stop);
    expect(Math.min(...stops)).toBeLessThan(0.15);
    expect(Math.max(...stops)).toBeGreaterThan(0.85);
  });

  it('some jump floats go off one foot, most off two', () => {
    const one = styles('jumpFloat').filter((s) => s.oneFoot).length / 60;
    expect(one).toBeGreaterThan(0.05);
    expect(one).toBeLessThan(0.5);
  });

  it('a server keeps their technique for the whole of their turn, and no two of their serves are quite the same', () => {
    const [a, b] = [1, 9].map((t) => serveStyle(4, 2, 'jump', false, t));
    expect([b.draw, b.toss, b.stop, b.recoil]).toEqual([a.draw, a.toss, a.stop, a.recoil]);
    expect(b.m).not.toEqual(a.m);
  });

  it('the techniques look different: the arm is somewhere else on its way back', () => {
    // the elbow and the hand, off the shoulder, halfway through the draw (everybody leaves the floor with both arms
    // straight up now, 0.42 s before the hit, and at 0.3, as it was here, the arms have only just started down from there)
    const draws = new Map<string, THREE.Vector3>();
    for (let turn = 0; turn < 24; turn++) {
      const draw = serveStyle(1, turn, 'jump', false, 1).draw;
      if (draws.has(draw)) continue;
      const r = serve({ turn });
      const f = r.frames.find((x) => x.t >= r.hitT - 0.25)!;
      draws.set(draw, f.palms.hitting.clone().sub(f.shoulder));
    }
    const all = [...draws.values()];
    expect(all.length).toBeGreaterThanOrEqual(4);
    const apart = all.flatMap((p, i) => all.slice(i + 1).map((q) => p.distanceTo(q)));
    expect(apart.reduce((x, y) => x + y) / apart.length).toBeGreaterThan(0.3);
  });

  it('the same serve is drawn the same way every time', () => {
    for (const kind of SERVE_KINDS) expect(serve({ kind, turn: 2 }).hit.bones).toEqual(serve({ kind, turn: 2 }).hit.bones);
  });

  it("a left-hander's serve is a right-hander's in a mirror", () => {
    for (const kind of SERVE_KINDS) {
      const [r, l] = [1, -1].map((hand) => serve({ kind, hand: hand as 1 | -1 }));
      for (const before of [0.4, 0.2, 0.1, 0]) {
        const [p, q] = [r, l].map((x) => x.frames.find((f) => f.t >= x.hitT - before - DT / 4)!);
        for (const side of ['hitting', 'other'] as const) {
          const at = (f: typeof p, m: number) =>
            f.palms[side]
              .clone()
              .sub(f.body)
              .multiply(new THREE.Vector3(m, 1, 1));
          expect(at(p, 1).distanceTo(at(q, -1)), `${kind} ${side} ${before}`).toBeLessThan(0.05);
        }
      }
    }
  });
});
