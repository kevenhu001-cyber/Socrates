import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@socrates/core': resolve(import.meta.dirname, '../packages/core/src') } },
  test: { include: ['app/**/*.test.ts'] },
});
