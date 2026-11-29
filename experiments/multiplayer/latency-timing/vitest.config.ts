import { defineConfig } from 'vitest/config';

// The latency experiments: `npx vitest run --config experiments/multiplayer/latency-timing/vitest.config.ts`
// from the repository root. They are measurements, not checks of the game: `npm test` does not run them.
export default defineConfig({
  define: {
    // src/core/build.ts reads it; the experiments never show it
    __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }),
  },
  test: {
    include: ['experiments/multiplayer/latency-timing/**/*.exp.ts'],
    environment: 'node',
    testTimeout: 600_000,
  },
});
