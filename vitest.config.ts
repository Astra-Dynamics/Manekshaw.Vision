import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  test: {
    testTimeout: 15000,
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: ['tests/visual/**', 'node_modules/**', 'dist/**'],
  },
});
