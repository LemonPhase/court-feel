import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ASSIST, BALL, CONTACT, PLAYER } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { Athlete } from '../src/game/athlete';
import { idleIntent } from '../src/game/intent';
import { handSpot } from '../src/game/pancake';
import { SLOTS } from '../src/ai/team';
import { DT, scene } from './scene';

// The pancake: a ball that drops just past both arms of a dive. One hand goes flat on the floor under it, the ball
// bounces off the back of the hand, and the other hand takes the fall. It is the dive's own button, and the AI's own dive.

const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** the hands as they are drawn: the middle of each, which way the fingers point and the palm faces, and what holds the body up */
function hands(v: AthleteView) {
  const { bones: B, dims: d } = v.rig;
  v.root.updateMatrixWorld(true);
  const of = (S: 'L' | 'R') => {
    const q = B[`hand${S}`].getWorldQuaternion(new THREE.Quaternion());
    const wrist = world(B[`hand${S}`]);
    const fore = new THREE.Vector3(0, -1, 0).applyQuaternion(q);
    const palm = new THREE.Vector3(S === 'R' ? -1 : 1, 0, 0).applyQuaternion(q);
    const [shoulder, elbow] = [world(B[`upperArm${S}`]), world(B[`lowerArm${S}`])];
    const near = (p: THREE.Vector3) =>
      Math.min(
        ...[new THREE.Line3(shoulder, elbow), new THREE.Line3(elbow, wrist)].map((l) =>
          l.closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p),
        ),
      );
    return {
      wrist,
      fore,
      palm,
      shoulder,
      elbow,
      middle: wrist.clone().addScaledVector(fore, 0.45 * d.hand),
      stretch: shoulder.distanceTo(wrist) / (d.upperArm + d.foreArm),
      /** how near the arm comes to the middle of the head (m) */
      head: near(v.headPos),
    };
  };
  return { L: of('L'), R: of('R') };
}

interface Press {
  /** the ball lands this far from the libero as the button goes down the second time (m), this far round to their right (rad) */
  dist: number;
  right?: number;
  /** that long before the ball is a diver's hands' height off the floor (s) */
  before?: number;
  assist?: number;
  hand?: 1 | -1;
  /** running in at full speed; or standing */
  run?: boolean;
  /** how the dice fall (0-1) */
  roll?: number;
  /** the body is not drawn (only what the ball did is asked) */
  blind?: boolean;
}

/** a libero, the pass button pressed twice and nothing else but the stick, and a ball dropping in front of them */
function press(o: Press) {
  const { dist, right = 0, before = 0.42, assist = ASSIST.aim, hand = 1, run = false, roll = 0.5, blind = false } = o;
  const FRAME = 1 / 60;
  const T = 1.2;
  const second = Math.round((T - before) / FRAME);
  const play = (at: { x: number; z: number } | null) => {
    const s = scene({ dice: { roll }, hooks: { aimAssist: () => assist } });
    const me = s.athlete('L', 1, { x: 0, z: 11, yaw: 0 }, { user: true });
    me.hand = hand;
    const v = blind || !at ? null : new AthleteView(me, makeKit(0, false, 1));
    if (at) {
      const to = { x: at.x, y: CONTACT.diveLow, z: at.z };
      s.send({ from: { x: at.x + 3, y: 3, z: at.z }, to, time: T }, { athlete: null, kind: 'free', side: -1 });
    }
    const drawn: { t: number; hands: ReturnType<typeof hands>; body: THREE.Vector3 }[] = [];
    type Pose = { hands: ReturnType<typeof hands>; body: THREE.Vector3 };
    const up: Pose[] = [];
    let stood: Pose | null = null as Pose | null;
    let base = { x: 0, z: 0 };
    let touch = -1;
    let off: { x: number; z: number } | null = null;
    let dived = false;
    /** how far (m) the hand was from under the ball as it came down */
    let missed = Infinity;
    for (let f = 0; f < 240; f++) {
      if (f === second) base = { x: me.pos.x, z: me.pos.z };
      if (f === second && !at) break;
      if (blind && (s.touches.length || s.sim.ball.dead)) break;
      const intent = idleIntent();
      if (run && f < second + 30) Object.assign(intent, { moveX: 0, moveZ: -1, steering: true, sprint: true });
      if (f === second - 6 || f === second) intent.pressed.push('pass');
      if (f === second - 4 || f === second + 2) intent.released.push('pass');
      s.sim.seats[0].hear(FRAME, intent);
      for (let i = 0; i < 2; i++) {
        s.step();
        dived ||= me.state === 'dive';
        if (me.lunge && !(s.touches.length || s.sim.ball.dead))
          missed = Math.hypot(me.lunge.at.x - s.sim.ball.pos.x, me.lunge.at.z - s.sim.ball.pos.z);
        if (!off && s.touches.length) off = { x: s.sim.ball.vel.x, z: s.sim.ball.vel.z };
        if (!v) continue;
        me.interpolate(1);
        v.flight = s.sim.ball.active ? s.sim.ball.ensurePrediction(s.sim.env) : null;
        me.lookAt.set(s.sim.ball.pos.x, s.sim.ball.pos.y, s.sim.ball.pos.z);
        v.update(DT, s.sim.simTime);
        if (me.state !== 'dive') {
          // (and the last step before it, and the first ones back on the feet)
          if (!drawn.length) stood = { hands: hands(v), body: me.rpos.clone() };
          else if (up.length < 6) up.push({ hands: hands(v), body: me.rpos.clone() });
          continue;
        }
        drawn.push({ t: me.stateT, hands: hands(v), body: me.rpos.clone() });
        if (touch < 0 && s.touches.length) touch = drawn.length - 1;
      }
    }
    return { me, base, dived, drawn, stood, up, touch, off, missed, ev: s.touches[0]?.ev, ball: s.sim.ball };
  };
  const { base } = play(null);
  return play({ x: base.x + Math.sin(right) * dist, z: base.z - Math.cos(right) * dist });
}

