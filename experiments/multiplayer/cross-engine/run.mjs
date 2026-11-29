// Runs the bundles in every engine that is there, one folder of answers per engine and bundle.
// Usage: node run.mjs <work dir> <engines dir>
//
//   <work dir>/bundle/sim.js, sim.portable.js   from build.mjs
//   <work dir>/out/<engine>/<native|portable>/  written here
//   <engines dir>                               where the engines were installed (RESULTS.md says how)
//
// An engine that is not installed is skipped and said so. Node 22 (the one running this file) is
// the reference, and Chromium is the one Playwright already has.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [work, engines] = process.argv.slice(2);
if (!work || !engines) {
  console.error('usage: node run.mjs <work dir> <engines dir>');
  process.exit(1);
}
const only = process.argv[4] ? process.argv[4].split(',') : null;

const driver = path.join(here, 'driver.mjs');
const npmBin = (name) => path.join(engines, 'npm', 'node_modules', name);
/** every engine that runs driver.mjs from a command line: its folder name and the command */
const CLI = [
  ['node22', [process.execPath, driver]],
  ['node18', [npmBin('node-v18/bin/node'), driver]],
  ['node20', [npmBin('node-v20/bin/node'), driver]],
  ['node24', [npmBin('node-v24/bin/node'), driver]],
  ['node25', [npmBin('node-v25/bin/node'), driver]],
  ['node26', [npmBin('node-v26/bin/node'), driver]],
  ['deno', [npmBin('.bin/deno'), 'run', '--allow-read', '--allow-write', '--allow-env', driver]],
  ['bun', [npmBin('.bin/bun'), driver]],
  ['spidermonkey', [path.join(engines, 'pmvenv', 'bin', 'python'), '-I', path.join(here, 'spidermonkey.py')]],
];

const BUNDLES = [
  ['native', path.join(work, 'bundle', 'sim.js')],
  ['portable', path.join(work, 'bundle', 'sim.portable.js')],
].filter(([, file]) => fs.existsSync(file));

for (const [variant, bundle] of BUNDLES) {
  for (const [name, [bin, ...args]] of CLI) {
    if (only && !only.includes(name)) continue;
    if (!fs.existsSync(bin)) {
      console.log(`${name} (${variant}): not installed, skipped`);
      continue;
    }
    const out = path.join(work, 'out', name, variant);
    const t0 = Date.now();
    const r = spawnSync(bin, [...args, bundle, out], { stdio: ['ignore', 'inherit', 'inherit'] });
    console.log(
      `${name} (${variant}): ${r.status === 0 ? 'ran' : `FAILED (exit ${r.status})`} in ${((Date.now() - t0) / 1000).toFixed(1)} s`,
    );
  }

  if (only && !only.includes('chromium')) continue;
  // Chromium: the bundle is a script on an empty page, asked one scenario at a time
  const { chromium } = await import('playwright');
  const t0 = Date.now();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const cdp = await browser.newBrowserCDPSession();
  const { jsVersion } = await cdp.send('Browser.getVersion');
  await page.addScriptTag({ content: fs.readFileSync(bundle, 'utf8') });
  const out = path.join(work, 'out', 'chromium', variant);
  fs.mkdirSync(out, { recursive: true });
  const file = (kind, name) => path.join(out, `${kind}-${name.replace(/[^A-Za-z0-9]+/g, '_')}.json`);
  for (const name of await page.evaluate(() => globalThis.CrossEngine.scenarios())) {
    fs.writeFileSync(file('scenario', name), await page.evaluate((n) => globalThis.CrossEngine.run(n), name));
  }
  for (const name of await page.evaluate(() => globalThis.CrossEngine.mathNames())) {
    fs.writeFileSync(file('math', name), await page.evaluate((n) => globalThis.CrossEngine.math(n), name));
  }
  fs.writeFileSync(
    path.join(out, 'engine.json'),
    JSON.stringify({
      runtime: `Chromium ${browser.version()} (Playwright, headless)`,
      engine: `V8 ${jsVersion}`,
      platform: await page.evaluate(() => navigator.userAgent),
      math: await page.evaluate(() => globalThis.CrossEngine.math_kind()),
    }),
  );
  await browser.close();
  console.log(`chromium (${variant}): ran in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
