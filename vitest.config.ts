/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    roots: ['./tests'],
    testMatch: ['**/*.spec.ts'],
    setupFiles: ['./tests/vitest-setup.ts'],
    globals: true,
    include: ['**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.js'],
      exclude: ['src/**/*.d.ts'],
    },
    alias: {
      '@shared': './shared',
      '@src': './src',
    },
  },
});