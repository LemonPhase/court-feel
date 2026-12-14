// What both ends of the experiment share: the game's packet sizes, the stamp inside each message,
// a timer aimed at each send's own time, and the record of what arrived.
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import process from 'node:process';

/** the simulation's tick (ms): 120 a second */
export const TICK_MS = 1000 / 120;
/** the server's port, TCP and UDP: the forwarder reads a packet's direction from it */
export const PORT = 9000;
/** the server listens here; the client connects to PEER, which the forwarder turns into LOCAL */
export const LOCAL = '10.77.0.1';
export const PEER = '10.77.0.2';

export const KIND = { input: 1, event: 2, snapshot: 3, udpInput: 4, udpSnapshot: 5, ping: 6, pong: 7 };

/** an input message with TCP: the header and one intent for each tick since the last send (webrtc-loopback/RESULTS.md, section 5) */
export const inputBytes = (ticksPerPacket) => 11 + 11 * ticksPerPacket;
/** an input datagram as the data-channel plan sends it: two new intents and the seven before them */
export const UDP_INPUT_BYTES = 110;
/** a contact event */
export const EVENT_BYTES = 105;
/** twelve athletes with none, three (the typical case) or all of them mid-action */
const SNAPSHOT_SIZES = [394, 352, 394, 436, 394, 520, 394, 366];
export const snapshotBytes = (seq) => SNAPSHOT_SIZES[seq % SNAPSHOT_SIZES.length];
export const UDP_SNAPSHOT_BYTES = 394;

/** CLOCK_MONOTONIC in ms: the same clock in every process on the machine, so no offset has to be estimated */
export const now = () => Number(process.hrtime.bigint()) / 1e6;

/**
 * A message of exactly `bytes` bytes. The stamp takes the place of game data, so the size on the
 * wire is the game's: type u8, seq u32, send time f64, tick u32, then filler.
 */
export function encode(kind, seq, tick, bytes) {
  const b = Buffer.allocUnsafe(bytes);
  b.fill(0x5a);
  b.writeUInt8(kind, 0);
  b.writeUInt32LE(seq, 1);
  b.writeDoubleLE(now(), 5);
  // a timer can fire a fraction of a millisecond before the first tick
  b.writeUInt32LE(Math.max(0, tick), 13);
  return b;
}

/** a datagram of the experiment also carries the forwarder's stamp: when it entered the path and when it was due out (ms) */
const STAMPED = new Set([KIND.udpInput, KIND.udpSnapshot, KIND.ping, KIND.pong]);
/** the smallest datagram that has room for the stamp */
export const PING_BYTES = 40;

export function decode(b) {
  const m = { kind: b.readUInt8(0), seq: b.readUInt32LE(1), sent: b.readDoubleLE(5), tick: b.readUInt32LE(13), entered: 0, due: 0 };
  if (STAMPED.has(m.kind)) {
    m.entered = b.readDoubleLE(17);
    m.due = b.readDoubleLE(25);
  }
  return m;
}

/**
 * Calls `fire(k)` for k = 0, 1, 2... at `t0 + phase + k * period` until `end`. Each timer is aimed at
 * its own send's time, so the rate is exact (a plain setInterval runs fast: its delay is cut to
 * whole milliseconds). A send the loop was too late for is made at once, in order.
 */
export function every(t0, phaseMs, periodMs, end, fire) {
  let k = 0;
  let timer = null;
  const step = () => {
    const t = now();
    while (t0 + phaseMs + k * periodMs <= t + 0.5) {
      if (t0 + phaseMs + k * periodMs >= end) return;
      fire(k++);
    }
    timer = setTimeout(step, Math.max(0, Math.ceil(t0 + phaseMs + k * periodMs - now())));
  };
  timer = setTimeout(step, Math.max(0, Math.ceil(t0 + phaseMs - now())));
  return () => clearTimeout(timer);
}

/**
 * What arrived: one row for each message (connection, kind, seq, tick, sent, received, and a datagram's stamp), kept in
 * memory until the end, in blocks made ahead of time so that recording never makes the process pause.
 */
const COLUMNS = 8;
export class Records {
  constructor() {
    this.blocks = [];
    this.used = Records.BLOCK;
  }
  add(conn, m, received) {
    if (this.used === Records.BLOCK) {
      this.blocks.push(new Float64Array(Records.BLOCK));
      this.used = 0;
    }
    this.blocks.at(-1).set([conn, m.kind, m.seq, m.tick, m.sent, received, m.entered, m.due], this.used);
    this.used += COLUMNS;
  }
  save(file) {
    const whole = this.blocks.map((b, i) => (i === this.blocks.length - 1 ? b.subarray(0, this.used) : b));
    fs.writeFileSync(file, Buffer.concat(whole.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))));
  }
}
Records.BLOCK = COLUMNS * 16384;

/** the rows of a file `Records.save` wrote */
export function readRecords(file) {
  const raw = fs.readFileSync(file);
  const f = new Float64Array(raw.buffer, raw.byteOffset, raw.byteLength / 8);
  const rows = [];
  for (let i = 0; i < f.length; i += COLUMNS) {
    const [conn, kind, seq, tick, sent, received, entered, due] = f.subarray(i, i + COLUMNS);
    rows.push({ conn, kind, seq, tick, sent, received, entered, due });
  }
  return rows;
}
