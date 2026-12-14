import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { Socket } from 'node:net';
import path from 'node:path';
import { monitorEventLoopDelay, PerformanceObserver, performance } from 'node:perf_hooks';
import process from 'node:process';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
// @ts-expect-error ws is installed in the scratch directory, outside the repository, without its types
import { WebSocketServer } from 'ws';
import { decodeInput, INPUT_HEADER_BYTES, INTENT_BYTES, PACKET_INPUT } from '../webrtc-loopback/codec';
import { ACK_AT, HZ, Room } from './room';
import { Hist, type HistData, type Summary } from './stats';

// A throwaway room server: N rooms, each a real Mini Rally stepped at 120 Hz of real time, with
// WebSocket clients that send encoded inputs and receive encoded snapshots and contact events.
// It measures itself (step cost, tick punctuality, event-loop delay, CPU, garbage collection,
// memory, bytes on the sockets), writes one JSON file and exits. See RESULTS.md.
//
// How rooms are driven. A *host* is one event loop: one timer aimed at each tick's own time
// (tick n is due at t0 + n / 120 s, so a late wake-up does not push the ticks after it), and on
// each tick one loop over every room of that host. `--workers 0` is one host on the main thread.
// `--workers W` is W hosts, each a worker thread with its own listening port (base + w) and the
// rooms r with r % W = w; the main thread then only gathers the numbers. One process per core is
// the same program started twice (run.mjs does that).

interface Args {
  port: number;
  rooms: number;
  /** clients expected in each room: the warm-up starts when they are all connected */
  clients: number;
  /** snapshots a second: 20, 30 or 60 */
  snap: number;
  workers: number;
  /** a brain plays the seat's athlete too (whole rallies) */
  auto: boolean;
  warmup: number;
  measure: number;
  out: string;
  /** ceil: sleep to the first millisecond at or after the tick. spin: sleep to a millisecond before it, then poll */
  timer: 'ceil' | 'spin';
  /** the most ticks one wake-up may play before the rest are let go */
  catchup: number;
  /** a folder with cert.pem and key.pem: serve wss:// from this process */
  tls: string;
  /** seconds between memory samples */
  sample: number;
  /** on SIGTERM: milliseconds between telling the clients and closing them */
  grace: number;
  /** this process's rooms are numbered from here (one process per core) */
  roomBase: number;
  /** simulated seconds a throwaway room is played at start, flat out, so the engine has compiled the hot paths */
  prewarm: number;
  /** the WebSocket library: `ws`, or uWebSockets.js for comparison */
  lib: 'ws' | 'uws';
}

function parseArgs(argv: string[]): Args {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  return {
    port: Number(a.port ?? 9200),
    rooms: Number(a.rooms ?? 1),
    clients: Number(a.clients ?? 1),
    snap: Number(a.snap ?? 30),
    workers: Number(a.workers ?? 0),
    auto: (a.auto ?? '1') === '1',
    warmup: Number(a.warmup ?? 15),
    measure: Number(a.measure ?? 60),
    out: a.out ?? '',
    timer: a.timer === 'spin' ? 'spin' : 'ceil',
    catchup: Number(a.catchup ?? 4),
    tls: a.tls ?? '',
    sample: Number(a.sample ?? 10),
    grace: Number(a.grace ?? 1000),
    roomBase: Number(a['room-base'] ?? 0),
    prewarm: Number(a.prewarm ?? 120),
    lib: a.lib === 'uws' ? 'uws' : 'ws',
  };
}

const TICK_MS = 1000 / HZ;
/** a tick this much later than its own time is a late tick: half a tick, and a whole one */
const LATE_MARKS = [4, TICK_MS];
/** an input's tick may be this far from the room's (half a second either way) */
const TICK_WINDOW = HZ / 2;
/** inputs a second a client may send (60, and a fifth more for a clock that runs fast), and the burst it may send at once */
const RATE = 72;
const BURST = 12;
/** a client with more than this waiting to be written gets no snapshot until it drains (bytes) */
const BACKLOG = 64 * 1024;
const MAX_INTENTS = 9;

const DROPS = ['malformed', 'wrongSeat', 'rate', 'old', 'outOfWindow', 'noSeat'] as const;
type Drop = (typeof DROPS)[number];

