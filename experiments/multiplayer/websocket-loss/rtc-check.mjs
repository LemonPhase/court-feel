// An upgrade path, checked: does a browser open an unordered, unreliable WebRTC data channel to a
// Node server, with no STUN or TURN, and does it carry game traffic at 60 a second each way?
//   WSL_SCRATCH=... node rtc-check.mjs [seconds]
// The server is `node-datachannel` (libdatachannel) from WSL_SCRATCH/rtc/node_modules. The browser is
// the headless Chromium Playwright has installed. Everything is on this machine: the offer and the
// answer are carried by Playwright here, where a real server would carry them over its WebSocket.
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';
import { every, now } from './traffic.mjs';

const ndc = createRequire(path.join(process.env.WSL_SCRATCH, 'rtc', 'x.js'))('node-datachannel');
const SECONDS = Number(process.argv[2] ?? 20);
const INPUT_BYTES = 110;
const SNAPSHOT_BYTES = 394;
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))];
const ms = (v) => v.toFixed(2);

const browser = await chromium.launch();
const page = await browser.newPage();

// ---- the server's end
const server = new ndc.PeerConnection('server', { iceServers: [] });
const got = { inputs: 0, inputGaps: [], last: 0, bytes: 0 };
let channel = null;
const serverCandidates = [];
server.onLocalDescription((sdp, type) => page.evaluate(([s, t]) => window.answer(s, t), [sdp, type]));
server.onLocalCandidate((candidate, mid) => {
  serverCandidates.push(candidate);
  page.evaluate(([c, m]) => window.candidate(c, m), [candidate, mid]);
});
server.onDataChannel((dc) => {
  channel = dc;
  dc.onMessage((message) => {
    const b = Buffer.from(message);
    if (b[0] === 9) {
      // a ping: sent straight back, so the page can time the round trip on its own clock
      dc.sendMessageBinary(b);
      return;
    }
    const t = Number(process.hrtime.bigint()) / 1e6;
    if (got.last) got.inputGaps.push(t - got.last);
    got.last = t;
    got.inputs++;
    got.bytes = b.length;
  });
});
await page.exposeFunction('toServer', (kind, a, b) => {
  if (kind === 'offer') server.setRemoteDescription(a, b);
  else server.addRemoteCandidate(a, b);
});

// ---- the browser's end
const opened = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const started = performance.now();
      const pc = new RTCPeerConnection({ iceServers: [] });
      const dc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
      dc.binaryType = 'arraybuffer';
      window.dc = dc;
      window.pc = pc;
      window.offered = [];
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        window.offered.push(e.candidate.candidate);
        window.toServer('candidate', e.candidate.candidate, e.candidate.sdpMid);
      };
      window.answer = (sdp, type) => pc.setRemoteDescription({ sdp, type });
      window.candidate = (candidate, sdpMid) => pc.addIceCandidate({ candidate, sdpMid });
      dc.onopen = () => resolve({ ms: performance.now() - started, ordered: dc.ordered, maxRetransmits: dc.maxRetransmits });
      pc.createOffer().then(async (offer) => {
        await pc.setLocalDescription(offer);
        window.toServer('offer', offer.sdp, offer.type);
      });
    }),
);
// the browser made the channel, so its settings are the channel's: the open message carries them to the server
console.log(`open after ${opened.ms.toFixed(0)} ms; the channel: ordered ${opened.ordered}, maxRetransmits ${opened.maxRetransmits}`);

// ---- traffic: inputs up and snapshots down at 60 a second, a ping ten times a second
let seq = 0;
const snapshot = Buffer.alloc(SNAPSHOT_BYTES, 0x5a);
const stopSending = every(now(), 0, 1000 / 60, now() + SECONDS * 1000, () => {
  snapshot.writeUInt8(3, 0);
  snapshot.writeUInt32LE(seq++, 1);
  if (channel.isOpen()) channel.sendMessageBinary(snapshot);
});
const result = await page.evaluate(
  ([seconds, inputBytes]) =>
    new Promise((resolve) => {
      const dc = window.dc;
      const r = { sent: 0, snapshots: 0, seqs: [], gaps: [], rtts: [], last: 0, outOfOrder: 0, top: -1, bytes: 0 };
      dc.onmessage = (e) => {
        const v = new DataView(e.data);
        const t = performance.now();
        if (v.getUint8(0) === 9) {
          r.rtts.push(t - v.getFloat64(1, true));
          return;
        }
        const s = v.getUint32(1, true);
        if (s < r.top) r.outOfOrder++;
        r.top = Math.max(r.top, s);
        r.seqs.push(s);
        if (r.last) r.gaps.push(t - r.last);
        r.last = t;
        r.snapshots++;
        r.bytes = e.data.byteLength;
      };
      const t0 = performance.now();
      let k = 0;
      let pings = 0;
      const step = () => {
        const t = performance.now();
        if (t - t0 >= seconds * 1000) return resolve({ ...r, pings, candidatePair: null });
        while (t0 + (k * 1000) / 60 <= t) {
          const b = new Uint8Array(inputBytes);
          b[0] = 1;
          dc.send(b);
          r.sent++;
          if (k % 6 === 0) {
            const p = new DataView(new ArrayBuffer(32));
            p.setUint8(0, 9);
            p.setFloat64(1, performance.now(), true);
            dc.send(p.buffer);
            pings++;
          }
          k++;
        }
        setTimeout(step, Math.max(0, Math.ceil(t0 + (k * 1000) / 60 - performance.now())));
      };
      step();
    }),
  [SECONDS, INPUT_BYTES],
);
stopSending();
await new Promise((resolve) => setTimeout(resolve, 300));
const pair = await page.evaluate(async () => {
  const stats = await window.pc.getStats();
  const all = [...stats.values()];
  const p = all.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded');
  const kind = (id) => {
    const c = all.find((s) => s.id === id);
    return c ? `${c.candidateType} ${c.protocol}` : '';
  };
  return p ? { local: kind(p.localCandidateId), remote: kind(p.remoteCandidateId) } : null;
});

const gaps = Float64Array.from(result.gaps).sort();
const upGaps = Float64Array.from(got.inputGaps).sort();
const rtts = Float64Array.from(result.rtts).sort();
const kinds = (list) => [...new Set(list.map((c) => c.split(' ').slice(7, 8).concat(c.split(' ')[2].toLowerCase()).join(' ')))].join(', ');
console.log(`candidates: the server offered ${kinds(serverCandidates)}; the pair in use at the browser: ${pair?.local} to ${pair?.remote}`);
console.log(
  `inputs (${got.bytes} bytes): the browser sent ${result.sent}, the server received ${got.inputs}; ` +
    `gap between arrivals median ${ms(pct(upGaps, 50))} ms, p99 ${ms(pct(upGaps, 99))}, max ${ms(pct(upGaps, 100))}`,
);
console.log(
  `snapshots (${result.bytes} bytes): the server sent ${seq}, the browser received ${result.snapshots}, ${result.outOfOrder} out of order; ` +
    `gap between arrivals median ${ms(pct(gaps, 50))} ms, p99 ${ms(pct(gaps, 99))}, max ${ms(pct(gaps, 100))}`,
);
console.log(
  `round trip by ping: ${result.rtts.length} of ${result.pings} answered, median ${ms(pct(rtts, 50))} ms, p99 ${ms(pct(rtts, 99))}, max ${ms(pct(rtts, 100))}`,
);
await browser.close();
server.close();
ndc.cleanup();
