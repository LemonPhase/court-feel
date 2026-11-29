// How many inputs a host goes without when packets are lost, for each amount of redundancy: the
// analysis, and a run of it over the in-memory loopback on a clock of its own (hours of play in seconds).
import { encodeInput, peekInput } from '../codec.ts';
import { loopbackPair } from '../transport.ts';

export const REDUNDANCIES = [0, 2, 4, 8];
const IDLE = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  steering: false,
  helped: true,
  yaw: 0,
  pitch: 0,
  firstPerson: false,
  pressed: [],
  released: [],
  held: [],
  keys: [],
};

/** collects when each tick's intent first reached the host, for each redundancy at once (a packet read as if it carried only its first 1 + N intents) */
export class Arrivals {
  constructor(ticks, redundancies = REDUNDANCIES) {
    this.ticks = ticks;
    this.redundancies = redundancies;
    this.first = redundancies.map(() => new Float64Array(ticks + 1).fill(Infinity));
  }

  /** a packet whose newest intent is `tick`, carrying `count`, was handed over at `at` */
  packet(tick, count, at) {
    for (let k = 0; k < count && tick - k >= 1; k++) {
      for (let n = 0; n < this.first.length; n++) {
        if (k > this.redundancies[n]) continue;
        const first = this.first[n];
        if (at < first[tick - k]) first[tick - k] = at;
      }
    }
  }

  /**
   * For each redundancy: the share of ticks whose intent never came, and how long the ones that came
   * took from `made(tick)` (ms), sorted. The last few ticks are left out: packets that would have
   * carried them again were never sent.
   */
  result(made) {
    const last = this.ticks - 64;
    return this.first.map((first) => {
      let missed = 0;
      const waits = [];
      for (let t = 1; t <= last; t++) {
        if (first[t] === Infinity) missed++;
        else if (made) waits.push(first[t] - made(t));
      }
      waits.sort((a, b) => a - b);
      const q = (p) => waits[Math.min(waits.length - 1, Math.floor(waits.length * p))];
      return {
        missed: missed / last,
        missedCount: missed,
        ticks: last,
        p50: q(0.5),
        p99: q(0.99),
        p999: q(0.999),
        max: waits[waits.length - 1],
      };
    });
  }
}

/**
 * A guest sending real input packets to a host over the loopback, the host's receiving impaired by
 * `cfg`, for `ticks` ticks of a 120 Hz simulation, a packet every `ticksPerPacket`. Each packet
 * carries the most intents any of `redundancies` asks for, and is judged as each of them.
 * `drop(packetNumber)`: lose these packets outright, whatever `cfg` says (for scripted bursts).
 */
export function simulate({ cfg, ticks, ticksPerPacket = 1, drop = null, redundancies = REDUNDANCIES }) {
  let now = 0;
  const [guest, host] = loopbackPair(() => now);
  host.impair(cfg, false);
  const arrivals = new Arrivals(ticks, redundancies);
  host.onDatagram = (bytes) => {
    const { tick, count } = peekInput(bytes);
    arrivals.packet(tick, count, host.arrivedAt);
  };
  const intents = new Array(Math.max(...redundancies) + 1).fill(IDLE);
  const period = 1000 / 120;
  let packets = 0;
  for (let tick = 1; tick <= ticks; tick++) {
    now = tick * period;
    if (tick % ticksPerPacket === 0 && !drop?.(packets++)) guest.sendDatagram(encodeInput({ seat: 1, tick, ackTick: 0, intents }));
    host.poll(now);
  }
  host.poll(Infinity);
  // an intent is made on its tick and waits for the next packet
  return arrivals.result((t) => t * period);
}
