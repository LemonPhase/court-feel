// The players' stand-in: WebSocket clients (the `ws` package) that send inputs at game sizes and
// rates and record every snapshot and event they receive, and a UDP socket that does the same with
// datagrams. Several connections can carry the same stream (to see whether a stall on one hides
// behind another) or share one between them.
//   node client.mjs '{"out": "...", "meta": "...", "scratch": "...", "durMs": 180000, "tls": false, "conns": [...]}'
import dgram from 'node:dgram';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { tickAt } from './metrics.mjs';
import { KIND, PEER, PING_BYTES, PORT, Records, UDP_INPUT_BYTES, decode, encode, every, inputBytes, now } from './traffic.mjs';

const cfg = JSON.parse(process.argv[2]);
const { WebSocket: WS } = createRequire(path.join(cfg.scratch, 'x.js'))('ws');
const records = new Records();

const opened = cfg.conns.map(
  (c) =>
    new Promise((resolve, reject) => {
      const started = now();
      // the test certificate is self-signed
      const ws = new WS(`${cfg.tls ? 'wss' : 'ws'}://${PEER}:${PORT}/`, { perMessageDeflate: false, rejectUnauthorized: false });
      ws.on('open', () => {
        ws._socket.setNoDelay(c.nodelay);
        resolve({ ws, c, openMs: now() - started });
      });
      ws.on('message', (data) => records.add(c.id, decode(data), now()));
      ws.on('error', reject);
    }),
);

const links = await Promise.all(opened);
const t0 = now() + 1500;
const end = t0 + cfg.durMs;
for (const { ws, c } of links) {
  ws.send(JSON.stringify({ ...c, t0, end }));
  if (c.inputHz > 0) {
    const bytes = inputBytes(Math.round(120 / c.inputHz));
    every(t0, c.inputPhaseMs, 1000 / c.inputHz, end, (k) => ws.send(encode(KIND.input, k, tickAt(now(), t0), bytes)));
  }
}

// the same traffic as datagrams: what an unreliable, unordered channel would be given by this path
const udp = dgram.createSocket('udp4');
udp.on('message', (data) => records.add(100, decode(data), now()));
const start = JSON.stringify({ t0, end, snapHz: 60 });
for (let i = 0; i < 8; i++) setTimeout(() => udp.send(start, PORT, PEER), i * 100);
const tick = () => tickAt(now(), t0);
every(t0, 0, 1000 / 60, end, (k) => udp.send(encode(KIND.udpInput, k, tick(), UDP_INPUT_BYTES), PORT, PEER));
// a ping ten times a second: the round trip and the loss of the path itself, while the run goes on
every(t0, 3, 100, end, (k) => udp.send(encode(KIND.ping, k, tick(), PING_BYTES), PORT, PEER));

setTimeout(
  () => {
    records.save(cfg.out);
    fs.writeFileSync(cfg.meta, JSON.stringify({ t0, end, durMs: cfg.durMs, conns: cfg.conns, openMs: links.map((l) => l.openMs) }));
    for (const { ws } of links) ws.terminate();
    udp.close();
    process.exit(0);
  },
  end - now() + 3000,
);
