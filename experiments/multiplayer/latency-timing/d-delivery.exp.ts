import { describe, expect, it } from 'vitest';
import { csv, f0, f1, pct, table, writeOut, type Cell } from './lib/report';

// Experiment D: on-time delivery when a guest runs ahead of the host.
//
// A model of the link, with no game code in it. A guest's clock runs `lead` ms ahead of the
// host's. It sends its commands stamped with its own tick; the host plays tick G at its own time,
// so a command for G is on time if a packet that carries it gets there before then. A packet takes
// `base + jitter` ms one way and is lost with some chance; each packet also carries the last N
// commands again. `lead = base + k`: only k matters for lateness (the base cancels), so each case
// is measured as "the k a command needed", and the base comes back in at the end.
// Writes out/d-delivery.md and out/d-delivery.csv.

const TICK = 1000 / 120;
const COMMANDS = 600_000;
const K_MS = [0, 8, 17, 25, 33, 50];
const LOSS = [0, 0.01, 0.02, 0.05];
const REPEATS = [0, 2, 4, 8];
const BASE_MS = [10, 25, 50, 75, 100];
const LIMIT = 1 / 1000;

/** a small seeded generator (mulberry32), and a normal draw from it (Box-Muller) */
function dice(seed: number): { u(): number; n(): number } {
  let s = seed >>> 0;
  const u = (): number => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { u, n: () => Math.sqrt(-2 * Math.log(Math.max(1e-12, u()))) * Math.cos(2 * Math.PI * u()) };
}

interface Link {
  id: string;
  label: string;
  /** the extra delay (ms) of the packet sent at `t` ms */
  jitter(t: number, d: ReturnType<typeof dice>): number;
  reset(): void;
}

const lognormal = (median: number, sigma: number, d: ReturnType<typeof dice>): number => median * Math.exp(sigma * d.n());

/** a stall: the link holds everything for a while and lets it all through at once */
let stallUntil = -1;
let nextStall = -1;

const LINKS: Link[] = [
  {
    id: 'wired',
    label: 'Wired: jitter log-normal, median 1 ms, sigma 0.6, each packet on its own',
    jitter: (_t, d) => lognormal(1, 0.6, d),
    reset: () => {},
  },
  {
    id: 'wifi',
    label: 'Wi-Fi: jitter log-normal, median 4 ms, sigma 1.0 (heavy tail), each packet on its own',
    jitter: (_t, d) => lognormal(4, 1.0, d),
    reset: () => {},
  },
  {
    id: 'wifi-stalls',
    label: 'Wi-Fi with stalls: the same, and on average every 4 s the link holds everything for 20 to 80 ms',
    jitter: (t, d) => {
      if (nextStall < 0) nextStall = t - 4000 * Math.log(Math.max(1e-12, d.u()));
      if (t >= nextStall) {
        stallUntil = t + 20 + 60 * d.u();
        nextStall = stallUntil - 4000 * Math.log(Math.max(1e-12, d.u()));
      }
      const own = lognormal(4, 1.0, d);
      return t < stallUntil ? stallUntil - t + own : own;
    },
    reset: () => {
      stallUntil = -1;
      nextStall = -1;
    },
  },
];

type Send = 'tick' | 'frame';

/**
 * The k each command needed: the least `lead - base` (ms) at which it would have been on time.
 * Infinity: every packet that carried it was lost.
 */
function needs(link: Link, loss: number, repeats: number, send: Send, seed: number): Float64Array {
  const d = dice(seed);
  link.reset();
  const out = new Float64Array(COMMANDS).fill(Infinity);
  // a packet every tick carries one new command; a packet every frame (60 a second) carries two
  const per = send === 'tick' ? 1 : 2;
  const packets = Math.floor(COMMANDS / per);
  for (let j = 0; j < packets; j++) {
    // the newest command a packet carries is the tick the guest's clock reads as it is sent
    const newest = j * per + (per - 1);
    const jit = link.jitter(newest * TICK, d);
    if (d.u() < loss) continue;
    for (let c = newest; c >= 0 && c > newest - per - repeats; c--) {
      // sent (newest - c) ticks after its own tick came up on the guest's clock
      const need = (newest - c) * TICK + jit;
      if (need < out[c]) out[c] = need;
    }
  }
  return out;
}

