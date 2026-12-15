import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'design',
  testMatch: '**/*.spec.ts',
  reporter: [['list'], ['html', { outputFolder: 'storybook-report', open: 'never' }]],
  outputDir: 'storybook-test-results',
  use: { baseURL: 'http://127.0.0.1:6006', trace: 'retain-on-failure' },
  webServer: {
    command:
      'vite preview --config .storybook/vite.config.ts --outDir storybook-static --host 127.0.0.1 --port 6006 --strictPort',
    url: 'http://127.0.0.1:6006',
    reuseExistingServer: !process.env.CI,
  },
});
