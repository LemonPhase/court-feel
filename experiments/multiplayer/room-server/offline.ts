import process from 'node:process';
import { decodeInput, encodeInput } from '../webrtc-loopback/codec';
import { botIntent } from './hands';
import { HZ, Room } from './room';
import { Hist } from './stats';

// Checks that need no socket, run in plain Node from the bundle (node offline.mjs <what>):
//
//   cost       what one step costs outside Vitest, for the four ways a room's seat can be played
//   isolation  does a room play the same alone as it does with other rooms stepped between its ticks?
//   spikes     which steps are slow, and how much of that is garbage collection
//   sizes      what a room puts on the wire: snapshot sizes, contact events a second, codec costs

const what = process.argv[2] ?? 'cost';
const us = (ms: number): string => (ms * 1000).toFixed(1);

function cost(): void {
  const seconds = Number(process.argv[3] ?? 300);
  const cases: [string, boolean, 'idle' | 'stick' | 'buttons'][] = [
    ['human seat, idle hands (the Vitest figure)', false, 'idle'],
    ['human seat, bot hands with buttons', false, 'buttons'],
    ['brain in the seat, idle hands', true, 'idle'],
    ['brain in the seat, bot stick and look', true, 'stick'],
  ];
  // one case a process (`cost <seconds> <case>`): the engine's compiled code from one case changes the next one's numbers
  const only = process.argv[4] === undefined ? null : Number(process.argv[4]);
  for (const [name, autoUser, hands] of only === null ? cases : [cases[only]]) {
    const room = new Room({ seed: 2024, pos: 'S', autoUser });
    const h = new Hist([1, 4, 1000 / HZ]);
    // slow steps (over 1 ms) on a tick with a touch, and without
    let slowTouch = 0;
    let slowOther = 0;
    const play = (ticks: number, timed: (ms: number) => void): void => {
      for (let i = 0; i < ticks; i++) {
        if (hands !== 'idle' && (room.tick & 1) === 0) room.hear(botIntent(room.tick >> 1, 0, hands === 'buttons'));
        room.step(timed);
        room.outbox.length = 0;
      }
    };
    play(20 * HZ, () => {});
    const touches0 = room.touches;
    const points0 = room.points;
    const t0 = performance.now();
    let before = room.touches;
    play(seconds * HZ, (ms) => {
      h.add(ms);
      if (ms > 1) {
        if (room.touches > before) slowTouch++;
        else slowOther++;
      }
      before = room.touches;
    });
    const wall = performance.now() - t0;
    const s = h.summary();
    console.log(
      [
        name,
        `mean ${us(s.mean)} us`,
        `p50 ${us(s.p50)} us`,
        `p99 ${us(s.p99)} us`,
        `p99.9 ${us(s.p999)} us`,
        `max ${s.max.toFixed(2)} ms`,
        `a minute: ${((h.over[0] / seconds) * 60).toFixed(1)} over 1 ms, ${((h.over[1] / seconds) * 60).toFixed(1)} over 4 ms, ${((h.over[2] / seconds) * 60).toFixed(1)} over 8.33 ms`,
        `slow steps on a touch ${slowTouch}, not on one ${slowOther}`,
        `touches/s ${((room.touches - touches0) / seconds).toFixed(2)}`,
        `points/min ${(((room.points - points0) / seconds) * 60).toFixed(1)}`,
        `realtime x${((seconds * 1000) / wall).toFixed(0)}`,
      ].join(' | '),
    );
  }
}

/** a number that changes if any athlete or the ball is anywhere else on any tick */
function fingerprint(room: Room, acc: number): number {
  const mix = (h: number, x: number): number => {
    // the bits of the double, folded: equal only for the same number
    f64[0] = x;
    return (Math.imul(h ^ u32[0], 16777619) ^ u32[1]) >>> 0;
  };
  let h = acc;
  const b = room.sim.ball.state;
  h = mix(mix(mix(h, b.p.x), b.p.y), b.p.z);
  for (const a of room.sim.athletes) h = mix(mix(mix(h, a.pos.x), a.pos.y), a.pos.z);
  return h;
}
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

function isolation(): void {
  const seconds = Number(process.argv[3] ?? 300);
  for (const seed of [7, 8, 9]) {
    const alone = new Room({ seed, pos: 'S', autoUser: true });
    let a = 2166136261;
    for (let i = 0; i < seconds * HZ; i++) {
      alone.step(() => {});
      a = fingerprint(alone, a);
    }
    // the same room again, with four others stepped between each of its ticks
    const again = new Room({ seed, pos: 'S', autoUser: true });
    const others = [101, 102, 103, 104].map((s) => new Room({ seed: s, pos: 'OH', autoUser: true }));
    let b = 2166136261;
    for (let i = 0; i < seconds * HZ; i++) {
      again.step(() => {});
      b = fingerprint(again, b);
      for (const o of others) o.step(() => {});
    }
    console.log(
      `seed ${seed}: alone ${a.toString(16)} (${alone.touches} touches, ${alone.points} points) | among four other rooms ${b.toString(16)} (${again.touches} touches, ${again.points} points) | ${a === b ? 'same play' : 'DIFFERENT PLAY'}`,
    );
  }
}