describe('D: on-time delivery when a guest runs ahead', () => {
  it('measures every case', () => {
    const out: string[] = ['# D. On-time delivery when a guest runs ahead', ''];
    out.push(
      `A model of the link only: ${COMMANDS.toLocaleString('en')} commands a case (${f0(COMMANDS / 120 / 60)} minutes of play at 120 commands a second). The guest's clock is ahead of the host's by \`lead = base + k\`. "Late": the share of commands the host did not have when it played their tick (it plays the last intent it has instead). Lateness depends on k alone, whatever the base. "Smallest k": the least whole number of ticks of k that keeps late commands under 1 in 1000.`,
      '',
    );
    const data: (string | number | null)[][] = [];
    const smallest = new Map<string, number>();
    const jit: string[] = [];
    for (const link of LINKS) {
      const d = dice(99);
      link.reset();
      const sample = Array.from({ length: 200_000 }, (_, i) => link.jitter(i * TICK, d));
      jit.push(
        `${link.label}: median ${f1(pct(sample, 50))} ms, 95% under ${f1(pct(sample, 95))}, 99% under ${f1(pct(sample, 99))}, 99.9% under ${f1(pct(sample, 99.9))} ms.`,
      );
    }
    out.push(
      'The three links:',
      '',
      ...jit.map((l) => `- ${l}`),
      '',
      'Loss is independent, packet by packet. A lost packet is not sent again; its commands ride on the next N packets.',
      '',
    );

    for (const send of ['tick', 'frame'] as Send[]) {
      for (const link of LINKS) {
        out.push(
          `## ${link.label.split(':')[0]}, a packet every ${send === 'tick' ? 'tick (120 a second)' : 'frame (60 a second, two commands each)'}`,
          '',
        );
        const rows: Cell[][] = [];
        for (const loss of LOSS)
          for (const n of REPEATS) {
            const need = needs(link, loss, n, send, 7);
            const late = K_MS.map((k) => {
              let c = 0;
              for (let i = 100; i < need.length - 100; i++) if (need[i] >= k) c++;
              return c / (need.length - 200);
            });
            // the 99.9th percentile of the k needed, up to the next whole tick
            const sorted = need.slice(100, need.length - 100).sort();
            const q = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * (1 - LIMIT)))];
            const k = Number.isFinite(q) ? Math.ceil((q + 1e-9) / TICK) * TICK : Infinity;
            smallest.set(`${link.id}|${send}|${loss}|${n}`, k);
            data.push([link.id, send, loss, n, ...late.map((x) => x.toFixed(5)), Number.isFinite(k) ? Math.round(k) : null]);
            rows.push([
              `${f0(loss * 100)}%`,
              n,
              ...late.map((x) =>
                x >= 0.0995 ? `${f0(x * 100)}%` : x >= 0.00995 ? `${(x * 100).toFixed(1)}%` : `${(x * 100).toFixed(2)}%`,
              ),
              Number.isFinite(k) ? `${f0(k)} ms` : 'none: every packet carrying a command is lost more often than that',
            ]);
          }
        out.push(table(['Loss', 'Repeats N', ...K_MS.map((k) => `Late at k = ${k} ms`), 'Smallest k for under 1 in 1000'], rows), '');
      }
    }

    // ---- what a guest then sees of other people's contacts
    out.push('## The lateness of other people’s contacts: 2 x base + k', '');
    out.push(
      'A touch the host resolves at tick T leaves at once and takes `base` (plus its own jitter, which is left out here) to reach a guest whose clock already reads T + base + k: in the guest’s timeline it is `2 x base + k` late. With the smallest k of each case, a packet every tick:',
      '',
    );
    const picks: [string, string, number, number][] = [
      ['Wired, no loss, no repeats', 'wired', 0, 0],
      ['Wired, 1% loss, last 2 repeated', 'wired', 0.01, 2],
      ['Wi-Fi, 1% loss, last 2 repeated', 'wifi', 0.01, 2],
      ['Wi-Fi, 2% loss, last 4 repeated', 'wifi', 0.02, 4],
      ['Wi-Fi, 5% loss, last 8 repeated', 'wifi', 0.05, 8],
      ['Wi-Fi with stalls, 2% loss, last 8 repeated', 'wifi-stalls', 0.02, 8],
    ];
    out.push(
      table(
        ['Link', 'k (ms)', ...BASE_MS.map((b) => `base ${b} ms (round trip ${2 * b})`)],
        picks.map(([label, id, loss, n]): Cell[] => {
          const k = smallest.get(`${id}|tick|${loss}|${n}`)!;
          return [label, f0(k), ...BASE_MS.map((b) => `${f0(2 * b + k)} ms`)];
        }),
      ),
      '',
    );
    writeOut('d-delivery.md', out.join('\n'));
    writeOut('d-delivery.csv', csv(['link', 'send', 'loss', 'repeats', ...K_MS.map((k) => `lateAtK${k}ms`), 'smallestKMs'], data));
    expect(smallest.size).toBe(LINKS.length * 2 * LOSS.length * REPEATS.length);
  });
});
