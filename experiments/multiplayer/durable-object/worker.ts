import { RoomLoop, type Pace } from './loop';
import { bench, HZ } from './room';

// A Worker with one Durable Object class that holds a room: the real Mini Rally, stepped at
// 120 Hz of real time while a WebSocket is open, snapshots to every socket, input packets in.
// It is a measuring probe, not the start of a room server: every way of driving the loop is behind
// a switch on the link, and nothing is kept in storage.
//
//   GET /probe                         what the runtime has, and whether its clock moves while code runs
//   GET /bench?seed=7&seconds=120      a rally played flat out inside an object (the caller times it)
//   GET /stats?room=a                  what the room's loop has counted
//   GET /ws?room=a&driver=interval     a WebSocket into the room. More switches:
//         driver   interval | timeout | alarm | message | none   what wakes the loop
//         period   ms between wakes for interval, timeout and alarm (default 4)
//         pace     clock | count       ticks owed by the clock, or one a wake (loop.ts)
//         snap     snapshots a second (default 30)
//         seed     the rally's dice (default 7)
//         hands    1: the seat is the client's, its input packets are played
//         hibernate 1: the socket is accepted with the WebSocket Hibernation API
//         linger   1: the loop keeps its timers when the last socket closes

// ---- the few names of the Workers runtime this file uses (its own types are a package this repository does not have)

interface RoomSocket {
  /** 'blob' unless it is set: with this compatibility date a binary message arrives as a Blob, as in a browser */
  binaryType: 'blob' | 'arraybuffer';
  accept(): void;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (ev: { data: string | ArrayBuffer | Blob }) => void): void;
  addEventListener(type: 'close' | 'error', listener: () => void): void;
}
declare const WebSocketPair: new () => { 0: RoomSocket; 1: RoomSocket };
interface ObjectState {
  readonly id: { toString(): string };
  readonly storage: { setAlarm(at: number): Promise<void>; deleteAlarm(): Promise<void> };
  acceptWebSocket(ws: RoomSocket): void;
  getWebSockets(): RoomSocket[];
}
interface ObjectStub {
  fetch(request: Request): Promise<Response>;
}
interface Env {
  ROOMS: { idFromName(name: string): unknown; get(id: unknown): ObjectStub };
}

type Driver = 'interval' | 'timeout' | 'alarm' | 'message' | 'none';

/** how many times this isolate has built an object: a second one for the same room means the first was put to sleep or thrown away */
let built = 0;

const json = (body: unknown): Response => new Response(JSON.stringify(body, null, 1), { headers: { 'content-type': 'application/json' } });

/** what the runtime has that the bundle, or a room server, might reach for */
function probe(): Record<string, unknown> {
  const g = globalThis as Record<string, unknown>;
  const names = [
    'setTimeout',
    'setInterval',
    'setImmediate',
    'queueMicrotask',
    'performance',
    'scheduler',
    'crypto',
    'WebSocket',
    'WebSocketPair',
    'TextEncoder',
    'structuredClone',
    'process',
    'Buffer',
    'require',
    'window',
    'document',
    'navigator',
    'requestAnimationFrame',
    'SharedArrayBuffer',
    'Atomics',
    'WebAssembly',
    'Worker',
  ];
  const has: Record<string, string> = {};
  for (const n of names) has[n] = typeof g[n];
  // does the clock move while code runs? Half a second of arithmetic, the clocks read before and after
  const d0 = Date.now();
  const p0 = performance.now();
  let x = 0;
  for (let i = 0; i < 2e8; i++) x += Math.sqrt(i);
  const dateMoved = Date.now() - d0;
  const perfMoved = performance.now() - p0;
  return {
    has,
    userAgent: (g.navigator as { userAgent?: string } | undefined)?.userAgent ?? null,
    versions: (g.process as { versions?: Record<string, string> } | undefined)?.versions ?? null,
    clockWhileRunning: { dateMovedMs: dateMoved, performanceMovedMs: perfMoved, work: x > 0 },
    performanceNowIsWhole: Number.isInteger(performance.now()),
  };
}

/**
 * What does the clock read inside a timer's callback that ran late? A timer is set for 5 ms, the
 * code then works for some 60 ms without yielding, and the callback reads the clock when it at last
 * runs: about 60 ms after the start is the real time, 5 ms is the time it was due.
 */
async function lateTimer(): Promise<Record<string, number>> {
  const t0 = Date.now();
  let inCallback = -1;
  const fired = new Promise<void>((resolve) =>
    setTimeout(() => {
      inCallback = Date.now() - t0;
      resolve();
    }, 5),
  );
  let x = 0;
  for (let i = 0; i < 4e7; i++) x += Math.sqrt(i);
  const afterWork = Date.now() - t0 + (x > 0 ? 0 : 1);
  await fired;
  return { timerDueAfterMs: 5, clockAfterTheWorkMs: afterWork, clockInTheLateCallbackMs: inCallback };
}

export class RoomObject {
  private readonly instance = ++built;
  private loop: RoomLoop | null = null;
  private driver: Driver = 'none';
  private period = 4;
  private linger = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly sockets = new Set<RoomSocket>();
  private hibernating = false;
  private alarms = 0;
  /** what a binary message arrives as in this runtime */
  private readonly kinds: string[] = [];

