// The runner of the WebRTC loopback spike: `node run.mjs <experiment>`. RESULTS.md says what each
// one measures. Raw samples are written outside the repository (SPIKE_OUT, default the temp folder).
import os from 'node:os';
import process from 'node:process';
import { chromium } from 'playwright';
import { launchPlain } from './lib/cdp.mjs';
import { createRelay } from './lib/relay.mjs';
import { connect, connectedPair, openPair, outDir, save, serve } from './lib/harness.mjs';
import { Arrivals, REDUNDANCIES, simulate } from './lib/redundancy.mjs';
import { f, gaps, pct, summary, table } from './lib/stats.mjs';

/** an address as a kind, so no machine's addresses end up in a report */
const addressKind = (address) =>
  !address
    ? 'address hidden'
    : address.endsWith('.local')
      ? 'mDNS name'
      : address.startsWith('127.') || address === '::1'
        ? 'loopback address'
        : 'interface address';
/** the candidate pair in use, from getStats ("<type> <protocol> <address>:<port>"; the address is blank when it is an mDNS name) */
const kindOf = (candidate) => {
  const [type, protocol, address] = candidate.split(' ');
  return `${type} ${protocol}, ${addressKind(address.replace(/:\d+$/, ''))}`;
};
/** the candidates a side offered ("<protocol> <address> <type>"), as kinds */
const offeredKinds = (offered) =>
  [...new Set(offered.map((c) => c.split(' ')).map(([p, a, t]) => `${t} ${p.toLowerCase()} ${addressKind(a)}`))].join('; ');

const MDNS_OFF = '--disable-features=WebRtcHideLocalIpsWithMdns';

// ---------------------------------------------------------------------------------------------
// 1. does it connect, with what, and how fast

