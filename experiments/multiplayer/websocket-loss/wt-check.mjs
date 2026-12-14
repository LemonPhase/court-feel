// An upgrade path, checked: does a browser open a WebTransport session to a Node server and do its
// datagrams carry game traffic at 60 a second each way?
//   WSL_SCRATCH=... node wt-check.mjs [seconds]
// The server is `@fails-components/webtransport` (HTTP/3 by a prebuilt quiche binding) from
// WSL_SCRATCH/wt/node_modules. The browser is the headless Chromium Playwright has installed, told
// to trust the server's short-lived test certificate by its hash. Everything is on this machine.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { every, now } from './traffic.mjs';

const dir = path.join(process.env.WSL_SCRATCH, 'wt');
const { Http3Server } = await import(pathToFileURL(path.join(dir, 'node_modules/@fails-components/webtransport/lib/index.node.js')).href);
const SECONDS = Number(process.argv[2] ?? 20);
const PORT = 4433;
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))];
const ms = (v) => v.toFixed(2);

// a browser takes a certificate by its hash only if it is ECDSA and valid for less than two weeks
const key = path.join(dir, 'wt-key.pem');
const cert = path.join(dir, 'wt-cert.pem');
execFileSync('openssl', ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', key]);
execFileSync('openssl', [
  ...['req', '-x509', '-new', '-key', key, '-days', '10', '-subj', '/CN=127.0.0.1', '-out', cert],
  ...['-addext', 'subjectAltName=IP:127.0.0.1'],
]);
const hash = [
  ...createHash('sha256')
    .update(new X509Certificate(fs.readFileSync(cert)).raw)
    .digest(),
];

const h3 = new Http3Server({
  port: PORT,
  host: '127.0.0.1',
  secret: 'websocket-loss-check',
  cert: fs.readFileSync(cert),
  privKey: fs.readFileSync(key),
});
h3.startServer();
await h3.ready;

const got = { inputs: 0, gaps: [], last: 0, bytes: 0 };
let sent = 0;
(async () => {
  const sessions = h3.sessionStream('/game').getReader();
  const { value: session } = await sessions.read();
  await session.ready;
  const writer = session.datagrams.writable.getWriter();
  const reader = session.datagrams.readable.getReader();
  const snapshot = Buffer.alloc(394, 0x5a);
  every(now(), 0, 1000 / 60, now() + SECONDS * 1000, () => {
    snapshot.writeUInt8(3, 0);
    snapshot.writeUInt32LE(sent++, 1);
    writer.write(new Uint8Array(snapshot)).catch(() => {});
  });
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    if (value[0] === 9) {
      // a ping: sent straight back, so the page can time the round trip on its own clock
      writer.write(value).catch(() => {});
      continue;
    }
    const t = now();
    if (got.last) got.gaps.push(t - got.last);
    got.last = t;
    got.inputs++;
    got.bytes = value.length;
  }
})();

// WebTransport needs a secure context: a page from http://localhost is one
const site = http.createServer((_req, res) => res.end('<!doctype html><title>check</title>')).listen(0, '127.0.0.1');
await new Promise((resolve) => site.on('listening', resolve));
// no proxy for this browser: QUIC goes straight to the server
const browser = await chromium.launch({ args: ['--no-proxy-server'] });
const page = await browser.newPage();
await page.goto(`http://localhost:${site.address().port}/`);

const result = await page.evaluate(
  async ([port, hashBytes, seconds]) => {
    const started = performance.now();
    const wt = new WebTransport(`https://127.0.0.1:${port}/game`, {
      serverCertificateHashes: [{ algorithm: 'sha-256', value: new Uint8Array(hashBytes) }],
    });
    await wt.ready;
    const r = {
      openMs: performance.now() - started,
      sent: 0,
      pings: 0,
      snapshots: 0,
      outOfOrder: 0,
      top: -1,
      gaps: [],
      rtts: [],
      last: 0,
      bytes: 0,
    };
    r.maxDatagramSize = wt.datagrams.maxDatagramSize;
    const writer = wt.datagrams.writable.getWriter();
    const reader = wt.datagrams.readable.getReader();
    (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        const t = performance.now();
        const v = new DataView(value.buffer, value.byteOffset, value.byteLength);
        if (value[0] === 9) {
          r.rtts.push(t - v.getFloat64(1, true));
          continue;
        }
        const s = v.getUint32(1, true);
        if (s < r.top) r.outOfOrder++;
        r.top = Math.max(r.top, s);
        if (r.last) r.gaps.push(t - r.last);
        r.last = t;
        r.snapshots++;
        r.bytes = value.byteLength;
      }
    })();
    await new Promise((resolve) => {
      const t0 = performance.now();
      let k = 0;
      const step = () => {
        const t = performance.now();
        if (t - t0 >= seconds * 1000) return resolve();
        while (t0 + (k * 1000) / 60 <= t) {
          const b = new Uint8Array(110);
          b[0] = 1;
          writer.write(b);
          r.sent++;
          if (k % 6 === 0) {
            const p = new DataView(new ArrayBuffer(32));
            p.setUint8(0, 9);
            p.setFloat64(1, performance.now(), true);
            writer.write(new Uint8Array(p.buffer));
            r.pings++;
          }
          k++;
        }
        setTimeout(step, Math.max(0, Math.ceil(t0 + (k * 1000) / 60 - performance.now())));
      };
      step();
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    return r;
  },
  [PORT, hash, SECONDS],
);

const gaps = Float64Array.from(result.gaps).sort();
const upGaps = Float64Array.from(got.gaps).sort();
const rtts = Float64Array.from(result.rtts).sort();
console.log(
  `session ready after ${result.openMs.toFixed(0)} ms; the largest datagram the browser will send: ${result.maxDatagramSize} bytes`,
);
console.log(
  `inputs (${got.bytes} bytes): the browser sent ${result.sent}, the server received ${got.inputs}; ` +
    `gap between arrivals median ${ms(pct(upGaps, 50))} ms, p99 ${ms(pct(upGaps, 99))}, max ${ms(pct(upGaps, 100))}`,
);
console.log(
  `snapshots (${result.bytes} bytes): the server sent ${sent}, the browser received ${result.snapshots}, ${result.outOfOrder} out of order; ` +
    `gap between arrivals median ${ms(pct(gaps, 50))} ms, p99 ${ms(pct(gaps, 99))}, max ${ms(pct(gaps, 100))}`,
);
console.log(
  `round trip by ping: ${result.rtts.length} of ${result.pings} answered, median ${ms(pct(rtts, 50))} ms, p99 ${ms(pct(rtts, 99))}, max ${ms(pct(rtts, 100))}`,
);
await browser.close();
site.close();
h3.stopServer();
process.exit(0);
