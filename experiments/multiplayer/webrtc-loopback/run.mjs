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

const CADENCE_HEAD = ['driver', 'Hz asked', 'main thread', 'Hz got', 'gap mean', 'sd', 'min', 'p95', 'p99', 'max', 'within 1 ms', 'within 2 ms'];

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

const experiments = { connect: connectExperiment, cadence: cadenceExperiment };

const name = process.argv[2];
if (!experiments[name]) {
  console.log(`usage: node run.mjs <${Object.keys(experiments).join('|')}>\nraw results go to ${outDir}`);
  process.exit(1);
}
await experiments[name]();
process.exit(0);
