import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT, SIM } from '../src/config';
import { BallEntity } from '../src/game/ballEntity';
import { Judge, type Outcome } from '../src/game/judge';
import { Replay } from '../src/fx/replay';
import { R, type BallEnv } from '../src/physics/ball';
import { missedBy } from '../src/physics/floorTouch';

// In or out at the line. FIVB 2025-2028, 8.3: the ball is in if at any moment of its contact with the
// floor some part of it touches the court, lines included; 8.4.1: it is out when all the parts of it
// which contact the floor are completely outside the lines. So what counts is the patch of the ball
// that is flat on the floor, which is wider the harder it comes down, not its centre, and not its side
// hanging over the line. The lines are part of the court (1.3.2): their outer edge is the court's.

const ENV: BallEnv = { netTop: COURT.netHeightMen };
const CM = 0.01;

/** a ball coming down at `down` m/s (and along the floor at `vx`, `vz`) whose centre first meets the floor at (x, z): the real ball, the real judge */
function lands(x: number, z: number, down: number, vx = 0, vz = 0) {
  const ball = new BallEntity();
  // (launched a few steps up its line)
  const back = 0.02;
  ball.launch({ x: x - vx * back, y: R + down * back, z: z - vz * back }, { x: vx, y: -down, z: vz });
  ball.lastTouch = { athlete: null, kind: 'spike', t: 0, side: 1 };
  const judge = new Judge();
  judge.arm(ball);
  let call: Outcome | null = null;
  for (let i = 1; i < 60 && !call; i++) {
    ball.step(1 / SIM.hz, ENV, i / SIM.hz);
    call = judge.step(ball, ball.events, ENV.netTop);
  }
  return { call: call!, ball };
}

/** how far past the end line (m) the centre of a ball coming straight down can land and still be in */
function reach(down: number): number {
  let cm = 0;
  while (lands(0, -(COURT.halfLength + (cm + 0.1) * CM), down).call.kind === 'in') cm += 0.1;
  return cm * CM;
}

const HARD = 12;
const SOFT = 3;

describe('a ball on the line is in (FIVB 8.3)', () => {
  it('a hard ball whose centre comes down 5 cm past the side line, or the end line, is in: its flattened side is on the line', () => {
    for (const s of [1, -1]) {
      expect(lands(s * (COURT.halfWidth + 5 * CM), -5, HARD).call.kind).toBe('in');
      expect(lands(1, s * (COURT.halfLength + 5 * CM), HARD).call.kind).toBe('in');
    }
  });

  it('the same ball is out once its patch is past the line, though its side still hangs over it', () => {
    for (const s of [1, -1]) {
      const past = 9.5 * CM;
      expect(past).toBeLessThan(R);
      expect(lands(s * (COURT.halfWidth + past), -5, HARD).call.kind).toBe('out');
      expect(lands(1, s * (COURT.halfLength + past), HARD).call.kind).toBe('out');
    }
  });

  it('a soft ball flattens less, so it has to come down nearer the line', () => {
    expect(lands(COURT.halfWidth + 3 * CM, -5, SOFT).call.kind).toBe('in');
    expect(lands(COURT.halfWidth + 6.5 * CM, -5, SOFT).call.kind).toBe('out');
    expect(lands(COURT.halfWidth + 6.5 * CM, -5, HARD).call.kind).toBe('in');
  });

  it('the harder it comes down the further out it can be, and never as far as its own radius', () => {
    const at = [1, 3, 6, 10, 15, 25].map(reach);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]);
    expect(at[0]).toBeGreaterThan(2 * CM);
    expect(at[at.length - 1]).toBeLessThan(R);
  });

  it('at the corner the round patch has to reach the corner itself', () => {
    // 5 cm past both lines is 7.1 cm from the corner, 7 cm past both is 9.9
    expect(lands(COURT.halfWidth + 5 * CM, -(COURT.halfLength + 5 * CM), HARD).call.kind).toBe('in');
    expect(lands(COURT.halfWidth + 7 * CM, -(COURT.halfLength + 7 * CM), HARD).call.kind).toBe('out');
    // the same 7 cm past one line alone is in
    expect(lands(COURT.halfWidth + 7 * CM, -5, HARD).call.kind).toBe('in');
  });

  it('at any moment of the contact: a ball sliding in from outside is in, one sliding away from the line is out', () => {
    const past = COURT.halfWidth + 7.5 * CM;
    const across = 12;
    expect(lands(past, -5, 8, -across).call.kind).toBe('in');
    expect(lands(past, -5, 8, across).call.kind).toBe('out');
    // it first touches beside the line, already going away, and is flat only when it is further off
    expect(lands(COURT.halfWidth + 1 * CM, -5, 8, across).call.kind).toBe('in');
  });

  it('a ball whose first touch is on the line is in, however fast it skids out', () => {
    expect(lands(1, -(COURT.halfLength - 0.5 * CM), 6, 0, -25).call.kind).toBe('in');
  });
});

