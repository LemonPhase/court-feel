/**
 * The test page's side of the spike. The runner (run.mjs) opens this page twice, as host and as
 * guest, relays their handshake, and calls the functions on `window.spike` to make traffic and
 * read back what was measured. Raw samples go back to the runner: the statistics are done there.
 *
 * Opened by hand with ?room=<name>&role=host|guest it connects through the runner's little
 * mailbox (`node run.mjs serve`) and shows the background-tab counters live, for a real device.
 */
import type { Intent } from '../../../src/game/intent.ts';
import { encodeContact, encodeInput, encodeSnapshot, type AthletePose, type Snapshot } from './codec.ts';
import { Impairment, type ImpairConfig } from './impair.ts';
import type { Command, Report, TickMode } from './tick-worker.ts';
import { openWebRtc, type WebRtcLink } from './transport.ts';

export type Driver = 'interval' | 'timeout' | 'raf' | 'worker-interval' | 'worker-timeout' | 'worker-atomics';

declare global {
  interface Window {
    spike: typeof spike;
    /** the runner's relay to the other page */
    sendSignal?: (msg: string) => Promise<void>;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** a clock both pages and their workers share (ms since the epoch): each one's own `performance.now()` starts somewhere else */
const wall = (): number => performance.timeOrigin + performance.now();

// ---------------------------------------------------------------------------------------------
// the link

let link: WebRtcLink | null = null;
let startedAt = 0;
let marks: [string, number][] = [];

const need = (): WebRtcLink => {
  if (!link) throw new Error('not connected');
  return link;
};

function start(opts: { host: boolean; send?: (msg: string) => void; iceServers?: RTCIceServer[] }): void {
  startedAt = performance.now();
  marks = [];
  link = openWebRtc({
    host: opts.host,
    send: opts.send ?? ((m) => void window.sendSignal!(m)),
    iceServers: opts.iceServers,
    mark: (step) => marks.push([step, +(performance.now() - startedAt).toFixed(2)]),
  });
}

type Stats = Record<string, Record<string, number | string | boolean | undefined>>;

/** the few numbers of `getStats` this spike reads: the wire's packet and byte counts, and each channel's */
async function wireStats(): Promise<{
  packetsSent: number;
  packetsReceived: number;
  bytesSent: number;
  bytesReceived: number;
  stunRttMs: number | null;
  /** the DTLS version (as the browser reports it, in hex) and cipher of the link */
  dtls: string;
  local: string;
  remote: string;
  channels: Record<string, { messagesSent: number; bytesSent: number; messagesReceived: number; bytesReceived: number }>;
}> {
  const report = await need().pc.getStats();
  const all: Stats = {};
  report.forEach((s: Record<string, number | string | boolean | undefined>) => (all[s.id as string] = s));
  const list = Object.values(all);
  const transport = list.find((s) => s.type === 'transport') ?? {};
  const pair = all[transport.selectedCandidatePairId as string] ?? {};
  const describe = (id: unknown): string => {
    const c = all[id as string];
    return c ? `${c.candidateType} ${c.protocol} ${c.address}:${c.port}` : '?';
  };
  const channels: Record<string, { messagesSent: number; bytesSent: number; messagesReceived: number; bytesReceived: number }> = {};
  for (const s of list)
    if (s.type === 'data-channel')
      channels[s.label as string] = {
        messagesSent: s.messagesSent as number,
        bytesSent: s.bytesSent as number,
        messagesReceived: s.messagesReceived as number,
        bytesReceived: s.bytesReceived as number,
      };
  return {
    packetsSent: transport.packetsSent as number,
    packetsReceived: transport.packetsReceived as number,
    bytesSent: transport.bytesSent as number,
    bytesReceived: transport.bytesReceived as number,
    stunRttMs: typeof pair.currentRoundTripTime === 'number' ? pair.currentRoundTripTime * 1000 : null,
    dtls: `${transport.tlsVersion} ${transport.dtlsCipher}`,
    local: describe(pair.localCandidateId),
    remote: describe(pair.remoteCandidateId),
    channels,
  };
}

/** resolves when both channels are open: how long it took from `start`, each step on the way, and the addresses offered and in use */
async function opened(): Promise<{ ms: number; marks: [string, number][]; local: string; remote: string; offered: string[] }> {
  const l = need();
  await l.opened;
  const ms = +(performance.now() - startedAt).toFixed(2);
  const { local, remote } = await wireStats();
  // this side's own candidates, as it described them to the other: "<protocol> <address> <type>"
  const offered = [...(l.pc.localDescription?.sdp ?? '').matchAll(/^a=candidate:\S+ \d+ (\S+) \d+ (\S+) \d+ typ (\S+)/gm)].map(
    (m) => `${m[1]} ${m[2]} ${m[3]}`,
  );
  return { ms, marks, local, remote, offered };
}

// ---------------------------------------------------------------------------------------------
// tickers: the ways a page can be woken at a steady rate

function workerTicker(mode: TickMode, hz: number, tick: () => void): () => Promise<number[]> {
  const worker = new Worker('./dist/tick-worker.js', { type: 'module' });
  const flag = mode === 'atomics' ? new Int32Array(new SharedArrayBuffer(4)) : undefined;
  let done: (times: number[]) => void;
  const finished = new Promise<number[]>((r) => (done = r));
  worker.onmessage = (e: MessageEvent<Report>) => {
    if (typeof e.data === 'number') return tick();
    done(e.data.times);
    worker.terminate();
  };
  worker.postMessage({ cmd: 'start', mode, hz, flag } satisfies Command);
  return () => {
    if (flag) {
      Atomics.store(flag, 0, 1);
      Atomics.notify(flag, 0);
    } else worker.postMessage({ cmd: 'stop' } satisfies Command);
    return finished;
  };
}

/** call `tick` at `hz`. The returned function stops it (for a worker, it resolves to the worker's own tick times) */
function startTicker(driver: Driver, hz: number, tick: () => void): () => Promise<number[]> {
  const period = 1000 / hz;
  const none = Promise.resolve([]);
  if (driver === 'interval') {
    const id = setInterval(tick, period);
    return () => (clearInterval(id), none);
  }
  if (driver === 'timeout') {
    // each timer aims at its tick's own time (t0 + k periods), as the worker's does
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
        Math.ceil(t0 + k * period - performance.now()),
      );
    };
    arm();
    return () => (clearTimeout(id), none);
  }
  if (driver === 'raf') {
    // a frame owes every tick that has fallen due since the last one
    const t0 = performance.now();
    let k = 1;
    let id = 0;
    const frame = (): void => {
      for (; t0 + k * period <= performance.now(); k++) tick();
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => (cancelAnimationFrame(id), none);
  }
  return workerTicker(driver.slice(7) as TickMode, hz, tick);
}

/** keep the main thread busy for `ms` of every frame, as drawing the game would */
function startLoad(ms: number): () => void {
  if (ms <= 0) return () => {};
  let id = 0;
  const frame = (): void => {
    const until = performance.now() + ms;
    while (performance.now() < until);
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}

/** the time of every tick a driver gives the main thread (and, for a worker, the time the worker made it) */
async function cadence(opts: {
  driver: Driver;
  hz: number;
  durationMs: number;
  loadMs?: number;
}): Promise<{ main: number[]; worker: number[]; isolated: boolean }> {
  const main: number[] = [];
  const unload = startLoad(opts.loadMs ?? 0);
  const stop = startTicker(opts.driver, opts.hz, () => main.push(wall()));
  await sleep(opts.durationMs);
  const worker = await stop();
  unload();
  return { main, worker, isolated: crossOriginIsolated };
}

// ---------------------------------------------------------------------------------------------
// a third channel that a Worker owns: the main thread takes no part in its sends

const WORKER_CHANNEL = { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 } as const;
const STREAM_MAIN = 0x21;
const STREAM_VIA_WORKER = 0x22;
const STREAM_WORKER_OWNED = 0x23;

/** arrivals of the 16-byte stream packets (stream id, sequence, send time), by stream */
const arrivals: Record<number, { seq: number[]; sent: number[]; at: number[] }> = {};

function noteStream(bytes: Uint8Array): void {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const a = (arrivals[bytes[0]] ??= { seq: [], sent: [], at: [] });
  a.seq.push(v.getUint32(4, true));
  a.sent.push(v.getFloat64(8, true));
  a.at.push(wall());
}

function streamPacket(stream: number, seq: number): Uint8Array {
  const out = new Uint8Array(16);
  const v = new DataView(out.buffer);
  v.setUint8(0, stream);
  v.setUint32(4, seq, true);
  v.setFloat64(8, wall(), true);
  return out;
}

/** the receiving side: note every stream packet, on the unreliable channel and on the worker's */
function recordStreams(): void {
  for (const k of Object.keys(arrivals)) delete arrivals[+k];
  const l = need();
  l.transport.onDatagram = noteStream;
  const ch = l.pc.createDataChannel('worker', WORKER_CHANNEL);
  ch.binaryType = 'arraybuffer';
  ch.onmessage = (e: MessageEvent<ArrayBuffer>) => noteStream(new Uint8Array(e.data));
}

const streams = (): typeof arrivals => arrivals;

/** a Worker that is handed the third channel and sends on it at `hz` by itself. Throws where a channel cannot be handed over */
function ownedSender(mode: TickMode, hz: number): () => Promise<{ times: number[]; sent: number; channelState: string | null }> {
  const ch = need().pc.createDataChannel('worker', WORKER_CHANNEL);
  const worker = new Worker('./dist/tick-worker.js', { type: 'module' });
  worker.postMessage({ cmd: 'channel', channel: ch, stream: STREAM_WORKER_OWNED } satisfies Command, [ch as unknown as Transferable]);
  worker.postMessage({ cmd: 'start', mode, hz, quiet: true } satisfies Command);
  return () =>
    new Promise((resolve) => {
      worker.onmessage = (e: MessageEvent<Report>) => {
        if (typeof e.data === 'number') return;
        resolve(e.data);
        worker.terminate();
      };
      worker.postMessage({ cmd: 'stop' } satisfies Command);
    });
}

/** send from a worker-owned channel for a while: the worker's send times, or why it could not be done */
async function ownedCadence(opts: { hz: number; durationMs: number; loadMs?: number }): Promise<{ worker?: number[]; error?: string }> {
  try {
    const stop = ownedSender('timeout', opts.hz);
    const unload = startLoad(opts.loadMs ?? 0);
    await sleep(opts.durationMs);
    unload();
    const r = await stop();
    return r.sent > 0 ? { worker: r.times } : { error: `the worker's channel never opened (${r.channelState})` };
  } catch (e) {
    return { error: String(e) };
  }
}

// ---------------------------------------------------------------------------------------------
// traffic at game rates

/** a player who runs in circles, looks around and presses things now and then */
function fakeIntent(tick: number): Intent {
  const t = tick / 120;
  const jump = tick % 240 < 30;
  return {
    moveX: Math.cos(t * 2),
    moveZ: Math.sin(t * 2),
    sprint: tick % 600 < 200,
    steering: true,
    helped: true,
    yaw: Math.sin(t * 1.3) * 2,
    pitch: Math.sin(t * 0.7) * 0.5,
    firstPerson: false,
    pressed: tick % 240 === 0 ? ['jump'] : tick % 240 === 60 ? ['attack'] : [],
    released: tick % 240 === 30 ? ['jump'] : [],
    held: jump ? ['jump'] : [],
    keys: tick % 1200 === 7 ? ['Digit3'] : [],
  };
}

/** twelve athletes on the move, three of them mid-action, and a ball in flight */
function fakeSnapshot(tick: number, ackTick: number): Snapshot {
  const t = tick / 120;
  const athletes: AthletePose[] = [];
  for (let n = 0; n < 12; n++) {
    const a = t + n;
    athletes.push({
      id: n + 1,
      x: Math.cos(a) * 4,
      y: n % 4 === 0 ? Math.abs(Math.sin(a)) * 0.8 : 0,
      z: (n < 6 ? 1 : -1) * (4.5 + Math.sin(a) * 3),
      vx: -Math.sin(a) * 4,
      vy: 0,
      vz: Math.cos(a) * 3,
      yaw: a % 6.28,
      state: n % 4 === 0 ? 'air' : 'ground',
      airIntent: 'attack',
      stateTicks: tick % 200,
      airTicks: tick % 90,
      loadTicks: 12,
      splitTicks: tick % 255,
      jumpH: 0.8,
      landImpact: 0,
      sprint: 0.5,
      low: 0,
      alert: 1,
      reachX: 0,
      action:
        n % 4 === 0
          ? {
              kind: 'swing',
              grade: null,
              held: false,
              resolved: false,
              tip: false,
              push: false,
              miss: false,
              absorbing: false,
              leftHand: false,
              age: tick % 60,
              contactIn: 20,
              contact: { x: 1, y: 3.1, z: 0.6 },
              charge: 0.7,
              press: 0,
            }
          : null,
    });
  }
  const ball = {
    p: { x: Math.sin(t) * 4, y: 3 + Math.sin(t * 3), z: Math.cos(t) * 8 },
    v: { x: 3, y: -4, z: -18 },
    w: { x: 40, y: 0, z: 3 },
    knuckle: 0,
    floatTicks: 0,
    rest: false,
    onTape: false,
    rod: 0,
    tape: [0, 0, 0, 0] as [number, number, number, number],
  };
  return { tick, ackTick, athletes, ball };
}

export interface TrafficOptions {
  /** what this side sends: the guest's input packets or the host's snapshots */
  send: 'input' | 'snapshot';
  /** 0: send nothing, only receive */
  hz: number;
  durationMs: number;
  driver: Driver;
  /** an input packet's N: how many earlier intents ride with the newest */
  redundancy?: number;
  /** how many ticks pass between two input packets (2: a 120 Hz simulation sending at 60 Hz) */
  ticksPerPacket?: number;
  pingHz?: number;
  /** contact events a second on the reliable channel (the host) */
  eventHz?: number;
  /** impairments to draw for every packet received, side by side, without delaying anything (the loss study) */
  shadow?: ImpairConfig[];
  /** impair this side's receiving for real */
  impair?: ImpairConfig | null;
  /** `WebRtcTransport.backlogLimit` for this run (bytes; null: no limit) */
  backlogLimit?: number | null;
  /** how long to keep listening after the last send (ms, default 500) */
  settleMs?: number;
}

/**
 * Send at `hz` for `durationMs` and note everything received. Each packet is the real encoding
 * with 8 more bytes on its end: this side's `performance.now()` when it was sent.
 */
async function traffic(o: TrafficOptions) {
  const t = need().transport;
  const ch = t.unreliable;
  const redundancy = o.redundancy ?? 8;
  const step = o.ticksPerPacket ?? 1;
  const sent = { times: [] as number[], failed: 0, bytes: 0, bufferedBefore: [] as number[], bufferedAfter: [] as number[] };
  const got = { tick: [] as number[], count: [] as number[], sent: [] as number[], at: [] as number[], bytes: 0 };
  const shadow = (o.shadow ?? []).map((cfg) => ({ imp: new Impairment(cfg), due: [] as (number | null)[] }));
  const pings = { rtt: [] as number[], offset: [] as number[] };
  const events = { sent: 0, sentAt: [] as number[], got: [] as number[], at: [] as number[], bytes: 0 };
  let peerTick = 0;
  let tick = 0;
  const history: Intent[] = [];

  const backlogLimit = t.backlogLimit;
  if (o.backlogLimit !== undefined) t.backlogLimit = o.backlogLimit ?? Infinity;
  const skippedBefore = t.skipped;
  t.impair(o.impair ?? null);
  t.onDatagram = (bytes) => {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const input = bytes[0] === 1;
    const at = t.arrivedAt;
    peerTick = v.getUint32(input ? 2 : 1, true);
    got.tick.push(peerTick);
    got.count.push(input ? bytes[10] : 1);
    got.sent.push(v.getFloat64(bytes.byteLength - 8, true));
    got.at.push(at);
    got.bytes += bytes.byteLength;
    for (const s of shadow) s.due.push(s.imp.schedule(at));
  };
  t.onEvent = (bytes) => {
    events.got.push(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1, true));
    events.at.push(t.arrivedAt);
    events.bytes += bytes.byteLength;
  };
  // the far clock against this one, as NTP does it: its reading when it answered, less the middle of the round trip
  t.onPong = (rtt, farNow, now) => {
    pings.rtt.push(rtt);
    pings.offset.push(farNow - (now - rtt / 2));
  };

  const before = await wireStats();
  const pinger = o.pingHz ? setInterval(() => t.ping(), 1000 / o.pingHz) : 0;
  const eventer = o.eventHz
    ? setInterval(() => {
        const s = fakeSnapshot(tick, 0);
        events.sentAt.push(performance.now());
        t.sendEvent(
          encodeContact({ tick: events.sent++, athlete: 3, kind: 'swing', grade: 'Good', ball: { ...s.ball, kt: 0, seed: 421.5 } }),
        );
      }, 1000 / o.eventHz)
    : 0;
  const stop = (o.hz > 0 ? startTicker : () => async () => [])(o.driver, o.hz, () => {
    let bytes: Uint8Array;
    if (o.send === 'input') {
      for (let k = 0; k < step; k++) {
        history.unshift(fakeIntent(++tick));
        if (history.length > redundancy + 1) history.pop();
      }
      bytes = encodeInput({ seat: 1, tick, ackTick: peerTick, intents: history }, 8);
    } else bytes = encodeSnapshot(fakeSnapshot(++tick, peerTick), 8);
    const now = performance.now();
    new DataView(bytes.buffer).setFloat64(bytes.byteLength - 8, now, true);
    sent.bufferedBefore.push(ch.bufferedAmount);
    if (t.sendDatagram(bytes)) sent.bytes += bytes.byteLength;
    else sent.failed++;
    sent.bufferedAfter.push(ch.bufferedAmount);
    sent.times.push(now);
  });
  await sleep(o.durationMs);
  await stop();
  clearInterval(pinger);
  clearInterval(eventer);
  // let the last packets land (an impaired link holds them a while)
  await sleep((o.settleMs ?? 500) + 2 * ((o.impair?.delayMs ?? 0) + (o.impair?.jitterMs ?? 0)));
  const after = await wireStats();
  t.impair(null);
  t.backlogLimit = backlogLimit;
  return {
    sent,
    got,
    shadow: shadow.map((s) => s.due),
    pings,
    events,
    before,
    after,
    skipped: t.skipped - skippedBefore,
    smoothedRttMs: t.rttMs,
  };
}

// ---------------------------------------------------------------------------------------------
// limits: message size and what a backed-up channel does

function limitsInfo() {
  const l = need();
  const sctp = l.pc.sctp;
  return {
    maxMessageSize: sctp?.maxMessageSize ?? null,
    maxChannels: sctp?.maxChannels ?? null,
    sctpState: sctp?.state ?? null,
    lowThreshold: l.transport.unreliable.bufferedAmountLowThreshold,
  };
}

const sizesGot: { reliable: boolean; size: number }[] = [];

/** the receiving side: note the size of everything that arrives */
function collectSizes(): void {
  sizesGot.length = 0;
  const t = need().transport;
  t.onDatagram = (b) => sizesGot.push({ reliable: false, size: b.byteLength });
  t.onEvent = (b) => sizesGot.push({ reliable: true, size: b.byteLength });
}

const collectedSizes = (): typeof sizesGot => sizesGot.splice(0);

/** send one message of each size straight on a channel and say what `send` did */
async function sendSizes(reliable: boolean, sizes: number[]) {
  const t = need().transport;
  const ch = reliable ? t.reliable : t.unreliable;
  const out: { size: number; error: string | null; state: string }[] = [];
  for (const size of sizes) {
    let error: string | null = null;
    try {
      ch.send(new Uint8Array(size));
    } catch (e) {
      error = (e as Error).name + ': ' + (e as Error).message;
    }
    await sleep(300);
    out.push({ size, error, state: ch.readyState });
  }
  return out;
}

/** how many packets `count` datagrams of `size` bytes become on the wire, sent one at a time */
async function packetsFor(size: number, count: number) {
  const ch = need().transport.unreliable;
  const before = await wireStats();
  for (let n = 0; n < count; n++) {
    ch.send(new Uint8Array(size));
    await sleep(5);
  }
  await sleep(100);
  const after = await wireStats();
  return { size, count, packets: after.packetsSent - before.packetsSent, bytes: after.bytesSent - before.bytesSent };
}

/** send as fast as a loop can, without waiting: what the queue does, and whether `send` ever refuses */
async function flood(reliable: boolean, size: number, count: number) {
  const t = need().transport;
  const ch = reliable ? t.reliable : t.unreliable;
  let error: string | null = null;
  let errorAt = -1;
  let peak = 0;
  const t0 = performance.now();
  for (let n = 0; n < count; n++) {
    try {
      ch.send(new Uint8Array(size));
    } catch (e) {
      error = (e as Error).name + ': ' + (e as Error).message;
      errorAt = n;
      break;
    }
    if (ch.bufferedAmount > peak) peak = ch.bufferedAmount;
  }
  const loopMs = performance.now() - t0;
  const stateAfter = ch.readyState;
  while (ch.readyState === 'open' && ch.bufferedAmount > 0 && performance.now() - t0 < 20000) await sleep(10);
  return { size, count, error, errorAt, peak, loopMs, drainMs: performance.now() - t0, stateAfter, stateEnd: ch.readyState };
}

// ---------------------------------------------------------------------------------------------
// the background tab: which loops keep ticking, and whether the channel keeps flowing

let bg: null | (() => Promise<object>) = null;

/**
 * The host's side. Three loops at `hz`, each sending a 16-byte packet a tick: a main-thread timer,
 * a Worker's timer that wakes the main thread to send, and a Worker that owns a channel and sends
 * by itself. Every tick's time is kept, with the page's visibility changes, until `bgStop`.
 */
function bgStart(opts: { hz: number }): { owned: string } {
  const t = need().transport;
  const events: [number, string][] = [[wall(), `start ${document.visibilityState}`]];
  const main: number[] = [];
  const viaWorker: number[] = [];
  const raf: number[] = [];
  const note = (what: string) => (): number => events.push([wall(), what]);
  const noteVisibility = (): number => events.push([wall(), `visibility ${document.visibilityState}`]);
  document.addEventListener('visibilitychange', noteVisibility);
  document.addEventListener('freeze', note('freeze'));
  document.addEventListener('resume', note('resume'));

  let seqMain = 0;
  let seqVia = 0;
  const stopMain = startTicker('timeout', opts.hz, () => {
    main.push(wall());
    t.sendDatagram(streamPacket(STREAM_MAIN, seqMain++));
  });
  const stopWorker = startTicker('worker-timeout', opts.hz, () => {
    viaWorker.push(wall());
    t.sendDatagram(streamPacket(STREAM_VIA_WORKER, seqVia++));
  });
  let rafId = requestAnimationFrame(function frame() {
    raf.push(wall());
    rafId = requestAnimationFrame(frame);
  });
  let stopOwned: ReturnType<typeof ownedSender> | null = null;
  let owned = 'yes';
  try {
    stopOwned = ownedSender('timeout', opts.hz);
  } catch (e) {
    owned = String(e);
  }

  bg = async () => {
    void stopMain();
    cancelAnimationFrame(rafId);
    document.removeEventListener('visibilitychange', noteVisibility);
    const worker = await stopWorker();
    const ownedReport = stopOwned ? await stopOwned() : null;
    return { events, main, viaWorker, raf, worker, owned: ownedReport?.times ?? [], ownedSent: ownedReport?.sent ?? 0 };
  };
  return { owned };
}

const bgStop = (): Promise<object> => bg!();

// ---------------------------------------------------------------------------------------------
// by hand, on real devices: ?room=<name>&role=host|guest

/** per-second counts of the last `seconds` seconds of a list of times */
function lastSeconds(times: number[], now: number, seconds: number): string {
  const counts = new Array<number>(seconds).fill(0);
  for (let k = times.length - 1; k >= 0; k--) {
    const ago = Math.floor((now - times[k]) / 1000);
    if (ago >= seconds) break;
    if (ago >= 0) counts[seconds - 1 - ago]++;
  }
  return counts.map((c) => String(c).padStart(4)).join('');
}

async function byHand(room: string, host: boolean, iceServers: RTCIceServer[]): Promise<void> {
  const status = document.getElementById('status')!;
  const me = host ? 'host' : 'guest';
  const other = host ? 'guest' : 'host';
  const post = (msg: string): Promise<Response> => fetch(`/mailbox?room=${room}&to=${other}`, { method: 'POST', body: msg });
  status.textContent = `${me} in room ${room}: waiting for the ${other}`;
  // the host starts once the guest has said it is there, so its offer is not posted into an empty room
  if (!host) {
    start({ host, send: (m) => void post(m), iceServers });
    void post('"hello"');
  }
  void (async () => {
    for (;;) {
      const res = await fetch(`/mailbox?room=${room}&me=${me}`);
      for (const msg of (await res.json()) as string[]) {
        if (msg === '"hello"') start({ host, send: (m) => void post(m), iceServers });
        else await link?.receive(msg);
      }
    }
  })();
  while (!link) await sleep(100);
  await link.opened;
  const t = link.transport;
  t.startPings(500);
  const seconds = 20;
  let lines: () => string[];
  if (host) {
    const log: string[] = [];
    document.addEventListener('visibilitychange', () => log.push(`${new Date().toLocaleTimeString()} ${document.visibilityState}`));
    const main: number[] = [];
    const viaWorker: number[] = [];
    let seqMain = 0;
    let seqVia = 0;
    startTicker('timeout', 120, () => {
      main.push(wall());
      t.sendDatagram(streamPacket(STREAM_MAIN, seqMain++));
    });
    startTicker('worker-timeout', 120, () => {
      viaWorker.push(wall());
      t.sendDatagram(streamPacket(STREAM_VIA_WORKER, seqVia++));
    });
    let owned = 'sending';
    try {
      ownedSender('timeout', 120);
    } catch (e) {
      owned = `not possible here (${String(e)})`;
    }
    lines = () => [
      'HOST. Put this tab in the background and read the guest.',
      `worker-owned channel: ${owned}`,
      `main-thread loop, ticks in each of the last ${seconds} s:`,
      lastSeconds(main, wall(), seconds),
      'worker loop, ticks that reached the main thread:',
      lastSeconds(viaWorker, wall(), seconds),
      'visibility:',
      ...log.slice(-6),
    ];
  } else {
    recordStreams();
    const row = (stream: number): string => lastSeconds(arrivals[stream]?.at ?? [], wall(), seconds);
    lines = () => [
      `GUEST. Packets received from the host in each of the last ${seconds} s (120 is all of them):`,
      'sent by the host on its main-thread timer:',
      row(STREAM_MAIN),
      "sent by the host's main thread when its worker ticks:",
      row(STREAM_VIA_WORKER),
      'sent by a worker of the host that owns its channel:',
      row(STREAM_WORKER_OWNED),
    ];
  }
  setInterval(() => {
    status.textContent = [...lines(), '', `round trip ${t.rttMs?.toFixed(1) ?? '?'} ms, link ${t.state}`].join('\n');
  }, 1000);
}

// ---------------------------------------------------------------------------------------------

const spike = {
  start,
  signal: (msg: string): Promise<void> => need().receive(msg),
  opened,
  wireStats,
  cadence,
  ownedCadence,
  recordStreams,
  streams,
  traffic,
  limitsInfo,
  collectSizes,
  collectedSizes,
  sendSizes,
  packetsFor,
  flood,
  bgStart,
  bgStop,
  visibility: (): string => `${document.visibilityState}${document.hasFocus() ? ' focused' : ''}`,
  close: (): void => link?.transport.close(),
};
window.spike = spike;

const query = new URLSearchParams(location.search);
// &stun=stun:host:port adds a STUN server of your own, for two devices that are not on one network
if (query.has('room'))
  void byHand(query.get('room')!, query.get('role') === 'host', query.has('stun') ? [{ urls: query.get('stun')! }] : []);
