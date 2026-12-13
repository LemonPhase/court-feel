// The rented machine's stand-in: one Node process that holds rooms and speaks the same WebSocket
// protocol as the Durable Object (worker.ts), from the same bundle, so the same client measures
// both and the runtime is the only thing that differs.
//
//   node node-server.mjs <room.node.mjs> <dir whose node_modules holds ws> [port]
//
// It reads `performance.now()`, a clock that moves while code runs and counts in microseconds:
// the thing Cloudflare's runtime withholds.
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';

const [bundlePath, modulesAt, port = '8790'] = process.argv.slice(2);
if (!bundlePath || !modulesAt) {
  console.error('usage: node node-server.mjs <room.node.mjs> <dir whose node_modules holds ws> [port]');
  process.exit(1);
}
const { RoomLoop, bench } = await import(bundlePath);
const { WebSocketServer } = createRequire(path.join(path.resolve(modulesAt), 'package.json'))('ws');

/** room name -> { loop, driver, period, sockets, timer } */
const rooms = new Map();

function wake(room) {
  room.loop.wake(
    performance.now(),
    () => performance.now(),
    (bytes) => {
      for (const ws of room.sockets) ws.send(bytes);
    },
  );
}

function start(room) {
  if (room.driver === 'interval') room.timer = setInterval(() => wake(room), room.period);
  else if (room.driver === 'timeout') {
    const again = () => {
      room.timer = setTimeout(() => {
        wake(room);
        if (room.timer !== null) again();
      }, room.period);
    };
    again();
  }
}

const stats = (room) => ({
  roomInMemory: true,
  driver: room.driver,
  period: room.period,
  sockets: room.sockets.size,
  heapUsedMiB: Number((process.memoryUsage().heapUsed / 2 ** 20).toFixed(1)),
  rssMiB: Number((process.memoryUsage().rss / 2 ** 20).toFixed(1)),
  loop: room.loop.stats(),
});

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const q = url.searchParams;
  const json = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body, null, 1));
  if (url.pathname === '/bench') {
    const seconds = Number(q.get('seconds') ?? 120);
    const t0 = performance.now();
    const result = bench(Number(q.get('seed') ?? 7), seconds, Number(q.get('snap') ?? 0));
    json({ ...result, seconds, insideMs: Number((performance.now() - t0).toFixed(1)) });
  } else if (url.pathname === '/stats') {
    const room = rooms.get(q.get('room') ?? '');
    json(room ? stats(room) : { roomInMemory: false, process: process.memoryUsage() });
  } else res.writeHead(404).end('not here');
});

const sockets = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });
sockets.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const name = q.get('room') ?? 'a';
  let room = rooms.get(name);
  if (!room) {
    room = {
      driver: q.get('driver') ?? 'interval',
      period: Number(q.get('period') ?? 4),
      sockets: new Set(),
      timer: null,
      loop: new RoomLoop({
        seed: Number(q.get('seed') ?? 7),
        hands: q.get('hands') === '1',
        snapHz: Number(q.get('snap') ?? 30),
        pace: q.get('pace') ?? 'clock',
      }),
    };
    rooms.set(name, room);
    start(room);
  }
  room.sockets.add(ws);
  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      const text = data.toString();
      if (text[0] === 'p') ws.send(`${text},${room.loop.room.tick},${Date.now()}`);
      else if (text === 'stats') ws.send(JSON.stringify(stats(room)));
      return;
    }
    room.loop.room.input(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    if (room.driver === 'message') wake(room);
  });
  ws.on('close', () => {
    room.sockets.delete(ws);
    if (!room.sockets.size) {
      clearTimeout(room.timer);
      room.timer = null;
      rooms.delete(name);
    }
  });
});

server.listen(Number(port), '127.0.0.1', () => console.log(`node room server, pid ${process.pid}, on http://127.0.0.1:${port}`));
