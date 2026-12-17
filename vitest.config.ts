import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['test/setup.ts'],
    // Integration tests build real containers, so they get much longer.
    testTimeout: 30_000,
  },
});