/** the part of a `ws` socket this file uses (uWebSockets.js is given the same face: `listenUws`) */
interface Ws {
  readyState: number;
  bufferedAmount: number;
  /** only its counters are read: bytes written to and read from the socket */
  _socket: Pick<Socket, 'bytesWritten' | 'bytesRead'>;
  send(data: Uint8Array | string, cb?: (err?: Error) => void): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
  on(event: 'message', fn: (data: Buffer, isBinary: boolean) => void): void;
  on(event: 'close', fn: (code: number) => void): void;
  on(event: 'error', fn: (err: Error) => void): void;
}
const OPEN = 1;

/** the part of uWebSockets.js this file uses */
interface UwsSocket {
  getUserData(): { hosted: HostedRoom; index: number; face: UwsFace | null };
  getBufferedAmount(): number;
  send(data: Uint8Array | string, isBinary: boolean): number;
  end(code?: number, reason?: string): void;
  close(): void;
}
interface UwsFace {
  heard: { message?: (data: Buffer, isBinary: boolean) => void; close?: (code: number) => void };
  counters: { bytesWritten: number; bytesRead: number };
  shut(): void;
}
interface UwsRes {
  writeStatus(status: string): UwsRes;
  end(): void;
  upgrade(data: object, key: string, protocol: string, extensions: string, context: unknown): void;
}
interface UwsReq {
  getQuery(key: string): string;
  getHeader(name: string): string;
}
interface UwsApp {
  ws(
    pattern: string,
    behaviour: {
      compression: number;
      maxPayloadLength: number;
      idleTimeout: number;
      maxBackpressure: number;
      upgrade(res: UwsRes, req: UwsReq, context: unknown): void;
      open(ws: UwsSocket): void;
      message(ws: UwsSocket, message: ArrayBuffer, isBinary: boolean): void;
      close(ws: UwsSocket, code: number): void;
    },
  ): UwsApp;
  listen(host: string, port: number, cb: (token: unknown) => void): UwsApp;
}
interface UwsModule {
  App(): UwsApp;
  SSLApp(o: { cert_file_name: string; key_file_name: string }): UwsApp;
  DISABLED: number;
  us_listen_socket_close(token: unknown): void;
}

interface Client {
  ws: Ws;
  index: number;
  /** the newest input tick accepted from this client: sent back as the snapshot's `ackTick` */
  lastTick: number;
  tokens: number;
  tokensAt: number;
  /** the socket's counters when the measurement began */
  wrote0: number;
  read0: number;
}

interface HostedRoom {
  id: number;
  room: Room;
  clients: Client[];
}

/** what one host measured, in a shape that crosses a thread boundary */
interface HostStats {
  step: HistData;
  roomTick: HistData;
  late: HistData;
  loopLate: HistData;
  loop: HistData;
  /** wake-ups that played 1, 2, ... ticks (index 0 unused) */
  stepsPerWake: number[];
  wakes: number;
  ticks: number;
  /** ticks let go because a wake-up was more than `catchup` behind: the rooms ran that much slow */
  slipped: number;
  accepted: number;
  dropped: Record<Drop, number>;
  snapshots: number;
  snapshotBytes: number;
  snapshotsSkipped: number;
  contacts: number;
  contactBytes: number;
  /** read off the sockets: every byte of WebSocket frame the server wrote and read in the window */
  socketOut: number;
  socketIn: number;
  connections: number;
  eventLoopDelay: { mean: number; p50: number; p99: number; max: number };
  eventLoopUtilization: number;
  gc: { count: number; totalMs: number; maxMs: number; byKind: Record<string, { count: number; ms: number }> };
  /** this thread's own CPU time in the window (s), from /proc/thread-self/stat */
  threadCpu: { user: number; system: number };
  touches: number;
  points: number;
}

const GC_KINDS: Record<number, string> = {
  1: 'scavenge',
  2: 'minorMarkSweep',
  4: 'markSweepCompact',
  8: 'incremental',
  16: 'weakCallbacks',
};

/** utime and stime of the calling thread (s). Linux counts them in ticks of 1/100 s */
function threadCpu(): { user: number; system: number } {
  try {
    const stat = readFileSync('/proc/thread-self/stat', 'utf8');
    const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { user: Number(f[11]) / 100, system: Number(f[12]) / 100 };
  } catch {
    return { user: 0, system: 0 };
  }
}

