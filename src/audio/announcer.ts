import type { BigPointKind } from '../game/bigPoint';

/**
 * The hall's announcer: three calls spoken by a small formant synthesiser, a voice made of numbers and
 * no recording (docs/adr/0001). A buzz (the vocal folds) and a hiss (the breath) go through four
 * resonances (the mouth), which glide from one sound of the word to the next.
 *
 * Turned down: the browser's own speech (`speechSynthesis`): another voice on every device, none on
 * some, no way through the hall's reverb, and it starts when it likes.
 */

/** one sound of a word */
interface Phone {
  /** how long (s) */
  d: number;
  /** the mouth's first three resonances (Hz), here and, for a diphthong, at its end */
  f: readonly [number, number, number];
  to?: readonly [number, number, number];
  /** how loud the voice is in it (0..1) */
  v: number;
  /** a hiss: how loud, round what frequency and how wide (Hz) */
  n?: readonly [number, number, number];
  /** how long the mouth takes to get here from the sound before (s) */
  g?: number;
}

const HUSH: readonly [number, number, number] = [300, 1100, 2400];
/** the tongue's stops: silence, then a short burst */
const stop = (d: number, burst: readonly [number, number, number], at: Phone['f']): Phone[] => [
  { d, f: at, v: 0, g: 0.02 },
  { d: 0.028, f: at, v: 0, n: burst, g: 0.01 },
];

const BLOCK_WORD: Phone[] = [
  { d: 0.05, f: [220, 800, 2200], v: 0.16, g: 0.02 },
  { d: 0.012, f: [250, 850, 2200], v: 0.4, n: [0.25, 700, 600], g: 0.005 },
  { d: 0.075, f: [360, 950, 2700], v: 0.55, g: 0.02 },
  { d: 0.3, f: [740, 1120, 2500], v: 1, g: 0.05 },
  { d: 0.035, f: [560, 1450, 2300], v: 0.7, g: 0.035 },
  ...stop(0.06, [0.8, 1700, 700], [400, 1700, 2300]),
  { d: 0.06, f: HUSH, v: 0, n: [0.18, 1700, 1400], g: 0.02 },
];

export const CALLS: Record<BigPointKind, readonly Phone[]> = {
  // "ACE!"
  ace: [
    { d: 0.26, f: [410, 2060, 2600], v: 1, g: 0.01 },
    { d: 0.2, f: [390, 2120, 2650], to: [320, 2430, 2950], v: 1, g: 0.04 },
    { d: 0.22, f: [320, 1900, 2700], v: 0, n: [0.2, 6300, 2400], g: 0.03 },
  ],
  // "MONSTER BLOCK!"
  monsterBlock: [
    { d: 0.09, f: [260, 1050, 2200], v: 0.4, g: 0.02 },
    { d: 0.17, f: [740, 1150, 2450], v: 1, g: 0.03 },
    { d: 0.07, f: [280, 1600, 2600], v: 0.42, g: 0.03 },
    { d: 0.1, f: [300, 1750, 2600], v: 0, n: [0.45, 6300, 2400], g: 0.02 },
    ...stop(0.035, [0.6, 4200, 2200], [350, 1750, 2600]),
    { d: 0.17, f: [480, 1330, 1680], v: 0.9, g: 0.03 },
    ...BLOCK_WORD,
  ],
  // "MEGA SPIKE!"
  megaSpike: [
    { d: 0.08, f: [260, 1050, 2200], v: 0.4, g: 0.02 },
    { d: 0.15, f: [550, 1800, 2500], v: 1, g: 0.03 },
    { d: 0.045, f: [260, 2050, 2350], v: 0.16, g: 0.03 },
    { d: 0.018, f: [300, 2000, 2350], v: 0.3, n: [0.4, 2100, 900], g: 0.01 },
    { d: 0.12, f: [640, 1220, 2500], v: 0.85, g: 0.035 },
    { d: 0.13, f: [310, 1500, 2500], v: 0, n: [0.45, 6300, 2400], g: 0.02 },
    ...stop(0.05, [0.35, 900, 900], [350, 900, 2300]),
    { d: 0.18, f: [760, 1220, 2500], v: 1, g: 0.03 },
    { d: 0.14, f: [700, 1350, 2500], to: [380, 2100, 2750], v: 0.95, g: 0.04 },
    ...stop(0.06, [0.8, 2500, 900], [330, 2150, 2700]),
    { d: 0.06, f: HUSH, v: 0, n: [0.18, 2300, 1600], g: 0.02 },
  ],
};

/** the voices that speak together: a big man, and two behind him a little off his pitch, so it fills a hall */
const VOICES = [
  { pitch: 1, late: 0, gain: 1 },
  { pitch: 0.985, late: 0.011, gain: 0.45 },
  { pitch: 1.017, late: 0.019, gain: 0.4 },
];
/** the pitch over a call (Hz): up into it, then falling off it, as a shout does */
const PITCH = { start: 118, peak: 142, end: 88, peakAt: 0.3 };
/** how wide each resonance is (Hz), and the fixed fourth one */
const WIDTH = [85, 105, 150, 230];
const FOURTH = 3500;
/** the loudest sample of a finished call */
const PEAK = 0.9;