  constructor(private readonly ctx: ObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const q = url.searchParams;
    if (url.pathname === '/bench') {
      const seconds = Number(q.get('seconds') ?? 120);
      const d0 = Date.now();
      const result = bench(Number(q.get('seed') ?? 7), seconds, Number(q.get('snap') ?? 0), q.get('marks') === '1');
      // what the object's own clock says the run took: on Cloudflare this reads 0, since the clock stands still while code runs
      return json({ ...result, seconds, insideMs: Date.now() - d0 });
    }
    if (url.pathname === '/probe') return json({ where: 'the object', ...probe(), lateTimer: await lateTimer() });
    if (url.pathname === '/stats') return json(this.stats());
    if (url.pathname !== '/ws') return new Response('not here', { status: 404 });
    if (request.headers.get('upgrade') !== 'websocket') return new Response('a WebSocket is expected', { status: 426 });

    if (!this.loop) {
      this.driver = (q.get('driver') ?? 'interval') as Driver;
      this.period = Number(q.get('period') ?? 4);
      this.linger = q.get('linger') === '1';
      this.loop = new RoomLoop({
        seed: Number(q.get('seed') ?? 7),
        hands: q.get('hands') === '1',
        snapHz: Number(q.get('snap') ?? 30),
        pace: (q.get('pace') ?? 'clock') as Pace,
      });
      await this.start();
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    // without this the room would have to wait on a promise for the bytes of every input packet
    server.binaryType = 'arraybuffer';
    if (q.get('hibernate') === '1') {
      this.hibernating = true;
      this.ctx.acceptWebSocket(server);
    } else {
      server.accept();
      this.sockets.add(server);
      server.addEventListener('message', (ev) => this.heard(server, ev.data));
      server.addEventListener('close', () => this.left(server));
      server.addEventListener('error', () => this.left(server));
    }
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  // ---- the WebSocket Hibernation API's handlers: the runtime calls these on the class, and builds a new object first if this one was asleep

  webSocketMessage(ws: RoomSocket, data: string | ArrayBuffer | Blob): void {
    this.heard(ws, data);
  }

  webSocketClose(ws: RoomSocket): void {
    this.left(ws);
  }

  async alarm(): Promise<void> {
    this.alarms++;
    if (!this.loop || this.driver !== 'alarm') return;
    this.wake();
    if (this.everybody().length || this.linger) await this.ctx.storage.setAlarm(Date.now() + this.period);
  }

  // ---- the loop

  private everybody(): RoomSocket[] {
    return this.hibernating ? this.ctx.getWebSockets() : [...this.sockets];
  }

  private wake(): void {
    const loop = this.loop;
    if (!loop) return;
    const to = this.everybody();
    loop.wake(
      Date.now(),
      () => Date.now(),
      (bytes) => {
        for (const ws of to) {
          try {
            ws.send(bytes);
          } catch {
            this.left(ws);
          }
        }
      },
    );
    // a line every ten seconds of play, so the loop can be watched in the log with no request touching the object
    const tenth = Math.floor(loop.room.tick / (HZ * 10));
    if (tenth !== this.said) {
      this.said = tenth;
      console.log(`room instance ${this.instance}: tick ${loop.room.tick}, score ${loop.room.score()}, sockets ${to.length}`);
    }
  }
  private said = 0;

  private async start(): Promise<void> {
    if (this.driver === 'interval') this.timer = setInterval(() => this.wake(), this.period);
    else if (this.driver === 'timeout') this.again();
    else if (this.driver === 'alarm') await this.ctx.storage.setAlarm(Date.now() + this.period);
  }

  /** the timeout driver: one timer at a time, set again from inside its own callback */
  private again(): void {
    this.timer = setTimeout(() => {
      this.wake();
      if (this.timer !== null) this.again();
    }, this.period);
  }

  private stop(): void {
    if (this.timer !== null) {
      // one call clears either kind of timer
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private heard(ws: RoomSocket, data: string | ArrayBuffer | Blob): void {
    if (typeof data === 'string') {
      // 'p<the client's time>': answered at once with the tick, so the client can time the round trip
      if (data[0] === 'p') ws.send(`${data},${this.loop?.room.tick ?? -1},${Date.now()}`);
      else if (data === 'stats') ws.send(JSON.stringify(this.stats()));
      return;
    }
    const kind = Object.prototype.toString.call(data);
    if (!this.kinds.includes(kind)) this.kinds.push(kind);
    if (data instanceof ArrayBuffer) this.loop?.room.input(new Uint8Array(data));
    if (this.driver === 'message') this.wake();
  }

  private left(ws: RoomSocket): void {
    this.sockets.delete(ws);
    if (!this.everybody().length && !this.linger) this.stop();
  }

  private stats(): Record<string, unknown> {
    return {
      instance: this.instance,
      builtInThisIsolate: built,
      roomInMemory: this.loop !== null,
      driver: this.driver,
      period: this.period,
      sockets: this.everybody().length,
      alarms: this.alarms,
      binaryArrivesAs: this.kinds,
      loop: this.loop?.stats() ?? null,
    };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/probe' && url.searchParams.get('in') !== 'object')
      return json({ where: 'the Worker', ...probe(), lateTimer: await lateTimer() });
    const room = url.searchParams.get('room') ?? 'bench';
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
  },
};
