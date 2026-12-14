// Bundles the probe's room (the patched simulation, the Mini Rally and tests/probe/room.ts of the
// worktree the probe ran in) into one module Node can import, in a folder outside the repository.
// Usage: node build.mjs <worktree with probe.patch applied> <out dir>
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const [worktree, out] = process.argv.slice(2);
if (!worktree || !out) {
  console.error('usage: node build.mjs <worktree with probe.patch applied> <out dir>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const outfile = path.join(out, 'room.mjs');
await build({
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'node',
  entryPoints: [path.join(worktree, 'tests/probe/room.ts')],
  outfile,
  // the app's build stamp (vite.config.ts `define`): not part of the play
  define: { __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }) },
  legalComments: 'none',
  logLevel: 'warning',
});
console.log(`built ${outfile}`);