async function connectExperiment() {
  const site = await serve();
  // the default launch is the headless shell; `channel: 'chromium'` is the full browser in its new headless mode
  const full = { channel: 'chromium' };
  const variants = [
    { name: 'headless shell, two browser processes, no flags', separate: true, launch: {} },
    { name: `headless shell, two browser processes, ${MDNS_OFF}`, separate: true, launch: { args: [MDNS_OFF] } },
    { name: 'headless shell, one browser, two contexts, no flags', separate: false, launch: {} },
    { name: 'full Chromium (new headless), two browser processes, no flags', separate: true, launch: full },
    { name: `full Chromium (new headless), two browser processes, ${MDNS_OFF}`, separate: true, launch: { ...full, args: [MDNS_OFF] } },
    { name: 'full Chromium (new headless), one browser, two contexts, no flags', separate: false, launch: full },
  ];
  // with a display (xvfb-run), the full browser with a window too
  if (process.env.DISPLAY) {
    variants.push({ name: 'full Chromium with a window, two browser processes, no flags', separate: true, launch: { headless: false } });
    variants.push({
      name: `full Chromium with a window, two browser processes, ${MDNS_OFF}`,
      separate: true,
      launch: { headless: false, args: [MDNS_OFF] },
    });
  }
  const rows = [];
  const raw = { variants: [], timings: {} };
  for (const v of variants) {
    const pair = await openPair(site.url, { separate: v.separate, launch: v.launch });
    let cells;
    try {
      const link = await connect(pair, 10000);
      cells = ['yes', f(link.host.ms, 0), offeredKinds(link.host.offered), kindOf(link.host.remote)];
      raw.variants.push({ ...v, ok: true, link });
    } catch (e) {
      cells = [`no (${e.message})`, '-', '-', '-'];
      raw.variants.push({ ...v, ok: false, error: e.message });
    }
    rows.push([v.name, ...cells]);
    raw.version = pair.version;
    await pair.close();
  }
  console.log(`Chromium ${raw.version}, iceServers: [] (no STUN, no TURN)\n`);
  console.log(table(['setup', 'connects', 'ms', 'candidates the host offered', "the guest's candidate in use, as the host sees it"], rows));

  // ten runs each way, in the first setup that worked: new browser processes every time, and new pages in browsers left running
  const best = raw.variants.find((v) => v.ok);
  if (!best) throw new Error('nothing connected');
  const launch = best.launch;
  const timingRows = [];
  for (const mode of ['cold: two new browser processes each run', 'warm: new pages in the same two processes']) {
    const cold = mode.startsWith('cold');
    const browsers = cold ? null : [await chromium.launch(launch), ...(best.separate ? [await chromium.launch(launch)] : [])];
    if (!cold) await (await openPair(site.url, { browsers })).close();
    const runs = [];
    for (let n = 0; n < 10; n++) {
      const pair = await openPair(site.url, { separate: best.separate, launch, browsers });
      const link = await connect(pair);
      runs.push(link);
      await pair.close();
    }
    for (const b of browsers ?? []) await b.close();
    raw.timings[mode] = runs;
    for (const [who, pick] of [
      ['host page: RTCPeerConnection made to both channels open', (r) => r.host.ms],
      ['guest page: offer received to both channels open', (r) => r.guest.ms - r.guest.marks.find((m) => m[0] === 'remote-offer')[1]],
      ['runner: host told to start to both pages open', (r) => r.runnerMs],
    ]) {
      const s = summary(runs.map(pick));
      timingRows.push([mode, who, f(s.min, 1), f(s.p50, 1), f(s.mean, 1), f(s.max, 1)]);
    }
  }
  console.log(`\nTime to connect, 10 runs each (${best.name}), ms\n`);
  console.log(table(['runs', 'measured', 'min', 'median', 'mean', 'max'], timingRows));
  const steps = raw.timings['warm: new pages in the same two processes'][0].host.marks.map((m) => `${m[0]} ${m[1]}`).join(', ');
  console.log(`\nOne warm run's steps at the host (ms): ${steps}`);
  console.log(`raw: ${save('connect.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------
// 2a. which timer gives the steadiest 60 and 120 Hz

/** how steady a list of tick times is against the period it was asked for */
function steadiness(times, hz) {
  const period = 1000 / hz;
  const g = gaps(times);
  const s = summary(g);
  const within = (ms) => g.filter((x) => Math.abs(x - period) <= ms).length / g.length;
  const rate = ((times.length - 1) / (times[times.length - 1] - times[0])) * 1000;
  return [f(rate, 1), f(s.mean), f(s.sd), f(s.min), f(s.p95), f(s.p99), f(s.max), pct(within(1), 1), pct(within(2), 1)];
}

const CADENCE_HEAD = [
  'driver',
  'Hz asked',
  'main thread',
  'Hz got',
  'gap mean',
  'sd',
  'min',
  'p95',
  'p99',
  'max',
  'within 1 ms',
  'within 2 ms',
];

async function cadenceExperiment() {
  const durationMs = +(process.env.CADENCE_MS ?? 15000);
  const plain = await serve();
  const isolated = await serve({ isolated: true });
  const browser = await chromium.launch();
  const rows = [];
  const raw = [];
  const drivers = ['interval', 'timeout', 'raf', 'worker-interval', 'worker-timeout', 'worker-atomics'];
  for (const loadMs of [0, 8]) {
    const mainThread = loadMs ? `busy ${loadMs} ms a frame` : 'idle';
    for (const hz of [60, 120]) {
      for (const driver of drivers) {
        // only the atomics driver needs the isolated page; the rest run as the game's site is served today
        const page = await browser.newPage();
        await page.goto(driver === 'worker-atomics' ? isolated.url : plain.url);
        const r = await page.evaluate((o) => window.spike.cadence(o), { driver, hz, durationMs, loadMs });
        await page.close();
        raw.push({ driver, hz, loadMs, ...r });
        rows.push([driver, hz, mainThread, ...steadiness(r.main, hz)]);
        if (r.worker.length) rows.push([`${driver}, in the worker`, hz, mainThread, ...steadiness(r.worker, hz)]);
      }
      // a worker that owns its channel: the main thread is not in the path at all
      const pair = await connectedPair(plain.url);
      await pair.guest.evaluate(() => window.spike.recordStreams());
      const r = await pair.host.evaluate((o) => window.spike.ownedCadence(o), { hz, durationMs, loadMs });
      const got = await pair.guest.evaluate(() => window.spike.streams());
      await pair.close();
      raw.push({ driver: 'worker-owned', hz, loadMs, ...r, arrivals: got[0x23] });
      if (r.error) rows.push(['worker owns the channel', hz, mainThread, r.error, ...new Array(8).fill('-')]);
      else {
        rows.push(['worker owns the channel, sends', hz, mainThread, ...steadiness(r.worker, hz)]);
        rows.push(['worker owns the channel, arrivals at the guest', hz, mainThread, ...steadiness(got[0x23].at, hz)]);
      }
    }
  }
  await browser.close();
  console.log(`Send cadence, ${durationMs / 1000} s each, gaps between ticks in ms\n`);
  console.log(table(CADENCE_HEAD, rows));
  console.log(`raw: ${save('cadence.json', raw)}`);
  plain.close();
  isolated.close();
}

// ---------------------------------------------------------------------------------------------
// 2b. traffic at game rates

/** the driver the cadence experiment found steadiest among those that work on any page */
const DRIVER = 'worker-timeout';
/** IPv4 and UDP headers, which the browser's byte counts leave out */
const IP_UDP = 28;

/** run both sides' `traffic` at once: the guest sends inputs, the host snapshots */
async function runTraffic(pair, guest, host) {
  const [g, h] = await Promise.all([
    pair.guest.evaluate((o) => window.spike.traffic(o), { send: 'input', driver: DRIVER, ...guest }),
    pair.host.evaluate((o) => window.spike.traffic(o), { send: 'snapshot', driver: DRIVER, ...host }),
  ]);
  return { guest: g, host: h };
}

/** the far clock's lead over this side's, from the round trips that were quickest (the least was hidden in them) */
function clockOffset(pings) {
  const order = pings.rtt.map((r, i) => [r, pings.offset[i]]).sort((a, b) => a[0] - b[0]);
  const best = order.slice(0, Math.max(1, Math.ceil(order.length / 10))).map((x) => x[1]);
  return summary(best).p50;
}

/** one direction: what `from` sent against what `to` received */
function direction(from, to) {
  const sentCount = from.sent.times.length - from.sent.failed;
  const unique = new Set(to.got.tick).size;
  let newest = -1;
  let reordered = 0;
  for (const t of to.got.tick) {
    if (t < newest) reordered++;
    else newest = t;
  }
  const jitter = to.got.at.slice(1).map((at, i) => Math.abs(at - to.got.at[i] - (to.got.sent[i + 1] - to.got.sent[i])));
  const offset = to.pings.rtt.length ? clockOffset(to.pings) : NaN;
  const latency = to.got.at.map((at, i) => at - (to.got.sent[i] - offset));
  return {
    bytes: from.sent.bytes / sentCount,
    sent: sentCount,
    failed: from.sent.failed,
    received: unique,
    lost: sentCount - unique,
    duplicates: to.got.tick.length - unique,
    reordered,
    sendGap: summary(gaps(from.sent.times)),
    arrivalGap: summary(gaps(to.got.at)),
    jitter: summary(jitter),
    latency: summary(latency),
    bufferedBefore: summary(from.sent.bufferedBefore),
    bufferedBeforeNonZero: from.sent.bufferedBefore.filter((b) => b > 0).length / from.sent.bufferedBefore.length,
    bufferedAfter: summary(from.sent.bufferedAfter),
  };
}

const four = (s, d = 2) => [f(s.mean, d), f(s.p95, d), f(s.p99, d), f(s.max, d)];

async function trafficExperiment() {
  const durationMs = +(process.env.TRAFFIC_MS ?? 60000);
  const site = await serve();
  const combos = [
    { input: 60, state: 60 },
    { input: 60, state: 30 },
    { input: 120, state: 60 },
    { input: 120, state: 120 },
  ];
  const tables = { delivery: [], timing: [], rtt: [], buffered: [] };
  const raw = [];
  for (const c of combos) {
    const pair = await connectedPair(site.url);
    const r = await runTraffic(
      pair,
      { hz: c.input, durationMs, redundancy: 8, ticksPerPacket: 120 / c.input, pingHz: 20 },
      { hz: c.state, durationMs, pingHz: 20, eventHz: 4 },
    );
    await pair.close();
    const run = `in ${c.input} / state ${c.state}`;
    const dirs = { 'guest to host (input)': direction(r.guest, r.host), 'host to guest (snapshot)': direction(r.host, r.guest) };
    raw.push({
      ...c,
      durationMs,
      dirs,
      pings: { guest: r.guest.pings, host: r.host.pings },
      events: { sent: r.host.events.sent, got: r.guest.events.got },
    });
    for (const [name, d] of Object.entries(dirs)) {
      tables.delivery.push([
        run,
        name,
        f(d.bytes, 0),
        d.sent,
        d.received,
        `${d.lost} (${pct(d.lost / d.sent, 3)})`,
        d.duplicates,
        d.reordered,
        d.failed,
      ]);
      tables.timing.push([
        run,
        name,
        f(d.sendGap.sd),
        f(d.sendGap.max, 1),
        f(d.arrivalGap.sd),
        f(d.arrivalGap.max, 1),
        ...four(d.jitter),
        ...four(d.latency),
      ]);
      tables.buffered.push([
        run,
        name,
        f(d.bufferedBefore.max, 0),
        pct(d.bufferedBeforeNonZero, 2),
        f(d.bufferedAfter.mean, 0),
        f(d.bufferedAfter.max, 0),
      ]);
    }
    for (const [side, t] of [
      ['guest', r.guest],
      ['host', r.host],
    ]) {
      const s = summary(t.pings.rtt);
      tables.rtt.push([run, side, s.n, f(s.mean), f(s.p50), f(s.p95), f(s.p99), f(s.max), f(t.after.stunRttMs, 1)]);
    }
    const inOrder = r.guest.events.got.every((t, i) => t === i);
    tables.rtt.push([
      run,
      'reliable events',
      `${r.guest.events.got.length} of ${r.host.events.sent} arrived${inOrder ? ', in order' : ', OUT OF ORDER'}`,
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  }
  console.log(`Traffic for ${durationMs / 1000} s a run, sends driven by ${DRIVER}. Sizes include an 8-byte send stamp.\n`);
  console.log('Delivery\n');
  console.log(
    table(['run', 'direction', 'bytes', 'sent', 'received', 'lost', 'duplicates', 'out of order', 'send refused'], tables.delivery),
  );
  console.log(
    '\nTiming (ms): gaps between sends and between arrivals, jitter (how much an arrival gap differs from its send gap), one-way latency\n',
  );
  console.log(
    table(
      [
        'run',
        'direction',
        'send gap sd',
        'send gap max',
        'arrival gap sd',
        'arrival gap max',
        'jitter mean',
        'p95',
        'p99',
        'max',
        'latency mean',
        'p95',
        'p99',
        'max',
      ],
      tables.timing,
    ),
  );
  console.log('\nRound trip by ping and pong on the unreliable channel (ms)\n');
  console.log(table(['run', 'pinged by', 'samples', 'mean', 'median', 'p95', 'p99', 'max', "getStats' own (STUN)"], tables.rtt));
  console.log('\nbufferedAmount of the unreliable channel (bytes)\n');
  console.log(
    table(
      ['run', 'direction', 'max before a send', 'sends that found it above 0', 'mean after a send', 'max after a send'],
      tables.buffered,
    ),
  );
  console.log(`raw: ${save('traffic.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------
// 3. what the packets cost on the wire

/** one side's sending over a run: packets and bytes a second as the browser counted them */
function wireOf(side, durationMs) {
  const packets = side.after.packetsSent - side.before.packetsSent;
  const wire = side.after.bytesSent - side.before.bytesSent;
  let payload = 0;
  let messages = 0;
  for (const [label, c] of Object.entries(side.after.channels)) {
    payload += c.bytesSent - (side.before.channels[label]?.bytesSent ?? 0);
    messages += c.messagesSent - (side.before.channels[label]?.messagesSent ?? 0);
  }
  const seconds = durationMs / 1000;
  return {
    packets: packets / seconds,
    messages: messages / seconds,
    payload: payload / seconds,
    wire: wire / seconds,
    kbit: ((wire + packets * IP_UDP) * 8) / durationMs,
  };
}

async function wireExperiment() {
  const durationMs = +(process.env.WIRE_MS ?? 20000);
  const site = await serve();
  const { inputBytes, snapshotBytes, CONTACT_BYTES } = await import('./codec.ts');
  // the snapshot the page sends has three of its twelve athletes mid-action
  const snapshot = snapshotBytes(12, 3);
  const runs = [
    { input: 60, state: 0, n: 8 },
    { input: 120, state: 0, n: 8 },
    { input: 0, state: 30 },
    { input: 0, state: 60 },
    { input: 0, state: 120 },
    { input: 60, state: 30, n: 8 },
    { input: 60, state: 60, n: 8 },
    { input: 120, state: 60, n: 8 },
    { input: 120, state: 120, n: 8 },
    { input: 60, state: 60, n: 2 },
    { input: 120, state: 60, n: 2 },
    { input: 120, state: 60, n: 4 },
  ];
  const rows = [];
  const raw = [];
  let dtls = '';
  for (const run of runs) {
    const pair = await connectedPair(site.url);
    // no pings and no events here: the only traffic is the game's own packets, each with its 8-byte send stamp
    const r = await runTraffic(
      pair,
      { hz: run.input, durationMs, redundancy: run.n ?? 8, ticksPerPacket: run.input ? 120 / run.input : 1 },
      { hz: run.state, durationMs },
    );
    await pair.close();
    const g = wireOf(r.guest, durationMs);
    const h = wireOf(r.host, durationMs);
    dtls = r.host.after.dtls;
    raw.push({ ...run, guest: g, host: h });
    const cell = (hz, bytes, w) =>
      hz
        ? [`${hz} Hz x ${bytes} B`, f(w.packets, 1), f((w.wire - w.payload) / w.packets, 1), f(w.kbit, 1)]
        : ['nothing', f(w.packets, 1), '-', f(w.kbit, 1)];
    rows.push([...cell(run.input, inputBytes(run.n ?? 8), g), ...cell(run.state, snapshot, h), f(g.kbit + h.kbit, 1)]);
  }
  console.log(
    `On the wire for ${durationMs / 1000} s a run, from getStats. kbit/s counts DTLS bytes plus ${IP_UDP} bytes of IPv4 and UDP a packet.`,
  );
  console.log('Each packet also carried the 8-byte send stamp of this spike, which a game would not send.\n');
  const side = ['packets/s', 'bytes around each packet', 'kbit/s'];
  console.log(table(['guest sends', ...side, 'host sends', ...side, 'link total kbit/s'], rows));
  console.log(`\nDTLS version and cipher: ${dtls}. Reliable contact event: ${CONTACT_BYTES} B`);
  console.log(`raw: ${save('wire.json', raw)}`);
  site.close();
}

/**
 * What a packet costs on the wire, from what `wire` measured in this Chromium: 50 bytes around each
 * message (28 of SCTP, 22 of DTLS 1.3) once the message is padded to 4 bytes, and 28 of IPv4 and UDP.
 * Acknowledging what comes back costs 16 bytes for each packet received while this side sends at
 * least as often (the acknowledgement rides on a packet that was going anyway), and otherwise a
 * 78-byte packet of its own for every two received.
 */
const AROUND = 50 + IP_UDP;
const pad4 = (n) => Math.ceil(n / 4) * 4;
const wireBytes = (payload) => pad4(payload) + AROUND;
/** kbit/s of one direction: its own packets, and acknowledging what comes back at `backHz` */
const kbit = (payload, hz, backHz = 0) => ((wireBytes(payload) * hz + (backHz <= hz ? 16 : 39) * backHz) * 8) / 1000;

async function sizesExperiment() {
  const c = await import('./codec.ts');
  const rates = [30, 60, 120];
  // the model against what `wire` measured, with the 8-byte stamp those packets carried: [input Hz, N, snapshot Hz, measured up, measured down]
  const measured = [
    [60, 8, 30, 98.7, 134.3],
    [60, 8, 60, 102.6, 238.9],
    [120, 8, 60, 197.5, 273.3],
    [120, 8, 120, 209.9, 482.7],
    [60, 2, 60, 70.1, 238.7],
  ];
  console.log('The model against the measurement (kbit/s, packets with the 8-byte stamp)\n');
  console.log(
    table(
      ['input Hz', 'N', 'snapshot Hz', 'up: model', 'measured', 'down: model', 'measured'],
      measured.map(([inHz, n, stateHz, up, down]) => [
        inHz,
        n,
        stateHz,
        f(kbit(c.inputBytes(n) + 8, inHz, stateHz), 1),
        up,
        f(kbit(c.snapshotBytes(12, 3) + 8, stateHz, inHz), 1),
        down,
      ]),
    ),
  );
  console.log('');
  const packets = [
    ...[0, 2, 4, 8].map((n) => [`input, N = ${n}`, c.inputBytes(n)]),
    ['snapshot, 12 athletes, none acting', c.snapshotBytes(12, 0)],
    ['snapshot, 12 athletes, 3 acting', c.snapshotBytes(12, 3)],
    ['snapshot, 12 athletes, all acting', c.snapshotBytes(12, 12)],
    ['contact event (reliable)', c.CONTACT_BYTES],
  ];
  console.log('Bytes a packet, and kbit/s of one stream of them over IPv4 (nothing coming back)\n');
  console.log(
    table(
      ['packet', 'bytes', 'on the wire', ...rates.map((r) => `${r} Hz`)],
      packets.map(([name, bytes]) => [name, bytes, wireBytes(bytes), ...rates.map((r) => f(kbit(bytes, r), 1))]),
    ),
  );

  const snap = c.snapshotBytes(12, 3);
  const sessions = [
    [30, 8, 30],
    [60, 2, 30],
    [60, 8, 30],
    [60, 2, 60],
    [60, 4, 60],
    [60, 8, 60],
    [120, 4, 60],
    [120, 8, 60],
    [120, 8, 120],
  ];
  console.log('\nA session, kbit/s over IPv4. Six players: one host and five guests, so five links at the host.\n');
  console.log(
    table(
      [
        'input Hz',
        'N',
        'snapshot Hz',
        'guest to host, a link',
        'host to guest, a link',
        'a link, both ways',
        'host sends, 6 players',
        'host receives, 6 players',
        'host total, 6 players',
      ],
      sessions.map(([inHz, n, stateHz]) => {
        const up = kbit(c.inputBytes(n), inHz, stateHz);
        const down = kbit(snap, stateHz, inHz);
        return [inHz, n, stateHz, f(up, 0), f(down, 0), f(up + down, 0), f(down * 5, 0), f(up * 5, 0), f((up + down) * 5, 0)];
      }),
    ),
  );
}

// ---------------------------------------------------------------------------------------------
// 2c. the limits: message size, the size that still fits one packet, and a backed-up channel

async function limitsExperiment() {
  const site = await serve();
  const raw = {};

  // ---- how big one message may be
  let pair = await connectedPair(site.url);
  raw.info = await pair.host.evaluate(() => window.spike.limitsInfo());
  console.log(
    `RTCSctpTransport: maxMessageSize ${raw.info.maxMessageSize}, maxChannels ${raw.info.maxChannels}, state ${raw.info.sctpState}\n`,
  );
  const sizes = [1024, 16384, 65536, 262144, 262145, 1048576];
  const sizeRows = [];
  raw.sizes = [];
  for (const reliable of [false, true]) {
    await pair.guest.evaluate(() => window.spike.collectSizes());
    const sent = await pair.host.evaluate(([r, list]) => window.spike.sendSizes(r, list), [reliable, sizes]);
    const got = (await pair.guest.evaluate(() => window.spike.collectedSizes())).map((g) => g.size);
    raw.sizes.push({ reliable, sent, got });
    for (const m of sent)
      sizeRows.push([reliable ? 'reliable' : 'unreliable', m.size, m.error ?? 'accepted', got.includes(m.size) ? 'yes' : 'no', m.state]);
    if (sent.some((m) => m.state !== 'open')) {
      await pair.close();
      pair = await connectedPair(site.url);
    }
  }
  console.log(table(['channel', 'message bytes', 'send()', 'arrived', 'channel after'], sizeRows));

  // ---- the largest datagram that is still one packet
  raw.fit = [];
  for (const size of [1000, 1100, 1150, 1160, 1170, 1180, 1190, 1200, 1250, 1300, 2400]) {
    raw.fit.push(await pair.host.evaluate(([sz, n]) => window.spike.packetsFor(sz, n), [size, 100]));
  }
  console.log('\nPackets for 100 unreliable datagrams of a size, sent 5 ms apart\n');
  console.log(
    table(
      ['datagram bytes', 'packets sent', 'packets per datagram', 'wire bytes per datagram, before IP/UDP'],
      raw.fit.map((r) => [r.size, r.packets, f(r.packets / r.count, 2), f(r.bytes / r.count, 0)]),
    ),
  );
  await pair.close();

  // ---- a sender that does not wait: 32 MB at once on each channel, then 1 MB at once
  raw.flood = [];
  const floodRows = [];
  for (const [reliable, size, count] of [
    [false, 1024, 1000],
    [false, 1024, 32000],
    [true, 1024, 32000],
  ]) {
    pair = await connectedPair(site.url);
    await pair.guest.evaluate(() => window.spike.collectSizes());
    const r = await pair.host.evaluate(([rel, sz, n]) => window.spike.flood(rel, sz, n), [reliable, size, count]);
    await new Promise((res) => setTimeout(res, 1000));
    const got = (await pair.guest.evaluate(() => window.spike.collectedSizes())).length;
    raw.flood.push({ ...r, reliable, got });
    floodRows.push([
      reliable ? 'reliable' : 'unreliable',
      `${count} x ${size} B`,
      r.error ? `threw at message ${r.errorAt}: ${r.error}` : 'accepted all',
      f(r.peak / 1048576, 2),
      f(r.loopMs, 0),
      f(r.drainMs, 0),
      `${got} (${pct(got / (r.error ? r.errorAt : count), 1)})`,
      r.stateEnd,
    ]);
    await pair.close();
  }
  console.log('\nSending in a loop without waiting\n');
  console.log(
    table(
      [
        'channel',
        'sent',
        'send()',
        'peak bufferedAmount, MiB',
        'loop ms',
        'drained after ms',
        'arrived (of those accepted)',
        'channel after',
      ],
      floodRows,
    ),
  );
  console.log(`raw: ${save('limits.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------
// 4. impairment: what loss costs in missed inputs, for each amount of redundancy

const DELAYS = [25, 50, 75, 125];
const JITTERS = [10, 30];
const LOSSES = [0, 0.02, 0.05, 0.1];
/** a packet every two ticks that carries one intent leaves every other tick out, lost packets or not */
const HALF = 'every other tick';
/** a share of ticks as a percentage with its count, or the count alone when it is small */
const share = (r) => (r.missedCount === 0 ? '0' : `${pct(r.missed, r.missed < 0.001 ? 4 : 2)} (${r.missedCount})`);

async function impairExperiment() {
  const quick = !!process.env.IMPAIR_QUICK;
  const durationMs = quick ? 5000 : 60000;
  const raw = {};

  // ---- a run of k packets lost in a row
  for (const ticksPerPacket of [1, 2]) {
    const rows = [];
    for (let k = 1; k <= 10; k++) {
      const r = simulate({ cfg: { delayMs: 0, jitterMs: 0, loss: 0 }, ticks: 2000, ticksPerPacket, drop: (p) => p >= 200 && p < 200 + k });
      rows.push([k, ...r.map((x, n) => (REDUNDANCIES[n] < ticksPerPacket - 1 ? HALF : x.missedCount))]);
    }
    console.log(
      `\nInputs the host never gets when k packets in a row are lost, ${120 / ticksPerPacket} packets a second (${ticksPerPacket} tick${ticksPerPacket > 1 ? 's' : ''} a packet), over the loopback\n`,
    );
    console.log(table(['k', ...REDUNDANCIES.map((n) => `N = ${n}`)], rows));
  }

  // ---- random loss over the loopback, for hours of play
  const ticks = quick ? 100000 : 2000000;
  const models = [
    { name: '2%', loss: 0.02 },
    { name: '5%', loss: 0.05 },
    { name: '10%', loss: 0.1 },
    { name: '5% in bursts of 3 on average', loss: 0.05, burst: 3 },
    { name: '10% in bursts of 3 on average', loss: 0.1, burst: 3 },
  ];
  raw.loopback = [];
  for (const ticksPerPacket of [1, 2]) {
    const rows = [];
    for (const [i, m] of models.entries()) {
      const r = simulate({ cfg: { delayMs: 50, jitterMs: 10, loss: m.loss, burst: m.burst, seed: 100 + i }, ticks, ticksPerPacket });
      raw.loopback.push({ ...m, ticksPerPacket, r });
      // every packet lost on its own draw, one tick a packet: an intent is missed when all 1 + N packets that carry it are lost
      const theory = !m.burst && ticksPerPacket === 1 ? REDUNDANCIES.map((n) => pct(m.loss ** (n + 1), 6)).join(' / ') : '-';
      rows.push([m.name, ...r.map((x, n) => (REDUNDANCIES[n] < ticksPerPacket - 1 ? HALF : share(x))), theory]);
    }
    console.log(
      `\nInputs the host never gets, ${ticks} ticks (${f(ticks / 120 / 3600, 1)} h of play) over the loopback, ${120 / ticksPerPacket} packets a second\n`,
    );
    console.log(table(['packets lost', ...REDUNDANCIES.map((n) => `N = ${n}`), 'loss^(1+N) for each N'], rows));
  }

  // ---- outages are a length of time, not a number of packets: what a longer history buys
  const longer = [8, 16, 32];
  const outageTicks = quick ? 50000 : 500000;
  const outageRows = [];
  raw.outages = [];
  for (const hz of [120, 60]) {
    for (const outageMs of [25, 50, 100]) {
      const cfg = { delayMs: 50, jitterMs: 10, loss: 0.05, burst: (outageMs / 1000) * hz, seed: 300 + outageMs };
      const r = simulate({ cfg, ticks: outageTicks, ticksPerPacket: 120 / hz, redundancies: longer });
      raw.outages.push({ hz, outageMs, r });
      outageRows.push([hz, outageMs, ...r.map(share)]);
    }
  }
  console.log(
    `\nInputs the host never gets when 5% of packets are lost in outages of a mean length, ${outageTicks} ticks over the loopback\n`,
  );
  console.log(
    table(['packets/s', 'mean outage ms', ...longer.map((n) => `N = ${n} (${f((n * 1000) / 120, 0)} ms of history)`)], outageRows),
  );

  // ---- how long an input takes to reach the host: the redundancy saves it, a packet or more later
  const waitTicks = quick ? 50000 : 500000;
  const waitRows = [];
  raw.waits = [];
  for (const jitterMs of [0, ...JITTERS]) {
    for (const loss of LOSSES) {
      const r = simulate({ cfg: { delayMs: 50, jitterMs, loss, seed: 7 }, ticks: waitTicks });
      raw.waits.push({ jitterMs, loss, r });
      const cells = (x) => [f(x.p50, 0), f(x.p99, 0), f(x.p999, 0), f(x.max, 0)];
      waitRows.push([`+-${jitterMs}`, pct(loss, 0), ...cells(r[1]), ...cells(r[3])]);
    }
  }
  console.log(
    `\nFrom an input being made to the host having it (ms), 50 ms one way, 120 packets a second, ${waitTicks} ticks over the loopback\n`,
  );
  console.log(table(['jitter ms', 'loss', 'N = 2: median', 'p99', 'p99.9', 'max', 'N = 8: median', 'p99', 'p99.9', 'max'], waitRows));

  // ---- the same shim on a real data channel: every impairment drawn side by side for each packet of one run
  const site = await serve();
  const shadow = [];
  for (const delayMs of DELAYS)
    for (const jitterMs of JITTERS) for (const loss of LOSSES) shadow.push({ delayMs, jitterMs, loss, seed: 1000 + shadow.length });
  raw.real = [];
  for (const hz of [120, 60]) {
    const ticksPerPacket = 120 / hz;
    const pair = await connectedPair(site.url);
    const r = await runTraffic(pair, { hz, durationMs, redundancy: 8, ticksPerPacket }, { hz: 0, durationMs, shadow });
    await pair.close();
    const sentTicks = r.guest.sent.times.length * ticksPerPacket;
    const rows = [];
    for (const loss of LOSSES) {
      // the eight shims with this loss (four delays, two jitters) are eight independent draws over the same packets
      const total = REDUNDANCIES.map(() => ({ missedCount: 0, ticks: 0 }));
      let dropped = 0;
      shadow.forEach((cfg, i) => {
        if (cfg.loss !== loss) return;
        const arrivals = new Arrivals(sentTicks);
        r.host.shadow[i].forEach((due, k) => (due === null ? dropped++ : arrivals.packet(r.host.got.tick[k], r.host.got.count[k], due)));
        arrivals.result(null).forEach((x, n) => {
          total[n].missedCount += x.missedCount;
          total[n].ticks += x.ticks;
        });
      });
      const cells = total.map((x, n) => (REDUNDANCIES[n] < ticksPerPacket - 1 ? HALF : share({ ...x, missed: x.missedCount / x.ticks })));
      rows.push([pct(loss, 0), total[0].ticks, dropped, ...cells]);
      raw.real.push({ hz, loss, total, dropped });
    }
    console.log(
      `\nInputs the host never gets, over a real data channel for ${durationMs / 1000} s at ${hz} packets a second (${r.host.got.tick.length} of ${r.guest.sent.times.length} packets arrived before the shim)\n`,
    );
    console.log(table(['loss', 'ticks judged', 'packets the shim dropped', ...REDUNDANCIES.map((n) => `N = ${n}`)], rows));
  }

  // ---- the shim live on both pages: is what it was asked for what the link then shows
  const liveMs = quick ? 3000 : 10000;
  const live = [
    ...DELAYS.map((delayMs) => ({ delayMs, jitterMs: 10, loss: 0.02 })),
    { delayMs: 50, jitterMs: 30, loss: 0 },
    { delayMs: 50, jitterMs: 30, loss: 0.05 },
    { delayMs: 75, jitterMs: 30, loss: 0.1 },
    { delayMs: 125, jitterMs: 30, loss: 0.1 },
  ];
  const liveRows = [];
  raw.live = [];
  for (const [i, cfg] of live.entries()) {
    const pair = await connectedPair(site.url);
    const impair = { ...cfg, seed: 50 + i };
    const r = await runTraffic(
      pair,
      { hz: 120, durationMs: liveMs, redundancy: 8, pingHz: 20, impair },
      { hz: 60, durationMs: liveMs, pingHz: 20, eventHz: 4, impair: { ...impair, seed: 80 + i } },
    );
    await pair.close();
    const up = direction(r.guest, r.host);
    const down = direction(r.host, r.guest);
    const rtt = summary([...r.guest.pings.rtt, ...r.host.pings.rtt]);
    const arrivals = new Arrivals(r.guest.sent.times.length);
    r.host.got.tick.forEach((tick, k) => arrivals.packet(tick, r.host.got.count[k], r.host.got.at[k]));
    const missed = arrivals.result(null);
    raw.live.push({ cfg, up, down, rtt, missed });
    liveRows.push([
      cfg.delayMs,
      `+-${cfg.jitterMs}`,
      pct(cfg.loss, 0),
      f(rtt.mean, 1),
      f(rtt.min, 1),
      f(rtt.max, 1),
      pct(up.lost / up.sent, 1),
      pct(down.lost / down.sent, 1),
      pct(up.reordered / up.received, 1),
      ...missed.map(share),
      `${r.guest.events.got.length}/${r.host.events.sent}`,
    ]);
  }
  console.log(`\nThe shim live on both pages of a real link, ${liveMs / 1000} s each: inputs at 120 Hz up, snapshots at 60 Hz down\n`);
  console.log(
    table(
      [
        'delay ms',
        'jitter ms',
        'loss asked',
        'round trip mean',
        'min',
        'max',
        'inputs lost',
        'snapshots lost',
        'inputs out of order',
        ...REDUNDANCIES.map((n) => `missed, N = ${n}`),
        'events',
      ],
      liveRows,
    ),
  );
  console.log(`raw: ${save('impair.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------
// 5. the host's tab in the background

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** ticks a second and the longest gap (ms) of a list of times within a window */
function inWindow(times, from, to) {
  const inside = times.filter((t) => t >= from && t < to);
  if (inside.length < 2) return `${inside.length} in ${f((to - from) / 1000, 0)} s`;
  const longest = Math.max(inside[0] - from, ...gaps(inside), to - inside[inside.length - 1]);
  return `${f((inside.length / (to - from)) * 1000, 1)} Hz, gap ${f(longest, 0)} ms`;
}

/** the setups: each gives the host's page as something that evaluates an expression, a way to hide it, and a way back */
const BACKGROUNDS = {
  // Playwright's own pages: they stay "visible" whatever is done to them (kept to show that it was tried)
  async playwright(site, how) {
    const pair = await openPair(site.url);
    const host = pair.host;
    let back;
    return {
      guest: pair.guest,
      evaluate: (expression) => host.evaluate(expression),
      async hide() {
        if (how === 'tab') {
          const other = await host.context().newPage();
          await other.bringToFront();
          back = async () => {
            await host.bringToFront();
            await other.close();
          };
        } else {
          const cdp = await host.context().newCDPSession(host);
          await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
          back = () => cdp.send('Page.setWebLifecycleState', { state: 'active' });
        }
      },
      show: () => back(),
      connect: () => connect(pair),
      close: () => pair.close(),
    };
  },
  // a Chromium started by hand, with a window: opening a second tab puts the host's tab in the background for real
  async plain(site) {
    const browser = await launchPlain();
    const tab = await browser.newTab(site.url);
    const guestBrowser = await chromium.launch();
    const guest = await guestBrowser.newPage();
    await guest.goto(site.url);
    await tab.bind('signalOut', (m) => guest.evaluate((msg) => window.spike.signal(msg), m).catch(() => {}));
    await tab.evaluate('window.sendSignal = (m) => Promise.resolve(window.signalOut(m))');
    await guest.exposeFunction('sendSignal', (m) => tab.evaluate(`window.spike.signal(${JSON.stringify(m)})`).catch(() => {}));
    let other;
    return {
      guest,
      evaluate: (expression) => tab.evaluate(expression),
      async hide() {
        other = await browser.newTab('about:blank');
      },
      async show() {
        await tab.activate();
        await other.close();
      },
      async connect() {
        await guest.evaluate(() => window.spike.start({ host: false }));
        await tab.evaluate('window.spike.start({ host: true })');
        await Promise.all([tab.evaluate('window.spike.opened()'), guest.evaluate(() => window.spike.opened())]);
      },
      close: () => Promise.all([browser.close(), guestBrowser.close()]),
    };
  },
};

async function backgroundExperiment() {
  const beforeMs = 8000;
  const hiddenMs = +(process.env.BG_HIDDEN_MS ?? 40000);
  const site = await serve();
  const variants = [
    ['headless shell under Playwright, another page brought to the front', () => BACKGROUNDS.playwright(site, 'tab')],
    ['headless shell under Playwright, Page.setWebLifecycleState frozen', () => BACKGROUNDS.playwright(site, 'frozen')],
  ];
  if (process.env.DISPLAY)
    variants.push([
      'Chromium with a window, started by hand, a second tab opened in front of the host',
      () => BACKGROUNDS.plain(site),
      true,
    ]);
  else console.log('no display: run under xvfb-run to add the windowed browser, the only setup here that hides a tab for real\n');
  const raw = [];
  for (const [name, open, real] of variants) {
    if (process.env.BG_ONLY === 'real' && !real) continue;
    const v = await open();
    await v.connect();
    await v.guest.evaluate(() => window.spike.recordStreams());
    const started = await v.evaluate('window.spike.bgStart({ hz: 120 })');
    await wait(beforeMs);
    const t1 = Date.now();
    await v.hide();
    const hiddenAt = Date.now();
    // while hidden, ask nothing of the host's page: a call into it would wake it
    await wait(hiddenMs);
    const t2 = Date.now();
    await v.show();
    await wait(beforeMs);
    const t3 = Date.now();
    const host = await v.evaluate('window.spike.bgStop()');
    const got = await v.guest.evaluate(() => window.spike.streams());
    await v.close();
    const states = host.events.map(([t, what]) => `${what} at ${f((t - t1) / 1000, 1)} s`).join(', ');
    console.log(`\n${name}`);
    console.log(`The page's own record, in seconds from the hiding: ${states}. Worker-owned channel: ${started.owned}\n`);
    const streams = [
      ['host: main-thread timer loop', host.main],
      ['host: worker timer loop, in the worker', host.worker],
      ["host: the worker's ticks reaching the main thread", host.viaWorker],
      ['host: requestAnimationFrame', host.raf],
      ['guest: packets the host sent from its main-thread loop', got[0x21]?.at ?? []],
      ["guest: packets the host's main thread sent on a worker tick", got[0x22]?.at ?? []],
      ['guest: packets a worker of the host sent on its own channel', got[0x23]?.at ?? []],
    ];
    // skip the second around each switch
    const windows = [
      ['in front', t1 - beforeMs + 1000, t1],
      ['hidden, first 10 s', hiddenAt + 1000, Math.min(hiddenAt + 11000, t2)],
    ];
    if (hiddenMs > 90000) {
      windows.push(['hidden, 10 s to 60 s', hiddenAt + 11000, hiddenAt + 60000]);
      for (let m = 1; hiddenAt + (m + 1) * 60000 <= t2; m++)
        windows.push([`hidden, minute ${m + 1}`, hiddenAt + m * 60000, hiddenAt + (m + 1) * 60000]);
    } else windows.push(['hidden, the rest', hiddenAt + 11000, t2]);
    windows.push(['in front again', t2 + 1000, t3]);
    const cells = ([label, times]) => [label, ...windows.map(([, from, to]) => inWindow(times, from, to))];
    console.log(table(['120 Hz asked of each', ...windows.map((w) => w[0])], streams.map(cells)));
    raw.push({ name, t1, hiddenAt, t2, t3, events: host.events, counts: Object.fromEntries(streams.map(([n, t]) => [n, t.length])) });
  }
  console.log(`raw: ${save(hiddenMs > 90000 ? 'background-long.json' : 'background.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------
// 4b. impairment on the real path: a UDP relay between the browsers, as `tc netem` is not to be had here

async function relayExperiment() {
  const durationMs = +(process.env.RELAY_MS ?? 20000);
  const site = await serve();
  const bad = { delayMs: 75, jitterMs: 30, loss: 0.1 };
  const worse = { delayMs: 125, jitterMs: 30, loss: 0.1 };
  // [what the relay adds each way, the transport's backlog limit in bytes (null: none), input packets a second, snapshots a second]
  const runs = [
    [null, 1200, 120, 60],
    [{ delayMs: 25, jitterMs: 10, loss: 0.02 }, 1200, 120, 60],
    [{ delayMs: 50, jitterMs: 10, loss: 0.02 }, 1200, 120, 60],
    [{ delayMs: 50, jitterMs: 30, loss: 0.05 }, 1200, 120, 60],
    [{ delayMs: 125, jitterMs: 30, loss: 0.05 }, 1200, 120, 60],
    [bad, null, 120, 60],
    [bad, 1200, 120, 60],
    [bad, 1200, 60, 30],
    [worse, null, 120, 60],
    [worse, 1200, 120, 60],
    [worse, 1200, 60, 30],
    [worse, 1200, 60, 20],
  ];
  // RELAY_SET=factors: delay, loss and reordering one at a time, to see which of them starves the channel
  const far = { delayMs: 125, jitterMs: 0, loss: 0 };
  const factors = [
    [far, 1200, 120, 60],
    [{ ...far, loss: 0.05 }, 1200, 120, 60],
    [{ ...far, loss: 0.1 }, 1200, 120, 60],
    [{ ...far, jitterMs: 30 }, 1200, 120, 60],
    [{ ...far, jitterMs: 30, ordered: true }, 1200, 120, 60],
    [{ ...far, jitterMs: 30, loss: 0.05, ordered: true }, 1200, 120, 60],
    [{ ...far, jitterMs: 30, loss: 0.05, ordered: true }, 1200, 60, 30],
    [{ ...far, jitterMs: 30, loss: 0.1, ordered: true }, 1200, 120, 60],
    [{ ...far, jitterMs: 30, loss: 0.1, ordered: true }, 1200, 60, 30],
    [{ delayMs: 50, jitterMs: 30, loss: 0.1, ordered: true }, 1200, 120, 60],
    [{ delayMs: 50, jitterMs: 30, loss: 0.1, ordered: true }, 1200, 60, 30],
  ];
  const factorSet = process.env.RELAY_SET === 'factors';
  const rows = [];
  const raw = [];
  for (const [i, [cfg, backlogLimit, inputHz, stateHz]] of (factorSet ? factors : runs).entries()) {
    const relay = await createRelay();
    relay.set(cfg && { ...cfg, seed: 10 + i });
    const path = cfg ? `${cfg.delayMs} +-${cfg.jitterMs}${cfg.ordered ? ' in order' : ''}, ${pct(cfg.loss, 0)}` : 'nothing added';
    const name = [path, `${inputHz} / ${stateHz}`, backlogLimit ?? 'none'];
    // the candidates must carry real addresses for the relay to stand in for them
    const pair = await openPair(site.url, { launch: { args: [MDNS_OFF] }, rewrite: relay.rewrite });
    let link;
    try {
      link = await connect(pair, 30000);
    } catch (e) {
      rows.push([...name, `no (${e.message})`]);
      await pair.close();
      relay.close();
      continue;
    }
    const common = { durationMs, pingHz: 20, backlogLimit, settleMs: 4000 };
    const ticksPerPacket = 120 / inputHz;
    const r = await runTraffic(pair, { hz: inputHz, redundancy: 8, ticksPerPacket, ...common }, { hz: stateHz, eventHz: 10, ...common });
    await pair.close();
    relay.close();
    const up = direction(r.guest, r.host);
    const down = direction(r.host, r.guest);
    const rtt = summary([...r.guest.pings.rtt, ...r.host.pings.rtt]);
    // every tick the guest made counts, whether its packet was sent or skipped
    const arrivals = new Arrivals(r.guest.sent.times.length * ticksPerPacket);
    r.host.got.tick.forEach((tick, k) => arrivals.packet(tick, r.host.got.count[k], r.host.got.at[k]));
    const missed = arrivals.result(null);
    // an event's trip: the guest's clock when it came, less the host's clock when it left, brought over to the guest's
    const offset = clockOffset(r.guest.pings);
    const trips = summary(r.guest.events.at.map((at, k) => at - (r.host.events.sentAt[r.guest.events.got[k]] - offset)));
    const inOrder = r.guest.events.got.every((t, k) => t === k);
    raw.push({ cfg, backlogLimit, inputHz, stateHz, connectMs: link.host.ms, up, down, rtt, missed, trips, relay: relay.counts });
    rows.push([
      ...name,
      f(link.host.ms, 0),
      f(rtt.p50, 0),
      f(rtt.max, 0),
      `${f(up.latency.p50, 0)} / ${f(up.latency.p95, 0)} / ${f(up.latency.max, 0)}`,
      pct(up.failed / (up.sent + up.failed), 1),
      pct(up.lost / up.sent, 1),
      share(missed[1]),
      share(missed[3]),
      `${f(down.latency.p50, 0)} / ${f(down.latency.p95, 0)} / ${f(down.latency.max, 0)}`,
      pct(down.failed / (down.sent + down.failed), 1),
      pct(down.lost / down.sent, 1),
      `${r.guest.events.got.length}/${r.host.events.sent}${inOrder ? '' : ' OUT OF ORDER'}`,
      `${f(trips.p50, 0)} / ${f(trips.p95, 0)} / ${f(trips.max, 0)}`,
    ]);
  }
  console.log(
    `Impairment by a UDP relay on the path, ${durationMs / 1000} s each: inputs (N = 8) up, snapshots down, 10 reliable events a second down.`,
  );
  console.log('Trips are one way in ms: median / p95 / max.\n');
  console.log(
    table(
      [
        'relay adds each way: delay ms, jitter, loss',
        'input / snapshot Hz',
        'backlog limit, bytes',
        'connect ms',
        'round trip median',
        'max',
        'input trip',
        'inputs skipped',
        'inputs lost on the way',
        'missed, N = 2',
        'missed, N = 8',
        'snapshot trip',
        'snapshots skipped',
        'snapshots lost on the way',
        'events arrived',
        'event trip',
      ],
      rows,
    ),
  );
  console.log(`raw: ${save(factorSet ? 'relay-factors.json' : 'relay.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------
// by hand, on real devices

/** serve the page to the local network and wait: RESULTS.md says what to open and what to look for */
async function serveByHand() {
  const site = await serve({ port: +(process.env.PORT ?? 8787), host: '0.0.0.0' });
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
  console.log('Open on the device that hosts, then on the other (same network):');
  for (const address of addresses.length ? addresses : ['127.0.0.1']) {
    console.log(`  http://${address}:${site.port}/?room=a&role=host`);
    console.log(`  http://${address}:${site.port}/?room=a&role=guest`);
  }
  console.log('Put the host tab in the background and read the guest. Ctrl+C to stop.');
  await new Promise(() => {});
}

// ---------------------------------------------------------------------------------------------

const experiments = {
  connect: connectExperiment,
  cadence: cadenceExperiment,
  traffic: trafficExperiment,
  wire: wireExperiment,
  sizes: sizesExperiment,
  limits: limitsExperiment,
  impair: impairExperiment,
  relay: relayExperiment,
  background: backgroundExperiment,
  serve: serveByHand,
};

const name = process.argv[2];
if (!experiments[name]) {
  console.log(`usage: node run.mjs <${Object.keys(experiments).join('|')}>\nraw results go to ${outDir}`);
  process.exit(1);
}
await experiments[name]();
process.exit(0);