/** from each drawn step to the next no hand turns or goes faster than one does */
function smooth(all: { hands: ReturnType<typeof hands>; body: THREE.Vector3 }[], what: string) {
  for (let k = 1; k < all.length; k++)
    for (const S of ['L', 'R'] as const) {
      const [a, b] = [all[k - 1], all[k]];
      const name = `${what} ${S} step ${k} of ${all.length}`;
      expect(a.hands[S].fore.angleTo(b.hands[S].fore), name).toBeLessThan(0.45);
      expect(a.hands[S].palm.angleTo(b.hands[S].palm), `${name}, the palm`).toBeLessThan(0.45);
      const moved = b.hands[S].wrist.clone().sub(b.body).sub(a.hands[S].wrist).add(a.body);
      expect(moved.length() / DT, name).toBeLessThan(15);
    }
}

/** presses that a pancake answers: straight on and to either side, from standing and at a run, either better hand */
const CASES: [string, Press, 'L' | 'R'][] = [
  ['from standing', { dist: 2.5 }, 'R'],
  ['from standing, a left-hander', { dist: 2.5, hand: -1 }, 'L'],
  ['at a run', { dist: 4.2, run: true }, 'R'],
  ['at a run, a left-hander', { dist: 4.2, run: true, hand: -1 }, 'L'],
  ['to the right', { dist: 2.5, right: 0.7 }, 'R'],
  ['to the left', { dist: 2.5, right: -0.7 }, 'L'],
  ['to the right, a left-hander', { dist: 2.5, right: 0.7, hand: -1 }, 'R'],
  ['a little early', { dist: 2.7, before: 0.6 }, 'R'],
];

