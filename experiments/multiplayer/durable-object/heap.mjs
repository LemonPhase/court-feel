// Reads the JavaScript heap of the Worker's isolate from workerd's inspector (the Chrome DevTools
// protocol): the number Cloudflare's 128 MB limit is about, which a process's resident memory is not.
//
//   node heap.mjs [inspector port] [--gc]      --gc: collect garbage first, so what is left is what is held
import process from 'node:process';

const port = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '9230';
const collect = process.argv.includes('--gc');

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const target = targets.find((t) => /user/.test(t.webSocketDebuggerUrl ?? '')) ?? targets[0];
if (!target) {
  console.error('the inspector lists no isolate');
  process.exit(1);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
let next = 0;
const waiting = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
const call = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++next;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve);
  ws.addEventListener('error', () => reject(new Error(`no inspector at ${target.webSocketDebuggerUrl}`)));
});
if (collect) await call('HeapProfiler.collectGarbage');
const usage = await call('Runtime.getHeapUsage');
const mib = (n) => Number((n / 2 ** 20).toFixed(1));
const r = usage.result ?? {};
console.log(
  JSON.stringify({
    isolate: target.title ?? target.id,
    usedMiB: mib(r.usedSize),
    totalMiB: mib(r.totalSize),
    ...(r.embedderHeapUsedSize !== undefined
      ? { embedderMiB: mib(r.embedderHeapUsedSize), backingStoreMiB: mib(r.backingStorageSize ?? 0) }
      : {}),
    afterGc: collect,
  }),
);
ws.close();
process.exit(0);
