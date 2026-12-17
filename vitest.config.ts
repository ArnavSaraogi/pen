import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration tests build real containers, so they get much longer.
    testTimeout: 30_000,
  },
});