describe('the pancake, on the pass button pressed twice', () => {
  const plays = CASES.map(([name, o, side]) => ({ name, side, other: side === 'R' ? ('L' as const) : ('R' as const), ...press(o) }));

  it('a ball past both arms is saved with one hand, with nothing more to press', () => {
    for (const p of plays) expect([p.name, p.ev?.note, p.ev?.pancake]).toEqual([p.name, 'Pancake', true]);
  });

  it('the hand is flat on the floor, palm down, under the middle of the ball as it lands', () => {
    for (const p of plays) {
      const h = p.drawn[p.touch].hands[p.side];
      const { point } = p.ev!;
      expect(Math.hypot(h.middle.x - point.x, h.middle.z - point.z), p.name).toBeLessThan(0.05);
      expect(h.middle.y, p.name).toBeLessThan(0.03);
      expect(Math.abs(h.fore.y), p.name).toBeLessThan(0.1);
      expect(h.palm.y, p.name).toBeLessThan(-0.95);
      // and the ball sits on it
      expect(point.y - BALL.radius, p.name).toBeLessThan(0.04);
    }
  });

  it('the hand on the ball side goes out, or the better one for a ball straight ahead, at nearly full stretch', () => {
    for (const p of plays) {
      const { hands: h } = p.drawn[p.touch];
      expect(p.me.pos.y, p.name).toBeLessThan(0.05);
      expect(h[p.side].stretch, p.name).toBeGreaterThan(0.85);
      expect(h[p.other].stretch, p.name).toBeLessThan(0.9);
    }
  });

  it('the other hand is on the floor first, under a bent elbow: it takes the fall', () => {
    for (const p of plays) {
      const down = p.drawn.findIndex((f) => f.hands[p.other].wrist.y < 0.07);
      expect(down, p.name).toBeGreaterThan(-1);
      expect(down, p.name).toBeLessThan(p.touch);
      const h = p.drawn[p.touch].hands[p.other];
      expect(h.elbow.y, p.name).toBeGreaterThan(h.wrist.y + 0.05);
    }
  });

  it('neither arm goes through the head, and no hand moves faster than in a dive on both arms', () => {
    for (const p of plays) {
      for (const f of p.drawn) expect(Math.min(f.hands.L.head, f.hands.R.head), p.name).toBeGreaterThan(0.12);
      for (let i = 1; i < p.drawn.length; i++)
        for (const S of ['L', 'R'] as const) {
          const [a, b] = [p.drawn[i - 1], p.drawn[i]];
          const moved = b.hands[S].wrist.clone().sub(b.body).sub(a.hands[S].wrist).add(a.body);
          expect(moved.length() / DT, `${p.name} ${S} ${b.t.toFixed(2)}`).toBeLessThan(15);
        }
    }
  });

  it('the hand stays out along the floor after the touch, as the body slides', () => {
    for (const p of plays) {
      const after = p.drawn[p.touch + Math.round(0.15 / DT)].hands[p.side];
      expect(after.wrist.y, p.name).toBeLessThan(0.05);
      expect(after.stretch, p.name).toBeGreaterThan(0.75);
    }
  });

  it('no hand flips over or snaps from one step to the next, from the press to back on the feet, saved or missed', () => {
    const misses = [press({ dist: 4.9, run: true }), press({ dist: 3.2 }), press({ dist: 3.2, hand: -1 })];
    for (const m of misses) expect([m.dived, m.ev]).toEqual([true, undefined]);
    for (const [i, p] of [...plays, ...misses].entries()) {
      expect(p.up.length).toBeGreaterThan(0);
      smooth([p.stood!, ...p.drawn, ...p.up], CASES[i]?.[0] ?? `missed ${i}`);
    }
  });

  it('a ball knocked back over the diver is not followed round the back: the hand stays out in front', () => {
    const at = (x: number) => handSpot({ x: 0, z: 0 }, 0, 1.9, 0.4, 1, { x, z: 1 }, { x: 0, z: 0 });
    for (let x = -1; x < 1; x += 0.02) {
      const [a, b] = [at(x), at(x + 0.02)];
      expect(Math.hypot(a.x - b.x, a.z - b.z), x.toFixed(2)).toBeLessThan(0.05);
      expect(b.z, x.toFixed(2)).toBeLessThan(-0.68);
    }
  });

  it('a hand that missed slides along ahead of the shoulder, never under or behind the body', () => {
    const p = press({ dist: 4.9, run: true });
    for (const f of p.drawn) {
      if (f.t < PLAYER.pancake.down || f.t > PLAYER.pancake.stays) continue;
      const h = f.hands.R;
      expect(h.shoulder.z - h.wrist.z, f.t.toFixed(2)).toBeGreaterThan(0.2);
      expect(h.stretch, f.t.toFixed(2)).toBeGreaterThan(0.8);
    }
  });

  it(
    'pressed too early the hand is never credited once it is back beside the chest: every save has it under the ball',
    { timeout: 30_000 },
    () => {
      for (const run of [false, true])
        for (const before of [0.35, 0.5, 0.65, 0.8, 0.95])
          for (const dist of run ? [4, 4.6, 5.2] : [2.3, 2.7, 3.1]) {
            // (drawn only when it is a pancake)
            if (!press({ dist, run, before, blind: true }).ev?.pancake) continue;
            const p = press({ dist, run, before });
            if (!p.ev) throw new Error('drawn, it was not saved');
            const h = p.drawn[p.touch].hands.R.middle;
            expect(Math.hypot(h.x - p.ev.point.x, h.z - p.ev.point.z), `${run} ${before} ${dist}`).toBeLessThan(0.07);
            expect(p.drawn[p.touch].t).toBeGreaterThanOrEqual(PLAYER.pancake.down);
          }
    },
  );

  it('a ball bounces off a hand that is down flat and still out there, not off one on its way down or back to push up', () => {
    /** a ball lands right where the hand is, `t` s into the lunge */
    const played = (t: number) => {
      const s = scene({ dice: { roll: 0.5 } });
      const a = s.athlete('L', 1, { x: 0, z: 7, yaw: 0 });
      const go = { x: 0, z: 0 };
      // (once to see where the hand is by then, and once with the ball there)
      for (const ball of [false, true]) {
        a.place(0, 7, 0);
        a.vel.set(0, 0, -3);
        if (ball)
          s.send(
            { from: { x: go.x, y: 1.5, z: go.z }, to: { x: go.x, y: BALL.radius, z: go.z }, time: t },
            { athlete: null, kind: 'free', side: -1 },
          );
        a.dive(0, { side: 1, to: 4, ball: { ...(ball ? go : { x: 0.2, z: 0 }) }, at: { x: 0, z: 0 } });
        const act = a.startAction('pass', s.sim.simTime);
        for (let i = 0; i < Math.round(t / DT) + 3; i++) {
          if (ball && !act.resolved) s.sim.contact.tryPass(a, act);
          s.step();
          if (!ball && i === Math.round(t / DT) - 3) handSpot(a.pos, a.yaw, a.height, a.stateT, 1, { x: 0.2, z: 0 }, go);
        }
      }
      return !!s.touches[0]?.ev.pancake;
    };
    const { down, stays } = PLAYER.pancake;
    expect([down - 0.08, (down + stays) / 2, stays + 0.08].map(played)).toEqual([false, true, false]);
  });

  it('nobody aims one: the same ball goes several ways, none of them back where it came from', () => {
    const ways = [0.02, 0.35, 0.65, 0.98].map((roll) => {
      const v = press({ dist: 2.5, roll, blind: true }).off!;
      return Math.atan2(v.z, v.x);
    });
    expect(Math.max(...ways) - Math.min(...ways)).toBeGreaterThan(0.5);
    // (it came down from their right going left)
    for (const w of ways) expect(Math.cos(w)).toBeLessThan(0.5);
  });

  it('it gets a little further than both arms do at a run, and no less from standing', { timeout: 30_000 }, () => {
    for (const [run, least] of [
      [false, 0],
      [true, 0.15],
    ] as const) {
      const furthest = (note: string) => {
        let far = 0;
        for (let dist = 1.6; dist < 5.2; dist += 0.1) if (press({ dist, run, blind: true }).ev?.note === note) far = dist;
        return far;
      };
      const one = furthest('Pancake');
      const keep = CONTACT.pancake.arms;
      // (nobody goes down on one arm: how far the dive on both gets)
      CONTACT.pancake.arms = Infinity;
      let two: number;
      try {
        two = furthest('Dive');
      } finally {
        CONTACT.pancake.arms = keep;
      }
      expect(one - two).toBeGreaterThanOrEqual(least);
      expect(one - two).toBeLessThan(0.5);
    }
  });

  it(
    'a short float is gone for with both arms wherever they reach: the one hand is where it was heading, not where it breaks to',
    { timeout: 30_000 },
    () => {
      // a float serve coming down `short` m in front of a libero who presses twice under full assist
      const served = (seed: number, short: number | null): { up: boolean; at: { x: number; y: number; z: number }; t: number } => {
        const s = scene({ dice: { roll: 0.5 }, hooks: { aimAssist: () => ASSIST.aim } });
        s.send(
          { from: { x: 1, y: 2.7, z: -9.4 }, to: { x: 0, y: CONTACT.diveLow, z: 5.2 }, time: 1.15 },
          { athlete: null, kind: 'serve', side: -1 },
        );
        Object.assign(s.sim.ball.state, { knuckle: 1, seed });
        if (short === null) {
          while (s.sim.ball.pos.y > CONTACT.diveLow) s.step();
          return { up: false, at: { ...s.sim.ball.pos }, t: s.sim.simTime };
        }
        const { at, t } = served(seed, null);
        const me = s.athlete('L', 1, { x: at.x, z: at.z + short, yaw: 0 }, { user: true });
        const second = Math.round((t - 0.42) * 60);
        for (let f = 0; f < 120 && !s.touches.length && !s.sim.ball.dead; f++) {
          const intent = idleIntent();
          if (f === second - 6 || f === second) intent.pressed.push('pass');
          if (f === second - 4 || f === second + 2) intent.released.push('pass');
          s.sim.seats[0].hear(1 / 60, intent);
          s.step(2);
        }
        return { up: s.touches[0]?.ev.athlete === me, at, t };
      };
      const keep = { ...CONTACT.pancake };
      let both = 0;
      for (const seed of [15, 28, 42, 56, 70])
        for (const short of [1.8, 2.2, 2.6]) {
          const now = served(seed, short).up;
          // (no hand is ever near enough, nor the ball far enough past both arms: nobody goes down on one)
          Object.assign(CONTACT.pancake, { under: -1 });
          try {
            if (!served(seed, short).up) continue;
          } finally {
            Object.assign(CONTACT.pancake, keep);
          }
          both++;
          expect(now, `float ${seed}, ${short} m short`).toBe(true);
        }
      expect(both).toBeGreaterThan(8);
    },
  );

  it('your own dive goes on one hand for a ball well past both arms that the hand only gets nearer to: it still comes up', () => {
    // (the hand is planned 4 to 8 cm off: with the line for this at `arms` past all they reach it stayed on both, and the ball landed)
    expect(press({ dist: 4.7, run: true, before: 0.42, blind: true }).ev?.note).toBe('Pancake');
    expect(press({ dist: 3, before: 0.5, assist: 0, blind: true }).ev?.note).toBe('Pancake');
  });

  it('a dive both arms control stays one: the pancake is for the balls they only scrape up, or miss', () => {
    const keep = CONTACT.pancake.arms;
    let dug = 0;
    for (const run of [false, true])
      for (let dist = 1.6; dist < 4; dist += 0.15) {
        CONTACT.pancake.arms = Infinity;
        let both: ReturnType<typeof press>;
        try {
          both = press({ dist, run, blind: true });
        } finally {
          CONTACT.pancake.arms = keep;
        }
        if (both.ev?.grade !== 'Good' || both.ev.pancake) continue;
        dug++;
        // (from 0.2 m off the middle on, a quarter of them were pops 1.1 m up instead of digs 3 m up to the setter)
        expect(press({ dist, run, blind: true }).ev?.pancake, `${dist.toFixed(2)} m, ${run ? 'running' : 'standing'}`).toBe(false);
      }
    expect(dug).toBeGreaterThan(5);
  });

  it('a ball in the middle of the arms is still dug on both', () => {
    for (const o of [{ dist: 1.8 }, { dist: 3, run: true }]) {
      const p = press({ ...o, blind: true });
      expect(p.ev?.form).toBe('dive');
      expect(p.ev?.pancake).toBe(false);
      expect(p.me.lunge).toBe(null);
    }
  });

  it("a ball the hand is not under is on the floor, one a hand's breadth past it too", () => {
    // (no assist: the lunge goes as far as it goes, and the ball lands nearer and further along it)
    const P = CONTACT.pancake;
    for (let dist = 2.4; dist < 3.4; dist += 0.05) {
      const p = press({ dist, assist: 0, blind: true });
      if (!p.me.lunge && !p.ev?.pancake) continue;
      if (p.ev?.pancake) expect(p.missed, dist.toFixed(2)).toBeLessThan(0.1);
      else expect(p.missed, dist.toFixed(2)).toBeGreaterThan(P.under - 0.02);
    }
    expect(press({ dist: 3.3, blind: true }).ev).toBeUndefined();
  });

  it(
    'a dive at a ball nobody gets to is on one hand, wherever it comes down: both arms only go to one they reach',
    { timeout: 30_000 },
    () => {
      let gone = 0;
      for (const run of [false, true])
        for (const assist of [0, ASSIST.aim])
          for (const before of [0.15, 0.3, 0.42, 0.6])
            for (const right of [0, 0.5, -0.9])
              for (const dist of [1.2, 2.4, 3.4, 4.6, 5.8]) {
                const p = press({ dist, right, run, assist, before, blind: true });
                if (!p.dived || p.ev) continue;
                gone++;
                expect(p.me.lunge, JSON.stringify({ dist, right, run, assist, before })).not.toBe(null);
              }
      expect(gone).toBeGreaterThan(50);
    },
  );

  it('one that drops just beside the hand is on the floor, and comes up off it all the same: the point is lost, by that much', () => {
    const P = CONTACT.pancake;
    const up = (h: number) => Math.sqrt(2 * BALL.gravity * h);
    let near = 0;
    let far = 0;
    for (let dist = 2.4; dist < 4; dist += 0.03) {
      const p = press({ dist, blind: true });
      if (p.ev || !p.me.lunge) continue;
      expect(p.ball.dead, dist.toFixed(2)).toBe(true);
      expect(p.ball.lastTouch?.side, dist.toFixed(2)).toBe(-1);
      const v = p.ball.vel;
      if (p.missed < P.beside.off - 0.05) {
        near++;
        expect(v.y, dist.toFixed(2)).toBeGreaterThan(up(P.up[0]) - 0.2);
        expect(v.y, dist.toFixed(2)).toBeLessThan(up(P.up[1]) + 0.2);
      } else if (p.missed > P.beside.off + 0.05) far++;
    }
    expect(near).toBeGreaterThan(3);
    expect(far).toBeGreaterThan(3);
  });

  it('with no aim assist nothing is turned, held back or measured for you: only a ball right at the end of the lunge is saved', () => {
    const saved = (assist: number) => {
      let n = 0;
      for (let dist = 2.2; dist < 3.2; dist += 0.05) if (press({ dist, assist, blind: true }).ev?.pancake) n++;
      return n;
    };
    expect(saved(0)).toBeLessThan(saved(ASSIST.aim) / 2);
    const p = press({ dist: 2.6, right: 0.3, assist: 0, blind: true });
    expect(Math.abs(p.me.yaw)).toBeLessThan(1e-6);
  });
});

