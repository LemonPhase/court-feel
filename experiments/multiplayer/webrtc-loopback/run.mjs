// The runner of the WebRTC loopback spike: `node run.mjs <experiment>`. RESULTS.md says what each
// one measures. Raw samples are written outside the repository (SPIKE_OUT, default the temp folder).
import process from 'node:process';
import { chromium } from 'playwright';
import { connect, connectedPair, openPair, outDir, save, serve } from './lib/harness.mjs';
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
  console.log(`\nreliable contact event: ${CONTACT_BYTES} B`);
  console.log(`raw: ${save('wire.json', raw)}`);
  site.close();
}

// ---------------------------------------------------------------------------------------------

const experiments = { connect: connectExperiment, cadence: cadenceExperiment, traffic: trafficExperiment, wire: wireExperiment };

const name = process.argv[2];
if (!experiments[name]) {
  console.log(`usage: node run.mjs <${Object.keys(experiments).join('|')}>\nraw results go to ${outDir}`);
  process.exit(1);
}
await experiments[name]();
process.exit(0);
