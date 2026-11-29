// What every experiment of the runner needs: the page built and served, two browsers, and the two
// pages introduced to each other.
import { build } from 'esbuild';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
/** raw results and the built page go here, outside the repository */
export const outDir = process.env.SPIKE_OUT ?? path.join(os.tmpdir(), 'court-feel-webrtc-loopback');

export function save(name, data) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

async function bundle() {
  await build({
    entryPoints: [path.join(here, 'page.ts'), path.join(here, 'tick-worker.ts')],
    outdir: path.join(outDir, 'dist'),
    bundle: true,
    format: 'esm',
    target: 'es2022',
    logLevel: 'warning',
  });
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript' };

/**
 * Build the page and serve it on a free local port. `isolated` adds the two headers that make a page
 * cross-origin isolated (SharedArrayBuffer, a finer clock). `/mailbox` is a signalling service of a
 * dozen lines for opening the page by hand on two devices.
 */
export async function serve({ isolated = false, port = 0, host = '127.0.0.1' } = {}) {
  await bundle();
  /** room/role -> messages waiting, and a reader waiting for them */
  const boxes = new Map();
  const box = (key) => boxes.get(key) ?? boxes.set(key, { waiting: [], reader: null }).get(key);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/mailbox') {
      const room = url.searchParams.get('room');
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const b = box(`${room}/${url.searchParams.get('to')}`);
          b.waiting.push(body);
          b.reader?.();
          res.end('ok');
        });
      } else {
        const b = box(`${room}/${url.searchParams.get('me')}`);
        const flush = () => {
          clearTimeout(timer);
          b.reader = null;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(b.waiting.splice(0)));
        };
        const timer = setTimeout(flush, 15000);
        if (b.waiting.length) flush();
        else b.reader = flush;
      }
      return;
    }
    if (url.pathname === '/favicon.ico') {
      res.statusCode = 204;
      return res.end();
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = name.startsWith('dist/') ? path.join(outDir, name) : path.join(here, name);
    if (!/^(index\.html|dist\/[\w-]+\.js)$/.test(name) || !fs.existsSync(file)) {
      res.statusCode = 404;
      return res.end('not found');
    }
    res.setHeader('Content-Type', TYPES[path.extname(file)]);
    res.setHeader('Cache-Control', 'no-store');
    if (isolated) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    }
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(port, host, r));
  return { url: `http://127.0.0.1:${server.address().port}/`, port: server.address().port, close: () => server.close() };
}

/** Playwright starts Chromium with these, which switch off what a background tab is normally put through */
export const NO_THROTTLE_FLAGS = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];

/**
 * A host page and a guest page. `separate`: each in a browser process of its own (two launches),
 * otherwise two contexts of one browser. `launch` is passed to `chromium.launch`. `browsers`: use
 * these (one or two) and leave them running.
 */
export async function openPair(url, { separate = true, launch = {}, browsers = null } = {}) {
  const own = !browsers;
  if (own) {
    browsers = [await chromium.launch(launch)];
    if (separate) browsers.push(await chromium.launch(launch));
  }
  const pages = [];
  const contexts = [];
  for (const role of ['host', 'guest']) {
    const context = await browsers[role === 'guest' ? browsers.length - 1 : 0].newContext();
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`[${role}] ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && console.error(`[${role}] ${m.text()}`));
    await page.goto(url);
    pages.push(page);
    contexts.push(context);
  }
  const [host, guest] = pages;
  // the handshake's messages go from one page through this process to the other
  await host.exposeFunction('sendSignal', (m) => guest.evaluate((msg) => window.spike.signal(msg), m).catch(() => {}));
  await guest.exposeFunction('sendSignal', (m) => host.evaluate((msg) => window.spike.signal(msg), m).catch(() => {}));
  /** closes the browsers too when this call launched them */
  const close = () => Promise.all(own ? browsers.map((b) => b.close()) : contexts.map((c) => c.close()));
  return { host, guest, browsers, version: browsers[0].version(), close };
}

/** connect the pair. Resolves to each side's report and the time this process saw, or rejects after `timeoutMs` */
export async function connect(pair, timeoutMs = 15000) {
  await pair.guest.evaluate(() => window.spike.start({ host: false }));
  const t0 = performance.now();
  await pair.host.evaluate(() => window.spike.start({ host: true }));
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(`no link after ${timeoutMs} ms`)), timeoutMs));
  const both = Promise.all([pair.host.evaluate(() => window.spike.opened()), pair.guest.evaluate(() => window.spike.opened())]);
  both.catch(() => {});
  const [host, guest] = await Promise.race([both, timeout]);
  return { host, guest, runnerMs: performance.now() - t0 };
}

/** a connected pair, ready for traffic */
export async function connectedPair(url, opts) {
  const pair = await openPair(url, opts);
  pair.link = await connect(pair);
  return pair;
}
