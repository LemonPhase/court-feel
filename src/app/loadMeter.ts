import { LOAD_METER } from '../config';

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/**
 * How long the graphics card takes over a frame (`LOAD_METER`). Where the browser reports the card's own
 * time, that. Elsewhere a stopwatch from the first draw to the moment the card is done, which one read of a
 * drawn pixel waits for (the processor's time to hand the frame over is in it: where that is the longer of the two, it is
 * what fills the frame). A browser that rounds its clock to 1 ms does not matter: the readings start
 * anywhere in a tick, so their mean is right.
 */
export class LoadMeter {
  private readonly ext: TimerExt | null;
  private readonly waiting: WebGLQuery[] = [];
  private readonly readings: number[] = [];
  private readonly pixel = new Uint8Array(4);
  private frames = 0;
  private timing: 'card' | 'stopwatch' | null = null;
  private from = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
  }

  /** a frame is about to be drawn. `calm`: nothing the player times hangs on it, so the page may wait for the card */
  begin(calm: boolean): void {
    this.timing = null;
    const every = this.ext || this.readings.length < LOAD_METER.least ? LOAD_METER.every : LOAD_METER.seldom;
    if (this.frames++ % every) return;
    if (this.ext) {
      if (this.waiting.length >= LOAD_METER.waiting) return;
      const q = this.gl.createQuery();
      // (the graphics context is lost)
      if (!q) return;
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
      this.waiting.push(q);
      this.timing = 'card';
    } else if (calm) {
      this.from = this.now();
      this.timing = 'stopwatch';
    }
  }

  /** the frame has been handed over */
  end(): void {
    if (this.timing === 'card') this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
    if (this.timing === 'stopwatch') {
      this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, this.pixel);
      this.keep(this.now() - this.from);
    }
    this.timing = null;
    if (this.waiting.length) this.collect();
  }

  private collect(): void {
    const { gl } = this;
    // the card was interrupted (it slept, or changed speed on the way): these answers mean nothing
    if (gl.getParameter(this.ext!.GPU_DISJOINT_EXT)) return this.drop();
    while (this.waiting.length && gl.getQueryParameter(this.waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.waiting.shift()!;
      this.keep((gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6);
      gl.deleteQuery(q);
    }
  }

  private keep(ms: number): void {
    this.readings.push(ms);
    if (this.readings.length > LOAD_METER.keep) this.readings.shift();
  }

  private drop(): void {
    for (const q of this.waiting.splice(0)) this.gl.deleteQuery(q);
  }

  /** the picture has changed: what was read before says nothing about it */
  reset(): void {
    this.drop();
    this.readings.length = 0;
  }

  /** ms a frame, the slowest and fastest quarter left out (null: too few readings yet) */
  get ms(): number | null {
    const n = this.readings.length;
    if (n < LOAD_METER.least) return null;
    const cut = n >> 2;
    const middle = [...this.readings].sort((a, b) => a - b).slice(cut, n - cut);
    return middle.reduce((sum, v) => sum + v, 0) / middle.length;
  }
}
