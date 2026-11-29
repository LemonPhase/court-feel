import { BALL } from '../../../src/config';
import type { Athlete } from '../../../src/game/athlete';
import type { Simulation } from '../../../src/game/simulation';
import type { Heard } from './harness';

// What a run leaves behind, in a form that is the same text in every engine whenever the numbers
// are the same bits: a number is written as the sixteen hex digits of its float64, never as a
// decimal, so no engine's number printing is part of the comparison.

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const HEX = '0123456789abcdef';

function hex32(n: number): string {
  let out = '';
  for (let shift = 28; shift >= 0; shift -= 4) out += HEX[(n >>> shift) & 15];
  return out;
}

/** the float64 bits of `x`, sixteen hex digits, high word first */
export function bits(x: number): string {
  f64[0] = x;
  return hex32(u32[1]) + hex32(u32[0]);
}

/** a 64-bit fingerprint of a run of numbers, bit for bit (two 32-bit lanes; integer arithmetic only, so it is exact everywhere) */
export class Hash {
  private a = 0x811c9dc5 | 0;
  private b = 0x9e3779b9 | 0;
  num(x: number): this {
    f64[0] = x;
    this.word(u32[0]);
    this.word(u32[1]);
    return this;
  }
  word(w: number): this {
    this.a = Math.imul(this.a ^ w, 0x01000193);
    this.b = Math.imul((this.b ^ w) + ((this.b << 7) | (this.b >>> 25)), 0x85ebca6b);
    return this;
  }
  text(s: string): this {
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    return this;
  }
  hex(): string {
    return hex32(this.a >>> 0) + hex32(this.b >>> 0);
  }
}

/** a number in 0..1 for the k-th draw of a float's seed: src/physics/ball.ts `draw`, which is not exported, copied here to the letter */
export function floatDraw(seed: number, k: number): number {
  const x = Math.sin(seed * 127.1 + k * 311.7 + 0.5) * 43758.5453;
  return x - Math.floor(x);
}

/** which way the k-th break of a float goes: D (down), L or R, as src/physics/ball.ts `floatPush` picks it */
export function breakWay(seed: number, k: number): string {
  const way = floatDraw(seed, k * 4 + 2);
  if (way < BALL.float.down) return 'D';
  return way < (1 + BALL.float.down) / 2 ? 'L' : 'R';
}

/** the break a float is in at `t` s after the hit (its index), or -1 while it flies true: the timeline of `floatPush` */
export function breakAt(seed: number, t: number): number {
  const F = BALL.float;
  let t0 = 0;
  for (let k = 0; k < 24; k++) {
    t0 += F.quietMin + (F.quietMax - F.quietMin) * floatDraw(seed, k * 4);
    if (t < t0) return -1;
    const hold = F.breakMin + (F.breakMax - F.breakMin) * floatDraw(seed, k * 4 + 1);
    if (t < t0 + hold) return k;
    t0 += hold;
  }
  return -1;
}

export interface RunEvent {
  tick: number;
  /** contact (a touch the contact system resolved), ai (a brain's own touch), outcome, hit (the ball met the floor, the net, a post), break (a float broke) */
  type: 'contact' | 'ai' | 'outcome' | 'hit' | 'break';
  /** everything that has to match for the event to be the same event, as one line of text */
  what: string;
  /** the same event's numbers, bit for bit (speed, where, how hard) */
  exact: string;
}

export interface FloatHit {
  tick: number;
  seed: string;
  knuckle: string;
  /** the way of each of the first eight breaks, e.g. "LRDLRRLD" */
  ways: string;
  /** all 98 draws the flight can ask for, hashed bit for bit */
  draws: string;
}

export interface RunRecord {
  name: string;
  about: string;
  ticks: number;
  /** when the run is a row of separate launches: how many ticks each one is flown */
  segment?: number;
  /** per tick, 80 hex digits: the ball's fingerprint (16), everyone else's (16), then the ball's x, y, z bits (48) */
  trace: string[];
  events: RunEvent[];
  floats: FloatHit[];
}

