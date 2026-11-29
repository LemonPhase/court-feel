// Builds the bundles every engine runs, into a folder outside the repository (nothing generated is
// kept here). Usage: node build.mjs <out dir> [--portable <dir with node_modules holding @stdlib>]
//
//   sim.js           the simulation and the raw function runs, on the engine's own Math
//   sim.portable.js  the same, with the inexact Math functions replaced first (entry.portable.ts)
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
if (!out) {
  console.error('usage: node build.mjs <out dir> [--portable <dir with node_modules>]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const portableAt = process.argv[3] === '--portable' ? process.argv[4] : null;

const common = {
  bundle: true,
  format: 'iife',
  // es2015 has no `**`: esbuild writes `a ** b` as Math.pow(a, b), which is the same operation in the
  // language, so the portable bundle's replacement of Math.pow reaches the three `** 2` in the simulation too
  target: 'es2015',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  // the app's build stamp (vite.config.ts `define`): not part of the play
  define: { __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }) },
  legalComments: 'none',
  logLevel: 'warning',
};

await build({ ...common, entryPoints: [path.join(here, 'entry.ts')], outfile: path.join(out, 'sim.js') });
console.log(`built ${path.join(out, 'sim.js')}`);

if (portableAt) {
  await build({
    ...common,
    entryPoints: [path.join(here, 'entry.portable.ts')],
    outfile: path.join(out, 'sim.portable.js'),
    nodePaths: [path.join(portableAt, 'node_modules')],
  });
  console.log(`built ${path.join(out, 'sim.portable.js')}`);
}
