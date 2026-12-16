import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** short commit of this build: Vercel / GitHub Actions provide it, otherwise ask git ('dev' without git) */
function commit(): string {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

/** every file under public/, as the build copies it: `icons/icon-192.png` */
function publicFiles(dir = 'public', base = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? publicFiles(`${dir}/${e.name}`, `${base}${e.name}/`) : [`${base}${e.name}`],
  );
}

/**
 * The offline cache: writes dist/sw.js from pwa/sw.js with this build's cache name and every file the
 * build gives out, so the installed app opens with no network (src/ui/install.ts). Written here rather than
 * by a plugin package: it is one file and a list, and a dependency for it was turned down.
 */
function offlineCache(): Plugin {
  return {
    name: 'court-feel-offline-cache',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map'));
      const files = ['./', ...built, ...publicFiles()].sort((a, b) => (a === './' ? -1 : b === './' ? 1 : a.localeCompare(b)));
      const id = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 8);
      const source = readFileSync('pwa/sw.js', 'utf8')
        .replace('/* global __CACHE__, __FILES__ */\n', '')
        .replace('const CACHE = __CACHE__;', `const CACHE = ${JSON.stringify(`court-feel-${pkg.version}-${commit()}-${id}`)};`)
        .replace('const FILES = __FILES__;', `const FILES = ${JSON.stringify(files)};`);
      if (/__CACHE__|__FILES__/.test(source)) this.error('pwa/sw.js: the cache name or the file list was not filled in');
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [offlineCache()],
  base: './',
  define: {
    // shown in the menus and on the crash screen, and sent with error reports, so a bug report names its build
    __BUILD__: JSON.stringify({ version: pkg.version, commit: commit(), time: new Date().toISOString() }),
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    sourcemap: false,
  },
  server: { host: true },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
