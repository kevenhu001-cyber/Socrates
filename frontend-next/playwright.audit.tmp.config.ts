import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  outputDir: process.env.AUDIT_OUT ?? '../../tmp-audit',
  timeout: 90_000,
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:5180', screenshot: 'on', viewport: { width: 1280, height: 900 } },
});
