// Runs the built Worker in workerd through Miniflare's API: the same runtime `wrangler dev` starts,
// without wrangler's second process in front of it, so the CPU time and memory read from /proc
// belong to the one workerd that holds the rooms. No account, no network: `cf: false` stops
// Miniflare from asking Cloudflare for a sample of request metadata.
//
//   node miniflare.mjs <dir holding worker.js> <dir whose node_modules holds miniflare> [port] [inspector port]
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const [out, modulesAt, port = '8788', inspectorPort = '9230'] = process.argv.slice(2);
if (!out || !modulesAt) {
  console.error('usage: node miniflare.mjs <dir holding worker.js> <dir whose node_modules holds miniflare> [port] [inspector port]');
  process.exit(1);
}
const { Miniflare, convertV4MiniflareOptions } = createRequire(path.join(path.resolve(modulesAt), 'package.json'))('miniflare');

// Miniflare 5 takes a new shape of options and ships a converter from the documented one, which is written here
const mf = new Miniflare(
  convertV4MiniflareOptions({
    name: 'room-probe',
    modules: true,
    scriptPath: path.join(out, 'worker.js'),
    compatibilityDate: '2026-12-01',
    durableObjects: { ROOMS: { className: 'RoomObject', useSQLite: true } },
    host: '127.0.0.1',
    port: Number(port),
    inspectorPort: Number(inspectorPort),
    cf: false,
  }),
);
const url = await mf.ready;
// the workerd this process started: its only child
const children = execFileSync('pgrep', ['-P', String(process.pid)], { encoding: 'utf8' })
  .trim()
  .split('\n');
console.log(`miniflare, pid ${process.pid}, workerd pid ${children.join(' ')}, on ${url}, inspector on ${inspectorPort}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await mf.dispose();
    process.exit(0);
  });
}
