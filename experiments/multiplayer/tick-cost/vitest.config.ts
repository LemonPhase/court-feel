import { defineConfig } from 'vitest/config';

// Run from the repository root: npx vitest run --config experiments/multiplayer/tick-cost/vitest.config.ts
export default defineConfig({
  define: { __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }) },
  test: { include: ['experiments/multiplayer/tick-cost/**/*.exp.ts'], environment: 'node', testTimeout: 600_000 },
});
