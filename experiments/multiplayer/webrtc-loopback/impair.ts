/**
 * An application-level network impairment: delay, jitter and loss applied to packets as they are
 * received. It is pure (it keeps no clock and no timer of its own: the caller says what time it is),
 * so the same shim runs in the test page against real data channels and in Node against the
 * in-memory loopback at any speed. `Transport.impair` (transport.ts) is where it is plugged in.
 */

export interface ImpairConfig {
  /** one-way delay added to every packet (ms) */
  delayMs: number;
  /** each packet's delay is moved by a uniform draw in -jitterMs..+jitterMs, so packets reorder */
  jitterMs: number;
  /** fraction of packets dropped, 0..1 */
  loss: number;
  /**
   * Mean length of a run of lost packets. 1 or absent: every packet is dropped on its own draw.
   * Above 1: losses come in bursts (a two-state Gilbert-Elliott chain) with the same overall `loss`.
   */
  burst?: number;
  /** the same seed drops the same packets */
  seed?: number;
}

/** mulberry32: a small seeded generator, 0..1 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Impairment {
  readonly cfg: ImpairConfig;
  private readonly rand: () => number;
  private inBurst = false;
  dropped = 0;
  passed = 0;

  constructor(cfg: ImpairConfig) {
    this.cfg = cfg;
    this.rand = seededRandom(cfg.seed ?? 1);
  }

  /** is this packet lost? */
  private lose(): boolean {
    const { loss, burst = 1 } = this.cfg;
    if (loss <= 0) return false;
    if (burst <= 1) return this.rand() < loss;
    // leave a burst with chance 1/burst; enter one often enough that `loss` of all packets are in one
    const leave = 1 / burst;
    const enter = (loss * leave) / (1 - loss);
    this.inBurst = this.inBurst ? this.rand() >= leave : this.rand() < enter;
    return this.inBurst;
  }

  /** a packet arrived at `now` (ms): when it should be handed on, or null when it is lost */
  schedule(now: number): number | null {
    if (this.lose()) {
      this.dropped++;
      return null;
    }
    this.passed++;
    return now + this.delay();
  }

  /** the delay of one packet that is not lost (ms) */
  delay(): number {
    const { delayMs, jitterMs } = this.cfg;
    return Math.max(0, delayMs + (jitterMs > 0 ? (this.rand() * 2 - 1) * jitterMs : 0));
  }
}

/** packets waiting for their time, handed over in the order they fall due */
export class DelayLine<T> {
  private readonly due: number[] = [];
  private readonly items: T[] = [];

  get size(): number {
    return this.due.length;
  }

  /** when the next one falls due, or Infinity */
  get next(): number {
    return this.due.length ? this.due[0] : Infinity;
  }

  push(due: number, item: T): void {
    // after everything due at the same time or before: equal times keep their order
    let lo = 0;
    let hi = this.due.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.due[mid] <= due) lo = mid + 1;
      else hi = mid;
    }
    this.due.splice(lo, 0, due);
    this.items.splice(lo, 0, item);
  }

  /** hand each packet due by `now` to `fn`, with the time it fell due */
  release(now: number, fn: (item: T, due: number) => void): void {
    let n = 0;
    while (n < this.due.length && this.due[n] <= now) n++;
    if (!n) return;
    const due = this.due.splice(0, n);
    const items = this.items.splice(0, n);
    for (let k = 0; k < n; k++) fn(items[k], due[k]);
  }
}
