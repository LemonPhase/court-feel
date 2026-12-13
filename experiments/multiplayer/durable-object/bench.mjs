// The step cost, timed from outside: asks a server to play a rally flat out and times the whole
// request on this clock. A request that plays nothing (`seconds=0`: build the rally, answer) is
// timed too and taken off, so what is left is the steps. Works against the Worker and against the
// Node server, which answer the same link.
//
//   node bench.mjs <host:port> [--seconds 120] [--seeds 7,11,23] [--repeats 5] [--snap 0]
//
//   --snap N   also encode N snapshots a second and the contact events, as a room would
import { performance } from 'node:perf_hooks';
import process from 'node:process';

const [host, ...rest] = process.argv.slice(2);
if (!host) {
  console.error('usage: node bench.mjs <host:port> [--seconds 120] [--seeds 7,11,23] [--repeats 5] [--snap 0]');
  process.exit(1);
}
const flag = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? fallback : rest[i + 1];
};
const seconds = Number(flag('seconds', 120));
const seeds = String(flag('seeds', '7,11,23')).split(',').map(Number);
const repeats = Number(flag('repeats', 5));
const snap = Number(flag('snap', 0));

async function timed(seed, s) {
  const t0 = performance.now();
  const body = await (await fetch(`http://${host}/bench?seed=${seed}&seconds=${s}&snap=${snap}&room=bench-${seed}`)).json();
  return { ms: performance.now() - t0, body };
}
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

for (const seed of seeds) {
  const empty = [];
  const full = [];
  let last = null;
  for (let r = 0; r < repeats; r++) {
    empty.push((await timed(seed, 0)).ms);
    const run = await timed(seed, seconds);
    full.push(run.ms);
    last = run.body;
  }
  const us = (ms) => (((ms - median(empty)) * 1000) / last.ticks).toFixed(1);
  console.log(
    `seed ${seed}, ${seconds} s (${last.ticks} steps${snap ? `, ${last.snapshots} snapshots encoded` : ''}): ` +
      `first run ${us(full[0])} µs a step, median of ${repeats} ${us(median(full))}, best ${us(Math.min(...full))}; ` +
      `an empty request ${median(empty).toFixed(1)} ms; the server's own clock said ${last.insideMs} ms for the last run; ` +
      `touches ${last.touches}, score ${last.score}, touch fingerprint ${last.touchFingerprint}, state fingerprint ${last.fingerprint}`,
  );
}