function sizes(): void {
  const seconds = Number(process.argv[3] ?? 300);
  const room = new Room({ seed: 2024, pos: 'S', autoUser: true });
  const encode = new Hist();
  let bytes = 0;
  let min = Infinity;
  let max = 0;
  let snaps = 0;
  let contactBytes = 0;
  let contacts = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    room.step(() => {});
    for (const c of room.outbox) {
      contacts++;
      contactBytes += c.length;
    }
    room.outbox.length = 0;
    if (i % 2 === 0) {
      const a = performance.now();
      const s = room.snapshot();
      encode.add(performance.now() - a);
      snaps++;
      bytes += s.length;
      min = Math.min(min, s.length);
      max = Math.max(max, s.length);
    }
  }
  const e = encode.summary();
  console.log(`snapshot bytes: mean ${(bytes / snaps).toFixed(1)}, min ${min}, max ${max} (${snaps} snapshots at 60 a second)`);
  console.log(`snapshot build and encode: mean ${us(e.mean)} us, p99 ${us(e.p99)} us, max ${e.max.toFixed(2)} ms`);
  console.log(`contact events: ${(contacts / seconds).toFixed(2)} a second, ${contactBytes / Math.max(1, contacts)} bytes each`);
  // the input packet: the newest intent and the eight before it
  const history = Array.from({ length: 9 }, (_, k) => botIntent(1000 - k, 0, true));
  const packet = encodeInput({ seat: 0, tick: 2000, ackTick: 1990, intents: history });
  const n = 200000;
  let t0 = performance.now();
  for (let i = 0; i < n; i++) decodeInput(packet);
  const dec = (performance.now() - t0) / n;
  t0 = performance.now();
  for (let i = 0; i < n; i++) encodeInput({ seat: 0, tick: 2000, ackTick: 1990, intents: history });
  const enc = (performance.now() - t0) / n;
  console.log(`input packet: ${packet.length} bytes, decode ${us(dec)} us, encode ${us(enc)} us`);
}

/** which steps are slow, and how much of each is the engine collecting garbage */
async function spikes(): Promise<void> {
  const seconds = Number(process.argv[3] ?? 300);
  const gcs: { start: number; ms: number; kind: number }[] = [];
  const obs = new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      gcs.push({ start: e.startTime, ms: e.duration, kind: (e as unknown as { detail: { kind: number } }).detail.kind });
  });
  obs.observe({ entryTypes: ['gc'] });
  const room = new Room({ seed: 2024, pos: 'S', autoUser: true });
  for (let i = 0; i < 20 * HZ; i++) room.step(() => {});
  await new Promise((r) => setTimeout(r, 50));
  gcs.length = 0;
  const slow: { start: number; ms: number; t: number; touch: boolean }[] = [];
  let before = room.touches;
  let total = 0;
  for (let i = 0; i < seconds * HZ; i++) {
    const a = performance.now();
    room.step((ms) => {
      total += ms;
      if (ms > 1) slow.push({ start: a, ms, t: room.sim.simTime, touch: room.touches > before });
    });
    before = room.touches;
    room.outbox.length = 0;
  }
  await new Promise((r) => setTimeout(r, 50));
  obs.disconnect();
  let gcInSlow = 0;
  let slowWithGc = 0;
  for (const s of slow) {
    const inside = gcs.filter((g) => g.start < s.start + s.ms && g.start + g.ms > s.start);
    const ms = inside.reduce((x, g) => x + g.ms, 0);
    if (ms > 0) slowWithGc++;
    gcInSlow += ms;
  }
  const slowMs = slow.reduce((x, s) => x + s.ms, 0);
  const gcMs = gcs.reduce((x, g) => x + g.ms, 0);
  console.log(
    `${seconds} s of play: all steps ${total.toFixed(0)} ms, of which ${slow.length} steps over 1 ms take ${slowMs.toFixed(0)} ms`,
  );
  console.log(
    `garbage collections: ${gcs.length}, ${gcMs.toFixed(0)} ms in all, longest ${Math.max(0, ...gcs.map((g) => g.ms)).toFixed(2)} ms`,
  );
  console.log(
    `slow steps with a collection inside: ${slowWithGc} of ${slow.length}, ${gcInSlow.toFixed(0)} ms of their ${slowMs.toFixed(0)} ms`,
  );
  console.log(`slow steps on a tick with a touch: ${slow.filter((s) => s.touch).length}`);
  const worst = [...slow].sort((x, y) => y.ms - x.ms).slice(0, 12);
  for (const s of worst) console.log(`  ${s.ms.toFixed(2)} ms at ${s.t.toFixed(2)} s${s.touch ? ' (a touch)' : ''}`);
}

if (what === 'cost') cost();
else if (what === 'spikes') await spikes();
else if (what === 'isolation') isolation();
else if (what === 'sizes') sizes();
else {
  console.error('usage: node offline.mjs cost|spikes|isolation|sizes [seconds]');
  process.exit(1);
}
