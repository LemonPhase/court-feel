import * as THREE from 'three';
import { SERVE, SIM, type PositionId, type ServeKind } from '../../../src/config';
import { ServerBrain } from '../../../src/ai/server';
import { idleIntent, type Intent } from '../../../src/game/intent';
import type { Simulation } from '../../../src/game/simulation';
import { solveApex } from '../../../src/physics/solve';
import { scene } from '../../../tests/scene';
import { headlessDrill } from './harness';
import { recorder, type RunRecord } from './record';

// The plays every engine is asked to repeat. Each starts from a seed and takes the same hands (or
// none) in every engine, runs a fixed number of ticks whatever happens in it, and records every
// tick. Nothing here reads a clock or rolls dice of its own.

const HZ = SIM.hz;

/** the Mini Rally for `seconds`, the seat idle (`autoUser`: a brain plays the seat's athlete too, so whole rallies are played) */
function rally(name: string, about: string, pos: PositionId, seed: number, seconds: number, autoUser: boolean): RunRecord {
  // the recorder needs the simulation and the simulation's hooks need the recorder: `sim` is filled in once the drill is built
  const box: { sim: Simulation | null } = { sim: null };
  const { rec, heard, tick } = recorder(name, about, () => box.sim!);
  const game = headlessDrill('rally', pos, seed, autoUser, heard);
  box.sim = game.sim;
  for (let f = 0; f < seconds * 60; f++) game.frame(tick);
  return rec;
}

/**
 * One serve from the home end line, then its flight until `seconds` are up: the server brain's
 * toss, run-up and swing with the simulation's own seeded dice (so the timing error, the grade,
 * how much a float floats and its draw all come from `seed`). `player`: the server is a player's
 * athlete standing where the Serve drill stands them, so the touch is graded as a player's is.
 * Built as tests/serveRun.ts builds it, without the fixed dice.
 */
function serve(kind: ServeKind, seed: number, player: boolean, seconds: number): RunRecord {
  const name = `serve-${kind}-${player ? 'player' : 'ai'}-seed${seed}`;
  const about = `${kind} serve by ${player ? "a player's athlete from the Serve drill's spot" : 'an AI server'}, seed ${seed}, ${seconds} s`;
  const box: { sim: Simulation | null } = { sim: null };
  const { rec, heard, tick } = recorder(name, about, () => box.sim!);
  const s = scene({ seed, hooks: { ...heard, aimTargetFor: (a, out) => out.copy(a.aiAim) } });
  box.sim = s.sim;
  const a = s.athlete('OH', 1, { x: 0, z: 0, yaw: 0 }, { user: player });
  const brain = new ServerBrain(a);
  brain.serve(new THREE.Vector3(-3.5 + (seed % 5) * 1.5, 0, -7.5 + (seed % 3)), -2.5, kind);
  if (player) {
    brain.back = SERVE[kind].back;
    brain.walkIn = 0;
    brain.toss = SERVE[kind];
  }
  a.place(brain.spot.x, brain.spot.z, 0);
  s.sim.setBrain(a, brain);
  for (let i = 0; i < seconds * HZ; i++) {
    s.step(1);
    tick();
  }
  return rec;
}

const FRAME = 1 / 60;

/** what the two players of `freeBall` do on a frame: the home player runs at the net and jumps, the away player holds a pass under the ball */
function hands(frame: number): Intent[] {
  const home = idleIntent();
  if (frame >= 10 && frame < 70) {
    home.moveZ = -1;
    home.sprint = true;
    home.steering = true;
  }
  if (frame === 70) home.pressed.push('jump');
  if (frame >= 70 && frame < 80) home.held.push('jump');
  if (frame === 80) home.released.push('jump');
  const away = idleIntent();
  away.yaw = Math.PI;
  if (frame === 40) away.pressed.push('pass');
  if (frame >= 40 && frame < 200) away.held.push('pass');
  if (frame === 200) away.released.push('pass');
  return [home, away];
}

/**
 * A free ball with spin onto a player's arms, with two seats played by scripted hands (the scene
 * of tests/seats.test.ts, with spin on the ball): the away player's pass is a player's touch,
 * graded, and the ball then flies and bounces until the time is up.
 */
function freeBall(): RunRecord {
  const about = 'free ball with topspin and sidespin onto a seat that holds a pass; two seats with scripted hands, 6 s';
  const box: { sim: Simulation | null } = { sim: null };
  const { rec, heard, tick } = recorder('free-ball-spin-two-seats', about, () => box.sim!);
  const s = scene({ seed: 11, hooks: heard });
  box.sim = s.sim;
  s.athlete('OH', 1, { x: -2, z: 6, yaw: 0 }, { user: true });
  s.athlete('L', -1, { x: 1, z: -5, yaw: Math.PI }, { user: true });
  const from = { x: -1, y: 2.4, z: 3 };
  const w = { x: -18, y: 9, z: 4 };
  s.send({ from, to: { x: 1, y: 0.9, z: -4.6 }, apex: 5.5, w }, { athlete: null, kind: 'free', side: 1 });
  for (let f = 0; f < 6 * 60; f++) {
    hands(f).forEach((intent, i) => s.sim.seats[i].hear(FRAME, intent));
    for (let i = 0; i < 2; i++) {
      s.step(1);
      tick();
    }
  }
  return rec;
}

/**
 * Twelve balls flown on their own, one after another, 4 s each, nobody on the court: every one
 * with its own spin (up to about 60 rad/s about each axis), some into the net's top, some onto the
 * floor and up again. The ball's flight and its collisions alone.
 */
