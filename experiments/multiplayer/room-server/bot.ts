import type { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import type { Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
// @ts-expect-error ws is installed in the scratch directory, outside the repository, without its types
import WebSocket from 'ws';
import type { Intent } from '../../../src/game/intent';
import { decodeContact, decodeSnapshot, encodeInput, PACKET_CONTACT, PACKET_SNAPSHOT } from '../webrtc-loopback/codec';
import { botIntent } from './hands';
import { Hist } from './stats';

// The clients of the room server, as a process of their own so their cost is not the server's.
// One process holds many bots. Each bot is one WebSocket: it sends an encoded input packet 60
// times a second (the newest intent and the eight before it, 110 bytes, stamped with its estimate
// of the room's tick) and reads every snapshot and contact event the room sends.
//
// A bot is not a player and not a browser: it does not draw, predict or play volleyball.

interface Target {
  /** where the rooms `first` .. `first + count - 1` are served: room r is on `port + ((r - first) % ports)` */
  port: number;
  ports: number;
  first: number;
  count: number;
}

interface Args {
  targets: Target[];
  /** clients in each room */
  clients: number;
  /** this process is shard `shard` of `shards`: it holds the bots of the rooms r with r % shards = shard */
  shard: number;
  shards: number;
  /** seconds after a bot's hello before anything it sees is counted (the server's warm-up) */
  skip: number;
  /** press buttons too (only useful with a human seat) */
  buttons: boolean;
  tls: boolean;
  /** a bot that has heard nothing for this long calls the room stalled (ms) */
  watchdog: number;
  out: string;
}

function parseArgs(argv: string[]): Args {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  return {
    targets: JSON.parse(a.targets ?? '[{"port":9200,"ports":1,"first":0,"count":1}]') as Target[],
    clients: Number(a.clients ?? 1),
    shard: Number(a.shard ?? 0),
    shards: Number(a.shards ?? 1),
    skip: Number(a.skip ?? 0),
    buttons: a.buttons === '1',
    tls: a.tls === '1',
    watchdog: Number(a.watchdog ?? 500),
    out: a.out ?? '',
  };
}

/** the part of a `ws` socket this file uses */
interface Ws {
  readyState: number;
  _socket: Socket | null;
  send(data: Uint8Array): void;
  close(): void;
  on(event: 'open', fn: () => void): void;
  on(event: 'message', fn: (data: Buffer, isBinary: boolean) => void): void;
  on(event: 'close', fn: (code: number, reason: Buffer) => void): void;
  on(event: 'error', fn: (err: Error) => void): void;
}
const OPEN = 1;
const HISTORY = 8;
const FRAME_MS = 1000 / 60;

const args = parseArgs(process.argv.slice(2));
const wallNow = (): number => performance.timeOrigin + performance.now();

/** how old a snapshot is when it arrives: against the moment its tick was due on the server (ms) */
const snapshotAge = new Hist([25, 50, 100]);
/** the gap between one snapshot and the next, as a bot sees it (ms) */
const snapshotGap = new Hist([50, 100, 250]);
const contactAge = new Hist();
/** how late this process sends a frame's inputs: if the bots cannot keep up, the run says so */
const sendLate = new Hist();
const counts = { snapshots: 0, snapshotBytes: 0, contacts: 0, contactBytes: 0, inputs: 0, inputBytes: 0, decoded: 0 };
/** what a bot saw happen to its connection, for the shutdown runs */
const events: { room: number; client: number; what: string; at: number; code?: number; reason?: string; sinceLast?: number }[] = [];
const closes: Record<string, number> = {};
/** this process's CPU time when counting began, so the run can say how much CPU the bots took in the window */
let cpuFrom: NodeJS.CpuUsage | null = null;
let socketRead = 0;
let socketWritten = 0;

class Bot {
  ws: Ws | null = null;
  private frame = 0;
  private readonly history: Intent[] = [];
  private hz = 120;
  private tick0 = 0;
  private lastTick = 0;
  private lastAt = 0;
  private countFrom = Infinity;
  private stalled = false;
  private socket: Socket | null = null;
  open = false;
  closed = false;

  constructor(
    readonly room: number,
    readonly client: number,
    private readonly url: string,
  ) {}

  connect(): Promise<void> {
    return new Promise((resolve) => {
      const ws: Ws = new WebSocket(this.url, { perMessageDeflate: false, rejectUnauthorized: false });
      this.ws = ws;
      ws.on('open', () => {
        this.socket = ws._socket;
        resolve();
      });
      ws.on('error', (err) => {
        events.push({ room: this.room, client: this.client, what: `error ${err.message}`, at: wallNow() });
        resolve();
      });
      ws.on('message', (data, isBinary) => this.heard(data, isBinary));
      ws.on('close', (code, reason) => {
        this.open = false;
        this.closed = true;
        closes[code] = (closes[code] ?? 0) + 1;
        socketRead += this.socket?.bytesRead ?? 0;
        socketWritten += this.socket?.bytesWritten ?? 0;
        events.push({
          room: this.room,
          client: this.client,
          what: 'close',
          at: wallNow(),
          code,
          reason: reason.toString(),
          sinceLast: this.lastAt ? performance.now() - this.lastAt : -1,
        });
        resolve();
        left();
      });
    });
  }

  private heard(data: Buffer, isBinary: boolean): void {
    const now = performance.now();
    if (!isBinary) {
      const m = JSON.parse(data.toString()) as { t: string; hz: number; tick: number; tick0: number; inMs?: number; reason?: string };
      if (m.t === 'hello') {
        if (!cpuFrom) setTimeout(() => (cpuFrom = process.cpuUsage()), args.skip * 1000);
        cpuFrom ??= process.cpuUsage();
        this.hz = m.hz;
        this.tick0 = m.tick0;
        this.lastTick = m.tick;
        this.lastAt = now;
        this.countFrom = now + args.skip * 1000;
        this.open = true;
      } else if (m.t === 'clock') {
        this.tick0 = m.tick0;
      } else if (m.t === 'drain') {
        events.push({ room: this.room, client: this.client, what: `drain notice: ${m.reason}, closing in ${m.inMs} ms`, at: wallNow() });
      }
      return;
    }
    const counted = now >= this.countFrom;
    if (data[0] === PACKET_SNAPSHOT) {
      const tick = data.readUInt32LE(1);
      if (counted) {
        counts.snapshots++;
        counts.snapshotBytes += data.length;
        snapshotAge.add(wallNow() - (this.tick0 + (tick * 1000) / this.hz));
        snapshotGap.add(now - this.lastAt);
        // a real client reads every field. One in ten is decoded in full here, to keep the bots cheap
        if (counts.snapshots % 10 === 0) {
          decodeSnapshot(data);
          counts.decoded++;
        }
      }
      if (this.stalled) {
        this.stalled = false;
        events.push({ room: this.room, client: this.client, what: 'snapshots again', at: wallNow(), sinceLast: now - this.lastAt });
      }
      this.lastTick = tick;
      this.lastAt = now;
    } else if (data[0] === PACKET_CONTACT) {
      const ev = decodeContact(data);
      if (counted) {
        counts.contacts++;
        counts.contactBytes += data.length;
        contactAge.add(wallNow() - (this.tick0 + (ev.tick * 1000) / this.hz));
      }
    }
  }

  /** one frame: this frame's intent and the eight before it, stamped with where the room's tick should be by now */
  send(now: number): void {
    const ws = this.ws;
    if (!this.open || !ws || ws.readyState !== OPEN) return;
    this.history.unshift(botIntent(this.frame++, this.client, args.buttons));
    if (this.history.length > HISTORY + 1) this.history.pop();
    const tick = this.lastTick + Math.round(((now - this.lastAt) / 1000) * this.hz) + 2;
    const packet = encodeInput({ seat: this.client, tick, ackTick: this.lastTick, intents: this.history });
    ws.send(packet);
    if (now >= this.countFrom) {
      counts.inputs++;
      counts.inputBytes += packet.length;
    }
  }

  /** nothing has come for a while: the first sign a client has of a server that is gone without a close */
  watch(now: number): void {
    if (!this.open || this.stalled || now - this.lastAt < args.watchdog) return;
    this.stalled = true;
    events.push({ room: this.room, client: this.client, what: 'stalled: no snapshot', at: wallNow(), sinceLast: now - this.lastAt });
  }
}

const bots: Bot[] = [];
for (const t of args.targets) {
  for (let r = t.first; r < t.first + t.count; r++) {
    if (r % args.shards !== args.shard) continue;
    const port = t.port + ((r - t.first) % t.ports);
    for (let c = 0; c < args.clients; c++)
      bots.push(new Bot(r, c, `${args.tls ? 'wss' : 'ws'}://127.0.0.1:${port}/?room=${r}&client=${c}`));
  }
}

let remaining = bots.length;
function left(): void {
  if (--remaining > 0) return;
  finish();
}

function finish(): void {
  const result = {
    bots: bots.length,
    counts,
    snapshotAge: { ...snapshotAge.summary(), over: snapshotAge.over },
    snapshotGap: { ...snapshotGap.summary(), over: snapshotGap.over },
    contactAge: contactAge.summary(),
    closes,
    socketRead,
    socketWritten,
    sendLate: sendLate.summary(),
    cpu: cpuFrom ? (process.cpuUsage(cpuFrom).user + process.cpuUsage(cpuFrom).system) / 1e6 : 0,
    events: events.length > 400 ? events.slice(0, 400) : events,
  };
  if (args.out) writeFileSync(args.out, JSON.stringify(result));
  process.exit(0);
}

// connect forty at a time: a thousand handshakes at once would overrun the listen queue
for (let i = 0; i < bots.length; i += 40) await Promise.all(bots.slice(i, i + 40).map((b) => b.connect()));

// one timer for every bot of this process, aimed at each frame's own time
const t0 = performance.now();
let frames = 0;
function frame(): void {
  const now = performance.now();
  const due = Math.floor((now - t0) / FRAME_MS) + 1 - frames;
  if (due > 0) {
    sendLate.add(now - (t0 + frames * FRAME_MS));
    // a frame that was missed is not sent twice: the next packet carries its intent in the history
    frames += due;
    for (const b of bots) b.send(now);
    if (frames % 6 === 0) for (const b of bots) b.watch(now);
  }
  const delay = t0 + frames * FRAME_MS - performance.now();
  if (delay > 0) setTimeout(frame, Math.ceil(delay));
  else setImmediate(frame);
}
frame();

process.on('SIGTERM', () => {
  for (const b of bots) b.ws?.close();
  setTimeout(finish, 500);
});