class Host {
  readonly rooms: HostedRoom[] = [];
  private readonly byId = new Map<number, HostedRoom>();
  private readonly step = new Hist();
  private readonly roomTick = new Hist();
  private readonly late = new Hist(LATE_MARKS);
  private readonly loopLate = new Hist(LATE_MARKS);
  private readonly loop = new Hist();
  private stepsPerWake: number[] = [];
  private wakes = 0;
  private ticks = 0;
  private slipped = 0;
  private accepted = 0;
  private dropped: Record<Drop, number> = { malformed: 0, wrongSeat: 0, rate: 0, old: 0, outOfWindow: 0, noSeat: 0 };
  private snapshots = 0;
  private snapshotBytes = 0;
  private snapshotsSkipped = 0;
  private contacts = 0;
  private contactBytes = 0;
  private gc = { count: 0, totalMs: 0, maxMs: 0, byKind: {} as Record<string, { count: number; ms: number }> };
  private readonly eld = monitorEventLoopDelay({ resolution: 1 });
  private elu0 = performance.eventLoopUtilization();
  private cpu0 = threadCpu();
  private touches0 = 0;
  private points0 = 0;
  /** tick `n` is due at `t0 + n * TICK_MS` on this thread's clock */
  private t0 = 0;
  private n = 0;
  private draining = false;
  private http: HttpServer | null = null;
  private wss: { close(): void } | null = null;
  private readonly timed = (ms: number): void => this.step.add(ms);

