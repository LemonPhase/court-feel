// Bundles the room server, the bots and the offline checks into a folder outside the repository
// (nothing generated is kept here), the way ../cross-engine/build.mjs bundles the simulation: the
// source imports TypeScript without extensions, which plain Node cannot load.
//
//   node build.mjs <out dir> [--root <another checkout of the repository>]
//
// `ws` and `uWebSockets.js` are left as imports: put <out dir> beside the node_modules that holds
// them (the scratch directory, never this repository's package.json).
//
// --root: take everything under src/ and tests/ (and three) from another checkout, for example a
// worktree of origin/main, and keep this folder's own files. The harness is then built against
// that commit's simulation.
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const out = process.argv[2];
if (!out) {
  console.error('usage: node build.mjs <out dir> [--root <another checkout>]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const root = process.argv[3] === '--root' ? path.resolve(process.argv[4]) : null;

/** imports that lead into this checkout's src/ or tests/ are taken from `to` instead */
const remap = (to) => ({
  name: 'another-checkout',
  setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, (args) => {
      if (args.pluginData?.remapped) return undefined;
      const abs = path.resolve(args.resolveDir, args.path);
      for (const dir of ['src', 'tests']) {
        const base = path.join(repo, dir);
        if (abs !== base && !abs.startsWith(base + path.sep)) continue;
        return b.resolve(path.join(to, path.relative(repo, abs)), { kind: args.kind, resolveDir: to, pluginData: { remapped: true } });
      }
      return undefined;
    });
    b.onResolve({ filter: /^three$/ }, (args) => {
      if (args.pluginData?.remapped) return undefined;
      return b.resolve('three', { kind: args.kind, resolveDir: to, pluginData: { remapped: true } });
    });
  },
});

for (const name of ['server', 'bot', 'offline']) {
  const outfile = path.join(out, `${name}.mjs`);
  await build({
    entryPoints: [path.join(here, `${name}.ts`)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    external: ['ws', 'uWebSockets.js'],
    plugins: root ? [remap(root)] : [],
    // the app's build stamp (vite.config.ts `define`): not part of the play
    define: { __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }) },
    legalComments: 'none',
    logLevel: 'warning',
  });
  console.log(`built ${outfile}${root ? ` (simulation from ${root})` : ''}`);
}
