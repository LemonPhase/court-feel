// A histogram of durations in milliseconds that costs the same however long a run is: fixed
// buckets of 5 µs up to 100 ms (one more for everything beyond), with the count, the sum and the
// largest value kept exactly. Percentiles are read off the buckets, so they are right to 5 µs.

const BUCKET_MS = 0.005;
const BUCKETS = 20000;

export interface Summary {
  count: number;
  mean: number;
  p50: number;
  p90: number;
  p99: number;
  p999: number;
  max: number;
}

export class Hist {
  private readonly buckets = new Uint32Array(BUCKETS + 1);
  count = 0;
  sum = 0;
  max = 0;
  /** how many values were over each of `marks` (ms) */
  readonly over: number[];

  constructor(private readonly marks: number[] = []) {
    this.over = marks.map(() => 0);
  }

  add(ms: number): void {
    const v = ms < 0 ? 0 : ms;
    const b = Math.min(BUCKETS, Math.floor(v / BUCKET_MS));
    this.buckets[b]++;
    this.count++;
    this.sum += ms;
    if (ms > this.max) this.max = ms;
    for (let i = 0; i < this.marks.length; i++) if (ms > this.marks[i]) this.over[i]++;
  }

  reset(): void {
    this.buckets.fill(0);
    this.count = 0;
    this.sum = 0;
    this.max = 0;
    this.over.fill(0);
  }

  /** the value below which `p` of the samples lie (the upper edge of its bucket) */
  percentile(p: number): number {
    if (!this.count) return 0;
    const want = Math.ceil(p * this.count);
    let seen = 0;
    for (let b = 0; b <= BUCKETS; b++) {
      seen += this.buckets[b];
      if (seen >= want) return b === BUCKETS ? this.max : Math.min(this.max, (b + 1) * BUCKET_MS);
    }
    return this.max;
  }

  /** add another histogram's samples to this one (the threads of one server are summed) */
  merge(other: HistData): void {
    for (let b = 0; b <= BUCKETS; b++) this.buckets[b] += other.buckets[b];
    this.count += other.count;
    this.sum += other.sum;
    this.max = Math.max(this.max, other.max);
    for (let i = 0; i < this.over.length; i++) this.over[i] += other.over[i] ?? 0;
  }

  /** what crosses a thread boundary */
  data(): HistData {
    return { buckets: this.buckets, count: this.count, sum: this.sum, max: this.max, over: this.over };
  }

  summary(): Summary {
    return {
      count: this.count,
      mean: this.count ? this.sum / this.count : 0,
      p50: this.percentile(0.5),
      p90: this.percentile(0.9),
      p99: this.percentile(0.99),
      p999: this.percentile(0.999),
      max: this.max,
    };
  }
}

export interface HistData {
  buckets: Uint32Array;
  count: number;
  sum: number;
  max: number;
  over: number[];
}
