import { breakWay, Hash } from './record';

// The raw functions, one at a time: a million arguments from a seeded stream, in the ranges the
// game asks for, and what the engine answers. Every answer's last four bits are kept (one hex digit
// each), so a second engine's answers can be compared one by one; the whole 64 bits of every answer
// go into one hash, so nothing a digit could miss goes unseen.

export const MATH_N = 1_000_000;

/** mulberry32, as the game's `Rng`: whole-number arithmetic only, so the arguments are the same bits in every engine */
function stream(seed: number): () => number {
  let s = seed >>> 0;
  const next32 = (): number => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  // 53 random bits: every step is exact in a float64
  return () => ((next32() >>> 5) * 67108864 + (next32() >>> 6)) / 9007199254740992;
}

interface MathCase {
  name: string;
  /** what the arguments are, in words */
  range: string;
  call(u: () => number): number;
}

const span = (u: () => number, lo: number, hi: number): number => lo + (hi - lo) * u();
const TAU = Math.PI * 2;

export const MATH_CASES: MathCase[] = [
  { name: 'sin', range: 'angle in -2π..2π', call: (u) => Math.sin(span(u, -TAU, TAU)) },
  { name: 'cos', range: 'angle in -2π..2π', call: (u) => Math.cos(span(u, -TAU, TAU)) },
  {
    name: 'sin (float hash)',
    range: "seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw",
    call: (u) => Math.sin(span(u, 0, 1000) * 127.1 + Math.floor(u() * 98) * 311.7 + 0.5),
  },
  {
    // not a Math function: what the game does with that sine. The answer is 1 plus 0, 1 or 2 units in the last place for down, left, right
    name: 'float break way (D/L/R)',
    range: 'seed in 0..1000, break 0..23: which way the break goes',
    call: (u) => 1 + 'DLR'.indexOf(breakWay(span(u, 0, 1000), Math.floor(u() * 24))) * Number.EPSILON,
  },
  { name: 'tan', range: '-1.5..1.5', call: (u) => Math.tan(span(u, -1.5, 1.5)) },
  { name: 'exp', range: '-10..2 (damping: -rate*dt)', call: (u) => Math.exp(span(u, -10, 2)) },
  { name: 'log', range: '0..100', call: (u) => Math.log(span(u, 1e-9, 100)) },
  { name: 'pow', range: 'base 0..20, exponent -2..4', call: (u) => Math.pow(span(u, 1e-9, 20), span(u, -2, 4)) },
  { name: 'pow(x, 3)', range: 'base 0..1 (the easing curves)', call: (u) => Math.pow(u(), 3) },
  { name: 'atan2', range: 'y, x in -20..20', call: (u) => Math.atan2(span(u, -20, 20), span(u, -20, 20)) },
  { name: 'acos', range: '-1..1', call: (u) => Math.acos(span(u, -1, 1)) },
  { name: 'asin', range: '-1..1', call: (u) => Math.asin(span(u, -1, 1)) },
  { name: 'hypot (2 args)', range: 'each in -30..30', call: (u) => Math.hypot(span(u, -30, 30), span(u, -30, 30)) },
  { name: 'hypot (3 args)', range: 'each in -30..30', call: (u) => Math.hypot(span(u, -30, 30), span(u, -30, 30), span(u, -30, 30)) },
  { name: 'cosh', range: '-5..5', call: (u) => Math.cosh(span(u, -5, 5)) },
  { name: 'sinh', range: '-5..5', call: (u) => Math.sinh(span(u, -5, 5)) },
  { name: 'sqrt', range: '0..1000', call: (u) => Math.sqrt(span(u, 0, 1000)) },
  // not a Math function: the arithmetic every engine must do the same, as a control
  {
    name: 'a*b + c/d (control)',
    range: 'each in -30..30',
    call: (u) => span(u, -30, 30) * span(u, -30, 30) + span(u, -30, 30) / span(u, 1, 30),
  },
];

const HEX = '0123456789abcdef';
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

export interface MathRecord {
  name: string;
  range: string;
  n: number;
  /** all 64 bits of every answer, hashed */
  hash: string;
  /** the last four bits of every answer, one hex digit each */
  low: string;
}

export function mathRun(name: string): MathRecord {
  const c = MATH_CASES.find((m) => m.name === name);
  if (!c) throw new Error(`no such function: ${name}`);
  const u = stream(20261129);
  const h = new Hash();
  const parts: string[] = [];
  let part = '';
  for (let i = 0; i < MATH_N; i++) {
    const y = c.call(u);
    h.num(y);
    f64[0] = y;
    part += HEX[u32[0] & 15];
    if (part.length === 1000) {
      parts.push(part);
      part = '';
    }
  }
  parts.push(part);
  return { name: c.name, range: c.range, n: MATH_N, hash: h.hex(), low: parts.join('') };
}
