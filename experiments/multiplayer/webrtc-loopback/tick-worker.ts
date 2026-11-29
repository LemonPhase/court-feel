/**
 * A Worker that keeps time for the page: it posts a tick at a steady rate, and, when it is handed a
 * data channel of its own, sends on it without the main thread taking part.
 */

interface Scope {
  postMessage(message: unknown): void;
  onmessage: ((e: MessageEvent<Command>) => void) | null;
}

export type TickMode = 'interval' | 'timeout' | 'atomics';
export type Command =
  /** `quiet`: tick without telling the page (when the worker sends by itself). `flag`: the stop flag of the atomics mode */
  | { cmd: 'start'; mode: TickMode; hz: number; quiet?: boolean; flag?: Int32Array }
  | { cmd: 'channel'; channel: RTCDataChannel; stream: number }
  | { cmd: 'stop' };
/** what the worker posts: a tick's number, or at the end every tick's time (ms since the epoch) */
export type Report = number | { times: number[]; sent: number; channelState: string | null };

const scope = self as unknown as Scope;
const wall = (): number => performance.timeOrigin + performance.now();

let channel: RTCDataChannel | null = null;
let stream = 0;
let sent = 0;
let quiet = false;
let stop: (() => void) | null = null;
const times: number[] = [];

function tick(): void {
  const now = wall();
  times.push(now);
  if (channel?.readyState === 'open') {
    // the same 16 bytes as the page's own streams: stream id, sequence, send time
    const out = new Uint8Array(16);
    const v = new DataView(out.buffer);
    v.setUint8(0, stream);
    v.setUint32(4, sent++, true);
    v.setFloat64(8, now, true);
    channel.send(out);
  }
  if (!quiet) scope.postMessage(times.length);
}

function report(): void {
  stop?.();
  stop = null;
  const out: Report = { times: times.splice(0), sent, channelState: channel?.readyState ?? null };
  scope.postMessage(out);
}

scope.onmessage = (e) => {
  const m = e.data;
  if (m.cmd === 'channel') {
    channel = m.channel;
    stream = m.stream;
  } else if (m.cmd === 'stop') report();
  else if (m.cmd === 'start') {
    quiet = !!m.quiet;
    const period = 1000 / m.hz;
    if (m.mode === 'interval') {
      const id = setInterval(tick, period);
      stop = () => clearInterval(id);
    } else if (m.mode === 'timeout') {
      // each timer aims at its tick's own time (t0 + k periods), so a late one does not push the rest back
      const t0 = performance.now();
      let k = 1;
      let id: ReturnType<typeof setTimeout>;
      const arm = (): void => {
        id = setTimeout(
          () => {
            tick();
            k = Math.max(k + 1, Math.floor((performance.now() - t0) / period) + 1);
            arm();
          },
          // a timer's delay is cut to whole milliseconds: round up, or the tick comes early
          Math.ceil(t0 + k * period - performance.now()),
        );
      };
      arm();
      stop = () => clearTimeout(id);
    } else {
      // sleep on a shared flag to each tick's time: no timer at all. The page raises the flag to stop it
      const flag = m.flag!;
      const t0 = performance.now();
      for (let n = 1; Atomics.load(flag, 0) === 0; n++) {
        const wait = t0 + n * period - performance.now();
        if (wait > 0) Atomics.wait(flag, 0, 0, wait);
        if (Atomics.load(flag, 0) === 0) tick();
      }
      report();
    }
  }
};