function spinFlights(): RunRecord {
  const about = 'twelve balls launched with spin, 4 s each, nobody on the court: drag, Magnus, floor, net and tape';
  const box: { sim: Simulation | null } = { sim: null };
  const { rec, heard, tick } = recorder('spin-flights', about, () => box.sim!);
  const s = scene({ seed: 5, hooks: heard });
  box.sim = s.sim;
  rec.segment = 4 * HZ;
  const v = { x: 0, y: 0, z: 0 };
  for (let n = 0; n < 12; n++) {
    // spread over the court by whole-number arithmetic, so the starts are the same bits everywhere
    const from = { x: ((n * 7) % 9) - 4, y: 1 + (n % 4) * 0.5, z: 3 + (n % 5) };
    const to = { x: ((n * 5) % 8) - 3.5, y: 0.3, z: n % 3 === 2 ? -0.4 : -2 - ((n * 3) % 6) };
    const w = { x: ((n * 37) % 121) - 60, y: ((n * 53) % 81) - 40, z: ((n * 29) % 61) - 30 };
    // a third of them are sent low, at the tape
    solveApex(from, to, n % 3 === 2 ? 2.6 : 3.2 + (n % 4), w, v);
    s.sim.ball.launch(from, v, w, 0, s.sim.simTime);
    s.sim.ball.lastTouch = { athlete: null, kind: 'free', t: s.sim.simTime, side: 1 };
    for (let i = 0; i < 4 * HZ; i++) {
      s.step(1);
      tick();
    }
  }
  return rec;
}

/**
 * Forty balls flown on their own from starts that are the same bits in every engine (whole-number
 * arithmetic only: no solver, no Math function), 3 s each, nobody on the court. This is the guest's
 * case exactly: the host says where the ball is and how it left the hand, and each machine flies it
 * from there. Every third one is a float (no spin, a knuckle and a draw), the rest carry spin.
 */
function fixedFlights(): RunRecord {
  const about = 'forty balls flown from starts that are identical bits in every engine (every third a float), 3 s each';
  const box: { sim: Simulation | null } = { sim: null };
  const { rec, heard, tick } = recorder('flights-from-identical-starts', about, () => box.sim!);
  const s = scene({ seed: 3, hooks: heard });
  box.sim = s.sim;
  rec.segment = 3 * HZ;
  for (let n = 0; n < 40; n++) {
    const from = { x: ((n * 7) % 9) - 4, y: 2 + (n % 5) / 4, z: 9 - (n % 7) };
    // towards the net and mostly over it, 7 to 21 m/s, up first: one to two seconds in the air
    const v = { x: ((n * 11) % 13) / 4 - 1.5, y: 4 + ((n * 5) % 9) / 2, z: -(6 + ((n * 13) % 14)) };
    const float = n % 3 === 0;
    const w = float ? { x: 0, y: 0, z: 0 } : { x: ((n * 37) % 121) - 60, y: ((n * 53) % 81) - 40, z: ((n * 29) % 61) - 30 };
    s.sim.ball.launch(from, v, w, float ? 0.5 + (n % 5) / 8 : 0, s.sim.simTime, float ? n * 24.75 + 0.125 : 0);
    s.sim.ball.lastTouch = { athlete: null, kind: 'free', t: s.sim.simTime, side: 1 };
    for (let i = 0; i < 3 * HZ; i++) {
      s.step(1);
      tick();
    }
  }
  return rec;
}

export interface Scenario {
  name: string;
  run(): RunRecord;
}

const SERVES: [ServeKind, number, boolean][] = [];
for (const kind of ['float', 'jumpFloat', 'jump'] as const) {
  for (let seed = 1; seed <= 6; seed++) SERVES.push([kind, seed, seed % 2 === 0]);
}

const BRAINS = "a brain plays the seat's athlete too: whole rallies, no hands";
/** the Mini Rally with nobody's hands in it, 300 s each: the seed, and whose place the seat's athlete takes */
const BRAIN_RALLIES: [number, PositionId][] = [
  [2024, 'OH'],
  [7, 'S'],
  [1, 'OH'],
  [2, 'MB'],
  [3, 'L'],
  [4, 'S'],
  [5, 'OH'],
  [6, 'MB'],
  [8, 'L'],
  [9, 'S'],
];

export const SCENARIOS: Scenario[] = [
  ...BRAIN_RALLIES.map(([seed, pos]) => ({
    name: `rally-6v6-brains-seed${seed}`,
    run: () =>
      rally(
        `rally-6v6-brains-seed${seed}`,
        `Mini Rally, seed ${seed}, 300 s, ${BRAINS} (the seat's athlete is the ${pos})`,
        pos,
        seed,
        300,
        true,
      ),
  })),
  {
    name: 'rally-idle-libero',
    run: () => rally('rally-idle-libero', 'Mini Rally as the libero, seed 7, 120 s, the seat idle (hands off)', 'L', 7, 120, false),
  },
  {
    name: 'rally-idle-setter',
    run: () => rally('rally-idle-setter', 'Mini Rally as the setter, seed 2024, 120 s, the seat idle (hands off)', 'S', 2024, 120, false),
  },
  ...SERVES.map(([kind, seed, player]) => ({
    name: `serve-${kind}-${player ? 'player' : 'ai'}-seed${seed}`,
    run: () => serve(kind, seed, player, 6),
  })),
  { name: 'free-ball-spin-two-seats', run: freeBall },
  { name: 'spin-flights', run: spinFlights },
  { name: 'flights-from-identical-starts', run: fixedFlights },
];
