import { defineConfig } from 'vitest/config';

// The server lag-compensation experiments:
// `npx vitest run --config experiments/multiplayer/server-lag-comp/vitest.config.ts` from the
// repository root. They are measurements, not checks of the game: `npm test` does not run them.
export default defineConfig({
  define: {
    // src/core/build.ts reads it; the experiments never show it
    __BUILD__: JSON.stringify({ version: 'experiment', commit: 'experiment', time: '' }),
  },
  test: {
    include: ['experiments/multiplayer/server-lag-comp/**/*.exp.ts'],
    environment: 'node',
    testTimeout: 900_000,
  },
});