const who = (sim: Simulation, a: Athlete): string => `${a.role}${a.side === 1 ? 'H' : 'A'}#${sim.athletes.indexOf(a)}`;

/** a recorder for one simulation: `heard` goes to the simulation's hooks, `tick()` is called after every fixed step */
export function recorder(name: string, about: string, simOf: () => Simulation) {
  const rec: RunRecord = { name, about, ticks: 0, trace: [], events: [], floats: [] };
  // an event heard during a step belongs to the tick that step ends
  const now = (): number => rec.ticks + 1;

  const noteFloat = (): void => {
    const s = simOf().ball.state;
    if (s.knuckle <= 0) return;
    let ways = '';
    for (let k = 0; k < 8; k++) ways += breakWay(s.seed, k);
    const h = new Hash();
    for (let k = 0; k <= 97; k++) h.num(floatDraw(s.seed, k));
    rec.floats.push({ tick: now(), seed: bits(s.seed), knuckle: bits(s.knuckle), ways, draws: h.hex() });
  };

  const heard: Heard = {
    contact: (ev) => {
      const sim = simOf();
      rec.events.push({
        tick: now(),
        type: 'contact',
        what: `${who(sim, ev.athlete)} ${ev.kind} ${ev.grade ?? 'none'}${ev.fault ? ` fault:${ev.fault}` : ''}${ev.serve ? ` ${ev.serve}` : ''}`,
        exact: `${bits(ev.speed)} ${bits(ev.quality)} ${bits(ev.point.x)} ${bits(ev.point.y)} ${bits(ev.point.z)}`,
      });
      noteFloat();
    },
    aiContact: (a, kind, speed) => {
      rec.events.push({ tick: now(), type: 'ai', what: `${who(simOf(), a)} ${kind} ai`, exact: bits(speed) });
      noteFloat();
    },
    outcome: (o) => {
      rec.events.push({
        tick: now(),
        type: 'outcome',
        what: `${o.kind} side:${o.side} winner:${o.winner}${o.netTouch ? ' net' : ''}`,
        exact: `${bits(o.x)} ${bits(o.z)}`,
      });
    },
    ballEvent: (e) => {
      rec.events.push({ tick: now(), type: 'hit', what: e.kind, exact: `${bits(e.x)} ${bits(e.y)} ${bits(e.z)} ${bits(e.impact)}` });
    },
    floatBreak: (strength) => {
      const s = simOf().ball.state;
      const k = breakAt(s.seed, s.kt);
      rec.events.push({ tick: now(), type: 'break', what: `break ${k} ${k < 0 ? '?' : breakWay(s.seed, k)}`, exact: bits(strength) });
    },
  };

  const tick = (): void => {
    const sim = simOf();
    const b = sim.ball.state;
    const ball = new Hash();
    for (const v of [b.p, b.v, b.w]) ball.num(v.x).num(v.y).num(v.z);
    ball.num(b.knuckle).num(b.kt).num(b.seed).num(b.tapeY).num(b.tapeZ).num(b.tapeVy).num(b.tapeVz);
    ball
      .word(b.rest ? 1 : 0)
      .word(b.rod + 2)
      .word(b.onTape ? 1 : 0)
      .word(sim.ball.active ? 1 : 0);
    for (let i = 0; i < b.ant.length; i++) ball.num(b.ant[i]);
    const rest = new Hash();
    rest.num(sim.simTime).word(sim.ballLive ? 1 : 0);
    // the dice: the stream's own state, so one roll more or fewer in an engine shows at once
    rest.word((sim.rng as unknown as { s: number }).s >>> 0);
    for (const a of sim.athletes) {
      rest.num(a.pos.x).num(a.pos.y).num(a.pos.z).num(a.vel.x).num(a.vel.y).num(a.vel.z).num(a.yaw).text(a.state);
    }
    rec.trace.push(ball.hex() + rest.hex() + bits(b.p.x) + bits(b.p.y) + bits(b.p.z));
    rec.ticks++;
  };

  return { rec, heard, tick };
}