  constructor(
    private readonly args: Args,
    private readonly port: number,
    roomIds: number[],
  ) {
    // a server that has been up for a while has compiled the simulation: do that before anyone joins
    if (args.prewarm > 0) {
      const scratch = new Room({ seed: 1, pos: 'S', autoUser: args.auto });
      for (let i = 0; i < args.prewarm * HZ; i++) {
        scratch.step(() => {});
        scratch.outbox.length = 0;
        if (i % 4 === 0) scratch.snapshot();
      }
    }
    for (const id of roomIds) {
      // each room its own seed, and the seat's position turned round the six, so the rooms do not play in step
      const room = new Room({ seed: 1000 + id, pos: (['S', 'OH', 'MB', 'L'] as const)[id % 4], autoUser: args.auto });
      const hosted = { id, room, clients: [] };
      this.rooms.push(hosted);
      this.byId.set(id, hosted);
    }
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        const kind = GC_KINDS[(e as unknown as { detail: { kind: number } }).detail.kind] ?? 'other';
        this.gc.count++;
        this.gc.totalMs += e.duration;
        this.gc.maxMs = Math.max(this.gc.maxMs, e.duration);
        const k = (this.gc.byKind[kind] ??= { count: 0, ms: 0 });
        k.count++;
        k.ms += e.duration;
      }
    }).observe({ entryTypes: ['gc'] });
    this.eld.enable();
  }

  listen(): Promise<void> {
    const { args } = this;
    if (args.lib === 'uws') return this.listenUws();
    this.http = args.tls
      ? createHttpsServer({ cert: readFileSync(path.join(args.tls, 'cert.pem')), key: readFileSync(path.join(args.tls, 'key.pem')) })
      : createHttpServer();
    // no compression: a snapshot is already packed, and deflate costs CPU and memory for each socket
    const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4096 });
    this.wss = wss;
    this.http.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
      const url = new URL(req.url ?? '/', 'http://x');
      const hosted = this.byId.get(Number(url.searchParams.get('room')));
      const index = Number(url.searchParams.get('client'));
      if (this.draining || !hosted || !(index >= 0 && index < 12)) {
        // a draining server takes nobody new
        socket.end(`HTTP/1.1 ${this.draining ? '503 Service Unavailable' : '404 Not Found'}\r\nConnection: close\r\n\r\n`);
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws: Ws) => this.joined(hosted, index, ws));
    });
    return new Promise((resolve) => this.http!.listen(this.port, '127.0.0.1', resolve));
  }

  /**
   * The same server on uWebSockets.js, for comparison: its sockets are wrapped to look like `ws`
   * ones. It does not say how many bytes a socket carried, so the counters here are the payloads
   * plus the frame header each one is known to have (2 or 4 bytes out; 6 or 8 in, with the mask).
   */
  private async listenUws(): Promise<void> {
    const { args } = this;
    // @ts-expect-error uWebSockets.js is installed in the scratch directory, outside the repository
    const uws = (await import('uWebSockets.js')).default as UwsModule;
    const app = args.tls
      ? uws.SSLApp({ cert_file_name: path.join(args.tls, 'cert.pem'), key_file_name: path.join(args.tls, 'key.pem') })
      : uws.App();
    const framed = (n: number, mask: number): number => n + (n < 126 ? 2 : 4) + mask;
    app.ws('/*', {
      compression: uws.DISABLED,
      maxPayloadLength: 4096,
      idleTimeout: 0,
      maxBackpressure: 16 * BACKLOG,
      upgrade: (res, req, context) => {
        const hosted = this.byId.get(Number(req.getQuery('room')));
        const index = Number(req.getQuery('client'));
        if (this.draining || !hosted || !(index >= 0 && index < 12)) {
          res.writeStatus(this.draining ? '503 Service Unavailable' : '404 Not Found').end();
          return;
        }
        res.upgrade(
          { hosted, index, face: null },
          req.getHeader('sec-websocket-key'),
          req.getHeader('sec-websocket-protocol'),
          req.getHeader('sec-websocket-extensions'),
          context,
        );
      },
      open: (raw) => {
        const data = raw.getUserData();
        const heard: { message?: (data: Buffer, isBinary: boolean) => void; close?: (code: number) => void } = {};
        const counters = { bytesWritten: 0, bytesRead: 0 };
        let open = true;
        const face = {
          get readyState() {
            return open ? OPEN : 3;
          },
          get bufferedAmount() {
            return open ? raw.getBufferedAmount() : 0;
          },
          _socket: counters,
          send: (bytes: Uint8Array | string) => {
            if (!open) return;
            counters.bytesWritten += framed(bytes.length, 0);
            raw.send(bytes, typeof bytes !== 'string');
          },
          close: (code?: number, reason?: string) => {
            if (open) raw.end(code, reason);
          },
          terminate: () => {
            if (open) raw.close();
          },
          on: (event: string, fn: never) => {
            (heard as Record<string, unknown>)[event] = fn;
          },
          heard,
          counters,
          shut: () => {
            open = false;
          },
        };
        data.face = face;
        this.joined(data.hosted, data.index, face as Ws);
      },
      message: (raw, message, isBinary) => {
        const face = raw.getUserData().face!;
        face.counters.bytesRead += framed(message.byteLength, 4);
        // the bytes are only lent for this call: everything that reads them does so before it returns
        face.heard.message?.(Buffer.from(message), isBinary);
      },
      close: (raw, code) => {
        const face = raw.getUserData().face!;
        face.shut();
        face.heard.close?.(code);
      },
    });
    await new Promise<void>((resolve, reject) =>
      app.listen('127.0.0.1', this.port, (token) => {
        this.uwsToken = token;
        this.uws = uws;
        if (token) resolve();
        else reject(new Error(`uWebSockets.js could not listen on ${this.port}`));
      }),
    );
  }
  private uws: UwsModule | null = null;
  private uwsToken: unknown = null;

  private joined(hosted: HostedRoom, index: number, ws: Ws): void {
    const client: Client = { ws, index, lastTick: 0, tokens: BURST, tokensAt: performance.now(), wrote0: 0, read0: 0 };
    hosted.clients.push(client);
    ws.send(
      JSON.stringify({
        t: 'hello',
        room: hosted.id,
        client: index,
        hz: HZ,
        snap: this.args.snap,
        tick: hosted.room.tick,
        // when the tick that made a snapshot stamped 0 would have been due, on the wall clock (ms):
        // a snapshot stamped T is made by the tick due at tick0 + T / 120 s. A bot on this machine
        // reads the same clock, so it can say how old a snapshot is when it arrives. (After a slip
        // every tick is due later, and a `clock` message says so.)
        tick0: performance.timeOrigin + this.t0 - TICK_MS,
      }),
    );
    ws.on('message', (data, isBinary) => this.heard(hosted, client, data, isBinary));
    ws.on('close', () => {
      const i = hosted.clients.indexOf(client);
      if (i >= 0) hosted.clients.splice(i, 1);
      parentPort?.postMessage({ type: 'left' });
      if (isMainThread) main?.left();
    });
    ws.on('error', () => {});
    if (isMainThread) main?.joined();
    else parentPort!.postMessage({ type: 'joined' });
  }

  /**
   * One message from a client. The cheap checks come first and nothing is decoded until they
   * pass: the shape, whose seat it claims, how fast this client is sending, and whether its tick is
   * newer than the last one taken and near the room's own. An input that passes is decoded in full
   * (the newest intent and the history behind it). Client 0 holds the room's one seat and its
   * newest intent is played on the next frame. Every other client's input is decoded, checked and
   * dropped: the simulation has one seat in a drill today (../multi-seat/RESULTS.md).
   */
  private heard(hosted: HostedRoom, client: Client, data: Buffer, isBinary: boolean): void {
    const count = isBinary && data.length >= INPUT_HEADER_BYTES ? data[10] : 0;
    if (
      !isBinary ||
      data[0] !== PACKET_INPUT ||
      count < 1 ||
      count > MAX_INTENTS ||
      data.length !== INPUT_HEADER_BYTES + INTENT_BYTES * count
    ) {
      this.dropped.malformed++;
      return;
    }
    if (data[1] !== client.index) {
      this.dropped.wrongSeat++;
      return;
    }
    const now = performance.now();
    client.tokens = Math.min(BURST, client.tokens + ((now - client.tokensAt) / 1000) * RATE);
    client.tokensAt = now;
    if (client.tokens < 1) {
      this.dropped.rate++;
      return;
    }
    client.tokens -= 1;
    const tick = data.readUInt32LE(2);
    if (tick <= client.lastTick) {
      this.dropped.old++;
      return;
    }
    if (Math.abs(tick - hosted.room.tick) > TICK_WINDOW) {
      this.dropped.outOfWindow++;
      return;
    }
    const packet = decodeInput(data);
    client.lastTick = tick;
    if (client.index !== 0) {
      this.dropped.noSeat++;
      return;
    }
    this.accepted++;
    hosted.room.hear(packet.intents[0]);
  }

  start(): void {
    this.t0 = performance.now();
    this.arm();
  }

  private arm(): void {
    const delay = this.t0 + this.n * TICK_MS - performance.now();
    if (this.args.timer === 'spin') {
      if (delay > 1.5) setTimeout(this.wake, Math.floor(delay - 1));
      else setImmediate(this.wake);
    } else if (delay > 0) setTimeout(this.wake, Math.ceil(delay));
    else setImmediate(this.wake);
  }

  private readonly wake = (): void => {
    const now = performance.now();
    let due = Math.floor((now - this.t0) / TICK_MS) + 1 - this.n;
    if (due <= 0) {
      this.arm();
      return;
    }
    if (due > this.args.catchup) {
      // too far behind to catch up without starving the sockets: let the oldest ticks go. Every
      // tick after this is due later by that much, so the rooms have run slow, and nothing spirals
      const drop = due - this.args.catchup;
      this.slipped += drop;
      this.t0 += drop * TICK_MS;
      due = this.args.catchup;
      // the clients are told where the ticks are due from now on (they time snapshots against it)
      const clock = JSON.stringify({ t: 'clock', tick0: performance.timeOrigin + this.t0 - TICK_MS });
      for (const r of this.rooms) for (const c of r.clients) if (c.ws.readyState === OPEN) c.ws.send(clock);
    }
    this.wakes++;
    this.stepsPerWake[due] = (this.stepsPerWake[due] ?? 0) + 1;
    for (let i = 0; i < due; i++) this.tick();
    this.arm();
  };

  /** one tick of every room of this host */
  private tick(): void {
    const ideal = this.t0 + this.n * TICK_MS;
    const start = performance.now();
    this.loopLate.add(start - ideal);
    const every = HZ / this.args.snap;
    let at = start;
    for (const hosted of this.rooms) {
      // how late this room's tick starts: the wake-up's lateness and every room played before it
      this.late.add(at - ideal);
      const { room, clients } = hosted;
      room.step(this.timed);
      // a touch is told at once, to everyone in the room
      if (room.outbox.length) {
        for (const event of room.outbox) {
          for (const c of clients) {
            if (c.ws.readyState !== OPEN) continue;
            c.ws.send(event);
            this.contacts++;
            this.contactBytes += event.length;
          }
        }
        room.outbox.length = 0;
      }
      // the rooms take turns: with 30 snapshots a second, a quarter of them send on each tick
      if (clients.length && (room.tick + hosted.id) % every === 0) {
        const snap = room.snapshot();
        for (const c of clients) {
          if (c.ws.readyState !== OPEN) continue;
          if (c.ws.bufferedAmount > BACKLOG) {
            this.snapshotsSkipped++;
            continue;
          }
          // each client's own copy: its `ackTick` is its own, and a socket may hold the bytes after `send` returns
          const mine = Buffer.allocUnsafe(snap.length);
          mine.set(snap);
          mine.writeUInt32LE(c.lastTick, ACK_AT);
          c.ws.send(mine);
          this.snapshots++;
          this.snapshotBytes += mine.length;
        }
      }
      const end = performance.now();
      this.roomTick.add(end - at);
      at = end;
    }
    this.loop.add(at - start);
    this.ticks++;
    this.n++;
  }

  /** the measurement starts here: forget everything counted so far */
  begin(): void {
    for (const h of [this.step, this.roomTick, this.late, this.loopLate, this.loop]) h.reset();
    this.stepsPerWake = [];
    this.wakes = this.ticks = this.slipped = this.accepted = 0;
    for (const d of DROPS) this.dropped[d] = 0;
    this.snapshots = this.snapshotBytes = this.snapshotsSkipped = this.contacts = this.contactBytes = 0;
    this.gc = { count: 0, totalMs: 0, maxMs: 0, byKind: {} };
    this.eld.reset();
    this.elu0 = performance.eventLoopUtilization();
    this.cpu0 = threadCpu();
    this.touches0 = this.rooms.reduce((s, r) => s + r.room.touches, 0);
    this.points0 = this.rooms.reduce((s, r) => s + r.room.points, 0);
    for (const r of this.rooms) {
      for (const c of r.clients) {
        c.wrote0 = c.ws._socket.bytesWritten;
        c.read0 = c.ws._socket.bytesRead;
      }
    }
  }

  end(): HostStats {
    const cpu = threadCpu();
    let socketOut = 0;
    let socketIn = 0;
    let connections = 0;
    for (const r of this.rooms) {
      for (const c of r.clients) {
        connections++;
        socketOut += c.ws._socket.bytesWritten - c.wrote0;
        socketIn += c.ws._socket.bytesRead - c.read0;
      }
    }
    return {
      step: this.step.data(),
      roomTick: this.roomTick.data(),
      late: this.late.data(),
      loopLate: this.loopLate.data(),
      loop: this.loop.data(),
      stepsPerWake: this.stepsPerWake,
      wakes: this.wakes,
      ticks: this.ticks,
      slipped: this.slipped,
      accepted: this.accepted,
      dropped: { ...this.dropped },
      snapshots: this.snapshots,
      snapshotBytes: this.snapshotBytes,
      snapshotsSkipped: this.snapshotsSkipped,
      contacts: this.contacts,
      contactBytes: this.contactBytes,
      socketOut,
      socketIn,
      connections,
      eventLoopDelay: {
        mean: this.eld.mean / 1e6,
        p50: this.eld.percentile(50) / 1e6,
        p99: this.eld.percentile(99) / 1e6,
        max: this.eld.max / 1e6,
      },
      eventLoopUtilization: performance.eventLoopUtilization(this.elu0).utilization,
      gc: this.gc,
      threadCpu: { user: cpu.user - this.cpu0.user, system: cpu.system - this.cpu0.system },
      touches: this.rooms.reduce((s, r) => s + r.room.touches, 0) - this.touches0,
      points: this.rooms.reduce((s, r) => s + r.room.points, 0) - this.points0,
    };
  }

  /** stop taking anyone new, tell everyone, give them `grace` ms, then close each socket with 1012 (service restart) */
  drain(done: () => void): void {
    this.draining = true;
    const all = this.rooms.flatMap((r) => r.clients);
    for (const c of all) c.ws.send(JSON.stringify({ t: 'drain', inMs: this.args.grace, reason: 'the server is restarting' }));
    setTimeout(() => {
      for (const c of all) c.ws.close(1012, 'restart');
      // a client that does not answer the close is cut after a second
      setTimeout(() => {
        for (const r of this.rooms) for (const c of [...r.clients]) c.ws.terminate();
        this.stopListening();
        done();
      }, 1000);
    }, this.args.grace);
  }

  /** the run is over: a normal close for everyone */
  closeAll(): void {
    for (const r of this.rooms) for (const c of [...r.clients]) c.ws.close(1000, 'done');
    this.stopListening();
  }

  private stopListening(): void {
    this.http?.close();
    if (this.uwsToken) this.uws?.us_listen_socket_close(this.uwsToken);
    this.uwsToken = null;
  }
}

