// The room server's stand-in: a WebSocket server (the `ws` package, perMessageDeflate off) that
// records every input it receives and sends each connection snapshots and events at game sizes and
// rates, and a UDP socket that does the same with datagrams, for the comparison.
//   node server.mjs '{"out": "...", "scratch": "...", "tls": null}'
import { Buffer } from 'node:buffer';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { tickAt } from './metrics.mjs';
import { EVENT_BYTES, KIND, LOCAL, PORT, Records, UDP_SNAPSHOT_BYTES, decode, encode, every, now, snapshotBytes } from './traffic.mjs';

const cfg = JSON.parse(process.argv[2]);
const { WebSocketServer } = createRequire(path.join(cfg.scratch, 'x.js'))('ws');
const records = new Records();
const stops = [];

const server = cfg.tls
  ? https.createServer({ key: fs.readFileSync(cfg.tls.key), cert: fs.readFileSync(cfg.tls.cert) })
  : http.createServer();
const wss = new WebSocketServer({ server, perMessageDeflate: false });

wss.on('connection', (ws) => {
  let conn = -1;
  ws.on('message', (data, isBinary) => {
    const received = now();
    if (isBinary) {
      records.add(conn, decode(data), received);
      return;
    }
    // the one text message: which connection this is and what to send it
    const c = JSON.parse(data.toString());
    conn = c.id;
    // `ws` turns Nagle's algorithm off on every socket; a case may turn it back on
    ws._socket.setNoDelay(c.nodelay);
    const tick = () => tickAt(now(), c.t0);
    const send = (kind, seq, bytes) => ws.readyState === 1 && ws.send(encode(kind, seq, tick(), bytes));
    if (c.snapHz > 0) stops.push(every(c.t0, c.snapPhaseMs, 1000 / c.snapHz, c.end, (k) => send(KIND.snapshot, k, snapshotBytes(k))));
    if (c.eventHz > 0) stops.push(every(c.t0, 7, 1000 / c.eventHz, c.end, (k) => send(KIND.event, k, EVENT_BYTES)));
  });
  ws.on('error', () => {});
});

const udp = dgram.createSocket('udp4');
let udpStarted = false;
udp.on('message', (data, from) => {
  const received = now();
  if (data[0] === 0x7b) {
    // '{': the client's start message, sent several times in case one is lost
    if (udpStarted) return;
    udpStarted = true;
    const c = JSON.parse(data.toString());
    stops.push(
      every(c.t0, 0, 1000 / c.snapHz, c.end, (k) =>
        udp.send(encode(KIND.udpSnapshot, k, tickAt(now(), c.t0), UDP_SNAPSHOT_BYTES), from.port, from.address),
      ),
    );
    return;
  }
  const m = decode(data);
  if (m.kind === KIND.ping) {
    const pong = Buffer.from(data);
    pong.writeUInt8(KIND.pong, 0);
    udp.send(pong, from.port, from.address);
  } else records.add(100, m, received);
});

process.on('SIGTERM', () => {
  for (const stop of stops) stop();
  records.save(cfg.out);
  process.exit(0);
});

udp.bind(PORT, LOCAL, () => server.listen(PORT, LOCAL, () => console.log('listening')));
