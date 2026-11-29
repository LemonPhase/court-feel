// A Chromium started by hand and driven over the DevTools protocol directly. Playwright keeps every
// page it drives "focused and visible" (its focus emulation, and three launch flags that switch
// background throttling off), so a tab it opened never goes into the background. This one does.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { outDir } from './harness.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** needs a display (xvfb-run). `args`: more command-line switches */
export async function launchPlain(args = []) {
  fs.mkdirSync(outDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(outDir, 'profile-'));
  const switches = [
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
  ];
  const child = spawn(chromium.executablePath(), [...switches, ...args, 'about:blank'], { stdio: 'ignore' });
  let port = null;
  for (let n = 0; n < 150 && !port; n++) {
    await wait(100);
    if (fs.existsSync(path.join(profile, 'DevToolsActivePort')))
      port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
  }
  if (!port) throw new Error('Chromium did not start (no display?)');
  const ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1]}`);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  /** session id -> what to do when the page calls its binding */
  const bindings = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    } else if (m.method === 'Runtime.bindingCalled') bindings.get(m.sessionId)?.(m.params.payload);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      pending.set(++id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  return {
    /** a new tab in the window, in front of the others */
    async newTab(url) {
      const { targetId } = await send('Target.createTarget', { url });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Runtime.enable', {}, sessionId);
      return {
        targetId,
        /** the value of an expression in the page (a promise is waited for) */
        async evaluate(expression) {
          const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
          return r.result.value;
        },
        /** `window[name](string)` in the page calls `fn` here */
        async bind(name, fn) {
          bindings.set(sessionId, fn);
          await send('Runtime.addBinding', { name }, sessionId);
        },
        activate: () => send('Target.activateTarget', { targetId }),
        close: () => send('Target.closeTarget', { targetId }),
      };
    },
    async close() {
      ws.close();
      child.kill();
      await wait(300);
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
}