// ---------------------------------------------------------------------------------------------
// a worker thread: one host, told by the main thread when to begin and end

if (!isMainThread) {
  const { args, port, roomIds } = workerData as { args: Args; port: number; roomIds: number[] };
  const host = new Host(args, port, roomIds);
  await host.listen();
  host.start();
  parentPort!.on('message', (m: { type: string }) => {
    if (m.type === 'begin') host.begin();
    else if (m.type === 'end') parentPort!.postMessage({ type: 'stats', stats: host.end() });
    else if (m.type === 'close') host.closeAll();
    else if (m.type === 'drain') host.drain(() => parentPort!.postMessage({ type: 'drained' }));
  });
  parentPort!.postMessage({ type: 'ready' });
}

// ---------------------------------------------------------------------------------------------
// the main thread: starts the hosts, waits for the clients, runs the warm-up and the window, writes the numbers

/** each core's busy time so far (s), softirq and all, from /proc/stat: the whole machine's view, other programs included */
function coreTimes(): { busy: number; idle: number; softirq: number }[] {
  const out: { busy: number; idle: number; softirq: number }[] = [];
  for (const line of readFileSync('/proc/stat', 'utf8').split('\n')) {
    const m = /^cpu(\d+) (.*)$/.exec(line);
    if (!m) continue;
    const [user, nice, system, idle, iowait, irq, softirq, steal] = m[2].split(' ').map((x) => Number(x) / 100);
    out[Number(m[1])] = { busy: user + nice + system + irq + softirq + steal, idle: idle + iowait, softirq };
  }
  return out;
}