describe('the pancake, by the AI', () => {
  /** a quick tip in front of the AI's defenders, shorter and shorter of them: every one saved with a hand on the floor */
  function tips() {
    const out: { side: 1 | -1; off: number; stateT: number; up: number }[] = [];
    for (const slot of SLOTS)
      for (const ahead of [1.8, 2.4, 3, 3.6]) {
        const s = scene({ seed: 5 });
        const team = s.team(1, {});
        s.team(-1, {});
        s.place(team, 'defense');
        const a: Athlete = team.players.get(slot)!;
        const to = { x: a.pos.x, y: BALL.radius, z: a.pos.z - ahead };
        if (to.z < 1) continue;
        s.send({ from: { x: a.pos.x, y: 3.2, z: -1 }, to, time: 0.8 }, { athlete: null, kind: 'tip', side: -1 });
        let up = 0;
        let stateT = 0;
        s.run(1.8, () => {
          const e = s.touches[0];
          if (e && !up) stateT = e.ev.athlete.stateT;
          if (e) up = Math.max(up, s.sim.ball.pos.y);
          return s.touches.length > 1 || s.sim.ball.dead || (!!e && s.sim.ball.vel.y < 0);
        });
        const e = s.touches[0]?.ev;
        if (!e?.pancake) continue;
        const L = e.athlete.lunge!;
        out.push({ side: L.side, off: Math.hypot(e.point.x - L.at.x, e.point.z - L.at.z), stateT, up });
      }
    return out;
  }

  it('a defender who runs at a tip and cannot get there on both arms gets a hand flat under it, and it comes up', () => {
    const saves = tips();
    expect(saves.length).toBeGreaterThan(2);
    for (const s of saves) {
      expect(s.off).toBeLessThan(CONTACT.pancake.under);
      expect(s.stateT).toBeGreaterThanOrEqual(PLAYER.pancake.down);
      expect(s.up).toBeGreaterThan(CONTACT.pancake.up[0] * 0.8);
      expect(s.up).toBeLessThan(2);
    }
  });

  it('one it cannot get to on both arms is gone for on one hand too, saved or not', { timeout: 30_000 }, () => {
    let lost = 0;
    for (const slot of SLOTS)
      for (const x of [-1.5, 0, 1.5])
        for (const [z, time] of [2.5, 3, 3.5, 4, 4.5].flatMap((z) => [0.6, 0.7, 0.8].map((t) => [z, t]))) {
          const s = scene({ seed: 5 });
          const team = s.team(1, {});
          s.team(-1, {});
          s.place(team, 'defense');
          const a: Athlete = team.players.get(slot)!;
          const to = { x: a.pos.x + x, y: BALL.radius, z: a.pos.z - z };
          if (to.z < 1) continue;
          s.send({ from: { x: a.pos.x, y: 3.2, z: -1 }, to, time }, { athlete: null, kind: 'tip', side: -1 });
          s.run(1.8, () => s.touches.length > 0 || s.sim.ball.dead);
          if (s.touches.length) continue;
          for (const d of s.sim.athletes.filter((q) => q.state === 'dive')) {
            lost++;
            expect(d.lunge, `${slot} ${x} ${z} ${time}`).not.toBe(null);
          }
        }
    expect(lost).toBeGreaterThan(5);
  });

  it('its hands come out of the run and go down flat without flipping over either', () => {
    const s = scene({ seed: 5 });
    const team = s.team(1, {});
    s.team(-1, {});
    s.place(team, 'defense');
    const x = team.players.get('OH2')!.pos.x;
    const z = team.players.get('OH2')!.pos.z - 3;
    s.send({ from: { x, y: 3.2, z: -1 }, to: { x, y: BALL.radius, z }, time: 0.8 }, { athlete: null, kind: 'tip', side: -1 });
    const all = [...team.players.values()].map((a) => ({
      a,
      v: new AthleteView(a, makeKit(0, false, 1)),
      poses: [] as Parameters<typeof smooth>[0],
    }));
    let on = -1;
    s.run(1.6, () => {
      for (const { a, v, poses } of all) {
        a.interpolate(1);
        v.flight = s.sim.ball.active ? s.sim.ball.ensurePrediction(s.sim.env) : null;
        a.lookAt.set(s.sim.ball.pos.x, s.sim.ball.pos.y, s.sim.ball.pos.z);
        v.update(DT, s.sim.simTime);
        poses.push({ hands: hands(v), body: a.rpos.clone() });
        if (on < 0 && a.state === 'dive') on = poses.length;
      }
      return false;
    });
    const e = s.touches[0].ev;
    expect(e.pancake).toBe(true);
    // (from just before the dive on)
    smooth(all.find((p) => p.a === e.athlete)!.poses.slice(on - 5), 'the AI');
  });

  it('it plays a set its hitter never went for down to the floor: nobody lets go of a ball that is still up', () => {
    let lunges = 0;
    let saved = 0;
    for (const x of [-4.2, -3.9, -3.6, -3.3, -3])
      for (const z of [0.9, 1.2, 1.5]) {
        const s = scene({ seed: 1 });
        const team = s.team(1, {});
        s.team(-1, {});
        s.place(team, 'offense');
        const h = team.players.get('OH1')!;
        s.send(
          { from: { x: -1.8, y: 2.2, z: 0.8 }, to: { x, y: BALL.radius, z }, apex: 2.3 },
          { athlete: team.players.get('S')!, kind: 'set', side: 1 },
        );
        team.setFor = h;
        // (the pass: the set is counted on the next step)
        team.touches = 1;
        let down: Athlete | undefined;
        s.run(1.5, () => {
          down ??= [...team.players.values()].find((a) => a.state === 'dive' && a.lunge);
          return s.sim.ball.dead || s.touches.length > 0;
        });
        if (!down) continue;
        lunges++;
        if (s.touches[0]?.ev.pancake) saved++;
      }
    expect(lunges).toBeGreaterThan(1);
    expect(saved).toBeGreaterThan(lunges / 2);
  });
});