/** the second word of a two-word call starts this long after the first (s): the music lands on it */
export const SECOND_WORD: Record<BigPointKind, number> = { ace: 0, monsterBlock: 0.725, megaSpike: 0.62 };

/** how long a call is (s), its hall-filling voices included */
export const callLength = (kind: BigPointKind): number =>
  CALLS[kind].reduce((t, p) => t + p.d, 0) + Math.max(...VOICES.map((v) => v.late)) + 0.02;

/** a two-pole resonance whose centre can move */
class Resonance {
  private a = 1;
  private b = 0;
  private c = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(private readonly rate: number) {}

  tune(f: number, width: number): void {
    const r = Math.exp((-Math.PI * width) / this.rate);
    this.c = -r * r;
    this.b = 2 * r * Math.cos((2 * Math.PI * f) / this.rate);
    this.a = 1 - this.b - this.c;
  }

  step(x: number): number {
    const y = this.a * x + this.b * this.y1 + this.c * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** one voice's call, at `rate` samples a second. The hiss is the same every time */
function voice(phones: readonly Phone[], rate: number, pitch: number): Float32Array {
  const total = phones.reduce((t, p) => t + p.d, 0);
  const out = new Float32Array(Math.ceil(total * rate));
  const mouth = WIDTH.map(() => new Resonance(rate));
  const hiss = new Resonance(rate);
  mouth[3].tune(FOURTH, WIDTH[3]);
  let seed = 1;
  let phase = 0;
  let glow = 0;
  let last = 0;
  let volume = 0;
  let breath = 0;
  let i = 0;
  let from = phones[0].f as readonly number[];
  for (const p of phones) {
    const n = Math.round(p.d * rate);
    const glide = Math.max(1, (p.g ?? 0.03) * rate);
    if (p.n) hiss.tune(p.n[1], p.n[2]);
    const now = [0, 0, 0];
    for (let k = 0; k < n && i < out.length; k++, i++) {
      // the mouth moves every 16 samples: it is slower than that
      if (k % 16 === 0) {
        const w = Math.min(1, k / glide);
        const along = p.to ? k / n : 0;
        for (let j = 0; j < 3; j++) {
          const here = p.f[j] + ((p.to?.[j] ?? p.f[j]) - p.f[j]) * along;
          now[j] = from[j] + (here - from[j]) * w;
          mouth[j].tune(now[j], WIDTH[j]);
        }
      }
      const t = i / out.length;
      const f0 =
        t < PITCH.peakAt
          ? PITCH.start + (PITCH.peak - PITCH.start) * (t / PITCH.peakAt)
          : PITCH.peak + (PITCH.end - PITCH.peak) * ((t - PITCH.peakAt) / (1 - PITCH.peakAt));
      phase += (f0 * pitch) / rate;
      if (phase >= 1) phase -= 1;
      // the vocal folds: they open slowly and snap shut (the snap is what rings the mouth)
      const open =
        phase < 0.4 ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.4)) : phase < 0.56 ? Math.cos(((phase - 0.4) / 0.16) * (Math.PI / 2)) : 0;
      const push = open - glow;
      glow = open;
      seed = (seed * 16807) % 2147483647;
      const noise = (seed / 2147483647) * 2 - 1;
      // (a sound comes and goes over a few milliseconds: no clicks)
      volume += (p.v - volume) * (90 / rate) * 4;
      breath += ((p.n?.[0] ?? 0) - breath) * (250 / rate) * 4;
      let x = (push * 14 + noise * 0.03) * volume;
      for (const m of mouth) x = m.step(x);
      const h = hiss.step(noise * breath) * 1.6;
      // the lips let the high end out better than the low
      const y = x + h;
      out[i] = y - 0.6 * last;
      last = y;
    }
    from = now;
  }
  return out;
}

/** the announcer's call as samples, -1..1 */
export function speak(kind: BigPointKind, rate: number): Float32Array {
  const out = new Float32Array(Math.ceil(callLength(kind) * rate));
  for (const v of VOICES) {
    const one = voice(CALLS[kind], rate, v.pitch);
    const at = Math.round(v.late * rate);
    for (let i = 0; i < one.length && at + i < out.length; i++) out[at + i] += one[i] * v.gain;
  }
  // (through a hall's speakers turned up: the peaks round off, and the word comes forward)
  let top = 0;
  for (const s of out) top = Math.max(top, Math.abs(s));
  for (let i = 0; i < out.length; i++) out[i] = (PEAK * Math.tanh((2.2 * out[i]) / top)) / Math.tanh(2.2);
  return out;
}