/** a histogram's summary, and for the lateness ones the share of ticks over 4 ms and over a whole tick */
function sum(h: Hist): Summary & { over4?: number; overTick?: number } {
  if (!h.over.length || !h.count) return h.summary();
  return { ...h.summary(), over4: h.over[0] / h.count, overTick: h.over[1] / h.count };
}

class Main {
  private readonly hosts: Host[] = [];
  private readonly workers: Worker[] = [];
  private connected = 0;
  private allIn: (() => void) | null = null;
  private drained = 0;

  constructor(private readonly args: Args) {}

  joined(): void {
    this.connected++;
    if (this.connected >= this.args.rooms * this.args.clients) this.allIn?.();
  }
  left(): void {
    this.connected--;
  }

  async run(): Promise<void> {
    const { args } = this;
    const ids = Array.from({ length: args.rooms }, (_, r) => args.roomBase + r);
    if (args.workers === 0) {
      const host = new Host(args, args.port, ids);
      await host.listen();
      host.start();
      this.hosts.push(host);
    } else {
      await Promise.all(
        Array.from({ length: args.workers }, (_, w) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { args, port: args.port + w, roomIds: ids.filter((_, r) => r % args.workers === w) },
          });
          this.workers.push(worker);
          return new Promise<void>((resolve) => {
            worker.on('message', (m: { type: string }) => {
              if (m.type === 'ready') resolve();
              else if (m.type === 'joined') this.joined();
              else if (m.type === 'left') this.left();
              else if (m.type === 'drained' && ++this.drained === this.workers.length) process.exit(0);
            });
          });
        }),
      );
    }
    process.on('SIGTERM', () => {
      console.log(`SIGTERM: draining ${this.connected} clients`);
      for (const h of this.hosts) h.drain(() => process.exit(0));
      for (const w of this.workers) w.postMessage({ type: 'drain' });
    });
    console.log(`listening pid ${process.pid} port ${args.port} rooms ${args.rooms} workers ${args.workers}`);

    await new Promise<void>((resolve) => {
      this.allIn = resolve;
      if (args.rooms * args.clients === 0) resolve();
    });
    console.log(`all ${this.connected} clients in: warming up ${args.warmup} s`);
    await sleep(args.warmup * 1000);

    for (const h of this.hosts) h.begin();
    for (const w of this.workers) w.postMessage({ type: 'begin' });
    const cpu0 = process.cpuUsage();
    const cores0 = coreTimes();
    const wall0 = performance.now();
    const memory: Record<string, number>[] = [];
    const sample = (): void => {
      const m = process.memoryUsage();
      memory.push({
        t: Math.round((performance.now() - wall0) / 1000),
        rss: m.rss,
        heapUsed: m.heapUsed,
        heapTotal: m.heapTotal,
        external: m.external,
        arrayBuffers: m.arrayBuffers,
      });
    };
    sample();
    const sampler = setInterval(sample, args.sample * 1000);
    await sleep(args.measure * 1000);
    clearInterval(sampler);
    sample();

    const wall = (performance.now() - wall0) / 1000;
    const cpu = process.cpuUsage(cpu0);
    const cores1 = coreTimes();
    const stats: HostStats[] = this.hosts.map((h) => h.end());
    await Promise.all(
      this.workers.map(
        (w) =>
          new Promise<void>((resolve) => {
            w.on('message', (m: { type: string; stats: HostStats }) => {
              if (m.type !== 'stats') return;
              stats.push(m.stats);
              resolve();
            });
            w.postMessage({ type: 'end' });
          }),
      ),
    );

    const merged = { step: new Hist(), roomTick: new Hist(), late: new Hist(LATE_MARKS), loopLate: new Hist(LATE_MARKS), loop: new Hist() };
    for (const s of stats) for (const k of ['step', 'roomTick', 'late', 'loopLate', 'loop'] as const) merged[k].merge(s[k]);
    const total = (f: (s: HostStats) => number): number => stats.reduce((x, s) => x + f(s), 0);
    const stepsPerWake: number[] = [];
    for (const s of stats) s.stepsPerWake.forEach((c, i) => (stepsPerWake[i] = (stepsPerWake[i] ?? 0) + (c ?? 0)));
    const result = {
      args,
      node: process.version,
      wall,
      hosts: stats.length,
      connections: total((s) => s.connections),
      step: sum(merged.step),
      roomTick: sum(merged.roomTick),
      late: sum(merged.late),
      loopLate: sum(merged.loopLate),
      loop: sum(merged.loop),
      stepsPerWake,
      wakes: total((s) => s.wakes),
      ticks: total((s) => s.ticks),
      slipped: total((s) => s.slipped),
      accepted: total((s) => s.accepted),
      dropped: Object.fromEntries(DROPS.map((d) => [d, total((s) => s.dropped[d])])),
      snapshots: total((s) => s.snapshots),
      snapshotBytes: total((s) => s.snapshotBytes),
      snapshotsSkipped: total((s) => s.snapshotsSkipped),
      contacts: total((s) => s.contacts),
      contactBytes: total((s) => s.contactBytes),
      socketOut: total((s) => s.socketOut),
      socketIn: total((s) => s.socketIn),
      touches: total((s) => s.touches),
      points: total((s) => s.points),
      // the whole process, every thread (s of CPU time in the window)
      cpu: { user: cpu.user / 1e6, system: cpu.system / 1e6 },
      perHost: stats.map((s) => ({
        threadCpu: s.threadCpu,
        eventLoopDelay: s.eventLoopDelay,
        eventLoopUtilization: s.eventLoopUtilization,
        gc: s.gc,
        ticks: s.ticks,
        slipped: s.slipped,
      })),
      gc: {
        count: total((s) => s.gc.count),
        totalMs: total((s) => s.gc.totalMs),
        maxMs: Math.max(...stats.map((s) => s.gc.maxMs)),
      },
      cores: cores1.map((c, i) => ({
        busy: c.busy - cores0[i].busy,
        idle: c.idle - cores0[i].idle,
        softirq: c.softirq - cores0[i].softirq,
      })),
      memory,
    };
    if (args.out) writeFileSync(args.out, JSON.stringify(result));
    console.log(
      `done: step mean ${(result.step.mean * 1000).toFixed(1)} us, late p99 ${result.late.p99.toFixed(2)} ms, cpu ${(((cpu.user + cpu.system) / 1e6 / wall) * 100).toFixed(1)}% of a core, rss ${(memory[memory.length - 1].rss / 1048576).toFixed(0)} MB`,
    );
    for (const h of this.hosts) h.closeAll();
    for (const w of this.workers) w.postMessage({ type: 'close' });
    await sleep(500);
    process.exit(0);
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let main: Main | null = null;
if (isMainThread) {
  main = new Main(parseArgs(process.argv.slice(2)));
  await main.run();
}
