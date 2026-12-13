// Builds what the probe runs, into a folder outside the repository (nothing generated is kept
// here). Usage: node build.mjs <out dir>
//
//   worker.js        the Worker and its Durable Object class, one ES module (what workerd loads)
//   room.node.mjs    the same room and loop, and the packet codec, for the Node server and the clients
//   wrangler.jsonc   this folder's, copied beside worker.js so wrangler writes nothing in the repository
//
// The bundling is the cross-engine experiment's (../cross-engine/build.mjs): esbuild, platform
// 'neutral' (no Node or browser shims, so a missing global fails loudly), the app's build stamp
// defined. Two things differ: the output is an ES module, which a Durable Object class has to be
// exported from, and the target is es2022, since nothing older than a current V8 runs it.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
if (!out) {
  console.error('usage: node build.mjs <out dir>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const common = {
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  // the app's build stamp (vite.config.ts `define`): not part of the play
  define: { __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }) },
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
};

for (const [entry, file] of [
  ['worker.ts', 'worker.js'],
  ['node-entry.ts', 'room.node.mjs'],
]) {
  const outfile = path.join(out, file);
  const result = await build({ ...common, entryPoints: [path.join(here, entry)], outfile });
  const bytes = statSync(outfile).size;
  const gz = gzipSync(readFileSync(outfile)).length;
  const inputs = Object.entries(result.metafile.outputs[Object.keys(result.metafile.outputs)[0]].inputs);
  const three = inputs.filter(([name]) => name.includes('node_modules/three')).reduce((sum, [, v]) => sum + v.bytesInOutput, 0);
  console.log(
    `built ${outfile}: ${(bytes / 1024).toFixed(0)} KiB, ${(gz / 1024).toFixed(0)} KiB gzipped, ` +
      `${inputs.length} source files, three.js ${(three / 1024).toFixed(0)} KiB of it`,
  );
}

// the same bundle minified, only to say how small the upload could be made
const min = await build({ ...common, metafile: false, entryPoints: [path.join(here, 'worker.ts')], minify: true, write: false });
const minBytes = min.outputFiles[0].contents;
console.log(`minified worker: ${(minBytes.length / 1024).toFixed(0)} KiB, ${(gzipSync(minBytes).length / 1024).toFixed(0)} KiB gzipped`);

copyFileSync(path.join(here, 'wrangler.jsonc'), path.join(out, 'wrangler.jsonc'));