describe('the AI players read the line the judge calls', () => {
  it('where a ball is going to land, in or out, is what it is called when it lands, on both sides of the line', () => {
    const calls = new Set<string>();
    for (let past = 0; past <= 40; past += 1) {
      const ball = new BallEntity();
      ball.launch({ x: COURT.halfWidth + past * CM - 2, y: 2, z: -5 }, { x: 10, y: -9, z: -3 });
      ball.lastTouch = { athlete: null, kind: 'spike', t: 0, side: 1 };
      const read = missedBy(ball.ensurePrediction(ENV).landing!);
      const judge = new Judge();
      judge.arm(ball);
      let call: Outcome | null = null;
      for (let i = 1; i < 120 && !call; i++) {
        ball.step(1 / SIM.hz, ENV, i / SIM.hz);
        call = judge.step(ball, ball.events, ENV.netTop);
      }
      expect(call!.kind, `aimed ${past} cm on`).toBe(read === 0 ? 'in' : 'out');
      calls.add(call!.kind);
    }
    expect([...calls].sort()).toEqual(['in', 'out']);
  });
});

describe('the ball is drawn flat on the floor where the call says it was', () => {
  it('it sinks into the floor as far as it flattens, for about a hundredth of a second, and then comes up', () => {
    const { ball } = lands(1, -5, HARD);
    const seen = new THREE.Vector3();
    let lowest = Infinity;
    let down = 0;
    const t0 = (ball as unknown as { stateT: number }).stateT;
    const frames = 40;
    for (let step = 0; step < 12; step++) {
      for (let f = 1; f <= frames; f++) {
        ball.interpolate(f / frames);
        seen.copy(ball.rpos);
        lowest = Math.min(lowest, seen.y);
        if (seen.y < R - 1e-4) down += 1 / SIM.hz / frames;
      }
      ball.step(1 / SIM.hz, ENV, t0 + (step + 1) / SIM.hz);
    }
    // the circle where the drawn ball meets the floor is its patch
    const sunk = R - lowest;
    expect(Math.sqrt(2 * R * sunk - sunk * sunk)).toBeCloseTo(reach(HARD), 2);
    expect(down).toBeGreaterThan(0.005);
    expect(down).toBeLessThan(0.015);
    // and the play has not moved: the simulation's ball turned round in its step
    expect(ball.pos.y).toBeGreaterThan(R);
  });

  it('a slow-motion replay shows it down on that patch too, though it was down for less than the time between two frames', () => {
    const ball = new BallEntity();
    ball.launch({ x: COURT.halfWidth + 5 * CM, y: 1.5, z: -5 }, { x: 0, y: -HARD, z: 4 });
    const r = new Replay(2);
    const mesh = new THREE.Object3D();
    let noted = false;
    let t = 0;
    for (; t < 1; t += 1 / SIM.hz) {
      ball.step(1 / SIM.hz, ENV, t + 1 / SIM.hz);
      if (ball.stay && !noted) {
        noted = true;
        r.addEvent(t, 'down', { ...ball.stay });
      }
      ball.interpolate(1);
      mesh.position.copy(ball.rpos);
      r.record(t + 1 / SIM.hz, mesh, true);
    }
    const s = ball.stay!;
    let lowest = Infinity;
    let was = -1;
    for (let at = s.t - 0.03; at < s.t + 0.06; at += 0.0005) {
      expect(r.poseAt(at, mesh)).toBe(true);
      lowest = Math.min(lowest, mesh.position.y);
      // it does not jump: half a millisecond moves it no more than its speed can
      if (was >= 0) expect(Math.abs(mesh.position.y - was)).toBeLessThan(2 * HARD * 0.0005 + 0.002);
      was = mesh.position.y;
    }
    const sunk = R - lowest;
    expect(Math.sqrt(2 * R * sunk - sunk * sunk)).toBeCloseTo(reach(HARD), 2);
  });
});
